import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const context = { console };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'public/practice-view.js'), 'utf8'), context);

const {
  practiceCanAutoAdvance, practiceChildMessage, practiceParentMessage, practiceSummaryCandidates,
} = context;

test('a high score with extra content does not auto-advance or claim a wrong sound', () => {
  const result = {
    score: 96,
    recognized: '故事书啊',
    feedback: '再试一次吧。',
    decision: { version: 1, state: 'uncertain', action: 'continue', message: '谢谢你说给我听。', parentMessage: '这次没把握判断「故」的 g。' },
  };
  assert.equal(practiceCanAutoAdvance(result), false);
  assert.equal(practiceChildMessage(result), '谢谢你说给我听。');
  assert.doesNotMatch(practiceChildMessage(result) + practiceParentMessage(result, { mark: '故', sound: 'g' }, { label: 'g' }), /读错|发成/);
});

test('a low mismatched transcript stays encouraging and undecided', () => {
  const result = {
    score: 14,
    recognized: '皮皮不',
    decision: { version: 1, state: 'uncertain', action: 'continue', message: '谢谢你说给我听。', parentMessage: '这次没把握判断「果」的 g。' },
  };
  assert.equal(practiceCanAutoAdvance(result), false);
  assert.match(practiceParentMessage(result, { mark: '果', sound: 'g' }, { label: 'g' }), /没把握判断/);
  assert.doesNotMatch(practiceChildMessage(result), /发成了|读错/);
});

test('a result without a decision version only allows replay and manual continue', () => {
  const result = { score: 100, recognized: '苹果' };
  assert.equal(practiceCanAutoAdvance(result), false);
  assert.match(practiceChildMessage(result), /再听示范|下一个/);
});

test('only matched continue can auto-advance', () => {
  assert.equal(practiceCanAutoAdvance({ decision: { version: 1, state: 'matched', action: 'continue' } }), true);
  assert.equal(practiceCanAutoAdvance({ decision: { version: 1, state: 'matched', action: 'listen_tone' } }), false);
});

