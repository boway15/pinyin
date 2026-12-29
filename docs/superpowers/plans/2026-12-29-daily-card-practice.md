# 每日音卡片主练 Implementation Plan

> **For agentic workers:** Implement task-by-task. Do not commit unless the user asks.

**Goal:** 有训练计划时，孩子每天先按计划音做音卡片主练，再做大约 12 个词的每日小测。看看这个音仍只用于看发音和点一个字。

**Architecture:** 现有 `/api/daily` 的 12 词任务保留，改称每日小测，继续作为阶段观察和进阶依据。新增当天主练：服务端按每个计划音的当前阶段取材料，抽出家长设定的数量，同一天保持同一批词。网页用现有跟读练习按每组 16 个来练，并显示共几组、当前第几组。点字跟读仍是 `sheet-word`，不计入主练和小测。

**Tech Stack:** 现有 Node 服务、SQLite、原生网页脚本、`node --test`、Docker 网页 `http://127.0.0.1:3002`、浏览器验收。

## Global Constraints

- 规格：`docs/superpowers/specs/2026-12-29-daily-card-practice-design.md`
- 每个计划音每天主练数量只能是 8、16、24、32、40、48、56、64，默认 32
- 每组 16 个。最后一组可以少于 16 个
- 四个计划音都设成 64 时，一天主练最多 256 个词
- 主练按计划音依次进行。一个音练完，再进入下一个音
- 阶段取词：先能发出取示范音和音节，不够再补词语；减少提示取音节和词语，确认后不再先播放答案；音节先取音节，不够再补词语；词语取该音词语，`g`、`k`、`r`、`l` 用医院练习单里的词语；短句和日常保持先取短句，没有短句时先用词语并告诉家长
- 同一天再打开，主练和小测都还是今天已经排出的题
- 小测大约 12 个词。阶段观察和进阶主要看小测，进阶仍由家长确认
- 看看这个音里点一个字，只练这一个，不计入主练组数，也不计入小测的说过和跳过
- 不改评测题库、评测流程、小程序、发音辅助
- 不自动诊断，不自动进阶
- 不删减词库或医院练习单
- 提交仅在用户要求时进行
- 工作区已有其他未提交改动，只改本计划列出的文件
- 验收时不要改家里当前的目标音和阶段。家里主练数量保持默认 32

## File Structure

- Create: `card-main.mjs` — 主练数量、阶段材料池、按天固定抽词、分组进度
- Create: `card-main.test.mjs` — 数量、阶段取词、同日固定、改数量后保留已练词
- Create: `daily-card-practice.test.mjs` — 首页、主练、小测、家长设置、点字不计数的页面约定
- Modify: `evaluation.mjs` — 保存 `cardQuota`，生成和读取当天主练，`GET /api/daily` 带上 `cardMain`
- Modify: `server.mjs` — 如需把主练进度接口挂到现有 evaluation 路由之外，只加这一处转发
- Modify: `public/evaluation-ui.js` — 首页主练在前、小测在后；计划页增加每个音每天主练
- Modify: `public/app.js` — 开始主练、组间休息、看看这个音的说明
- Modify: `public/course.js` — 主练一组结束后显示组数，继续下一组或下一个音
- Modify: `public/coach.js` — `card-main` 可以进入兔兔陪练
- Modify: `sound-card-practice.test.mjs`、`plan-sets.test.mjs`、`assist-ui.test.mjs` — 改掉「首页只保留 12 词今天的练习」的旧约定
- Modify: `training-cycle-api.test.mjs` — 计划接口增加默认 `cardQuota: 32`，小测仍约 12 词
- Modify: `README.md` — 改成主练、小测、看看这个音

`practice-quota.js` 继续留着。主练分组使用固定的 16，不读取孩子本地的每组数量。

---

### Task 1: Failing tests for daily card practice

**Files:**
- Create: `card-main.test.mjs`
- Create: `daily-card-practice.test.mjs`
- Modify: `sound-card-practice.test.mjs`
- Modify: `plan-sets.test.mjs`
- Modify: `assist-ui.test.mjs:140-151`

**Interfaces:**
- Consumes: 当前首页、计划页、`/api/daily`
- Produces: 失败测试。后续任务实现 `normalizeCardQuota`、`cardStagePool`、`buildCardMain`、`cardQuota`

- [ ] **Step 1: Write the card-main unit tests**

