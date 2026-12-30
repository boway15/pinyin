import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'public', 'evaluation-ui.js'), 'utf8');
const course = fs.readFileSync(path.join(root, 'public', 'course.js'), 'utf8');
const coach = fs.readFileSync(path.join(root, 'public', 'coach.js'), 'utf8');

test('planned home starts with card practice, then places daily quiz in the tile grid', () => {
  assert.match(ui, /今天的主练/);
  assert.match(ui, /每日小测/);
  assert.match(ui, /cardMain/);
  assert.match(ui, /daily-quiz-slot/);
  assert.match(ui, /home-tile/);
  assert.match(ui, /id="home-daily-quiz"/);
  assert.doesNotMatch(ui, /今天的练习 · 约 10～15 分钟/);
  assert.match(app, /id="daily-quiz-slot"/);
  assert.match(app, /function syncHomeTilesLayout/);
  assert.match(app, /is-single-tile/);
});

test('parent plan sets how many words each sound practices today', () => {
  const editor = ui.slice(ui.indexOf('function evPlanEditor'), ui.indexOf('function evBindPlanEditor'));
  assert.match(editor, /每个音每天主练/);
  assert.match(editor, /cardQuota/);
  assert.match(editor, /\[8,\s*16,\s*24,\s*32,\s*40,\s*48,\s*56,\s*64\]/);
});

test('card main practice shows group counts and does not use tap-one-word sessions', () => {
  assert.match(app, /type: 'card-main'/);
  assert.match(course, /第 \$\{.*groupIndex.*\} 组|第 .* 组 · 共 .* 组/);
  assert.match(coach, /COACH_TYPES[\s\S]*'card-main'/);
  assert.match(app, /guideCards/);
  assert.match(app, /currentWord\(\)\?\.id === id \? currentWord\(\)/);
});

test('saving a plan starts today\'s main practice', () => {
  const saved = ui.slice(ui.indexOf('训练计划已保存'), ui.indexOf('function renderTrainingPlan'));
  assert.match(saved, /开始今天的主练/);
  assert.match(saved, /startCardMain\(\)/);
  assert.doesNotMatch(saved, /renderDailyPractice\(\)/);
});

test('card-main early finish keeps next-group actions and does not offer another random group', () => {
  const fn = course.slice(course.indexOf('function roundDoneHtml'), course.indexOf('function bindRoundDone'));
  assert.doesNotMatch(fn, /if \(!plan \|\| early\) return '';/);
  assert.match(fn, /early && plan\.type !== 'card-main'/);
  assert.match(app, /roundChoice \|\| state\.sessionPlan\?\.type === 'card-main'/);
});

test('main-practice shortage is shown on the child home and parent plan', () => {
  const start = ui.indexOf('if (plan && cardMain)');
  const end = ui.indexOf("const quizSlot = document.querySelector('#daily-quiz-slot')");
  assert.ok(start !== -1 && end > start, 'cardMain home block precedes #daily-quiz-slot');
  const home = ui.slice(start, end);
  assert.match(home, /item\.shortage/);
  assert.doesNotMatch(home, /quizTileHtml|quizCard/);
  const editor = ui.slice(ui.indexOf('function evPlanEditor'), ui.indexOf('function evBindPlanEditor'));
  assert.match(editor, /shortage/);
});