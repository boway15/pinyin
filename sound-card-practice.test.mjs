import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const sheet = fs.readFileSync(path.join(root, 'public', 'sound-sheet.js'), 'utf8');
const course = fs.readFileSync(path.join(root, 'public', 'course.js'), 'utf8');
const rewards = fs.readFileSync(path.join(root, 'public', 'rewards.js'), 'utf8');
const coach = fs.readFileSync(path.join(root, 'public', 'coach.js'), 'utf8');
const familyCss = fs.readFileSync(path.join(root, 'public', 'family.css'), 'utf8');

test('child home shows all sounds with initial/final tabs and removes separate "all" redirect', () => {
  const sounds = app.slice(app.indexOf('function homeSoundPickerHtml'), app.indexOf('function paintHomePractice'));
  assert.match(sounds, /选一个音/);
  assert.match(sounds, /data-kind="initial"/);
  assert.match(sounds, /data-kind="final"/);
  assert.match(sounds, /sound-grid/);
  assert.match(sounds, /is-plan-target/);
  assert.match(sounds, /今日计划/);
  assert.match(sounds, /data-mastery/);
  assert.doesNotMatch(sounds, /pick-sound-more/);
  assert.doesNotMatch(sounds, /看看这个音/);
});

test('sound page supports unlimited sequential practice, section practice, and single-word tap', () => {
  assert.match(sheet, /SOUND_SHEET_GROUP_SIZES = \[8, 16, 24, 32\]/);
  assert.match(sheet, /id="sound-start"/);
  assert.match(sheet, /data-sheet-section=/);
  assert.match(sheet, /data-sheet-limit=/);
  assert.match(sheet, /function startSoundWord\(soundId, wordId\)/);
  assert.match(sheet, /startSoundWord\(soundId, button\.dataset\.sheetWord\)/);
  assert.doesNotMatch(sheet, /sampleSoundWords/);
  assert.doesNotMatch(sheet, /practiceSoundQuota/);
});

test('one tapped word is still a 1-word session that returns to the sound page', () => {
  const start = sheet.slice(sheet.indexOf('function startSoundWord'), sheet.indexOf('function startSoundSheetReview'));
  assert.match(start, /wordIds: \[wordId\]|\[wordId\]/);
  assert.match(start, /type: 'sheet-word'/);
  assert.doesNotMatch(start, /sampleSoundWords/);
  assert.doesNotMatch(start, /practiceSoundQuota/);
  assert.match(rewards, /sheet-word/);
  assert.match(app, /sheet-word/);
  assert.match(coach, /COACH_TYPES[\s\S]*'sheet-word'/);
});

test('lesson words step opens the word list instead of a random task', () => {
  assert.match(course, /stage === 'words'[\s\S]*renderSound\(soundId\)/);
  assert.doesNotMatch(course, /stage === 'words'\) startSoundSheet/);
  assert.match(course, /next\?\.id === 'words'\) renderSound\(plan\.soundId\)/);
});

test('parent center keeps only today plan and usage settings', () => {
  const parent = app.slice(app.indexOf('function renderParent'), app.indexOf('function renderDemos'));
  assert.match(parent, /今天的计划|evaluationParentHtml/);
  assert.match(parent, /<h2>使用设置<\/h2>/);
  assert.doesNotMatch(parent, /<h2>自由练习<\/h2>/);
  assert.doesNotMatch(parent, /每个音这次练/);
  assert.doesNotMatch(parent, /组合多个音/);
  assert.doesNotMatch(parent, /id="sound-quota"/);
  assert.doesNotMatch(parent, /id="start-multi"/);
});

test('homePlanSoundIds normalizes final:* targets and ignores tone:* targets', () => {
  const fnSource = app.slice(app.indexOf('function homePlanSoundIds'), app.indexOf('function homeSoundPickerHtml'));
  const ctx = { homePlanTargets: [] };
  vm.runInNewContext(`${fnSource}\nthis.homePlanSoundIds = homePlanSoundIds;`, ctx);
  const result = ctx.homePlanSoundIds(['k', 'final:ang', 'tone:3']);
  assert.equal(result.has('k'), true);
  assert.equal(result.has('ang'), true);
  assert.equal(result.has('tone:3'), false);
  assert.equal(result.has('3'), false);
  assert.equal(result.size, 2);

  const picker = app.slice(app.indexOf('function homeSoundPickerHtml'), app.indexOf('function shouldPlayPracticeDemo'));
  assert.match(picker, /homePlanSoundIds\(homePlanTargets\)/);
  assert.match(picker, /aria-label="练习 \$\{esc\(soundLabel\(s\)\)\}\$\{isPlan \? '，今日计划' : ''\}，\$\{esc\(soundCountHtml\(s\.id\)\)\}"/);
});

test('renderDone hides #again for sound-sheet plans and startSession excludes sheet-review from limit truncation', () => {
  const done = app.slice(app.indexOf('function renderDone'), app.indexOf('function renderReview'));
  assert.match(done, /isSoundSheetPlan\(\)\s*\?\s*''\s*:\s*`<button[^>]*id="again"/);

  const start = app.slice(app.indexOf('async function startSession'), app.indexOf('function renderDone'));
  assert.match(start, /!\['daily', 'listening', 'sheet-review'\]\.includes\(options\.type\)\s*&&\s*state\.limit > 0/);
});

test('homepage sound cards share a reserved plan slot and plan cards are not extra-padded', () => {
  const picker = app.slice(app.indexOf('function homeSoundPickerHtml'), app.indexOf('function shouldPlayPracticeDemo'));
  assert.match(picker, /class="sound-plan-slot"/);
  assert.match(picker, /isPlan \? '<span class="sound-plan-badge">今日计划<\/span>' : ''/);
  assert.match(picker, /data-mastery/);
  assert.match(picker, /aria-label="练习 \$\{esc\(soundLabel\(s\)\)\}\$\{isPlan \? '，今日计划' : ''\}，\$\{esc\(soundCountHtml\(s\.id\)\)\}"/);

  const planRule = familyCss.match(/\.sound-grid\.home-sound-grid \.sound\.is-plan-target \{[^}]+\}/);
  assert.ok(planRule, 'missing homepage plan-target rule');
  assert.doesNotMatch(planRule[0], /padding-top:\s*28px/);
  assert.match(familyCss, /\.sound-grid\.home-sound-grid \.sound-plan-slot \{/);

  const badgeRule = familyCss.match(/\.sound-plan-badge \{[^}]+\}/);
  assert.ok(badgeRule, 'missing .sound-plan-badge rule');
  assert.doesNotMatch(badgeRule[0], /position:\s*absolute/);
});