// Regular sound practice uses the same sectioned list as hospital worksheets.
const SOUND_SHEET_SIZES = [8, 16];

function soundSheetLimit() {
  return SOUND_SHEET_SIZES.includes(state.sheetLimit) ? state.sheetLimit : 8;
}
function soundSheetText(word) {
  return word?.level === 'syllable' ? word.speak : word?.text || '';
}
function soundSheetChars(word) {
  return [...soundSheetText(word)];
}
function soundSheetTarget(word) {
  if (!word || word.level === 'syllable') return 0;
  return Number.isInteger(word.targetIndex) ? word.targetIndex : soundSheetChars(word).indexOf(word.mark);
}
function soundSheetProgressKey(soundId, scope) {
  return JSON.stringify(['sheet', soundId, scope]);
}
function soundSheetLastKey(soundId) {
  return JSON.stringify(['sheet-last', soundId]);
}
function soundSheetSaved(soundId, scope) {
  return readPracticeProgress()[soundSheetProgressKey(soundId, scope)] || null;
}
function soundSheetLastScope(soundId) {
  return readPracticeProgress()[soundSheetLastKey(soundId)]?.scope || '';
}
function writeSoundSheetPosition(soundId, scope, wordId) {
  writePracticeProgress(soundSheetProgressKey(soundId, scope), wordId ? { wordId } : { completed: true });
  writePracticeProgress(soundSheetLastKey(soundId), { scope });
}

function soundSheetWords(soundId) {
  return (state.library.words || []).filter((word) => word.sound === soundId);
}
function soundSheetSingles(soundId) {
  return (state.library.syllables || []).filter((item) => item.sound === soundId);
}
function pushSheetSection(sections, id, title, items) {
  if (items.length) sections.push({ id, title, items });
}
function soundSheetTitle(title) {
  return String(title || '').replace('目标音在', '');
}
function curatedSheet(soundId) {
  return state.library.hospital?.find((sheet) => sheet.sound === soundId) || null;
}
function soundSheetSections(soundId) {
  const curated = curatedSheet(soundId);
  if (curated) {
    return curated.sections.map((section) => ({
      id: section.id,
      title: soundSheetTitle(section.title),
      items: section.ids.map((id) => items.get(id)).filter(Boolean),
    })).filter((section) => section.items.length);
  }
  const sections = [];
  pushSheetSection(sections, 'single', '单字', soundSheetSingles(soundId));

  const words = soundSheetWords(soundId);
  const two = words.filter((word) => soundSheetChars(word).length === 2);
  const twoInitial = two.filter((word) => soundSheetTarget(word) === 0);
  const twoOther = two.filter((word) => soundSheetTarget(word) !== 0);
  if (twoInitial.length && twoOther.length) {
    pushSheetSection(sections, 'two-initial', '双字词 · 词首', twoInitial);
    pushSheetSection(sections, 'two-other', '双字词 · 词尾', twoOther);
  } else {
    pushSheetSection(sections, 'two', '双字词', two);
  }

  const three = words.filter((word) => soundSheetChars(word).length === 3);
  const threeGroups = [
    ['three-initial', '三字词 · 词首', three.filter((word) => soundSheetTarget(word) === 0)],
    ['three-middle', '三字词 · 中间', three.filter((word) => soundSheetTarget(word) === 1)],
    ['three-final', '三字词 · 词尾', three.filter((word) => soundSheetTarget(word) >= 2)],
  ].filter(([, , items]) => items.length);
  if (threeGroups.length > 1) {
    for (const [id, title, items] of threeGroups) pushSheetSection(sections, id, title, items);
  } else {
    pushSheetSection(sections, 'three', '三字词', three);
  }

  pushSheetSection(sections, 'other', '其他词语', words.filter((word) => soundSheetChars(word).length > 3));
  return sections;
}
function soundSheetList(soundId, scope = 'all') {
  const sections = soundSheetSections(soundId);
  if (scope === 'all') return sections.flatMap((section) => section.items);
  return sections.find((section) => section.id === scope)?.items || [];
}
function soundSheetSection(soundId, scope) {
  return soundSheetSections(soundId).find((section) => section.id === scope) || null;
}
function soundSheetResumeIndex(soundId, scope) {
  const saved = soundSheetSaved(soundId, scope);
  if (!saved?.wordId) return 0;
  return Math.max(0, soundSheetList(soundId, scope).findIndex((word) => word.id === saved.wordId));
}
function soundSheetCounts(list) {
  let practiced = 0;
  let good = 0;
  for (const word of list) {
    const status = learningProgress.items[word.id];
    if (status === 'good' || status === 'review') practiced++;
    if (status === 'good') good++;
  }
  return { practiced, good };
}
function soundSheetCountText(soundId, scope = 'all') {
  const list = soundSheetList(soundId, scope);
  const { practiced, good } = soundSheetCounts(list);
  return `已练 ${practiced}/${list.length} · 读得清楚 ${good}`;
}
function soundSheetScopeTitle(soundId, scope) {
  if (scope === 'all') return '全部练习';
  return soundSheetSection(soundId, scope)?.title || '';
}
function soundSheetLevel(list) {
  return list.length && list.every((word) => word.level === 'syllable') ? 'syllable' : 'word';
}

