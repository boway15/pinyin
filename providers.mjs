import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';
import { decodeWav, recognizeLocal, localRecognitionAvailable } from './recognition.mjs';
import { parsePinyin as parse, plainPinyin as plain } from './pinyin-parts.mjs';

const require = createRequire(import.meta.url);
const { pinyin } = require('pinyin-pro');
const WebSocket = require('ws');

const VERDICTS = new Set(['correct', 'substitution', 'omission', 'addition', 'distortion', 'uncertain', 'alias']);
const providers = new Map();

function envInt(name, fallback, min, max) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

const isHan = (c) => /\p{Script=Han}/u.test(c);

function itemText(item) {
  if (!item) return '';
  if (item.level === 'syllable' && item.speak) return String(item.speak);
  const text = String(item.text || item.speak || '');
  if (!/\p{Script=Han}/u.test(text) && item.speak) return String(item.speak);
  return text;
}

function toneNumber(py) {
  const raw = String(py || '');
  const marked = raw.normalize('NFD');
  if (marked.includes('\u0304')) return 1;
  if (marked.includes('\u0301')) return 2;
  if (marked.includes('\u030c')) return 3;
  if (marked.includes('\u0300')) return 4;
  const numbered = raw.match(/[1-5]/);
  if (numbered) return numbered[0] === '5' ? 0 : Number(numbered[0]);
  return 0;
}

function hanParts(text) {
  const han = [...String(text || '')].filter(isHan).join('');
  if (!han) return [];
  const pys = pinyin(han, { type: 'array', toneType: 'symbol' });
  return [...han].map((ch, i) => ({ ch, ...parse(pys[i]), tone: toneNumber(pys[i]) }));
}

function recognizedParts(text) {
  const value = String(text ?? '').trim(); 
  if (/\p{Script=Han}/u.test(value)) return hanParts(value);
  return value.toLowerCase().split(/[\s,，。.!！?？;；、'’]+/u)
    .map((s) => s.replace(/[0-9]/g, '')).filter((s) => /^[a-züǖǘǚǜv:]+$/u.test(s))
    .map((ch) => ({ ch, ...parse(ch), tone: toneNumber(ch) }));
}

function prepare(item = {}) {
  item = item || {};
  const text = itemText(item);
  const chars = [...text];
  let expected = hanParts(text);
  let positions = chars.map((c, i) => isHan(c) ? i : -1).filter((i) => i >= 0);
  if (!expected.length) {
    expected = recognizedParts(text);
    positions = expected.map((_, i) => i);
  }
  const supplied = Array.isArray(item.pinyin)
    ? item.pinyin.map(String)
    : String(item.pinyin || '').trim().split(/[\s|]+/u).filter(Boolean);
  if (supplied.length === expected.length) {
    expected = expected.map((e, i) => ({ ch: e.ch, ...parse(supplied[i]), tone: toneNumber(supplied[i]) }));
  }
  const kind = item.targetKind === 'final' ? 'final' : item.targetKind === 'tone' ? 'tone' : 'initial';
  const preserveGlides = kind === 'initial' && ['y', 'w'].includes(plain(item.targetSound));
  let target = 0;
  if (Number.isInteger(item.targetIndex)) {
    const mapped = positions.indexOf(item.targetIndex);
    target = mapped >= 0 ? mapped : item.targetIndex;
  } else if (item.mark && chars.includes(item.mark)) {
    target = Math.max(0, positions.indexOf(chars.indexOf(item.mark)));
  } else if (item.targetSound) {
    const wanted = kind === 'tone' ? String(item.targetSound) : plain(item.targetSound).replace(/ü/g, 'v');
    const found = expected.findIndex((e) => kind === 'tone' ? String(e.tone) === wanted : e[kind === 'final' ? 'final' : 'initial'] === wanted);
    if (found >= 0) target = found;
  }
  if (target < 0 || target >= expected.length) target = -1;
  const e = expected[target];
  const targetPhoneme = item.targetSound != null && item.targetSound !== ''
    ? String(item.targetSound)
    : e ? e[kind] : '';
  return { expected, target, kind, preserveGlides, targetPhoneme };
}

function initialOf(p, preserveGlides) {
  if (!p) return '';
  if (!preserveGlides && (p.initial === 'y' || p.initial === 'w')) return '';
  return p.initial;
}

function matchHeard(e, h) {
  if (!e || !h || h.ch !== e.ch || h.plain === e.plain || !isHan(h.ch)) return h;
  const alternatives = pinyin(h.ch, { multiple: true, type: 'array', toneType: 'symbol' });
  const match = alternatives.find((py) => plain(py) === e.plain);
  return match ? { ch: h.ch, ...parse(match), tone: toneNumber(match) } : h;
}

function sameSyllable(e, h) {
  h = matchHeard(e, h);
  return Boolean(e && h && e.plain === h.plain);
}

function pairCost(e, raw, preserveGlides) {
  const h = matchHeard(e, raw);
  if (e.plain === h.plain) return 0;
  const ei = initialOf(e, preserveGlides);
  const hi = initialOf(h, preserveGlides);
  if (e.final === h.final) return hi === '' || ei === '' ? 0.35 : 0.4;
  if (ei === hi) return 0.7;
  return 1.3;
}

function align(expected, actual, preserveGlides = false) {
  const n = expected.length, m = actual.length;
  const dp = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) dp[i][0] = i * 0.95;
  for (let j = 1; j <= m; j++) dp[0][j] = j * 0.95;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j - 1] + pairCost(expected[i - 1], actual[j - 1], preserveGlides),
        dp[i - 1][j] + 0.95,
        dp[i][j - 1] + 0.95,
      );
    }
  }
  const pairs = Array(n).fill(null);
  const insertions = [];
  let i = n, j = m;
  const eq = (a, b) => Math.abs(a - b) < 1e-8;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && eq(dp[i][j], dp[i - 1][j - 1] + pairCost(expected[i - 1], actual[j - 1], preserveGlides))) {
      pairs[i - 1] = matchHeard(expected[i - 1], actual[j - 1]);
      i--; j--;
    } else if (j > 0 && eq(dp[i][j], dp[i][j - 1] + 0.95)) {
      insertions.unshift({ before: i, part: actual[j - 1] });
      j--;
    } else {
      i--;
    }
  }
  return { pairs, insertions, cost: dp[n][m] };
}

