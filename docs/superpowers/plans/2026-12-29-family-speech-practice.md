# 兔兔构音｜家庭陪练与评分优化方案 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 家长听不准时，孩子仍能顺利完成一次有示范、有鼓励的练习，不因一次机器低分被判错、被反复要求重读或被调整训练计划。

**Architecture:** 服务端保留原始识别和评分，另生成一份供网页与微信小程序共用的练习建议。日常陪练先在本地运行；讯飞先做独立对照，验证通过才尝试参与建议。评测中心的自主命名、指定词跟读和日常交流分别解释。

**Tech Stack:** Node.js 22、`node:sqlite`、`node:test`、SenseVoice、现有讯飞 ISE 适配器、原生网页与微信小程序。

## Global Constraints

- 本文是方案，不是上线记录。仅制定方案不授权修改运行服务、上传儿童录音、重评历史、提交 Git 或发布。
- 先完成本地版，不以申请讯飞账号、家长打分或获得治疗师反馈为前置条件。
- 家长记录能否听懂，不承担音素判定。机器判断、家长观察、专业意见分开保存。无观察不等于家长认可机器。
- 不整体加分，不根据答案强行改写转写，不平均两个引擎的总分，不把识别匹配称为标准发音或医学诊断。
- 小程序离线模式不联网；在线上传家庭服务器、发送第三方评测、分享给专业人员是三个不同的授权范围。默认不新增外发。
- 已有未提交的 `coach.mjs`、`public/coach.js` 及其接线是协作中的基线，实施前核对最新差异，不覆盖其他工作。每项独立验收；仅经授权按任务提交。

---

## 一、先决定家庭怎么用

**今晚就能采用的做法。** 有治疗师布置的任务，沿用其目标、提示方法和练习量。没有具体要求时，先选孩子熟悉的几个词，短时练习；愿意继续再加。家长听懂意思就自然回应，拿不准就播放示范，不追问「到底是 g 还是 d」。孩子不想继续可以停。日常对话不用变成跟读考试。

**第一版要交付的体验。** 以练习「苹果」中的 g 为例：

1. 孩子听示范、说一次。开口就获得鼓励，首页记录「练过」，不按分数发奖励。
2. 若转写为「皮皮不」，孩子看到「谢谢你说给我听」，可以选「再听示范」或「下一个」。家长看到「这次没把握判断『果』的 g」，不显示「你把 g 发成了 p」。
3. 若家长听得出是苹果，但拿不准 g，可以选「我能听懂」或不标记。听懂整词不代表 g 标准。孩子继续，不需要家长填分数。
4. 一组结束优先展示练了几个词、哪些录音可能受干扰、哪些值得留给老师听。默认最多推荐 3 条，回听完全可选，不要求清空队列。

**成功标准：** 即使一组里所有词家长都选「我也拿不准」，练习仍可完成、有记录、能回听，既不新增错音也不新增掌握记录。摘要显示「本组已练习，暂不判断发音」，不显示 0 分、100% 或「全部掌握」。

## 二、交付顺序与取舍

1. **第一阶段 A｜先上线本地陪练保护。** 统一判断、家长观察、两端反馈、总结与进度。解决当下误纠和家长压力。任务 1–4 是一个发布单元。
2. **第一阶段 B｜单独验证讯飞。** 先用合成音和明确授权的测试音联调，再做小样本对照。任务 5–6 不改变孩子看到的结果，可与 A 并行准备。若没有可靠专业参照，只验证可用性，不启用自动纠音。
3. **第二阶段｜按多次表现提供可选练习。** 任务 7 复用兔兔陪练；无云端仍能听示范、练听辨、自选练习。只有通过对照验证的场景才使用双引擎建议。
4. **第三阶段｜专业指导与复评。** 任务 8 复用已有报告分享和治疗师目标，不先建设治疗师账号平台。家长可以从第一天起向专业人员咨询。

