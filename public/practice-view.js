function practiceDecision(result) {
  return result?.decision?.version === 1 ? result.decision : null;
}

function practiceCanAutoAdvance(result) {
  const decision = practiceDecision(result);
  return Boolean(decision && decision.state === 'matched' && decision.action === 'continue');
}

function practiceChildMessage(result) {
  const decision = practiceDecision(result);
  if (!decision) return '可以再听示范，或进入下一个。';
  return decision.message || (decision.state === 'matched' ? '这次听到了。' : decision.state === 'retry_audio'
    ? (result.feedback || '这段录音还不能用来判断，可以再说一次，或进入下一个。')
    : '谢谢你说给我听。');
}

function practiceParentMessage(result, word, sound) {
  const decision = practiceDecision(result);
  if (decision?.parentMessage) return decision.parentMessage;
  const label = sound?.label || word?.sound || '';
  const target = word?.mark || '';
  if (!decision) return '这次还没有新的练习判断，可以回听录音。';
  if (decision.state === 'retry_audio') return '这段录音还不能用来判断，可以请孩子再录一次。';
  if (decision.state === 'matched') return '这次听到了练习的词，仍只代表这一次。';
  if (target && label) return `这次没把握判断「${target}」的 ${label}。`;
  return '这次暂不判断发音。';
}

function practiceStatusLabel(status) {
  return ({
    matched: '这次听到了',
    uncertain: '暂不判断',
    retry: '建议重录',
    good: '读得清楚',
    review: '需要再练',
    skip: '已跳过',
    pending: '尚未评分',
    legacy: '旧版参考分',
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
