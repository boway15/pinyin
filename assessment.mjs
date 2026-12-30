import { createRequire } from 'node:module';
import { decodeWav, hasSpeech, recognizeLocal, localRecognitionAvailable } from './recognition.mjs';
import { detectTone } from './tone.mjs';
import { toneOf } from './curriculum.mjs';
import { checkAudio } from './audio.mjs';
import { classifyTranscript } from './providers.mjs';
import { parsePinyin as parse, plainPinyin as plain } from './pinyin-parts.mjs';
import { applyPracticeDecision } from './practice-decision.mjs';

const require = createRequire(import.meta.url);
const { pinyin } = require('pinyin-pro');

function similarity(a, b) {
  if (a.plain === b.plain) return 1;
  let score = 0;
  if (a.initial === b.initial) score += a.initial ? 0.45 : 0.3;
  if (a.final === b.final) score += a.initial ? 0.55 : 0.7;
  return score;
}

function recognizedParts(text) {
  const han = (String(text).match(/\p{Script=Han}/gu) || []).join('');
  if (han) {
    const pys = pinyin(han, { type: 'array', toneType: 'symbol' });
    return [...han].map((ch, i) => ({ ch, ...parse(pys[i]) }));
  }
  return String(text).toLowerCase().split(/[^a-züv]+/).filter(Boolean).map((ch) => ({ ch, ...parse(ch) }));
}

const LEADING_FILLERS = new Set(['嗯', '呃', '啊']);
const TRAILING_PARTICLES = new Set(['啊', '呀', '哦', '呢', '啦', '吧', '嘛']);

function stripSpokenParticles(parts, expectedChars) {
  if (!parts.length || parts.length <= expectedChars.length) return { parts, stripped: 0 };
  let start = 0;
  let end = parts.length;
  const firstExpected = expectedChars[0] || '';
  const lastExpected = expectedChars[expectedChars.length - 1] || '';
  if (end - start > expectedChars.length && LEADING_FILLERS.has(parts[start].ch) && parts[start].ch !== firstExpected) {
    start += 1;
  }
  if (end - start > expectedChars.length && TRAILING_PARTICLES.has(parts[end - 1].ch) && parts[end - 1].ch !== lastExpected) {
    end -= 1;
  }
  return { parts: parts.slice(start, end), stripped: start + (parts.length - end) };
}

