import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const sheet = fs.readFileSync(path.join(root, 'public', 'sound-sheet.js'), 'utf8');
const course = fs.readFileSync(path.join(root, 'public', 'course.js'), 'utf8');
const rewards = fs.readFileSync(path.join(root, 'public', 'rewards.js'), 'utf8');
const coach = fs.readFileSync(path.join(root, 'public', 'coach.js'), 'utf8');

test('planned home keeps today first and opens sounds for looking', () => {
  const paint = app.slice(app.indexOf('function paintHomePractice'), app.indexOf('function renderHome'));
  const sounds = app.slice(app.indexOf('function homeSoundPeekHtml'), app.indexOf('function bindHomePractice'));
  assert.match(sounds, /看看这个音/);
  assert.match(sounds, /想看某个音怎么发，就点这个音。点一个字只练这一个。/);
  assert.match(sounds, /const ids = \[\.\.\.homePlanTargets, \.\.\.own/);
  assert.doesNotMatch(sounds, /额外练习/);
  assert.match(paint, /if \(hasPlan\) \{\s*primary\.innerHTML = '';\s*more\.innerHTML = '';/);
  assert.doesNotMatch(paint, /if \(hasPlan\) \{[\s\S]*homeTileHtml\('pick-sound'/);
});

test('sound page asks the child to tap one word', () => {
  assert.match(sheet, /function startSoundWord\(soundId, wordId\)/);
  assert.match(sheet, /点一个字或词，就练这一个。/);
  assert.doesNotMatch(sheet, /id="sound-start"/);
  assert.doesNotMatch(sheet, /这次随机练/);
  assert.doesNotMatch(sheet, /data-sound-quota/);
  assert.doesNotMatch(sheet, /data-sheet-limit/);
  assert.doesNotMatch(sheet, /练习这一部分/);
  assert.match(sheet, /startSoundWord\(soundId, button\.dataset\.sheetWord\)/);
});

test('one tapped word is the whole session and returns to the sound page', () => {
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

test('parent center no longer offers a second practice plan', () => {
  const parent = app.slice(app.indexOf('function renderParent'), app.indexOf('function renderDemos'));
  assert.match(parent, /今天的计划|evaluationParentHtml/);
  assert.match(parent, /<h2>使用设置<\/h2>/);
  assert.doesNotMatch(parent, /<h2>自由练习<\/h2>/);
  assert.doesNotMatch(parent, /每个音这次练/);
  assert.doesNotMatch(parent, /组合多个音/);
  assert.doesNotMatch(parent, /id="sound-quota"/);
  assert.doesNotMatch(parent, /id="start-multi"/);
});