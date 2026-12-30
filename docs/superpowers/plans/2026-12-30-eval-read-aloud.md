# 发音评测改为看字朗读 Implementation Plan

> **For agentic workers:** Implement task-by-task. Do not commit unless the user asks.

**Goal:** 发音评测每题直接出示配图、汉字和拼音，孩子先自己读；不认识或没读对时再听这个词的读音并跟读。拿掉看图猜词和长描述提示。新报告写「看字朗读」，已结束的旧报告仍写「自主命名」。

**Architecture:** 服务端继续把第一次自己读记为内部阶段 `naming`，把听提示后的跟读记为 `repeat`，这样报告计分和能力档案不用换字段。`evaluation.mjs` 让第一次未读对直接进入 `repeat`，会话接口始终返回汉字和拼音，并把旧的 `hint` 状态当成 `repeat`。`evaluations.prompt_mode` 区分新旧评测标签。网页 `public/evaluation-ui.js` 按看字朗读重画题目页；`public/shared.js` 按 `promptMode` 切换分享页文案。每日小测独立题继续藏字。

**Tech Stack:** 现有 Node 服务、原生网页脚本、`node --test`、Docker 网页 `http://127.0.0.1:3002`、浏览器验收。

## Global Constraints

- 规格：`docs/superpowers/specs/2026-12-30-eval-read-aloud-design.md`
- 不改每日小测、今天的主练、单音练习和跟读页。每日小测里藏字的独立题保持原样。
- 不重做评测配图，不改评测题库里的目标词、声韵调和题目数量。
- 不改评分算法、录音保存、家长复核规则和微信小程序。第一次自己读仍按现有 `naming` 规则识别，同义词仍记为 `alias`，但不算读对。
- 不保留看图命名作为第二种评测模式。
- 不在第一次自己读时播放这个词的读音。
- 快速初筛、全面筛查、专项深测、复评、独立验证全部改用看字朗读。专项深测结束时的听辨题保持原样。
- 部署后新开始的评测，以及部署时尚未结束、后来做完的评测，使用「看字朗读」标签。已经结束的旧报告、旧分享页仍显示「自主命名」和「示范跟读」。
- 用户没有要求提交时，不要 `git commit`。

## File Structure

| File | Responsibility |
|---|---|
| `evaluation.mjs` | `nextEvalState`、旧 `hint` 归一、会话返回汉字拼音、`prompt_mode`、听提示后直接进入跟读。 |
| `eval-content.mjs` | 欢迎语音改成请孩子读一读，并换新的提示音编号，避免继续播放旧的看图命名语音。 |
| `evaluation.test.mjs` | 锁住新的状态跳转。 |
| `eval-read-aloud-api.test.mjs` | 新开评测返回汉字拼音；点听提示进入跟读；`promptMode` 为 `read`。 |
| `public/evaluation-ui.js` | 题目页、提示按钮、开始/休息/家长说明、报告标签。 |
| `public/shared.js` | 分享页按 `promptMode` 显示看字朗读或自主命名。 |
| `eval-read-aloud-ui.test.mjs` | 评测页和分享页源码断言；每日小测藏字逻辑仍在。 |
| `README.md` | 评测说明改成看字朗读。 |

---

### Task 1: 服务端改为看字朗读会话

**Files:**
- Modify: `evaluation.mjs:36-42`
- Modify: `evaluation.mjs:205-209`
- Modify: `evaluation.mjs:572-608`
- Modify: `evaluation.mjs:709-714`
- Modify: `evaluation.mjs:733-736`
- Modify: `evaluation.mjs:1678-1688`
- Modify: `evaluation.mjs:1827-1831`
- Modify: `evaluation.test.mjs:146-153`
- Create: `eval-read-aloud-api.test.mjs`
- Test: `evaluation.test.mjs`
- Test: `eval-read-aloud-api.test.mjs`

