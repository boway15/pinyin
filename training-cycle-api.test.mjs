import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

async function withServer(t, extra = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cycle-api-'));
  const port = 23000 + Math.floor(Math.random() * 2000);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root, stdio: 'ignore',
    env: {
      ...process.env, DATA_DIR: dataDir, PORT: String(port), PREPARE_AUDIO: '0', PRELOAD_RECOGNITION: '0',
      MULTI_FAMILY: '0', APP_TIMEZONE: extra.tz || 'Asia/Shanghai', APP_NOW: extra.now || '2026-01-01T04:00:00.000Z',
    },
  });
  t.after(async () => {
    const closed = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await closed;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* starting */ }
    if (i === 79) throw new Error('server did not start');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const request = async (url, { method = 'GET', body, childId } = {}) => {
    const res = await fetch(base + url, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(childId ? { 'X-Child-Id': childId } : {}),
      },
    });
    return { status: res.status, body: await res.json() };
  };
  await request('/api/family/consent', { method: 'POST', body: { consent: true } });
  return { request, dataDir, child };
}

test('full screening, old plans, same-day reopen and child isolation', async (t) => {
  const { request, dataDir } = await withServer(t);
  const quick = await request('/api/evaluations', { method: 'POST', body: { type: 'quick' } });
  assert.equal(quick.status, 200);
  assert.equal(quick.body.total, 42);

  const full = await request('/api/evaluations', { method: 'POST', body: { type: 'full' } });
  assert.equal(full.status, 200);
  assert.ok(full.body.total > 42);
  const resumed = await request('/api/evaluations', { method: 'POST', body: { type: 'full' } });
  assert.equal(resumed.body.id, full.body.id);

  const plan = await request('/api/plan', { method: 'POST', body: { targets: ['k', 'final:ang', 'tone:3'] } });
  assert.equal(plan.status, 200);
  assert.deepEqual(plan.body.plan.targets, ['k', 'final:ang', 'tone:3']);

  const daily1 = await request('/api/daily');
  const daily2 = await request('/api/daily');
  assert.equal(daily1.body.daily.id, daily2.body.daily.id);
  assert.ok(daily1.body.daily.tasks.length >= 10);
  assert.ok(daily1.body.daily.tasks.length <= 12);
  assert.ok(daily1.body.cycle.cycle);
  assert.equal(daily1.body.cycle.cycle.dayIndex, 1);
  assert.equal(daily1.body.retestDue, false);

  const cycle = await request('/api/cycle');
  assert.equal(cycle.body.needsParentConfirm, false);
  assert.ok(cycle.body.profile);

  const other = await request('/api/children', { method: 'POST', body: { nickname: '弟弟' } });
  const otherId = other.body.child?.id || other.body.id;
  assert.ok(otherId);
  const isolated = await request('/api/plan', { childId: otherId });
  assert.equal(isolated.body.plan, null);
  const back = await request('/api/plan');
  assert.deepEqual(back.body.plan.targets, ['k', 'final:ang', 'tone:3']);

  const db = new DatabaseSync(path.join(dataDir, 'practice.db'));
  const stored = db.prepare("SELECT id, data_json FROM daily_tasks WHERE status = 'active'").get();
  const short = JSON.parse(stored.data_json);
  short.tasks = short.tasks.slice(0, 6);
  delete short.speakLimit;
  db.prepare('UPDATE daily_tasks SET data_json = ? WHERE id = ?').run(JSON.stringify(short), stored.id);
  db.close();
  const expanded = await request('/api/daily');
  assert.notEqual(expanded.body.daily.id, daily1.body.daily.id);
  assert.ok(expanded.body.daily.tasks.length >= 10);
  assert.ok(expanded.body.daily.tasks.length <= 12);
  const again = await request('/api/daily');
  assert.equal(again.body.daily.id, expanded.body.daily.id);

  const helped = await request(`/api/daily/${expanded.body.daily.id}/action`, { method: 'POST', body: { action: 'help', index: 0 } });
  assert.equal(helped.status, 200);
  assert.equal(helped.body.daily.tasks[0].independent, false);
  assert.ok(helped.body.daily.tasks.some((task) => task.role === 'verify' && task.independent));
  assert.ok(helped.body.daily.tasks.length <= 12);

  const doneDb = new DatabaseSync(path.join(dataDir, 'practice.db'));
  const finished = doneDb.prepare("SELECT id, data_json FROM daily_tasks WHERE status = 'active' ORDER BY created_at DESC").get();
  const finishedData = JSON.parse(finished.data_json);
  finishedData.tasks = finishedData.tasks.slice(0, 6).map((task) => ({ ...task, done: true, tries: 1 }));
  delete finishedData.speakLimit;
  doneDb.prepare("UPDATE daily_tasks SET data_json = ?, status = 'completed' WHERE id = ?").run(JSON.stringify(finishedData), finished.id);
  doneDb.close();
  const continued = await request('/api/daily');
  assert.equal(continued.body.daily.id, finished.id);
  assert.equal(continued.body.daily.status, 'active');
  assert.equal(continued.body.daily.completed, 6);
  assert.ok(continued.body.daily.tasks.length >= 10);
  assert.ok(continued.body.daily.tasks.length <= 12);
  assert.ok(continued.body.daily.tasks.slice(0, 6).every((task) => task.done));
});

