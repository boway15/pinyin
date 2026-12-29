import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareSpeech, withPronunciationFeedback } from './assessment.mjs';
import { COACH_LINES, coachPlan, coachSpeechItems } from './coach.mjs';

const known = ['b', 'p', 'g', 'k', 'd', 'l', 'n'];

function assessed(word, sound, heard, guide) {
  return withPronunciationFeedback(compareSpeech(word, heard, sound, guide), word, sound);
}

const bao = { id: 'baozi', text: '包子', pinyin: 'bāo zi', sound: 'b', level: 'word', mark: '包', targetIndex: 0 };
const bSound = { id: 'b', kind: 'initial', label: 'b' };
const gao = { id: 'gao', text: '高', pinyin: 'gāo', sound: 'g', level: 'syllable', speak: '高', mark: '高', targetIndex: 0 };
const gSound = { id: 'g', kind: 'initial', label: 'g' };
const gege = { id: 'gege', text: '哥哥', pinyin: 'gē ge', sound: 'g', level: 'word', mark: '哥', targetIndex: 0 };
const lao = { id: 'laohu', text: '老虎', pinyin: 'lǎo hǔ', sound: 'l', level: 'word', mark: '老', targetIndex: 0 };
const lSound = { id: 'l', kind: 'initial', label: 'l' };

test('a clear reading needs no coaching', () => {
  const result = assessed(lao, lSound, '老虎', { tip: '舌尖抬起来。' });
  assert.equal(coachPlan(result, lao, lSound, ['l', 'n'], known), null);
});

test('unclear recording asks the child to come closer', () => {
  const result = withPronunciationFeedback({
    noSpeech: true,
    feedback: '没有听清楚',
    qa: { ok: false, reason: 'silence', message: '没有听到声音，请靠近设备再说一次。' },
  }, bao, bSound);
  const plan = coachPlan(result, bao, bSound, ['b', 'p'], known);
  assert.equal(plan.kind, 'record');
  assert.equal(plan.lineId, 'coach-record');
  assert.equal(plan.drill, null);
});

test('extra speech stays a recording check and does not start a drill', () => {
  const result = withPronunciationFeedback({
    score: 40, extraSpeech: true, verdict: 'substitution', detectedPhoneme: 'p',
    recognized: '抛子吧呀',
    tone: { status: 'retry' },
    details: [{ target: true, targetMatch: false, heard: '抛', heardPinyin: 'pāo' }],
  }, bao, bSound);
  assert.equal(result.decision.state, 'uncertain');
  assert.equal(coachPlan(result, bao, bSound, ['b', 'p'], known), null);
});

test('a tone retry can invite listening to the tone without a substitution drill', () => {
  const result = withPronunciationFeedback({
    score: 100, recognized: '老',
    tone: { status: 'retry', message: '听起来像第四声。' },
    details: [{ target: true, targetMatch: true, heard: '老', heardPinyin: 'lǎo', status: 'good', char: '老' }],
  }, { ...lao, lesson: 'tones', level: 'syllable', speak: '老', text: '老', pinyin: 'lǎo' }, lSound);
  const plan = coachPlan(result, { ...lao, lesson: 'tones', level: 'syllable', speak: '老' }, lSound, ['l', 'n'], known);
  assert.equal(result.decision.state, 'matched');
  assert.equal(result.decision.action, 'listen_tone');
  assert.equal(plan.kind, 'tone');
  assert.equal(plan.drill, 'tones');
  assert.equal(plan.showGuide, false);
});

test('包子 heard as 抛子 stays uncertain and does not coach a substitution', () => {
  const result = assessed(bao, bSound, '抛子', { tip: '闭上小嘴。' });
  assert.equal(result.decision.state, 'uncertain');
  assert.equal(coachPlan(result, bao, bSound, ['b', 'p'], known), null);
});

test('高 heard as 刀 does not start single-sound correction', () => {
  const result = assessed(gao, gSound, '刀', { tip: '舌根抬起来。' });
  assert.equal(coachPlan(result, gao, gSound, ['g', 'k'], known), null);
});

test('哥哥 heard as 得得 does not guess a d substitution', () => {
  const result = assessed(gege, gSound, '得得', { tip: '舌根抬起来。' });
  assert.equal(coachPlan(result, gege, gSound, ['g', 'k'], known), null);
});

test('an unknown heard sound does not guess', () => {
  const result = withPronunciationFeedback({
    score: 50, verdict: 'substitution', detectedPhoneme: 'xx', recognized: '呀子',
    details: [{ target: true, targetMatch: false, heard: '呀', heardPinyin: '', status: 'retry', char: '包' }],
  }, bao, bSound);
  assert.equal(coachPlan(result, bao, bSound, ['b', 'p'], known), null);
});

test('a missing target sound does not start isolated correction', () => {
  const compared = compareSpeech(lao, '老虎', lSound, { tip: '舌尖抬起来。' });
  const result = withPronunciationFeedback({
    ...compared,
    score: 40,
    verdict: 'omission',
    details: compared.details.map((d) => d.target ? { ...d, heard: '', heardPinyin: '', targetMatch: false, status: 'retry' } : d),
  }, lao, lSound);
  assert.equal(coachPlan(result, lao, lSound, ['l', 'n'], known), null);
});

test('an otherwise unclear word does not start syllable practice', () => {
  const result = withPronunciationFeedback({
    score: 72, verdict: 'correct', recognized: '包',
    details: [{ target: true, targetMatch: true, heard: '包', heardPinyin: 'bāo', status: 'good', char: '包' }],
  }, bao, bSound);
  assert.equal(coachPlan(result, bao, bSound, ['b', 'p'], known), null);
});

test('every coach line has a speech item', () => {
  const items = coachSpeechItems();
  assert.deepEqual(items.map((item) => item.id).sort(), Object.keys(COACH_LINES).sort());
  for (const item of items) {
    assert.equal(item.instruction, true);
    assert.equal(item.text, COACH_LINES[item.id]);
  }
});
