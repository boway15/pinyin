import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fail, nowIso, newId, sha, parse, transaction, INITIALS, DEFAULT_CHILD } from './families.mjs';
import { toWav, checkAudio, compressAudio, ffmpegAvailable } from './audio.mjs';
import { evaluateAudio, providerStatus } from './providers.mjs';
import { isClearResult } from './assessment.mjs';
import { applyPracticeDecision, effectiveStatus } from './practice-decision.mjs';
import { syllablesFor } from './syllables.mjs';
import { parsePinyin } from './pinyin-parts.mjs';
import {
  FINALS, TONES, advanceThresholds, independentAdvance, itemTarget, listeningStatus,
  parseTarget, recommendAdjustment, summarizeTarget, targetLabel,
} from './training-progress.mjs';
import { clockNow, compatiblePlanTargets, cyclePosition, recommendCycleGoals } from './training-cycle.mjs';
import {
  ROUTE_VERSION, STAGES as ROUTE_STAGES, normalizeStageInfo, practicePairs, practiceSentences,
  recommendStartStage, tonePracticeWords, wantsContrast,
} from './practice-route.mjs';
import {
  CARD_GROUP_SIZE, CARD_QUOTA_DEFAULT, CARD_QUOTA_SIZES, buildCardMain, cardGroupMeta, cardStagePool, normalizeCardQuota,
} from './card-main.mjs';

