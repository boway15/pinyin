# 发音辅助妙招加细 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把辅助中心里全部声母和韵母的妙招写细，并让稳住舌尖的示意图可以切换压舌板、棉签和小勺。

**Architecture:** 继续使用已完成的辅助中心。`content/assist.json` 按加细说明重写每条妙招，并增加 `toolChoices`、`swabPlace`。`public/learning.js` 画出小勺和不同位置的棉签。`public/assist.js` 在稳住舌尖的卡片上切换三种工具。不改评分、录音、小程序和口部练习动作。

**Tech Stack:** 现有 Node.js 静态服务、原生网页脚本、`node --test`。

## Global Constraints

- 界面名称仍用「发音辅助」「发音妙招」「口部练习」。
- 不改小程序（`miniprogram/`）。
- 不改评分算法、分数和练习记录。
- 不录音，不新增云端请求。
- 不把妙招自动插入自由跟读、陪练、评测、复习或分步学习。
- 不制作真实 GIF；内容里不填写 `gif`。
- 不增加新的口部练习动作。`mouthExercises` 保持现有 8 项和顺序。
- 页面继续写明：「这些办法只供家庭练习参考，有持续困难时请咨询言语治疗师。」
- 稳住舌尖的家长说明必须包含「只轻轻稳住舌尖」「不要压住整条舌头」「不要把工具往口腔深处送」，以及孩子抗拒、恶心、咳嗽或哭闹时马上停。
- 提交仅在用户要求时进行。
- 工作区里已有其他未提交改动。只改本计划列出的文件，不要还原或提交无关文件。
- 规格：`docs/superpowers/specs/2026-12-29-pronunciation-assist-detail-design.md`。

## File Structure

- Modify: `content/assist.json` — 全部音的加细妙招，保留 disclaimer 和 8 个口部练习
- Modify: `assist.test.mjs` — 加细内容、工具字段和安全文案测试
- Modify: `assist-shared.mjs` — 动画帧带上 `swabPlace`
- Modify: `public/learning.js` — 小勺叠加层，棉签按位置绘制
- Modify: `public/assist.js` — 压舌工具切换，帧传入 `swabPlace`
- Modify: `public/assist.css` — 工具切换按钮
- Modify: `assist-ui.test.mjs` — 示意图和切换按钮约定
- Modify: `README.md` — 补充工具切换说明
- Do not modify: `server.mjs`（已返回整个 `assist.json`）
- Do not modify: `public/app.js`、`public/index.html`、`miniprogram/`
- Do not modify: `mouthExercises`

---

### Task 1: 加细妙招内容和校验测试

**Files:**
- Modify: `assist.test.mjs`
- Modify: `content/assist.json`
- Test: `assist.test.mjs`

**Interfaces:**
- Consumes: `content/guides.json` 的全部音名；现有 `assist.json` 的 `disclaimer` 和 `mouthExercises`
- Produces: 更新后的 `content/assist.json`
- `Trick`: `{ id, child, parent, needsAdult, overlay, steps, toolChoices?, swabPlace? }`
- `toolChoices` 只出现在稳住舌尖的妙招，固定为 `["depressor","swab","spoon"]`
- 有 `toolChoices` 时 `overlay` 必须是 `depressor`，`needsAdult` 必须是 `true`
- `swabPlace` 只能是 `tip`、`gum`、`palate`、`lower-teeth`
- `overlay: "swab"` 时必须有 `swabPlace`
- `overlay` 允许值增加 `spoon`。内容文件里的妙招默认不用 `overlay: "spoon"`，小勺只通过页面切换出现

- [ ] **Step 1: Write the failing tests**

把 `assist.test.mjs` 里的 overlay 集合改成：

