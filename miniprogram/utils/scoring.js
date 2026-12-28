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
  const scored = !result.noSpeech && typeof result.score === 'number';
  return {
    scored,
    score: scored ? result.score : null,
    clear: scored && result.score >= 80,
    feedback: result.feedback || (scored ? '' : '没有听清楚，请再说一次。'),
    heard: scored ? result.recognized || '' : '',
  };
}

module.exports = { createSession, upload, assess, view };
