// Adaptive practice: spend more time on words that need correction.
let autoAdvanceTimer = null;
let autoAdvanceAttempt = null;
let practiceAudioContext = null;
let voiceMonitor = null;
let autoRecordTimer = null;
let autoRecordBlocked = false;

function cancelAutoRecord() {
  if (autoRecordTimer) clearTimeout(autoRecordTimer);
  autoRecordTimer = null;
}

function scheduleAutoRecord(afterDemo = false) {
  cancelAutoRecord();
  if (state.autoRecord === false || autoRecordBlocked || state.view !== 'practice') return;
  const token = state.viewToken;
  const audio = audioToken;
  autoRecordTimer = setTimeout(() => {
    autoRecordTimer = null;
    if (state.autoRecord === false || autoRecordBlocked || token !== state.viewToken || audio !== audioToken
        || state.view !== 'practice' || document.hidden || document.querySelector('dialog[open]')
        || state.recording || state.requestingMic || state.uploading || savingMark || state.playingRole) return;
    const attempt = currentAttempt();
    if (attempt?.assessing) return;
    if (!afterDemo && (attempt || state.marksByIndex[state.index])) return;
    toggleRecord(true);
  }, 350);
}

function discardAutoRecording() {
  if (state.view !== 'practice' || !state.recording || !state.autoRecording) return false;
  releaseMicStream();
  renderCard();
  return true;
}

// Unlock voice detection during a user gesture for recordings that start automatically.
function unlockAutoRecordAudio() {
  if (state.autoRecord !== false && (state.view === 'practice' || state.starting)) preparePracticeAudio();
}
document.addEventListener('pointerdown', (event) => {
  unlockAutoRecordAudio();
  if (autoRecordTimer && state.view === 'practice' && event.target.closest?.('button, a, input, select')) {
    cancelAutoRecord();
  }
}, true);
document.addEventListener('keydown', unlockAutoRecordAudio, true);

function isGoodResult(result) {
  return typeof practiceCanAutoAdvance === 'function' ? practiceCanAutoAdvance(result) : false;
}

function cardNeedsReview(index) {
  const mark = state.marksByIndex[index];
  if (mark === 'stable' || mark === 'skip') return false;
  if (mark === 'unstable') return true;
  const observation = state.observationsByIndex?.[index];
  if (observation === 'unsure' || observation === 'interference') return false;
  const result = state.attemptsByIndex[index]?.assessment;
  if (!result) return false;
  const decision = typeof practiceDecision === 'function' ? practiceDecision(result) : null;
  if (decision) return decision.state === 'practice' || decision.action === 'listen_tone';
  return !isGoodResult(result);
}

function needsDetailedDemo() {
  if (state.demoMode === 'detailed') return true;
  const word = currentWord();
  if (!word) return false;
  if (!state.taughtSounds?.has(word.sound)) return true;
  if (state.reviewIndexes?.has(state.index) && !state.heardCards?.has(state.index)) return true;
  return cardNeedsReview(state.index);
}

function rememberPracticeDemo(word, detailed) {
  state.taughtSounds ||= new Set();
  state.heardCards ||= new Set();
  state.taughtSounds.add(word.sound);
  state.heardCards.add(state.index);
}

function prefetchNextDemo() {
  if (state.view !== 'practice') return Promise.resolve();
  const viewToken = state.viewToken;
  const next = state.session?.words[state.index + 1];
  if (!next) return Promise.resolve();
  return ensureDemo(next.id, false, true).then((nextUrl) => {
    if (nextUrl) cacheDemoAudio(nextUrl);
    const nextIndex = state.index + 1;
    const detailed = state.demoMode === 'detailed' || next.sound !== currentWord()?.sound
      || state.reviewIndexes?.has(nextIndex);
    if (nextUrl && state.teachParts && detailed && next.partAudioId && viewToken === state.viewToken
        && state.library.demoSources?.[next.id] !== 'parent') {
      return ensureDemo(next.partAudioId, false, true).then((partUrl) => {
        cacheDemoAudio(partUrl);
        return partUrl;
      });
    }
    return nextUrl;
  }).catch(() => {});
}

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

const PRACTICE_ADVANCE_CONTROLS = '#play-demo, #play-child, #record, #play-detail, #open-guide, #previous-card, #next-card, #practice-parent, #back, #coach-stay';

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

function preparePracticeAudio() {
  if (!state.autoStopRecord) return;
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!practiceAudioContext || practiceAudioContext.state === 'closed') practiceAudioContext = new Context();
    if (practiceAudioContext.state === 'suspended') practiceAudioContext.resume().catch(() => {});
  } catch { /* Manual recording controls remain available. */ }
}

function stopVoiceDetection() {
  if (!voiceMonitor) return;
  const monitor = voiceMonitor;
  voiceMonitor = null;
  clearInterval(monitor.timer);
  try { monitor.source.disconnect(); } catch { /* Already disconnected. */ }
  try { monitor.analyser.disconnect(); } catch { /* Already disconnected. */ }
}

