import { parsePinyin } from './pinyin-parts.mjs';

export const COACH_LINES = {
  'coach-heard': '听起来有点像这个音。',
  'coach-heard-other': '和我们要练的音还不太一样。',
  'coach-watch': '看看小嘴巴怎么动。',
  'coach-missing': '这个音再说清楚一点。',
  'coach-unstable': '我们慢一点，再说一次。',
  'coach-tone': '听听声音怎么变。',
  'coach-record': '靠近一点，再说一次。',
  'coach-go-listen': '我们先去听一听，分一分。',
  'coach-go-drill': '我们先去练一练。',
  'coach-back': '我们回来啦，再说一次刚才的词。',
};

export function coachSpeechItems() {
  return Object.entries(COACH_LINES).map(([id, text]) => ({
    id, text, pinyin: '', sound: 'b', level: 'guide', instruction: true,
  }));
}

function soundKey(value) {
  return String(value || '').trim().toLowerCase().replace(/ü/g, 'v');
}

function heardSound(result, sound, known) {
  const allowed = new Set((known || []).map(soundKey));
  const direct = soundKey(result?.detectedPhoneme);
  if (direct && allowed.has(direct)) return direct;
  const target = (result?.details || []).find((detail) => detail.target);
  if (!target?.heardPinyin) return '';
  const parsed = parsePinyin(target.heardPinyin);
  const part = sound?.kind === 'final' ? parsed.final : parsed.initial;
  const key = soundKey(part);
  return key && allowed.has(key) ? key : '';
}

function plan(kind, lineId, drill, extra = {}) {
  return {
    kind,
    lineId,
    heardSound: extra.heardSound || '',
    showGuide: Boolean(extra.showGuide),
    drill,
  };
}

export function coachPlan(result, word, sound, pair = [], knownSounds = []) {
  if (!result || !word) return null;
  const decision = result.decision;
  if (!decision || decision.version !== 1) return null;
  if (decision.state === 'matched' && decision.action === 'continue') return null;
  if (decision.state === 'retry_audio' || result.noSpeech || decision.reason === 'no_speech') {
    return plan('record', 'coach-record', null);
  }
  if (decision.action === 'listen_tone') return plan('tone', 'coach-tone', 'tones');
  if (decision.state === 'uncertain') {
    if (result.extraSpeech || result.mixedLanguage) {
      return plan('record', 'coach-record', null);
    }
    return null;
  }
  if (decision.state !== 'practice') return null;

  const target = (result.details || []).find((detail) => detail.target);
  const substituted = result.verdict === 'substitution'
    || Boolean(decision.target === 'concern' && target && target.targetMatch === false && target.heard);
  if (substituted) {
    const heard = heardSound(result, sound, knownSounds);
    const inPair = Boolean(heard && pair.map(soundKey).includes(heard));
    return plan('substitution', heard ? 'coach-heard' : 'coach-heard-other', inPair ? 'listen' : 'single', {
      heardSound: heard,
      showGuide: true,
    });
  }
  if (result.verdict === 'omission' || (target && !target.heard)) {
    return plan('missing', 'coach-missing', 'single', { showGuide: true });
  }
  const drill = word.level === 'word' || word.level === 'sentence' ? 'blend' : 'single';
  return plan('unstable', 'coach-unstable', drill, { showGuide: false });
}
