const OBSERVATIONS = new Set(['understood', 'unclear', 'unsure', 'interference']);

export function isObservation(value) {
  return value == null || OBSERVATIONS.has(value);
}

export function decidePractice(input) {
  const { quality, target, word, tone, source, observation, conflict, repeatedConcern } = input;
  const out = (state, reason, action = 'continue', countForTarget = false) =>
    ({ version: 1, quality, target, word, tone, source, state, reason, action, countForTarget });
  if (quality === 'unusable' || observation === 'interference')
    return out('retry_audio', 'audio', 'rerecord');
  if (observation === 'unsure') return out('uncertain', 'parent_unsure');
  if (quality !== 'usable') return out('uncertain', 'quality');
  if (conflict) return out('uncertain', 'conflict');
  if (target === 'match' && word === 'match')
    return out('matched', 'aligned', tone === 'retry' ? 'listen_tone' : 'continue', true);
  if (source === 'dual' && repeatedConcern && target === 'concern' && word === 'partial')
    return out('practice', 'consistent_pattern', 'offer_drill', true);
  return out('uncertain', 'insufficient_evidence');
}

function expectedText(word) {
  return word?.level === 'syllable' ? (word.speak || word.text || '') : (word?.text || '');
}

function hanChars(text) {
  return String(text || '').match(/\p{Script=Han}/gu) || [];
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

export function practiceEvidence(result, word, sound) {
  const source = sourceOf(result);
  const tone = toneState(result, word);
  const empty = {
    quality: 'usable', target: 'unknown', word: 'unknown', tone, source,
    conflict: false, repeatedConcern: false,
  };
  if (!result) return { ...empty, quality: 'unusable' };
  if (qualityFailure(result)) return { ...empty, quality: 'unusable' };
  if (result.noSpeech && !hanChars(result.recognized).length) return empty;

  const raw = String(result.recognized || '');
  const heard = hanChars(raw);
  const expected = [...expectedText(word)];
  const mixed = /[A-Za-z]/.test(raw) && heard.length > 0;
  const extraHan = heard.length > expected.length && !fullRepeat(heard, expected);
  let quality = 'usable';
  if (mixed || extraHan || result.extraSpeech) quality = 'suspect';

  const details = Array.isArray(result.details) ? result.details : [];
  const targetIndex = word?.level === 'syllable' ? 0
    : (Number.isInteger(word?.targetIndex) ? word.targetIndex : expected.indexOf(word?.mark));
  const targetDetail = details[targetIndex] || details.find((detail) => detail.target);
  const aligned = details.length === expected.length
    && details.every((detail) => detail.status === 'good' && detail.targetMatch !== false);
  let wordState = 'unknown';
  if (!heard.length) wordState = 'unknown';
  else if (aligned && quality === 'usable') wordState = 'match';
  else wordState = 'partial';

  let target = 'unknown';
  if (wordState === 'match' && targetDetail?.targetMatch === true) target = 'match';
  else if (wordState === 'match' && targetDetail?.targetMatch === false) target = 'concern';

  const conflict = Boolean(
    (result.verdict === 'correct' && targetDetail?.targetMatch === false)
    || (result.verdict === 'substitution' && wordState === 'match'),
  );
  return { quality, target, word: wordState, tone, source, conflict, repeatedConcern: false };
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
  if (!decision || decision.version !== 1) return '可以再听示范，或进入下一个。';
  if (decision.state === 'retry_audio') return retryMessage(result, observation);
  if (decision.state === 'matched' && decision.action === 'listen_tone') return '这次听到了。再听听声音怎么变。';
  if (decision.state === 'matched') return '这次听到了。';
  return '谢谢你说给我听。';
}

export function parentPracticeMessage(decision, word, sound) {
  const label = sound?.label || word?.sound || '';
  const target = word?.mark || '';
  if (!decision || decision.version !== 1) return '这次还没有新的练习判断，可以回听录音。';
  if (decision.state === 'retry_audio') return '这段录音还不能用来判断，可以请孩子再录一次。';
  if (decision.state === 'matched') return '这次听到了练习的词，仍只代表这一次。';
  if (target && label) return `这次没把握判断「${target}」的 ${label}。`;
  return '这次暂不判断发音。';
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
      label: '听听四声',
      hint: result.tone?.message || '先听声音的高低变化，再慢慢读。',
    };
  } else {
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
    if (decision.state === 'matched') return 'matched';
    if (decision.state === 'retry_audio') return 'retry';
    if (decision.state === 'practice') return 'practice';
    return 'uncertain';
  }
  if (!assessment) return 'pending';
  return 'legacy';
}
