import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { allSyllables, extraWords } from './syllables.mjs';

const require = createRequire(import.meta.url);
const root = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.join(root, 'miniprogram');
const load = (file) => require(path.join(appDir, file));
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const ME = {
  family: { account: 'parent', consent: true },
  childId: 'c1',
  children: [{ id: 'c1', nickname: '小兔' }, { id: 'c2', nickname: '小熊' }],
};

// respond(request) returns [status, body], or a promise of it.
function start({ mode = 'online', token = 'good', respond = () => null } = {}) {
  for (const key of Object.keys(require.cache)) if (key.startsWith(appDir)) delete require.cache[key];
  const storage = new Map(token ? [['session_token', token]] : []);
  const requests = [];
  const modals = [];
  const recorder = { start() {}, stop() {} };
  for (const name of ['onStart', 'onStop', 'onError', 'onInterruptionBegin']) {
    recorder[name] = (fn) => { recorder[`fire${name.slice(2)}`] = fn; };
  }
  const defaults = (r) => {
    if (r.path === '/api/me') return [200, ME];
    if (r.path === '/api/sessions') return [200, { id: 's1' }];
    if (r.path.startsWith('/api/attempts?')) return [200, { id: 'a1' }];
    if (r.path.endsWith('/assess?stored=1')) return [200, { score: 92, feedback: '真棒', recognized: '狗', decision: { version: 1, state: 'uncertain', action: 'continue', message: '谢谢你说给我听。' } }];
    return [200, { ok: true }];
  };
  globalThis.wx = {
    getStorageSync: (k) => storage.get(k) ?? '',
    setStorageSync: (k, v) => storage.set(k, v),
    removeStorageSync: (k) => storage.delete(k),
    login: ({ success }) => success({ code: 'code' }),
    async request(options) {
      const r = { ...options, path: options.url.replace('https://py.al6s.cn', '') };
      requests.push(r);
      const [statusCode, data] = await ((await respond(r)) || defaults(r));
      if (statusCode === 0) options.fail({ errMsg: 'request:fail' });
      else options.success({ statusCode, data });
    },
    getRecorderManager: () => recorder,
    getFileSystemManager: () => ({ unlink() {}, readFile: ({ success }) => success({ data: new ArrayBuffer(8) }) }),
    authorize: ({ success }) => success(),
    setNavigationBarTitle() {}, showToast() {}, reLaunch() {},
    showModal: (options) => modals.push(options),
  };
  load('config.js').mode = mode;
  return { storage, requests, modals, recorder };
}

async function openPractice(options) {
  const env = start(options);
  let page;
  globalThis.Page = (value) => { page = value; };
  load('pages/practice/practice.js');
  page.data = { ...page.data };
  page.setData = (changes) => Object.assign(page.data, changes);
  page.onLoad({ id: 'g', index: '1' });
  page.onShow();
  await settle();
  const record = async (file = 'tmp') => {
    page.toggleRecord();
    env.recorder.fireStart();
    page.toggleRecord();
    env.recorder.fireStop({ tempFilePath: file, duration: 900 });
    await settle();
  };
  const count = (part) => env.requests.filter((r) => r.path.includes(part)).length;
  return { ...env, page, record, count };
}

test('a high score marked uncertain is not treated as clear', () => {
  start();
  const scoring = load('utils/scoring.js');
  const uncertain = scoring.view({ score: 100, recognized: '故事书 color', decision: { version: 1, state: 'uncertain', action: 'continue' } });
  assert.equal(uncertain.clear, false);
  assert.equal(uncertain.lowConfidence, true);
  assert.equal(uncertain.score, 100);
  assert.equal(uncertain.heard, '故事书 color');
  assert.match(uncertain.message, /把握较低|回听/);
  const silent = scoring.view({
    noSpeech: true,
    feedback: '没有听清楚，请大声一点再说一次。',
    decision: { version: 1, state: 'uncertain', action: 'continue', reason: 'insufficient_evidence', message: '这次识别把握较低，建议回听录音确认，或再试一次。' },
  });
  assert.equal(silent.scored, false);
  assert.equal(silent.lowConfidence, false);
  assert.match(silent.message, /没有听清楚/);
  assert.doesNotMatch(silent.message, /把握较低/);
  const matched = scoring.view({ score: 95, recognized: '苹果', feedback: '听起来很清楚，真棒！', decision: { version: 1, state: 'matched', action: 'continue' } });
  assert.equal(matched.clear, true);
  assert.equal(matched.score, 95);
  assert.equal(matched.heard, '苹果');
  const legacy = scoring.view({ score: 100, feedback: '真棒', recognized: '苹果' });
  assert.equal(legacy.clear, true);
  assert.equal(legacy.score, 100);
});