function sequenceEqual(a, b) {
  return a.length === b.length && a.every((e, i) => sameSyllable(e, b[i]));
}

const GENERIC_ALIASES = new Set(['动物', '小动物', '海洋动物', '食物', '水果', '蔬菜', '海鲜', '工具', '昆虫', '玩具', '点心', '东西', '植物', '零食', '饮料']);

export function aliasPreservesTarget(item, aliasText, parts = null) {
  const alias = String(aliasText || '').trim();
  if (!alias || GENERIC_ALIASES.has(alias)) return false;
  const kind = item?.targetKind === 'final' ? 'final' : item?.targetKind === 'tone' ? 'tone' : 'initial';
  const target = kind === 'tone' ? String(item?.targetSound || '') : plain(item?.targetSound).replace(/ü/g, 'v');
  if (!target) return false;
  const heard = Array.isArray(parts) && parts.length ? parts : recognizedParts(alias);
  return heard.some((part) => {
    if (!part) return false;
    if (kind === 'final') return part.final === target;
    if (kind === 'tone') return String(part.tone || toneNumber(part.py)) === target;
    const preserveGlides = ['y', 'w'].includes(target);
    return initialOf(part, preserveGlides) === target || part.initial === target;
  });
}

function aliasesOf(item) {
  const list = Array.isArray(item?.acceptableAliases) ? item.acceptableAliases : [];
  return list.map((a) => {
    if (typeof a === 'string') return { text: a, parts: recognizedParts(a) };
    if (a && typeof a === 'object' && typeof a.text === 'string') {
      const parts = a.pinyin ? prepare({ text: a.text, pinyin: a.pinyin }).expected : recognizedParts(a.text);
      return { text: a.text, parts };
    }
    return null;
  }).filter((a) => a && a.parts.length && aliasPreservesTarget(item, a.text, a.parts));
}

function emptyDetails(p) {
  return p.expected.map((e, i) => ({
    char: e.ch,
    pinyin: e.py,
    heard: '',
    heardPinyin: '',
    initial: e.initial,
    final: e.final,
    heardInitial: '',
    heardFinal: '',
    target: i === p.target,
    status: 'unknown',
    score: null,
  }));
}

function baseResult(item, recognized = '') {
  const p = prepare(item);
  return {
    verdict: 'uncertain',
    targetPhoneme: p.targetPhoneme,
    detectedPhoneme: null,
    confidence: 0,
    confidenceType: 'heuristic',
    recognized: String(recognized ?? ''),
    phonemeScores: emptyDetails(p),
  };
}

