// Parent-facing history grouped by practice session.
const historyFilters = { sound: '', range: '', from: '', to: '', page: 1 };
let historyRequest = 0;

const historyEndNames = { completed: '已完成', early: '提前结束', saved: '已保存' };
const parentEffectNames = { improved: '比以前有进步', same: '和以前差不多', needs_practice: '还需要重点练习' };

function historyTime(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}
function historyNumber(score, summary) {
  if (typeof score === 'number') return `${esc(score)}<small> 分</small>`;
  if (summary && (summary.uncertain || summary.retry)) {
    return `<span class="h-no-score">${esc(summary.effect?.label || '暂不判断')}</span>`;
  }
  return '<span class="h-no-score">暂无评分</span>';
}
function historyChange(change, prefix = '') {
  if (typeof change !== 'number') return '';
  const kind = change > 0 ? 'good' : change < 0 ? 'review' : 'neutral';
  const text = change > 0 ? `提高 ${change} 分` : change < 0 ? `下降 ${Math.abs(change)} 分` : '分数相同';
  return `<span class="h-change ${kind}">${esc(prefix)}${text}</span>`;
}
function historySounds(sounds) {
  return (sounds || []).map((id) => soundLabel(getSound(id)) || id).join('、');
}
function historyBadge(effect) {
  return `<span class="h-badge ${esc(effect?.kind || 'neutral')}">${esc(effect?.label || '暂无评分')}</span>`;
}
function historyWordBadge(word) {
  const kind = word.status === 'good' ? 'good' : word.status === 'review' ? 'review' : 'neutral';
  return `<span class="h-badge ${kind}">${esc(word.effect)}</span>`;
}
function localDateValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function historyQuery(includePage = true) {
  const q = new URLSearchParams();
  if (historyFilters.sound) q.set('sound', historyFilters.sound);
  let from = '';
  let to = '';
  if (historyFilters.range === '7' || historyFilters.range === '30') {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - Number(historyFilters.range) + 1);
    from = start.toISOString();
  } else if (historyFilters.range === 'custom') {
    if (historyFilters.from) from = new Date(`${historyFilters.from}T00:00:00`).toISOString();
    if (historyFilters.to) {
      const end = new Date(`${historyFilters.to}T00:00:00`);
      end.setDate(end.getDate() + 1);
      to = end.toISOString();
    }
  }
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  if (includePage) q.set('page', String(historyFilters.page));
  return q;
}

