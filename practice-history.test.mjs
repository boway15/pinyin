import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { compareSpeech, withPronunciationFeedback } from './assessment.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
function wavBytes() {
  const samples = 16000;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(16000, 24);
  buffer.writeUInt32LE(32000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) buffer.writeInt16LE(Math.round(Math.sin(i / 8) * 4000), 44 + i * 2);
  return buffer;
}

async function withServer(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'practice-history-'));
  const port = 21000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root, stdio: 'ignore',
    env: {
      ...process.env, DATA_DIR: dataDir, PORT: String(port), PREPARE_AUDIO: '0', PRELOAD_RECOGNITION: '0',
      ASSESSMENT_PROVIDER: 'local', MULTI_FAMILY: '1', ADMIN_ACCOUNT: 'parent', ADMIN_PASSWORD: 'test-password',
      WECHAT_APP_ID: '', WECHAT_APP_SECRET: '',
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
  const request = async (url, { method = 'GET', body, type = 'application/json', childId } = {}) => {
    const res = await fetch(base + url, {
      method,
      body: body === undefined ? undefined : (type === 'application/json' ? JSON.stringify(body) : body),
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': type }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(childId ? { 'X-Child-Id': childId } : {}),
      },
    });
    const text = await res.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch { json = { text }; }
    return { status: res.status, body: json };
  };
  token = (await request('/api/auth/login', { method: 'POST', body: { account: 'parent', password: 'test-password', returnToken: true } })).body.token;
  await request('/api/family/consent', { method: 'POST', body: { consent: true } });
  const library = (await request('/api/library')).body;
  const pingguo = (library.words || []).find((word) => word.id === 'pingguo');
  assert.ok(pingguo, 'apple word');
  const sound = (library.sounds || []).find((item) => item.id === pingguo.sound) || { id: pingguo.sound, kind: 'initial', label: pingguo.sound };
  return { dataDir, request, pingguo, sound, library };
}

function saveAssessment(dataDir, attemptId, word, heard, sound) {
  const db = new DatabaseSync(path.join(dataDir, 'practice.db'));
  const audio = db.prepare('SELECT audio_file FROM attempts WHERE id = ?').get(attemptId).audio_file;
  const result = withPronunciationFeedback({
    ...compareSpeech(word, heard, sound, { tip: '' }),
    provider: 'local',
  }, word, sound);
  db.prepare(`
    INSERT INTO assessments (attempt_id, audio_file, result, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(attempt_id) DO UPDATE SET audio_file = excluded.audio_file, result = excluded.result, created_at = excluded.created_at
  `).run(attemptId, audio, JSON.stringify(result), new Date().toISOString());
  db.close();
  return result;
}

test('observations stay cancellable and both history views agree', async (t) => {
  const { dataDir, request, pingguo, sound } = await withServer(t);
  const session = await request('/api/sessions', { method: 'POST', body: { sounds: [pingguo.sound], wordIds: [pingguo.id], limit: 1 } });
  assert.equal(session.status, 200);
  const first = await request(`/api/attempts?sessionId=${session.body.id}&wordId=${pingguo.id}`, {
    method: 'POST', body: wavBytes(), type: 'audio/wav',
  });
  saveAssessment(dataDir, first.body.id, pingguo, '苹果', sound);
  const matchedHistory = await request('/api/history');
  const matchedDetail = await request(`/api/practice-history/${session.body.id}`);
  assert.equal(matchedHistory.body.items[0].assessment.decision.state, 'matched');
  assert.equal(matchedDetail.body.words[0].status, 'good');
  assert.equal(matchedDetail.body.score, 100);
  assert.equal(matchedDetail.body.clearRate, 100);

  const matchedProgress = await request('/api/progress');
  assert.equal(matchedProgress.body.items[pingguo.id], 'good');

  const bad = await request(`/api/attempts/${first.body.id}/observation`, { method: 'POST', body: { observation: 'stable' } });
  assert.equal(bad.status, 400);

  const unsure = await request(`/api/attempts/${first.body.id}/observation`, { method: 'POST', body: { observation: 'unsure' } });
  assert.equal(unsure.status, 200);
  assert.equal(unsure.body.observation, 'unsure');
  assert.equal(unsure.body.decision.state, 'uncertain');

  const history = await request('/api/history');
  const detail = await request(`/api/practice-history/${session.body.id}`);
  assert.equal(history.body.items[0].observation, 'unsure');
  assert.equal(history.body.items[0].assessment.decision.state, 'uncertain');
  assert.equal(detail.body.words[0].status, 'uncertain');
  assert.equal(detail.body.score, null);
  assert.equal(detail.body.review, 0);
  assert.match(detail.body.effect.text, /暂不判断|已练习/);
  assert.equal(detail.body.clearRate, null);

  const progress = await request('/api/progress');
  assert.equal(progress.body.review.includes(pingguo.id), false);
  assert.notEqual(progress.body.items[pingguo.id], 'good');

  const undone = await request(`/api/attempts/${first.body.id}/observation`, { method: 'POST', body: { observation: null } });
  assert.equal(undone.body.observation, null);
  assert.equal(undone.body.decision.state, 'matched');

  const second = await request(`/api/attempts?sessionId=${session.body.id}&wordId=${pingguo.id}`, {
    method: 'POST', body: wavBytes(), type: 'audio/wav',
  });
  saveAssessment(dataDir, second.body.id, pingguo, '苹果', sound);
  await request(`/api/attempts/${second.body.id}/observation`, { method: 'POST', body: { observation: 'interference' } });
  const mixed = await request(`/api/practice-history/${session.body.id}`);
  assert.equal(mixed.body.practiced, 1);
  assert.equal(mixed.body.attempts, 2);
  assert.equal(mixed.body.words[0].attempts.length, 2);
  assert.equal(mixed.body.words[0].status, 'retry');
  assert.equal(mixed.body.retry, 1);

  const missing = await request('/api/attempts/ffffffffffffffff/observation', { method: 'POST', body: { observation: 'unsure' } });
  assert.equal(missing.status, 404);

  const other = await request('/api/children', { method: 'POST', body: { nickname: '小熊' } });
  assert.equal(other.status, 200);
  const otherId = other.body.child.id;
  const otherHistory = await request('/api/history', { childId: otherId });
  assert.equal(otherHistory.body.items.length, 0);
  const leaked = await request(`/api/attempts/${first.body.id}/observation`, {
    method: 'POST', body: { observation: 'unsure' }, childId: otherId,
  });
  assert.equal(leaked.status, 404);
  const owner = await request('/api/history');
  const owned = owner.body.items.find((item) => item.id === first.body.id);
  assert.ok(owned);
  assert.equal(owned.observation, null);
});

