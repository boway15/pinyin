// Side-view articulation diagrams. The face points to the left.
const tongueShapes = {
  closed: 'M91 157 C111 143 151 139 181 145 C207 149 220 165 215 193 L139 185 C111 181 94 171 91 157Z',
  teeth: 'M91 157 C111 143 151 139 181 145 C207 149 220 165 215 193 L139 185 C111 181 94 171 91 157Z',
  front: 'M91 124 C99 113 111 122 126 133 C151 146 181 140 202 149 C220 158 222 178 215 194 L139 185 C108 179 89 151 91 124Z',
  back: 'M91 166 C112 164 132 153 153 137 C174 119 190 105 207 108 C224 112 228 145 216 194 L139 185 C112 181 94 176 91 166Z',
  smile: 'M91 165 C96 139 115 116 139 111 C163 108 180 126 199 140 C220 154 224 176 215 194 L139 185 C112 181 94 176 91 165Z',
  curl: 'M119 113 C105 111 96 124 96 139 C96 164 113 181 139 185 L215 194 C224 173 218 153 201 145 C178 135 153 143 137 134 C126 128 132 115 119 113Z',
  flat: 'M90 153 C104 137 128 137 151 143 C178 148 201 143 213 155 C224 167 221 183 215 194 L139 185 C111 181 91 170 90 153Z',
  open: 'M91 170 C115 159 151 157 181 160 C207 162 220 173 215 194 L139 188 C111 185 94 181 91 170Z',
  round: 'M91 166 C113 158 139 151 160 139 C181 126 201 128 213 143 C224 159 222 180 215 194 L139 185 C112 181 94 176 91 166Z',
};
const contactPoints = {
  front: [96, 120], back: [207, 108], smile: [139, 111],
  curl: [119, 113], flat: [94, 145], open: [151, 160], round: [190, 132],
};

