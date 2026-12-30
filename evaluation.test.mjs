import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { classifyTranscript, aliasPreservesTarget } from './providers.mjs';
import { soundEvalStatus, nextEvalState, pendingReviewCount, visibleEvalState } from './evaluation.mjs';

const require = createRequire(import.meta.url);
const { pinyin } = require('pinyin-pro');
const root = path.dirname(fileURLToPath(import.meta.url));
const bank = JSON.parse(fs.readFileSync(path.join(root, 'content/eval_bank.json'), 'utf8'));
const INITIALS = ['b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'zh', 'ch', 'sh', 'r', 'z', 'c', 's'];

function initialsOf(text) {
  const han = [...String(text)].filter((c) => /\p{Script=Han}/u.test(c)).join('');
  if (!han) return [];
  return pinyin(han, { type: 'array' }).map((py) => {
    const plain = py.toLowerCase().replace(/[üǖǘǚǜ]/g, 'v').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const m = plain.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])/);
    return m ? m[1] : '';
  });
}

test('aliases must keep the target initial', () => {
  assert.equal(aliasPreservesTarget({ targetSound: 'd', targetKind: 'initial' }, '动物'), false);
  assert.equal(aliasPreservesTarget({ targetSound: 'g', targetKind: 'initial' }, '水果'), false);
  assert.equal(aliasPreservesTarget({ targetSound: 'n', targetKind: 'initial' }, '牛'), true);
  assert.equal(aliasPreservesTarget({ targetSound: 'x', targetKind: 'initial' }, '大熊猫'), true);
});

test('naming a synonym without the target sound is not treated as alias', () => {
  const result = classifyTranscript({
    text: '袋鼠',
    pinyin: 'dài shǔ',
    targetSound: 'd',
    targetKind: 'initial',
    targetIndex: 0,
    acceptableAliases: ['动物'],
  }, '动物', 'naming');
  assert.notEqual(result.verdict, 'alias');
});

test('naming a synonym that still has the target sound remains an alias', () => {
  const result = classifyTranscript({
    text: '熊猫',
    pinyin: 'xióng māo',
    targetSound: 'x',
    targetKind: 'initial',
    targetIndex: 0,
    acceptableAliases: ['大熊猫'],
  }, '大熊猫', 'naming');
  assert.equal(result.verdict, 'alias');
});

test('quick screen uses two word-initial items per initial', () => {
  const quick = bank.items.filter((item) => item.pack === 'quick_screen_v1');
  assert.equal(quick.length, 42);
  for (const sound of INITIALS) {
    const list = quick.filter((item) => item.targetSound === sound);
    assert.equal(list.length, 2, sound);
    assert.ok(list.every((item) => item.position === 'initial' && item.targetIndex === 0), sound);
  }
});

test('default retest primary items cover two word-initial words per initial', () => {
  const primary = bank.items.filter((item) => item.pack === 'retest_v1' && item.primary);
  assert.equal(primary.length, 42);
  for (const sound of INITIALS) {
    const list = primary.filter((item) => item.targetSound === sound);
    assert.equal(list.length, 2, sound);
    assert.ok(list.every((item) => item.position === 'initial'), sound);
  }
});

