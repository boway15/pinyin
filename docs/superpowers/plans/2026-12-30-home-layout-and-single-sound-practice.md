# 首页布局优化与单音练习恢复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore unlimited single-sound and per-section sequential group practice while keeping single-word card taps, place Daily Quiz and Pronunciation Assist side by side in a 2-column homepage tile grid, and expose all sounds directly on the homepage with Initial/Final tab switching.

**Architecture:** All changes live in the frontend modules (`public/sound-sheet.js`, `public/app.js`, `public/evaluation-ui.js`, `public/family.css`, `public/hospital.css`) and Node test suites (`node:test`). The backend daily main practice (`card-main.mjs`, `evaluation.mjs`, 256-word ceiling) and `/api/sessions` (which already accepts arbitrary explicit `wordIds` without truncation) stay untouched. Single-sound sequential group slicing and progress persistence are extracted as pure helper functions in `public/sound-sheet.js` so they can be unit-tested directly in `vm` as well as via source/integration checks.

**Tech Stack:** Vanilla ES/browser JavaScript (global scripts loaded by `public/index.html`), CSS Grid, Node.js built-in test runner (`node --test`).

## Global Constraints

- 每日主练维持现有后端逻辑与上限：每个计划音每天 8～64（8 的倍数，默认 32），每组 16 个，4 个计划音最高 256 个词；不修改 `card-main.mjs`、`evaluation.mjs`、`server.mjs`。
- 单个字母练习（整音与分段）不设最高词数上限，按清单顺序覆盖全部字词，默认每组 16 个，支持切换 `[8, 16, 24, 32]`，偏好键为 `soundSheetGroupSize`（不破坏 `practice-quota.js` 的 `practiceGroupDefault = 8` 契约）。
- 单击字词清单里的单个字词卡片时，仍然启动 `type: 'sheet-word'` 单字词训练，练完返回该音清单。
- 单音页练习（`sheet`、`sheet-review`、`sheet-word`）均不修改今日主练（`/api/card-main/progress`）和每日小测（`/api/daily`）的计数。
- 家长中心保持「今天的计划」和「使用设置」，不重新出现「自由练习」「组合多个音」。
- 首页在有训练计划时：顶部「今天的主练」→ 两列宫格（左「每日小测」+ 右「发音辅助」）→ 完整「选一个音」（含声母/韵母切换，计划目标音带角标）。
- 首页在无训练计划时：若有上次选音则显示「接着练」→ 宫格（有今日复习时为「今日复习 + 发音辅助」，无今日复习时「发音辅助」单格横跨整行）→ 完整「选一个音」（含声母/韵母切换）。
- 保留 `public/app.js` 中的 `id="open-assist"`、`发音辅助`、`妙招和口部练习`、`id="daily-review-slot"`、`id="home-sounds"` 以兼容 `assist-ui.test.mjs`。

---

## File Structure

| File | Responsibility |
|---|---|
| `public/sound-sheet.js` | Single-sound group size (`SOUND_SHEET_GROUP_SIZES = [8, 16, 24, 32]`, default `16`), sequential unlimited-length task slicing (`buildSoundSheetGroup`), overview & section continuous practice controls, resume/restart handling, section-scoped practice (`scope`), and single-word tap (`startSoundWord`). |
| `public/app.js` | Load/save `soundSheetGroupSize` pref; render `sheet` group badge (`第 X 组 · 共 Y 组`) in drill topbar; redesign homepage (`renderHome`, `paintHomePractice`, `homeSoundPickerHtml`, `paintHomeSounds`, `syncHomeTilesLayout`) with `#daily-quiz-slot` + `#open-assist` 2-column grid and full homepage sound grid with Initial/Final tabs and plan-target badges. |
| `public/evaluation-ui.js` | Render only「今天的主练」inside `#ev-home`, and render「每日小测」as a `.home-tile` into `#daily-quiz-slot` (calling `syncHomeTilesLayout()` after painting). |
| `public/family.css` | Styles for `.home-tiles.is-single-tile` full-width single tile, `#home-daily-quiz` tile emphasis, homepage `.home-sounds` full `.sound-grid` with `.tabs` and `.sound.is-plan-target` badge. |
| `public/hospital.css` | Compact layout adjustments for `.sound-sheet-size` and `.hospital-section-head` with the restored「练习这一部分」button. |
| `sound-sheet.test.mjs` | New unit test suite (running `public/sound-sheet.js` in `vm`) covering unlimited word lists (>64 words), group size `[8, 16, 24, 32]` defaulting to 16, resume index, section-only scoping, and done/next-group transitions. |
| `sound-card-practice.test.mjs` | Updated behavior & structure tests for single-sound continuous practice + single-word tap + homepage 2-column tile grid + full homepage sound tabs. |
| `daily-card-practice.test.mjs` | Updated homepage test reflecting「每日小测」rendering inside the 2-column `.home-tiles` grid while keeping「今天的主练」and 256-word ceiling intact. |
| `plan-sets.test.mjs` | Updated homepage sound section assertion from「看看这个音」to「选一个音」with 声母/韵母 switching and plan-target marking. |

---

### Task 1: 单音页不限上限的分组逻辑与断点续练（`public/sound-sheet.js` + `public/app.js` 偏好存储）

