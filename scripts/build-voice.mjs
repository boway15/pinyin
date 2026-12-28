// Builds the mini program's demo audio and word data with Kokoro speaker 57.
// Usage: node scripts/build-voice.mjs [--data-only]
// Needs models/kokoro-multi-lang-v1_1, models/sensevoice and the running app container (ffmpeg).
//
// Kokoro adds stray syllables around very short text, so each word is spoken inside a full
// sentence, cut out at the pauses, and kept only if recognition agrees with the target.
// Finished words are skipped on the next run; delete a word's mp3 to regenerate it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { pinyin } from 'pinyin-pro';
import { GROUPS, MINI_WORDS, PINYIN_FIXES } from './mini-words.mjs';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ttsDir = path.join(root, 'models', 'kokoro-multi-lang-v1_1');
const asrDir = path.join(root, 'models', 'sensevoice');
const appDir = path.join(root, 'miniprogram');
const audioDir = path.join(appDir, 'audio');
const reportFile = path.join(root, 'voice-samples', 'library.json');
const pageFile = path.join(root, 'voice-samples', 'library.html');

const SPEAKER = 57;
const SPEEDS = [0.8, 0.7, 0.9];
// The text after the word starts with a consonant that has a silent closure.
const CARRIERS = [
  (w) => `请你跟我一起说，${w}，再来说一遍。`,
  (w) => `请你跟我一起说，${w}，大家再说一遍。`,
  (w) => `请你跟我一起说。${w}。再来说一遍。`,
  (w) => `小朋友，请听，${w}，大家一起说。`,
  (w) => `今天我们来学这个字，${w}，大家听清楚了吗？`,
  (w) => `图片上画的是什么？${w}。大家都答对了。`,
  (w) => `请跟我读，${w}，${w}，读得真好听。`,
  (w) => `我最喜欢的是，${w}！大家喜欢吗？`,
  (w) => `图片上画的是什么？${w}。大家都答对了。`,
  (w) => `请跟我读，${w}，${w}，读得真好听。`,
  (w) => `我最喜欢的是，${w}！大家喜欢吗？`,
];

const INITIAL = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])/;
const syllables = (text, toneType) => pinyin(text, { toneType, type: 'array' });
function displayPinyin(word) {
  if (PINYIN_FIXES[word]) return PINYIN_FIXES[word].split(' ');
  const py = syllables(word, 'symbol');
  if (py.length > 1 && word.endsWith('子')) py[py.length - 1] = 'zi';
  return py;
}
const audioName = (word) => `${syllables(word, 'num').join('').replace(/ü/g, 'v')}.mp3`;

const entries = Object.entries(MINI_WORDS).flatMap(([sound, list]) => list.map((line) => {
  const [text, emoji] = line.split(' ');
  const target = syllables(text, 'none').findIndex((s) => s.match(INITIAL)?.[1] === sound);
  if (target < 0) throw new Error(`${text} 里没有声母 ${sound}`);
  return { sound, text, emoji, target, py: displayPinyin(text), file: audioName(text) };
}));
const words = [...new Map(entries.map((e) => [e.text, e])).values()];
const names = new Map();
for (const w of words) {
  if (names.has(w.file)) throw new Error(`音频文件重名：${w.text} / ${names.get(w.file)}`);
  names.set(w.file, w.text);
}

const report = fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(reportFile, 'utf8')) : {};
const hasAudio = (w) => Boolean(report[w.text]?.soundOk) && fs.existsSync(path.join(audioDir, w.file));