export function compareSpeech(word, recognized, sound, guide) {
  const text = word.level === 'syllable' ? word.speak : word.text;
  const chars = [...text];
  const pys = String(word.pinyin || '').split(/\s+/);
  const expected = chars.map((ch, i) => ({ ch, ...parse(pys.length === chars.length ? pys[i] : pinyin(ch)) }));
  const raw = String(recognized || '');
  const rawHanCount = (raw.match(/\p{Script=Han}/gu) || []).length;
  const mixedLanguage = /[A-Za-z]/.test(raw) && rawHanCount > 0;
  const rawParts = recognizedParts(raw);
  const { parts: actual, stripped: strippedParticles } = stripSpokenParticles(rawParts, chars);
  // An identical polyphone may have been transcribed with its other reading.
  function matchHeard(e, heard) {
    if (!heard || heard.ch !== e.ch || heard.plain === e.plain) return heard;
    if (!/\p{Script=Han}/u.test(heard.ch)) return heard;
    const alternatives = pinyin(heard.ch, { multiple: true, type: 'array', toneType: 'symbol' });
    const match = alternatives.find((py) => plain(py) === e.plain);
    return match ? { ch: heard.ch, ...parse(match) } : heard;
  }
  const n = expected.length;
  const m = actual.length;

  // Align syllables; allow the child to repeat the same word.
  function align(seq) {
    const len = seq.length;
    const dp = Array.from({ length: n + 1 }, () => Array(len + 1).fill(0));
    for (let i = 1; i <= n; i++) dp[i][0] = i;
    for (let j = 1; j <= len; j++) dp[0][j] = j * 0.6;
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= len; j++) {
        dp[i][j] = Math.min(
          dp[i - 1][j - 1] + (1 - similarity(expected[i - 1], matchHeard(expected[i - 1], seq[j - 1]))),
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 0.6,
        );
      }
    }
    const pairs = Array(n).fill(null);
    let i = n, j = len;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && Math.abs(dp[i][j] - (dp[i - 1][j - 1] + 1 - similarity(expected[i - 1], matchHeard(expected[i - 1], seq[j - 1])))) < 1e-8) {
        pairs[i - 1] = seq[j - 1];
        i--; j--;
      } else if (i > 0 && Math.abs(dp[i][j] - (dp[i - 1][j] + 1)) < 1e-8) {
        i--;
      } else {
        j--;
      }
    }
    return { cost: dp[n][len], pairs };
  }

  let best = align(actual);
  // If the child repeated the word, score the best single reading.
  if (m > n && n > 0) {
    for (let start = 0; start + n <= m; start++) {
      const segment = actual.slice(start, start + n);
      const candidate = align(segment);
      const remaining = [...actual.slice(0, start), ...actual.slice(start + n)];
      // Only discount repetitions or short extra syllables.
      const repeated = remaining.every((part) => expected.some((e) => e.plain === part.plain));
      const penalty = repeated ? 0 : Math.min(0.8, remaining.length * 0.2);
      if (candidate.cost + penalty < best.cost) best = { cost: candidate.cost + penalty, pairs: candidate.pairs, penalty };
    }
  }

  const target = word.level === 'syllable' ? 0 : (Number.isInteger(word.targetIndex) ? word.targetIndex : chars.indexOf(word.mark));
  let total = 0, weights = 0;
  const details = expected.map((e, i) => {
    const heard = matchHeard(e, best.pairs[i]);
    const value = heard ? similarity(e, heard) : 0;
    let targetMatch = null;
    if (i === target && sound) {
      const key = sound.kind === 'initial' ? 'initial' : 'final';
      targetMatch = Boolean(heard && heard[key] === e[key]);
    }
    const weight = i === target ? 1.5 : 1;
    total += value * weight;
    weights += weight;
    return {
      char: e.ch,
      pinyin: e.py,
      heard: heard?.ch || '',
      heardPinyin: heard?.py || '',
      status: value === 1 ? 'good' : value > 0 ? 'close' : 'retry',
      target: i === target,
      targetMatch,
    };
  });
  let score = weights ? Math.round((total / weights) * 100) : 0;
  score -= Math.round((best.penalty || 0) * 20);
  if (!best.penalty && m > n) {
    const extra = m - n;
    const repeated = actual.every((part) => expected.some((e) => e.plain === part.plain));
    if (!repeated) score -= Math.min(20, extra * 8);
  }
  const targetDetail = details[target];
  const targetScore = targetDetail
    ? (targetDetail.status === 'good' ? 100 : targetDetail.targetMatch === true ? 75 : targetDetail.status === 'close' ? 45 : 0)
    : null;
  if (targetDetail && targetDetail.targetMatch === false) score = Math.min(score, 79);
  score = Math.max(0, Math.min(100, score));

  // Count speech that is not part of one or more readings of the target.
  let unrelatedCount = 0;
  if (m > n && n > 0) {
    const similarityAt = (i, j) => similarity(expected[i], matchHeard(expected[i], actual[j]));
    let bestChunk = 0;
    let bestValue = -1;
    for (let j = 0; j + n <= m; j++) {
      let value = 0;
      for (let i = 0; i < n; i++) value += similarityAt(i, j + i);
      value /= n;
      if (value > bestValue) {
        bestValue = value;
        bestChunk = j;
      }
    }
    const isReading = (j) => {
      let value = 0;
      let related = 0;
      let repeated = bestValue > 0;
      for (let i = 0; i < n; i++) {
        const v = similarityAt(i, j + i);
        value += v;
        if (v > 0) related++;
        if (actual[j + i].plain !== actual[bestChunk + i].plain) repeated = false;
      }
      value /= n;
      if (n === 1) return value >= 0.45 || repeated;
      return (value >= 0.65 && related >= Math.ceil(n * 0.75)) || repeated;
    };
    const dp = Array(m + 1).fill(Infinity);
    dp[0] = 0;
    for (let j = 0; j < m; j++) {
      dp[j + 1] = Math.min(dp[j + 1], dp[j] + 1);
      if (j + n <= m && isReading(j)) dp[j + n] = Math.min(dp[j + n], dp[j]);
      // The detailed demonstration also reads the key syllable separately.
      if (n > 1 && expected[target] && similarityAt(target, j) === 1) {
        const before = j >= n && isReading(j - n);
        const after = j + 1 + n <= m && isReading(j + 1);
        if (before || after) dp[j + 1] = Math.min(dp[j + 1], dp[j]);
      }
    }
    unrelatedCount = dp[m];
  }
  const extraSpeech = unrelatedCount >= 2;
  if (extraSpeech) score = Math.min(score, unrelatedCount >= 4 ? 59 : 69);
  if (mixedLanguage) score = Math.min(score, 78);
  const feedback = extraSpeech
    ? extraSpeechFeedback(word)
    : mixedLanguage
      ? `听到了其他语音，请只说“${text}”，再试一次吧。`
      : feedbackForScore(score, guide);
  return {
    score,
    ...(targetScore !== null ? { targetScore } : {}),
    recognized,
    details,
    feedback,
    ...(strippedParticles ? { strippedParticles } : {}),
    ...(mixedLanguage ? { mixedLanguage: true } : {}),
    ...(extraSpeech ? { extraSpeech: true, unrelatedCount } : {}),
  };
}

