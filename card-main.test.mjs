import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CARD_QUOTA_SIZES, CARD_GROUP_SIZE, normalizeCardQuota, cardStagePool, buildCardMain, cardGroupMeta,
} from './card-main.mjs';

const syllables = [{ id: 'syl-g-ga', text: '嘎', speak: '嘎', sound: 'g', level: 'syllable' }];
const words = [{ id: 'w-g-gege', text: '哥哥', sound: 'g', level: 'word' }];
const hospitalWords = [
  { id: 'hospital-g-ge', text: '哥', sound: 'g', level: 'word', hospitalSection: 'single' },
  { id: 'hospital-g-gezi', text: '鸽子', sound: 'g', level: 'word', hospitalSection: 'double-start' },
];
const sentences = [{ id: 's-g-1', text: '哥哥回家', sound: 'g', level: 'sentence' }];

test('card quota accepts only multiples of 8 from 8 to 64', () => {
  assert.deepEqual(CARD_QUOTA_SIZES, [8, 16, 24, 32, 40, 48, 56, 64]);
  assert.equal(CARD_GROUP_SIZE, 16);
  assert.equal(normalizeCardQuota(32), 32);
  assert.equal(normalizeCardQuota(7), 32);
  assert.equal(normalizeCardQuota(64), 64);
});

test('stage pools follow the daily card materials', () => {
  const library = {
    guides: { g: { audioId: 'guide-g', char: '哥', pinyin: 'gē' } },
    syllables, words, hospitalItems: hospitalWords, lessonItems: sentences,
  };
  assert.deepEqual(cardStagePool(library, 'g', 1).map((item) => item.id), ['guide-g', 'hospital-g-ge', 'hospital-g-gezi']);
  assert.deepEqual(cardStagePool(library, 'g', 2).map((item) => item.id), ['hospital-g-ge', 'hospital-g-gezi']);
  assert.deepEqual(cardStagePool(library, 'g', 4).map((item) => item.id), ['hospital-g-gezi']);
  assert.equal(cardStagePool(library, 'g', 5)[0].id, 's-g-1');
  assert.deepEqual(cardStagePool(library, 'g', 5).map((item) => item.id), ['s-g-1']);
  assert.deepEqual(cardStagePool(library, 'g', 6).map((item) => item.id), ['s-g-1']);
});

function hospitalLibrary() {
  const singles = Array.from({ length: 17 }, (_, i) => ({
    id: `hospital-g-s${i}`, text: '哥', sound: 'g', level: 'word', hospitalSection: 'single',
  }));
  const words = Array.from({ length: 40 }, (_, i) => ({
    id: `hospital-g-w${i}`, text: '鸽子', sound: 'g', level: 'word', hospitalSection: 'double-start',
  }));
  return {
    guides: { g: { audioId: 'guide-g', char: '哥', pinyin: 'gē' } },
    syllables: [],
    words: [],
    hospitalItems: [...singles, ...words],
  };
}

test('stage 1 and stage 3 take demo or syllables before words', () => {
  const library = hospitalLibrary();
  const preferred = new Set(['guide-g', ...library.hospitalItems.filter((item) => item.hospitalSection === 'single').map((item) => item.id)]);
  const stage1 = buildCardMain({
    day: '2026-12-29', planId: 'plan-tier', quota: 32,
    targets: [{ sound: 'g', stage: 1, stageKey: 'k1', pool: cardStagePool(library, 'g', 1) }],
  }).sounds[0].wordIds;
  assert.equal(stage1.length, 32);
  assert.equal(stage1.filter((id) => preferred.has(id)).length, preferred.size);
  assert.equal(new Set(stage1.slice(0, preferred.size)).size, preferred.size);
  assert.ok(stage1.slice(preferred.size).every((id) => !preferred.has(id)));

  const syllables = new Set(library.hospitalItems.filter((item) => item.hospitalSection === 'single').map((item) => item.id));
  const stage3 = buildCardMain({
    day: '2026-12-29', planId: 'plan-tier', quota: 32,
    targets: [{ sound: 'g', stage: 3, stageKey: 'k3', pool: cardStagePool(library, 'g', 3) }],
  }).sounds[0].wordIds;
  assert.equal(stage3.length, 32);
  assert.equal(stage3.filter((id) => syllables.has(id)).length, syllables.size);
  assert.ok(stage3.slice(0, syllables.size).every((id) => syllables.has(id)));
  assert.ok(stage3.slice(syllables.size).every((id) => !syllables.has(id)));
});

test('same day keeps the drawn words and groups of 16', () => {
  const pool = Array.from({ length: 40 }, (_, i) => ({ id: `w${i}`, text: `词${i}`, sound: 'g' }));
  const first = buildCardMain({
    day: '2026-12-29', planId: 'plan-1', quota: 32,
    targets: [{ sound: 'g', stage: 4, stageKey: 'k1', pool }],
  });
  const second = buildCardMain({
    day: '2026-12-29', planId: 'plan-1', quota: 32,
    targets: [{ sound: 'g', stage: 4, stageKey: 'k1', pool }],
    previous: first,
  });
  assert.equal(first.sounds[0].wordIds.length, 32);
  assert.deepEqual(second.sounds[0].wordIds, first.sounds[0].wordIds);
  assert.deepEqual(cardGroupMeta(32, 0), { groupSize: 16, groupCount: 2, groupIndex: 1 });
  assert.deepEqual(cardGroupMeta(32, 16), { groupSize: 16, groupCount: 2, groupIndex: 2 });
  assert.deepEqual(cardGroupMeta(24, 16), { groupSize: 16, groupCount: 2, groupIndex: 2 });
});