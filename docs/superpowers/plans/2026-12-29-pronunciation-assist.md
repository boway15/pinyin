# 发音辅助中心 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在网页版增加独立的「发音辅助」中心，提供全部声母和韵母的发音妙招，以及 8 个口部肌肉练习。

**Architecture:** `content/assist.json` 保存妙招和口部练习。`server.mjs` 把它放进 `/api/library` 的 `assist` 字段。`public/assist.js` 渲染辅助中心、循环示意图和跳转。首页加入口，音页只加跳转按钮。不改评分、录音和小程序。

**Tech Stack:** 现有 Node.js 静态服务、原生网页脚本、`node --test`。

## Global Constraints

- 界面名称用「发音辅助」「发音妙招」「口部练习」。
- 不改小程序（`miniprogram/`）。
- 不改评分算法、分数和练习记录。
- 不录音，不新增云端请求。
- 不把妙招自动插入自由跟读、陪练、评测、复习或分步学习。
- 第一期不制作真实 GIF 文件；内容里不填写 GIF 路径。
- 页面写明：「这些办法只供家庭练习参考，有持续困难时请咨询言语治疗师。」
- g、k 的家长说明必须包含「只轻轻稳住舌尖」和「不要压住整条舌头」，以及孩子抗拒、恶心或咳嗽就停。
- 提交仅在用户要求时进行。
- 工作区里已有其他未提交改动。只改本计划列出的文件，不要还原或提交无关文件。

## File Structure

- Create: `content/assist.json` — 全部音的妙招和 8 个口部练习
- Create: `assist.test.mjs` — 内容完整性和安全文案测试
- Create: `public/assist.js` — 辅助中心页面、动画和跳转
- Create: `public/assist.css` — 辅助中心样式
- Create: `assist-ui.test.mjs` — 首页入口、音页按钮、辅助中心 HTML 约定
- Modify: `server.mjs` — 读取 `assist.json` 并随 library 返回
- Modify: `public/learning.js` — 示意图支持指定姿势和叠加层；音页增加跳转按钮
- Modify: `public/app.js` — 首页「发音辅助」入口
- Modify: `public/index.html` — 引入脚本和样式
- Modify: `README.md` — 补充使用说明
- Do not modify: `Dockerfile`（已复制整个 `content` 和 `public` 目录）
- Do not modify: `miniprogram/`

---

### Task 1: 辅助内容文件和校验测试

**Files:**
- Create: `content/assist.json`
- Create: `assist.test.mjs`
- Test: `assist.test.mjs`

**Interfaces:**
- Consumes: `content/guides.json` 的全部音名
- Produces: `content/assist.json`，结构为 `{ disclaimer, sounds: { [soundId]: { tricks: Trick[] } }, mouthExercises: MouthExercise[] }`
- `Trick`: `{ id, child, parent, needsAdult, overlay, steps: [{ text, from, to }] }`
- `MouthExercise`: `{ id, title, child, from, to, overlay }`
- `overlay` 只能是 `paper`、`swab`、`depressor`、`pinch-nose`、`throat`、`mirror`、`hand-breath`、`none`
- 姿势只能是 `closed`、`teeth`、`front`、`back`、`smile`、`curl`、`flat`、`open`、`round`、`tongue-out`、`tongue-up`、`tongue-left`、`tongue-right`、`puff`

- [ ] **Step 1: Write the failing test**

创建 `assist.test.mjs`：