**Interfaces:**
- Consumes: 现有 `states_json` 里的 `naming` / `hint` / `repeat` / `done` / `skipped`；`bank.items` 的 `text`、`pinyin`、`id`。
- Produces:
  - `export function visibleEvalState(state)`：`hint` 返回 `repeat`，空值返回 `naming`，其他原样返回。
  - `export function nextEvalState(state, verdict)`：`visibleEvalState(state) === 'repeat'` 时返回 `done`；`verdict === 'correct'` 时返回 `done`；其余返回 `repeat`。
  - `summary(ev)` 与 `sessionView(ev)` 增加 `promptMode`，值为 `'read'` 或 `'naming'`。
  - `sessionView().current` 在自己读和跟读时都包含 `text`、`pinyin`、`audioId`；不再返回 `hintPrompt`、`hintAudioId`、`namingPrompt`、`namingAudioId`。
  - 新评测 `prompt_mode = 'read'`。启动时已结束且没有该列的旧评测保持 `'naming'`。启动时仍为 `active` 的评测改成 `'read'`。

- [ ] **Step 1: Write the failing unit tests**

把 `evaluation.test.mjs` 里的 `unclear naming goes to hint before imitation` 换成：

```javascript
import { soundEvalStatus, nextEvalState, pendingReviewCount, visibleEvalState } from './evaluation.mjs';

test('legacy hint state is shown as repeat', () => {
  assert.equal(visibleEvalState('hint'), 'repeat');
  assert.equal(visibleEvalState('naming'), 'naming');
  assert.equal(visibleEvalState('repeat'), 'repeat');
  assert.equal(visibleEvalState(), 'naming');
});

test('unread or incorrect first reading goes straight to repeat', () => {
  assert.equal(nextEvalState('naming', 'correct'), 'done');
  assert.equal(nextEvalState('naming', 'alias'), 'repeat');
  assert.equal(nextEvalState('naming', 'uncertain'), 'repeat');
  assert.equal(nextEvalState('naming', 'substitution'), 'repeat');
  assert.equal(nextEvalState('hint', 'uncertain'), 'done');
  assert.equal(nextEvalState('repeat', 'substitution'), 'done');
});
```

- [ ] **Step 2: Run the unit tests and confirm they fail**

Run: `node --test evaluation.test.mjs`

Expected: FAIL，`visibleEvalState` 未导出，且 `nextEvalState('naming', 'alias')` 仍得到 `'hint'`。

- [ ] **Step 3: Write the failing API test**

创建 `eval-read-aloud-api.test.mjs`：

```javascript
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

async function withServer(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-read-'));
  const port = 25000 + Math.floor(Math.random() * 2000);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root, stdio: 'ignore',
    env: {
      ...process.env, DATA_DIR: dataDir, PORT: String(port), PREPARE_AUDIO: '0', PRELOAD_RECOGNITION: '0',
      MULTI_FAMILY: '0', APP_TIMEZONE: 'Asia/Shanghai',
    },
  });
  t.after(async () => {
    const closed = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await closed;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* starting */ }
    if (i === 79) throw new Error('server did not start');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const request = async (url, { method = 'GET', body } = {}) => {
    const res = await fetch(base + url, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    });
    return { status: res.status, body: await res.json() };
  };
  await request('/api/family/consent', { method: 'POST', body: { consent: true } });
  return { request };
}

test('new evaluation session shows text and hint jumps to repeat', async (t) => {
  const { request } = await withServer(t);
  const started = await request('/api/evaluations', { method: 'POST', body: { type: 'quick' } });
  assert.equal(started.status, 200);
  assert.equal(started.body.promptMode, 'read');
  assert.equal(started.body.current.state, 'naming');
  assert.equal(typeof started.body.current.text, 'string');
  assert.ok(started.body.current.text.length > 0);
  assert.equal(typeof started.body.current.pinyin, 'string');
  assert.ok(started.body.current.pinyin.length > 0);
  assert.equal(started.body.current.audioId, started.body.current.id);
  assert.equal(started.body.current.hintPrompt, undefined);
  assert.equal(started.body.current.namingPrompt, undefined);
  assert.equal(started.body.prompts.welcome.text.includes('看图片'), false);
  assert.equal(started.body.prompts.welcome.text.includes('读一读'), true);

  const hinted = await request(`/api/evaluations/${started.body.id}/action`, {
    method: 'POST', body: { action: 'unknown', itemId: started.body.current.id },
  });
  assert.equal(hinted.status, 200);
  assert.equal(hinted.body.evaluation.current.id, started.body.current.id);
  assert.equal(hinted.body.evaluation.current.state, 'repeat');
  assert.equal(hinted.body.evaluation.current.text, started.body.current.text);
});
```

- [ ] **Step 4: Run the API test and confirm it fails**

Run: `node --test eval-read-aloud-api.test.mjs`