不把「平均分从 44 提高多少」作为上线标准。按家庭提供的信息，12 月 28 日有 235 条录音、232 条有转写，未逐条核验原音。此前复现的是文字计分，不是对儿童读音的重新判定。全量录音均分与项目按每词最后一次计算的均分也不能直接比较。

## 三、统一判断口径

### 四项信息，分别回答四个问题

- **录音可用吗？** `quality = usable | suspect | unusable`。静音、过短、过轻、明确破音等质检失败才要求重录。疑似串音、夹杂英语等只提示核对，不能凭一个语气词断定旁人插话。峰值触顶不等于严重削波。
- **目标音有证据吗？** `target = match | concern | unknown`。本地只能说「转写中目标音匹配」，不能证明发音标准；对齐不可靠时返回 `unknown`。
- **整词匹配吗？** `word = match | partial | unknown`。独立展示，不用整词低分倒推目标音错误。
- **本次评声调吗？** `tone = good | retry | unknown | not_assessed`。词语专项不因声调改变 g、k 判断；四声课和音节课沿用独立的声调结果。

### 给界面的单一结果

`assessment.decision` 保存 `version: 1`、四项信息、`state`、`reason`、`action`、`countForTarget` 和 `source`。`source` 为 `local | cloud_model | dual`，试验输出另存，不进入正式结果。原有 `score`、`recognized`、`details`、`verdict` 保留作来源说明；孩子端不直接消费原始分和错音文案。

- `retry_audio`：录音不可用。说清原因，允许重录或下一词；不记错、不扣星、不进纠音。
- `uncertain`：证据不足、冲突、疑似干扰或家长拿不准。可回听或继续，不自动过关，不进入正确率、错题或升降级。
- `matched`：目标与整词证据一致。提示「这次听到了」，尊重原有自动下一词开关；仅代表本次匹配，不凭一次结果宣布掌握。
- `practice`：多次有效样本符合任务 7 条件。提示「要不要听听这两个音？」由孩子自选，不把建议当作确诊。

`pending`（还在处理或未评分）、`skip`（主动跳过）沿用原业务状态，均不冒充 `uncertain`。网络失败只提供重试请求，不要求孩子重新发音。对不确定的录音默认不打分；排除后必须同时报告可判定数量，避免只保留高分造成虚假进步。

### 家长只记观察

自由练习家长入口提供四项可选观察：`understood` 我能听懂、`unclear` 我听不太清楚、`unsure` 我也拿不准、`interference` 录音有干扰。允许撤销。前两项只记交流感受，不写 `stable/unstable`，不当作专业标签；`unsure` 阻止此次自动判断，`interference` 只提示录音问题。跳过、下一词是导航操作。旧版人工标记和分数保留原意，不把旧记录批量转换为新观察。

评测报告已有「不确定」：保留为有效的复核回答，显示「已听过，暂不判断」，从判定分母中排除。保留确认训练计划前的复核要求，不强迫家长选择某个替代声母。有效样本不足时可继续自由练习或按既有专业目标练习，不自动生成错音结论。

## 四、实施任务与验收

以下为实现边界和验收用例。任务 1 的可执行规则样例可先单独跑通；其余任务按业务结果独立验收。每项先用现有版本复现不满足的用例，再做最小改动，运行列出的测试并记录实际结果。测试只用临时数据库、模拟服务和非儿童测试音。

### 任务 1：把「不确定」从「需要纠正」中分离

**文件：** 新增 `practice-decision.mjs`、`practice-decision.test.mjs`；修改 `assessment.mjs`、`audio.mjs`、`server.mjs`、`coach.mjs`、`Dockerfile`。沿用 `providers.mjs` 的目标音判定，避免再造第三种拼音对齐。

**接口：** `decidePractice({quality, target, word, tone, source, observation, conflict, repeatedConcern})` 返回统一结果。`conflict` 表示有效证据相互矛盾；`repeatedConcern` 只允许由任务 7 的服务端规则生成，第一阶段固定为 `false`。

- [ ] 先创建模块测试，运行 `node --test practice-decision.test.mjs`，确认在缺少判定函数时失败。以下为最小输入和预期输出，供测试直接采用。