```javascript
const overlays = new Set(['paper', 'swab', 'depressor', 'spoon', 'pinch-nose', 'throat', 'mirror', 'hand-breath', 'none']);
const swabPlaces = new Set(['tip', 'gum', 'palate', 'lower-teeth']);
const tipHoldSounds = ['g', 'k', 'h', 'ang', 'eng', 'ing', 'ong', 'iang', 'uang', 'ueng', 'iong'];
```

把原来的 `g and k adult notes keep the tongue tip safe` 换成下面这些测试。保留文件中其余现有测试，但把 `single vowel parent notes match guides` 改成只检查家长说明非空，因为加细后韵母说明会比 `guides.json` 更长：

```javascript
test('single vowel parent notes stay present', () => {
  for (const id of ['a', 'o', 'e', 'i', 'u', 'v']) {
    assert.ok(assist.sounds[id].tricks[0].parent);
  }
});

test('tip-hold tricks offer three tools and safety notes', () => {
  for (const soundId of tipHoldSounds) {
    const trick = assist.sounds[soundId].tricks.find((item) => item.toolChoices);
    assert.ok(trick, `${soundId} tip-hold trick`);
    assert.deepEqual(trick.toolChoices, ['depressor', 'swab', 'spoon']);
    assert.equal(trick.overlay, 'depressor');
    assert.equal(trick.needsAdult, true);
    assert.match(trick.parent, /只轻轻稳住舌尖/);
    assert.match(trick.parent, /不要压住整条舌头/);
    assert.match(trick.parent, /不要把工具往口腔深处送/);
    assert.match(trick.parent, /压舌板/);
    assert.match(trick.parent, /棉签/);
    assert.match(trick.parent, /小勺/);
    assert.match(trick.parent, /抗拒|恶心|咳嗽/);
  }
});

test('swab tricks name a contact place', () => {
  for (const [soundId, entry] of Object.entries(assist.sounds)) {
    for (const trick of entry.tricks) {
      if (trick.overlay === 'swab') {
        assert.ok(swabPlaces.has(trick.swabPlace), `${soundId} ${trick.id} swabPlace`);
      }
      if (trick.toolChoices) {
        assert.equal(trick.swabPlace, undefined, `${soundId} ${trick.id} toolChoices swabPlace`);
      }
    }
  }
});

test('k l r and back nasals have the detailed trick sets', () => {
  assert.equal(assist.sounds.k.tricks.length, 3);
  assert.ok(assist.sounds.k.tricks.some((trick) => /哥/.test(trick.child + trick.parent)));
  assert.equal(assist.sounds.l.tricks.length, 3);
  assert.ok(assist.sounds.l.tricks.some((trick) => trick.swabPlace === 'gum'));
  assert.ok(assist.sounds.l.tricks.some((trick) => trick.overlay === 'pinch-nose'));
  assert.ok(assist.sounds.l.tricks.some((trick) => trick.overlay === 'mirror'));
  assert.equal(assist.sounds.r.tricks.length, 3);
  assert.ok(assist.sounds.r.tricks.some((trick) => trick.swabPlace === 'palate'));
  assert.ok(assist.sounds.r.tricks.some((trick) => trick.overlay === 'throat'));
  assert.ok(assist.sounds.r.tricks.some((trick) => /诗/.test(trick.child + trick.parent)));
  for (const soundId of ['ang', 'eng', 'ing', 'ong']) {
    assert.equal(assist.sounds[soundId].tricks.length, 3, soundId);
    assert.ok(assist.sounds[soundId].tricks.some((trick) => trick.toolChoices), soundId);
    assert.ok(assist.sounds[soundId].tricks.some((trick) => trick.overlay === 'pinch-nose'), soundId);
  }
  assert.match(assist.sounds.ang.tricks.map((trick) => trick.parent).join('\n'), /an/);
  assert.match(assist.sounds.ing.tricks.map((trick) => trick.parent).join('\n'), /in/);
  assert.match(assist.sounds.ong.tricks.map((trick) => trick.child + trick.parent).join('\n'), /东/);
});

test('flat and curled sounds include mirror paper or swab cues', () => {
  assert.ok(assist.sounds.z.tricks.some((trick) => trick.overlay === 'mirror'));
  assert.ok(assist.sounds.z.tricks.some((trick) => trick.swabPlace === 'lower-teeth'));
  assert.ok(assist.sounds.c.tricks.some((trick) => trick.overlay === 'paper'));
  assert.ok(assist.sounds.c.tricks.some((trick) => trick.swabPlace === 'lower-teeth'));
  assert.ok(assist.sounds.s.tricks.some((trick) => trick.overlay === 'paper'));
  assert.ok(assist.sounds.s.tricks.some((trick) => trick.swabPlace === 'lower-teeth'));
  assert.ok(assist.sounds.zh.tricks.some((trick) => trick.swabPlace === 'palate'));
  assert.ok(assist.sounds.ch.tricks.some((trick) => trick.overlay === 'paper'));
  assert.ok(assist.sounds.sh.tricks.some((trick) => trick.overlay === 'paper'));
});

test('adult tool notes include hygiene force and stop conditions', () => {
  for (const [soundId, entry] of Object.entries(assist.sounds)) {
    for (const trick of entry.tricks) {
      if (!trick.needsAdult) continue;
      assert.match(trick.parent, /干净/, `${soundId} ${trick.id}`);
      assert.match(trick.parent, /轻轻|轻点/, `${soundId} ${trick.id}`);
      assert.match(trick.parent, /抗拒|恶心|咳嗽/, `${soundId} ${trick.id}`);
    }
  }
});
```

