// Regular sound practice uses the same sectioned list as hospital worksheets.
var SOUND_SHEET_GROUP_SIZES = [8, 16, 24, 32];
var SOUND_SHEET_GROUP_DEFAULT = 16;

function normalizeSoundSheetGroupSize(value) {
  const size = Number(value);
  return SOUND_SHEET_GROUP_SIZES.includes(size) ? size : SOUND_SHEET_GROUP_DEFAULT;
}
function soundSheetLimit() {
  return normalizeSoundSheetGroupSize(state.soundSheetGroupSize);
}
function buildSoundSheetGroup(list, startIndex = 0, groupSize = soundSheetLimit()) {
  const all = Array.isArray(list) ? list : [];
  const size = normalizeSoundSheetGroupSize(groupSize);
  if (!all.length) {
    return {
      words: [],
      startIndex: 0,
      nextIndex: 0,
      nextWordId: null,
      remaining: 0,
      groupIndex: 1,
      groupCount: 1,
      done: true,
    };
  }
  const start = Number.isInteger(startIndex) && startIndex >= 0 && startIndex < all.length ? startIndex : 0;
  const words = all.slice(start, start + size);
  const nextIndex = start + words.length;
  const remaining = Math.max(0, all.length - nextIndex);
  const done = remaining === 0;
  const groupIndex = Math.floor(start / size) + 1;
  const groupCount = groupIndex + Math.ceil(remaining / size);
  return {
    words,
    startIndex: start,
    nextIndex,
    nextWordId: done ? null : all[nextIndex].id,
    remaining,
    groupIndex,
    groupCount,
    done,
  };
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
function soundSheetHasResume(soundId, scope = 'all') {
  const saved = soundSheetSaved(soundId, scope);
  if (!saved?.wordId) return false;
  return soundSheetList(soundId, scope).findIndex((word) => word.id === saved.wordId) > 0;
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

function soundSheetSizeHtml() {
  const current = soundSheetLimit();
  return `<div class="sound-sheet-size" role="group" aria-label="每组练习词数">
    <span>每组</span>
    ${SOUND_SHEET_GROUP_SIZES.map((size) => `<button type="button" class="secondary${size === current ? ' active' : ''}" data-sheet-limit="${size}" aria-pressed="${size === current}">${size} 个</button>`).join('')}
  </div>`;
}
function soundSheetOverviewHtml(soundId) {
  const list = soundSheetList(soundId);
  const total = list.length;
  const limit = soundSheetLimit();
  const groupCount = total ? Math.ceil(total / limit) : 0;
  const hasResume = soundSheetHasResume(soundId, 'all');
  const resumeIndex = hasResume ? soundSheetResumeIndex(soundId, 'all') : 0;
  const pct = total ? Math.round(soundSheetCounts(list).practiced / total * 100) : 0;
  const startLabel = hasResume ? `继续练习（第 ${resumeIndex + 1}/${total} 个）` : `开始练习（共 ${total} 个）`;
  return `<div class="hospital-overview-head">
      <h2>按单字、双字来练</h2>
      <span class="note" data-sheet-count="${esc(soundId)}" data-sheet-scope="all">${soundSheetCountText(soundId)}</span>
    </div>
    <p class="note">共 ${total} 个字词，按每组 ${limit} 个分成 ${groupCount} 组顺序练习；也可以点下面任意一个字词单练。</p>
    ${soundSheetSizeHtml()}
    <div class="hospital-meter" aria-hidden="true"><span style="width:${pct}%"></span></div>
    <div class="hospital-actions">
      <button type="button" class="primary" id="sound-start">${icon('play')}${esc(startLabel)}</button>
      ${hasResume ? `<button type="button" class="secondary" id="sound-restart">${icon('repeat')}从头再练</button>` : ''}
    </div>`;
}
function soundSheetHtml(soundId) {
  const sections = soundSheetSections(soundId);
  if (!sections.length) return '';
  return `<div class="panel" id="sound-sheet-overview">${soundSheetOverviewHtml(soundId)}</div>
    <nav class="hospital-jump" aria-label="跳到练习的某一部分">
      ${sections.map((section, i) => `<button class="secondary" data-sheet-jump="${esc(section.id)}">${i + 1}. ${esc(section.title)}</button>`).join('')}
    </nav>
    <p class="note">点一个字或词，就练这一个。</p>
    ${sections.map((section, i) => {
      const list = section.items;
      return `<div class="panel hospital-section" id="sound-sheet-section-${esc(section.id)}">
        <div class="hospital-section-head">
          <div><h2>${i + 1}. ${esc(section.title)}</h2><span class="note" data-sheet-count="${esc(soundId)}" data-sheet-scope="${esc(section.id)}">${soundSheetCountText(soundId, section.id)}</span></div>
          <button type="button" class="secondary" data-sheet-section="${esc(section.id)}">${soundSheetHasResume(soundId, section.id) ? '继续这一部分' : '练习这一部分'}</button>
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
  const overview = document.querySelector('#sound-sheet-overview');
  if (!overview) return;
  const startBtn = overview.querySelector('#sound-start');
  if (startBtn) startBtn.onclick = () => startSoundSheet(soundId, 'all');
  const restartBtn = overview.querySelector('#sound-restart');
  if (restartBtn) restartBtn.onclick = () => startSoundSheet(soundId, 'all', { restart: true });
  overview.querySelectorAll('[data-sheet-limit]').forEach((button) => {
    button.onclick = () => {
      state.soundSheetGroupSize = normalizeSoundSheetGroupSize(button.dataset.sheetLimit);
      savePrefs();
      updateSoundSheetUI();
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
    button.onclick = () => startSoundSheet(soundId, button.dataset.sheetSection);
  });
  page.querySelectorAll('[data-sheet-word]').forEach((button) => {
    button.onclick = () => startSoundWord(soundId, button.dataset.sheetWord);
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
  page.querySelectorAll('[data-sheet-section]').forEach((button) => {
    button.textContent = soundSheetHasResume(soundId, button.dataset.sheetSection) ? '继续这一部分' : '练习这一部分';
  });
}

function startSoundSheet(soundId, scope = 'all', options = {}) {
  const list = soundSheetList(soundId, scope);
  if (!list.length) return;
  const restart = Boolean(options.restart);
  if (restart) writePracticeProgress(soundSheetProgressKey(soundId, scope), null);
  const startIndex = Number.isInteger(options.startIndex)
    ? options.startIndex
    : (restart ? 0 : soundSheetResumeIndex(soundId, scope));
  const group = buildSoundSheetGroup(list, startIndex, soundSheetLimit());
  if (!group.words.length) return;
  return startSession([soundId], [], group.words.map((w) => w.id), soundSheetLevel(group.words), false, restart, {
    type: 'sheet',
    soundId,
    scope,
    limit: group.words.length,
    totalCount: list.length,
    nextIndex: group.nextIndex,
    nextWordId: group.nextWordId,
    remaining: group.remaining,
    groupIndex: group.groupIndex,
    groupCount: group.groupCount,
  });
}
function startSoundWord(soundId, wordId) {
  const word = items.get(wordId);
  if (!word) return;
  return startSession([soundId], [], [wordId], word.level === 'syllable' ? 'syllable' : 'word', false, false, {
    type: 'sheet-word', soundId, sounds: [soundId],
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
  if (finished) {
    writeSoundSheetPosition(plan.soundId, plan.scope, plan.nextWordId || null);
    return;
  }
  const word = currentWord();
  if (!word) return;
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
  } else if (plan.type === 'sheet') {
    if (plan.remaining > 0) {
      message = `第 ${plan.groupIndex || 1} 组练完了（共 ${plan.groupCount || 1} 组），还剩 ${plan.remaining} 个。想继续下一组，还是休息一下？`;
      label = '继续下一组';
    } else {
      message = '这一轮全部练完啦！想从头再练一次，还是返回清单？';
      label = '从头再练';
    }
  } else {
    message = '可以返回练习清单，点一个字或词继续练。';
    label = '返回练习清单';
  }
  return `<div class="round-choice"><p>${esc(message)}</p><div class="round-choice-actions"><button class="primary" id="sheet-next">${icon('play')}${esc(label)}</button><button class="secondary" id="sheet-rest">🐰 休息一下</button></div></div>`;
}
function bindSoundSheetDone() {
  const plan = state.sessionPlan;
  if (!plan || !['sheet', 'sheet-review'].includes(plan.type)) return;
  on('#sheet-rest', () => renderSound(plan.soundId));
  on('#sheet-next', () => {
    if (plan.type === 'sheet-review' && plan.remaining?.length) {
      startSoundSheetReview(plan.soundId, plan.remaining);
    } else if (plan.type === 'sheet') {
      if (plan.remaining > 0) {
        startSoundSheet(plan.soundId, plan.scope || 'all', { startIndex: plan.nextIndex });
      } else {
        startSoundSheet(plan.soundId, plan.scope || 'all', { restart: true });
      }
    } else {
      renderSound(plan.soundId);
    }
  });
}
function isSoundSheetPlan(plan = state.sessionPlan) {
  return ['sheet', 'sheet-review', 'sheet-word'].includes(plan?.type);
}