function historyChart(trend) {
  if (!trend.length) return '<p class="note">有了自动评分后，这里会显示分数变化。</p>';
  const width = 720, height = 250;
  const left = 42, right = 24, top = 24, bottom = 44;
  const x = (i) => trend.length === 1 ? (left + width - right) / 2 : left + i * (width - left - right) / (trend.length - 1);
  const y = (score) => top + (100 - score) * (height - top - bottom) / 100;
  const points = trend.map((p, i) => `${x(i)},${y(p.score)}`).join(' ');
  return `<div class="h-chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="最近 ${trend.length} 次有评分练习的分数变化">
    ${[0, 25, 50, 75, 100].map((v) => `<line x1="${left}" x2="${width - right}" y1="${y(v)}" y2="${y(v)}" class="h-grid"/><text x="${left - 10}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    <polyline points="${points}" fill="none" stroke="#596d38" stroke-width="3" stroke-linejoin="round"/>
    ${trend.map((p, i) => {
      const label = `${historyTime(p.createdAt)} · ${historySounds(p.sounds)} · ${p.score} 分`;
      const showDate = i === 0 || i === trend.length - 1 || (trend.length <= 6) || i === Math.floor((trend.length - 1) / 2);
      const d = new Date(p.createdAt);
      return `<g class="h-point" data-history-open="${esc(p.id)}" role="button" tabindex="0" aria-label="${esc(label)}">
        <title>${esc(label)}</title><circle cx="${x(i)}" cy="${y(p.score)}" r="13" fill="transparent"/>
        <circle cx="${x(i)}" cy="${y(p.score)}" r="5" fill="#596d38" stroke="#fcf6e8" stroke-width="2"/>
        ${trend.length <= 10 ? `<text x="${x(i)}" y="${Math.max(14, y(p.score) - 11)}" text-anchor="middle" class="h-point-label">${esc(p.score)}</text>` : ''}
        ${showDate ? `<text x="${x(i)}" y="${height - 16}" text-anchor="middle">${d.getMonth() + 1}/${d.getDate()}</text>` : ''}
      </g>`;
    }).join('')}
  </svg></div><p class="note">最近 ${trend.length} 次有评分的练习。点击图中的点可查看当次记录。不同发音和词语的难度不同，筛选同一个音更便于比较。</p>`;
}

function historyIssueTags(issues, limit = 4) {
  if (!issues.length) return '';
  return `<div class="h-tags">${issues.slice(0, limit).map((issue) =>
    `<span class="h-tag">${esc(issue.key)}${issue.count > 1 ? ` · ${issue.count} 次` : ''}</span>`).join('')}
    ${issues.length > limit ? `<span class="note">另有 ${issues.length - limit} 项</span>` : ''}</div>`;
}

async function renderHistory(options = {}) {
  const request = ++historyRequest;
  const token = state.viewToken;
  const data = await api(`/api/practice-history?${historyQuery()}`);
  if (request !== historyRequest || token !== state.viewToken) return;
  historyFilters.page = data.page;
  const available = new Set(data.availableSounds);
  if (historyFilters.sound) available.add(historyFilters.sound);
  const o = data.overview;
  const previousScroll = window.scrollY;
  setView('history', `<section class="page h-page">
    ${pageHeader('历史练习记录')}
    <div class="panel h-filter-panel">
      <div class="h-filters">
        <label>练习音<select id="h-sound"><option value="">全部声母和韵母</option>
          ${state.library.sounds.filter((s) => available.has(s.id)).map((s) => `<option value="${esc(s.id)}" ${historyFilters.sound === s.id ? 'selected' : ''}>${esc(soundLabel(s))}</option>`).join('')}
        </select></label>
        <label>时间<select id="h-range">
          ${[['', '全部时间'], ['7', '最近 7 天'], ['30', '最近 30 天'], ['custom', '自选日期']].map(([v, label]) =>
            `<option value="${v}" ${historyFilters.range === v ? 'selected' : ''}>${label}</option>`).join('')}
        </select></label>
      </div>
      ${historyFilters.range === 'custom' ? `<div class="h-filters h-dates">
        <label>开始日期<input type="date" id="h-from" value="${esc(historyFilters.from)}"></label>
        <label>结束日期<input type="date" id="h-to" value="${esc(historyFilters.to)}"></label>
      </div>` : ''}
      ${historyFilters.sound ? `<p class="note h-filter-note">当前只统计 ${esc(historySounds([historyFilters.sound]))} 的练习。</p>` : ''}
    </div>

    <div class="h-stats">
      <div><strong>${o.sessions}</strong><span>练习次数</span></div>
      <div><strong>${o.practiced}</strong><span>累计练习词次</span></div>
      <div><strong>${o.latestScore ?? '—'}</strong><span>最近一次分数</span></div>
      <div><strong>${o.score ?? '—'}</strong><span>平均分</span></div>
    </div>

    ${data.total ? `
    <div class="panel">
      <div class="h-heading"><h2>分数变化</h2>${o.change !== null ? historyChange(o.change, '最近一次比首次') : ''}</div>
      ${historyChart(data.trend)}
    </div>
    <div class="panel">
      <details class="h-section" open>
        <summary>各个音的变化</summary>
        <div class="h-sound-list">${data.bySound.map((s) => `
          <button class="h-sound" data-history-sound="${esc(s.sound)}">
            <span class="h-sound-head"><strong>${esc(historySounds([s.sound]))}</strong><span class="note">${s.sessions} 次练习</span></span>
            <span>${s.latestScore === null ? '暂无自动评分' : s.change !== null ? `首次 ${s.firstScore} 分 → 最近 ${s.latestScore} 分` : `最近 ${s.latestScore} 分`}</span>
            ${s.change !== null ? historyChange(s.change) : ''}
            <span class="note">${s.issues.length ? `最近仍需关注：${esc(s.issues.map((i) => i.key).join('、'))}` : '最近一次未记录发音问题'}</span>
          </button>`).join('') || '<p class="note">还没有实际练习的音。</p>'}
        </div>
      </details>
    </div>
    <div class="panel">
      <details class="h-section">
        <summary>常见发音问题${data.issues.length ? `（${data.issues.length} 项）` : ''}</summary>
        ${data.issues.length ? `<ul class="h-common">${data.issues.map((issue) => `<li>
          <strong>${esc(issue.key)}</strong><span class="note">${issue.count} 个词次 · ${esc(issue.words.join('、'))}</span>
        </li>`).join('')}</ul>` : '<p class="note">所选记录中没有待改进的发音问题。</p>'}
        <p class="note">按每个词在当次练习中的最后一次结果统计。</p>
      </details>
    </div>` : ''}

    <div class="h-heading h-list-heading"><h2>每次练习</h2>
      ${data.total ? '<button class="secondary small no-print" id="h-export">导出记录</button>' : ''}
    </div>
    ${data.items.length ? data.items.map((s) => `<article class="panel h-session">
      <div class="h-session-top">
        <div><p class="h-date">${esc(historyTime(s.createdAt))}</p>
          <h3>${esc(historySounds(s.sounds))}</h3>
          <p class="note">${s.level === 'syllable' ? '单字和音节' : s.level === 'sentence' ? '短句' : '词语'} · ${esc(historyEndNames[s.endStatus] || '已保存')} · 练习 ${s.practiced} 个词 · ${s.recordings} 段录音</p>
        </div>
        <div class="h-score">${historyNumber(s.score, s)}</div>
      </div>
      <div class="row">${historyBadge(s.effect)}${s.comparison ? historyChange(s.comparison.change, '比上次练相同的音') : ''}</div>
      <p class="h-effect">${esc(s.effect.text)}</p>
      ${historyIssueTags(s.issues)}
      ${s.parentEffect || s.parentNote ? `<p class="h-parent-preview">家长观察：${esc([parentEffectNames[s.parentEffect], s.parentNote].filter(Boolean).join(' · '))}</p>` : ''}
      <div class="row end"><button class="secondary small" data-history-open="${esc(s.id)}">查看详情</button></div>
    </article>`).join('') : `<div class="panel"><p class="note">${historyFilters.sound || historyFilters.range ? '这个筛选条件下没有练习记录。' : '还没有练习记录。孩子录音或家长标记后，会自动保存在这里。'}</p></div>`}
    ${data.pages > 1 ? `<div class="h-pagination no-print">
      <button class="secondary small" id="h-prev" ${data.page <= 1 ? 'disabled' : ''}>上一页</button>
      <span>第 ${data.page} / ${data.pages} 页，共 ${data.total} 次</span>
      <button class="secondary small" id="h-next" ${data.page >= data.pages ? 'disabled' : ''}>下一页</button>
    </div>` : ''}
    <p class="note">分数为每个词最后一次有效录音的自动评分平均值。录音异常、低置信度、未评分和跳过的词不计入平均分。自动评分仅供参考，家长的判断优先。</p>
  </section>` );
  bindBack();
  if (options.preserveScroll) window.scrollTo(0, previousScroll);

  const reload = (opts = {}) => renderHistory(opts).catch((e) => toast(e.message));
  on('#h-sound', (e) => { historyFilters.sound = e.target.value; historyFilters.page = 1; reload({ preserveScroll: true }); }, 'change');
  on('#h-range', (e) => {
    historyFilters.range = e.target.value;
    if (historyFilters.range === 'custom' && !historyFilters.from && !historyFilters.to) {
      historyFilters.to = localDateValue(new Date());
    }
    historyFilters.page = 1;
    reload({ preserveScroll: true });
  }, 'change');
  for (const [selector, key] of [['#h-from', 'from'], ['#h-to', 'to']]) {
    on(selector, (e) => {
      const value = e.target.value;
      const from = key === 'from' ? value : historyFilters.from;
      const to = key === 'to' ? value : historyFilters.to;
      if (from && to && from > to) {
        toast('开始日期不能晚于结束日期');
        e.target.value = historyFilters[key];
        return;
      }
      historyFilters[key] = value;
      historyFilters.page = 1;
      reload({ preserveScroll: true });
    }, 'change');
  }
  bindHistoryOpen(historyFilters.sound);
  app.querySelectorAll('[data-history-sound]').forEach((b) => {
    b.onclick = () => { historyFilters.sound = b.dataset.historySound; historyFilters.page = 1; reload(); };
  });
  on('#h-prev', () => { historyFilters.page -= 1; reload(); });
  on('#h-next', () => { historyFilters.page += 1; reload(); });
  on('#h-export', async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      const response = await fetch(`/api/practice-history/export?${historyQuery(false)}`, { headers: familyHeaders() });
      if (!response.ok) throw new Error('导出失败，请再试一次');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `练习记录-${localDateValue(new Date())}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { toast(error.message); }
    finally { button.disabled = false; }
  });
}