function analyze(item, p, actual, recognized, stage) {
  const { expected, target, kind, preserveGlides } = p;
  const result = baseResult(item, recognized);
  if (!expected.length || target < 0 || !actual.length) return result;
  const n = expected.length;
  const e = expected[target];
  const exactWord = sequenceEqual(expected, actual);

  if (!exactWord && stage === 'naming') {
    const alias = aliasesOf(item).find((a) => sequenceEqual(a.parts, actual));
    if (alias) {
      return { ...result, verdict: 'alias', confidence: 0.8, matchedAlias: alias.text };
    }
  }

  const { pairs, insertions } = align(expected, actual, preserveGlides);
  const details = expected.map((ex, i) => {
    const h = pairs[i];
    const sameInitial = h ? initialOf(ex, preserveGlides) === initialOf(h, preserveGlides) : false;
    const sameFinal = h ? ex.final === h.final : false;
    return {
      char: ex.ch,
      pinyin: ex.py,
      heard: h?.ch || '',
      heardPinyin: h?.py || '',
      initial: ex.initial,
      final: ex.final,
      heardInitial: h?.initial || '',
      heardFinal: h?.final || '',
      target: i === target,
      status: !h ? 'missing' : sameInitial && sameFinal ? 'good' : sameInitial || sameFinal ? 'close' : 'different',
      score: !h ? 0 : sameInitial && sameFinal ? 100 : sameInitial || sameFinal ? 50 : 0,
    };
  });
  result.phonemeScores = details;
  if (insertions.length) {
    result.insertedSyllables = insertions.map((x) => ({
      before: x.before, heard: x.part.ch, heardPinyin: x.part.py,
    }));
  }

  const h = pairs[target];
  const phone = (part) => {
    if (!part) return null;
    if (kind === 'tone') return part.tone ? String(part.tone) : null;
    return kind === 'final' ? part.final : initialOf(part, preserveGlides);
  };
  const finish = (verdict, confidence, detected = phone(h), warning) => ({
    ...result, verdict, confidence, detectedPhoneme: detected,
    ...(warning ? { warning } : {}),
  });

  if (exactWord) {
    if (kind === 'tone') {
      const heardTone = h?.tone || actual[target]?.tone || 0;
      if (!e.tone || !heardTone) return finish('uncertain', 0.2, null, '声调证据不足，请家长回听后再判断。');
      if (e.tone !== heardTone || (h && h.ch && e.ch && h.ch !== e.ch)) {
        if (h?.ch && e.ch && h.ch !== e.ch) return finish('uncertain', 0.2, null, '听到的字和目标字不同，请家长回听后再判断声调。');
        return finish('substitution', 0.7, String(heardTone));
      }
    }
    return finish('correct', 0.9, phone(e));
  }

  const others = expected.map((_, i) => i).filter((i) => i !== target);
  const exactOthers = others.filter((i) => details[i].status === 'good').length;
  const missingOthers = others.filter((i) => !pairs[i]).length;
  const contextGood = n === 1 || (exactOthers >= Math.ceil(others.length / 2)
    && exactOthers >= others.length - Math.max(1, Math.floor(others.length / 3)));
  const strongContext = n > 1 && exactOthers === others.length;

  if (insertions.length) {
    if (insertions.length === 1 && n >= 1) {
      const allGood = details.every((d) => d.status === 'good');
      if (allGood) {
        const ins = insertions[0];
        // A single isolated syllable with an extra syllable is ambiguous unless
        // the extra sound resembles the target or is a repeated onset.
        if (n === 1) {
          const extra = ins.part;
          const related = initialOf(extra, preserveGlides) === initialOf(e, preserveGlides)
            || extra.final === e.final;
          if (!related) return finish('uncertain', 0.2, null);
        }
        return finish('addition', 0.65, phone(h), '识别到了额外的音节，请家长结合录音复核。');
      }
    }
    return finish('uncertain', 0.2, null);
  }

  if (!h) {
    if (n > 1 && strongContext && actual.length === n - 1) {
      return finish('omission', n === 2 ? 0.55 : 0.65, '', '目标字没有被识别到，可能漏读了这个字。');
    }
    return finish('uncertain', 0.2, null);
  }

  if (!contextGood || missingOthers > 0) return finish('uncertain', 0.2, null);

  const ei = initialOf(e, preserveGlides);
  const hi = initialOf(h, preserveGlides);

  if (kind === 'tone') {
    if (!e.tone || !h.tone) return finish('uncertain', 0.2, null, '声调证据不足，请家长回听后再判断。');
    if (e.plain === h.plain || e.ch === h.ch) {
      if (e.tone === h.tone) return finish('correct', 0.8, String(h.tone));
      return finish('substitution', 0.7, String(h.tone));
    }
    return finish('uncertain', 0.2, null, '听到的字和目标字不同，请家长回听后再判断声调。');
  }

  if (kind === 'final') {
    if (e.final === h.final) return finish('correct', ei === hi ? 0.85 : 0.65, h.final,
      ei === hi ? undefined : '目标韵母一致，但声母与目标词不同。');
    if (ei !== hi && !strongContext) return finish('uncertain', 0.2, null);
    if (ei !== hi && n === 1) return finish('uncertain', 0.2, null);
    if (!h.final) return finish('omission', 0.6, '');
    if (h.final.length > e.final.length && h.final.endsWith(e.final)) return finish('addition', 0.6, h.final);
    if (h.final.length < e.final.length && (e.final.startsWith(h.final) || e.final.endsWith(h.final))) {
      return finish('omission', 0.6, h.final);
    }
    return finish('substitution', 0.65, h.final);
  }

  if (ei === hi) {
    if (e.final === h.final) return finish('correct', 0.85, hi);
    if (strongContext) {
      return finish('correct', 0.6, hi, '目标声母一致，但识别到的韵母不同，建议家长复核。');
    }
    return finish('uncertain', 0.25, null);
  }

  if (e.final !== h.final) return finish('uncertain', 0.2, null);

  const confidence = n === 1 ? 0.6 : strongContext ? 0.75 : 0.6;
  if (!hi && ei) return finish('omission', confidence, '');
  if (!ei && hi) return finish('addition', confidence, hi);
  return finish('substitution', confidence, hi);
}

const PREFIXES = [
  '这是一个', '这是一只', '这是一条', '这是一辆', '这是一朵', '这是一颗',
  '这个是', '这是', '那是', '它是', '是一个', '是一只', '一个', '一只',
  '一条', '一辆', '我看到', '我看见', '嗯', '呃', '是',
].sort((a, b) => b.length - a.length);
const SUFFIXES = ['呀', '啊', '哦', '呢', '啦'];

export function classifyTranscript(item, recognized, stage = 'naming') {
  const text = String(recognized ?? '').trim();
  const p = prepare(item);
  const actual = recognizedParts(text);
  if (actual.length > 100 || p.expected.length > 100) return baseResult(item, text);
  const original = analyze(item, p, actual, text, stage);
  if (original.verdict === 'correct' || original.verdict === 'alias' || !actual.length) return original;

  const candidates = [];
  const add = (seq) => {
    if (seq.length && seq.length < actual.length) candidates.push(seq);
  };
  const chars = actual.map((a) => a.ch);
  const han = actual.every((a) => isHan(a.ch));

  // Repeated readings of the same utterance.
  for (let count = 2; count <= 3; count++) {
    if (actual.length % count) continue;
    const len = actual.length / count;
    const first = actual.slice(0, len);
    let repeated = true;
    for (let k = 1; k < count; k++) {
      if (!sequenceEqual(first, actual.slice(k * len, (k + 1) * len))) repeated = false;
    }
    if (repeated) add(first);
  }

  if (han) {
    const joined = chars.join('');
    for (const prefix of PREFIXES) {
      if (joined.startsWith(prefix)) {
        const rest = actual.slice([...prefix].length);
        add(rest);
        for (const suffix of SUFFIXES) {
          if (rest.length > 1 && rest[rest.length - 1].ch === suffix) add(rest.slice(0, -1));
        }
      }
    }
    for (const suffix of SUFFIXES) {
      if (actual.length > 1 && chars[chars.length - 1] === suffix) add(actual.slice(0, -1));
    }
  }

  const rank = (r) => r.verdict === 'correct' ? 4 : r.verdict === 'alias' ? 3 : r.verdict === 'uncertain' ? 0 : 2;
  let best = original;
  for (const candidate of candidates) {
    const r = analyze(item, p, candidate, text, stage);
    if (rank(r) > rank(best) || (rank(r) === rank(best) && rank(r) > 0 && r.confidence > best.confidence)) {
      best = r;
    }
  }
  return best;
}