test('every mini program word maps to a server item with the same sound', () => {
  const words = [...JSON.parse(fs.readFileSync(path.join(root, 'content/words.json'), 'utf8')).words, ...extraWords, ...allSyllables()];
  const items = new Map(words.map((w) => [w.id, w]));
  const { sounds } = load('data/words.js');
  const ids = load('data/server-ids.js');
  let total = 0;
  for (const sound of Object.values(sounds)) {
    for (const word of sound.words) {
      const item = items.get(ids[sound.id][word.text]);
      assert.ok(item, `${sound.id}:${word.text}`);
      assert.equal(item.sound, sound.id);
      assert.equal(item.speak || item.text, word.text);
      total++;
    }
  }
  assert.equal(total, 106);
});

test('offline mode makes no requests', async () => {
  const { record, requests, page } = await openPractice({ mode: 'offline' });
  await record();
  assert.equal(page.data.mine, 'tmp');
  assert.equal(requests.length, 0);
  await assert.rejects(load('utils/api.js').request({ path: '/api/me' }), /离线模式/);
  assert.equal(requests.length, 0);
});

test('an expired token signs in once for simultaneous requests and retries once', async () => {
  const { requests, storage } = start({
    token: 'old',
    respond: (r) => {
      if (r.path === '/api/auth/wechat') return [200, { bound: true, token: 'new' }];
      return r.header.Authorization === 'Bearer new' ? [200, { ok: true }] : [401, { error: '请先登录' }];
    },
  });
  const api = load('utils/api.js');
  await Promise.all([api.request({ path: '/api/x' }), api.request({ path: '/api/y' })]);
  assert.equal(requests.filter((r) => r.path === '/api/auth/wechat').length, 1);
  assert.equal(storage.get('session_token'), 'new');

  const again = start({ respond: (r) => (r.path === '/api/auth/wechat' ? [200, { bound: true, token: 'new' }] : [401, { error: '请先登录' }]) });
  await assert.rejects(load('utils/api.js').request({ path: '/api/x' }), /请先登录/);
  assert.equal(again.requests.filter((r) => r.path === '/api/x').length, 2);
});

test('an unlinked wechat account gets a ticket and can bind', async () => {
  const { storage } = start({
    token: '',
    respond: (r) => {
      if (r.path === '/api/auth/wechat') return [200, { bound: false, ticket: 't1' }];
      if (r.path === '/api/auth/wechat/bind') return r.data.password === 'right' ? [200, { token: 'new' }] : [401, { error: '账号或密码不对' }];
      return null;
    },
  });
  const session = load('utils/session.js');
  await assert.rejects(session.load(), (error) => error.ticket === 't1');
  await assert.rejects(session.bind('t1', 'parent', 'wrong'), /账号或密码不对/);
  const me = await session.bind('t1', 'parent', 'right');
  assert.equal(me.child.nickname, '小兔');
  assert.equal(storage.get('session_token'), 'new');
});

test('a deleted child selection is forgotten and the default child is used', async () => {
  const { storage } = start({ respond: (r) => (r.header['X-Child-Id'] ? [409, { error: '孩子档案已变更', code: 'CHILD_CHANGED' }] : null) });
  storage.set('child_id', 'gone');
  assert.equal((await load('utils/session.js').load()).child.id, 'c1');
  assert.equal(storage.has('child_id'), false);
});

test('a recording is uploaded as mp3 and scored', async () => {
  const { page, record, requests, count } = await openPractice();
  await record();
  assert.equal(page.data.result.clear, false);
  assert.equal(page.data.result.score, 92);
  assert.equal(page.data.result.lowConfidence, true);
  assert.equal(page.data.result.heard, '狗');
  const upload = requests.find((r) => r.path.startsWith('/api/attempts?'));
  assert.equal(upload.header['Content-Type'], 'audio/mpeg');
  assert.ok(upload.data instanceof ArrayBuffer);
  await record('tmp2');
  assert.equal(count('/api/sessions'), 1);
  assert.equal(count('/api/attempts?'), 2);
});