Expected: FAIL，当前会话在 `naming` 时不返回 `text`，`promptMode` 也不存在。

- [ ] **Step 5: Implement the server state machine and session payload**

在 `evaluation.mjs` 把状态函数改成：

```javascript
export function visibleEvalState(state) {
  if (state === 'hint') return 'repeat';
  return state || 'naming';
}
export function nextEvalState(state, verdict) {
  if (visibleEvalState(state) === 'repeat') return 'done';
  if (verdict === 'correct') return 'done';
  return 'repeat';
}
```

在 `createEvaluation` 里、`card_quota` 迁移旁边加上：

```javascript
  const evalColumns = db.prepare('PRAGMA table_info(evaluations)').all().map((column) => column.name);
  if (!evalColumns.includes('prompt_mode')) {
    db.exec("ALTER TABLE evaluations ADD COLUMN prompt_mode TEXT NOT NULL DEFAULT 'naming'");
  }
  db.exec("UPDATE evaluations SET prompt_mode = 'read' WHERE status = 'active' AND prompt_mode != 'read'");
```

增加：

```javascript
  function promptModeOf(ev) {
    return ev?.prompt_mode === 'read' ? 'read' : 'naming';
  }
```

`summary(ev)` 增加 `promptMode: promptModeOf(ev)`。

`sessionView` 改成：

```javascript
  function sessionView(ev) {
    const items = parse(ev.items_json, []);
    const states = parse(ev.states_json, {});
    const index = items.findIndex((i) => !['done','skipped'].includes(states[i.id]));
    let current = null;
    if (ev.status === 'active' && index >= 0) {
      const i = items[index];
      const state = visibleEvalState(states[i.id] || 'naming');
      current = {
        id: i.id, index, segment: i.segment || 1, state,
        imageUrl: i.imageUrl || null, emoji: i.emoji || '🌼',
        text: i.text, pinyin: i.pinyin, audioId: i.id,
      };
    }
    const listening = parse(ev.listening_json, []);
    return {
      ...summary(ev), current, segments: bank.segments || [],
      listening: listening.map((q, i) => ({ ...q, index: i })), prompts: bank.prompts || {},
    };
  }
```

创建评测的 INSERT 改为写入 `prompt_mode`：

```javascript
    run(`INSERT INTO evaluations (id, child_id, type, bank_version, engine_version, status, items_json, states_json, targets_json, prompt_mode, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, '{}', ?, 'read', ?, ?)`,
      id, cid, type, String(bank.version || '1'), engine, JSON.stringify(selected), JSON.stringify(targets), now, now);
```

`submitEvaluation` 用可见状态判断步骤：

```javascript
      const state = visibleEvalState(states[item.id] || 'naming');
      const expected = state === 'repeat' ? 'repeat' : 'naming';
```

听提示动作改成：

```javascript
          const state = visibleEvalState(states[item.id] || 'naming');
          let next;
          if (b.action === 'skip') next = 'skipped';
          else if (b.action === 'unknown') next = state === 'naming' ? 'repeat' : 'done';
          else if (b.action === 'repeat') {
            if (state === 'repeat') fail(409, '当前已经是跟读步骤');
            next = 'repeat';
          } else fail(400, '操作无效');
```

分享接口已经通过 `summary(ev)` 带上 `promptMode`，确认 `evaluation: summary(ev)` 没有被拆掉。

第一次录音仍用查询参数 `stage=naming` 调用现有 `evaluateAudio`，不要改 `providers.mjs`。`collectSamples` 继续把第一次 `naming` 记录当作未提示样本，把 `repeat` 当作提示下样本，这样能力档案仍把看字朗读成功算独立读对。

- [ ] **Step 6: Update the welcome prompt audio id**

把 `eval-content.mjs` 的欢迎语改成新编号和新句子，避免旧文件继续播放「看图片」：

```javascript
    welcome: '我们一起来读一读。慢慢说，不着急。',
```

```javascript
    bank.prompts[key] = { id: add({ id: key === 'welcome' ? 'eval-prompt-welcome-read' : `eval-prompt-${key}`, text, pinyin: '', sound: 'b', level: 'guide', evaluation: true, instruction: true }), text };
```

其他提示音编号保持 `eval-prompt-${key}`。

- [ ] **Step 7: Re-run the unit and API tests**

Run: `node --test evaluation.test.mjs eval-read-aloud-api.test.mjs`