```javascript
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const guides = JSON.parse(fs.readFileSync(path.join(root, 'content', 'guides.json'), 'utf8'));
const assist = JSON.parse(fs.readFileSync(path.join(root, 'content', 'assist.json'), 'utf8'));

const overlays = new Set(['paper', 'swab', 'depressor', 'pinch-nose', 'throat', 'mirror', 'hand-breath', 'none']);
const poses = new Set(['closed', 'teeth', 'front', 'back', 'smile', 'curl', 'flat', 'open', 'round', 'tongue-out', 'tongue-up', 'tongue-left', 'tongue-right', 'puff']);
const mouthIds = ['blow', 'puff', 'press-lips', 'smile', 'tongue-out', 'tongue-up', 'tongue-side', 'open-close'];

test('assist disclaimer is the family-practice note', () => {
  assert.equal(assist.disclaimer, '这些办法只供家庭练习参考，有持续困难时请咨询言语治疗师。');
});

test('every guided sound has 1 to 3 tricks', () => {
  const missing = [];
  for (const soundId of Object.keys(guides)) {
    const tricks = assist.sounds?.[soundId]?.tricks;
    if (!Array.isArray(tricks) || tricks.length < 1 || tricks.length > 3) missing.push(soundId);
  }
  assert.deepEqual(missing, []);
  assert.deepEqual(Object.keys(assist.sounds).sort(), Object.keys(guides).sort());
});

test('each trick has child text, parent text, overlay, and 1 to 3 steps', () => {
  for (const [soundId, entry] of Object.entries(assist.sounds)) {
    for (const trick of entry.tricks) {
      assert.equal(typeof trick.id, 'string', soundId);
      assert.ok(trick.child, `${soundId} ${trick.id} child`);
      assert.ok(trick.parent, `${soundId} ${trick.id} parent`);
      assert.equal(typeof trick.needsAdult, 'boolean', `${soundId} ${trick.id}`);
      assert.ok(overlays.has(trick.overlay), `${soundId} ${trick.id} overlay`);
      assert.ok(trick.steps.length >= 1 && trick.steps.length <= 3, `${soundId} ${trick.id} steps`);
      if (trick.needsAdult) assert.ok(trick.parent.length > 8, `${soundId} ${trick.id} parent detail`);
      for (const step of trick.steps) {
        assert.ok(step.text, `${soundId} ${trick.id} step text`);
        assert.ok(poses.has(step.from), `${soundId} ${trick.id} from`);
        assert.ok(poses.has(step.to), `${soundId} ${trick.id} to`);
      }
    }
  }
});

test('g and k adult notes keep the tongue tip safe', () => {
  for (const soundId of ['g', 'k']) {
    const text = assist.sounds[soundId].tricks.map((trick) => trick.parent).join('\n');
    assert.match(text, /只轻轻稳住舌尖/);
    assert.match(text, /不要压住整条舌头/);
    assert.match(text, /抗拒|恶心|咳嗽/);
  }
});

test('mouth exercises are the eight warm-ups in order', () => {
  assert.deepEqual(assist.mouthExercises.map((item) => item.id), mouthIds);
  for (const item of assist.mouthExercises) {
    assert.ok(item.title);
    assert.ok(item.child);
    assert.ok(poses.has(item.from), item.id);
    assert.ok(poses.has(item.to), item.id);
    assert.ok(overlays.has(item.overlay), item.id);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test assist.test.mjs`

Expected: FAIL because `content/assist.json` does not exist.

- [ ] **Step 3: Write the content file**

创建 `content/assist.json`。`disclaimer` 使用测试中的原句。`sounds` 必须覆盖 `guides.json` 的每一个音，不能多也不能少。

每个音按下面的类别写 1～3 条妙招。同类音共用动作，只改送气、鼻音或口形滑动。`needsAdult` 为 true 的条目，`parent` 必须写清工具卫生、轻力和停止条件。

声母：

