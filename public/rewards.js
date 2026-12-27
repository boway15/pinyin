// Encouragement and end-of-session feedback for young children.
const rewardClips = {
  'short-good-1': { text: '太棒了！', duration: 680 },
  'short-neutral': { text: '你真棒！', duration: 682 },
  'short-try-1': { text: '加油呀！', duration: 730 },
  'short-try-2': { text: '继续加油！', duration: 930 },
  'short-try-3': { text: '再试一次！', duration: 860 },
  'done-1': { text: '今天辛苦啦，你真棒！', duration: 2854 },
};
const rewardTurns = { good: 0, try: 0 };
let rewardVisualTimer = null;

function redFlowerSvg() {
  const petals = [0, 72, 144, 216, 288].map((angle) =>
    `<ellipse cx="60" cy="32" rx="17" ry="24" transform="rotate(${angle} 60 52)" fill="#df5945" stroke="#bd4435" stroke-width="2"/>`).join('');
  return `<svg class="red-flower" viewBox="0 0 120 140" aria-hidden="true">
    <path d="M60 65 Q56 103 62 132" fill="none" stroke="#718548" stroke-width="7" stroke-linecap="round"/>
    <path d="M59 111 Q28 111 23 86 Q49 85 59 111Z M60 119 Q91 116 98 91 Q72 91 60 119Z" fill="#899b55"/>
    ${petals}<circle cx="60" cy="52" r="16" fill="#f5cf70" stroke="#d9aa48" stroke-width="2"/>
    <circle cx="54.5" cy="49" r="2.2" fill="#70452b"/><circle cx="65.5" cy="49" r="2.2" fill="#70452b"/>
    <path d="M54 55 Q60 62 66 55" fill="none" stroke="#70452b" stroke-width="2.4" stroke-linecap="round"/>
  </svg>`;
}

function preloadRewards() {
  if (state.rewardSound === false) return;
  Object.keys(rewardClips).forEach((name) => cacheDemoAudio(`/rewards/${name}.wav`));
}

function clearRewardVisual() {
  clearTimeout(rewardVisualTimer);
  rewardVisualTimer = null;
  document.querySelector('#reward-effect')?.remove();
}

function cardWasPracticed(index) {
  const mark = state.marksByIndex[index];
  if (mark === 'skip') return false;
  return Boolean(state.attemptsByIndex[index] || mark === 'stable' || mark === 'unstable');
}

function cardIsGood(index) {
  const mark = state.marksByIndex[index];
  if (mark) return mark === 'stable';
  return isGoodResult(state.attemptsByIndex[index]?.assessment);
}

function sessionFlowerCount() {
  return (state.session?.words || []).filter((_, i) => {
    if (!cardWasPracticed(i)) return false;
    const attempt = state.attemptsByIndex[i];
    return Boolean(state.marksByIndex[i] || attempt?.assessment || attempt?.rewarded);
  }).length;
}

function playRewardAudio(name, onComplete = null) {
  if (state.rewardSound === false || state.recording || state.requestingMic || document.hidden || state.playingRole) return 0;
  const clip = rewardClips[name];
  if (!clip) return 0;
  stopAudio();
  const token = audioToken;
  state.playingRole = 'reward';
  player.src = `/rewards/${name}.wav`;
  const rate = name === 'done-1' ? 1 : .85;
  const duration = Math.ceil(clip.duration / rate);
  player.defaultPlaybackRate = rate;
  player.playbackRate = rate;
  player.preservesPitch = true;
  player.webkitPreservesPitch = true;
  let finished = false;
  let timer = null;
  const finish = () => {
    clearTimeout(timer);
    if (finished || token !== audioToken) return;
    finished = true;
    state.playingRole = null;
    updatePlaying();
    if (onComplete) onComplete();
  };
  player.onloadedmetadata = () => {
    if (token === audioToken) player.playbackRate = rate;
  };
  player.onended = finish;
  player.onerror = finish;
  try {
    const playing = player.play();
    player.playbackRate = rate;
    if (playing) playing.catch(finish);
    if (onComplete) {
      timer = setTimeout(() => {
        if (finished || token !== audioToken) return;
        player.pause();
        finish();
      }, duration + 1500);
    }
  } catch {
    state.playingRole = null;
    updatePlaying();
    return 0;
  }
  return duration;
}