在现有测试 `nasal opening finals start on the vowel mouth` 末尾追加：

```javascript
  assert.equal(assist.sounds.ing.tricks[0].steps[0].to, 'smile');
  assert.equal(assist.sounds.ong.tricks[0].steps[0].to, 'round');
```

保留这些现有断言，重写内容时不要改它们依赖的姿势：

- `assist.sounds.b.tricks[0].steps[1].to === 'open'`
- `assist.sounds.p.tricks[0].steps[1].to === 'open'`
- `assist.sounds.d.tricks[0].steps[1].to === 'open'`
- `assist.sounds.ou.tricks[0].steps[1].to === 'flat'`
- `assist.sounds.uo.tricks[0].steps[1].to === 'open'`
- `assist.sounds.en.tricks[0].steps[0].to === 'flat'`
- `assist.sounds.en.tricks[0].steps[1].to === 'front'`
- `assist.sounds.ang.tricks[0].steps[0].to === 'open'`
- `assist.sounds.eng.tricks[0].steps[0].to === 'flat'`
- `assist.sounds.iang.tricks[0].steps[0].to === 'smile'`
- `assist.sounds.uang.tricks[0].steps[0].to === 'round'`
- `assist.sounds.ing.tricks[0].steps[0].to === 'smile'`
- `assist.sounds.ong.tricks[0].steps[0].to === 'round'`

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test assist.test.mjs`

Expected: FAIL。当前内容没有 `toolChoices`，l 只有 1 条妙招，k 没有「哥」过渡。

- [ ] **Step 3: Rewrite assist.json tricks**

保留：

```json
"disclaimer": "这些办法只供家庭练习参考，有持续困难时请咨询言语治疗师。"
```

以及现有 `mouthExercises` 8 项，一字不改。

`sounds` 的键必须与 `guides.json` 完全相同。每个音按规格「各音妙招」写 1～3 条。`child` 给孩子看，`parent` 给家长看。步骤 1～3 个，`from`/`to` 使用现有姿势名。后鼻音第一条的起始口形必须满足上面列出的 `steps[0].to`。

稳住舌尖的家长说明统一包含下面这段，可在前面补该音的口形：

```text
可用干净压舌板、棉签或小勺圆钝勺背，只轻轻稳住舌尖。挡住气流的是抬起的舌根，不要压住整条舌头，也不要把工具往口腔深处送。孩子抗拒、恶心、咳嗽或哭闹时马上停，并拿开工具。
```

棉签轻点的家长说明统一包含：

```text
用干净圆钝的棉签轻轻点在目标位置。轻点即可，不要用力按压，也不要把棉签往口腔深处送。孩子抗拒、恶心、咳嗽或哭闹时马上停，并拿开工具。
```

各音必须具备的条目：

- `b`：1 条，`overlay` `paper`，打开时纸几乎不动。第二条步骤 `to` 为 `open`。
- `p`：1 条，`overlay` `paper`，打开时吹动小纸。第二条步骤 `to` 为 `open`。
- `m`：2 条。摸鼻子，`overlay` `none`。捏鼻子，`overlay` `pinch-nose`。
- `f`：2 条。手背吹气，`overlay` `hand-breath`。和 h 对比。
- `d`：1 条，`overlay` `swab`，`swabPlace` `gum`，`needsAdult` true。第二条步骤 `to` 为 `open`。
- `t`：2 条。棉签点牙龈；纸片送气。
- `n`：2 条。棉签点牙龈；捏鼻子。
- `l`：3 条。棉签点牙龈 `swabPlace` `gum`；捏鼻并和 n 对比；镜子看舌尖。
- `g`：1 条，稳住舌尖，`toolChoices`。
- `k`：3 条。稳住舌尖；纸片送气；从「哥」过渡到「科」。
- `h`：2 条。稳住舌尖，舌头后面靠近上腭后部；手背哈气，`overlay` `hand-breath`。
- `j`：2 条。镜子微笑；从「衣」过渡。
- `q`：2 条。镜子微笑；纸片送气。
- `x`：2 条。镜子微笑细吹；纸片。
- `zh`：1 条，`overlay` `swab`，`swabPlace` `palate`，`needsAdult` true。
- `ch`：2 条。棉签点上腭；纸片送气。
- `sh`：2 条。棉签点上腭；纸片持续吹气。
- `r`：3 条。棉签点上腭；摸喉咙；从「诗」过渡到「日」。
- `z`：2 条。镜子平舌；棉签点下牙内侧 `swabPlace` `lower-teeth`。
- `c`：3 条。镜子；纸片；棉签点下牙内侧。
- `s`：3 条。纸片细气；镜子看舌尖不伸出；棉签点下牙内侧。
- `y`：1 条，镜子发「衣」。
- `w`：1 条，镜子发「乌」。
- `a` `o` `e` `i` `u`：各 1 条，`overlay` `mirror`。
- `v`：2 条。镜子；先摆「衣」再拢圆嘴唇。
- `ai` `ei` `ui` `ao` `ou` `iu` `ie` `ve` `ia` `iao` `ua` `uo` `uai`：各 2 条。口形滑动，`overlay` `none`；镜子看滑动，`overlay` `mirror`。`ou` 第一条第二步 `to` 仍为 `flat`。`uo` 第一条第二步 `to` 仍为 `open`。
- `an` `en` `in` `un` `vn` `ian` `uan` `van`：各 3 条。收到最后舌尖抵牙龈；捏鼻子；棉签点牙龈。`en` 第一条第一步 `to` 仍为 `flat`，第二步 `to` 仍为 `front`。
- `ang` `eng` `ing` `ong`：各 3 条。第一条从 g 借舌根，带 `toolChoices`。`ang` 第一条第一步 `to` 为 `open`。`eng` 第一条第一步 `to` 为 `flat`。`ing` 第一条第一步 `to` 为 `smile`。`ong` 第一条第一步 `to` 为 `round`。第二条捏鼻子。第三条：`ang` 对比 `an`，`eng` 对比 `en`，`ing` 对比 `in`，`ong` 用「东」示范。
- `iang` `uang` `ueng` `iong`：各 3 条。从 g 借舌根并带 `toolChoices`；捏鼻子；口形说明。`iang` 第一条第一步 `to` 为 `smile`。`uang` 第一条第一步 `to` 为 `round`。
- `er`：1 条，镜子，舌尖上翘不碰上腭。

棉签轻点条目都设 `needsAdult: true`。不要给任何条目填写 `gif`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test assist.test.mjs`