**Files:**
- Modify: `public/app.js:35-101`（读写 `soundSheetGroupSize` 偏好）
- Modify: `public/app.js:995-1005`（练习页顶栏对 `sheet` 会话也显示 `第 X 组 · 共 Y 组`）
- Modify: `public/sound-sheet.js:1-246`
- Create: `sound-sheet.test.mjs`

**Interfaces:**
- Consumes: `state.soundSheetGroupSize`, `savePrefs()`, `items`, `learningProgress`, `startSession(...)`, `renderSound(soundId)`, `readPracticeProgress()`, `writePracticeProgress()`.
- Produces:
  - `SOUND_SHEET_GROUP_SIZES = [8, 16, 24, 32]`
  - `SOUND_SHEET_GROUP_DEFAULT = 16`
  - `normalizeSoundSheetGroupSize(value) -> number`
  - `soundSheetLimit() -> number`
  - `buildSoundSheetGroup(list, startIndex, groupSize) -> { words, startIndex, nextIndex, nextWordId, remaining, groupIndex, groupCount, done }`
  - `startSoundSheet(soundId, scope = 'all', options = {}) -> Promise`（`options`: `{ restart?: boolean, startIndex?: number }`）
  - `startSoundWord(soundId, wordId) -> Promise`（保持只练单个词 `type: 'sheet-word'`）

- [ ] **Step 1: Write the failing unit tests in `sound-sheet.test.mjs`**

Create `sound-sheet.test.mjs`:

```javascript
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

function loadSoundSheet(overrides = {}) {
  const storage = new Map();
  const started = [];
  const sampleWords = (prefix, count, level = 'word') =>
    Array.from({ length: count }, (_, i) => ({
      id: `${prefix}-${i + 1}`,
      text: `${prefix}${i + 1}`,
      speak: `${prefix}${i + 1}`,
      pinyin: `ga`,
      sound: 'g',
      level,
    }));

  const singles = sampleWords('single', 20, 'syllable');
  const twoWords = sampleWords('two', 70, 'word');
  const allItems = new Map([...singles, ...twoWords].map((w) => [w.id, w]));

  const context = {
    console,
    Math,
    state: {
      soundSheetGroupSize: 16,
      showPinyin: true,
      sessionPlan: null,
      session: null,
      index: 0,
      marksByIndex: {},
      library: {
        syllables: singles,
        words: twoWords,
        hospital: [
          {
            sound: 'g',
            sections: [
              { id: 'single', title: '单字', ids: singles.map((w) => w.id) },
              { id: 'two', title: '双字词', ids: twoWords.map((w) => w.id) },
            ],
          },
        ],
      },
      ...overrides.state,
    },
    items: allItems,
    learningProgress: { items: {}, sounds: {}, review: [] },
    esc: (v) => String(v ?? ''),
    icon: () => '',
    pictureFor: () => '🥁',
    highlightPinyin: (w) => w.pinyin || '',
    highlightWord: (w, t) => t,
    practiceGroupSize: () => 8,
    readPracticeProgress: () => Object.fromEntries(storage),
    writePracticeProgress: (key, val) => {
      if (val) storage.set(key, val);
      else storage.delete(key);
    },
    startSession: (...args) => {
      started.push(args);
      return Promise.resolve();
    },
    currentWord: () => null,
    currentAttempt: () => null,
    renderSound: () => {},
    on: () => {},
    document: { querySelector: () => null, querySelectorAll: () => [] },
    started,
    storage,
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/sound-sheet.js'), 'utf8'), context);
  return context;
}

test('single sound group sizes support 8/16/24/32 and default to 16', () => {
  const ctx = loadSoundSheet({ state: { soundSheetGroupSize: undefined } });
  assert.deepEqual([...ctx.SOUND_SHEET_GROUP_SIZES], [8, 16, 24, 32]);
  assert.equal(ctx.soundSheetLimit(), 16);
  assert.equal(ctx.normalizeSoundSheetGroupSize(8), 8);
  assert.equal(ctx.normalizeSoundSheetGroupSize(24), 24);
  assert.equal(ctx.normalizeSoundSheetGroupSize(32), 32);
  assert.equal(ctx.normalizeSoundSheetGroupSize(64), 16);
});

test('single sound practice covers all 90 items with no 64-word ceiling', () => {
  const ctx = loadSoundSheet();
  const list = ctx.soundSheetList('g', 'all');
  assert.equal(list.length, 90);

  const visited = [];
  let index = 0;
  let groups = 0;
  while (index < list.length) {
    const slice = ctx.buildSoundSheetGroup(list, index, 16);
    groups += 1;
    assert.equal(slice.groupIndex, groups);
    assert.equal(slice.groupCount, 6);
    visited.push(...slice.words.map((w) => w.id));
    index = slice.nextIndex;
  }
  assert.equal(groups, 6);
  assert.equal(visited.length, 90);
  assert.deepEqual(visited, list.map((w) => w.id));
});

test('section practice scopes strictly to the selected section and ignores other sections', () => {
  const ctx = loadSoundSheet({ state: { soundSheetGroupSize: 32 } });
  ctx.startSoundSheet('g', 'two');
  assert.equal(ctx.started.length, 1);
  const [sounds, , wordIds, level, review, , options] = ctx.started[0];
  assert.deepEqual([...sounds], ['g']);
  assert.equal(wordIds.length, 32);
  assert.ok(wordIds.every((id) => id.startsWith('two-')));
  assert.equal(level, 'word');
  assert.equal(review, false);
  assert.equal(options.type, 'sheet');
  assert.equal(options.scope, 'two');
  assert.equal(options.totalCount, 70);
  assert.equal(options.remaining, 38);
  assert.equal(options.groupIndex, 1);
  assert.equal(options.groupCount, 3);
});

test('resuming a sound starts from the saved breakpoint and restart resets to index 0', () => {
  const ctx = loadSoundSheet({ state: { soundSheetGroupSize: 16 } });
  ctx.writeSoundSheetPosition('g', 'all', 'two-5');
  ctx.startSoundSheet('g', 'all');
  assert.equal(ctx.started[0][2][0], 'two-5');
  assert.equal(ctx.started[0][6].groupIndex, 2);

  ctx.startSoundSheet('g', 'all', { restart: true });
  assert.equal(ctx.started[1][2][0], 'single-1');
  assert.equal(ctx.started[1][6].groupIndex, 1);
});

test('tapping one word card still starts a 1-word sheet-word session', () => {
  const ctx = loadSoundSheet();
  ctx.startSoundWord('g', 'two-12');
  assert.equal(ctx.started.length, 1);
  assert.deepEqual([...ctx.started[0][2]], ['two-12']);
  assert.equal(ctx.started[0][6].type, 'sheet-word');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test sound-sheet.test.mjs`