test('a whole group marked unsure creates no review or mastery', async (t) => {
  const { dataDir, request, pingguo, sound } = await withServer(t);
  const session = await request('/api/sessions', { method: 'POST', body: { sounds: [pingguo.sound], wordIds: [pingguo.id], limit: 1 } });
  const saved = await request(`/api/attempts?sessionId=${session.body.id}&wordId=${pingguo.id}`, {
    method: 'POST', body: wavBytes(), type: 'audio/wav',
  });
  const before = await request(`/api/attempts/${saved.body.id}/observation`, { method: 'POST', body: { observation: 'unsure' } });
  assert.equal(before.status, 200);
  saveAssessment(dataDir, saved.body.id, pingguo, '皮皮不', sound);
  const history = await request('/api/history');
  assert.equal(history.body.items[0].assessment.decision.state, 'uncertain');
  const detail = await request(`/api/practice-history/${session.body.id}`);
  assert.equal(detail.body.score, null);
  assert.equal(detail.body.clearRate, null);
  assert.equal(detail.body.review, 0);
  assert.equal(detail.body.good, 0);
  assert.match(detail.body.effect.label + detail.body.effect.text, /暂不判断|已练习/);
  const progress = await request('/api/progress');
  assert.equal((progress.body.review || []).includes(pingguo.id), false);
  assert.notEqual(progress.body.items[pingguo.id], 'good');
});

test('a clear pronunciation issue creates a scored review entry with issues and trend', async (t) => {
  const { dataDir, request, library } = await withServer(t);
  const baozi = (library.words || []).find((word) => word.text === '包子' && word.sound === 'b');
  assert.ok(baozi, 'baozi word');
  const bSound = (library.sounds || []).find((item) => item.id === 'b') || { id: 'b', kind: 'initial', label: 'b' };
  const session = await request('/api/sessions', { method: 'POST', body: { sounds: ['b'], wordIds: [baozi.id], limit: 1 } });
  const saved = await request(`/api/attempts?sessionId=${session.body.id}&wordId=${baozi.id}`, {
    method: 'POST', body: wavBytes(), type: 'audio/wav',
  });
  saveAssessment(dataDir, saved.body.id, baozi, '抛子', bSound);
  const detail = await request(`/api/practice-history/${session.body.id}`);
  assert.equal(detail.body.words[0].status, 'review');
  assert.equal(typeof detail.body.score, 'number');
  assert.ok(detail.body.score < 80);
  assert.equal(detail.body.review, 1);
  assert.equal(detail.body.clearRate, 0);
  assert.ok(detail.body.issues.length > 0);
  const list = await request('/api/practice-history');
  assert.equal(list.body.trend.length, 1);
  assert.equal(list.body.overview.latestScore, detail.body.score);
  const progress = await request('/api/progress');
  assert.equal(progress.body.items[baozi.id], 'review');
  assert.equal(progress.body.review.includes(baozi.id), true);
});