```js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decidePractice } from './practice-decision.mjs';

const base = { quality: 'usable', target: 'match', word: 'match',
  tone: 'not_assessed', source: 'local' };
for (const [title, change, state, action, counted] of [
  ['本地整词匹配', {}, 'matched', 'continue', true],
  ['家长不确定优先', { observation: 'unsure' }, 'uncertain', 'continue', false],
  ['听懂不证明目标音正确', { observation: 'understood', target: 'unknown' }, 'uncertain', 'continue', false],
  ['家长报告串音', { observation: 'interference' }, 'retry_audio', 'rerecord', false],
  ['环境可疑', { quality: 'suspect' }, 'uncertain', 'continue', false],
  ['录音不可用', { quality: 'unusable' }, 'retry_audio', 'rerecord', false],
  ['部分匹配', { word: 'partial' }, 'uncertain', 'continue', false],
  ['单次疑似异常', { target: 'concern' }, 'uncertain', 'continue', false],
  ['引擎冲突', { source: 'dual', conflict: true }, 'uncertain', 'continue', false],
  ['仅本地不可触发专项', { target: 'concern', repeatedConcern: true }, 'uncertain', 'continue', false],
  ['声调单列', { tone: 'retry' }, 'matched', 'listen_tone', true],
  ['多次双引擎一致', { source: 'dual', target: 'concern', word: 'partial',
    repeatedConcern: true }, 'practice', 'offer_drill', true],
]) test(title, () => {
  const result = decidePractice({ ...base, ...change });
  assert.deepEqual([result.state, result.action, result.countForTarget], [state, action, counted]);
});
```

- [ ] 按下列顺序实现纯函数。`countForTarget` 仅指收录为目标音观察，不能直接更新训练计划或以此计算「发音准确率」。`listen_tone` 禁止自动过关。

```js
export function decidePractice(input) {
  const { quality, target, word, tone, source, observation, conflict, repeatedConcern } = input;
  const out = (state, reason, action = 'continue', countForTarget = false) =>
    ({ version: 1, quality, target, word, tone, source, state, reason, action, countForTarget });
  if (quality === 'unusable' || observation === 'interference')
    return out('retry_audio', 'audio', 'rerecord');
  if (observation === 'unsure') return out('uncertain', 'parent_unsure');
  if (quality !== 'usable') return out('uncertain', 'quality');
  if (conflict) return out('uncertain', 'conflict');
  if (target === 'match' && word === 'match')
    return out('matched', 'aligned', tone === 'retry' ? 'listen_tone' : 'continue', true);
  if (source === 'dual' && repeatedConcern && target === 'concern' && word === 'partial')
    return out('practice', 'consistent_pattern', 'offer_drill', true);
  return out('uncertain', 'insufficient_evidence');
}
```

- [ ] 在 `assessment.mjs` 的 `assessRecording` 和 `withPronunciationFeedback` 之间保留质检指标。`noSpeech` 且有明确质检失败才标不可用；单纯转写为空标不确定。对原始转写先检查中英混杂、无关段与额外音节，再做汉字提取；允许完整重复，不把单个「啊」直接定性为环境干扰。可疑但缺乏依据时标 `suspect`。质检数值只在服务端使用。
- [ ] 目标字来自 `targetIndex/mark`，不按客户端当前卡片猜。整词音节完全匹配、无额外干扰且判定一致才给 `matched`。其他字可对齐而目标音无法确认时只保留局部证据；没有可靠上下文时目标音未知。`verdictConfidence` 为规则估计，不显示为正确概率。声调缺测明确标 `unknown`，非声调任务用 `not_assessed`。
- [ ] 将新模块加入 `Dockerfile` 的显式复制列表。`POST /api/attempts/:id/assess` 保存机器判断快照；返回时按最新观察生成有效判断。`coachPlan` 和 `practiceNext` 不得为 `uncertain` 生成替代音、口形纠错或降级指导；重录提示按实际原因区分过轻、过冲、干扰。
- [ ] 回归：`node --test practice-decision.test.mjs assessment.test.mjs audio-qa.test.mjs coach.test.mjs`。补测「骨/鼓」同音匹配、「苹果/皮皮不」未知、「老公公/呀狗狗」不可只凭 32 分判 g 错、「故事书/故事书 color」不可自动通过、「故事书啊」不下旁人插话结论。原文字分可保留作调试，不驱动新界面。