function articulationSvg(soundId) {
  const guide = state.library.guides[soundId];
  const visual = guide.visual;
  const nasal = ['m', 'n'].includes(soundId) || /n$|ng$/.test(soundId);
  const aspirated = ['p', 't', 'k', 'q', 'ch', 'c', 'h', 'f', 'x', 's', 'sh'].includes(soundId);
  const point = contactPoints[visual];
  let lips;
  if (visual === 'closed') {
    lips = '<path d="M-25 0 Q-12 -15 0 -7 Q12 -15 25 0 Q12 15 0 13 Q-12 15 -25 0Z" fill="#c98265"/><path d="M-24 0 Q0 4 24 0" fill="none" stroke="#68432f" stroke-width="3"/>';
  } else if (visual === 'teeth') {
    lips = '<path d="M-26 -2 Q0 -20 26 -2 Q0 24 -26 -2Z" fill="#c98265"/><path d="M-17 -5 H17 V5 H-17Z" fill="#fff9e9" stroke="#8b6b48"/><path d="M-6 -5V5 M5 -5V5" stroke="#bca985"/>';
  } else if (visual === 'round') {
    const small = ['u', 'v', 'vn'].includes(soundId);
    lips = `<ellipse rx="${small ? 16 : 22}" ry="${small ? 16 : 23}" fill="#c98265"/><ellipse rx="${small ? 7 : 12}" ry="${small ? 7 : 13}" fill="#68432f"/>`;
  } else if (visual === 'smile') {
    lips = '<path d="M-29 -5 Q0 0 29 -5 Q20 20 0 20 Q-20 20 -29 -5Z" fill="#c98265"/><path d="M-19 -1 Q0 3 19 -1 Q12 9 0 9 Q-12 9 -19 -1Z" fill="#fff9e9"/>';
  } else if (visual === 'open') {
    lips = '<ellipse rx="24" ry="27" fill="#c98265"/><ellipse rx="16" ry="19" fill="#68432f"/><path d="M-13 10 Q0 0 13 10 Q0 23 -13 10Z" fill="#dc967b"/>';
  } else {
    lips = '<ellipse rx="27" ry="16" fill="#c98265"/><ellipse rx="19" ry="8" fill="#68432f"/><path d="M-16 -4 H16 V1 H-16Z" fill="#fff9e9"/>';
  }
  const lipPoint = visual === 'teeth' ? [70, 137] : [70, 151];
  const marker = point || lipPoint;
  return `<svg class="articulation" viewBox="0 0 320 240" role="img" aria-label="${esc(getSound(soundId).label)} 的发音口形和舌头位置示意图">
    <rect width="320" height="240" rx="22" fill="#f5efd9"/>
    <path d="M112 232 L113 207 C87 207 76 194 78 179 L65 171 C61 165 69 160 73 156 L62 148 C58 142 68 137 74 133 L43 124 C36 120 47 110 65 98 C73 87 70 66 80 49 C99 17 151 10 192 20 C250 33 277 77 269 130 C265 166 244 185 234 232Z" fill="#f0d3ad" stroke="#927050" stroke-width="3" stroke-linejoin="round"/>
    <path d="M119 65 Q130 58 141 65" fill="none" stroke="#684b33" stroke-width="4" stroke-linecap="round"/>
    <path d="M232 111 C251 105 253 143 235 145" fill="none" stroke="#b18c66" stroke-width="3" stroke-linecap="round"/>
    <path d="M57 119 C91 101 139 80 190 85 C224 88 237 108 234 139" fill="none" stroke="#d6ad83" stroke-width="12" stroke-linecap="round"/>
    <path d="M70 139 C99 119 143 101 190 102 C222 102 233 119 232 145 L228 207 L190 207 C190 190 175 190 143 187 C107 185 82 177 70 164 Z" fill="#76513e"/>
    <path d="M73 136 C103 115 145 99 190 100 C222 100 234 117 233 145" fill="none" stroke="#e7b994" stroke-width="7" stroke-linecap="round"/>
    <path class="diagram-tongue" d="${tongueShapes[visual] || tongueShapes.open}" fill="#df987c" stroke="#b96e55" stroke-width="2"/>
    <path d="M76 130 L91 127 L92 145 Q83 150 77 143Z" fill="#fff9e9"/>
    <path d="M76 166 L91 164 L94 178 L79 177Z" fill="#fff9e9"/>
    <path d="M64 143 Q73 132 80 137 L79 149 Q69 153 64 148Z" fill="#bd795d"/>
    <path d="M65 164 Q75 157 81 165 L80 177 Q69 178 65 170Z" fill="#bd795d"/>
    <circle class="diagram-pulse" cx="${marker[0]}" cy="${marker[1]}" r="10" fill="#f6d77e" opacity=".65"/>
    <circle cx="${marker[0]}" cy="${marker[1]}" r="4.5" fill="#fff3bd" stroke="#8c542e" stroke-width="1.5"/>
    ${nasal
      ? '<path class="diagram-air" d="M224 151 C231 112 215 87 185 85 C139 81 94 104 40 119 M49 110 L36 120 L51 127" fill="none" stroke="#596d38" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>'
      : `<path class="diagram-air" d="M57 153 H19 M29 ${aspirated ? 142 : 146} L17 153 L29 ${aspirated ? 164 : 160}" fill="none" stroke="#596d38" stroke-width="${aspirated ? 4.5 : 3}" stroke-linecap="round" stroke-linejoin="round"/>
         ${aspirated ? '<path class="diagram-air" d="M52 137 L28 132 M52 174 L28 180" fill="none" stroke="#596d38" stroke-width="3" stroke-linecap="round"/>' : ''}`}
    <g class="diagram-lips" transform="translate(270 190)"><circle r="43" fill="#fcf6e8" stroke="#e3d6bb" stroke-width="2"/>${lips}</g>
    <text x="157" y="173" text-anchor="middle" fill="#513626" font-size="15" font-weight="700">舌头</text>
    <text x="163" y="94" text-anchor="middle" fill="#684b33" font-size="13">上腭</text>
  </svg>`;
}

