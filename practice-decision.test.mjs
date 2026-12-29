import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareSpeech, withPronunciationFeedback } from './assessment.mjs';
import { coachPlan } from './coach.mjs';
import { decidePractice, practiceEvidence } from './practice-decision.mjs';

const base = { quality: 'usable', target: 'match', word: 'match',
  tone: 'not_assessed', source: 'local' };
for (const [title, change, state, action, counted] of [
  ['本地整词匹配', {}, 'matched', 'continue', true],
  ['家长不确定优先', { observation: 'unsure' }, 'uncertain', 'continue', false],
  ['听懂不证明目标音正确', { observation: 'understood', target: 'unknown' }, 'uncertain', 'continue', false],
  ['家长报告串音', { observation: 'interference' }, 'retry_audio', 'rerecord', false],
  ['环境可疑', { quality: 'suspect' }, 'uncertain', 'continue', false],
  ['录音不可用', { quality: 'unusable' }, 'retry_audio', 'rerecord', false],
  ['部分匹配', { word: 'partial' }, 'uncertain', 'continue', false],
  ['单次疑似异常', { target: 'concern' }, 'uncertain', 'continue', false],
  ['引擎冲突', { source: 'dual', conflict: true }, 'uncertain', 'continue', false],
  ['仅本地不可触发专项', { target: 'concern', repeatedConcern: true }, 'uncertain', 'continue', false],
  ['声调单列', { tone: 'retry' }, 'matched', 'listen_tone', true],
  ['多次双引擎一致', { source: 'dual', target: 'concern', word: 'partial',
    repeatedConcern: true }, 'practice', 'offer_drill', true],
]) test(title, () => {
  const result = decidePractice({ ...base, ...change });
  assert.deepEqual([result.state, result.action, result.countForTarget], [state, action, counted]);
});

const gSound = { id: 'g', kind: 'initial', label: 'g' };
const pingguo = { id: 'hospital-g-pingguo', text: '苹果', pinyin: 'píng guǒ', sound: 'g', level: 'word', mark: '果', targetIndex: 1 };
const laogong = { id: 'hospital-g-laogong', text: '老公公', pinyin: 'lǎo gōng gong', sound: 'g', level: 'word', mark: '公', targetIndex: 1 };
const gushi = { id: 'hospital-g-gushi', text: '故事书', pinyin: 'gù shi shū', sound: 'g', level: 'word', mark: '故', targetIndex: 0 };
const gu = { id: 'syl-g-c9aa8', text: 'gǔ', speak: '骨', pinyin: 'gǔ', sound: 'g', level: 'syllable', mark: '骨', targetIndex: 0 };

function assessed(word, heard, extra = {}) {
  return withPronunciationFeedback({ ...compareSpeech(word, heard, gSound, { tip: '舌根抬起来。' }), provider: 'local', ...extra }, word, gSound);
}

test('骨 heard as 鼓 stays a homophone match', () => {
  const result = assessed(gu, '鼓');
  assert.equal(result.decision.state, 'matched');
  assert.equal(result.decision.target, 'match');
  assert.equal(result.decision.word, 'match');
});

test('苹果 heard as 皮皮不 stays unknown and does not coach a p substitution', () => {
  const result = assessed(pingguo, '皮皮不');
  assert.equal(result.decision.state, 'uncertain');
  assert.equal(result.decision.target, 'unknown');
  assert.equal(result.practiceNext, undefined);
  assert.equal(coachPlan(result, pingguo, gSound, ['g', 'k'], ['g', 'k', 'p']), null);
});

test('老公公 heard as 呀狗狗 is not judged g-wrong from a low score', () => {
  const result = assessed(laogong, '呀狗狗');
  assert.ok(result.score <= 40);
  assert.equal(result.decision.state, 'uncertain');
  assert.notEqual(result.decision.target, 'concern');
  assert.equal(coachPlan(result, laogong, gSound, ['g', 'k'], ['g', 'k', 'd']), null);
});

test('故事书 color cannot auto-pass', () => {
  const result = assessed(gushi, '故事书 color');
  assert.equal(result.score, 100);
  assert.equal(result.decision.quality, 'suspect');
  assert.notEqual(result.decision.state, 'matched');
});

test('故事书啊 does not conclude another speaker', () => {
  const result = assessed(gushi, '故事书啊');
  assert.notEqual(result.decision.state, 'retry_audio');
  assert.notEqual(result.decision.reason, 'audio');
  assert.equal(result.decision.state, 'uncertain');
  const evidence = practiceEvidence(result, gushi, gSound);
  assert.notEqual(evidence.quality, 'unusable');
});

test('explicit quality failure asks for a rerecord', () => {
  const result = withPronunciationFeedback({
    noSpeech: true,
    feedback: '声音有点小，请靠近设备，稍微大声一点。',
    qa: { ok: false, reason: 'too_quiet', message: '声音有点小，请靠近设备，稍微大声一点。' },
  }, pingguo, gSound);
  assert.equal(result.decision.state, 'retry_audio');
  assert.equal(result.decision.action, 'rerecord');
  assert.match(result.decision.message || result.feedback, /小|靠近/);
});

test('an empty transcript without a quality failure stays uncertain', () => {
  const result = withPronunciationFeedback({
    noSpeech: true,
    feedback: '没有听清楚，请大声一点再说一次。',
  }, pingguo, gSound);
  assert.equal(result.decision.state, 'uncertain');
  assert.notEqual(result.decision.state, 'retry_audio');
});

test('parent unsure blocks an otherwise matched reading', () => {
  const result = assessed(pingguo, '苹果');
  assert.equal(result.decision.state, 'matched');
  const blocked = withPronunciationFeedback(result, pingguo, gSound, 'unsure');
  assert.equal(blocked.decision.state, 'uncertain');
  assert.equal(blocked.decision.countForTarget, false);
});