Expected: FAIL (`SOUND_SHEET_GROUP_SIZES` / `buildSoundSheetGroup` / `startSoundSheet` not defined)

- [ ] **Step 3: Persist `soundSheetGroupSize` and show group progress for `sheet` sessions in `public/app.js`**

In `public/app.js`:
1. In `loadPrefs()` (lines 35-61), add `soundSheetGroupSize: [8, 16, 24, 32].includes(Number(raw.soundSheetGroupSize)) ? Number(raw.soundSheetGroupSize) : 16` (and `soundSheetGroupSize: 16` in `defaults`).
2. In `savePrefs()` (lines 90-101), include `soundSheetGroupSize: typeof soundSheetLimit === 'function' ? soundSheetLimit() : (state.soundSheetGroupSize || 16)`.
3. In `renderCard()` (around line 1000), display group metadata for both `card-main` and `sheet`:

```javascript
${(state.sessionPlan?.type === 'card-main' || state.sessionPlan?.type === 'sheet') && state.sessionPlan?.groupCount
  ? `<span class="drill-count">第 ${state.sessionPlan.groupIndex} 组 · 共 ${state.sessionPlan.groupCount} 组</span>`
  : ''}
```

- [ ] **Step 4: Implement unlimited sequential group practice and section scoping in `public/sound-sheet.js`**

