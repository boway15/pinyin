import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  spokenHan,
  isSingleHanDemo,
  carrierSentences,
  speechSegments,
  cutSegment,
  extendIsolatedEdges,
  expectedReading,
  judgeIsolatedCut,
  chooseIsolatedCut,
  segmentLooksIsolated,
} from './isolated-demo.mjs';

function toneBurst(sampleRate, startSec, durationSec, hz = 220) {
  const start = Math.round(startSec * sampleRate);
  const length = Math.round(durationSec * sampleRate);
  const samples = new Float32Array(start + length + Math.round(0.2 * sampleRate));
  for (let i = 0; i < length; i++) {
    samples[start + i] = Math.sin((2 * Math.PI * hz * i) / sampleRate) * 0.3;
  }
  return samples;
}

test('single-character demo text is detected after stripping punctuation', () => {
  assert.equal(spokenHan('脸。'), '脸');
  assert.equal(isSingleHanDemo('脸。'), true);
  assert.equal(isSingleHanDemo('俩'), true);
  assert.equal(isSingleHanDemo('洗脸'), false);
  assert.equal(isSingleHanDemo('请跟我读，脸。'), false);
  assert.equal(isSingleHanDemo('lian'), false);
});

test('carrier sentences keep the target character and fixed order', () => {
  assert.deepEqual(carrierSentences('脸'), [
    '请你跟我一起说，脸，再来说一遍。',
    '今天我们来学这个字，脸，大家听清楚了吗？',
    '请跟我读，脸。',
  ]);
});

test('quiet consonant onset stays inside the isolated cut', () => {
  const sampleRate = 16000;
  const samples = new Float32Array(sampleRate);
  const onsetStart = Math.round(0.28 * sampleRate);
  const onsetLength = Math.round(0.12 * sampleRate);
  const vowelStart = onsetStart + onsetLength;
  const vowelLength = Math.round(0.25 * sampleRate);
  for (let i = 0; i < onsetLength; i++) samples[onsetStart + i] = 0.009;
  for (let i = 0; i < vowelLength; i++) {
    samples[vowelStart + i] = Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 0.3;
  }
  const tight = speechSegments(samples, sampleRate);
  assert.equal(tight.length, 1);
  const kept = extendIsolatedEdges(samples, tight[0], sampleRate);
  assert.ok(kept.start <= onsetStart);
  assert.ok(kept.end >= vowelStart + vowelLength);
});

test('speech segments keep a short pad around each burst', () => {
  const sampleRate = 16000;
  const samples = new Float32Array(sampleRate * 2);
  const first = toneBurst(sampleRate, 0.3, 0.25);
  const second = toneBurst(sampleRate, 1.1, 0.22, 260);
  for (let i = 0; i < samples.length; i++) samples[i] = (first[i] || 0) + (second[i] || 0);
  const segments = speechSegments(samples, sampleRate);
  assert.equal(segments.length, 2);
  assert.ok(segments[0].start <= Math.round(0.3 * sampleRate));
  assert.ok(segments[0].end >= Math.round(0.55 * sampleRate));
  const cut = cutSegment(samples, segments[1]);
  assert.ok(cut.length > Math.round(0.22 * sampleRate));
  assert.ok(cut.length < Math.round(0.4 * sampleRate));
});

function flatToneSamples() {
  const samples = new Float32Array(16000 * 0.45);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.sin((2 * Math.PI * 220 * i) / 16000) * 0.3;
  return samples;
}