Expected: PASS。原有题库、声调、韵母测试继续通过。

- [ ] **Step 8: Commit**

Do not commit unless the user asks.

---

### Task 2: 评测页改成图、汉字、拼音一起出示

**Files:**
- Modify: `public/evaluation-ui.js:51-58`
- Modify: `public/evaluation-ui.js:765`
- Modify: `public/evaluation-ui.js:828-861`
- Modify: `public/evaluation-ui.js:1264-1283`
- Modify: `public/evaluation-ui.js:1301-1308`
- Modify: `public/evaluation-ui.js:1334-1348`
- Modify: `public/evaluation-ui.js:1380-1395`
- Modify: `public/evaluation-ui.js:1635-1641`
- Create: `eval-read-aloud-ui.test.mjs`
- Test: `eval-read-aloud-ui.test.mjs`

**Interfaces:**
- Consumes: Task 1 的 `current.text`、`current.pinyin`、`current.audioId`、`current.state`、`prompts.welcome`。
- Produces: 评测题目页在 `naming` 和 `repeat` 都渲染汉字和拼音；自己读时不播放读音、不显示「再听一遍」；跟读时播放 `audioId` 并显示「再听一遍」。每日小测的 `hideWord` 分支保持原样。

- [ ] **Step 1: Write the failing UI source test**

创建 `eval-read-aloud-ui.test.mjs`：

```javascript
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const ui = fs.readFileSync(path.join(root, 'public/evaluation-ui.js'), 'utf8');
const shared = fs.readFileSync(path.join(root, 'public/shared.js'), 'utf8');

test('evaluation item screen shows picture, text and pinyin for reading aloud', () => {
  assert.match(ui, /evOpen\('evaluation', '读一读'\)/);
  assert.match(ui, /请读一读/);
  assert.match(ui, /听提示/);
  assert.doesNotMatch(ui, /给我一点提示/);
  assert.doesNotMatch(ui, /看图说一说/);
  assert.doesNotMatch(ui, /再想一想/);
  assert.match(ui, /c\.text/);
  assert.match(ui, /c\.pinyin/);
  const itemBlock = ui.slice(ui.indexOf("s.mode === 'evaluation'"), ui.indexOf("const t = d.tasks[s.index]"));
  assert.match(itemBlock, /ev-word/);
  assert.match(itemBlock, /ev-pinyin/);
  assert.doesNotMatch(itemBlock, /hintPrompt/);
});

test('first reading does not offer replay, repeat does', () => {
  const promptFn = ui.slice(ui.indexOf('async function evPlayEvaluationPrompt'), ui.indexOf('function evStar'));
  assert.match(promptFn, /c\.state === 'repeat'/);
  assert.doesNotMatch(promptFn, /namingAudioId/);
  assert.doesNotMatch(promptFn, /hintAudioId/);
  const controls = ui.slice(ui.indexOf('function evControlHtml'), ui.indexOf('function evControls'));
  assert.match(controls, /s\.data\.current\?\.state === 'repeat'/);
  assert.match(controls, /再听一遍/);
});

test('daily independent items still hide the word', () => {
  assert.match(ui, /const hideWord = t\.independent && !s\.prompted && !s\.simple/);
  assert.match(ui, /看看图片，试着自己说一说/);
});

test('parent and intro copy describe reading the written word', () => {
  assert.match(ui, /请孩子看字朗读/);
  assert.match(ui, /继续读一读/);
  assert.match(ui, /一起读一读/);
  assert.match(ui, /看孩子能不能自己把字读清楚/);
});

test('share page source can switch old and new labels', () => {
  assert.match(shared, /promptMode/);
  assert.match(shared, /看字朗读正确率/);
  assert.match(shared, /自主命名正确率/);
});
```

- [ ] **Step 2: Run the UI test and confirm it fails**

Run: `node --test eval-read-aloud-ui.test.mjs`

Expected: FAIL，页面仍是「看图说一说」「给我一点提示」，分享页还没有 `promptMode`。分享页断言会在 Task 3 一起变绿；本任务先让评测页相关断言失败原因明确。

- [ ] **Step 3: Update evaluation prompts and item entry**

把 `EV_PROMPTS.welcome` 改成 `'我们一起来读一读。慢慢说，不着急。'`。

`renderEvaluation` 改成：

```javascript
    const s = evOpen('evaluation', '读一读');
```