Expected: PASS。

- [ ] **Step 5: Commit**

仅在用户要求提交时执行：

```bash
git add content/assist.json assist.test.mjs
git commit -m "加细全部发音妙招并补上家庭辅助工具说明"
```

---

### Task 2: 示意图画出小勺和不同位置的棉签

**Files:**
- Modify: `public/learning.js:23-34`、`public/learning.js:60`、`public/learning.js:106-113`
- Modify: `public/assist.js:44-53`
- Modify: `assist-shared.mjs`
- Modify: `assist-ui.test.mjs`
- Test: `assist-ui.test.mjs`

**Interfaces:**
- Consumes: 现有 `assistOverlaySvg(overlay, aspirated)`、`assistFigureSvg({ pose, overlay, label, soundId })`、`assistStepFrames(steps, overlay, stepIndex, soundId)`
- Produces:
  - `assistOverlaySvg(overlay, aspirated = false, swabPlace = 'gum')`
  - `assistFigureSvg({ pose, overlay = 'none', label = '口形示意图', soundId = null, swabPlace = 'gum' })`
  - `assistStepFrames(steps, overlay, stepIndex, soundId, swabPlace = null)`，每一帧增加 `swabPlace`
  - `overlay === 'spoon'` 时 SVG 含 `assist-spoon`
  - `swabPlace === 'tip'` 时棉签画在舌尖附近；`gum`、`palate`、`lower-teeth` 画在对应位置
  - `articulationSvg(soundId)` 的输出保持不变

