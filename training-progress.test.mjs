import test from 'node:test';
import assert from 'node:assert/strict';
import {
  abilityLevel, independentAdvance, listeningStatus, parseTarget, recommendAdjustment, summarizeTarget,
} from './training-progress.mjs';

test('legacy initial ids and new final or tone ids stay distinct', () => {
  assert.deepEqual(parseTarget('b'), { id: 'b', kind: 'initial', sound: 'b' });
  assert.deepEqual(parseTarget('final:ang'), { id: 'final:ang', kind: 'final', sound: 'ang' });
  assert.deepEqual(parseTarget('final:ü'), { id: 'final:v', kind: 'final', sound: 'v' });
  assert.deepEqual(parseTarget('tone:3'), { id: 'tone:3', kind: 'tone', sound: '3' });
  assert.equal(parseTarget('final:b'), null);
});

test('all prompted success is not independent mastery', () => {
  const summary = summarizeTarget('k', [
    { targetSound: 'k', targetKind: 'initial', text: '开', verdict: 'correct', prompted: true, day: '2026-12-01', key: '1' },
    { targetSound: 'k', targetKind: 'initial', text: '口', verdict: 'correct', prompted: true, day: '2026-12-02', key: '2' },
    { targetSound: 'k', targetKind: 'initial', text: '哭', verdict: 'correct', stage: 'repeat', day: '2026-12-03', key: '3' },
  ]);
  assert.equal(summary.level, 2);
  assert.equal(independentAdvance({
    days: 3, materials: 4, independentAttempts: 0, independentAccuracy: 100, promptedAttempts: 10, novelSuccess: true, nextDayUnprompted: true,
  }).ready, false);
});

test('missing prompt information is not treated as independent', () => {
  const summary = summarizeTarget('l', [
    { targetSound: 'l', targetKind: 'initial', text: '梨', verdict: 'correct', day: '2026-12-01', key: 'old' },
  ]);
  assert.equal(summary.evidence.unknownPrompt, 1);
  assert.equal(summary.evidence.independentFirst.attempts, 0);
  assert.notEqual(summary.level, 3);
});

test('retry success does not replace the first independent attempt', () => {
  const summary = summarizeTarget('final:ang', [
    { targetSound: 'ang', targetKind: 'final', text: '羊', verdict: 'substitution', prompted: false, day: '2026-12-01', key: 'a', retry: false },
    { targetSound: 'ang', targetKind: 'final', text: '羊', verdict: 'correct', prompted: false, day: '2026-12-01', key: 'a', retry: true },
  ]);
  assert.equal(summary.evidence.independentFirst.attempts, 1);
  assert.equal(summary.evidence.independentFirst.correct, 0);
  assert.equal(summary.evidence.retries, 1);
});

test('untested targets stay unknown and one listening miss is not weakness', () => {
  assert.equal(summarizeTarget('tone:2', []).level, 0);
  assert.equal(listeningStatus({ answered: 1, correct: 0 }), 'insufficient');
  assert.equal(listeningStatus({ answered: 3, correct: 1 }), 'weak');
});

test('follow-up reading does not count as generalization or life mastery', () => {
  assert.equal(abilityLevel({ evaluated: true }, [
    { prompted: true, stage: 'repeat', verdict: 'correct', text: '小猫', level: 'word' },
  ]), 2);
  assert.equal(abilityLevel({ evaluated: true, life: false }, [
    { prompted: false, verdict: 'correct', text: '小猫', level: 'word' },
  ]), 5);
  assert.notEqual(abilityLevel({ evaluated: true }, [
    { prompted: false, verdict: 'correct', text: '小猫', level: 'word' },
  ]), 7);
});

test('novel failure is not marked as transfer success', () => {
  const summary = summarizeTarget('sh', [
    { targetSound: 'sh', targetKind: 'initial', text: '书', verdict: 'correct', prompted: false, day: '2026-12-01', key: '1' },
    { targetSound: 'sh', targetKind: 'initial', text: '新图', verdict: 'substitution', prompted: false, novel: true, day: '2026-12-02', key: '2' },
  ]);
  assert.equal(summary.evidence.novel.correct, 0);
  assert.equal(recommendAdjustment(summary, { daysIntoRound: 14 }).action, 'hold');
});

test('initial evidence does not stand in for finals or tones', () => {
  const samples = [
    { targetSound: 'b', targetKind: 'initial', text: '八', verdict: 'correct', prompted: false, day: '2026-12-01', key: '1' },
  ];
  assert.equal(summarizeTarget('b', samples).level > 0, true);
  assert.equal(summarizeTarget('final:a', samples).level, 0);
  assert.equal(summarizeTarget('tone:1', samples).level, 0);
});