```javascript
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CARD_QUOTA_SIZES, CARD_GROUP_SIZE, normalizeCardQuota, cardStagePool, buildCardMain, cardGroupMeta,
} from './card-main.mjs';

const syllables = [{ id: 'syl-g-ga', text: '嘎', speak: '嘎', sound: 'g', level: 'syllable' }];
const words = [{ id: 'w-g-gege', text: '哥哥', sound: 'g', level: 'word' }];
const hospitalWords = [
  { id: 'hospital-g-ge', text: '哥', sound: 'g', level: 'word', hospitalSection: 'single' },
  { id: 'hospital-g-gezi', text: '鸽子', sound: 'g', level: 'word', hospitalSection: 'double-start' },
];
const sentences = [{ id: 's-g-1', text: '哥哥回家', sound: 'g', level: 'sentence' }];

test('card quota accepts only multiples of 8 from 8 to 64', () => {
  assert.deepEqual(CARD_QUOTA_SIZES, [8, 16, 24, 32, 40, 48, 56, 64]);
  assert.equal(CARD_GROUP_SIZE, 16);
  assert.equal(normalizeCardQuota(32), 32);
  assert.equal(normalizeCardQuota(7), 32);
  assert.equal(normalizeCardQuota(64), 64);
});

test('stage pools follow the daily card materials', () => {
  const library = {
    guides: { g: { audioId: 'guide-g', char: '哥', pinyin: 'gē' } },
    syllables, words, hospitalItems: hospitalWords, lessonItems: sentences,
  };
  assert.deepEqual(cardStagePool(library, 'g', 1).map((item) => item.id), ['guide-g', 'hospital-g-ge', 'hospital-g-gezi']);
  assert.deepEqual(cardStagePool(library, 'g', 2).map((item) => item.id), ['hospital-g-ge', 'hospital-g-gezi']);
  assert.deepEqual(cardStagePool(library, 'g', 4).map((item) => item.id), ['hospital-g-gezi']);
  assert.equal(cardStagePool(library, 'g', 5)[0].id, 's-g-1');
});

test('same day keeps the drawn words and groups of 16', () => {
  const pool = Array.from({ length: 40 }, (_, i) => ({ id: `w${i}`, text: `词${i}`, sound: 'g' }));
  const first = buildCardMain({
    day: '2026-12-29', planId: 'plan-1', quota: 32,
    targets: [{ sound: 'g', stage: 4, stageKey: 'k1', pool }],
  });
  const second = buildCardMain({
    day: '2026-12-29', planId: 'plan-1', quota: 32,
    targets: [{ sound: 'g', stage: 4, stageKey: 'k1', pool }],
    previous: first,
  });
  assert.equal(first.sounds[0].wordIds.length, 32);
  assert.deepEqual(second.sounds[0].wordIds, first.sounds[0].wordIds);
  assert.deepEqual(cardGroupMeta(32, 0), { groupSize: 16, groupCount: 2, groupIndex: 1 });
  assert.deepEqual(cardGroupMeta(32, 16), { groupSize: 16, groupCount: 2, groupIndex: 2 });
  assert.deepEqual(cardGroupMeta(24, 16), { groupSize: 16, groupCount: 2, groupIndex: 2 });
});
```

- [ ] **Step 2: Write the page tests**

`daily-card-practice.test.mjs` reads source files and asserts:

```javascript
test('planned home starts with card practice, then the quiz', () => {
  assert.match(ui, /今天的主练/);
  assert.match(ui, /每日小测/);
  assert.match(ui, /cardMain/);
  assert.doesNotMatch(ui, /今天的练习 · 约 10～15 分钟/);
});

test('parent plan sets how many words each sound practices today', () => {
  const editor = ui.slice(ui.indexOf('function evPlanEditor'), ui.indexOf('function evBindPlanEditor'));
  assert.match(editor, /每个音每天主练/);
  assert.match(editor, /cardQuota/);
  assert.match(editor, /\[8,\s*16,\s*24,\s*32,\s*40,\s*48,\s*56,\s*64\]/);
});

test('card main practice shows group counts and does not use tap-one-word sessions', () => {
  assert.match(app, /type: 'card-main'/);
  assert.match(course, /第 \$\{.*groupIndex.*\} 组|第 .* 组 · 共 .* 组/);
  assert.match(coach, /COACH_TYPES[\s\S]*'card-main'/);
});
```

Also change the old tests that still require the 12-word block to be the only today practice:

- `sound-card-practice.test.mjs`: home note becomes「想看某个音怎么发，就点这个音。点一个字只练这一个。」点字测试保持不变。
- `plan-sets.test.mjs`: 首页断言改为 `今天的主练` 和 `每日小测`，继续要求说过/跳过只出现在小测。
- `assist-ui.test.mjs`: 把 `今天的练习 · 约 10～15 分钟` 改成 `每日小测`。

- [ ] **Step 3: Run the new tests and confirm they fail**

Run: `node --test card-main.test.mjs daily-card-practice.test.mjs sound-card-practice.test.mjs plan-sets.test.mjs assist-ui.test.mjs`

Expected: FAIL。`card-main.mjs` 还不存在，首页仍是「今天的练习」。

---

### Task 2: Server builds the same-day card practice

**Files:**
- Create: `card-main.mjs`
- Modify: `evaluation.mjs:100-108`, `evaluation.mjs:754-758`, `evaluation.mjs:805-858`, `evaluation.mjs:1832-1843`
- Test: `card-main.test.mjs`
- Test: `training-cycle-api.test.mjs`

**Interfaces:**
- Consumes: `library.guides`、`library.syllables`、`library.words`、`library.hospital`、`library.hospitalItems`、`library.lessonItems`、`syllablesFor`、`practiceSentences`
- Produces:
  - `normalizeCardQuota(value) -> 8|16|24|32|40|48|56|64`
  - `cardStagePool(library, sound, stage) -> item[]`
  - `buildCardMain({ day, planId, quota, targets, previous }) -> { quota, groupSize: 16, sounds: [{ sound, stage, stageKey, wordIds, doneIds, shortage }] }`
  - `cardGroupMeta(total, doneCount) -> { groupSize: 16, groupCount, groupIndex }`
  - `plan.cardQuota`
  - `GET /api/daily` 增加 `cardMain`
  - `POST /api/card-main/progress` body `{ sound, wordId }`

- [ ] **Step 1: Implement `card-main.mjs`**

抽词必须同一天可重复算出来。使用固定种子，不要用 `Math.random()`：

```javascript
export const CARD_QUOTA_SIZES = [8, 16, 24, 32, 40, 48, 56, 64];
export const CARD_GROUP_SIZE = 16;
export const CARD_QUOTA_DEFAULT = 32;

export function normalizeCardQuota(value) {
  const size = Number(value);
  return CARD_QUOTA_SIZES.includes(size) ? size : CARD_QUOTA_DEFAULT;
}

function hashSeed(text) {
  let hash = 2166136261;
  for (const char of String(text)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seedText) {
  let seed = hashSeed(seedText) || 1;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
```

`cardStagePool` 规则：

- `g`、`k`、`r`、`l` 且存在医院练习单时，单字部分当作音节，其余部分当作词语。
- 其他音：音节用 `library.syllables` 中该音的条目，不够时再用 `syllablesFor`；词语用 `library.words`。
- 阶段 1：示范音、音节，然后词语。
- 阶段 2 和 3：音节，然后词语。
- 阶段 4：只要词语。
- 阶段 5 和 6：短句，没有短句时用词语，并返回 shortage 文案「还没有短句材料，今天先用词语练习。」
- 同一 `id` 只保留一次。
- 排除评测占用文本的规则继续沿用 `evaluation.mjs` 现有 `evalTexts` / `UNSUITABLE`。把这两个集合作为 `cardStagePool` 的可选参数传入。

`buildCardMain`：

- 按 `targets` 原顺序，每个音用种子 `${day}:${planId}:${sound}:${stageKey}:${quota}` 洗牌后取 `min(quota, pool.length)` 个。
- 如果 `previous` 里这个音已有 `wordIds`，且阶段、数量都没变，直接沿用。
- 如果只改了数量：保留仍在新池子里的已取词和 `doneIds`，再按同一颗种子补足或截到新数量。已练过的词留下。
- 材料不足时，`wordIds` 等于现有全部，并写 shortage。

`cardGroupMeta(total, doneCount)`：

```javascript
export function cardGroupMeta(total, doneCount) {
  const count = Math.max(0, Number(total) || 0);
  const done = Math.min(count, Math.max(0, Number(doneCount) || 0));
  const groupCount = Math.max(1, Math.ceil(count / CARD_GROUP_SIZE) || 1);
  const groupIndex = done >= count ? groupCount : Math.floor(done / CARD_GROUP_SIZE) + 1;
  return { groupSize: CARD_GROUP_SIZE, groupCount, groupIndex };
}
```