- `b`：`overlay` 为 `paper`，孩子句写打开时纸几乎不动。`needsAdult` 为 false。
- `p`：`overlay` 为 `paper`，孩子句写打开时吹动纸片。
- `m`：`overlay` 为 `none`，一条妙招写摸摸鼻子感受振动。
- `f`：`overlay` 为 `hand-breath`，上牙轻碰下唇，对着手背吹气。
- `d`：`overlay` 为 `swab`，`needsAdult` 为 true，棉签轻点上门牙后面的牙龈。
- `t`：同 `d`，并增加纸片测送气，可拆成两条妙招。
- `n`：`overlay` 为 `pinch-nose`，捏住鼻子会发不出来。
- `l`：`overlay` 为 `pinch-nose`，捏住鼻子仍能发，并和 n 对比。
- `g`：`overlay` 为 `depressor`，`needsAdult` 为 true。`parent` 必须包含：「可用干净压舌板或棉签只轻轻稳住舌尖。挡住气流的是抬起的舌根，不要压住整条舌头。孩子抗拒、恶心或咳嗽就停。」
- `k`：同 `g` 的舌尖说明，并增加纸片测送气。
- `h`：`overlay` 为 `hand-breath`，像给手哈气。
- `j`：`overlay` 为 `mirror`，先微笑，舌尖抵住下牙。
- `q`：同 `j`，并测纸片送气。
- `x`：`overlay` 为 `mirror`，微笑着吹细气。
- `zh`：`overlay` 为 `swab`，`needsAdult` 为 true，棉签轻点上腭前部。
- `ch`：同 `zh`，并测纸片送气。
- `sh`：`overlay` 为 `paper`，舌尖翘起持续吹气。
- `r`：`overlay` 为 `throat`，摸喉咙感觉振动，并和 sh 对比。
- `z`：`overlay` 为 `mirror`，牙齿靠近，舌尖平放。
- `c`：同 `z`，并测纸片送气。
- `s`：`overlay` 为 `paper`，像小蛇吹细气，舌尖不伸出牙外。
- `y`：`overlay` 为 `mirror`，先练微笑发「衣」。
- `w`：`overlay` 为 `mirror`，先练圆唇发「乌」。

韵母：

- `a` `o` `e` `i` `u` `v`：`overlay` 为 `mirror`，对着镜子把口形做慢。`v` 先摆「衣」，再拢圆嘴唇。
- `ai` `ei` `ui` `ao` `ou` `iu` `ie` `ve` `ia` `iao` `ua` `uo` `uai`：`overlay` 为 `none`，步骤从第一个口形滑到后面的口形。
- `an` `en` `in` `un` `vn` `ian` `uan` `van`：`overlay` 为 `pinch-nose`，收到最后舌尖抵住牙龈，声音从鼻子出。
- `ang` `eng` `ing` `ong` `iang` `uang` `ueng` `iong`：`overlay` 为 `none`，收到最后抬起舌根，舌尖不用抵牙龈。`ing` 的家长说明写和 `in` 对比，`ang` 的家长说明写和 `an` 对比。
- `er`：`overlay` 为 `mirror`，发声同时舌尖轻轻上翘，不要碰上腭。

每条妙招的 `steps` 使用该类音在 `guides.json` 里的 `visual` 作为主要 `to` 姿势。例如 g 的一步可以是 `{ "text": "舌尖轻轻放低。", "from": "open", "to": "flat" }`，下一步 `{ "text": "抬起舌头后面。", "from": "flat", "to": "back" }`。

`mouthExercises` 必须正好是下面 8 项，顺序不能改：

```json
[
  { "id": "blow", "title": "吹气", "child": "慢慢吹一口气。", "from": "round", "to": "open", "overlay": "paper" },
  { "id": "puff", "title": "鼓腮", "child": "两边腮帮鼓起来，再慢慢放开。", "from": "closed", "to": "puff", "overlay": "none" },
  { "id": "press-lips", "title": "抿紧嘴唇", "child": "嘴唇闭紧，再放松。", "from": "open", "to": "closed", "overlay": "none" },
  { "id": "smile", "title": "咧嘴笑", "child": "嘴角向两边拉开。", "from": "open", "to": "smile", "overlay": "mirror" },
  { "id": "tongue-out", "title": "伸出舌头再收回", "child": "舌头伸出来，再收回去。", "from": "open", "to": "tongue-out", "overlay": "none" },
  { "id": "tongue-up", "title": "舌尖向上抬", "child": "舌尖向上抬一抬。", "from": "open", "to": "tongue-up", "overlay": "none" },
  { "id": "tongue-side", "title": "舌头左右摆", "child": "舌头先向一边，再向另一边。", "from": "tongue-left", "to": "tongue-right", "overlay": "none" },
  { "id": "open-close", "title": "张大嘴再闭上", "child": "嘴巴张大，再闭上。", "from": "closed", "to": "open", "overlay": "none" }
]
```