test('homophones pass when initials and finals match', () => {
  const expected = expectedReading('链', 'liàn');
  const result = judgeIsolatedCut({
    samples: flatToneSamples(),
    heard: '练',
    expected,
    detectToneFn: () => ({ status: 'good', detected: 4 }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.initialOk, true);
  assert.equal(result.finalOk, true);
});

test('wrong finals fail even if the tone detector is unsure', () => {
  const expected = expectedReading('乱', 'luàn');
  const result = judgeIsolatedCut({
    samples: flatToneSamples(),
    heard: '论',
    expected,
    detectToneFn: () => ({ status: 'unknown', detected: null }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.finalOk, false);
});

test('flat third tone fails even if the character is recognized', () => {
  const expected = expectedReading('俩', 'liǎ');
  const result = judgeIsolatedCut({
    samples: flatToneSamples(),
    heard: '俩',
    expected,
    detectToneFn: () => ({ status: 'unknown', detected: null }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.toneOk, false);
});

test('expectedReading fills in tone when the syllable hint has no tone mark', () => {
  const reading = expectedReading('俩', 'lia');
  assert.equal(reading.tone, 3);
  assert.equal(reading.final, 'ia');
});

test('chooseIsolatedCut prefers the first fully accepted clip', () => {
  const chosen = chooseIsolatedCut([
    { ok: false, initialOk: true, finalOk: true, heard: '连' },
    { ok: true, initialOk: true, finalOk: true, heard: '脸' },
  ]);
  assert.equal(chosen.heard, '脸');
});

test('multi-character recognition is not accepted as an isolated clip', () => {
  const expected = expectedReading('说', 'shuō');
  const result = judgeIsolatedCut({
    samples: flatToneSamples(),
    heard: '说脸',
    expected,
    detectToneFn: () => ({ status: 'good', detected: 1 }),
  });
  assert.equal(spokenHan(result.heard).length === 1, false);
  assert.equal(result.ok, false);
  assert.equal(result.initialOk, false);
  assert.equal(result.finalOk, false);
});

test('chooseIsolatedCut ignores multi-character recognition', () => {
  const chosen = chooseIsolatedCut([
    { ok: false, initialOk: true, finalOk: true, heard: '说脸' },
    { ok: false, initialOk: false, finalOk: false, heard: '请你跟我一起说脸再来说一遍' },
  ]);
  assert.equal(chosen, null);
});

test('chooseIsolatedCut keeps a one-character near miss and rejects a carrier sentence', () => {
  const chosen = chooseIsolatedCut([
    { ok: false, initialOk: false, finalOk: false, heard: '请跟我读脸' },
    { ok: false, initialOk: true, finalOk: true, heard: '连' },
  ]);
  assert.equal(chosen.heard, '连');
});

test('chooseIsolatedCut prefers an isolated-slot clip over an earlier carrier occurrence', () => {
  const chosen = chooseIsolatedCut([
    { ok: true, initialOk: true, finalOk: true, heard: '来', isolated: false },
    { ok: true, initialOk: true, finalOk: true, heard: '来', isolated: true },
  ]);
  assert.equal(chosen.isolated, true);
});

test('chooseIsolatedCut drops other occurrences of the same character', () => {
  const chosen = chooseIsolatedCut([
    { ok: true, initialOk: true, finalOk: true, heard: '字', isolated: false },
    { ok: false, initialOk: true, finalOk: true, heard: '字', isolated: true },
  ]);
  assert.equal(chosen.isolated, true);
  assert.equal(chosen.ok, false);
});

test('chooseIsolatedCut drops over-long clips', () => {
  const longClip = new Float32Array(16000 * 2);
  const shortClip = new Float32Array(16000 * 0.6);
  const chosen = chooseIsolatedCut([
    { ok: true, initialOk: true, finalOk: true, heard: '脸', clip: longClip },
    { ok: true, initialOk: true, finalOk: true, heard: '脸', clip: shortClip, isolated: true },
  ]);
  assert.equal(chosen.clip, shortClip);
});

test('segmentLooksIsolated prefers the comma-bounded target slot', () => {
  const sentence = '请你跟我一起说，来，再来说一遍。';
  const sampleRate = 16000;
  const samplesLength = sampleRate * 4;
  const isolated = {
    start: Math.round(1.9 * sampleRate),
    end: Math.round(2.3 * sampleRate),
  };
  const carrierOccurrence = {
    start: Math.round(3.0 * sampleRate),
    end: Math.round(3.35 * sampleRate),
  };
  assert.equal(segmentLooksIsolated(isolated, samplesLength, sentence, '来', sampleRate), true);
  assert.equal(segmentLooksIsolated(carrierOccurrence, samplesLength, sentence, '来', sampleRate), false);
});

test('segmentLooksIsolated keeps only the comma slot in a 7s sentence 2', () => {
  const sentence = '今天我们来学这个字，字，大家听清楚了吗？';
  const sampleRate = 16000;
  const samplesLength = Math.round(7.06 * sampleRate);
  const earlier = {
    start: Math.round(2.53 * sampleRate),
    end: Math.round(2.87 * sampleRate),
  };
  const isolated = {
    start: Math.round(3.41 * sampleRate),
    end: Math.round(3.81 * sampleRate),
  };
  const later = {
    start: Math.round(4.31 * sampleRate),
    end: Math.round(4.56 * sampleRate),
  };
  assert.equal(segmentLooksIsolated(isolated, samplesLength, sentence, '字', sampleRate), true);
  assert.equal(segmentLooksIsolated(earlier, samplesLength, sentence, '字', sampleRate), false);
  assert.equal(segmentLooksIsolated(later, samplesLength, sentence, '字', sampleRate), false);
});


const root = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(root, 'server.mjs'), 'utf8');

test('server generates single-character demos through carrier cutting', () => {
  assert.match(serverSource, /from '\.\/isolated-demo\.mjs'/);
  assert.match(serverSource, /isSingleHanDemo/);
  assert.match(serverSource, /carrier5/);
  assert.match(serverSource, /fallback5/);
  assert.match(serverSource, /needsUpgrade\(row, word/);
});

test('server rebuilds stale single-character carrier4 and fallback4 clips', () => {
  assert.match(serverSource, /row\.source === 'carrier4'/);
  assert.match(serverSource, /row\.source === 'fallback4'/);
  assert.match(serverSource, /source: 'parent'/);
  assert.match(serverSource, /if \(!row \|\| row\.source === 'parent'\) return false;/);
  assert.match(serverSource, /carrier5/);
  assert.match(serverSource, /near4/);
  assert.match(serverSource, /fallbackNear4/);
});

test('server keeps unaccepted isolated cuts retryable and skips over-long clips', () => {
  assert.match(serverSource, /near4/);
  assert.match(serverSource, /fallbackNear4/);
  assert.match(serverSource, /isolatedClipTooLong/);
  assert.match(serverSource, /segmentLooksIsolated/);
  assert.match(serverSource, /accepted: false/);
  assert.match(serverSource, /source === 'near4'/);
  assert.match(serverSource, /source === 'parent'/);
});

test('server accepts a finished isolated cut only from the comma-bounded slot', () => {
  assert.match(serverSource, /chosen\.ok && chosen\.isolated/);
});

test('server keeps a quiet onset and uses a checked direct clip when the cut fails', () => {
  assert.match(serverSource, /extendIsolatedEdges/);
  assert.match(serverSource, /direct5/);
  assert.match(serverSource, /judgeIsolatedCut/);
  assert.match(serverSource, /result\.accepted === false/);
});

test('server keeps an existing single-character clip when upgrade falls back to direct synthesis', () => {
  assert.match(serverSource, /isSingleHanDemo\(text\) && result\.version !== '5'/);
});

test('demo playback recovery shares one promise and stops after the card changes', () => {
  const appSource = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
  assert.match(appSource, /let recoverPromise = null;/);
  assert.match(appSource, /if \(recoverPromise\) return recoverPromise;/);
  assert.match(appSource, /await refreshDemoAfterPlaybackFailure\(demoRecoverId\);[\s\S]*?if \(token !== audioToken\) return false;/);
  assert.match(appSource, /if \(token !== audioToken\) return false;[\s\S]*?await player\.play\(\);/);
  assert.match(appSource, /if \(await recoverDemoPlayback\(\)\) return;[\s\S]*?if \(token !== audioToken\) return;[\s\S]*?stopAudio\(\);/);
});