Update `public/sound-sheet.js` with:
- Constants and normalizer:
```javascript
var SOUND_SHEET_GROUP_SIZES = [8, 16, 24, 32];
var SOUND_SHEET_GROUP_DEFAULT = 16;

function normalizeSoundSheetGroupSize(value) {
  const size = Number(value);
  return SOUND_SHEET_GROUP_SIZES.includes(size) ? size : SOUND_SHEET_GROUP_DEFAULT;
}
function soundSheetLimit() {
  return normalizeSoundSheetGroupSize(state.soundSheetGroupSize);
}
```
- Pure slicing helper (no total cap):
```javascript
function buildSoundSheetGroup(list, startIndex = 0, groupSize = soundSheetLimit()) {
  const itemsList = Array.isArray(list) ? list : [];
  const size = Math.max(1, Number(groupSize) || SOUND_SHEET_GROUP_DEFAULT);
  const safeStart = Math.max(0, Math.min(Number(startIndex) || 0, itemsList.length));
  const words = itemsList.slice(safeStart, safeStart + size);
  const nextIndex = safeStart + words.length;
  const groupCount = Math.max(1, Math.ceil(itemsList.length / size));
  const groupIndex = Math.min(groupCount, Math.floor(safeStart / size) + 1);
  return {
    words,
    startIndex: safeStart,
    nextIndex,
    nextWordId: nextIndex < itemsList.length ? itemsList[nextIndex].id : null,
    remaining: Math.max(0, itemsList.length - nextIndex),
    groupIndex,
    groupCount,
    done: nextIndex >= itemsList.length,
  };
}
```
- Overview HTML & resume info:
```javascript
function soundSheetHasResume(soundId, scope = 'all') {
  const saved = soundSheetSaved(soundId, scope);
  if (!saved?.wordId) return false;
  return soundSheetList(soundId, scope).some((word) => word.id === saved.wordId);
}
function soundSheetSizeHtml() {
  const limit = soundSheetLimit();
  return `<div class="sound-sheet-size" role="group" aria-label="每组数量">
    <span>每组</span>
    ${SOUND_SHEET_GROUP_SIZES.map((size) => `<button type="button" class="secondary ${limit === size ? 'active' : ''}" data-sheet-limit="${size}">${size} 个</button>`).join('')}
  </div>`;
}
function soundSheetOverviewHtml(soundId) {
  const list = soundSheetList(soundId, 'all');
  const limit = soundSheetLimit();
  const hasResume = soundSheetHasResume(soundId, 'all');
  const resumeIndex = hasResume ? soundSheetResumeIndex(soundId, 'all') : 0;
  const groupCount = Math.max(1, Math.ceil(list.length / limit));
  const startLabel = hasResume
    ? `继续练习（第 ${resumeIndex + 1}/${list.length} 个）`
    : `开始练习（共 ${list.length} 个）`;
  return `<div class="hospital-overview-head">
      <h2>按单字、双字来练</h2>
      <span class="note" data-sheet-count="${esc(soundId)}" data-sheet-scope="all">${soundSheetCountText(soundId)}</span>
    </div>
    <p class="note">可按顺序练完这个音的全部 ${list.length} 个字词（每组 ${limit} 个，共 ${groupCount} 组），也可以直接点下方任意一个字词单独跟读。</p>
    ${soundSheetSizeHtml()}
    <div class="hospital-meter" aria-hidden="true"><span style="width:${list.length ? Math.round(soundSheetCounts(list).practiced / list.length * 100) : 0}%"></span></div>
    <div class="hospital-actions">
      <button type="button" class="primary" id="sound-start">${icon('play')}${esc(startLabel)}</button>
      ${hasResume ? `<button type="button" class="secondary" id="sound-restart">${icon('repeat')}从头再练</button>` : ''}
    </div>`;
}
```
- Section header with restored「练习这一部分」/「继续这一部分」button:
```javascript
<div class="hospital-section-head">
  <div><h2>${i + 1}. ${esc(section.title)}</h2><span class="note" data-sheet-count="${esc(soundId)}" data-sheet-scope="${esc(section.id)}">${soundSheetCountText(soundId, section.id)}</span></div>
  <button type="button" class="secondary" data-sheet-section="${esc(section.id)}">${soundSheetHasResume(soundId, section.id) ? '继续这一部分' : '练习这一部分'}</button>
</div>
```
- `startSoundSheet(soundId, scope = 'all', options = {})`:
```javascript
function startSoundSheet(soundId, scope = 'all', options = {}) {
  const list = soundSheetList(soundId, scope);
  if (!list.length) return;
  const restart = Boolean(options.restart);
  if (restart) writePracticeProgress(soundSheetProgressKey(soundId, scope), null);
  const startIndex = Number.isInteger(options.startIndex)
    ? options.startIndex
    : restart
      ? 0
      : soundSheetResumeIndex(soundId, scope);
  const group = buildSoundSheetGroup(list, startIndex, soundSheetLimit());
  if (!group.words.length) return;
  return startSession([soundId], [], group.words.map((w) => w.id), soundSheetLevel(group.words), false, restart, {
    type: 'sheet',
    soundId,
    scope,
    limit: group.words.length,
    totalCount: list.length,
    nextIndex: group.nextIndex,
    nextWordId: group.nextWordId,
    remaining: group.remaining,
    groupIndex: group.groupIndex,
    groupCount: group.groupCount,
  });
}
```
- Bindings in `bindSoundSheetOverview(soundId)` & `bindSoundSheet(soundId)` & `updateSoundSheetUI()`:
  - `bindSoundSheetOverview(soundId)` binds `#sound-start` -> `startSoundSheet(soundId, 'all')`, `#sound-restart` -> `startSoundSheet(soundId, 'all', { restart: true })`, and `[data-sheet-limit]` -> updates `state.soundSheetGroupSize`, calls `savePrefs()`, and calls `updateSoundSheetUI()`.
  - `updateSoundSheetUI()` re-renders `#sound-sheet-overview` via `soundSheetOverviewHtml(soundId)` and **immediately calls `bindSoundSheetOverview(soundId)`** so handlers survive `refreshLearningProgress()`, and updates each `[data-sheet-section]` button label (`继续这一部分` / `练习这一部分`).
  - `bindSoundSheet(soundId)` binds `[data-sheet-section]` -> `startSoundSheet(soundId, button.dataset.sheetSection)` (fixing the old missing-scope bug!) and keeps `[data-sheet-word]` -> `startSoundWord(soundId, button.dataset.sheetWord)` (1-word session).
- Done screen in `soundSheetDoneHtml(plan)` & `bindSoundSheetDone()`:
```javascript
function soundSheetDoneHtml(plan) {
  let message;
  let label;
  if (plan.type === 'sheet-review') {
    if (plan.remaining?.length) {
      message = `还有 ${plan.remaining.length} 个需要复习，可以稍后再练。`;
      label = '继续复习';
    } else {
      message = '这一组复习完成啦！可以返回练习清单继续练习。';
      label = '返回练习清单';
    }
  } else if (plan.remaining > 0) {
    const scopeName = plan.scope && plan.scope !== 'all' ? soundSheetScopeTitle(plan.soundId, plan.scope) : '这个音';
    message = `${scopeName}第 ${plan.groupIndex} 组练完了（共 ${plan.groupCount} 组），还剩 ${plan.remaining} 个。`;
    label = '继续下一组';
  } else {
    const scopeName = plan.scope && plan.scope !== 'all' ? soundSheetScopeTitle(plan.soundId, plan.scope) : '这个音';
    message = `${scopeName}的全部 ${plan.totalCount || ''} 个字词都练完啦！`;
    label = '从头再练';
  }
  return `<div class="round-choice"><p>${esc(message)}</p><div class="round-choice-actions"><button class="primary" id="sheet-next">${icon('play')}${esc(label)}</button><button class="secondary" id="sheet-rest">🐰 返回清单</button></div></div>`;
}
function bindSoundSheetDone() {
  const plan = state.sessionPlan;
  if (!plan || !['sheet', 'sheet-review'].includes(plan.type)) return;
  on('#sheet-rest', () => renderSound(plan.soundId));
  on('#sheet-next', () => {
    if (plan.type === 'sheet-review') {
      if (plan.remaining?.length) startSoundSheetReview(plan.soundId, plan.remaining);
      else renderSound(plan.soundId);
    } else if (plan.remaining > 0) {
      startSoundSheet(plan.soundId, plan.scope || 'all', { startIndex: plan.nextIndex });
    } else {
      startSoundSheet(plan.soundId, plan.scope || 'all', { restart: true });
    }
  });
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test sound-sheet.test.mjs practice-quota.test.mjs`
Expected: PASS (all unit tests in `sound-sheet.test.mjs` and `practice-quota.test.mjs` pass)

