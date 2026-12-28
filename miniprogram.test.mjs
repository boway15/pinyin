import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'miniprogram');
const load = (file) => {
  const full = path.join(appDir, file);
  delete require.cache[full];
  return require(full);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeWx() {
  const audio = [];
  const removed = [];
  const recorder = { starts: 0, stops: 0 };
  for (const name of ['onStart', 'onStop', 'onError', 'onInterruptionBegin']) {
    recorder[name] = (fn) => { recorder[`fire${name.slice(2)}`] = fn; };
  }
  recorder.start = () => { recorder.starts++; };
  recorder.stop = () => { recorder.stops++; };
  const modals = [];
  globalThis.wx = {
    createInnerAudioContext() {
      const ctx = {
        onEnded: (fn) => { ctx.end = fn; }, onError: (fn) => { ctx.fail = fn; },
        play() { ctx.played = true; }, destroy() { ctx.destroyed = true; },
      };
      audio.push(ctx);
      return ctx;
    },
    getRecorderManager: () => recorder,
    getFileSystemManager: () => ({ unlink: ({ filePath }) => removed.push(filePath) }),
    authorize: ({ success }) => success(),
    setNavigationBarTitle() {}, showToast() {}, reLaunch() {},
    showModal: (options) => modals.push(options), openSetting() {},
  };
  return { audio, removed, recorder, modals };
}

function openPractice() {
  const env = fakeWx();
  for (const key of Object.keys(require.cache)) if (key.startsWith(appDir)) delete require.cache[key];
  let page;
  globalThis.Page = (options) => { page = options; };
  load('pages/practice/practice.js');
  page.data = { ...page.data };
  page.setData = (changes) => Object.assign(page.data, changes);
  page.onLoad({ id: 'g', index: '1' });
  page.onShow();
  return { ...env, page };
}

test('every page and audio file exists', () => {
  const app = JSON.parse(fs.readFileSync(path.join(appDir, 'app.json'), 'utf8'));
  for (const page of app.pages) {
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      assert.ok(fs.existsSync(path.join(appDir, `${page}.${ext}`)), `${page}.${ext}`);
    }
  }
  const { groups, sounds } = load('data/words.js');
  assert.deepEqual(groups.flatMap((g) => g.ids).sort(), Object.keys(sounds).sort());
  for (const sound of Object.values(sounds)) {
    assert.ok(sound.tip && sound.steps.length && sound.words.length);
    for (const w of sound.words) {
      assert.equal(w.pinyin.split(' ').length, Array.from(w.text).length, w.text);
      const plain = w.pinyin.split(' ')[w.target].normalize('NFD');
      assert.ok(plain.startsWith(sound.id), `${w.text} ${sound.id}`);
      if (w.audio) assert.ok(fs.statSync(path.join(appDir, w.audio)).size > 0, w.audio);
    }
  }
});

test('player plays clips in order and stop silences late events', async () => {
  const { audio } = fakeWx();
  const player = load('utils/player.js');
  const states = [];
  player.play([{ name: 'a', src: '1' }, { name: 'b', src: '2' }], (name) => states.push(name));
  audio[0].end();
  await wait(450);
  assert.equal(audio[1].src, '2');
  audio[1].end();
  assert.deepEqual(states, ['a', 'b', '']);

  player.play([{ name: 'c', src: '3' }, { name: 'd', src: '4' }], (name) => states.push(name));
  player.stop();
  audio[2].end();
  await wait(450);
  assert.equal(audio.length, 3);
  assert.deepEqual(states.slice(3), ['c', '']);
});

test('recording is kept for comparison and removed on word change', () => {
  const { page, recorder, removed } = openPractice();
  page.toggleRecord();
  assert.equal(recorder.starts, 1);
  recorder.fireStart();
  assert.equal(page.data.recording, true);
  page.toggleRecord();
  recorder.fireStop({ tempFilePath: 'tmp1', duration: 900 });
  assert.equal(page.data.recording, false);
  assert.equal(page.data.mine, 'tmp1');
  page.next();
  assert.equal(page.data.mine, '');
  assert.deepEqual(removed, ['tmp1']);
});

test('leaving mid-recording discards the audio', () => {
  const { page, recorder, removed } = openPractice();
  page.toggleRecord();
  recorder.fireStart();
  page.onHide();
  recorder.fireStop({ tempFilePath: 'tmp2', duration: 900 });
  assert.equal(page.data.mine, '');
  assert.equal(page.data.recording, false);
  assert.deepEqual(removed, ['tmp2']);
});

test('denied microphone explains and allows another try', () => {
  const { page, recorder, modals } = openPractice();
  wx.authorize = ({ fail }) => fail({ errMsg: 'authorize:fail auth deny' });
  page.toggleRecord();
  assert.equal(recorder.starts, 0);
  assert.equal(modals.length, 1);
  wx.authorize = ({ success }) => success();
  page.toggleRecord();
  assert.equal(recorder.starts, 1);
});
