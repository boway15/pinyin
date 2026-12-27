import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { synthesizeWord, promoteHostSynthesis } from './tts.mjs';

const port = Number(process.env.TTS_PORT || 3010);
const root = path.dirname(fileURLToPath(import.meta.url));
let edgeRetryAfter = 0;

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('在线语音合成超时')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function speakLocal(text, outFile) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-File', path.join(root, 'speak-local.ps1'),
      '-Text', text,
      '-OutFile', outFile,
    ], { windowsHide: true });
    let err = '';
    child.stderr.on('data', (chunk) => { err += chunk.toString(); });
    child.on('exit', (code) => {
      if (code === 0 && fs.existsSync(outFile) && fs.statSync(outFile).size > 800) resolve();
      else reject(new Error(err || '本地语音合成失败'));
    });
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (req.method === 'POST' && req.url === '/promote') {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      promoteHostSynthesis(String(body.text || '').trim(), body.instruction === true);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch {
      res.writeHead(400);
      res.end();
    }
    return;
  }
  if (req.method !== 'POST' || req.url !== '/synthesize') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const stamp = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const mp3 = path.join(os.tmpdir(), `speech-demo-${stamp}.mp3`);
  const wav = path.join(os.tmpdir(), `speech-demo-${stamp}.wav`);
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    const text = String(body.text || '').trim();
    if (!text) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: '没有要读的词' }));
      return;
    }
    let file = mp3;
    let type = 'audio/mpeg';
    try {
      if (Date.now() < edgeRetryAfter) throw new Error('skip-edge');
      await withTimeout(synthesizeWord(text, mp3, body.instruction === true, body.background === true), 40000);
      edgeRetryAfter = 0;
    } catch (error) {
      if (error.message !== 'skip-edge') {
        console.error('在线语音合成失败，暂时使用备用声音：', error.message);
        edgeRetryAfter = Date.now() + 30 * 1000;
      }
      await speakLocal(text, wav);
      file = wav;
      type = 'audio/wav';
    }
    const audio = fs.readFileSync(file);
    res.writeHead(200, {
      'Content-Type': type,
      'X-TTS-Slow': '1',
      'X-TTS-Version': '3',
      'X-TTS-Fallback': file === wav ? '1' : '0',
    });
    res.end(audio);
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: error.message || '合成失败' }));
  } finally {
    fs.rmSync(mp3, { force: true });
    fs.rmSync(wav, { force: true });
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`tts host listening on ${port}`);
});