function loadEngines() {
  const sherpa = require('sherpa-onnx-node');
  const numThreads = Math.min(8, os.availableParallelism());
  const tts = new sherpa.OfflineTts({
    model: {
      kokoro: {
        model: path.join(ttsDir, 'model.onnx'),
        voices: path.join(ttsDir, 'voices.bin'),
        tokens: path.join(ttsDir, 'tokens.txt'),
        dataDir: path.join(ttsDir, 'espeak-ng-data'),
        lexicon: ['lexicon-us-en.txt', 'lexicon-zh.txt'].map((f) => path.join(ttsDir, f)).join(','),
      },
      numThreads,
      provider: 'cpu',
      debug: false,
    },
    // Keep the whole carrier in one pass; splitting it brings the stray syllables back.
    maxNumSentences: 20,
  });
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      senseVoice: { model: path.join(asrDir, 'model.int8.onnx'), language: 'zh', useInverseTextNormalization: 0 },
      tokens: path.join(asrDir, 'tokens.txt'),
      numThreads: 4,
      provider: 'cpu',
      debug: 0,
    },
  });
  return { sherpa, tts, recognizer };
}

function recognize(recognizer, { samples, sampleRate }) {
  const pad = Math.round(sampleRate * 0.3);
  const padded = new Float32Array(samples.length + pad * 2);
  padded.set(samples, pad);
  const stream = recognizer.createStream();
  stream.acceptWaveform({ samples: padded, sampleRate });
  recognizer.decode(stream);
  return String(recognizer.getResult(stream).text || '').replace(/[^\p{Script=Han}]/gu, '');
}

function segments(samples, sampleRate) {
  const size = Math.round(sampleRate / 100);
  const rms = [];
  for (let i = 0; i < samples.length; i += size) {
    const end = Math.min(samples.length, i + size);
    let sum = 0;
    for (let j = i; j < end; j++) sum += samples[j] ** 2;
    rms.push(Math.sqrt(sum / (end - i)));
  }
  const threshold = rms.reduce((a, b) => Math.max(a, b), 0) * 0.03;
  const found = [];
  let start = -1;
  let last = -1;
  rms.forEach((value, i) => {
    if (value <= threshold) return;
    if (start < 0) start = i;
    else if (i - last > 4) { found.push([start, last]); start = i; }
    last = i;
  });
  if (start >= 0) found.push([start, last]);
  return { found, size };
}

function cut(samples, from, to, sampleRate) {
  const out = samples.slice(Math.max(0, from), Math.min(samples.length, to));
  const fade = Math.round(sampleRate * 0.008);
  const peak = out.reduce((max, v) => Math.max(max, Math.abs(v)), 0) || 1;
  const pad = Math.round(sampleRate * 0.12);
  const padded = new Float32Array(out.length + pad * 2);
  out.forEach((v, i) => {
    padded[i + pad] = v * (0.8 / peak) * Math.min(1, i / fade, (out.length - 1 - i) / fade);
  });
  return { samples: padded, sampleRate };
}

function speakWord({ sherpa, tts, recognizer }, word) {
  const plain = syllables(word, 'none').join(' ');
  const toned = syllables(word, 'num').join(' ');
  let fallback = null;
  for (const speed of SPEEDS) {
    for (const [c, carrier] of CARRIERS.entries()) {
      const { samples, sampleRate } = tts.generate({
        text: carrier(word),
        generationConfig: new sherpa.GenerationConfig({ sid: SPEAKER, speed, silenceScale: 1 }),
      });
      const { found, size } = segments(samples, sampleRate);
      for (let i = 1; i < found.length; i++) {
        for (let j = i; j < Math.min(found.length, i + 4); j++) {
          const seconds = (found[j][1] - found[i][0]) / 100;
          if (seconds < 0.2 || seconds > 1.6) continue;
          const audio = cut(samples, (found[i][0] - 2) * size, (found[j][1] + 3) * size, sampleRate);
          const heard = recognize(recognizer, audio);
          if (syllables(heard, 'none').join(' ') !== plain) continue;
          const toneOk = syllables(heard, 'num').join(' ') === toned;
          const item = { audio, info: { soundOk: true, toneOk, heard, seconds, speed, carrier: c } };
          if (toneOk) return item;
          fallback ||= item;
        }
      }
    }
  }
  return fallback || { audio: null, info: { soundOk: false, toneOk: false, heard: '', seconds: 0 } };
}

