# 跟读页打分后交互简化 Implementation Plan

> **For agentic workers:** Implement task-by-task. Do not commit unless the user asks.

**Goal:** 跟读打分后只展示评分和提示；读清楚自动进入下一个；说得不好停在当前页；结果卡去掉重复按钮；底部「上一个」只保留箭头图标。

**Architecture:** 改动集中在网页跟读页。`public/learning.js` 的 `assessmentHtml()` 继续渲染分数、星级、徽章、逐字结果和「听到的是」，但不再输出结果卡按钮。`public/practice.js` 继续负责读清楚后的自动前进，去掉「留在这里」和倒计时文案，并只在孩子点了指定操作时取消自动前进。`public/app.js` 把「上一个」改成带 `aria-label` 的图标按钮。`practice-ui.test.mjs` 用现有 `vm` 方式和源码断言锁住这些行为。

**Tech Stack:** 现有原生网页脚本、CSS、`node --test`、Docker 网页 `http://127.0.0.1:3002`、浏览器验收。

## Global Constraints

- 规格：`docs/superpowers/specs/2026-12-30-practice-card-simplify-design.md`
- 不改评分算法、识别结果、练习记录和家长回听。
- 不改每日主练、每日小测、单音清单取词、组数规则和首页布局。
- 不改评测流程、发音辅助页面和微信小程序。
- 不隐藏分数、星级、徽章、逐字结果和「听到的是」。
- 不改右侧「听一听 / 我说一说 / 听我的」，也不改口形条「看示范 / 再听两遍」。
- 不改兔兔陪练的讲解、示范和小练习规则。陪练进入小练习前的「留在这里」这次保留。
- 不改家长中心「读得清楚后自动进入下一个」开关。该开关关闭时，读清楚后停在当前页，由孩子点「下一个」。
- 自动进入下一个仍需同时满足：家长打开「读得清楚后自动进入下一个」、本次结果为 `matched` 且 `continue`、当前词没有家长标记、页面在前台、没有打开对话框。
- 用户没有要求提交时，不要 `git commit`。

## File Structure

| File | Responsibility |
|---|---|
| `public/learning.js` | `assessmentHtml()` 只展示打分信息和提示；去掉结果卡里的「再听示范」「下一个」和推荐练习按钮。 |
| `public/practice.js` | 自动前进等待、取消条件和倒计时文案。 |
| `public/app.js` | 跟读页底部「上一个」图标按钮；去掉已不存在的结果卡按钮绑定。 |
| `public/styles.css` | 图标「上一个」的点击区域；窄屏时「下一个」占主要宽度。 |
| `practice-ui.test.mjs` | 结果卡 HTML、自动前进源码、底部导航源码和 CSS 断言。 |
| `README.md` | 把「留在这里」说明改成读清楚后自动进入下一个。 |

---

### Task 1: 结果卡只保留打分信息和提示

**Files:**
- Modify: `public/learning.js:413-450`
- Modify: `public/learning.js:471-479`
- Modify: `public/app.js:1030-1035`
- Test: `practice-ui.test.mjs:93-155`

**Interfaces:**
- Consumes: `practiceChildMessage(result)`, `practiceIsLowConfidence(result)`, `practiceDecision(result)`, `result.practiceNext`
- Produces: `assessmentHtml(attempt)` 在有分数、低把握、没听清、录音不能用时都不输出 `#practice-listen-demo`、`#practice-manual-next`、`#practice-next`；有 `practiceNext.hint` 时只输出说明文字。

- [ ] **Step 1: Write the failing test**

把 `practice-ui.test.mjs` 里现有的 `practice card renders score, stars, char details, target badge, and low-confidence notice` 测试改成下面这样。保留分数、星级、徽章、逐字结果和「听到的是」，并断言结果卡没有操作按钮：

