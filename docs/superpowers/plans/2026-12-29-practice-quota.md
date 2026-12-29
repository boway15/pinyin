# 自由练习任务量 Implementation Plan

> **For agentic workers:** Implement task-by-task. Do not commit unless the user asks.

**Goal:** 自由练习按家长设定的数量组成一次任务，字词从该音全部材料中随机抽取，结束页只显示这次任务的剩余数量。

**Architecture:** 纯函数放在 `public/practice-quota.js`，由音页清单和组合练习共用。一次任务先抽出固定词表，再按每组数量切开。继续下一组复用这次词表，重新开始才再次随机。

**Tech Stack:** 现有原生网页脚本、`node --test`、浏览器验收。

## Global Constraints

- 规格：`docs/superpowers/specs/2026-12-29-practice-quota-design.md`
- 每个音这次练：8、16、24、32、40、48、56、64，默认 32
- 每组数量：8、16、24、32、40、48、56、64，默认 8
- 不改「今天的练习」、评测、听辨、分步学习、今日复习和普通复习的取词规则
- 不改小程序、评分、录音和练习记录
- 提交仅在用户要求时进行
- 工作区已有其他未提交改动，只改本计划列出的文件

## File Structure

- Create: `public/practice-quota.js` — 数量、迁移、随机抽词、任务分组、结束页文案
- Create: `practice-quota.test.mjs` — 上述纯函数和页面接线约定
- Modify: `public/index.html` — 在 `sound-sheet.js` 之前加载 `practice-quota.js`
- Modify: `public/app.js` — 偏好、家长设置、组合练习按任务取词
- Modify: `public/sound-sheet.js` — 音页按任务随机取词
- Modify: `public/course.js` — 组合练习结束页文案和继续下一组
- Modify: `README.md` — 说明每次任务数量和随机抽取

---

### Task 1: Quota helpers

**Files:**
- Create: `practice-quota.test.mjs`
- Create: `public/practice-quota.js`

- [ ] Write failing tests for default sizes, invalid sizes, old preference migration, random sample size, no duplicates, pinned word, short lists, four-sound task size, group remainder, and done-page copy.
- [ ] Run `node --test practice-quota.test.mjs` and confirm failure because `public/practice-quota.js` is missing.
- [ ] Implement the helpers in `public/practice-quota.js`.
- [ ] Re-run the test and confirm it passes.

### Task 2: Wire free practice

**Files:**
- Modify: `public/index.html`
- Modify: `public/app.js`
- Modify: `public/sound-sheet.js`
- Modify: `public/course.js`
- Test: `practice-quota.test.mjs`

- [ ] Add source tests that the parent settings no longer contain「全部词语」, the done pages no longer contain「后面还有」, and `index.html` loads `practice-quota.js` before `sound-sheet.js`.
- [ ] Run the test and confirm it fails.
- [ ] Load the helper, migrate preferences, add the two settings, and make sound-sheet practice and combination practice build one random task before slicing groups.
- [ ] Continue-next-group reuses `taskWordIds`. A new start samples again.
- [ ] Re-run `node --test practice-quota.test.mjs`.

### Task 3: Docs and verification

**Files:**
- Modify: `README.md`

- [ ] Update the practice instructions to describe the per-sound task size, group size, and random selection.
- [ ] Run `npm test`.
- [ ] In the browser, confirm parent settings, one sound starts a group of 8 within a 32-word task, the done page says「这次还剩」rather than the full inventory, and `l` does not open all 484 words.