- [ ] **Step 1: Write the failing test**

在 `assist-ui.test.mjs` 追加：

```javascript
test('assist diagram can draw a spoon and place the swab', () => {
  assert.match(learning, /assist-spoon/);
  assert.match(learning, /swabPlace/);
  assert.match(learning, /lower-teeth/);
  const shared = fs.readFileSync(path.join(root, 'assist-shared.mjs'), 'utf8');
  assert.match(shared, /swabPlace/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test assist-ui.test.mjs`

Expected: FAIL，当前示意图没有 `assist-spoon` 和 `swabPlace`。

- [ ] **Step 3: Draw spoon and swab positions**

把 `public/learning.js` 的 `assistOverlaySvg` 换成：

```javascript
function assistOverlaySvg(overlay, aspirated = false, swabPlace = 'gum') {
  if (overlay === 'paper') {
    const drift = aspirated ? ' assist-paper--drift' : '';
    return `<rect class="assist-paper${drift}" x="8" y="146" width="18" height="24" rx="2" fill="#fffdf6" stroke="#8c542e"/>`;
  }
  if (overlay === 'swab') {
    const place = {
      tip: { x1: 18, y1: 176, x2: 86, y2: 168, cx: 88, cy: 167 },
      gum: { x1: 18, y1: 168, x2: 78, y2: 132, cx: 80, cy: 130 },
      palate: { x1: 22, y1: 150, x2: 118, y2: 112, cx: 120, cy: 110 },
      'lower-teeth': { x1: 18, y1: 178, x2: 86, y2: 170, cx: 88, cy: 169 },
    }[swabPlace] || { x1: 18, y1: 168, x2: 78, y2: 132, cx: 80, cy: 130 };
    return `<path class="assist-swab" d="M${place.x1} ${place.y1} L${place.x2} ${place.y2}" stroke="#d9c7a2" stroke-width="4" stroke-linecap="round"/><circle cx="${place.cx}" cy="${place.cy}" r="5" fill="#f4efe2" stroke="#8c542e"/>`;
  }
  if (overlay === 'depressor') return '<path class="assist-depressor" d="M16 176 L86 168" stroke="#e7d3a1" stroke-width="7" stroke-linecap="round"/>';
  if (overlay === 'spoon') return '<path class="assist-spoon" d="M18 178 L70 170" stroke="#c0c7ce" stroke-width="5" stroke-linecap="round"/><ellipse class="assist-spoon" cx="84" cy="168" rx="14" ry="8" fill="#d9dee3" stroke="#6d767e"/>';
  if (overlay === 'pinch-nose') return '<path class="assist-pinch" d="M52 112 Q64 104 74 114" fill="none" stroke="#8c542e" stroke-width="3"/>';
  if (overlay === 'throat') return '<circle class="assist-throat" cx="214" cy="188" r="8" fill="#f6d77e" opacity=".8"/>';
  if (overlay === 'mirror') return '<rect class="assist-mirror" x="248" y="36" width="36" height="48" rx="16" fill="#e7f2f4" stroke="#6d8b90"/>';
  if (overlay === 'hand-breath') return '<path class="assist-hand" d="M18 150 q10 -8 18 0 q8 -8 16 2" fill="none" stroke="#c98265" stroke-width="3"/>';
  return '';
}
```