function writeMp3({ samples, sampleRate }, file) {
  const pcm = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const result = spawnSync('docker', ['compose', 'exec', '-T', 'app', 'ffmpeg', '-hide_banner', '-loglevel', 'error',
    '-f', 's16le', '-ar', String(sampleRate), '-ac', '1', '-i', 'pipe:0',
    '-codec:a', 'libmp3lame', '-b:a', '48k', '-f', 'mp3', 'pipe:1'],
  { cwd: root, input: pcm, maxBuffer: 1 << 24 });
  if (result.status !== 0 || !result.stdout?.length) {
    throw new Error(`MP3 转换失败：${result.stderr || result.error}`);
  }
  fs.writeFileSync(file, result.stdout);
}

function writeData() {
  const guides = JSON.parse(fs.readFileSync(path.join(root, 'content', 'guides.json'), 'utf8'));
  const sounds = {};
  for (const [id] of Object.entries(MINI_WORDS)) {
    const { tip, steps, parent } = guides[id];
    sounds[id] = {
      id, tip, steps, parent,
      words: entries.filter((e) => e.sound === id).map((e) => ({
        text: e.text, pinyin: e.py.join(' '), emoji: e.emoji, target: e.target,
        audio: hasAudio(e) ? `/audio/${e.file}` : '',
      })),
    };
  }
  fs.mkdirSync(path.join(appDir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'data', 'words.js'),
    `// Generated by scripts/build-voice.mjs. Edit scripts/mini-words.mjs instead.\nmodule.exports = ${
      JSON.stringify({ groups: GROUPS, sounds }, null, 2)};\n`);
}

function writePage() {
  const row = (w) => {
    const r = report[w.text];
    const note = !hasAudio(w) ? '没有合格音频' : r.toneOk ? '' : `声调待确认，机器听成：${r.heard}`;
    return `<tr><td>${w.text}</td><td>${w.py.join(' ')}</td><td>${
      hasAudio(w) ? `<audio controls preload="none" src="../miniprogram/audio/${w.file}"></audio>` : ''
    }</td><td class="note">${note}</td></tr>`;
  };
  fs.writeFileSync(pageFile, `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>首版词库试听</title>
<style>
body{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px}
table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #ddd;padding:6px}
td:first-child{font-size:22px}audio{width:240px;height:34px;display:block}.note{color:#a33}
</style>
<h1>首版词库试听</h1>
<p>示范音由 AI 合成（Kokoro，声音 57）。红字只是机器核对的提醒，以人耳判断为准。</p>
${Object.keys(MINI_WORDS).map((id) => `<h2>${id}</h2><table>${words.filter((w) => w.sound === id).map(row).join('')}</table>`).join('\n')}
</html>
`);
}

fs.mkdirSync(audioDir, { recursive: true });
fs.mkdirSync(path.dirname(reportFile), { recursive: true });
writeData();
if (!process.argv.includes('--data-only')) {
  const pending = words.filter((w) => !hasAudio(w));
  console.log(`${words.length} words, ${pending.length} to generate`);
  const engines = pending.length ? loadEngines() : null;
  for (const [i, w] of pending.entries()) {
    const { audio, info } = speakWord(engines, w.text);
    if (audio) writeMp3(audio, path.join(audioDir, w.file));
    report[w.text] = info;
    fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
    console.log(`${i + 1}/${pending.length} ${w.text} ${info.soundOk ? (info.toneOk ? 'ok' : `tone? ${info.heard}`) : 'MISSED'} ${info.seconds}s`);
  }
  writeData();
}
writePage();
const missed = words.filter((w) => !hasAudio(w)).map((w) => w.text);
const tone = words.filter((w) => hasAudio(w) && !report[w.text].toneOk).map((w) => w.text);
console.log(`done: ${words.length - missed.length}/${words.length}; missed: ${missed.join(' ') || 'none'}; check tone: ${tone.join(' ') || 'none'}`);