function extraSpeechFeedback(word) {
  const text = word.level === 'syllable' ? word.speak : word.text;
  return `听到了其他声音，请只说“${text}”，再说一次吧。`;
}

function feedbackForScore(score, guide) {
  if (score >= 90) return '听起来很清楚，真棒！';
  if (score >= 80) return '读得比较清楚，真棒！';
  if (score >= 70) return `很接近啦！${guide?.tip || '再听一遍，慢慢说。'}`;
  return `再试一次吧。${guide?.tip || '听一听示范，慢慢说。'}`;
}

export function hasScore(result) {
  return Boolean(result && !result.noSpeech && typeof result.score === 'number' && Number.isFinite(result.score));
}

export function isClearResult(result) {
  return hasScore(result) && result.score >= 80 && !result.extraSpeech && !result.mixedLanguage && result.tone?.status !== 'retry'
    && !(result.details || []).some((d) => d.target && d.targetMatch === false)
    && (!result.verdict || result.verdict === 'correct');
}

function practiceItem(word, sound) {
  const text = word?.level === 'syllable' ? (word.speak || word.text) : word?.text;
  return {
    text,
    speak: word?.speak,
    pinyin: word?.pinyin,
    level: word?.level,
    mark: word?.mark,
    targetIndex: Number.isInteger(word?.targetIndex) ? word.targetIndex : undefined,
    targetSound: sound?.id || word?.sound || '',
    targetKind: sound?.kind === 'final' ? 'final' : 'initial',
  };
}

export function attachTargetVerdict(result, word, sound) {
  if (!result || result.noSpeech || !word) return result;
  const classified = classifyTranscript(practiceItem(word, sound), result.recognized || '', 'repeat');
  return {
    ...result,
    verdict: classified.verdict,
    targetPhoneme: classified.targetPhoneme,
    detectedPhoneme: classified.detectedPhoneme,
    verdictConfidence: classified.confidence,
  };
}

