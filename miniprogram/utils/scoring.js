// Uploads a recording and gets the server's reference score.
const api = require('./api.js');

function readFile(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      success: ({ data }) => resolve(data),
      fail: () => reject(new Error('读取录音失败，请重新录一遍')),
    });
  });
}

async function createSession(soundId, wordIds) {
  const { id } = await api.request({
    path: '/api/sessions', method: 'POST', data: { sounds: [soundId], wordIds, limit: wordIds.length },
  });
  return id;
}

async function upload(sessionId, wordId, filePath) {
  const data = await readFile(filePath);
  const { id } = await api.request({
    path: `/api/attempts?sessionId=${sessionId}&wordId=${encodeURIComponent(wordId)}`,
    method: 'POST', data, header: { 'Content-Type': 'audio/mpeg' },
  });
  return id;
}

async function assess(attemptId) {
  return view(await api.request({
    path: `/api/attempts/${attemptId}/assess?stored=1`, method: 'POST', data: {}, timeout: 40000,
  }));
}

function view(result) {
  if (!result) return null;
  const decision = result.decision && result.decision.version === 1 ? result.decision : null;
  const retryAudio = Boolean(decision && decision.state === 'retry_audio');
  const noSpeech = Boolean(result.noSpeech);
  const lowConfidence = Boolean(!noSpeech && decision && !retryAudio && (decision.state === 'uncertain' || decision.confidence === 'low'));
  const scored = !noSpeech && !retryAudio && typeof result.score === 'number';
  let message = result.feedback || (scored ? '' : '没有听清楚，请再说一次。');
  let clear = false;
  if (noSpeech) {
    message = result.feedback || '没有听清楚，请大声一点再说一次。';
  } else if (decision) {
    clear = decision.state === 'matched' && decision.action === 'continue';
    if (retryAudio) {
      message = decision.message || result.feedback || '这段录音还不能用来判断，可以再说一次，或进入下一个。';
    } else if (lowConfidence) {
      message = decision.message || '这次识别把握较低，建议回听录音确认，或再试一次。';
    } else {
      message = result.feedback || decision.message || (clear ? '听起来很清楚，真棒！' : '再试一次吧。');
    }
  } else {
    clear = scored && result.score >= 80 && !result.extraSpeech && !result.mixedLanguage;
  }
  return {
    scored,
    score: scored ? result.score : null,
    clear,
    retryAudio,
    lowConfidence,
    decision,
    message,
    feedback: message,
    heard: scored ? (result.recognized || '') : '',
    parentMessage: decision ? (decision.parentMessage || '') : '',
    observation: result.observation || null,
  };
}

async function observe(attemptId, observation) {
  return api.request({
    path: `/api/attempts/${attemptId}/observation`,
    method: 'POST',
    data: { observation },
  });
}

module.exports = { createSession, upload, assess, view, observe };
