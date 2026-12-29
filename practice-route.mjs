import { parseTarget } from './training-progress.mjs';

export const ROUTE_VERSION = 2;
export const STAGES = ['先能发出', '减少提示', '音节', '词语', '短句', '日常保持'];

const TONE_WORDS = {
  1: ['妈', '花', '书', '灯', '杯', '鸡', '糕', '星'],
  2: ['鱼', '羊', '门', '船', '糖', '鞋', '桃', '球'],
  3: ['雨', '碗', '笔', '草', '虎', '腿', '火', '椅'],
  4: ['菜', '帽', '蛋', '饭', '裤', '画'],
};

const PAIRS = {
  ang: [
    pair('an', '帮', 'bāng', '班', 'bān'),
    pair('an', '汤', 'tāng', '山', 'shān'),
  ],
  an: [
    pair('ang', '班', 'bān', '帮', 'bāng'),
    pair('ang', '山', 'shān', '汤', 'tāng'),
  ],
  eng: [
    pair('en', '灯', 'dēng', '根', 'gēn'),
    pair('en', '风', 'fēng', '分', 'fēn'),
  ],
  en: [
    pair('eng', '根', 'gēn', '灯', 'dēng'),
    pair('eng', '分', 'fēn', '风', 'fēng'),
  ],
  ing: [
    pair('in', '冰', 'bīng', '心', 'xīn'),
    pair('in', '星', 'xīng', '新', 'xīn'),
  ],
  in: [
    pair('ing', '心', 'xīn', '冰', 'bīng'),
    pair('ing', '新', 'xīn', '星', 'xīng'),
  ],
  ong: [
    pair('eng', '东', 'dōng', '灯', 'dēng'),
    pair('eng', '工', 'gōng', '灯', 'dēng'),
  ],
  'tone:1': [
    pair('3', '妈', 'mā', '椅', 'yǐ'),
    pair('2', '花', 'huā', '鱼', 'yú'),
  ],
  'tone:2': [
    pair('3', '鱼', 'yú', '雨', 'yǔ'),
    pair('1', '羊', 'yáng', '妈', 'mā'),
  ],
  'tone:3': [
    pair('1', '椅', 'yǐ', '妈', 'mā'),
    pair('2', '雨', 'yǔ', '鱼', 'yú'),
  ],
  'tone:4': [
    pair('1', '帽', 'mào', '妈', 'mā'),
    pair('2', '饭', 'fàn', '鱼', 'yú'),
  ],
};

const SENTENCES = {
  ang: [{ text: '小朋友在看月亮', pinyin: 'xiǎo péng yǒu zài kàn yuè liang', targetIndex: 6 }],
  eng: [{ text: '桌上放着一盏灯', pinyin: 'zhuō shàng fàng zhe yì zhǎn dēng', targetIndex: 6 }],
  ing: [{ text: '天上有一颗星星', pinyin: 'tiān shàng yǒu yì kē xīng xing', targetIndex: 6 }],
  ong: [{ text: '冬天我们去看雪', pinyin: 'dōng tiān wǒ men qù kàn xuě', targetIndex: 0 }],
  'tone:1': [{ text: '天上飞着一只鸟', pinyin: 'tiān shàng fēi zhe yì zhī niǎo', targetIndex: 0 }],
  'tone:2': [{ text: '河里有一条小鱼', pinyin: 'hé lǐ yǒu yì tiáo xiǎo yú', targetIndex: 6 }],
  'tone:3': [{ text: '我想喝一口水', pinyin: 'wǒ xiǎng hē yì kǒu shuǐ', targetIndex: 5 }],
  'tone:4': [{ text: '爸爸回家吃饭', pinyin: 'bà ba huí jiā chī fàn', targetIndex: 0 }],
};

function pair(contrast, aText, aPy, bText, bPy) {
  return {
    contrast,
    a: { text: aText, pinyin: aPy, emoji: '🌼' },
    b: { text: bText, pinyin: bPy, emoji: '🌸' },
  };
}

export function mapLegacyStage(stage) {
  const n = Number(stage) || 1;
  if (n <= 1) return { stage: 1, listen: true, contrast: false };
  if (n === 2) return { stage: 1, listen: false, contrast: false };
  if (n === 3) return { stage: 3, listen: false, contrast: false };
  if (n === 4) return { stage: 4, listen: false, contrast: false };
  if (n === 5) return { stage: 4, listen: true, contrast: true };
  return { stage: 5, listen: false, contrast: false };
}

export function normalizeStageInfo(info = {}) {
  if (info.route === ROUTE_VERSION) {
    return {
      stage: Math.min(6, Math.max(1, Number(info.stage) || 1)),
      key: info.key,
      startedAt: info.startedAt,
      route: ROUTE_VERSION,
      listen: Boolean(info.listen),
      contrast: Boolean(info.contrast),
    };
  }
  const mapped = mapLegacyStage(info.stage);
  return {
    stage: mapped.stage,
    key: info.key,
    startedAt: info.startedAt,
    route: ROUTE_VERSION,
    listen: mapped.listen,
    contrast: mapped.contrast,
    legacyStage: Number(info.stage) || 1,
  };
}

export function recommendStartStage({ status, listeningStatus } = {}) {
  if (status === 'stable') return 4;
  if (status === 'stimulable') return 2;
  if (listeningStatus === 'weak') return 1;
  return 1;
}

export function tonePracticeWords(tone) {
  return (TONE_WORDS[String(tone)] || []).map((text, index) => ({
    id: `tone-practice-${tone}-${index}`,
    text,
    sound: `tone:${tone}`,
    level: 'word',
    targetIndex: 0,
  }));
}

export function practicePairs(sound) {
  const target = parseTarget(sound);
  if (!target) return [];
  if (target.kind === 'tone') return PAIRS[`tone:${target.sound}`] || [];
  if (target.kind === 'final') return PAIRS[target.sound] || [];
  return [];
}

export function practiceSentences(sound) {
  const target = parseTarget(sound);
  if (!target) return [];
  const key = target.kind === 'tone' ? `tone:${target.sound}` : target.sound;
  return (SENTENCES[key] || []).map((item) => ({ ...item, sound: target.id, level: 'sentence' }));
}

export function wantsContrast(sound, stageInfo = {}, contrast = null) {
  const target = parseTarget(sound);
  if (!target) return Boolean(contrast || stageInfo.contrast);
  if (stageInfo.contrast || contrast) return true;
  if (target.kind === 'tone') return true;
  return ['ang', 'an', 'eng', 'en', 'ing', 'in', 'ong'].includes(target.sound);
}