export function recommendPractice(result, word, sound) {
  if (!result || !word || isClearResult(result)) return null;
  const soundId = sound?.id || word.sound;
  if (result.noSpeech) {
    return { action: 'record', soundId, label: '再说一次', hint: result.feedback || '靠近一些，慢慢再说一次。' };
  }
  if (result.extraSpeech) {
    return { action: 'retry', soundId, label: '只读这个词', hint: result.feedback || '请只读这个练习内容。' };
  }
  if (result.tone?.status === 'retry') {
    return { action: 'tones', soundId, label: '先练四声', hint: result.tone.message || '先听声音的高低变化，再慢慢读。' };
  }
  const target = (result.details || []).find((d) => d.target);
  const substituted = result.verdict === 'substitution' || Boolean(target && target.targetMatch === false && target.heard);
  if (substituted) {
    const heard = result.detectedPhoneme ? String(result.detectedPhoneme).replace(/v/g, 'ü') : '';
    return {
      action: 'listen',
      soundId,
      label: '先听一听，分一分',
      hint: heard ? `这个音听起来像 ${heard}，先分辨这两个音，再回来读。` : '先听清楚目标音，再回来读。',
    };
  }
  if (result.verdict === 'omission' || (target && !target.heard) || ((result.score || 0) < 70 && word.level !== 'syllable')) {
    if (word.level === 'syllable' || word.lesson === 'single') {
      return { action: 'retry', soundId, label: '再听示范', hint: '先看口形，再慢慢读这个音。' };
    }
    return { action: 'single', soundId, label: '先练这个音', hint: '先把这个音单独读清楚，再回到词语。' };
  }
  if (word.level === 'word' || word.level === 'sentence') {
    return { action: 'blend', soundId, label: '先练音节', hint: '先把这个音放进简单音节里练一练。' };
  }
  return { action: 'retry', soundId, label: '再听示范', hint: '再听一遍，慢慢说。' };
}

export function pronunciationIssues(result) {
  if (!result) return [];
  if (result.noSpeech) {
    return [{ key: '没有听清楚声音', text: '这次没有听清楚声音，可能是声音太小或没有录到。', type: 'noSpeech', target: false }];
  }
  const issues = [];
  if (result.extraSpeech) {
    issues.push({ key: '录音里有其他声音', text: '录音里听到了其他声音，请在安静的环境里只读这个练习内容。', type: 'extra', target: false });
  }
  if (result.tone && result.tone.status === 'retry') {
    issues.push({ key: '声调需要再练', text: result.tone.message, type: 'tone', target: true });
  }
  const display = (s) => String(s || '').replace(/v/g, 'ü').replace(/^-i$/, 'i');
  for (const d of result.details || []) {
    if (d.status === 'good' && d.targetMatch !== false) continue;
    const target = Boolean(d.target);
    if (!d.heard) {
      issues.push({ key: '有的字没有听清或漏读', text: `“${d.char}”（${d.pinyin}）没有听清，可能漏读了。`, type: 'missing', target });
      continue;
    }
    const expected = parse(d.pinyin);
    const heard = parse(d.heardPinyin);
    const before = issues.length;
    const unrelated = expected.initial !== heard.initial && expected.final !== heard.final;
    if (unrelated) {
      const key = `“${d.char}”（${d.pinyin}）听起来像 ${d.heardPinyin || d.heard}`;
      issues.push({
        key,
        text: `“${d.char}”应读 ${d.pinyin}，识别为“${d.heard}”${d.heardPinyin && d.heardPinyin !== d.heard ? `（${d.heardPinyin}）` : ''}，声母和韵母都需要再练。`,
        type: 'other',
        target,
      });
    }
    for (const [type, label] of unrelated ? [] : [['initial', '声母'], ['final', '韵母']]) {
      const a = expected[type];
      const b = heard[type];
      if (a === b) continue;
      let key;
      if (!a) key = `多听到了${label} ${display(b)}`;
      else if (!b) key = `${label} ${display(a)} 没有听出来`;
      else key = `${label} ${display(a)} 听起来像 ${display(b)}`;
      issues.push({
        key,
        text: `“${d.char}”应读 ${d.pinyin}，识别为 ${d.heardPinyin || d.heard}：${key}。`,
        type,
        target,
      });
    }
    if (issues.length === before) {
      issues.push({
        key: '部分字需要再读清楚',
        text: `“${d.char}”应读 ${d.pinyin}，识别为 ${d.heardPinyin || d.heard}。`,
        type: 'other',
        target,
      });
    }
  }
  for (const text of result.modelIssues || []) {
    if (!issues.some((issue) => issue.text === text)) {
      issues.push({ key: text, text, type: 'model', target: false });
    }
  }
  if (!issues.length && hasScore(result) && !isClearResult(result)) {
    issues.push({
      key: '整个词需要再读清楚',
      text: result.feedback || '这个词还需要完整、慢慢地再读一遍。',
      type: 'other',
      target: false,
    });
  }
  return issues.sort((a, b) => Number(b.target) - Number(a.target));
}