不要给任何条目填写 `gif` 字段。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test assist.test.mjs`

Expected: PASS，5 个测试全部通过。

- [ ] **Step 5: Commit**

仅在用户要求提交时执行：

```bash
git add content/assist.json assist.test.mjs
git commit -m "添加发音辅助的妙招和口部练习内容"
```

---

### Task 2: 服务器返回辅助内容

**Files:**
- Modify: `server.mjs:70`
- Test: `assist.test.mjs`

**Interfaces:**
- Consumes: `content/assist.json`
- Produces: `GET /api/library` 的 JSON 增加 `assist` 字段，值等于 `content/assist.json`

- [ ] **Step 1: Write the failing test**

在 `assist.test.mjs` 末尾追加，沿用 `pictures.test.mjs` 的临时服务器启动方式：

```javascript
import os from 'node:os';
import { spawn } from 'node:child_process';

async function loadLibrary(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'assist-'));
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

test('library includes assist content', async (t) => {
  const library = await loadLibrary(t);
  assert.equal(library.assist.disclaimer, assist.disclaimer);
  assert.equal(library.assist.mouthExercises.length, 8);
  assert.ok(library.assist.sounds.g.tricks.length >= 1);
});
```

把 `os`、`spawn` 的 import 放到文件顶部，不要留在文件中间。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test assist.test.mjs`

Expected: FAIL，`library.assist` 为 `undefined`。

- [ ] **Step 3: Load assist.json in the server**

在 `server.mjs` 读取 guides 之后增加：

```javascript
library.guides = JSON.parse(fs.readFileSync(path.join(root, 'content', 'guides.json'), 'utf8'));
library.assist = JSON.parse(fs.readFileSync(path.join(root, 'content', 'assist.json'), 'utf8'));
```

`/api/library` 已经返回 `{ ...library, ... }`，因此不用另开接口。文件缺失时让进程启动失败，不要静默跳过。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test assist.test.mjs`

Expected: PASS。

- [ ] **Step 5: Commit**

仅在用户要求提交时执行：

```bash
git add server.mjs assist.test.mjs
git commit -m "让词库接口返回发音辅助内容"
```

---

### Task 3: 示意图支持姿势、叠加层和循环动画

**Files:**
- Modify: `public/learning.js:1-64`
- Create: `assist-ui.test.mjs`
- Test: `assist-ui.test.mjs`

**Interfaces:**
- Consumes: 现有 `tongueShapes`、`contactPoints`、`articulationSvg(soundId)`
- Produces:
  - `articulationSvg(soundId)` 行为保持不变，继续给发音讲解使用
  - `assistFigureSvg({ pose, overlay, label })` 返回辅助中心用的 SVG 字符串
  - `assistFigureSvg` 在 `overlay` 不是 `none` 时画出对应工具
  - 口部练习姿势 `tongue-out`、`tongue-up`、`tongue-left`、`tongue-right`、`puff` 有对应舌头或嘴唇形状

- [ ] **Step 1: Write the failing test**

创建 `assist-ui.test.mjs`：

```javascript
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const learning = fs.readFileSync(path.join(root, 'public', 'learning.js'), 'utf8');

