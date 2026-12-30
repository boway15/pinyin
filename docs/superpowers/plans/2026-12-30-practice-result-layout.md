# 跟读页结果卡与底部导航布局 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 跟读页识别结果按固定四层排列，没听清和正在听时结果卡高度稳定；底部「上一个」「下一个」改成同高、都带文字、左右对齐的一对。

**Architecture:** 改动只落在网页跟读页。`public/learning.js` 的 `assessmentHtml()` 继续输出分数、星级、徽章、逐字结果和「听到的是」，但改成第一行分数+徽章、中间等高逐字格子、一句提示、底部短说明。`public/styles.css` 给结果卡最低高度，并把逐字区改成格子，不再把每个字横排挤成一行。`public/app.js` 让「上一个」重新显示文字；`public/styles.css` 和 `public/course.css` 把底部导航拉满并做成等宽一对。`practice-ui.test.mjs` 用现有 `vm` 方式和源码断言锁住这些结构和样式。

**Tech Stack:** 现有原生网页脚本、CSS、`node --test`、Docker 网页 `http://127.0.0.1:3002`、浏览器验收。

## Global Constraints

- 规格：`docs/superpowers/specs/2026-12-30-practice-result-layout-design.md`
- 不改评分算法、识别结果内容、练习记录和家长回听。
- 不隐藏分数、星级、徽章、逐字结果和「听到的是」。
- 不改右侧「听一听 / 我说一说 / 听我的」，也不改口形条「看示范 / 分步听」。
- 不改兔兔陪练、自动进入下一个、每日主练、每日小测、首页和微信小程序。
- 结果卡继续不放「再听示范」「下一个」等操作按钮。
- 还没录音、页面上本来就没有结果卡时，不额外留一块空白结果卡。
- 用户没有要求提交时，不要 `git commit`。

## File Structure

| File | Responsibility |
|---|---|
| `public/learning.js` | `assessmentHtml()` 输出四层结果卡；没分数时仍用同一外壳；「需要注意」收成短说明。 |
| `public/styles.css` | 结果卡最低高度、第一行左右排、逐字格子、底部等宽导航。 |
| `public/app.js` | 底部「上一个」重新显示文字，保留 `aria-label="上一个"`。 |
| `public/course.css` | 去掉把 `.drill-nav` 居中收成一团的规则，让导航与卡片同宽。 |
| `practice-ui.test.mjs` | 结果卡 HTML、底部按钮文案、CSS 结构断言。 |

---

### Task 1: 结果卡改成固定四层结构

**Files:**
- Modify: `public/learning.js:403-441`
- Test: `practice-ui.test.mjs:93-169`

**Interfaces:**
- Consumes: `practiceChildMessage(result)`, `practiceIsLowConfidence(result)`, `practiceDecision(result)`, `assessmentBadgeHtml(decision, lowConfidence)`, `result.details`, `result.issues`, `result.practiceNext`
- Produces: `assessmentHtml(attempt)` 在有分数时输出 `.assessment-head`（星级+分数）和同层徽章、`.assessment-chars[data-count]`、`.assessment-feedback`、可选 `.h-live-issues`、`.assessment-note`「听到的是」；没分数或正在听时输出带 `min` 外壳的 `.assessment` / `.assessment.pending`；仍不输出 `#practice-listen-demo`、`#practice-manual-next`、`#practice-next`。

- [ ] **Step 1: Write the failing test**

在 `practice-ui.test.mjs` 的 `practice card renders score details and hints without duplicate action buttons` 测试末尾、`assert.doesNotMatch(silentHtml, /practice-listen-demo|practice-manual-next|再听示范/);` 之后，追加这些断言。保留该测试里已有的分数、星级、徽章、「听到的是」和「结果卡没有按钮」断言。

