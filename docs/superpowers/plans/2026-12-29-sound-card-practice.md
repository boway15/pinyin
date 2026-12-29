# 音卡片练习 Implementation Plan

> **For agentic workers:** Implement task-by-task. Do not commit unless the user asks.

**Goal:** 音卡片改为看发音、自己点字。点一个字只练这一个字，说完回到该音的字词清单。今天的练习保持不变。

**Architecture:** 音页清单继续展示全部字词。点字时用 `startSoundWord(soundId, wordId)` 开一次只含这一个字的练习。首页、家长中心和分步学习不再启动随机抽词任务。`practice-quota.js` 可以留在页面里，但音卡片、组合练习和家长设置不再用它派题。

**Tech Stack:** 现有原生网页脚本、`node --test`、Docker 网页 `http://127.0.0.1:3002`、浏览器验收。

## Global Constraints

- 规格：`docs/superpowers/specs/2026-12-29-sound-card-practice-design.md`
- 不改「今天的练习」的取词、阶段、说过和跳过的计算
- 不改评测、周期、能力档案和阶段进阶
- 点字跟读的记录不计入今天的练习，也不作为进阶依据
- 不改发音辅助、小程序、今日复习、听辨
- 不改「一步一步学」里单音、四声、拼读、短句的固定步骤
- 不删减词库或医院练习单
- 提交仅在用户要求时进行
- 工作区已有其他未提交改动，只改本计划列出的文件
- 验收时不要保存或改动家里当前的训练计划

## File Structure

- Create: `sound-card-practice.test.mjs` — 首页、音页、点字、家长中心的新约定
- Modify: `public/sound-sheet.js` — 去掉随机任务入口，点字只练这一个字
- Modify: `public/course.js` — 「词语」步骤回到字词清单
- Modify: `public/app.js` — 首页、无计划继续、家长中心、单字练习结束回清单
- Modify: `public/rewards.js` — 单字练习说完后回到音页
- Modify: `plan-sets.test.mjs` — 不再要求「自由练习」「额外练习」
- Modify: `practice-quota.test.mjs` — 页面接线不再要求音页和家长中心使用抽词数量
- Modify: `assist-ui.test.mjs` — 有计划时首页不再要求「选一个音」磁贴
- Modify: `README.md` — 改成音卡片看发音、自己点字

---

### Task 1: Failing tests for card practice

**Files:**
- Create: `sound-card-practice.test.mjs`
- Modify: `plan-sets.test.mjs`
- Modify: `practice-quota.test.mjs:118-131`
- Modify: `assist-ui.test.mjs:140-151`

**Interfaces:**
- Consumes: 当前 `public/app.js`、`public/sound-sheet.js`、`public/course.js`
- Produces: 失败测试，约定后续任务要实现的文案和函数名 `startSoundWord`

- [ ] **Step 1: Write the failing test file**

Create `sound-card-practice.test.mjs`:

```js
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

test('planned home keeps today first and opens sounds for looking', () => {
  const paint = app.slice(app.indexOf('function paintHomePractice'), app.indexOf('function renderHome'));
  const sounds = app.slice(app.indexOf('function homeSoundPeekHtml'), app.indexOf('function bindHomePractice'));
  assert.match(sounds, /看看这个音/);
  assert.match(sounds, /想看某个音怎么发，就点这个音。这不会改变今天的练习。/);
  assert.match(sounds, /const ids = \[\.\.\.homePlanTargets, \.\.\.own/);
  assert.doesNotMatch(sounds, /额外练习/);
  assert.match(paint, /if \(hasPlan\) \{\s*primary\.innerHTML = '';\s*more\.innerHTML = '';/);
  assert.doesNotMatch(paint, /if \(hasPlan\) \{[\s\S]*homeTileHtml\('pick-sound'/);
});

test('sound page asks the child to tap one word', () => {
  assert.match(sheet, /function startSoundWord\(soundId, wordId\)/);
  assert.match(sheet, /点一个字或词，就练这一个。/);
  assert.doesNotMatch(sheet, /id="sound-start"/);
  assert.doesNotMatch(sheet, /这次随机练/);
  assert.doesNotMatch(sheet, /data-sound-quota/);
  assert.doesNotMatch(sheet, /data-sheet-limit/);
  assert.doesNotMatch(sheet, /练习这一部分/);
  assert.match(sheet, /startSoundWord\(soundId, button\.dataset\.sheetWord\)/);
});

test('one tapped word is the whole session and returns to the sound page', () => {
  const start = sheet.slice(sheet.indexOf('function startSoundWord'), sheet.indexOf('function startSoundSheetReview'));
  assert.match(start, /wordIds: \[wordId\]|\[wordId\]/);
  assert.match(start, /type: 'sheet-word'/);
  assert.doesNotMatch(start, /sampleSoundWords/);
  assert.doesNotMatch(start, /practiceSoundQuota/);
  assert.match(rewards, /sheet-word/);
  assert.match(app, /sheet-word/);
});

test('lesson words step opens the word list instead of a random task', () => {
  assert.match(course, /stage === 'words'[\s\S]*renderSound\(soundId\)/);
  assert.doesNotMatch(course, /stage === 'words'\) startSoundSheet/);
  assert.match(course, /next\?\.id === 'words'\) renderSound\(plan\.soundId\)/);
});

test('parent center no longer offers a second practice plan', () => {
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

- [ ] **Step 2: Update the older tests that still require the quota plan**

In `plan-sets.test.mjs`, replace the parent and home tests with:

```js
test('parent center keeps today plan and usage settings', () => {
  const parent = app.slice(app.indexOf('function renderParent'), app.indexOf('function renderDemos'));
  const planBlock = ui.slice(ui.indexOf('function evaluationParentHtml'), ui.indexOf('function bindEvaluationParent'));
  assert.match(planBlock, /今天的计划/);
  assert.match(planBlock, /编辑训练计划/);
  assert.doesNotMatch(parent, /<h2>自由练习<\/h2>/);
  assert.doesNotMatch(parent, /每个音这次练/);
  assert.doesNotMatch(parent, /组合多个音/);
  assert.match(parent, /<h2>使用设置<\/h2>/);
});