function soundSheetMainAction(soundId) {
  const sections = soundSheetSections(soundId);
  let scope = soundSheetLastScope(soundId);
  if (!sections.some((section) => section.id === scope) || !soundSheetSaved(soundId, scope)?.wordId) {
    const unfinished = sections.find((section) => {
      const saved = soundSheetSaved(soundId, section.id);
      return saved?.wordId || !saved?.completed;
    });
    scope = unfinished?.id || sections[0]?.id || 'single';
  }
  const list = soundSheetList(soundId, scope);
  const saved = soundSheetSaved(soundId, scope);
  const index = soundSheetResumeIndex(soundId, scope);
  const word = list[index];
  const resume = Boolean(saved?.wordId && word);
  const allDone = sections.length > 0 && sections.every((section) => soundSheetSaved(soundId, section.id)?.completed);
  return {
    scope,
    wordId: word?.id,
    label: resume ? `继续练习：${soundSheetText(word)}` : allDone ? '从头再练' : '从第一个字开始练习',
    note: resume ? `上次练到：${soundSheetScopeTitle(soundId, scope)}` : '',
  };
}

function soundSheetSizeHtml() {
  const limit = soundSheetLimit();
  return `<div class="sound-sheet-size" role="group" aria-label="每组数量">
    <span>每组</span>
    ${SOUND_SHEET_SIZES.map((size) => `<button type="button" class="secondary ${limit === size ? 'active' : ''}" data-sheet-limit="${size}">${size} 个</button>`).join('')}
  </div>`;
}
function soundSheetOverviewHtml(soundId) {
  const list = soundSheetList(soundId);
  const main = soundSheetMainAction(soundId);
  const hasProgress = soundSheetSections(soundId).some((section) => soundSheetSaved(soundId, section.id));
  const limit = soundSheetLimit();
  return `<div class="hospital-overview-head">
      <h2>按单字、双字来练</h2>
      <span class="note" data-sheet-count="${esc(soundId)}" data-sheet-scope="all">${soundSheetCountText(soundId)}</span>
    </div>
    <p class="note">先练单字，再练双字词和三字词。每组 ${limit} 个，一组结束后可以休息，下次接着练。</p>
    ${soundSheetSizeHtml()}
    <div class="hospital-meter" aria-hidden="true"><span style="width:${list.length ? Math.round(soundSheetCounts(list).practiced / list.length * 100) : 0}%"></span></div>
    ${main.note ? `<p class="note hospital-resume-note">${esc(main.note)}</p>` : ''}
    <div class="hospital-actions">
      <button class="primary" id="sound-start">${icon('play')}${esc(main.label)}</button>
      ${hasProgress ? `<button class="secondary" id="sound-restart">${icon('repeat')}从头开始</button>` : ''}
    </div>`;
}
function soundSheetHtml(soundId) {
  const sections = soundSheetSections(soundId);
  if (!sections.length) return '';
  return `<div class="panel" id="sound-sheet-overview">${soundSheetOverviewHtml(soundId)}</div>
    <nav class="hospital-jump" aria-label="跳到练习的某一部分">
      ${sections.map((section, i) => `<button class="secondary" data-sheet-jump="${esc(section.id)}">${i + 1}. ${esc(section.title)}</button>`).join('')}
    </nav>
    <p class="note">点一个字或词，就从它开始，按每组 ${soundSheetLimit()} 个往下练。</p>
    ${sections.map((section, i) => {
      const list = section.items;
      return `<div class="panel hospital-section" id="sound-sheet-section-${esc(section.id)}">
        <div class="hospital-section-head">
          <div><h2>${i + 1}. ${esc(section.title)}</h2><span class="note" data-sheet-count="${esc(soundId)}" data-sheet-scope="${esc(section.id)}">${soundSheetCountText(soundId, section.id)}</span></div>
          <button class="secondary" data-sheet-section="${esc(section.id)}">${soundSheetSaved(soundId, section.id)?.wordId ? '继续这一部分' : '练习这一部分'}</button>
        </div>
        <div class="hospital-grid">${list.map((word, n) => `<button class="word-choice hospital-word tone-${i % 4}" data-word="${esc(word.id)}" data-sheet-word="${esc(word.id)}" data-sheet-word-scope="${esc(section.id)}">
          <span class="hospital-number">${n + 1}</span>
          <span class="word-choice-picture" aria-hidden="true">${esc(pictureFor(word))}</span>
          ${state.showPinyin ? `<span class="word-choice-pinyin">${highlightPinyin(word)}</span>` : ''}
          <span class="word-choice-text">${highlightWord(word, soundSheetText(word))}</span>
          ${word.hospitalFocus ? '<span class="hospital-focus">重点</span>' : ''}
          ${word.text === 'K' ? '<span class="hospital-focus">声母示范</span>' : ''}
        </button>`).join('')}</div>
      </div>`;
    }).join('')}`;
}