### 任务 2：记录家长观察，统一历史与训练统计

**文件：** `history.mjs`、`server.mjs`、`evaluation.mjs`、`public/history.js`、`public/evaluation-ui.js`；新增 `practice-history.test.mjs`，扩展 `evaluation.test.mjs`。

**接口：** 新增 `POST /api/attempts/:id/observation`，仅接收 `{ observation }`，值为上述四项或 `null`；返回 `{ observation, decision }`。自由练习的 `GET /api/history` 和 `GET /api/practice-history/:sessionId` 返回相同有效状态。不要复用会整行重写家长分数、标记、备注的旧 `review` 请求。

- [ ] 建立临时库，先复现高分仍被计入、没听清被归为再练、小程序和网页历史不一致。运行 `node --test practice-history.test.mjs evaluation.test.mjs`。
- [ ] 通过 `PRAGMA table_info(attempt_reviews)` 检查并幂等增加 `observation TEXT`；只更新该列与时间，旧评分、备注、标记、音频和原始结果不变。校验当前家庭及孩子归属，越权或已删除返回 404，非法值返回 400。撤销后恢复原始判断。观察写入晚于评分或早于评分，最终读取结果相同。
- [ ] 让 `describeAttempt`、`summarize`、`progress`、进步曲线、CSV、历史筛选、首页复习和 `evaluation.mjs` 的复习选词读取同一有效状态。`unsure`、`interference` 优先屏蔽本次自动判定，不改写旧人工记录。修改观察后刷新本次摘要及派生统计，不跨孩子缓存。
- [ ] 区分「本组最后一次展示」和「长期趋势」：末次无把握就显示无把握，不回填前一次分；无把握不能抹去上次有效表现，也不能产生新升降级。保留原有每日训练每题首个有效尝试口径；每日复核选不确定时，不能因 `mark=null` 又退回自动判错。不同来源、不同版本、命名与跟读不拼成一条分数曲线。
- [ ] 新版摘要以练过词数、尝试次数、可参考词数、暂不判断、建议重录为主。自由练习不发布只含匹配样本的「正确率」。旧分仅在家长详情标「旧版参考分」，不重算历史，不将旧版低分自动转为新纠音任务。
- [ ] 验收：同一词先匹配后干扰，保留两条录音，练过 1 词、2 次尝试、末次建议重录；全组不确定时无百分比、无新增复习、无阶段变化。清空孩子数据同步清除观察。上述测试全部通过。

### 任务 3：网页端完成一次无压力的练习

**文件：** `public/app.js`、`public/learning.js`、`public/practice.js`、`public/rewards.js`、`public/coach.js`、`public/history.js`、`public/styles.css`、`public/index.html`；新增 `practice-ui.test.mjs`。

**接口：** 读取任务 1–2 的 `decision` 和 `observation`。显示、奖励、自动下一词、复习和陪练共用该状态；新客户端遇到无版本结果只提供回放和手动继续。

