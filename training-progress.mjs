import { INITIALS } from './families.mjs';
import { plainPinyin } from './pinyin-parts.mjs';

export const FINALS = ['a', 'o', 'e', 'i', 'u', 'v', 'ai', 'ei', 'ui', 'ao', 'ou', 'iu', 'ie', 've', 'er', 'an', 'en', 'in', 'un', 'vn', 'ang', 'eng', 'ing', 'ong', 'ia', 'iao', 'ian', 'iang', 'iong', 'ua', 'uo', 'uai', 'uan', 'uang', 'ueng', 'van'];
export const TONES = ['1', '2', '3', '4'];
export const ABILITY_LABELS = {
  0: '未评估',
  1: '尚未稳定诱发',
  2: '提示下发出',
  3: '独立发出',
  4: '独立音节',
  5: '独立词语',
  6: '独立句子',
  7: '自然保持',
};
const ERRORS = new Set(['substitution', 'omission', 'addition', 'distortion']);
const SCORED = new Set(['correct', ...ERRORS]);

export function normalizeTargetSound(kind, sound) {
  let value = plainPinyin(sound).replace(/ü/g, 'v');
  if (kind === 'tone') return String(sound || '').replace(/[^1-4]/g, '') || value;
  if (kind !== 'final') return value;
  if (value === 'ü' || value === 'u:') value = 'v';
  if (value === 'ue') value = 've';
  if (value === 'un' && String(sound).includes('ü')) value = 'vn';
  if (value === 'ün') value = 'vn';
  if (value === 'üe') value = 've';
  if (value === 'iou') value = 'iu';
  if (value === 'uei') value = 'ui';
  if (value === 'uen') value = 'un';
  return value;
}

export function parseTarget(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (text.startsWith('final:')) {
    const sound = normalizeTargetSound('final', text.slice(6));
    return FINALS.includes(sound) ? { id: `final:${sound}`, kind: 'final', sound } : null;
  }
  if (text.startsWith('tone:')) {
    const sound = normalizeTargetSound('tone', text.slice(5));
    return TONES.includes(sound) ? { id: `tone:${sound}`, kind: 'tone', sound } : null;
  }
  const sound = text.startsWith('initial:') ? text.slice(8) : text;
  return INITIALS.includes(sound) ? { id: sound, kind: 'initial', sound } : null;
}

export function targetId(kind, sound) {
  const parsed = parseTarget(kind === 'initial' ? sound : `${kind}:${sound}`);
  return parsed?.id || null;
}

export function targetLabel(raw) {
  const target = typeof raw === 'string' ? parseTarget(raw) : raw;
  if (!target) return '';
  if (target.kind === 'final') return `韵母 ${target.sound.replace(/v/g, 'ü')}`;
  if (target.kind === 'tone') return `${['', '一声', '二声', '三声', '四声'][Number(target.sound)] || target.sound}`;
  return `声母 ${target.sound}`;
}

export function itemTarget(item = {}) {
  const kind = item.targetKind === 'final' || item.targetKind === 'tone' ? item.targetKind : 'initial';
  const sound = normalizeTargetSound(kind, item.targetSound || item.sound);
  return parseTarget(kind === 'initial' ? sound : `${kind}:${sound}`);
}

function envInt(name, fallback, min = 1) {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n >= min ? n : fallback;
}

export function advanceThresholds() {
  return {
    days: envInt('ADVANCE_MIN_DAYS', 3),
    materials: envInt('ADVANCE_MIN_MATERIALS', 4),
    attempts: envInt('ADVANCE_MIN_ATTEMPTS', 10),
    accuracy: envInt('ADVANCE_MIN_ACCURACY', 80, 1),
  };
}

export function listeningStatus({ answered = 0, correct = 0 } = {}) {
  if (answered < 3) return answered ? 'insufficient' : 'unknown';
  if (correct === answered) return 'stable';
  if (correct / answered >= 0.6) return 'watch';
  return 'weak';
}