test('assist figure helper exists beside the original diagram', () => {
  assert.match(learning, /function articulationSvg\(soundId\)/);
  assert.match(learning, /function assistFigureSvg\(/);
  assert.match(learning, /tongue-out/);
  assert.match(learning, /depressor/);
  assert.match(learning, /pinch-nose/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test assist-ui.test.mjs`

Expected: FAIL，`assistFigureSvg` 还不存在。

- [ ] **Step 3: Extend the diagram code**

在 `public/learning.js` 的 `tongueShapes` 中补上：

```javascript
  'tongue-out': 'M70 176 C78 168 96 166 118 170 C150 176 176 168 198 160 C220 154 228 176 215 194 L139 185 C108 184 82 186 70 176Z',
  'tongue-up': 'M96 118 C104 104 118 112 128 128 C150 146 181 140 202 149 C220 158 222 178 215 194 L139 185 C112 178 94 150 96 118Z',
  'tongue-left': 'M78 150 C96 132 120 128 148 136 C176 144 198 140 214 154 C226 166 222 184 215 194 L139 185 C108 180 86 172 78 150Z',
  'tongue-right': 'M100 162 C118 154 146 146 172 132 C196 120 214 128 220 150 C226 168 222 184 215 194 L139 185 C116 182 104 176 100 162Z',
  puff: 'M91 166 C113 158 139 151 160 139 C181 126 201 128 213 143 C224 159 222 180 215 194 L139 185 C112 181 94 176 91 166Z',
```

保留 `articulationSvg(soundId)` 的现有输出。把它内部画头像、舌头、嘴唇的部分抽成可复用逻辑，然后新增：

```javascript
function assistOverlaySvg(overlay) {
  if (overlay === 'paper') return '<rect class="assist-paper" x="8" y="146" width="18" height="24" rx="2" fill="#fffdf6" stroke="#8c542e"/>';
  if (overlay === 'swab') return '<path class="assist-swab" d="M18 168 L78 132" stroke="#d9c7a2" stroke-width="4" stroke-linecap="round"/><circle cx="80" cy="130" r="5" fill="#f4efe2" stroke="#8c542e"/>';
  if (overlay === 'depressor') return '<path class="assist-depressor" d="M16 176 L86 168" stroke="#e7d3a1" stroke-width="7" stroke-linecap="round"/>';
  if (overlay === 'pinch-nose') return '<path class="assist-pinch" d="M52 112 Q64 104 74 114" fill="none" stroke="#8c542e" stroke-width="3"/>';
  if (overlay === 'throat') return '<circle class="assist-throat" cx="214" cy="188" r="8" fill="#f6d77e" opacity=".8"/>';
  if (overlay === 'mirror') return '<rect class="assist-mirror" x="248" y="36" width="36" height="48" rx="16" fill="#e7f2f4" stroke="#6d8b90"/>';
  if (overlay === 'hand-breath') return '<path class="assist-hand" d="M18 150 q10 -8 18 0 q8 -8 16 2" fill="none" stroke="#c98265" stroke-width="3"/>';
  return '';
}

function assistFigureSvg({ pose, overlay = 'none', label = '口形示意图' }) {
  const visual = tongueShapes[pose] ? pose : 'open';
  return articulationMarkup({ visual, overlay, label, nasal: false, aspirated: overlay === 'paper' });
}
```

`articulationMarkup` 使用现在 `articulationSvg` 里的头像路径。`puff` 时嘴唇画得更圆、更鼓。`assistFigureSvg` 必须把 `assistOverlaySvg(overlay)` 插进 SVG。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test assist-ui.test.mjs`

Expected: PASS。

同时打开任意音的发音页，确认原来的「学一学怎么发音」示意图仍在。

- [ ] **Step 5: Commit**

仅在用户要求提交时执行：

```bash
git add public/learning.js assist-ui.test.mjs
git commit -m "让口形示意图支持辅助练习的姿势和工具"
```

---

### Task 4: 辅助中心页面

**Files:**
- Create: `public/assist.js`
- Create: `public/assist.css`
- Modify: `public/index.html`
- Modify: `assist-ui.test.mjs`
- Test: `assist-ui.test.mjs`

**Interfaces:**
- Consumes: `state.library.assist`、`state.library.sounds`、`assistFigureSvg`、`setView`、`pageHeader`、`esc`、`soundLabel`
- Produces:
  - `renderAssist({ tab = 'tricks', soundId = null, fromSound = null } = {})`
  - `tab` 只能是 `tricks` 或 `mouth`
  - `fromSound` 为音名时，返回按钮回到该音页；否则回到首页
  - 离开辅助中心后，口部练习进度清零

- [ ] **Step 1: Write the failing test**

在 `assist-ui.test.mjs` 追加：

```javascript
test('assist center script exposes the page renderer', () => {
  const assistJs = fs.readFileSync(path.join(root, 'public', 'assist.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  assert.match(assistJs, /function renderAssist\(/);
  assert.match(assistJs, /发音辅助/);
  assert.match(assistJs, /发音妙招/);
  assert.match(assistJs, /口部练习/);
  assert.match(assistJs, /我做好了/);
  assert.match(assistJs, /小嘴巴热身好了/);
  assert.match(html, /\/assist\.js/);
  assert.match(html, /\/assist\.css/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test assist-ui.test.mjs`

Expected: FAIL，`public/assist.js` 还不存在。

- [ ] **Step 3: Implement the assist center**

在 `public/index.html` 的 `course.css` 后增加 `<link rel="stylesheet" href="/assist.css">`，在 `sound-sheet.js` 后、`evaluation-ui.js` 前增加 `<script src="/assist.js"></script>`。

`public/assist.js` 实现：

```javascript
let assistReturnSound = null;
let assistTab = 'tricks';
let assistSoundId = null;
let assistTrickIndex = 0;
let assistStepIndex = 0;
let assistMouthIndex = 0;
let assistMouthDone = false;
let assistTimer = 0;

function stopAssistLoop() {
  if (assistTimer) {
    clearInterval(assistTimer);
    assistTimer = 0;
  }
}

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
}

function startAssistLoop(root, frames) {
  stopAssistLoop();
  const figure = root.querySelector('[data-assist-figure]');
  if (!figure || !frames.length) return;
  let index = prefersReducedMotion() ? frames.length - 1 : 0;
  const paint = () => {
    const frame = frames[index];
    figure.innerHTML = assistFigureSvg(frame);
    if (!prefersReducedMotion()) index = (index + 1) % frames.length;
  };
  paint();
  if (!prefersReducedMotion() && frames.length > 1) assistTimer = setInterval(paint, 700);
}

function assistSoundList() {
  return state.library.sounds.filter((sound) => state.library.assist?.sounds?.[sound.id]);
}

function renderAssist({ tab = 'tricks', soundId = null, fromSound = null } = {}) {
  stopAssistLoop();
  assistReturnSound = fromSound;
  assistTab = tab === 'mouth' ? 'mouth' : 'tricks';
  const sounds = assistSoundList();
  assistSoundId = soundId && state.library.assist.sounds[soundId] ? soundId : (assistSoundId || sounds[0]?.id || null);
  const back = fromSound ? 'assist-sound' : 'home';
  setView('assist', `<section class="page assist-page">
    ${pageHeader('发音辅助', back)}
    <div class="assist-tabs" role="tablist">
      <button type="button" role="tab" data-assist-tab="tricks" aria-selected="${assistTab === 'tricks'}">发音妙招</button>
      <button type="button" role="tab" data-assist-tab="mouth" aria-selected="${assistTab === 'mouth'}">口部练习</button>
    </div>
    <div id="assist-body"></div>
    <p class="note">${esc(state.library.assist.disclaimer)}</p>
  </section>`);
  on('#page-back', () => {
    stopAssistLoop();
    assistMouthIndex = 0;
    assistMouthDone = false;
    if (assistReturnSound) renderSound(assistReturnSound);
    else renderHome();
  });
  app.querySelectorAll('[data-assist-tab]').forEach((button) => {
    button.onclick = () => renderAssist({ tab: button.dataset.assistTab, soundId: assistSoundId, fromSound: assistReturnSound });
  });
  if (assistTab === 'mouth') paintAssistMouth();
  else paintAssistTricks();
}
```

`paintAssistTricks()` 按声母、韵母列出全部音。点某个音后显示该音的妙招。默认展示第一条妙招，并按该妙招全部步骤循环；点某一步后只循环这一步。`needsAdult` 为 true 时，家长说明放进 `<details><summary>给家长</summary>`。当前步骤按钮加 `active`。窄屏时先显示音列表，选中后再显示妙招。

示意图区域按下面规则取画面：若当前妙招有 `gif` 字段，并且能加载该图片，则显示 `<img class="assist-gif" alt="">`；否则调用 `startAssistLoop`。第一期内容没有 `gif` 字段，因此实际走示意图动画。口部练习用同一规则。

`paintAssistMouth()` 显示当前动作的标题、孩子短句和动画。未完成时显示「我做好了」；不是第一项时显示「上一个」。点「我做好了」进入下一项。第 8 项完成后设置 `assistMouthDone = true`，显示「小嘴巴热身好了」。页面上不出现麦克风、录音或评分按钮。

`public/assist.css` 至少包含：页签、音列表、妙招卡片、当前步骤高亮。宽屏时音列表和妙招左右排列，窄屏时上下排列。示意图循环时给 `.assist-paper` 加左右轻移，表示纸片被吹动。`prefers-reduced-motion: reduce` 时关闭这些 CSS 动画。

`setView` 会替换页面。`renderAssist` 在重绘前调用 `stopAssistLoop()`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test assist-ui.test.mjs`

Expected: PASS。

- [ ] **Step 5: Commit**

仅在用户要求提交时执行：

```bash
git add public/assist.js public/assist.css public/index.html assist-ui.test.mjs
git commit -m "添加发音辅助中心页面"
```

---

### Task 5: 首页入口和音页跳转

**Files:**
- Modify: `public/app.js`
- Modify: `public/learning.js:135-151`
- Modify: `assist-ui.test.mjs`
- Test: `assist-ui.test.mjs`

**Interfaces:**
- Consumes: `renderAssist({ tab, soundId, fromSound })`
- Produces:
  - 首页始终有按钮 `#open-assist`，文字「发音辅助」，说明「妙招和口部练习」
  - 音页有按钮 `#sound-assist`，文字「看 {sound.label} 的发音妙招」
  - 从音页进入时调用 `renderAssist({ tab: 'tricks', soundId, fromSound: soundId })`
  - 从首页进入时调用 `renderAssist({ tab: 'tricks' })`

- [ ] **Step 1: Write the failing test**

在 `assist-ui.test.mjs` 追加：

```javascript
test('home and sound pages link to the assist center', () => {
  const appJs = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
  const learningJs = fs.readFileSync(path.join(root, 'public', 'learning.js'), 'utf8');
  assert.match(appJs, /id="open-assist"|id='open-assist'|id=\\"open-assist\\"/);
  assert.match(appJs, /发音辅助/);
  assert.match(appJs, /妙招和口部练习/);
  assert.match(learningJs, /sound-assist/);
  assert.match(learningJs, /的发音妙招/);
  assert.match(learningJs, /renderAssist\(/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test assist-ui.test.mjs`

Expected: FAIL，首页和音页还没有这些入口。

- [ ] **Step 3: Add the two entry points**

在 `public/app.js` 的 `renderHome()` 里，`home-tiles` 中增加不受 `paintHomePractice()` 覆盖的入口。不要把这个按钮写进 `#home-more`，因为那里会按是否选音重绘。

```javascript
      <div class="home-tiles">
        <div id="daily-review-slot">${dailyReviewHtml()}</div>
        <nav id="home-more" aria-label="其他练习"></nav>
        <button type="button" class="home-tile tone-3" id="open-assist">
          <span class="home-tile-picture" aria-hidden="true">🪞</span>
          <strong>发音辅助</strong>
          <span>妙招和口部练习</span>
        </button>
      </div>
```

在 `paintHomePractice()` 末尾或 `renderHome()` 绑定返回之后增加：

```javascript
  on('#open-assist', () => renderAssist({ tab: 'tricks' }));
```

在 `public/learning.js` 的 `renderSound` 中，把跳转按钮放在讲解面板后面：

```javascript
    <div class="panel guide-panel">
      <h2>学一学怎么发音</h2>
      ${guideHtml(soundId)}
    </div>
    <button type="button" class="secondary wide" id="sound-assist">看 ${esc(sound.label)} 的发音妙招</button>
    ${lessonsHtml(soundId, level)}
    ${soundSheetHtml(soundId)}
```

并在 `bindGuide(app);` 之后绑定：

```javascript
  on('#sound-assist', () => renderAssist({ tab: 'tricks', soundId, fromSound: soundId }));
```

音页不要展开妙招正文，也不要放口部练习入口。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test assist-ui.test.mjs assist.test.mjs`

Expected: PASS。

- [ ] **Step 5: Commit**

仅在用户要求提交时执行：

```bash
git add public/app.js public/learning.js assist-ui.test.mjs
git commit -m "从首页和发音页进入发音辅助"
```

---

### Task 6: 说明文档和页面验收

**Files:**
- Modify: `README.md`
- Test: `assist.test.mjs`、`assist-ui.test.mjs`

**Interfaces:**
- Consumes: 已完成的辅助中心
- Produces: README 中的使用说明，以及浏览器里可走通的入口

- [ ] **Step 1: Update README**

在 README「使用顺序」第 1 段后增加：

```markdown
首页还有「发音辅助」。里面分成「发音妙招」和「口部练习」。妙招按声母、韵母查看家庭诱导办法，示意图会循环示范口形、舌头和家长辅助动作。口部练习依次做吹气、鼓腮、抿紧嘴唇、咧嘴笑、伸舌、抬舌尖、舌头左右摆、张嘴闭嘴，不录音、不评分。打开某个音时，可以点「看这个音的发音妙招」直接进入该音。这些办法只供家庭练习参考，有持续困难时请咨询言语治疗师。
```

- [ ] **Step 2: Run automated tests**

Run: `node --test assist.test.mjs assist-ui.test.mjs`

Expected: PASS。

再运行：`npm test`

Expected: 现有测试不被这次改动破坏。若有失败，先确认是否来自工作区里原来就未完成的其他改动，再决定是否属于本计划。

- [ ] **Step 3: Verify in the browser**

如果本地服务已在运行，打开网页；否则按 README 启动后再打开。

逐项确认：

1. 首页始终能看到「发音辅助」。
2. 进入后能切换「发音妙招」和「口部练习」。
3. 打开 g 的音页，点「看 g 的发音妙招」，看到 g 的妙招；返回回到 g 的音页。
4. 点 g 的某一步，示意图停在或循环该步，家长说明含舌尖安全和停止条件。
5. 口部练习能从吹气做到第 8 项，结束后出现「小嘴巴热身好了」，过程中没有录音按钮。
6. 原来的「学一学怎么发音」和开始练习仍可用。

- [ ] **Step 4: Commit**

仅在用户要求提交时执行：

```bash
git add README.md
git commit -m "补充发音辅助的使用说明"
```

---

## Spec Coverage

- 独立辅助中心、两个页签：Task 4
- 首页入口始终显示：Task 5
- 音页只放跳转并回到该音：Task 5、Task 4
- 全部声母韵母妙招和安全文案：Task 1
- 8 个口部练习、不录音不评分：Task 1、Task 4
- 示意图循环、点步骤、减少动态效果、预留 GIF：Task 3、Task 4
- `/api/library` 返回 `assist`：Task 2
- 不改小程序、评分、陪练：Global Constraints，各任务都不改这些文件
- README 和浏览器验收：Task 6