export function withPronunciationFeedback(result, word, sound, observation = null) {
  if (word && result && !result.noSpeech && !result.verdict) result = attachTargetVerdict(result, word, sound);
  const issues = pronunciationIssues(result);
  let effect = '未评分';
  if (result.noSpeech) effect = '没有听清楚';
  else if (hasScore(result)) {
    if (isClearResult(result)) effect = issues.length ? '基本清楚，个别字可再练' : '读得清楚';
    else if (result.score >= 70) effect = '比较接近，需要巩固';
    else effect = '需要继续练习';
  }
  const practiceNext = recommendPractice(result, word, sound);
  const described = { ...result, issues, effect, feedbackVersion: 2, ...(practiceNext ? { practiceNext } : {}) };
  if (!word) return described;
  return applyPracticeDecision(described, word, sound, observation);
}

function extractJson(text) {
  const cleaned = String(text || '').replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('大模型没有返回有效的评分');
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function recognizeWithModel(wav, word, sound, guide, config) {
  const text = word.level === 'syllable' ? word.speak : word.text;
  const prompt = `你是一名耐心的普通话发音练习助手。请仔细听这段4到8岁儿童的录音。
练习目标：${text}（${word.pinyin}），重点练习 ${sound?.kind === 'initial' ? '声母' : '韵母'} ${sound?.label || word.sound}。
发音方法：${guide?.tip || ''}
先判断录音中实际听到的内容，不要因为知道目标就认为孩子读对了。如果没有说话或听不清，heardSpeech 设为 false。
只返回 JSON：{"heardSpeech":true,"transcript":"实际听到的内容","score":0到100的整数,"feedback":"给孩子的一句简短、温和、具体的中文建议","issues":["给家长看的具体发音问题，例如声母或韵母替代、漏读；没有问题则为空数组"]}。`;
  const audio = wav.toString('base64');
  let response;
  let content;
  if (config.provider === 'gemini') {
    const model = encodeURIComponent(config.model.replace(/^models\//, ''));
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'audio/wav', data: audio } }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
      }),
      signal: AbortSignal.timeout(30000),
    });
  } else {
    let endpoint = config.baseUrl.replace(/\/+$/, '');
    if (!endpoint.endsWith('/chat/completions')) endpoint += '/chat/completions';
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: [
          { type: 'text', text: prompt },
          { type: 'input_audio', input_audio: { data: audio, format: 'wav' } },
        ] }],
      }),
      signal: AbortSignal.timeout(30000),
    });
  }
  if (!response.ok) throw new Error(`大模型请求失败（${response.status}）`);
  const data = await response.json();
  if (config.provider === 'gemini') {
    content = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  } else {
    content = data.choices?.[0]?.message?.content;
    if (Array.isArray(content)) content = content.map((p) => p.text || '').join('');
  }
  const result = extractJson(content);
  if (result.heardSpeech === false) return { noSpeech: true };
  if (typeof result.score !== 'number' || !Number.isFinite(result.score) || typeof result.transcript !== 'string') {
    throw new Error('大模型返回的评分格式不正确');
  }
  const local = compareSpeech(word, result.transcript, sound, guide);
  let score = Math.max(0, Math.min(100, Math.round(result.score)));
  if (local.extraSpeech) score = Math.min(score, local.score);
  if (local.details.some((d) => d.target && d.targetMatch === false)) score = Math.min(score, 79);
  let feedback = String(result.feedback || feedbackForScore(score, guide)).slice(0, 200);
  if (local.extraSpeech) feedback = local.feedback;
  else if (score >= 80 && /很接近|再试一次|再读一遍|再说一次|需要再练/.test(feedback)) feedback = feedbackForScore(score, guide);
  else if (score < 80 && /很清楚|比较清楚|读得很准|完全正确/.test(feedback) && !/不|没/.test(feedback)) feedback = feedbackForScore(score, guide);
  else if (score !== Math.round(result.score)) feedback = feedbackForScore(score, guide);
  return {
    ...local,
    score,
    feedback,
    provider: config.provider,
    modelIssues: Array.isArray(result.issues)
      ? result.issues.filter((issue) => typeof issue === 'string' && issue.trim()).slice(0, 8).map((issue) => issue.trim().slice(0, 160))
      : [],
  };
}

