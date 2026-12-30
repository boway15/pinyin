function practiceDecision(result) {
  return result?.decision?.version === 1 ? result.decision : null;
}

function practiceCanAutoAdvance(result) {
  const decision = practiceDecision(result);
  return Boolean(decision && decision.state === 'matched' && decision.action === 'continue');
}

function practiceIsNoSpeech(result) {
  return Boolean(result?.noSpeech);
}

function practiceIsLowConfidence(result) {
  if (practiceIsNoSpeech(result)) return false;
  const decision = practiceDecision(result);
  if (!decision || decision.state === 'retry_audio') return false;
  return decision.state === 'uncertain' || decision.confidence === 'low';
}

function practiceChildMessage(result) {
  const decision = practiceDecision(result);
  if (practiceIsNoSpeech(result)) {
    return '靠近点，再说一次。';
  }
  if (!decision) return result?.feedback || '可以再听示范，或进入下一个。';
  if (decision.state === 'retry_audio') {
    return decision.message || result?.feedback || '这段录音还不能用来判断，可以再说一次，或进入下一个。';
  }
  if (decision.state === 'uncertain') {
    return decision.message || '这次识别把握较低，可以回听录音确认，或再试一次。';
  }
  return result?.feedback || decision.message || '可以再听示范，或进入下一个。';
}

function practiceParentMessage(result, word, sound) {
  const decision = practiceDecision(result);
  if (practiceIsNoSpeech(result)) return '这次没有听清楚，可以再录一次。';
  if (decision?.parentMessage) return decision.parentMessage;
  const label = sound?.label || word?.sound || '';
  const target = word?.mark || '';
  if (!decision) return '可以回听录音并参考自动评分。';
  if (decision.state === 'retry_audio') return '这段录音质量不够稳定，建议让孩子再录一次。';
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

function practiceStatusLabel(status) {
  return ({
    matched: '读得清楚',
    practice: '需要再练',
    uncertain: '建议回听',
    retry: '建议重录',
    good: '读得清楚',
    review: '需要再练',
    skip: '已跳过',
    pending: '尚未评分',
    legacy: '参考分',
  })[status] || '已记录';
}

function practiceSummaryCandidates(words, attemptsByIndex, observationsByIndex = {}) {
  const items = [];
  words.forEach((word, index) => {
    const attempt = attemptsByIndex[index];
    if (!attempt?.audioUrl) return;
    const observation = observationsByIndex[index] || attempt.observation || null;
    const decision = practiceDecision(attempt.assessment);
    let rank = 9;
    if (observation === 'understood' || observation === 'unclear') rank = 1;
    else if (decision?.state === 'uncertain' || observation === 'unsure') rank = 2;
    else if (decision?.state === 'retry_audio' || observation === 'interference') rank = 3;
    items.push({ index, word, attempt, observation, rank });
  });
  const seen = new Set();
  return items.sort((a, b) => a.rank - b.rank || a.index - b.index).filter((item) => {
    if (seen.has(item.word.id)) return false;
    seen.add(item.word.id);
    return item.rank < 9;
  }).slice(0, 3);
}
