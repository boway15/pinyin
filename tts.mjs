import fs from 'node:fs';
import path from 'node:path';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const VOICE = process.env.TTS_VOICE || 'zh-CN-XiaoxiaoNeural';
const pending = [];
let running = false;

export function synthesizeWord(text, outFile, instruction = false, background = false) {
  return new Promise((resolve, reject) => {
    if (background) {
      const key = promotionKey(text, instruction);
      const expires = earlyPromotions.get(key);
      if (expires) {
        earlyPromotions.delete(key);
        if (expires > Date.now()) background = false;
      }
    }
    pending.push({ text, outFile, instruction, background, resolve, reject });
    drain();
  });
}

const remoteJobs = new Set();
const earlyPromotions = new Map();
function promotionKey(text, instruction) {
  return `${instruction ? 'instruction' : 'word'}:${text}`;
}

export function promoteSynthesis(text, instruction = false) {
  let found = false;
  for (const job of pending) {
    if (job.text === text && job.instruction === instruction) {
      job.background = false;
      found = true;
    }
  }
  return found;
}

// A promotion can reach the speech host just before the original background request.
export function promoteHostSynthesis(text, instruction = false) {
  if (promoteSynthesis(text, instruction)) return;
  const now = Date.now();
  for (const [key, expires] of earlyPromotions) {
    if (expires <= now) earlyPromotions.delete(key);
  }
  if (earlyPromotions.size >= 200) earlyPromotions.delete(earlyPromotions.keys().next().value);
  earlyPromotions.set(promotionKey(text, instruction), now + 3000);
}

async function drain() {
  if (running) return;
  running = true;
  try {
    while (pending.length) {
      const foreground = pending.findIndex((job) => !job.background);
      const [job] = pending.splice(foreground >= 0 ? foreground : 0, 1);
      try {
        job.resolve(await synthesizeNow(job.text, job.outFile, job.instruction));
      } catch (error) {
        job.reject(error);
      }
    }
  } finally {
    running = false;
  }
}

export async function promoteDemoSynthesis(text, instruction = false) {
  promoteSynthesis(text, instruction);
  for (const job of remoteJobs) {
    if (job.text === text && job.instruction === instruction) job.background = false;
  }
  if (!process.env.TTS_URL) return;
  try {
    await fetch(new URL('/promote', process.env.TTS_URL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, instruction }),
      signal: AbortSignal.timeout(2000),
    });
  } catch { /* Promotion is optional; the original request still completes. */ }
}

export async function synthesizeToFile(text, dir, baseName, instruction = false, background = false) {
  const remote = { text, instruction, background };
  remoteJobs.add(remote);
  try {
    return await synthesizeWithFallback(text, dir, baseName, instruction, remote);
  } finally {
    remoteJobs.delete(remote);
  }
}

async function synthesizeWithFallback(text, dir, baseName, instruction, remote) {
  const background = remote.background;
  let hostError = null;
  if (process.env.TTS_URL) {
    try {
      const response = await fetch(process.env.TTS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, instruction, background }),
        signal: AbortSignal.timeout(45000),
      });
      if (!response.ok) throw new Error('示范音服务没有响应');
      const audio = Buffer.from(await response.arrayBuffer());
      if (audio.length < 800) throw new Error('生成的示范音太短');
      const type = response.headers.get('content-type') || '';
      const ext = type.includes('wav') ? 'wav' : 'mp3';
      const file = `${baseName}.${ext}`;
      fs.writeFileSync(path.join(dir, file), audio);
      // The host already retried online synthesis; use its fallback immediately.
      return {
        file,
        slow: response.headers.get('x-tts-slow') === '1',
        version: response.headers.get('x-tts-version') || '',
        fallback: response.headers.get('x-tts-fallback') === '1',
      };
    } catch (error) {
      hostError = error;
    }
  }

  const file = `${baseName}.mp3`;
  try {
    await synthesizeWord(text, path.join(dir, file), instruction, remote.background);
    return { file, slow: true, version: '3', fallback: false };
  } catch (error) {
    throw hostError || error;
  }
}

async function attempt(text, alternate, instruction, control) {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 5000, synthesisTimeoutMs: 8000 });
  let timer;
  let audioStream;
  let rejectCancelled;
  const cancelled = new Promise((_, reject) => { rejectCancelled = reject; });
  cancelled.catch(() => {});
  control.cancel = () => {
    rejectCancelled(new Error('语音合成已结束'));
    try { audioStream?.destroy(); } catch { /* Already closed. */ }
    try { tts.close(); } catch { /* Already closed. */ }
  };
  try {
    const work = (async () => {
      await tts.setMetadata(VOICE, alternate ? OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3 : OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      if (control.done) throw new Error('语音合成已结束');
      let safe = String(text).replace(/[<>&]/g, '').trim();
      if (safe && !/[。！？!?，,.]$/.test(safe)) safe += '。';
      ({ audioStream } = await tts.toStream(safe, { rate: instruction ? 0.8 : 0.6 }));
      const chunks = [];
      for await (const chunk of audioStream) {
        control.receiving = true;
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    })();
    const audio = await Promise.race([
      work,
      cancelled,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('在线语音合成超时')), 10000);
      }),
    ]);
    if (audio.length < 800) throw new Error('生成的示范音太短');
    return audio;
  } finally {
    clearTimeout(timer);
    control.done = true;
    try { audioStream?.destroy(); } catch { /* Already closed. */ }
    try { tts.close(); } catch { /* Already closed. */ }
  }
}

function synthesizeNow(text, outFile, instruction = false) {
  return new Promise((resolve, reject) => {
    const controls = [];
    const started = Date.now();
    let failures = 0;
    let finished = false;
    let hedgeTimer;

    function finish(error, audio) {
      if (finished) return;
      finished = true;
      clearTimeout(hedgeTimer);
      for (const control of controls) {
        control.done = true;
        control.cancel?.();
      }
      if (error) {
        reject(error);
        return;
      }
      try {
        fs.writeFileSync(outFile, audio);
        resolve();
      } catch (writeError) {
        reject(writeError);
      }
    }

    function launch() {
      if (finished || controls.length >= 3) return;
      const control = { done: false, cancel: null, receiving: false };
      const alternate = controls.length === 1;
      controls.push(control);
      attempt(text, alternate, instruction, control).then(
        (audio) => finish(null, audio),
        (error) => {
          if (finished) return;
          failures += 1;
          if (controls.length < 2) {
            clearTimeout(hedgeTimer);
            hedgeTimer = setTimeout(launch, 200);
          } else if (failures >= controls.length) {
            // Give the standard voice one more chance if both connections failed quickly.
            if (controls.length < 3 && Date.now() - started < 6000) {
              clearTimeout(hedgeTimer);
              hedgeTimer = setTimeout(launch, 400);
            } else {
              finish(error);
            }
          }
        },
      );
    }

    function hedge() {
      if (finished || controls.length >= 2) return;
      if (controls[0].receiving) {
        hedgeTimer = setTimeout(launch, 3000);
        return;
      }
      launch();
    }

    launch();
    // If one connection stalls, try another before the child has to wait for a timeout.
    hedgeTimer = setTimeout(hedge, instruction ? 5500 : 4000);
  });
}