```javascript
test('practice card renders score details and hints without duplicate action buttons', () => {
  const learningContext = {
    console,
    state: { index: 0, session: { words: [{ id: 'laohu', text: '老虎' }] } },
    esc: (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
  };
  vm.createContext(learningContext);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/practice-view.js'), 'utf8'), learningContext);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/learning.js'), 'utf8'), learningContext);

  const scoredHtml = learningContext.assessmentHtml({
    assessment: {
      score: 75,
      recognized: '脑虎',
      provider: 'local',
      feedback: '很接近啦！舌尖抬起来。',
      details: [
        { char: '老', pinyin: 'lǎo', heard: '脑', heardPinyin: 'nǎo', status: 'close', target: true, targetMatch: false },
        { char: '虎', pinyin: 'hǔ', heard: '虎', heardPinyin: 'hǔ', status: 'good', target: false, targetMatch: null },
      ],
      issues: [{ key: '声母 l 听起来像 n', text: '“老”应读 lǎo，识别为 nǎo：声母 l 听起来像 n。', target: true }],
      practiceNext: { action: 'listen', soundId: 'l', label: '先听一听，分一分', hint: '先分辨 l 和 n。' },
      decision: { version: 1, state: 'practice', target: 'concern', confidence: 'high', action: 'offer_drill' },
    },
  });
  assert.match(scoredHtml, /75<small> 分<\/small>/);
  assert.match(scoredHtml, /assessment-stars/);
  assert.match(scoredHtml, /重点音需再练/);
  assert.match(scoredHtml, /听到 nǎo/);
  assert.match(scoredHtml, /先分辨 l 和 n。/);
  assert.match(scoredHtml, /听到的是：脑虎/);
  assert.doesNotMatch(scoredHtml, /先听一听，分一分/);
  assert.doesNotMatch(scoredHtml, /practice-listen-demo|practice-manual-next|practice-next|再听示范/);

  const lowConfHtml = learningContext.assessmentHtml({
    assessment: {
      score: 20,
      recognized: '皮皮不',
      provider: 'local',
      details: [{ char: '苹', pinyin: 'píng', heard: '皮', heardPinyin: 'pí', status: 'close', target: false, targetMatch: null }],
      issues: [{ key: '不该显示的误判', text: '不应直接显示', target: true }],
      decision: { version: 1, state: 'uncertain', target: 'unknown', confidence: 'low', action: 'continue' },
    },
  });
  assert.match(lowConfHtml, /20<small> 分<\/small>/);
  assert.match(lowConfHtml, /识别把握较低 · 建议回听/);
  assert.doesNotMatch(lowConfHtml, /不应直接显示/);
  assert.doesNotMatch(lowConfHtml, /practice-listen-demo|practice-manual-next|再听示范/);

  const retryHtml = learningContext.assessmentHtml({
    assessment: {
      recognized: '',
      feedback: '这段录音还不能用来判断，可以再说一次，或进入下一个。',
      decision: { version: 1, state: 'retry_audio', action: 'rerecord', message: '这段录音还不能用来判断，可以再说一次，或进入下一个。' },
    },
  });
  assert.match(retryHtml, /这段录音还不能用来判断/);
  assert.doesNotMatch(retryHtml, /practice-listen-demo|practice-manual-next|再听示范/);

  const silentHtml = learningContext.assessmentHtml({
    assessment: {
      noSpeech: true,
      feedback: '没有听清楚，请大声一点再说一次。',
      decision: {
        version: 1,
        state: 'uncertain',
        action: 'continue',
        reason: 'insufficient_evidence',
        message: '这次识别把握较低，可以回听录音确认，或再试一次。',
      },
    },
  });
  assert.match(silentHtml, /没有听清楚/);
  assert.doesNotMatch(silentHtml, /把握较低/);
  assert.doesNotMatch(silentHtml, /分<\/small>/);
  assert.doesNotMatch(silentHtml, /practice-listen-demo|practice-manual-next|再听示范/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test practice-ui.test.mjs`

Expected: FAIL，因为当前 HTML 仍包含 `先听一听，分一分`、`practice-listen-demo` 或 `再听示范`。

- [ ] **Step 3: Write minimal implementation**

在 `public/learning.js` 的 `assessmentHtml()` 中：

1. `retry_audio` 或没有分数时，只保留提示和 `warning`，删掉 `.practice-choice`：

```javascript
  if (decision?.state === 'retry_audio' || !hasNumericScore) {
    return `<div class="assessment">
      <p class="assessment-feedback">${esc(message)}</p>
      ${result.warning ? `<p class="assessment-note">${esc(result.warning)}</p>` : ''}
    </div>`;
  }
```

2. 推荐练习只显示说明，不显示按钮：

```javascript
  const next = !lowConfidence ? result.practiceNext : null;
  const nextHtml = next?.hint ? `<p class="assessment-note">${esc(next.hint)}</p>` : '';
```

3. 删掉低把握时的 `.practice-choice` 整块。

4. `refresh()` 里删掉 `#practice-listen-demo`、`#practice-manual-next`、`#practice-next` 的绑定。`startRecommendedPractice()` 可以留着，这次不再从结果卡调用。

5. `public/app.js` 的 `renderCard()` 删掉这三段绑定：

