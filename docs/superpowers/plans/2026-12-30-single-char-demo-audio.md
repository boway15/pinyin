# 单字示范音带读切字 Implementation Plan

> **For agentic workers:** Implement task-by-task. Do not commit unless the user asks.

**Goal:** 单字示范音改为先在带读句里合成，再切出目标字，并用识别和声调核对后保存，让「俩」「脸」这类三拼音节更准。

**Architecture:** 新增 `isolated-demo.mjs`，负责判断单字、生成带读句、按停顿切段、核对声韵调，并选出合格切片。`server.mjs` 在 `speechInfo(word).text` 去掉标点后只剩 1 个汉字时走这条流程；合成仍调用现有 `synthesizeToFile()`。旧的单字 `neural3` / `fallback3` 示范音标记为待更新，词语、短句、讲解和家长录音保持原样。

**Tech Stack:** 现有 Node 服务、`msedge-tts`、SenseVoice 本地识别、`tone.mjs`、`pinyin-parts.mjs`、ffmpeg/`toWav`、`node --test`、Docker 网页 `http://127.0.0.1:3002`。

## Global Constraints

- 规格：`docs/superpowers/specs/2026-12-30-single-char-demo-audio-design.md`
- 不改双字词、三字词、短句的示范音生成方式。
- 不改发音讲解、口令、鼓励语这类整句音频。
- 不改评分算法、练习流程、示范音速度设置和家长中心录音入口。
- 不替换家长已经录好的示范音。
- 不改微信小程序。
- 不在孩子界面新增按钮或提示文案。
- 带读句固定为：`请你跟我一起说，{字}，再来说一遍。`、`今天我们来学这个字，{字}，大家听清楚了吗？`、`请跟我读，{字}。`
- 字词示范继续用现在的慢速合成；家长中心速度设置只影响播放。
- 用户没有要求提交时，不要 `git commit`。

## File Structure

| File | Responsibility |
|---|---|
| `isolated-demo.mjs` | 单字判断、带读句、停顿切段、声韵调核对、候选切片排序。 |
| `isolated-demo.test.mjs` | 单字判断、带读句、切段、核对和选段的单元测试。 |
| `server.mjs` | 单字示范生成、旧单字音频升级、同字复用、失败回退。 |
| `README.md` | 补充单字示范音会先带读再切字。 |

---

### Task 1: 单字判断、带读句和停顿切段

**Files:**
- Create: `isolated-demo.mjs`
- Create: `isolated-demo.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces:
  - `spokenHan(text) -> string`：去掉非汉字后的朗读文本
  - `isSingleHanDemo(text) -> boolean`
  - `carrierSentences(char) -> string[]`，固定 3 句，顺序与规格一致
  - `speechSegments(samples, sampleRate = 16000) -> Array<{ start: number, end: number }>`，`start`/`end` 为采样点下标，已含前后各 `0.05` 秒空隙
  - `cutSegment(samples, segment) -> Float32Array`

- [ ] **Step 1: Write the failing test**

创建 `isolated-demo.test.mjs`：

```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  spokenHan,
  isSingleHanDemo,
  carrierSentences,
  speechSegments,
  cutSegment,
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test isolated-demo.test.mjs`

Expected: FAIL，找不到 `isolated-demo.mjs` 或上述导出。

- [ ] **Step 3: Write minimal implementation**

创建 `isolated-demo.mjs`：

```javascript
const HAN = /\p{Script=Han}/u;

export function spokenHan(text) {
  return [...String(text || '')].filter((ch) => HAN.test(ch)).join('');
}

export function isSingleHanDemo(text) {
  return spokenHan(text).length === 1;
}

export function carrierSentences(char) {
  const target = spokenHan(char);
  return [
    `请你跟我一起说，${target}，再来说一遍。`,
    `今天我们来学这个字，${target}，大家听清楚了吗？`,
    `请跟我读，${target}。`,
  ];
}

export function speechSegments(samples, sampleRate = 16000) {
  const frame = Math.max(1, Math.round(sampleRate * 0.01));
  const rms = [];
  for (let i = 0; i < samples.length; i += frame) {
    const end = Math.min(samples.length, i + frame);
    let sum = 0;
    for (let j = i; j < end; j++) sum += samples[j] * samples[j];
    rms.push(Math.sqrt(sum / (end - i)));
  }
  const peak = rms.reduce((max, value) => Math.max(max, value), 0);
  const threshold = peak * 0.08;
  const raw = [];
  let start = -1;
  let last = -1;
  rms.forEach((value, index) => {
    if (value < threshold) return;
    if (start < 0) start = index;
    else if (index - last > 8) {
      raw.push([start, last]);
      start = index;
    }
    last = index;
  });
  if (start >= 0) raw.push([start, last]);
  const pad = Math.round(sampleRate * 0.05);
  return raw.map(([from, to]) => ({
    start: Math.max(0, from * frame - pad),
    end: Math.min(samples.length, (to + 1) * frame + pad),
  }));
}