function pcmFromWav(wav) {
  if (!Buffer.isBuffer(wav)) throw fail('INVALID_AUDIO');
  const samples = decodeWav(wav);
  if (!samples.length || samples.length > 16000 * 30.05) throw fail('INVALID_AUDIO');
  // Extract the actual data chunk; valid WAV files may contain metadata chunks.
  for (let offset = 12; offset + 8 <= wav.length;) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'data') {
      if (size !== 0xffffffff && start + size > wav.length) throw fail('INVALID_AUDIO');
      const end = size === 0xffffffff ? wav.length : start + size;
      if ((end - start) % 2) throw fail('INVALID_AUDIO');
      return wav.subarray(start, end);
    }
    offset = start + size + (size % 2);
  }
  throw fail('INVALID_AUDIO');
}

function createLimiter(getMax, maxQueue) {
  let active = 0;
  const queue = [];
  const limiter = {
    add(entry) {
      if (active < getMax()) {
        active++;
        entry.start();
      } else if (queue.length >= maxQueue) {
        throw fail('ASSESSMENT_BUSY');
      } else queue.push(entry);
    },
    remove(entry) {
      const i = queue.indexOf(entry);
      if (i >= 0) queue.splice(i, 1);
    },
    release() {
      active--;
      while (queue.length && active < getMax()) {
        const next = queue.shift();
        active++;
        next.start();
      }
    },
  };
  return limiter;
}

const localLimiter = createLimiter(() => 1, 16);
const cloudLimiter = createLimiter(() => envInt('ASSESSMENT_CLOUD_CONCURRENCY', 4, 1, 32), 32);

