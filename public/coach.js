// Rule-based coaching after an unclear free-practice reading.
const COACH_TYPES = new Set(['sheet', 'round', 'custom', 'sheet-word', 'card-main']);
const COACH_WAIT_MS = 4000;
let coachRun = 0;
let coachBusy = false;
let coachCard = null;
let coachPanel = null;
let coachReturn = null;
let coachStay = null;

function coachLine(id) {
  return state.library?.coachLines?.[id] || '';
}

function coachReturnActive() {
  return Boolean(coachReturn);
}

function coachEnabled() {
  return state.coach !== false && state.autoAssess !== false && state.view === 'practice'
    && COACH_TYPES.has(state.sessionPlan?.type) && !coachReturn;
}

function coachHidesPracticeNext() {
  const attempt = currentAttempt();
  const decision = practiceDecision(attempt?.assessment);
  return coachEnabled() && decision && decision.state !== 'matched' && !state.marksByIndex[state.index];
}

function coachCardState() {
  if (!coachCard || coachCard.index !== state.index || coachCard.sessionId !== state.session?.id) {
    coachCard = { index: state.index, sessionId: state.session?.id, unclear: 0, records: 0, finished: false };
  }
  return coachCard;
}

function stopCoach() {
  coachRun += 1;
  coachBusy = false;
  coachPanel = null;
  if (coachStay) {
    coachStay(false);
    coachStay = null;
  }
}

function coachPanelHtml() {
  if (!coachPanel || state.recording || state.requestingMic) return '';
  const guide = coachPanel.showGuide ? state.library.guides?.[currentWord()?.sound] : null;
  return `<div class="coach-panel" id="coach-panel">
    <p class="coach-line" role="status">🐰 ${esc(coachPanel.message || '兔兔陪你再练一次。')}</p>
    ${guide ? `<div class="coach-guide">${articulationSvg(currentWord().sound)}<p>${esc(guide.tip)}</p></div>` : ''}
    <div class="coach-actions">
      ${coachPanel.stay ? '<button type="button" class="secondary" id="coach-stay">留在这里</button>' : ''}
      <button type="button" class="secondary" id="coach-again">直接再说一次</button>
      <button type="button" class="primary" id="coach-next">${state.index + 1 >= state.session.words.length ? '完成啦' : '下一个'}</button>
    </div>
  </div>`;
}

function bindCoachPanel() {
  on('#coach-again', () => {
    stopCoach();
    stopAudio();
    renderCard();
    toggleRecord();
  });
  on('#coach-next', () => {
    stopCoach();
    nextCard();
  });
  on('#coach-stay', () => {
    if (coachStay) coachStay(false);
    coachStay = null;
    coachPanel = { ...(coachPanel || {}), stay: false, message: '好，我们留在这里。想再说一次，就点麦克风。' };
    renderCard();
  });
}

function coachAlive(run, view, audio) {
  return run === coachRun && view === state.viewToken && audio === audioToken
    && state.view === 'practice' && !document.hidden && !document.querySelector('dialog[open]')
    && !state.recording && !state.requestingMic;
}

function withCoachTimeout(promise, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(null); });
  });
}

async function coachSpeak(id, run, view) {
  const text = coachLine(id) || id;
  if (coachPanel) coachPanel.message = text;
  setStageStatus(text);
  const url = await withCoachTimeout(ensureDemo(id), COACH_WAIT_MS);
  if (run !== coachRun || view !== state.viewToken) return false;
  if (!url) return true;
  const audio = audioToken;
  try {
    await playAudioUrl(url, 'demo', 1, demoPlaybackRate(id), [], () => {});
  } catch {
    return run === coachRun && view === state.viewToken;
  }
  const started = audioToken;
  await new Promise((resolve) => {
    const timer = setInterval(() => {
      if (run !== coachRun || view !== state.viewToken || audioToken !== started || state.playingRole !== 'demo') {
        clearInterval(timer);
        resolve();
      }
    }, 80);
  });
  return coachAlive(run, view, audioToken) || (run === coachRun && view === state.viewToken && !state.recording);
}

