import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.dirname(fileURLToPath(import.meta.url));
const modelDir = process.env.ASR_MODEL_DIR || path.join(root, 'models', 'sensevoice');
let recognizer = null;
let queue = Promise.resolve();

export function localRecognitionAvailable() {
  return fs.existsSync(path.join(modelDir, 'model.int8.onnx')) && fs.existsSync(path.join(modelDir, 'tokens.txt'));
}

export function decodeWav(buffer) {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('评分音频格式不正确');
  }
  let format = null;
  let data = null;
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = Math.min(buffer.length, start + size);
    if (id === 'fmt ' && end - start >= 16) {
      format = {
        audio: buffer.readUInt16LE(start),
        channels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4),
        bits: buffer.readUInt16LE(start + 14),
      };
    } else if (id === 'data') {
      data = buffer.subarray(start, end);
    }
    offset = start + size + (size % 2);
  }
  if (!format || !data || format.audio !== 1 || format.channels !== 1 || format.bits !== 16 || format.sampleRate !== 16000) {
    throw new Error('评分需要 16 kHz 单声道音频');
  }
  const samples = new Float32Array(Math.floor(data.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = data.readInt16LE(i * 2) / 32768;
  return samples;
}

export function hasSpeech(samples) {
  let active = 0;
  for (let start = 0; start < samples.length; start += 320) {
    const end = Math.min(samples.length, start + 320);
    let sum = 0;
    for (let i = start; i < end; i++) sum += samples[i] * samples[i];
    if (Math.sqrt(sum / (end - start)) > 0.003) active++;
  }
  return active >= 5;
}

async function loadRecognizer() {
  if (!recognizer) {
    if (!localRecognitionAvailable()) throw new Error('本地语音识别模型尚未安装');
    const sherpa = require('sherpa-onnx-node');
    recognizer = await sherpa.OfflineRecognizer.createAsync({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        senseVoice: {
          model: path.join(modelDir, 'model.int8.onnx'),
          language: 'zh',
          useInverseTextNormalization: 0,
        },
        tokens: path.join(modelDir, 'tokens.txt'),
        numThreads: 2,
        provider: 'cpu',
        debug: 0,
      },
    });
    // Warm up inference so the child's first recording is scored quickly.
    try {
      const stream = recognizer.createStream();
      stream.acceptWaveform({ samples: new Float32Array(16000), sampleRate: 16000 });
      await recognizer.decodeAsync(stream);
    } catch (error) {
      console.error('语音识别预热失败：', error.message);
    }
  }
  return recognizer;
}

export function preloadRecognition() {
  if (!localRecognitionAvailable()) return Promise.resolve();
  const job = queue.then(loadRecognizer).then(() => {});
  queue = job.catch(() => {});
  return job;
}

export function recognizeLocal(samples) {
  const job = queue.then(async () => {
    await loadRecognizer();
    const padded = new Float32Array(samples.length + 8000);
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    const gain = peak > 0 && peak < 0.5 ? Math.min(4, 0.7 / peak) : 1;
    for (let i = 0; i < samples.length; i++) padded[i + 3200] = samples[i] * gain;
    const stream = recognizer.createStream();
    stream.acceptWaveform({ samples: padded, sampleRate: 16000 });
    const result = await recognizer.decodeAsync(stream);
    return String(result.text || '').trim();
  });
  queue = job.catch(() => {});
  return job;
}
