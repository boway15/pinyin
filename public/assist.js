let assistReturnSound = null;
let assistReturnDaily = false;
let assistPlayToken = 0;
let assistTab = 'tricks';
let assistSoundId = null;
let assistTrickIndex = 0;
let assistStepIndex = null;
let assistMouthIndex = 0;
let assistMouthDone = false;
let assistTricksMobileDetail = false;
let assistTool = '';
let assistPresetId = null;
let assistTimer = 0;
let assistPaused = false;
let assistLoopFrames = [];
let assistLoopIndex = 0;
let assistLoopRoot = null;

function stopAssistLoop() {
  if (assistTimer) {
    clearInterval(assistTimer);
    assistTimer = 0;
  }
  const svg = document.querySelector('[data-assist-figure] svg');
  if (svg?.assistMorphFrame) {
    cancelAnimationFrame(svg.assistMorphFrame);
    svg.assistMorphFrame = 0;
  }
}

function stopAssistPlayback() {
  assistPlayToken += 1;
  stopAssistLoop();
  if (typeof stopAudio === 'function') stopAudio();
}

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
}

function highlightAssistLoopStep(root, frame) {
  const scope = document.getElementById('assist-body') || root;
  if (!scope) return;
  const step = assistStepIndex != null ? assistStepIndex : frame?.step;
  scope.querySelectorAll('[data-assist-step]').forEach((button) => {
    button.classList.toggle('active', step != null && Number(button.dataset.assistStep) === step);
  });
}

function paintAssistLoopFrame(animate) {
  const root = assistLoopRoot;
  const figure = root?.querySelector('[data-assist-figure]');
  if (!figure || !assistLoopFrames.length) return;
  const frame = assistLoopFrames[assistLoopIndex];
  let svg = figure.querySelector('svg.articulation');
  if (!svg) {
    figure.innerHTML = assistFigureSvg(frame);
    svg = figure.querySelector('svg.articulation');
    updateAssistFigure(svg, frame, { animate: false });
  } else {
    updateAssistFigure(svg, frame, { animate: animate && !prefersReducedMotion() });
  }
  highlightAssistLoopStep(root, frame);
}

function startAssistLoop(root, frames) {
  stopAssistLoop();
  assistLoopRoot = root;
  assistLoopFrames = frames || [];
  if (!root?.querySelector('[data-assist-figure]') || !assistLoopFrames.length) return;
  const holdLast = prefersReducedMotion() || assistStepIndex != null;
  assistLoopIndex = holdLast ? assistLoopFrames.length - 1 : 0;
  paintAssistLoopFrame(false);
  if (!holdLast && assistLoopFrames.length > 1 && !assistPaused) resumeAssistLoop();
}

function resumeAssistLoop() {
  if (!assistLoopRoot || assistLoopFrames.length < 2 || prefersReducedMotion() || assistPaused || assistStepIndex != null) return;
  if (assistTimer) return;
  assistTimer = setInterval(() => {
    if (assistPaused) return;
    assistLoopIndex = (assistLoopIndex + 1) % assistLoopFrames.length;
    paintAssistLoopFrame(true);
  }, 700);
}

function assistSoundList() {
  return state.library.sounds.filter((sound) => state.library.assist?.sounds?.[sound.id]);
}

function assistFirstInitialId(sounds) {
  return sounds.find((sound) => sound.kind === 'initial')?.id || sounds[0]?.id || null;
}

function assistStepFrames(steps, overlay, stepIndex, soundId, swabPlace = null) {
  if (stepIndex != null && !steps[stepIndex]) stepIndex = null;
  const picked = stepIndex == null ? steps : [steps[stepIndex]];
  const frames = [];
  picked.forEach((step, offset) => {
    const index = stepIndex == null ? offset : stepIndex;
    frames.push({ pose: step.from, overlay, soundId, swabPlace, step: index });
    if (step.to && step.to !== step.from) frames.push({ pose: step.to, overlay, soundId, swabPlace, step: index });
  });
  return frames;
}