test('saving a plan keeps words already done today and only replaces the rest', async (t) => {
  const { request } = await withServer(t);
  await request('/api/plan', { method: 'POST', body: { targets: ['k', 'l'] } });
  const daily = await request('/api/daily');
  const skipped = await request(`/api/daily/${daily.body.daily.id}/action`, {
    method: 'POST', body: { action: 'skip', index: 0 },
  });
  assert.equal(skipped.status, 200);
  assert.equal(skipped.body.daily.skipped, 1);
  assert.equal(skipped.body.daily.spoken, 0);
  assert.equal(skipped.body.daily.completed, 0);
  const kept = skipped.body.daily.tasks[0].item.text;

  const saved = await request('/api/plan', { method: 'POST', body: { targets: ['k', 'l'], stages: { k: 2, l: 1 } } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.plan.dailyGoal, 12);
  const next = await request('/api/daily');
  assert.equal(next.body.daily.tasks[0].item.text, kept);
  assert.equal(next.body.daily.tasks[0].skipped, true);
  assert.ok(next.body.daily.tasks.some((task) => !task.done && task.sound === 'k' && task.stage === 2));
  assert.ok(next.body.daily.tasks.length >= 10);
  assert.ok(next.body.daily.tasks.length <= 12);
});

test('old plans wait for parent confirmation and do not invent a baseline', async (t) => {
  const { request, dataDir } = await withServer(t);
  await request('/api/plan', { method: 'POST', body: { targets: ['l'] } });
  const db = new DatabaseSync(path.join(dataDir, 'practice.db'));
  db.exec('DELETE FROM training_cycles');
  db.close();
  const before = await request('/api/cycle');
  assert.equal(before.body.needsParentConfirm, true);
  assert.equal(before.body.cycle, null);
  const confirmed = await request('/api/cycle/confirm', { method: 'POST', body: {} });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.cycle.needsParentConfirm, false);
  assert.equal(confirmed.body.cycle.baselineNote.includes('不会补造'), true);
  const plan = await request('/api/plan');
  assert.deepEqual(plan.body.plan.targets, ['l']);
});

test('new plans follow the production route and reducing prompts changes the next practice', async (t) => {
  const { request, dataDir } = await withServer(t);
  const created = await request('/api/plan', { method: 'POST', body: { targets: ['k', 'tone:3', 'final:ang'] } });
  assert.equal(created.status, 200);
  assert.equal(created.body.plan.stages.k.stage, 1);
  assert.equal(created.body.plan.stages.k.route, 2);
  const listed = await request('/api/plan');
  assert.equal(listed.body.stages[0], '先能发出');
  assert.equal(listed.body.plan.mastery.k.label, '先能发出');

  const daily = await request('/api/daily');
  const toneTasks = daily.body.daily.tasks.filter((task) => task.sound === 'tone:3');
  assert.ok(toneTasks.length);
  const { pinyin } = await import('pinyin-pro');
  for (const task of toneTasks) assert.match(pinyin(task.item.text, { toneType: 'num' }), /3/);
  const angTasks = daily.body.daily.tasks.filter((task) => task.sound === 'final:ang');
  assert.ok(angTasks.length);
  assert.ok((daily.body.daily.listening || []).some((question) => question.sound === 'final:ang') || angTasks.some((task) => task.contrast));

  const core = daily.body.daily.tasks.find((task) => task.role === 'core' && task.sound === 'k');
  assert.equal(core.stage, 1);
  assert.equal(core.independent, false);

  const reviewed = await request('/api/cycle/review', { method: 'POST', body: { action: 'reduce_prompt', targetId: 'k', reason: '家长确认减少提示' } });
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.body.plan.stages.k.stage, 2);
  const next = await request('/api/daily');
  const reduced = next.body.daily.tasks.find((task) => task.role === 'core' && task.sound === 'k');
  assert.equal(reduced.stage, 2);
  assert.equal(reduced.independent, true);

  const db = new DatabaseSync(path.join(dataDir, 'practice.db'));
  db.prepare('UPDATE training_plans SET current_stage_json = ?').run(JSON.stringify({
    k: { stage: 5, key: 'legacy', startedAt: '2026-01-01T00:00:00.000Z' },
  }));
  db.prepare('UPDATE training_plans SET target_sounds_json = ?').run(JSON.stringify(['k']));
  db.close();
  const migrated = await request('/api/plan');
  assert.equal(migrated.body.plan.stages.k.stage, 4);
  assert.equal(migrated.body.plan.stages.k.route, 2);
  assert.equal(migrated.body.plan.mastery.k.label, '词语');
  assert.deepEqual(migrated.body.plan.targets, ['k']);
});