const { pinyin } = createRequire(import.meta.url)('pinyin-pro');
const DAY = 86400000;
const DAILY_SPEAK = 12;
const ERRORS = new Set(['substitution', 'omission', 'addition', 'distortion']);
const REVIEW = new Set(['correct', 'substitution', 'omission', 'addition', 'distortion', 'uncertain', 'alias']);
export const STAGES = ROUTE_STAGES;
export function soundEvalStatus({ scored = 0, correct = 0, errorCount = 0, stimulableCount = 0 } = {}) {
  if (errorCount) return stimulableCount > 0 && stimulableCount >= Math.ceil(errorCount / 2) ? 'stimulable' : 'needs_work';
  if (correct >= 2 && scored >= 2) return 'stable';
  return 'insufficient';
}
export function visibleEvalState(state) {
  if (state === 'hint') return 'repeat';
  return state || 'naming';
}
export function nextEvalState(state, verdict) {
  if (visibleEvalState(state) === 'repeat') return 'done';
  if (verdict === 'correct') return 'done';
  return 'repeat';
}
export function pendingReviewCount(records = []) {
  return records.filter((record) => !record.review && record.result?.verdict && record.result.verdict !== 'correct').length;
}
const DISCLAIMER = '本报告仅用于家庭练习参考，不是医学诊断。如有持续的发音困难，请咨询言语治疗师或医生。';
const LATE = ['z', 'c', 's', 'zh', 'ch', 'sh', 'r'];
const EARLY = ['b', 'p', 'm', 'd', 't', 'n'];
const MID = ['g', 'k', 'h', 'f', 'l', 'j', 'q', 'x'];
const ageNorm = (s) => EARLY.includes(s) ? 36 : MID.includes(s) ? 48 : 60;
const plain = (s) => String(s || '').toLowerCase().replace(/[üǖǘǚǜ]/g, 'v').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function initialOf(py) {
  const m = plain(py).match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])/);
  return m ? m[1] : '';
}
export function dayOf(value = new Date(clockNow())) {
  const d = new Date(value);
  const tz = process.env.APP_TIMEZONE || 'Asia/Shanghai';
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function envInt(name, fallback, min = 1) {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n >= min ? n : fallback;
}
const pct = (a, b) => b ? Math.round(a / b * 100) : null;
const UNSUITABLE = /骷髅|手铐|坦克|开垦|土坑|水坑|老乞丐|妖怪|鬼|死|杀|血|刀|枪|烟|酒|毒|坟|哭|疼|痛|病|女人|男人/;

export function createEvaluation({ db, dataDir, bank, library, families, history, itemIndex, setting, saveSetting }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS evaluations (
      id TEXT PRIMARY KEY,
      child_id TEXT NOT NULL,
      type TEXT NOT NULL,
      bank_version TEXT NOT NULL,
      engine_version TEXT NOT NULL,
      status TEXT NOT NULL,
      items_json TEXT NOT NULL,
      states_json TEXT NOT NULL,
      targets_json TEXT NOT NULL,
      listening_json TEXT NOT NULL DEFAULT '[]',
      report_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS evaluations_child ON evaluations(child_id);
    CREATE TABLE IF NOT EXISTS evaluation_items (
      id TEXT PRIMARY KEY,
      eval_id TEXT NOT NULL,
      child_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      stage TEXT NOT NULL,
      audio_file TEXT,
      qa_json TEXT,
      result_json TEXT,
      shadow_json TEXT,
      parent_review_json TEXT,
      starred INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS evaluation_items_eval ON evaluation_items(eval_id);
    CREATE INDEX IF NOT EXISTS evaluation_items_file ON evaluation_items(audio_file);
    CREATE TABLE IF NOT EXISTS training_plans (
      id TEXT PRIMARY KEY,
      child_id TEXT NOT NULL UNIQUE,
      target_sounds_json TEXT NOT NULL,
      current_stage_json TEXT NOT NULL,
      contrasts_json TEXT NOT NULL DEFAULT '{}',
      daily_goal INTEGER NOT NULL DEFAULT 12,
      card_quota INTEGER NOT NULL DEFAULT 32,
      source_eval_id TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS daily_tasks (
      id TEXT PRIMARY KEY,
      child_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      day TEXT NOT NULL,
      session_id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS daily_tasks_child ON daily_tasks(child_id, day);
    CREATE TABLE IF NOT EXISTS daily_card_tasks (
      id TEXT PRIMARY KEY,
      child_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      day TEXT NOT NULL,
      data_json TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS daily_card_tasks_child ON daily_card_tasks(child_id, day);
    CREATE TABLE IF NOT EXISTS daily_attempts (
      id TEXT PRIMARY KEY,
      daily_id TEXT NOT NULL,
      child_id TEXT NOT NULL,
      task_index INTEGER NOT NULL,
      sound TEXT NOT NULL,
      stage INTEGER NOT NULL,
      stage_key TEXT NOT NULL,
      word_id TEXT,
      text TEXT NOT NULL,
      attempt_id TEXT,
      verdict TEXT NOT NULL,
      result_json TEXT,
      prompted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS daily_attempts_child ON daily_attempts(child_id);
    CREATE TABLE IF NOT EXISTS training_cycles (
      id TEXT PRIMARY KEY,
      child_id TEXT NOT NULL,
      status TEXT NOT NULL,
      started_on TEXT NOT NULL,
      round_started_on TEXT NOT NULL,
      baseline_json TEXT,
      goals_json TEXT NOT NULL,
      reviews_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS training_cycles_child ON training_cycles(child_id);
    CREATE TABLE IF NOT EXISTS share_links (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      child_id TEXT NOT NULL,
      eval_id TEXT NOT NULL,
      include_audio INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cloud_usage (
      family_id TEXT NOT NULL,
      day TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(family_id, day)
    );
    CREATE TABLE IF NOT EXISTS retained_audio (
      attempt_id TEXT PRIMARY KEY,
      child_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS feedback (
      id TEXT PRIMARY KEY,
      family_id TEXT NOT NULL,
      child_id TEXT,
      rating INTEGER NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS usage_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      family_id TEXT NOT NULL,
      child_id TEXT,
      kind TEXT NOT NULL,
      ok INTEGER NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);
  const planColumns = db.prepare('PRAGMA table_info(training_plans)').all().map((column) => column.name);
  if (!planColumns.includes('card_quota')) {
    db.exec('ALTER TABLE training_plans ADD COLUMN card_quota INTEGER NOT NULL DEFAULT 32');
  }
  const evalColumns = db.prepare('PRAGMA table_info(evaluations)').all().map((column) => column.name);
  if (!evalColumns.includes('prompt_mode')) {
    db.exec("ALTER TABLE evaluations ADD COLUMN prompt_mode TEXT NOT NULL DEFAULT 'naming'");
  }
  db.exec("UPDATE evaluations SET prompt_mode = 'read' WHERE status = 'active' AND prompt_mode != 'read'");
  if (!setting('retention_started_at')) saveSetting('retention_started_at', nowIso());

  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const locks = new Set();
  const generations = new Map();
  const generation = (cid) => generations.get(cid) || 0;
  const retentionDays = () => envInt('AUDIO_RETENTION_DAYS', 90);
  const cloudLimit = () => envInt('CLOUD_DAILY_LIMIT', 60);

  function currentChild() {
    const cid = families.childId();
    if (!cid || !families.getChild(cid)) fail(409, '请先在家长中心创建孩子档案');
    return cid;
  }
  function requireConsent() {
    if (!families.family(families.familyId())?.consent_at) fail(403, '请先由监护人阅读并同意儿童语音练习隐私说明');
  }
  function alive(cid, gen) {
    return Boolean(one('SELECT id FROM children WHERE id = ?', cid)) && generation(cid) === gen;
  }
  function cloudUsage(fid = families.familyId()) {
    const used = one('SELECT count FROM cloud_usage WHERE family_id = ? AND day = ?', fid, dayOf())?.count || 0;
    return { used, limit: cloudLimit() };
  }
  function reserveCloud(fid) {
    const usage = cloudUsage(fid);
    if (usage.used >= usage.limit) return false;
    run(`INSERT INTO cloud_usage (family_id, day, count) VALUES (?, ?, 1)
      ON CONFLICT(family_id, day) DO UPDATE SET count = count + 1`, fid, dayOf());
    return true;
  }
  function event(kind, ok, duration = 0, c = families.maybeCtx()) {
    if (!c?.familyId) return;
    if (c.childId && !one('SELECT id FROM children WHERE id = ?', c.childId)) return;
    run('INSERT INTO usage_events (family_id, child_id, kind, ok, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      c.familyId, c.childId || null, kind, ok ? 1 : 0, Math.max(0, Math.round(duration || 0)), nowIso());
  }

  function audioReferenced(file) {
    return Boolean(one('SELECT 1 FROM attempts WHERE audio_file = ? UNION ALL SELECT 1 FROM evaluation_items WHERE audio_file = ?', file, file));
  }
  function removeFiles(files) {
    for (const file of new Set(files.filter(Boolean))) {
      if (path.basename(file) !== file || audioReferenced(file)) continue;
      try { fs.rmSync(path.join(dataDir, 'recordings', file), { force: true }); }
      catch (error) { console.error('无法删除录音文件：', error.message); }
    }
  }

  async function analyze(raw, item, stage, cid) {
    const c = families.ctx();
    const gen = generation(cid);
    const started = Date.now();
    let wav;
    try {
      wav = await toWav(raw);
    } catch (error) {
      event('audio', false, Date.now() - started);
      if (error.code === 'UNSUPPORTED_AUDIO') {
        const e = new Error(error.message);
        e.status = 415;
        throw e;
      }
      fail(error.code === 'AUDIO_BUSY' ? 503 : 422, error.message || '无法读取录音，请重新录制');
    }
    let qa;
    try { qa = checkAudio(wav); } catch (error) { fail(422, error.message); }
    if (!qa.ok) {
      event('audio_qa', false, Date.now() - started);
      return { retry: true, qa };
    }
    const f = families.family(c.familyId);
    const allowCloud = Boolean(f?.consent_at && f?.cloud_consent);
    const status = await providerStatus();
    const primary = status.providers[status.primary];
    let exceeded = false;
    if (allowCloud && status.primary !== 'local' && primary?.cloud && primary.available) {
      exceeded = !reserveCloud(c.familyId);
    }
    const [result, compressed] = await Promise.all([
      evaluateAudio(wav, item, { stage, allowCloud, cloudQuotaExceeded: exceeded }),
      compressAudio(wav), // compression below uses original browser audio when possible
    ]);
    if (!alive(cid, gen)) fail(409, '孩子的记录已删除，本次录音未保存');
    const id = newId();
    const stored = compressed || { buffer: wav, ext: 'wav' };
    const file = `ev-${id}.${stored.ext}`;
    return { id, file, stored, qa, result, gen, duration: Date.now() - started };
  }

  function persistAnalysis(fn, analysis) {
    const full = path.join(dataDir, 'recordings', analysis.file);
    fs.writeFileSync(full, analysis.stored.buffer);
    try {
      return transaction(db, fn);
    } catch (error) {
      fs.rmSync(full, { force: true });
      throw error;
    }
  }

  function ownedEval(id) {
    const row = one('SELECT * FROM evaluations WHERE id = ? AND child_id = ?', id, currentChild());
    if (!row) fail(404, '没有找到这次评测');
    return row;
  }
  function effective(row) {
    if (!row) return null;
    const result = parse(row.result_json, {});
    const review = parse(row.parent_review_json, null);
    if (review) return { verdict: review.verdict, detectedPhoneme: review.detectedPhoneme ?? null, reviewed: true };
    return { verdict: result.verdict || 'uncertain', detectedPhoneme: result.detectedPhoneme ?? null, reviewed: false };
  }
  function recordView(row) {
    return {
      id: row.id, itemId: row.item_id, stage: row.stage, createdAt: row.created_at,
      audioUrl: row.audio_file ? `/media/recordings/${row.audio_file}` : null,
      starred: Boolean(row.starred), qa: parse(row.qa_json, null),
      result: parse(row.result_json, null), shadow: parse(row.shadow_json, null),
      review: parse(row.parent_review_json, null), effective: effective(row),
    };
  }
  function itemResults(ev) {
    const items = parse(ev.items_json, []);
    const states = parse(ev.states_json, {});
    const rows = all('SELECT * FROM evaluation_items WHERE eval_id = ? ORDER BY created_at, rowid', ev.id);
    return items.map((item) => {
      const records = rows.filter((r) => r.item_id === item.id);
      const naming = records.filter((r) => r.stage === 'naming');
      const repeats = records.filter((r) => r.stage === 'repeat');
      const validNaming = naming[0] || null;
      return {
        item, state: visibleEvalState(states[item.id] || 'naming'),
        naming: effective(validNaming), repeat: effective(repeats[repeats.length - 1]),
        records: records.map(recordView),
      };
    });
  }

  function catalogSound(id) {
    return parseTarget(id)?.sound || id;
  }

  function pairsFor(sound, contrast = null) {
    const key = catalogSound(sound);
    const extra = practicePairs(sound);
    const list = [...(bank.minimalPairs?.[key] || []), ...extra];
    if (contrast) {
      const exact = list.filter((p) => p.contrast === catalogSound(contrast));
      if (exact.length) return exact;
      // Reverse pairs can also provide the requested contrast.
      const reverse = (bank.minimalPairs?.[catalogSound(contrast)] || []).filter((p) => p.contrast === key)
        .map((p) => ({ contrast: catalogSound(contrast), a: p.b, b: p.a }));
      if (reverse.length) return reverse;
    }
    return list;
  }
  function listeningQuestions(sound, contrast, count = 2, seed = 0) {
    const pairs = pairsFor(sound, contrast);
    if (!pairs.length) return [];
    return Array.from({ length: count }, (_, i) => {
      const pair = pairs[(seed + i) % pairs.length];
      const answer = (seed + i) % 2 === 0 ? 'a' : 'b';
      return {
        sound, contrast: pair.contrast,
        a: pair.a, b: pair.b, answer,
        exactContrast: !contrast || pair.contrast === contrast,
        done: false,
      };
    });
  }

  function patternsOf(results) {
    const groups = new Map();
    const add = (key, label, word, example) => {
      if (!groups.has(key)) groups.set(key, { key, label, words: new Set(), examples: new Set() });
      groups.get(key).words.add(word);
      groups.get(key).examples.add(example);
    };
    for (const r of results) {
      const n = r.naming;
      if (!n || !ERRORS.has(n.verdict)) continue;
      const t = r.item.targetSound, d = n.detectedPhoneme || '';
      const word = r.item.text, ex = `${t} → ${d || (n.verdict === 'omission' ? '省略' : '其他')}`;
      if (n.verdict === 'omission') { add('omission', '声母省略', word, ex); continue; }
      if (n.verdict === 'addition') { add('addition', '添加了额外的音', word, ex); continue; }
      if (n.verdict === 'distortion') { add('distortion', '发音方式需要关注', word, ex); continue; }
      if ({ g: 'd', k: 't' }[t] === d) add('fronting', '舌根音前化', word, ex);
      const aspiration = [['b','p'],['d','t'],['g','k'],['j','q'],['z','c'],['zh','ch']];
      if (aspiration.some(([a,b]) => (a === t && b === d) || (a === d && b === t))) add('aspiration', '送气与不送气混淆', word, ex);
      if ((t === 'n' && d === 'l') || (t === 'l' && d === 'n')) add('nasal', '边音与鼻音混淆', word, ex);
      if ({ z:'zh', c:'ch', s:'sh', zh:'z', ch:'c', sh:'s' }[t] === d) add('retroflex', '平翘舌混淆', word, ex);
      if (['s','f','sh','x','h'].includes(t) && ['d','t','b','p'].includes(d)) add('stopping', '擦音塞音化', word, ex);
    }
    return [...groups.values()].filter((g) => g.words.size >= 2)
      .map((g) => ({ key: g.key, label: g.label, words: [...g.words], examples: [...g.examples] }));
  }

  function buildReport(ev) {
    const child = families.getChild(ev.child_id);
    const results = itemResults(ev);
    const sounds = [];
    const observed = [];
    for (const result of results) {
      const target = itemTarget(result.item);
      if (target && !observed.some((item) => item.id === target.id)) observed.push(target);
    }
    for (const target of observed) {
      const sound = target.id;
      const list = results.filter((r) => itemTarget(r.item)?.id === target.id);
      if (!list.length) continue;
      const scored = list.filter((r) => r.naming && (r.naming.verdict === 'correct' || ERRORS.has(r.naming.verdict)));
      const correct = scored.filter((r) => r.naming.verdict === 'correct').length;
      const errors = scored.filter((r) => ERRORS.has(r.naming.verdict));
      const repeated = list.filter((r) => r.repeat && (r.repeat.verdict === 'correct' || ERRORS.has(r.repeat.verdict)));
      const repeatCorrect = repeated.filter((r) => r.repeat.verdict === 'correct').length;
      const stimulable = errors.filter((r) => r.repeat?.verdict === 'correct').length;
      const status = soundEvalStatus({
        scored: scored.length, correct, errorCount: errors.length, stimulableCount: stimulable,
      });
      const counts = {};
      for (const r of errors) if (r.naming.verdict === 'substitution' && r.naming.detectedPhoneme) {
        counts[r.naming.detectedPhoneme] = (counts[r.naming.detectedPhoneme] || 0) + 1;
      }
      const contrast = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      sounds.push({
        sound, kind: target.kind, label: targetLabel(target), status, total: list.length, scored: scored.length, correct,
        accuracy: pct(correct, scored.length), repeatScored: repeated.length, repeatCorrect,
        repeatAccuracy: pct(repeatCorrect, repeated.length), contrast,
        uncertain: list.filter((r) => !r.naming || r.naming.verdict === 'uncertain' || r.naming.verdict === 'alias').length,
      });
    }
    const screened = new Set(sounds.map((item) => item.sound));
    const unknown = [
      ...INITIALS.filter((sound) => !screened.has(sound)).map((sound) => ({ id: sound, label: targetLabel(sound), reason: '未评估' })),
      ...FINALS.filter((sound) => !screened.has(`final:${sound}`)).map((sound) => ({ id: `final:${sound}`, label: targetLabel(`final:${sound}`), reason: '未评估' })),
      ...TONES.filter((sound) => !screened.has(`tone:${sound}`)).map((sound) => ({ id: `tone:${sound}`, label: targetLabel(`tone:${sound}`), reason: '未评估' })),
    ];
    const records = results.flatMap((r) => r.records);
    const pendingReview = pendingReviewCount(records);
    const listening = parse(ev.listening_json, []);
    const listeningAnswered = listening.filter((q) => q.done && !q.skipped);
    const listeningBySound = {};
    for (const q of listening) {
      const sound = q.sound;
      if (!sound) continue;
      listeningBySound[sound] ||= { sound, total: 0, answered: 0, correct: 0, skipped: 0 };
      listeningBySound[sound].total++;
      if (q.skipped) listeningBySound[sound].skipped++;
      else if (q.done) {
        listeningBySound[sound].answered++;
        if (q.correct) listeningBySound[sound].correct++;
      }
    }
    const listeningSummary = {
      total: listening.length,
      answered: listeningAnswered.length,
      correct: listeningAnswered.filter((q) => q.correct).length,
      skipped: listening.filter((q) => q.skipped).length,
      sounds: Object.values(listeningBySound),
    };
    const therapist = child?.therapistTargets || [];
    const listeningWeak = new Set(Object.values(listeningBySound)
      .filter((s) => listeningStatus({ answered: s.answered, correct: s.correct }) === 'weak')
      .map((s) => s.sound));
    const candidates = new Set([
      ...therapist,
      ...sounds.filter((s) => ['stimulable','needs_work'].includes(s.status)).map((s) => s.sound),
      ...listeningWeak,
    ]);
    const rank = (sound) => {
      const s = sounds.find((x) => x.sound === sound);
      let score = 0;
      if (therapist.includes(sound)) score += 1000 - therapist.indexOf(sound);
      if (s?.status === 'stimulable') score += 100;
      if (listeningWeak.has(sound)) score += 40;
      score += Math.max(0, 72 - ageNorm(sound));
      if (child?.ageMonths != null && child.ageMonths < ageNorm(sound) && !therapist.includes(sound)) score -= 50;
      return score;
    };
    const readMode = promptModeOf(ev) === 'read';
    const recommended = [...candidates].sort((a, b) => rank(b) - rank(a)).slice(0, 2).map((sound) => {
      const s = sounds.find((x) => x.sound === sound);
      const listen = listeningBySound[sound];
      return {
        sound, contrast: s?.contrast || null,
        stage: recommendStartStage({ status: s?.status, listeningStatus: listeningWeak.has(sound) ? 'weak' : 'unknown' }),
        listen: listeningWeak.has(sound),
        reason: therapist.includes(sound) ? '家长或治疗师指定的目标音'
          : listeningWeak.has(sound) && !['stimulable','needs_work'].includes(s?.status)
            ? `听辨 ${listen.correct}/${listen.answered}，发音练习时加练分辨这个音`
            : s?.status === 'stimulable' ? '听过示范后能够读对，适合先减少提示'
            : s?.status === 'stable'
              ? (readMode ? '看字朗读已经比较稳定，可以从词语开始' : '自主命名已经比较稳定，可以从词语开始')
            : '先练习把这个音发出来',
      };
    });
    const notes = [];
    if (child?.ageMonths != null) {
      const developing = sounds.filter((s) => ['stimulable','needs_work'].includes(s.status) && child.ageMonths < ageNorm(s.sound)).map((s) => s.sound);
      if (developing.length) notes.push(`${developing.join('、')} 在这个年龄段可能仍在发展中，可以先观察，不必急于强化。年龄参考仅供参考。`);
    } else notes.push('补充孩子的出生年月后，报告可以提供年龄发展参考。');
    const dialect = child?.dialect || '';
    if (dialect && !['普通话','无','没有'].includes(dialect)) {
      notes.push(`家庭语言环境：${dialect}。部分方言会影响 n/l、平翘舌等发音，请结合孩子日常说话的语言环境判断。`);
    }
    if (listeningSummary.answered) {
      notes.push(`听辨答对 ${listeningSummary.correct}/${listeningSummary.answered} 题。听辨不稳时，建议先做“听一听，分一分”，再要求孩子自己发出这个音。`);
    }
    if (sounds.some((s) => s.status === 'insufficient')) {
      notes.push('有的声母有效样本不足两次，暂不判断为表现稳定。可以补测或做专项深测。');
    }
    if (pendingReview) {
      notes.push(`还有 ${pendingReview} 条录音需要家长回听复核。确认训练计划前，请先完成这些复核。`);
    }
    let comparison = null;
    const previous = all(`SELECT * FROM evaluations WHERE child_id = ? AND status = 'completed' AND type = ? AND id <> ? AND created_at <= ?
      ORDER BY created_at DESC, rowid DESC`, ev.child_id, ev.type, ev.id, ev.created_at);
    for (const prev of previous) {
      const pr = parse(prev.report_json, null);
      if (!pr) continue;
      const common = sounds.filter((s) => s.accuracy !== null && pr.sounds?.some((p) => p.sound === s.sound && p.accuracy !== null));
      if (!common.length) continue;
      const changes = common.map((s) => {
        const p = pr.sounds.find((x) => x.sound === s.sound);
        return { sound: s.sound, before: p.accuracy, after: s.accuracy, change: s.accuracy - p.accuracy, beforeStatus: p.status, afterStatus: s.status };
      });
      const before = Math.round(changes.reduce((n, c) => n + c.before, 0) / changes.length);
      const after = Math.round(changes.reduce((n, c) => n + c.after, 0) / changes.length);
      comparison = { evaluationId: prev.id, createdAt: prev.created_at, before, after, change: after - before, sounds: changes };
      break;
    }
    const scored = sounds.reduce((n, s) => n + s.scored, 0);
    const correct = sounds.reduce((n, s) => n + s.correct, 0);
    return {
      disclaimer: DISCLAIMER,
      generatedAt: nowIso(),
      groups: [
        ...(bank.groups || []),
        ...(bank.finalGroups || []).map((group) => ({ ...group, sounds: (group.sounds || []).map((sound) => `final:${sound}`) })),
        ...(bank.toneGroups || []).map((group) => ({ ...group, sounds: (group.sounds || []).map((sound) => `tone:${sound}`) })),
      ],
      sounds, unknown, patterns: patternsOf(results), notes, recommended, listening: listeningSummary,
      coverage: bank.coverage || null,
      summary: {
        total: results.length,
        completed: results.filter((r) => ['done','skipped'].includes(r.state)).length,
        skipped: results.filter((r) => r.state === 'skipped').length,
        scored, correct, accuracy: pct(correct, scored), pendingReview,
      },
      comparison,
      nextReviewAt: new Date(Date.parse(ev.finished_at || ev.created_at) + 14 * DAY).toISOString(),
    };
  }

  function refreshReport(id) {
    const ev = one('SELECT * FROM evaluations WHERE id = ?', id);
    if (!ev) return null;
    const report = buildReport(ev);
    if (ev.status === 'completed') run('UPDATE evaluations SET report_json = ? WHERE id = ?', JSON.stringify(report), id);
    return report;
  }

  function promptModeOf(ev) {
    return ev?.prompt_mode === 'read' ? 'read' : 'naming';
  }

  function summary(ev) {
    const items = parse(ev.items_json, []);
    const states = parse(ev.states_json, {});
    const report = parse(ev.report_json, null);
    return {
      id: ev.id, type: ev.type, status: ev.status, targets: parse(ev.targets_json, []),
      createdAt: ev.created_at, finishedAt: ev.finished_at, bankVersion: ev.bank_version,
      total: items.length,
      completed: items.filter((i) => ['done','skipped'].includes(states[i.id])).length,
      accuracy: report?.summary?.accuracy ?? null,
      recommended: report?.recommended?.map((r) => r.sound) || [],
      promptMode: promptModeOf(ev),
    };
  }

  function sessionView(ev) {
    const items = parse(ev.items_json, []);
    const states = parse(ev.states_json, {});
    const index = items.findIndex((i) => !['done','skipped'].includes(states[i.id]));
    let current = null;
    if (ev.status === 'active' && index >= 0) {
      const i = items[index];
      const state = visibleEvalState(states[i.id] || 'naming');
      current = {
        id: i.id, index, segment: i.segment || 1, state,
        imageUrl: i.imageUrl || null, emoji: i.emoji || '🌼',
        text: i.text, pinyin: i.pinyin, audioId: i.id,
      };
    }
    const listening = parse(ev.listening_json, []);
    return {
      ...summary(ev), current, segments: bank.segments || [],
      listening: listening.map((q, i) => ({ ...q, index: i })), prompts: bank.prompts || {},
    };
  }

  function finishEvaluation(id) {
    const ev = one('SELECT * FROM evaluations WHERE id = ?', id);
    if (!ev || ev.status === 'completed') return ev;
    const now = nowIso();
    run("UPDATE evaluations SET status = 'completed', finished_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    const report = refreshReport(id);
    let listening = parse(ev.listening_json, []);
    if (ev.type === 'deep' && !listening.length) {
      const targets = parse(ev.targets_json, []);
      for (const sound of targets) {
        const s = report.sounds.find((x) => x.sound === sound);
        listening.push(...listeningQuestions(sound, s?.contrast || null, 2, 0));
      }
      run('UPDATE evaluations SET listening_json = ? WHERE id = ?', JSON.stringify(listening), id);
    }
    return one('SELECT * FROM evaluations WHERE id = ?', id);
  }

  function saveState(ev, itemId, state) {
    const states = parse(ev.states_json, {});
    states[itemId] = state;
    run('UPDATE evaluations SET states_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(states), nowIso(), ev.id);
  }
  function finishIfDone(id) {
    const ev = one('SELECT * FROM evaluations WHERE id = ?', id);
    const states = parse(ev.states_json, {});
    if (parse(ev.items_json, []).every((i) => ['done','skipped'].includes(states[i.id]))) return finishEvaluation(id);
    return ev;
  }

  function validateSounds(sounds, max = 21) {
    const parsed = Array.isArray(sounds) ? sounds.map(parseTarget) : [];
    if (!parsed.length || parsed.length > max || parsed.some((item) => !item)) {
      fail(400, `请选择 1～${max} 个目标音`);
    }
    return [...new Set(parsed.map((item) => item.id))];
  }

  function itemsForTargets(pack, targets) {
    return targets.flatMap((id) => {
      const target = parseTarget(id);
      if (!target) return [];
      return bank.items.filter((item) => item.pack === pack && itemTarget(item)?.id === target.id);
    });
  }

  async function createEval(body) {
    const cid = currentChild();
    requireConsent();
    const type = body.type || 'quick';
    if (!['quick','deep','retest','full','verify'].includes(type)) fail(400, '评测类型无效');
    const targets = body.sounds?.length ? validateSounds(body.sounds, type === 'deep' || type === 'verify' ? 4 : 61) : [];
    if (type === 'deep' && !targets.length) fail(400, '请选择需要专项评测的目标音');
    const active = all("SELECT * FROM evaluations WHERE child_id = ? AND status = 'active' AND type = ? ORDER BY created_at DESC", cid, type);
    const existing = active.find((e) => JSON.stringify(parse(e.targets_json, [])) === JSON.stringify(targets));
    if (existing && !body.restart) return sessionView(existing);
    let selected;
    if (type === 'quick') selected = bank.items.filter((i) => i.pack === 'quick_screen_v1');
    else if (type === 'full') {
      selected = [
        ...bank.items.filter((i) => i.pack === 'quick_screen_v1'),
        ...bank.items.filter((i) => i.pack === 'full_screen_final_v1'),
        ...bank.items.filter((i) => i.pack === 'full_screen_tone_v1'),
      ];
    } else if (type === 'verify') {
      const wanted = targets.length ? targets : compatiblePlanTargets(getCycle(cid)?.goals?.map((g) => g.id) || getPlan(cid)?.targets || []);
      selected = wanted.flatMap((id) => {
        const target = parseTarget(id);
        const pack = target?.kind === 'final' ? 'verify_final_v1' : target?.kind === 'tone' ? 'verify_tone_v1' : 'verify_initial_v1';
        return bank.items.filter((i) => i.pack === pack && itemTarget(i)?.id === id);
      });
    } else if (type === 'deep') {
      selected = targets.flatMap((id) => {
        const target = parseTarget(id);
        if (target?.kind === 'initial') return bank.items.filter((i) => i.pack === 'deep_probe_v1' && i.targetSound === target.sound);
        const pack = target?.kind === 'tone' ? 'verify_tone_v1' : 'verify_final_v1';
        return bank.items.filter((i) => i.pack === pack && itemTarget(i)?.id === id);
      });
    } else if (targets.length) {
      selected = targets.flatMap((id) => {
        const target = parseTarget(id);
        if (target?.kind === 'final') return bank.items.filter((i) => i.pack === 'retest_final_v1' && itemTarget(i)?.id === id);
        if (target?.kind === 'tone') return bank.items.filter((i) => i.pack === 'retest_tone_v1' && itemTarget(i)?.id === id);
        return bank.items.filter((i) => i.pack === 'retest_v1' && i.targetSound === target?.sound);
      });
    } else {
      const cycle = getCycle(cid);
      const goals = compatiblePlanTargets(cycle?.goals?.map((g) => g.id) || []);
      selected = goals.length ? goals.flatMap((id) => {
        const target = parseTarget(id);
        if (target?.kind === 'final') return bank.items.filter((i) => i.pack === 'retest_final_v1' && itemTarget(i)?.id === id);
        if (target?.kind === 'tone') return bank.items.filter((i) => i.pack === 'retest_tone_v1' && itemTarget(i)?.id === id);
        return bank.items.filter((i) => i.pack === 'retest_v1' && i.targetSound === target?.sound && i.primary);
      }) : bank.items.filter((i) => i.pack === 'retest_v1' && i.primary);
    }
    if (!selected.length) fail(503, '评测题库暂时不可用');
    selected = selected.map((i, index) => ({ ...i, segment: Math.floor(index / 7) + 1 }));
    const status = await providerStatus();
    if (!families.getChild(cid)) fail(409, '孩子档案已删除');
    const id = newId(), now = nowIso();
    const engine = `${status.primary}:${status.providers[status.primary]?.modelVersion || 'unknown'}`;
    run(`INSERT INTO evaluations (id, child_id, type, bank_version, engine_version, status, items_json, states_json, targets_json, prompt_mode, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, '{}', ?, 'read', ?, ?)`,
      id, cid, type, String(bank.version || '1'), engine, JSON.stringify(selected), JSON.stringify(targets), now, now);
    return sessionView(one('SELECT * FROM evaluations WHERE id = ?', id));
  }

  async function locked(key, fn) {
    if (locks.has(key)) fail(409, '上一段录音还在处理中，请稍等');
    locks.add(key);
    try { return await fn(); } finally { locks.delete(key); }
  }

  async function submitEvaluation(req, url, id, readBody) {
    return locked(`eval:${id}`, async () => {
      const ev = ownedEval(id);
      requireConsent();
      if (ev.status !== 'active') fail(409, '这次评测已经结束');
      const itemId = url.searchParams.get('itemId');
      const stage = url.searchParams.get('stage');
      const items = parse(ev.items_json, []);
      const states = parse(ev.states_json, {});
      const item = items.find((i) => !['done','skipped'].includes(states[i.id]));
      if (!item || item.id !== itemId) fail(409, '评测进度已更新，请重新打开评测');
      const state = visibleEvalState(states[item.id] || 'naming');
      const expected = state === 'repeat' ? 'repeat' : 'naming';
      if (stage !== expected) fail(409, '评测步骤已更新，请重新打开评测');
      const raw = await readBody(req);
      if (!raw.length) fail(400, '没有录到声音');
      const a = await analyze(raw, item, stage, ev.child_id);
      if (a.retry) return { status: 'retry_qa', qa: a.qa, message: a.qa.message };
      const latest = one('SELECT * FROM evaluations WHERE id = ?', id);
      if (!latest || latest.status !== 'active') fail(409, '评测状态已变更，本次录音未保存');
      const { shadow, ...result } = a.result;
      const next = nextEvalState(state, result.verdict);
      persistAnalysis(() => {
        run(`INSERT INTO evaluation_items (id, eval_id, child_id, item_id, stage, audio_file, qa_json, result_json, shadow_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          a.id, id, ev.child_id, item.id, stage, a.file, JSON.stringify(a.qa), JSON.stringify(result),
          shadow ? JSON.stringify(shadow) : null, nowIso());
        saveState(latest, item.id, next);
        event('evaluation_audio', true, a.duration);
      }, a);
      return { status: 'saved', evaluation: sessionView(finishIfDone(id)) };
    });
  }

  function getPlan(cid) {
    const row = one('SELECT * FROM training_plans WHERE child_id = ?', cid);
    if (!row) return null;
    const rawStages = parse(row.current_stage_json, {});
    const stages = {};
    let migrated = false;
    for (const [id, info] of Object.entries(rawStages)) {
      const next = normalizeStageInfo(info || {});
      stages[id] = next;
      if (info?.route !== ROUTE_VERSION || Number(info?.stage) !== next.stage) migrated = true;
    }
    if (migrated) {
      run('UPDATE training_plans SET current_stage_json = ? WHERE id = ?', JSON.stringify(stages), row.id);
      run("UPDATE daily_tasks SET status = 'replaced' WHERE child_id = ? AND status = 'active'", cid);
      run("UPDATE daily_card_tasks SET status = 'replaced' WHERE child_id = ? AND status = 'active'", cid);
    }
    return {
      id: row.id, targets: parse(row.target_sounds_json, []),
      stages, contrasts: parse(row.contrasts_json, {}),
      dailyGoal: DAILY_SPEAK, cardQuota: normalizeCardQuota(row.card_quota),
      sourceEvalId: row.source_eval_id, updatedAt: row.updated_at,
    };
  }

  function librarySound(id) {
    return parseTarget(id)?.sound || id;
  }

  function attemptPromptState(row) {
    const daily = one('SELECT data_json FROM daily_tasks WHERE id = ?', row.daily_id);
    const task = parse(daily?.data_json, null)?.tasks?.[row.task_index];
    if (!task) return null;
    if (row.prompted) return true;
    if (task.independent) return false;
    return true;
  }

  function mastery(cid, sound, stageInfo) {
    const stage = stageInfo?.stage || 1;
    const key = stageInfo?.key || '';
    const rows = all('SELECT * FROM daily_attempts WHERE child_id = ? AND sound = ? AND stage_key = ? ORDER BY created_at, rowid', cid, sound, key);
    const first = new Map();
    for (const r of rows) {
      if (!['correct','substitution','omission','addition','distortion'].includes(r.verdict)) continue;
      const k = `${r.daily_id}:${r.task_index}`;
      if (!first.has(k)) first.set(k, { ...r, promptedState: attemptPromptState(r) });
    }
    const list = [...first.values()];
    const independent = list.filter((r) => r.promptedState === false);
    const days = [...new Set(independent.map((r) => dayOf(r.created_at)))].sort();
    const words = new Set(independent.map((r) => r.text));
    const correct = independent.filter((r) => r.verdict === 'correct').length;
    const prompted = list.filter((r) => r.promptedState !== false).length;
    const accuracy = pct(correct, independent.length);
    const novelSuccess = independent.some((r) => r.verdict === 'correct' && parse(one('SELECT data_json FROM daily_tasks WHERE id = ?', r.daily_id)?.data_json, null)?.tasks?.[r.task_index]?.role === 'novel');
    const nextDayUnprompted = days.length >= 2 && independent.some((r) => r.verdict === 'correct' && dayOf(r.created_at) === days[days.length - 1]);
    const advance = independentAdvance({
      days: days.length, materials: words.size, independentAttempts: independent.length,
      independentAccuracy: accuracy || 0, promptedAttempts: prompted, novelSuccess, nextDayUnprompted,
    });
    return {
      stage, label: STAGES[stage - 1], days: days.length, words: words.size,
      attempts: independent.length, accuracy, promptRate: pct(prompted, list.length),
      independentAccuracy: accuracy, promptedAttempts: prompted,
      ready: advance.ready, advanceReason: advance.reason, thresholds: advanceThresholds(),
    };
  }

  function planView(cid) {
    const plan = getPlan(cid);
    if (!plan) return null;
    return {
      ...plan,
      dailyGoal: DAILY_SPEAK,
      cardQuota: normalizeCardQuota(plan.cardQuota),
      mastery: Object.fromEntries(plan.targets.map((s) => [s, mastery(cid, s, plan.stages[s])])),
    };
  }

  function savePlan(body) {
    const cid = currentChild();
    requireConsent();
    const targets = validateSounds(body.targets, 4);
    const old = getPlan(cid);
    let report = null;
    if (body.sourceEvalId) {
      const ev = ownedEval(String(body.sourceEvalId));
      report = buildReport(ev);
      if (report.summary.pendingReview > 0) fail(409, '请先回听并复核非常规结果，再确认训练计划');
    }
    const stages = {}, contrasts = {};
    for (const s of targets) {
      const requested = body.stages?.[s];
      if (requested !== undefined && (!Number.isInteger(requested) || requested < 1 || requested > 6)) fail(400, '练习阶段无效');
      const previous = old?.stages[s] ? normalizeStageInfo(old.stages[s]) : null;
      const recommended = report?.sounds.find((x) => x.sound === s);
      const stage = requested || previous?.stage || recommendStartStage({ status: recommended?.status }) || 1;
      const listen = Boolean(previous?.listen || report?.recommended?.find((item) => item.sound === s)?.listen);
      const contrast = Boolean(previous?.contrast || recommended?.contrast || wantsContrast(s, previous || {}, recommended?.contrast));
      stages[s] = previous && previous.stage === stage
        ? { ...previous, listen, contrast }
        : { stage, key: newId(), startedAt: nowIso(), route: ROUTE_VERSION, listen, contrast };
      contrasts[s] = recommended?.contrast || old?.contrasts[s] || null;
    }
    let cardQuota = old ? normalizeCardQuota(old.cardQuota) : CARD_QUOTA_DEFAULT;
    if (body.cardQuota !== undefined) {
      const size = Number(body.cardQuota);
      if (!CARD_QUOTA_SIZES.includes(size)) fail(400, '每个音每天主练数量无效');
      cardQuota = size;
    }
    const id = newId();
    const previous = old ? one("SELECT * FROM daily_tasks WHERE child_id = ? AND day = ? AND plan_id = ? AND status <> 'replaced' ORDER BY created_at DESC, rowid DESC LIMIT 1",
      cid, dayOf(), old.id) : null;
    const previousData = previous ? parse(previous.data_json, { tasks: [], listening: [] }) : null;
    const kept = (previousData?.tasks || []).filter((task) => task.done);
    const previousCard = one("SELECT * FROM daily_card_tasks WHERE child_id = ? AND day = ? AND status <> 'replaced' ORDER BY created_at DESC, rowid DESC LIMIT 1",
      cid, dayOf());
    const previousCardData = previousCard ? parse(previousCard.data_json, null) : null;
    transaction(db, () => {
      run('DELETE FROM training_plans WHERE child_id = ?', cid);
      run(`INSERT INTO training_plans (id, child_id, target_sounds_json, current_stage_json, contrasts_json, daily_goal, card_quota, source_eval_id, updated_at)
        VALUES (?, ?, ?, ?, ?, 12, ?, ?, ?)`, id, cid, JSON.stringify(targets), JSON.stringify(stages), JSON.stringify(contrasts),
        cardQuota, body.sourceEvalId || null, nowIso());
      // Keep finished words from today. Unfinished items are rebuilt for the new plan.
      run("UPDATE daily_tasks SET status = 'replaced' WHERE child_id = ? AND day = ? AND status <> 'replaced'", cid, dayOf());
      run("UPDATE daily_card_tasks SET status = 'replaced' WHERE child_id = ? AND day = ? AND status <> 'replaced'", cid, dayOf());
    });
    ensureCycle(cid, targets, body.sourceEvalId || null);
    const saved = getPlan(cid);
    persistCardMain(cid, saved, previousCardData);
    if (kept.length) {
      createDaily(cid, saved, null, {
        tasks: kept,
        listening: previousData.listening || [],
        shortages: [],
      });
    }
    return planView(cid);
  }

  function getCycle(cid) {
    const row = one("SELECT * FROM training_cycles WHERE child_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1", cid);
    if (!row) return null;
    return {
      id: row.id, status: row.status, startedOn: row.started_on, roundStartedOn: row.round_started_on,
      baseline: parse(row.baseline_json, null), goals: parse(row.goals_json, []),
      reviews: parse(row.reviews_json, []), updatedAt: row.updated_at,
    };
  }

  function ensureCycle(cid, targets, sourceEvalId) {
    const today = dayOf();
    const goals = targets.map((id, index) => ({
      id, role: index === 0 ? 'primary' : index === 1 ? 'lift' : 'maintain', label: targetLabel(id),
    }));
    const existing = getCycle(cid);
    if (existing) {
      run('UPDATE training_cycles SET goals_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(goals), nowIso(), existing.id);
      return getCycle(cid);
    }
    let baseline = null;
    if (sourceEvalId) {
      const ev = one('SELECT * FROM evaluations WHERE id = ? AND child_id = ?', sourceEvalId, cid);
      if (ev) baseline = { evaluationId: ev.id, type: ev.type, finishedAt: ev.finished_at, report: buildReport(ev) };
    }
    const id = newId();
    run(`INSERT INTO training_cycles (id, child_id, status, started_on, round_started_on, baseline_json, goals_json, reviews_json, created_at, updated_at)
      VALUES (?, ?, 'active', ?, ?, ?, ?, '[]', ?, ?)`,
      id, cid, today, today, baseline ? JSON.stringify(baseline) : null, JSON.stringify(goals), nowIso(), nowIso());
    return getCycle(cid);
  }

  function collectSamples(cid) {
    const samples = [];
    for (const ev of all("SELECT * FROM evaluations WHERE child_id = ? AND status = 'completed'", cid)) {
      for (const result of itemResults(ev)) {
        const naming = result.records.filter((r) => r.stage === 'naming');
        const first = naming[0];
        if (!first) continue;
        samples.push({
          ...itemTarget(result.item),
          targetSound: result.item.targetSound, targetKind: result.item.targetKind || 'initial',
          text: result.item.text, verdict: first.effective?.verdict, prompted: false,
          stage: 'naming', day: dayOf(first.createdAt), key: `${ev.id}:${result.item.id}:naming`,
          reviewed: Boolean(first.review), level: 'word',
        });
        for (const extra of naming.slice(1)) {
          samples.push({
            targetSound: result.item.targetSound, targetKind: result.item.targetKind || 'initial',
            text: result.item.text, verdict: extra.effective?.verdict, prompted: true,
            stage: 'naming', day: dayOf(extra.createdAt), key: `${ev.id}:${result.item.id}:naming`, retry: true,
          });
        }
        if (result.repeat) {
          samples.push({
            targetSound: result.item.targetSound, targetKind: result.item.targetKind || 'initial',
            text: result.item.text, verdict: result.repeat.verdict, prompted: true,
            stage: 'repeat', day: dayOf(ev.finished_at || ev.created_at), key: `${ev.id}:${result.item.id}:repeat`,
          });
        }
      }
    }
    const firstDaily = new Map();
    for (const row of all('SELECT * FROM daily_attempts WHERE child_id = ? ORDER BY created_at, rowid', cid)) {
      const key = `${row.daily_id}:${row.task_index}`;
      const prompted = attemptPromptState(row);
      const task = parse(one('SELECT data_json FROM daily_tasks WHERE id = ?', row.daily_id)?.data_json, null)?.tasks?.[row.task_index];
      const sample = {
        targetSound: parseTarget(row.sound)?.sound || row.sound,
        targetKind: parseTarget(row.sound)?.kind || 'initial',
        text: row.text, verdict: row.verdict, prompted, stage: 'daily',
        day: dayOf(row.created_at), key, level: task?.item?.level || 'word',
        novel: task?.role === 'novel', delayed: false, stageNo: row.stage,
      };
      if (!firstDaily.has(key)) {
        firstDaily.set(key, true);
        samples.push(sample);
      } else samples.push({ ...sample, retry: true });
    }
    return samples;
  }

  function collectListening(cid) {
    const rows = [];
    const push = (question) => {
      const target = parseTarget(question.sound) || parseTarget(`initial:${question.sound}`);
      rows.push({
        sound: target?.sound || question.sound,
        targetId: target?.id || question.sound,
        done: Boolean(question.done),
        skipped: Boolean(question.skipped),
        correct: Boolean(question.correct),
      });
    };
    for (const ev of all("SELECT listening_json FROM evaluations WHERE child_id = ? AND status = 'completed'", cid)) {
      for (const question of parse(ev.listening_json, [])) push(question);
    }
    for (const daily of all('SELECT data_json FROM daily_tasks WHERE child_id = ?', cid)) {
      for (const question of parse(daily.data_json, {}).listening || []) push(question);
    }
    return rows;
  }

  function markDelayed(samples) {
    const firstDay = new Map();
    for (const sample of samples) {
      if (sample.retry || sample.prompted !== false || !sample.day) continue;
      const id = itemTarget(sample)?.id;
      if (!id) continue;
      if (!firstDay.has(id) || sample.day < firstDay.get(id)) firstDay.set(id, sample.day);
    }
    for (const sample of samples) {
      const id = itemTarget(sample)?.id;
      sample.delayed = Boolean(id && sample.prompted === false && sample.day && firstDay.get(id) && sample.day > firstDay.get(id));
    }
    return samples;
  }

  function abilityProfile(cid) {
    const samples = markDelayed(collectSamples(cid));
    const listening = collectListening(cid);
    const ids = new Set([
      ...INITIALS, ...FINALS.map((sound) => `final:${sound}`), ...TONES.map((sound) => `tone:${sound}`),
    ]);
    for (const sample of samples) {
      const target = itemTarget(sample);
      if (target) ids.add(target.id);
    }
    const targets = [...ids].map((id) => summarizeTarget(id, samples, listening)).filter((item) => item.level > 0 || item.evidence.evaluated);
    const unknown = [...ids].filter((id) => !targets.some((item) => item.target?.id === id)).map((id) => ({ id, label: targetLabel(id) }));
    return { targets, unknown, lifeSamples: false };
  }

  function cycleView(cid) {
    const plan = getPlan(cid);
    const cycle = getCycle(cid);
    const today = dayOf();
    if (!cycle) {
      return {
        cycle: null, needsParentConfirm: Boolean(plan),
        plan, profile: abilityProfile(cid),
        recommendation: recommendCycleGoals({
          therapist: families.getChild(cid)?.therapistTargets || [],
          evidence: abilityProfile(cid).targets.map((item) => ({ id: item.target.id, status: item.level >= 5 ? 'stable' : item.level >= 2 ? 'stimulable' : 'needs_work' })),
          unknown: abilityProfile(cid).unknown.map((item) => item.id),
        }),
      };
    }
    const position = cyclePosition(cycle.startedOn, today);
    const profile = abilityProfile(cid);
    const suggestions = (cycle.goals || []).map((goal) => {
      const summary = profile.targets.find((item) => item.target?.id === goal.id) || summarizeTarget(goal.id, []);
      return { goal, summary, suggestion: recommendAdjustmentSafe(summary, position.daysIntoRound) };
    });
    const nextRetestDay = position.round * 14;
    const baselineSounds = cycle.baseline?.report?.sounds || [];
    const comparable = (cycle.goals || []).map((goal) => {
      const before = baselineSounds.find((item) => item.sound === goal.id);
      const after = profile.targets.find((item) => item.target?.id === goal.id);
      return {
        id: goal.id,
        label: goal.label || targetLabel(goal.id),
        baselineAccuracy: before?.accuracy ?? null,
        currentIndependent: after?.evidence?.independentFirst || null,
      };
    });
    return {
      cycle: { ...cycle, ...position, today },
      needsParentConfirm: false,
      plan, profile, suggestions, comparable,
      retestDue: position.retestDue,
      daysUntilRetest: position.retestDue ? 0 : Math.max(0, nextRetestDay - position.dayIndex),
      summaryDue: position.summaryDue,
      summary: position.summaryDue ? {
        week: 12,
        goals: cycle.goals,
        reviews: cycle.reviews,
        comparable,
        note: '12 周只触发周期摘要，不会自动升级或结项。请家长对照基线和本轮独立表现决定巩固、调整或开启下一轮。',
      } : null,
      baselineNote: cycle.baseline ? '已保存本轮基线。' : '没有完整基线时，从家长确认当天开始观察，不会补造以前的成绩。',
    };
  }

  function recommendAdjustmentSafe(summary, daysIntoRound) {
    return recommendAdjustment(summary, { daysIntoRound });
  }

  function normalizePractice(w, sound) {
    if (!w) return null;
    const text = w.level === 'syllable' ? w.speak : w.text;
    if (!text) return null;
    const chars = [...text];
    let py = String(w.pinyin || '');
    if (w.level === 'syllable' || py.split(/\s+/).length !== chars.length) {
      const generated = pinyin(text.replace(/[^\p{Script=Han}]/gu, ''), { type: 'array', toneType: 'symbol' });
      if (w.level === 'syllable') py = w.pinyin || generated.join(' ');
      else py = generated.join(' ');
    }
    const target = parseTarget(sound) || { id: sound, kind: 'initial', sound };
    const key = target.sound;
    let index = Number.isInteger(w.targetIndex) ? w.targetIndex : chars.indexOf(w.mark);
    if (index < 0) {
      const ps = py.split(/\s+/);
      index = Math.max(0, chars.findIndex((ch, i) => {
        const parsed = parsePinyin(ps[i] || '');
        if (target.kind === 'final') return parsed.final === key;
        if (target.kind === 'tone') return String(ps[i] || '').length > 0;
        return initialOf(ps[i]) === key;
      }));
    }
    return {
      id: w.id, text, pinyin: py, sound: target.id, targetSound: key, targetKind: target.kind,
      targetIndex: index, emoji: w.emoji || null, imageUrl: w.imageUrl || null,
      level: w.level || 'word',
    };
  }

  const evalTexts = new Set((bank.items || []).map((i) => i.text));
  const coreIds = new Set((library.words || []).filter((w) => !String(w.id).startsWith('extra')).map((w) => w.id));
  function practiceWords(sound) {
    const target = parseTarget(sound);
    const key = target?.sound || sound;
    const seen = new Set();
    if (target?.kind === 'tone') {
      return tonePracticeWords(key)
        .filter((item) => !evalTexts.has(item.text))
        .map((item) => ({ ...item, pinyin: pinyin(item.text, { toneType: 'symbol' }) }));
    }
    return library.words.filter((w) => {
      if (w.sound !== key || !w.text || seen.has(w.text) || evalTexts.has(w.text) || UNSUITABLE.test(w.text)) return false;
      if ([...w.text].length < 2) return false;
      seen.add(w.text);
      return true;
    });
  }

  function cardTargets(plan) {
    return plan.targets.map((sound) => {
      const stage = plan.stages[sound]?.stage || 1;
      const extraSentences = (bank.sentences?.[catalogSound(sound)] || []).map((item) => ({
        ...item, sound, level: 'sentence',
      }));
      const pool = cardStagePool(library, sound, stage, evalTexts, UNSUITABLE, { sentences: extraSentences });
      const shortage = (stage >= 5 && !pool.some((item) => item.level === 'sentence'))
        ? '还没有短句材料，今天先用词语练习。'
        : null;
      return { sound, stage, stageKey: plan.stages[sound]?.key || '', pool, shortage };
    });
  }

  function cardMainView(row) {
    if (!row) return null;
    const data = parse(row.data_json, { sounds: [] });
    const sounds = (data.sounds || []).map((item) => {
      const total = (item.wordIds || []).length;
      const done = (item.doneIds || []).length;
      return { ...item, total, done, ...cardGroupMeta(total, done) };
    });
    return {
      id: row.id,
      day: row.day,
      quota: normalizeCardQuota(data.quota),
      groupSize: CARD_GROUP_SIZE,
      sounds,
      doneSounds: sounds.filter((item) => item.total > 0 && item.done >= item.total).length,
      totalSounds: sounds.length,
    };
  }

  function persistCardMain(cid, plan, previous) {
    if (!plan) return null;
    const day = dayOf();
    const built = buildCardMain({
      day, planId: plan.id, quota: plan.cardQuota, targets: cardTargets(plan), previous,
    });
    const id = newId();
    run(`INSERT INTO daily_card_tasks (id, child_id, plan_id, day, data_json, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?)`, id, cid, plan.id, day, JSON.stringify(built), nowIso());
    return one('SELECT * FROM daily_card_tasks WHERE id = ?', id);
  }

  function ensureCardMain(cid, plan) {
    if (!plan) return null;
    const day = dayOf();
    const active = one("SELECT * FROM daily_card_tasks WHERE child_id = ? AND day = ? AND status = 'active' ORDER BY created_at DESC, rowid DESC LIMIT 1",
      cid, day);
    if (active && active.plan_id === plan.id) {
      const data = parse(active.data_json, { sounds: [] });
      const same = data.quota === plan.cardQuota
        && (data.sounds || []).length === plan.targets.length
        && plan.targets.every((sound) => {
          const rec = (data.sounds || []).find((item) => item.sound === sound);
          return rec && rec.stage === plan.stages[sound]?.stage && rec.stageKey === (plan.stages[sound]?.key || '');
        });
      if (same) return active;
      run("UPDATE daily_card_tasks SET status = 'replaced' WHERE id = ?", active.id);
      return persistCardMain(cid, plan, data);
    }
    const previousRow = one("SELECT * FROM daily_card_tasks WHERE child_id = ? AND day = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
      cid, day);
    return persistCardMain(cid, plan, previousRow ? parse(previousRow.data_json, null) : null);
  }

  function createDaily(cid, plan, existingRow = null, carried = null) {
    const day = dayOf();
    const previousDays = all('SELECT COUNT(*) n FROM daily_tasks WHERE child_id = ?', cid)[0].n;
    const seed = carried || (existingRow ? parse(existingRow.data_json, { tasks: [], listening: [], shortages: [] }) : null);
    const latest = new Map();
    const counts = new Map();
    for (const r of all(`SELECT a.id, a.word_id, a.mark, a.created_at, s.result, rv.observation, rv.parent_score FROM attempts a
      JOIN sessions se ON se.id = a.session_id
      LEFT JOIN assessments s ON s.attempt_id = a.id AND s.audio_file = a.audio_file
      LEFT JOIN attempt_reviews rv ON rv.attempt_id = a.id
      WHERE se.child_id = ? ORDER BY a.created_at, a.rowid`, cid)) {
      counts.set(r.word_id, (counts.get(r.word_id) || 0) + 1);
      const stored = parse(r.result, null);
      const word = itemIndex.get(r.word_id) || library.words.find((item) => item.id === r.word_id) || null;
      const assessment = stored?.decision?.version === 1 && word
        ? applyPracticeDecision(stored, word, { id: word.sound, kind: 'initial' }, r.observation)
        : stored;
      const status = effectiveStatus({
        mark: r.mark, parentScore: r.parent_score, assessment, observation: r.observation,
      });
      if (status === 'good') latest.set(r.word_id, 'good');
      else if (status === 'review') latest.set(r.word_id, 'review');
      else if (status === 'legacy' && assessment && isClearResult(assessment)) latest.set(r.word_id, 'good');
    }
    for (const r of all('SELECT word_id, verdict FROM daily_attempts WHERE child_id = ? ORDER BY created_at, rowid', cid)) {
      if (r.verdict === 'correct') latest.set(r.word_id, 'good');
      else if (ERRORS.has(r.verdict)) latest.set(r.word_id, 'review');
      else if (r.verdict === 'uncertain') latest.delete(r.word_id);
    }
    const chosen = new Set((seed?.tasks || []).map((task) => task.item?.text).filter(Boolean));
    const tasks = [...(seed?.tasks || [])];
    const add = (item, sound, role, stage) => {
      if (!item || chosen.has(item.text)) return false;
      chosen.add(item.text);
      const m = mastery(cid, sound, plan.stages[sound]);
      const independent = role === 'novel' || role === 'warmup' || role === 'review' || stage >= 2;
      tasks.push({
        kind: 'speak', role, sound, stage, stageKey: plan.stages[sound]?.key || '',
        item, independent, done: false, tries: 0, verdict: null, helped: false,
      });
      return true;
    };
    const ordered = (list) => [...list].sort((a, b) => (counts.get(a.id) || 0) - (counts.get(b.id) || 0));
    const take = (list, sound, role, stage) => {
      for (const w of list) {
        const n = normalizePractice(w, sound);
        if (add(n, sound, role, stage)) return true;
      }
      return false;
    };

    // Warm up with a previously mastered word, preferably from a different sound.
    let warmed = Boolean(seed);
    const shortages = [...(seed?.shortages || [])];
    const listening = [...(seed?.listening || [])];
    if (!seed) {
      const mastered = library.words.filter((w) => latest.get(w.id) === 'good' && INITIALS.includes(w.sound) && !evalTexts.has(w.text) && !UNSUITABLE.test(w.text));
      for (const w of mastered) if (take([w], w.sound, 'warmup', plan.stages[w.sound]?.stage || 4)) { warmed = true; break; }
      if (!warmed) {
        const recent = all("SELECT report_json FROM evaluations WHERE child_id = ? AND status = 'completed' ORDER BY created_at DESC LIMIT 1", cid)[0];
        const stable = parse(recent?.report_json, null)?.sounds?.find((s) => s.status === 'stable')?.sound;
        const sound = stable || plan.targets[0];
        warmed = take(ordered(practiceWords(sound)), sound, 'warmup', plan.stages[sound]?.stage || 4);
      }
      if (!warmed) {
        for (const s of plan.targets) if (take(practiceWords(s), s, 'warmup', plan.stages[s]?.stage || 4)) { warmed = true; break; }
      }
      if (!warmed) shortages.push('热身材料不足，没有用无关的音来补齐。');

      const main = plan.targets[previousDays % plan.targets.length];
      for (const s of plan.targets) {
        if (listening.length >= 2) break;
        if (plan.stages[s].listen || plan.contrasts[s] || wantsContrast(s, plan.stages[s], plan.contrasts[s])) {
          listening.push(...listeningQuestions(s, plan.contrasts[s], plan.targets.length > 1 ? 1 : 2, previousDays));
        }
      }
      if (!listening.length && (plan.stages[main]?.listen || plan.contrasts[main])) {
        listening.push(...listeningQuestions(main, plan.contrasts[main], 2, previousDays));
      }
    }

    function pool(sound) {
      const stage = plan.stages[sound].stage;
      const words = ordered(practiceWords(sound));
      const syllables = syllablesFor(librarySound(sound)).filter((s) => !UNSUITABLE.test(s.speak || '') && !evalTexts.has(s.speak));
      const pairs = pairsFor(sound, plan.contrasts[sound]).map((p) => ({ ...p.a, sound, level: 'word', targetIndex: 0, contrast: p.contrast }))
        .filter((p) => p.text && !evalTexts.has(p.text));
      const sentences = [
        ...(bank.sentences?.[catalogSound(sound)] || []),
        ...practiceSentences(sound),
      ].map((s) => ({ ...s, sound, level: 'sentence' }));
      if (stage === 1) {
        const g = library.guides[librarySound(sound)];
        const guide = g ? [{ id: g.audioId, text: g.char, pinyin: g.pinyin, sound, level: 'syllable', targetIndex: 0 }] : [];
        return [...guide, ...syllables, ...words];
      }
      if (stage === 2 || stage === 3) return [...ordered(syllables), ...words];
      if (stage >= 5) {
        if (!sentences.length) shortages.push(`${targetLabel(sound)} 还没有短句材料，今天先用词语练习。`);
        return [...ordered(sentences), ...words];
      }
      if (stage === 4) {
        const position = (w) => {
          const n = normalizePractice(w, sound);
          const len = [...n.text].length;
          return n.targetIndex === 0 ? 0 : n.targetIndex === len - 1 ? 1 : 2;
        };
        const days = mastery(cid, sound, plan.stages[sound]).days;
        const preferred = Math.min(2, days);
        const ranked = [...words].sort((a, b) => Math.abs(position(a) - preferred) - Math.abs(position(b) - preferred));
        return wantsContrast(sound, plan.stages[sound], plan.contrasts[sound]) ? [...ordered(pairs), ...ranked] : ranked;
      }
      return words;
    }

    const pools = new Map();
    const poolFor = (sound) => {
      if (!pools.has(sound)) pools.set(sound, pool(sound));
      return pools.get(sound);
    };
    const coreAdded = new Map();
    const addCore = (sound) => {
      const stage = plan.stages[sound].stage;
      const ok = take(poolFor(sound), sound, 'core', stage) || take(practiceWords(sound), sound, 'core', stage);
      if (ok) coreAdded.set(sound, (coreAdded.get(sound) || 0) + 1);
      return ok;
    };
    const fillCore = (limit) => {
      let progressed = true;
      while (tasks.length < limit && progressed) {
        progressed = false;
        for (let i = 0; i < plan.targets.length; i++) {
          if (tasks.length >= limit) break;
          const sound = plan.targets[(previousDays + i) % plan.targets.length];
          if (addCore(sound)) progressed = true;
        }
      }
    };
    if (seed) {
      fillCore(DAILY_SPEAK);
      const data = {
        tasks: tasks.slice(0, DAILY_SPEAK),
        listening: listening.slice(0, 2),
        shortages,
        speakLimit: DAILY_SPEAK,
      };
      const unfinished = data.tasks.some((task) => !task.done) || data.listening.some((question) => !question.done);
      if (existingRow) {
        transaction(db, () => {
          run('UPDATE daily_tasks SET data_json = ?, status = ?, finished_at = ? WHERE id = ?',
            JSON.stringify(data), unfinished ? 'active' : existingRow.status, unfinished ? null : existingRow.finished_at, existingRow.id);
          if (unfinished) run('UPDATE sessions SET finished_at = NULL, end_status = NULL WHERE id = ?', existingRow.session_id);
          run('UPDATE sessions SET sounds = ?, word_ids = ? WHERE id = ?',
            JSON.stringify([...new Set(data.tasks.map((task) => task.sound))]),
            JSON.stringify(data.tasks.map((task) => task.item.id)), existingRow.session_id);
        });
        return one('SELECT * FROM daily_tasks WHERE id = ?', existingRow.id);
      }
      const id = newId(), sessionId = newId(), now = nowIso();
      transaction(db, () => {
        run('INSERT INTO sessions (id, created_at, sounds, word_ids, level, child_id) VALUES (?, ?, ?, ?, ?, ?)',
          sessionId, now, JSON.stringify([...new Set(data.tasks.map((task) => task.sound))]),
          JSON.stringify(data.tasks.map((task) => task.item.id)), 'word', cid);
        run(`INSERT INTO daily_tasks (id, child_id, plan_id, day, session_id, data_json, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, id, cid, plan.id, day, sessionId, JSON.stringify(data), unfinished ? 'active' : 'completed', now);
      });
      return one('SELECT * FROM daily_tasks WHERE id = ?', id);
    }
    // Leave room for one novel item and one review item.
    fillCore(Math.max(plan.targets.length + (warmed ? 1 : 0), DAILY_SPEAK - 2));
    for (const sound of plan.targets) {
      if (!coreAdded.get(sound)) shortages.push(`${targetLabel(sound)} 的练习材料不足，没有用无关词语补齐。`);
    }
    const novelSound = plan.targets[0];
    if (novelSound && !take(ordered(practiceWords(novelSound)), novelSound, 'novel', plan.stages[novelSound]?.stage || 4)) {
      shortages.push(`${targetLabel(novelSound)} 缺少陌生材料，今天先不做独立迁移判断。`);
    }
    const review = [...latest].filter(([, v]) => v === 'review').map(([id]) => itemIndex.get(id))
      .filter((w) => w && plan.targets.some((id) => librarySound(id) === w.sound || id === w.sound) && !evalTexts.has(w.text) && !UNSUITABLE.test(w.text || ''));
    let reviewed = false;
    for (const w of review) {
      if (take([w], w.sound, 'review', plan.stages[w.sound].stage)) { reviewed = true; break; }
    }
    if (!reviewed) {
      for (const s of plan.targets) if (take(ordered(practiceWords(s)), s, 'review', plan.stages[s].stage)) break;
    }
    fillCore(DAILY_SPEAK);
    if (!tasks.length) fail(503, '暂时没有可用的练习内容');
    const id = newId(), sessionId = newId(), now = nowIso();
    const data = { tasks: tasks.slice(0, DAILY_SPEAK), listening: listening.slice(0, 2), shortages, speakLimit: DAILY_SPEAK };
    transaction(db, () => {
      run('INSERT INTO sessions (id, created_at, sounds, word_ids, level, child_id) VALUES (?, ?, ?, ?, ?, ?)',
        id === sessionId ? newId() : sessionId, now, JSON.stringify([...new Set(tasks.map((t) => t.sound))]),
        JSON.stringify(tasks.map((t) => t.item.id)), 'word', cid);
      run(`INSERT INTO daily_tasks (id, child_id, plan_id, day, session_id, data_json, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`, id, cid, plan.id, day, sessionId, JSON.stringify(data), now);
    });
    return one('SELECT * FROM daily_tasks WHERE id = ?', id);
  }

  function dailyView(row) {
    if (!row) return null;
    const data = parse(row.data_json, { tasks: [], listening: [] });
    return {
      id: row.id, day: row.day, status: row.status, sessionId: row.session_id,
      tasks: data.tasks, listening: data.listening, shortages: data.shortages || [],
      completed: data.tasks.filter((t) => t.done && !t.skipped).length,
      spoken: data.tasks.filter((t) => t.done && !t.skipped).length,
      skipped: data.tasks.filter((t) => t.skipped).length,
      total: data.tasks.length,
      prompts: bank.prompts || {},
    };
  }
  function todayDaily(cid, create = true) {
    let plan = getPlan(cid);
    if (!plan) {
      const child = families.getChild(cid);
      if (create && child?.therapistTargets?.length && families.family(families.familyId())?.consent_at) {
        savePlan({ targets: child.therapistTargets });
        plan = getPlan(cid);
      }
    }
    if (!plan) return null;
    const row = one("SELECT * FROM daily_tasks WHERE child_id = ? AND day = ? AND plan_id = ? AND status <> 'replaced' ORDER BY created_at DESC, rowid DESC LIMIT 1",
      cid, dayOf(), plan.id);
    if (row) {
      const data = parse(row.data_json, { tasks: [], listening: [] });
      const started = (data.tasks || []).some((task) => task.done || task.tries || task.helped)
        || (data.listening || []).some((question) => question.done);
      const short = !(Number(data.speakLimit) >= DAILY_SPEAK) && (data.tasks || []).length < DAILY_SPEAK;
      if (create && short) {
        if (row.status === 'active' && !started) {
          run("UPDATE daily_tasks SET status = 'replaced' WHERE id = ?", row.id);
          return createDaily(cid, plan);
        }
        return createDaily(cid, plan, row);
      }
      return row;
    }
    return create ? createDaily(cid, plan) : null;
  }
  function insertHelpVerify(data, task) {
    if ((data.tasks || []).some((item) => item.role === 'verify' && item.sound === task.sound)) return;
    const target = parseTarget(task.sound);
    const pack = target?.kind === 'final' ? 'verify_final_v1' : target?.kind === 'tone' ? 'verify_tone_v1' : 'verify_initial_v1';
    const used = new Set((data.tasks || []).map((item) => item.item?.text).filter(Boolean));
    const item = bank.items.find((entry) => entry.pack === pack && itemTarget(entry)?.id === task.sound && !used.has(entry.text));
    if (!item) {
      data.shortages = [...(data.shortages || []), `${targetLabel(task.sound)} 缺少另一道无提示验证材料。`];
      return;
    }
    const verify = {
      kind: 'speak', role: 'verify', sound: task.sound, stage: task.stage, stageKey: task.stageKey || '',
      item: { ...item, sound: task.sound, level: item.level || 'word' },
      independent: true, done: false, tries: 0, verdict: null, helped: false,
    };
    const index = data.tasks.indexOf(task);
    data.tasks.splice(index + 1, 0, verify);
    if (data.tasks.length > DAILY_SPEAK) {
      const dropAt = [...data.tasks].map((entry, i) => ({ entry, i })).reverse()
        .find(({ entry }) => !entry.done && entry !== task && entry.role !== 'verify')?.i;
      if (dropAt != null) data.tasks.splice(dropAt, 1);
    }
  }

  function ownedDaily(id) {
    const row = one('SELECT * FROM daily_tasks WHERE id = ? AND child_id = ?', id, currentChild());
    if (!row) fail(404, '没有找到今天的练习');
    return row;
  }
  function writeDaily(row, data) {
    const done = data.tasks.every((t) => t.done) && data.listening.every((q) => q.done);
    const status = done ? 'completed' : row.status === 'replaced' ? 'replaced' : 'active';
    const finished = done ? (row.finished_at || nowIso()) : null;
    run('UPDATE daily_tasks SET data_json = ?, status = ?, finished_at = ? WHERE id = ?', JSON.stringify(data), status, finished, row.id);
    if (done) run("UPDATE sessions SET finished_at = ?, end_status = 'completed' WHERE id = ?", finished, row.session_id);
  }

  async function submitDaily(req, url, id, readBody) {
    return locked(`daily:${id}`, async () => {
      const row = ownedDaily(id);
      requireConsent();
      if (row.status === 'replaced') fail(409, '练习计划已更新，请返回首页');
      const index = Number(url.searchParams.get('index'));
      const data = parse(row.data_json, {});
      const task = Number.isInteger(index) ? data.tasks[index] : null;
      if (!task) fail(400, '练习内容无效');
      if (task.done) fail(409, '这个词已经练完了');
      const raw = await readBody(req);
      if (!raw.length) fail(400, '没有录到声音');
      const a = await analyze(raw, task.item, 'repeat', row.child_id);
      if (a.retry) return { status: 'retry_qa', qa: a.qa, message: a.qa.message };
      const latest = one('SELECT * FROM daily_tasks WHERE id = ?', id);
      if (!latest || latest.status === 'replaced') fail(409, '练习计划已更新，本次录音未保存');
      const current = parse(latest.data_json, {});
      const t = current.tasks[index];
      const { shadow, ...result } = a.result;
      const attemptId = newId(), now = nowIso();
      persistAnalysis(() => {
        run('INSERT INTO attempts (id, session_id, word_id, created_at, audio_file) VALUES (?, ?, ?, ?, ?)',
          attemptId, latest.session_id, t.item.id, now, a.file);
        run(`INSERT INTO daily_attempts (id, daily_id, child_id, task_index, sound, stage, stage_key, word_id, text, attempt_id, verdict, result_json, prompted, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          a.id, id, row.child_id, index, t.sound, t.stage, t.stageKey, t.item.id, t.item.text, attemptId,
          result.verdict, JSON.stringify(result), url.searchParams.get('prompted') === '1' ? 1 : 0, now);
        t.tries += 1;
        t.verdict = result.verdict;
        t.lastAttemptId = attemptId;
        writeDaily(latest, current);
        event('daily_audio', true, a.duration);
      }, a);
      history.saveSession(latest.session_id);
      const guide = library.guides[t.sound] || {};
      let hint = null;
      if (result.verdict !== 'correct') {
        if (t.tries === 1) hint = { level: 1, text: '慢慢听一遍，再试一次吧。' };
        else if (t.tries === 2) hint = { level: 2, text: guide.tip || '看看口形，慢慢说。' };
        else hint = { level: 3, text: '可以先练一个简单的音，或者明天再练。' };
      }
      return { status: 'saved', verdict: result.verdict, hint, daily: dailyView(one('SELECT * FROM daily_tasks WHERE id = ?', id)) };
    });
  }

  function deleteEvaluation(id) {
    const files = all('SELECT audio_file FROM evaluation_items WHERE eval_id = ?', id).map((r) => r.audio_file);
    transaction(db, () => {
      run('DELETE FROM evaluation_items WHERE eval_id = ?', id);
      run('DELETE FROM share_links WHERE eval_id = ?', id);
      run('DELETE FROM evaluations WHERE id = ?', id);
      run('UPDATE training_plans SET source_eval_id = NULL WHERE source_eval_id = ?', id);
    });
    removeFiles(files);
  }

  function deleteChild(cid, keepProfile = false) {
    const files = [
      ...all('SELECT a.audio_file FROM attempts a JOIN sessions s ON s.id = a.session_id WHERE s.child_id = ?', cid), 
      ...all('SELECT audio_file FROM evaluation_items WHERE child_id = ?', cid),
    ].map((r) => r.audio_file);
    transaction(db, () => {
      const attempts = 'SELECT a.id FROM attempts a JOIN sessions s ON s.id = a.session_id WHERE s.child_id = ?';
      for (const table of ['assessments','attempt_reviews','assessment_errors']) {
        run(`DELETE FROM ${table} WHERE attempt_id IN (${attempts})`, cid);
      }
      for (const table of ['session_reports','session_notes']) {
        run(`DELETE FROM ${table} WHERE session_id IN (SELECT id FROM sessions WHERE child_id = ?)`, cid);
      }
      run('DELETE FROM attempts WHERE session_id IN (SELECT id FROM sessions WHERE child_id = ?)', cid);
      run('DELETE FROM sessions WHERE child_id = ?', cid);
      for (const table of ['evaluation_items','evaluations','training_plans','training_cycles','daily_tasks','daily_card_tasks','daily_attempts','share_links','child_progress','retained_audio','feedback','usage_events']) {
        run(`DELETE FROM ${table} WHERE child_id = ?`, cid);
      }
      if (cid === DEFAULT_CHILD) saveSetting('legacy_browser_migrated', '1');
      if (cid === DEFAULT_CHILD) run("DELETE FROM settings WHERE key = 'hospital_progress'");
      if (!keepProfile) {
        run('DELETE FROM children WHERE id = ?', cid);
        run('UPDATE auth_tokens SET child_id = NULL WHERE child_id = ?', cid);
      }
    });
    generations.set(cid, generation(cid) + 1);
    removeFiles(files);
  }

  function cleanup() {
    const cutoff = Date.now() - retentionDays() * DAY;
    const started = Date.parse(setting('retention_started_at')) || Date.now();
    // Give recordings created before this upgrade a full retention period after migration.
    const files = [];
    transaction(db, () => {
      for (const r of all('SELECT id, audio_file, created_at FROM evaluation_items WHERE audio_file IS NOT NULL AND starred = 0')) {
        if (Date.parse(r.created_at) < cutoff) {
          files.push(r.audio_file);
          run('UPDATE evaluation_items SET audio_file = NULL WHERE id = ?', r.id);
        }
      }
      for (const r of all(`SELECT a.id, a.audio_file, a.created_at FROM attempts a
        WHERE a.audio_file IS NOT NULL AND NOT EXISTS (SELECT 1 FROM retained_audio k WHERE k.attempt_id = a.id)`)) {
        if (Math.max(Date.parse(r.created_at) || 0, started) < cutoff) {
          files.push(r.audio_file);
          run('UPDATE attempts SET audio_file = NULL WHERE id = ?', r.id);
          run('UPDATE assessments SET audio_file = ? WHERE attempt_id = ?', '', r.id);
        }
      }
      run('DELETE FROM auth_tokens WHERE expires_at <= ?', Date.now());
      run('DELETE FROM usage_events WHERE created_at < ?', new Date(Date.now() - 180 * DAY).toISOString());
    });
    removeFiles(files);
  }

  function validationStats(cid = null) {
    const rows = cid
      ? all('SELECT result_json, shadow_json, parent_review_json FROM evaluation_items WHERE child_id = ?', cid)
      : all('SELECT result_json, shadow_json, parent_review_json FROM evaluation_items');
    const engines = {};
    for (const row of rows) {
      const review = parse(row.parent_review_json, null);
      for (const result of [parse(row.result_json, null), parse(row.shadow_json, null)]) {
        if (!result) continue;
        const name = result.engine?.provider || 'unknown';
        const e = engines[name] ||= { total: 0, uncertain: 0, reviewed: 0, agreed: 0, humanErrors: 0, detectedErrors: 0, humanCorrect: 0, falseErrors: 0 };
        e.total++;
        if (result.verdict === 'uncertain') e.uncertain++;
        if (!review || review.verdict === 'uncertain' || review.verdict === 'alias') continue;
        e.reviewed++;
        if (review.verdict === result.verdict) e.agreed++;
        if (ERRORS.has(review.verdict)) {
          e.humanErrors++;
          if (ERRORS.has(result.verdict)) e.detectedErrors++;
        }
        if (review.verdict === 'correct') {
          e.humanCorrect++;
          if (ERRORS.has(result.verdict)) e.falseErrors++;
        }
      }
    }
    for (const e of Object.values(engines)) {
      e.uncertainRate = pct(e.uncertain, e.total);
      e.agreementRate = pct(e.agreed, e.reviewed);
      e.errorDetectionRate = pct(e.detectedErrors, e.humanErrors);
      e.falseErrorRate = pct(e.falseErrors, e.humanCorrect);
    }
    return engines;
  }

  function adminMetrics() {
    const ev = one("SELECT COUNT(*) total, SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) completed FROM evaluations");
    const since = new Date(Date.now() - 7 * DAY).toISOString();
    const practice = all(`SELECT s.child_id, a.created_at FROM attempts a JOIN sessions s ON s.id = a.session_id
      WHERE a.created_at >= ? AND (a.mark IS NULL OR a.mark <> 'skip')`, since);
    const days = new Map();
    for (const p of practice) {
      if (!days.has(p.child_id)) days.set(p.child_id, new Set());
      days.get(p.child_id).add(dayOf(p.created_at));
    }
    const events = all("SELECT ok, duration_ms FROM usage_events WHERE kind IN ('evaluation_audio','daily_audio','audio') AND created_at >= ?", since);
    const durations = events.filter((e) => e.ok).map((e) => e.duration_ms).sort((a,b) => a-b);
    return {
      families: one('SELECT COUNT(*) n FROM families').n,
      children: one('SELECT COUNT(*) n FROM children').n,
      evaluations: { total: ev.total, completed: ev.completed || 0, completionRate: pct(ev.completed || 0, ev.total) },
      practice: {
        activeChildren: days.size,
        averageDays: days.size ? Number(([...days.values()].reduce((n, s) => n + s.size, 0) / days.size).toFixed(1)) : 0,
      },
      audio: {
        total: events.length, successRate: pct(events.filter((e) => e.ok).length, events.length),
        p95Ms: durations.length ? durations[Math.min(durations.length - 1, Math.ceil(durations.length * .95) - 1)] : null,
      },
      engines: validationStats(),
      feedback: all('SELECT rating, message, created_at FROM feedback ORDER BY created_at DESC LIMIT 50'),
    };
  }

  function validShare(token) {
    if (!/^[a-f0-9]{64}$/.test(token || '')) fail(404, '分享链接无效或已过期');
    const row = one(`SELECT s.* FROM share_links s JOIN children c ON c.id = s.child_id
      JOIN families f ON f.id = c.family_id WHERE s.token_hash = ? AND f.disabled = 0`, sha(token));
    if (!row || row.revoked_at || row.expires_at <= Date.now()) fail(404, '分享链接无效或已过期');
    return row;
  }

  async function handlePublic(req, res, url, { json, sendFile }) {
    const m = url.pathname.match(/^\/api\/shared\/([a-f0-9]+)(?:\/audio\/([a-f0-9]+))?$/);
    if (!m) return false;
    if (!['GET','HEAD'].includes(req.method)) fail(405, '分享报告只能查看');
    const share = validShare(m[1]);
    const ev = one('SELECT * FROM evaluations WHERE id = ? AND child_id = ?', share.eval_id, share.child_id);
    if (!ev) fail(404, '分享链接无效或已过期');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (m[2]) {
      if (!share.include_audio) fail(404, '没有分享录音');
      const r = one('SELECT audio_file FROM evaluation_items WHERE id = ? AND eval_id = ?', m[2], ev.id);
      if (!r?.audio_file) fail(404, '录音不存在或已清理');
      sendFile(req, res, path.join(dataDir, 'recordings', r.audio_file));
      return true;
    }
    const report = buildReport(ev);
    json(res, 200, {
      evaluation: summary(ev), report, expiresAt: new Date(share.expires_at).toISOString(),
      items: itemResults(ev).map((r) => ({
        item: { id: r.item.id, text: r.item.text, pinyin: r.item.pinyin, targetSound: r.item.targetSound, position: r.item.position },
        state: r.state, naming: r.naming, repeat: r.repeat,
        records: share.include_audio ? r.records.filter((x) => x.audioUrl).map((x) => ({
          id: x.id, stage: x.stage, effective: x.effective,
          audioUrl: `/api/shared/${m[1]}/audio/${x.id}`,
        })) : [],
      })),
    });
    return true;
  }

  function exportChild(cid) {
    const child = families.getChild(cid);
    const sessions = all('SELECT * FROM sessions WHERE child_id = ? ORDER BY created_at', cid);
    const attempts = all(`SELECT a.*, s.result AS assessment_json, r.parent_score, r.note AS parent_note
      FROM attempts a JOIN sessions se ON se.id = a.session_id
      LEFT JOIN assessments s ON s.attempt_id = a.id
      LEFT JOIN attempt_reviews r ON r.attempt_id = a.id
      WHERE se.child_id = ? ORDER BY a.created_at`, cid);
    return {
      exportedAt: nowIso(), child,
      progress: all('SELECT scope, key, value_json, updated_at FROM child_progress WHERE child_id = ?', cid)
        .map((r) => ({ scope: r.scope, key: r.key, value: parse(r.value_json), updatedAt: r.updated_at })),
      sessions,
      attempts: attempts.map((a) => ({ ...a, audioUrl: a.audio_file ? `/media/recordings/${a.audio_file}` : null })), 
      notes: all('SELECT n.* FROM session_notes n JOIN sessions s ON s.id = n.session_id WHERE s.child_id = ?', cid),
      evaluations: all('SELECT * FROM evaluations WHERE child_id = ? ORDER BY created_at', cid).map((e) => ({
        ...summary(e), report: buildReport(e), items: itemResults(e),
      })),
      plan: planView(cid),
      dailyTasks: all('SELECT * FROM daily_tasks WHERE child_id = ? ORDER BY created_at', cid),
      dailyAttempts: all('SELECT * FROM daily_attempts WHERE child_id = ? ORDER BY created_at', cid),
    };
  }

  async function handle(req, res, url, { json, readBody }) {
    const p = url.pathname, method = req.method;
    const body = () => families.readJson(req, readBody);
    const reply = (data) => { json(res, 200, data); return true; };

    if (p === '/api/admin/metrics' && method === 'GET') {
      if (!families.ctx().isAdmin) fail(403, '只有管理员可以查看');
      return reply(adminMetrics());
    }
    if (p === '/api/privacy/export' && method === 'GET') {
      const cid = currentChild();
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="child-records-${dayOf()}.json"`,
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(exportChild(cid), null, 2));
      return true;
    }
    if (p === '/api/privacy/audio' && method === 'GET') {
      const cid = currentChild();
      const practice = all(`SELECT a.id, a.word_id, a.created_at, a.audio_file,
        CASE WHEN k.attempt_id IS NULL THEN 0 ELSE 1 END AS starred
        FROM attempts a JOIN sessions s ON s.id = a.session_id
        LEFT JOIN retained_audio k ON k.attempt_id = a.id
        WHERE s.child_id = ? AND a.audio_file IS NOT NULL ORDER BY a.created_at DESC LIMIT 100`, cid);
      const ev = all(`SELECT i.*, e.items_json FROM evaluation_items i JOIN evaluations e ON e.id = i.eval_id
        WHERE i.child_id = ? AND i.audio_file IS NOT NULL ORDER BY i.created_at DESC LIMIT 100`, cid);
      return reply({
        retentionDays: retentionDays(),
        items: [
          ...practice.map((a) => ({ id: a.id, kind: 'practice', text: itemIndex.get(a.word_id)?.speak || itemIndex.get(a.word_id)?.text || a.word_id,
            createdAt: a.created_at, audioUrl: `/media/recordings/${a.audio_file}`, starred: Boolean(a.starred) })), 
          ...ev.map((a) => ({ id: a.id, kind: 'evaluation', text: parse(a.items_json, []).find((i) => i.id === a.item_id)?.text || a.item_id,
            createdAt: a.created_at, audioUrl: `/media/recordings/${a.audio_file}`, starred: Boolean(a.starred) })), 
        ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      });
    }
    if (p === '/api/privacy/audio' && method === 'POST') {
      const cid = currentChild(), b = await body();
      const id = String(b.id || '');
      if (b.kind === 'evaluation') {
        const r = one('SELECT * FROM evaluation_items WHERE id = ? AND child_id = ?', id, cid);
        if (!r) fail(404, '没有找到录音');
        if (b.action === 'delete') {
          run('UPDATE evaluation_items SET audio_file = NULL, starred = 0 WHERE id = ?', id);
          removeFiles([r.audio_file]);
        } else if (b.action === 'star') run('UPDATE evaluation_items SET starred = ? WHERE id = ?', b.starred ? 1 : 0, id);
        else fail(400, '操作无效');
      } else if (b.kind === 'practice') {
        const r = one('SELECT a.* FROM attempts a JOIN sessions s ON s.id = a.session_id WHERE a.id = ? AND s.child_id = ?', id, cid);
        if (!r) fail(404, '没有找到录音');
        if (b.action === 'delete') {
          transaction(db, () => {
            run('UPDATE attempts SET audio_file = NULL WHERE id = ?', id);
            run('DELETE FROM retained_audio WHERE attempt_id = ?', id);
          });
          removeFiles([r.audio_file]);
          history.saveSession(r.session_id);
        } else if (b.action === 'star') {
          if (b.starred) run('INSERT OR IGNORE INTO retained_audio (attempt_id, child_id, created_at) VALUES (?, ?, ?)', id, cid, nowIso());
          else run('DELETE FROM retained_audio WHERE attempt_id = ?', id);
        } else fail(400, '操作无效');
      } else fail(400, '录音类型无效');
      return reply({ ok: true });
    }
    if (p === '/api/feedback' && method === 'POST') {
      const b = await body();
      const rating = Number(b.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, '请选择 1～5 分');
      families.rateLimit(`feedback:${families.familyId()}`, 10);
      run('INSERT INTO feedback (id, family_id, child_id, rating, message, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        newId(), families.familyId(), families.childId(), rating, String(b.message || '').trim().slice(0, 1000), nowIso());
      return reply({ ok: true });
    }
    if (p === '/api/events' && method === 'POST') {
      const b = await body();
      if (!['recording_error','upload_error'].includes(b.kind)) fail(400, '事件类型无效');
      families.rateLimit(`events:${families.familyId()}`, 60);
      event(b.kind, false, 0);
      return reply({ ok: true });
    }

    if (p === '/api/evaluations' && method === 'GET') {
      const cid = currentChild();
      return reply({ evaluations: all('SELECT * FROM evaluations WHERE child_id = ? ORDER BY created_at DESC, rowid DESC', cid).map(summary) });
    }
    if (p === '/api/evaluations' && method === 'POST') return reply(await createEval(await body()));

    const em = p.match(/^\/api\/evaluations\/([a-f0-9]+)(?:\/(audio|action|report|finish|delete|review|share|listening))?$/);
    if (em) {
      const [, id, action] = em;
      const ev = ownedEval(id);
      if (!action && method === 'GET') return reply(sessionView(ev));
      if (action === 'audio' && method === 'POST') return reply(await submitEvaluation(req, url, id, readBody));
      if (action === 'report' && method === 'GET') {
        return reply({
          evaluation: summary(ev), child: families.getChild(ev.child_id),
          report: buildReport(ev), items: itemResults(ev),
          shares: all('SELECT id, include_audio, expires_at, revoked_at, created_at FROM share_links WHERE eval_id = ? ORDER BY created_at DESC', id),
        });
      }
      if (action === 'action' && method === 'POST') {
        const b = await body();
        return reply(await locked(`eval:${id}`, async () => {
          const latest = ownedEval(id);
          if (latest.status !== 'active') fail(409, '这次评测已经结束');
          const items = parse(latest.items_json, []), states = parse(latest.states_json, {});
          const item = items.find((i) => !['done','skipped'].includes(states[i.id]));
          if (!item || item.id !== b.itemId) fail(409, '评测进度已更新');
          const state = visibleEvalState(states[item.id] || 'naming');
          let next;
          if (b.action === 'skip') next = 'skipped';
          else if (b.action === 'unknown') next = state === 'naming' ? 'repeat' : 'done';
          else if (b.action === 'repeat') {
            if (state === 'repeat') fail(409, '当前已经是跟读步骤');
            next = 'repeat';
          } else fail(400, '操作无效');
          saveState(latest, item.id, next);
          return { evaluation: sessionView(finishIfDone(id)) };
        }));
      }
      if (action === 'finish' && method === 'POST') {
        return reply(await locked(`eval:${id}`, async () => {
          const count = one('SELECT COUNT(*) n FROM evaluation_items WHERE eval_id = ?', id).n;
          if (!count) fail(400, '还没有评测录音，可以先保存进度'); 
          return { evaluation: sessionView(finishEvaluation(id)) };
        }));
      }
      if (action === 'delete' && method === 'POST') {
        return reply(await locked(`eval:${id}`, async () => { deleteEvaluation(id); return { ok: true }; }));
      }
      if (action === 'review' && method === 'POST') {
        const b = await body();
        const r = one('SELECT * FROM evaluation_items WHERE id = ? AND eval_id = ?', String(b.recordId || ''), id);
        if (!r) fail(404, '没有找到这条评测记录');
        if (b.clear === true) {
          run('UPDATE evaluation_items SET parent_review_json = NULL WHERE id = ?', r.id);
        } else {
          if (!REVIEW.has(b.verdict)) fail(400, '复核结果无效');
          const detected = b.detectedPhoneme == null ? '' : String(b.detectedPhoneme);
          if (detected && !INITIALS.includes(detected) && !FINALS.includes(detected) && !TONES.includes(detected)) fail(400, '请选择听到的音');
          if (b.verdict === 'substitution' && !detected) fail(400, '请选择听起来像哪个音');
          const review = { verdict: b.verdict, detectedPhoneme: b.verdict === 'substitution' ? detected : null, reviewedAt: nowIso() };
          run('UPDATE evaluation_items SET parent_review_json = ? WHERE id = ?', JSON.stringify(review), r.id);
        }
        return reply({ ok: true, report: refreshReport(id) });
      }
      if (action === 'share' && method === 'POST') {
        const b = await body();
        if (ev.status !== 'completed') fail(400, '请先完成评测再分享报告');
        const days = b.days === undefined ? 7 : Number(b.days);
        if (!Number.isInteger(days) || days < 1 || days > 30) fail(400, '分享有效期需为 1～30 天');
        const token = crypto.randomBytes(32).toString('hex');
        const sid = newId(), expires = Date.now() + days * DAY;
        run('INSERT INTO share_links (id, token_hash, child_id, eval_id, include_audio, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          sid, sha(token), ev.child_id, id, b.includeAudio === true ? 1 : 0, expires, nowIso());
        return reply({ id: sid, url: `/shared.html#${token}`, expiresAt: new Date(expires).toISOString() });
      }
      if (action === 'listening' && method === 'POST') {
        const b = await body();
        const list = parse(ev.listening_json, []);
        const q = Number.isInteger(b.index) ? list[b.index] : null;
        if (!q) fail(400, '听辨题无效');
        if (b.skip) { q.done = true; q.skipped = true; }
        else {
          if (!['a','b'].includes(b.answer)) fail(400, '请选择一张图片');
          q.done = true; q.selected = b.answer; q.correct = b.answer === q.answer;
        }
        run('UPDATE evaluations SET listening_json = ? WHERE id = ?', JSON.stringify(list), id);
        return reply({ evaluation: sessionView(ownedEval(id)) });
      }
    }

    const sm = p.match(/^\/api\/shares\/([a-f0-9]+)\/revoke$/);
    if (sm && method === 'POST') {
      const r = run('UPDATE share_links SET revoked_at = ? WHERE id = ? AND child_id = ?', nowIso(), sm[1], currentChild());
      if (!r.changes) fail(404, '没有找到分享链接');
      return reply({ ok: true });
    }

    if (p === '/api/plan' && method === 'GET') return reply({ plan: planView(currentChild()), stages: STAGES });
    if (p === '/api/plan' && method === 'POST') return reply({ plan: savePlan(await body()) });
    if (p === '/api/cycle' && method === 'GET') return reply(cycleView(currentChild()));
    if (p === '/api/ability' && method === 'GET') return reply(abilityProfile(currentChild()));
    if (p === '/api/cycle/confirm' && method === 'POST') {
      const b = await body();
      const cid = currentChild();
      requireConsent();
      const requested = b.targets || b.goals;
      let plan = getPlan(cid);
      if (requested) plan = savePlan({ targets: requested, stages: b.stages, sourceEvalId: b.sourceEvalId });
      else if (!plan) fail(409, '请先保存训练计划');
      else if (!getCycle(cid)) ensureCycle(cid, plan.targets, plan.sourceEvalId || null);
      return reply({ plan: planView(cid), cycle: cycleView(cid) });
    }
    if (p === '/api/cycle/review' && method === 'POST') {
      const cid = currentChild();
      requireConsent();
      const cycle = getCycle(cid);
      if (!cycle) fail(409, '请先由家长确认周期计划');
      const b = await body();
      const action = String(b.action || '');
      if (!['retest_more', 'hold', 'reduce_prompt', 'advance', 'regress', 'pause'].includes(action)) fail(400, '调整建议无效');
      const reviews = [...cycle.reviews, { action, reason: String(b.reason || '').slice(0, 300), targetId: b.targetId || null, decidedAt: nowIso(), day: dayOf() }];
      const roundStarted = action === 'advance' || action === 'hold' || action === 'reduce_prompt' || action === 'regress' ? dayOf() : cycle.roundStartedOn;
      run('UPDATE training_cycles SET reviews_json = ?, round_started_on = ?, updated_at = ? WHERE id = ?',
        JSON.stringify(reviews), roundStarted, nowIso(), cycle.id);
      if ((action === 'advance' || action === 'reduce_prompt') && b.targetId && getPlan(cid)?.stages?.[b.targetId]) {
        const plan = getPlan(cid);
        const current = plan.stages[b.targetId].stage || 1;
        const stage = action === 'reduce_prompt' ? Math.max(2, current) : Math.min(6, current + 1);
        if (stage !== current) {
          return reply({ cycle: cycleView(cid), plan: savePlan({ targets: plan.targets, stages: { ...Object.fromEntries(plan.targets.map((id) => [id, id === b.targetId ? stage : plan.stages[id]?.stage || 1])) } }) });
        }
      }
      return reply({ cycle: cycleView(cid), plan: planView(cid) });
    }

    if (p === '/api/daily' && method === 'GET') {
      const cid = currentChild();
      const daily = todayDaily(cid, true);
      const plan = getPlan(cid);
      const last = one("SELECT * FROM evaluations WHERE child_id = ? AND status = 'completed' ORDER BY created_at DESC LIMIT 1", cid);
      const active = one("SELECT * FROM evaluations WHERE child_id = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 1", cid);
      return reply({
        plan: planView(cid), daily: dailyView(daily),
        cardMain: plan ? cardMainView(ensureCardMain(cid, plan)) : null,
        lastEvaluation: last ? summary(last) : null,
        activeEvaluation: active ? summary(active) : null,
        retestDue: cycleView(cid).retestDue || (!getCycle(cid) && Boolean(last && clockNow() - Date.parse(last.finished_at || last.created_at) >= 14 * DAY)),
        cycle: cycleView(cid),
      });
    }
    if (p === '/api/card-main/progress' && method === 'POST') {
      const cid = currentChild();
      requireConsent();
      const plan = getPlan(cid);
      if (!plan) fail(409, '请先保存训练计划');
      const b = await body();
      const row = ensureCardMain(cid, plan);
      const data = parse(row.data_json, { sounds: [] });
      const rec = (data.sounds || []).find((item) => item.sound === b.sound);
      if (!rec || !(rec.wordIds || []).includes(b.wordId)) fail(400, '主练词语无效');
      rec.doneIds = [...(rec.doneIds || [])];
      if (!rec.doneIds.includes(b.wordId)) rec.doneIds.push(b.wordId);
      run('UPDATE daily_card_tasks SET data_json = ? WHERE id = ?', JSON.stringify(data), row.id);
      return reply({ cardMain: cardMainView(one('SELECT * FROM daily_card_tasks WHERE id = ?', row.id)) });
    }
    const dm = p.match(/^\/api\/daily\/([a-f0-9]+)\/(audio|action|listening)$/);
    if (dm && method === 'POST') {
      const [, id, action] = dm;
      if (action === 'audio') return reply(await submitDaily(req, url, id, readBody));
      const b = await body();
      return reply(await locked(`daily:${id}`, async () => {
        const row = ownedDaily(id);
        if (row.status === 'replaced') fail(409, '练习计划已更新，请返回首页');
        const data = parse(row.data_json, {});
        if (action === 'listening') {
          const q = Number.isInteger(b.index) ? data.listening[b.index] : null;
          if (!q) fail(400, '听辨题无效');
          if (b.skip) { q.done = true; q.skipped = true; }
          else {
            if (!['a','b'].includes(b.answer)) fail(400, '请选择一张图片');
            q.done = true; q.selected = b.answer; q.correct = b.answer === q.answer;
          }
        } else {
          const t = Number.isInteger(b.index) ? data.tasks[b.index] : null;
          if (!t) fail(400, '练习内容无效');
          if (b.action === 'next') {
            if (!t.tries) fail(400, '请先录音，或选择跳过');
            t.done = true;
          } else if (b.action === 'skip') {
            t.done = true; t.skipped = true;
          } else if (b.action === 'help') {
            t.helped = true;
            t.independent = false;
            insertHelpVerify(data, t);
          } else if (b.action === 'review') {
            if (!['correct','substitution','omission','uncertain'].includes(b.verdict)) fail(400, '复核结果无效');
            const a = one('SELECT * FROM daily_attempts WHERE daily_id = ? AND task_index = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', id, b.index);
            if (!a) fail(400, '还没有录音');
            run('UPDATE daily_attempts SET verdict = ? WHERE id = ?', b.verdict, a.id);
            if (a.attempt_id) run('UPDATE attempts SET mark = ? WHERE id = ?', b.verdict === 'correct' ? 'stable' : b.verdict === 'uncertain' ? null : 'unstable', a.attempt_id);
            t.verdict = b.verdict;
          } else fail(400, '操作无效');
        }
        writeDaily(row, data);
        return { daily: dailyView(one('SELECT * FROM daily_tasks WHERE id = ?', id)) };
      }));
    }
    return false;
  }

  families.hooks.deleteChild = deleteChild;
  families.hooks.meExtra = () => ({
    privacy: { retentionDays: retentionDays() },
    cloudUsage: cloudUsage(),
  });

  let timer = null;
  function start() {
    try { cleanup(); } catch (e) { console.error('录音清理失败：', e.message); }
    timer = setInterval(() => {
      try { cleanup(); } catch (e) { console.error('录音清理失败：', e.message); }
    }, 6 * 60 * 60 * 1000);
    timer.unref();
  }

  return {
    handle, handlePublic, start, cleanup, reserveCloud, generation,
    audioReferenced,
    canAccessAudio(file, fid) {
      return Boolean(one(`SELECT 1 FROM evaluation_items i JOIN children c ON c.id = i.child_id
        WHERE i.audio_file = ? AND c.family_id = ?`, file, fid));
    },
    async capabilities() { return { ffmpeg: await ffmpegAvailable(), assessment: await providerStatus() }; },
  };
}