function bindHistoryOpen(sound = '') {
  app.querySelectorAll('[data-history-open]').forEach((el) => {
    const open = () => renderHistoryDetail(el.dataset.historyOpen, { sound }).catch((e) => toast(e.message));
    el.addEventListener('click', open);
    if (el.tagName.toLowerCase() !== 'button') {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      });
    }
  });
}

function historyAttemptHtml(a, index, word) {
  const scoreText = a.status === 'retry'
    ? '建议重录'
    : a.score !== null
      ? (a.status === 'uncertain' ? `${a.score} 分 · 建议回听` : `${a.score} 分`)
      : a.assessment?.noSpeech
        ? '没有听清楚'
        : a.status === 'uncertain'
          ? '暂不判断'
          : '未自动评分';
  return `<div class="h-attempt">
    <div class="h-heading">
      <strong>第 ${index + 1} 次${a.audioUrl ? '录音' : '记录'}</strong>
      <span>${esc(scoreText)}</span>
    </div>
    <p class="note">${esc(historyTime(a.createdAt))} · ${esc(a.effect)}${a.mark ? ` · 家长标记：${esc(markNames[a.mark])}` : ''}${a.observation ? ` · 家长观察：${esc(({ understood: '我能听懂', unclear: '我听不太清楚', unsure: '我也拿不准', interference: '录音有干扰' })[a.observation] || a.observation)}` : ''}${a.parentScore !== null ? ` · 家长评分：${esc(a.parentScore)} 分` : ''}</p>
    ${a.assessment && !a.assessment.noSpeech ? `<p class="note">识别内容：${esc(a.assessment.recognized || '未识别')} · ${a.assessment.provider === 'local' ? '本地识别' : '大模型评分'}</p>` : ''}
    ${a.assessment?.decision?.parentMessage ? `<p class="note">${esc(a.assessment.decision.parentMessage)}</p>` : ''}
    ${a.issues.length ? `<ul class="h-issues">${a.issues.map((i) => `<li>${i.target ? '<b>重点音：</b>' : ''}${esc(i.text)}</li>`).join('')}</ul>` : ''}
    ${a.status !== 'uncertain' && a.assessment?.feedback ? `<p class="note">${esc(a.assessment.feedback)}</p>` : ''}
    ${a.assessment?.warning ? `<p class="note">${esc(a.assessment.warning)}</p>` : ''}
    ${a.error ? `<p class="note">${esc(a.error)}</p>` : ''}
    ${a.parentNote ? `<p class="h-parent-preview">家长备注：${esc(a.parentNote)}</p>` : ''}
    <div class="row no-print">
      ${a.audioUrl ? `<button class="secondary small" data-h-audio="${esc(a.audioUrl)}">${icon('play')}听录音</button>` : ''}
      ${a.audioUrl && !a.assessment ? `<button class="secondary small" data-h-assess="${esc(a.id)}">补充评分</button>` : ''}
      <button class="text-btn" data-h-observe="${esc(a.id)}">家长观察</button>
      <button class="text-btn" data-h-review="${esc(a.id)}">家长评分与备注</button>
    </div>
  </div>`;
}