- [ ] **Step 2: Store quota and today's card practice**

`training_plans` 增加列，已有库用迁移补上：

```sql
ALTER TABLE training_plans ADD COLUMN card_quota INTEGER NOT NULL DEFAULT 32;
```

若列已存在则跳过。`getPlan` 返回 `cardQuota: normalizeCardQuota(row.card_quota)`。`dailyGoal` 继续固定为 12，只表示小测。

新增表：

```sql
CREATE TABLE IF NOT EXISTS daily_card_tasks (
  id TEXT PRIMARY KEY,
  child_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  day TEXT NOT NULL,
  data_json TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS daily_card_tasks_child ON daily_card_tasks(child_id, day);
```

`GET /api/daily` 在已有 `plan`、`daily` 之外返回 `cardMain`。没有计划时 `cardMain` 为 `null`。有计划时确保当天有一条 active 记录。

`POST /api/plan` 接受可选 `cardQuota`。未传时沿用旧值，没有旧值时用 32。非法数字返回 400，错误信息「每个音每天主练数量无效」。保存后，当天小测仍按现有规则保留已做题；当天主练按新数量重排未练的音。

`POST /api/card-main/progress`：当前孩子、当天、该音的 `wordId` 必须在今天的 `wordIds` 里。写入 `doneIds`，重复提交保持已完成。返回最新 `cardMain`。

`cardMain` 视图：

```javascript
{
  id, day, quota, groupSize: 16,
  sounds: [{
    sound, stage, stageKey, wordIds, doneIds, shortage,
    total, done, groupCount, groupIndex
  }],
  doneSounds, totalSounds
}
```

- [ ] **Step 3: Add API coverage and keep quiz tests passing**

在 `training-cycle-api.test.mjs` 增加：

```javascript
test('card practice stays the same today and quiz stays about 12 words', async (t) => {
  const { request } = await withServer(t);
  await request('/api/plan', { method: 'POST', body: { targets: ['g', 'k'], cardQuota: 32 } });
  const first = await request('/api/daily');
  const second = await request('/api/daily');
  assert.equal(first.body.plan.cardQuota, 32);
  assert.equal(first.body.cardMain.sounds.length, 2);
  assert.equal(first.body.cardMain.sounds[0].wordIds.length, 32);
  assert.deepEqual(second.body.cardMain.sounds[0].wordIds, first.body.cardMain.sounds[0].wordIds);
  assert.ok(first.body.daily.tasks.length >= 10);
  assert.ok(first.body.daily.tasks.length <= 12);
  const wordId = first.body.cardMain.sounds[0].wordIds[0];
  const progressed = await request('/api/card-main/progress', { method: 'POST', body: { sound: 'g', wordId } });
  assert.equal(progressed.status, 200);
  assert.equal(progressed.body.cardMain.sounds[0].done, 1);
  assert.equal(first.body.daily.spoken, 0);
});
```

原测试 `assert.equal(saved.body.plan.dailyGoal, 12)` 保持不变。

- [ ] **Step 4: Run server tests**

Run: `node --test card-main.test.mjs training-cycle-api.test.mjs`

Expected: PASS

---

### Task 3: Home shows card practice before the quiz

**Files:**
- Modify: `public/evaluation-ui.js:2170-2210`
- Modify: `public/app.js:703-716`
- Modify: `public/assist.js` 返回文案，如果仍写「回到今天的练习」
- Test: `daily-card-practice.test.mjs`
- Test: `sound-card-practice.test.mjs`
- Test: `assist-ui.test.mjs`

**Interfaces:**
- Consumes: `GET /api/daily` 的 `plan`、`cardMain`、`daily`
- Produces: 首页按钮 `data-home="card-main"` 和 `data-home="daily"`。`startCardMain()` 在 Task 4 实现，本任务先接到这个函数名。

- [ ] **Step 1: Paint the planned home in the spec order**

有计划和 `cardMain` 时，首页主卡片改为：

```javascript
html += `<div class="ev-card ev-home-card">
  <div class="home-hero home-hero-static">
    <span class="home-hero-copy">
      <span class="ev-tag">今天的主练</span>
      <strong>${cardDone ? '今天的主练完成啦' : '一起动动小嘴巴吧'}</strong>
      <span>${targets ? `今天练 ${evE(targets)}` : ''}</span>
    </span>
  </div>
  ${cardMain.sounds.map((item) => `<p>${evE(evTargetLabel(item.sound))} · 已练 ${item.done} / ${item.total} · 第 ${item.groupIndex} 组 / 共 ${item.groupCount} 组</p>`).join('')}
  <button class="primary wide ev-big" data-home="card-main">${cardDone ? '看看今天的主练' : cardStarted ? '继续今天的主练' : '开始主练'}</button>