`evEnterItem` 保持进入题目。`evPlayEvaluationPrompt` 改成：

```javascript
  async function evPlayEvaluationPrompt(s) {
    evInterrupt(s);
    const c = s.data.current;
    if (!c) return;
    if (c.state !== 'repeat') {
      s.phase = 'idle';
      s.message = '';
      evDraw(s);
      evStartRecording(s);
      return;
    }
    const clips = [{ id: c.audioId || c.id }];
    s.phase = 'prompting';
    s.message = '';
    evDraw(s);
    const seq = s.seq;
    const result = await evPlayClips(s, clips);
    if (!evNow(s, seq)) return;
    if (result.ok) {
      s.repeatHeard = c.id;
      s.heardRepeat = true;
      s.phase = 'idle';
      evStartRecording(s);
    } else {
      s.phase = 'idle';
      s.message = '点「再听一遍」，听一听这个词怎么读。';
      evDraw(s);
    }
  }
```

- [ ] **Step 4: Update evaluation controls, footer and item card**

`evControlHtml` 里评测分支改成：自己读不输出「再听一遍」；只有 `s.data.current?.state === 'repeat'` 时才输出：

```javascript
      if (s.mode === 'evaluation') {
        if (s.data.current?.state === 'repeat') {
          html += `<button class="secondary" data-ev-do="replay">${icon('speaker')}再听一遍</button>`;
        }
```

页脚自己读按钮改成「听提示」：

```javascript
        if (!evGetPending(s)) html += `<button class="text-btn" data-ev-secondary data-ev-do="unknown" ${busy}>${c.state === 'repeat' ? '这个先不跟读' : '听提示'}</button>`;
```

开始页、进度和休息按钮：

```javascript
        <h2>${resumed ? '我们接着上次继续吧' : daily ? '开始今天的练习吧' : d.status !== 'active' ? '我们来玩听一听' : '一起读一读'}</h2>
```

```javascript
        <p class="ev-note">${daily ? `今天的练习：说过 ${Number(d.spoken ?? d.completed) || 0} · 跳过 ${Number(d.skipped) || 0} · 共 ${Number(d.total) || 0}` : `读一读：${Number(d.completed) || 0} / ${Number(d.total) || 0}`}</p>
```

```javascript
        <div class="ev-stack"><button class="primary wide ev-big" data-ev-do="begin">继续读一读</button>
```

评测题目卡改成始终显示汉字和拼音：

```javascript
        const c = d.current;
        const repeat = c.state === 'repeat';
        const prompt = repeat ? EV_PROMPTS.repeat : '请读一读';
        html = `${evEnvironment()}<div class="ev-session-progress"><span>第 ${Number(c.segment) || 1} 小节</span><span>${c.index + 1} / ${d.total}</span></div>
          ${evProgress(d.completed, d.total)}
          <div class="ev-card ev-center ev-task">
            <span class="ev-tag">${repeat ? '听一听，跟着说' : '读一读'}</span>
            ${evPicture({ imageUrl: c.imageUrl, emoji: c.emoji || '🌼' }, true)}
            <h2 class="ev-question">${evE(prompt)}</h2>
            <div class="ev-word">${evE(c.text || '')}</div>
            <div class="ev-pinyin">${evE(c.pinyin || '')}</div>
            <div id="ev-controls" class="ev-controls">${evControlHtml(s)}</div>
          </div>${evFooter(s)}`;
```

删掉「自主命名和语义提示阶段只渲染中性图片，不输出目标词」这句注释和对应的藏字逻辑。不要改后面每日小测的 `hideWord` 分支。

家长中心和独立验证文案：

```javascript
          <p class="ev-note">请在安静的环境中陪孩子看字朗读。请不要提前读出答案。孩子不认识时，再让他听提示后跟读。评测可以随时保存，分几天完成。</p>
```

```javascript
            <div class="ev-option-card"><h3>独立验证</h3><p>用没有练过的材料，看孩子能不能自己把字读清楚。</p><button class="secondary wide" data-start="verify">开始独立验证</button></div>
```

- [ ] **Step 5: Re-run the UI test**

Run: `node --test eval-read-aloud-ui.test.mjs`

Expected: 评测页相关断言通过。`share page source can switch old and new labels` 仍失败，留给 Task 3。每日小测藏字断言通过。

- [ ] **Step 6: Commit**

Do not commit unless the user asks.