- [ ] 先用任务 1 的样例检查旧界面：96 分带额外内容、14 分转写偏离、没有分数均不得出现「读错」或「你发成了某音」。运行 `node --test practice-ui.test.mjs coach.test.mjs`。
- [ ] 孩子卡片移除具体分数、按分数点亮的星级、机器错字清单。保留参与奖励、示范、回放、下一个。只有 `matched + continue` 且用户已开启自动下一词时才自动前进；家长菜单打开、切卡、后台、迟到响应立即取消旧任务。
- [ ] 家长菜单改为四项观察和「先不记录」。保留独立的「跳过」。提供「示范 / 本次 / 上次」顺序回听，同一孩子、相同目标音及位置、同一个词、同种任务才可比较；无历史时隐藏上次，能随时停止。优先用不同日期的有效录音。
- [ ] 组末推荐最多 3 条可选回听：优先家长主动保留、跨次不一致、不同词中的同一疑点；同一词去重。待听不是补作业，不因离开页面自动标错。已删除录音不生成播放入口。
- [ ] 用浏览器验证窄屏和桌面：家长全程不操作可完成一组；连续两条不确定不启动专项；快速切卡不串音；回听不抢麦、不重复发奖励。运行上述测试，确认通过并记录实际页面结果。

### 任务 4：微信小程序采用同一口径

**文件：** `miniprogram/utils/scoring.js`、`miniprogram/pages/practice/practice.js`、`miniprogram/pages/practice/practice.wxml`、`miniprogram/pages/practice/practice.wxss`、`miniprogram/pages/history/history.js`、`miniprogram/pages/history/history.wxml`、`miniprogram/pages/history/history.wxss`、`miniprogram/pages/about/about.wxml`、`miniprogram-online.test.mjs`、`miniprogram.test.mjs`。

**接口：** `scoring.view(result)` 读取与网页相同的 `decision`；通过任务 2 的接口保存、撤销观察。小程序仅显示其支持的词和动作，不要求复制整个网页评测中心。

- [ ] 先构造 `{score:100, decision:{version:1,state:'uncertain',action:'continue'}}`，断言 `clear === false`，再运行 `node --test miniprogram-online.test.mjs miniprogram.test.mjs`。旧版仅判断分数会失败。
- [ ] 取消 `score >= 80` 独立判断。练习页不显示机器低分，历史页可选观察、可回听。处理未登录、无授权、超时、切孩子、离页、重试不重复上传；无授权或离线只保留本机示范和录音对比。
- [ ] 统一录音弹窗和关于页：默认仅上传家庭服务器，若另行开通第三方评测，在发送前说明接收方、用途、所选范围和撤回方式。没有明确同意时不可外发。旧客户端没有相关提示，禁止进入新试验。
- [ ] 同一套响应样例跑两端，检查结果与按钮一致；微信开发者工具和安卓、iPhone 真机各走一次录音、回放、历史、拒绝联网和撤销观察。运行上述测试及 `npm test`。第一阶段 A 到此可独立验收。

### 任务 5：隔离的讯飞对照，不改正式评分

**文件：** `providers.mjs`、`evaluation.mjs`、`server.mjs`、`public/family.js`、`.env.example`、`docker-compose.yml`、`README.md`、`小程序提交物料/小程序提交填写物料.md`；新增 `practice-pilot.mjs`、`practice-pilot.test.mjs`，在 `Dockerfile` 显式复制新增模块。

**接口：** 新开关 `PRACTICE_ISE_MODE=off|shadow|assist`，默认 `off`。本任务只允许 `off/shadow`；`assist` 在任务 7 通过验证前等效 `off`。独立于评测中心的 `ASSESSMENT_PROVIDER`，不能通过更改全局配置偷偷切换自由练习。

