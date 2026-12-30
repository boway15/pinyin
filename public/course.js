// Progressive lessons, listening games, and learning progress.
const LESSON_PROGRESS_KEY = 'speech_practice_lessons_v1';
const lessonStages = [
  { id: 'single', title: '单音', desc: '先听一个音，再跟着读' },
  { id: 'tones', title: '四声', desc: '听一听声音的高低变化' },
  { id: 'blend', title: '拼读', desc: '声母和韵母拼在一起' },
  { id: 'words', title: '词语', desc: '把学过的音放进词语里' },
  { id: 'sentences', title: '短句', desc: '试着读一句完整的话' },
];
let learningProgress = { items: {}, sounds: {}, review: [] };
let learningProgressRequest = 0;

function readLessonProgress() {
  try {
    const data = JSON.parse(childStorage.getItem(LESSON_PROGRESS_KEY) || '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch { return {}; }
}
function rememberLesson(soundId, stage) {
  try {
    const data = readLessonProgress();
    data[`${soundId}:${stage}`] = true;
    childStorage.setItem(LESSON_PROGRESS_KEY, JSON.stringify(data));
  } catch { /* Lessons remain available without storage. */ }
}
function lessonDone(soundId, stage) {
  const ids = state.library.lessons?.[soundId]?.[stage] || [];
  if (readLessonProgress()[`${soundId}:${stage}`]) return true;
  return ids.length > 0 && ids.every((id) => learningProgress.items[id] === 'good');
}

async function refreshLearningProgress() {
  const request = ++learningProgressRequest;
  try {
    const data = await api('/api/progress');
    if (request !== learningProgressRequest) return;
    learningProgress = { items: data.items || {}, sounds: data.sounds || {}, review: data.review || [] };
    updateLearningProgressUI();
  } catch { /* Keep the last known progress if the request fails. */ }
}

function soundCountHtml(soundId) {
  const curated = curatedSheet(soundId);
  const total = curated ? soundSheetList(soundId).length : state.library.words.filter((w) => w.sound === soundId).length;
  const mastered = curated
    ? soundSheetList(soundId).filter((word) => learningProgress.items[word.id] === 'good').length
    : learningProgress.sounds[soundId]?.mastered || 0;
  return `已掌握 ${mastered}/${total}`;
}
function dailyReviewItems() {
  return learningProgress.review.map((id) => items.get(id)).filter((w) => w && w.level !== 'guide');
}
function dailyReviewHtml() {
  const list = dailyReviewItems();
  if (!list.length) return '';
  const count = Math.min(list.length, state.limit || 8, 8);
  return `<button type="button" class="home-tile tone-0" id="daily-review">
    <span class="home-tile-picture" aria-hidden="true">🌱</span>
    <strong>今日复习</strong>
    <span>还有 ${list.length} 个 · 练 ${count} 个</span>
  </button>`;
}
function startDailyReview() {
  const list = dailyReviewItems();
  if (!list.length) return;
  const size = Math.min(state.limit || 8, 8);
  const chosen = list.slice(0, size);
  startSession([...new Set(chosen.map((w) => w.sound))], [], chosen.map((w) => w.id),
    chosen[0].level || 'word', true, false, { type: 'daily', remaining: list.slice(size).map((w) => w.id) });
}
function bindDailyReview() {
  on('#daily-review', startDailyReview);
}
function updateLearningProgressUI() {
  document.querySelectorAll('[data-mastery]').forEach((el) => { el.textContent = soundCountHtml(el.dataset.mastery); });
  const daily = document.querySelector('#daily-review-slot');
  if (daily) {
    daily.innerHTML = homePlanTargets.length ? '' : dailyReviewHtml();
    bindDailyReview();
    if (typeof syncHomeTilesLayout === 'function') syncHomeTilesLayout();
  }
  paintHomeSounds();
  document.querySelectorAll('[data-word]').forEach((el) => {
    const status = learningProgress.items[el.dataset.word];
    let badge = el.querySelector('.word-progress');
    if (!status) { badge?.remove(); return; }
    if (!badge) {
      badge = document.createElement('span');
      el.appendChild(badge);
    }
    badge.className = `word-progress ${status}`;
    badge.textContent = status === 'good' ? '✓ 已掌握' : '再练练';
  });
  updateSoundSheetUI();
  const lessons = document.querySelector('#lesson-panel');
  if (lessons && state.view === 'sound') {
    const id = lessons.dataset.soundId;
    const level = lessons.dataset.level || state.level;
    lessons.outerHTML = lessonsHtml(id, level);
    bindLessons(id, level);
  }
}

function lessonsHtml(soundId, level = state.level) {
  const lesson = state.library.lessons?.[soundId];
  if (!lesson) return '';
  const next = lessonStages.find((s) => s.id !== 'words' && lesson[s.id]?.length && !lessonDone(soundId, s.id));
  const game = state.library.discrimination?.[soundId];
  const labels = game ? game.sounds.map((id) => getSound(id)?.label || id) : [];
  return `<div class="panel" id="lesson-panel" data-sound-id="${esc(soundId)}" data-level="${esc(level)}">
    <h2>一步一步学</h2>
    <p class="note">从一个音开始，慢慢读到词语和短句。也可以直接选想练的一步。</p>
    <div class="lesson-grid">
      ${lessonStages.map((s, i) => {
        const ids = lesson[s.id] || [];
        const done = s.id === 'words' ? (learningProgress.sounds[soundId]?.mastered || 0) > 0 : lessonDone(soundId, s.id);
        const available = s.id === 'words' || ids.length > 0;
        const preview = s.id === 'words' ? '全部词语' : ids.map((id) => {
          const w = items.get(id);
          return w ? (s.id === 'sentences' ? '' : w.pinyin) : '';
        }).filter(Boolean).join(' ');
        return `<button class="lesson-choice tone-${i % 4} ${next?.id === s.id ? 'recommended' : ''}" data-lesson="${s.id}" ${available ? '' : 'disabled'}>
          <span class="lesson-number">${done ? '✓' : i + 1}</span>
          <strong>${s.title}</strong>
          <span class="lesson-preview">${esc(preview || (s.id === 'sentences' ? `${ids.length} 个短句` : s.desc))}</span>
        </button>`;
      }).join('')}
    </div>
    ${lesson.missingTones?.length ? `<p class="note lesson-note">四声练习暂时没有收录${lesson.missingTones.map((t) => `第${'一二三四'[t - 1]}声`).join('、')}的例字，先练习其他声调。</p>` : ''}
    ${game?.questions?.length ? `<button class="secondary wide listen-entry" id="listen-game"><span aria-hidden="true">👂</span> 听一听，分一分：${labels.map(esc).join(' 和 ')}</button>` : ''}
  </div>`;
}
function bindLessons(soundId, level = state.level) {
  app.querySelectorAll('[data-lesson]').forEach((b) => {
    b.onclick = () => {
      const stage = b.dataset.lesson;
      if (stage === 'words') renderSound(soundId);
      else startLesson(soundId, stage);
    };
  });
  on('#listen-game', () => startListeningGame(soundId));
}
function startLesson(soundId, stage) {
  const ids = state.library.lessons?.[soundId]?.[stage] || [];
  if (!ids.length) return Promise.resolve();
  return startSession([soundId], [], ids, stage === 'sentences' ? 'sentence' : 'syllable', false, false,
    { type: 'lesson', soundId, stage });
}

const wholeSyllables = new Set(['zhi', 'chi', 'shi', 'ri', 'zi', 'ci', 'si', 'yi', 'wu', 'yu', 'ye', 'yue', 'yuan', 'yin', 'yun', 'ying']);
function coursePlain(py) {
  return String(py || '').toLowerCase().replace(/[üǖǘǚǜ]/g, 'v').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function blendParts(word) {
  const b = word?.blend;
  if (!b || !b.initial || !b.initialAudio || !b.finalAudio || wholeSyllables.has(coursePlain(word.pinyin))) return [];
  return [b.initialAudio, b.finalAudio];
}
function lessonCardHtml(word) {
  if (!word.lesson) return '';
  if (word.lesson === 'blend' && word.blend) {
    const b = word.blend;
    const whole = wholeSyllables.has(coursePlain(word.pinyin));
    if (whole || !b.initial) {
      return `<span class="lesson-card-info"><span class="blend-formula"><strong>${esc(word.pinyin)}</strong></span><small>${whole ? '这是整体认读音节，要整个读出来。' : '直接读这个韵母。'}</small></span>`;
    }
    return `<span class="lesson-card-info"><span class="blend-formula"><strong>${esc(b.initial)}</strong><span>+</span><strong>${esc(b.final)}</strong><span>→</span><strong>${esc(word.pinyin)}</strong></span>${b.note ? `<small>${esc(b.note)}</small>` : '<small>前面的音轻轻读，后面的音连上来。</small>'}</span>`;
  }
  if (word.lesson === 'tones') {
    const tips = ['', '声音高高的，平平地拉长。', '声音从低往高扬起来。', '声音先降低，再慢慢升高。', '声音从高处快速降下来。'];
    return `<span class="lesson-card-info"><small>${tips[word.tone] || ''}</small></span>`;
  }
  if (word.lesson === 'sentences') return '<span class="lesson-card-info"><small>听完后，把整句话慢慢读出来。</small></span>';
  return '';
}

function shuffleCourse(list) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function startListeningGame(soundId) {
  const data = state.library.discrimination?.[soundId];
  if (!data?.questions?.length) return;
  unlockAudio();
  const game = {
    soundId, sounds: data.sounds, questions: shuffleCourse(data.questions),
    index: 0, correct: 0, missed: new Set(), solved: false, heard: false, wrong: new Set(),
  };
  setView('listening', '');
  renderListeningGame(game, true);
}

async function playListeningQuestion(game) {
  if (state.view !== 'listening') return;
  const q = game.questions[game.index];
  const token = state.viewToken;
  const index = game.index;
  stopAudio();
  const audio = audioToken;
  const status = $('#listen-status');
  if (status && !game.solved) status.textContent = '小耳朵准备好…';
  try {
    const url = await ensureDemo(q.item);
    if (token !== state.viewToken || audio !== audioToken || index !== game.index) return;
    if (status && !game.solved) status.textContent = '仔细听，你听到的是哪一个？';
    await playAudioUrl(url, 'demo', 1, demoPlaybackRate(q.item), [], () => {
      if (token !== state.viewToken || index !== game.index) return;
      game.heard = true;
      document.querySelectorAll('[data-listen-answer]').forEach((b) => {
        if (!game.solved && !game.wrong.has(b.dataset.listenAnswer)) b.disabled = false;
      });
    });
    const next = game.questions[index + 1];
    if (next) ensureDemo(next.item, false, true).then(cacheDemoAudio).catch(() => {});
  } catch (error) {
    if (token === state.viewToken) {
      const el = $('#listen-status');
      if (el) el.textContent = '声音暂时没出来，点「再听一遍」试试。';
    }
  }
}

function renderListeningGame(game, autoPlay = false) {
  if (game.index >= game.questions.length) {
    if (typeof finishCoachDrillIfNeeded === 'function' && finishCoachDrillIfNeeded()) return;
    setView('listening', `<section class="page listening-page">
      ${pageHeader('听一听，分一分', 'home')}
      <div class="panel listening-panel">
        <div class="listening-bunny" aria-hidden="true">🐰</div>
        <h2>听完啦，真棒！</h2>
        <p>${game.questions.length} 次里，有 ${game.correct} 次第一次就听对了。</p>
        <div class="listening-actions">
          <button class="primary" id="listen-speak">${icon('mic')}现在跟着读</button>
          <button class="secondary" id="listen-restart">再玩一次</button>
          <button class="secondary" id="listen-back">返回</button>
        </div>
      </div>
    </section>`);
    on('#page-back', () => renderSound(game.soundId));
    on('#listen-back', () => renderSound(game.soundId));
    on('#listen-restart', () => startListeningGame(game.soundId));
    on('#listen-speak', () => {
      const ordered = [...game.questions].sort((a, b) => Number(game.missed.has(b.item)) - Number(game.missed.has(a.item)));
      const chosen = [];
      const seen = new Set();
      for (const q of ordered) {
        const w = items.get(q.item);
        if (w && !seen.has(w.pinyin)) { seen.add(w.pinyin); chosen.push(w); }
      }
      const list = chosen.slice(0, state.limit || 8);
      startSession([...new Set(list.map((w) => w.sound))], [], list.map((w) => w.id), 'syllable', true, false,
        { type: 'listening', soundId: game.soundId });
    });
    return;
  }
  const q = game.questions[game.index];
  const target = items.get(q.item);
  const pairIndex = Math.floor(game.questions.length / 2);
  // Find the contrasting item paired with this question.
  const suffix = q.item.match(/listen-[ab](\d+)$/)?.[1];
  const pair = dataPair(game, q, suffix, pairIndex);
  app.innerHTML = `<section class="page listening-page">
    ${pageHeader('听一听，分一分', 'home')}
    <div class="panel listening-panel">
      <p class="note">第 ${game.index + 1} / ${game.questions.length} 次</p>
      <h2>你听到的是哪一个？</h2>
      <button class="listen-play" id="listen-replay" data-playing="demo" aria-label="再听一遍"><span aria-hidden="true">🐰</span><span>${icon('speaker')}再听一遍</span></button>
      <div class="listen-options">
        ${game.sounds.map((id, i) => {
          const option = pair.find((w) => w.sound === id);
          const sound = getSound(id);
          const correct = game.solved && id === q.answer;
          const wrong = game.wrong.has(id);
          return `<button class="listen-option tone-${i}" data-listen-answer="${esc(id)}" data-correct="${correct}" ${!game.heard || game.solved || wrong ? 'disabled' : ''}>
            <strong>${esc(sound.label)}</strong>
            ${option ? `<span>${esc(option.pinyin)}</span><small>${esc(option.speak)}</small>` : ''}
            ${correct ? '<span class="listen-check">✓ 对啦</span>' : wrong ? '<span>再听听</span>' : ''}
          </button>`;
        }).join('')}
      </div>
      <p id="listen-status" class="listen-status" role="status">${game.solved ? `对啦！听到的是 ${esc(target.pinyin)}。` : game.wrong.size ? '没关系，再听一遍，选选看。' : '仔细听，你听到的是哪一个？'}</p>
      ${game.solved ? `<button class="primary" id="listen-next">${game.index + 1 === game.questions.length ? '完成啦' : '下一个'}${icon('next')}</button>` : ''}
    </div>
  </section>`;
  on('#page-back', () => { if (!(typeof finishCoachDrillIfNeeded === 'function' && finishCoachDrillIfNeeded())) renderSound(game.soundId); });
  on('#listen-replay', () => { unlockAudio(); playListeningQuestion(game); });
  app.querySelectorAll('[data-listen-answer]').forEach((b) => {
    b.onclick = () => {
      if (!game.heard || game.solved) return;
      const answer = b.dataset.listenAnswer;
      stopAudio();
      if (answer === q.answer) {
        game.solved = true;
        if (!game.wrong.size) game.correct++;
        renderListeningGame(game);
        showReward('good');
      } else {
        game.wrong.add(answer);
        game.missed.add(q.item);
        renderListeningGame(game);
        showReward('try');
      }
    };
  });
  on('#listen-next', () => {
    stopAudio();
    clearRewardVisual();
    game.index++;
    game.solved = false;
    game.heard = false;
    game.wrong = new Set();
    renderListeningGame(game, true);
  });
  updatePlaying();
  if (autoPlay) playListeningQuestion(game);
}

function dataPair(game, q, suffix) {
  const ids = [`lesson-${game.soundId}-listen-a${suffix}`, `lesson-${game.soundId}-listen-b${suffix}`];
  const pair = ids.map((id) => items.get(id)).filter(Boolean);
  if (pair.length === 2) return pair;
  return game.sounds.map((id) => {
    const match = game.questions.find((x) => x.answer === id);
    return match ? items.get(match.item) : null;
  }).filter(Boolean);
}

function practicePoolForSound(soundId, level) {
  if (level === 'syllable') {
    return (state.library.syllablePractice[soundId] || []).map((wordId) => items.get(wordId)).filter(Boolean);
  }
  if (typeof soundSheetList === 'function') return soundSheetList(soundId, 'all');
  return (state.library.words || []).filter((word) => word.sound === soundId);
}

function multiQuotaNote() {
  const selected = [...state.selected];
  if (!selected.length) return '选择一个或多个声母、韵母后开始。每个音会随机抽取设定数量的字词。';
  const total = selected.reduce((sum, id) => sum + Math.min(practiceSoundQuota(), practicePoolForSound(id, state.level).length), 0);
  return `已选 ${selected.length} 个音。这次随机练 ${total} 个，每组 ${practiceGroupSize()} 个。`;
}

function cardMainHasMoreWork(plan) {
  const done = new Set(plan.doneIds || []);
  if ((plan.wordIds || []).some((id) => !done.has(id))) return true;
  const sounds = plan.sounds || [];
  const index = sounds.indexOf(plan.soundId);
  return index >= 0 && index < sounds.length - 1;
}

function roundDoneHtml(early) {
  const plan = state.sessionPlan;
  if (!plan) return '';
  if (early && plan.type !== 'card-main') return '';
  if (plan.type === 'sheet' || plan.type === 'sheet-review') return soundSheetDoneHtml(plan);
  let message = '';
  let primary = '';
  if (plan.type === 'card-main') {
    const done = new Set(plan.doneIds || []);
    const pending = (plan.wordIds || []).filter((id) => !done.has(id));
    if (pending.length) {
      message = `第 ${plan.groupIndex} 组练完了。共 ${plan.groupCount} 组。`;
      primary = `<button class="primary" id="next-round">${icon('play')}继续下一组</button>`;
    } else if (cardMainHasMoreWork(plan)) {
      message = '这个音练完了。接着练下一个音。';
      primary = `<button class="primary" id="next-round">${icon('play')}继续下一个音</button>`;
    } else {
      message = '今天的主练完成啦。';
      primary = `<button class="primary" id="next-round">${icon('play')}去做每日小测</button>`;
    }
  } else if (plan.type === 'round') {
    message = practiceDoneMessage(plan.remaining || 0);
    primary = plan.remaining > 0
      ? `<button class="primary" id="next-round">${icon('play')}继续下一组</button>`
      : `<button class="primary" id="next-round">${icon('repeat')}再练一次</button>`;
  } else if (plan.type === 'lesson') {
    const index = lessonStages.findIndex((s) => s.id === plan.stage);
    const next = lessonStages.slice(index + 1).find((s) => s.id === 'words' || state.library.lessons?.[plan.soundId]?.[s.id]?.length);
    message = next ? `这一步练完了，下一步可以学习「${next.title}」。` : '这个音的分步练习都完成啦！';
    if (next) primary = `<button class="primary" id="next-round">${icon('play')}下一步：${next.title}</button>`;
  } else if ((plan.type === 'review' || plan.type === 'daily') && plan.remaining?.length) {
    message = `还有 ${plan.remaining.length} 个需要复习，可以稍后再练。`;
    primary = `<button class="primary" id="next-round">${icon('play')}继续复习</button>`;
  } else return '';
  return `<div class="round-choice"><p>${esc(message)}</p><div class="round-choice-actions">${primary}<button class="secondary" id="rest-round">🐰 休息一下</button></div></div>`;
}

function bindRoundDone() {
  const plan = state.sessionPlan;
  bindSoundSheetDone();
  on('#rest-round', renderHome);
  on('#next-round', () => {
    if (!plan) return;
    if (plan.type === 'card-main') {
      if (cardMainHasMoreWork(plan)) startCardMain();
      else if (typeof renderDailyPractice === 'function') renderDailyPractice();
      else renderHome();
    } else if (plan.type === 'round') {
      if (plan.remaining > 0 && plan.taskWordIds?.length) {
        startSession(plan.sounds, [], [], plan.level, false, false, { taskWordIds: plan.taskWordIds, groupOffset: plan.groupOffset });
      } else startSession(plan.sounds, [], [], plan.level, false, true);
    } else if (plan.type === 'lesson') {
      const index = lessonStages.findIndex((s) => s.id === plan.stage);
      const next = lessonStages.slice(index + 1).find((s) => s.id === 'words' || state.library.lessons?.[plan.soundId]?.[s.id]?.length);
      if (next?.id === 'words') renderSound(plan.soundId);
      else if (next) startLesson(plan.soundId, next.id);
    } else if (plan.type === 'daily') {
      startDailyReview();
    } else if (plan.type === 'review' && plan.remaining?.length) {
      const list = plan.remaining.map((id) => items.get(id)).filter(Boolean);
      startSession([...new Set(list.map((w) => w.sound))], [], list.map((w) => w.id), plan.level, true);
    }
  });
}

// Synchronize the articulation diagram with each spoken explanation step.
const GUIDE_HEARD_KEY = 'speech_practice_guides_v1';
let activeGuide = null;
const guideTransitions = {
  ai: ['open', 'smile'], ei: ['flat', 'smile'], ui: ['round', 'smile'],
  ao: ['open', 'round'], ou: ['round', 'round'], iu: ['smile', 'round'],
  ie: ['smile', 'flat'], ve: ['round', 'flat'], er: ['flat', 'curl'],
  an: ['open', 'front'], en: ['flat', 'front'], in: ['smile', 'front'],
  un: ['round', 'front'], vn: ['round', 'front'],
  ang: ['open', 'back'], eng: ['flat', 'back'], ing: ['smile', 'back'], ong: ['round', 'back'],
  ia: ['smile', 'open'], iao: ['smile', 'round'], ian: ['smile', 'front'],
  iang: ['smile', 'back'], iong: ['round', 'back'],
  ua: ['round', 'open'], uo: ['round', 'round'], uai: ['round', 'smile'],
  uan: ['round', 'front'], uang: ['round', 'back'], ueng: ['round', 'back'], van: ['round', 'front'],
  v: ['smile', 'round'],
};

function heardGuides() {
  try {
    const data = JSON.parse(childStorage.getItem(GUIDE_HEARD_KEY) || '[]');
    return new Set(Array.isArray(data) ? data : []);
  } catch { return new Set(); }
}
function rememberGuide(soundId) {
  try {
    const heard = heardGuides();
    heard.add(soundId);
    childStorage.setItem(GUIDE_HEARD_KEY, JSON.stringify([...heard]));
  } catch { /* The guide can still be played manually. */ }
}

function sampleGuidePath(svg, d) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  path.setAttribute('visibility', 'hidden');
  svg.appendChild(path);
  const length = path.getTotalLength();
  const points = [];
  for (let i = 0; i < 64; i++) {
    const p = path.getPointAtLength(length * i / 64);
    points.push([p.x, p.y]);
  }
  path.remove();
  return points;
}

function setGuideFrame(layout, soundId, step) {
  const guide = state.library.guides[soundId];
  const svg = layout.querySelector('.articulation');
  if (!guide || !svg) return;
  const sound = getSound(soundId);
  const last = guide.steps.length - 1;
  const index = Math.min(step, last);
  const pair = guideTransitions[soundId];
  let visual = pair ? pair[index === 0 ? 0 : 1] : guide.visual;
  const releasing = index > 0 && sound.kind === 'initial'
    && ['b', 'p', 'd', 't', 'g', 'k', 'j', 'q', 'zh', 'ch', 'z', 'c'].includes(soundId);
  const tongue = svg.querySelector('.diagram-tongue');
  const target = tongueShapes[visual] || tongueShapes.open;
  if (tongue) {
    cancelAnimationFrame(layout.guideFrame || 0);
    const from = tongue.getAttribute('d');
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (from !== target && !reduced && typeof tongue.getTotalLength === 'function') {
      const a = sampleGuidePath(svg, from);
      const b = sampleGuidePath(svg, target);
      const started = performance.now();
      const animate = (now) => {
        if (!layout.isConnected) return;
        const t = Math.min(1, (now - started) / 650);
        const e = t * t * (3 - 2 * t);
        if (t === 1) tongue.setAttribute('d', target);
        else {
          tongue.setAttribute('d', a.map((p, i) =>
            `${i ? 'L' : 'M'}${(p[0] + (b[i][0] - p[0]) * e).toFixed(1)} ${(p[1] + (b[i][1] - p[1]) * e).toFixed(1)}`).join(' ') + 'Z');
          layout.guideFrame = requestAnimationFrame(animate);
        }
      };
      layout.guideFrame = requestAnimationFrame(animate);
    } else tongue.setAttribute('d', target);
  }

  const lips = svg.querySelector('.diagram-lips');
  if (lips) {
    let lipMarkup = null;
    if (releasing && ['b', 'p'].includes(soundId)) {
      lipMarkup = '<ellipse rx="25" ry="16" fill="#c98265"/><ellipse rx="16" ry="8" fill="#68432f"/>';
    } else if (pair) {
      const representative = { open: 'a', smile: 'i', round: soundId === 'ou' && index > 0 ? 'u' : 'o', flat: 'e', front: 'd', back: 'e', curl: 'er' }[visual];
      if (state.library.guides[representative]) {
        const template = document.createElement('template');
        template.innerHTML = articulationSvg(representative);
        lipMarkup = template.content.querySelector('.diagram-lips')?.innerHTML || null;
      }
    }
    if (lipMarkup) lips.innerHTML = lipMarkup;
    else {
      const template = document.createElement('template');
      template.innerHTML = articulationSvg(soundId);
      lips.innerHTML = template.content.querySelector('.diagram-lips')?.innerHTML || '';
    }
  }

  const point = contactPoints[visual] || (visual === 'teeth' ? [70, 137] : [70, 151]);
  svg.querySelectorAll('.diagram-pulse, circle[cx]').forEach((circle) => {
    circle.setAttribute('cx', point[0]);
    circle.setAttribute('cy', point[1]);
  });
  svg.classList.toggle('guide-preparing', index === 0);
  svg.classList.toggle('guide-sounding', index > 0);
  svg.classList.toggle('guide-releasing', releasing);
  layout.querySelectorAll('[data-guide-step]').forEach((button, i) => {
    button.classList.toggle('active', i === step);
    if (i === step) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
  const label = layout.querySelector('.guide-stage-label');
  if (label) {
    label.textContent = step > last
      ? `现在听一听 ${sound.label} 的示范音`
      : `第 ${step + 1} 步：${index === 0 ? '摆好口形' : '发出声音'}`;
  }
}

function stopGuideAnimation(layout = null) {
  if (!activeGuide || (layout && activeGuide.layout !== layout)) return;
  const run = activeGuide;
  activeGuide = null;
  clearInterval(run.watch);
  if (run.cancel) run.cancel();
  const stop = run.layout.querySelector('[data-guide-stop]');
  if (stop) stop.hidden = true;
}

async function playAnimatedGuide(layout, soundId, start = 0, singleStep = false) {
  const guide = state.library.guides[soundId];
  if (!guide || !layout) return;
  stopGuideAnimation();
  stopAudio();
  const run = { layout, view: state.viewToken, audio: audioToken, cancel: null, watch: null };
  activeGuide = run;
  const valid = () => activeGuide === run && layout.isConnected && state.viewToken === run.view && audioToken === run.audio;
  const stop = layout.querySelector('[data-guide-stop]');
  if (stop) stop.hidden = false;
  run.watch = setInterval(() => {
    if (!valid() && activeGuide === run) stopGuideAnimation(layout);
  }, 150);

  const play = (id) => new Promise((resolve, reject) => {
    run.cancel = () => resolve(false);
    ensureDemo(id).then(async (url) => {
      if (!valid()) { resolve(false); return; }
      if (!url) { reject(new Error('示范音暂时不可用')); return; }
      const playing = playAudioUrl(url, 'demo', 1, demoPlaybackRate(id), [], () => {
        run.cancel = null;
        resolve(true);
      });
      run.audio = audioToken;
      await playing;
    }).catch(reject);
  });

  try {
    const steps = guide.stepAudioIds || [];
    if (!steps.length) {
      setGuideFrame(layout, soundId, start);
      const ok = await play(guide.tipId);
      if (ok && valid()) rememberGuide(soundId);
    } else {
      // Prepare the following clips while the current step is playing.
      for (let i = start; i < steps.length; i++) {
        if (!valid()) break;
        const playing = play(steps[i]);
        // Show the movement immediately, including when audio is still loading.
        if (i === start && !layout.dataset.guideStarted) {
          const tongue = layout.querySelector('.diagram-tongue');
          if (tongue) tongue.setAttribute('d', tongueShapes.flat);
        }
        layout.dataset.guideStarted = '1';
        setGuideFrame(layout, soundId, i);
        if (!singleStep && steps[i + 1]) {
          ensureDemo(steps[i]).then(() => {
            if (valid()) return ensureDemo(steps[i + 1], false, true);
          }).catch(() => {});
        }
        const ok = await playing;
        if (!ok || !valid()) break;
        if (singleStep) break;
        if (i === steps.length - 1) {
          rememberGuide(soundId);
          setGuideFrame(layout, soundId, steps.length);
          await play(guide.audioId);
        }
      }
    }
  } catch (error) {
    if (activeGuide === run && layout.isConnected) {
      const label = layout.querySelector('.guide-stage-label');
      if (label) label.textContent = '点「听讲解」，再听一次发音方法。';
      if (error.name !== 'NotAllowedError' && !(typeof playbackInterrupted === 'function' && playbackInterrupted(error))) {
        toast('声音暂时没出来，点「听讲解」，再听一次发音方法。');
      }
    }
  } finally {
    if (activeGuide === run) stopGuideAnimation(layout);
  }
}