function runLimited(limiter, fn, timeoutMs, holdUntilSettled = false) {
  return new Promise((resolve, reject) => {
    let done = false, started = false, released = false;
    const controller = new AbortController();
    const release = () => {
      if (!started || released) return;
      released = true;
      limiter.release();
    };
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      controller.abort();
      limiter.remove(entry);
      if (!holdUntilSettled) release();
      reject(fail('ASSESSMENT_TIMEOUT'));
    }, timeoutMs);
    const entry = {
      start() {
        if (done) {
          started = true;
          release();
          return;
        }
        started = true;
        Promise.resolve().then(() => {
          if (controller.signal.aborted) throw fail('ASSESSMENT_TIMEOUT');
          return fn(controller.signal);
        }).then((value) => {
          release();
          if (!done) {
            done = true;
            clearTimeout(timer);
            resolve(value);
          }
        }, (error) => {
          release();
          if (!done) {
            done = true;
            clearTimeout(timer);
            reject(error);
          }
        });
      },
    };
    try {
      limiter.add(entry);
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

function iflytekConfigured() {
  return Boolean(process.env.IFLYTEK_APP_ID && process.env.IFLYTEK_API_KEY && process.env.IFLYTEK_API_SECRET);
}

export function buildIflytekUrl(date = new Date()) {
  const host = 'ise-api.xfyun.cn';
  const path = '/v2/open-ise';
  const timestamp = date.toUTCString();
  const origin = `host: ${host}\ndate: ${timestamp}\nGET ${path} HTTP/1.1`;
  const signature = createHmac('sha256', process.env.IFLYTEK_API_SECRET || '').update(origin).digest('base64');
  const authorization = Buffer.from(
    `api_key="${process.env.IFLYTEK_API_KEY || ''}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`
  ).toString('base64');
  const query = new URLSearchParams({ authorization, date: timestamp, host });
  return `wss://${host}${path}?${query.toString()}`;
}

function decodeXmlEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, entity) => {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    if (Object.hasOwn(named, entity)) return named[entity];
    const code = entity[1]?.toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

function parseXml(xml) {
  if (typeof xml !== 'string' || xml.length > 1024 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw fail('INVALID_PROVIDER_RESULT');
  }
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  const tokens = xml.match(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(?:[^>"']|"[^"]*"|'[^']*')*>/g) || [];
  for (const token of tokens) {
    if (token.startsWith('<?') || token.startsWith('<!')) continue;
    if (token.startsWith('</')) {
      const name = token.slice(2, -1).trim();
      if (stack.length <= 1 || stack[stack.length - 1].name !== name) throw fail('INVALID_PROVIDER_RESULT');
      stack.pop();
      continue;
    }
    const match = token.match(/^<([A-Za-z_][\w:.-]*)([\s\S]*?)(\/?)>$/);
    if (!match) throw fail('INVALID_PROVIDER_RESULT');
    const attrs = Object.create(null);
    const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a;
    while ((a = attrRe.exec(match[2]))) attrs[a[1]] = decodeXmlEntities(a[2] ?? a[3] ?? '');
    const node = { name: match[1], attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!token.endsWith('/>')) {
      stack.push(node);
      if (stack.length > 64) throw fail('INVALID_PROVIDER_RESULT');
    }
  }
  if (stack.length !== 1 || !root.children.length) throw fail('INVALID_PROVIDER_RESULT');
  return root;
}

function findNodes(node, predicate, out = []) {
  if (predicate(node)) out.push(node);
  for (const child of node.children) findNodes(child, predicate, out);
  return out;
}

function numeric(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function iflytekPhone(content) {
  return plain(content).replace(/^_+/, '');
}

export function parseIflytekResult(xml, item) {
  const root = parseXml(xml);
  const p = prepare(item);
  const result = baseResult(item, '');
  const papers = findNodes(root, (n) => ['read_syllable', 'read_word', 'read_sentence', 'read_chapter'].includes(n.name)
    && (n.attrs.total_score !== undefined || n.attrs.is_rejected !== undefined));
  const paper = papers[papers.length - 1];
  if (!paper) throw fail('INVALID_PROVIDER_RESULT');

  const syllables = findNodes(paper, (n) => n.name === 'syll')
    .filter((s) => !['sil', 'fil'].includes(s.attrs.rec_node_type)
      && !['sil', 'fil'].includes(s.attrs.content));
  const mapped = Array(p.expected.length).fill(null);
  const added = [];
  let cursor = 0;
  for (const s of syllables) {
    const dp = Number(s.attrs.dp_message || 0);
    if (dp === 32) {
      added.push({ before: cursor, content: s.attrs.content || '' });
      continue;
    }
    if (dp === 64) continue;
    if (cursor < mapped.length) mapped[cursor++] = s;
    else added.push({ before: cursor, content: s.attrs.content || '' });
  }

  const time = (v) => numeric(v) === null ? null : numeric(v) * 10;
  result.phonemeScores = p.expected.map((e, i) => {
    const s = mapped[i];
    const phones = s ? s.children.filter((c) => c.name === 'phone') : [];
    const details = phones.map((ph) => {
      const isFinal = ph.attrs.is_yun === '1';
      const perr = numeric(ph.attrs.perr_msg);
      const dp = Number(ph.attrs.dp_message || 0);
      let error = null;
      if (perr !== null) error = isFinal ? (perr === 1 || perr === 3) : perr === 1;
      if ([16, 32, 128].includes(dp)) error = true;
      return {
        content: ph.attrs.content || '',
        kind: isFinal ? 'final' : 'initial',
        error,
        dpMessage: dp,
        perrMessage: perr,
        errorLevel: numeric(ph.attrs.perr_level_msg),
        startMs: time(ph.attrs.beg_pos),
        endMs: time(ph.attrs.end_pos),
      };
    });
    const dp = s ? Number(s.attrs.dp_message || 0) : 16;
    const hasError = details.some((d) => d.error);
    return {
      char: e.ch,
      pinyin: e.py,
      // ISE evaluates a reference text; it does not return an independent transcription.
      heard: '',
      heardPinyin: '',
      initial: e.initial,
      final: e.final,
      heardInitial: null,
      heardFinal: null,
      target: i === p.target,
      status: !s || dp === 16 ? 'missing' : dp === 128 || hasError ? 'different' : 'good',
      score: null,
      dpMessage: dp,
      startMs: s ? time(s.attrs.beg_pos) : null,
      endMs: s ? time(s.attrs.end_pos) : null,
      phones: details,
    };
  });
  const total = numeric(paper.attrs.total_score);
  result.score = total;
  result.confidenceType = 'heuristic';

  const uncertain = (warning) => ({ ...result, verdict: 'uncertain', detectedPhoneme: null, confidence: 0.2, warning });
  if (String(paper.attrs.is_rejected).toLowerCase() === 'true'
    || (numeric(paper.attrs.except_info) !== null && Number(paper.attrs.except_info) !== 0)) {
    return uncertain('专业评测未能确认孩子说的内容，请家长复核。');
  }
  if (p.target < 0 || !syllables.length) return uncertain('专业评测没有返回可用的音素结果，请家长复核。');

  const target = result.phonemeScores[p.target];
  const others = result.phonemeScores.filter((_, i) => i !== p.target);
  const badOthers = others.filter((d) => d.status !== 'good').length;
  if (others.length && badOthers > Math.ceil(others.length / 2)) {
    return uncertain('孩子说的内容可能与目标词不同，请家长复核。');
  }
  if (total !== null && total < 30) return uncertain('专业评测结果不够明确，请家长复核。');

  const set = (verdict, confidence, detectedPhoneme = null, warning) => ({
    ...result, verdict, confidence, detectedPhoneme, ...(warning ? { warning } : {}),
  });
  if (target.dpMessage === 16) return set('omission', 0.7, '');
  if (target.dpMessage === 128) {
    return set('substitution', 0.6, null, '专业评测发现替换，但未提供具体替代音。');
  }
  const phones = target.phones;
  const selected = phones.find((ph) => ph.kind === p.kind);
  const extraPhones = phones.filter((ph) => ph.dpMessage === 32);
  const adjacentAdditions = added.filter((a) => a.before === p.target || a.before === p.target + 1);

  if (selected?.dpMessage === 16) return set('omission', 0.7, '');
  if (selected?.dpMessage === 32) return set('addition', 0.7);
  if (selected?.dpMessage === 128) return set('substitution', 0.65, null, '专业评测发现替换，但未提供具体替代音。');

  if (selected?.error) {
    if (selected.errorLevel === 3) return uncertain('专业评测对目标音的判断不够确定，请家长复核。');
    return set('substitution', selected.errorLevel === 1 ? 0.7 : 0.55, null,
      '专业评测发现目标音发音有误，但未提供具体替代音。');
  }
  if (extraPhones.length || adjacentAdditions.length) {
    if (added.length <= 1) return set('addition', 0.6, null, '专业评测发现额外发音，请家长复核。');
    return uncertain('识别到较多额外内容，请家长复核。');
  }
  if (!selected) {
    // Zero-initial syllables legitimately have no initial phone.
    if (p.kind === 'initial' && !initialOf(p.expected[p.target], p.preserveGlides) && phones.length) {
      const extraInitial = phones.find((ph) => ph.kind === 'initial' && iflytekPhone(ph.content));
      if (extraInitial) return set('addition', 0.6);
      return set('correct', 0.65, '');
    }
    return uncertain('专业评测缺少目标音的详细结果，请家长复核。');
  }
  if (selected.perrMessage === null) return uncertain('专业评测缺少目标音的详细结果，请家长复核。');
  return set('correct', selected.errorLevel === 3 ? 0.55 : 0.8, p.targetPhoneme);
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(fail('ASSESSMENT_TIMEOUT'));
    const onAbort = () => {
      clearTimeout(timer);
      reject(fail('ASSESSMENT_TIMEOUT'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function assessIflytek(wav, item, options = {}) {
  const pcm = pcmFromWav(wav);
  const text = [...itemText(item)].filter(isHan).join('');
  if (!text) throw fail('UNSUPPORTED_ITEM');
  const category = [...text].length === 1 ? 'read_syllable' : [...text].length <= 4 ? 'read_word' : 'read_sentence';
  const signal = options.signal;
  if (signal?.aborted) throw fail('ASSESSMENT_TIMEOUT');

  return new Promise((resolve, reject) => {
    let ws;
    let done = false;
    const controller = new AbortController();
    const finish = (error, value) => {
      if (done) return;
      done = true;
      controller.abort();
      signal?.removeEventListener('abort', onAbort);
      if (ws) {
        try {
          if (ws.readyState === WebSocket.OPEN) ws.close(1000);
          else ws.terminate();
        } catch { /* Connection already closed. */ }
        const socket = ws;
        const cleanup = setTimeout(() => {
          try { socket.terminate(); } catch { /* Already closed. */ }
        }, 1000);
        cleanup.unref();
      }
      if (error) reject(error);
      else resolve(value);
    };
    const onAbort = () => finish(fail('ASSESSMENT_TIMEOUT'));
    try {
      ws = new WebSocket(buildIflytekUrl(), {
        handshakeTimeout: 5000,
        maxPayload: 1024 * 1024,
        followRedirects: false,
      });
    } catch {
      reject(fail('IFLYTEK_CONNECTION_FAILED'));
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    const send = (data) => new Promise((res, rej) => {
      if (done || ws.readyState !== WebSocket.OPEN) return rej(fail('IFLYTEK_CONNECTION_CLOSED'));
      ws.send(JSON.stringify(data), (error) => error ? rej(fail('IFLYTEK_SEND_FAILED')) : res());
    });

    ws.on('open', async () => {
      try {
        await send({
          common: { app_id: process.env.IFLYTEK_APP_ID },
          business: {
            sub: 'ise',
            ent: 'cn_vip',
            category,
            cmd: 'ssb',
            auf: 'audio/L16;rate=16000',
            aue: 'raw',
            text: '\uFEFF' + text,
            tte: 'utf-8',
            ttp_skip: true,
            rstcd: 'utf8',
            group: 'pupil',
            check_type: 'easy',
            rst: 'entirety',
            ise_unite: '1',
            extra_ability: 'syll_phone_err_msg;multi_dimension',
          },
          data: { status: 0, data: '' },
        });
        // Recorded audio is uploaded faster than real time, below the 19200-byte frame limit.
        const frameSize = 12800;
        const interval = envInt('IFLYTEK_FRAME_INTERVAL_MS', 20, 0, 1000);
        for (let offset = 0, index = 0; offset < pcm.length; offset += frameSize, index++) {
          if (done) return;
          await send({
            business: { cmd: 'auw', aus: index === 0 ? 1 : 2, aue: 'raw' },
            data: {
              status: 1,
              data: pcm.subarray(offset, offset + frameSize).toString('base64'),
              data_type: 1,
              encoding: 'raw',
            },
          });
          if (interval) await delay(interval, controller.signal);
        }
        if (!done) {
          await send({
            business: { cmd: 'auw', aus: 4, aue: 'raw' },
            data: { status: 2, data: '', data_type: 1, encoding: 'raw' },
          });
        }
      } catch (error) {
        finish(error);
      }
    });
    let lastXml = '';
    ws.on('message', (data) => {
      if (done) return;
      try {
        const message = JSON.parse(data.toString());
        if (Number(message.code) !== 0) throw fail('IFLYTEK_ERROR');
        if (message.data?.data) lastXml = Buffer.from(message.data.data, 'base64').toString('utf8');
        if (Number(message.data?.status) === 2) {
          if (!lastXml) throw fail('INVALID_PROVIDER_RESULT');
          finish(null, parseIflytekResult(lastXml, item));
        }
      } catch (error) {
        finish(error.code ? error : fail('INVALID_PROVIDER_RESULT'));
      }
    });
    ws.on('error', () => finish(fail('IFLYTEK_CONNECTION_FAILED')));
    ws.on('unexpected-response', (_req, response) => {
      response.resume();
      finish(fail('IFLYTEK_CONNECTION_FAILED'));
    });
    ws.on('close', () => {
      if (!done) finish(fail('IFLYTEK_CONNECTION_CLOSED'));
    });
  });
}

function httpConfigured() {
  try {
    const url = new URL(process.env.ASSESSMENT_HTTP_URL || '');
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

async function readLimitedJson(response, maxBytes = 1024 * 1024) {
  const length = Number(response.headers.get('content-length') || 0);
  if (length > maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw fail('INVALID_PROVIDER_RESULT');
  }
  if (!response.body) throw fail('INVALID_PROVIDER_RESULT');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw fail('INVALID_PROVIDER_RESULT');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw fail('INVALID_PROVIDER_RESULT');
  }
}

async function assessHttp(wav, item, options = {}) {
  pcmFromWav(wav);
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (process.env.ASSESSMENT_HTTP_KEY) headers.Authorization = `Bearer ${process.env.ASSESSMENT_HTTP_KEY}`;
  const response = await fetch(process.env.ASSESSMENT_HTTP_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      audio: wav.toString('base64'),
      format: 'wav',
      item: {
        text: itemText(item),
        pinyin: item.pinyin || '',
        targetSound: item.targetSound ?? '',
        targetIndex: item.targetIndex ?? 0,
      },
      stage: options.stage || 'naming',
    }),
    signal: options.signal,
    redirect: 'error',
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw fail('HTTP_PROVIDER_ERROR');
  }
  return readLimitedJson(response);
}

export function registerProvider(name, provider) {
  if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(name)
    || !provider || typeof provider.available !== 'function' || typeof provider.assess !== 'function') {
    throw new TypeError('评测服务注册参数不正确。');
  }
  providers.set(name, provider);
  return provider;
}

registerProvider('local', {
  cloud: false,
  modelVersion: 'sensevoice-int8',
  available: () => localRecognitionAvailable(),
  async assess(wav, item, options = {}) {
    pcmFromWav(wav);
    const recognized = await recognizeLocal(decodeWav(wav));
    return classifyTranscript(item, recognized, options.stage || 'naming');
  },
});

registerProvider('iflytek', {
  cloud: true,
  modelVersion: 'ise-v2-cn_vip',
  available: iflytekConfigured,
  assess: assessIflytek,
});

registerProvider('http', {
  cloud: true,
  modelVersion: 'http-v1',
  available: httpConfigured,
  assess: assessHttp,
});

function primaryName() {
  return String(process.env.ASSESSMENT_PROVIDER || 'local').trim().toLowerCase() || 'local';
}

function isCloud(name, provider) {
  if (name === 'local') return provider?.cloud === true;
  return provider?.cloud !== false;
}

export function providerStatus() {
  const status = {
    primary: primaryName(),
    shadowEnabled: process.env.ASSESSMENT_SHADOW !== '0',
    providers: {},
  };
  const pending = [];
  for (const [name, provider] of providers) {
    let available = false;
    try { available = provider.available(); } catch { available = false; }
    const entry = {
      configured: false,
      available: false,
      cloud: isCloud(name, provider),
      modelVersion: typeof provider.modelVersion === 'string' ? provider.modelVersion : 'unknown',
    };
    Object.defineProperty(status.providers, name, { value: entry, enumerable: true, writable: true, configurable: true });
    if (available && typeof available.then === 'function') {
      pending.push(Promise.resolve(available).then((v) => {
        entry.available = entry.configured = Boolean(v);
      }, () => {}));
    } else entry.available = entry.configured = Boolean(available);
  }
  return pending.length ? Promise.all(pending).then(() => status) : status;
}

function normalize(raw, item, stage, name, provider, latencyMs) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !VERDICTS.has(raw.verdict)) {
    throw fail('INVALID_PROVIDER_RESULT');
  }
  const base = baseResult(item, typeof raw.recognized === 'string' ? raw.recognized : '');
  const confidence = numeric(raw.confidence);
  if (confidence === null || confidence < 0 || confidence > 1) throw fail('INVALID_PROVIDER_RESULT');
  if (raw.phonemeScores !== undefined && !Array.isArray(raw.phonemeScores)) throw fail('INVALID_PROVIDER_RESULT');

  let result = {
    verdict: raw.verdict,
    targetPhoneme: typeof raw.targetPhoneme === 'string' ? raw.targetPhoneme : base.targetPhoneme,
    detectedPhoneme: typeof raw.detectedPhoneme === 'string' ? raw.detectedPhoneme : null,
    confidence,
    confidenceType: typeof raw.confidenceType === 'string' ? raw.confidenceType : 'provider',
    recognized: typeof raw.recognized === 'string' ? raw.recognized.slice(0, 2000) : '',
    phonemeScores: raw.phonemeScores ? raw.phonemeScores.slice(0, 100) : base.phonemeScores,
  };
  for (const key of ['score', 'matchedAlias', 'insertedSyllables']) {
    if (raw[key] !== undefined) result[key] = raw[key];
  }
  if (typeof raw.warning === 'string' && raw.warning) result.warning = raw.warning.slice(0, 500);

  if (name === 'local') {
    result.confidenceType = 'heuristic';
    if (result.verdict === 'distortion') {
      result.verdict = 'uncertain';
      result.detectedPhoneme = null;
    }
  }

  if (stage === 'naming' && result.recognized) {
    const local = classifyTranscript(item, result.recognized, stage);
    if (local.verdict === 'alias') {
      result = {
        ...result,
        verdict: 'alias',
        detectedPhoneme: null,
        matchedAlias: local.matchedAlias,
        confidence: name === 'local' ? result.confidence : local.confidence,
        confidenceType: name === 'local' ? 'heuristic' : result.confidenceType,
      };
    }
  }
  if (stage !== 'naming' && result.verdict === 'alias') {
    if (result.recognized) {
      const classified = classifyTranscript(item, result.recognized, stage);
      result = { ...result, ...classified };
    } else {
      result.verdict = 'uncertain';
      result.warning = '跟读阶段未确认目标词，请家长复核。';
    }
  }

  const modelVersion = typeof raw.engine?.modelVersion === 'string' && raw.engine.modelVersion
    ? raw.engine.modelVersion.slice(0, 100)
    : typeof provider.modelVersion === 'string' ? provider.modelVersion : 'unknown';
  return {
    engine: { provider: name, modelVersion, latencyMs },
    ...result,
    shadow: null,
  };
}

function uncertainResult(item, name, provider, latencyMs, warning) {
  return {
    engine: {
      provider: name,
      modelVersion: typeof provider?.modelVersion === 'string' ? provider.modelVersion : 'unknown',
      latencyMs,
    },
    ...baseResult(item, ''),
    warning,
    shadow: null,
  };
}

function joinWarnings(...warnings) {
  return [...new Set(warnings.filter(Boolean))].join(' ');
}

async function invoke(name, wav, item, options) {
  const provider = providers.get(name);
  const started = Date.now();
  const local = name === 'local';
  const timeout = local
    ? envInt('ASSESSMENT_LOCAL_TIMEOUT_MS', 8000, 100, 120000)
    : envInt('ASSESSMENT_CLOUD_TIMEOUT_MS', 10000, 100, 120000);
  try {
    if (!provider) throw fail('PROVIDER_UNAVAILABLE');
    const raw = await runLimited(local ? localLimiter : cloudLimiter, async (signal) => {
      if (!(await provider.available())) throw fail('PROVIDER_UNAVAILABLE');
      if (signal.aborted) throw fail('ASSESSMENT_TIMEOUT');
      return provider.assess(wav, item, { ...options, signal });
    }, timeout, local);
    return { ok: true, result: normalize(raw, item, options.stage, name, provider, Date.now() - started) };
  } catch (error) {
    const timedOut = error?.code === 'ASSESSMENT_TIMEOUT' || error?.name === 'TimeoutError' || error?.name === 'AbortError';
    const warning = local
      ? timedOut ? '本地识别超时，请家长复核这次录音。' : '本地识别暂时不可用，请家长复核这次录音。'
      : timedOut ? '专业评测超时，已改用本地识别。' : '专业评测暂时不可用，已改用本地识别。';
    let safeItem = item;
    try { prepare(safeItem); } catch { safeItem = {}; }
    return {
      ok: false,
      result: uncertainResult(safeItem, name, provider, Date.now() - started, warning),
    };
  }
}

export async function evaluateAudio(wav, item, options = {}) {
  const started = Date.now();
  try {
    options = options || {};
    item = item || {};
    if (!Buffer.isBuffer(wav) && ArrayBuffer.isView(wav)) {
      wav = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength);
    }
    const stage = options.stage === 'repeat' ? 'repeat' : 'naming';
    const opts = { ...options, stage };
    delete opts.signal;
    const primary = primaryName();

    try {
      pcmFromWav(wav);
      prepare(item);
    } catch {
      return uncertainResult({}, primary, providers.get(primary), Date.now() - started,
        '无法读取录音或评测内容，请重新录制或请家长复核。');
    }

    let localPromise = null;
    const local = () => {
      if (!localPromise) localPromise = invoke('local', wav, item, opts);
      return localPromise;
    };

    if (primary === 'local') return (await local()).result;

    const provider = providers.get(primary);
    const cloud = isCloud(primary, provider);
    if (cloud && options.allowCloud !== true) {
      const result = (await local()).result;
      return { ...result, fallback: true, warning: joinWarnings('未启用云端评测，已使用本地识别。', result.warning) };
    }

    let failureWarning = '';
    if (cloud && options.cloudQuotaExceeded) {
      failureWarning = '今日专业评测次数已用完，已改用本地识别。';
    } else {
      // Professional pronunciation services compare against a reference word.
      // Use independent local transcription to preserve acceptable naming aliases.
      const needsAliasCheck = stage === 'naming' && aliasesOf(item).length > 0;
      const shadowEnabled = process.env.ASSESSMENT_SHADOW !== '0';
      const professionalPromise = invoke(primary, wav, item, opts);
      if (needsAliasCheck && localRecognitionAvailable()) local();
      const professional = await professionalPromise;

      if (professional.ok) {
        const result = professional.result;
        if (shadowEnabled || (needsAliasCheck && localPromise)) {
          const shadow = await local();
          if (shadowEnabled) result.shadow = shadow.result;
          if (needsAliasCheck && shadow.ok && shadow.result.verdict === 'alias') {
            const professionalTranscript = result.recognized
              ? classifyTranscript(item, result.recognized, stage) : null;
            if (professionalTranscript?.verdict === 'correct') {
              result.verdict = 'uncertain';
              result.detectedPhoneme = null;
              result.confidence = 0.3;
              result.confidenceType = 'heuristic';
              result.warning = joinWarnings(result.warning, '两种识别结果不同，请家长复核。');
            } else {
              result.verdict = 'alias';
              result.detectedPhoneme = null;
              result.matchedAlias = shadow.result.matchedAlias;
              result.recognized = shadow.result.recognized;
              result.confidence = shadow.result.confidence;
              result.confidenceType = 'heuristic';
              delete result.warning;
            }
          } else if (shadow.ok && !result.recognized && shadow.result.recognized) {
            // Keep independent transcription distinguishable from professional output.
            result.transcript = shadow.result.recognized;
          }
        }
        return result;
      }
      failureWarning = professional.result.warning;
    }
    const fallback = (await local()).result;
    return {
      ...fallback,
      fallback: true,
      warning: joinWarnings(failureWarning, fallback.warning),
      shadow: null,
    };
  } catch {
    return uncertainResult({}, 'local', providers.get('local'), Date.now() - started,
      '评测暂时不可用，请家长复核这次录音。');
  }
}