- [ ] 模拟讯飞返回声母正常、声母异常、声调单独异常、拒评、缺字段、超时。运行 `node --test practice-pilot.test.mjs`。断言未授权、撤回、未选中、超限、离线、质检失败时第三方调用为零；失败不产生假双引擎结果。
- [ ] 复用 `assessIflytek`、`parseIflytekResult`，仅对指定汉字跟读试验。先用非儿童样音确认账号具备音素明细权限、真实响应能解析、声母异常与调型异常能分开。记录 `pupil/easy` 参数，不能推定小学模型适用于学龄前儿童。没有具体替代音就只记「异常」，不猜 g 变成 d。
- [ ] 监护人主动选择录音、看到数量和第三方说明并另行确认后，服务端逐条校验归属、有效授权、音频是否仍在和家庭当日剩余额度。既有云端同意不能代替历史录音试验同意。不得自动扫库；有旁人可辨识声音的样本不外发，干扰测试用模拟音或获授权成人样音。
- [ ] `practice_pilot` 按 `attempt_id + engine_version + config_version` 去重，另存本地基线、讯飞状态、目标音、耗时及试验版本，不复制音频、不覆盖 `assessments`。记录调用来源和失败原因，不记录密钥、原始音频或完整外部响应。沿用每日配额，默认每家庭 60 次，先扣除当日已用量。撤回即停新请求，清除试验数据随孩子清除和录音删除联动。
- [ ] 试验失败不阻塞练习；`shadow` 前后孩子反馈、掌握度和任务完全相同。以离线模拟完成回归，真实第三方调用只在另获授权后进行。核对[讯飞流式语音评测文档](https://www.xfyun.cn/doc/Ise/IseAPI.html)和服务条款。

### 任务 6：回答「接入后是否真的更好」

**文件：** 新增 `scripts/summarize-practice-pilot.mjs`、`practice-pilot-metrics.test.mjs`、`docs/practice-pilot-protocol.md`。仅输出汇总，不把真实录音、儿童姓名、个人标注文件或密钥写入仓库。

**接口：** 输入经授权的去标识化配对记录，字段为 `sampleId, sound, position, wordGroup, quality, reference, local, ise, combined, latencyMs, version`。每套目标音结论使用 `match | concern | unknown`，无结果与本地回退标为 `unknown` 并单列原因。

- [ ] 先准备指标测试：专业参考为匹配的 10 条中，系统 7 匹配、1 提醒、2 未判；专业参考为异常的 10 条中，系统 2 匹配、6 提醒、2 未判。期望误提醒 1/10、漏提醒 2/10、覆盖 16/20、有效判断一致 13/16。运行 `node --test practice-pilot-metrics.test.mjs`。
- [ ] 首轮目标 50 条，按互斥主因抽取：录音干扰、同词波动、近音、其他低分、其他高分各 10 条。波动组选 5 对；覆盖 g/k、单字和词首/中/尾。优先归入前面的组，附保留其他标签。数量不足报告实际数，不重复凑样本。不可外发的干扰样本只用于本地质检，另列模拟样本。
- [ ] 请言语治疗师先听录音，知道目标词及目标音，但不看引擎分数，标记「符合 / 有偏差 / 无法判断 / 录音无效」。家长只记能否听懂。无专业参照时仅报告两套结果分歧、拒评、延迟和费用，不能据此宣称准确率提高。
- [ ] 在同一批专业可判定样本分别计算本地、讯飞、合并结果。误提醒分母为专业判符合的条数，漏提醒分母为专业判有偏差的条数；覆盖率为给出明确结果数除以专业可判定数。同时列出未判数、无效录音误放行数、失败数、P95 耗时与每 100 次有效结果成本。分母为零写「样本不足」。不以平均分升高作为证据。
- [ ] **放行门槛：** 首批只用于发现问题，不用于全量上线。冻结规则后用另一批不同日期、不同词组的样本复验。仅当有专业参考、误提醒减少、漏提醒不增加、覆盖率不下降，且明确无效录音零自动通过、无越权外发，才允许对已验证场景开展小范围 `assist` 试用。g/k 分开看，某个音缺少正例或反例就不放行。结果不明确维持 `shadow/off`，不得把单家庭结果外推到所有儿童。

### 任务 7：多次证据支持的可选兔兔陪练

**文件：** `practice-decision.mjs`、`practice-pilot.mjs`、`coach.mjs`、`server.mjs`、`public/coach.js`、`public/course.js`、`miniprogram/utils/scoring.js`、`miniprogram/pages/practice/practice.js`、`miniprogram/pages/practice/practice.wxml`、`coach.test.mjs`、`practice-decision.test.mjs`、`miniprogram-online.test.mjs`。

**接口：** 仅授权试用场景接受 `source:'dual'`。本地看独立转写及上下文，讯飞看目标音，不能把总分相加。双引擎一致是提供建议的条件之一，不是临床真值。

- [ ] 先测「皮皮不 + 讯飞 g 正常」「苹果 + 讯飞 g 异常」「同词连读三次」「拒评后本地回退」均不触发专项。运行 `node --test coach.test.mjs practice-decision.test.mjs miniprogram-online.test.mjs`。
- [ ] 对齐可靠、两端目标音匹配且整词匹配才提示匹配；冲突或任一端拒评则暂不判断；云端服务不可用时明确标记本地来源，不伪装成一致。仅限同一孩子、同一目标音、相同任务类型及规则版本。
- [ ] 初始试验规则：最近 7 天内至少 2 天、2 个不同词出现相同疑点，每词每天只取首个质检通过且有独立上下文支持的双引擎结果。保留单次疑点供试验聚合，但不得计作单次错误。排除家长不确定、串音、专业意见矛盾的条目；有相反证据先交专业人员核对。该阈值是产品假设，不是治疗标准。
- [ ] 达到条件时只邀请「再听示范 / 听一听，分一分 / 下一个」，取消倒计时强制进入专项。无明确替代音不播放猜测的错音；具体对立音优先用治疗师指定组合。保留单音、音节、词语的自选入口，结束回原卡，不修改正式训练阶段。
- [ ] 每张卡最多主动邀请重试 2 次，质检重录与陪练共用上限，首次朗读不计。回到原卡不重置，手动再听不算一次；达到上限后不自动开麦。用真机验证切词、暂停、后台、重新进入和弱网，不串词、不循环。验收后仍可通过 `off` 立即回到本地版。

### 任务 8：让家长带着少量例子获得专业指导

**文件：** `evaluation.mjs`、`public/evaluation-ui.js`、`public/shared.js`、`public/family.js`、`public/history.js`、`evaluation.test.mjs`、`README.md`。

**接口：** 沿用孩子档案 `therapistTargets`、评测报告的不确定复核和只读分享。现有评测分享不等于能分享全部自由练习录音，第一版不扩大分享范围。

- [ ] 先测「不确定已复核、不算正误」「样本不足不升级」「默认不分享音频」「过期或撤销后不能回听」。运行 `node --test evaluation.test.mjs practice-history.test.mjs`。
- [ ] 复诊时建议家长在自己设备上播放 3–5 条代表性录音：一条较容易听懂、一条拿不准、一组同词不同时间对比。评测报告如需远程分享，明确收件人和有效期，音频单独选择；不自动对外发送自由练习录音。
- [ ] 让家长带回三个明确答案：「目前优先练哪个音？」「用哪一句提示？」「什么情况下停下来或换词？」沿用治疗师指定目标，提示记入家长备注。系统建议不覆盖专业指导；无专业意见仍可自由练习。
- [ ] 结合治疗师安排复评，项目默认建议间隔 2–4 周。自主命名与跟读分开看，观察陌生听者能否听懂、是否更少依赖示范、日常说话是否更清楚。新增家庭观察不直接充当升阶条件。

## 五、发布检查与回退

- [ ] 实施前记录 `git status --short` 和 `npm test` 基线；所有功能测试使用隔离数据。每阶段验收记录「通过 / 未通过 / 未验证」，未实测项目不能标通过。
- [ ] 发布顺序：服务端先兼容新旧字段，再更新网页及小程序；新规则仅给声明支持新协议的客户端开启。核对原有数据可读、旧客户端授权范围不变、无效观察可撤销、回听链接不跨孩子。
- [ ] 首先只发布 A。连续观察家庭练习是否能顺利结束、每词被邀请重试次数、主动回听次数和暂不判断比例。B 独立评审，未达到门槛不启用 `assist`。
- [ ] 云端异常、授权撤回或误提醒增加时关闭新试验，保留 A 的不确定保护。若新版显示异常，退回示范与回放，暂停自动纠音和自动升阶。保留原始记录，不通过覆盖历史评分或删除数据回退。