async function coachPlayDemo(run, view) {
  const word = currentWord();
  if (!word) return false;
  setStageStatus('再听一遍，慢慢说。');
  await new Promise((resolve) => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    playDemo(word.id, { detailed: true, coach: true, onDone: done }).catch(done);
    setTimeout(done, 20000);
  });
  return run === coachRun && view === state.viewToken && state.view === 'practice' && !state.recording;
}

function coachAskAgain(card) {
  coachBusy = false;
  if (card.records >= 2 || state.autoRecord === false) {
    setStageStatus('想再说一次，就点麦克风。');
    return;
  }
  scheduleAutoRecord(true);
}

async function startCoach(attempt) {
  if (!coachEnabled() || state.marksByIndex[state.index] || !attempt?.assessment || isGoodResult(attempt.assessment)) return;
  const decision = practiceDecision(attempt.assessment);
  if (!decision || decision.state === 'uncertain') return;
  const plan = attempt.assessment.coach;
  if (!plan) return;
  const card = coachCardState();
  if (card.finished) return;
  const run = ++coachRun;
  const view = state.viewToken;
  coachBusy = true;
  coachPanel = { message: coachLine(plan.lineId), showGuide: false, stay: false };
  renderCard();

  if (plan.kind === 'record') {
    card.records += 1;
    const ok = await coachSpeak('coach-record', run, view);
    if (!ok || run !== coachRun) return;
    coachAskAgain(card);
    renderCard();
    return;
  }

  card.records = 0;
  card.unclear += 1;
  if (card.unclear >= 2 && plan.drill) {
    const line = plan.drill === 'listen' ? 'coach-go-listen' : 'coach-go-drill';
    const ok = await coachSpeak(line, run, view);
    if (!ok || run !== coachRun) return;
    coachPanel = { message: coachLine(line), showGuide: false, stay: true };
    renderCard();
    const go = await new Promise((resolve) => {
      coachStay = resolve;
      setTimeout(() => { if (coachStay === resolve) { coachStay = null; resolve(true); } }, 2500);
    });
    if (!go || run !== coachRun || view !== state.viewToken) return;
    card.finished = true;
    await startCoachDrill(plan);
    return;
  }

  let ok = await coachSpeak(plan.lineId, run, view);
  if (!ok || run !== coachRun) return;
  if (plan.kind === 'substitution' && plan.heardSound) {
    ok = await coachSpeakAudio(`guide-${plan.heardSound}`, run, view);
    if (!ok || run !== coachRun) return;
  } else if (plan.kind === 'substitution') {
    ok = await coachSpeak('coach-heard-other', run, view);
    if (!ok || run !== coachRun) return;
  }
  if (plan.showGuide) {
    coachPanel = { message: coachLine('coach-watch'), showGuide: true, stay: false };
    renderCard();
    ok = await coachSpeak('coach-watch', run, view);
    if (!ok || run !== coachRun) return;
    const tipId = state.library.guides?.[currentWord()?.sound]?.tipId;
    if (tipId) {
      ok = await coachSpeakAudio(tipId, run, view);
      if (!ok || run !== coachRun) return;
    }
  }
  ok = await coachPlayDemo(run, view);
  if (!ok || run !== coachRun) return;
  coachAskAgain(card);
  if (coachPanel) coachPanel.showGuide = Boolean(plan.showGuide);
  renderCard();
}

async function coachSpeakAudio(id, run, view) {
  const url = await withCoachTimeout(ensureDemo(id), COACH_WAIT_MS);
  if (run !== coachRun || view !== state.viewToken) return false;
  if (!url) return true;
  try { await playAudioUrl(url, 'demo', 1, demoPlaybackRate(id)); } catch { return run === coachRun; }
  const started = audioToken;
  await new Promise((resolve) => {
    const timer = setInterval(() => {
      if (run !== coachRun || view !== state.viewToken || state.playingRole !== 'demo') {
        clearInterval(timer);
        resolve();
      }
    }, 80);
    setTimeout(() => { clearInterval(timer); resolve(); }, 12000);
  });
  return run === coachRun && view === state.viewToken && !state.recording;
}