function startVoiceDetection(stream, recorder) {
  stopVoiceDetection();
  if (!state.autoStopRecord || !practiceAudioContext) return;
  try {
    const ctx = practiceAudioContext;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const bytes = new Uint8Array(analyser.fftSize);
    const word = currentWord();
    const text = word ? (word.level === 'syllable' ? word.speak : word.text) : '';
    const configuredSilence = Number(familyChild()?.vadSilenceMs) || 2000;
    const silenceLimit = [...text].length > 3 ? Math.min(5500, configuredSilence + 300) : configuredSilence;
    const started = Date.now();
    let previous = started;
    let voiced = 0;
    let lastVoice = started;
    let noise = 0.003;
    let heard = false;
    const monitor = { source, analyser, timer: null, heard: false };
    voiceMonitor = monitor;
    monitor.timer = setInterval(() => {
      if (voiceMonitor !== monitor) return;
      if (state.recorder !== recorder || recorder.state === 'inactive') {
        stopVoiceDetection();
        return;
      }
      const now = Date.now();
      const elapsed = Math.min(200, now - previous);
      previous = now;
      if (ctx.state !== 'running') return;
      if (state.autoRecording && !heard && now - started >= 10000) {
        stopVoiceDetection();
        discardAutoRecording();
        setStageStatus('没有听到声音，可以再听一遍，或者点麦克风再说。');
        return;
      }
      let sum = 0;
      if (analyser.getFloatTimeDomainData) {
        analyser.getFloatTimeDomainData(samples);
        for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      } else {
        analyser.getByteTimeDomainData(bytes);
        for (let i = 0; i < bytes.length; i++) {
          const value = (bytes[i] - 128) / 128;
          sum += value * value;
        }
      }
      const rms = Math.sqrt(sum / samples.length);
      const meter = document.querySelector('#voice-level');
      if (meter) meter.style.width = `${Math.min(100, Math.round(rms * 650))}%`;
      if (now - started < 300) return;
      const threshold = Math.max(0.009, Math.min(0.045, noise * 3));
      if (rms >= threshold) {
        voiced += elapsed;
        lastVoice = now;
        if (voiced >= 180 && !heard) {
          heard = true;
          monitor.heard = true;
          setStageStatus('听到了，说完会自动结束。');
        }
      } else {
        noise = noise * 0.95 + rms * 0.05;
        if (!heard) voiced = Math.max(0, voiced - elapsed * 0.5);
      }
      if (heard && now - lastVoice >= silenceLimit) {
        stopVoiceDetection();
        finishRecording();
      }
    }, 50);
  } catch {
    stopVoiceDetection();
  }
}

function prepareCurrentDemo() {
  const word = currentWord();
  if (!word) return;
  const token = state.viewToken;
  ensureDemo(word.id).then((url) => {
    cacheDemoAudio(url);
    if (token === state.viewToken) return prefetchNextDemo();
  }).catch(() => {});
}

function toneHtml(word) {
  const syllables = String(word.pinyin || '').trim().split(/\s+/);
  const index = word.level === 'syllable' ? 0 : targetIndex(word);
  const py = syllables[index] || '';
  if (!py) return '';
  const marks = py.normalize('NFD');
  const tone = marks.includes(String.fromCharCode(0x0304)) ? 1 : marks.includes(String.fromCharCode(0x0301)) ? 2
    : marks.includes(String.fromCharCode(0x030c)) ? 3 : marks.includes(String.fromCharCode(0x0300)) ? 4 : 0;
  const paths = [
    'M12 38 L108 38',
    'M12 18 L108 18',
    'M12 48 Q60 36 108 12',
    'M12 28 Q38 64 62 52 Q84 42 108 14',
    'M12 12 Q60 28 108 52',
  ];
  const names = ['轻声', '第一声', '第二声', '第三声', '第四声'];
  return `<span class="tone-guide"><svg viewBox="0 0 120 64" role="img" aria-label="${esc(py)} ${names[tone]}"><path d="${paths[tone]}" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" ${tone === 0 ? 'stroke-dasharray="2 12"' : ''}/></svg><small>${esc(py)} · ${names[tone]}</small></span>`;
}

document.addEventListener('keydown', (event) => {
  if (state.view !== 'practice' || document.querySelector('dialog[open]')) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return;
  if (event.target.closest?.('input, select, textarea, [contenteditable="true"]')) return;
  if (event.key === 'ArrowLeft' && state.index > 0) {
    event.preventDefault();
    discardAutoRecording();
    goToCard(state.index - 1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    discardAutoRecording();
    nextCard();
  }
});

const PRACTICE_PROGRESS_KEY = 'speech_practice_progress_v1';
function practiceProgressKey(sounds, level) {
  return JSON.stringify([[...new Set(sounds)], level === 'syllable' ? 'syllable' : 'word']);
}
function readPracticeProgress() {
  try {
    const data = JSON.parse(childStorage.getItem(PRACTICE_PROGRESS_KEY) || '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}
function writePracticeProgress(key, value) {
  if (!key) return;
  try {
    const data = readPracticeProgress();
    if (value) data[key] = value;
    else delete data[key];
    childStorage.setItem(PRACTICE_PROGRESS_KEY, JSON.stringify(data));
  } catch { /* Practice can continue without saved progress. */ }
}
function savePracticeProgress() {
  if (state.sessionPlan?.type === 'sheet' && state.view === 'practice') {
    saveSoundSheetProgress();
    return;
  }
  if (!state.trackProgress || state.view !== 'practice') return;
  const word = currentWord();
  if (!word) return;
  const completed = Boolean(currentAttempt() || state.marksByIndex[state.index]);
  const next = state.session.words[state.index + 1];
  if (completed && !next && state.sessionPlan?.type === 'round') {
    writePracticeProgress(state.progressKey, state.sessionPlan.nextWordId ? { wordId: state.sessionPlan.nextWordId } : null);
    return;
  }
  // Store the next card so wrapped sessions also resume in the same order.
  const target = completed && next ? next : word;
  writePracticeProgress(state.progressKey, { wordId: target.id });
}
function savedPracticeIndex(key, list) {
  const saved = readPracticeProgress()[key];
  if (!saved) return 0;
  const index = list.findIndex((word) => word.id === saved.wordId);
  return index >= 0 ? index : 0;
}