function showReward(kind, allowAudio = true, preferredClip = '', onComplete = null) {
  if (document.hidden || state.recording || state.requestingMic || document.querySelector('dialog[open]')) return 0;
  let name;
  if (kind === 'good' || kind === 'try') {
    const choices = kind === 'good' ? ['short-good-1', 'short-neutral'] : ['short-try-1', 'short-try-2'];
    name = choices[rewardTurns[kind]++ % choices.length];
  } else if (kind === 'neutral') {
    name = 'short-neutral';
  } else {
    name = kind === 'done' ? 'done-1' : 'short-try-3';
  }
  if (preferredClip && rewardClips[preferredClip]) name = preferredClip;
  const clip = rewardClips[name];
  const cheerful = kind === 'good' || kind === 'done' || kind === 'neutral';
  clearRewardVisual();
  const effect = document.createElement('div');
  effect.id = 'reward-effect';
  effect.className = `reward-effect ${cheerful ? 'reward-cheerful' : 'reward-gentle'}`;
  effect.dataset.kind = kind;
  effect.setAttribute('aria-hidden', 'true');
  let visibleFor;
  if (kind === 'done') {
    const particles = Array.from({ length: 12 }, (_, i) => {
      const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const distance = 105 + (i % 3) * 22;
      const x = Math.round(Math.cos(angle) * distance);
      const y = Math.round(Math.sin(angle) * distance * .72);
      const content = i % 3 === 0 ? redFlowerSvg() : (i % 3 === 1 ? '★' : '♥');
      return `<span class="reward-particle particle-${i % 3}" style="--x:${x}px;--y:${y}px;--delay:${(i % 4) * 45}ms">${content}</span>`;
    }).join('');
    effect.innerHTML = `<div class="reward-burst">${particles}<div class="reward-main">${redFlowerSvg()}</div></div>
      <div class="reward-message">${esc(clip.text)}</div>`;
    visibleFor = Math.max(2800, clip.duration);
  } else {
    effect.classList.add('reward-compact');
    effect.innerHTML = `<span class="reward-compact-flower">${redFlowerSvg()}</span><span>${esc(clip.text)}</span>`;
    visibleFor = 1600;
  }
  effect.style.animationDelay = `${visibleFor - 300}ms`;
  document.body.appendChild(effect);
  rewardVisualTimer = setTimeout(clearRewardVisual, visibleFor);
  return allowAudio ? playRewardAudio(name, onComplete) : 0;
}

function attemptRewardKind(attempt, mark) {
  if (mark === 'stable') return 'good';
  if (mark === 'unstable') return 'try';
  if (!attempt?.assessment || attempt.assessError) return 'neutral';
  return attempt.assessment.noSpeech ? 'silent' : isGoodResult(attempt.assessment) ? 'good' : 'try';
}

function rewardAssessment(attempt) {
  if (!attempt || attempt.rewarded) return 0;
  if (!attempt.assessment && !attempt.assessError) return 0;
  if (state.view !== 'practice' || currentAttempt() !== attempt || state.recording || state.requestingMic || state.uploading || savingMark) return 0;
  const mark = state.marksByIndex[state.index];
  if (mark === 'skip') return 0;
  attempt.rewarded = true;
  const audioUnchanged = attempt.assessAudioToken === undefined || attempt.assessAudioToken === audioToken;
  return showReward(attemptRewardKind(attempt, mark), audioUnchanged);
}

function advancePractice(kind = null) {
  if (state.index + 1 >= state.session.words.length) {
    renderDone(false, kind);
    return;
  }
  if (!kind) {
    goToCard(state.index + 1);
    return;
  }
  const autoPlay = state.autoPlayDemo;
  goToCard(state.index + 1, false, false);
  const token = state.viewToken;
  const follow = autoPlay || state.autoRecord !== false;
  const proceed = () => {
    if (token !== state.viewToken || state.view !== 'practice' || state.recording || state.requestingMic
        || document.hidden || document.querySelector('dialog[open]')) return;
    if (autoPlay) playDemo(currentWord().id);
    else scheduleAutoRecord(false);
  };
  const duration = showReward(kind, true, '', follow ? () => {
    const audio = audioToken;
    setTimeout(() => {
      if (audio === audioToken) proceed();
    }, 120);
  } : null);
  if (follow && !duration) proceed();
}

