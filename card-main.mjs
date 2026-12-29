import { syllablesFor } from './syllables.mjs';
import { practiceSentences } from './practice-route.mjs';
import { parseTarget } from './training-progress.mjs';

export const CARD_QUOTA_SIZES = [8, 16, 24, 32, 40, 48, 56, 64];
export const CARD_GROUP_SIZE = 16;
export const CARD_QUOTA_DEFAULT = 32;
const HOSPITAL_SOUNDS = new Set(['g', 'k', 'r', 'l']);
const SENTENCE_SHORTAGE = '还没有短句材料，今天先用词语练习。';

export function normalizeCardQuota(value) {
  const size = Number(value);
  return CARD_QUOTA_SIZES.includes(size) ? size : CARD_QUOTA_DEFAULT;
}

function hashSeed(text) {
  let hash = 2166136261;
  for (const char of String(text)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seedText) {
  let seed = hashSeed(seedText) || 1;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function soundKey(sound) {
  return parseTarget(sound)?.sound || sound;
}

function itemText(item) {
  return item?.text || item?.speak || '';
}

function allowed(item, evalTexts, unsuitable) {
  const text = itemText(item);
  if (!item || !text) return false;
  if (evalTexts && (evalTexts.has(text) || (item.speak && evalTexts.has(item.speak)))) return false;
  if (unsuitable && (unsuitable.test(text) || (item.speak && unsuitable.test(item.speak)))) return false;
  return true;
}

function uniqueById(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

function hospitalItemsFor(library, sound) {
  return (library.hospitalItems || []).filter((item) => item.sound === sound || item.hospital === sound);
}

function usesHospital(library, sound) {
  if (!HOSPITAL_SOUNDS.has(sound)) return false;
  if (hospitalItemsFor(library, sound).length) return true;
  return (library.hospital || []).some((sheet) => sheet.sound === sound);
}

function isHospitalSyllable(item) {
  if (item.hospitalSection === 'single') return true;
  return [...itemText(item)].length === 1;
}

function guideItem(library, sound) {
  const guide = library.guides?.[sound];
  if (!guide) return null;
  return {
    id: guide.audioId,
    text: guide.char,
    pinyin: guide.pinyin,
    sound,
    level: 'syllable',
    targetIndex: 0,
  };
}

function syllablePool(library, sound, evalTexts, unsuitable) {
  const fromLibrary = (library.syllables || []).filter((item) => item.sound === sound);
  const extra = syllablesFor(sound).filter((item) => !fromLibrary.some((existing) => existing.id === item.id));
  return [...fromLibrary, ...extra].filter((item) => allowed(item, evalTexts, unsuitable));
}

function wordPool(library, sound, evalTexts, unsuitable) {
  return (library.words || []).filter((item) => item.sound === sound && allowed(item, evalTexts, unsuitable));
}

function sentencePool(library, sound, extraSentences, evalTexts, unsuitable) {
  const listed = [
    ...(library.lessonItems || []).filter((item) => item.sound === sound || item.sound === soundKey(sound)),
    ...practiceSentences(sound),
    ...(extraSentences || []),
  ].map((item) => ({ ...item, sound, level: item.level || 'sentence' }));
  return listed.filter((item) => allowed(item, evalTexts, unsuitable));
}

function materialsFor(library, sound, extraSentences, evalTexts, unsuitable) {
  const key = soundKey(sound);
  if (usesHospital(library, key)) {
    const hospital = hospitalItemsFor(library, key).filter((item) => allowed(item, evalTexts, unsuitable));
    return {
      syllables: hospital.filter(isHospitalSyllable),
      words: hospital.filter((item) => !isHospitalSyllable(item)),
      sentences: sentencePool(library, sound, extraSentences, evalTexts, unsuitable),
    };
  }
  return {
    syllables: syllablePool(library, key, evalTexts, unsuitable),
    words: wordPool(library, key, evalTexts, unsuitable),
    sentences: sentencePool(library, sound, extraSentences, evalTexts, unsuitable),
  };
}

export function cardStagePool(library, sound, stage, evalTexts, unsuitable, extra = {}) {
  const extraSentences = extra.sentences || extra.bankSentences || [];
  const { syllables, words, sentences } = materialsFor(library, sound, extraSentences, evalTexts, unsuitable);
  const n = Number(stage) || 1;
  let items;
  if (n === 1) {
    const guide = guideItem(library, soundKey(sound));
    items = [...(guide && allowed(guide, evalTexts, unsuitable) ? [guide] : []), ...syllables, ...words];
  } else if (n === 2 || n === 3) {
    items = [...syllables, ...words];
  } else if (n === 4) {
    items = [...words];
  } else {
    items = sentences.length ? [...sentences] : [...words];
  }
  return uniqueById(items);
}

function shuffleIds(ids, seedText) {
  const rand = seededRandom(seedText);
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function isPreferredCard(item, stage) {
  const n = Number(stage) || 1;
  if (n !== 1 && n !== 3) return true;
  if (item.level === 'syllable') return true;
  if (item.hospitalSection === 'single') return true;
  if (item.level !== 'sentence' && [...itemText(item)].length === 1) return true;
  return false;
}

function pickIds(pool, quota, seedText, stage) {
  const items = uniqueById(pool);
  const n = Number(stage) || 1;
  const preferred = (n === 1 || n === 3)
    ? items.filter((item) => isPreferredCard(item, n))
    : items;
  const rest = (n === 1 || n === 3)
    ? items.filter((item) => !isPreferredCard(item, n))
    : [];
  const selected = new Set();
  const wordIds = [];
  const take = (list, seed) => {
    for (const id of shuffleIds(list.map((item) => item.id), seed)) {
      if (wordIds.length >= quota) break;
      if (!id || selected.has(id)) continue;
      selected.add(id);
      wordIds.push(id);
    }
  };
  take(preferred, seedText);
  if (wordIds.length < quota) take(rest, `${seedText}:words`);
  return wordIds;
}

function sameStage(prev, target) {
  return prev && prev.stage === target.stage && prev.stageKey === target.stageKey && Array.isArray(prev.wordIds);
}

function resizeWordIds(prev, pool, quota, seedText, stage) {
  const items = uniqueById(pool);
  const poolSet = new Set(items.map((item) => item.id));
  const doneIds = (prev.doneIds || []).filter((id) => poolSet.has(id));
  const kept = (prev.wordIds || []).filter((id) => poolSet.has(id));
  const selected = new Set();
  const wordIds = [];
  const add = (id) => {
    if (!id || selected.has(id) || !poolSet.has(id)) return;
    selected.add(id);
    wordIds.push(id);
  };
  for (const id of doneIds) add(id);
  if (wordIds.length < quota) {
    for (const id of kept) {
      if (wordIds.length >= quota) break;
      add(id);
    }
  }
  if (wordIds.length < quota) {
    const remaining = items.filter((item) => !selected.has(item.id));
    for (const id of pickIds(remaining, quota - wordIds.length, seedText, stage)) add(id);
  }
  return { wordIds, doneIds };
}

export function buildCardMain({ day, planId, quota, targets = [], previous } = {}) {
  const size = normalizeCardQuota(quota);
  const prevSounds = new Map((previous?.sounds || []).map((item) => [item.sound, item]));
  const sounds = targets.map((target) => {
    const pool = target.pool || [];
    const seed = `${day}:${planId}:${target.sound}:${target.stageKey}:${size}`;
    const prev = prevSounds.get(target.sound);
    let wordIds;
    let doneIds = [];
    if (sameStage(prev, target) && previous?.quota === size) {
      wordIds = [...prev.wordIds];
      doneIds = [...(prev.doneIds || [])];
    } else if (sameStage(prev, target)) {
      ({ wordIds, doneIds } = resizeWordIds(prev, pool, size, seed, target.stage));
    } else {
      wordIds = pickIds(pool, size, seed, target.stage);
    }
    const missingSentences = (Number(target.stage) >= 5) && !pool.some((item) => item.level === 'sentence');
    let shortage = target.shortage || null;
    if (missingSentences) shortage = shortage || SENTENCE_SHORTAGE;
    else if (wordIds.length < size) shortage = shortage || '练习材料不足';
    return {
      sound: target.sound,
      stage: target.stage,
      stageKey: target.stageKey,
      wordIds,
      doneIds,
      shortage,
    };
  });
  return { quota: size, groupSize: CARD_GROUP_SIZE, sounds };
}

export function cardGroupMeta(total, doneCount) {
  const count = Math.max(0, Number(total) || 0);
  const done = Math.min(count, Math.max(0, Number(doneCount) || 0));
  const groupCount = Math.max(1, Math.ceil(count / CARD_GROUP_SIZE) || 1);
  const groupIndex = done >= count ? groupCount : Math.floor(done / CARD_GROUP_SIZE) + 1;
  return { groupSize: CARD_GROUP_SIZE, groupCount, groupIndex };
}