function firstAttempts(rows) {
  const first = new Map();
  for (const row of rows) {
    const key = row.key || `${row.dailyId || row.evalId || ''}:${row.taskIndex ?? row.itemId ?? ''}:${row.stage || ''}`;
    if (!first.has(key)) first.set(key, row);
  }
  return [...first.values()];
}

export function classifySample(sample = {}) {
  if (sample.invalid) return 'invalid';
  if (sample.skipped) return 'skipped';
  if (sample.unknownName || sample.verdict === 'alias') return 'cannot_name';
  if (!sample.verdict || sample.verdict === 'uncertain') return 'uncertain';
  if (sample.verdict === 'correct') return 'correct';
  if (ERRORS.has(sample.verdict)) return 'error';
  return 'unknown';
}

export function summarizeTarget(target, samples = [], listening = []) {
  const parsed = typeof target === 'string' ? parseTarget(target) : target;
  const mine = samples.filter((sample) => {
    const item = itemTarget(sample);
    return item && parsed && item.id === parsed.id;
  });
  const first = firstAttempts(mine);
  const independent = first.filter((sample) => sample.prompted === false && sample.stage !== 'repeat' && SCORED.has(sample.verdict));
  const prompted = first.filter((sample) => sample.prompted === true || sample.stage === 'repeat' || sample.prompted == null);
  const independentCorrect = independent.filter((sample) => sample.verdict === 'correct');
  const promptedCorrect = prompted.filter((sample) => sample.verdict === 'correct' && (sample.prompted === true || sample.stage === 'repeat'));
  const days = [...new Set(independent.map((sample) => sample.day).filter(Boolean))];
  const materials = new Set(independent.map((sample) => sample.text).filter(Boolean));
  const novel = first.filter((sample) => sample.novel && sample.prompted === false);
  const delayed = first.filter((sample) => sample.delayed && sample.prompted === false);
  const listen = listening.filter((item) => item.sound === parsed?.sound || item.targetId === parsed?.id);
  const answered = listen.filter((item) => item.done && !item.skipped);
  const listenCorrect = answered.filter((item) => item.correct).length;
  const retries = mine.filter((sample) => sample.retry);
  const evidence = {
    listening: { answered: answered.length, correct: listenCorrect, status: listeningStatus({ answered: answered.length, correct: listenCorrect }) },
    independentFirst: {
      attempts: independent.length,
      correct: independentCorrect.length,
      accuracy: independent.length ? Math.round(independentCorrect.length / independent.length * 100) : null,
      days: days.length,
      materials: materials.size,
    },
    promptedImitation: {
      attempts: prompted.filter((sample) => sample.stage === 'repeat' || sample.prompted === true).length,
      correct: promptedCorrect.length,
    },
    unknownPrompt: first.filter((sample) => sample.prompted == null && sample.stage !== 'repeat').length,
    novel: { attempts: novel.length, correct: novel.filter((sample) => sample.verdict === 'correct').length },
    delayed: { attempts: delayed.length, correct: delayed.filter((sample) => sample.verdict === 'correct').length },
    retries: retries.length,
    invalid: mine.filter((sample) => classifySample(sample) === 'invalid').length,
    cannotName: mine.filter((sample) => classifySample(sample) === 'cannot_name').length,
    errors: first.filter((sample) => classifySample(sample) === 'error').length,
    evaluated: first.some((sample) => SCORED.has(sample.verdict) || sample.verdict === 'alias' || sample.verdict === 'uncertain'),
  };
  const level = abilityLevel(evidence, first);
  return {
    target: parsed,
    label: targetLabel(parsed),
    level,
    levelLabel: ABILITY_LABELS[level],
    evidence,
    samples: first.map((sample) => ({
      day: sample.day || null,
      text: sample.text || '',
      verdict: sample.verdict || null,
      kind: classifySample(sample),
      prompted: sample.prompted ?? null,
      stage: sample.stage || null,
      reviewed: Boolean(sample.reviewed),
    })),
  };
}

