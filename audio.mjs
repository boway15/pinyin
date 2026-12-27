import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const MAX_AUDIO_SECONDS = 30;
const RATE = 16000;
const MAX_SAMPLES = RATE * MAX_AUDIO_SECONDS;
const TOLERANCE_SAMPLES = RATE / 20;
const MAX_INPUT_BYTES = 32 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 15000;

function audioError(message, code = 'INVALID_AUDIO') {
  const error = new Error(message);
  error.code = code;
  return error;
}

const tooLong = () => audioError(`录音太长了，请录制不超过 ${MAX_AUDIO_SECONDS} 秒的声音。`, 'AUDIO_TOO_LONG');

function asBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (ArrayBuffer.isView(input)) return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (input instanceof ArrayBuffer) return Buffer.from(input);
  throw audioError('没有收到有效的录音，请重新录制。');
}

function createLimiter(maxConcurrent, maxQueued, waitMs) {
  let active = 0;
  const queue = [];
  function release() {
    const next = queue.shift();
    if (next) {
      clearTimeout(next.timer);
      next.resolve();
    } else active--;
  }
  return async function run(fn) {
    if (active < maxConcurrent) active++;
    else {
      if (queue.length >= maxQueued) throw audioError('当前录音处理较多，请稍后再试。', 'AUDIO_BUSY');
      await new Promise((resolve, reject) => {
        const entry = { resolve };
        entry.timer = setTimeout(() => {
          const i = queue.indexOf(entry);
          if (i >= 0) queue.splice(i, 1);
          reject(audioError('录音处理等待超时，请稍后再试。', 'AUDIO_TIMEOUT'));
        }, waitMs);
        queue.push(entry);
      });
    }
    try {
      return await fn();
    } finally {
      release();
    }
  };
}

const limitAudio = createLimiter(2, 20, 15000);

function runProcess(bin, args, { timeout = FFMPEG_TIMEOUT_MS, maxOutput = 4 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    let settled = false;
    let size = 0;
    const chunks = [];
    let timer;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    try {
      child = spawn(bin, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      reject(audioError('无法启动音频转换，请稍后再试。', 'AUDIO_CONVERSION_FAILED'));
      return;
    }
    let pendingError = null;
    const stop = (error) => {
      if (pendingError) return;
      pendingError = error;
      try { child.kill('SIGKILL'); } catch { /* Already exited. */ }
    };
    timer = setTimeout(() => stop(audioError('音频转换超时，请重新录制一段较短的声音。', 'AUDIO_TIMEOUT')), timeout);
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxOutput) {
        stop(audioError('音频转换结果过大，请录制较短的声音。', 'AUDIO_TOO_LONG'));
        return;
      }
      chunks.push(chunk);
    });
    // Drain stderr without retaining or exposing local paths.
    child.stderr.resume();
    child.on('error', () => finish(audioError('无法启动音频转换，请稍后再试。', 'AUDIO_CONVERSION_FAILED')));
    child.on('close', (code) => {
      if (pendingError) finish(pendingError);
      else if (code === 0) finish(null, Buffer.concat(chunks, size));
      else finish(audioError('无法读取这段录音，录音可能已损坏，请重新录制。', 'AUDIO_CONVERSION_FAILED'));
    });
  });
}

let ffmpegCache = null;
function detectFfmpeg() {
  const configured = String(process.env.FFMPEG_PATH || '').trim();
  const bin = configured || 'ffmpeg';
  if (!ffmpegCache || ffmpegCache.bin !== bin) {
    const promise = runProcess(bin, ['-hide_banner', '-version'], { timeout: 5000, maxOutput: 256 * 1024 })
      .then(() => true, () => false);
    ffmpegCache = { bin, promise };
  }
  return ffmpegCache;
}

export async function ffmpegAvailable() {
  return detectFfmpeg().promise;
}

export function encodeWav(samples) {
  if (!(samples instanceof Float32Array)) throw audioError('音频数据格式不正确。');
  const dataSize = samples.length * 2;
  const out = Buffer.alloc(44 + dataSize);
  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(36 + dataSize, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    const raw = samples[i];
    const v = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
    out.writeInt16LE(v < 0 ? Math.round(v * 32768) : Math.round(v * 32767), 44 + i * 2);
  }
  return out;
}