test('child home marks sound cards as looking at a sound', () => {
  const sounds = app.slice(app.indexOf('function recommendedSounds'), app.indexOf('function paintHomeSounds'));
  assert.match(sounds, /看看这个音/);
  assert.match(sounds, /const ids = \[\.\.\.homePlanTargets, \.\.\.own/);
  assert.match(ui, /说过/);
  assert.match(ui, /跳过/);
});
```

In `practice-quota.test.mjs`, replace `free practice pages use the shared quota helpers` with:

```js
test('quota helpers stay available, but sound cards no longer start a quota task', () => {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const sheet = fs.readFileSync(path.join(root, 'public/sound-sheet.js'), 'utf8');
  assert.match(html, /practice-quota\.js[\s\S]*sound-sheet\.js/);
  assert.match(sheet, /startSoundWord/);
  assert.doesNotMatch(sheet, /sampleSoundWords/);
  assert.doesNotMatch(sheet, /practiceSoundQuota/);
});
```

In `assist-ui.test.mjs`, change the planned-home assertion from requiring the pick-sound tile to:

```js
  assert.doesNotMatch(paint, /if \(hasPlan\) \{[\s\S]*homeTileHtml\('pick-sound'/);
```

Keep the assertion that `id="home-sounds"` still exists.

- [ ] **Step 3: Run the new tests and confirm they fail**

Run: `node --test sound-card-practice.test.mjs plan-sets.test.mjs practice-quota.test.mjs assist-ui.test.mjs`

Expected: FAIL. `sound-card-practice.test.mjs` fails because the pages still say 「额外练习」「自由练习」 and still call `startSoundSheet`.

---

### Task 2: Home and sound page

**Files:**
- Modify: `public/app.js:688-760`
- Modify: `public/sound-sheet.js:120-262`
- Modify: `public/course.js:132-137` and `public/course.js:380-384`

**Interfaces:**
- Consumes: `soundSheetList(soundId)`, `startSession(soundIds, exclude, wordIds, level, review, restart, options)`
- Produces: `startSoundWord(soundId, wordId)` starts one word with plan `{ type: 'sheet-word', soundId, sounds: [soundId] }`

- [ ] **Step 1: Change the home card copy and remove the planned pick-sound tile**

In `homeSoundPeekHtml()` use:

```js
  return `<div class="home-sounds-head">
      <h2>看看这个音</h2>
      <button type="button" class="text-btn" id="pick-sound-more">全部</button>
    </div>
    <p class="note">想看某个音怎么发，就点这个音。这不会改变今天的练习。</p>
```

In `paintHomePractice`, when `hasPlan` is true:

```js
    primary.innerHTML = '';
    more.innerHTML = '';
```

When there is no plan, keep the existing 「选一个音」 hero. Change `#continue` so one or more previously selected sounds open the first sound page:

```js
  on('#continue', () => {
    if (selected.length) renderSound(selected[0]);
  });
```

- [ ] **Step 2: Replace the sound-sheet task controls with a word list**

Replace `soundSheetOverviewHtml` so it no longer shows random count, quota buttons, 「开始练习」 or 「再练一次」:

```js
function soundSheetOverviewHtml(soundId) {
  return `<div class="hospital-overview-head">
      <h2>按单字、双字来练</h2>
      <span class="note" data-sheet-count="${esc(soundId)}" data-sheet-scope="all">${soundSheetCountText(soundId)}</span>
    </div>
    <p class="note">先看单字，再看双字词和三字词。点一个字或词，就练这一个。</p>
    <div class="hospital-meter" aria-hidden="true"><span style="width:${soundSheetList(soundId).length ? Math.round(soundSheetCounts(soundSheetList(soundId)).practiced / soundSheetList(soundId).length * 100) : 0}%"></span></div>`;
}
```

In `soundSheetHtml`:

- Change the note to `点一个字或词，就练这一个。`
- Remove the 「练习这一部分」 button. Keep the section jump buttons.

Add:

```js
function startSoundWord(soundId, wordId) {
  const word = items.get(wordId);
  if (!word) return;
  return startSession([soundId], [], [wordId], word.level === 'syllable' ? 'syllable' : 'word', false, false, {
    type: 'sheet-word', soundId, sounds: [soundId],
  });
}
```

Bind each `[data-sheet-word]` button to `startSoundWord(soundId, button.dataset.sheetWord)`.

Remove `bindSoundSheetOverview` calls that look for `#sound-start`, `#sound-restart`, `[data-sheet-limit]` and `[data-sound-quota]`. `updateSoundSheetUI` may still refresh the practiced count.

Keep `startSoundSheet` only if another caller still needs it. After Task 3, home, lessons and the sound page must not call it.

- [ ] **Step 3: Make the lesson words step open the list**

In `public/course.js` `bindLessons`:

```js
      if (stage === 'words') renderSound(soundId);
      else startLesson(soundId, stage);
```

In `bindRoundDone`, when the next lesson step is words:

```js
      if (next?.id === 'words') renderSound(plan.soundId);
```

- [ ] **Step 4: Run the home, sound-page and lesson tests**

Run: `node --test sound-card-practice.test.mjs`

Expected: the home, sound-page and lesson tests pass. The parent-center test and the return-to-list test may still fail until Tasks 3 and 4.

---

### Task 3: One word returns to the list

**Files:**
- Modify: `public/rewards.js:172-176` and `public/rewards.js:405-418`
- Modify: `public/app.js:1295-1382`

**Interfaces:**
- Consumes: `state.sessionPlan.type === 'sheet-word'`, `practiceReturnSound()`
- Produces: finishing or leaving a `sheet-word` session calls `renderSound(soundId)`

- [ ] **Step 1: Return to the sound page when the single word is finished**

At the start of `advancePractice` in `public/rewards.js`:

```js
function advancePractice(kind = null) {
  if (state.sessionPlan?.type === 'sheet-word' && state.index + 1 >= state.session.words.length) {
    const soundId = state.sessionPlan.soundId;
    const show = () => renderSound(soundId);
    if (kind) showReward(kind, true, '', show);
    else show();
    return;
  }
  if (state.index + 1 >= state.session.words.length) {
    renderDone(false, kind);
    return;
  }
```

If `showReward` returns no duration, call `show()` immediately. Keep the existing reward behavior for every other plan type.

- [ ] **Step 2: Keep the done page from offering another random round**

If a `sheet-word` session still reaches `renderDone`, the primary action is returning to the list:

```js
  if (state.sessionPlan?.type === 'sheet-word') {
    renderSound(state.sessionPlan.soundId);
    return;
  }
```

Put this at the start of `renderDone`, after the coach check. Do not show 「再玩一组」「继续下一组」「再练一次」 for this plan type.

`leavePractice` already returns to `practiceReturnSound()`. Keep `startSoundWord` setting `soundId` so the back button returns to the same sound page.

- [ ] **Step 3: Run the return test**

Run: `node --test sound-card-practice.test.mjs`

Expected: `one tapped word is the whole session and returns to the sound page` passes.

---

### Task 4: Parent center

**Files:**
- Modify: `public/app.js:1435-1458`
- Modify: `public/app.js:1491-1542`

**Interfaces:**
- Consumes: `evaluationParentHtml()`
- Produces: parent page with 「今天的计划」 and 「使用设置」, and no quota or combo controls

- [ ] **Step 1: Remove the free-practice panel and combo practice**

Delete the whole 「自由练习」 settings panel and the 「自由练习：组合多个音」 details block from `renderParent()`.

Leave 「使用设置」 and the existing parent menu.

- [ ] **Step 2: Stop binding removed controls**

Remove the reads and listeners for `#level`, `#limit`, `#sound-quota`, `[data-multi]`, `#clear-selected` and `#start-multi`.

Keep `state.level`, `state.limit`, `state.soundQuota` and `state.selected` in saved preferences if other code still reads them. They must not change what happens when a child taps a word.

Demo management can keep using `state.demoSound`. If `#demos` previously used `state.selected`, fall back to `state.demoSound || 'b'`.

- [ ] **Step 3: Run the parent test**

Run: `node --test sound-card-practice.test.mjs plan-sets.test.mjs`

Expected: PASS for the parent-center assertions.

---

### Task 5: Docs and full verification

**Files:**
- Modify: `README.md:28`

**Interfaces:**
- Consumes: the finished home, sound page and parent center
- Produces: README text that matches the new card practice

- [ ] **Step 1: Update the README usage paragraph**

Replace the card-practice sentences in the first usage item with:

```md
1. 首页给孩子看的是今天：有训练计划时，上方只进入「今天的练习」，大约 10～15 分钟。想看某个音怎么发时，点下面的「看看这个音」。点卡片会打开这个音的示意图、讲解和字词清单，不会改变今天的练习。点一个字或词，只练这一个，说完回到清单。周期、复评和确认计划放在家长中心的「今天的计划」。没有训练计划时，首页可以「选一个音」。点「全部」后再选声母或韵母卡片。练习清单先列单字，再列双字词，有三字词时再列三字词。k、g、r、l 直接使用原来医院练习单里的字词。第一次打开某个音时，会自动播放分步讲解，口形和舌头示意图会跟着讲解变化；也可以点击任意一步单独听。家长中心不再用每组数量或每个音这次练几个来安排音卡片。缺少的示范音会自动用普通话语音合成生成。
```

Keep the TTS note that follows.

- [ ] **Step 2: Run the full test suite**

Run: `npm test`

Expected: all tests pass, including the existing daily-plan tests.

- [ ] **Step 3: Rebuild the family Docker app and check the pages**

Rebuild the existing compose app so `http://127.0.0.1:3002` serves the new pages. Do not change the live training plan.

Check in the browser:

- Home with the current plan shows 「今天的练习」 and 「看看这个音」, and does not show 「选一个音」 or 「额外练习」.
- Open `g`. The page shows the guide and word list, and does not show 「开始练习」「这次练」「每组」.
- Tap one word. The practice screen shows only that word, `1 / 1`.
- Leave or finish that word. The page returns to the `g` word list.
- Parent center shows 「今天的计划」 and 「使用设置」, and does not show 「自由练习」 or 「组合多个音」.
- `GET /api/daily` still reports the same spoken, skipped and total counts as before the card check.

---

## Self-review

- Spec home, sound page, one-word practice, parent center, records and acceptance are covered by Tasks 2–5.
- 「今天的练习」、评测、辅助、小程序和今日复习没有单独改动任务。
- 函数名统一为 `startSoundWord`，计划类型统一为 `sheet-word`。