test('retest reminder follows the current cycle day rather than an unrelated clock', async (t) => {
  const { request } = await withServer(t, { now: '2026-01-14T04:00:00.000Z' });
  await request('/api/plan', { method: 'POST', body: { targets: ['final:eng'] } });
  const daily = await request('/api/daily');
  assert.equal(daily.body.cycle.cycle.startedOn, '2026-01-14');
  assert.equal(daily.body.retestDue, false);
});

test('changing cardQuota keeps practiced words and resizes the unfinished set', async (t) => {
  const { request } = await withServer(t);
  await request('/api/plan', { method: 'POST', body: { targets: ['g'], cardQuota: 16 } });
  const first = await request('/api/daily');
  assert.equal(first.body.cardMain.sounds[0].wordIds.length, 16);
  const wordId = first.body.cardMain.sounds[0].wordIds[0];
  const progressed = await request('/api/card-main/progress', { method: 'POST', body: { sound: 'g', wordId } });
  assert.equal(progressed.status, 200);
  assert.equal(progressed.body.cardMain.sounds[0].done, 1);
  const saved = await request('/api/plan', { method: 'POST', body: { targets: ['g'], cardQuota: 32 } });
  assert.equal(saved.status, 200);
  const next = await request('/api/daily');
  assert.equal(next.body.plan.cardQuota, 32);
  assert.equal(next.body.cardMain.sounds[0].wordIds.length, 32);
  assert.equal(next.body.cardMain.sounds[0].doneIds.includes(wordId), true);
  assert.equal(next.body.cardMain.sounds[0].wordIds.includes(wordId), true);
  assert.equal(next.body.cardMain.sounds[0].done, 1);
});

test('stage-1 card sessions keep requested ids including the guide card', async (t) => {
  const { request } = await withServer(t);
  const saved = await request('/api/plan', { method: 'POST', body: { targets: ['k'], stages: { k: 1 }, cardQuota: 32 } });
  assert.equal(saved.status, 200);
  const daily = await request('/api/daily');
  const rec = daily.body.cardMain.sounds[0];
  assert.ok(rec.wordIds.includes('guide-k'));
  const session = await request('/api/sessions', {
    method: 'POST',
    body: { sounds: ['k'], level: 'word', wordIds: rec.wordIds, limit: rec.wordIds.length },
  });
  assert.equal(session.status, 200);
  assert.deepEqual(session.body.words.map((word) => word.id), rec.wordIds);
  const guide = session.body.words.find((word) => word.id === 'guide-k');
  assert.equal(guide.level, 'syllable');
  assert.equal(guide.text, '科');
  assert.equal(guide.speak, '科');
  const progressed = await request('/api/card-main/progress', { method: 'POST', body: { sound: 'k', wordId: 'guide-k' } });
  assert.equal(progressed.status, 200);
  assert.equal(progressed.body.cardMain.sounds[0].doneIds.includes('guide-k'), true);
  const missing = await request('/api/sessions', {
    method: 'POST',
    body: { sounds: ['k'], wordIds: ['no-such-card'], limit: 1 },
  });
  assert.equal(missing.status, 400);
});

test('card practice stays the same today and quiz stays about 12 words', async (t) => {
  const { request } = await withServer(t);
  await request('/api/plan', { method: 'POST', body: { targets: ['g', 'k'], cardQuota: 32 } });
  const first = await request('/api/daily');
  const second = await request('/api/daily');
  assert.equal(first.body.plan.cardQuota, 32);
  assert.equal(first.body.cardMain.sounds.length, 2);
  assert.equal(first.body.cardMain.sounds[0].wordIds.length, 32);
  assert.deepEqual(second.body.cardMain.sounds[0].wordIds, first.body.cardMain.sounds[0].wordIds);
  assert.ok(first.body.daily.tasks.length >= 10);
  assert.ok(first.body.daily.tasks.length <= 12);
  const wordId = first.body.cardMain.sounds[0].wordIds[0];
  const progressed = await request('/api/card-main/progress', { method: 'POST', body: { sound: 'g', wordId } });
  assert.equal(progressed.status, 200);
  assert.equal(progressed.body.cardMain.sounds[0].done, 1);
  assert.equal(first.body.daily.spoken, 0);
});
