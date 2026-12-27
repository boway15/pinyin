// Hospital worksheets keep their original order and separate practice progress.
let hospitalPositions = {};
let hospitalSaveQueue = Promise.resolve();
let hospitalPendingSaves = 0;
let hospitalVersion = 0;
let hospitalOrigin = 'home';

function hospitalSheet(sound) {
  return state.library?.hospital?.find((s) => s.sound === sound);
}
function hospitalList(sound, scope = 'all') {
  const sheet = hospitalSheet(sound);
  if (!sheet) return [];
  const ids = scope === 'all' ? sheet.sections.flatMap((s) => s.ids)
    : scope === 'focus' ? sheet.focus
    : sheet.sections.find((s) => s.id === scope)?.ids || [];
  return ids.map((id) => items.get(id)).filter(Boolean);
}
function hospitalSaved(sound, scope = 'all') {
  return hospitalPositions[sound]?.[scope] || null;
}
function hospitalResumeIndex(sound, scope = 'all') {
  const saved = hospitalSaved(sound, scope);
  if (!saved?.wordId) return 0;
  return Math.max(0, hospitalList(sound, scope).findIndex((w) => w.id === saved.wordId));
}
function hospitalScopeTitle(sound, scope) {
  if (scope === 'all') return '整张练习单';
  if (scope === 'focus') return '原单标记的字';
  return hospitalSheet(sound)?.sections.find((s) => s.id === scope)?.title || '';
}
function hospitalCounts(list) {
  let practiced = 0;
  let good = 0;
  for (const w of list) {
    const status = learningProgress.items[w.id];
    if (status === 'good' || status === 'review') practiced++;
    if (status === 'good') good++;
  }
  return { practiced, good };
}
function hospitalCountText(sound, scope = 'all') {
  const list = hospitalList(sound, scope);
  const { practiced, good } = hospitalCounts(list);
  return `已练 ${practiced}/${list.length} · 读得清楚 ${good}`;
}

function hospitalHomeHtml() {
  const sheets = state.library.hospital || [];
  if (!sheets.length) return '';
  return `<div class="hospital-home">
    <div class="hospital-home-copy"><strong>📋 医院练习单</strong><span>按照原单顺序，从单字练到词语</span></div>
    <div class="hospital-home-sounds">${sheets.map((s, i) => `<button class="hospital-home-sound tone-${i % 4}" data-hospital-open="${esc(s.sound)}" aria-label="打开声母 ${esc(s.sound)} 的医院练习单">
      <strong>${esc(s.sound)}</strong><small data-hospital-mini="${esc(s.sound)}">${hospitalCounts(hospitalList(s.sound)).practiced}/${hospitalList(s.sound).length}</small>
    </button>`).join('')}</div>
  </div>`;
}
function hospitalSoundHtml(sound) {
  if (!hospitalSheet(sound)) return '';
  return `<div class="hospital-home hospital-sound-entry">
    <div class="hospital-home-copy"><strong>📋 ${esc(sound)} 的医院练习单</strong><span data-hospital-count="${esc(sound)}" data-hospital-scope="all">${hospitalCountText(sound)}</span></div>
    <button class="secondary" data-hospital-open="${esc(sound)}">打开练习单</button>
  </div>`;
}
function bindHospitalEntries(origin = 'home') {
  app.querySelectorAll('[data-hospital-open]').forEach((b) => {
    b.onclick = () => {
      hospitalOrigin = origin;
      renderHospital(b.dataset.hospitalOpen);
    };
  });
}

