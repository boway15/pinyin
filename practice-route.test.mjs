import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  STAGES, mapLegacyStage, normalizeStageInfo, recommendStartStage, tonePracticeWords, practicePairs,
} from './practice-route.mjs';

const { pinyin } = createRequire(import.meta.url)('pinyin-pro');

test('legacy six stages map onto the production route', () => {
  assert.deepEqual(STAGES, ['先能发出', '减少提示', '音节', '词语', '短句', '日常保持']);
  assert.equal(mapLegacyStage(1).stage, 1);
  assert.equal(mapLegacyStage(2).stage, 1);
  assert.equal(mapLegacyStage(3).stage, 3);
  assert.equal(mapLegacyStage(4).stage, 4);
  assert.equal(mapLegacyStage(5).stage, 4);
  assert.equal(mapLegacyStage(5).contrast, true);
  assert.equal(mapLegacyStage(6).stage, 5);
  const kept = normalizeStageInfo({ stage: 4, route: 2, key: 'a' });
  assert.equal(kept.stage, 4);
  const migrated = normalizeStageInfo({ stage: 5, key: 'b' });
  assert.equal(migrated.stage, 4);
  assert.equal(migrated.route, 2);
  assert.equal(migrated.contrast, true);
});

test('start stage follows screening instead of always beginning with listening', () => {
  assert.equal(recommendStartStage({ status: 'needs_work' }), 1);
  assert.equal(recommendStartStage({ status: 'stimulable' }), 2);
  assert.equal(recommendStartStage({ status: 'stable' }), 4);
  assert.equal(recommendStartStage({ status: 'needs_work', listeningStatus: 'weak' }), 1);
});

test('tone practice stays on the requested tone and nasal finals have contrast pairs', () => {
  for (const tone of ['1', '2', '3', '4']) {
    const words = tonePracticeWords(tone);
    assert.ok(words.length >= 4);
    for (const word of words) {
      const numbered = pinyin(word.text, { toneType: 'num' });
      assert.match(numbered, new RegExp(`${tone}(?:\\s|$)`));
    }
  }
  const ang = practicePairs('final:ang');
  assert.ok(ang.length >= 2);
  assert.ok(ang.every((pair) => pair.contrast === 'an' || pair.contrast === 'ang'));
  assert.ok(practicePairs('tone:3').length >= 2);
});