function bindSoundSheetOverview(soundId) {
  on('#sound-start', () => {
    const main = soundSheetMainAction(soundId);
    startSoundSheet(soundId, main.scope, main.wordId);
  });
  on('#sound-restart', () => {
    const first = soundSheetSections(soundId)[0];
    if (first) startSoundSheet(soundId, first.id, first.items[0]?.id);
  });
  document.querySelectorAll('#sound-sheet-overview [data-sheet-limit]').forEach((button) => {
    button.onclick = () => {
      const next = Number(button.dataset.sheetLimit);
      if (!SOUND_SHEET_SIZES.includes(next) || next === soundSheetLimit()) return;
      state.sheetLimit = next;
      savePrefs();
      renderSound(soundId);
    };
  });
}
function bindSoundSheet(soundId) {
  const page = document.querySelector('.sound-page');
  if (!page) return;
  bindSoundSheetOverview(soundId);
  page.querySelectorAll('[data-sheet-jump]').forEach((button) => {
    button.onclick = () => document.getElementById(`sound-sheet-section-${button.dataset.sheetJump}`)?.scrollIntoView({ block: 'start' });
  });
  page.querySelectorAll('[data-sheet-section]').forEach((button) => {
    button.onclick = () => {
      const scope = button.dataset.sheetSection;
      const list = soundSheetList(soundId, scope);
      startSoundSheet(soundId, scope, list[soundSheetResumeIndex(soundId, scope)]?.id);
    };
  });
  page.querySelectorAll('[data-sheet-word]').forEach((button) => {
    button.onclick = () => startSoundSheet(soundId, button.dataset.sheetWordScope, button.dataset.sheetWord);
  });
  updateSoundSheetUI();
}
function updateSoundSheetUI() {
  document.querySelectorAll('[data-sheet-count]').forEach((el) => {
    el.textContent = soundSheetCountText(el.dataset.sheetCount, el.dataset.sheetScope);
  });
  const page = document.querySelector('.sound-page');
  if (!page || state.view !== 'sound') return;
  const soundId = page.dataset.soundId;
  if (!soundId) return;
  const overview = document.querySelector('#sound-sheet-overview');
  if (overview) {
    overview.innerHTML = soundSheetOverviewHtml(soundId);
    bindSoundSheetOverview(soundId);
  }
  const main = soundSheetMainAction(soundId);
  page.querySelectorAll('[data-sheet-word]').forEach((button) => {
    button.classList.toggle('hospital-current', button.dataset.sheetWord === main.wordId);
  });
  page.querySelectorAll('[data-sheet-section]').forEach((button) => {
    button.textContent = soundSheetSaved(soundId, button.dataset.sheetSection)?.wordId ? '继续这一部分' : '练习这一部分';
  });
}

