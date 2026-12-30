import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'public', 'evaluation-ui.js'), 'utf8');

test('parent center keeps today plan and usage settings', () => {
  const parent = app.slice(app.indexOf('function renderParent'), app.indexOf('function renderDemos'));
  const planBlock = ui.slice(ui.indexOf('function evaluationParentHtml'), ui.indexOf('function bindEvaluationParent'));
  assert.match(planBlock, /今天的计划/);
  assert.match(planBlock, /编辑训练计划/);
  assert.doesNotMatch(parent, /<h2>自由练习<\/h2>/);
  assert.doesNotMatch(parent, /每个音这次练/);
  assert.doesNotMatch(parent, /组合多个音/);
  assert.match(parent, /<h2>使用设置<\/h2>/);
});

test('training plan page groups sounds and returns to the parent center', () => {
  assert.match(ui, /evOpen\('training-plan', '训练计划', 'parent'/);
  const picker = ui.slice(ui.indexOf('function evSoundPicker'), ui.indexOf('function evPicked'));
  assert.match(picker, /声母/);
  assert.match(picker, /韵母/);
  assert.match(picker, /声调/);
  const editor = ui.slice(ui.indexOf('function evPlanEditor'), ui.indexOf('function evBindPlanEditor'));
  assert.doesNotMatch(editor, /data-ev-stage/);
  assert.match(editor, /每天先做主练，再做大约 12 个词的小测/);
  assert.match(ui, /还有评测没有做完/);
});

test('child home exposes all sounds with initial/final tabs and keeps daily main + quiz', () => {
  const sounds = app.slice(app.indexOf('function homeSoundPickerHtml'), app.indexOf('function paintHomePractice'));
  assert.match(sounds, /选一个音/);
  assert.match(sounds, /data-kind="initial"/);
  assert.match(sounds, /data-kind="final"/);
  assert.match(sounds, /homePlanTargets/);
  assert.match(sounds, /sound-grid/);
  assert.match(ui, /今天的主练/);
  assert.match(ui, /每日小测/);
  assert.match(ui, /说过/);
  assert.match(ui, /跳过/);
});