test('a late score is not shown on the next word', async () => {
  let finish;
  const { page, record } = await openPractice({
    respond: (r) => (r.path.endsWith('/assess?stored=1') ? new Promise((resolve) => { finish = () => resolve([200, { score: 20 }]); }) : null),
  });
  await record();
  assert.equal(page.data.scoring, true);
  page.next();
  finish();
  await settle();
  assert.equal(page.data.result, null);
  assert.equal(page.data.scoring, false);
});

test('scoring again after a failure does not upload twice', async () => {
  let failed = false;
  const { page, record, count } = await openPractice({
    respond: (r) => {
      if (!r.path.endsWith('/assess?stored=1') || failed) return null;
      failed = true;
      return [422, { error: '暂时无法评分' }];
    },
  });
  await record();
  assert.equal(page.data.scoreError, '暂时无法评分');
  assert.equal(page.data.mine, 'tmp');
  page.requestScore();
  await settle();
  assert.equal(page.data.result.message, '谢谢你说给我听。');
  assert.equal(count('/api/attempts?'), 1);
});

test('recording waits for consent, and declining keeps it on the phone', async () => {
  const respond = (r) => (r.path === '/api/me' ? [200, { ...ME, family: { account: 'parent', consent: false } }] : null);
  const declined = await openPractice({ respond });
  declined.page.toggleRecord();
  assert.equal(declined.modals.length, 1);
  await declined.modals[0].success({ confirm: false });
  declined.recorder.fireStart();
  declined.page.toggleRecord();
  declined.recorder.fireStop({ tempFilePath: 'tmp', duration: 900 });
  await settle();
  assert.equal(declined.page.data.mine, 'tmp');
  assert.equal(declined.count('/api/attempts'), 0);
  assert.equal(declined.count('/api/family/consent'), 0);

  const agreed = await openPractice({ respond });
  agreed.page.toggleRecord();
  await agreed.modals[0].success({ confirm: true });
  agreed.recorder.fireStart();
  agreed.page.toggleRecord();
  agreed.recorder.fireStop({ tempFilePath: 'tmp', duration: 900 });
  await settle();
  assert.equal(agreed.count('/api/family/consent'), 1);
  assert.equal(agreed.page.data.result.clear, false);
  assert.equal(agreed.page.data.result.message, '谢谢你说给我听。');
});

test('recording still works on the phone without signing in or network', async () => {
  for (const reply of [[200, { bound: false, ticket: 't' }], [0]]) {
    const { page, record, count } = await openPractice({ token: '', respond: () => reply });
    await record();
    assert.equal(page.data.mine, 'tmp');
    assert.equal(page.data.signedIn, false);
    assert.equal(count('/api/attempts'), 0);
  }
});

test('the server saves mini program recordings as mp3', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-server-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root, stdio: 'ignore',
    env: {
      ...process.env, DATA_DIR: dataDir, PORT: String(port), PREPARE_AUDIO: '0', PRELOAD_RECOGNITION: '0',
      MULTI_FAMILY: '1', ADMIN_ACCOUNT: 'parent', ADMIN_PASSWORD: 'test-password', WECHAT_APP_ID: '', WECHAT_APP_SECRET: '',
    },
  });
  t.after(async () => {
    const closed = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await closed;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* still starting */ }
    if (i > 100) throw new Error('server did not start');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  let token = '';
  const post = async (url, body, type = 'application/json') => {
    const res = await fetch(base + url, {
      method: 'POST', body: type === 'application/json' ? JSON.stringify(body) : body,
      headers: { 'Content-Type': type, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    return { status: res.status, body: await res.json() };
  };
  assert.equal((await fetch(`${base}/api/me`)).status, 401);
  assert.equal((await post('/api/auth/wechat', { code: 'x' })).status, 503);
  token = (await post('/api/auth/login', { account: 'parent', password: 'test-password', returnToken: true })).body.token;
  await post('/api/family/consent', { consent: true });

  const ids = Object.values(load('data/server-ids.js').b);
  const created = await post('/api/sessions', { sounds: ['b'], wordIds: ids, limit: ids.length });
  assert.deepEqual(created.body.words.map((w) => w.id), ids);
  const saved = await post(`/api/attempts?sessionId=${created.body.id}&wordId=${ids[0]}`, Buffer.from([0xff, 0xfb, 0x90, 0]), 'audio/mpeg');
  assert.match(saved.body.audioUrl, /\.mp3$/);
  const audio = await fetch(base + saved.body.audioUrl, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(audio.headers.get('content-type'), 'audio/mpeg');
});