</div>`;
html += `<div class="ev-card ev-home-card">
  <span class="ev-tag">每日小测</span>
  <p>说过 ${spoken} · 跳过 ${skipped} · 共 ${total}</p>
  <button class="secondary wide" data-home="daily">${quizDone ? '看看今天的小测' : '开始小测'}</button>
</div>`;
```

`data-home="card-main"` 调用 `startCardMain()`。`data-home="daily"` 继续 `renderDailyPractice()`。小测页标题改为「每日小测」。家长中心按钮「今天的练习」改为「每日小测」。

- [ ] **Step 2: Update the looking note**

`homeSoundPeekHtml()` 说明改为：

```javascript
<p class="note">想看某个音怎么发，就点这个音。点一个字只练这一个。</p>
```

有计划时仍然不出现「选一个音」磁贴。

- [ ] **Step 3: Run page tests**

Run: `node --test daily-card-practice.test.mjs sound-card-practice.test.mjs plan-sets.test.mjs assist-ui.test.mjs`

Expected: 首页和小测文案相关断言 PASS。主练开练相关断言仍可失败，留给 Task 4。

---

### Task 4: Practice card groups and keep tap-one-word separate

**Files:**
- Modify: `public/app.js`
- Modify: `public/course.js:347-391`
- Modify: `public/coach.js:2`
- Modify: `public/rewards.js`，仅当一组结束需要先写入主练进度
- Test: `daily-card-practice.test.mjs`

**Interfaces:**
- Consumes: `cardMain.sounds[].wordIds`、`doneIds`、`cardGroupMeta`
- Produces: `startCardMain()`，session plan `{ type: 'card-main', soundId, sounds, wordIds, groupIndex, groupCount }`

- [ ] **Step 1: Start the next unfinished group**

```javascript
async function startCardMain() {
  const data = await api('/api/daily');
  const main = data.cardMain;
  const current = main?.sounds.find((item) => item.done < item.total) || main?.sounds[0];
  if (!current) return renderHome();
  const pending = current.wordIds.filter((id) => !current.doneIds.includes(id));
  const group = pending.slice(0, 16);
  const metaDone = current.done;
  return startSession([current.sound], [], group, 'word', false, false, {
    type: 'card-main',
    soundId: current.sound,
    sounds: data.plan.targets,
    wordIds: current.wordIds,
    groupIndex: Math.floor(metaDone / 16) + 1,
    groupCount: Math.max(1, Math.ceil(current.total / 16)),
    stage: current.stage,
  });
}
```

练习页显示 `第 ${groupIndex} 组 · 共 ${groupCount} 组`。

阶段 2 及以上，这个音的主练不再先播放答案：`startSession` 在 `options.type === 'card-main' && options.stage >= 2` 时不要调用开场 `playDemo`。阶段 1 仍按原来的自动示范。

- [ ] **Step 2: Save progress and rest between groups**

每个主练词在说过、家长标记或跳过后，调用：

```javascript
await post('/api/card-main/progress', { sound: state.sessionPlan.soundId, wordId: currentWord().id });
```

一组结束时，`roundDoneHtml` 对 `card-main` 显示：

- 这个音还有未练的词：`第 N 组练完了。共 M 组。` 主按钮「继续下一组」
- 这个音练完且还有下一个计划音：`这个音练完了。接着练下一个音。` 主按钮「继续下一个音」
- 全部计划音练完：`今天的主练完成啦。` 主按钮「去做每日小测」，并保留「回到首页」

「休息一下」回到首页。继续时重新读取 `/api/daily`，从该音尚未完成的词接着取最多 16 个。不要重新抽词。

`COACH_TYPES` 加入 `'card-main'`。`sheet-word` 仍不写入主练进度。

- [ ] **Step 3: Run page and coach tests**

Run: `node --test daily-card-practice.test.mjs sound-card-practice.test.mjs coach.test.mjs`

Expected: PASS

---

### Task 5: Parent sets the daily card quota

**Files:**
- Modify: `public/evaluation-ui.js:1775-1842`
- Test: `daily-card-practice.test.mjs`
- Test: `training-cycle-api.test.mjs`