function assistFilterSounds(sounds, preset) {
  if (!preset?.sounds?.length) return [...sounds];
  const wanted = new Set(preset.sounds);
  return sounds.filter((sound) => wanted.has(sound.id));
}

function assistFocusTrickIndex(entry, preset, soundId) {
  const tricks = entry?.tricks || [];
  const focusId = preset?.focusTrickIds?.[soundId];
  if (!focusId) return 0;
  const index = tricks.findIndex((trick) => trick.id === focusId);
  return index >= 0 ? index : 0;
}

function assistCurrentPreset() {
  return (state.library.assist?.presets || []).find((preset) => preset.id === assistPresetId) || null;
}

function assistPaintAnimation(root, { gif, frames }) {
  const host = root.querySelector('[data-assist-visual]');
  if (!host) return;
  stopAssistLoop();
  const runLoop = () => {
    host.innerHTML = `<div class="assist-paper-stage" data-assist-figure-wrap><div data-assist-figure class="assist-figure"></div></div>`;
    startAssistLoop(root, frames);
  };
  if (gif) {
    const probe = new Image();
    probe.onload = () => {
      host.innerHTML = `<img class="assist-gif" alt="" src="${esc(gif)}">`;
    };
    probe.onerror = runLoop;
    probe.src = gif;
    return;
  }
  runLoop();
}

function assistTricksNarrow() {
  return window.matchMedia?.('(max-width: 767px)')?.matches;
}

function assistTrickOverlay(trick) {
  if (trick?.toolChoices?.includes(assistTool)) return assistTool === 'swab' ? 'swab' : assistTool;
  return trick?.overlay || 'none';
}

function assistTrickSwabPlace(trick) {
  if (trick?.toolChoices && assistTool === 'swab') return 'tip';
  return trick?.swabPlace || null;
}

function assistFadingGuideForTrick(trick) {
  if (!trick) return null;
  if (trick.toolChoices) return state.library.assist?.fadingGuides?.['tip-hold'] || null;
  if (trick.overlay === 'swab') return state.library.assist?.fadingGuides?.swab || null;
  return null;
}

function assistToolSwitchHtml(trick) {
  if (!trick?.toolChoices) return '';
  const labels = { depressor: '压舌板', swab: '棉签', spoon: '小勺' };
  return `<div class="assist-tools" role="group" aria-label="稳住舌尖的工具">${trick.toolChoices.map((tool) => `<button type="button" class="assist-tool-btn${tool === assistTool ? ' active' : ''}" data-assist-tool="${tool}" aria-pressed="${tool === assistTool}">${labels[tool]}</button>`).join('')}</div>`;
}

function assistFadingHtml(trick) {
  const lines = assistFadingGuideForTrick(trick);
  if (!lines?.length) return '';
  return `<div class="assist-fading"><p class="assist-fading-title">怎么慢慢撤掉工具（3 步）</p><ol>${lines.map((line) => `<li>${esc(line)}</li>`).join('')}</ol></div>`;
}

function assistStarterSyllable(id) {
  return (state.library.syllables || []).find((item) => item.id === id) || null;
}

function assistStarterHtml(entry) {
  const ids = entry?.starterSyllables || [];
  if (!ids.length) return '';
  const chips = ids.map((id) => {
    const item = assistStarterSyllable(id);
    if (!item) return '';
    return `<button type="button" class="assist-starter-chip" data-assist-syllable="${esc(id)}">${esc(item.pinyin || item.text)} <small>${esc(item.speak || item.mark || '')}</small></button>`;
  }).join('');
  return `<div class="assist-starters">
    <p class="assist-starters-title">先练这几个好带出的音节</p>
    ${entry.starterNote ? `<p class="note">${esc(entry.starterNote)}</p>` : ''}
    <div class="assist-starter-list">${chips}</div>
    <button type="button" class="text-btn assist-practice-sound" data-assist-practice>去练这个音</button>
  </div>`;
}

function assistAudioHtml(trick) {
  const contrast = trick?.contrastAudio;
  return `<div class="assist-audio-actions">
    <button type="button" class="secondary" data-assist-demo data-playing="assist-demo">听示范音</button>
    ${contrast ? `<button type="button" class="secondary" data-assist-contrast data-playing="assist-contrast">${esc(contrast.label || '听对比')}</button>` : ''}
    ${prefersReducedMotion() ? '' : '<button type="button" class="quiet" data-assist-loop-toggle>暂停</button>'}
  </div>`;
}