```javascript
  on('#practice-listen-demo', () => { discardAutoRecording(); playDemo(word.id); });
  on('#practice-manual-next', () => { discardAutoRecording(); nextCard(); });
  on('#practice-next', () => {
    discardAutoRecording();
    startRecommendedPractice(attempt?.assessment?.practiceNext);
  });
```

保留 `#retry-assess`、`#play-demo`、`#play-child`、`#record`、`#next-card`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test practice-ui.test.mjs`

Expected: PASS

- [ ] **Step 5: Commit**

Do not commit unless the user asks.

---

### Task 2: 读清楚后自动前进，且不显示留在这里

**Files:**
- Modify: `public/practice.js:104-165`
- Modify: `public/learning.js:467-505`
- Test: `practice-ui.test.mjs`

**Interfaces:**
- Consumes: `state.autoNext`, `state.autoAssess`, `practiceCanAutoAdvance(result)`, `nextCard()`
- Produces:
  - `autoAdvanceHtml()` 始终返回空字符串
  - `practiceAdvanceControl(event)`：只有点到 `#play-demo`、`#play-child`、`#record`、`#play-detail`、`#open-guide`、`#previous-card`、`#next-card`、`#practice-parent`、`#back`，或按下 `ArrowLeft` / `ArrowRight` 时返回 `true`
  - 自动前进等待期间，点空白处不取消

- [ ] **Step 1: Write the failing test**

在 `practice-ui.test.mjs` 末尾追加：

```javascript
test('clear readings auto-advance without a stay button, and blank taps do not cancel', () => {
  const practiceSource = fs.readFileSync(path.join(root, 'public/practice.js'), 'utf8');
  const learningSource = fs.readFileSync(path.join(root, 'public/learning.js'), 'utf8');
  assert.match(practiceSource, /function autoAdvanceHtml\(\) \{\s*return '';\s*\}/);
  assert.doesNotMatch(practiceSource, /留在这里|马上进入下一个|马上完成这一组|cancel-auto-next/);
  assert.match(practiceSource, /function practiceAdvanceControl\(/);
  assert.match(practiceSource, /#play-demo, #play-child, #record, #play-detail, #open-guide, #previous-card, #next-card, #practice-parent, #back/);
  assert.match(practiceSource, /state\.autoNext && state\.autoAssess && isGoodResult\(attempt\.assessment\)/);
  assert.match(practiceSource, /Math\.max\(1600, rewardDuration \+ 300\)/);
  assert.match(learningSource, /afterPracticeAssessment\(attempt, interaction === practiceInteraction\)/);

  const context = { console };
  vm.createContext(context);
  vm.runInContext(`${practiceSource}\nthis.practiceAdvanceControl = practiceAdvanceControl;`, context);

  const button = { closest: (selector) => selector.includes('#play-child') ? button : null };
  const blank = { closest: () => null };
  assert.equal(context.practiceAdvanceControl({ type: 'pointerdown', target: button }), true);
  assert.equal(context.practiceAdvanceControl({ type: 'pointerdown', target: blank }), false);
  assert.equal(context.practiceAdvanceControl({ type: 'keydown', key: 'ArrowRight', target: blank }), true);
  assert.equal(context.practiceAdvanceControl({ type: 'keydown', key: 'a', target: blank }), false);
});
```

这段测试会执行整个 `practice.js`。文件顶部的 `document.addEventListener` 需要在 `vm` 里提供最小 `document`：

把测试里的 context 改成：

```javascript
  const context = {
    console,
    document: { addEventListener() {}, hidden: false, querySelector() { return null; } },
    state: {},
  };
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test practice-ui.test.mjs`

Expected: FAIL，因为 `autoAdvanceHtml()` 仍返回「留在这里」，并且还没有 `practiceAdvanceControl()`。

- [ ] **Step 3: Write minimal implementation**

在 `public/practice.js` 中替换自动前进相关函数和监听：