function hospitalMainAction(sound) {
  const positions = hospitalPositions[sound] || {};
  let scope = positions.lastScope || 'all';
  if (!hospitalSaved(sound, scope)?.wordId || !hospitalList(sound, scope).length) scope = 'all';
  const list = hospitalList(sound, scope);
  const saved = hospitalSaved(sound, scope);
  const index = hospitalResumeIndex(sound, scope);
  const word = list[index];
  const resume = Boolean(saved?.wordId && word);
  return {
    scope,
    wordId: word?.id,
    label: resume ? `继续练习：${word.text}` : saved?.completed ? '从头再练整张练习单' : '从第一个字开始练习',
    note: resume ? `上次练到：${hospitalScopeTitle(sound, scope)}` : '',
  };
}
function hospitalActionsHtml(sound) {
  const list = hospitalList(sound);
  const sheet = hospitalSheet(sound);
  const main = hospitalMainAction(sound);
  const review = list.filter((w) => learningProgress.items[w.id] === 'review');
  const hasProgress = Boolean(hospitalPositions[sound]);
  return `<div class="hospital-overview-head">
      <h2>按原单顺序练习</h2>
      <span class="note" data-hospital-count="${esc(sound)}" data-hospital-scope="all">${hospitalCountText(sound)}</span>
    </div>
    <p class="note">先练单字，再练双字词和三字词。${state.limit ? `每组 ${state.limit} 个，` : ''}可以随时休息，下次接着练。</p>
    <div class="hospital-meter" aria-hidden="true"><span style="width:${list.length ? Math.round(hospitalCounts(list).practiced / list.length * 100) : 0}%"></span></div>
    ${main.note ? `<p class="note hospital-resume-note">${esc(main.note)}</p>` : ''}
    <div class="hospital-actions">
      <button class="primary" id="hospital-start">${icon('play')}${esc(main.label)}</button>
      ${hasProgress ? `<button class="secondary" id="hospital-restart">${icon('repeat')}从头开始</button>` : ''}
      ${review.length ? `<button class="secondary" id="hospital-review">复习需要再练的 ${review.length} 个</button>` : ''}
      ${sheet.focus.length ? `<button class="secondary" id="hospital-focus">练习原单标记的 ${sheet.focus.length} 个字</button>` : ''}
    </div>
    ${sheet.focus.length ? '<p class="note hospital-focus-note">标有「原单标记」的字，是纸质练习单上做了标记的字。</p>' : ''}`;
}

function renderHospital(sound) {
  const sheet = hospitalSheet(sound);
  if (!sheet) return renderHome();
  setView('hospital', `<section class="page hospital-page" data-hospital-page="${esc(sound)}">
    ${pageHeader(`声母 ${sound} · 医院练习单`, 'home')}
    <div class="tabs hospital-tabs" role="tablist" aria-label="选择医院练习单">
      ${state.library.hospital.map((s) => `<button role="tab" aria-selected="${s.sound === sound}" class="tab ${s.sound === sound ? 'active' : ''}" data-hospital-tab="${esc(s.sound)}">${esc(s.sound)}</button>`).join('')}
    </div>
    <div class="panel" id="hospital-overview">${hospitalActionsHtml(sound)}</div>
    <nav class="hospital-jump" aria-label="跳到练习单的某一部分">
      ${sheet.sections.map((s, i) => `<button class="secondary" data-hospital-jump="${esc(s.id)}">${i + 1}. ${esc(s.title.replace('目标音在', ''))}</button>`).join('')}
    </nav>
    <p class="note">点一个字或词，就从它开始，练习到这一部分结束。</p>
    ${sheet.sections.map((s, i) => {
      const list = hospitalList(sound, s.id);
      return `<div class="panel hospital-section" id="hospital-section-${esc(s.id)}">
        <div class="hospital-section-head">
          <div><h2>${i + 1}. ${esc(s.title)}</h2><span class="note" data-hospital-count="${esc(sound)}" data-hospital-scope="${esc(s.id)}">${hospitalCountText(sound, s.id)}</span></div>
          <button class="secondary" data-hospital-section="${esc(s.id)}">${hospitalSaved(sound, s.id)?.wordId ? '继续这一部分' : '练习这一部分'}</button>
        </div>
        <div class="hospital-grid">${list.map((w) => `<button class="word-choice hospital-word tone-${i % 4}" data-word="${esc(w.id)}" data-hospital-word="${esc(w.id)}">
          <span class="hospital-number">${w.hospitalOrder}</span>
          ${state.showPinyin ? `<span class="word-choice-pinyin">${highlightPinyin(w)}</span>` : ''}
          <span class="word-choice-text">${highlightWord(w, w.text)}</span>
          ${w.hospitalFocus ? '<span class="hospital-focus">原单标记</span>' : ''}
          ${w.text === 'K' ? '<span class="hospital-focus">声母示范</span>' : ''}
        </button>`).join('')}</div>
      </div>`;
    }).join('')}
  </section>`);
  on('#page-back', () => hospitalOrigin === 'sound' ? renderSound(sound) : renderHome());
  app.querySelectorAll('[data-hospital-tab]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.hospitalTab !== sound) renderHospital(b.dataset.hospitalTab);
    };
  });
  app.querySelectorAll('[data-hospital-jump]').forEach((b) => {
    b.onclick = () => document.getElementById(`hospital-section-${b.dataset.hospitalJump}`)?.scrollIntoView({ block: 'start' });
  });
  app.querySelectorAll('[data-hospital-word]').forEach((b) => {
    b.onclick = () => {
      const word = items.get(b.dataset.hospitalWord);
      if (word) startHospital(sound, word.hospitalSection, word.id);
    };
  });
  updateHospitalUI();
  refreshLearningProgress();
}