function summaryParts(py) {
  const s = Array.from(String(py || '').toLowerCase().replace(/[üǖǘǚǜ]/g, 'v').normalize('NFD'))
    .filter((c) => c.charCodeAt(0) < 0x300 || c.charCodeAt(0) > 0x36f).join('');
  const m = s.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])/);
  const initial = m ? m[1] : '';
  let final = s.slice(initial.length);
  if (!initial) {
    if (s.startsWith('yu')) final = { yu: 'v', yue: 've', yuan: 'van', yun: 'vn' }[s] || s;
    else if (s === 'yong') final = 'iong';
    else if (s === 'you') final = 'iu';
    else if (s.startsWith('yi')) final = s === 'yi' ? 'i' : s.slice(1);
    else if (s.startsWith('y')) final = 'i' + s.slice(1);
    else if (s === 'wu') final = 'u';
    else if (s === 'weng') final = 'ueng';
    else if (s === 'wei') final = 'ui';
    else if (s === 'wen') final = 'un';
    else if (s.startsWith('w')) final = 'u' + s.slice(1);
  } else if (['j', 'q', 'x'].includes(initial) && final.startsWith('u')) {
    final = 'v' + final.slice(1);
  } else if (['z', 'c', 's', 'zh', 'ch', 'sh', 'r'].includes(initial) && final === 'i') {
    final = '-i';
  }
  return { initial, final };
}

function summaryWordText(word) {
  return word.level === 'syllable' ? word.speak : word.text;
}

function summaryIssues(index) {
  const word = state.session.words[index];
  const attempt = state.attemptsByIndex[index];
  const result = attempt?.assessment;
  const mark = state.marksByIndex[index];
  const issues = [];
  const display = (s) => String(s).replace(/v/g, 'ü').replace(/^-i$/, 'i');
  if (result?.noSpeech) {
    issues.push({ key: '没有听清楚声音', text: '这次没有听清楚，下次可以靠近一些，大声、慢慢地说。' });
  } else if (result) {
    for (const d of result.details || []) {
      if (d.status === 'good' && d.targetMatch !== false) continue;
      if (!d.heard) {
        issues.push({ key: '有的字没有听清或漏读', text: `“${d.char}”（${d.pinyin}）没有听清，可能漏读了。` });
        continue;
      }
      const expected = summaryParts(d.pinyin);
      const heard = summaryParts(d.heardPinyin);
      const changes = [];
      if (expected.initial !== heard.initial) {
        const key = !expected.initial ? `字前多听到了声母 ${display(heard.initial)}`
          : !heard.initial ? `声母 ${display(expected.initial)} 没有听出来`
          : `声母 ${display(expected.initial)} 听起来像 ${display(heard.initial)}`;
        changes.push(key);
      }
      if (expected.final !== heard.final) {
        const key = !heard.final ? `韵母 ${display(expected.final)} 没有听出来`
          : !expected.final ? `多听到了韵母 ${display(heard.final)}`
          : `韵母 ${display(expected.final)} 听起来像 ${display(heard.final)}`;
        changes.push(key);
      }
      if (changes.length) {
        changes.forEach((key, i) => issues.push({
          key,
          text: i === 0 ? `“${d.char}”应读 ${d.pinyin}，识别为 ${d.heardPinyin}（${changes.join('，')}）` : '',
        }));
      } else {
        issues.push({ key: '部分字需要再读清楚', text: `“${d.char}”应读 ${d.pinyin}，识别为 ${d.heardPinyin || d.heard}。` });
      }
    }
    if (result.extraSpeech) {
      issues.unshift({ key: '录音里有其他声音', text: `录音里听到了其他声音，下次请只读“${summaryWordText(word)}”。` });
    }
    if (result.tone?.status === 'retry') {
      issues.unshift({ key: '声调需要再练', text: result.tone.message || '再听一遍示范，注意声音的高低变化。' });
    }
    if (!issues.length && !isGoodResult(result)) {
      issues.push({ key: '整个词需要再读清楚', text: result.feedback || `请把“${summaryWordText(word)}”完整、慢慢地说一遍。` });
    }
  }
  if (mark === 'unstable') {
    issues.push({ key: '家长记录需要再练', text: '家长记录：这个词还需要再练。' });
  }
  return issues;
}