function isWav(buf) {
  return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';
}

function parseWav(buf) {
  if (!isWav(buf) || buf.length < 20) throw audioError('录音文件已损坏，请重新录制。');
  let format = null;
  let data = null;
  const riffSize = buf.readUInt32LE(4);
  const limit = riffSize !== 0xffffffff && riffSize >= 4 ? Math.min(buf.length, riffSize + 8) : buf.length;
  for (let offset = 12; offset + 8 <= limit;) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'fmt ') {
      if (size < 16 || start + size > limit) throw audioError('录音文件已损坏，请重新录制。');
      let audio = buf.readUInt16LE(start);
      const extensible = audio === 0xfffe;
      if (extensible) {
        if (size < 40) throw audioError('录音文件已损坏，请重新录制。');
        const guidTail = Buffer.from('00001000800000aa00389b71', 'hex');
        if (buf.readUInt16LE(start + 26) === 0 && buf.subarray(start + 28, start + 40).equals(guidTail)) {
          audio = buf.readUInt16LE(start + 24);
        }
      }
      format = {
        audio,
        extensible,
        channels: buf.readUInt16LE(start + 2),
        sampleRate: buf.readUInt32LE(start + 4),
        blockAlign: buf.readUInt16LE(start + 12),
        bits: buf.readUInt16LE(start + 14),
      };
    } else if (id === 'data') {
      if (size === 0xffffffff) {
        data = buf.subarray(start, buf.length);
      } else {
        if (start + size > limit) throw audioError('录音文件不完整，请重新录制。');
        data = buf.subarray(start, start + size);
      }
      if (format) break;
    }
    offset = start + size + (size % 2);
  }
  if (!format || !data) throw audioError('录音文件不完整，请重新录制。');
  if (!format.channels || format.channels > 32 || format.sampleRate < 3000 || format.sampleRate > 384000) {
    throw audioError('录音的采样率或声道不受支持，请重新录制。');
  }
  return { ...format, data };
}

function isPcm(w) {
  const supported = (w.audio === 1 && [8, 16, 24, 32].includes(w.bits))
    || (w.audio === 3 && [32, 64].includes(w.bits));
  return supported && w.blockAlign === w.channels * (w.bits / 8);
}

function canonical(w) {
  return w.audio === 1 && !w.extensible && w.channels === 1 && w.sampleRate === RATE
    && w.bits === 16 && w.blockAlign === 2 && w.data.length % 2 === 0;
}

function checkWavDuration(w) {
  if (!w.blockAlign) return;
  const seconds = Math.floor(w.data.length / w.blockAlign) / w.sampleRate;
  if (isPcm(w) && seconds > MAX_AUDIO_SECONDS + 0.05) throw tooLong();
}

