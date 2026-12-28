import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { createFamilies, DEFAULT_FAMILY } from './families.mjs';
import { createWechat } from './wechat.mjs';

const SECRET = 'test-secret-value';
const SESSION_KEY = 'test-session-key';
const PASSWORD = 'correct-password';

function setup({ env = { WECHAT_APP_ID: 'wxtest', WECHAT_APP_SECRET: SECRET }, reply } = {}) {
  process.env.MULTI_FAMILY = '1';
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-test-'));
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE sessions (id TEXT PRIMARY KEY, created_at TEXT, sounds TEXT, word_ids TEXT, finished_at TEXT);
    CREATE TABLE attempts (id TEXT PRIMARY KEY, session_id TEXT, word_id TEXT, created_at TEXT, audio_file TEXT, mark TEXT);
    CREATE TABLE demos (word_id TEXT PRIMARY KEY, audio_file TEXT, updated_at TEXT, source TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  `);
  const setting = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value || '';
  const saveSetting = (key, value) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?, ?)').run(key, value);
  process.env.ADMIN_ACCOUNT = 'parent';
  process.env.ADMIN_PASSWORD = PASSWORD;
  const families = createFamilies({ db, dataDir, setting, saveSetting });
  delete process.env.ADMIN_ACCOUNT;
  delete process.env.ADMIN_PASSWORD;

  const clock = { now: Date.now() };
  const calls = [];
  const wechat = createWechat({
    db, families, env, now: () => clock.now,
    fetch: async (url) => {
      calls.push(String(url));
      const code = new URL(url).searchParams.get('js_code');
      return { ok: true, json: async () => (reply ? reply(code) : { openid: `openid-${code}`, session_key: SESSION_KEY }) };
    },
  });

  async function call(pathname, body = {}, token = '') {
    const req = Readable.from([]);
    req.method = 'POST';
    req.headers = token ? { authorization: `Bearer ${token}` } : {};
    req.socket = { remoteAddress: '127.0.0.1' };
    const out = { status: 0, text: '' };
    const res = {
      headers: {},
      getHeader(k) { return this.headers[k]; },
      setHeader(k, v) { this.headers[k] = v; },
      writeHead(status) { out.status = status; },
      end(text) { out.text = text || ''; },
    };
    const json = (r, status, value) => { r.writeHead(status); r.end(JSON.stringify(value)); };
    const readBody = async () => Buffer.from(JSON.stringify(body));
    const url = new URL(pathname, 'http://localhost');
    const tools = { json, readBody };
    await families.storage.run({}, async () => {
      try {
        if (await families.handlePublic(req, res, url, tools)) return;
        if (await wechat.handlePublic(req, res, url, tools)) return;
        const c = families.resolve(req);
        if (!c) { json(res, 401, { error: '请先登录' }); return; }
        Object.assign(families.maybeCtx(), c);
        if (await families.handle(req, res, url, tools)) return;
        if (await wechat.handle(req, res, url, tools)) return;
        json(res, 404, {});
      } catch (error) {
        json(res, error.status || 500, { error: error.message });
      }
    });
    return { status: out.status, body: JSON.parse(out.text || '{}'), text: out.text };
  }
  const bind = async (code) => {
    const { body } = await call('/api/auth/wechat', { code });
    return call('/api/auth/wechat/bind', { ticket: body.ticket, account: 'parent', password: PASSWORD });
  };
  return { db, call, bind, calls, clock };
}

test('wechat login needs server configuration', async () => {
  const { call, calls } = setup({ env: {} });
  const res = await call('/api/auth/wechat', { code: 'a' });
  assert.equal(res.status, 503);
  assert.match(res.body.error, /尚未配置微信登录/);
  assert.equal(calls.length, 0);
});

test('first login binds a family account and later logins are automatic', async () => {
  const { db, call, calls } = setup();
  const first = await call('/api/auth/wechat', { code: 'mom' });
  assert.equal(first.status, 200);
  assert.equal(first.body.bound, false);
  assert.equal(first.body.token, undefined);

  const wrong = await call('/api/auth/wechat/bind', { ticket: first.body.ticket, account: 'parent', password: 'wrong-password' });
  assert.equal(wrong.status, 401);
  const bound = await call('/api/auth/wechat/bind', { ticket: first.body.ticket, account: 'parent', password: PASSWORD });
  assert.equal(bound.status, 200);
  assert.equal((await call('/api/family/consent', { consent: true }, bound.body.token)).status, 200);

  const reused = await call('/api/auth/wechat/bind', { ticket: first.body.ticket, account: 'parent', password: PASSWORD });
  assert.equal(reused.status, 400);

  const again = await call('/api/auth/wechat', { code: 'mom' });
  assert.equal(again.body.bound, true);
  assert.ok(again.body.token);
  assert.equal((await call('/api/auth/wechat', { code: 'stranger' })).body.bound, false);

  assert.ok(calls[0].includes(SECRET), 'the secret is sent only to WeChat');
  const row = db.prepare('SELECT * FROM wechat_bindings').get();
  assert.equal(JSON.stringify(row).includes('openid-mom'), false);
  for (const res of [first, wrong, bound, reused, again]) {
    for (const hidden of [SECRET, SESSION_KEY, 'openid-']) assert.equal(res.text.includes(hidden), false);
  }
});

test('binding tickets expire after ten minutes', async () => {
  const { call, clock } = setup();
  const { body } = await call('/api/auth/wechat', { code: 'mom' });
  clock.now += 10 * 60 * 1000 + 1;
  const res = await call('/api/auth/wechat/bind', { ticket: body.ticket, account: 'parent', password: PASSWORD });
  assert.equal(res.status, 400);
});

test('disabled families cannot log in through wechat', async () => {
  const { db, call, bind } = setup();
  await bind('mom');
  db.prepare('UPDATE families SET disabled = 1 WHERE id = ?').run(DEFAULT_FAMILY);
  const res = await call('/api/auth/wechat', { code: 'mom' });
  assert.equal(res.status, 403);
  assert.equal(res.body.token, undefined);
});

test('changing the password removes wechat bindings', async () => {
  const { call, bind } = setup();
  const { body } = await bind('mom');
  const changed = await call('/api/family/account', { currentPassword: PASSWORD, account: 'parent', password: 'another-password' }, body.token);
  assert.equal(changed.status, 200);
  assert.equal((await call('/api/auth/wechat', { code: 'mom' })).body.bound, false);
});

test('unbinding removes only this wechat account and signs out', async () => {
  const { call, bind } = setup();
  const mom = await bind('mom');
  await bind('dad');
  assert.equal((await call('/api/auth/wechat/unbind', { code: 'mom' })).status, 401);
  assert.equal((await call('/api/auth/wechat/unbind', { code: 'mom' }, mom.body.token)).status, 200);
  assert.equal((await call('/api/family/consent', { consent: true }, mom.body.token)).status, 401);
  assert.equal((await call('/api/auth/wechat', { code: 'mom' })).body.bound, false);
  assert.equal((await call('/api/auth/wechat', { code: 'dad' })).body.bound, true);
});

test('wechat errors are reported without leaking details', async (t) => {
  const logs = [];
  t.mock.method(console, 'error', (...args) => logs.push(args.join(' ')));
  const { call } = setup({
    reply: (code) => (code === 'old' ? { errcode: 40029, errmsg: 'invalid code' } : { errcode: 40125, errmsg: `invalid appsecret ${SECRET}` }),
  });
  assert.equal((await call('/api/auth/wechat', { code: 'old' })).status, 400);
  const res = await call('/api/auth/wechat', { code: 'x' });
  assert.equal(res.status, 503);
  assert.equal((res.text + logs.join()).includes(SECRET), false);
  assert.ok(logs.some((line) => line.includes('40125')));
  assert.equal((await call('/api/auth/wechat', {})).status, 400);
});