async function playAssistClips(ids, role = 'assist-demo') {
  if (!ids?.length) return;
  const token = ++assistPlayToken;
  unlockAudio();
  stopAudio();
  const urls = [];
  for (const id of ids) urls.push(await ensureDemo(id));
  if (token !== assistPlayToken) return;
  const following = ids.slice(1).map((id, index) => ({
    url: urls[index + 1],
    rate: demoPlaybackRate(id),
    repeats: 1,
  }));
  await playAudioUrl(urls[0], role, 1, demoPlaybackRate(ids[0]), following);
}

function assistPresetBarHtml() {
  const presets = state.library.assist?.presets || [];
  const chips = [`<button type="button" class="assist-preset-btn${assistPresetId ? '' : ' active'}" data-assist-preset="">全部音</button>`]
    .concat(presets.map((preset) => `<button type="button" class="assist-preset-btn${preset.id === assistPresetId ? ' active' : ''}" data-assist-preset="${esc(preset.id)}">${esc(preset.label)}</button>`));
  const preset = assistCurrentPreset();
  return `<div class="assist-presets" role="group" aria-label="常见练习场景">${chips.join('')}</div>${preset ? `<p class="note assist-preset-hint">${esc(preset.hint)}</p>` : ''}`;
}

function applyAssistSoundChoice(soundId) {
  assistSoundId = soundId;
  const entry = state.library.assist.sounds[soundId];
  assistTrickIndex = assistFocusTrickIndex(entry, assistCurrentPreset(), soundId);
  assistStepIndex = null;
  assistTool = '';
  assistPaused = false;
}

function currentAssistTrick() {
  const entry = assistSoundId ? state.library.assist.sounds[assistSoundId] : null;
  return entry?.tricks?.[assistTrickIndex] || null;
}

function refreshAssistFigure(body) {
  const trick = currentAssistTrick();
  if (!trick || !body) return;
  const overlay = assistTrickOverlay(trick);
  const frames = assistStepFrames(trick.steps, overlay, assistStepIndex, assistSoundId, assistTrickSwabPlace(trick));
  startAssistLoop(body, frames);
}

