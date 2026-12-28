import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessRecording } from './assessment.mjs';

function wavFromSamples(samples) {
  const buffer = Buffer.alloc(44 + samples.length * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples.length * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(16000, 24);
  buffer.writeUInt32LE(32000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(sample < 0 ? sample * 32768 : sample * 32767, 44 + i * 2);
  }
  return buffer;
}

const word = {
  id: 'laohu',
  text: '老虎',
  pinyin: 'lǎo hǔ',
  sound: 'l',
  level: 'word',
  mark: '老',
  targetIndex: 0,
};

test('too-short practice audio is rejected before recognition', async () => {
  const samples = new Float32Array(1600);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i / 8) * 0.2;
  const result = await assessRecording(wavFromSamples(samples), word, { id: 'l', kind: 'initial' }, { tip: '' }, { provider: 'local' });
  assert.equal(result.noSpeech, true);
  assert.match(result.feedback, /太短|说完整/);
});

test('silent practice audio asks the child to move closer', async () => {
  const result = await assessRecording(wavFromSamples(new Float32Array(16000)), word, { id: 'l', kind: 'initial' }, { tip: '' }, { provider: 'local' });
  assert.equal(result.noSpeech, true);
  assert.match(result.feedback, /没有听到声音|靠近/);
});
