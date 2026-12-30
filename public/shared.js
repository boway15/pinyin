// 独立的只读分享报告页面
(() => {
  'use strict';
  const root = document.getElementById('ev-shared-content');
  const types = { quick: '快速初筛', deep: '专项深测', retest: '复评' };
  const statuses = {
    stable: '表现稳定', stimulable: '自主易错，跟读可纠正',
    needs_work: '自主与跟读均需加强', insufficient: '样本不足，待重测',
  };
  const verdicts = {
    correct: '读对了', substitution: '替代', omission: '省略', addition: '添加',
    distortion: '歪曲', uncertain: '不确定', alias: '说了同义词',
  };
  const groups = [
    { label: '双唇音', sounds: ['b','p','m'] }, { label: '唇齿音', sounds: ['f'] },
    { label: '舌尖中音', sounds: ['d','t','n','l'] }, { label: '舌根音', sounds: ['g','k','h'] },
    { label: '舌面音', sounds: ['j','q','x'] }, { label: '平舌音', sounds: ['z','c','s'] },
    { label: '翘舌音', sounds: ['zh','ch','sh','r'] },
  ];
  let generation = 0;
  let expiryTimer = null;
  let controller = null;

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
  const arr = (v) => Array.isArray(v) ? v : [];
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const num = (v) => Number.isFinite(Number(v)) ? Number(v) : 0;
  const pct = (v) => v == null || !Number.isFinite(Number(v)) ? '—' : `${Math.round(Number(v))}%`;
  const time = (v) => {
    if (!v) return '';
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('zh-CN', { hour12: false });
  };
  function stop() {
    clearTimeout(expiryTimer);
    expiryTimer = null;
    root.querySelectorAll('audio').forEach((a) => {
      a.pause();
      a.removeAttribute('src');
      a.load();
    });
  }
  function verdict(v) {
    if (!v) return '<span class="ev-muted">未记录</span>';
    const key = has(verdicts, v.verdict) ? v.verdict : 'uncertain';
    return `<span class="ev-verdict ev-v-${key}">${esc(verdicts[key])}${key === 'substitution' && v.detectedPhoneme ? ` → ${esc(v.detectedPhoneme)}` : ''}</span>`;
  }
  function unavailable() {
    stop();
    root.innerHTML = '<div class="ev-card ev-center"><div class="ev-big-emoji" aria-hidden="true">🍂</div><h2>分享链接无效或已过期</h2><p>该链接可能已过期或被家长撤销，请联系分享者获取新的链接。</p></div>';
  }
  function render(data, token) {
    const r = data.report || {};
    const ev = data.evaluation || {};
    const readMode = ev.promptMode === 'read';
    const firstLabel = readMode ? '看字朗读' : '自主命名';
    const repeatLabel = readMode ? '跟读' : '示范跟读';
    const sum = r.summary || {};
    const sounds = arr(r.sounds);
    const bySound = new Map(sounds.map((s) => [s.sound, s]));
    const used = new Set();
    const grouped = [];
    for (const g of (arr(r.groups).length ? r.groups : groups)) {
      if (!g || typeof g !== 'object') continue;
      const list = [];
      for (const m of arr(g.sounds || g.initials || g.phonemes)) {
        const key = typeof m === 'string' ? m : m?.sound || m?.id;
        if (bySound.has(key) && !used.has(key)) { used.add(key); list.push(bySound.get(key)); }
      }
      if (list.length) grouped.push({ label: g.label || g.name || g.title || '发音分组', list });
    }
    const rest = sounds.filter((s) => !used.has(s.sound));
    if (rest.length) grouped.push({ label: grouped.length ? '其他声母' : '声母', list: rest });
    const c = r.comparison;
    const change = (v) => `${num(v) > 0 ? '+' : ''}${num(v)}`;
    const items = arr(data.items);
    const hasAudio = items.some((i) => arr(i.records).length);

    root.innerHTML = `
      <div class="ev-disclaimer"><strong>温馨提示：</strong>${esc(r.disclaimer || '本报告仅用于家庭练习参考，不是医学诊断。如有持续的发音困难，请咨询言语治疗师或医生。')}</div>
      <section class="ev-card"><h2>${esc(has(types, ev.type) ? types[ev.type] : '评测')}报告</h2>
        <p class="ev-note">评测时间：${esc(time(ev.finishedAt || ev.createdAt))}<br>链接有效期至：${esc(time(data.expiresAt))}</p>
        <div class="ev-stats">
          <div><strong>${num(sum.completed)}/${num(sum.total)}</strong><span>已完成题目</span></div>
          <div><strong>${pct(sum.accuracy)}</strong><span>${readMode ? '看字朗读正确率' : '自主命名正确率'}</span></div>
          <div><strong>${num(sum.pendingReview)}</strong><span>待复核录音</span></div>
        </div>
      </section>
      <section class="ev-card"><h2>发音能力分布</h2>
        <div class="ev-legend">${Object.entries(statuses).map(([k,v]) => `<span class="ev-state ev-state-${k}">${esc(v)}</span>`).join('')}</div>
        ${grouped.map((g) => `<div class="ev-group"><h3>${esc(g.label)}</h3><div class="ev-report-sounds">${g.list.map((s) => {
          const k = has(statuses, s.status) ? s.status : 'insufficient';
          return `<div class="ev-report-sound ev-state-${k}"><strong>${esc(s.sound)}</strong><span>${esc(statuses[k])}</span><small>${readMode ? '朗读' : '自主'} ${num(s.correct)}/${num(s.scored)}${s.repeatScored ? ` · 跟读 ${num(s.repeatCorrect)}/${num(s.repeatScored)}` : ''}</small></div>`;
        }).join('')}</div></div>`).join('') || '<p class="ev-note">暂无发音记录。</p>'}
      </section>
      <section class="ev-card"><h2>规律性发音模式</h2>
        ${arr(r.patterns).map((p) => `<div class="ev-pattern"><strong>${esc(p.label)}</strong><p>${esc(arr(p.examples).join('；'))}</p><p class="ev-note">相关词语：${esc(arr(p.words).join('、'))}</p></div>`).join('') || '<p class="ev-note">暂未发现重复出现的规律性发音模式。</p>'}
      </section>
      <section class="ev-card"><h2>年龄与语言环境</h2>
        ${arr(r.notes).length ? `<ul class="ev-list">${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '<p class="ev-note">请结合孩子的年龄和日常语言环境理解本次结果。</p>'}
      </section>
      <section class="ev-card"><h2>与上次评测对比</h2>
        ${c ? `<p class="ev-note">对比 ${esc(time(c.createdAt))} 的评测。</p><p>共同声母平均正确率：${pct(c.before)} → <strong>${pct(c.after)}</strong>（${esc(change(c.change))} 个百分点）</p>
        <div class="ev-table-wrap"><table class="ev-table"><thead><tr><th>声母</th><th>上次</th><th>本次</th><th>变化</th></tr></thead><tbody>${arr(c.sounds).map((x) => `<tr><td>${esc(x.sound)}</td><td>${pct(x.before)}</td><td>${pct(x.after)}</td><td>${esc(change(x.change))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="ev-note">暂无可对比的以往评测。</p>'}
      </section>
      ${r.listening && Number(r.listening.total) ? `<section class="ev-card"><h2>听辨结果</h2>
        <p>已回答 ${num(r.listening.answered)} / ${num(r.listening.total)} 题，答对 ${num(r.listening.correct)} 题，跳过 ${num(r.listening.skipped)} 题。</p>
      </section>` : ''}
      <section class="ev-card"><h2>推荐练习目标</h2>
        ${arr(r.recommended).length ? `<ul class="ev-list">${r.recommended.map((x) => `<li><strong>${esc(x.sound)}</strong> — ${esc(x.reason || '')}</li>`).join('')}</ul>` : '<p class="ev-note">本次没有特别推荐的目标音。</p>'}
      </section>
      <section class="ev-card"><h2>逐词记录</h2>
        ${hasAudio ? '' : '<p class="ev-note">此分享未包含可播放的录音。</p>'}
        ${items.map((entry) => {
          const item = entry.item || {};
          return `<article class="ev-report-item"><h3>${esc(item.text)} <small>${esc(item.pinyin || '')}</small></h3>
            <p class="ev-note">目标音 ${esc(item.targetSound)}${entry.state === 'skipped' ? ' · 已跳过' : ''}</p>
            <div class="ev-shared-results"><span>${firstLabel}：${verdict(entry.naming)}</span><span>${repeatLabel}：${verdict(entry.repeat)}</span></div>
            ${arr(entry.records).map((rec) => {
              const expected = `/api/shared/${token}/audio/${encodeURIComponent(String(rec.id || ''))}`;
              if (rec.audioUrl !== expected) return '';
              return `<div class="ev-record"><p>${rec.stage === 'repeat' ? repeatLabel : firstLabel} ${verdict(rec.effective)}</p><audio controls preload="none" src="${esc(expected)}" aria-label="播放录音"></audio></div>`;
            }).join('')}</article>`;
        }).join('') || '<p class="ev-note">暂无记录。</p>'}
      </section>`;
  }

  async function load() {
    const current = ++generation;
    if (controller) controller.abort();
    controller = new AbortController();
    stop();
    let token = '';
    try { token = decodeURIComponent(location.hash.slice(1)); } catch { /* 无效链接 */ }
    if (!/^[a-f0-9]{64}$/.test(token)) { unavailable(); return; }
    root.innerHTML = '<div class="ev-card ev-loading">正在加载报告…</div>';
    try {
      const response = await fetch(`/api/shared/${encodeURIComponent(token)}`, {
        method: 'GET', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      if (current !== generation) return;
      if ([401,403,404,410].includes(response.status)) { unavailable(); return; }
      if (!response.ok) throw new Error('加载失败');
      const data = await response.json();
      if (current !== generation) return;
      const expires = Date.parse(data.expiresAt);
      if (Number.isFinite(expires) && expires <= Date.now()) { unavailable(); return; }
      render(data, token);
      if (Number.isFinite(expires)) {
        const check = () => {
          if (current !== generation) return;
          const remaining = expires - Date.now();
          if (remaining <= 0) unavailable();
          else expiryTimer = setTimeout(check, Math.min(remaining, 2147483647));
        };
        check();
      }
    } catch (error) {
      if (current !== generation || error.name === 'AbortError') return;
      root.innerHTML = '<div class="ev-card ev-center"><h2>暂时无法加载报告</h2><p>请检查网络连接后再试。</p><button type="button" class="primary" id="ev-shared-retry">重新加载</button></div>';
      document.getElementById('ev-shared-retry').onclick = load;
    }
  }

  root.addEventListener('play', (e) => {
    if (e.target.tagName === 'AUDIO') root.querySelectorAll('audio').forEach((a) => { if (a !== e.target) a.pause(); });
  }, true);
  root.addEventListener('error', (e) => {
    if (e.target.tagName !== 'AUDIO') return;
    const audio = e.target;
    // 录音加载失败时重新确认分享是否仍有效。
    const token = location.hash.slice(1);
    const current = generation;
    fetch(`/api/shared/${encodeURIComponent(token)}`, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then((res) => {
        if (current !== generation) return;
        if ([401,403,404,410].includes(res.status)) unavailable();
        else if (audio.isConnected) {
          const note = document.createElement('p');
          note.className = 'ev-note';
          note.textContent = '这段录音暂时无法播放。';
          audio.replaceWith(note);
        }
      }).catch(() => {});
  }, true);
  window.addEventListener('hashchange', load);
  window.addEventListener('pagehide', () => { stop(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) load(); });
  load();
})();