```javascript
  assert.match(scoredHtml, /class="assessment-head"/);
  assert.match(scoredHtml, /assessment-head[\s\S]*assessment-stars[\s\S]*75<small> 分<\/small>/);
  assert.match(scoredHtml, /assessment-badges/);
  assert.match(scoredHtml, /class="assessment-chars" data-count="2"/);
  assert.match(scoredHtml, /<small>lǎo<\/small><b>老<\/b>/);
  assert.match(scoredHtml, /听到 nǎo/);
  assert.match(scoredHtml, /class="h-live-issues"/);
  assert.doesNotMatch(scoredHtml, /<ul>/);
  assert.match(lowConfHtml, /class="assessment-chars" data-count="1"/);
  assert.doesNotMatch(lowConfHtml, /h-live-issues/);
  assert.match(retryHtml, /class="assessment is-plain"/);
  assert.match(silentHtml, /class="assessment is-plain"/);
```

再新增一个一字词测试：

```javascript
test('one-character and three-character results use the same char tile markup', () => {
  const learningContext = {
    console,
    state: { index: 0, session: { words: [{ id: 'gen', text: '根' }] } },
    esc: (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
  };
  vm.createContext(learningContext);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/practice-view.js'), 'utf8'), learningContext);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/learning.js'), 'utf8'), learningContext);

  const oneHtml = learningContext.assessmentHtml({
    assessment: {
      score: 0,
      recognized: '在',
      provider: 'local',
      details: [{ char: '根', pinyin: 'gēn', heard: '在', heardPinyin: 'zài', status: 'retry', target: true, targetMatch: false }],
      issues: [{ key: '根', text: '“根”应读 gēn，识别为 “在”（zài），声母和韵母都需要再练。', target: true }],
      decision: { version: 1, state: 'practice', target: 'concern', confidence: 'high', action: 'offer_drill' },
    },
  });
  assert.match(oneHtml, /class="assessment-chars" data-count="1"/);
  assert.match(oneHtml, /<small>gēn<\/small><b>根<\/b>/);
  assert.match(oneHtml, /听到 zài/);
  assert.match(oneHtml, /需要注意/);
  assert.doesNotMatch(oneHtml, /<ul>/);

  const threeHtml = learningContext.assessmentHtml({
    assessment: {
      score: 0,
      recognized: '没',
      provider: 'local',
      details: [
        { char: '吃', pinyin: 'chī', heard: '', heardPinyin: '', status: 'retry', target: false, targetMatch: null },
        { char: '苹', pinyin: 'píng', heard: '', heardPinyin: '', status: 'retry', target: false, targetMatch: null },
        { char: '果', pinyin: 'guǒ', heard: '没', heardPinyin: 'méi', status: 'close', target: true, targetMatch: false },
      ],
      decision: { version: 1, state: 'uncertain', target: 'unknown', confidence: 'low', action: 'continue' },
    },
  });
  assert.match(threeHtml, /class="assessment-chars" data-count="3"/);
  assert.match(threeHtml, /没听清/);
  assert.match(threeHtml, /听到 méi/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test practice-ui.test.mjs`

Expected: FAIL，因为当前 `assessment-chars` 没有 `data-count`，徽章不在第一行结构里，「需要注意」仍是 `<ul>`，没分数结果也没有 `is-plain`。

- [ ] **Step 3: Write minimal implementation**

把 `public/learning.js` 的 `assessmentHtml()` 换成下面这样。辅助函数 `assessmentBadgeHtml()` 保持不动。

