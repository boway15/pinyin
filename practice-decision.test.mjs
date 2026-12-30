import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareSpeech, isClearResult, withPronunciationFeedback } from './assessment.mjs';
import { coachPlan } from './coach.mjs';
import { decidePractice, practiceEvidence } from './practice-decision.mjs';

const base = { quality: 'usable', target: 'match', word: 'match',
  tone: 'not_assessed', source: 'local', confidence: 'high' };
for (const [title, change, state, action, counted] of [
  ['本地整词匹配', {}, 'matched', 'continue', true],
  ['家长不确定优先', { observation: 'unsure' }, 'uncertain', 'continue', false],
  ['听懂不证明目标音正确', { observation: 'understood', target: 'unknown', word: 'unknown', confidence: 'low' }, 'uncertain', 'continue', false],
  ['家长报告串音', { observation: 'interference' }, 'retry_audio', 'rerecord', false],
  ['环境可疑', { quality: 'suspect' }, 'uncertain', 'continue', false],
  ['录音不可用', { quality: 'unusable' }, 'retry_audio', 'rerecord', false],
  ['部分匹配进入再练', { word: 'partial', confidence: 'medium' }, 'practice', 'retry', true],
  ['低置信度部分匹配暂不判断', { target: 'unknown', word: 'partial', confidence: 'low' }, 'uncertain', 'continue', false],
  ['目标音偏差触发陪练', { target: 'concern', word: 'partial', confidence: 'high' }, 'practice', 'offer_drill', true],
  ['引擎冲突', { source: 'dual', conflict: true }, 'uncertain', 'continue', false],
  ['声调单列', { tone: 'retry' }, 'matched', 'listen_tone', true],
  ['多次双引擎一致', { source: 'dual', target: 'concern', word: 'partial', repeatedConcern: true }, 'practice', 'offer_drill', true],
]) test(title, () => {
  const result = decidePractice({ ...base, ...change });
  assert.deepEqual([result.state, result.action, result.countForTarget], [state, action, counted]);
});

const gSound = { id: 'g', kind: 'initial', label: 'g' };
const lSound = { id: 'l', kind: 'initial', label: 'l' };
const pingguo = { id: 'hospital-g-pingguo', text: '苹果', pinyin: 'píng guǒ', sound: 'g', level: 'word', mark: '果', targetIndex: 1 };
const laogong = { id: 'hospital-g-laogong', text: '老公公', pinyin: 'lǎo gōng gong', sound: 'g', level: 'word', mark: '公', targetIndex: 1 };
const gushi = { id: 'hospital-g-gushi', text: '故事书', pinyin: 'gù shi shū', sound: 'g', level: 'word', mark: '故', targetIndex: 0 };
const gu = { id: 'syl-g-c9aa8', text: 'gǔ', speak: '骨', pinyin: 'gǔ', sound: 'g', level: 'syllable', mark: '骨', targetIndex: 0 };
const laohu = { id: 'laohu', text: '老虎', pinyin: 'lǎo hǔ', sound: 'l', level: 'word', mark: '老', targetIndex: 0 };

function assessed(word, heard, extra = {}, sound = gSound) {
  return withPronunciationFeedback({ ...compareSpeech(word, heard, sound, { tip: '舌根抬起来。' }), provider: 'local', ...extra }, word, sound);
}

test('骨 heard as 鼓 stays a homophone match with full score', () => {
  const result = assessed(gu, '鼓');
  assert.equal(result.score, 100);
  assert.equal(result.decision.state, 'matched');
  assert.equal(result.decision.target, 'match');
  assert.equal(result.decision.word, 'match');
});

test('老虎 heard as 脑虎 is classified as a high-confidence target concern', () => {
  const result = assessed(laohu, '脑虎', {}, lSound);
  assert.ok(result.score <= 79);
  assert.equal(result.decision.state, 'practice');
  assert.equal(result.decision.target, 'concern');
  assert.equal(result.decision.confidence, 'high');
  assert.equal(result.practiceNext?.action, 'listen');
});

test('苹果 heard as 皮皮不 stays low-confidence uncertain and does not coach a p substitution', () => {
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

test('故事书 color is capped and cannot auto-pass', () => {
  const result = assessed(gushi, '故事书 color');
  assert.ok(result.score < 80);
  assert.equal(result.mixedLanguage, true);
  assert.equal(isClearResult(result), false);
  assert.equal(result.decision.quality, 'suspect');
  assert.notEqual(result.decision.state, 'matched');
});

test('故事书啊 strips trailing particle and stays a clean match', () => {
  const result = assessed(gushi, '故事书啊');
  assert.equal(result.score, 100);
  assert.equal(result.decision.state, 'matched');
  assert.equal(result.decision.target, 'match');
  const evidence = practiceEvidence(result, gushi, gSound);
  assert.equal(evidence.quality, 'usable');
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

test('an empty transcript without a quality failure is reported as not heard clearly', () => {
  const result = withPronunciationFeedback({
    noSpeech: true,
    feedback: '没有听清楚，请大声一点再说一次。',
  }, pingguo, gSound);
  assert.equal(result.decision.state, 'uncertain');
  assert.notEqual(result.decision.state, 'retry_audio');
  assert.equal(result.decision.reason, 'no_speech');
  assert.equal(result.decision.message, '靠近点，再说一次。');
  assert.doesNotMatch(result.decision.message, /把握较低|你真棒/);
  assert.match(result.decision.parentMessage, /没有听清楚/);
});

test('parent unsure blocks an otherwise matched reading', () => {
  const result = assessed(pingguo, '苹果');
  assert.equal(result.decision.state, 'matched');
  const blocked = withPronunciationFeedback(result, pingguo, gSound, 'unsure');
  assert.equal(blocked.decision.state, 'uncertain');
  assert.equal(blocked.decision.countForTarget, false);
});