test('every evaluation item has a picture file and valid target metadata', () => {
  const texts = new Set();
  for (const item of bank.items) {
    assert.ok(item.imageUrl, item.id);
    const file = path.join(root, 'public', item.imageUrl.replace(/^\//, ''));
    assert.equal(fs.existsSync(file), true, item.imageUrl);
    assert.equal(texts.has(item.text), false, item.text);
    texts.add(item.text);
    const chars = [...item.text];
    if ((item.targetKind || 'initial') === 'initial') {
      const initials = initialsOf(item.text);
      assert.equal(initials[item.targetIndex], item.targetSound, item.id);
    }
    const position = item.targetIndex === 0 ? 'initial' : item.targetIndex === chars.length - 1 ? 'final' : 'medial';
    assert.equal(item.position, position, item.id);
    assert.equal((item.hintPrompt || '').includes(item.text), false, item.id);
    for (const alias of item.acceptableAliases || []) {
      assert.equal(aliasPreservesTarget(item, alias), true, `${item.text} -> ${alias}`);
    }
  }
});

test('full screening and retest packs cover finals and tones without leaking into the quick screen', () => {
  const finals = ['a', 'o', 'e', 'i', 'u', 'v', 'ai', 'ei', 'ui', 'ao', 'ou', 'iu', 'ie', 've', 'er', 'an', 'en', 'in', 'un', 'vn', 'ang', 'eng', 'ing', 'ong', 'ia', 'iao', 'ian', 'iang', 'iong', 'ua', 'uo', 'uai', 'uan', 'uang', 'ueng', 'van'];
  const quickTexts = new Set(bank.items.filter((item) => item.pack === 'quick_screen_v1').map((item) => item.text));
  for (const sound of finals) {
    for (const pack of ['full_screen_final_v1', 'verify_final_v1', 'retest_final_v1']) {
      const list = bank.items.filter((item) => item.pack === pack && item.targetSound === sound && item.targetKind === 'final');
      assert.equal(list.length, 2, `${pack} ${sound}`);
      assert.ok(list.every((item) => !quickTexts.has(item.text)), `${pack} ${sound}`);
    }
  }
  for (const sound of ['1', '2', '3', '4']) {
    for (const pack of ['full_screen_tone_v1', 'verify_tone_v1', 'retest_tone_v1']) {
      const list = bank.items.filter((item) => item.pack === pack && item.targetSound === sound && item.targetKind === 'tone');
      assert.equal(list.length, 2, `${pack} ${sound}`);
      assert.ok(list.every((item) => [...item.text].length === 1), `${pack} ${sound}`);
    }
  }
  assert.equal(bank.items.filter((item) => item.pack === 'quick_screen_v1').length, 42);
  for (const sound of ['b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'zh', 'ch', 'sh', 'r', 'z', 'c', 's']) {
    const verify = bank.items.filter((item) => item.pack === 'verify_initial_v1' && item.targetSound === sound);
    const retest = bank.items.filter((item) => item.pack === 'retest_v1' && item.targetSound === sound);
    assert.ok(verify.length >= 2, `verify ${sound}`);
    assert.ok(retest.length >= 1, `retest ${sound}`);
  }
});

test('tone scoring uses the heard tone and stays uncertain without tone evidence', () => {
  const item = { text: '狗', pinyin: 'gǒu', targetSound: '3', targetKind: 'tone', targetIndex: 0 };
  assert.equal(classifyTranscript(item, '狗', 'naming').verdict, 'correct');
  assert.equal(classifyTranscript(item, '够', 'naming').verdict, 'uncertain');
  assert.equal(classifyTranscript({ text: '妈', pinyin: 'mā', targetSound: '1', targetKind: 'tone', targetIndex: 0 }, '妈', 'naming').verdict, 'correct');
  assert.equal(classifyTranscript({ text: '妈', pinyin: 'mā', targetSound: '1', targetKind: 'tone', targetIndex: 0 }, '骂', 'naming').verdict, 'uncertain');
});

test('final scoring accepts ü spellings and does not treat an initial result as the final', () => {
  const item = { text: '小鱼', pinyin: 'xiǎo yú', targetSound: 'ü', targetKind: 'final', targetIndex: 1 };
  assert.equal(classifyTranscript(item, '小鱼', 'naming').verdict, 'correct');
  assert.equal(classifyTranscript({ text: '月亮', pinyin: 'yuè liàng', targetSound: 've', targetKind: 'final', targetIndex: 0 }, '月亮', 'naming').verdict, 'correct');
});

test('one correct naming sample is not enough to call a sound stable', () => {
  assert.equal(soundEvalStatus({ scored: 1, correct: 1, errorCount: 0, stimulableCount: 0 }), 'insufficient');
  assert.equal(soundEvalStatus({ scored: 2, correct: 2, errorCount: 0, stimulableCount: 0 }), 'stable');
  assert.equal(soundEvalStatus({ scored: 2, correct: 1, errorCount: 1, stimulableCount: 1 }), 'stimulable');
  assert.equal(soundEvalStatus({ scored: 2, correct: 0, errorCount: 2, stimulableCount: 0 }), 'needs_work');
});

test('legacy hint state is shown as repeat', () => {
  assert.equal(visibleEvalState('hint'), 'repeat');
  assert.equal(visibleEvalState('naming'), 'naming');
  assert.equal(visibleEvalState('repeat'), 'repeat');
  assert.equal(visibleEvalState(), 'naming');
});

test('unread or incorrect first reading goes straight to repeat', () => {
  assert.equal(nextEvalState('naming', 'correct'), 'done');
  assert.equal(nextEvalState('naming', 'alias'), 'repeat');
  assert.equal(nextEvalState('naming', 'uncertain'), 'repeat');
  assert.equal(nextEvalState('naming', 'substitution'), 'repeat');
  assert.equal(nextEvalState('hint', 'uncertain'), 'done');
  assert.equal(nextEvalState('repeat', 'substitution'), 'done');
});

test('pending review includes every non-correct recording', () => {
  const records = [
    { review: null, result: { verdict: 'correct' } },
    { review: null, result: { verdict: 'alias' } },
    { review: null, result: { verdict: 'uncertain' } },
    { review: { verdict: 'correct' }, result: { verdict: 'substitution' } },
  ];
  assert.equal(pendingReviewCount(records), 2);
});
