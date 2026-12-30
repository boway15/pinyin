import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const ui = fs.readFileSync(path.join(root, 'public/evaluation-ui.js'), 'utf8');
const shared = fs.readFileSync(path.join(root, 'public/shared.js'), 'utf8');

test('evaluation item screen shows picture, text and pinyin for reading aloud', () => {
  assert.match(ui, /evOpen\('evaluation', '读一读'\)/);
  assert.match(ui, /请读一读/);
  assert.match(ui, /听提示/);
  assert.doesNotMatch(ui, /给我一点提示/);
  assert.doesNotMatch(ui, /看图说一说/);
  assert.doesNotMatch(ui, /再想一想/);
  assert.match(ui, /c\.text/);
  assert.match(ui, /c\.pinyin/);
  const itemBlock = ui.slice(ui.indexOf("s.mode === 'evaluation'"), ui.indexOf("const t = d.tasks[s.index]"));
  assert.match(itemBlock, /ev-word/);
  assert.match(itemBlock, /ev-pinyin/);
  assert.doesNotMatch(itemBlock, /hintPrompt/);
});

test('first reading does not offer replay, repeat does', () => {
  const promptFn = ui.slice(ui.indexOf('async function evPlayEvaluationPrompt'), ui.indexOf('function evStar('));
  assert.match(promptFn, /c\.state === 'repeat'/);
  assert.doesNotMatch(promptFn, /namingAudioId/);
  assert.doesNotMatch(promptFn, /hintAudioId/);
  const controls = ui.slice(ui.indexOf('function evControlHtml'), ui.indexOf('function evControls'));
  assert.match(controls, /s\.data\.current\?\.state === 'repeat'/);
  assert.match(controls, /再听一遍/);
});

test('daily independent items still hide the word', () => {
  assert.match(ui, /const hideWord = t\.independent && !s\.prompted && !s\.simple/);
  assert.match(ui, /看看图片，试着自己说一说/);
});

test('parent and intro copy describe reading the written word', () => {
  assert.match(ui, /陪孩子看字朗读/);
  assert.match(ui, /继续读一读/);
  assert.match(ui, /一起读一读/);
  assert.match(ui, /看孩子能不能自己把字读清楚/);
});

test('share page source can switch old and new labels', () => {
  assert.match(shared, /promptMode/);
  assert.match(shared, /看字朗读正确率/);
  assert.match(shared, /自主命名正确率/);
});

test('new reports say reading aloud and old reports keep naming labels', () => {
  assert.match(ui, /promptMode === 'read'/);
  assert.match(ui, /看字朗读正确率/);
  assert.match(ui, /自主命名正确率/);
  assert.match(ui, /有效朗读/);
  assert.match(ui, /有效自主发音/);
  const recordFn = ui.slice(ui.indexOf('function evRecordHtml'), ui.indexOf('function evShareHtml'));
  assert.match(recordFn, /evFirstLabel\(evaluation\)/);
  assert.match(recordFn, /evRepeatLabel\(evaluation\)/);
});