export function abilityLevel(evidence, samples = []) {
  if (!evidence?.evaluated) return 0;
  const independent = samples.filter((sample) => sample.prompted === false && sample.stage !== 'repeat' && sample.verdict === 'correct');
  const promptedOk = samples.some((sample) => (sample.prompted === true || sample.stage === 'repeat') && sample.verdict === 'correct');
  if (evidence.life === true) return 7;
  if (independent.some((sample) => sample.level === 'sentence' || sample.stageNo >= 6)) return 6;
  if (independent.some((sample) => (sample.level === 'word' || !sample.level) && [...String(sample.text || '')].length >= 2)) return 5;
  if (independent.some((sample) => sample.level === 'syllable' || [...String(sample.text || '')].length === 1)) return 4;
  if (independent.length) return 3;
  if (promptedOk) return 2;
  return 1;
}

export function independentAdvance(stats = {}, thresholds = advanceThresholds()) {
  const independentAttempts = stats.independentAttempts ?? stats.attempts ?? 0;
  const accuracy = stats.independentAccuracy ?? stats.accuracy ?? 0;
  const allPrompted = (stats.promptedAttempts || 0) > 0 && independentAttempts === 0;
  const ready = !allPrompted
    && (stats.days || 0) >= thresholds.days
    && (stats.materials || stats.words || 0) >= thresholds.materials
    && independentAttempts >= thresholds.attempts
    && accuracy >= thresholds.accuracy
    && Boolean(stats.novelSuccess)
    && Boolean(stats.nextDayUnprompted);
  return {
    ready,
    allPrompted,
    reason: allPrompted
      ? '这些成功都是在示范或提示下完成的，还不能算独立掌握。'
      : ready
        ? '独立首答已经比较稳定，可以请家长确认是否进阶。'
        : '独立样本还不够，先继续观察，不自动升级。',
  };
}

export function recommendAdjustment(summary, { daysIntoRound = 0 } = {}) {
  const evidence = summary?.evidence || {};
  if (!evidence.evaluated || (evidence.independentFirst?.attempts || 0) < 2) {
    return { action: 'retest_more', label: '补测', reason: '有效样本还不足，先补测，不把未测项目判为错误。' };
  }
  if (evidence.listening?.status === 'weak') {
    return { action: 'hold', label: '维持', reason: '听辨样本已经足够，而且多次不稳定，先维持并加强听辨。' };
  }
  if ((evidence.independentFirst?.accuracy ?? 0) >= 80 && evidence.promptedImitation?.attempts && evidence.independentFirst.attempts < 4) {
    return { action: 'reduce_prompt', label: '减少提示', reason: '提示下已经能发出，下一步先撤掉提示再验证。' };
  }
  const advance = independentAdvance({
    days: evidence.independentFirst?.days,
    materials: evidence.independentFirst?.materials,
    independentAttempts: evidence.independentFirst?.attempts,
    independentAccuracy: evidence.independentFirst?.accuracy,
    novelSuccess: (evidence.novel?.correct || 0) > 0,
    nextDayUnprompted: (evidence.delayed?.correct || 0) > 0,
  });
  if (advance.ready) return { action: 'advance', label: '进阶', reason: advance.reason };
  if ((evidence.independentFirst?.accuracy ?? 100) < 50 && daysIntoRound >= 14) {
    return { action: 'regress', label: '回退', reason: '独立首答还不稳定，建议回到更容易诱发的一步。' };
  }
  if (daysIntoRound >= 14) return { action: 'hold', label: '维持', reason: '到了复盘时间，但证据还不够支持进阶。时间只提醒复盘，不会自动升级。' };
  return { action: 'hold', label: '维持', reason: '继续按当前目标练习，并保留独立首答。' };
}