- [ ] **Step 6: Commit**

```bash
git add public/sound-sheet.js public/app.js sound-sheet.test.mjs
git commit -m "feat: restore unlimited single-sound and section sequential practice"
```

---

### Task 2: 首页两列宫格布局（每日小测 + 发音辅助）

**Files:**
- Modify: `public/app.js:820-859`（`renderHome`、`paintHomePractice`、新增 `syncHomeTilesLayout`）
- Modify: `public/evaluation-ui.js:2169-2250`（`bindEvaluationHome` 仅在 `#ev-home` 渲染今天的主练，将每日小测渲染为宫格磁贴 `#home-daily-quiz` 到 `#daily-quiz-slot`）
- Modify: `public/family.css:130-165`（`#daily-quiz-slot`、`.home-tiles.is-single-tile` 样式）
- Modify: `daily-card-practice.test.mjs`

**Interfaces:**
- Consumes: `renderDailyPractice()`, `renderAssist({ tab: 'tricks' })`, `dailyReviewHtml()`, `evPrepareGesture()`.
- Produces:
  - `#daily-quiz-slot` DOM slot inside `.home-tiles`
  - `window.syncHomeTilesLayout()` — checks visible tiles inside `.home-tiles` and toggles `.is-single-tile` when only one tile is visible so there is never an empty half-row.

- [ ] **Step 1: Update `daily-card-practice.test.mjs` to assert the new 2-column tile grid placement for Daily Quiz**

Update `daily-card-practice.test.mjs` lines 13-18 and lines 49-54:

```javascript
test('planned home starts with card practice, then places daily quiz in the tile grid', () => {
  assert.match(ui, /今天的主练/);
  assert.match(ui, /每日小测/);
  assert.match(ui, /cardMain/);
  assert.match(ui, /daily-quiz-slot/);
  assert.match(ui, /home-tile/);
  assert.doesNotMatch(ui, /今天的练习 · 约 10～15 分钟/);
});

test('main-practice shortage is shown on the child home and parent plan', () => {
  const home = ui.slice(ui.indexOf('if (plan && cardMain)'), ui.indexOf('if (quizSlot)'));
  assert.match(home, /item\.shortage/);
  const editor = ui.slice(ui.indexOf('function evPlanEditor'), ui.indexOf('function evBindPlanEditor'));
  assert.match(editor, /shortage/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test daily-card-practice.test.mjs`
Expected: FAIL (`daily-quiz-slot` not found in `public/evaluation-ui.js`)

- [ ] **Step 3: Update `renderHome`, `paintHomePractice`, and add `syncHomeTilesLayout` in `public/app.js`**

In `public/app.js`:
1. In `renderHome()` (around lines 839-852), place `#daily-quiz-slot`, `#daily-review-slot`, and `#open-assist` inside `.home-tiles`:

```html
      ${evaluationHomeHtml()}
      <div id="home-primary"></div>
      <div class="home-tiles" id="home-tiles">
        <div id="daily-quiz-slot"></div>
        <div id="daily-review-slot">${dailyReviewHtml()}</div>
        <button type="button" class="home-tile tone-3" id="open-assist">
          <span class="home-tile-picture" aria-hidden="true">🪞</span>
          <strong>发音辅助</strong>
          <span>妙招和口部练习</span>
        </button>
      </div>
      <section class="home-sounds" id="home-sounds" aria-label="选一个音"></section>
      <div class="home-tiles home-parent-tiles" id="home-parent"></div>
```

2. Add `syncHomeTilesLayout()`:
```javascript
function syncHomeTilesLayout() {
  const grid = document.querySelector('#home-tiles');
  if (!grid) return;
  const visible = grid.querySelectorAll('.home-tile').length;
  grid.classList.toggle('is-single-tile', visible <= 1);
}
```
3. In `paintHomePractice(data = {})`:
   - When `hasPlan`: clear `#home-primary` and `#daily-review-slot` (do NOT render a redundant `#pick-sound` tile).
   - When `!hasPlan`: render `homeHeroHtml(selected)` into `#home-primary` ONLY when `selected.length > 0` (when `selected.length === 0`, leave `#home-primary` empty since all sounds are already visible right below); keep `#daily-review-slot` populated by `dailyReviewHtml()`.
   - Call `syncHomeTilesLayout()` after updating slots.