function startSoundSheet(soundId, scope = 'all', wordId = null) {
  const list = soundSheetList(soundId, scope);
  if (!list.length) return;
  const start = wordId ? list.findIndex((word) => word.id === wordId) : soundSheetResumeIndex(soundId, scope);
  if (start < 0) return;
  const limit = soundSheetLimit();
  const end = Math.min(list.length, start + limit);
  const slice = list.slice(start, end);
  return startSession([soundId], [], slice.map((word) => word.id), soundSheetLevel(slice), false, false, {
    type: 'sheet', soundId, scope, limit,
    nextWordId: end < list.length ? list[end].id : null,
    remaining: list.length - end,
  });
}
function startSoundSheetReview(soundId, ids) {
  if (!ids.length) return;
  const size = soundSheetLimit();
  const slice = ids.slice(0, size);
  const words = slice.map((id) => items.get(id)).filter(Boolean);
  return startSession([soundId], [], slice, soundSheetLevel(words), true, false, {
    type: 'sheet-review', soundId, limit: size, remaining: ids.slice(size),
  });
}

function saveSoundSheetProgress(finished = false) {
  const plan = state.sessionPlan;
  if (plan?.type !== 'sheet' || !state.session) return;
  const word = currentWord();
  if (!word) return;
  if (finished) {
    writeSoundSheetPosition(plan.soundId, plan.scope, plan.nextWordId || null);
    return;
  }
  const completed = Boolean(currentAttempt() || state.marksByIndex[state.index]);
  const next = state.session.words[state.index + 1];
  if (completed && !next) writeSoundSheetPosition(plan.soundId, plan.scope, plan.nextWordId || null);
  else writeSoundSheetPosition(plan.soundId, plan.scope, (completed && next ? next : word).id);
}

function soundSheetNextSection(plan) {
  const sections = soundSheetSections(plan.soundId);
  const index = sections.findIndex((section) => section.id === plan.scope);
  return index >= 0 ? sections[index + 1] || null : null;
}
function soundSheetDoneHtml(plan) {
  let message;
  let label;
  if (plan.type === 'sheet-review') {
    if (plan.remaining?.length) {
      message = `还有 ${plan.remaining.length} 个需要复习，可以稍后再练。`;
      label = '继续复习';
    } else {
      message = '这一组复习完成啦！可以返回练习清单继续练习。';
      label = '返回练习清单';
    }
  } else if (plan.nextWordId) {
    message = `这一组练完了，后面还有 ${plan.remaining} 个。想继续，还是休息一下？`;
    label = '继续下一组';
  } else {
    const next = soundSheetNextSection(plan);
    if (next) {
      message = `这一部分练完啦！下一部分是「${next.title}」。`;
      label = '继续下一部分';
    } else {
      message = `${soundSheetScopeTitle(plan.soundId, plan.scope)}练完啦！可以休息一下，也可以再练一遍。`;
      label = '从头再练';
    }
  }
  return `<div class="round-choice"><p>${esc(message)}</p><div class="round-choice-actions"><button class="primary" id="sheet-next">${icon('play')}${esc(label)}</button><button class="secondary" id="sheet-rest">🐰 休息一下</button></div></div>`;
}
function bindSoundSheetDone() {
  const plan = state.sessionPlan;
  if (!plan || !['sheet', 'sheet-review'].includes(plan.type)) return;
  on('#sheet-rest', () => renderSound(plan.soundId));
  on('#sheet-next', () => {
    if (plan.type === 'sheet-review') {
      if (plan.remaining?.length) startSoundSheetReview(plan.soundId, plan.remaining);
      else renderSound(plan.soundId);
    } else if (plan.nextWordId) {
      startSoundSheet(plan.soundId, plan.scope, plan.nextWordId);
    } else {
      const next = soundSheetNextSection(plan);
      const scope = next ? next.id : plan.scope;
      startSoundSheet(plan.soundId, scope, soundSheetList(plan.soundId, scope)[0]?.id);
    }
  });
}
function isSoundSheetPlan(plan = state.sessionPlan) {
  return ['sheet', 'sheet-review'].includes(plan?.type);
}
