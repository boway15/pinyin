import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const context = { console, Math };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'public/practice-quota.js'), 'utf8'), context);

const {
  PRACTICE_QUOTA_SIZES,
  practiceGroupDefault,
  practiceSoundQuotaDefault,
  normalizePracticeSize,
  migratePracticePrefs,
  sampleSoundWords,
  buildPracticeTask,
  slicePracticeGroup,
  practiceDoneMessage,
} = context;

function words(prefix, count) {
  return Array.from({ length: count }, (_, index) => ({ id: `${prefix}${index}`, text: `${prefix}${index}` }));
}

function sequenceRandom(values) {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

test('practice sizes and defaults match the family plan', () => {
  assert.equal(JSON.stringify([...PRACTICE_QUOTA_SIZES]), JSON.stringify([8, 16, 24, 32, 40, 48, 56, 64]));
  assert.equal(practiceGroupDefault, 8);
  assert.equal(practiceSoundQuotaDefault, 32);
  assert.equal(normalizePracticeSize(24, practiceGroupDefault), 24);
  assert.equal(normalizePracticeSize(10, practiceGroupDefault), 8);
  assert.equal(normalizePracticeSize(0, practiceSoundQuotaDefault), 32);
});

test('old group sizes migrate onto the new shared settings', () => {
  assert.equal(JSON.stringify(migratePracticePrefs({ limit: 16, sheetLimit: 16, soundQuota: 40 })), JSON.stringify({
    limit: 16, sheetLimit: 16, soundQuota: 40,
  }));
  assert.equal(JSON.stringify(migratePracticePrefs({ limit: 10, sheetLimit: 16 })), JSON.stringify({
    limit: 16, sheetLimit: 16, soundQuota: 32,
  }));
  assert.equal(JSON.stringify(migratePracticePrefs({ limit: 0, sheetLimit: 8 })), JSON.stringify({
    limit: 8, sheetLimit: 8, soundQuota: 32,
  }));
});

test('a sound sample stays within the quota and does not repeat a word', () => {
  const list = words('w', 40);
  const sample = sampleSoundWords(list, 32, { random: sequenceRandom([0.1, 0.8, 0.3, 0.6, 0.2]) });
  assert.equal(sample.length, 32);
  assert.equal(new Set(sample.map((word) => word.id)).size, 32);
  assert.ok(sample.every((word) => list.some((item) => item.id === word.id)));
});

test('a short sound list returns every available word', () => {
  const list = words('s', 5);
  assert.equal(sampleSoundWords(list, 32, { random: () => 0.4 }).length, 5);
});

test('starting from one word keeps that word in the task', () => {
  const list = words('p', 20);
  const sample = sampleSoundWords(list, 8, { includeId: 'p7', random: () => 0.2 });
  assert.equal(sample[0].id, 'p7');
  assert.equal(sample.length, 8);
  assert.equal(new Set(sample.map((word) => word.id)).size, 8);
});

test('two draws from the same list can choose different words', () => {
  const list = words('r', 40);
  const first = sampleSoundWords(list, 8, { random: sequenceRandom([0.01, 0.2, 0.4, 0.6]) }).map((word) => word.id);
  const second = sampleSoundWords(list, 8, { random: sequenceRandom([0.9, 0.7, 0.5, 0.3]) }).map((word) => word.id);
  assert.notEqual(JSON.stringify(first), JSON.stringify(second));
});

test('four sounds each contribute the per-sound quota', () => {
  const task = buildPracticeTask(
    [words('a', 40), words('b', 40), words('c', 20), words('d', 40)],
    32,
    { random: () => 0.3 },
  );
  assert.equal(task.length, 32 + 32 + 20 + 32);
  assert.equal(task.filter((word) => word.id.startsWith('c')).length, 20);
  assert.equal(new Set(task.map((word) => word.id)).size, task.length);
});

test('a group never asks for more words than the current task still holds', () => {
  const task = words('g', 32).map((word) => word.id);
  const first = slicePracticeGroup(task, 0, 8);
  assert.equal(JSON.stringify(first.words), JSON.stringify(task.slice(0, 8)));
  assert.equal(first.remaining, 24);
  assert.equal(first.done, false);
  const last = slicePracticeGroup(task, 24, 64);
  assert.equal(last.words.length, 8);
  assert.equal(last.remaining, 0);
  assert.equal(last.done, true);
});

test('done copy talks about this task only', () => {
  assert.equal(
    practiceDoneMessage(24),
    '这一组练完了。这次还剩 24 个。想继续，还是休息一下？',
  );
  assert.equal(practiceDoneMessage(0), '这次练完了。还可以再练一次。');
});

test('quota helpers stay available, but sound cards no longer start a quota task', () => {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const sheet = fs.readFileSync(path.join(root, 'public/sound-sheet.js'), 'utf8');
  assert.match(html, /practice-quota\.js[\s\S]*sound-sheet\.js/);
  assert.match(sheet, /startSoundWord/);
  assert.doesNotMatch(sheet, /sampleSoundWords/);
  assert.doesNotMatch(sheet, /practiceSoundQuota/);
});