**Interfaces:**
- Consumes: `plan.cardQuota`
- Produces: 保存计划时提交 `cardQuota`

- [ ] **Step 1: Add the quota control to the plan editor**

在目标音列表上方加入：

```javascript
<label class="ev-note" for="ev-card-quota">每个音每天主练</label>
<select id="ev-card-quota">
  ${[8, 16, 24, 32, 40, 48, 56, 64].map((size) => `<option value="${size}" ${Number(plan?.cardQuota) === size ? 'selected' : ''}>${size}</option>`).join('')}
</select>
<p class="ev-note">每组 16 个。默认每个音 32 个，也就是 2 组。</p>
```

没有已保存数量时选中 32。说明文字不要再写「今天大约 12 个词」作为每天全部练习量。可改为「每天先做主练，再做大约 12 个词的小测。」

保存时：

```javascript
const cardQuota = Number(container.querySelector('#ev-card-quota').value);
const body = { targets: draft.targets, stages, cardQuota };
```

- [ ] **Step 2: Verify quota rebuild keeps finished words**

```javascript
test('changing card quota keeps words already practiced today', async (t) => {
  const { request } = await withServer(t);
  await request('/api/plan', { method: 'POST', body: { targets: ['g'], cardQuota: 16 } });
  const first = await request('/api/daily');
  const kept = first.body.cardMain.sounds[0].wordIds[0];
  await request('/api/card-main/progress', { method: 'POST', body: { sound: 'g', wordId: kept } });
  await request('/api/plan', { method: 'POST', body: { targets: ['g'], cardQuota: 32 } });
  const next = await request('/api/daily');
  assert.equal(next.body.plan.cardQuota, 32);
  assert.equal(next.body.cardMain.sounds[0].wordIds.length, 32);
  assert.ok(next.body.cardMain.sounds[0].wordIds.includes(kept));
  assert.ok(next.body.cardMain.sounds[0].doneIds.includes(kept));
});
```

- [ ] **Step 3: Run the quota tests**

Run: `node --test daily-card-practice.test.mjs training-cycle-api.test.mjs`

Expected: PASS

---

### Task 6: Docs and family verification

**Files:**
- Modify: `README.md:28`、`README.md:101`、`README.md:109`
- Test: `npm test`

**Interfaces:**
- Consumes: Tasks 2-5
- Produces: 家里网页上的主练、小测和默认 32 个

- [ ] **Step 1: Update README**

第一段使用说明改为：

```markdown
1. 首页给孩子看的是今天：有训练计划时，先做「今天的主练」。每个计划音按当前阶段取词，默认每个音 32 个、每组 16 个。主练后面是「每日小测」，大约 12 个词，用来看这个阶段说得怎么样。想看某个音怎么发时，点下面的「看看这个音」。点一个字或词，只练这一个，说完回到清单，不计入主练和小测。周期、复评、每个音每天主练的数量和确认计划，放在家长中心的「今天的计划」。没有训练计划时，首页可以「选一个音」。
```

把后文「今天的说话练习大约 12 个」改成小测大约 12 个，主练按家长设定的每个音数量进行。

- [ ] **Step 2: Run the full suite**

Run: `npm test`

Expected: 全部通过

- [ ] **Step 3: Rebuild the family app and check the live pages**

Run: `docker compose up -d --build`

然后打开 `http://127.0.0.1:3002/`：

- 首页顺序是今天的主练、每日小测、看看这个音
- 主练显示 g、k、l、r，每个音默认 32 个，并显示组数
- 开始主练后能看到「第 1 组 · 共 2 组」
- 看看这个音里点「嘎」，仍然只有 1 / 1，返回后主练已练数量和小测说过/跳过不变
- 不要保存训练计划，不要改目标音和阶段
- 小测仍是原来的说过、跳过、共 12

若主练接口会新建当天主练记录，这是预期行为。不要为了验收去重做小测或清空进度。

---

## Spec coverage

- 首页顺序、主练依次练计划音：Task 3、Task 4
- 阶段取词和材料不足：Task 2
- 数量 8 到 64、默认 32、每组 16、显示组数：Task 2、Task 4、Task 5
- 同一天固定题目：Task 2
- 小测约 12 词，进阶看小测并由家长确认：Task 2 保留现有 daily 与 mastery，Task 3 改称呼
- 点字不计数：Task 4
- 家长设置数量：Task 5
- 没有计划时仍可选音：Task 3 不改无计划首页
- 不改评测、小程序、发音辅助：全局约束