function guideHtml(soundId) {
  const sound = getSound(soundId);
  const guide = state.library.guides[soundId];
  return `<div class="guide-layout" data-guide-sound="${esc(soundId)}">
    <div class="guide-visual">${articulationSvg(soundId)}<span class="guide-stage-label" aria-live="polite">点每一步，看看嘴巴和舌头怎么动</span><span class="note">口形示意图 · 黄色圆点是要注意的位置</span></div>
    <div class="guide-copy">
      <div class="guide-example"><strong>${esc(sound.label)}</strong><span>${esc(guide.char)} <small>${esc(guide.pinyin)}</small></span></div>
      <ol class="guide-steps">${guide.steps.map((step, i) => `<li><button type="button" class="guide-step" data-guide-step="${i}">${esc(step)}</button></li>`).join('')}</ol>
      <div class="guide-audio">
        <button class="secondary" data-guide-play="${esc(guide.audioId)}" data-playing="demo">${icon('speaker')}听示范音</button>
        <button class="secondary" data-guide-tip="${esc(guide.tipId)}">${icon('speaker')}听讲解</button>
        <button class="text-btn" data-guide-stop hidden>停止讲解</button>
      </div>
      <details class="guide-parent"><summary>给家长的提示</summary><p class="note">${esc(guide.parent)}</p></details>
    </div>
  </div>`;
}

function bindGuide(container) {
  const layout = container.matches?.('.guide-layout') ? container : container.querySelector('.guide-layout');
  if (!layout) return;
  const soundId = layout.dataset.guideSound;
  container.querySelectorAll('[data-guide-play]').forEach((button) => {
    button.onclick = () => {
      unlockAudio();
      stopGuideAnimation(layout);
      playDemo(button.dataset.guidePlay, { repeats: 2 });
    };
  });
  container.querySelectorAll('[data-guide-tip]').forEach((button) => {
    button.onclick = () => {
      unlockAudio();
      playAnimatedGuide(layout, soundId);
    };
  });
  container.querySelectorAll('[data-guide-step]').forEach((button) => {
    button.onclick = () => {
      unlockAudio();
      playAnimatedGuide(layout, soundId, Number(button.dataset.guideStep), true);
    };
  });
  container.querySelectorAll('[data-guide-stop]').forEach((button) => {
    button.onclick = () => {
      stopAudio();
      stopGuideAnimation(layout);
    };
  });
}

function openGuide(soundId) {
  if (state.recording || state.requestingMic || state.uploading) return;
  stopAudio();
  const dialog = modal(`${soundLabel(getSound(soundId))} 怎么读`, `
    ${guideHtml(soundId)}
    <div class="dialog-footer"><button class="primary wide" id="guide-done">我知道了，继续练习</button></div>`);
  dialog.classList.add('guide-dialog');
  bindGuide(dialog);
  if (state.autoPlayDemo && !heardGuides().has(soundId)) {
    playAnimatedGuide(dialog.querySelector('.guide-layout'), soundId);
  }
  dialog.querySelector('#guide-done').onclick = () => dialog.close();
  const token = state.viewToken;
  dialog.addEventListener('close', () => {
    if (token !== state.viewToken) return;
    stopAudio();
    if (state.view === 'practice') scheduleAutoRecord(false);
  });
}