```javascript
function autoAdvanceHtml() {
  return '';
}

function updateAutoAdvanceUI() {
  const el = document.querySelector('#auto-next');
  if (!el) return;
  el.innerHTML = '';
  el.hidden = true;
}

function cancelAutoAdvance() {
  if (autoAdvanceTimer) clearTimeout(autoAdvanceTimer);
  autoAdvanceTimer = null;
  autoAdvanceAttempt = null;
  updateAutoAdvanceUI();
}

const PRACTICE_ADVANCE_CONTROLS = '#play-demo, #play-child, #record, #play-detail, #open-guide, #previous-card, #next-card, #practice-parent, #back';

function practiceAdvanceControl(event) {
  if (!event) return false;
  if (event.type === 'keydown') return event.key === 'ArrowLeft' || event.key === 'ArrowRight';
  const target = event.target;
  return Boolean(target && typeof target.closest === 'function' && target.closest(PRACTICE_ADVANCE_CONTROLS));
}

function afterPracticeAssessment(attempt, allowAdvance = true) {
  if (state.view !== 'practice' || currentAttempt() !== attempt || state.recording || state.requestingMic || state.uploading) return;
  const rewardDuration = rewardAssessment(attempt);
  if (allowAdvance && typeof startCoach === 'function' && coachEnabled() && !isGoodResult(attempt.assessment)
      && !state.marksByIndex[state.index] && !document.hidden && !document.querySelector('dialog[open]')) {
    const token = state.viewToken;
    setTimeout(() => {
      if (token === state.viewToken && state.view === 'practice' && currentAttempt() === attempt
          && !state.recording && !document.hidden && !document.querySelector('dialog[open]')) startCoach(attempt);
    }, Math.max(500, rewardDuration + 250));
  }
  if (allowAdvance && !savingMark && state.autoNext && state.autoAssess && isGoodResult(attempt.assessment)
      && !state.marksByIndex[state.index] && !cardNeedsReview(state.index) && !document.hidden && !document.querySelector('dialog[open]')
      && (!state.playingRole || state.playingRole === 'reward')) {
    cancelAutoAdvance();
    const token = state.viewToken;
    autoAdvanceAttempt = attempt;
    autoAdvanceTimer = setTimeout(() => {
      autoAdvanceTimer = null;
      autoAdvanceAttempt = null;
      if (token === state.viewToken && state.view === 'practice' && currentAttempt() === attempt
          && !document.hidden && !document.querySelector('dialog[open]')) nextCard();
      else updateAutoAdvanceUI();
    }, Math.max(1600, rewardDuration + 300));
  }
  renderCard();
}

let practiceInteraction = 0;
document.addEventListener('pointerdown', (event) => {
  if (!practiceAdvanceControl(event)) return;
  practiceInteraction += 1;
  if (autoAdvanceTimer) cancelAutoAdvance();
}, true);
document.addEventListener('keydown', (event) => {
  if (!practiceAdvanceControl(event)) return;
  practiceInteraction += 1;
  if (autoAdvanceTimer) cancelAutoAdvance();
}, true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancelAutoAdvance();
});
```

`#auto-next` 节点可以继续留在 `renderCard()` 里，但保持隐藏且为空。打开家长窗口会点到 `#practice-parent`，因此会取消自动前进。开始录音会点到 `#record`，同样取消。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test practice-ui.test.mjs`

Expected: PASS

若 `vm` 执行 `practice.js` 时还缺全局变量，只补测试上下文里实际缺的名字，例如 `currentAttempt`、`rewardAssessment`，不要改生产逻辑来迁就测试。

- [ ] **Step 5: Commit**

Do not commit unless the user asks.

---

### Task 3: 底部「上一个」改成图标按钮

**Files:**
- Modify: `public/app.js:1018-1022`
- Modify: `public/styles.css:437`
- Modify: `public/styles.css:479-480`
- Modify: `public/styles.css:516-517`
- Modify: `public/styles.css:555-557`
- Test: `practice-ui.test.mjs`

**Interfaces:**
- Consumes: `icon('back')`
- Produces: `#previous-card` 只包含返回箭头，`aria-label="上一个"`；点击区域至少 44×44 像素；窄屏 `#next-card` 占主要宽度。

- [ ] **Step 1: Write the failing test**

在 `practice-ui.test.mjs` 末尾追加：

```javascript
test('practice previous control is an icon button and next keeps the remaining width', () => {
  const appSource = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
  assert.match(appSource, /id="previous-card"[^>]*aria-label="上一个"/);
  assert.doesNotMatch(appSource, /id="previous-card"[\s\S]{0,180}上一个<\/button>/);
  assert.match(appSource, /id="next-card"[\s\S]{0,120}下一个/);
  assert.match(css, /#previous-card \{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;/);
  assert.match(css, /@media \(max-width: 699px\) \{[\s\S]*?#previous-card \{[^}]*flex:\s*none;/);
  assert.match(css, /@media \(max-width: 699px\) \{[\s\S]*?#next-card \{[^}]*flex:\s*1;/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test practice-ui.test.mjs`

Expected: FAIL，因为当前按钮文字仍是「上一个」，CSS 也还没有 `#previous-card` 的 44px 规则。

- [ ] **Step 3: Write minimal implementation**

`public/app.js`：

