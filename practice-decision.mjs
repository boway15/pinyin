import { parsePinyin } from './pinyin-parts.mjs';

const OBSERVATIONS = new Set(['understood', 'unclear', 'unsure', 'interference']);
const LEADING_FILLERS = new Set(['嗯', '呃', '啊']);
const TRAILING_PARTICLES = new Set(['啊', '呀', '哦', '呢', '啦', '吧', '嘛']);

export function isObservation(value) {
  return value == null || OBSERVATIONS.has(value);
}

export function decidePractice(input) {
  const {
    quality, target, word, tone, source, observation, conflict, repeatedConcern, confidence, noSpeech,
  } = input;
  const out = (state, reason, action = 'continue', countForTarget = false, level = 'low') => ({
    version: 1, quality, target, word, tone, source, state, reason, action, countForTarget, confidence: level,
  });
  if (quality === 'unusable' || observation === 'interference') {
    return out('retry_audio', 'audio', 'rerecord', false, 'low');
  }
  if (observation === 'unsure') {
    return out('uncertain', 'parent_unsure', 'continue', false, 'low');
  }
  if (noSpeech) {
    return out('uncertain', 'no_speech', 'continue', false, 'low');
  }
  if (quality !== 'usable') {
    return out('uncertain', 'quality', 'continue', false, 'low');
  }
  if (conflict) {
    return out('uncertain', 'conflict', 'continue', false, 'low');
  }
  if (target === 'match' && word === 'match') {
    return out('matched', 'aligned', tone === 'retry' ? 'listen_tone' : 'continue', true, 'high');
  }
  if (target === 'concern') {
    const level = confidence === 'high' || confidence === 'medium' ? confidence : 'medium';
    const reason = source === 'dual' && repeatedConcern ? 'consistent_pattern' : 'target_concern';
    return out('practice', reason, 'offer_drill', true, level);
  }
  if (word === 'partial' && confidence !== 'low') {
    const level = confidence === 'high' ? 'high' : 'medium';
    return out('practice', 'partial_word', 'retry', true, level);
  }
  return out('uncertain', 'insufficient_evidence', 'continue', false, 'low');
}

function expectedText(word) {
  return word?.level === 'syllable' ? (word.speak || word.text || '') : (word?.text || '');
}

function hanChars(text) {
  return String(text || '').match(/\p{Script=Han}/gu) || [];
}

function stripParticles(heard, expected) {
  if (!heard.length || heard.length <= expected.length) return heard;
  let start = 0;
  let end = heard.length;
  if (end - start > expected.length && LEADING_FILLERS.has(heard[start]) && heard[start] !== expected[0]) {
    start += 1;
  }
  if (end - start > expected.length && TRAILING_PARTICLES.has(heard[end - 1]) && heard[end - 1] !== expected[expected.length - 1]) {
    end -= 1;
  }
  return heard.slice(start, end);
}

function toneState(result, word) {
  const assessed = word?.lesson === 'tones' || word?.level === 'syllable';
  if (!assessed) return 'not_assessed';
  const status = result?.tone?.status;
  if (status === 'good' || status === 'retry' || status === 'unknown') return status;
  return 'unknown';
}

function sourceOf(result) {
  if (result?.provider && result.provider !== 'local') return 'cloud_model';
  return 'local';
}

function fullRepeat(heard, expected) {
  if (!expected.length || heard.length < expected.length || heard.length % expected.length) return false;
  return heard.every((ch, i) => ch === expected[i % expected.length]);
}

function qualityFailure(result) {
  if (result?.qa && result.qa.ok === false) return true;
  if (!result?.noSpeech) return false;
  return /太短|没有听到声音|声音有点小|破音|周围环境有点吵/.test(result.feedback || '');
}

function silentTranscript(result) {
  return Boolean(result?.noSpeech) && !hanChars(result.recognized).length;
}

function consistentReduplication(details, targetDetail, sound) {
  if (!targetDetail || details.length < 2) return false;
  const key = sound?.kind === 'final' ? 'final' : 'initial';
  const other = key === 'final' ? 'initial' : 'final';
  const expectedTarget = parsePinyin(targetDetail.pinyin)[key];
  if (!expectedTarget) return false;
  let substituted = null;
  for (const d of details) {
    if (!d.heard || !d.heardPinyin) return false;
    const exp = parsePinyin(d.pinyin);
    const got = parsePinyin(d.heardPinyin);
    if (exp[key] !== expectedTarget) return false;
    if (exp[other] !== got[other]) return false;
    if (!got[key] || got[key] === expectedTarget) return false;
    if (substituted === null) substituted = got[key];
    else if (substituted !== got[key]) return false;
  }
  return Boolean(substituted);
}