```javascript
function assessmentHtml(attempt) {
  if (attempt.assessing) return '<div class="assessment pending"><span class="listening-dot">👂</span>正在仔细听你的发音…</div>';
  const result = attempt.assessment;
  if (!result) {
    return `<div class="assessment pending">${attempt.assessError ? `<span>${esc(attempt.assessError)}</span>` : ''}
      <button class="text-btn" id="retry-assess">${attempt.assessError ? '重新评分' : '看看读得准不准'}</button></div>`;
  }
  const decision = typeof practiceDecision === 'function' ? practiceDecision(result) : null;
  const message = typeof practiceChildMessage === 'function' ? practiceChildMessage(result) : (result.feedback || '再试一次吧。');
  const hasNumericScore = !result.noSpeech && typeof result.score === 'number' && Number.isFinite(result.score);
  if (decision?.state === 'retry_audio' || !hasNumericScore) {
    return `<div class="assessment is-plain">
      <p class="assessment-feedback">${esc(message)}</p>
      ${result.warning ? `<p class="assessment-note">${esc(result.warning)}</p>` : ''}
    </div>`;
  }
  const lowConfidence = typeof practiceIsLowConfidence === 'function' ? practiceIsLowConfidence(result) : false;
  const stars = result.score >= 90 ? 3 : result.score >= 70 ? 2 : result.score >= 40 ? 1 : 0;
  const next = !lowConfidence ? result.practiceNext : null;
  const nextHtml = next?.hint ? `<p class="assessment-note">${esc(next.hint)}</p>` : '';
  const badge = assessmentBadgeHtml(decision, lowConfidence);
  const details = Array.isArray(result.details) ? result.details : [];
  const issues = !lowConfidence && Array.isArray(result.issues) ? result.issues.slice(0, 3) : [];
  const issueHtml = issues.length
    ? `<p class="h-live-issues">需要注意：${issues.map((issue) => esc(issue.text)).join(' ')}</p>`
    : '';
  return `<div class="assessment">
    <div class="assessment-head">
      <div class="assessment-score">
        <span class="assessment-stars" aria-label="${stars} 颗星">${'★'.repeat(stars)}<span>${'★'.repeat(3 - stars)}</span></span>
        <strong>${esc(result.score)}<small> 分</small></strong>
      </div>
      ${badge ? `<div class="assessment-badges">${badge}</div>` : ''}
    </div>
    ${details.length ? `<div class="assessment-chars" data-count="${details.length}">${details.map((d) => `
      <span class="assess-char ${esc(d.status)}"><small>${esc(d.pinyin)}</small><b>${esc(d.char)}</b>
        <small>${d.status === 'good' ? '✓ 清楚' : d.heard ? `听到 ${esc(d.heardPinyin || d.heard)}` : '没听清'}</small></span>`).join('')}</div>` : ''}
    <p class="assessment-feedback">${esc(message)}</p>
    ${result.tone && result.tone.message && result.tone.message !== message ? `<p class="assessment-note">${esc(result.tone.message)}</p>` : ''}
    ${issueHtml}
    ${nextHtml}
    <p class="assessment-note">听到的是：${esc(result.recognized || '未识别')} · ${result.provider === 'local' ? '本地识别' : '大模型评分'}，仅供参考</p>
    ${result.warning ? `<p class="assessment-note">${esc(result.warning)}</p>` : ''}
  </div>`;
}
```

