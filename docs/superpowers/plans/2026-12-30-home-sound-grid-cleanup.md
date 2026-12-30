# 首页「选一个音」卡片对齐 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every homepage sound card the same height and keep the「今日计划」badge in a reserved top row so it no longer collides with the picture, while still showing picture, letter, mastery count, and plan marking.

**Architecture:** Only the child homepage picker (`homeSoundPickerHtml()` in `public/app.js`) and its homepage-only styles (`.sound-grid.home-sound-grid` in `public/family.css`) change. Every home card always renders `.sound-plan-slot`; plan cards put `.sound-plan-badge` inside that slot in normal document flow. The secondary picker `renderSoundPicker()`, daily main practice, daily quiz, pronunciation assist, and sound-page practice stay untouched. Structure is locked by source assertions in `sound-card-practice.test.mjs`.

**Tech Stack:** Vanilla ES/browser JavaScript (global scripts), CSS Grid/Flex, Node.js built-in test runner (`node --test`).

## Global Constraints

- 本次只整理首页 `#home-sounds` 里的音卡片。不改「今天的主练」、每日小测、发音辅助，以及首页其它区块的布局和文案。
- 不改二级「选一个音」页（`renderSoundPicker`）的卡片内容和样式。
- 不改单音页练习、字词清单、每日主练、每日小测的取词与计数逻辑。
- 不从首页音卡上移除配图、字母、「已掌握」或「今日计划」。
- 不改声母/韵母顺序、配图映射、四色循环底色，以及桌面 5 列 / 手机 3 列的网格列数。
- 首页每张音卡从上到下固定为：顶部状态行 `.sound-plan-slot`、配图、字母、「已掌握 X/Y」。
- 普通音的顶部状态行保留等高空占位；计划音在该行内居中显示绿色胶囊「今日计划」。
- 计划音继续使用 `.is-plan-target` 绿色描边；不再使用 `padding-top: 28px`，角标不再绝对定位覆盖在卡片右上角。
- 读屏标签保持：`练习 ${soundLabel}，今日计划，${已掌握}`；普通音不含「今日计划」。
- 桌面仍为 5 列、间距 `10px`；视口宽度 `≤699px` 时仍为 3 列。
- 除非用户明确要求，否则不要 `git commit`。

---

## File Structure

| File | Responsibility |
|---|---|
| `public/app.js` | `homeSoundPickerHtml()` always emits `.sound-plan-slot`; only plan cards put `今日计划` inside that slot. Keep existing `aria-label`, `data-mastery`, tabs, and click targets. |
| `public/family.css` | Equal padding/min-height for all homepage sound cards; in-flow `.sound-plan-slot` and `.sound-plan-badge`; remove plan-card extra `padding-top`. |
| `sound-card-practice.test.mjs` | Keep existing homepage picker assertions; add assertions for the shared slot and for the removal of extra plan-card padding / absolute badge positioning. |

---

### Task 1: 首页音卡统一顶部状态行并对齐高度

**Files:**
- Modify: `sound-card-practice.test.mjs`（在文件末尾追加测试；该文件目前未读取 `family.css`，需补上读取）
- Modify: `public/app.js:672-694`（`homeSoundPickerHtml()`）
- Modify: `public/family.css:174-192`（首页音卡与角标样式）

**Interfaces:**
- Consumes: `homePlanSoundIds(homePlanTargets)`, `soundPictures`, `soundLabel(s)`, `soundCountHtml(s.id)`, `esc()`, `state.homeKind`, `state.library.sounds`.
- Produces: 每张首页音卡 HTML 含 `<span class="sound-plan-slot" aria-hidden="true">...</span>`；计划音在该 slot 内含 `<span class="sound-plan-badge">今日计划</span>`；`.is-plan-target` 规则不再包含 `padding-top: 28px`；`.sound-plan-badge` 不再 `position: absolute`。

- [ ] **Step 1: Write the failing test**

In `sound-card-practice.test.mjs`, after the existing `const coach = ...` line, add:

```javascript
const familyCss = fs.readFileSync(path.join(root, 'public', 'family.css'), 'utf8');
```

Append this test at the end of `sound-card-practice.test.mjs`:

```javascript
test('homepage sound cards share a reserved plan slot and plan cards are not extra-padded', () => {
  const picker = app.slice(app.indexOf('function homeSoundPickerHtml'), app.indexOf('function shouldPlayPracticeDemo'));
  assert.match(picker, /class="sound-plan-slot"/);
  assert.match(picker, /isPlan \? '<span class="sound-plan-badge">今日计划<\/span>' : ''/);
  assert.match(picker, /data-mastery/);
  assert.match(picker, /aria-label="练习 \$\{esc\(soundLabel\(s\)\)\}\$\{isPlan \? '，今日计划' : ''\}，\$\{esc\(soundCountHtml\(s\.id\)\)\}"/);

  const planRule = familyCss.match(/\.sound-grid\.home-sound-grid \.sound\.is-plan-target \{[^}]+\}/);
  assert.ok(planRule, 'missing homepage plan-target rule');
  assert.doesNotMatch(planRule[0], /padding-top:\s*28px/);
  assert.match(familyCss, /\.sound-grid\.home-sound-grid \.sound-plan-slot \{/);

  const badgeRule = familyCss.match(/\.sound-plan-badge \{[^}]+\}/);
  assert.ok(badgeRule, 'missing .sound-plan-badge rule');
  assert.doesNotMatch(badgeRule[0], /position:\s*absolute/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test sound-card-practice.test.mjs`

