// WeChat mini program login. A WeChat user is linked to an existing family account once,
// then signs in automatically. Only a hash of the openid is stored.
import crypto from 'node:crypto';
import { fail, nowIso, sha } from './families.mjs';

const TICKET_MS = 10 * 60 * 1000;
const EXPIRED_CODES = [40029, 40163];

export function createWechat({ db, families, fetch = globalThis.fetch, env = process.env, now = Date.now }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS wechat_bindings (
      openid_hash TEXT PRIMARY KEY,
      family_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS wechat_bindings_family ON wechat_bindings(family_id);
  `);
  families.hooks.passwordChanged = (familyId) => {
    db.prepare('DELETE FROM wechat_bindings WHERE family_id = ?').run(familyId);
  };

  const tickets = new Map();
  function issueTicket(openidHash) {
    for (const [key, value] of tickets) if (value.until <= now()) tickets.delete(key);
    const ticket = crypto.randomBytes(24).toString('hex');
    tickets.set(ticket, { openidHash, until: now() + TICKET_MS });
    return ticket;
  }

  async function openidHash(code) {
    const appId = env.WECHAT_APP_ID;
    const secret = env.WECHAT_APP_SECRET;
    if (!appId || !secret) fail(503, '服务器尚未配置微信登录');
    if (typeof code !== 'string' || !code || code.length > 200) fail(400, '微信登录信息无效，请重试');
    const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
    url.search = new URLSearchParams({ appid: appId, secret, js_code: code, grant_type: 'authorization_code' });
    let data;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      data = await response.json();
    } catch (error) {
      // The URL contains the secret, so log only the kind of failure.
      console.error('WeChat login request failed:', error.name);
      fail(503, '暂时连不上微信，请稍后再试');
    }
    if (EXPIRED_CODES.includes(data?.errcode)) fail(400, '微信登录已过期，请重试');
    if (typeof data?.openid !== 'string' || !data.openid) {
      console.error('WeChat login rejected, errcode:', Number(data?.errcode) || 'unknown');
      fail(503, '微信登录暂时不可用，请稍后再试');
    }
    return sha(`${appId}:${data.openid}`);
  }

  async function handlePublic(req, res, url, { json, readBody }) {
    if (req.method !== 'POST') return false;
    if (url.pathname === '/api/auth/wechat') {
      const body = await families.readJson(req, readBody);
      families.rateLimit(`wechat:${families.clientIp(req)}`, 60);
      const hash = await openidHash(body.code);
      const row = db.prepare('SELECT family_id FROM wechat_bindings WHERE openid_hash = ?').get(hash);
      const family = row && families.family(row.family_id);
      if (!family) {
        json(res, 200, { ok: true, bound: false, ticket: issueTicket(hash) });
        return true;
      }
      if (family.disabled) fail(403, '这个家庭账号已停用');
      families.issue(req, res, family.id, { ok: true, bound: true }, 'wechat', true);
      return true;
    }
    if (url.pathname === '/api/auth/wechat/bind') {
      const body = await families.readJson(req, readBody);
      const ticket = String(body.ticket || '');
      const saved = tickets.get(ticket);
      if (!saved || saved.until <= now()) fail(400, '绑定已过期，请重新进入登录页');
      const family = families.login(req, body.account, body.password);
      tickets.delete(ticket);
      db.prepare(`INSERT INTO wechat_bindings (openid_hash, family_id, created_at) VALUES (?, ?, ?)
        ON CONFLICT(openid_hash) DO UPDATE SET family_id = excluded.family_id, created_at = excluded.created_at`)
        .run(saved.openidHash, family.id, nowIso());
      families.issue(req, res, family.id, { ok: true }, 'wechat', true);
      return true;
    }
    return false;
  }

  async function handle(req, res, url, { json, readBody }) {
    if (req.method !== 'POST' || url.pathname !== '/api/auth/wechat/unbind') return false;
    const body = await families.readJson(req, readBody);
    const hash = await openidHash(body.code);
    db.prepare('DELETE FROM wechat_bindings WHERE openid_hash = ? AND family_id = ?').run(hash, families.familyId());
    families.revoke(req);
    json(res, 200, { ok: true });
    return true;
  }

  return { handlePublic, handle };
}
