import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareSpeech, isClearResult, recommendPractice, withPronunciationFeedback } from './assessment.mjs';
import { classifyTranscript } from './providers.mjs';

const yuWord = {
  id: 'xiaoyu',
  text: '小鱼',
  pinyin: 'xiǎo yú',
  sound: 'v',
  level: 'word',
  mark: '鱼',
  targetIndex: 1,
};
const yuSound = { id: 'v', kind: 'final', label: 'ü' };

const laoWord = {
  id: 'laohu',
  text: '老虎',
  pinyin: 'lǎo hǔ',
  sound: 'l',
  level: 'word',
  mark: '老',
  targetIndex: 0,
};
const lSound = { id: 'l', kind: 'initial', label: 'l' };

test('ü practice does not treat wu as the same final', () => {
  const result = compareSpeech(yuWord, '小屋', yuSound, { tip: '嘴巴拢圆。' });
  const target = result.details.find((d) => d.target);
  assert.equal(target.targetMatch, false);
  assert.ok(result.score <= 79);
});

test('correct ü reading stays a target match', () => {
  const result = compareSpeech(yuWord, '小鱼', yuSound, { tip: '嘴巴拢圆。' });
  const target = result.details.find((d) => d.target);
  assert.equal(target.targetMatch, true);
  assert.equal(result.score, 100);
});

test('exact word reading remains clear', () => {
  const compared = compareSpeech(laoWord, '老虎', lSound, { tip: '舌尖抬起来。' });
  const result = withPronunciationFeedback({ ...compared, provider: 'local' }, laoWord, lSound);
  assert.equal(result.score, 100);
  assert.equal(result.verdict, 'correct');
  assert.equal(isClearResult(result), true);
  assert.equal(result.practiceNext, undefined);
});

test('l/n substitution is not a clear result', () => {
  const compared = compareSpeech(laoWord, '脑虎', lSound, { tip: '舌尖抬起来。' });
  const result = withPronunciationFeedback({ ...compared, provider: 'local' }, laoWord, lSound);
  assert.equal(result.details.find((d) => d.target).targetMatch, false);
  assert.equal(isClearResult(result), false);
  assert.equal(result.verdict, 'substitution');
  assert.equal(result.detectedPhoneme, 'n');
});

test('practice and evaluation agree that n for l is a substitution', () => {
  const evaluation = classifyTranscript({
    text: '老虎',
    pinyin: 'lǎo hǔ',
    targetSound: 'l',
    targetKind: 'initial',
    targetIndex: 0,
    mark: '老',
  }, '脑虎', 'repeat');
  assert.equal(evaluation.verdict, 'substitution');
  assert.equal(evaluation.detectedPhoneme, 'n');
});

test('unclear substitution recommends listening discrimination', () => {
  const compared = compareSpeech(laoWord, '脑虎', lSound, { tip: '舌尖抬起来。' });
  const next = recommendPractice({ ...compared, verdict: 'substitution', detectedPhoneme: 'n' }, laoWord, lSound);
  assert.equal(next.action, 'listen');
  assert.equal(next.soundId, 'l');
});

test('missing target sound recommends isolated practice', () => {
  const compared = compareSpeech(laoWord, '老虎', lSound, { tip: '舌尖抬起来。' });
  const next = recommendPractice({
    ...compared,
    score: 40,
    verdict: 'omission',
    details: compared.details.map((d) => d.target ? { ...d, heard: '', heardPinyin: '', targetMatch: false, status: 'retry' } : d),
  }, laoWord, lSound);
  assert.equal(next.action, 'single');
});

test('tone retry recommends tone practice', () => {
  const next = recommendPractice({
    score: 69,
    tone: { status: 'retry', message: '听起来像第四声。' },
    details: [{ target: true, targetMatch: true, status: 'good' }],
  }, { ...laoWord, lesson: 'tones', level: 'syllable', speak: '老' }, lSound);
  assert.equal(next.action, 'tones');
});

test('trimSilence removes long leading and trailing silence while preserving speech padding', async () => {
  const { trimSilence } = await import('./recognition.mjs');
  const rate = 16000;
  const total = rate * 3;
  const samples = new Float32Array(total);
  // Put a 0.5s voiced burst in the middle (1.25s to 1.75s)
  for (let i = Math.round(rate * 1.25); i < Math.round(rate * 1.75); i++) {
    samples[i] = Math.sin(i / 10) * 0.25;
  }
  const trimmed = trimSilence(samples, rate);
  assert.ok(trimmed.length < total * 0.5, 'long silence should be trimmed');
  assert.ok(trimmed.length >= Math.round(rate * 0.7), 'speech plus padding should remain intact');
});

test('leading filler and trailing modal particle do not penalize a clear word', () => {
  const result = compareSpeech(laoWord, '嗯老虎啊', lSound, { tip: '舌尖抬起来。' });
  assert.equal(result.score, 100);
  assert.equal(result.targetScore, 100);
  assert.equal(result.extraSpeech, undefined);
});