function pcmSamples(w) {
  if (w.data.length % 2) throw audioError('录音文件不完整，请重新录制。');
  const samples = new Float32Array(w.data.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = w.data.readInt16LE(i * 2) / 32768;
  return samples;
}

const yieldLoop = () => new Promise((resolve) => setImmediate(resolve));

async function convertPcm(w) {
  if (!isPcm(w)) throw audioError('暂不支持这种 WAV 录音格式，请重新录制。', 'UNSUPPORTED_AUDIO');
  checkWavDuration(w);
  if (w.data.length % w.blockAlign) throw audioError('录音文件不完整，请重新录制。');
  const frames = w.data.length / w.blockAlign;
  if (!frames) throw audioError('没有录到声音，请重新录制。');
  const mono = new Float32Array(frames);
  const bytes = w.bits / 8;
  const d = w.data;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < w.channels; c++) {
      const p = i * w.blockAlign + c * bytes;
      let v;
      if (w.audio === 3) v = w.bits === 32 ? d.readFloatLE(p) : d.readDoubleLE(p);
      else if (w.bits === 8) v = (d[p] - 128) / 128;
      else if (w.bits === 16) v = d.readInt16LE(p) / 32768;
      else if (w.bits === 24) v = d.readIntLE(p, 3) / 8388608;
      else v = d.readInt32LE(p) / 2147483648;
      sum += Number.isFinite(v) ? v : 0;
    }
    mono[i] = sum / w.channels;
    if (i && i % 262144 === 0) await yieldLoop();
  }
  if (w.sampleRate === RATE) return encodeWav(mono);

  // Windowed-sinc resampling with a low-pass filter to reduce aliasing.
  const ratio = w.sampleRate / RATE;
  const length = Math.round(frames / ratio);
  const out = new Float32Array(length);
  const cutoff = Math.min(1, RATE / w.sampleRate) * 0.94;
  const lobes = 6;
  const radius = lobes / cutoff;
  const resolution = 256;
  const kernel = new Float32Array(lobes * resolution + 2);
  for (let i = 0; i <= lobes * resolution; i++) {
    const x = i / resolution;
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    kernel[i] = x >= lobes ? 0 : sinc * (0.5 + 0.5 * Math.cos(Math.PI * x / lobes));
  }
  for (let i = 0; i < length; i++) {
    const center = i * ratio;
    const from = Math.max(0, Math.ceil(center - radius));
    const to = Math.min(frames - 1, Math.floor(center + radius));
    let sum = 0;
    let weights = 0;
    for (let j = from; j <= to; j++) {
      const pos = Math.abs(j - center) * cutoff * resolution;
      const k = Math.floor(pos);
      if (k >= lobes * resolution) continue;
      const weight = kernel[k] + (kernel[k + 1] - kernel[k]) * (pos - k);
      sum += mono[j] * weight;
      weights += weight;
    }
    out[i] = Math.abs(weights) > 1e-8 ? sum / weights : 0;
    if (i && i % 32000 === 0) await yieldLoop();
  }
  return encodeWav(out);
}

function detectFormat(buf) {
  if (isWav(buf)) return 'wav';
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return 'matroska';
  if (buf.length >= 4 && buf.toString('ascii', 0, 4) === 'OggS') return 'ogg';
  if (buf.length >= 12 && ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(buf.toString('ascii', 4, 8))) return 'mov';
  if (buf.length >= 4 && buf.toString('ascii', 0, 4) === 'fLaC') return 'flac';
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0) return 'aac';
  if (buf.length >= 3 && buf.toString('ascii', 0, 3) === 'ID3') return 'mp3';
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x06) !== 0) return 'mp3';
  return null;
}

const CODECS = [
  'opus', 'libopus', 'vorbis', 'libvorbis', 'aac', 'aac_fixed', 'aac_latm',
  'mp3', 'mp3float', 'flac', 'alac',
  'pcm_u8', 'pcm_s8', 'pcm_s16le', 'pcm_s16be', 'pcm_s24le', 'pcm_s24be',
  'pcm_s32le', 'pcm_s32be', 'pcm_f32le', 'pcm_f32be', 'pcm_f64le',
  'pcm_alaw', 'pcm_mulaw', 'adpcm_ima_wav', 'adpcm_ms',
].join(',');