function updateHospitalUI() {
  document.querySelectorAll('[data-hospital-mini]').forEach((el) => {
    const list = hospitalList(el.dataset.hospitalMini);
    el.textContent = `${hospitalCounts(list).practiced}/${list.length}`;
  });
  document.querySelectorAll('[data-hospital-count]').forEach((el) => {
    el.textContent = hospitalCountText(el.dataset.hospitalCount, el.dataset.hospitalScope);
  });
  const page = document.querySelector('[data-hospital-page]');
  if (!page || state.view !== 'hospital') return;
  const sound = page.dataset.hospitalPage;
  const overview = document.querySelector('#hospital-overview');
  if (overview) overview.innerHTML = hospitalActionsHtml(sound);
  on('#hospital-start', () => {
    const main = hospitalMainAction(sound);
    startHospital(sound, main.scope, main.wordId);
  });
  on('#hospital-restart', () => startHospital(sound, 'all', hospitalList(sound)[0]?.id));
  on('#hospital-review', () => startHospitalReview(sound, hospitalList(sound).filter((w) => learningProgress.items[w.id] === 'review').map((w) => w.id)));
  on('#hospital-focus', () => {
    const list = hospitalList(sound, 'focus');
    startHospital(sound, 'focus', list[hospitalResumeIndex(sound, 'focus')]?.id);
  });
  page.querySelectorAll('[data-hospital-section]').forEach((b) => {
    const scope = b.dataset.hospitalSection;
    const list = hospitalList(sound, scope);
    b.textContent = hospitalSaved(sound, scope)?.wordId ? '继续这一部分' : '练习这一部分';
    b.onclick = () => startHospital(sound, scope, list[hospitalResumeIndex(sound, scope)]?.id);
  });
  const main = hospitalMainAction(sound);
  const current = hospitalSaved(sound, main.scope)?.wordId;
  page.querySelectorAll('[data-hospital-word]').forEach((b) => {
    b.classList.toggle('hospital-current', b.dataset.hospitalWord === current);
  });
}

function startHospital(sound, scope = 'all', wordId = null) {
  const list = hospitalList(sound, scope);
  if (!list.length) return;
  const start = wordId ? list.findIndex((w) => w.id === wordId) : hospitalResumeIndex(sound, scope);
  if (start < 0) return;
  const end = state.limit === 0 ? list.length : Math.min(list.length, start + state.limit);
  return startSession([sound], [], list.slice(start, end).map((w) => w.id), 'word', false, false, {
    type: 'hospital', soundId: sound, scope,
    nextWordId: end < list.length ? list[end].id : null,
    remaining: list.length - end,
  });
}
function startHospitalReview(sound, ids) {
  if (!ids.length) return;
  const size = state.limit === 0 ? ids.length : state.limit;
  return startSession([sound], [], ids.slice(0, size), 'word', true, false, {
    type: 'hospital-review', soundId: sound, remaining: ids.slice(size),
  });
}