function captureCoachReturn() {
  return {
    session: state.session,
    sessionPlan: state.sessionPlan,
    sessionLevel: state.sessionLevel,
    index: state.index,
    attemptsByIndex: state.attemptsByIndex,
    marksByIndex: state.marksByIndex,
    markIds: state.markIds,
    previouslyDifficult: state.previouslyDifficult,
    earlyDone: state.earlyDone,
    trackProgress: state.trackProgress,
    progressKey: state.progressKey,
    taughtSounds: state.taughtSounds,
    heardCards: state.heardCards,
    reviewIndexes: state.reviewIndexes,
    selected: [...state.selected],
    card: coachCardState(),
  };
}

async function startCoachDrill(plan) {
  const word = currentWord();
  if (!word || !plan?.drill) return;
  const snap = captureCoachReturn();
  coachReturn = snap;
  coachBusy = false;
  coachPanel = null;
  try {
    if (plan.drill === 'listen' && state.library.discrimination?.[word.sound]?.questions?.length) {
      startListeningGame(word.sound);
      return;
    }
    const stage = plan.drill === 'listen' ? 'single' : plan.drill;
    const before = state.session;
    await startLesson(word.sound, stage);
    if (state.session === before) throw new Error('小练习暂时开始不了');
  } catch (error) {
    coachReturn = null;
    toast(error.message || '小练习暂时开始不了，可以继续读这个词。');
    returnFromCoachDrill(false);
  }
}

function returnFromCoachDrill(playBack = true) {
  const snap = coachReturn;
  if (!snap) return;
  coachReturn = null;
  stopCoach();
  stopAudio();
  state.session = snap.session;
  state.sessionPlan = snap.sessionPlan;
  state.sessionLevel = snap.sessionLevel;
  state.index = snap.index;
  state.attemptsByIndex = snap.attemptsByIndex;
  state.marksByIndex = snap.marksByIndex;
  state.markIds = snap.markIds;
  state.previouslyDifficult = snap.previouslyDifficult;
  state.earlyDone = snap.earlyDone;
  state.trackProgress = snap.trackProgress;
  state.progressKey = snap.progressKey;
  state.taughtSounds = snap.taughtSounds;
  state.heardCards = snap.heardCards;
  state.reviewIndexes = snap.reviewIndexes;
  state.selected = new Set(snap.selected);
  savePrefs();
  coachCard = { ...snap.card, finished: true };
  setView('practice', '');
  renderCard();
  const word = currentWord();
  if (!playBack || !word) return;
  const run = ++coachRun;
  const view = state.viewToken;
  coachBusy = true;
  coachSpeak('coach-back', run, view).then(async (ok) => {
    if (!ok || run !== coachRun) return;
    await coachPlayDemo(run, view);
    if (run !== coachRun) return;
    coachBusy = false;
    if (state.autoRecord !== false) scheduleAutoRecord(true);
    else setStageStatus('想再说一次，就点麦克风。');
  });
}

function finishCoachDrillIfNeeded() {
  if (!coachReturn) return false;
  if (state.session && state.session !== coachReturn.session) saveSessionStatus(state.session, 'completed');
  returnFromCoachDrill();
  return true;
}

function prefetchCoach(word) {
  if (!coachEnabled() || !word) return;
  const ids = Object.keys(state.library.coachLines || {});
  const guide = state.library.guides?.[word.sound];
  if (guide?.tipId) ids.push(guide.tipId);
  const pair = state.library.discrimination?.[word.sound]?.sounds || [];
  for (const id of pair) ids.push(`guide-${id}`);
  ids.forEach((id) => ensureDemo(id, false, true).catch(() => {}));
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCoach();
});
