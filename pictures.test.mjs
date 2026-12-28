import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const isPicture = (s) => /^(\p{Extended_Pictographic}|\d\ufe0f\u20e3)/u.test(s || '') && [...new Intl.Segmenter().segment(s)].length === 1;

async function loadLibrary(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), PREPARE_AUDIO: '0', PRELOAD_RECOGNITION: '0', MULTI_FAMILY: '0' },
  });
  t.after(async () => {
    const closed = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await closed;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/library`);
      if (res.ok) return res.json();
    } catch { /* still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

test('web words carry their own picture', async (t) => {
  const library = await loadLibrary(t);
  const missing = (list) => list.filter((w) => !isPicture(w.emoji)).map((w) => `${w.sound}:${w.text}`);
  assert.deepEqual(missing(library.hospitalItems), []);
  assert.deepEqual(missing(library.words), []);
  assert.deepEqual(missing(library.lessonItems.filter((w) => w.level === 'sentence')), []);
  // The three-character section reported with eight identical suns.
  const section = library.hospital.find((s) => s.sound === 'r').sections.find((s) => s.id === 'three-final');
  const pictures = section.ids.map((id) => library.hospitalItems.find((w) => w.id === id).emoji);
  assert.equal(new Set(pictures).size, section.ids.length);
});

test('mini program words carry their own picture', () => {
  const { sounds } = require('./miniprogram/data/words.js');
  for (const sound of Object.values(sounds)) {
    for (const w of sound.words) assert.ok(isPicture(w.emoji), `${sound.id}:${w.text}`);
  }
});