export function cutSegment(samples, segment) {
  return samples.subarray(segment.start, segment.end);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test isolated-demo.test.mjs`

Expected: PASS

- [ ] **Step 5: Commit**

不要提交，除非用户明确要求。

---

### Task 2: 声韵调核对和候选切片选择

**Files:**
- Modify: `isolated-demo.mjs`
- Modify: `isolated-demo.test.mjs`

**Interfaces:**
- Consumes: `spokenHan`, `speechSegments`, `cutSegment`, `parsePinyin` from `pinyin-parts.mjs`, `toneOf` from `curriculum.mjs`, `detectTone` from `tone.mjs`
- Produces:
  - `expectedReading(char, pinyinHint) -> { char, pinyin, initial, final, tone }`
  - `judgeIsolatedCut({ samples, heard, expected, detectToneFn = detectTone }) -> { ok, initialOk, finalOk, toneOk, heard, heardPinyin }`
  - `chooseIsolatedCut(candidates) -> candidate | null`：优先 `ok === true` 的第一段；否则返回 `initialOk && finalOk` 的第一段；再否则返回第一段有汉字识别结果的切片

- [ ] **Step 1: Write the failing test**

在 `isolated-demo.test.mjs` 追加：

```javascript
import { expectedReading, judgeIsolatedCut, chooseIsolatedCut } from './isolated-demo.mjs';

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test isolated-demo.test.mjs`

Expected: FAIL，缺少 `expectedReading` / `judgeIsolatedCut` / `chooseIsolatedCut`。

- [ ] **Step 3: Write minimal implementation**

在 `isolated-demo.mjs` 追加：

```javascript
import { createRequire } from 'node:module';
import { parsePinyin } from './pinyin-parts.mjs';
import { toneOf } from './curriculum.mjs';
import { detectTone } from './tone.mjs';

const { pinyin } = createRequire(import.meta.url)('pinyin-pro');

export function expectedReading(char, pinyinHint) {
  const target = spokenHan(char);
  const hinted = String(pinyinHint || '').trim().split(/\s+/)[0];
  const py = toneOf(hinted) ? hinted : pinyin(target);
  const parts = parsePinyin(py);
  return { char: target, pinyin: py, initial: parts.initial, final: parts.final, tone: toneOf(py) };
}

export function judgeIsolatedCut({ samples, heard, expected, detectToneFn = detectTone }) {
  const han = spokenHan(heard);
  if (!han) {
    return { ok: false, initialOk: false, finalOk: false, toneOk: false, heard: han, heardPinyin: '' };
  }
  const heardPinyin = pinyin(han[0]);
  const parts = parsePinyin(heardPinyin);
  const initialOk = parts.initial === expected.initial;
  const finalOk = parts.final === expected.final;
  let toneOk = true;
  if (expected.tone) {
    const tone = detectToneFn(samples, expected.tone);
    toneOk = tone?.status === 'good';
  }
  return {
    ok: Boolean(initialOk && finalOk && toneOk),
    initialOk,
    finalOk,
    toneOk,
    heard: han,
    heardPinyin,
  };
}

export function chooseIsolatedCut(candidates) {
  return candidates.find((item) => item.ok)
    || candidates.find((item) => item.initialOk && item.finalOk)
    || candidates.find((item) => item.heard)
    || null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test isolated-demo.test.mjs`

Expected: PASS

- [ ] **Step 5: Commit**

不要提交，除非用户明确要求。

---

### Task 3: 把单字示范生成接到服务器

**Files:**
- Modify: `server.mjs:8` 附近的 import
- Modify: `server.mjs:273-287` 的 `demoRate` / `needsUpgrade`
- Modify: `server.mjs:357-365` 的 `reusableDemo`
- Modify: `server.mjs:396-458` 的 `generatePublicDemo`
- Test: `isolated-demo.test.mjs`

**Interfaces:**
- Consumes: `isSingleHanDemo`, `carrierSentences`, `speechSegments`, `cutSegment`, `expectedReading`, `judgeIsolatedCut`, `chooseIsolatedCut`, `synthesizeToFile`, `toWav`, `encodeWav`, `decodeWav`, `recognizeLocal`, `localRecognitionAvailable`
- Produces:
  - 单字示范保存为 `source = 'carrier4'`（在线晓晓）或 `source = 'fallback4'`（备用声音）
  - 词语示范继续保存为 `neural3` / `fallback3`
  - `needsUpgrade(row, word)`：单字且来源仍是 `neural3`、`fallback3`、`slow`、`legacy` 时返回 true
  - `reusableDemo(word)`：单字只复用 `carrier4`；非单字继续只复用 `neural3`

- [ ] **Step 1: Write the failing test**

在 `isolated-demo.test.mjs` 追加对服务器接线的源码断言，避免为合成整站拉起 TTS：

```javascript
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(root, 'server.mjs'), 'utf8');

test('server generates single-character demos through carrier cutting', () => {
  assert.match(serverSource, /from '\.\/isolated-demo\.mjs'/);
  assert.match(serverSource, /isSingleHanDemo/);
  assert.match(serverSource, /carrier4/);
  assert.match(serverSource, /fallback4/);
  assert.match(serverSource, /needsUpgrade\(row, word/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test isolated-demo.test.mjs`

Expected: FAIL，`server.mjs` 还没有 `isolated-demo.mjs` 和 `carrier4`。

- [ ] **Step 3: Write minimal implementation**

在 `server.mjs` 增加导入：

```javascript
import { toWav, encodeWav } from './audio.mjs';
import { decodeWav, recognizeLocal, localRecognitionAvailable, preloadRecognition } from './recognition.mjs';
import {
  isSingleHanDemo,
  carrierSentences,
  speechSegments,
  cutSegment,
  expectedReading,
  judgeIsolatedCut,
  chooseIsolatedCut,
} from './isolated-demo.mjs';
```

把 `demoRate`、`needsUpgrade`、`publicDemoInfo` 改成能识别新来源，并让升级判断看到对应条目：

```javascript
function demoRate(row) {
  if (row.source === 'neural3' || row.source === 'carrier4') return 1;
  if (row.source === 'fallback3' || row.source === 'fallback4') return 0.9;
  if (row.source === 'slow') return 0.85;
  if (row.source === 'parent') return 0.8;
  return 0.75;
}

function needsUpgrade(row, word = itemIndex.get(row?.word_id)) {
  if (!row || row.source === 'parent') return false;
  if ((upgradeRetryAfter.get(row.word_id) || 0) > Date.now()) return false;
  if (row.source === 'slow' || row.source === 'legacy') return true;
  if (word && isSingleHanDemo(speechInfo(word).text) && (row.source === 'neural3' || row.source === 'fallback3')) return true;
  return (row.source === 'fallback3' || row.source === 'fallback4') && Date.now() - Date.parse(row.updated_at) > 5 * 60 * 1000;
}
```

`publicDemoInfo` 改为：

```javascript
function publicDemoInfo(id) {
  const row = db.prepare('SELECT word_id, audio_file, updated_at, source FROM demos WHERE word_id = ?').get(id);
  if (!row) return null;
  return {
    audioUrl: `/media/demos/${row.audio_file}?v=${encodeURIComponent(row.updated_at)}`,
    rate: demoRate(row),
    source: row.source,
    upgrade: needsUpgrade(row, itemIndex.get(id)),
  };
}
```

`/api/library` 里构造 `demoUpgrades` 时改为：

```javascript
const demoUpgrades = demoRows.filter((row) => needsUpgrade(row, itemIndex.get(row.word_id))).map((row) => row.word_id);
```

`reusableDemo` 改为：

```javascript
function reusableDemo(word) {
  const single = isSingleHanDemo(speechInfo(word).text);
  const wanted = single ? 'carrier4' : 'neural3';
  for (const id of speechGroups.get(speechKey(word)) || []) {
    if (id === word.id) continue;
    const row = db.prepare('SELECT audio_file, source FROM demos WHERE word_id = ?').get(id);
    if (row?.source === wanted && fs.existsSync(path.join(dataDir, 'demos', row.audio_file))) {
      return path.join(dataDir, 'demos', row.audio_file);
    }
  }
  return null;
}
```

在 `generatePublicDemo` 中，把直接 `synthesizeToFile(text, dir, base, instruction, jobState.background)` 换成：先判断单字；识别可用时走带读切字，否则或失败时回退到原来的单字直合成。核心实现如下，放在 `generatePublicDemo` 上方：

```javascript
async function synthesizeIsolatedDemo(word, dir, base, background) {
  const { text, instruction } = speechInfo(word);
  const char = [...text].find((ch) => /\p{Script=Han}/u.test(ch));
  const expected = expectedReading(char, word.pinyin);
  const candidates = [];
  let fallback = false;
  for (const [index, sentence] of carrierSentences(char).entries()) {
    const carrierBase = `${base}-c${index}`;
    const synthesized = await synthesizeToFile(sentence, dir, carrierBase, instruction, background);
    fallback = fallback || Boolean(synthesized.fallback);
    const carrierPath = path.join(dir, synthesized.file);
    try {
      const wav = await toWav(fs.readFileSync(carrierPath));
      const samples = decodeWav(wav);
      for (const segment of speechSegments(samples)) {
        const clip = cutSegment(samples, segment);
        if (clip.length < 1600) continue;
        const heard = await recognizeLocal(clip);
        const judged = judgeIsolatedCut({ samples: clip, heard, expected });
        candidates.push({ ...judged, clip });
        if (judged.ok) {
          const file = `${base}.wav`;
          fs.writeFileSync(path.join(dir, file), encodeWav(clip));
          return { file, slow: true, version: '4', fallback, accepted: true };
        }
      }
    } finally {
      fs.rmSync(carrierPath, { force: true });
    }
  }
  const chosen = chooseIsolatedCut(candidates);
  if (chosen?.clip) {
    const file = `${base}.wav`;
    fs.writeFileSync(path.join(dir, file), encodeWav(chosen.clip));
    return { file, slow: true, version: '4', fallback, accepted: false };
  }
  const direct = await synthesizeToFile(text, dir, base, instruction, background);
  return { ...direct, version: direct.version || '3' };
}
```

`generatePublicDemo` 里原来的合成处改为：

```javascript
const { text, instruction } = speechInfo(word);
...
result = await synthesizeToFile(text, dir, base, instruction, jobState.background);
```

替换为：

```javascript
const { text, instruction } = speechInfo(word);
...
if (isSingleHanDemo(text) && localRecognitionAvailable()) {
  try {
    result = await synthesizeIsolatedDemo(word, dir, base, jobState.background);
  } catch {
    result = await synthesizeToFile(text, dir, base, instruction, jobState.background);
  }
} else {
  result = await synthesizeToFile(text, dir, base, instruction, jobState.background);
}
```

保存来源时改为：

```javascript
let source = slow ? 'slow' : 'legacy';
if (typeof result === 'object' && result.version === '4') source = result.fallback ? 'fallback4' : 'carrier4';
else if (typeof result === 'object' && result.fallback) source = 'fallback3';
else if (typeof result === 'object' && result.version === '3') source = 'neural3';
```

`onlyMissing && existing && result.fallback` 的丢弃逻辑保持不变，这样备用声音不会覆盖已有可听音频；单字旧 `neural3` 会因为 `needsUpgrade` 进入更新。若更新时只得到 `fallback4` 且已有旧音频，继续保留旧音频并稍后重试。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test isolated-demo.test.mjs`

Expected: PASS

再跑：`node --test practice-history.test.mjs audio-qa.test.mjs`

Expected: PASS，现有测试继续用 `PREPARE_AUDIO=0`，不依赖新示范音。

- [ ] **Step 5: Commit**

不要提交，除非用户明确要求。

---

### Task 4: 说明文字和现场验收

**Files:**
- Modify: `README.md:28`
- Test: 手工打开 `http://127.0.0.1:3002`

**Interfaces:**
- Consumes: Task 3 完成后的单字示范生成
- Produces: README 说明与可听的「俩」「脸」新示范音

- [ ] **Step 1: Update README**

把 README 第 28 行里的「缺少的示范音会自动用普通话语音合成生成。」改成：

```markdown
缺少的示范音会自动用普通话语音合成生成。单字示范会先放进带读句里合成，再切出这个字，并核对声母、韵母和声调。
```

- [ ] **Step 2: Rebuild and regenerate the two sample demos**

Run:

```bash
docker compose up -d --build
```

打开家长中心「示范音管理」，找到「俩」「脸」，点重新合成。若页面按编号列出，对应医院练习单条目是「俩」「脸」。

- [ ] **Step 3: Listen and verify**

在浏览器打开 `http://127.0.0.1:3002`，进入 `l` 的字词清单：

- 播放「俩」：只听到这一个字，第三声有起伏。
- 播放「脸」：只听到这一个字，能听出 `lian`。
- 播放「洗脸盆」或「我们俩」：仍是整词，没有带读句。
- 家长中心示范音速度、自动播放仍可用。

- [ ] **Step 4: Run the focused tests again**

Run: `node --test isolated-demo.test.mjs`

Expected: PASS

- [ ] **Step 5: Commit**

不要提交，除非用户明确要求。

---

## Self-Review

1. Spec coverage:
   - 单字范围、音节朗读字、重点字：Task 3 用 `speechInfo(word).text` 判断。
   - 三句带读、切字、只播放单字：Task 1 和 Task 3。
   - 声韵调核对、同音字、失败回退：Task 2 和 Task 3。
   - 旧单字升级、同字共用、家长录音优先：Task 3。
   - 词语/讲解不重做：Task 3 只在 `isSingleHanDemo` 时走新流程。
   - 验收听「俩」「脸」：Task 4。
2. Placeholder scan: 没有 TBD、TODO 或未写出的测试/代码。
3. Type consistency: `carrier4` / `fallback4`、`isSingleHanDemo`、`synthesizeIsolatedDemo` 在后续任务中名称一致。