---

### Task 3: 报告和分享页区分新旧标签

**Files:**
- Modify: `public/evaluation-ui.js:1659`
- Modify: `public/evaluation-ui.js:1734-1744`
- Modify: `public/evaluation-ui.js:1952-1958`
- Modify: `public/shared.js:84-121`
- Modify: `eval-read-aloud-ui.test.mjs`
- Test: `eval-read-aloud-ui.test.mjs`

**Interfaces:**
- Consumes: Task 1 的 `evaluation.promptMode`，值为 `'read'` 或 `'naming'`。缺省按 `'naming'` 处理，保证旧分享数据仍显示自主命名。
- Produces: 新评测报告、历史列表、家长复核和分享页显示「看字朗读」「看字朗读正确率」「有效朗读」「跟读」。旧评测继续显示「自主命名」「自主命名正确率」「有效自主发音」「示范跟读」。

- [ ] **Step 1: Add the report label assertions**

在 `eval-read-aloud-ui.test.mjs` 追加：

```javascript
test('new reports say reading aloud and old reports keep naming labels', () => {
  assert.match(ui, /promptMode === 'read'/);
  assert.match(ui, /看字朗读正确率/);
  assert.match(ui, /自主命名正确率/);
  assert.match(ui, /有效朗读/);
  assert.match(ui, /有效自主发音/);
  const recordFn = ui.slice(ui.indexOf('function evRecordHtml'), ui.indexOf('function evShareHtml'));
  assert.match(recordFn, /看字朗读/);
  assert.match(recordFn, /自主命名/);
  assert.match(recordFn, /跟读/);
  assert.match(recordFn, /示范跟读/);
});
```

- [ ] **Step 2: Run the test and confirm the new assertions fail**

Run: `node --test eval-read-aloud-ui.test.mjs`

Expected: FAIL，报告和复核仍写死「自主命名」。

- [ ] **Step 3: Switch parent report labels by promptMode**

在 `public/evaluation-ui.js` 增加：

```javascript
  const evReadMode = (evaluation) => evaluation?.promptMode === 'read';
  const evFirstLabel = (evaluation) => evReadMode(evaluation) ? '看字朗读' : '自主命名';
  const evRepeatLabel = (evaluation) => evReadMode(evaluation) ? '跟读' : '示范跟读';
```

历史列表：

```javascript
            <p class="ev-note">${evE(evTime(e.createdAt))} · ${Number(e.completed) || 0}/${Number(e.total) || 0} 题${e.targets?.length ? ` · ${evE(e.targets.join('、'))}` : ''}${e.status === 'completed' && e.accuracy != null ? ` · ${e.promptMode === 'read' ? '朗读正确率' : '自主正确率'} ${evPct(e.accuracy)}` : ''}</p>
```

`evReportSummary` 使用当前报告的 `data.evaluation`：

```javascript
          <div><strong>${evPct(sum.accuracy)}</strong><span>${evReadMode(data.evaluation) ? '看字朗读正确率' : '自主命名正确率'}</span></div>
```

```javascript
        <p class="ev-note">${evReadMode(data.evaluation) ? '有效朗读' : '有效自主发音'} ${Number(sum.scored) || 0} 个，跳过 ${Number(sum.skipped) || 0} 题。建议复评时间：${evE(evTime(r.nextReviewAt) || '2～4 周后')}。</p>
```

```javascript
            <small>${evReadMode(data.evaluation) ? '朗读' : '自主'} ${Number(x.correct) || 0}/${Number(x.scored) || 0}${x.repeatScored ? ` · 跟读 ${Number(x.repeatCorrect) || 0}/${Number(x.repeatScored)}` : ''}</small>
```

`evRecordHtml` 改为接收评测对象：

```javascript
  function evRecordHtml(record, item, evaluation) {
    const url = evUrl(record.audioUrl);
    const current = record.review?.verdict || '';
    const detected = record.effective?.detectedPhoneme || '';
    const target = item.targetSound;
    const stageLabel = record.stage === 'repeat' ? evRepeatLabel(evaluation) : evFirstLabel(evaluation);
    return `<div class="ev-record" data-record="${evE(record.id)}">
      <div class="ev-row"><div><strong>${stageLabel}</strong> ${evVerdict(record.effective)}</div>
