const app = document.querySelector('#app');
const PREFS_KEY = 'speech_practice_kids_v2';
const MAX_RECORD_MS = 15000;

const icons = {
  home: '<path d="M3 11 12 3l9 8v9a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  next: '<path d="M4 12h15m-6-7 7 7-7 7"/>',
  back: '<path d="M20 12H5m6-7-7 7 7 7"/>',
  play: '<path d="m8 4 12 8-12 8z" fill="currentColor"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  repeat: '<path d="M4 10a8 8 0 0 1 14-4l2 3M20 4v5h-5M20 14a8 8 0 0 1-14 4l-2-3m0 5v-5h5"/>',
};
function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ''}</svg>`;
}

const soundPictures = {
  b: '🍞', p: '🍎', m: '🐱', f: '🪁', d: '🐘', t: '🐰', n: '🎃',
  l: '🐯', g: '🥁', k: '🍬', h: '🌻', j: '🍊', q: '🎈', x: '⭐',
  z: '⚽', c: '🍓', s: '🐿️', zh: '🐷', ch: '🚂', sh: '🦁', r: '🌞', y: '👕', w: '🐢',
  a: '🦆', o: '🍍', e: '🦢', i: '👕', u: '🐢', v: '🌽',
  ai: '🥬', ei: '🌹', ui: '🍉', ao: '🍑', ou: '🐶', iu: '🐮',
  ie: '🍃', ve: '🌙', er: '👂', an: '⛰️', en: '🚪', in: '🌲',
  un: '🌷', vn: '☁️', ang: '🐑', eng: '🏮', ing: '🐝', ong: '🐻',
  ia: '🦷', iao: '🍌', ian: '🍞', iang: '🌻', iong: '🐼', ua: '🐸',
  uo: '🔥', uai: '😊', uan: '🍪', uang: '🌼', ueng: '🐝', van: '🌳',
};

// Demos are synthesized at about 0.6x natural speed, so "slow" plays them unchanged and "fast" is close to natural speech.
const DEMO_SPEEDS = { slower: 0.85, slow: 1, standard: 1.3, fast: 1.6 };

function loadPrefs() {
  const defaults = { selected: [], level: 'word', showPinyin: true, autoPlayDemo: true, limit: 8, sheetLimit: 8, soundQuota: 32, soundSheetGroupSize: 16, autoAssess: true, teachParts: true, demoSpeed: 'slow', demoMode: 'adaptive', autoStopRecord: true, autoRecord: true, autoNext: true, coach: true };
  try {
    const saved = childStorage.getItem(PREFS_KEY);
    const raw = JSON.parse(saved || '{}');
    const sizes = migratePracticePrefs(raw);
    return {
      selected: Array.isArray(raw.selected) ? raw.selected : [],
      level: saved && raw.level === 'syllable' ? 'syllable' : 'word',
      showPinyin: raw.showPinyin !== false,
      autoPlayDemo: raw.autoPlayDemo !== false,
      limit: sizes.limit,
      sheetLimit: sizes.sheetLimit,
      soundQuota: sizes.soundQuota,
      soundSheetGroupSize: [8, 16, 24, 32].includes(Number(raw.soundSheetGroupSize)) ? Number(raw.soundSheetGroupSize) : 16,
      autoAssess: raw.autoAssess !== false,
      teachParts: raw.teachParts !== false,
      demoSpeed: Object.keys(DEMO_SPEEDS).includes(raw.demoSpeed) ? raw.demoSpeed : 'slow',
      demoMode: raw.demoMode === 'detailed' ? 'detailed' : 'adaptive',
      autoStopRecord: raw.autoStopRecord !== false,
      autoRecord: raw.autoRecord !== false,
      autoNext: raw.autoNext !== false,
      rewardSound: raw.rewardSound !== false,
      coach: raw.coach !== false,
    };
  } catch {
    return defaults;
  }
}

const prefs = loadPrefs();
const state = {
  ...prefs,
  selected: new Set(prefs.selected),
  library: null,
  view: '',
  viewToken: 0,
  homeKind: 'initial',
  demoTab: 'word',
  demoSound: 'b',
  demoOnlyMissing: false,
  session: null,
  index: 0,
  attemptsByIndex: {},
  marksByIndex: {},
  markIds: {},
  recorder: null,
  recording: false,
  requestingMic: false,
  uploading: false,
  micStream: null,
  recordTimer: null,
  playingRole: null,
  starting: false,
};

function savePrefs() {
  try {
    childStorage.setItem(PREFS_KEY, JSON.stringify({
      selected: [...state.selected], level: state.level, showPinyin: state.showPinyin,
      autoPlayDemo: state.autoPlayDemo, limit: practiceGroupSize(), sheetLimit: practiceGroupSize(), soundQuota: practiceSoundQuota(), practiceQuotaVersion: 1,
      soundSheetGroupSize: typeof soundSheetLimit === 'function' ? soundSheetLimit() : (state.soundSheetGroupSize || 16),
      autoAssess: state.autoAssess, teachParts: state.teachParts, demoSpeed: state.demoSpeed,
      demoMode: state.demoMode, autoStopRecord: state.autoStopRecord, autoRecord: state.autoRecord !== false, autoNext: state.autoNext,
      rewardSound: state.rewardSound !== false,
      coach: state.coach !== false,
    }));
  } catch { /* Storage may be unavailable. */ }
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}
const $ = (selector) => document.querySelector(selector);
function on(selector, handler, event = 'click') {
  const el = $(selector);
  if (el) el.addEventListener(event, handler);
}
function post(path, body) {
  return api(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
}
async function api(path, options = {}) {
  const headers = familyHeaders(options.headers || {});
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || '请求失败，请再试一次');
    error.status = res.status;
    error.code = data.code;
    if (!familySwitching && familyState) {
      if (res.status === 401 && path !== '/api/family/account') {
        familySwitching = true;
        clearTimeout(familySaveTimer);
        familyDirty.clear();
        familyState = null;
        familyProgress.clear();
        renderLogin(data.error || '请重新登录');
      } else if (res.status === 409 && data.code === 'CHILD_CHANGED') {
        familyResetPage();
      }
    }
    throw error;
  }
  return data;
}

let toastTimer;
function toast(message) {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

let items = new Map();
let textPictures = new Map();
let charPictures = new Map();
async function loadLibrary() {
  state.library = await api('/api/library');
  const guideCards = Object.entries(state.library.guides || {}).flatMap(([sound, guide]) => {
    const id = guide?.audioId || `guide-${sound}`;
    if (!guide?.char) return [];
    return [{ id, text: guide.char, speak: guide.char, pinyin: guide.pinyin || '', sound, level: 'syllable', targetIndex: 0 }];
  });
  items = new Map([...state.library.words, ...state.library.syllables, ...(state.library.lessonItems || []), ...(state.library.hospitalItems || []), ...guideCards].map((w) => [w.id, w]));
  textPictures = new Map();
  charPictures = new Map();
  for (const w of state.library.words) {
    if (!w.emoji) continue;
    if (!textPictures.has(w.text)) textPictures.set(w.text, w.emoji);
    if (w.mark && !charPictures.has(w.mark)) charPictures.set(w.mark, w.emoji);
  }
  const valid = new Set(state.library.sounds.map((s) => s.id));
  for (const id of [...state.selected]) if (!valid.has(id)) state.selected.delete(id);
}
function getSound(id) { return state.library.sounds.find((s) => s.id === id); }
function soundLabel(sound) {
  return sound ? `${sound.kind === 'final' ? '韵母' : '声母'} ${sound.label}` : '';
}
function pictureFor(word) {
  if (word.emoji) return word.emoji;
  if (textPictures.has(word.text)) return textPictures.get(word.text);
  if (word.level === 'syllable') {
    return charPictures.get(word.speak) || soundPictures[word.sound] || '🌼';
  }
  return soundPictures[word.sound] || '🌼';
}
function formatTime(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

// Reuse one audio element so mobile browsers allow subsequent playback.
const player = new Audio();
player.preload = 'auto';
player.playsInline = true;
let audioToken = 0;
let repeatTimer = null;
let audioUnlocked = false;

function playbackInterrupted(error) {
  return error?.name === 'AbortError';
}

function unlockAudio() {
  if (audioUnlocked) return;
  // A real clip already owns the shared player; replacing src would abort that play().
  if (state.playingRole) {
    audioUnlocked = true;
    return;
  }
  audioUnlocked = true;
  try {
    const samples = 800;
    const buffer = new ArrayBuffer(44 + samples);
    const v = new DataView(buffer);
    const str = (offset, text) => [...text].forEach((c, i) => v.setUint8(offset + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + samples, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
    v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data');
    v.setUint32(40, samples, true);
    new Uint8Array(buffer, 44).fill(128);
    const url = URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
    player.src = url;
    player.play().then(() => {
      if (!state.playingRole && player.src === url) player.pause();
    }).catch((error) => {
      // Pause or a later load during unlock still happened inside a user gesture.
      if (error?.name === 'AbortError') audioUnlocked = true;
      else audioUnlocked = false;
    });
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch { audioUnlocked = false; }
}

function stopAudio() {
  cancelAutoAdvance();
  cancelAutoRecord();
  audioToken += 1;
  clearTimeout(repeatTimer);
  repeatTimer = null;
  player.onended = null;
  player.onerror = null;
  player.onloadedmetadata = null;
  player.pause();
  state.playingRole = null;
  updatePlaying();
}

function updatePlaying() {
  document.querySelectorAll('[data-playing]').forEach((el) => {
    el.classList.toggle('is-playing', el.dataset.playing === state.playingRole);
  });
}

function demoUrlStem(url) {
  return String(url || '').split('?')[0];
}

async function playAudioUrl(url, role = 'child', repeats = 1, rate = 1, following = [], onComplete = null, demoRecoverId = null) {
  stopAudio();
  const token = audioToken;
  state.playingRole = role;
  updatePlaying();
  let remaining = repeats;
  const queue = [...following];
  const gap = state.view === 'practice' ? 700 : 1000;
  let recoverPromise = null;
  let currentUrl = url;
  player.src = url;
  player.defaultPlaybackRate = rate;
  player.playbackRate = rate;
  player.preservesPitch = true;
  player.webkitPreservesPitch = true;
  player.mozPreservesPitch = true;
  const setRate = () => {
    if (token !== audioToken) return;
    player.defaultPlaybackRate = rate;
    player.playbackRate = rate;
  };
  player.onloadedmetadata = setRate;
  const recoverDemoPlayback = () => {
    if (recoverPromise) return recoverPromise;
    recoverPromise = (async () => {
      if (role !== 'demo' || !demoRecoverId) return false;
      const fresh = await refreshDemoAfterPlaybackFailure(demoRecoverId);
      if (token !== audioToken) return false;
      if (!fresh || demoUrlStem(fresh) === demoUrlStem(currentUrl)) return false;
      currentUrl = fresh;
      player.src = fresh;
      setRate();
      if (token !== audioToken) return false;
      try {
        await player.play();
        return token === audioToken;
      } catch (error) {
        if (token !== audioToken) return false;
        if (playbackInterrupted(error)) return true;
        return false;
      }
    })();
    return recoverPromise;
  };
  player.onerror = () => {
    if (token !== audioToken) return;
    recoverDemoPlayback().then((ok) => {
      if (token !== audioToken) return;
      if (!ok) {
        stopAudio();
        if (state.view === 'practice') setStageStatus('没有听到声音，点「听一听」再试试。');
      }
    });
  };
  player.onended = () => {
    if (token !== audioToken) return;
    remaining -= 1;
    if (remaining > 0) {
      repeatTimer = setTimeout(() => {
        if (token !== audioToken) return;
        player.currentTime = 0;
        setRate();
        player.play().catch(() => {
          if (token === audioToken) stopAudio();
        });
      }, gap);
    } else if (queue.length) {
      repeatTimer = setTimeout(() => {
        if (token !== audioToken) return;
        const next = queue.shift();
        remaining = next.repeats || 1;
        rate = next.rate || 1;
        player.src = next.url;
        setRate();
        if (next.status && state.view === 'practice') setStageStatus(next.status);
        player.play().catch(() => {
          if (token === audioToken) stopAudio();
        });
      }, gap);
    } else {
      state.playingRole = null;
      updatePlaying();
      if (onComplete) onComplete();
      else if (role === 'demo' && state.view === 'practice' && !state.recording && !currentAttempt()) {
        setStageStatus('轮到你啦，大声说一说！');
      }
    }
  };
  try {
    const promise = player.play();
    setRate();
    await promise;
  } catch (error) {
    if (token !== audioToken) return;
    if (playbackInterrupted(error)) {
      try {
        await player.play();
        return;
      } catch (retryError) {
        if (token !== audioToken) return;
        if (playbackInterrupted(retryError)) return;
        stopAudio();
        throw retryError;
      }
    }
    if (await recoverDemoPlayback()) return;
    if (token !== audioToken) return;
    stopAudio();
    throw error;
  }
}

const demoRequests = new Map();
const backgroundDemoRequests = new Set();
function rememberDemo(id, info) {
  if (!info) return;
  if (!state.library.demos.includes(id)) state.library.demos.push(id);
  state.library.demoUrls[id] = info.audioUrl;
  state.library.demoRates[id] = info.rate || 1;
  state.library.demoSources ||= {};
  state.library.demoSources[id] = info.source || '';
  state.library.demoUpgrades = (state.library.demoUpgrades || []).filter((item) => item !== id);
  if (info.upgrade) state.library.demoUpgrades.push(id);
}
function ensureDemo(id, force = false, background = false) {
  const upgrade = (state.library.demoUpgrades || []).includes(id);
  const cachedUrl = state.library.demoUrls[id];
  if (!force && cachedUrl) {
    if (upgrade && !background) {
      ensureDemo(id, false, true).catch(() => {});
      return Promise.resolve(cachedUrl);
    }
    if (!upgrade || !background) return Promise.resolve(cachedUrl);
  }
  if (demoRequests.has(id)) {
    if (!background && backgroundDemoRequests.has(id)) {
      backgroundDemoRequests.delete(id);
      // A foreground request also starts the job if it reaches the server before the prefetch.
      post('/api/demos/generate', { wordIds: [id], onlyMissing: true }).catch(() => {});
    }
    return demoRequests.get(id);
  }
  const libraryAtRequest = state.library;
  const request = post('/api/demos/generate', { wordIds: [id], onlyMissing: !force, background: background && !force })
    .then((data) => {
      if (state.library !== libraryAtRequest) return data.items[id]?.audioUrl;
      rememberDemo(id, data.items[id]);
      return state.library.demoUrls[id];
    })
    .finally(() => {
      demoRequests.delete(id);
      backgroundDemoRequests.delete(id);
    });
  demoRequests.set(id, request);
  if (background && !force) backgroundDemoRequests.add(id);
  return request;
}

async function refreshDemoAfterPlaybackFailure(id) {
  try {
    if (demoRequests.has(id)) await demoRequests.get(id);
    else if ((state.library.demoUpgrades || []).includes(id)) await ensureDemo(id, false, true);
  } catch { /* keep any URL already in library */ }
  return state.library.demoUrls[id] || null;
}

const cachedDemoAudio = new Set();
function cacheDemoAudio(url) {
  if (!url || cachedDemoAudio.has(url)) return;
  cachedDemoAudio.add(url);
  if (cachedDemoAudio.size > 100) cachedDemoAudio.delete(cachedDemoAudio.values().next().value);
  fetch(url).then((response) => {
    if (!response.ok) throw new Error('audio unavailable');
    return response.arrayBuffer();
  }).catch(() => cachedDemoAudio.delete(url));
}

function demoPlaybackRate(id) {
  const base = state.library.demoRates[id] || 1;
  return base * (DEMO_SPEEDS[state.demoSpeed] || 1);
}

async function playDemo(id, options = {}) {
  if (state.view === 'practice' && (state.recording || state.requestingMic || state.uploading || savingMark)) return;
  if (!options.coach && typeof stopCoach === 'function') stopCoach();
  stopAudio();
  const token = audioToken;
  const viewToken = state.viewToken;
  try {
    const word = items.get(id) || (currentWord()?.id === id ? currentWord() : null);
    const inPractice = state.view === 'practice' && !document.querySelector('dialog[open]');
    const detailed = inPractice && Boolean(options.detailed || needsDetailedDemo());
    const teaching = inPractice && detailed && state.teachParts && word?.partAudioId;
    if (!state.library.demoUrls[id] && state.view === 'practice' && !document.querySelector('dialog[open]')) {
      setStageStatus('小耳朵准备好，声音马上就来…');
    }
    const url = await ensureDemo(id);
    if (token !== audioToken || viewToken !== state.viewToken) return;
    const repeats = options.repeats || (inPractice && !detailed ? 1 : 2);
    const rate = demoPlaybackRate(id);
    let playing;
    let currentPart = Promise.resolve();
    const parentDemo = state.library.demoSources?.[id] === 'parent';
    const complete = inPractice ? () => {
      if (viewToken !== state.viewToken) return;
      if (word && word.id === currentWord()?.id) rememberPracticeDemo(word, detailed);
      if (!state.recording) {
        setStageStatus(currentAttempt() ? '可以再说一次，或者继续下一个。' : '轮到你啦，大声说一说！');
      }
      if (!options.coach && word && word.id === currentWord()?.id) scheduleAutoRecord(true);
      if (options.onDone) options.onDone();
    } : null;
    if (teaching && !parentDemo) {
      // Introduce a sound with the whole word, its key syllable, and the whole word again.
      const partId = word.partAudioId;
      const partPromise = ensureDemo(partId).catch(() => null);
      currentPart = partPromise;
      setStageStatus('先听整个词。');
      playing = playAudioUrl(url, 'demo', 1, rate, [], null, id);
      const currentToken = audioToken;
      player.onended = () => {
        if (currentToken !== audioToken) return;
        const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 1500));
        Promise.race([partPromise, timeout]).then((partUrl) => {
          if (currentToken !== audioToken || viewToken !== state.viewToken) return;
          clearTimeout(repeatTimer);
          repeatTimer = setTimeout(() => {
            if (currentToken !== audioToken || viewToken !== state.viewToken) return;
            if (partUrl) {
              setStageStatus('听一听重点字。');
              playAudioUrl(partUrl, 'demo', 1, demoPlaybackRate(partId), [
                { url, repeats: 1, rate, status: '再听一遍整个词。' },
              ], complete, partId).catch(() => {});
            } else {
              setStageStatus('再听一遍整个词。');
              playAudioUrl(url, 'demo', 1, rate, [], complete, id).catch(() => {});
            }
          }, 700);
        });
      };
    } else if (inPractice && !parentDemo && blendParts(word).length
        && (options.detailed || state.demoMode === 'detailed' || !state.heardCards?.has(state.index) || cardNeedsReview(state.index))) {
      const parts = blendParts(word);
      const partUrls = await Promise.all(parts.map((part) => ensureDemo(part).catch(() => null)));
      if (token !== audioToken || viewToken !== state.viewToken) return;
      if (partUrls.every(Boolean)) {
        setStageStatus('先听声母。');
        playing = playAudioUrl(partUrls[0], 'demo', 1, demoPlaybackRate(parts[0]), [
          { url: partUrls[1], repeats: 1, rate: demoPlaybackRate(parts[1]), status: '再听韵母。' },
          { url, repeats: 1, rate, status: '把它们连起来读。' },
        ], complete, parts[0]);
      } else {
        setStageStatus('仔细听。');
        playing = playAudioUrl(url, 'demo', 1, rate, [], complete, id);
      }
    } else {
      if (state.view === 'practice' && !document.querySelector('dialog[open]')) {
        setStageStatus(repeats === 1 ? '仔细听。' : '仔细听，听两遍哦。');
      }
      playing = playAudioUrl(url, 'demo', repeats, rate, [], complete, id);
    }
    if (state.view === 'practice') {
      currentPart.then(() => {
        if (viewToken === state.viewToken) return prefetchNextDemo();
      }).catch(() => {});
    }
    await playing;
  } catch (error) {
    if (viewToken !== state.viewToken || playbackInterrupted(error)) return;
    if (state.view === 'practice' && !document.querySelector('dialog[open]')) {
      setStageStatus(error.name === 'NotAllowedError'
        ? '点「听一听」，再听一遍。'
        : '声音暂时没出来，点「听一听」再试试。');
    } else {
      toast('声音暂时没出来，点一下再听一遍。');
    }
  }
}

function pickRecorderMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg']
    .find((mime) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(mime)) || '';
}
function stopTracks() {
  stopVoiceDetection();
  clearInterval(state.recordTimer);
  state.recordTimer = null;
  if (state.micStream) state.micStream.getTracks().forEach((track) => track.stop());
  state.micStream = null;
}
let captureGeneration = 0;
function releaseMicStream() {
  captureGeneration += 1;
  if (state.recorder) {
    state.recorder.onstop = null;
    state.recorder.ondataavailable = null;
    try {
      if (state.recorder.state !== 'inactive') state.recorder.stop();
    } catch { /* Already stopped. */ }
  }
  state.recorder = null;
  state.recording = false;
  state.requestingMic = false;
  state.autoRecording = false;
  stopTracks();
}

function setView(view, html) {
  if (typeof evaluationCleanup === 'function') evaluationCleanup();
  stopAudio();
  clearRewardVisual();
  releaseMicStream();
  document.querySelectorAll('dialog').forEach((d) => d.remove());
  state.view = view;
  state.viewToken += 1;
  state.uploading = false;
  app.innerHTML = html;
  window.scrollTo(0, 0);
  return state.viewToken;
}

async function captureRecording(onComplete, onError, automatic = false) {
  if (state.recording || state.requestingMic) return;
  if (familyState?.multiFamily && !familyState.family.consent) {
    if (automatic) {
      autoRecordBlocked = true;
      return;
    }
    familyEnsureConsent();
    return;
  }
  stopAudio();
  clearRewardVisual();
  const token = state.viewToken;
  const generation = captureGeneration;
  state.requestingMic = true;
  if (state.view === 'practice') renderCard();
  try {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('当前页面无法录音');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (token !== state.viewToken || generation !== captureGeneration) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    if (automatic && (document.hidden || document.querySelector('dialog[open]'))) {
      stream.getTracks().forEach((t) => t.stop());
      releaseMicStream();
      renderCard();
      return;
    }
    state.micStream = stream;
    const mime = pickRecorderMime();
    const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    const chunks = [];
    state.recorder = recorder;
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onerror = () => {
      if (token !== state.viewToken) return;
      releaseMicStream();
      onError(new Error('录音中断了，请再试一次。'));
    };
    recorder.onstop = async () => {
      if (token !== state.viewToken) return;
      const type = recorder.mimeType || chunks[0]?.type || mime || 'audio/webm';
      state.recording = false;
      state.autoRecording = false;
      state.recorder = null;
      stopTracks();
      const blob = new Blob(chunks, { type });
      if (!blob.size) {
        onError(new Error('没有录到声音，请再试一次。'));
        return;
      }
      await onComplete(blob);
    };
    recorder.start();
    state.autoRecording = automatic;
    if (state.view === 'practice') startVoiceDetection(stream, recorder);
    state.requestingMic = false;
    state.recording = true;
    if (state.view === 'practice') autoRecordBlocked = false;
    const started = Date.now();
    state.recordTimer = setInterval(() => {
      if (Date.now() - started >= MAX_RECORD_MS) finishRecording();
    }, 200);
    if (state.view === 'practice') renderCard();
  } catch {
    if (token !== state.viewToken || generation !== captureGeneration) return;
    if (automatic) autoRecordBlocked = true;
    releaseMicStream();
    familyReportEvent('recording_error');
    onError(new Error(window.isSecureContext === false
      ? '当前网址无法使用麦克风，请让爸爸妈妈使用安全的 HTTPS 网址打开。'
      : '打不开麦克风，请让爸爸妈妈帮忙打开麦克风权限。'));
  }
}

function finishRecording() {
  if (state.recorder && state.recorder.state !== 'inactive') {
    clearInterval(state.recordTimer);
    state.autoRecording = false;
    state.recorder.stop();
  }
}

window.addEventListener('pagehide', () => {
  stopAudio();
  releaseMicStream();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopAudio();
    if (state.recording) {
      if (state.autoRecording && voiceMonitor && !voiceMonitor.heard && practiceAudioContext?.state === 'running') {
        discardAutoRecording();
        renderCard();
      } else finishRecording();
    }
  }
});

function renderLogin(message = '') {
  return renderFamilyLogin(message);
}
async function loadHome() {
  await loadLibrary();
  const first = getSound([...state.selected][0]);
  if (first) state.homeKind = first.kind;
  renderHome();
}

let soundOrigin = 'home';
function selectedSoundLabels(selected) {
  return selected.map((id) => getSound(id)?.label || id).join('、');
}
function homeTileHtml(id, picture, title, note, tone = 0) {
  return `<button type="button" class="home-tile tone-${tone}" id="${id}">
    <span class="home-tile-picture" aria-hidden="true">${picture}</span>
    <strong>${title}</strong>
    <span>${note}</span>
  </button>`;
}
function homeHeroHtml(selected) {
  if (!selected.length) return '';
  const sound = getSound(selected[0]);
  const picture = soundPictures[selected[0]] || '🐰';
  const labels = esc(selectedSoundLabels(selected));
  return `<button type="button" class="home-hero" id="continue">
    <span class="home-hero-picture" aria-hidden="true">${picture}</span>
    <span class="home-hero-copy">
      <span class="ev-tag">接着练</span>
      <strong>${labels}</strong>
      <span>${sound ? esc(soundLabel(sound)) : '从上次的地方继续'}</span>
    </span>
    <span class="home-hero-go">${icon('play')}开始</span>
  </button>`;
}
function homeContinueTileHtml(selected) {
  if (!selected.length) return '';
  const picture = soundPictures[selected[0]] || '🐯';
  return homeTileHtml('continue', picture, `继续练 ${esc(selectedSoundLabels(selected))}`, '上次练过', 1);
}
let homePlanTargets = [];
function homePlanSoundIds(targets = homePlanTargets) {
  const ids = new Set();
  for (const target of targets || []) {
    if (typeof target !== 'string' || !target || target.startsWith('tone:')) continue;
    const id = target.startsWith('final:') ? target.slice(6) : target;
    if (id) ids.add(id);
  }
  return ids;
}
function homeSoundPickerHtml() {
  const sounds = state.library.sounds.filter((s) => s.kind === state.homeKind);
  const planSet = homePlanSoundIds(homePlanTargets);
  return `<div class="home-sounds-head">
      <h2>选一个音</h2>
    </div>
    <p class="note">点一个音，可以按组练完这个音，也可以点单个字词跟读。</p>
    <div class="tabs home-sound-tabs" role="tablist" aria-label="拼音分类">
      <button type="button" role="tab" aria-selected="${state.homeKind === 'initial'}" class="tab ${state.homeKind === 'initial' ? 'active' : ''}" data-kind="initial">声母</button>
      <button type="button" role="tab" aria-selected="${state.homeKind === 'final'}" class="tab ${state.homeKind === 'final' ? 'active' : ''}" data-kind="final">韵母</button>
    </div>
    <div class="sound-grid home-sound-grid">
      ${sounds.map((s, i) => {
        const isPlan = planSet.has(s.id);
        return `<button type="button" class="sound tone-${i % 4} ${isPlan ? 'is-plan-target' : ''}" data-sound="${esc(s.id)}" aria-label="练习 ${esc(soundLabel(s))}${isPlan ? '，今日计划' : ''}，${esc(soundCountHtml(s.id))}">
          <span class="sound-plan-slot" aria-hidden="true">${isPlan ? '<span class="sound-plan-badge">今日计划</span>' : ''}</span>
          <span class="sound-picture" aria-hidden="true">${soundPictures[s.id] || '🌼'}</span>
          <span class="sound-label">${esc(s.label)}</span>
          <span class="sound-count" data-mastery="${esc(s.id)}">${soundCountHtml(s.id)}</span>
        </button>`;
      }).join('')}
    </div>`;
}
function shouldPlayPracticeDemo() {
  const plan = state.sessionPlan;
  if (plan?.type === 'card-main' && Number(plan.stage) >= 2) return false;
  return state.autoPlayDemo;
}

async function saveCardMainProgress(wordId) {
  const plan = state.sessionPlan;
  if (plan?.type !== 'card-main' || !wordId) return;
  try {
    await post('/api/card-main/progress', { sound: plan.soundId, wordId });
    plan.doneIds = plan.doneIds || [];
    if (!plan.doneIds.includes(wordId)) plan.doneIds.push(wordId);
  } catch (error) {
    toast(error.message || '主练进度保存失败');
  }
}

async function startCardMain() {
  try {
    const data = await api('/api/daily');
    const main = data.cardMain;
    const current = main?.sounds?.find((item) => item.done < item.total);
    if (!current) return renderHome();
    const pending = (current.wordIds || []).filter((id) => !(current.doneIds || []).includes(id));
    const group = pending.slice(0, 16);
    if (!group.length) return renderHome();
    const metaDone = current.done;
    return startSession([current.sound], [], group, 'word', false, false, {
      type: 'card-main',
      soundId: current.sound,
      sounds: data.plan?.targets || [],
      wordIds: current.wordIds,
      doneIds: [...(current.doneIds || [])],
      groupIndex: Math.floor(metaDone / 16) + 1,
      groupCount: Math.max(1, Math.ceil(current.total / 16)),
      stage: current.stage,
    });
  } catch (error) {
    toast(error.message);
  }
}
function bindHomePractice() {
  const selected = [...state.selected];
  on('#continue', () => {
    if (selected.length) renderSound(selected[0]);
  });
}
function paintHomeSounds() {
  const root = document.querySelector('#home-sounds');
  if (state.view !== 'home' || !root) return;
  root.innerHTML = homeSoundPickerHtml();
  root.querySelectorAll('[data-kind]').forEach((b) => {
    b.onclick = () => {
      if (state.homeKind === b.dataset.kind) return;
      state.homeKind = b.dataset.kind;
      paintHomeSounds();
    };
  });
  root.querySelectorAll('[data-sound]').forEach((b) => {
    b.onclick = () => { unlockAudio(); soundOrigin = 'home'; renderSound(b.dataset.sound); };
  });
}
function syncHomeTilesLayout() {
  const grid = document.querySelector('#home-tiles');
  if (!grid) return;
  const visible = grid.querySelectorAll('.home-tile').length;
  grid.classList.toggle('is-single-tile', visible <= 1);
}
function paintHomePractice(data = {}) {
  if (state.view !== 'home') return;
  const selected = [...state.selected];
  const primary = document.querySelector('#home-primary');
  if (!primary) return;
  if (data.pending) {
    primary.innerHTML = '';
    paintHomeSounds();
    syncHomeTilesLayout();
    return;
  }
  const hasPlan = Boolean(data.plan);
  homePlanTargets = data.plan?.targets || [];
  if (hasPlan) {
    primary.innerHTML = '';
    const review = document.querySelector('#daily-review-slot');
    if (review) review.innerHTML = '';
  } else if (selected.length) {
    primary.innerHTML = homeHeroHtml(selected);
  } else {
    primary.innerHTML = '';
  }
  paintHomeSounds();
  bindHomePractice();
  syncHomeTilesLayout();
}
function renderHome() {
  if (familyState && !familyChild()) {
    setView('no-child', '<section class="center-page"><div class="panel"><div class="mascot">🐰</div><h1>兔兔构音</h1><p class="brand-slogan">练构音，学拼音，说话清晰</p><p class="note">还没有孩子档案，请爸爸妈妈先添加一个孩子。</p><button class="primary wide" id="parent">家长中心</button></div></section>');
    on('#parent', () => openParentGate(() => renderFamily()));
    return;
  }
  soundOrigin = 'home';
  setView('home', `
    <section class="home child-home">
      <header class="home-top">
        <div class="home-mascot-wrap">
          <span class="home-mascot" aria-hidden="true">🐰</span>
          <div>
            <h1>兔兔构音</h1>
            <p class="home-hello-note">今天也来动动小嘴巴吧</p>
          </div>
        </div>
        <button class="quiet home-parent-btn" id="parent">${icon('lock')}家长</button>
      </header>
      ${evaluationHomeHtml()}
      <div id="home-primary"></div>
      <div class="home-tiles" id="home-tiles">
        <div id="daily-quiz-slot"></div>
        <div id="daily-review-slot">${dailyReviewHtml()}</div>
        <button type="button" class="home-tile tone-3" id="open-assist">
          <span class="home-tile-picture" aria-hidden="true">🪞</span>
          <strong>发音辅助</strong>
          <span>妙招和口部练习</span>
        </button>
      </div>
      <section class="home-sounds" id="home-sounds" aria-label="选一个音"></section>
      <div class="home-tiles home-parent-tiles" id="home-parent"></div>
    </section>`);
  on('#parent', openParentGate);
  bindDailyReview();
  paintHomePractice({ pending: true });
  on('#open-assist', () => renderAssist({ tab: 'tricks' }));
  bindEvaluationHome();
  refreshLearningProgress();
}
function renderSoundPicker() {
  soundOrigin = 'sounds';
  const sounds = state.library.sounds.filter((s) => s.kind === state.homeKind);
  setView('sounds', `
    <section class="page sound-picker-page">
      ${pageHeader('选一个音', 'home')}
      <div class="tabs" role="tablist" aria-label="拼音分类">
        <button role="tab" aria-selected="${state.homeKind === 'initial'}" class="tab ${state.homeKind === 'initial' ? 'active' : ''}" data-kind="initial">声母</button>
        <button role="tab" aria-selected="${state.homeKind === 'final'}" class="tab ${state.homeKind === 'final' ? 'active' : ''}" data-kind="final">韵母</button>
      </div>
      <div class="sound-grid">
        ${sounds.map((s, i) => `<button class="sound tone-${i % 4}" data-sound="${s.id}" aria-label="练习 ${esc(soundLabel(s))}">
          <span class="sound-picture" aria-hidden="true">${soundPictures[s.id] || '🌼'}</span>
          <span class="sound-label">${esc(s.label)}</span>
          <span class="sound-count" data-mastery="${esc(s.id)}">${soundCountHtml(s.id)}</span>
        </button>`).join('')}
      </div>
    </section>`);
  bindBack();
  refreshLearningProgress();
  app.querySelectorAll('[data-kind]').forEach((b) => {
    b.onclick = () => { state.homeKind = b.dataset.kind; renderSoundPicker(); };
  });
  app.querySelectorAll('[data-sound]').forEach((b) => {
    b.onclick = () => { unlockAudio(); soundOrigin = 'sounds'; renderSound(b.dataset.sound); };
  });
}

async function startSession(soundIds, exclude = [], wordIds = [], level = state.level, review = false, restart = false, options = {}) {
  if (state.starting || !soundIds.length) return;
  stopAudio();
  unlockAudio();
  preparePracticeAudio();
  state.starting = true;
  const token = state.viewToken;
  try {
    soundIds = [...new Set(soundIds)];
    let plan = { ...options, type: options.type || (review ? 'review' : 'custom'), sounds: soundIds, level };
    let requestIds = wordIds;
    const progressKey = practiceProgressKey(soundIds, level);
    if (!review && !options.type) {
      const continuing = Array.isArray(options.taskWordIds) && options.taskWordIds.length > 0;
      const taskWordIds = continuing
        ? options.taskWordIds
        : buildPracticeTask(soundIds.map((id) => practicePoolForSound(id, level)), practiceSoundQuota()).map((word) => word.id);
      if (taskWordIds.length) {
        const group = slicePracticeGroup(taskWordIds, continuing ? options.groupOffset : 0, practiceGroupSize());
        requestIds = group.words;
        plan = {
          type: 'round', sounds: soundIds, level, taskWordIds,
          groupOffset: group.nextOffset,
          nextWordId: group.done ? null : taskWordIds[group.nextOffset],
          remaining: group.remaining,
        };
      }
    } else if (review && !['daily', 'listening', 'sheet-review'].includes(options.type) && state.limit > 0 && wordIds.length > state.limit) {
      requestIds = wordIds.slice(0, state.limit);
      plan.remaining = wordIds.slice(state.limit);
      const selected = new Set(requestIds.map((id) => items.get(id)?.sound).filter(Boolean));
      if (selected.size) soundIds = [...selected];
    }
    const session = await post('/api/sessions', {
      sounds: soundIds, level, limit: Number.isInteger(options.limit) ? options.limit : (requestIds.length || practiceGroupSize()), exclude, wordIds: requestIds,
    });
    if (token !== state.viewToken) return;
    if (!review) state.selected = new Set(soundIds);
    savePrefs();
    state.session = session;
    state.sessionLevel = level;
    state.sessionPlan = plan;
    state.index = 0;
    state.trackProgress = !review && !options.type && (state.limit === 0 || plan.type === 'round');
    state.progressKey = progressKey;
    if (state.trackProgress && !wordIds.length && !restart && plan.type !== 'round') {
      state.index = savedPracticeIndex(state.progressKey, session.words);
    }
    state.attemptsByIndex = {};
    state.marksByIndex = {};
    state.observationsByIndex = {};
    state.markIds = {};
    state.previouslyDifficult = new Set();
    state.earlyDone = false;
    preloadRewards();
    state.taughtSounds = new Set();
    state.heardCards = new Set();
    state.reviewIndexes = new Set(review ? session.words.map((_, i) => i) : []);
    setView('practice', '');
    renderCard();
    if (typeof prefetchCoach === 'function') prefetchCoach(currentWord());
    if (shouldPlayPracticeDemo()) playDemo(currentWord().id);
    else {
      prepareCurrentDemo();
      scheduleAutoRecord(false);
    }
  } catch (error) {
    toast(error.message);
  } finally {
    state.starting = false;
  }
}

function currentWord() { return state.session?.words[state.index]; }
function currentAttempt() { return state.attemptsByIndex[state.index] || null; }
function coachPanelShowing() {
  return typeof coachPanel !== 'undefined' && Boolean(coachPanel) && state.view === 'practice'
    && !state.recording && !state.requestingMic;
}
function setStageStatus(message) {
  const el = $('#stage-status');
  if (el) el.textContent = coachPanelShowing() ? '' : message;
}

let renderedCardToken = -1;
function renderCard(message) {
  const word = currentWord();
  if (!word || state.view !== 'practice') return;
  const attempt = currentAttempt();
  savePracticeProgress();
  const total = state.session.words.length;
  const busy = state.uploading || state.requestingMic;
  const locked = busy || (state.recording && !state.autoRecording);
  const last = state.index + 1 >= total;
  const sound = getSound(word.sound);
  const disabled = locked ? 'disabled' : '';
  let status = '听一听，再跟着说。';
  if (state.requestingMic) status = '正在打开麦克风…';
  else if (state.recording) status = state.autoStopRecord && practiceAudioContext ? '请说吧，说完会自动结束。' : '正在听你说，说完点一下。';
  else if (state.uploading) status = '正在保存你的声音…';
  else if (attempt) status = '';
  else if (state.playingRole === 'demo') status = '仔细听。';

  const isSyllable = word.level === 'syllable';
  const mainText = isSyllable ? word.speak : word.text;
  const lengthClass = [...mainText].length > 4 ? 'long' : '';
  const guide = state.library.guides?.[word.sound];
  const scroll = window.scrollY;

  app.innerHTML = `
    <section class="stage drill ${attempt ? 'has-attempt' : ''}">
      <header class="topbar">
        <button class="round-btn" id="back" aria-label="${isSoundSheetPlan() ? '返回练习清单' : state.sessionPlan?.type === 'card-main' ? '返回首页' : '返回词语列表'}" ${state.uploading ? 'disabled' : ''}>${icon('back')}</button>
        <div class="drill-progress" role="progressbar" aria-label="练习进度" aria-valuemin="1" aria-valuemax="${total}" aria-valuenow="${state.index + 1}">
          <span style="width:${Math.round((state.index + 1) / total * 100)}%"></span>
        </div>
        <span class="drill-count">${state.index + 1} / ${total}</span>
        ${(state.sessionPlan?.type === 'card-main' || state.sessionPlan?.type === 'sheet') && state.sessionPlan?.groupCount ? `<span class="drill-count">第 ${state.sessionPlan.groupIndex} 组 · 共 ${state.sessionPlan.groupCount} 组</span>` : ''}
        ${sessionFlowerCount() ? `<span class="flower-count" aria-label="获得 ${sessionFlowerCount()} 朵小红花">${redFlowerSvg()}${sessionFlowerCount()}</span>` : ''}
        <button class="quiet" id="practice-parent" ${disabled}>${icon('lock')}家长</button>
      </header>
      <div class="drill-layout">
        <div class="drill-board tone-${state.index % 4}">
          <div class="flashcard drill-card tone-${state.index % 4} ${state.recording ? 'is-recording' : ''}" id="flashcard" data-playing="demo">
            <span class="card-target">${esc(sound.label)}</span>
            ${state.recording || state.requestingMic
              ? `<span class="recording-cue" role="status"><span class="recording-bunny" aria-hidden="true">🐰</span><strong>${state.recording ? '小兔子在听，轮到你说啦！' : '小兔子准备听你说…'}</strong></span>`
              : `<span class="card-picture" aria-hidden="true">${esc(pictureFor(word))}</span>`}
            <span class="card-words">
              ${word.text === 'K' ? '<span class="hospital-card-label">读作声母 k</span>' : ''}
              ${lessonCardHtml(word)}
              ${state.showPinyin || word.lesson ? toneHtml(word) : ''}
              ${state.showPinyin || word.lesson ? `<span class="pinyin ${word.level === 'sentence' ? 'sentence-pinyin' : ''}">${highlightPinyin(word)}</span>` : ''}
              <span class="word ${lengthClass}">${highlightWord(word, mainText)}</span>
            </span>
          </div>
          <div class="drill-feedback">
            ${attempt && !state.recording ? `<div id="assessment" aria-live="polite">${assessmentHtml(attempt)}</div>` : ''}
            ${typeof coachPanelHtml === 'function' ? coachPanelHtml() : ''}
            <p class="stage-status" id="stage-status" role="status">${esc(coachPanelShowing() ? '' : (message || status))}</p>
            ${state.recording ? '<div class="voice-meter" aria-hidden="true"><span id="voice-level"></span></div>' : ''}
            <div id="auto-next" class="auto-next" role="status" hidden></div>
            <div class="drill-help">
              ${guide ? `<button class="practice-guide" id="open-guide" ${disabled}>
                <span class="guide-letter">${esc(sound.label)}</span>
                ${coachPanelShowing() && coachPanel.showGuide ? '' : `<span>${esc(guide.tip)}</span>`}
                <span class="guide-more">看示范</span>
              </button>` : ''}
              <button class="secondary drill-detail" id="play-detail" ${disabled}>${icon('repeat')}${(word.partAudioId && state.teachParts || blendParts(word).length) && state.library.demoSources?.[word.id] !== 'parent' ? '分步听' : '再听两遍'}</button>
            </div>
          </div>
        </div>
        <div class="drill-controls" aria-label="跟读操作">
          <button class="drill-action" id="play-demo" data-playing="demo" ${disabled}>
            <span class="drill-icon">${icon('speaker')}</span><span>听一听</span>
          </button>
          <button class="drill-action drill-record ${state.recording ? 'recording' : ''}" id="record" ${busy ? 'disabled' : ''}>
            <span class="drill-icon">${icon(state.recording ? 'stop' : 'mic')}</span>
            <span>${state.recording ? '说完了' : busy ? '请稍等' : attempt ? '再说一次' : '我说一说'}</span>
          </button>
          <button class="drill-action" id="play-child" data-playing="child" ${locked || !attempt?.audioUrl ? 'disabled' : ''}>
            <span class="drill-icon">${icon('play')}</span><span>听我的</span>
          </button>
        </div>
      </div>
      <footer class="drill-footer">
        <div class="drill-nav">
          <button class="secondary drill-prev" id="previous-card" aria-label="上一个" ${locked || state.index === 0 ? 'disabled' : ''}>${icon('back')}上一个</button>
          <button class="primary" id="next-card" ${disabled}>${last ? '完成啦' : '下一个'}${icon('next')}</button>
        </div>
      </footer>
    </section>`;

  on('#play-demo', () => { discardAutoRecording(); playDemo(word.id); });
  on('#play-detail', () => { discardAutoRecording(); playDemo(word.id, { detailed: true }); });
  on('#open-guide', () => { discardAutoRecording(); openGuide(word.sound); });
  on('#retry-assess', () => assessAttempt(attempt));
  on('#record', toggleRecord);
  on('#play-child', () => {
    if (attempt?.audioUrl) {
      discardAutoRecording();
      playAudioUrl(attempt.audioUrl, 'child').catch(() => setStageStatus('回放失败，请再试一次。'));
    }
  });
  on('#previous-card', () => { if (state.index > 0) { discardAutoRecording(); goToCard(state.index - 1); } });
  on('#next-card', () => { discardAutoRecording(); nextCard(); });
  on('#back', leavePractice);
  on('#practice-parent', () => { discardAutoRecording(); if (typeof stopCoach === 'function') stopCoach(); openPracticeParent(); });
  if (typeof bindCoachPanel === 'function') bindCoachPanel();
  updateAutoAdvanceUI();
  updatePlaying();
  if (scroll && renderedCardToken === state.viewToken) window.scrollTo(0, scroll);
  renderedCardToken = state.viewToken;
}

function targetIndex(word) {
  if (word.level === 'syllable') return 0;
  return Number.isInteger(word.targetIndex) ? word.targetIndex : [...word.text].indexOf(word.mark);
}
function highlightWord(word, text) {
  const index = targetIndex(word);
  return [...text].map((c, i) => i === index ? `<em>${esc(c)}</em>` : esc(c)).join('');
}
function highlightPinyin(word) {
  if (word.level === 'syllable') return `<em>${esc(word.pinyin)}</em>`;
  const index = targetIndex(word);
  return String(word.pinyin || '').split(' ').map((p, i) => i === index ? `<em>${esc(p)}</em>` : esc(p)).join(' ');
}

function goToCard(index, autoPlay = shouldPlayPracticeDemo(), autoRecord = true) {
  if (state.recording || state.uploading || state.requestingMic || savingMark) return;
  if (!state.session?.words[index]) return;
  stopAudio();
  clearRewardVisual();
  releaseMicStream();
  if (typeof stopCoach === 'function') stopCoach();
  state.viewToken += 1;
  state.index = index;
  renderCard();
  if (autoPlay) playDemo(currentWord().id);
  else {
    prepareCurrentDemo();
    if (autoRecord) scheduleAutoRecord(false);
  }
}
function nextCard() {
  if (state.recording || state.uploading || state.requestingMic || savingMark) return;
  const attempt = currentAttempt();
  const mark = state.marksByIndex[state.index];
  let feedback = null;
  if (attempt && !attempt.rewarded && mark !== 'skip') {
    feedback = attemptRewardKind(attempt, mark);
    attempt.rewarded = true;
  }
  advancePractice(feedback);
}

async function toggleRecord(event) {
  if (state.uploading || state.requestingMic || savingMark) return;
  if (typeof stopCoach === 'function') stopCoach();
  if (state.recording) {
    finishRecording();
    return;
  }
  const automatic = event === true;
  preparePracticeAudio();
  if (currentWord()) rememberPracticeDemo(currentWord(), false);
  const cardIndex = state.index;
  const word = currentWord();
  const sessionId = state.session.id;
  const token = state.viewToken;
  await captureRecording(async (blob) => {
    state.uploading = true;
    renderCard();
    try {
      const qs = new URLSearchParams({ sessionId, wordId: word.id });
      const saved = await api(`/api/attempts?${qs}`, {
        method: 'POST', headers: { 'Content-Type': blob.type }, body: blob,
      });
      if (token !== state.viewToken) return;
      state.attemptsByIndex[cardIndex] = saved;
      saved.blob = blob;
      delete state.marksByIndex[cardIndex];
      await saveCardMainProgress(word.id);
      const pendingObservation = state.observationsByIndex?.[cardIndex];
      if (pendingObservation) {
        try {
          const observed = await post(`/api/attempts/${saved.id}/observation`, { observation: pendingObservation });
          if (token !== state.viewToken) return;
          saved.observation = observed.observation;
        } catch { /* 本地观察仍留给组末总结，评分返回后会再按已保存观察显示。 */ }
      }
      state.uploading = false;
      renderCard();
      if (state.autoAssess) assessAttempt(saved);
      else {
        saved.rewarded = true;
        renderCard();
        showReward('try');
      }
    } catch (error) {
      familyReportEvent('upload_error');
      if (token !== state.viewToken) return;
      state.uploading = false;
      renderCard(error.message || '录音保存失败，请再试一次。');
    }
  }, (error) => {
    if (token === state.viewToken) renderCard(error.message);
  }, automatic);
}

function modal(title, content) {
  cancelAutoAdvance();
  cancelAutoRecord();
  document.querySelectorAll('dialog').forEach((d) => d.remove());
  const dialog = document.createElement('dialog');
  dialog.innerHTML = `<div class="dialog-head"><h2>${esc(title)}</h2><button class="round-btn" data-close aria-label="关闭">×</button></div>${content}`;
  document.body.appendChild(dialog);
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.showModal();
  return dialog;
}

function openParentGate(callback) {
  const a = 6 + Math.floor(Math.random() * 4);
  const b = 6 + Math.floor(Math.random() * 4);
  const dialog = modal('家长入口', `
    <form id="gate-form">
      <label class="gate-label" for="gate-answer">请回答 ${a} × ${b} = ?</label>
      <input class="text-input" id="gate-answer" type="text" inputmode="numeric" autocomplete="off">
      <p class="note" id="gate-note"></p>
      <button class="primary wide" type="submit">进入家长中心</button>
    </form>`);
  dialog.querySelector('#gate-form').onsubmit = (e) => {
    e.preventDefault();
    if (Number(dialog.querySelector('#gate-answer').value) === a * b) {
      dialog.close();
      if (typeof callback === 'function') callback();
      else renderParent();
    } else {
      dialog.querySelector('#gate-note').textContent = '答案不对，请再试一次。';
    }
  };
}

function openPracticeParent() {
  if (state.recording || state.uploading || state.requestingMic) return;
  stopAudio();
  if (typeof stopCoach === 'function') stopCoach();
  cancelAutoAdvance();
  const observation = state.observationsByIndex?.[state.index] || currentAttempt()?.observation || '';
  const attempt = currentAttempt();
  const word = currentWord();
  const sound = word ? getSound(word.sound) : null;
  const parentNote = attempt?.assessment ? practiceParentMessage(attempt.assessment, word, sound) : '可以回听示范和孩子的录音。';
  const dialog = modal('家长记录', `
    <p class="note">${esc(parentNote)}</p>
    <p class="note">这里只记录能不能听懂，不判断具体发音。</p>
    <div class="parent-menu single">
      <button class="secondary" data-observation="understood">${observation === 'understood' ? '✓ ' : ''}我能听懂</button>
      <button class="secondary" data-observation="unclear">${observation === 'unclear' ? '✓ ' : ''}我听不太清楚</button>
      <button class="secondary" data-observation="unsure">${observation === 'unsure' ? '✓ ' : ''}我也拿不准</button>
      <button class="secondary" data-observation="interference">${observation === 'interference' ? '✓ ' : ''}录音有干扰</button>
      <button class="secondary" data-observation="">先不记录</button>
      <button class="secondary" data-mark="skip">今天先不练</button>
    </div>
    <div class="row parent-listen">
      <button class="secondary" id="parent-demo">听示范</button>
      <button class="secondary" id="parent-current" ${attempt?.audioUrl ? '' : 'disabled'}>听本次</button>
      <button class="secondary" id="parent-previous" hidden>听上次</button>
      <button class="text-btn" id="parent-stop-audio">停止</button>
    </div>
    <div class="dialog-footer">
      <button class="secondary" id="prev-card" ${state.index === 0 ? 'disabled' : ''}>上一张</button>
      <button class="secondary" id="parent-next">${state.index + 1 >= state.session.words.length ? '完成' : '下一张'}</button>
    </div>
    <p class="note" id="mark-note"></p>`);
  dialog.querySelectorAll('[data-observation]').forEach((b) => {
    b.onclick = () => saveObservation(b.dataset.observation || null, dialog);
  });
  dialog.querySelector('[data-mark="skip"]').onclick = () => saveMark('skip', dialog);
  dialog.querySelector('#parent-demo').onclick = () => { if (word) playDemo(word.id); };
  dialog.querySelector('#parent-current').onclick = () => {
    if (attempt?.audioUrl) playAudioUrl(attempt.audioUrl, 'child').catch(() => {});
  };
  dialog.querySelector('#parent-stop-audio').onclick = () => stopAudio();
  dialog.querySelector('#prev-card').onclick = () => {
    dialog.close();
    if (state.index > 0) goToCard(state.index - 1);
  };
  dialog.querySelector('#parent-next').onclick = () => { dialog.close(); nextCard(); };
  findPreviousRecording(word, attempt).then((previous) => {
    const button = dialog.querySelector('#parent-previous');
    if (!button || !previous?.audioUrl) return;
    button.hidden = false;
    button.onclick = () => playAudioUrl(previous.audioUrl, 'child').catch(() => {});
  }).catch(() => {});
}

async function findPreviousRecording(word, attempt) {
  if (!word) return null;
  const history = await api('/api/history');
  const currentId = attempt?.id;
  const same = (history.items || []).filter((item) => item.word_id === word.id && item.audioUrl && item.id !== currentId
    && item.word?.sound === word.sound
    && (item.word?.targetIndex ?? item.word?.mark) === (word.targetIndex ?? word.mark)
    && (item.word?.level || 'word') === (word.level || 'word'));
  const currentDay = attempt?.createdAt ? String(attempt.createdAt).slice(0, 10) : '';
  return same.find((item) => String(item.created_at || '').slice(0, 10) !== currentDay) || same[0] || null;
}

async function saveObservation(observation, dialog) {
  if (savingMark || state.recording || state.uploading || state.requestingMic) return;
  cancelAutoAdvance();
  const attempt = currentAttempt();
  const index = state.index;
  if (!attempt?.id) {
    state.observationsByIndex ||= {};
    if (observation) state.observationsByIndex[index] = observation;
    else delete state.observationsByIndex[index];
    if (dialog) dialog.close();
    return;
  }
  savingMark = true;
  try {
    const saved = await post(`/api/attempts/${attempt.id}/observation`, { observation });
    state.observationsByIndex ||= {};
    if (saved.observation) state.observationsByIndex[index] = saved.observation;
    else delete state.observationsByIndex[index];
    attempt.observation = saved.observation;
    if (attempt.assessment && saved.decision) attempt.assessment = { ...attempt.assessment, decision: saved.decision };
    if (dialog) dialog.close();
    renderCard();
  } catch (error) {
    const note = dialog?.querySelector('#mark-note');
    if (note) note.textContent = error.message;
    else toast(error.message || '保存失败，请再试一次。');
  } finally {
    savingMark = false;
  }
}

let savingMark = false;
async function saveMark(mark, dialog) {
  if (savingMark || state.recording || state.uploading || state.requestingMic) return;
  cancelAutoAdvance();
  cancelAutoRecord();
  savingMark = true;
  const token = state.viewToken;
  const attempt = currentAttempt();
  const word = currentWord();
  const index = state.index;
  const session = state.session;
  try {
    const existingId = attempt?.id || state.markIds[index];
    if (existingId) {
      await post(`/api/attempts/${existingId}/mark`, { mark });
    } else {
      const saved = await post('/api/attempts/direct-mark', { sessionId: session.id, wordId: word.id, mark });
      if (state.session === session) state.markIds[index] = saved.id;
    }
    if (token !== state.viewToken) return;
    await saveCardMainProgress(word.id);
    if (token !== state.viewToken) return;
    state.marksByIndex[index] = mark;
    if (mark === 'unstable') {
      state.previouslyDifficult ||= new Set();
      state.previouslyDifficult.add(index);
    }
    if (dialog) {
      dialog.removeAttribute('open');
      dialog.close();
    }
    savingMark = false;
    const feedback = mark !== 'skip' && !attempt?.rewarded ? (mark === 'stable' ? 'good' : 'try') : null;
    if (attempt) attempt.rewarded = true;
    advancePractice(feedback);
  } catch (error) {
    const note = dialog?.querySelector('#mark-note');
    if (note) note.textContent = error.message;
    else toast(error.message || '保存失败，请再试一次。');
  } finally {
    savingMark = false;
  }
}

function renderDone(refresh = false, finalFeedback = null) {
  if (refresh !== true && typeof finishCoachDrillIfNeeded === 'function' && finishCoachDrillIfNeeded()) return;
  const updating = refresh === true && state.view === 'done';
  if (state.sessionPlan?.type === 'sheet-word') {
    const early = Boolean(state.earlyDone);
    if (!updating) saveSessionStatus(state.session, early ? 'early' : 'completed');
    renderSound(state.sessionPlan.soundId);
    return;
  }
  const early = Boolean(state.earlyDone);
  if (!updating) saveSessionStatus(state.session, early ? 'early' : 'completed');
  if (state.trackProgress && !early) {
    const nextId = state.sessionPlan?.type === 'round' ? state.sessionPlan.nextWordId : null;
    writePracticeProgress(state.progressKey, nextId ? { wordId: nextId } : null);
  }
  if (!early && !updating && state.sessionPlan?.type === 'lesson'
      && state.session.words.some((_, i) => cardWasPracticed(i))) {
    rememberLesson(state.sessionPlan.soundId, state.sessionPlan.stage);
  }
  if (!early && !updating && state.sessionPlan?.type === 'sheet') saveSoundSheetProgress(true);
  const roundChoice = roundDoneHtml(early);
  const count = state.session.words.filter((_, i) => cardWasPracticed(i)).length;
  const previous = state.session.words.map((w) => w.id);
  const review = state.session.words.filter((_, i) => cardNeedsReview(i));
  const good = state.session.words.filter((_, i) => cardIsGood(i)).length;
  const flowers = sessionFlowerCount();
  const html = `
    <section class="center-page summary-page">
      <div class="done-card summary-card">
        <div class="summary-hero">
          <div class="celebration" aria-hidden="true">${redFlowerSvg()}</div>
          <div>
            <h1>${count ? '今天真棒！' : '休息一下吧'}</h1>
            <p>${count ? `你练习了 ${count} 个词，每一朵小红花都是给你的鼓励。` : '这一组还没有练习记录。'}</p>
          </div>
        </div>
        <div class="summary-stats">
          <div><strong>${flowers}</strong><span>小红花</span></div>
          <div><strong>${good}</strong><span>读得清楚</span></div>
          <div><strong>${review.length}</strong><span>需要再练</span></div>
        </div>
        ${roundChoice}
        ${doneHistoryHtml()}
        ${review.length ? `<div class="summary-primary-action"><button class="${roundChoice ? 'secondary' : 'primary'}" id="review-again">${icon('repeat')}只练这 ${review.length} 个词</button></div>` : ''}
        ${practiceSummaryHtml()}
        <div class="done-actions">
          ${early ? `<button class="${review.length ? 'secondary' : 'primary'}" id="continue-practice">${icon('play')}继续这次练习</button>` : ''}
          ${roundChoice || state.sessionPlan?.type === 'card-main' || isSoundSheetPlan() ? '' : `<button class="${review.length || early ? 'secondary' : 'primary'}" id="again">${icon('play')}再玩一组</button>`}
          ${practiceReturnSound() ? `<button class="secondary" id="done-words">${isSoundSheetPlan() ? '返回练习清单' : '看看其他词语'}</button>` : ''}
          <button class="secondary" id="done">${icon('home')}回到首页</button>
        </div>
      </div>
    </section>`;
  if (updating) {
    const scroll = window.scrollY;
    const opened = new Set([...app.querySelectorAll('[data-summary-details][open]')].map((el) => el.dataset.summaryDetails));
    app.innerHTML = html;
    app.querySelectorAll('[data-summary-details]').forEach((el) => {
      if (opened.has(el.dataset.summaryDetails)) el.open = true;
    });
    window.scrollTo(0, scroll);
  } else {
    setView('done', html);
  }
  bindPracticeSummary();
  bindRoundDone();
  on('#done-history', () => {
    const id = state.session.id;
    openParentGate(async () => {
      await sessionStatusQueue.catch(() => {});
      try { await renderHistoryDetail(id, { fromDone: true }); }
      catch (error) { toast(error.message); }
    });
  });
  on('#review-again', () => {
    const plan = state.sessionPlan;
    if (isSoundSheetPlan(plan)) return startSoundSheetReview(plan.soundId, review.map((w) => w.id));
    startSession([...new Set(review.map((w) => w.sound))], [], review.map((w) => w.id), state.sessionLevel || state.level, true);
  });
  on('#continue-practice', continueEarlyPractice);
  on('#again', () => {
    const plan = state.sessionPlan;
    if (plan?.type === 'lesson') startLesson(plan.soundId, plan.stage);
    else if (plan?.type === 'round') startSession(plan.sounds, [], [], plan.level);
    else if (plan?.type === 'daily') startDailyReview();
    else if (plan && ['review', 'listening', 'custom'].includes(plan.type) && previous.length) {
      startSession(plan.sounds, [], previous, plan.level, plan.type !== 'custom', false, plan);
    } else startSession([...state.selected], previous, [], state.sessionLevel || state.level, false, true);
  });
  on('#done-words', () => {
    const plan = state.sessionPlan;
    renderSound(practiceReturnSound());
  });
  on('#done', renderHome);
  if (!updating && count) {
    if (finalFeedback) {
      const token = state.viewToken;
      const complete = () => {
        const audio = audioToken;
        setTimeout(() => {
          if (token === state.viewToken && audio === audioToken && state.view === 'done'
              && !document.hidden && !document.querySelector('dialog[open]')) showReward('done');
        }, 150);
      };
      const duration = showReward(finalFeedback, true, '', complete);
      if (!duration) {
        if (document.querySelector('#reward-effect')) {
          const audio = audioToken;
          setTimeout(() => { if (audio === audioToken) complete(); }, 1100);
        } else showReward('done');
      }
    } else showReward('done');
  }
}

function practiceReturnSound() {
  const plan = state.sessionPlan;
  if (plan?.type === 'daily' || plan?.type === 'card-main') return null;
  if (plan?.soundId) return plan.soundId;
  if (plan?.sounds?.length === 1) return plan.sounds[0];
  if (plan?.sounds?.length > 1) return null;
  return state.selected.size === 1 ? [...state.selected][0] : null;
}

function pageHeader(title, back = 'parent') {
  return `<header class="page-header"><button class="round-btn" id="page-back" data-back="${back}" aria-label="返回">${icon('back')}</button><h1>${esc(title)}</h1></header>`;
}
function bindBack() {
  on('#page-back', (e) => {
    const back = e.currentTarget.dataset.back;
    if (back === 'home') renderHome();
    else if (back === 'sounds') renderSoundPicker();
    else renderParent();
  });
}

function renderParent() {
  setView('parent', `
    <section class="page">
      ${pageHeader('家长中心', 'home')}
      ${familyParentHtml()}
      ${familyChild() || !familyState ? evaluationParentHtml() : ''}
      <button class="h-parent-entry" id="history-entry">
        <span><strong>历史练习记录与进步</strong><span>查看每次练习的分数、效果和发音问题</span></span>
        ${icon('next')}
      </button>
      <div class="panel settings-list">
        <h2>使用设置</h2>
        <label class="setting"><span>显示拼音</span><input type="checkbox" id="pinyin" ${state.showPinyin ? 'checked' : ''}></label>
        <label class="setting"><span>自动播放示范音</span><input type="checkbox" id="auto-demo" ${state.autoPlayDemo ? 'checked' : ''}></label>
        <label class="setting"><span>示范音速度</span>
          <select id="demo-speed"><option value="slower">更慢</option><option value="slow">慢</option><option value="standard">标准</option><option value="fast">快</option></select>
        </label>
        <label class="setting"><span>示范方式</span>
          <select id="demo-mode"><option value="adaptive">智能示范</option><option value="detailed">每个词都详细示范</option></select>
        </label>
        <label class="setting"><span>示范时单独读重点字</span><input type="checkbox" id="teach-parts" ${state.teachParts ? 'checked' : ''}></label>
        <label class="setting"><span>轮到孩子说时自动开启麦克风</span><input type="checkbox" id="auto-record" ${state.autoRecord !== false ? 'checked' : ''}></label>
        <label class="setting"><span>说完后自动结束录音</span><input type="checkbox" id="auto-stop" ${state.autoStopRecord ? 'checked' : ''}></label>
        <label class="setting"><span>读得清楚后自动进入下一个</span><input type="checkbox" id="auto-next-setting" ${state.autoNext ? 'checked' : ''}></label>
        <label class="setting"><span>播放鼓励语音</span><input type="checkbox" id="reward-sound" ${state.rewardSound !== false ? 'checked' : ''}></label>
        <label class="setting"><span>录音后自动评分</span><input type="checkbox" id="auto-assess" ${state.autoAssess ? 'checked' : ''}></label>
        <label class="setting"><span>读不清楚时，兔兔带着再练</span><input type="checkbox" id="coach-setting" ${state.coach !== false ? 'checked' : ''}></label>
        <p class="note">示范音速度默认为「慢」，适合刚开始跟读；熟练后可以选「标准」或「快」。智能示范会在每个音的第一个词，以及需要纠正的词上详细示范；其他词只播放一遍。详细示范会先读整个词，再读重点字，最后再读整个词。自动进入下一个需要开启自动评分。</p>
      </div>
      <div class="parent-menu">
        <button class="secondary" id="demos">示范音管理</button>
        <button class="secondary" id="history">练习记录</button>
        <button class="secondary" id="summary">练习摘要</button>
        <button class="secondary" id="family-settings">孩子、账号与隐私</button>
        ${!familyState || familyState.family.isAdmin ? '<button class="secondary" id="settings">家庭口令</button>' : ''}
        <button class="secondary" id="assessment-settings">发音评分设置</button>
      </div>
    </section>`);
  bindBack();
  bindFamilyParent();
  if (familyChild() || !familyState) bindEvaluationParent();
  on('#family-settings', () => renderFamily());
  $('#demo-speed').value = state.demoSpeed;
  $('#demo-mode').value = state.demoMode;
  on('#demo-mode', (e) => { state.demoMode = e.target.value; savePrefs(); }, 'change');
  on('#auto-record', (e) => {
    state.autoRecord = e.target.checked;
    if (state.autoRecord) {
      autoRecordBlocked = false;
      preparePracticeAudio();
    } else cancelAutoRecord();
    savePrefs();
  }, 'change');
  on('#auto-stop', (e) => { state.autoStopRecord = e.target.checked; savePrefs(); }, 'change');
  on('#auto-next-setting', (e) => { state.autoNext = e.target.checked; savePrefs(); }, 'change');
  on('#demo-speed', (e) => { state.demoSpeed = e.target.value; savePrefs(); }, 'change');
  on('#teach-parts', (e) => { state.teachParts = e.target.checked; savePrefs(); }, 'change');
  on('#reward-sound', (e) => { state.rewardSound = e.target.checked; savePrefs(); }, 'change');
  on('#auto-assess', (e) => { state.autoAssess = e.target.checked; savePrefs(); }, 'change');
  on('#coach-setting', (e) => { state.coach = e.target.checked; savePrefs(); }, 'change');
  on('#assessment-settings', () => renderAssessmentSettings().catch((e) => toast(e.message)));
  on('#pinyin', (e) => { state.showPinyin = e.target.checked; savePrefs(); }, 'change');
  on('#auto-demo', (e) => { state.autoPlayDemo = e.target.checked; savePrefs(); }, 'change');
  on('#demos', () => {
    state.demoTab = state.level;
    state.demoSound = state.demoSound || 'b';
    renderDemos();
  });
  on('#history', () => renderHistory().catch((e) => toast(e.message)));
  on('#history-entry', () => renderHistory().catch((e) => toast(e.message)));
  on('#summary', () => renderSummary().catch((e) => toast(e.message)));
  on('#settings', () => renderSettings().catch((e) => toast(e.message)));
}

function demoList() {
  if (state.demoTab === 'syllable') {
    return (state.library.syllablePractice[state.demoSound] || []).map((id) => items.get(id)).filter(Boolean);
  }
  if (curatedSheet(state.demoSound)) return soundSheetList(state.demoSound);
  return state.library.words.filter((w) => w.sound === state.demoSound);
}

function renderDemos() {
  const all = demoList();
  const missing = all.filter((w) => !state.library.demoUrls[w.id]);
  const list = state.demoOnlyMissing ? missing : all;
  setView('demos', `
    <section class="page">
      ${pageHeader('示范音管理')}
      <div class="panel">
        <div class="filters">
          <label>练习音<select id="demo-sound">${state.library.sounds.map((s) =>
            `<option value="${s.id}" ${s.id === state.demoSound ? 'selected' : ''}>${esc(soundLabel(s))}</option>`).join('')}</select></label>
          <label>练习内容<select id="demo-level">
            <option value="word" ${state.demoTab === 'word' ? 'selected' : ''}>词语</option>
            <option value="syllable" ${state.demoTab === 'syllable' ? 'selected' : ''}>单字和音节</option>
          </select></label>
        </div>
        <p class="note">示范音会在练习时自动生成。家长也可以自己录制。</p>
        <div class="row between">
          <label class="check"><input type="checkbox" id="only-missing" ${state.demoOnlyMissing ? 'checked' : ''}>只看未生成</label>
          <button class="primary small" id="generate-missing" ${missing.length ? '' : 'disabled'}>生成当前音的示范（${missing.length}）</button>
        </div>
        <p class="note" id="demo-page-note"></p>
        <div id="demo-list">
        ${list.length ? list.map((w) => `
          <div class="list-item">
            <div><strong>${esc(w.level === 'syllable' ? w.speak : w.text)}</strong>
              <span class="note">${esc(w.pinyin)} · ${state.library.demoUrls[w.id] ? '已有示范' : '未生成'}</span></div>
            <div class="row">
              <button class="secondary small" data-play="${w.id}" ${state.library.demoUrls[w.id] ? '' : 'disabled'}>试听</button>
              <button class="secondary small" data-generate="${w.id}">${state.library.demoUrls[w.id] ? '重新合成' : '合成'}</button>
              <button class="secondary small" data-record-demo="${w.id}">家长自录</button>
            </div>
          </div>`).join('') : '<p class="note">这里没有需要生成的示范音。</p>'}
        </div>
      </div>
    </section>`);
  bindBack();
  on('#demo-sound', (e) => { state.demoSound = e.target.value; renderDemos(); }, 'change');
  on('#demo-level', (e) => { state.demoTab = e.target.value; renderDemos(); }, 'change');
  on('#only-missing', (e) => { state.demoOnlyMissing = e.target.checked; renderDemos(); }, 'change');
  on('#generate-missing', () => generateDemos(missing.map((w) => w.id)));
  app.querySelectorAll('[data-play]').forEach((b) => { b.onclick = () => playDemo(b.dataset.play); });
  app.querySelectorAll('[data-generate]').forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.generate;
      if (state.library.demoUrls[id] && !window.confirm('重新合成会替换当前示范音，确定继续吗？')) return;
      generateDemos([id], true);
    };
  });
  app.querySelectorAll('[data-record-demo]').forEach((b) => { b.onclick = () => recordDemo(b.dataset.recordDemo); });
}

async function generateDemos(ids, force = false) {
  const token = state.viewToken;
  const note = $('#demo-page-note');
  const controls = [...app.querySelectorAll('button, select, input')];
  controls.forEach((el) => { if (el.id !== 'page-back') el.disabled = true; });
  let failure = '';
  for (let i = 0; i < ids.length; i += 1) {
    if (token !== state.viewToken) return;
    if (note) note.textContent = `正在生成 ${i + 1} / ${ids.length}…`;
    try {
      await ensureDemo(ids[i], force);
    } catch (error) {
      failure = error.message;
      break;
    }
  }
  if (token !== state.viewToken) return;
  renderDemos();
  if (failure) $('#demo-page-note').textContent = failure;
}

function recordDemo(id) {
  const word = items.get(id);
  if (!word) return;
  const token = setView('record-demo', `
    <section class="page">
      ${pageHeader('家长录示范')}
      <div class="panel record-demo">
        <p class="pinyin">${esc(word.pinyin)}</p>
        <h2 class="word">${esc(word.level === 'syllable' ? word.speak : word.text)}</h2>
        <p class="note" id="demo-note">点一次开始，清晰慢读一遍，再点一次停止。播放时会读两遍。</p>
        <div class="row center">
          <button class="primary" id="record">${icon('mic')}开始录音</button>
          <button class="secondary" id="preview" ${state.library.demoUrls[id] ? '' : 'disabled'}>${icon('speaker')}试听</button>
        </div>
      </div>
    </section>`);
  on('#page-back', () => { if (!state.uploading) renderDemos(); });
  on('#preview', () => playDemo(id));
  on('#record', async () => {
    if (state.uploading || state.requestingMic) return;
    if (state.recording) { finishRecording(); return; }
    const button = $('#record');
    const note = $('#demo-note');
    const reset = (message) => {
      if (token !== state.viewToken) return;
      state.uploading = false;
      button.disabled = false;
      button.innerHTML = `${icon('mic')}开始录音`;
      button.classList.remove('recording');
      $('#preview').disabled = !state.library.demoUrls[id];
      note.textContent = message;
    };
    $('#preview').disabled = true;
    await captureRecording(async (blob) => {
      state.uploading = true;
      button.disabled = true;
      note.textContent = '正在保存示范音…';
      try {
        const saved = await api(`/api/demos/${id}`, {
          method: 'POST', headers: { 'Content-Type': blob.type }, body: blob,
        });
        rememberDemo(id, saved);
        reset('示范音已保存，可以试听。');
      } catch (error) { reset(error.message); }
    }, (error) => reset(error.message));
    if (token === state.viewToken && state.recording) {
      button.innerHTML = `${icon('stop')}停止录音`;
      button.classList.add('recording');
      note.textContent = '正在录音，请慢速清晰朗读…';
    }
  });
}

const markNames = { stable: '读得清楚', unstable: '还需要练习', skip: '跳过' };
async function renderSummary() {
  const data = await api('/api/summary');
  setView('summary', `
    <section class="page">
      ${pageHeader('练习摘要')}
      <div class="panel">
        ${data.items.length ? `<div class="row end no-print"><button class="secondary small" id="print">打印</button></div>` : ''}
        ${data.items.length ? data.items.map((item) => `
          <div class="list-item">
            <div><strong>${esc(item.word.level === 'syllable' ? item.word.speak : item.word.text)}</strong>
              <span class="note">${esc(soundLabel(item.sound))}</span></div>
            <span class="note">清楚 ${item.stable} 次 · 再练 ${item.unstable} 次 · 跳过 ${item.skip} 次</span>
          </div>`).join('') : '<p class="note">还没有可汇总的标记。</p>'}
      </div>
    </section>`);
  bindBack();
  on('#print', () => window.print());
}

async function renderSettings(message = '') {
  const settings = await api('/api/settings');
  setView('settings', `
    <section class="page">
      ${pageHeader('家庭口令')}
      <div class="panel">
        <p class="note">默认打开就能练习。需要时，可以设置家庭口令。</p>
        <label class="check"><input id="pin-enabled" type="checkbox" ${settings.pinEnabled ? 'checked' : ''}>打开时需要口令</label>
        <input id="pin" class="text-input" type="password" inputmode="numeric" aria-label="家庭口令" placeholder="${settings.pinEnabled ? '输入新口令，不改可留空' : '设置口令，至少 4 位'}">
        <button id="save-settings" class="primary">保存</button>
        <p class="note">${esc(message)}</p>
      </div>
    </section>`);
  bindBack();
  on('#save-settings', async () => {
    const enabled = $('#pin-enabled').checked;
    const pin = $('#pin').value.trim();
    try {
      if (enabled && !pin && settings.pinEnabled) {
        toast('口令没有改。');
        return;
      }
      await post('/api/settings/pin', { enabled, pin });
      await renderSettings(enabled ? '已打开口令。' : '已关闭口令，打开就能练习。');
    } catch (error) { toast(error.message); }
  });
}

async function boot() {
  familySwitching = false;
  const settings = await api('/api/settings');
  familyAuthSettings = settings;
  if ((settings.loginRequired || settings.pinEnabled) && !settings.unlocked) {
    await renderLogin();
    return;
  }
  await familyLoad();
  await loadLibrary();
  const first = getSound([...state.selected][0]);
  if (first) state.homeKind = first.kind;
  const destination = familyTakeDestination();
  if (destination === 'family') await renderFamily();
  else if (destination === 'parent') renderParent();
  else if (destination === 'admin' && familyState.family.isAdmin) await renderFamilyAdmin();
  else renderHome();
}
boot().catch((error) => {
  if (error.status === 401) renderLogin();
  else {
    app.innerHTML = '<section class="center-page"><div class="panel"><h1>暂时打不开</h1><p class="note">请检查网络连接后刷新页面。</p><button class="primary" onclick="location.reload()">刷新</button></div></section>';
  }
});