```javascript
          <button class="secondary drill-prev" id="previous-card" aria-label="上一个" ${locked || state.index === 0 ? 'disabled' : ''}>${icon('back')}</button>
          <button class="primary" id="next-card" ${disabled}>${last ? '完成啦' : '下一个'}${icon('next')}</button>
```

`public/styles.css` 在 `.drill-nav button { min-width: 126px; min-height: 52px; font-size: 18px; }` 后面加上：

```css
.drill-nav #previous-card { min-width: 44px; min-height: 44px; width: 52px; padding: 0; }
.drill-nav #previous-card .icon { width: 24px; height: 24px; }
```

把三处会把底部按钮拉成等宽的规则改成「上一个」固定、 「下一个」伸展：

`@media (min-width: 700px) and (max-width: 1024px)`：

```css
  .drill-nav { width: 100%; }
  .drill-nav button { min-width: 0; }
  .drill-nav #previous-card { flex: none; }
  .drill-nav #next-card { flex: 1; }
```

`@media (max-width: 699px)`：

```css
  .drill-nav button { min-width: 0; min-height: 46px; font-size: 17px; padding: 6px 10px; }
  .drill-nav #previous-card { flex: none; min-height: 44px; padding: 0; }
  .drill-nav #next-card { flex: 1; }
```

`@media (min-width: 600px) and (max-height: 550px) and (orientation: landscape)`：

```css
  .drill-nav button { min-height: 40px; min-width: 100px; font-size: 15px; padding: 4px 10px; }
  .drill-nav #previous-card { flex: none; min-width: 44px; min-height: 44px; width: 44px; padding: 0; }
  .drill-nav #next-card { flex: none; }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test practice-ui.test.mjs`

Expected: PASS

- [ ] **Step 5: Commit**

Do not commit unless the user asks.

---

### Task 4: 同步说明并做整页验收

**Files:**
- Modify: `README.md:33`
- Test: `practice-ui.test.mjs`
- Verify: `http://127.0.0.1:3002/`

**Interfaces:**
- Consumes: Task 1–3 完成后的跟读页
- Produces: README 与页面行为一致；`npm test` 通过；浏览器里能走完读清楚自动前进、说得不好停留、图标回到上一题并回听。

- [ ] **Step 1: Write the failing README assertion**

在 `practice-ui.test.mjs` 末尾追加：

```javascript
test('README no longer tells children to tap stay during auto-advance', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /读得清楚时会自动进入下一个词/);
  assert.doesNotMatch(readme, /留在这里/);
  assert.match(readme, /需要纠正时会停留在当前词/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test practice-ui.test.mjs`

Expected: FAIL，因为 README 仍写着「期间可以点击『留在这里』取消」。

- [ ] **Step 3: Update README**

把 README 里这句：

```text
读得清楚时会自动进入下一个词，期间可以点击「留在这里」取消；需要纠正时会停留在当前词。
```

改成：

```text
读得清楚时会自动进入下一个词；需要纠正时会停留在当前词，孩子可以再听示范、再说一次、回听自己的录音，或点「下一个」。想回听上一题时，可以先进入下一题，再点底部箭头回到上一题。
```

兔兔陪练段落里如果仍写着进入小练习前可以留在当前词，不要改那一段。

- [ ] **Step 4: Run the full test suite**

Run: `npm test`

Expected: 全部通过。若其他测试仍断言结果卡上的「再听示范」或「先听一听，分一分」，按本规格改那些断言，不要把按钮加回结果卡。

- [ ] **Step 5: Rebuild and verify in the browser**

Run: `docker compose up -d --build`

然后打开 `http://127.0.0.1:3002/`，用现有孩子档案走跟读页，不要改训练计划：

1. 开始一组至少 2 个词的练习。底部「上一个」只看到返回箭头，看不到「上一个」三个字；「下一个」仍有文字。
2. 读清楚一题。结果卡出现分数后自动进入下一题；页面上没有「留在这里」，也没有「马上进入下一个」。
3. 自动进入下一题后，点底部箭头回到上一题，再点「听我的」，确认能回听刚才的录音。
4. 一组最后一题读清楚后，自动完成本组并进入总结。
5. 故意读得不清楚，或等到出现低把握结果。页面停在当前词，能看到分数或提示；结果卡上没有「再听示范」和「下一个」。右侧「听一听」「再说一次」「听我的」和底部「下一个」仍可用。
6. 从某个音的字词清单点一个字。读清楚后回到该音清单。
7. 如方便，在家长中心临时关闭「读得清楚后自动进入下一个」，确认读清楚后停在当前页；验收后把该开关恢复原样。

- [ ] **Step 6: Commit**

Do not commit unless the user asks.