```

报告逐词记录改成：

```javascript
          ${entry.records.length ? entry.records.map((r) => evRecordHtml(r, entry.item, s.data.evaluation)).join('') : '<p class="ev-note">没有录音。</p>'}
```

- [ ] **Step 4: Switch share page labels by promptMode**

`public/shared.js` 的 `render` 里：

```javascript
    const readMode = ev.promptMode === 'read';
    const firstLabel = readMode ? '看字朗读' : '自主命名';
    const repeatLabel = readMode ? '跟读' : '示范跟读';
```

```javascript
          <div><strong>${pct(sum.accuracy)}</strong><span>${readMode ? '看字朗读正确率' : '自主命名正确率'}</span></div>
```

```javascript
          return `<div class="ev-report-sound ev-state-${k}"><strong>${esc(s.sound)}</strong><span>${esc(statuses[k])}</span><small>${readMode ? '朗读' : '自主'} ${num(s.correct)}/${num(s.scored)}${s.repeatScored ? ` · 跟读 ${num(s.repeatCorrect)}/${num(s.repeatScored)}` : ''}</small></div>`;
```

```javascript
            <div class="ev-shared-results"><span>${firstLabel}：${verdict(entry.naming)}</span><span>${repeatLabel}：${verdict(entry.repeat)}</span></div>
```

```javascript
              return `<div class="ev-record"><p>${rec.stage === 'repeat' ? repeatLabel : firstLabel} ${verdict(rec.effective)}</p><audio controls preload="none" src="${esc(expected)}" aria-label="播放录音"></audio></div>`;
```

- [ ] **Step 5: Re-run UI tests**

Run: `node --test eval-read-aloud-ui.test.mjs`

Expected: PASS。

- [ ] **Step 6: Commit**

Do not commit unless the user asks.

---

### Task 4: 更新说明并做整库与浏览器验收

**Files:**
- Modify: `README.md:93-97`
- Test: `evaluation.test.mjs`
- Test: `eval-read-aloud-api.test.mjs`
- Test: `eval-read-aloud-ui.test.mjs`

**Interfaces:**
- Consumes: Task 1–3 的会话、页面和报告行为。
- Produces: README 与线上评测流程一致；全量测试通过；浏览器里能完成一题自己读和一题听提示跟读。

- [ ] **Step 1: Update README evaluation copy**

把 `README.md` 中评测说明改成：

```markdown
- **独立验证**：用另一组材料，看孩子能不能自己把字读清楚。

评测时直接出示配图、汉字和拼音，请孩子自己读。家长不要提前读出答案。孩子不认识或没有读对时，可以再听这个词的读音并跟读。报告会区分看字朗读和跟读的结果。评测可以中途保存，之后继续。
```

删掉「同义词只有在仍然包含目标声母……才会记为可接受命名」这一段在新流程中的操作说明；家长复核仍覆盖不确定和各类错误。后面「确认训练计划前，必须先完成这些复核」保留。

- [ ] **Step 2: Run the full test suite**

Run: `npm test`

Expected: 全部通过。若其他测试仍断言评测页「看图说一说」「给我一点提示」或新报告「自主命名正确率」，按本规格改那些断言。每日小测藏字断言不得改掉。

- [ ] **Step 3: Rebuild and verify in the browser**

Run: `docker compose up -d --build`

打开 `http://127.0.0.1:3002/`，用现有孩子档案验收，不要改训练计划，也不要重做每日小测流程：

1. 家长中心打开评测中心，确认说明已改成看字朗读，不要提前读出答案。
2. 开始一次快速初筛。开始页标题是「一起读一读」。进入第一题后，同时看到配图、汉字和拼音，提示是「请读一读」，没有「看看图片，这是什么？」，也没有长描述。
3. 第一题自己读时，系统不播放这个词的读音，页面上没有「再听一遍」。底部按钮是「听提示」。
4. 点「听提示」。页面进入「听一听，跟着说」，播放这个词的读音，并出现「再听一遍」，汉字和拼音仍在。
5. 跟读一题后进入下一题。下一题重新只显示「请读一读」，不自动播放读音。
6. 打开每日小测。若当前有独立题，确认仍然先藏字，提示仍是「看看图片，试着自己说一说」。
7. 若库里还有已结束的旧评测报告，打开后确认仍显示「自主命名正确率」。新做完的评测报告显示「看字朗读正确率」。

- [ ] **Step 4: Commit**

Do not commit unless the user asks.