已有测试 `assert.match(scoredHtml, /75<small> 分<\/small>/);` 和 `assert.match(scoredHtml, /assessment-stars/);` 在新结构下仍应通过。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test practice-ui.test.mjs`

Expected: PASS。若其它断言仍要求 `<ul>` 或旧的徽章单独一行，按本任务的新结构改那些断言，不要把列表加回去。

- [ ] **Step 5: Commit**

Do not commit unless the user asks.

---

### Task 2: 结果卡高度和逐字格子

**Files:**
- Modify: `public/styles.css:335-354`
- Modify: `public/styles.css:440-453`
- Modify: `public/styles.css:527-532`
- Test: `practice-ui.test.mjs`

**Interfaces:**
- Consumes: Task 1 产出的 `.assessment-head`、`.assessment-score`、`.assessment-chars[data-count]`、`.assess-char`、`.assessment.is-plain`、`.h-live-issues`
- Produces: 跟读页 `.drill .assessment` 最低高度；第一行星级分数在左、徽章在右；逐字区按 `data-count` 排成等高格子；窄屏徽章可换行但仍在分数下方。

- [ ] **Step 1: Write the failing test**

在 `practice-ui.test.mjs` 新增：

```javascript
test('practice assessment card uses a stable shell and equal char tiles', () => {
  const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
  assert.match(css, /\.drill \.assessment \{[^}]*min-height:\s*132px;/);
  assert.match(css, /\.drill \.assessment-head \{[^}]*justify-content:\s*space-between;/);
  assert.match(css, /\.drill \.assessment-chars \{[^}]*display:\s*grid;/);
  assert.match(css, /\.drill \.assessment-chars\[data-count="1"\] \{[^}]*grid-template-columns:\s*minmax\(120px,\s*180px\);/);
  assert.match(css, /\.drill \.assess-char \{[^}]*min-height:\s*84px;/);
  assert.match(css, /\.drill \.assess-char \{[^}]*flex-direction:\s*column;/);
  assert.match(css, /\.drill \.h-live-issues \{[^}]*text-align:\s*left;/);
  assert.match(css, /@media \(max-width: 699px\) \{[\s\S]*?\.drill \.assessment-head \{[^}]*flex-wrap:\s*wrap;/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test practice-ui.test.mjs`

Expected: FAIL，因为当前 `.drill .assessment` 没有 `min-height: 132px`，`.drill .assess-char` 仍是横向 `flex-direction: row`。

- [ ] **Step 3: Write minimal implementation**

在 `public/styles.css` 里，把跟读页结果卡相关规则改成下面这样。通用 `.assessment`、`.assess-char` 规则可以保留，供其它页面使用；跟读页用 `.drill` 前缀覆盖。

把：

```css
.drill .assessment { margin: 0 0 10px; padding: 12px 14px; display: flex; flex-direction: column; align-items: stretch; gap: 8px; text-align: center; }
.drill .assessment.pending { display: flex; justify-content: center; }
.drill .assessment-head { justify-content: center; gap: 8px; }
.drill .assessment-head > strong { font-size: 28px; }
.drill .assessment-stars { font-size: 25px; letter-spacing: 1px; }
.drill .assessment-chars { justify-content: center; margin: 0; gap: 6px; }
.drill .assess-char { flex-direction: row; flex-wrap: wrap; justify-content: center; align-items: baseline; gap: 4px; min-width: 0; max-width: 100%; padding: 3px 8px; overflow-wrap: anywhere; }
.drill .assess-char b { font-size: 21px; }
.drill .assessment-feedback { margin: 0; font-size: 18px; }
.drill .assessment-note { text-align: center; font-size: 13px; margin-top: 0; }
.drill .h-live-issues { width: 100%; }
```

换成：

```css
.drill .assessment { margin: 0 0 10px; padding: 12px 14px; display: flex; flex-direction: column; align-items: stretch; gap: 8px; text-align: center; min-height: 132px; }
.drill .assessment.pending, .drill .assessment.is-plain { display: flex; justify-content: center; align-items: center; }
.drill .assessment-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.drill .assessment-score { display: flex; align-items: center; gap: 8px; }
.drill .assessment-head > strong, .drill .assessment-score > strong { font-size: 28px; }
.drill .assessment-stars { font-size: 25px; letter-spacing: 1px; }
.drill .assessment-badges { margin-top: 0; justify-content: flex-end; }
.drill .assessment-chars { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); justify-content: center; margin: 0; gap: 8px; }
.drill .assessment-chars[data-count="1"] { grid-template-columns: minmax(120px, 180px); }
.drill .assessment-chars[data-count="2"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.drill .assessment-chars[data-count="3"] { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.drill .assess-char { display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 0; min-height: 84px; max-width: 100%; padding: 8px 6px; overflow-wrap: anywhere; }
.drill .assess-char b { font-size: 24px; line-height: 1.2; }
.drill .assessment-feedback { margin: 0; font-size: 18px; }
.drill .assessment-note { text-align: center; font-size: 13px; margin-top: 0; }
.drill .h-live-issues { width: 100%; margin: 0; text-align: left; }
```

在 `@media (max-width: 699px)` 里，把：

```css
  .drill .assessment { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 8px; margin-bottom: 8px; }
  .drill .assessment-head { gap: 12px; }
  .drill .assessment-head > strong { font-size: 25px; }
  .drill .assessment-stars { font-size: 24px; }
  .drill .assessment-chars { justify-content: center; margin: 4px 0; }
  .drill .assessment-feedback { font-size: 15px; }
```

换成：

```css
  .drill .assessment { display: flex; flex-direction: column; align-items: stretch; text-align: center; padding: 8px; margin-bottom: 8px; min-height: 120px; }
  .drill .assessment-head { gap: 8px; flex-wrap: wrap; }
  .drill .assessment-head > strong, .drill .assessment-score > strong { font-size: 25px; }
  .drill .assessment-stars { font-size: 24px; }
  .drill .assessment-chars { margin: 4px 0; }
  .drill .assessment-chars[data-count="3"] { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .drill .assess-char { min-height: 76px; }
  .drill .assessment-feedback { font-size: 15px; }
```

窄屏测试断言的是 `min-height: 132px` 这条基础规则，媒体查询里的 `120px` 可以保留，用来避免手机上结果卡过高。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test practice-ui.test.mjs`

Expected: PASS。`iPad practice scoring stacks in one column and portrait controls stay above the next buttons` 仍应通过，因为它检查的是 `.drill .assessment { display: flex; flex-direction: column;`。

- [ ] **Step 5: Commit**

Do not commit unless the user asks.

---

### Task 3: 底部「上一个 / 下一个」改成等宽文字按钮

**Files:**
- Modify: `public/app.js:1048-1052`
- Modify: `public/styles.css:432-439`
- Modify: `public/styles.css:480-484`
- Modify: `public/styles.css:519-523`
- Modify: `public/styles.css:561-565`
- Modify: `public/course.css:23-24`
- Test: `practice-ui.test.mjs:198-207`

**Interfaces:**
- Consumes: 现有 `#previous-card`、`#next-card` 点击处理和禁用逻辑
- Produces: `#previous-card` 显示 `← 上一个` 并保留 `aria-label="上一个"`；`.drill-nav` 为两列等宽网格，宽度拉满上方卡片；第一题按钮仍 `disabled`；最后一题右边仍是「完成啦」。

- [ ] **Step 1: Write the failing test**

把 `practice-ui.test.mjs` 里的 `practice previous control is an icon button and next keeps the remaining width` 整段换成：

```javascript
test('practice previous and next controls are equal text buttons aligned to the card', () => {
  const appSource = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
  const courseCss = fs.readFileSync(path.join(root, 'public/course.css'), 'utf8');
  assert.match(appSource, /id="previous-card"[^>]*aria-label="上一个"/);
  assert.match(appSource, /id="previous-card"[\s\S]{0,180}上一个<\/button>/);
  assert.match(appSource, /id="next-card"[\s\S]{0,120}下一个/);
  assert.match(css, /\.drill-nav \{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*1fr 1fr;/);
  assert.match(css, /\.drill-nav \{[^}]*width:\s*100%;/);
  assert.match(css, /\.drill-nav button \{[^}]*min-height:\s*52px;/);
  assert.doesNotMatch(css, /\.drill-nav #previous-card \{[^}]*width:\s*52px;/);
  assert.doesNotMatch(css, /@media \(max-width: 699px\) \{[\s\S]*?#next-card \{[^}]*flex:\s*1;/);
  assert.doesNotMatch(courseCss, /\.drill-nav \{ justify-content: center; \}/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test practice-ui.test.mjs`

Expected: FAIL，因为当前「上一个」只有箭头，`.drill-nav` 不是两列网格，`course.css` 仍把导航居中。

- [ ] **Step 3: Write minimal implementation**

`public/app.js` 底部导航改成：

```javascript
        <div class="drill-nav">
          <button class="secondary drill-prev" id="previous-card" aria-label="上一个" ${locked || state.index === 0 ? 'disabled' : ''}>${icon('back')}上一个</button>
          <button class="primary" id="next-card" ${disabled}>${last ? '完成啦' : '下一个'}${icon('next')}</button>
        </div>
```

`public/styles.css` 把：

```css
.quick-marks, .drill-nav { display: flex; align-items: center; gap: 8px; }
```

改成：

```css
.quick-marks { display: flex; align-items: center; gap: 8px; }
.drill-nav { display: grid; grid-template-columns: 1fr 1fr; align-items: stretch; gap: 10px; width: 100%; }
```

把：

```css
.drill-nav button { min-width: 126px; min-height: 52px; font-size: 18px; }
.drill-nav #previous-card { min-width: 44px; min-height: 44px; width: 52px; padding: 0; }
.drill-nav #previous-card .icon { width: 24px; height: 24px; }
```

改成：

```css
.drill-nav button { min-width: 0; min-height: 52px; width: 100%; font-size: 18px; }
.drill-nav #previous-card { min-width: 0; min-height: 52px; width: 100%; padding: 10px 16px; }
.drill-nav #previous-card .icon { width: 22px; height: 22px; }
```

`.drill-footer` 改成：

```css
.drill-footer { display: flex; justify-content: stretch; align-items: center; gap: 16px; flex: none; margin-top: 12px; position: relative; z-index: 2; }
```

在 `@media (min-width: 700px) and (max-width: 1024px)` 里删除：

```css
  .drill-nav { width: 100%; }
  .drill-nav button { min-width: 0; }
  .drill-nav #previous-card { flex: none; }
  .drill-nav #next-card { flex: 1; }
```

在 `@media (max-width: 699px)` 里把：

```css
  .drill-nav { order: -1; }
  .drill-nav button { min-width: 0; min-height: 46px; font-size: 17px; padding: 6px 10px; }
  .drill-nav #previous-card { flex: none; min-height: 44px; padding: 0; }
  .drill-nav #next-card { flex: 1; }
```

改成：

```css
  .drill-nav { order: -1; }
  .drill-nav button { min-width: 0; min-height: 46px; font-size: 17px; padding: 6px 10px; }
  .drill-nav #previous-card { min-height: 46px; padding: 6px 10px; }
```

在横屏媒体查询里把：

```css
  .drill-nav button { min-height: 40px; min-width: 100px; font-size: 15px; padding: 4px 10px; }
  .drill-nav #previous-card { flex: none; min-width: 44px; min-height: 44px; width: 44px; padding: 0; }
  .drill-nav #next-card { flex: none; }
```

改成：

```css
  .drill-nav button { min-height: 44px; min-width: 0; font-size: 15px; padding: 4px 10px; }
  .drill-nav #previous-card { min-width: 0; min-height: 44px; width: 100%; padding: 4px 10px; }
```

`public/course.css` 删除这一行：

```css
.drill-nav { justify-content: center; }
```

保留 `.drill-footer { justify-content: center; }` 也可以，但 `.drill-nav` 已经 `width: 100%`，导航仍会拉满。若底部看起来没有对齐卡片，把 `.drill-footer` 的 `justify-content` 改成 `stretch`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test practice-ui.test.mjs`

Expected: PASS。自动前进相关测试仍应能找到 `#previous-card` 和 `#next-card`。

- [ ] **Step 5: Commit**

Do not commit unless the user asks.

---

### Task 4: 全量测试和浏览器验收

**Files:**
- Modify: 仅当现有测试仍断言旧导航或旧结果卡结构时，更新那些断言
- Test: `practice-ui.test.mjs` 以及 `npm test`
- Verify: `http://127.0.0.1:3002/`

**Interfaces:**
- Consumes: Task 1 的结果卡 HTML，Task 2 的结果卡样式，Task 3 的底部导航
- Produces: 全量测试通过，并在跟读页看到稳定结果卡和等宽底部按钮

- [ ] **Step 1: Run the full test suite**

Run: `npm test`

Expected: 全部通过。若其他测试仍要求「上一个」只有箭头、结果卡 `<ul>`，或 `.drill .assess-char` 横排，按本规格改那些断言。

- [ ] **Step 2: Rebuild the app**

Run: `docker compose up -d --build`

Expected: 容器起来后，`http://127.0.0.1:3002/` 能打开首页。

- [ ] **Step 3: Verify the practice page in the browser**

打开 `http://127.0.0.1:3002/`，用现有孩子档案走跟读页，不要改训练计划：

1. 开始一组至少 2 个词的练习。底部「上一个」「下一个」同高、都有文字、宽度接近，整行对齐上方卡片。第一题「上一个」不可用。
2. 说完一题后，若出现分数，结果卡第一行能看到星级、分数和徽章；逐字结果是等高格子。一字词居中一块，三字词并排三块。
3. 若出现「需要注意」，它是一条短说明，不是很长的项目列表；「听到的是」仍在结果卡底部。
4. 若没听清或正在听，结果卡仍在题目卡下方，页面不会明显塌下去。结果卡上没有「再听示范」和「下一个」。
5. 换到下一个词后，点「上一个」能回到上一题。最后一题右边是「完成啦」。
6. 右侧「听一听」「再说一次」「听我的」仍可用。读清楚且自动前进开启时，仍会自动进入下一个。
7. 在较窄窗口和较宽窗口各看一次结果卡和底部按钮，确认窄屏上徽章可以换到分数下一行，但格子没有重新变成横排小标签。

- [ ] **Step 4: Commit**

Do not commit unless the user asks.