function paintAssistTricks() {
  const body = document.getElementById('assist-body');
  if (!body) return;
  stopAssistPlayback();
  const listed = assistSoundList();
  const preset = assistCurrentPreset();
  const sounds = assistFilterSounds(listed, preset);
  const entry = assistSoundId ? state.library.assist.sounds[assistSoundId] : null;
  if (!assistSoundId || !entry || (preset && !preset.sounds.includes(assistSoundId))) {
    assistSoundId = sounds[0]?.id || listed[0]?.id || null;
    applyAssistSoundChoice(assistSoundId);
  }
  const currentEntry = assistSoundId ? state.library.assist.sounds[assistSoundId] : null;
  const currentTricks = currentEntry?.tricks || [];
  if (assistTrickIndex >= currentTricks.length) assistTrickIndex = 0;
  const trick = currentTricks[assistTrickIndex];
  if (trick && assistStepIndex != null && assistStepIndex >= trick.steps.length) assistStepIndex = null;
  const narrow = assistTricksNarrow();
  const showDetail = !narrow || assistTricksMobileDetail;
  const kindSections = ['initial', 'final'].map((kind) => {
    const group = sounds.filter((s) => s.kind === kind);
    if (!group.length) return '';
    const title = kind === 'initial' ? '声母' : '韵母';
    return `<div class="assist-sound-group"><h3>${title}</h3><div class="assist-sound-list">${group.map((s) => `<button type="button" class="assist-sound-btn${s.id === assistSoundId ? ' active' : ''}" data-assist-sound="${esc(s.id)}">${esc(soundLabel(s))}</button>`).join('')}</div></div>`;
  }).join('');
  const trickPick = currentTricks.length > 1
    ? `<div class="assist-trick-tabs">${currentTricks.map((t, i) => `<button type="button" class="assist-trick-btn${i === assistTrickIndex ? ' active' : ''}" data-assist-trick="${i}">${esc(t.child.slice(0, 12))}${t.child.length > 12 ? '…' : ''}</button>`).join('')}</div>`
    : '';
  const stepButtons = trick
    ? `<ol class="assist-steps">${trick.steps.map((step, i) => `<li><button type="button" class="assist-step${assistStepIndex === i ? ' active' : ''}" data-assist-step="${i}">${esc(step.text)}</button></li>`).join('')}</ol>`
    : '';
  const safety = trick?.toolChoices || trick?.needsAdult
    ? `<div class="assist-safety"><p class="note">先用不用放进嘴里的办法。口内工具只给家长在确认安全和停止条件后使用，不作为孩子自己的第一步。</p></div>`
    : '';
  const parentBlock = `${safety}${trick?.needsAdult
    ? `<details class="assist-parent"><summary>给家长</summary><p class="note">${esc(trick.parent)}</p>${assistFadingHtml(trick)}</details>`
    : trick?.parent
      ? `<p class="note assist-parent-inline">${esc(trick.parent)}</p>${assistFadingHtml(trick)}`
      : assistFadingHtml(trick)}${trick?.toolChoices ? `<details class="assist-parent"><summary>家长确认后再看口内工具</summary>${assistToolSwitchHtml(trick)}</details>` : ''}`;
  body.innerHTML = `${assistPresetBarHtml()}<div class="assist-tricks-layout${showDetail ? ' assist-show-detail' : ''}">
    <aside class="assist-sounds-panel">${kindSections}</aside>
    <p class="assist-inline-head"><strong class="assist-inline-head__title">${esc(assistSoundId ? soundLabel(getSound(assistSoundId)) : '选语音')}</strong> ${narrow ? '' : trick ? '· 发音妙招' : ''}</p>
    <div class="assist-tricks-detail"${showDetail ? '' : ' hidden'}>
      ${narrow ? '<button type="button" class="quiet assist-back-sounds" data-assist-back-sounds>← 选其他音</button>' : ''}
      ${trick ? `<article class="assist-trick-card">
        <p class="assist-child">${esc(trick.child)}</p>
        ${trickPick}
        ${assistAudioHtml(trick)}
        <div data-assist-visual class="assist-visual"></div>
        ${stepButtons}
        ${assistStarterHtml(currentEntry)}
        ${parentBlock}
      </article>` : '<p class="note">暂无妙招</p>'}
    </div>
  </div>`;
  body.querySelectorAll('[data-assist-preset]').forEach((button) => {
    button.onclick = () => {
      const next = button.dataset.assistPreset || null;
      assistPresetId = next;
      const nextPreset = assistCurrentPreset();
      const nextSounds = assistFilterSounds(listed, nextPreset);
      if (!nextPreset || !nextPreset.sounds.includes(assistSoundId)) {
        applyAssistSoundChoice(nextPreset?.primary || nextPreset?.sounds?.[0] || nextSounds[0]?.id || listed[0]?.id || null);
      } else if (nextPreset) {
        assistTrickIndex = assistFocusTrickIndex(state.library.assist.sounds[assistSoundId], nextPreset, assistSoundId);
        assistStepIndex = null;
        assistPaused = false;
      }
      if (assistTricksNarrow()) assistTricksMobileDetail = true;
      paintAssistTricks();
    };
  });
  body.querySelectorAll('[data-assist-sound]').forEach((button) => {
    button.onclick = () => {
      applyAssistSoundChoice(button.dataset.assistSound);
      if (assistTricksNarrow()) assistTricksMobileDetail = true;
      paintAssistTricks();
    };
  });
  body.querySelector('[data-assist-back-sounds]')?.addEventListener('click', () => {
    stopAssistPlayback();
    assistTricksMobileDetail = false;
    paintAssistTricks();
  });
  body.querySelectorAll('[data-assist-trick]').forEach((button) => {
    button.onclick = () => {
      assistTrickIndex = Number(button.dataset.assistTrick);
      assistStepIndex = null;
      assistTool = '';
      assistPaused = false;
      paintAssistTricks();
    };
  });
  body.querySelectorAll('[data-assist-tool]').forEach((button) => {
    button.onclick = () => {
      assistTool = button.dataset.assistTool;
      body.querySelectorAll('[data-assist-tool]').forEach((toolButton) => {
        const on = toolButton.dataset.assistTool === assistTool;
        toolButton.classList.toggle('active', on);
        toolButton.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      refreshAssistFigure(body);
    };
  });
  body.querySelectorAll('[data-assist-step]').forEach((button) => {
    button.onclick = () => {
      const idx = Number(button.dataset.assistStep);
      assistStepIndex = assistStepIndex === idx ? null : idx;
      assistPaused = assistStepIndex != null;
      paintAssistTricks();
    };
  });
  body.querySelector('[data-assist-demo]')?.addEventListener('click', () => {
    if (!assistSoundId) return;
    playAssistClips([`guide-${assistSoundId}`], 'assist-demo').catch(() => {});
  });
  body.querySelector('[data-assist-contrast]')?.addEventListener('click', () => {
    const contrast = currentAssistTrick()?.contrastAudio;
    if (!contrast) return;
    playAssistClips([contrast.from, contrast.to], 'assist-contrast').catch(() => {});
  });
  body.querySelector('[data-assist-loop-toggle]')?.addEventListener('click', (event) => {
    if (assistStepIndex != null) {
      assistStepIndex = null;
      assistPaused = false;
      paintAssistTricks();
      return;
    }
    assistPaused = !assistPaused;
    event.currentTarget.textContent = assistPaused ? '继续' : '暂停';
    if (assistPaused) {
      const svg = body.querySelector('[data-assist-figure] svg');
      const frame = assistLoopFrames[assistLoopIndex];
      if (svg && frame) updateAssistFigure(svg, frame, { animate: false });
      stopAssistLoop();
    } else {
      resumeAssistLoop();
    }
  });
  body.querySelectorAll('[data-assist-syllable]').forEach((button) => {
    button.onclick = () => playAssistClips([button.dataset.assistSyllable]).catch(() => {});
  });
  body.querySelector('[data-assist-practice]')?.addEventListener('click', () => {
    stopAssistPlayback();
    if (assistSoundId) renderSound(assistSoundId);
  });
  if (trick) {
    const overlay = assistTrickOverlay(trick);
    const frames = assistStepFrames(trick.steps, overlay, assistStepIndex, assistSoundId, assistTrickSwabPlace(trick));
    assistPaintAnimation(body, { gif: trick.gif, frames });
    const toggle = body.querySelector('[data-assist-loop-toggle]');
    if (toggle) toggle.textContent = assistPaused ? '继续' : '暂停';
  }
}

function paintAssistMouth() {
  const body = document.getElementById('assist-body');
  if (!body) return;
  stopAssistPlayback();
  assistStepIndex = null;
  const exercises = state.library.assist?.mouthExercises || [];
  if (assistMouthDone || assistMouthIndex >= exercises.length) {
    body.innerHTML = `<div class="assist-mouth-done panel"><p class="assist-done-text">小嘴巴热身好了</p></div>`;
    return;
  }
  const exercise = exercises[assistMouthIndex];
  const overlay = exercise.overlay || 'none';
  const frames = assistStepFrames([{ from: exercise.from, to: exercise.to, text: '' }], overlay, null);
  body.innerHTML = `<div class="assist-mouth">
    <p class="assist-mouth-progress">${assistMouthIndex + 1} / ${exercises.length}</p>
    <h2>${esc(exercise.title)}</h2>
    <p class="assist-child">${esc(exercise.child)}</p>
    ${prefersReducedMotion() ? '' : '<button type="button" class="quiet" data-assist-loop-toggle>暂停</button>'}
    <div data-assist-visual class="assist-visual"></div>
    <div class="assist-mouth-actions">
      ${assistMouthIndex > 0 ? '<button type="button" class="secondary" id="assist-mouth-prev">上一个</button>' : ''}
      <button type="button" class="primary" id="assist-mouth-done">我做好了</button>
    </div>
  </div>`;
  assistPaintAnimation(body, { gif: exercise.gif, frames });
  body.querySelector('[data-assist-loop-toggle]')?.addEventListener('click', (event) => {
    assistPaused = !assistPaused;
    event.currentTarget.textContent = assistPaused ? '继续' : '暂停';
    if (assistPaused) {
      const svg = body.querySelector('[data-assist-figure] svg');
      const frame = assistLoopFrames[assistLoopIndex];
      if (svg && frame) updateAssistFigure(svg, frame, { animate: false });
      stopAssistLoop();
    } else {
      resumeAssistLoop();
    }
  });
  body.querySelector('#assist-mouth-prev')?.addEventListener('click', () => {
    if (assistMouthIndex > 0) {
      assistMouthIndex -= 1;
      assistPaused = false;
      paintAssistMouth();
    }
  });
  body.querySelector('#assist-mouth-done')?.addEventListener('click', () => {
    const total = exercises.length;
    if (assistMouthIndex + 1 >= total) {
      assistMouthDone = true;
      assistMouthIndex = total;
    } else {
      assistMouthIndex += 1;
    }
    assistPaused = false;
    paintAssistMouth();
  });
}

function renderAssist({ tab = 'tricks', soundId = null, fromSound = null, fromDaily = false, preserveTrickState = false } = {}) {
  stopAssistPlayback();
  assistReturnSound = fromSound;
  if (!preserveTrickState) assistReturnDaily = Boolean(fromDaily);
  assistTab = tab === 'mouth' ? 'mouth' : 'tricks';
  const sounds = assistSoundList();
  if (!preserveTrickState) {
    assistTool = '';
    assistPaused = false;
    if (soundId && state.library.assist.sounds[soundId]) {
      assistSoundId = soundId;
      assistTrickIndex = 0;
      assistStepIndex = null;
      assistPresetId = null;
    } else if (!fromSound) {
      assistSoundId = assistFirstInitialId(sounds);
      assistTrickIndex = 0;
      assistStepIndex = null;
      assistTricksMobileDetail = false;
      assistPresetId = null;
    }
  } else if (!assistSoundId || !state.library.assist.sounds[assistSoundId]) {
    assistSoundId = soundId && state.library.assist.sounds[soundId]
      ? soundId
      : (assistFirstInitialId(sounds));
  }
  if (soundId && state.library.assist.sounds[soundId]) assistTricksMobileDetail = true;
  const back = fromSound ? 'assist-sound' : 'home';
  setView('assist', `<section class="page assist-page">
    ${pageHeader('发音辅助', back)}
    <div class="assist-tabs" role="tablist">
      <button type="button" role="tab" data-assist-tab="tricks" aria-selected="${assistTab === 'tricks'}">发音妙招</button>
      <button type="button" role="tab" data-assist-tab="mouth" aria-selected="${assistTab === 'mouth'}">口部练习</button>
    </div>
    <div id="assist-body"></div>
    ${assistReturnDaily ? '<button type="button" class="primary wide" id="assist-return-daily">回到每日小测</button>' : ''}
    <p class="note">${esc(state.library.assist.disclaimer)}</p>
  </section>`);
  const leaveAssist = () => {
    stopAssistPlayback();
    assistMouthIndex = 0;
    assistMouthDone = false;
    assistTricksMobileDetail = false;
    assistPaused = false;
    if (assistReturnDaily && typeof renderDailyPractice === 'function') renderDailyPractice();
    else if (assistReturnSound) renderSound(assistReturnSound);
    else renderHome();
  };
  on('#page-back', leaveAssist);
  on('#assist-return-daily', leaveAssist);
  app.querySelectorAll('[data-assist-tab]').forEach((button) => {
    button.onclick = () => renderAssist({
      tab: button.dataset.assistTab,
      soundId: assistSoundId,
      fromSound: assistReturnSound,
      preserveTrickState: true,
    });
  });
  if (assistTab === 'mouth') paintAssistMouth();
  else paintAssistTricks();
}