export function practiceEvidence(result, word, sound) {
  const source = sourceOf(result);
  const tone = toneState(result, word);
  const empty = {
    quality: 'usable', target: 'unknown', word: 'unknown', tone, source,
    conflict: false, repeatedConcern: false, confidence: 'low',
  };
  if (!result) return { ...empty, quality: 'unusable' };
  if (qualityFailure(result)) return { ...empty, quality: 'unusable' };
  if (silentTranscript(result)) return { ...empty, noSpeech: true };

  const raw = String(result.recognized || '');
  const rawHeard = hanChars(raw);
  const expected = [...expectedText(word)];
  const heard = stripParticles(rawHeard, expected);
  const mixed = Boolean(result.mixedLanguage || (/[A-Za-z]/.test(raw) && rawHeard.length > 0));
  const extraHan = heard.length > expected.length && !fullRepeat(heard, expected);
  let quality = 'usable';
  if (mixed || extraHan || result.extraSpeech) quality = 'suspect';

  const details = Array.isArray(result.details) ? result.details : [];
  const targetIndex = word?.level === 'syllable' ? 0
    : (Number.isInteger(word?.targetIndex) ? word.targetIndex : expected.indexOf(word?.mark));
  const targetDetail = details[targetIndex] || details.find((detail) => detail.target);
  const aligned = details.length > 0 && details.length === expected.length
    && details.every((detail) => detail.status === 'good' && detail.targetMatch !== false);
  const others = details.filter((detail) => detail !== targetDetail);
  const goodOthers = others.filter((detail) => detail.status === 'good').length;
  const goodCount = details.filter((detail) => detail.status === 'good').length;
  const closeCount = details.filter((detail) => detail.status === 'close').length;
  const contextAligned = expected.length === 1 || (others.length > 0 && goodOthers >= Math.ceil(others.length / 2));
  const reduplicated = consistentReduplication(details, targetDetail, sound);
  const specificError = ['substitution', 'omission', 'addition'].includes(result.verdict);
  const score = typeof result.score === 'number' && Number.isFinite(result.score) ? result.score : null;

  let wordState = 'unknown';
  if (!heard.length && !details.some((d) => d.heard)) wordState = 'unknown';
  else if (aligned && quality === 'usable') wordState = 'match';
  else if (goodCount > 0 || specificError || reduplicated || (closeCount > 0 && (score === null || score >= 45))) {
    wordState = 'partial';
  } else {
    wordState = 'unknown';
  }

  let target = 'unknown';
  if (wordState === 'match' && targetDetail?.targetMatch !== false) {
    target = 'match';
  } else if (specificError) {
    target = 'concern';
  } else if (targetDetail?.targetMatch === false && (contextAligned || reduplicated)) {
    target = 'concern';
  } else if (targetDetail?.targetMatch === true && (goodCount > 0 || result.verdict === 'correct')) {
    target = 'match';
  }

  let confidence = 'low';
  if (quality === 'usable') {
    if (wordState === 'match' && target === 'match') {
      confidence = 'high';
    } else if (target === 'concern') {
      const vc = typeof result.verdictConfidence === 'number' ? result.verdictConfidence : 0;
      confidence = (vc >= 0.65 || (others.length > 0 && goodOthers === others.length)) ? 'high' : 'medium';
    } else if (wordState === 'partial') {
      confidence = (goodCount > 0 || (score !== null && score >= 50)) ? 'medium' : 'low';
    }
  }

  const conflict = Boolean(
    (result.verdict === 'correct' && targetDetail?.targetMatch === false)
    || (result.verdict === 'substitution' && wordState === 'match'),
  );
  return {
    quality, target, word: wordState, tone, source, conflict, repeatedConcern: false, confidence,
  };
}