4. Also call `syncHomeTilesLayout()` inside `updateLearningProgressUI()` in `public/course.js` right after updating `#daily-review-slot`.

- [ ] **Step 4: Move Daily Quiz into `#daily-quiz-slot` in `public/evaluation-ui.js`**

In `public/evaluation-ui.js` (`bindEvaluationHome`, lines 2194-2249):
- Replace `quizCard()` with `quizTileHtml()`:
```javascript
      const quizTileHtml = () => {
        const { quizDone, total, spoken, skipped } = quizStats();
        const note = quizDone
          ? `已完成 · 共 ${total} 个`
          : `说过 ${spoken} · 跳过 ${skipped} · 共 ${total}`;
        return `<button type="button" class="home-tile tone-1" id="home-daily-quiz" data-home="daily">
  <span class="home-tile-picture" aria-hidden="true">📝</span>
  <strong>每日小测</strong>
  <span>${note}</span>
</button>`;
      };
```
- Render only「今天的主练」in `root.innerHTML` (`#ev-home`), and render `quizTileHtml()` into `const quizSlot = document.querySelector('#daily-quiz-slot')` whenever `plan` exists (clear `quizSlot` when `!plan` or on error):
```javascript
      if (plan && cardMain) {
        const sounds = cardMain.sounds || [];
        const cardDone = sounds.every((item) => item.done >= item.total);
        const cardStarted = sounds.some((item) => item.done > 0);
        const targets = (plan.targets || []).filter(Boolean).map(evTargetLabel).join('、');
        html += `<div class="ev-card ev-home-card">
  <div class="home-hero home-hero-static">
    <span class="home-hero-copy">
      <span class="ev-tag">今天的主练</span>
      <strong>${cardDone ? '今天的主练完成啦' : '一起动动小嘴巴吧'}</strong>
      <span>${targets ? `今天练 ${evE(targets)}` : ''}</span>
    </span>
  </div>
  ${sounds.map((item) => `<p>${evE(evTargetLabel(item.sound))} · 已练 ${item.done} / ${item.total} · 第 ${item.groupIndex} 组 / 共 ${item.groupCount} 组${item.shortage ? ` · ${evE(item.shortage)}` : ''}</p>`).join('')}
  <button class="primary wide ev-big" data-home="card-main">${cardDone ? '看看今天的主练' : cardStarted ? '继续今天的主练' : '开始主练'}</button>
</div>`;
      }
      root.innerHTML = html + evEnvironment();
      const quizSlot = document.querySelector('#daily-quiz-slot');
      if (quizSlot) {
        quizSlot.innerHTML = plan ? quizTileHtml() : '';
        const quizBtn = quizSlot.querySelector('[data-home="daily"]');
        if (quizBtn) {
          quizBtn.onclick = () => {
            if (!valid()) return;
            evPrepareGesture();
            renderDailyPractice();
          };
        }
      }
      if (parentRoot) parentRoot.innerHTML = '';
      paintPractice(data);
      if (typeof syncHomeTilesLayout === 'function') syncHomeTilesLayout();
```

- [ ] **Step 5: Add `.home-tiles` slot and single-tile CSS in `public/family.css`**

In `public/family.css` around line 136:
```css
#daily-quiz-slot:empty, #daily-review-slot:empty { display: none; }
#daily-quiz-slot:not(:empty), #daily-review-slot:not(:empty) { display: contents; }
.home-tiles.is-single-tile .home-tile {
  grid-column: 1 / -1;
  min-height: 88px;
  flex-direction: row;
  align-items: center;
  justify-content: flex-start;
  gap: 12px;
  padding: 14px 16px;
}
.home-tiles.is-single-tile .home-tile-picture { margin-bottom: 0; flex: none; }
.home-tiles.is-single-tile strong { flex: none; }
.home-tiles.is-single-tile span:last-child { margin-left: auto; text-align: right; }
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `node --test daily-card-practice.test.mjs assist-ui.test.mjs`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add public/app.js public/course.js public/evaluation-ui.js public/family.css daily-card-practice.test.mjs
git commit -m "feat: place daily quiz and pronunciation assist in a 2-column homepage tile grid"
```

---

### Task 3: 首页全量展开「选一个音」并支持声母/韵母切换

**Files:**
- Modify: `public/app.js:693-791`（用 `homeSoundPickerHtml()` 替换原 6 个音的 `homeSoundPeekHtml()`，在 `paintHomeSounds()` 中绑定 `data-kind` 声母/韵母切换与全量 `data-sound` 点击）
- Modify: `public/family.css:158-165`（全量首页选音区 `.home-sounds`、`.sound.is-plan-target` 与 `.sound-plan-badge` 样式）
- Modify: `public/hospital.css:14-35`（确认单音页 `.hospital-section-head` 与 `.sound-sheet-size` 在桌面和手机端的排版）
- Modify: `plan-sets.test.mjs`
- Modify: `sound-card-practice.test.mjs`