Expected: FAIL in `homepage sound cards share a reserved plan slot and plan cards are not extra-padded` because `homeSoundPickerHtml()` does not yet emit `sound-plan-slot`, the plan-target rule still contains `padding-top: 28px`, and `.sound-plan-badge` still uses `position: absolute`.

- [ ] **Step 3: Write minimal implementation**

Replace the card template inside `homeSoundPickerHtml()` in `public/app.js` with:

```javascript
        return `<button type="button" class="sound tone-${i % 4} ${isPlan ? 'is-plan-target' : ''}" data-sound="${esc(s.id)}" aria-label="练习 ${esc(soundLabel(s))}${isPlan ? '，今日计划' : ''}，${esc(soundCountHtml(s.id))}">
          <span class="sound-plan-slot" aria-hidden="true">${isPlan ? '<span class="sound-plan-badge">今日计划</span>' : ''}</span>
          <span class="sound-picture" aria-hidden="true">${soundPictures[s.id] || '🌼'}</span>
          <span class="sound-label">${esc(s.label)}</span>
          <span class="sound-count" data-mastery="${esc(s.id)}">${soundCountHtml(s.id)}</span>
        </button>`;
```

Replace the homepage sound-grid rules in `public/family.css` (from `.sound-grid.home-sound-grid` through the `≤699px` media block for that grid) with:

```css
.sound-grid.home-sound-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
.sound-grid.home-sound-grid .sound { min-height: 132px; border-radius: 22px; padding: 8px 6px 10px; }
.sound-grid.home-sound-grid .sound-label { font-size: 28px; }
.sound-grid.home-sound-grid .sound.is-plan-target { border-color: var(--green); box-shadow: 0 3px 0 #596d3838; }
.sound-grid.home-sound-grid .sound-plan-slot {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 18px;
  min-height: 18px;
}
.sound-plan-badge {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--green);
  color: #fff9e9;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.4;
}
@media (max-width: 699px) {
  .sound-grid.home-sound-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .sound-grid.home-sound-grid .sound { min-height: 122px; }
}
```

Do not change `.sound-picker-page` or `renderSoundPicker()`. Do not add `padding-top: 28px` back onto `.is-plan-target`. Do not restore `position: absolute` on `.sound-plan-badge`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test sound-card-practice.test.mjs`

Expected: PASS, including the new slot/padding test and the existing tests for `is-plan-target`, `今日计划`, `data-mastery`, and the plan `aria-label`.

Run: `npm test`

Expected: all tests pass.

---

### Task 2: 全量测试与首页网格浏览器验收

**Files:**
- Modify: none unless Task 1 left a visual mismatch; any fix must stay inside `public/app.js` (`homeSoundPickerHtml`) and `public/family.css` (homepage grid rules only)
- Test: `sound-card-practice.test.mjs` and the full `npm test` suite

**Interfaces:**
- Consumes: Task 1 homepage cards with `.sound-plan-slot` and in-flow `.sound-plan-badge`.
- Produces: verified homepage alignment on desktop and ~375px mobile for both 声母 and 韵母 grids.

- [ ] **Step 1: Re-run the full automated suite**

Run: `npm test`

Expected: PASS with 0 failures.

- [ ] **Step 2: Start or reuse the local app**

If `http://127.0.0.1:3000/` is already serving this project, reuse it. Otherwise run: `npm start`

Expected: the child homepage loads.

- [ ] **Step 3: Verify the planned homepage sound grid on desktop**

Open `http://127.0.0.1:3000/` at a desktop width that uses the `720px` home container.

Expected:
- 「选一个音」still shows 声母 / 韵母 tabs and a 5-column grid.
- Every visible card still shows picture, letter, and `已掌握 X/Y`.
- Plan cards (`g` / `k` / `h` / `r` on the current family plan, or whatever the saved plan contains) show a green border and a centered 「今日计划」 badge in the top row.
- Plan cards and neighboring ordinary cards in the same row have the same height.
- The badge does not cover the picture, letter, or mastery text.
- 「今天的主练」、每日小测、发音辅助 are unchanged.
- Switching to 韵母 keeps the same alignment; if the plan includes a final such as `ang`, that card shows 「今日计划」 in the reserved top row.

- [ ] **Step 4: Verify the same grid at about 375px width**

Resize the viewport to about `375px` wide (3-column homepage grid).

Expected:
- 3 columns, equal card heights in each row.
- 「今日计划」 remains fully visible and does not overlap the picture.
- Tapping a sound card still opens that sound page; the back control returns to the homepage.
- Switching 声母 / 韵母 still works.

- [ ] **Step 5: Confirm the secondary picker is unchanged**

If a path still opens `renderSoundPicker()`, confirm those cards do **not** gain `.sound-plan-slot` and still use the non-home `.sound-grid` styles.

Expected: secondary picker appearance and content match the pre-task behavior.

---