async function renderHistoryDetail(id, options = {}) {
  const sound = options.sound || '';
  const request = ++historyRequest;
  const token = state.viewToken;
  const q = sound ? `?${new URLSearchParams({ sound })}` : '';
  const data = await api(`/api/practice-history/${encodeURIComponent(id)}${q}`);
  if (request !== historyRequest || token !== state.viewToken) return;
  const scroll = window.scrollY;
  const opened = options.refresh
    ? new Set([...app.querySelectorAll('[data-h-details][open]')].map((el) => el.dataset.hDetails))
    : new Set();
  const onlyReview = Boolean(options.onlyReview);
  const words = onlyReview ? data.words.filter((w) => w.status === 'review') : data.words;
  const review = data.words.filter((w) => w.status === 'review' && items.has(w.id));
  const attempts = data.words.flatMap((w) => w.attempts);

  setView('history-detail', `<section class="page h-page">
    ${pageHeader('练习详情')}
    <div class="panel">
      <div class="h-session-top">
        <div><p class="h-date">${esc(historyTime(data.createdAt))}</p>
          <h2>${esc(historySounds(data.sounds))}</h2>
          <p class="note">${data.level === 'syllable' ? '单字和音节' : data.level === 'sentence' ? '短句' : '词语'} · ${esc(historyEndNames[data.endStatus] || '已保存')}
          ${!sound && data.planned ? ` · 词表共 ${data.planned} 个词` : ''}</p>
        </div>
        <div class="h-score">${historyNumber(data.score, data)}</div>
      </div>
      <div class="row">${historyBadge(data.effect)}${data.comparison ? historyChange(data.comparison.change, '比上次练相同的音') : ''}</div>
      <p class="h-effect">${esc(data.effect.text)}</p>
      <div class="h-detail-stats">
        <span>练习 <b>${data.practiced}</b> 个词</span>
        <span>尝试 <b>${data.attempts}</b> 次</span>
        <span>录音 <b>${data.recordings}</b> 段</span>
        <span>读得清楚 <b>${data.good}</b></span>
        <span>需要再练 <b>${data.review}</b></span>
        ${data.uncertain ? `<span>暂不判断 <b>${data.uncertain}</b></span>` : ''}
        ${data.retry ? `<span>建议重录 <b>${data.retry}</b></span>` : ''}
        ${data.skipped ? `<span>跳过 <b>${data.skipped}</b></span>` : ''}
        ${data.parentScore !== null ? `<span>家长平均评分 <b>${data.parentScore}</b> 分</span>` : ''}
      </div>
      ${data.firstScore !== null ? `<p class="note">首次评分平均 ${data.firstScore} 分。${data.retryChange !== null ? `重复练习的词，最后一次平均比首次${data.retryChange > 0 ? `提高 ${data.retryChange} 分` : data.retryChange < 0 ? `下降 ${Math.abs(data.retryChange)} 分` : '没有变化'}。` : ''}</p>` : ''}
      ${sound ? '<p class="note">当前只显示筛选的音。<button class="text-btn" id="h-all-sounds">查看本次全部内容</button></p>' : ''}
    </div>

    <div class="panel">
      <h2>需要关注的发音问题</h2>
      ${data.issues.length ? `<ul class="h-common">${data.issues.map((issue) => `<li><strong>${esc(issue.key)}</strong><span class="note">${esc(issue.words.join('、'))}</span></li>`).join('')}</ul>` :
        `<p class="note">${data.pending ? '已有结果中没有记录发音问题，还有词语尚未评分。' : data.practiced ? '这次最后的练习结果中没有记录发音问题。' : '这次没有实际练习的词语。'}</p>`}
      ${data.bySound.filter((s) => s.review && s.tip).map((s) => `<div class="h-tip"><strong>${esc(historySounds([s.sound]))} 的练习建议</strong><p>${esc(s.tip)}</p></div>`).join('')}
      ${review.length ? `<button class="primary no-print h-review-button" id="h-practice-review">${icon('repeat')}重练需要纠正的 ${review.length} 个词</button>` : ''}
    </div>

    <div class="panel">
      <div class="h-heading"><h2>逐词记录</h2>
        <label class="check no-print"><input type="checkbox" id="h-only-review" ${onlyReview ? 'checked' : ''}>只看需要再练的词</label>
      </div>
      ${words.map((w) => {
        const latest = w.attempts[w.attempts.length - 1];
        return `<article class="h-word">
          <div class="h-heading">
            <div><strong class="h-word-text">${esc(w.text)}</strong><span class="h-pinyin">${esc(w.pinyin)}</span>
              <div class="note">${esc(historySounds([w.sound]))}</div></div>
            <div class="h-word-score">${w.status === 'skip' ? '<span class="h-no-score">已跳过</span>' : w.score === null ? `<span class="h-no-score">${esc(practiceStatusLabel(w.status))}</span>` : historyNumber(w.score)}</div>
          </div>
          <div class="row">${historyWordBadge(w)}${w.improved ? '<span class="h-badge good">重练后读清楚了</span>' : ''}
            ${w.retried && w.firstScore !== null && w.score !== null ? `<span class="note">首次 ${w.firstScore} 分 → 最后 ${w.score} 分</span>` : ''}
            ${w.parentScore !== null ? `<span class="note">家长评分 ${w.parentScore} 分</span>` : ''}
          </div>
          ${w.status !== 'skip' && latest.issues.length ? `<ul class="h-issues">${latest.issues.map((i) => `<li>${i.target ? '<b>重点音：</b>' : ''}${esc(i.text)}</li>`).join('')}</ul>` : ''}
          ${w.mark === 'stable' && latest.issues.length ? '<p class="note">家长判断这个词读得清楚，以上自动识别问题仅供参考。</p>' : ''}
          <details class="h-word-details" data-h-details="${esc(w.id)}" ${opened.has(w.id) ? 'open' : ''}>
            <summary>查看全部 ${w.attempts.length} 次记录和录音</summary>
            <div class="row no-print">${items.has(w.id) ? `<button class="secondary small" data-h-demo="${esc(w.id)}">${icon('speaker')}听示范</button>` : ''}</div>
            ${w.attempts.map((a, i) => historyAttemptHtml(a, i, w)).join('')}
          </details>
        </article>`;
      }).join('') || '<p class="note">没有符合条件的词语。</p>'}
    </div>

    <form class="panel h-form" id="h-note-form">
      <h2>家长观察与后续跟进</h2>
      <label>家长观察到的效果<select id="h-parent-effect">
        <option value="">暂不填写</option>
        ${Object.entries(parentEffectNames).map(([v, label]) => `<option value="${v}" ${data.parentEffect === v ? 'selected' : ''}>${label}</option>`).join('')}
      </select></label>
      <label>观察记录和下次练习重点<textarea id="h-parent-note" maxlength="1000" rows="4" placeholder="例如：zh 比上次清楚了，下次继续练习翘舌音。">${esc(data.parentNote)}</textarea></label>
      <div class="row end no-print"><button class="secondary" type="button" id="h-print">打印</button><button class="primary" type="submit">保存观察记录</button></div>
    </form>
    <p class="note">${data.score === null ? '本次按每个词最后一次练习结果展示；重复录音全部保留。自动识别只作家庭参考，不作为诊断。' : '本次分数按每个词最后一次录音计算；重复录音全部保留。自动评分仅供参考，不作为诊断。'}</p>
  </section>`);

  if (options.refresh) window.scrollTo(0, scroll);
  on('#page-back', () => {
    if (options.fromDone) renderHome();
    else renderHistory().catch((e) => toast(e.message));
  });
  const refresh = (extra = {}) => renderHistoryDetail(id, {
    sound, refresh: true, onlyReview, fromDone: options.fromDone, ...extra,
  }).catch((e) => toast(e.message));

  on('#h-all-sounds', () => renderHistoryDetail(id, { fromDone: options.fromDone }).catch((e) => toast(e.message)));
  on('#h-only-review', (e) => refresh({ onlyReview: e.target.checked }), 'change');
  on('#h-print', () => {
    app.querySelectorAll('.h-word-details').forEach((d) => { d.open = true; });
    window.print();
  });
  on('#h-practice-review', () => {
    const sounds = [...new Set(review.map((w) => w.sound))];
    if (sounds.length === 1) {
      startSoundSheetReview(sounds[0], review.map((w) => w.id));
      return;
    }
    startSession(
      [...new Set(review.map((w) => w.sound))], [], review.map((w) => w.id), data.level, true,
    );
  });
  app.querySelectorAll('[data-h-audio]').forEach((b) => {
    b.onclick = () => {
      unlockAudio();
      playAudioUrl(b.dataset.hAudio, 'child').catch((e) => toast(e.message));
    };
  });
  app.querySelectorAll('[data-h-demo]').forEach((b) => {
    b.onclick = () => { unlockAudio(); playDemo(b.dataset.hDemo, { repeats: 1 }); };
  });
  app.querySelectorAll('[data-h-assess]').forEach((b) => {
    b.onclick = async () => {
      const a = attempts.find((entry) => entry.id === b.dataset.hAssess);
      const detailToken = state.viewToken;
      b.disabled = true;
      b.textContent = '评分中…';
      try {
        await requestAssessment(a);
        if (state.viewToken === detailToken) await refreshPreservingDraft();
      } catch (error) {
        b.disabled = false;
        b.textContent = '重新评分';
        toast(error.message);
      }
    };
  });

  async function refreshPreservingDraft() {
    const note = $('#h-parent-note')?.value;
    const effect = $('#h-parent-effect')?.value;
    await refresh();
    if (state.view === 'history-detail' && $('#h-parent-note')) {
      if (note !== undefined) $('#h-parent-note').value = note;
      if (effect !== undefined) $('#h-parent-effect').value = effect;
    }
  }

  app.querySelectorAll('[data-h-observe]').forEach((b) => {
    b.onclick = () => {
      const a = attempts.find((entry) => entry.id === b.dataset.hObserve);
      const word = data.words.find((w) => w.attempts.some((entry) => entry.id === a.id));
      const current = a.observation || '';
      const dialog = modal(`家长观察：${word.text}`, `<div class="parent-menu single">
        ${[['understood', '我能听懂'], ['unclear', '我听不太清楚'], ['unsure', '我也拿不准'], ['interference', '录音有干扰'], ['', '撤销观察']].map(([value, label]) =>
          `<button class="secondary" data-observe="${value}">${current === value && value ? '✓ ' : ''}${label}</button>`).join('')}
      </div><p class="note" id="h-observe-error"></p>`);
      dialog.querySelectorAll('[data-observe]').forEach((button) => {
        button.onclick = async () => {
          try {
            await post(`/api/attempts/${a.id}/observation`, { observation: button.dataset.observe || null });
            dialog.close();
            await refreshPreservingDraft();
          } catch (error) {
            dialog.querySelector('#h-observe-error').textContent = error.message;
          }
        };
      });
    };
  });

  app.querySelectorAll('[data-h-review]').forEach((b) => {
    b.onclick = () => {
      const a = attempts.find((entry) => entry.id === b.dataset.hReview);
      const word = data.words.find((w) => w.attempts.some((entry) => entry.id === a.id));
      const dialog = modal(`家长记录：${word.text}`, `<form class="h-form" id="h-review-form">
        <label>发音情况<select id="h-review-mark">
          ${[['', '按评分判断'], ['stable', '读得清楚'], ['unstable', '需要再练'], ['skip', '跳过']].map(([v, label]) =>
            `<option value="${v}" ${(a.mark || '') === v ? 'selected' : ''}>${label}</option>`).join('')}
        </select></label>
        <label>家长评分（可不填）<input class="text-input" id="h-review-score" type="number" min="0" max="100" step="1" inputmode="numeric" value="${a.parentScore ?? ''}" placeholder="0 到 100 分"></label>
        <label>发现的发音问题或备注<textarea id="h-review-note" maxlength="500" rows="3">${esc(a.parentNote)}</textarea></label>
        <p class="note">家长评分会单独保存，不改变原来的自动评分。</p>
        <p class="note" id="h-review-error" role="alert"></p>
        <button class="primary wide" type="submit">保存</button>
      </form>`);
      dialog.querySelector('form').onsubmit = async (e) => {
        e.preventDefault();
        const button = e.currentTarget.querySelector('[type=submit]');
        const raw = dialog.querySelector('#h-review-score').value.trim();
        button.disabled = true;
        try {
          await post(`/api/attempts/${a.id}/review`, {
            mark: dialog.querySelector('#h-review-mark').value || null,
            parentScore: raw === '' ? null : Number(raw),
            note: dialog.querySelector('#h-review-note').value,
          });
          dialog.close();
          toast('已保存家长记录');
          await refreshPreservingDraft();
        } catch (error) {
          dialog.querySelector('#h-review-error').textContent = error.message;
          button.disabled = false;
        }
      };
    };
  });

  on('#h-note-form', async (e) => {
    e.preventDefault();
    const button = e.currentTarget.querySelector('[type=submit]');
    button.disabled = true;
    try {
      await post(`/api/practice-history/${id}/notes`, {
        note: $('#h-parent-note').value,
        effect: $('#h-parent-effect').value,
      });
      toast('已保存观察记录');
    } catch (error) { toast(error.message); }
    finally { button.disabled = false; }
  }, 'submit');
}