function writeHospitalPosition(sound, scope, wordId) {
  const previous = hospitalPositions[sound] || {};
  const old = previous[scope];
  if (old && old.wordId === wordId && previous.lastScope === scope) return;
  hospitalPositions[sound] = {
    ...previous,
    [scope]: { wordId, completed: wordId === null },
    lastScope: scope,
  };
  hospitalVersion++;
  hospitalPendingSaves++;
  hospitalSaveQueue = hospitalSaveQueue.catch(() => {}).then(async () => {
    try {
      await post('/api/hospital/progress', { sound, scope, wordId });
    } catch {
      toast('练习位置暂时没有保存，请检查网络连接。');
    } finally {
      hospitalPendingSaves--;
    }
  });
}
function saveHospitalProgress(finished = false) {
  const plan = state.sessionPlan;
  if (plan?.type !== 'hospital' || !state.session) return;
  const word = currentWord();
  if (!word) return;
  if (finished) {
    writeHospitalPosition(plan.soundId, plan.scope, plan.nextWordId || null);
    return;
  }
  const completed = Boolean(currentAttempt() || state.marksByIndex[state.index]);
  const next = state.session.words[state.index + 1];
  if (completed && !next) {
    writeHospitalPosition(plan.soundId, plan.scope, plan.nextWordId || null);
  } else {
    writeHospitalPosition(plan.soundId, plan.scope, (completed && next ? next : word).id);
  }
}

function hospitalNextSection(plan) {
  const sheet = hospitalSheet(plan.soundId);
  if (!sheet) return null;
  const index = sheet.sections.findIndex((s) => s.id === plan.scope);
  return index >= 0 ? sheet.sections[index + 1] || null : null;
}
function hospitalDoneHtml(plan) {
  let message;
  let label;
  if (plan.type === 'hospital-review') {
    if (plan.remaining?.length) {
      message = `还有 ${plan.remaining.length} 个需要复习，可以稍后再练。`;
      label = '继续复习';
    } else {
      message = '这一组复习完成啦！可以返回医院练习单继续练习。';
      label = '返回医院练习单';
    }
  } else if (plan.nextWordId) {
    message = `这一组练完了，后面还有 ${plan.remaining} 个。想继续，还是休息一下？`;
    label = '继续下一组';
  } else {
    const next = hospitalNextSection(plan);
    if (next) {
      message = `这一部分练完啦！下一部分是「${next.title}」。`;
      label = '继续下一部分';
    } else {
      message = `${hospitalScopeTitle(plan.soundId, plan.scope)}练完啦！可以休息一下，也可以再练一遍。`;
      label = '从头再练';
    }
  }
  return `<div class="round-choice"><p>${esc(message)}</p><div class="round-choice-actions"><button class="primary" id="hospital-next">${icon('play')}${esc(label)}</button><button class="secondary" id="hospital-rest">🐰 休息一下</button></div></div>`;
}
function bindHospitalDone() {
  const plan = state.sessionPlan;
  if (!plan || !['hospital', 'hospital-review'].includes(plan.type)) return;
  on('#hospital-rest', () => renderHospital(plan.soundId));
  on('#hospital-next', () => {
    if (plan.type === 'hospital-review') {
      if (plan.remaining?.length) startHospitalReview(plan.soundId, plan.remaining);
      else renderHospital(plan.soundId);
    } else if (plan.nextWordId) {
      startHospital(plan.soundId, plan.scope, plan.nextWordId);
    } else {
      const next = hospitalNextSection(plan);
      const scope = next ? next.id : plan.scope;
      startHospital(plan.soundId, scope, hospitalList(plan.soundId, scope)[0]?.id);
    }
  });
}
