import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_CHILD } from './families.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const bank = JSON.parse(fs.readFileSync(path.join(root, 'content/eval_bank.json'), 'utf8'));
const sampleItem = bank.items.find((i) => i.pack === 'quick_screen_v1');

function patchDb(dataDir, run) {
  const db = new DatabaseSync(path.join(dataDir, 'practice.db'));
  try {
    run(db);
  } finally {
    db.close();
  }
}

async function startServer(dataDir, t) {
  const port = 25000 + Math.floor(Math.random() * 2000);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root, stdio: 'ignore',
    env: {
      ...process.env, DATA_DIR: dataDir, PORT: String(port), PREPARE_AUDIO: '0', PRELOAD_RECOGNITION: '0',
      MULTI_FAMILY: '0', APP_TIMEZONE: 'Asia/Shanghai',
    },
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* starting */ }
    if (i === 79) throw new Error('server did not start');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const request = async (url, { method = 'GET', body } = {}) => {
    const res = await fetch(base + url, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    });
    return { status: res.status, body: await res.json() };
  };
  return { request, child, port, async stop() {
    const closed = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await closed;
  } };
}

async function withServer(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-read-'));
  const server = await startServer(dataDir, t);
  t.after(async () => {
    await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  await server.request('/api/family/consent', { method: 'POST', body: { consent: true } });
  return { request: server.request, dataDir, server };
}

test('new evaluation session shows text and hint jumps to repeat', async (t) => {
  const { request } = await withServer(t);
  const started = await request('/api/evaluations', { method: 'POST', body: { type: 'quick' } });
  assert.equal(started.status, 200);
  assert.equal(started.body.promptMode, 'read');
  assert.equal(started.body.current.state, 'naming');
  assert.equal(typeof started.body.current.text, 'string');
  assert.ok(started.body.current.text.length > 0);
  assert.equal(typeof started.body.current.pinyin, 'string');
  assert.ok(started.body.current.pinyin.length > 0);
  assert.equal(started.body.current.audioId, started.body.current.id);
  assert.equal(started.body.current.hintPrompt, undefined);
  assert.equal(started.body.current.namingPrompt, undefined);
  assert.equal(started.body.prompts.welcome.text.includes('看图片'), false);
  assert.equal(started.body.prompts.welcome.text.includes('读一读'), true);

  const hinted = await request(`/api/evaluations/${started.body.id}/action`, {
    method: 'POST', body: { action: 'unknown', itemId: started.body.current.id },
  });
  assert.equal(hinted.status, 200);
  assert.equal(hinted.body.evaluation.current.id, started.body.current.id);
  assert.equal(hinted.body.evaluation.current.state, 'repeat');
  assert.equal(hinted.body.evaluation.current.text, started.body.current.text);
});

test('legacy hint state resumes as repeat with text and pinyin', async (t) => {
  const { request, dataDir } = await withServer(t);
  const started = await request('/api/evaluations', { method: 'POST', body: { type: 'quick' } });
  const itemId = started.body.current.id;
  patchDb(dataDir, (db) => {
    db.prepare('UPDATE evaluations SET states_json = ? WHERE id = ?').run(JSON.stringify({ [itemId]: 'hint' }), started.body.id);
  });
  const resumed = await request(`/api/evaluations/${started.body.id}`);
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.current.state, 'repeat');
  assert.equal(resumed.body.current.text, started.body.current.text);
  assert.ok(resumed.body.current.pinyin?.length > 0);
  const report = await request(`/api/evaluations/${started.body.id}/report`);
  assert.equal(report.body.items[0].state, 'repeat');
});

test('active evaluation migrates prompt_mode to read on server startup', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-read-'));
  const servers = [];
  t.after(async () => {
    for (const server of servers) await server.stop();
    try { fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10 }); } catch { /* windows file locks */ }
  });
  const boot = await startServer(dataDir, t);
  servers.push(boot);
  await boot.request('/api/family/consent', { method: 'POST', body: { consent: true } });
  await boot.stop();
  servers.length = 0;
  const evalId = 'deadbeefdeadbeefdeadbeefdeadbeef';
  const now = new Date().toISOString();
  patchDb(dataDir, (db) => {
    db.prepare(`INSERT INTO evaluations
      (id, child_id, type, bank_version, engine_version, status, items_json, states_json, targets_json, listening_json, prompt_mode, created_at, updated_at)
      VALUES (?, ?, 'quick', '3', 'local:test', 'active', ?, '{}', '[]', '[]', 'naming', ?, ?)`)
      .run(evalId, DEFAULT_CHILD, JSON.stringify([sampleItem]), now, now);
  });
  const server = await startServer(dataDir, t);
  servers.push(server);
  const resumed = await server.request(`/api/evaluations/${evalId}`);
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.promptMode, 'read');
  assert.equal(resumed.body.current.state, 'naming');
});

test('completed naming-mode evaluation keeps promptMode naming', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-read-'));
  const servers = [];
  t.after(async () => {
    for (const server of servers) await server.stop();
    try { fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10 }); } catch { /* windows file locks */ }
  });
  const boot = await startServer(dataDir, t);
  servers.push(boot);
  await boot.request('/api/family/consent', { method: 'POST', body: { consent: true } });
  await boot.stop();
  servers.length = 0;
  const evalId = 'cafebabecafebabecafebabecafebabe';
  const now = new Date().toISOString();
  patchDb(dataDir, (db) => {
    db.prepare(`INSERT INTO evaluations
      (id, child_id, type, bank_version, engine_version, status, items_json, states_json, targets_json, listening_json, prompt_mode, created_at, updated_at, finished_at, report_json)
      VALUES (?, ?, 'quick', '3', 'local:test', 'completed', ?, '{}', '[]', '[]', 'naming', ?, ?, ?, '{}')`)
      .run(evalId, DEFAULT_CHILD, JSON.stringify([sampleItem]), now, now, now);
  });
  const server = await startServer(dataDir, t);
  servers.push(server);
  const got = await server.request(`/api/evaluations/${evalId}`);
  assert.equal(got.status, 200);
  assert.equal(got.body.promptMode, 'naming');
  const list = await server.request('/api/evaluations');
  const entry = list.body.evaluations.find((e) => e.id === evalId);
  assert.equal(entry?.promptMode, 'naming');
});