let sessionStatusQueue = Promise.resolve();
function saveSessionStatus(session, status) {
  if (!session) return;
  sessionStatusQueue = sessionStatusQueue.catch(() => {}).then(() =>
    post(`/api/sessions/${session.id}/status`, { status }));
  sessionStatusQueue.catch(() => toast('练习内容已保存，但结束状态暂时没有保存成功。'));
}

function doneHistoryHtml() {
  const scores = [];
  state.session.words.forEach((_, i) => {
    if (state.marksByIndex[i] === 'skip') return;
    const obs = state.observationsByIndex?.[i];
    if (obs === 'unsure' || obs === 'interference') return;
    const result = state.attemptsByIndex[i]?.assessment;
    const decision = typeof practiceDecision === 'function' ? practiceDecision(result) : null;
    if (decision && (decision.state === 'uncertain' || decision.state === 'retry_audio')) return;
    if (result && !result.noSpeech && typeof result.score === 'number') scores.push(result.score);
  });
  const hasRecords = Object.keys(state.attemptsByIndex).length || Object.keys(state.marksByIndex).length;
  if (!hasRecords) return '';
  const score = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const review = state.session.words.some((_, i) => cardNeedsReview(i));
  const pending = state.session.words.some((_, i) => cardWasPracticed(i) && !state.marksByIndex[i] && !state.attemptsByIndex[i]?.assessment);
  const undecided = state.session.words.filter((_, i) => ['uncertain', 'retry'].includes(cardDecisionState(i))).length;
  let effect = '练习已记录';
  if (score !== null) effect = score >= 90 ? '发音清楚' : score >= 80 ? '表现良好' : score >= 70 ? '比较接近，需要巩固' : '需要继续练习';
  else if (undecided) effect = '本组已练习，建议回听';
  else if (!pending) effect = review ? '需要继续练习' : '读得清楚';
  return `<div class="h-done">
    <div><span>本次平均分</span><strong>${score === null ? '暂无评分' : `${score} 分`}</strong></div>
    <div><span>练习效果</span><strong class="h-done-effect">${esc(effect)}</strong></div>
    <button class="text-btn" id="done-history">${icon('lock')}家长查看本次记录</button>
  </div>`;
}