**Interfaces:**
- Consumes: `state.library.sounds`, `state.homeKind`, `homePlanTargets`, `soundPictures`, `soundLabel(sound)`, `soundCountHtml(soundId)`, `renderSound(soundId)`.
- Produces:
  - `homeSoundPickerHtml()` — renders heading「选一个音」、subtitle、声母/韵母 tabs (`role="tablist"`, `data-kind="initial"` / `data-kind="final"`), and full `.sound-grid` with `data-sound`, `data-mastery`, and `.is-plan-target` + `今日计划` badge for sounds in `homePlanTargets`.
  - `paintHomeSounds()` — renders `homeSoundPickerHtml()`, binds `[data-kind]` to update `state.homeKind` and re-paint in place, binds `[data-sound]` to open `renderSound(id)` with `soundOrigin = 'home'`.

- [ ] **Step 1: Update `plan-sets.test.mjs` and `sound-card-practice.test.mjs` with the new assertions**

Update `plan-sets.test.mjs` lines 34-42:
```javascript
test('child home exposes all sounds with initial/final tabs and keeps daily main + quiz', () => {
  const sounds = app.slice(app.indexOf('function homeSoundPickerHtml'), app.indexOf('function paintHomePractice'));
  assert.match(sounds, /选一个音/);
  assert.match(sounds, /data-kind="initial"/);
  assert.match(sounds, /data-kind="final"/);
  assert.match(sounds, /homePlanTargets/);
  assert.match(ui, /今天的主练/);
  assert.match(ui, /每日小测/);
  assert.match(ui, /说过/);
  assert.match(ui, /跳过/);
});
```

Update `sound-card-practice.test.mjs`:
```javascript
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const sheet = fs.readFileSync(path.join(root, 'public', 'sound-sheet.js'), 'utf8');
const course = fs.readFileSync(path.join(root, 'public', 'course.js'), 'utf8');
const rewards = fs.readFileSync(path.join(root, 'public', 'rewards.js'), 'utf8');
const coach = fs.readFileSync(path.join(root, 'public', 'coach.js'), 'utf8');

test('child home shows all sounds with initial/final tabs and removes separate "all" redirect', () => {
  const sounds = app.slice(app.indexOf('function homeSoundPickerHtml'), app.indexOf('function paintHomePractice'));
  assert.match(sounds, /选一个音/);
  assert.match(sounds, /data-kind="initial"/);
  assert.match(sounds, /data-kind="final"/);
  assert.match(sounds, /sound-grid/);
  assert.doesNotMatch(sounds, /pick-sound-more/);
  assert.match(sounds, /is-plan-target/);
});

test('sound page supports unlimited sequential practice, section practice, and single-word tap', () => {
  assert.match(sheet, /SOUND_SHEET_GROUP_SIZES = \[8, 16, 24, 32\]/);
  assert.match(sheet, /id="sound-start"/);
  assert.match(sheet, /data-sheet-section=/);
  assert.match(sheet, /data-sheet-limit=/);
  assert.match(sheet, /function startSoundWord\(soundId, wordId\)/);
  assert.match(sheet, /startSoundWord\(soundId, button\.dataset\.sheetWord\)/);
  assert.doesNotMatch(sheet, /sampleSoundWords/);
  assert.doesNotMatch(sheet, /practiceSoundQuota/);
});

test('one tapped word is still a 1-word session that returns to the sound page', () => {
  const start = sheet.slice(sheet.indexOf('function startSoundWord'), sheet.indexOf('function startSoundSheetReview'));
  assert.match(start, /\[wordId\]/);
  assert.match(start, /type: 'sheet-word'/);
  assert.match(rewards, /sheet-word/);
  assert.match(app, /sheet-word/);
  assert.match(coach, /COACH_TYPES[\s\S]*'sheet-word'/);
});

test('lesson words step opens the word list instead of a random task', () => {
  assert.match(course, /stage === 'words'[\s\S]*renderSound\(soundId\)/);
  assert.doesNotMatch(course, /stage === 'words'\) startSoundSheet/);
  assert.match(course, /next\?\.id === 'words'\) renderSound\(plan\.soundId\)/);
});

test('parent center keeps only today plan and usage settings', () => {
  const parent = app.slice(app.indexOf('function renderParent'), app.indexOf('function renderDemos'));
  assert.match(parent, /今天的计划|evaluationParentHtml/);
  assert.match(parent, /<h2>使用设置<\/h2>/);
  assert.doesNotMatch(parent, /<h2>自由练习<\/h2>/);
  assert.doesNotMatch(parent, /每个音这次练/);
  assert.doesNotMatch(parent, /组合多个音/);
  assert.doesNotMatch(parent, /id="sound-quota"/);
  assert.doesNotMatch(parent, /id="start-multi"/);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plan-sets.test.mjs sound-card-practice.test.mjs`
Expected: FAIL (`homeSoundPickerHtml` not found, `pick-sound-more` still present)

- [ ] **Step 3: Implement `homeSoundPickerHtml()` and update `paintHomeSounds()` in `public/app.js`**

Replace `homeSoundPeekHtml()` and `paintHomeSounds()` in `public/app.js`:

```javascript
function homeSoundPickerHtml() {
  const sounds = state.library.sounds.filter((s) => s.kind === state.homeKind);
  const planSet = new Set(homePlanTargets);
  return `<div class="home-sounds-head">
      <h2>选一个音</h2>
    </div>
    <p class="note">点一个音，可以按组练完这个音，也可以点单个字词跟读。</p>
    <div class="tabs home-sound-tabs" role="tablist" aria-label="拼音分类">
      <button type="button" role="tab" aria-selected="${state.homeKind === 'initial'}" class="tab ${state.homeKind === 'initial' ? 'active' : ''}" data-kind="initial">声母</button>
      <button type="button" role="tab" aria-selected="${state.homeKind === 'final'}" class="tab ${state.homeKind === 'final' ? 'active' : ''}" data-kind="final">韵母</button>
    </div>
    <div class="sound-grid home-sound-grid">
      ${sounds.map((s, i) => {
        const isPlan = planSet.has(s.id);
        return `<button type="button" class="sound tone-${i % 4} ${isPlan ? 'is-plan-target' : ''}" data-sound="${esc(s.id)}" aria-label="练习 ${esc(soundLabel(s))}">
          ${isPlan ? '<span class="sound-plan-badge">今日计划</span>' : ''}
          <span class="sound-picture" aria-hidden="true">${soundPictures[s.id] || '🌼'}</span>
          <span class="sound-label">${esc(s.label)}</span>
          <span class="sound-count" data-mastery="${esc(s.id)}">${soundCountHtml(s.id)}</span>
        </button>`;
      }).join('')}
    </div>`;
}

function paintHomeSounds() {
  const root = document.querySelector('#home-sounds');
  if (state.view !== 'home' || !root) return;
  root.innerHTML = homeSoundPickerHtml();
  root.querySelectorAll('[data-kind]').forEach((b) => {
    b.onclick = () => {
      if (state.homeKind === b.dataset.kind) return;
      state.homeKind = b.dataset.kind;
      paintHomeSounds();
    };
  });
  root.querySelectorAll('[data-sound]').forEach((b) => {
    b.onclick = () => { unlockAudio(); soundOrigin = 'home'; renderSound(b.dataset.sound); };
  });
}
```

Also ensure `child-home` container width accommodates the full sound grid cleanly (or adjust `.home-sound-grid` columns in `public/family.css` so 5 columns on desktop / 4 on tablet / 3 on mobile fit comfortably within `.child-home`'s `720px` max-width!).

- [ ] **Step 4: Style the full homepage sound grid and plan-target badge in `public/family.css`**

In `public/family.css`, replace `.home-sound-row` rules with:
```css
.home-sounds { margin: 8px 0 18px; }
.home-sounds-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 6px; }
.home-sounds-head h2 { margin: 0; font-size: 20px; }
.home-sound-tabs { margin: 12px auto 16px; }
.home-sound-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
.home-sound-grid .sound { position: relative; min-height: 118px; border-radius: 22px; padding: 14px 6px 10px; }
.home-sound-grid .sound-label { font-size: 28px; }
.home-sound-grid .sound.is-plan-target { border-color: var(--green); box-shadow: 0 3px 0 #596d3838; }
.sound-plan-badge {
  position: absolute;
  top: 6px;
  right: 6px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--green);
  color: #fff9e9;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.4;
}
@media (max-width: 699px) {
  .home-sound-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .home-sound-grid .sound { min-height: 108px; }
}
```

- [ ] **Step 5: Run full test suite to verify everything passes**

Run: `npm test`
Expected: PASS across all test files (including `sound-sheet.test.mjs`, `sound-card-practice.test.mjs`, `daily-card-practice.test.mjs`, `plan-sets.test.mjs`, `assist-ui.test.mjs`, `practice-quota.test.mjs`, `card-main.test.mjs`).

- [ ] **Step 6: Commit**

```bash
git add public/app.js public/family.css plan-sets.test.mjs sound-card-practice.test.mjs
git commit -m "feat: expose full initial/final sound grid directly on homepage"
```

---

### Task 4: 端到端界面走查与回归验证

**Files:**
- Verify: `public/index.html`, `public/app.js`, `public/evaluation-ui.js`, `public/sound-sheet.js`, `public/family.css`, `public/hospital.css`

**Interfaces:**
- Consumes: Tasks 1–3 complete.
- Produces: Verified desktop + mobile visual and functional parity against all acceptance criteria in `docs/superpowers/specs/2026-12-30-home-layout-and-single-sound-practice-design.md`.

- [ ] **Step 1: Run full automated test suite**

Run: `npm test`
Expected: 0 failures.

- [ ] **Step 2: Start local server and manually verify key flows in browser (desktop & mobile width)**

Run: `npm start` (or inspect existing running server) and check:
1. **有训练计划的首页**：顶部「今天的主练」→ 两列宫格（左「每日小测」+ 右「发音辅助」）→ 下方「选一个音」（含「声母 / 韵母」切换，全量平铺，计划音带「今日计划」角标）。
2. **无训练计划的首页**：无「今日复习」时「发音辅助」单格横跨整行不留白；下方「选一个音」可正常切换声母/韵母。
3. **单音整音练习**：打开医院音 `g`（词量 > 64），验证概览显示全量词数（不截断为 64），切换每组 `8 / 16 / 24 / 32`，点「开始练习」进入第 1 组并显示 `第 1 组 · 共 N 组`，练完一组可「继续下一组」或「返回清单」且断点生效。
4. **单音分段练习**：点击任一分段的「练习这一部分」，验证仅抽取该分段字词。
5. **单击字词卡片**：点击清单中任意单个字词卡片，验证仅练这 1 个词且练完返回该音清单，且今日主练组数与每日小测计数未变化。