test('iPad practice scoring stacks in one column and portrait controls stay above the next buttons', () => {
  const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
  assert.match(css, /\.drill \.assessment \{[^}]*display: flex;[^}]*flex-direction: column;/);
  assert.doesNotMatch(css, /\.drill \.assessment \{[^}]*grid-template-columns: auto minmax\(0, 1fr\)/);
  assert.match(css, /@media \(min-width: 700px\) and \(max-width: 1024px\) \{[\s\S]*?\.drill-layout \{ display: flex; flex-direction: column;/);
  assert.match(css, /\.drill-footer \{[^}]*flex: none;/);
});

test('practice assessment card uses a stable shell and equal char tiles', () => {
  const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
  assert.match(css, /\.drill \.assessment \{[^}]*min-height:\s*132px;/);
  assert.match(css, /\.drill \.assessment-head \{[^}]*justify-content:\s*space-between;/);
  assert.match(css, /\.drill \.assessment-score > strong[^{]*\{[^}]*color:\s*var\(--green-dark\)/);
  assert.match(css, /\.drill \.assessment-score > strong[^{]*\{[^}]*line-height:\s*1\.2/);
  assert.match(css, /\.drill \.assessment-chars \{[^}]*display:\s*grid;/);
  assert.match(css, /\.drill \.assessment-chars\[data-count="1"\] \{[^}]*grid-template-columns:\s*minmax\(120px,\s*180px\);/);
  assert.match(css, /\.drill \.assess-char \{[^}]*min-height:\s*84px;/);
  assert.match(css, /\.drill \.assess-char \{[^}]*flex-direction:\s*column;/);
  assert.match(css, /\.drill \.h-live-issues \{[^}]*text-align:\s*left;/);
  assert.match(css, /@media \(max-width: 699px\) \{[\s\S]*?\.drill \.assessment-head \{[^}]*flex-wrap:\s*wrap;/);
  assert.doesNotMatch(css, /\.drill \.assessment-note \{[^}]*display:\s*none;/);
});

test('end-of-group replay recommends at most three unique words', () => {
  const words = [
    { id: 'a', text: '苹果' }, { id: 'b', text: '饼干' }, { id: 'c', text: '故事书' }, { id: 'd', text: '老公公' },
  ];
  const attempts = {
    0: { audioUrl: '/a', assessment: { decision: { version: 1, state: 'uncertain' } } },
    1: { audioUrl: '/b', assessment: { decision: { version: 1, state: 'retry_audio' } } },
    2: { audioUrl: '/c', assessment: { decision: { version: 1, state: 'uncertain' } } },
    3: { audioUrl: '/d', assessment: { decision: { version: 1, state: 'matched' } } },
  };
  const picks = practiceSummaryCandidates(words, attempts, { 0: 'understood' });
  assert.equal(picks.length, 3);
  assert.equal(new Set(picks.map((item) => item.word.id)).size, 3);
});

test('a silent recording is shown as not heard clearly rather than low confidence', () => {
  const result = {
    noSpeech: true,
    feedback: '没有听清楚，请大声一点再说一次。',
    decision: {
      version: 1,
      state: 'uncertain',
      action: 'continue',
      reason: 'insufficient_evidence',
      message: '这次识别把握较低，可以回听录音确认，或再试一次。',
      parentMessage: '这次识别把握较低，暂不直接判断「果」的 g，建议回听录音。',
    },
  };
  assert.equal(practiceCanAutoAdvance(result), false);
  assert.equal(context.practiceIsLowConfidence(result), false);
  assert.equal(practiceChildMessage(result), '靠近点，再说一次。');
  assert.doesNotMatch(practiceChildMessage(result), /把握较低|你真棒/);
});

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
  assert.match(lowConfHtml, /class="assessment-head">[\s\S]*class="assessment-score"/);
  assert.match(lowConfHtml, /class="assessment-head">[\s\S]*class="assessment-badges"/);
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
  assert.match(silentHtml, /靠近点，再说一次/);
  assert.doesNotMatch(silentHtml, /把握较低|你真棒/);
  assert.doesNotMatch(silentHtml, /分<\/small>/);
  assert.doesNotMatch(silentHtml, /practice-listen-demo|practice-manual-next|再听示范/);
  assert.match(scoredHtml, /class="assessment-head"/);
  assert.match(scoredHtml, /class="assessment-head">[\s\S]*class="assessment-score"/);
  assert.match(scoredHtml, /class="assessment-score"[\s\S]*assessment-stars[\s\S]*75<small> 分<\/small>/);
  assert.match(scoredHtml, /class="assessment-head">[\s\S]*class="assessment-badges"/);
  assert.match(scoredHtml, /class="assessment-chars" data-count="2"/);
  assert.match(scoredHtml, /<small>lǎo<\/small><b>老<\/b>/);
  assert.match(scoredHtml, /听到 nǎo/);
  assert.match(scoredHtml, /class="h-live-issues"/);
  assert.doesNotMatch(scoredHtml, /<ul>/);
  assert.match(lowConfHtml, /class="assessment-chars" data-count="1"/);
  assert.doesNotMatch(lowConfHtml, /h-live-issues/);
  assert.match(retryHtml, /class="assessment is-plain"/);
  assert.match(silentHtml, /class="assessment is-plain"/);
});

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

test('clear readings auto-advance without a stay button, and blank taps do not cancel', () => {
  const practiceSource = fs.readFileSync(path.join(root, 'public/practice.js'), 'utf8');
  const learningSource = fs.readFileSync(path.join(root, 'public/learning.js'), 'utf8');
  assert.match(practiceSource, /function autoAdvanceHtml\(\) \{\s*return '';\s*\}/);
  assert.doesNotMatch(practiceSource, /留在这里|马上进入下一个|马上完成这一组|cancel-auto-next/);
  assert.match(practiceSource, /function practiceAdvanceControl\(/);
  assert.match(practiceSource, /#play-demo, #play-child, #record, #play-detail, #open-guide, #previous-card, #next-card, #practice-parent, #back, #coach-stay/);
  assert.match(practiceSource, /state\.autoNext && state\.autoAssess && isGoodResult\(attempt\.assessment\)/);
  assert.match(practiceSource, /Math\.max\(1600, rewardDuration \+ 300\)/);
  assert.match(learningSource, /afterPracticeAssessment\(attempt, interaction === practiceInteraction\)/);

  const context = {
    console,
    document: { addEventListener() {}, hidden: false, querySelector() { return null; } },
    state: {},
  };
  vm.createContext(context);
  vm.runInContext(`${practiceSource}\nthis.practiceAdvanceControl = practiceAdvanceControl;`, context);

  const button = { closest: (selector) => selector.includes('#play-child') ? button : null };
  const blank = { closest: () => null };
  assert.equal(context.practiceAdvanceControl({ type: 'pointerdown', target: button }), true);
  assert.equal(context.practiceAdvanceControl({ type: 'pointerdown', target: blank }), false);
  assert.equal(context.practiceAdvanceControl({ type: 'keydown', key: 'ArrowRight', target: blank }), true);
  assert.equal(context.practiceAdvanceControl({ type: 'keydown', key: 'a', target: blank }), false);
});

test('practice previous and next controls are equal text buttons aligned to the card', () => {
  const appSource = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
  const courseCss = fs.readFileSync(path.join(root, 'public/course.css'), 'utf8');
  assert.match(appSource, /id="previous-card"[^>]*aria-label="上一个"/);
  assert.match(appSource, /id="previous-card"[\s\S]{0,180}上一个<\/button>/);
  assert.match(appSource, /id="next-card"[\s\S]{0,120}下一个/);
  assert.match(css, /\.drill-nav \{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*1fr 1fr;/);
  assert.match(css, /\.drill-nav \{[^}]*width:\s*100%;/);
  assert.match(css, /\.drill-nav \{[^}]*width:\s*calc\(100% - 132px - 18px\);/);
  assert.match(css, /@media \(min-width: 700px\) and \(max-width: 1024px\) \{[\s\S]*?\.drill-nav \{[^}]*width:\s*100%;/);
  assert.match(css, /@media \(max-width: 699px\) \{[\s\S]*?\.drill-nav \{[^}]*width:\s*100%;/);
  assert.match(css, /@media \(min-width: 600px\) and \(max-height: 550px\) and \(orientation: landscape\) \{[\s\S]*?\.drill-nav \{[^}]*width:\s*calc\(100% - 100px - 10px\);/);
  assert.match(css, /\.drill-nav button \{[^}]*min-height:\s*52px;/);
  assert.doesNotMatch(css, /\.drill-nav #previous-card \{[^}]*width:\s*52px;/);
  assert.doesNotMatch(css, /@media \(max-width: 699px\) \{[\s\S]*?#next-card \{[^}]*flex:\s*1;/);
  assert.doesNotMatch(courseCss, /\.drill-nav \{ justify-content: center; \}/);
});

test('coach panel does not repeat retry and next buttons already on the page', () => {
  const coachSource = fs.readFileSync(path.join(root, 'public/coach.js'), 'utf8');
  const appSource = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
  assert.doesNotMatch(coachSource, /直接再说一次|id="coach-again"|id="coach-next"/);
  assert.match(coachSource, /id="coach-stay"/);
  assert.match(coachSource, /setStageStatus\(coachPanel \? '' : text\)/);
  assert.match(coachSource, /message\.includes\(tip\) \? '' : `<p>\$\{esc\(tip\)\}<\/p>`/);
  assert.match(appSource, /function setStageStatus\(message\) \{\s*const el = \$\('#stage-status'\);\s*if \(el\) el\.textContent = coachPanelShowing\(\) \? '' : message;/);
  assert.match(appSource, /coachPanelShowing\(\) && coachPanel\.showGuide \? '' : `<span>\$\{esc\(guide\.tip\)\}<\/span>`/);
});

test('README no longer tells children to tap stay during auto-advance', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /读得清楚时会自动进入下一个词/);
  assert.doesNotMatch(readme, /留在这里/);
  assert.match(readme, /需要纠正时会停留在当前词/);
});

function loadRewards() {
  const appended = [];
  const rewardContext = {
    console,
    state: { rewardSound: true, recording: false, requestingMic: false, view: 'practice', index: 0, marksByIndex: {}, attemptsByIndex: {} },
    document: {
      hidden: false,
      querySelector() { return null; },
      createElement() {
        return {
          style: {},
          dataset: {},
          classList: { add() {} },
          setAttribute() {},
          appendChild() {},
        };
      },
      body: { appendChild(el) { appended.push(el); } },
    },
    cacheDemoAudio() {},
    practiceDecision: (result) => result?.decision?.version === 1 ? result.decision : null,
    isGoodResult: () => false,
    currentAttempt: () => null,
    esc: (value) => String(value ?? ''),
    stopAudio() {},
    audioToken: 1,
    player: { play() { return Promise.resolve(); }, pause() {}, src: '' },
    setTimeout() { return 1; },
    clearTimeout() {},
  };
  vm.createContext(rewardContext);
  vm.runInContext(`${fs.readFileSync(path.join(root, 'public/rewards.js'), 'utf8')}
    this.attemptRewardKind = attemptRewardKind;
    this.showReward = showReward;
  `, rewardContext);
  rewardContext.appended = appended;
  return rewardContext;
}

test('an unclear recording asks the child to move closer instead of praising', () => {
  const rewards = loadRewards();
  const attempt = {
    assessment: {
      noSpeech: true,
      feedback: '没有听清楚，请大声一点再说一次。',
      decision: { version: 1, state: 'uncertain', reason: 'no_speech', action: 'continue' },
    },
  };
  assert.equal(rewards.attemptRewardKind(attempt), 'near');
  rewards.showReward('near', false);
  const effect = rewards.appended.at(-1);
  assert.match(effect.innerHTML, /靠近点，再说一次/);
  assert.doesNotMatch(effect.innerHTML, /你真棒/);
  assert.equal(effect.dataset.kind, 'near');
});

test('scores of 60 and above say 你真棒, lower scores say 加油呀', () => {
  const rewards = loadRewards();
  const scored = (score, decision) => ({ assessment: { score, decision } });
  assert.equal(rewards.attemptRewardKind(scored(60, { version: 1, state: 'matched', action: 'continue' })), 'good');
  assert.equal(rewards.attemptRewardKind(scored(24, { version: 1, state: 'uncertain', action: 'continue', confidence: 'low' })), 'try');
  assert.equal(rewards.attemptRewardKind(scored(59, { version: 1, state: 'practice', action: 'offer_drill' })), 'try');
  rewards.showReward('good', false);
  assert.match(rewards.appended.at(-1).innerHTML, /你真棒/);
  assert.doesNotMatch(rewards.appended.at(-1).innerHTML, /太棒了/);
  rewards.showReward('try', false);
  assert.match(rewards.appended.at(-1).innerHTML, /加油呀/);
  assert.doesNotMatch(rewards.appended.at(-1).innerHTML, /你真棒|继续加油/);
});

test('unclear recognition uses the matching prompt instead of praise', () => {
  const rewards = loadRewards();
  assert.equal(rewards.attemptRewardKind({
    assessment: {
      score: 72,
      decision: { version: 1, state: 'uncertain', action: 'continue', confidence: 'low' },
    },
  }), 'unclear');
  assert.equal(rewards.attemptRewardKind({
    assessment: { decision: { version: 1, state: 'retry_audio', action: 'rerecord' } },
  }), 'silent');
  assert.equal(rewards.attemptRewardKind({ assessError: '评分失败' }), 'silent');
  rewards.showReward('unclear', false);
  assert.match(rewards.appended.at(-1).innerHTML, /再试一次|回听/);
  assert.doesNotMatch(rewards.appended.at(-1).innerHTML, /你真棒/);
});

test('the closer-retry clip uses the same reward voice format', () => {
  const near = fs.readFileSync(path.join(root, 'public/rewards/short-near.wav'));
  const praise = fs.readFileSync(path.join(root, 'public/rewards/short-neutral.wav'));
  assert.equal(near.readUInt32LE(24), praise.readUInt32LE(24));
  assert.equal(near.readUInt16LE(22), praise.readUInt16LE(22));
  assert.equal(near.readUInt16LE(34), praise.readUInt16LE(34));
  const rewardsSource = fs.readFileSync(path.join(root, 'public/rewards.js'), 'utf8');
  assert.match(rewardsSource, /short-near\.wav\?v=xiaoxiao/);
});

test('playback interruptions stay silent instead of showing the browser play() message', () => {
  const appSource = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
  const courseSource = fs.readFileSync(path.join(root, 'public/course.js'), 'utf8');
  assert.match(appSource, /function playbackInterrupted\(error\)/);
  assert.match(appSource, /playbackInterrupted\(error\)\) return;/);
  assert.match(appSource, /error\?\.name === 'AbortError'/);
  assert.doesNotMatch(appSource, /toast\(error\.message \|\| '播放失败，请再试一次'\)/);
  assert.match(courseSource, /playbackInterrupted\(error\)/);
  assert.match(appSource, /function unlockAudio\(\) \{[\s\S]*?if \(state\.playingRole\)/);
  assert.match(appSource, /error\?\.name === 'AbortError'/);
});