function inspectPracticeAudio(wav, samples) {
  try {
    const qa = checkAudio(wav);
    if (!qa.ok) return { noSpeech: true, feedback: qa.message, qa };
    return null;
  } catch {
    if (!hasSpeech(samples)) return { noSpeech: true, feedback: '没有听清楚，请大声一点再说一次。' };
    return null;
  }
}

export async function assessRecording(wav, word, sound, guide, config) {
  const samples = decodeWav(wav);
  const rejected = inspectPracticeAudio(wav, samples);
  if (rejected) return rejected;
  let result = await assessSpeech(wav, samples, word, sound, guide, config);
  if (!result.noSpeech) result = attachTargetVerdict(result, word, sound);
  try { result = { ...result, qa: checkAudio(wav) }; } catch { /* Quality numbers stay on the server. */ }
  const checkTone = word.lesson === 'tones' || word.level === 'syllable';
  if (!checkTone) return result;
  const expected = [1, 2, 3, 4].includes(word.tone) ? word.tone : toneOf(word.pinyin);
  const unknown = (message = '这次没有听清楚声调，可以再慢慢读一个字。') => ({ expected, detected: null, status: 'unknown', message });
  let tone;
  if (result.noSpeech) {
    tone = unknown();
  } else {
    const parts = recognizedParts(result.recognized || '');
    if (result.extraSpeech || parts.length > 1) {
      tone = unknown('听到了不止一次声音，请只读一个字。');
    } else {
      try {
        tone = detectTone(samples, expected);
      } catch {
        tone = unknown();
      }
    }
  }
  const output = { ...result, tone };
  if (tone.status === 'retry' && hasScore(result)) {
    output.score = Math.min(result.score, 69);
    output.feedback = tone.message;
  }
  try { output.qa = checkAudio(wav); } catch { /* Quality numbers stay on the server. */ }
  return output;
}

async function assessSpeech(wav, samples, word, sound, guide, config) {
  if (!hasSpeech(samples)) {
    return { noSpeech: true, feedback: '没有听清楚，请大声一点再说一次。' };
  }
  let warning = '';
  if (config && ['gemini', 'openai'].includes(config.provider)) {
    try {
      const result = await recognizeWithModel(wav, word, sound, guide, config);
      if (result.noSpeech) return { noSpeech: true, feedback: '没有听清楚，请大声一点再说一次。' };
      return result;
    } catch (error) {
      warning = `${error.name === 'TimeoutError' ? '大模型响应超时' : error.message}，已改用本地识别。`;
    }
  }
  if (!localRecognitionAvailable()) throw new Error(warning || '语音识别暂时不可用');
  const recognized = await recognizeLocal(samples);
  if (!recognized) return { noSpeech: true, feedback: '没有听清楚，请大声一点再说一次。', warning };
  return { ...compareSpeech(word, recognized, sound, guide), provider: 'local', warning };
}