async function withInput(buf, format, fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'speech-audio-'));
  try {
    const input = path.join(dir, 'input.bin');
    await fs.writeFile(input, buf, { mode: 0o600 });
    const args = [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
      '-protocol_whitelist', 'file',
      '-format_whitelist', format,
      '-codec_whitelist', CODECS,
      '-probesize', '5000000',
      '-analyzeduration', '5000000',
      '-threads', '1',
    ];
    if (format === 'mov') args.push('-enable_drefs', '0', '-use_absolute_path', '0');
    args.push('-f', format, '-i', `file:${input}`, '-map', '0:a:0', '-vn', '-sn', '-dn',
      '-map_metadata', '-1', '-threads', '1', '-t', String(MAX_AUDIO_SECONDS + 0.5),
      '-ac', '1');
    return await fn(args, dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function validateInput(input) {
  const buf = asBuffer(input);
  if (!buf.length) throw audioError('没有录到声音，请重新录制。');
  if (buf.length > MAX_INPUT_BYTES) throw audioError('录音文件太大，请录制较短的声音。', 'AUDIO_TOO_LARGE');
  return buf;
}

async function decodeWithFfmpeg(buf, format, bin) {
  return withInput(buf, format, async (args) => {
    const pcm = await runProcess(bin, [
      ...args, '-ar', String(RATE), '-c:a', 'pcm_s16le',
      '-f', 's16le', 'pipe:1',
    ], { maxOutput: (MAX_SAMPLES + RATE) * 2 });
    if (!pcm.length || pcm.length % 2) throw audioError('没有录到有效的声音，请重新录制。');
    if (pcm.length / 2 > MAX_SAMPLES + TOLERANCE_SAMPLES) throw tooLong();
    return encodeWav(pcmSamples({ data: pcm }));
  });
}

export async function toWav(buffer) {
  const buf = validateInput(buffer);
  let wav = null;
  if (isWav(buf)) {
    wav = parseWav(buf);
    checkWavDuration(wav);
    if (canonical(wav)) {
      if (!wav.data.length) throw audioError('没有录到声音，请重新录制。');
      return buf;
    }
  }
  const format = detectFormat(buf);
  if (!format) throw audioError('无法识别录音格式，请重新录制。', 'UNSUPPORTED_AUDIO');
  const detected = detectFfmpeg();
  const available = await detected.promise;
  if (!available) {
    if (wav && isPcm(wav)) return limitAudio(() => convertPcm(wav));
    throw audioError('服务器暂时无法转换这种录音格式，请使用 WAV 格式重新录制，或联系管理员。', 'UNSUPPORTED_AUDIO');
  }
  return limitAudio(async () => {
    try {
      return await decodeWithFfmpeg(buf, format, detected.bin);
    } catch (error) {
      if (wav && isPcm(wav) && error.code === 'AUDIO_CONVERSION_FAILED') return convertPcm(wav);
      if (error.code && /^AUDIO_|^INVALID_AUDIO$/.test(error.code)) throw error;
      throw audioError('音频转换失败，请重新录制。', 'AUDIO_CONVERSION_FAILED');
    }
  });
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)))];
}

const round = (v, digits = 5) => Number(v.toFixed(digits));

function periodicity(samples, start, end, mean) {
  // Normalized autocorrelation over typical child and adult pitch periods.
  let energy = 0;
  const n = end - start;
  for (let i = start; i < end; i++) energy += (samples[i] - mean) ** 2;
  if (energy <= 1e-12) return 0;
  let best = 0;
  for (let lag = 24; lag <= 200; lag += 2) {
    let cross = 0, a = 0, b = 0;
    for (let i = start; i + lag < end; i += 2) {
      const x = samples[i] - mean;
      const y = samples[i + lag] - mean;
      cross += x * y;
      a += x * x;
      b += y * y;
    }
    if (a > 0 && b > 0) best = Math.max(best, cross / Math.sqrt(a * b));
  }
  return n ? best : 0;
}

