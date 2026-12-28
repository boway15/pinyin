import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

export const DEFAULT_FAMILY = 'default';
export const DEFAULT_CHILD = 'default-child';
export const INITIALS = ['b','p','m','f','d','t','n','l','g','k','h','j','q','x','zh','ch','sh','r','z','c','s'];
const DAY = 86400000;

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function fail(status, message) { throw new HttpError(status, message); }
export const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomBytes(8).toString('hex');
export const sha = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
export function parse(value, fallback = null) {
  try { return value == null || value === '' ? fallback : JSON.parse(value); } catch { return fallback; }
}

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 32).toString('hex');
}
function verifyPassword(password, family) {
  const salt = family?.password_salt || '00000000000000000000000000000000';
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  if (!family?.password_hash) return false;
  const expected = Buffer.from(family.password_hash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function createFamilies({ db, dataDir, setting, saveSetting }) {
  const storage = new AsyncLocalStorage();
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='families'").get();
  if (!exists) {
    const count = db.prepare('SELECT (SELECT COUNT(*) FROM sessions) + (SELECT COUNT(*) FROM demos) + (SELECT COUNT(*) FROM settings) AS n').get().n;
    if (count > 0) {
      const dir = path.join(dataDir, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `before-families-${Date.now()}.db`);
      db.prepare('VACUUM INTO ?').run(file);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS families (
      id TEXT PRIMARY KEY,
      account TEXT UNIQUE,
      password_salt TEXT,
      password_hash TEXT,
      invite_code TEXT,
      consent_at TEXT,
      cloud_consent INTEGER NOT NULL DEFAULT 0,
      is_admin INTEGER NOT NULL DEFAULT 0,
      disabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS children (
      id TEXT PRIMARY KEY,
      family_id TEXT NOT NULL,
      nickname TEXT NOT NULL,
      birth_ym TEXT,
      dialect TEXT NOT NULL DEFAULT '',
      therapist_targets_json TEXT NOT NULL DEFAULT '[]',
      vad_silence_ms INTEGER NOT NULL DEFAULT 2000,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS children_family ON children(family_id);
    CREATE TABLE IF NOT EXISTS auth_tokens (
      token_hash TEXT PRIMARY KEY,
      family_id TEXT NOT NULL,
      child_id TEXT,
      kind TEXT NOT NULL DEFAULT 'account',
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invitations (
      code TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_by TEXT,
      used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS family_demos (
      family_id TEXT NOT NULL,
      word_id TEXT NOT NULL,
      audio_file TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'parent',
      PRIMARY KEY (family_id, word_id)
    );
    CREATE TABLE IF NOT EXISTS child_progress (
      child_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      key TEXT NOT NULL,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (child_id, scope, key)
    );
  `);
  const cols = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
  if (!cols.includes('child_id')) db.exec('ALTER TABLE sessions ADD COLUMN child_id TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS sessions_child ON sessions(child_id)');

  transaction(db, () => {
    const now = nowIso();
    db.prepare('INSERT OR IGNORE INTO families (id, is_admin, created_at) VALUES (?, 1, ?)').run(DEFAULT_FAMILY, now);
    if (!setting('families_migrated')) {
      db.prepare('INSERT OR IGNORE INTO children (id, family_id, nickname, created_at) VALUES (?, ?, ?, ?)')
        .run(DEFAULT_CHILD, DEFAULT_FAMILY, '小朋友', now);
      db.prepare('UPDATE sessions SET child_id = ? WHERE child_id IS NULL').run(DEFAULT_CHILD);
      db.prepare(`INSERT OR IGNORE INTO family_demos (family_id, word_id, audio_file, updated_at, source)
        SELECT ?, word_id, audio_file, updated_at, 'parent' FROM demos WHERE source = 'parent'`).run(DEFAULT_FAMILY);
      db.prepare("DELETE FROM demos WHERE source = 'parent'").run();
      const hospital = setting('hospital_progress');
      if (hospital) {
        db.prepare("INSERT OR IGNORE INTO child_progress (child_id, scope, key, value_json, updated_at) VALUES (?, 'hospital', 'progress', ?, ?)")
          .run(DEFAULT_CHILD, hospital, now);
      }
      saveSetting('families_migrated', '1');
    }
  });
  db.exec(`
    CREATE INDEX IF NOT EXISTS family_demos_file ON family_demos(audio_file);
    CREATE INDEX IF NOT EXISTS demos_file ON demos(audio_file);
    CREATE INDEX IF NOT EXISTS attempts_file ON attempts(audio_file);
  `);

  function setPassword(familyId, account, password) {
    account = String(account || '').trim().toLowerCase();
    if (!/^[a-z0-9_\-\u4e00-\u9fa5]{3,32}$/.test(account)) fail(400, '账号需为 3～32 位字母、数字、下划线或汉字');
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) fail(400, '密码需为 8～128 位');
    const other = db.prepare('SELECT id FROM families WHERE account = ?').get(account);
    if (other && other.id !== familyId) fail(409, '这个账号已被使用');
    const salt = crypto.randomBytes(16).toString('hex');
    db.prepare('UPDATE families SET account = ?, password_salt = ?, password_hash = ? WHERE id = ?')
      .run(account, salt, hashPassword(password, salt), familyId);
  }

  if (process.env.ADMIN_ACCOUNT && process.env.ADMIN_PASSWORD) {
    const admin = db.prepare('SELECT * FROM families WHERE id = ?').get(DEFAULT_FAMILY);
    if (!admin.account) setPassword(DEFAULT_FAMILY, process.env.ADMIN_ACCOUNT, process.env.ADMIN_PASSWORD);
  }

  const multi = () => process.env.MULTI_FAMILY === '1' || setting('multi_family') === '1';
  const pinEnabled = () => setting('pin_enabled') === '1' && Boolean(setting('pin_hash'));
  let setupCode = '';
  function ensureSetupCode() {
    const admin = db.prepare('SELECT account FROM families WHERE id = ?').get(DEFAULT_FAMILY);
    if (multi() && !admin.account && !pinEnabled() && !setupCode) {
      setupCode = crypto.randomBytes(6).toString('hex');
      console.log(`首次启用多家庭模式，请在网页上使用一次性初始化码创建管理员：${setupCode}`);
    }
    return setupCode;
  }

  function family(id) { return db.prepare('SELECT * FROM families WHERE id = ?').get(id); }
  function childView(c) {
    if (!c) return null;
    let ageMonths = null;
    if (c.birth_ym && /^\d{4}-\d{2}$/.test(c.birth_ym)) {
      const [y, m] = c.birth_ym.split('-').map(Number);
      const d = new Date();
      ageMonths = Math.max(0, (d.getFullYear() - y) * 12 + d.getMonth() + 1 - m);
    }
    return {
      id: c.id, nickname: c.nickname, birthYm: c.birth_ym || '', ageMonths,
      dialect: c.dialect || '', therapistTargets: parse(c.therapist_targets_json, []),
      vadSilenceMs: c.vad_silence_ms || 2000, createdAt: c.created_at,
    };
  }
  function childrenOf(familyId) {
    return db.prepare('SELECT * FROM children WHERE family_id = ? ORDER BY created_at, rowid').all(familyId);
  }
  function getChild(id) { return childView(db.prepare('SELECT * FROM children WHERE id = ?').get(id)); }

  function ctx() {
    const c = storage.getStore();
    if (!c || !c.familyId) fail(401, '请先登录');
    return c;
  }
  function maybeCtx() { return storage.getStore() || null; }
  function childId() { return ctx().childId; }
  function familyId() { return ctx().familyId; }

  function readCookies(req) {
    const out = {};
    for (const part of String(req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (i < 0) continue;
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore malformed cookie */ }
    }
    return out;
  }
  function tokenOf(req) {
    const auth = String(req.headers.authorization || '');
    if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
    return readCookies(req).practice_session || '';
  }

  function resolve(req) {
    const token = tokenOf(req);
    let c = null;
    if (token) {
      const row = db.prepare(`SELECT t.*, f.is_admin, f.disabled FROM auth_tokens t
        JOIN families f ON f.id = t.family_id WHERE t.token_hash = ?`).get(sha(token));
      if (row && row.expires_at > Date.now() && !row.disabled) {
        c = { familyId: row.family_id, childId: row.child_id, isAdmin: Boolean(row.is_admin), tokenHash: row.token_hash };
      }
    }
    if (!c && !multi() && !pinEnabled()) {
      c = { familyId: DEFAULT_FAMILY, childId: readCookies(req).practice_child || DEFAULT_CHILD, isAdmin: true, anonymous: true };
    }
    if (!c) return null;
    const list = childrenOf(c.familyId);
    const requested = req.headers['x-child-id'];
    if (requested) {
      const match = list.find((x) => x.id === requested);
      if (match) c.childId = match.id;
      else c.childMismatch = true;
    }
    if (!list.some((x) => x.id === c.childId)) c.childId = list[0]?.id || null;
    return c;
  }

  function secure(req) {
    return Boolean(req.socket?.encrypted) || process.env.COOKIE_SECURE === '1'
      || (process.env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');
  }
  function cookie(req, name, value, maxAge = 30 * 86400) {
    return `${name}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure(req) ? '; Secure' : ''}`;
  }
  function addCookie(res, value) {
    const prev = res.getHeader('Set-Cookie');
    res.setHeader('Set-Cookie', prev ? [...(Array.isArray(prev) ? prev : [prev]), value] : [value]);
  }
  function revoke(req) {
    const token = tokenOf(req);
    if (token) db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').run(sha(token));
  }
  function issue(req, res, fid, body, kind = 'account', returnToken = false) {
    revoke(req);
    const token = crypto.randomBytes(32).toString('hex');
    const first = childrenOf(fid)[0];
    db.prepare('INSERT INTO auth_tokens (token_hash, family_id, child_id, kind, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(sha(token), fid, first?.id || null, kind, Date.now() + 30 * DAY, nowIso());
    db.prepare('DELETE FROM auth_tokens WHERE expires_at <= ?').run(Date.now());
    addCookie(res, cookie(req, 'practice_session', token));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(returnToken ? { ...body, token } : body));
  }

  const limits = new Map();
  function clientIp(req) {
    if (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-for']) {
      const parts = String(req.headers['x-forwarded-for']).split(',').map((s) => s.trim()).filter(Boolean);
      if (parts.length) return parts[parts.length - 1];
    }
    return req.socket?.remoteAddress || 'unknown';
  }
  function rateLimit(key, max = 10, windowMs = 10 * 60 * 1000) {
    const now = Date.now();
    let entry = limits.get(key);
    if (!entry || entry.until <= now) {
      entry = { count: 0, until: now + windowMs };
      limits.set(key, entry);
    }
    entry.count++;
    if (limits.size > 5000) {
      for (const [k, v] of limits) if (v.until <= now) limits.delete(k);
    }
    if (entry.count > max) fail(429, '操作太频繁，请稍后再试');
  }

  function getProgress(cid, scope, key, fallback = null) {
    if (!cid) return fallback;
    const row = db.prepare('SELECT value_json FROM child_progress WHERE child_id = ? AND scope = ? AND key = ?').get(cid, scope, key);
    return row ? parse(row.value_json, fallback) : fallback;
  }
  function setProgress(cid, scope, key, value) {
    if (!cid || !db.prepare('SELECT id FROM children WHERE id = ?').get(cid)) fail(404, '没有找到这个孩子的档案');
    db.prepare(`INSERT INTO child_progress (child_id, scope, key, value_json, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(child_id, scope, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
      .run(cid, scope, key, JSON.stringify(value), nowIso());
  }

  function validateChild(body, previous = null) {
    const nickname = String(body.nickname ?? previous?.nickname ?? '').trim();
    if (!nickname || [...nickname].length > 20) fail(400, '请填写 1～20 个字的孩子昵称');
    const birth = String(body.birthYm ?? previous?.birth_ym ?? '').trim();
    if (birth) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(birth)) fail(400, '出生年月格式不正确');
      const current = nowIso().slice(0, 7);
      if (birth > current || birth < '1990-01') fail(400, '请检查孩子的出生年月');
    }
    const dialect = String(body.dialect ?? previous?.dialect ?? '').trim().slice(0, 40);
    let targets = parse(previous?.therapist_targets_json, []);
    if (body.therapistTargets !== undefined) {
      if (!Array.isArray(body.therapistTargets) || body.therapistTargets.some((s) => !INITIALS.includes(s))) fail(400, '指定的目标音无效');
      targets = [...new Set(body.therapistTargets)].slice(0, 4);
    }
    const vad = Number(body.vadSilenceMs ?? previous?.vad_silence_ms ?? 2000);
    if (!Number.isFinite(vad) || vad < 1200 || vad > 5000) fail(400, '等待时间需在 1.2～5 秒之间');
    return { nickname, birth, dialect, targets, vad: Math.round(vad) };
  }
  function createChild(fid, body) {
    if (childrenOf(fid).length >= 10) fail(400, '每个家庭最多创建 10 个孩子档案');
    const v = validateChild(body);
    const id = newId();
    db.prepare(`INSERT INTO children (id, family_id, nickname, birth_ym, dialect, therapist_targets_json, vad_silence_ms, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, fid, v.nickname, v.birth || null, v.dialect, JSON.stringify(v.targets), v.vad, nowIso());
    return getChild(id);
  }

  function ownsSession(id) {
    const c = ctx();
    return Boolean(db.prepare('SELECT id FROM sessions WHERE id = ? AND child_id = ?').get(id, c.childId));
  }
  function ownsAttempt(id) {
    const c = ctx();
    return Boolean(db.prepare('SELECT a.id FROM attempts a JOIN sessions s ON s.id = a.session_id WHERE a.id = ? AND s.child_id = ?').get(id, c.childId));
  }

  function me() {
    const c = ctx();
    const f = family(c.familyId);
    const progress = {};
    if (c.childId) {
      for (const row of db.prepare("SELECT key, value_json FROM child_progress WHERE child_id = ? AND scope = 'browser'").all(c.childId)) {
        progress[row.key] = parse(row.value_json, null);
      }
    }
    return {
      multiFamily: multi(),
      family: {
        id: f.id, account: f.account || '', isAdmin: Boolean(f.is_admin),
        consent: Boolean(f.consent_at), consentAt: f.consent_at, cloudConsent: Boolean(f.cloud_consent),
        anonymous: Boolean(c.anonymous),
      },
      childId: c.childId,
      children: childrenOf(c.familyId).map(childView),
      progress,
      legacyProgressAvailable: c.familyId === DEFAULT_FAMILY && c.childId === DEFAULT_CHILD && !setting('legacy_browser_migrated'),
    };
  }

  const hooks = {};
  async function readJson(req, readBody) {
    const raw = (await readBody(req)).toString('utf8');
    try {
      const value = JSON.parse(raw || '{}');
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
      return value;
    } catch { fail(400, '请求内容格式不正确'); }
  }

  function login(req, accountInput, password) {
    const account = String(accountInput || '').trim().toLowerCase();
    rateLimit(`login-ip:${clientIp(req)}`, 30);
    rateLimit(`login-account:${account}`, 10);
    const f = db.prepare('SELECT * FROM families WHERE account = ?').get(account);
    if (!verifyPassword(String(password || ''), f) || f.disabled) fail(401, '账号或密码不对');
    limits.delete(`login-account:${account}`);
    return f;
  }

  async function handlePublic(req, res, url, { json, readBody }) {
    const p = url.pathname;
    if (req.method !== 'POST') return false;
    if (p === '/api/auth/login') {
      const body = await readJson(req, readBody);
      const f = login(req, body.account, body.password);
      issue(req, res, f.id, { ok: true }, 'account', body.returnToken === true);
      return true;
    }
    if (p === '/api/auth/register') {
      if (!multi()) fail(400, '当前尚未开启多家庭模式');
      const body = await readJson(req, readBody);
      rateLimit(`register:${clientIp(req)}`, 20);
      if (body.consent !== true) fail(400, '请由监护人阅读并同意隐私说明');
      const code = String(body.invite || '').trim().toUpperCase();
      const fid = newId();
      transaction(db, () => {
        const inv = db.prepare('SELECT * FROM invitations WHERE code = ?').get(code);
        if (!inv || inv.used_by || inv.expires_at <= Date.now()) fail(400, '邀请码无效、已使用或已过期');
        db.prepare('INSERT INTO families (id, invite_code, consent_at, cloud_consent, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(fid, code, nowIso(), body.cloudConsent === true ? 1 : 0, nowIso());
        setPassword(fid, body.account, body.password);
        createChild(fid, { nickname: body.nickname || '小朋友', birthYm: body.birthYm || '', dialect: body.dialect || '' });
        db.prepare('UPDATE invitations SET used_by = ?, used_at = ? WHERE code = ?').run(fid, nowIso(), code);
      });
      issue(req, res, fid, { ok: true }, 'account', body.returnToken === true);
      return true;
    }
    if (p === '/api/auth/setup') {
      const body = await readJson(req, readBody);
      rateLimit(`setup:${clientIp(req)}`, 10);
      const admin = family(DEFAULT_FAMILY);
      if (!setupCode || admin.account) fail(400, '当前不需要初始化');
      if (String(body.code || '').trim() !== setupCode) fail(401, '初始化码不对');
      setPassword(DEFAULT_FAMILY, body.account, body.password);
      setupCode = '';
      issue(req, res, DEFAULT_FAMILY, { ok: true });
      return true;
    }
    if (p === '/api/auth/logout') {
      revoke(req);
      addCookie(res, cookie(req, 'practice_session', '', 0));
      json(res, 200, { ok: true });
      return true;
    }
    return false;
  }

  async function handle(req, res, url, { json, readBody }) {
    const p = url.pathname;
    const method = req.method;
    const c = ctx();
    if (p === '/api/me' && method === 'GET') {
      json(res, 200, { ...me(), ...(hooks.meExtra ? hooks.meExtra() : {}) });
      return true;
    }
    if (p === '/api/family/consent' && method === 'POST') {
      const body = await readJson(req, readBody);
      if (body.consent !== true) fail(400, '请由监护人阅读并同意隐私说明');
      db.prepare('UPDATE families SET consent_at = COALESCE(consent_at, ?), cloud_consent = ? WHERE id = ?')
        .run(nowIso(), body.cloudConsent === true ? 1 : 0, c.familyId);
      json(res, 200, { ok: true });
      return true;
    }
    if (p === '/api/family/account' && method === 'POST') {
      const body = await readJson(req, readBody);
      const f = family(c.familyId);
      rateLimit(`account-change:${c.familyId}`, 10);
      if (f.password_hash && !verifyPassword(String(body.currentPassword || ''), f)) fail(401, '当前密码不对');
      setPassword(c.familyId, body.account || f.account, body.password);
      db.prepare('DELETE FROM auth_tokens WHERE family_id = ?').run(c.familyId);
      hooks.passwordChanged?.(c.familyId);
      if (c.isAdmin && body.enableMultiFamily === true) saveSetting('multi_family', '1');
      issue(req, res, c.familyId, { ok: true });
      return true;
    }
    if (p === '/api/admin/multi-family' && method === 'POST') {
      if (!c.isAdmin) fail(403, '只有管理员可以操作');
      const body = await readJson(req, readBody);
      if (body.enabled) {
        if (!family(DEFAULT_FAMILY).account) fail(400, '请先设置管理员账号和密码');
        saveSetting('multi_family', '1');
        if (c.anonymous) {
          issue(req, res, c.familyId, { ok: true });
          return true;
        }
      } else {
        if (process.env.MULTI_FAMILY === '1') fail(400, '多家庭模式由服务器环境变量开启，请修改部署配置');
        const others = db.prepare('SELECT COUNT(*) n FROM families WHERE id <> ?').get(DEFAULT_FAMILY).n;
        if (others) fail(400, '已有其他家庭注册，不能关闭多家庭模式');
        saveSetting('multi_family', '0');
      }
      json(res, 200, { ok: true });
      return true;
    }
    if (p === '/api/admin/invitations' && method === 'GET') {
      if (!c.isAdmin) fail(403, '只有管理员可以操作');
      json(res, 200, {
        invitations: db.prepare(`SELECT i.*, f.account AS used_account FROM invitations i
          LEFT JOIN families f ON f.id = i.used_by ORDER BY i.created_at DESC LIMIT 100`).all(),
        families: db.prepare(`SELECT f.id, f.account, f.disabled, f.created_at, f.is_admin,
          (SELECT COUNT(*) FROM children ch WHERE ch.family_id = f.id) AS children
          FROM families f ORDER BY f.created_at`).all(),
      });
      return true;
    }
    if (p === '/api/admin/invitations' && method === 'POST') {
      if (!c.isAdmin) fail(403, '只有管理员可以操作');
      if (!multi()) fail(400, '请先开启多家庭模式');
      const body = await readJson(req, readBody);
      const count = Math.max(1, Math.min(20, Number.parseInt(body.count, 10) || 1));
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const codes = [];
      transaction(db, () => {
        for (let i = 0; i < count; i++) {
          let code = '';
          for (let j = 0; j < 10; j++) code += alphabet[crypto.randomInt(alphabet.length)];
          db.prepare('INSERT INTO invitations (code, created_at, expires_at) VALUES (?, ?, ?)').run(code, nowIso(), Date.now() + 14 * DAY);
          codes.push(code);
        }
      });
      json(res, 200, { codes });
      return true;
    }
    if (p === '/api/admin/invitations/revoke' && method === 'POST') {
      if (!c.isAdmin) fail(403, '只有管理员可以操作');
      const body = await readJson(req, readBody);
      db.prepare('DELETE FROM invitations WHERE code = ? AND used_by IS NULL').run(String(body.code || ''));
      json(res, 200, { ok: true });
      return true;
    }
    if (p === '/api/admin/families/status' && method === 'POST') {
      if (!c.isAdmin) fail(403, '只有管理员可以操作');
      const body = await readJson(req, readBody);
      if (body.id === DEFAULT_FAMILY) fail(400, '不能停用管理员家庭');
      db.prepare('UPDATE families SET disabled = ? WHERE id = ?').run(body.disabled ? 1 : 0, String(body.id || ''));
      if (body.disabled) db.prepare('DELETE FROM auth_tokens WHERE family_id = ?').run(String(body.id || ''));
      json(res, 200, { ok: true });
      return true;
    }
    if (p === '/api/children' && method === 'POST') {
      const body = await readJson(req, readBody);
      json(res, 200, { child: createChild(c.familyId, body) });
      return true;
    }
    const childMatch = p.match(/^\/api\/children\/([a-z0-9-]+)(?:\/(select|delete))?$/);
    if (childMatch && method === 'POST') {
      const id = childMatch[1];
      const row = db.prepare('SELECT * FROM children WHERE id = ? AND family_id = ?').get(id, c.familyId);
      if (!row) fail(404, '没有找到这个孩子的档案');
      const body = await readJson(req, readBody);
      if (childMatch[2] === 'select') {
        if (c.tokenHash) db.prepare('UPDATE auth_tokens SET child_id = ? WHERE token_hash = ?').run(id, c.tokenHash);
        else addCookie(res, cookie(req, 'practice_child', id));
        json(res, 200, { ok: true, childId: id });
      } else if (childMatch[2] === 'delete') {
        if (body.confirm !== row.nickname) fail(400, '请输入孩子的昵称以确认删除');
        if (!hooks.deleteChild) fail(500, '暂时无法删除');
        hooks.deleteChild(id, body.keepProfile === true);
        json(res, 200, { ok: true });
      } else {
        const v = validateChild(body, row);
        db.prepare('UPDATE children SET nickname=?, birth_ym=?, dialect=?, therapist_targets_json=?, vad_silence_ms=? WHERE id=?')
          .run(v.nickname, v.birth || null, v.dialect, JSON.stringify(v.targets), v.vad, id);
        json(res, 200, { child: getChild(id) });
      }
      return true;
    }
    if (p === '/api/child-progress' && method === 'POST') {
      const body = await readJson(req, readBody);
      const allowed = ['speech_practice_kids_v2', 'speech_practice_lessons_v1', 'speech_practice_guides_v1', 'speech_practice_progress_v1', 'speech_practice_daily_v1'];
      if (!body.values || typeof body.values !== 'object' || Array.isArray(body.values)) fail(400, '进度格式不正确');
      const entries = Object.entries(body.values);
      for (const [key, value] of entries) {
        if (!allowed.includes(key)) fail(400, '进度类型无效');
        if (typeof value !== 'string' || value.length > 500000) fail(400, '进度内容过大或格式不正确');
      }
      transaction(db, () => {
        if (body.legacy === true) {
          if (c.familyId !== DEFAULT_FAMILY || c.childId !== DEFAULT_CHILD || setting('legacy_browser_migrated')) return;
          for (const [key, value] of entries) {
            db.prepare("INSERT OR IGNORE INTO child_progress (child_id, scope, key, value_json, updated_at) VALUES (?, 'browser', ?, ?, ?)")
              .run(c.childId, key, JSON.stringify(value), nowIso());
          }
          saveSetting('legacy_browser_migrated', '1');
        } else {
          for (const [key, value] of entries) setProgress(c.childId, 'browser', key, value);
        }
      });
      json(res, 200, { ok: true });
      return true;
    }
    return false;
  }

  return {
    storage, run: (fn) => storage.run({}, fn),
    resolve, ctx, maybeCtx, childId, familyId, family, getChild, childrenOf,
    multi, pinEnabled, issue, revoke, cookie, addCookie, rateLimit, clientIp,
    getProgress, setProgress, ownsSession, ownsAttempt, handlePublic, handle,
    hooks, ensureSetupCode, readJson, login,
    needsSetup: () => Boolean(ensureSetupCode()),
  };
}