export function retryMessage(result, observation) {
  if (observation === 'interference') return '这段录音可能有干扰，可以再录一次，或进入下一个。';
  const reason = result?.qa?.reason;
  if (reason === 'too_short') return result.qa.message || '录音时间太短了，请把这个词说完整。';
  if (reason === 'too_quiet' || reason === 'silence') return result.qa.message || result.feedback || '声音有点小，请靠近设备再说一次。';
  if (reason === 'clipping') return result.qa.message || '声音有些破音，请离设备远一点再说一次。';
  if (reason === 'noise') return result.qa.message || '周围环境有点吵，请到安静一些的地方再说一次。';
  return result?.feedback || '这段录音还不能用来判断，可以再说一次，或进入下一个。';
}

export function childPracticeMessage(decision, result, observation) {
  if (!decision || decision.version !== 1) return result?.feedback || '可以再听示范，或进入下一个。';
  if (decision.state === 'retry_audio') return retryMessage(result, observation);
  if (decision.reason === 'no_speech' || silentTranscript(result)) {
    return '靠近点，再说一次。';
  }
  if (decision.state === 'matched' && decision.action === 'listen_tone') {
    return result?.tone?.message || '音发得很清楚，再听听声调怎么变。';
  }
  if (decision.state === 'matched') return result?.feedback || '听起来很清楚，真棒！';
  if (decision.state === 'practice') return result?.feedback || '再试一次吧，听一听示范，慢慢说。';
  if (decision.reason === 'quality') return result?.feedback || '听到了其他声音，可以回听确认或再说一次。';
  return '这次识别把握较低，可以回听录音确认，或再试一次。';
}

export function parentPracticeMessage(decision, word, sound) {
  const label = sound?.label || word?.sound || '';
  const target = word?.mark || '';
  if (!decision || decision.version !== 1) return '可以回听录音并参考自动评分。';
  if (decision.state === 'retry_audio') return '这段录音质量不够稳定，建议让孩子再录一次。';
  if (decision.reason === 'no_speech') return '这次没有听清楚，可以再录一次。';
  if (decision.state === 'matched' && decision.action === 'listen_tone') return '重点音基本清楚，声调可以再巩固一下。';
  if (decision.state === 'matched') return '这次目标音和整词都比较清楚。';
  if (decision.state === 'practice') {
    if (decision.target === 'concern' && target && label) {
      return `「${target}」的 ${label} 还可以再练清楚一些，可以结合录音确认。`;
    }
    return '这次有些字还不够清楚，可以听听录音再练一次。';
  }
  if (target && label) return `这次识别把握较低，暂不直接判断「${target}」的 ${label}，建议回听录音。`;
  return '这次识别把握较低，建议回听录音确认。';
}

export function applyPracticeDecision(result, word, sound, observation = null) {
  if (!result) return result;
  const evidence = practiceEvidence(result, word, sound);
  const decision = decidePractice({ ...evidence, observation: observation || undefined });
  decision.message = childPracticeMessage(decision, result, observation);
  decision.parentMessage = parentPracticeMessage(decision, word, sound);
  const next = { ...result, decision };
  if (decision.state === 'retry_audio') {
    next.practiceNext = {
      action: 'record',
      soundId: sound?.id || word?.sound || '',
      label: '再说一次',
      hint: decision.message,
    };
  } else if (decision.action === 'listen_tone') {
    next.practiceNext = {
      action: 'tones',
      soundId: sound?.id || word?.sound || '',
      label: '先练四声',
      hint: result.tone?.message || '先听声音的高低变化，再慢慢读。',
    };
  } else if (decision.state === 'uncertain' || decision.state === 'matched') {
    delete next.practiceNext;
  }
  return next;
}

export function publicAssessment(result) {
  if (!result || typeof result !== 'object') return result;
  const { qa, ...rest } = result;
  if (qa?.reason) rest.qaReason = qa.reason;
  return rest;
}

export function effectiveStatus({ mark = null, parentScore = null, assessment = null, observation = null } = {}) {
  if (mark === 'skip') return 'skip';
  if (mark === 'stable') return 'good';
  if (mark === 'unstable') return 'review';
  if (typeof parentScore === 'number') return parentScore >= 80 ? 'good' : 'review';
  if (observation === 'unsure') return 'uncertain';
  if (observation === 'interference') return 'retry';
  const decision = assessment?.decision;
  if (decision?.version === 1) {
    if (decision.state === 'matched') return decision.action === 'listen_tone' ? 'review' : 'good';
    if (decision.state === 'practice') return 'review';
    if (decision.state === 'retry_audio') return 'retry';
    return 'uncertain';
  }
  if (!assessment) return 'pending';
  return 'legacy';
}