`articulationMarkup` 增加参数 `swabPlace = 'gum'`，并把叠加工具改成：

```javascript
${assistOverlaySvg(overlay, aspirated, swabPlace)}
```

`assistFigureSvg` 改成：

```javascript
function assistFigureSvg({ pose, overlay = 'none', label = '口形示意图', soundId = null, swabPlace = 'gum' }) {
  const visual = tongueShapes[pose] ? pose : 'open';
  const nasal = soundId && (['m', 'n'].includes(soundId) || /n$|ng$/.test(soundId));
  const aspirated = soundId
    ? ['p', 't', 'k', 'q', 'ch', 'c', 'h', 'f', 'x', 's', 'sh'].includes(soundId)
    : overlay === 'paper';
  return articulationMarkup({ visual, overlay, label, nasal: !!nasal, aspirated, soundId, swabPlace });
}
```

`assist-shared.mjs` 的 `assistStepFrames` 改成：

```javascript
export function assistStepFrames(steps, overlay, stepIndex, soundId, swabPlace = null) {
  if (stepIndex != null && !steps[stepIndex]) stepIndex = null;
  const picked = stepIndex == null ? steps : [steps[stepIndex]];
  const frames = [];
  picked.forEach((step) => {
    frames.push({ pose: step.from, overlay, soundId, swabPlace });
    if (step.to && step.to !== step.from) frames.push({ pose: step.to, overlay, soundId, swabPlace });
  });
  return frames;
}
```

把 `public/assist.js` 里的 `assistStepFrames` 换成：

```javascript
function assistStepFrames(steps, overlay, stepIndex, soundId, swabPlace = null) {
  if (stepIndex != null && !steps[stepIndex]) stepIndex = null;
  const picked = stepIndex == null ? steps : [steps[stepIndex]];
  const frames = [];
  picked.forEach((step) => {
    frames.push({ pose: step.from, overlay, soundId, swabPlace });
    if (step.to && step.to !== step.from) frames.push({ pose: step.to, overlay, soundId, swabPlace });
  });
  return frames;
}
```