function renderSound(soundId, level = state.level) {
  const sound = getSound(soundId);
  if (!sound) return renderHome();
  state.homeKind = sound.kind;
  const list = level === 'syllable'
    ? (state.library.syllablePractice[soundId] || []).map((id) => items.get(id)).filter(Boolean)
    : state.library.words.filter((word) => word.sound === soundId);
  const resumeIndex = savedPracticeIndex(practiceProgressKey([soundId], level), list);
  const resumeWord = resumeIndex > 0 ? list[resumeIndex] : null;
  setView('sound', `<section class="page sound-page">
    ${pageHeader(soundLabel(sound), 'home')}
    <div class="panel guide-panel">
      <h2>学一学怎么发音</h2>
      ${guideHtml(soundId)}
      <button class="primary wide big-simple" id="sound-start">${icon('play')}${resumeWord ? `继续练习：${esc(resumeWord.level === 'syllable' ? resumeWord.speak : resumeWord.text)}` : state.limit === 0 ? `开始练习全部 ${list.length} 个` : `开始练习 ${Math.min(state.limit, list.length)} 个`}</button>
      ${resumeWord ? '<button class="secondary wide" id="sound-restart" style="margin-top:10px">从头开始练习</button>' : ''}
    </div>
    ${hospitalSoundHtml(soundId)}
    ${lessonsHtml(soundId, level)}
    <div class="panel">
      <div class="word-list-head">
        <h2>${level === 'syllable' ? '单字和音节' : '练习词语'} <span>${list.length} 个</span></h2>
        ${state.level === 'syllable' ? `<button class="text-btn" id="switch-word-level">${level === 'syllable' ? '看词语' : '看单字'}</button>` : ''}
      </div>
      <p class="note">点一个喜欢的词，就从它开始练习。</p>
      <div class="word-grid">
        ${list.map((word, i) => `<button class="word-choice tone-${i % 4}" data-word="${esc(word.id)}">
          <span class="word-choice-picture" aria-hidden="true">${esc(pictureFor(word))}</span>
          ${state.showPinyin ? `<span class="word-choice-pinyin">${highlightPinyin(word)}</span>` : ''}
          <span class="word-choice-text">${highlightWord(word, word.level === 'syllable' ? word.speak : word.text)}</span>
        </button>`).join('')}
      </div>
    </div>
  </section>`);
  bindBack();
  bindHospitalEntries('sound');
  bindGuide(app);
  bindLessons(soundId, level);
  updateLearningProgressUI();
  refreshLearningProgress();
  const lessonToken = state.viewToken;
  const lessonGuide = state.library.guides[soundId];
  if (lessonGuide && state.autoPlayDemo && !heardGuides().has(soundId)) {
    setTimeout(() => {
      if (lessonToken !== state.viewToken || state.view !== 'sound' || document.hidden
          || document.querySelector('dialog[open]') || state.playingRole || state.starting) return;
      const layout = app.querySelector('.guide-layout');
      if (layout && !layout.dataset.guideStarted) playAnimatedGuide(layout, soundId);
    }, 300);
  }
  if (lessonGuide) {
    setTimeout(async () => {
      for (const id of [lessonGuide.audioId, ...(lessonGuide.stepAudioIds || [lessonGuide.tipId])]) {
        if (lessonToken !== state.viewToken || state.view !== 'sound') break;
        try {
          cacheDemoAudio(await ensureDemo(id, false, true));
        } catch {
          break;
        }
      }
    }, 400);
  }
  on('#sound-start', () => startSession([soundId], [], [], level));
  on('#sound-restart', () => startSession([soundId], [], [], level, false, true));
  on('#switch-word-level', () => renderSound(soundId, level === 'syllable' ? 'word' : 'syllable'));
  app.querySelectorAll('[data-word]').forEach((button) => {
    button.onclick = () => {
      const index = list.findIndex((word) => word.id === button.dataset.word);
      const chosen = [];
      const count = state.limit === 0 ? list.length : Math.min(state.limit, list.length);
      for (let i = 0; i < count; i++) chosen.push(list[(index + i) % list.length].id);
      startSession([soundId], [], chosen, level, false, false, { sequential: true, wrap: true });
    };
  });
}

async function toAssessmentWav(blob) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const Context = window.AudioContext || window.webkitAudioContext;
  let context;
  let realtime = false;
  try {
    if (Offline) context = new Offline(1, 1, 16000);
  } catch { /* Fall back to a regular audio context. */ }
  if (!context) {
    if (!Context) throw new Error('当前浏览器不支持录音评分');
    context = new Context();
    realtime = true;
  }
  try {
    const data = await blob.arrayBuffer();
    const decoded = await new Promise((resolve, reject) => {
      const promise = context.decodeAudioData(data, resolve, reject);
      if (promise && promise.catch) promise.catch(reject);
    });
    const length = Math.max(1, Math.min(16000 * 30, Math.ceil(decoded.duration * 16000)));
    let samples;
    if (decoded.sampleRate === 16000) {
      samples = new Float32Array(length);
      for (let c = 0; c < decoded.numberOfChannels; c++) {
        const channel = decoded.getChannelData(c);
        for (let i = 0; i < Math.min(length, channel.length); i++) samples[i] += channel[i] / decoded.numberOfChannels;
      }
    } else if (Offline) {
      const offline = new Offline(1, length, 16000);
      const source = offline.createBufferSource();
      source.buffer = decoded;
      source.connect(offline.destination);
      source.start(0);
      samples = (await offline.startRendering()).getChannelData(0);
    } else {
      throw new Error('无法转换这段录音');
    }
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const write = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
    write(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); write(8, 'WAVE');
    write(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    write(36, 'data'); view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
      const sample = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
    }
    return new Blob([buffer], { type: 'audio/wav' });
  } finally {
    if (realtime) context.close().catch(() => {});
  }
}