export function checkAudio(wav) {
  const buf = asBuffer(wav);
  const w = parseWav(buf);
  if (!canonical(w)) throw audioError('音频质检需要 16 kHz 单声道 PCM 录音。');
  checkWavDuration(w);
  const samples = pcmSamples(w);
  const durationMs = Math.round(samples.length / RATE * 1000);
  let sum = 0, squares = 0, peak = 0, clipped = 0;
  for (const v of samples) {
    sum += v;
    squares += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    if (a >= 0.995) clipped++;
  }
  const rms = samples.length ? Math.sqrt(squares / samples.length) : 0;
  const mean = samples.length ? sum / samples.length : 0;
  const clipRatio = samples.length ? clipped / samples.length : 0;

  const frames = [];
  const frameSize = 320;
  for (let start = 0; start < samples.length; start += frameSize) {
    const end = Math.min(samples.length, start + frameSize);
    if (end - start < 80 && frames.length) break;
    let energy = 0, crossings = 0, localSum = 0;
    for (let i = start; i < end; i++) localSum += samples[i];
    const localMean = localSum / (end - start);
    for (let i = start; i < end; i++) {
      energy += (samples[i] - localMean) ** 2;
      if (i > start && ((samples[i] - localMean >= 0) !== (samples[i - 1] - localMean >= 0))) crossings++;
    }
    frames.push({
      start, end, mean: localMean,
      rms: Math.sqrt(energy / (end - start)),
      zcr: crossings / Math.max(1, end - start - 1),
    });
  }
  const sorted = frames.map((f) => f.rms).sort((a, b) => a - b);
  const noise = percentile(sorted, 0.15);
  const speech = percentile(sorted, 0.90);
  const loudest = percentile(sorted, 0.98);
  const level = Math.max(speech, loudest * 0.7);
  let snr = 0;
  if (level > 0.00001) {
    snr = 20 * Math.log10(level / Math.max(noise, 0.00001));
    snr = Math.max(0, Math.min(80, snr));
  }
  const result = (reason, message) => ({
    ok: reason === null,
    reason,
    message,
    rms: round(rms, 6),
    peak: round(peak, 6),
    clipRatio: round(clipRatio, 6),
    durationMs,
    snr: round(snr, 2),
  });

  if (durationMs < 200) return result('too_short', '录音时间太短了，请把这个词说完整。');
  const acRms = Math.sqrt(Math.max(0, rms - mean * mean));
  if (level < 0.00015 || acRms < 0.00008) return result('silence', '没有听到声音，请靠近设备再说一次。');

  // Accept quiet children's speech; only reject when even the strongest frames are inaudible.
  const audible = frames.filter((f) => f.rms >= 0.00065).length;
  if (level < 0.0008 || audible < 3) {
    return result('too_quiet', '声音有点小，请靠近设备，稍微大声一点。');
  }
  if (clipRatio >= 0.02) {
    return result('clipping', '声音有些破音，请离设备远一点再说一次。');
  }

  // A sustained vowel can also have little energy variation, so inspect periodicity
  // before treating a low estimated SNR as noise.
  if (noise >= 0.004 && snr < 6) {
    const candidates = frames.filter((f) => f.rms >= Math.max(0.0008, level * 0.35));
    const count = Math.min(16, candidates.length);
    let voiced = 0, noisy = 0;
    for (let i = 0; i < count; i++) {
      const f = candidates[Math.floor(i * candidates.length / count)];
      // Use a longer window for reliable pitch estimation.
      const start = Math.max(0, Math.min(f.start, samples.length - 640));
      const end = Math.min(samples.length, start + 640);
      let local = 0;
      for (let j = start; j < end; j++) local += samples[j];
      local /= Math.max(1, end - start);
      const p = periodicity(samples, start, end, local);
      if (p >= 0.55) voiced++;
      if (p < 0.4 && f.zcr > 0.12) noisy++;
    }
    if (count && (noisy / count >= 0.75 || (voiced === 0 && snr < 3 && noise >= 0.01))) {
      return result('noise', '周围环境有点吵，请到安静一些的地方再说一次。');
    }
  }
  return result(null, '录音可以使用。');
}

async function compressWith(buf, format, bin, type) {
  return withInput(buf, format, async (args, dir) => {
    const ext = type === 'm4a' ? 'm4a' : 'ogg';
    const output = path.join(dir, `output.${ext}`);
    const codec = ext === 'm4a'
      ? ['-ar', '24000', '-c:a', 'aac', '-b:a', '48k', '-movflags', '+faststart', '-f', 'mp4']
      : ['-ar', '48000', '-c:a', 'libopus', '-b:a', '48k', '-vbr', 'on', '-application', 'voip', '-f', 'ogg'];
    await runProcess(bin, [...args, ...codec, '-protocol_whitelist', 'file', `file:${output}`]);
    const compressed = await fs.readFile(output);
    if (!compressed.length) throw audioError('音频压缩失败。', 'AUDIO_CONVERSION_FAILED');
    return { buffer: compressed, ext };
  });
}

export async function compressAudio(buffer) {
  try {
    const buf = validateInput(buffer);
    const format = detectFormat(buf);
    if (!format) return null;
    if (format === 'wav') checkWavDuration(parseWav(buf));
    const detected = detectFfmpeg();
    if (!(await detected.promise)) return null;
    return await limitAudio(async () => {
      const preferred = String(process.env.AUDIO_COMPRESS_FORMAT || 'ogg').toLowerCase();
      const first = ['m4a', 'aac', 'mp4'].includes(preferred) ? 'm4a' : 'ogg';
      try {
        return await compressWith(buf, format, detected.bin, first);
      } catch (error) {
        if (error.code !== 'AUDIO_CONVERSION_FAILED') throw error;
        return await compressWith(buf, format, detected.bin, first === 'ogg' ? 'm4a' : 'ogg');
      }
    });
  } catch {
    return null;
  }
}