`startAssistLoop` 已把整个 frame 传给 `assistFigureSvg`，因此帧里带上 `swabPlace` 后示意图就能用到。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test assist-ui.test.mjs assist.test.mjs`

Expected: PASS。

再打开任意音的发音页，确认原来的「学一学怎么发音」示意图仍在，且没有小勺或棉签。

- [ ] **Step 5: Commit**

仅在用户要求提交时执行：

```bash
git add public/learning.js public/assist.js assist-shared.mjs assist-ui.test.mjs
git commit -m "让辅助示意图画出小勺和不同位置的棉签"
```

---

### Task 3: 辅助中心切换压舌板、棉签和小勺

**Files:**
- Modify: `public/assist.js`
- Modify: `public/assist.css`
- Modify: `assist-ui.test.mjs`
- Test: `assist-ui.test.mjs`

**Interfaces:**
- Consumes: `trick.toolChoices`、`trick.swabPlace`、`assistFigureSvg`、`assistStepFrames`
- Produces:
  - 页面变量 `assistTool`，默认 `'depressor'`
  - 有 `toolChoices` 的卡片显示三个按钮：压舌板、棉签、小勺
  - 选中棉签时，动画帧 `overlay` 为 `swab`，`swabPlace` 为 `tip`
  - 选中小勺时，动画帧 `overlay` 为 `spoon`
  - 选中压舌板时，动画帧 `overlay` 为 `depressor`
  - 切换音或切换妙招时，`assistTool` 回到 `depressor`
  - 没有 `toolChoices` 的棉签妙招继续用该条的 `swabPlace`
  - 切换工具不改孩子短句和步骤文字

- [ ] **Step 1: Write the failing test**

在 `assist-ui.test.mjs` 追加：

```javascript
test('assist center can switch tongue-tip tools', () => {
  const assistJs = fs.readFileSync(path.join(root, 'public', 'assist.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public', 'assist.css'), 'utf8');
  assert.match(assistJs, /assistTool/);
  assert.match(assistJs, /data-assist-tool/);
  assert.match(assistJs, /压舌板/);
  assert.match(assistJs, /小勺/);
  assert.match(assistJs, /toolChoices/);
  assert.match(css, /assist-tool-btn/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test assist-ui.test.mjs`

Expected: FAIL，页面还没有工具切换。

- [ ] **Step 3: Add the tool switcher**

在 `public/assist.js` 顶部状态中增加：

```javascript
let assistTool = 'depressor';
```

增加：

```javascript
function assistTrickOverlay(trick) {
  if (trick?.toolChoices?.includes(assistTool)) return assistTool === 'swab' ? 'swab' : assistTool;
  return trick?.overlay || 'none';
}

function assistTrickSwabPlace(trick) {
  if (trick?.toolChoices && assistTool === 'swab') return 'tip';
  return trick?.swabPlace || null;
}

function assistToolSwitchHtml(trick) {
  if (!trick?.toolChoices) return '';
  const labels = { depressor: '压舌板', swab: '棉签', spoon: '小勺' };
  return `<div class="assist-tools" role="group" aria-label="稳住舌尖的工具">${trick.toolChoices.map((tool) => `<button type="button" class="assist-tool-btn${tool === assistTool ? ' active' : ''}" data-assist-tool="${tool}">${labels[tool]}</button>`).join('')}</div>`;
}
```

在 `paintAssistTricks()` 里，把原来的：

```javascript
    const overlay = trick.overlay || 'none';
    const frames = assistStepFrames(trick.steps, overlay, assistStepIndex, assistSoundId);
    assistPaintAnimation(body, { gif: trick.gif, frames });
```

换成：

```javascript
    const overlay = assistTrickOverlay(trick);
    const frames = assistStepFrames(trick.steps, overlay, assistStepIndex, assistSoundId, assistTrickSwabPlace(trick));
    assistPaintAnimation(body, { gif: trick.gif, frames });
```

在妙招卡片的步骤列表前面插入 `${assistToolSwitchHtml(trick)}`。

绑定：

```javascript
  body.querySelectorAll('[data-assist-tool]').forEach((button) => {
    button.onclick = () => {
      assistTool = button.dataset.assistTool;
      paintAssistTricks();
    };
  });
```

在这些情况下把 `assistTool` 设回 `'depressor'`：点另一个音、点另一条妙招、`renderAssist` 在 `preserveTrickState` 为 false 时重开页面。点步骤时保留当前工具。

`public/assist.css` 增加：

```css
.assist-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 0 12px;
}
.assist-tool-btn {
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 8px 12px;
  min-height: 44px;
  background: #f0e5cc;
  font-weight: 600;
}
.assist-tool-btn.active {
  border-color: var(--green);
  background: #e5edd7;
  color: var(--green-dark);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test assist-ui.test.mjs assist.test.mjs`

Expected: PASS。

- [ ] **Step 5: Commit**

仅在用户要求提交时执行：

```bash
git add public/assist.js public/assist.css assist-ui.test.mjs
git commit -m "在辅助中心切换压舌板、棉签和小勺"
```

---

### Task 4: 说明文档和页面验收

**Files:**
- Modify: `README.md`
- Test: `assist.test.mjs`、`assist-ui.test.mjs`

**Interfaces:**
- Consumes: 已加细的辅助中心
- Produces: README 中的工具切换说明，以及浏览器里可走通的 g、k、l、r、ang 妙招

- [ ] **Step 1: Update README**

把 README「使用顺序」里介绍发音辅助的那一段改成：

```markdown
首页还有「发音辅助」。里面分成「发音妙招」和「口部练习」。妙招按声母、韵母查看家庭诱导办法，示意图会循环示范口形、舌头和家长辅助动作。稳住舌尖时，可以切换压舌板、棉签或小勺，示意图会换成对应工具。口部练习依次做吹气、鼓腮、抿紧嘴唇、咧嘴笑、伸舌、抬舌尖、舌头左右摆、张嘴闭嘴，不录音、不评分。打开某个音时，可以点「看 g 的发音妙招」直接进入该音。这些办法只供家庭练习参考，有持续困难时请咨询言语治疗师。
```

- [ ] **Step 2: Run automated tests**

Run: `node --test assist.test.mjs assist-ui.test.mjs`

Expected: PASS。

再运行：`npm test`

Expected: 现有测试不被这次改动破坏。若有失败，先确认是否来自工作区里原来就未完成的其他改动，再决定是否属于本计划。

- [ ] **Step 3: Verify in the browser**

如果本地服务已在运行，打开网页；否则按 README 启动后再打开。服务必须重新读到新的 `content/assist.json`。若页面仍是旧妙招，重启服务后再看。

逐项确认：

1. 首页进入「发音辅助」，打开 g，看到稳住舌尖，并能切换压舌板、棉签、小勺；示意图跟着变。
2. 打开 k，能看到纸片送气和从「哥」过渡。
3. 打开 l，能看到棉签点牙龈、捏鼻对比和镜子。
4. 打开 r，能看到棉签点上腭、摸喉咙和从「诗」过渡。
5. 打开 ang，能看到从 g 借舌根、捏鼻子，以及和 an 对比。
6. 打开 z 或 s，能看到平舌和棉签点下牙内侧。
7. 从 g 的音页点「看 g 的发音妙招」，返回仍回到 g 的音页。
8. 口部练习仍是 8 个动作，结束后出现「小嘴巴热身好了」。
9. 原来的「学一学怎么发音」示意图没有辅助工具。

- [ ] **Step 4: Commit**

仅在用户要求提交时执行：

```bash
git add README.md
git commit -m "补充发音辅助工具切换的使用说明"
```

---

## Spec Coverage

- 全部声母韵母妙招加细：Task 1
- k 从 g 过渡，l/r 分条提示，后鼻音借舌根：Task 1
- z/c/s、zh/ch/sh 的镜子、纸片、棉签：Task 1
- 压舌板、棉签、小勺和安全说明：Task 1、Task 3
- 小勺叠加层和棉签位置：Task 2
- 卡片上切换三种工具：Task 3
- 辅助中心入口、音页跳转、口部练习保持原样：Global Constraints，Task 4 验收
- 不改小程序、评分、录音：Global Constraints
- README 和浏览器验收：Task 4