async function requestAssessment(attempt) {
  const query = new URLSearchParams({ audio: attempt.audioUrl.split('?')[0], stored: '1' });
  try {
    return await api(`/api/attempts/${attempt.id}/assess?${query}`, { method: 'POST' });
  } catch (error) {
    if (error.status !== 415) throw error;
  }
  let blob = attempt.blob;
  if (!blob) {
    const response = await fetch(attempt.audioUrl);
    if (!response.ok) throw new Error('没有找到这次录音');
    blob = await response.blob();
  }
  const wav = await toAssessmentWav(blob);
  query.delete('stored');
  return api(`/api/attempts/${attempt.id}/assess?${query}`, {
    method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav,
  });
}

function assessmentHtml(attempt) {
  if (attempt.assessing) return '<div class="assessment pending"><span class="listening-dot">👂</span>正在仔细听你的发音…</div>';
  const result = attempt.assessment;
  if (!result) {
    return `<div class="assessment pending">${attempt.assessError ? `<span>${esc(attempt.assessError)}</span>` : ''}
      <button class="text-btn" id="retry-assess">${attempt.assessError ? '重新评分' : '看看读得准不准'}</button></div>`;
  }
  if (result.noSpeech) {
    return `<div class="assessment"><p class="assessment-feedback">${esc(result.feedback)}</p></div>`;
  }
  const stars = result.score >= 90 ? 3 : result.score >= 70 ? 2 : result.score >= 40 ? 1 : 0;
  return `<div class="assessment">
    <div class="assessment-head">
      <span class="assessment-stars" aria-label="${stars} 颗星">${'★'.repeat(stars)}<span>${'★'.repeat(3 - stars)}</span></span>
      <strong>${esc(result.score)}<small> 分</small></strong>
    </div>
    <div class="assessment-chars">${(result.details || []).map((d) => `
      <span class="assess-char ${esc(d.status)}"><small>${esc(d.pinyin)}</small><b>${esc(d.char)}</b>
        <small>${d.status === 'good' ? '✓ 清楚' : d.heard ? `听到 ${esc(d.heardPinyin)}` : '没听清'}</small></span>`).join('')}</div>
    <p class="assessment-feedback">${esc(result.feedback)}</p>
    ${result.tone && result.tone.message && result.tone.message !== result.feedback ? `<p class="assessment-note">${esc(result.tone.message)}</p>` : ''}
    ${(result.issues || []).length ? `<div class="h-live-issues"><strong>需要注意</strong><ul>${result.issues.slice(0, 3).map((issue) => `<li>${esc(issue.text)}</li>`).join('')}</ul>${result.issues.length > 3 ? `<details><summary>还有 ${result.issues.length - 3} 项</summary><ul>${result.issues.slice(3).map((issue) => `<li>${esc(issue.text)}</li>`).join('')}</ul></details>` : ''}</div>` : ''}
    <p class="assessment-note">听到的是：${esc(result.recognized || '未识别')} · ${result.provider === 'local' ? '本地识别' : '大模型评分'}，仅供参考</p>
    ${result.warning ? `<p class="assessment-note">${esc(result.warning)}</p>` : ''}
  </div>`;
}

async function assessAttempt(attempt) {
  if (!attempt || attempt.assessing) return;
  attempt.assessing = true;
  attempt.assessError = '';
  const interaction = practiceInteraction;
  const token = state.viewToken;
  const session = state.session;
  attempt.assessAudioToken = audioToken;
  const refresh = () => {
    if (state.view !== 'practice' || currentAttempt() !== attempt || state.recording || state.requestingMic || state.uploading) return;
    const container = $('#assessment');
    if (container) {
      container.innerHTML = assessmentHtml(attempt);
      on('#retry-assess', () => assessAttempt(attempt));
    }
  };
  refresh();
  try {
    attempt.assessment = await requestAssessment(attempt);
    if (token === state.viewToken && !savingMark) attempt.rewarded = false;
    if (state.session === session && session) {
      const index = session.words.findIndex((_, i) => state.attemptsByIndex[i] === attempt);
      if (index >= 0 && attempt.assessment && !isGoodResult(attempt.assessment)) {
        state.previouslyDifficult ||= new Set();
        state.previouslyDifficult.add(index);
      }
    }
  } catch (error) {
    attempt.assessError = error.name === 'EncodingError' ? '这段录音暂时无法识别，可以再说一次。' : error.message;
  } finally {
    attempt.assessing = false;
    refresh();
    if (state.view === 'done' && Object.values(state.attemptsByIndex).includes(attempt)) {
      renderDone(true);
    } else if (attempt.assessment && !attempt.assessError && token === state.viewToken) {
      afterPracticeAssessment(attempt, interaction === practiceInteraction);
    } else if (attempt.assessError && token === state.viewToken) {
      rewardAssessment(attempt);
    }
  }
}

