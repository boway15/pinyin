// Requests to the home server. Signs in with WeChat again when the token has expired.
const config = require('../config.js');

const TOKEN = 'session_token';
const CHILD = 'child_id';
let loginTask = null;

const online = () => config.mode === 'online';

function apiError(message, extra) {
  return Object.assign(new Error(message), extra);
}

function headers(extra) {
  const token = wx.getStorageSync(TOKEN);
  const child = wx.getStorageSync(CHILD);
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(child ? { 'X-Child-Id': child } : {}),
    ...extra,
  };
}

function networkError(error) {
  const slow = /timeout/i.test((error && error.errMsg) || '');
  return apiError(slow ? '网络太慢，请再试一次' : '连不上服务器，请检查网络', { network: true });
}

function send({ path, method = 'GET', data, header, timeout = 20000 }) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: config.apiBase + path, method, data, timeout,
      header: headers(header),
      success: resolve,
      fail: (error) => reject(networkError(error)),
    });
  });
}

function unwrap({ statusCode, data }) {
  if (statusCode >= 200 && statusCode < 300) return data;
  const body = data && typeof data === 'object' ? data : {};
  if (body.code === 'CHILD_CHANGED') wx.removeStorageSync(CHILD);
  throw apiError(body.error || '服务器暂时不可用，请稍后再试', { status: statusCode });
}

function loginCode() {
  return new Promise((resolve, reject) => {
    wx.login({
      success: ({ code }) => (code ? resolve(code) : reject(apiError('微信登录失败，请重试'))),
      fail: () => reject(apiError('微信登录失败，请重试')),
    });
  });
}

async function signIn() {
  // Keep the old token until this finishes: withLogin compares it to detect a finished sign-in.
  const code = await loginCode();
  const body = unwrap(await send({ path: '/api/auth/wechat', method: 'POST', data: { code } }));
  if (!body.bound) {
    wx.removeStorageSync(TOKEN);
    throw apiError('请先绑定家庭账号', { ticket: body.ticket });
  }
  wx.setStorageSync(TOKEN, body.token);
}

// Simultaneous callers share one sign-in. Rejects with error.ticket when no account is linked yet.
function login() {
  if (!online()) return Promise.reject(apiError('当前是离线模式'));
  if (!loginTask) {
    const done = () => { loginTask = null; };
    loginTask = signIn();
    loginTask.then(done, done);
  }
  return loginTask;
}

async function withLogin(run) {
  if (!online()) throw apiError('当前是离线模式');
  if (!wx.getStorageSync(TOKEN)) await login();
  const token = wx.getStorageSync(TOKEN);
  const response = await run();
  if (response.statusCode !== 401) return response;
  // Another request may already have replaced the expired token.
  if (wx.getStorageSync(TOKEN) === token) await login();
  return run();
}

async function request(options) {
  return unwrap(await withLogin(() => send(options)));
}

// Audio players cannot send the login token, so files are downloaded first.
async function download(path) {
  const { tempFilePath } = await withLogin(async () => {
    const response = await new Promise((resolve, reject) => {
      wx.downloadFile({
        url: config.apiBase + path, header: headers(), timeout: 20000,
        success: resolve,
        fail: (error) => reject(networkError(error)),
      });
    });
    if (response.statusCode !== 200 && response.statusCode !== 401) {
      throw apiError('录音已删除或暂时无法播放', { status: response.statusCode });
    }
    return response;
  });
  if (!tempFilePath) throw apiError('录音暂时无法播放');
  return tempFilePath;
}

module.exports = { TOKEN, CHILD, online, send, unwrap, loginCode, login, request, download };