function summaryItemHtml(index) {
  const word = state.session.words[index];
  const attempt = state.attemptsByIndex[index];
  const result = attempt?.assessment;
  const issues = summaryIssues(index);
  const score = result && !result.noSpeech && typeof result.score === 'number' ? `${esc(result.score)} 分` : '';
  return `<li class="summary-word">
    <div class="summary-word-head">
      <span class="summary-picture" aria-hidden="true">${esc(pictureFor(word))}</span>
      <div><strong>${esc(summaryWordText(word))}</strong>${state.showPinyin ? `<span class="summary-pinyin">${esc(word.pinyin)}</span>` : ''}</div>
      ${score ? `<span class="summary-score">${score}</span>` : ''}
    </div>
    <ul class="summary-issues">${issues.filter((issue) => issue.text).map((issue) => `<li>${esc(issue.text)}</li>`).join('')}</ul>
    <div class="summary-listen">
      <button class="secondary" data-summary-demo="${index}">${icon('speaker')}听示范</button>
      ${attempt?.audioUrl ? `<button class="secondary" data-summary-child="${index}">${icon('play')}听孩子的录音</button>` : ''}
    </div>
  </li>`;
}

function practiceSummaryHtml() {
  const words = state.session.words;
  const review = words.map((_, i) => i).filter((i) => cardNeedsReview(i));
  const practiced = words.map((_, i) => i).filter(cardWasPracticed);
  const groups = new Map();
  for (const i of review) {
    const sound = words[i].sound;
    if (!groups.has(sound)) groups.set(sound, []);
    groups.get(sound).push(i);
  }
  const unscored = practiced.filter((i) => !state.marksByIndex[i] && !state.attemptsByIndex[i]?.assessment);
  const improved = practiced.filter((i) => state.previouslyDifficult?.has(i) && cardIsGood(i));
  const good = practiced.filter(cardIsGood);
  const skipped = words.filter((_, i) => state.marksByIndex[i] === 'skip').length;
  const untouched = words.length - practiced.length - skipped;
  const pending = Object.values(state.attemptsByIndex).some((a) => a.assessing);

  const groupHtml = [...groups.entries()].map(([soundId, indexes]) => {
    const guide = state.library.guides?.[soundId];
    const counts = new Map();
    for (const i of indexes) {
      for (const key of new Set(summaryIssues(i).map((issue) => issue.key))) {
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    const patterns = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const first = indexes.slice(0, 5);
    const rest = indexes.slice(5);
    return `<article class="summary-group">
      <div class="summary-group-head"><h3>${esc(soundLabel(getSound(soundId)))}</h3><span>${indexes.length} 个词需要再练</span></div>
      <ul class="summary-patterns">${patterns.map(([key, count]) => `<li>${esc(key)}${count > 1 ? `<b>（${count} 个词）</b>` : ''}</li>`).join('')}</ul>
      ${guide ? `<div class="summary-tip"><div><strong>下次这样练</strong><p>${esc(guide.tip)}</p></div>
        <button class="secondary" data-summary-guide="${esc(soundId)}">看发音示范</button></div>` : ''}
      <ul class="summary-word-list">${first.map(summaryItemHtml).join('')}</ul>
      ${rest.length ? `<details data-summary-details="group-${esc(soundId)}"><summary>还有 ${rest.length} 个词</summary><ul class="summary-word-list">${rest.map(summaryItemHtml).join('')}</ul></details>` : ''}
      ${groups.size > 1 ? `<button class="secondary summary-group-review" data-summary-review="${esc(soundId)}">${icon('repeat')}只练这些 ${esc(getSound(soundId)?.label || soundId)} 词</button>` : ''}
    </article>`;
  }).join('');

  let empty = '';
  if (!review.length) {
    if (pending) empty = '评分完成后，这里会显示需要再练的地方。';
    else if (!practiced.length) empty = '这次还没有练习记录，下次一起练构音，学拼音吧。';
    else if (unscored.length) empty = '还有一些录音没有评分，暂时不能总结这些词的发音。';
    else empty = '这次练过的词都读得很清楚，继续保持！';
  }

  return `<section class="practice-summary" aria-labelledby="summary-title">
    <h2 id="summary-title">这次练习的总结</h2>
    ${pending ? '<p class="note" role="status">还有录音正在评分，总结会自动更新…</p>' : ''}
    ${improved.length ? `<div class="summary-positive">🌱 再试一次后读清楚了：${improved.map((i) => esc(summaryWordText(words[i]))).join('、')}</div>` : ''}
    ${groupHtml}
    ${empty ? `<p class="summary-empty">${empty}</p>` : ''}
    ${unscored.length ? `<div class="summary-unscored"><h3>还没有评分的词</h3><ul>${unscored.map((i) => {
      const a = state.attemptsByIndex[i];
      return `<li><strong>${esc(summaryWordText(words[i]))}</strong><span>${a?.assessing ? '正在评分…' : a?.assessError ? esc(a.assessError) : '未评分'}</span>
        ${a && !a.assessing ? `<button class="text-btn" data-summary-assess="${i}">评分</button>` : ''}</li>`;
    }).join('')}</ul></div>` : ''}
    ${good.length ? `<details class="summary-good" data-summary-details="good"><summary>读得清楚的 ${good.length} 个词</summary><div class="summary-good-words">${good.map((i) => `<span>${redFlowerSvg()}${esc(summaryWordText(words[i]))}</span>`).join('')}</div></details>` : ''}
    ${untouched || skipped ? `<p class="note summary-remaining">${untouched ? `本次还有 ${untouched} 个词没有练习。` : ''}${skipped ? `跳过了 ${skipped} 个词。` : ''}这些词不计入发音问题。</p>` : ''}
    <p class="note summary-disclaimer">自动识别结果仅供参考，主要比较声母和韵母，不作为诊断。家长的记录优先。</p>
  </section>`;
}

function bindPracticeSummary() {
  app.querySelectorAll('[data-summary-demo]').forEach((b) => {
    b.onclick = () => {
      unlockAudio();
      const word = state.session.words[Number(b.dataset.summaryDemo)];
      if (word) playDemo(word.id, { repeats: 1 });
    };
  });
  app.querySelectorAll('[data-summary-child]').forEach((b) => {
    b.onclick = () => {
      unlockAudio();
      const attempt = state.attemptsByIndex[Number(b.dataset.summaryChild)];
      if (attempt?.audioUrl) playAudioUrl(attempt.audioUrl, 'child').catch(() => toast('回放失败，请再试一次。'));
    };
  });
  app.querySelectorAll('[data-summary-guide]').forEach((b) => {
    b.onclick = () => openGuide(b.dataset.summaryGuide);
  });
  app.querySelectorAll('[data-summary-review]').forEach((b) => {
    b.onclick = () => {
      const sound = b.dataset.summaryReview;
      const words = state.session.words.filter((w, i) => w.sound === sound && cardNeedsReview(i));
      if (['hospital', 'hospital-review'].includes(state.sessionPlan?.type)) {
        startHospitalReview(sound, words.map((w) => w.id));
        return;
      }
      startSession([sound], [], words.map((w) => w.id), state.sessionLevel || state.level, true);
    };
  });
  app.querySelectorAll('[data-summary-assess]').forEach((b) => {
    b.onclick = () => assessAttempt(state.attemptsByIndex[Number(b.dataset.summaryAssess)]);
  });
}

function leavePractice() {
  if (state.uploading || savingMark) return;
  discardAutoRecording();
  const leave = () => {
    if (Object.keys(state.attemptsByIndex).length || Object.keys(state.marksByIndex).length) {
      saveSessionStatus(state.session, 'early');
    }
    const returnSound = practiceReturnSound();
    if (['hospital', 'hospital-review'].includes(state.sessionPlan?.type)) renderHospital(state.sessionPlan.soundId);
    else if (returnSound) renderSound(returnSound);
    else renderHome();
  };
  const practiced = state.session.words.some((_, i) => cardWasPracticed(i));
  if (!practiced || state.recording || state.requestingMic) {
    leave();
    return;
  }
  stopAudio();
  clearRewardVisual();
  const dialog = modal('今天先练到这里吗？', `
    <div class="parent-menu single">
      <button class="primary" id="finish-early">结束练习，看看总结</button>
      <button class="secondary" id="keep-practicing">继续练习</button>
      <button class="secondary" id="leave-practice">${['hospital', 'hospital-review'].includes(state.sessionPlan?.type) ? '返回医院练习单' : '返回词语列表'}</button>
    </div>`);
  dialog.querySelector('#finish-early').onclick = () => {
    dialog.close();
    savePracticeProgress();
    state.earlyDone = true;
    renderDone();
  };
  dialog.querySelector('#keep-practicing').onclick = () => {
    dialog.close();
    scheduleAutoRecord(false);
  };
  dialog.querySelector('#leave-practice').onclick = () => {
    dialog.close();
    leave();
  };
}

function continueEarlyPractice() {
  if (!state.session) return;
  let index = state.index;
  if ((currentAttempt() || state.marksByIndex[index]) && index + 1 < state.session.words.length) index += 1;
  state.earlyDone = false;
  saveSessionStatus(state.session, 'active');
  setView('practice', '');
  state.index = index;
  renderCard();
  if (state.autoPlayDemo) playDemo(currentWord().id);
  else {
    prepareCurrentDemo();
    scheduleAutoRecord(false);
  }
}