async function renderAssessmentSettings() {
  const config = await api('/api/assessment/settings');
  if (config.readOnly) {
    setView('assessment-settings', `<section class="page">${pageHeader('发音评分设置')}<div class="panel"><p>评分方式由管理员统一设置。</p><p class="note">${familyState?.family.cloudConsent ? '你已允许使用云端评测。' : '你尚未开启云端评测，录音将使用服务器本地识别。'}可以在孩子、账号与隐私中修改。</p><button class="secondary" id="assessment-privacy">隐私设置</button></div></section>`);
    bindBack();
    on('#assessment-privacy', () => renderFamily());
    return;
  }
  setView('assessment-settings', `<section class="page">
    ${pageHeader('发音评分设置')}
    <form class="panel" id="assessment-form">
      <label class="setting"><span>评分方式</span>
        <select id="assess-provider">
          <option value="local">本地语音识别</option>
          <option value="gemini">Google Gemini</option>
          <option value="openai">其他支持音频的大模型</option>
        </select>
      </label>
      <p class="note" id="assess-description"></p>
      <div id="cloud-fields">
        <div id="base-url-field"><label for="assess-base">接口地址</label>
          <input class="text-input" id="assess-base" type="url" placeholder="https://api.openai.com/v1" value="${esc(config.baseUrl)}"></div>
        <label for="assess-model">模型名称</label>
        <input class="text-input" id="assess-model" type="text" value="${esc(config.model)}" autocomplete="off">
        <label for="assess-key">API 密钥</label>
        <input class="text-input" id="assess-key" type="password" autocomplete="new-password" placeholder="${config.hasKey ? '已保存，不修改可留空' : '填写 API 密钥'}">
      </div>
      <button class="primary wide" type="submit">保存设置</button>
      <p class="note" id="assess-save-note" role="status"></p>
    </form>
  </section>`);
  bindBack();
  const provider = $('#assess-provider');
  provider.value = config.provider;
  const update = () => {
    const value = provider.value;
    $('#cloud-fields').hidden = value === 'local';
    $('#base-url-field').hidden = value !== 'openai';
    $('#assess-description').textContent = value === 'local'
      ? `录音在这台电脑上识别，不需要联网。${config.localAvailable ? '' : '本地识别模型尚未安装。'}自动评分比较孩子读出的声母和韵母，结果仅供参考。`
      : '使用大模型时，孩子的录音会发送到所选服务。请选择支持音频输入的模型；连接失败时会自动改用本地识别。';
    $('#assess-model').placeholder = value === 'gemini' ? '例如 gemini-2.5-flash' : '例如 gpt-4o-audio-preview';
  };
  provider.onchange = () => {
    $('#assess-model').value = provider.value === config.provider ? config.model : (provider.value === 'gemini' ? 'gemini-2.5-flash' : '');
    $('#assess-key').value = '';
    update();
  };
  update();
  on('#assessment-form', async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('[type=submit]');
    button.disabled = true;
    try {
      const saved = await post('/api/assessment/settings', {
        provider: provider.value,
        model: $('#assess-model').value.trim(),
        baseUrl: $('#assess-base').value.trim(),
        apiKey: $('#assess-key').value.trim(),
      });
      Object.assign(config, saved);
      $('#assess-key').value = '';
      $('#assess-key').placeholder = saved.hasKey ? '已保存，不修改可留空' : '填写 API 密钥';
      $('#assess-save-note').textContent = '已保存。';
    } catch (error) {
      $('#assess-save-note').textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }, 'submit');
}
