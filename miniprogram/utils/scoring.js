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
  const scored = !result.noSpeech && typeof result.score === 'number';
  let message = '可以再听示范，或点下一个继续。';
  let clear = false;
  if (decision) {
    clear = decision.state === 'matched' && decision.action === 'continue';
    message = decision.message || (decision.state === 'matched' ? '这次听到了。'
      : decision.state === 'retry_audio' ? (result.feedback || '这段录音还不能用来判断，可以再说一次，或进入下一个。')
        : '谢谢你说给我听。');
  } else if (result.noSpeech && result.feedback) {
    message = result.feedback;
  }
  return {
    scored,
    score: scored ? result.score : null,
    clear,
    decision,
    message,
    feedback: message,
    heard: '',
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
