// The signed-in family: account, children and recording consent.
const api = require('./api.js');

let me = null;

function view(data) {
  const child = data.children.find((c) => c.id === data.childId) || null;
  return {
    account: data.family.account,
    consent: data.family.consent,
    children: data.children.map(({ id, nickname }) => ({ id, nickname })),
    child: child && { id: child.id, nickname: child.nickname },
  };
}

function clear() {
  me = null;
  wx.removeStorageSync(api.TOKEN);
  wx.removeStorageSync(api.CHILD);
}

async function load(force) {
  if (me && !force) return me;
  me = null;
  const get = () => api.request({ path: '/api/me' });
  let data;
  try {
    data = await get();
  } catch (error) {
    // The saved child was deleted elsewhere; api.js has already forgotten it.
    if (error.status !== 409) throw error;
    data = await get();
  }
  me = view(data);
  return me;
}

async function bind(ticket, account, password) {
  const body = api.unwrap(await api.send({
    path: '/api/auth/wechat/bind', method: 'POST', data: { ticket, account, password },
  }));
  clear();
  wx.setStorageSync(api.TOKEN, body.token);
  return load(true);
}

async function unbind() {
  const code = await api.loginCode();
  await api.request({ path: '/api/auth/wechat/unbind', method: 'POST', data: { code } });
  clear();
}

// Call only when consent is missing: the server also resets the cloud scoring choice here.
async function agree() {
  await api.request({ path: '/api/family/consent', method: 'POST', data: { consent: true } });
  if (me) me.consent = true;
}

function selectChild(id) {
  wx.setStorageSync(api.CHILD, id);
  return load(true);
}

module.exports = { load, bind, unbind, agree, selectChild, current: () => me };
