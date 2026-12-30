// 儿童构音评测与每日个性化练习
(() => {
  'use strict';

  const EV_INITIALS = ['b','p','m','f','d','t','n','l','g','k','h','j','q','x','zh','ch','sh','r','z','c','s'];
  const EV_STAGES = ['先能发出', '减少提示', '音节', '词语', '短句', '日常保持'];
  const evGuideId = (sound) => {
    const id = String(sound || '');
    if (id.startsWith('final:')) return id.slice(6);
    if (id.startsWith('tone:')) return '';
    return id;
  };
  const EV_TYPES = { quick: '快速初筛', full: '全面筛查', deep: '专项深测', retest: '复评', verify: '独立验证' };
  const EV_FINALS = ['a','o','e','i','u','v','ai','ei','ui','ao','ou','iu','ie','ve','er','an','en','in','un','vn','ang','eng','ing','ong','ia','iao','ian','iang','iong','ua','uo','uai','uan','uang','ueng','van'];
  const EV_TONES = ['1','2','3','4'];
  const evTargetId = (sound) => String(sound || '');
  const evTargetLabel = (sound) => {
    const id = evTargetId(sound);
    if (id.startsWith('final:')) return `韵母 ${id.slice(6).replace(/v/g, 'ü')}`;
    if (id.startsWith('tone:')) return ['','一声','二声','三声','四声'][Number(id.slice(5))] || id;
    return id ? `声母 ${id}` : id;
  };
  const evAssistSoundId = (task) => {
    const id = String(task?.sound || task?.item?.sound || '');
    if (id.startsWith('final:')) return id.slice(6);
    if (id.startsWith('tone:')) return '';
    return task?.item?.targetSound || id;
  };
  const EV_STATUS = {
    stable: '表现稳定',
    stimulable: '自主易错，跟读可纠正',
    needs_work: '自主与跟读均需加强',
    insufficient: '样本不足，待重测',
  };
  const EV_VERDICTS = {
    correct: '读对了', substitution: '替代', omission: '省略', addition: '添加',
    distortion: '歪曲', uncertain: '不确定', alias: '说了同义词',
  };
  const EV_GROUPS = [
    { label: '双唇音', sounds: ['b','p','m'] },
    { label: '唇齿音', sounds: ['f'] },
    { label: '舌尖中音', sounds: ['d','t','n','l'] },
    { label: '舌根音', sounds: ['g','k','h'] },
    { label: '舌面音', sounds: ['j','q','x'] },
    { label: '舌面音（j、q、x）', sounds: [] },
    { label: '平舌音', sounds: ['z','c','s'] },
    { label: '翘舌音', sounds: ['zh','ch','sh','r'] },
  ].filter((g) => g.sounds.length);
  const EV_DISCLAIMER = '本报告仅用于家庭练习参考，不是医学诊断。如有持续的发音困难，请咨询言语治疗师或医生。';
  const EV_PROMPTS = {
    welcome: '我们一起来读一读。慢慢说，不着急。',
    repeat: '现在听一听，再跟着说一次。',
    good: '你说完啦，我们得到了一颗小星星。',
    rest: '这一小节完成了，可以休息一下，也可以继续。',
    finish: '今天的小测验完成啦，谢谢你认真说给我听。',
    listen: '听一听，找出你听到的图片。',
    daily: '我们开始今天的练习吧。',
    independent: '看看图片，试着自己说一说。',
  };

  let evS = null;
  let evAuth = null;
  let evStarting = false;
  let evVisibilityBound = false;
  const evPending = new Map();
  const evPromptMemory = new Map();
  const evSharedLinks = new Map();

  const evE = (v) => esc(v);
  const evId = (v) => encodeURIComponent(String(v ?? ''));
  const evChild = () => (typeof familyChild === 'function' ? familyChild() : null);
  const evChildId = () => evChild()?.id ?? null;
  const evLabel = (map, key, fallback = '') => Object.prototype.hasOwnProperty.call(map, key) ? map[key] : fallback;
  const evPct = (v) => v == null || !Number.isFinite(Number(v)) ? '—' : `${Math.round(Number(v))}%`;
  const evTime = (v) => v ? formatTime(v) : '';
  const evType = (v) => evLabel(EV_TYPES, v, '评测');

  function evUrl(url) {
    if (typeof url !== 'string' || !url) return '';
    if (url.startsWith('/') && !url.startsWith('//') && !url.includes('\\')) return url;
    return '';
  }
  function evEvent(kind) {
    try { Promise.resolve(post('/api/events', { kind })).catch(() => {}); } catch { /* 不影响练习 */ }
  }
  function evUnlock() {
    try { unlockAudio(); } catch { /* 手动播放 */ }
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      if (!evS) return;
      if (!evS.audioCtx || evS.audioCtx.state === 'closed') evS.audioCtx = new C();
      if (evS.audioCtx.state === 'suspended') evS.audioCtx.resume().catch(() => {});
    } catch { /* 保留手动结束按钮 */ }
  }
  function evPrepareGesture() {
    try { unlockAudio(); } catch { /* ignore */ }
    try { if (typeof preparePracticeAudio === 'function') preparePracticeAudio(); } catch { /* ignore */ }
  }
  function evEnvironment() {
    const messages = [];
    if (!window.isSecureContext) messages.push('录音需要安全连接（HTTPS）。请使用 HTTPS 地址打开本页面。');
    if (/MicroMessenger/i.test(navigator.userAgent || '')) messages.push('当前在微信内打开，录音可能受到限制。请点击右上角菜单，选择「在浏览器中打开」。');
    if (window.isSecureContext && (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')) {
      messages.push('当前浏览器不支持录音，请使用较新版本的 Chrome、Edge 或 Safari。');
    }
    return messages.map((m) => `<div class="ev-notice" role="status">${evE(m)}</div>`).join('');
  }
  function evIsParent() {
    return Boolean(evAuth && evAuth.token === state.viewToken && evAuth.child === evChildId());
  }
  function evAuthorize() {
    evAuth = { token: state.viewToken, child: evChildId() };
  }
  function evParent(callback) {
    if (evIsParent() || state.view === 'parent') { callback(); return; }
    openParentGate(callback);
  }
  function evConsent(callback, parentVerified = false) {
    const child = evChild();
    if (!child) {
      toast('请先在家长中心创建孩子档案');
      return;
    }
    const done = () => {
      if (evChildId() !== child.id) {
        toast('孩子档案已变更，请重新打开');
        return;
      }
      callback();
    };
    // 家长刚通过验证时，不再重复要求验证。
    if (parentVerified && state.view === 'home') {
      const previous = state.view;
      try {
        state.view = 'evaluation-consent';
        familyEnsureConsent(done);
      } finally {
        if (state.view === 'evaluation-consent') state.view = previous;
      }
      return;
    }
    familyEnsureConsent(done);
  }

  function evClearTimers(s) {
    if (!s) return;
    for (const t of s.timers) { clearTimeout(t); clearInterval(t); }
    s.timers.clear();
  }
  function evLater(s, fn, ms) {
    const seq = s.seq;
    const t = setTimeout(() => {
      s.timers.delete(t);
      if (evNow(s, seq)) fn();
    }, ms);
    s.timers.add(t);
    return t;
  }
  function evAlive(s) {
    return Boolean(s && evS === s && !s.closed && state.viewToken === s.token && evChildId() === s.childId);
  }
  function evNow(s, seq) { return evAlive(s) && s.seq === seq; }

  function evReleaseRecording(r) {
    if (!r) return;
    if (r.timer) clearInterval(r.timer);
    r.timer = null;
    try { r.source?.disconnect(); } catch { /* ignore */ }
    try { r.analyser?.disconnect(); } catch { /* ignore */ }
    if (r.stream) r.stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
    r.stream = null;
  }
  function evCancelRecording(s) {
    if (!s?.rec) return;
    const r = s.rec;
    s.rec = null;
    r.cancelled = true;
    if (r.recorder) {
      r.recorder.onstop = null;
      r.recorder.ondataavailable = null;
      r.recorder.onerror = null;
      try { if (r.recorder.state !== 'inactive') r.recorder.stop(); } catch { /* ignore */ }
    }
    evReleaseRecording(r);
  }
  function evCancelPlayback(s) {
    if (!s?.playback) return;
    const p = s.playback;
    s.playback = null;
    p.cancel();
  }
  function evInterrupt(s) {
    s.seq += 1;
    evClearTimers(s);
    evCancelRecording(s);
    evCancelPlayback(s);
  }
  function evaluationCleanup() {
    const s = evS;
    evS = null;
    if (s) {
      s.closed = true;
      evInterrupt(s);
      if (s.audioCtx) {
        try { s.audioCtx.close().catch(() => {}); } catch { /* ignore */ }
        s.audioCtx = null;
      }
      for (const url of s.urls) URL.revokeObjectURL(url);
      s.urls.clear();
    }
    document.querySelectorAll('.ev-root audio').forEach((a) => { try { a.pause(); } catch { /* ignore */ } });
  }

  function evOnVisibility() {
    const s = evS;
    if (!document.hidden || !s || !evAlive(s)) return;
    if (s.mode !== 'evaluation' && s.mode !== 'daily') return;
    if (['uploading','busy'].includes(s.phase)) { s.hiddenDuringWork = true; return; }
    if (s.screen === 'star') {
      evInterrupt(s);
      evContinue(s, false);
      return;
    }
    if (s.screen === 'item' || s.screen === 'listening') {
      evInterrupt(s);
      if (s.phase === 'upload_error' || evGetPending(s)) {
        s.phase = 'upload_error';
      } else if (s.screen === 'item' && s.feedback) {
        s.phase = 'feedback';
      } else {
        s.phase = 'idle';
        s.message = '先休息一下，准备好了再继续。';
      }
      evDraw(s);
    } else {
      evCancelPlayback(s);
    }
  }

  function evOpen(view, title, back = 'home', parent = false) {
    const authorized = parent || evIsParent();
    evaluationCleanup();
    const token = setView(view, `<section class="ev-root ${parent ? 'ev-parent-page' : 'ev-child-page'}">
      <header class="ev-header">
        <button type="button" class="ev-back" data-ev-back aria-label="返回">${icon('back')}<span>返回</span></button>
        <h1>${evE(title)}</h1>
        <span class="ev-header-space"></span>
      </header>
      <div class="ev-body"><div class="ev-card ev-loading" role="status">正在加载…</div></div>
    </section>`);
    const s = {
      mode: view, token, childId: evChildId(), seq: 0, closed: false,
      root: app.querySelector('.ev-root'), timers: new Set(), urls: new Set(),
      rec: null, playback: null, audioCtx: null, data: null, phase: 'idle', screen: '', message: '',
    };
    s.body = s.root.querySelector('.ev-body');
    evS = s;
    if (parent && authorized) evAuthorize();
    else if (parent) evAuthorize();
    if (!evVisibilityBound) {
      document.addEventListener('visibilitychange', evOnVisibility);
      let hiddenSession = null;
      window.addEventListener('pagehide', () => {
        hiddenSession = evS && evAlive(evS) ? evS : null;
        evaluationCleanup();
      });
      // 从浏览器缓存恢复页面时，回到首页重新加载已保存的进度。
      window.addEventListener('pageshow', (e) => {
        const previous = hiddenSession;
        hiddenSession = null;
        if (e.persisted && previous && !evS && state.viewToken === previous.token) renderHome();
      });
      evVisibilityBound = true;
    }
    s.root.querySelector('[data-ev-back]').onclick = () => {
      if (s.mode === 'evaluation' || s.mode === 'daily') { evPause(s); return; }
      if (typeof back === 'function') back();
      else if (back === 'parent') renderParent();
      else if (back === 'center') renderEvaluationCenter();
      else renderHome();
    };
    s.root.addEventListener('error', (e) => {
      const img = e.target;
      if (img?.tagName === 'IMG' && img.hasAttribute('data-ev-image')) img.remove();
    }, true);
    s.root.addEventListener('play', (e) => {
      if (e.target?.tagName !== 'AUDIO') return;
      s.root.querySelectorAll('audio').forEach((a) => { if (a !== e.target) a.pause(); });
    }, true);
    return s;
  }

  function evLoadError(s, error, retry) {
    if (!evAlive(s)) return;
    s.body.innerHTML = `<div class="ev-card"><p>${evE(error?.message || '加载失败，请再试一次')}</p>
      <div class="ev-actions"><button class="primary" data-ev-retry>重新加载</button><button class="secondary" data-ev-home>回到首页</button></div></div>`;
    s.body.querySelector('[data-ev-retry]').onclick = retry;
    s.body.querySelector('[data-ev-home]').onclick = () => renderHome();
  }

  function evPicture(item, large = false) {
    item = item || {};
    const url = evUrl(item.imageUrl);
    let fallback = item.emoji || '';
    if (!fallback) {
      try { fallback = pictureFor(item) || '🌼'; } catch { fallback = '🌼'; }
    }
    return `<span class="ev-picture ${large ? 'ev-picture-large' : ''}"><span class="ev-emoji" aria-hidden="true">${evE(fallback)}</span>${url ? `<img data-ev-image src="${evE(url)}" alt="图片" draggable="false">` : ''}</span>`;
  }
  function evProgress(done, total) {
    const n = total > 0 ? Math.max(0, Math.min(100, Math.round(done / total * 100))) : 0;
    return `<div class="ev-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${Number(total) || 0}" aria-valuenow="${Number(done) || 0}"><span style="width:${n}%"></span></div>`;
  }
  function evDiagram(sound) {
    try {
      const guideId = evGuideId(sound);
      if (guideId && state.library?.guides?.[guideId] && state.library.sounds?.some((x) => x.id === guideId)) return articulationSvg(guideId);
    } catch { /* 没有口形图时仍可练习 */ }
    return '';
  }
  function evPrompt(s, key) {
    const p = s.data?.prompts?.[key];
    return p?.id ? { id: p.id } : { id: `eval-prompt-${key}` };
  }

  // 等待语音真正播放结束，避免把提示音录进去。
  function evPlayUrl(s, url, rate = 1, onStart = null) {
    return new Promise((resolve) => {
      if (!evAlive(s)) { resolve({ ok: false, cancelled: true }); return; }
      evCancelPlayback(s);
      let finished = false;
      let ownedToken = null;
      let monitor = null;
      let timeout = null;
      const finish = (result, stop = false) => {
        if (finished) return;
        finished = true;
        clearInterval(monitor);
        clearTimeout(timeout);
        player.removeEventListener('error', onError);
        if (s.playback === handle) s.playback = null;
        if (stop && ownedToken !== null && audioToken === ownedToken) stopAudio();
        resolve(result);
      };
      const onError = () => finish({ ok: false, error: new Error('声音暂时没出来') });
      const handle = { cancel: () => finish({ ok: false, cancelled: true }, true) };
      s.playback = handle;
      player.addEventListener('error', onError);
      timeout = setTimeout(() => finish({ ok: false, error: new Error('播放超时') }, true), 30000);
      try {
        if (onStart) onStart();
        const promise = playAudioUrl(url, 'evaluation', 1, rate, [], () => finish({ ok: true }));
        ownedToken = audioToken;
        monitor = setInterval(() => {
          if (!evAlive(s) || audioToken !== ownedToken) finish({ ok: false, cancelled: true });
        }, 80);
        Promise.resolve(promise).catch((error) => finish({ ok: false, error }));
      } catch (error) {
        finish({ ok: false, error });
      }
    });
  }

  async function evPlayClips(s, clips) {
    const seq = s.seq;
    evCancelRecording(s);
    const list = (clips || []).filter(Boolean);
    let urls;
    try {
      urls = await Promise.all(list.map((c) => c.url ? Promise.resolve(c.url) : ensureDemo(c.id)));
    } catch (error) {
      return evNow(s, seq) ? { ok: false, error } : { ok: false, cancelled: true };
    }
    for (let i = 0; i < list.length; i++) {
      if (!evNow(s, seq)) return { ok: false, cancelled: true };
      if (!urls[i]) return { ok: false, error: new Error('声音暂时没出来') };
      const c = list[i];
      const result = await evPlayUrl(s, urls[i], c.rate || 1, c.demo ? () => evMarkPrompted(s) : null);
      if (!evNow(s, seq)) return { ok: false, cancelled: true };
      if (!result.ok) return result;
    }
    return { ok: evNow(s, seq) };
  }

  function evSilenceMs(s) {
    const custom = Number(evChild()?.vadSilenceMs);
    if (s.mode === 'evaluation') return custom > 0 ? Math.max(2500, custom + 500) : 2500;
    return custom > 0 ? custom : 2000;
  }

  async function evRunRecording(s) {
    if (!evAlive(s) || s.rec || s.playback || s.phase === 'prompting') return;
    if (document.hidden || document.querySelector('dialog[open]')) {
      s.phase = 'idle';
      evDraw(s);
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      evEvent('recording_error');
      s.phase = 'idle';
      s.message = !window.isSecureContext ? '请让爸爸妈妈使用 HTTPS 地址打开页面后再录音。' : '请让爸爸妈妈换一个浏览器，再来录音。';
      evDraw(s);
      return;
    }
    const seq = s.seq;
    const r = { stream: null, recorder: null, cancelled: false, timer: null, source: null, analyser: null };
    s.rec = r;
    s.phase = 'requesting';
    evControls(s);
    const failRecording = (error) => {
      if (r.cancelled || s.rec !== r) return;
      s.rec = null;
      r.cancelled = true;
      if (r.recorder) {
        r.recorder.onstop = null;
        r.recorder.ondataavailable = null;
        r.recorder.onerror = null;
        try { if (r.recorder.state !== 'inactive') r.recorder.stop(); } catch { /* ignore */ }
      }
      evReleaseRecording(r);
      evEvent('recording_error');
      if (!evNow(s, seq)) return;
      s.phase = 'idle';
      s.message = error?.name === 'NotAllowedError'
        ? '请让爸爸妈妈帮忙打开麦克风权限。'
        : '麦克风还没准备好，点一下麦克风再试试。';
      evDraw(s);
    };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (r.cancelled || !evNow(s, seq) || s.rec !== r) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      r.stream = stream;
      if (document.hidden || document.querySelector('dialog[open]')) {
        evCancelRecording(s);
        s.phase = 'idle';
        evDraw(s);
        return;
      }
      const mime = pickRecorderMime();
      let recorder;
      try { recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); }
      catch { recorder = new MediaRecorder(stream); }
      r.recorder = recorder;
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onerror = () => failRecording(new Error('录音中断'));
      recorder.onstop = () => {
        if (r.cancelled || s.rec !== r) return;
        s.rec = null;
        evReleaseRecording(r);
        if (!evNow(s, seq)) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || mime || 'audio/webm' });
        if (!blob.size) {
          evEvent('recording_error');
          s.phase = 'idle';
          s.message = '我们再轻轻说一次吧，点麦克风就可以开始。';
          evDraw(s);
          return;
        }
        if (s.simple) {
          evSimpleRecorded(s, blob);
          return;
        }
        evQueueUpload(s, blob);
      };
      // 先启动录音，再初始化静音检测，保留孩子的起音。
      recorder.start();
      const started = performance.now();
      r.started = started;
      s.phase = 'recording';
      s.message = '';

      let previous = started;
      let voiced = 0;
      let lastVoice = started;
      let heard = false;
      let noise = 0.003;
      let samples = null;
      const silence = evSilenceMs(s);
      try {
        const C = window.AudioContext || window.webkitAudioContext;
        if (C && (!s.audioCtx || s.audioCtx.state === 'closed')) s.audioCtx = new C();
        const ctx = s.audioCtx;
        if (ctx) {
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          r.source = ctx.createMediaStreamSource(stream);
          r.analyser = ctx.createAnalyser();
          r.analyser.fftSize = 1024;
          r.source.connect(r.analyser);
          samples = new Float32Array(r.analyser.fftSize);
        }
      } catch { r.analyser = null; }

      r.timer = setInterval(() => {
        if (s.rec !== r || r.cancelled) return;
        if (!evNow(s, seq)) { evCancelRecording(s); return; }
        const now = performance.now();
        const elapsed = now - started;
        const delta = Math.min(200, now - previous);
        previous = now;
        if (elapsed >= 15000) { evFinishRecording(s); return; }
        if (elapsed < 300 || !r.analyser || s.audioCtx?.state !== 'running') return;
        let sum = 0;
        if (r.analyser.getFloatTimeDomainData) {
          r.analyser.getFloatTimeDomainData(samples);
        } else {
          const bytes = new Uint8Array(samples.length);
          r.analyser.getByteTimeDomainData(bytes);
          for (let i = 0; i < bytes.length; i++) samples[i] = (bytes[i] - 128) / 128;
        }
        for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
        const rms = Math.sqrt(sum / samples.length);
        const meter = s.root.querySelector('.ev-meter span');
        if (meter) meter.style.width = `${Math.min(100, Math.round(rms * 650))}%`;
        const threshold = Math.max(0.009, Math.min(0.045, noise * 3));
        if (rms >= threshold) {
          voiced += delta;
          lastVoice = now;
          if (voiced >= 120) heard = true;
        } else {
          noise = noise * 0.95 + rms * 0.05;
          if (!heard) voiced = Math.max(0, voiced - delta * 0.5);
        }
        if (heard && now - lastVoice >= silence) evFinishRecording(s);
      }, 50);
      evControls(s);
    } catch (error) {
      failRecording(error);
    }
  }

  function evFinishRecording(s) {
    const r = s?.rec;
    if (!r?.recorder || r.cancelled) return;
    try {
      if (r.recorder.state !== 'inactive') {
        s.phase = 'uploading';
        if (r.timer) clearInterval(r.timer);
        r.timer = null;
        r.recorder.stop();
        evControls(s);
      }
    } catch {
      evCancelRecording(s);
      evEvent('recording_error');
      s.phase = 'idle';
      s.message = '点一下麦克风，我们再说一次吧。';
      evDraw(s);
    }
  }

  function evSessionKey(s) { return `${s.childId}:${s.mode}:${s.data?.id}`; }
  function evGetPending(s) { return s?.data ? evPending.get(evSessionKey(s)) || null : null; }

  function evPromptKey(s) { return `ev-prompted:${s.childId}:${s.data.id}:${s.index}`; }
  function evMarkPrompted(s) {
    if (s.mode !== 'daily') return;
    s.prompted = true;
    const key = evPromptKey(s);
    evPromptMemory.set(key, true);
    try { sessionStorage.setItem(key, '1'); } catch { /* ignore */ }
  }
  function evWasPrompted(s) {
    const key = evPromptKey(s);
    if (evPromptMemory.get(key)) return true;
    try { return sessionStorage.getItem(key) === '1'; } catch { return false; }
  }

  function evQueueUpload(s, blob) {
    let p;
    if (s.mode === 'evaluation') {
      const c = s.data.current;
      const stage = c.state === 'repeat' ? 'repeat' : 'naming';
      p = {
        mode: s.mode, id: s.data.id, blob, itemId: c.id, state: c.state,
        path: `/api/evaluations/${evId(s.data.id)}/audio?${new URLSearchParams({ itemId: c.id, stage })}`,
      };
    } else {
      const t = s.data.tasks[s.index];
      const q = new URLSearchParams({ index: String(s.index) });
      if (s.prompted) q.set('prompted', '1');
      p = {
        mode: s.mode, id: s.data.id, blob, index: s.index, tries: t.tries || 0,
        path: `/api/daily/${evId(s.data.id)}/audio?${q}`,
      };
    }
    p.key = evSessionKey(s);
    p.childId = s.childId;
    evPending.set(p.key, p);
    evUpload(s, p);
  }

  function evDailyHint(t, sound) {
    if (!t || t.verdict === 'correct' || !t.tries) return null;
    if (t.tries === 1) return { level: 1, text: '慢慢听一遍，再试一次吧。' };
    if (t.tries === 2) return { level: 2, text: state.library?.guides?.[sound]?.tip || '看看口形，慢慢说。' };
    return { level: 3, text: '可以先练一个简单的音，或者明天再练。' };
  }

  async function evRecoverUpload(p) {
    if (p.mode === 'evaluation') {
      const ev = await api(`/api/evaluations/${evId(p.id)}`);
      const c = ev.current;
      if (ev.status !== 'active' || !c || c.id !== p.itemId || c.state !== p.state) {
        return { status: 'saved', evaluation: ev, recovered: true };
      }
      return null;
    }
    const { daily } = await api('/api/daily');
    if (!daily || daily.id !== p.id) {
      const error = new Error('练习计划已更新，请返回首页');
      error.status = 410;
      throw error;
    }
    const t = daily.tasks[p.index];
    if (t && ((t.tries || 0) > p.tries || t.done)) {
      return { status: 'saved', verdict: t.verdict, hint: evDailyHint(t, t.sound), daily, recovered: true };
    }
    return null;
  }

  async function evTransmit(p) {
    if (evChildId() !== p.childId) throw new Error('孩子档案已变更，请重新打开');
    if (p.ambiguous) {
      const recovered = await evRecoverUpload(p);
      if (recovered) return recovered;
    }
    const send = (blob) => {
      if (evChildId() !== p.childId) throw new Error('孩子档案已变更，请重新打开');
      return api(p.path, {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'audio/webm' },
        body: blob,
      });
    };
    try {
      let result;
      try {
        result = await send(p.converted || p.blob);
      } catch (error) {
        if (error.status !== 415) throw error;
        p.converted = await toAssessmentWav(p.blob);
        result = await send(p.converted);
      }
      return result;
    } catch (error) {
      if (!error.status || error.status >= 500 || error.status === 408 || error.status === 409) p.ambiguous = true;
      throw error;
    }
  }

  async function evUpload(s, p) {
    if (!evAlive(s)) return;
    evInterrupt(s);
    const seq = s.seq;
    s.phase = 'uploading';
    s.message = '';
    evDraw(s);
    try {
      if (!p.promise) {
        p.promise = evTransmit(p).then((result) => {
          p.result = result;
          p.promise = null;
          if (evPending.get(p.key) === p) {
            // 保留结果，供离开页面后重新进入时读取；服务端进度已保存。
            evPending.delete(p.key);
          }
          return result;
        }, (error) => {
          p.promise = null;
          evEvent('upload_error');
          throw error;
        });
      }
      const result = await p.promise;
      if (!evAlive(s)) return;
      if (!evNow(s, seq)) return;
      const auto = !document.hidden && !s.hiddenDuringWork;
      s.hiddenDuringWork = false;
      if (result.status === 'retry_qa') {
        s.phase = 'idle';
        s.message = '没关系，我们换个安静的小地方，靠近一点，再慢慢说一次吧。';
        evDraw(s);
        return;
      }
      if (s.mode === 'evaluation') {
        const before = s.data.current;
        s.data = result.evaluation;
        const after = s.data.current;
        if (s.data.status === 'active' && after && before && after.id === before.id) {
          evEnterItem(s, auto);
        } else {
          const rest = Boolean(s.data.status === 'active' && after && before && after.segment !== before.segment);
          evStar(s, rest, auto);
        }
      } else {
        s.data = result.daily;
        evDailyResult(s, result, auto);
      }
    } catch (error) {
      if (!evAlive(s)) return;
      s.hiddenDuringWork = false;
      s.phase = 'upload_error';
      s.uploadError = error;
      evDraw(s);
    }
  }

  function evPause(s) {
    if (!evAlive(s)) { renderHome(); return; }
    const pending = evGetPending(s);
    evaluationCleanup();
    if (pending) toast(pending.promise ? '录音还在保存，已完成的进度不会丢失' : '已保存进度，未上传的录音会在本次打开期间保留');
    else toast('进度已保存，下次可以继续');
    renderHome();
  }

  async function startEvaluation(type = 'quick', sounds = []) {
    if (typeof type !== 'string') type = 'quick';
    if (!Array.isArray(sounds)) sounds = [];
    if (!evIsParent() && state.view !== 'parent') {
      openParentGate(() => {
        // 家长验证后继续。
        evConsentLaunch(type, sounds, true);
      });
      return;
    }
    evConsentLaunch(type, sounds);
  }

  function evConsentLaunch(type, sounds, parentVerified = false) {
    evPrepareGesture();
    if (type === 'deep' && !sounds.length) {
      toast('请选择需要专项评测的目标音');
      evRenderCenter();
      return;
    }
    evConsent(async () => {
      if (evStarting) return;
      evStarting = true;
      const s = evOpen('evaluation', evType(type));
      try {
        const data = await post('/api/evaluations', { type, sounds });
        if (!evAlive(s)) return;
        evInitEvaluation(s, data);
      } catch (error) {
        evLoadError(s, error, () => evConsentLaunch(type, sounds));
      } finally {
        evStarting = false;
      }
    }, parentVerified || evIsParent());
  }

  function renderEvaluation(id) {
    evPrepareGesture();
    evConsent(() => evLoadEvaluation(id));
  }
  async function evLoadEvaluation(id) {
    const s = evOpen('evaluation', '读一读');
    try {
      const data = await api(`/api/evaluations/${evId(id)}`);
      if (evAlive(s)) evInitEvaluation(s, data);
    } catch (error) { evLoadError(s, error, () => evLoadEvaluation(id)); }
  }
  function evInitEvaluation(s, data) {
    s.data = data;
    s.root.querySelector('h1').textContent = evType(data.type);
    evBindSession(s);
    const pending = evGetPending(s);
    if (pending && data.status === 'active') {
      s.screen = 'item';
      if (pending.promise) evUpload(s, pending);
      else { s.phase = 'upload_error'; evDraw(s); }
      return;
    }
    if (data.status !== 'active' && !evNextListening(data)) {
      evShowComplete(s, false);
      return;
    }
    evShowIntro(s);
  }

  function evNextListening(data) {
    const list = data?.listening || [];
    for (let i = 0; i < list.length; i++) if (!list[i].done) return { q: list[i], index: i };
    return null;
  }

  function evShowIntro(s) {
    evInterrupt(s);
    s.screen = 'intro';
    s.phase = 'idle';
    evDraw(s);
  }

  function evContinue(s, auto = true) {
    if (!evAlive(s)) return;
    evInterrupt(s);
    s.feedback = null;
    s.simple = false;
    s.message = '';
    if (s.mode === 'evaluation') {
      if (s.data.status === 'active' && s.data.current) { evEnterItem(s, auto); return; }
    }
    const listening = evNextListening(s.data);
    if (listening) { evEnterListening(s, listening.index, auto); return; }
    if (s.mode === 'daily') {
      const index = s.data.tasks.findIndex((t) => !t.done);
      if (index >= 0) { evEnterDaily(s, index, auto); return; }
    }
    evShowComplete(s, auto);
  }

  function evShowComplete(s, auto) {
    evInterrupt(s);
    s.screen = 'complete';
    s.phase = 'idle';
    evDraw(s);
    if (auto && s.mode === 'evaluation') evPlayClips(s, [evPrompt(s, 'finish')]);
  }

  function evEnterItem(s, auto = true) {
    evInterrupt(s);
    s.screen = 'item';
    s.feedback = null;
    s.message = '';
    const c = s.data.current;
    s.heardRepeat = c.state !== 'repeat' ? true : Boolean(s.repeatHeard === c.id);
    if (auto) evPlayEvaluationPrompt(s);
    else { s.phase = 'idle'; evDraw(s); }
  }

  async function evPlayEvaluationPrompt(s) {
    evInterrupt(s);
    const c = s.data.current;
    if (!c) return;
    if (c.state === 'repeat') {
      const clips = [{ id: c.audioId || c.id }];
      s.phase = 'prompting';
      s.message = '';
      evDraw(s);
      const seq = s.seq;
      const result = await evPlayClips(s, clips);
      if (!evNow(s, seq)) return;
      if (result.ok) {
        s.repeatHeard = c.id;
        s.heardRepeat = true;
        s.phase = 'idle';
        evRunRecording(s);
      } else {
        s.phase = 'idle';
        s.message = '点「再听一遍」，听一听这个词怎么读。';
        evDraw(s);
      }
      return;
    }
    s.phase = 'idle';
    s.message = '';
    evDraw(s);
    evRunRecording(s);
  }

  function evStar(s, rest, auto) {
    evInterrupt(s);
    s.screen = 'star';
    s.phase = 'idle';
    s.afterRest = rest;
    evDraw(s);
    const next = () => {
      if (rest) {
        evInterrupt(s);
        s.screen = 'rest';
        s.phase = 'idle';
        evDraw(s);
        if (auto && !document.hidden) evPlayClips(s, [evPrompt(s, 'rest')]);
      } else evContinue(s, auto && !document.hidden);
    };
    s.nextAfterStar = next;
    evLater(s, next, 1100);
  }

  function evEnterListening(s, index, auto = true) {
    evInterrupt(s);
    s.screen = 'listening';
    s.listenIndex = index;
    s.listened = false;
    s.message = '';
    s.feedback = null;
    if (auto) evPlayListening(s, true);
    else { s.phase = 'idle'; evDraw(s); }
  }
  async function evPlayListening(s, introduce = false) {
    evInterrupt(s);
    const q = s.data.listening[s.listenIndex];
    const target = q?.[q.answer];
    s.phase = 'prompting';
    s.message = '';
    evDraw(s);
    const seq = s.seq;
    const clips = [];
    if (introduce && s.listenIndex === 0) clips.push(evPrompt(s, 'listen'));
    if (target?.id) clips.push({ id: target.id });
    const result = await evPlayClips(s, clips);
    if (!evNow(s, seq)) return;
    s.phase = 'idle';
    if (result.ok && target?.id) s.listened = true;
    else s.message = '声音暂时没出来，可以再听一遍，也可以先跳过。';
    evDraw(s);
  }

  async function evAnswerListening(s, answer) {
    if (!evAlive(s) || s.screen !== 'listening' || s.phase === 'busy') return;
    if (answer && !s.listened) return;
    evInterrupt(s);
    s.phase = 'busy';
    evDraw(s);
    const seq = s.seq;
    const body = answer ? { index: s.listenIndex, answer } : { index: s.listenIndex, skip: true };
    const base = s.mode === 'evaluation' ? 'evaluations' : 'daily';
    try {
      const result = await post(`/api/${base}/${evId(s.data.id)}/listening`, body);
      if (!evNow(s, seq)) return;
      s.data = result.evaluation || result.daily;
      evContinue(s, !document.hidden);
    } catch (error) {
      if (!evNow(s, seq)) return;
      s.phase = 'idle';
      s.message = '刚才没有保存成功，请再试一次。';
      evDraw(s);
    }
  }

  async function evEvaluationAction(s, action) {
    if (!evAlive(s) || ['uploading','busy'].includes(s.phase)) return;
    const c = s.data.current;
    if (!c) return;
    evInterrupt(s);
    s.phase = 'busy';
    evDraw(s);
    const seq = s.seq;
    try {
      const result = await post(`/api/evaluations/${evId(s.data.id)}/action`, { action, itemId: c.id });
      if (!evNow(s, seq)) return;
      evPending.delete(evSessionKey(s));
      s.data = result.evaluation;
      const after = s.data.current;
      if (s.data.status === 'active' && after && after.id === c.id) evEnterItem(s, true);
      else if (s.data.status === 'active' && after && after.segment !== c.segment) {
        s.screen = 'rest'; s.phase = 'idle'; evDraw(s);
        evPlayClips(s, [evPrompt(s, 'rest')]);
      } else evContinue(s, true);
    } catch (error) {
      if (!evNow(s, seq)) return;
      if (error.status === 409) { evReloadSession(s); return; }
      s.phase = evGetPending(s) ? 'upload_error' : 'idle';
      s.message = '刚才没有保存成功，请再试一次。';
      evDraw(s);
    }
  }

  async function evReloadSession(s) {
    if (!evAlive(s)) return;
    evInterrupt(s);
    try {
      if (s.mode === 'evaluation') {
        const data = await api(`/api/evaluations/${evId(s.data.id)}`);
        if (!evAlive(s)) return;
        const p = evGetPending(s);
        if (p) {
          const recovered = await evRecoverUpload(p);
          if (!evAlive(s)) return;
          if (!recovered) {
            s.data = data; s.screen = 'item'; s.phase = 'upload_error'; evDraw(s); return;
          }
          evPending.delete(p.key);
        }
        s.data = data;
      } else {
        const { daily } = await api('/api/daily');
        if (!evAlive(s)) return;
        if (!daily || daily.id !== s.data.id) { renderDailyPractice(); return; }
        s.data = daily;
      }
      evContinue(s, false);
    } catch (error) {
      if (evAlive(s)) toast(error.message || '加载失败，请再试一次');
    }
  }

  function evSuspendForDialog(s) {
    if (['uploading','busy'].includes(s.phase)) {
      toast('正在保存，请稍等一下');
      return false;
    }
    if (s.screen === 'star') {
      evInterrupt(s);
      if (s.nextAfterStar) {
        // 进入下一题但不自动录音。
        const rest = s.afterRest;
        if (rest) { s.screen = 'rest'; s.phase = 'idle'; evDraw(s); }
        else evContinue(s, false);
      }
      return true;
    }
    evInterrupt(s);
    if (evGetPending(s)) s.phase = 'upload_error';
    else if (s.feedback) s.phase = 'feedback';
    else s.phase = 'idle';
    evDraw(s);
    return true;
  }

  function evFinishEarly(s) {
    if (!evSuspendForDialog(s)) return;
    openParentGate(() => {
      if (!evAlive(s)) return;
      const dialog = modal('提前结束评测', `<div class="ev-dialog">
        <p>结束前已经保存的录音会用于生成报告。${s.data.type === 'deep' ? '专项评测结束后还可以完成听辨题。' : ''}</p>
        <div class="ev-actions"><button class="primary" id="ev-confirm-finish">结束并生成报告</button>
        <button class="secondary" id="ev-cancel-finish">继续评测</button></div>
        <p class="ev-note" id="ev-finish-note" role="status"></p></div>`);
      dialog.querySelector('#ev-cancel-finish').onclick = () => dialog.close();
      dialog.querySelector('#ev-confirm-finish').onclick = async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        try {
          const result = await post(`/api/evaluations/${evId(s.data.id)}/finish`, {});
          if (!evAlive(s)) return;
          evPending.delete(evSessionKey(s));
          dialog.close();
          s.data = result.evaluation;
          evOpenReport(s.data.id);
        } catch (error) {
          button.disabled = false;
          dialog.querySelector('#ev-finish-note').textContent = error.message || '结束失败，请再试一次';
        }
      };
    });
  }

  function renderDailyPractice() {
    evPrepareGesture();
    evConsent(() => evLoadDaily());
  }
  async function evLoadDaily() {
    const s = evOpen('daily', '每日小测');
    try {
      const data = await api('/api/daily');
      if (!evAlive(s)) return;
      if (!data.plan || !data.daily) {
        s.body.innerHTML = `<div class="ev-card ev-center"><div class="ev-big-emoji">🌱</div>
          <h2>请爸爸妈妈先安排练习</h2>
          <button class="primary wide" data-ev-plan>请家长确认练习计划</button></div>`;
        s.body.querySelector('[data-ev-plan]').onclick = () => openParentGate(() => {
          if (data.lastEvaluation) evOpenReport(data.lastEvaluation.id);
          else evOpenPlan();
        });
        return;
      }
      s.data = data.daily;
      s.plan = data.plan;
      evBindSession(s);
      const p = evGetPending(s);
      if (p) {
        s.index = p.index;
        s.prompted = evWasPrompted(s);
        s.screen = 'item';
        if (p.promise) evUpload(s, p);
        else { s.phase = 'upload_error'; evDraw(s); }
      } else if (data.daily.status === 'completed') evShowComplete(s, false);
      else evShowIntro(s);
    } catch (error) { evLoadError(s, error, evLoadDaily); }
  }

  function evEnterDaily(s, index, auto = true) {
    evInterrupt(s);
    s.index = index;
    s.screen = 'item';
    s.phase = 'idle';
    s.simple = false;
    s.prompted = evWasPrompted(s);
    s.message = '';
    const t = s.data.tasks[index];
    s.feedback = null;
    if (t.tries > 0) {
      s.feedback = { verdict: t.verdict, hint: evDailyHint(t, t.sound) };
      s.phase = 'feedback';
      evDraw(s);
      return;
    }
    if (auto) evPlayDaily(s, t.independent ? 'instruction' : 'demo');
    else { s.phase = 'idle'; evDraw(s); }
  }

  async function evPlayDaily(s, kind = 'demo') {
    if (!evAlive(s) || ['uploading','busy'].includes(s.phase) || evGetPending(s)) return;
    evInterrupt(s);
    const t = s.data.tasks[s.index];
    const guide = state.library?.guides?.[evGuideId(t.sound)];
    let clips = [];
    if (kind === 'instruction') clips = [evPrompt(s, 'independent')];
    else if (kind === 'simple') {
      if (guide?.audioId) clips = [{ id: guide.audioId, rate: 0.8, demo: true }];
    } else clips = [{ id: t.item.id, rate: kind === 'slow' ? 0.75 : 1, demo: true }];
    s.phase = 'prompting';
    s.message = '';
    evDraw(s);
    const seq = s.seq;
    const result = await evPlayClips(s, clips);
    if (!evNow(s, seq)) return;
    s.phase = 'idle';
    if (result.ok) {
      if (kind === 'simple') { evDraw(s); evRunRecording(s); }
      else evRunRecording(s);
    } else {
      s.message = kind === 'instruction' ? '看看图片，试着自己说一说。' : '声音暂时没出来，可以点一下再听一遍。';
      evDraw(s);
    }
  }

  function evDailyResult(s, result, auto) {
    const t = s.data.tasks[s.index];
    s.feedback = { verdict: result.verdict, hint: result.hint || null };
    s.phase = 'feedback';
    s.message = '';
    if (result.verdict === 'correct') {
      evDraw(s);
      if (auto) evLater(s, () => {
        if (!document.querySelector('dialog[open]') && !s.holdReview) evDailyAction(s, 'next');
      }, 1300);
      return;
    }
    evDraw(s);
    if (auto && result.hint?.level === 1) evPlayDaily(s, 'slow');
  }

  async function evDailyAction(s, action) {
    if (!evAlive(s) || ['uploading','busy'].includes(s.phase)) return;
    evInterrupt(s);
    s.phase = 'busy';
    evDraw(s);
    const seq = s.seq;
    try {
      const result = await post(`/api/daily/${evId(s.data.id)}/action`, { index: s.index, action });
      if (!evNow(s, seq)) return;
      evPending.delete(evSessionKey(s));
      s.data = result.daily;
      s.holdReview = false;
      evContinue(s, !document.hidden);
    } catch (error) {
      if (!evNow(s, seq)) return;
      if (error.status === 409) { evReloadSession(s); return; }
      s.phase = evGetPending(s) ? 'upload_error' : s.feedback ? 'feedback' : 'idle';
      s.message = '刚才没有保存成功，请再试一次。';
      evDraw(s);
    }
  }

  function evSimpleRecorded(s, blob) {
    for (const url of s.urls) URL.revokeObjectURL(url);
    s.urls.clear();
    s.simpleUrl = URL.createObjectURL(blob);
    s.urls.add(s.simpleUrl);
    s.phase = 'idle';
    s.message = '说完啦！可以听听自己的声音，再回到刚才的词。';
    evDraw(s);
  }

  function evDailyReview(s, index = s.index) {
    if (!evAlive(s)) return;
    const t = s.data.tasks[index];
    if (!t?.tries) return;
    if (s.screen !== 'complete' && !evSuspendForDialog(s)) return;
    s.holdReview = true;
    openParentGate(() => {
      if (!evAlive(s)) return;
      const audio = t.lastAttemptId ? `/media/attempts/${evId(t.lastAttemptId)}` : '';
      const dialog = modal('家长复核（可不填）', `<div class="ev-dialog">
        <p><strong>${evE(t.item.text)}</strong> · 目标音 ${evE(t.sound)}</p>
        <p class="ev-note">当前记录：${evE(evLabel(EV_VERDICTS, t.verdict, '待确认'))}</p>
        <div class="ev-review-audio"></div>
        <div class="ev-choices">${['correct','substitution','omission','uncertain'].map((v) =>
          `<button class="secondary ${t.verdict === v ? 'ev-selected' : ''}" data-ev-daily-review="${v}">${evE(EV_VERDICTS[v])}</button>`).join('')}</div>
        <p class="ev-note" id="ev-review-note" role="status"></p></div>`);
      // 通过隐私录音列表取得每日练习录音，避免依赖不存在的媒体路由。
      api('/api/privacy/audio').then((data) => {
        if (!dialog.isConnected || !evAlive(s)) return;
        const found = (data.items || []).find((a) => a.kind === 'practice' && a.id === t.lastAttemptId);
        const url = evUrl(found?.audioUrl);
        if (url) dialog.querySelector('.ev-review-audio').innerHTML = `<audio controls preload="none" src="${evE(url)}"></audio>`;
      }).catch(() => {});
      dialog.addEventListener('close', () => {
        dialog.querySelectorAll('audio').forEach((a) => a.pause());
      });
      dialog.querySelectorAll('[data-ev-daily-review]').forEach((b) => {
        b.onclick = async () => {
          dialog.querySelectorAll('button').forEach((x) => { x.disabled = true; });
          try {
            const result = await post(`/api/daily/${evId(s.data.id)}/action`, {
              index, action: 'review', verdict: b.dataset.evDailyReview,
            });
            if (!evAlive(s)) return;
            s.data = result.daily;
            dialog.close();
            toast('已保存家长复核');
            if (s.screen === 'item') {
              const current = s.data.tasks[index];
              s.feedback = {
                verdict: current.verdict,
                hint: current.verdict === 'correct' ? null : (s.feedback?.hint || evDailyHint(current, current.sound)),
              };
              s.phase = 'feedback';
            }
            evDraw(s);
          } catch (error) {
            dialog.querySelectorAll('button').forEach((x) => { x.disabled = false; });
            dialog.querySelector('#ev-review-note').textContent = error.message || '保存失败';
          }
        };
      });
    });
  }

  function evStagePath(plan) {
    if (!plan) return '';
    return `<div class="ev-stage-plans">${plan.targets.map((sound) => {
      const stage = plan.stages?.[sound]?.stage || 1;
      return `<div class="ev-stage-plan"><strong>${evE(evTargetLabel(sound))}</strong><span>第 ${stage} 阶 · ${evE(EV_STAGES[stage - 1] || '')}</span></div>`;
    }).join('')}</div>`;
  }

  function evControlHtml(s) {
    const phase = s.phase;
    const p = evGetPending(s);
    let html = '';
    if (phase === 'uploading' || phase === 'busy') {
      return `<div class="ev-status" role="status"><span class="ev-loader"></span>${phase === 'uploading' ? '正在保存你的声音…' : '请稍等…'}</div>`;
    }
    if (p || phase === 'upload_error') {
      const err = s.uploadError;
      return `<div class="ev-notice" role="status"><strong>录音还没有上传成功</strong>
        <p>这段录音已保留，可以重新上传。${err?.status ? `<br>${evE(err.message || '')}` : ''}</p></div>
        <div class="ev-stack">
          <button class="primary wide ev-big" data-ev-do="retry-upload">重新上传录音</button>
          ${err?.status === 403 ? '<button class="secondary wide" data-ev-do="consent-retry">请家长确认隐私说明</button>' : ''}
          ${err?.status === 409 || err?.status === 410 ? '<button class="secondary wide" data-ev-do="reload">同步当前进度</button>' : ''}
          <button class="secondary wide" data-ev-do="rerecord">重新录一段</button>
        </div>`;
    }
    if (phase === 'prompting') {
      html += '<div class="ev-status" role="status">👂 仔细听一听…</div>';
    } else if (phase === 'requesting') {
      html += '<div class="ev-status" role="status">正在打开麦克风…</div>';
    } else if (phase === 'recording') {
      html += `<div class="ev-status" role="status"><span class="ev-recording-dot"></span>我在听，慢慢说</div>
        <div class="ev-meter" aria-hidden="true"><span></span></div>
        <button class="primary wide ev-big ev-finish-record" data-ev-do="finish-record">${icon('stop')}我说完了</button>`;
    } else {
      if (s.message) html += `<div class="ev-status" role="status">${evE(s.message)}</div>`;
      if (s.mode === 'daily' && s.feedback?.verdict === 'correct' && !s.simple) {
        html += `<div class="ev-star-small">⭐</div><button class="primary wide ev-big" data-ev-do="daily-next">下一个 ${icon('next')}</button>`;
      } else {
        const needsDemo = s.mode === 'evaluation' && s.data.current?.state === 'repeat' && !s.heardRepeat;
        if (needsDemo) html += `<button class="primary wide ev-big" data-ev-do="replay">${icon('speaker')}听一听，再跟读</button>`;
        else html += `<button class="primary wide ev-big" data-ev-do="record">${icon('mic')}${s.feedback || s.simple ? '我说一说' : '开始说'}</button>`;
      }
    }

    if (phase !== 'prompting' && phase !== 'requesting') {
      html += '<div class="ev-actions ev-center-actions">';
      if (s.mode === 'evaluation') {
        if (s.data.current?.state === 'repeat') {
          html += `<button class="secondary" data-ev-do="replay">${icon('speaker')}再听一遍</button>`;
        }
      } else if (s.simple) {
        html += `<button class="secondary" data-ev-do="simple">${icon('speaker')}再听简单的音</button>
          <button class="secondary" data-ev-do="return-word">回到刚才的词</button>`;
      } else {
        const t = s.data.tasks[s.index];
        html += `<button class="secondary" data-ev-do="demo">${icon('speaker')}${t.independent && !s.prompted ? '想听示范' : '再听一遍'}</button>`;
        html += `<button class="secondary" data-ev-do="help">需要帮助</button>`;
      }
      html += '</div>';
    }
    return html;
  }

  function evControls(s) {
    if (!evAlive(s)) return;
    const el = s.root.querySelector('#ev-controls');
    if (el) el.innerHTML = evControlHtml(s);
    evUpdateSecondary(s);
  }
  function evUpdateSecondary(s) {
    const busy = ['uploading','busy'].includes(s.phase);
    s.root.querySelectorAll('[data-ev-secondary]').forEach((b) => { b.disabled = busy; });
  }

  function evFooter(s) {
    const busy = ['uploading','busy'].includes(s.phase) ? 'disabled' : '';
    let html = '<div class="ev-footer">';
    if (s.mode === 'evaluation') {
      if (s.screen === 'item') {
        const c = s.data.current;
        if (!evGetPending(s)) html += `<button class="text-btn" data-ev-secondary data-ev-do="unknown" ${busy}>${c.state === 'repeat' ? '这个先不跟读' : '听提示'}</button>`;
        html += `<button class="text-btn" data-ev-secondary data-ev-do="skip" ${busy}>跳过这张</button>`;
      }
      html += `<button class="text-btn" data-ev-do="pause">保存并休息</button>`;
      if (s.data.status === 'active') html += `<button class="text-btn" data-ev-secondary data-ev-do="finish-early" ${busy}>${icon('lock')}提前结束</button>`;
      else if (s.screen === 'listening') html += `<button class="text-btn" data-ev-do="parent-report">${icon('lock')}家长查看报告</button>`;
    } else {
      if (s.screen === 'item') {
        html += `<button class="text-btn" data-ev-secondary data-ev-do="daily-skip" ${busy}>先跳过</button>`;
        const t = s.data.tasks[s.index];
        if (t?.tries) {
          html += `<button class="text-btn" data-ev-secondary data-ev-do="daily-next" ${busy}>下一个</button>`;
          html += `<button class="text-btn" data-ev-secondary data-ev-do="daily-review" ${busy}>${icon('lock')}家长复核（可选）</button>`;
        }
      }
      html += '<button class="text-btn" data-ev-do="pause">保存并休息</button>';
    }
    return html + '</div>';
  }

  function evDraw(s) {
    if (!evAlive(s)) return;
    const d = s.data;
    if (!d) return;
    let html = '';
    if (s.screen === 'intro') {
      const daily = s.mode === 'daily';
      const resumed = daily ? (d.completed > 0 || d.listening.some((q) => q.done)) : d.completed > 0;
      html = `${evEnvironment()}<div class="ev-card ev-center ev-intro">
        <div class="ev-big-emoji">${daily ? '🌱' : '🐰'}</div>
        <h2>${resumed ? '我们接着上次继续吧' : daily ? '开始今天的练习吧' : d.status !== 'active' ? '我们来玩听一听' : '一起读一读'}</h2>
        <p>${daily ? '先听一听，再动动小嘴巴。' : d.status !== 'active' ? '听一听声音，找出听到的图片。' : '慢慢说，不着急。累了可以保存进度，改天继续。'}</p>
        ${daily ? evStagePath(s.plan) : ''}
        ${daily && s.plan?.targets?.length ? `<p class="ev-note">今天练：${evE(s.plan.targets.map(evTargetLabel).join('、'))}。先自己说，需要时再听示范或点“需要帮助”。</p>` : ''}
        ${daily && d.shortages?.length ? `<p class="ev-note">${evE(d.shortages.join(' '))}</p>` : ''}
        ${evProgress((Number(d.spoken ?? d.completed) || 0) + (Number(d.skipped) || 0), d.total || 0)}
        <p class="ev-note">${daily ? `今天的练习：说过 ${Number(d.spoken ?? d.completed) || 0} · 跳过 ${Number(d.skipped) || 0} · 共 ${Number(d.total) || 0}` : `读一读：${Number(d.completed) || 0} / ${Number(d.total) || 0}`}</p>
        <button class="primary wide ev-big" data-ev-do="begin">${icon('play')}${resumed ? '继续' : '开始'}</button>
      </div>${evFooter(s)}`;
    } else if (s.screen === 'rest') {
      html = `<div class="ev-card ev-center ev-intro"><div class="ev-big-emoji">🌼</div>
        <h2>休息一下吧</h2><p>这一小节完成了。喝点水，伸伸懒腰，准备好了再继续。</p>
        ${evProgress(d.completed, d.total)}
        <div class="ev-stack"><button class="primary wide ev-big" data-ev-do="begin">继续读一读</button>
        <button class="secondary wide" data-ev-do="pause">保存进度，下次继续</button></div>
      </div>${evFooter(s)}`;
    } else if (s.screen === 'star') {
      html = `<div class="ev-card ev-center ev-intro"><div class="ev-star" aria-hidden="true">⭐</div>
        <h2>你说完啦！</h2><p>得到了一颗小星星</p>${evProgress(d.completed, d.total)}</div>`;
    } else if (s.screen === 'complete') {
      const daily = s.mode === 'daily';
      html = `<div class="ev-card ev-center ev-intro"><div class="ev-star" aria-hidden="true">🌟</div>
        <h2>${daily ? '今天的练习完成啦！' : '小测验完成啦！'}</h2>
        <p>谢谢你认真参与，现在可以休息一下。</p>
        <div class="ev-stack"><button class="primary wide ev-big" data-ev-do="home">${icon('home')}回到首页</button>
        ${!daily ? `<button class="secondary wide" data-ev-do="parent-report">${icon('lock')}家长查看报告</button>` : ''}</div></div>`;
      if (daily) {
        const reviewed = d.tasks.map((t, i) => t.tries ? `<div class="ev-row"><span>${evE(t.item.text)}</span><button class="secondary small" data-ev-do="review-index" data-index="${i}">家长复核（可选）</button></div>` : '').join('');
        if (reviewed) html += `<details class="ev-card ev-details"><summary>家长可选：回看今天的练习</summary>${reviewed}</details>`;
      }
    } else if (s.screen === 'listening') {
      const q = d.listening[s.listenIndex];
      const busy = s.phase === 'busy';
      const enabled = s.listened && s.phase === 'idle';
      html = `<div class="ev-session-progress"><span>听一听，分一分</span><span>${s.listenIndex + 1} / ${d.listening.length}</span></div>
        ${evProgress(d.listening.filter((x) => x.done).length, d.listening.length)}
        <div class="ev-card ev-center"><div class="ev-listen-icon" aria-hidden="true">👂</div>
        <h2>听一听，找出你听到的图片</h2>
        <button class="secondary ev-big" data-ev-do="listen-replay" ${busy || s.phase === 'prompting' ? 'disabled' : ''}>${icon('speaker')}${s.phase === 'prompting' ? '正在播放…' : '再听一遍'}</button>
        ${s.message ? `<p class="ev-status" role="status">${evE(s.message)}</p>` : ''}
        <div class="ev-listen-options">${['a','b'].map((side) => `<button class="ev-listen-option" data-ev-do="answer" data-answer="${side}" ${enabled ? '' : 'disabled'}>
          ${evPicture(q[side])}<strong>${evE(q[side]?.text || '')}</strong><small>${evE(q[side]?.pinyin || '')}</small></button>`).join('')}</div>
        </div>
        <div class="ev-footer"><button class="text-btn" data-ev-do="listen-skip" ${busy ? 'disabled' : ''}>跳过这道听辨题</button>
        <button class="text-btn" data-ev-do="pause">保存并休息</button>
        ${s.mode === 'evaluation' ? `<button class="text-btn" data-ev-do="parent-report">${icon('lock')}家长查看报告</button>` : ''}</div>`;
    } else if (s.screen === 'item') {
      if (s.mode === 'evaluation') {
        const c = d.current;
        const repeat = c.state === 'repeat';
        const prompt = repeat ? EV_PROMPTS.repeat : '请读一读';
        html = `${evEnvironment()}<div class="ev-session-progress"><span>第 ${Number(c.segment) || 1} 小节</span><span>${c.index + 1} / ${d.total}</span></div>
          ${evProgress(d.completed, d.total)}
          <div class="ev-card ev-center ev-task">
            <span class="ev-tag">${repeat ? '听一听，跟着说' : '读一读'}</span>
            ${evPicture({ imageUrl: c.imageUrl, emoji: c.emoji || '🌼' }, true)}
            <h2 class="ev-question">${evE(prompt)}</h2>
            <div class="ev-word">${evE(c.text || '')}</div>
            <div class="ev-pinyin">${evE(c.pinyin || '')}</div>
            <div id="ev-controls" class="ev-controls">${evControlHtml(s)}</div>
          </div>${evFooter(s)}`;
      } else {
        const t = d.tasks[s.index];
        const guide = state.library?.guides?.[evGuideId(t.sound)] || {};
        const hint = s.feedback?.hint;
        const hideWord = t.independent && !s.prompted && !s.simple;
        const stage = Math.max(1, Math.min(6, Number(t.stage) || 1));
        let hintHtml = '';
        if (s.simple) {
          hintHtml = `<div class="ev-hint"><h3>先练一个简单的音</h3>${evDiagram(t.sound)}
            <div class="ev-word">${evE(guide.char || t.sound)}</div><div class="ev-pinyin">${evE(guide.pinyin || '')}</div>
            <p>${evE(guide.tip || '看着口形，慢慢说。')}</p>
            ${s.simpleUrl ? `<button class="secondary" data-ev-do="play-simple">${icon('play')}听听自己的声音</button>` : ''}</div>`;
        } else if (hint) {
          hintHtml = `<div class="ev-hint"><span class="ev-tag">小提示 ${Number(hint.level) || 1}</span>`;
          if (hint.level === 1) hintHtml += `<p>慢慢听一遍，再试一次吧。</p><button class="secondary" data-ev-do="slow">${icon('speaker')}慢慢听</button>`;
          else if (hint.level === 2) hintHtml += `${evDiagram(t.sound)}<p>${evE(hint.text || guide.tip || '看看口形，慢慢说。')}</p>`;
          else hintHtml += `<p>可以先练一个简单的音，或者明天再练。</p><div class="ev-actions ev-center-actions">
            <button class="secondary" data-ev-do="simple">练一个简单的音</button><button class="secondary" data-ev-do="daily-skip">先跳过</button></div>`;
          hintHtml += '</div>';
        } else if (stage === 1 && !t.independent) {
          hintHtml = `<div class="ev-hint">${evDiagram(t.sound)}<p>${evE(guide.tip || '看看口形，慢慢说。')}</p></div>`;
        }
        html = `${evEnvironment()}<div class="ev-session-progress"><span>第 ${stage} 阶 · ${evE(EV_STAGES[stage - 1])}</span><span>${Math.min(s.index + 1, d.total)} / ${d.total}</span></div>
          ${evProgress(d.completed, d.total)}
          <div class="ev-card ev-center ev-task">
          <span class="ev-tag">${evE(evLabel({ warmup: '热身', core: '今天的练习', review: '复习一下' }, t.role, '今天的练习'))}</span>
          ${s.simple ? '' : evPicture(t.item, true)}
          ${s.simple ? '' : hideWord ? '<h2 class="ev-question">看看图片，试着自己说一说</h2>' : `<div class="ev-word ${[...String(t.item.text || '')].length > 5 ? 'ev-sentence' : ''}">${evE(t.item.text)}</div><div class="ev-pinyin">${evE(t.item.pinyin || '')}</div>`}
          ${hintHtml}
          <div id="ev-controls" class="ev-controls">${evControlHtml(s)}</div>
          </div>${evFooter(s)}`;
      }
    }
    s.body.innerHTML = html;
  }

  function evBindSession(s) {
    s.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ev-do]');
      if (!b || b.disabled || !s.body.contains(b) || !evAlive(s)) return;
      const action = b.dataset.evDo;
      evUnlock();
      const busy = ['uploading','busy'].includes(s.phase);
      if (action === 'pause') { evPause(s); return; }
      if (action === 'home') { renderHome(); return; }
      if (busy) return;
      switch (action) {
        case 'begin': evContinue(s, true); break;
        case 'record':
          if (s.phase === 'prompting' || s.rec) break;
          evInterrupt(s);
          s.message = '';
          s.phase = 'idle';
          evRunRecording(s);
          break;
        case 'finish-record': evFinishRecording(s); break;
        case 'replay': if (s.mode === 'evaluation') evPlayEvaluationPrompt(s); break;
        case 'demo': evPlayDaily(s, 'demo'); break;
        case 'help': {
          const task = s.data.tasks[s.index];
          evMarkPrompted(s);
          post(`/api/daily/${evId(s.data.id)}/action`, { action: 'help', index: s.index }).catch(() => {});
          try { sessionStorage.setItem('assist-return-daily', JSON.stringify({ dailyId: s.data.id, index: s.index })); } catch { /* ignore */ }
          if (typeof renderAssist === 'function') renderAssist({ soundId: evAssistSoundId(task) || null, fromDaily: true });
          break;
        }
        case 'slow': evPlayDaily(s, 'slow'); break;
        case 'simple':
          s.simple = true;
          s.simpleUrl = null;
          evPlayDaily(s, 'simple');
          break;
        case 'return-word':
          evInterrupt(s);
          s.simple = false;
          s.phase = s.feedback ? 'feedback' : 'idle';
          s.message = '';
          evDraw(s);
          break;
        case 'play-simple':
          if (s.simpleUrl) {
            evInterrupt(s);
            s.phase = 'idle';
            evDraw(s);
            evPlayUrl(s, s.simpleUrl);
          }
          break;
        case 'unknown': evEvaluationAction(s, 'unknown'); break;
        case 'skip': evEvaluationAction(s, 'skip'); break;
        case 'finish-early': evFinishEarly(s); break;
        case 'retry-upload': {
          const p = evGetPending(s);
          if (p) evUpload(s, p);
          break;
        }
        case 'consent-retry':
          evConsent(() => {
            if (evAlive(s)) {
              const p = evGetPending(s);
              if (p) evUpload(s, p);
            } else if (s.mode === 'evaluation') renderEvaluation(s.data.id);
            else renderDailyPractice();
          });
          break;
        case 'reload': evReloadSession(s); break;
        case 'rerecord': {
          const p = evGetPending(s);
          if (!p || p.promise) break;
          // 若上次上传结果不确定，先同步，避免重复提交。
          evRerecord(s, p);
          break;
        }
        case 'listen-replay': evPlayListening(s, false); break;
        case 'listen-skip': evAnswerListening(s, null); break;
        case 'answer': evAnswerListening(s, b.dataset.answer); break;
        case 'daily-next': evDailyAction(s, 'next'); break;
        case 'daily-skip': evDailyAction(s, 'skip'); break;
        case 'daily-review': evDailyReview(s); break;
        case 'review-index': evDailyReview(s, Number(b.dataset.index)); break;
        case 'parent-report':
          if (!evSuspendForDialog(s)) break;
          openParentGate(() => { if (evAlive(s)) evOpenReport(s.data.id); });
          break;
      }
    });
  }

  async function evRerecord(s, p) {
    evInterrupt(s);
    if (p.ambiguous) {
      s.phase = 'busy';
      evDraw(s);
      try {
        const recovered = await evRecoverUpload(p);
        if (!evAlive(s)) return;
        if (recovered) {
          evPending.delete(p.key);
          if (s.mode === 'evaluation') { s.data = recovered.evaluation; evContinue(s, false); }
          else { s.data = recovered.daily; evDailyResult(s, recovered, false); }
          return;
        }
      } catch (error) {
        if (!evAlive(s)) return;
        s.phase = 'upload_error';
        s.uploadError = error;
        evDraw(s);
        toast('暂时无法连接，录音仍保留着，请稍后再试');
        return;
      }
    }
    evPending.delete(p.key);
    s.uploadError = null;
    s.phase = 'idle';
    s.message = '';
    evDraw(s);
    evRunRecording(s);
  }

  // 以下内容仅供家长使用。
  function evSoundPicker(name, selected = [], max = 4) {
    const chip = (sound, label) => `<button type="button" class="ev-chip ${selected.includes(sound) ? 'ev-selected' : ''}" data-ev-sound="${sound}" aria-pressed="${selected.includes(sound)}">${evE(label)}</button>`;
    return `<div class="ev-sound-picker" data-ev-picker="${evE(name)}" data-max="${max}">
      <p class="ev-note">声母</p>
      ${EV_INITIALS.map((sound) => chip(sound, sound)).join('')}
      <p class="ev-note">韵母</p>
      ${EV_FINALS.map((sound) => chip(`final:${sound}`, sound.replace(/v/g, 'ü'))).join('')}
      <p class="ev-note">声调</p>
      ${EV_TONES.map((sound) => chip(`tone:${sound}`, ['','一声','二声','三声','四声'][Number(sound)])).join('')}
    </div>`;
  }
  function evPicked(root, name) {
    const picker = root.querySelector(`[data-ev-picker="${name}"]`);
    return picker ? [...picker.querySelectorAll('[aria-pressed="true"]')].map((b) => b.dataset.evSound) : [];
  }
  function evBindPicker(root, name, onChange) {
    const picker = root.querySelector(`[data-ev-picker="${name}"]`);
    if (!picker) return;
    picker.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ev-sound]');
      if (!b) return;
      const selected = b.getAttribute('aria-pressed') === 'true';
      const max = Number(picker.dataset.max) || 4;
      if (!selected && evPicked(root, name).length >= max) { toast(`最多选择 ${max} 个目标音`); return; }
      b.setAttribute('aria-pressed', String(!selected));
      b.classList.toggle('ev-selected', !selected);
      if (onChange) onChange(evPicked(root, name));
    });
  }

  function evCyclePanel(cycleData) {
    const cycle = cycleData?.cycle;
    if (!cycle) return '';
    const until = cycleData.retestDue ? '今天可以复评本轮目标' : `距离本轮复评还有 ${Number(cycleData.daysUntilRetest) || 0} 天`;
    const comparable = (cycleData.comparable || []).map((item) => {
      const current = item.currentIndependent;
      const currentText = current?.attempts ? `${current.correct}/${current.attempts}` : '还没有独立首答';
      const baselineText = item.baselineAccuracy == null ? '基线未测' : `基线自主 ${evPct(item.baselineAccuracy)}`;
      return `<li>${evE(item.label)}：${evE(baselineText)}，本轮独立首答 ${evE(currentText)}</li>`;
    }).join('');
    return `<div class="ev-cycle-panel">
      <p class="ev-note">第 ${cycle.week} 周 · 第 ${cycle.round} 个双周 · 本轮目标：${evE((cycle.goals || []).map((g) => g.label || evTargetLabel(g.id)).join('、'))}。${evE(until)}。${evE(cycleData.baselineNote || '')}</p>
      ${comparable ? `<ul class="ev-list">${comparable}</ul>` : ''}
      ${cycleData.summaryDue ? `<div class="ev-notice"><strong>周期摘要</strong><p>${evE(cycleData.summary?.note || '12 周观察窗口已到，请家长对照基线决定下一步。时间不会自动升级。')}</p></div>` : ''}
    </div>`;
  }

  function evAbilityPanel(profile) {
    if (!profile) return '';
    const rows = (profile.targets || []).slice(0, 12).map((item) => {
      const evidence = item.evidence || {};
      return `<article class="ev-pattern"><strong>${evE(item.label)} · ${evE(item.levelLabel || '未评估')}</strong>
        <p class="ev-note">听辨 ${Number(evidence.listening?.correct) || 0}/${Number(evidence.listening?.answered) || 0} · 提示下 ${Number(evidence.promptedImitation?.correct) || 0}/${Number(evidence.promptedImitation?.attempts) || 0} · 独立首答 ${Number(evidence.independentFirst?.correct) || 0}/${Number(evidence.independentFirst?.attempts) || 0} · 新材料 ${Number(evidence.novel?.correct) || 0}/${Number(evidence.novel?.attempts) || 0} · 隔日 ${Number(evidence.delayed?.correct) || 0}/${Number(evidence.delayed?.attempts) || 0}</p></article>`;
    }).join('');
    const unknown = (profile.unknown || []).slice(0, 16).map((item) => item.label || item.id).join('、');
    return `<section class="ev-card"><h2>能力档案</h2>
      <p class="ev-note">练习阶段和能力证据分开看。听辨、提示下表现、独立首答和新材料分别记录。首期没有生活样本时，不会记为自然掌握。</p>
      ${rows || '<p class="ev-note">还没有可汇总的练习或评测样本。</p>'}
      ${unknown ? `<p class="ev-note">尚未评估：${evE(unknown)}${(profile.unknown || []).length > 16 ? ' 等' : ''}。未测项目保持未知。</p>` : ''}
    </section>`;
  }

  function renderEvaluationCenter() { evParent(() => evRenderCenter()); }

  async function evRenderCenter() {
    const s = evOpen('evaluation-center', '评测中心', 'parent', true);
    if (!evChild()) {
      s.body.innerHTML = '<div class="ev-card"><p>请先在家长中心创建孩子档案。</p></div>';
      return;
    }
    try {
      const [history, daily] = await Promise.all([api('/api/evaluations'), api('/api/daily')]);
      if (!evAlive(s)) return;
      const list = history.evaluations || [];
      const last = list.find((e) => e.status === 'completed');
      const suggested = [...new Set([...(evChild()?.therapistTargets || []), ...(daily.plan?.targets || []), ...(last?.recommended || [])])].filter(Boolean).slice(0, 4);
      s.body.innerHTML = `
        <div class="ev-disclaimer">${EV_DISCLAIMER}</div>
        ${evEnvironment()}
        <section class="ev-card"><h2>${evE(evChild()?.nickname || '孩子')}的发音评测</h2>
          <p class="ev-note">请在安静环境陪孩子看字朗读，不要提前读出答案。孩子不认识时，再让他听提示后跟读。评测仍可随时保存，分几天完成。</p>
          <div class="ev-start-grid">
            <div class="ev-option-card"><h3>快速初筛</h3><p>每个声母两道词首题，共 42 题。约 10～15 分钟，每 7 题可以休息。这不是全部声韵调结论。</p><button class="primary wide" data-start="quick">开始快速初筛</button></div>
            <div class="ev-option-card"><h3>全面筛查</h3><p>在声母之外，分组观察韵母和四声。可以保存，分几次测完。没测到的项目保持未知。</p><button class="secondary wide" data-start="full">开始全面筛查</button></div>
            <div class="ev-option-card"><h3>专项深测</h3><p>选择 1～4 个目标音，结束时进行听辨。</p><button class="secondary wide" data-start="deep">开始专项深测</button></div>
            <div class="ev-option-card"><h3>复评</h3><p>使用另一组材料，只比较同一目标。建议每两周复评当前目标。</p><button class="secondary wide" data-start="retest">开始复评</button></div>
            <div class="ev-option-card"><h3>独立验证</h3><p>用没有练过的材料，看孩子能不能自己把字读清楚。</p><button class="secondary wide" data-start="verify">开始独立验证</button></div>
          </div>
          ${daily.retestDue ? '<div class="ev-notice">本轮目标已经到了复盘时间。时间只提醒复评，不会自动升级。</div>' : ''}
          ${evCyclePanel(daily.cycle)}
          ${daily.cycle?.needsParentConfirm ? '<div class="ev-notice">已有训练计划。请家长确认后开启 12 周观察周期，原有进度会保留。<button type="button" class="secondary small" data-cycle-confirm>确认开启周期</button></div>' : ''}
          ${evAbilityPanel(daily.cycle?.profile)}
          <details class="ev-details" ${suggested.length ? 'open' : ''}><summary>选择专项、复评或验证的目标音</summary>
            <p class="ev-note">专项深测需选择 1～4 个目标音。复评和独立验证可不选，默认使用本轮目标。</p>
            ${evSoundPicker('center', suggested, 4)}
            <label class="ev-check"><input type="checkbox" id="ev-retest-selected"> 复评或独立验证只测上面选中的目标音</label>
          </details>
        </section>
        <section class="ev-card"><div class="ev-row"><h2>当前训练计划</h2><button class="secondary small" data-plan>编辑计划</button></div>
          ${daily.plan ? evStagePath(daily.plan) : '<p class="ev-note">还没有训练计划。完成评测后，可以在报告中确认推荐计划。</p>'}
        </section>
        <section class="ev-card"><h2>历次评测</h2>
          ${list.length ? list.map((e) => `<article class="ev-history">
            <div><strong>${evE(evType(e.type))}</strong> <span class="ev-tag">${e.status === 'completed' ? '已结束' : '进行中'}</span>
            <p class="ev-note">${evE(evTime(e.createdAt))} · ${Number(e.completed) || 0}/${Number(e.total) || 0} 题${e.targets?.length ? ` · ${evE(e.targets.join('、'))}` : ''}${e.status === 'completed' && e.accuracy != null ? ` · ${e.promptMode === 'read' ? '朗读正确率' : '自主正确率'} ${evPct(e.accuracy)}` : ''}</p></div>
            <div class="ev-actions">${e.status === 'active' ? `<button class="primary small" data-resume="${evE(e.id)}">继续评测</button>` : ''}
            <button class="secondary small" data-report="${evE(e.id)}">${e.status === 'completed' ? '查看报告' : '查看当前记录'}</button></div>
          </article>`).join('') : '<p class="ev-note">还没有评测记录。</p>'}
        </section>`;
      evBindPicker(s.body, 'center');
      s.body.querySelector('[data-plan]').onclick = () => evOpenPlan();
      s.body.querySelectorAll('[data-start]').forEach((b) => {
        b.onclick = () => {
          const type = b.dataset.start;
          const selected = evPicked(s.body, 'center');
          if (type === 'deep' && !selected.length) {
            s.body.querySelector('details').open = true;
            toast('请选择 1～4 个需要专项评测的目标音');
            return;
          }
          const onlySelected = type === 'deep' || ((type === 'retest' || type === 'verify') && s.body.querySelector('#ev-retest-selected').checked);
          const sounds = onlySelected ? selected : [];
          startEvaluation(type, sounds);
        };
      });
      s.body.querySelector('[data-cycle-confirm]')?.addEventListener('click', async () => {
        try {
          await post('/api/cycle/confirm', {});
          toast('已开启观察周期');
          evRenderCenter();
        } catch (error) { toast(error.message || '确认失败'); }
      });
      s.body.querySelectorAll('[data-resume]').forEach((b) => { b.onclick = () => renderEvaluation(b.dataset.resume); });
      s.body.querySelectorAll('[data-report]').forEach((b) => { b.onclick = () => evOpenReport(b.dataset.report); });
    } catch (error) { evLoadError(s, error, evRenderCenter); }
  }

  function evVerdict(v) {
    if (!v) return '<span class="ev-muted">未记录</span>';
    const label = v.verdict === 'uncertain' && v.reviewed ? '已听过，暂不判断' : evLabel(EV_VERDICTS, v.verdict, '不确定');
    const detail = v.verdict === 'substitution' && v.detectedPhoneme ? ` → ${evE(v.detectedPhoneme)}` : '';
    const cls = Object.prototype.hasOwnProperty.call(EV_VERDICTS, v.verdict) ? v.verdict : 'uncertain';
    return `<span class="ev-verdict ev-v-${cls}">${evE(label)}${detail}</span>`;
  }

  function evGroups(report) {
    const sounds = report.sounds || [];
    const bySound = new Map(sounds.map((s) => [s.sound, s]));
    const used = new Set();
    const groups = [];
    const source = Array.isArray(report.groups) && report.groups.length ? report.groups : EV_GROUPS;
    for (const g of source) {
      if (!g || typeof g !== 'object') continue;
      const members = g.sounds || g.initials || g.phonemes || [];
      if (!Array.isArray(members)) continue;
      const list = [];
      for (const m of members) {
        const key = typeof m === 'string' ? m : m?.sound || m?.id;
        if (bySound.has(key) && !used.has(key)) { used.add(key); list.push(bySound.get(key)); }
      }
      if (list.length) groups.push({ label: g.label || g.name || g.title || '发音分组', sounds: list });
    }
    const rest = sounds.filter((s) => !used.has(s.sound));
    if (rest.length) groups.push({ label: groups.length ? '其他目标' : '目标音', sounds: rest });
    return groups;
  }

  const evReadMode = (evaluation) => evaluation?.promptMode === 'read';
  const evFirstLabel = (evaluation) => evReadMode(evaluation) ? '看字朗读' : '自主命名';
  const evRepeatLabel = (evaluation) => evReadMode(evaluation) ? '跟读' : '示范跟读';

  function evReportSummary(data) {
    const r = data.report || {};
    const sum = r.summary || {};
    const child = data.child;
    const age = child?.ageMonths;
    const comparison = r.comparison;
    const change = (n) => n > 0 ? `+${n}` : String(n);
    return `<div class="ev-disclaimer"><strong>温馨提示：</strong>${evE(r.disclaimer || EV_DISCLAIMER)}</div>
      <section class="ev-card"><h2>${evE(evType(data.evaluation.type))}报告</h2>
        <p class="ev-note">${child ? `${evE(child.nickname || '')} · ` : ''}${evE(evTime(data.evaluation.finishedAt || data.evaluation.createdAt))}${age != null ? ` · ${Math.floor(age / 12)} 岁 ${age % 12} 个月` : ''}</p>
        <div class="ev-stats">
          <div><strong>${Number(sum.completed) || 0}/${Number(sum.total) || 0}</strong><span>已完成题目</span></div>
          <div><strong>${evPct(sum.accuracy)}</strong><span>${evReadMode(data.evaluation) ? '看字朗读正确率' : '自主命名正确率'}</span></div>
          <div><strong>${Number(sum.pendingReview) || 0}</strong><span>待复核录音</span></div>
        </div>
        <p class="ev-note">${evReadMode(data.evaluation) ? '有效朗读' : '有效自主发音'} ${Number(sum.scored) || 0} 个，跳过 ${Number(sum.skipped) || 0} 题。建议复评时间：${evE(evTime(r.nextReviewAt) || '2～4 周后')}。</p>
      </section>
      <section class="ev-card"><h2>发音能力分布</h2>
        <div class="ev-legend">${Object.entries(EV_STATUS).map(([k, v]) => `<span class="ev-state ev-state-${k}">${evE(v)}</span>`).join('')}</div>
        ${evGroups(r).map((g) => `<div class="ev-group"><h3>${evE(g.label)}</h3><div class="ev-report-sounds">${g.sounds.map((x) => {
          const status = Object.prototype.hasOwnProperty.call(EV_STATUS, x.status) ? x.status : 'insufficient';
          return `<div class="ev-report-sound ev-state-${status}"><strong>${evE(x.label || x.sound)}</strong><span>${evE(EV_STATUS[status])}</span>
            <small>${evReadMode(data.evaluation) ? '朗读' : '自主'} ${Number(x.correct) || 0}/${Number(x.scored) || 0}${x.repeatScored ? ` · 跟读 ${Number(x.repeatCorrect) || 0}/${Number(x.repeatScored)}` : ''}</small></div>`;
        }).join('')}</div></div>`).join('') || '<p class="ev-note">暂无发音记录。</p>'}
        ${(r.unknown || []).length ? `<p class="ev-note">尚未评估：${evE(r.unknown.slice(0, 24).map((x) => x.label || x.id).join('、'))}${r.unknown.length > 24 ? ' 等' : ''}。未测项目保持未知，不会判为错误。</p>` : ''}
      </section>
      <section class="ev-card"><h2>规律性发音模式</h2>
        ${(r.patterns || []).length ? r.patterns.map((p) => `<div class="ev-pattern"><strong>${evE(p.label)}</strong><p>${evE((p.examples || []).join('；'))}</p><p class="ev-note">相关词语：${evE((p.words || []).join('、'))}</p></div>`).join('') : '<p class="ev-note">暂未发现重复出现的规律性发音模式。</p>'}
      </section>
      <section class="ev-card"><h2>年龄与语言环境</h2>
        ${(r.notes || []).length ? `<ul class="ev-list">${r.notes.map((n) => `<li>${evE(n)}</li>`).join('')}</ul>` : '<p class="ev-note">请结合孩子的年龄和日常语言环境理解本次结果。</p>'}
      </section>
      <section class="ev-card"><h2>与上次评测对比</h2>
        ${comparison ? `<p class="ev-note">对比 ${evE(evTime(comparison.createdAt))} 的评测，仅比较两次都有有效结果的同一目标。</p>
          <p>共同目标平均正确率：${evPct(comparison.before)} → <strong>${evPct(comparison.after)}</strong>（${evE(change(Number(comparison.change) || 0))} 个百分点）</p>
          <div class="ev-table-wrap"><table class="ev-table"><thead><tr><th>目标</th><th>上次</th><th>本次</th><th>变化</th></tr></thead><tbody>
          ${(comparison.sounds || []).map((c) => `<tr><td><strong>${evE(evTargetLabel(c.sound))}</strong></td><td>${evPct(c.before)}</td><td>${evPct(c.after)}</td><td>${evE(change(Number(c.change) || 0))}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="ev-note">暂无可对比的以往评测。</p>'}
      </section>`;
  }

  function evNewDraft(data, plan) {
    const r = data.report || {};
    const recommended = (r.recommended || []).map((x) => x.sound);
    const targets = recommended.length ? recommended.slice(0, 2) : [...(plan?.targets || [])];
    const stages = {};
    for (const sound of [...EV_INITIALS, ...targets, ...(plan?.targets || [])]) stages[sound] = plan?.stages?.[sound]?.stage || stages[sound] || 1;
    for (const rec of r.recommended || []) {
      if (Number.isInteger(rec.stage) && rec.stage >= 1 && rec.stage <= 6) stages[rec.sound] = rec.stage;
    }
    const cardQuota = plan?.cardQuota != null ? Number(plan.cardQuota) : undefined;
    return { targets, stages, sourceEvalId: data.evaluation.id, cardQuota };
  }

  function evPlanEditor(draft, plan, report = null, cardMain = null) {
    const recommended = report?.recommended || [];
    const pendingReview = Number(report?.summary?.pendingReview) || 0;
    const cardQuota = Number(draft.cardQuota ?? plan?.cardQuota) || 32;
    return `<div class="ev-plan-editor">
      ${pendingReview ? `<div class="ev-notice">还有 ${pendingReview} 条录音需要家长回听复核。请先完成复核，再确认训练计划。</div>` : ''}
      ${report ? (recommended.length ? `<p>推荐先练习：</p><ul class="ev-list">${recommended.map((x) => `<li><strong>${evE(evTargetLabel(x.sound))}</strong> — ${evE(x.reason || '')}${x.contrast ? `（注意与 ${evE(x.contrast)} 区分）` : ''}</li>`).join('')}</ul>` : '<p class="ev-note">本次没有特别需要加强的推荐音，可以手动选择练习目标。</p>') : ''}
      <label class="ev-note" for="ev-card-quota">每个音每天主练</label>
      <select id="ev-card-quota">
        ${[8, 16, 24, 32, 40, 48, 56, 64].map((size) => `<option value="${size}" ${cardQuota === size ? 'selected' : ''}>${size}</option>`).join('')}
      </select>
      <p class="ev-note">每组 16 个。默认每个音 32 个，也就是 2 组。每天先做主练，再做大约 12 个词的小测。保存后，今天已经做过的词会留下，还没做的题会按新计划重排。</p>
      ${evSoundPicker('plan', draft.targets, 4)}
      <div class="ev-plan-targets">${draft.targets.length ? draft.targets.map((sound) => {
        const m = plan?.mastery?.[sound];
        const stage = Number(draft.stages[sound] || 1);
        const rec = (cardMain?.sounds || []).find((item) => item.sound === sound);
        return `<div class="ev-plan-target"><p><strong>${evE(evTargetLabel(sound))}</strong> · 第 ${stage} 阶 · ${evE(EV_STAGES[stage - 1] || '')}</p>
          ${rec?.shortage ? `<p class="ev-note">${evE(rec.shortage)}</p>` : ''}
          ${m ? `<p class="ev-note">已练 ${Number(m.days) || 0} 天 · ${Number(m.words) || 0} 个词 · 首次正确率 ${evPct(m.accuracy)}${m.promptRate != null ? ` · 使用示范 ${evPct(m.promptRate)}` : ''}</p>
          ${m.ready && m.stage < 6 ? `<button type="button" class="secondary small" data-ev-advance="${evE(sound)}">独立表现已达到观察条件，请家长确认是否进阶</button>` : `<p class="ev-note">${evE(m.advanceReason || '独立样本还不够时，不自动升级。')}</p>`}` : ''}
        </div>`;
      }).join('') : '<p class="ev-note">请至少选择一个目标音。</p>'}</div>
      <button type="button" class="primary wide" data-ev-save-plan ${draft.targets.length && !pendingReview ? '' : 'disabled'}>${plan ? '保存训练计划' : '确认并开始按此计划练习'}</button>
    </div>`;
  }

  function evBindPlanEditor(s, container, plan, report, redraw) {
    const draft = s.draft;
    const quotaSelect = container.querySelector('#ev-card-quota');
    if (quotaSelect) {
      quotaSelect.onchange = () => {
        draft.cardQuota = Number(quotaSelect.value);
        draft.dirty = true;
      };
    }
    evBindPicker(container, 'plan', (selected) => {
      // 保留原有目标顺序，新增目标放在后面。
      draft.targets = [...draft.targets.filter((x) => selected.includes(x)), ...selected.filter((x) => !draft.targets.includes(x))];
      draft.dirty = true;
      redraw();
    });
    container.querySelectorAll('[data-ev-advance]').forEach((b) => {
      b.onclick = () => {
        const sound = b.dataset.evAdvance;
        draft.stages[sound] = Math.min(6, Number(draft.stages[sound] || 1) + 1);
        draft.dirty = true;
        redraw();
      };
    });
    const save = container.querySelector('[data-ev-save-plan]');
    if (save) save.onclick = () => {
      if (!draft.targets.length) { toast('请至少选择一个目标音'); return; }
      const childId = s.childId;
      evConsent(async () => {
        if (evChildId() !== childId) return;
        if (!evAlive(s)) {
          // 同意页面可能替换了当前视图；重新打开原页面。
          if (draft.sourceEvalId) evOpenReport(draft.sourceEvalId);
          else evOpenPlan();
          return;
        }
        save.disabled = true;
        try {
          const stages = Object.fromEntries(draft.targets.map((sound) => [sound, Number(draft.stages[sound] || 1)]));
          const cardQuota = Number(container.querySelector('#ev-card-quota').value);
          const body = { targets: draft.targets, stages, cardQuota };
          if (draft.sourceEvalId) body.sourceEvalId = draft.sourceEvalId;
          const result = await post('/api/plan', body);
          if (!evAlive(s)) return;
          toast('训练计划已保存');
          s.savedPlan = result.plan;
          const dialog = modal('训练计划已保存', `<div class="ev-dialog">${evStagePath(result.plan)}
            <div class="ev-stack"><button class="primary wide" id="ev-plan-practice">开始今天的主练</button>
            <button class="secondary wide" id="ev-plan-home">回到儿童首页</button></div></div>`);
          dialog.querySelector('#ev-plan-practice').onclick = () => { dialog.close(); startCardMain(); };
          dialog.querySelector('#ev-plan-home').onclick = () => { dialog.close(); renderHome(); };
          save.disabled = false;
        } catch (error) {
          if (evAlive(s)) { save.disabled = false; toast(error.message || '保存失败，请再试一次'); }
        }
      });
    };
  }

  function renderTrainingPlan() { evParent(() => evOpenPlan()); }
  async function evOpenPlan(sourceEvalId = null) {
    const s = evOpen('training-plan', '训练计划', 'parent', true);
    try {
      const [planData, history, cycleData, dailyData] = await Promise.all([
        api('/api/plan'), api('/api/evaluations'), api('/api/cycle'), api('/api/daily').catch(() => null),
      ]);
      if (!evAlive(s)) return;
      const plan = planData.plan;
      const source = sourceEvalId || plan?.sourceEvalId || (history.evaluations || []).find((e) => e.status === 'completed')?.id;
      let reportData = null;
      if (source) {
        try { reportData = await api(`/api/evaluations/${evId(source)}/report`); }
        catch (error) { if (error.status !== 404) throw error; }
      }
      if (!evAlive(s)) return;
      if (plan) {
        s.draft = {
          targets: [...plan.targets],
          stages: Object.fromEntries(plan.targets.map((x) => [x, plan.stages?.[x]?.stage || 1])),
          sourceEvalId: plan.sourceEvalId || null,
          cardQuota: plan.cardQuota != null ? Number(plan.cardQuota) : undefined,
        };
      } else if (reportData) s.draft = evNewDraft(reportData, null);
      else s.draft = {
        targets: (evChild()?.therapistTargets || []).filter(Boolean).slice(0, 4),
        stages: {}, sourceEvalId: null,
      };
      const draw = () => {
        const y = window.scrollY;
        const cycle = cycleData?.cycle;
        const suggestions = cycleData?.suggestions || [];
        const openEvals = (history.evaluations || []).filter((item) => item.status === 'active');
        s.body.innerHTML = `<section class="ev-card"><h2>${evE(evChild()?.nickname || '孩子')}的训练计划</h2>
          ${openEvals.length ? `<div class="ev-notice">还有评测没有做完。可以先做完，再改训练计划。${openEvals.map((item) => `<button type="button" class="secondary small" data-resume-eval="${evE(item.id)}">继续${evE(evType(item.type))}</button>`).join('')}</div>` : ''}
          ${cycle ? evCyclePanel(cycleData) : '<p class="ev-note">确认计划后开始 12 周观察。时间只提醒复盘，不会自动升级。</p>'}
          ${cycleData?.needsParentConfirm ? '<div class="ev-notice">已有训练计划。请家长确认后开启观察周期，原有进度会保留。<button type="button" class="secondary small" data-cycle-confirm>确认开启周期</button></div>' : ''}
          <div id="ev-plan-container">${evPlanEditor(s.draft, plan, reportData?.report || null, dailyData?.cardMain)}</div></section>
          ${evAbilityPanel(cycleData?.profile)}
          ${suggestions.length ? `<section class="ev-card"><h2>本轮建议</h2>${suggestions.map((item) => `<article class="ev-pattern"><strong>${evE(item.goal.label || evTargetLabel(item.goal.id))} · ${evE(item.suggestion.label)}</strong><p>${evE(item.suggestion.reason)}</p><p class="ev-note">能力：${evE(item.summary.levelLabel || '未评估')}。独立首答 ${Number(item.summary.evidence?.independentFirst?.correct) || 0}/${Number(item.summary.evidence?.independentFirst?.attempts) || 0}。</p><button type="button" class="secondary small" data-cycle-action="${evE(item.suggestion.action)}" data-cycle-target="${evE(item.goal.id)}">请家长确认：${evE(item.suggestion.label)}</button></article>`).join('')}</section>` : ''}
          <section class="ev-card"><h2>六个练习阶段</h2><ol class="ev-ladder">${EV_STAGES.map((x) => `<li>${evE(x)}</li>`).join('')}</ol>
          <p class="ev-note">先练到能发出，再减少提示，然后进入音节、词语和短句。听辨和对立词按需要穿插，不作为固定起点。日常保持只表示继续用短句练习，没有生活样本时不会记为自然掌握。独立进阶只作家庭观察参考：至少 3 个有效训练日、4 种材料、10 次独立首答、正确率至少 80%，并且有新材料和隔日无提示成功。全靠示范即使全对，也不算独立掌握。</p></section>`;
        s.body.querySelector('[data-cycle-confirm]')?.addEventListener('click', async () => {
          try {
            await post('/api/cycle/confirm', {});
            toast('已开启观察周期');
            evOpenPlan(sourceEvalId);
          } catch (error) { toast(error.message || '确认失败'); }
        });
        s.body.querySelectorAll('[data-cycle-action]').forEach((button) => {
          button.onclick = async () => {
            try {
              await post('/api/cycle/review', { action: button.dataset.cycleAction, targetId: button.dataset.cycleTarget, reason: '家长确认本轮建议' });
              toast('已记录家长确认');
              evOpenPlan();
            } catch (error) { toast(error.message || '确认失败'); }
          };
        });
        s.body.querySelectorAll('[data-resume-eval]').forEach((button) => {
          button.onclick = () => renderEvaluation(button.dataset.resumeEval);
        });
        evBindPlanEditor(s, s.body.querySelector('#ev-plan-container'), plan, reportData?.report || null, draw);
        window.scrollTo(0, y);
      };
      draw();
    } catch (error) { evLoadError(s, error, () => evOpenPlan(sourceEvalId)); }
  }

  function renderEvaluationReport(id) { evParent(() => evOpenReport(id)); }

  async function evOpenReport(id) {
    const s = evOpen('evaluation-report', '评测报告', 'center', true);
    s.reportId = id;
    s.filter = 'all';
    try {
      const [data, planData, session, dailyData] = await Promise.all([
        api(`/api/evaluations/${evId(id)}/report`),
        api('/api/plan'),
        api(`/api/evaluations/${evId(id)}`),
        api('/api/daily').catch(() => null),
      ]);
      if (!evAlive(s)) return;
      s.data = data;
      s.plan = planData.plan;
      s.session = session;
      s.cardMain = dailyData?.cardMain || null;
      s.draft = evNewDraft(data, s.plan);
      evDrawReport(s);
    } catch (error) { evLoadError(s, error, () => evOpenReport(id)); }
  }

  function evRecordHtml(record, item, evaluation) {
    const url = evUrl(record.audioUrl);
    const current = record.review?.verdict || '';
    const detected = record.effective?.detectedPhoneme || '';
    const target = item.targetSound;
    const stageLabel = record.stage === 'repeat' ? evRepeatLabel(evaluation) : evFirstLabel(evaluation);
    return `<div class="ev-record" data-record="${evE(record.id)}">
      <div class="ev-row"><div><strong>${stageLabel}</strong> ${evVerdict(record.effective)}</div>
      <button type="button" class="ev-star-button ${record.starred ? 'ev-selected' : ''}" data-report-action="star" data-record-id="${evE(record.id)}" aria-pressed="${Boolean(record.starred)}" ${url ? '' : 'disabled'}>${record.starred ? '★ 已标星' : '☆ 标星保留'}</button></div>
      ${url ? `<audio controls preload="none" src="${evE(url)}" aria-label="播放录音"></audio>` : '<p class="ev-note">录音已清理或不可用。</p>'}
      <p class="ev-note">自动分析：${evVerdict(record.result)}${record.result?.recognized ? ` · 识别内容：${evE(record.result.recognized)}` : ''}${record.review ? ' · <strong>已由家长复核</strong>' : ''}</p>
      <div class="ev-review-buttons">${Object.entries(EV_VERDICTS).map(([key, label]) => `<button type="button" class="ev-review-btn ${current === key ? 'ev-selected' : ''}" data-report-action="review" data-record-id="${evE(record.id)}" data-verdict="${key}" aria-pressed="${current === key}">${evE(label)}</button>`).join('')}
        ${record.review ? `<button type="button" class="ev-review-btn" data-report-action="clear-review" data-record-id="${evE(record.id)}">清除复核</button>` : ''}
      </div>
      <div class="ev-substitution" hidden><p class="ev-note">听起来像哪个声母？点一下即可保存。</p>
        <div class="ev-sound-picker">${EV_INITIALS.filter((x) => x !== target).map((x) => `<button type="button" class="ev-chip ${detected === x ? 'ev-suggested' : ''}" data-report-action="substitution" data-record-id="${evE(record.id)}" data-phoneme="${x}">${x}</button>`).join('')}</div>
      </div>
    </div>`;
  }

  function evShareHtml(s) {
    const shares = s.data.shares || [];
    const completed = s.data.evaluation.status === 'completed';
    return `<section class="ev-card" id="ev-shares"><h2>分享给言语治疗师</h2>
      <p class="ev-note">获得链接的人可以只读查看报告。录音默认不分享。</p>
      ${completed ? `<div class="ev-share-form"><label>有效期（天）<input type="number" id="ev-share-days" min="1" max="30" step="1" value="${Number(s.shareDays) || 7}"></label>
        <label class="ev-check"><input type="checkbox" id="ev-share-audio" ${s.shareAudio ? 'checked' : ''}> 同时分享孩子的录音</label>
        <button class="primary" data-report-action="share">创建分享链接</button></div>` : '<p class="ev-note">完成评测后可以分享报告。</p>'}
      <div class="ev-share-list">${shares.length ? shares.map((sh) => {
        const expired = Number(sh.expires_at) <= Date.now();
        const active = !sh.revoked_at && !expired;
        const link = evSharedLinks.get(sh.id);
        return `<div class="ev-share"><div class="ev-row"><div><strong>${sh.revoked_at ? '已撤销' : expired ? '已过期' : '有效'}</strong>
          <p class="ev-note">${sh.include_audio ? '包含录音' : '不含录音'} · 到期时间 ${evE(evTime(sh.expires_at))}</p></div>
          ${active ? `<button class="secondary small" data-report-action="revoke" data-share-id="${evE(sh.id)}">撤销链接</button>` : ''}</div>
          ${active && link ? `<div class="ev-share-link"><input type="text" readonly value="${evE(link)}" aria-label="分享链接"><button class="primary small" data-report-action="copy" data-share-id="${evE(sh.id)}">复制链接</button></div>` : ''}
          </div>`;
      }).join('') : '<p class="ev-note">还没有分享链接。</p>'}</div>
      <p class="ev-note">完整链接仅在创建时显示，请及时复制保存。</p></section>`;
  }

  function evDrawReport(s) {
    if (!evAlive(s)) return;
    const y = window.scrollY;
    const d = s.data;
    const ev = d.evaluation;
    const listening = d.evaluation.status === 'completed' ? (s.session?.listening || []) : [];
    const pendingListening = listening.some((q) => !q.done);
    const items = (d.items || []).filter((entry) => {
      if (s.filter === 'pending') return entry.records.some((r) => !r.review && r.result?.verdict && r.result.verdict !== 'correct');
      if (s.filter === 'starred') return entry.records.some((r) => r.starred);
      return true;
    });
    const recommended = (d.report.recommended || []).map((x) => x.sound);
    const deepTargets = recommended.length ? recommended : (d.report.sounds || []).filter((x) => x.status === 'insufficient').slice(0, 2).map((x) => x.sound);
    s.body.innerHTML = `${evReportSummary(d)}
      ${ev.status === 'active' ? `<div class="ev-notice ev-row"><span>这次评测尚未结束，当前报告只包含已保存的记录。</span><button class="secondary small" data-report-action="resume">继续评测</button></div>` : ''}
      ${listening.length ? `<section class="ev-card"><h2>听辨结果</h2>
        <p>已回答 ${listening.filter((q) => q.done && !q.skipped).length} / ${listening.length} 题，答对 ${listening.filter((q) => q.correct).length} 题，跳过 ${listening.filter((q) => q.skipped).length} 题。</p>
        ${pendingListening ? '<button class="secondary" data-report-action="resume">继续听辨题</button>' : ''}</section>` : ''}
      <section class="ev-card"><h2>下一步训练计划</h2><div id="ev-plan-container">${evPlanEditor(s.draft, s.plan, d.report, s.cardMain)}</div>
        <div class="ev-actions ev-top-space">${deepTargets.length ? `<button class="secondary" data-report-action="deep">专项深测：${evE(deepTargets.map(evTargetLabel).join('、'))}</button>` : ''}
        <button class="secondary" data-report-action="retest">开始复评</button></div></section>
      <section class="ev-card"><h2>逐词录音与复核</h2>
        <p class="ev-note">先听录音，再点选复核结果。报告会随复核更新。标星录音会长期保留。</p>
        <div class="ev-actions ev-filters">${[['all','全部'],['pending','待复核'],['starred','已标星']].map(([k,v]) => `<button class="secondary small ${s.filter === k ? 'ev-selected' : ''}" data-report-action="filter" data-filter="${k}">${v}</button>`).join('')}</div>
        ${items.length ? items.map((entry) => `<article class="ev-report-item">
          <div class="ev-row"><div><h3>${evE(entry.item.text)} <small>${evE(entry.item.pinyin || '')}</small></h3>
          <span class="ev-note">目标音 ${evE(entry.item.targetSound)}${entry.state === 'skipped' ? ' · 已跳过' : ''}</span></div>
          <button class="secondary small" data-report-action="demo" data-item-id="${evE(entry.item.id)}">${icon('speaker')}听示范</button></div>
          ${entry.records.length ? entry.records.map((r) => evRecordHtml(r, entry.item, s.data.evaluation)).join('') : '<p class="ev-note">没有录音。</p>'}
        </article>`).join('') : '<p class="ev-note">没有符合条件的记录。</p>'}
      </section>
      ${evShareHtml(s)}
      <section class="ev-card ev-danger-zone"><h2>删除评测</h2><p class="ev-note">删除后，这次评测的录音和分享链接也会一并删除，无法恢复。</p>
        <button class="ev-danger" data-report-action="delete">删除这次评测</button></section>`;
    const redrawPlan = () => {
      const container = s.body.querySelector('#ev-plan-container');
      container.innerHTML = evPlanEditor(s.draft, s.plan, d.report, s.cardMain);
      evBindPlanEditor(s, container, s.plan, d.report, redrawPlan);
    };
    evBindPlanEditor(s, s.body.querySelector('#ev-plan-container'), s.plan, d.report, redrawPlan);
    const days = s.body.querySelector('#ev-share-days');
    if (days) days.onchange = () => { s.shareDays = Number(days.value); };
    const audio = s.body.querySelector('#ev-share-audio');
    if (audio) audio.onchange = () => { s.shareAudio = audio.checked; };

    if (!s.reportBound) {
      s.reportBound = true;
      s.body.addEventListener('click', (e) => {
        const b = e.target.closest('[data-report-action]');
        if (b && !b.disabled && s.body.contains(b)) evReportAction(s, b);
      });
    }
    window.scrollTo(0, y);
  }

  async function evRefreshReport(s) {
    const data = await api(`/api/evaluations/${evId(s.reportId)}/report`);
    if (!evAlive(s)) return;
    s.data = data;
    if (!s.draft.dirty) s.draft = evNewDraft(data, s.plan);
    evDrawReport(s);
  }

  async function evCopy(text, input) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        toast('链接已复制');
        return;
      }
    } catch { /* 使用备用复制方式 */ }
    try {
      input.focus();
      input.select();
      input.setSelectionRange(0, input.value.length);
      if (document.execCommand('copy')) { toast('链接已复制'); return; }
    } catch { /* 手动复制 */ }
    toast('请长按或选中链接，手动复制');
  }

  async function evReportAction(s, b) {
    if (!evAlive(s)) return;
    const action = b.dataset.reportAction;
    const id = s.reportId;
    const recordId = b.dataset.recordId;
    if (action === 'filter') { s.filter = b.dataset.filter; evDrawReport(s); return; }
    if (action === 'resume') { renderEvaluation(id); return; }
    if (action === 'deep') {
      const recommended = (s.data.report.recommended || []).map((x) => x.sound);
      const targets = recommended.length ? recommended : (s.data.report.sounds || []).filter((x) => x.status === 'insufficient').slice(0, 2).map((x) => x.sound);
      startEvaluation('deep', targets.slice(0, 4));
      return;
    }
    if (action === 'retest') {
      const targets = s.data.evaluation.type === 'deep' ? s.data.evaluation.targets : [];
      startEvaluation('retest', targets || []);
      return;
    }
    if (action === 'demo') {
      evUnlock();
      s.root.querySelectorAll('audio').forEach((a) => a.pause());
      evPlayClips(s, [{ id: b.dataset.itemId }]).then((r) => {
        if (evAlive(s) && !r.ok && !r.cancelled) toast('示范音暂时无法播放');
      });
      return;
    }
    if (action === 'review' && b.dataset.verdict === 'substitution') {
      const box = b.closest('.ev-record').querySelector('.ev-substitution');
      box.hidden = !box.hidden;
      return;
    }
    if (action === 'copy') {
      const link = evSharedLinks.get(b.dataset.shareId);
      if (link) evCopy(link, b.parentElement.querySelector('input'));
      return;
    }
    if (action === 'delete') {
      const dialog = modal('删除这次评测？', `<div class="ev-dialog"><p>这次评测及其全部录音、分享链接将被永久删除。</p>
        <div class="ev-actions"><button class="secondary" id="ev-delete-cancel">取消</button><button class="ev-danger" id="ev-delete-confirm">确认删除</button></div></div>`);
      dialog.querySelector('#ev-delete-cancel').onclick = () => dialog.close();
      dialog.querySelector('#ev-delete-confirm').onclick = async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        try {
          await post(`/api/evaluations/${evId(id)}/delete`, {});
          if (!evAlive(s)) return;
          evPending.delete(`${s.childId}:evaluation:${id}`);
          dialog.close();
          toast('评测已删除');
          evRenderCenter();
        } catch (error) {
          button.disabled = false;
          toast(error.message || '删除失败');
        }
      };
      return;
    }
    if (s.reportBusy) return;
    let request;
    if (action === 'review') request = () => post(`/api/evaluations/${evId(id)}/review`, { recordId, verdict: b.dataset.verdict });
    else if (action === 'substitution') request = () => post(`/api/evaluations/${evId(id)}/review`, { recordId, verdict: 'substitution', detectedPhoneme: b.dataset.phoneme });
    else if (action === 'clear-review') request = () => post(`/api/evaluations/${evId(id)}/review`, { recordId, clear: true });
    else if (action === 'star') {
      const record = s.data.items.flatMap((x) => x.records).find((r) => r.id === recordId);
      if (!record) return;
      request = () => post('/api/privacy/audio', { id: recordId, kind: 'evaluation', action: 'star', starred: !record.starred });
    } else if (action === 'share') {
      const days = Number(s.body.querySelector('#ev-share-days')?.value);
      if (!Number.isInteger(days) || days < 1 || days > 30) { toast('分享有效期需为 1～30 天'); return; }
      const includeAudio = Boolean(s.body.querySelector('#ev-share-audio')?.checked);
      request = async () => {
        const result = await post(`/api/evaluations/${evId(id)}/share`, { days, includeAudio });
        evSharedLinks.set(result.id, new URL(result.url, location.origin).href);
        toast('分享链接已创建，请复制保存');
      };
    } else if (action === 'revoke') {
      request = async () => {
        await post(`/api/shares/${evId(b.dataset.shareId)}/revoke`, {});
        evSharedLinks.delete(b.dataset.shareId);
        toast('分享链接已撤销');
      };
    }
    if (!request) return;
    s.reportBusy = true;
    b.disabled = true;
    try {
      await request();
      if (evAlive(s)) await evRefreshReport(s);
    } catch (error) {
      if (evAlive(s)) toast(error.message || '操作失败，请再试一次');
    } finally {
      s.reportBusy = false;
      if (b.isConnected) b.disabled = false;
    }
  }

  function evaluationHomeHtml() {
    return `<section class="ev-home" id="ev-home" aria-live="polite"></section>`;
  }
  async function bindEvaluationHome() {
    const root = document.querySelector('#ev-home');
    const parentRoot = document.querySelector('#home-parent');
    if (!root) return;
    const token = state.viewToken;
    const childId = evChildId();
    const valid = () => root.isConnected && state.viewToken === token && evChildId() === childId;
    const paintPractice = (data) => {
      if (typeof paintHomePractice === 'function') paintHomePractice(data);
    };
    const clearQuizSlot = () => {
      const slot = document.querySelector('#daily-quiz-slot');
      if (slot) slot.innerHTML = '';
    };
    if (!childId) {
      root.innerHTML = `<div class="ev-card ev-home-card"><h2>请爸爸妈妈先创建孩子档案</h2>
        <button class="primary wide ev-big" data-home="parent">请家长帮忙</button></div>`;
      clearQuizSlot();
      if (typeof syncHomeTilesLayout === 'function') syncHomeTilesLayout();
      root.querySelector('[data-home]').onclick = () => openParentGate(() => renderParent());
      return;
    }
    try {
      const data = await api('/api/daily');
      if (!valid()) return;
      const plan = data.plan;
      const daily = data.daily;
      const cardMain = data.cardMain;
      let html = '';
      const quizStats = () => {
        const listeningDone = (daily?.listening || []).filter((q) => q.done).length;
        return {
          quizDone: daily?.status === 'completed',
          total: (daily?.total || 0) + (daily?.listening || []).length,
          spoken: (daily?.spoken ?? daily?.completed ?? 0) + listeningDone,
          skipped: Number(daily?.skipped) || 0,
        };
      };
      const quizTileHtml = () => {
        const { quizDone, total, spoken, skipped } = quizStats();
        const note = quizDone
          ? `已完成 · 共 ${total} 个`
          : `说过 ${spoken} · 跳过 ${skipped} · 共 ${total}`;
        return `<button type="button" class="home-tile tone-1" id="home-daily-quiz" data-home="daily">
          <span class="home-tile-picture" aria-hidden="true">📝</span>
          <strong>每日小测</strong>
          <span>${note}</span>
        </button>`;
      };
      if (plan && cardMain) {
        const sounds = cardMain.sounds || [];
        const cardDone = sounds.every((item) => item.done >= item.total);
        const cardStarted = sounds.some((item) => item.done > 0);
        const targets = (plan.targets || []).filter(Boolean).map(evTargetLabel).join('、');
        html += `<div class="ev-card ev-home-card">
  <div class="home-hero home-hero-static">
    <span class="home-hero-copy">
      <span class="ev-tag">今天的主练</span>
      <strong>${cardDone ? '今天的主练完成啦' : '一起动动小嘴巴吧'}</strong>
      <span>${targets ? `今天练 ${evE(targets)}` : ''}</span>
    </span>
  </div>
  ${sounds.map((item) => `<p>${evE(evTargetLabel(item.sound))} · 已练 ${item.done} / ${item.total} · 第 ${item.groupIndex} 组 / 共 ${item.groupCount} 组${item.shortage ? ` · ${evE(item.shortage)}` : ''}</p>`).join('')}
  <button class="primary wide ev-big" data-home="card-main">${cardDone ? '看看今天的主练' : cardStarted ? '继续今天的主练' : '开始主练'}</button>
</div>`;
      }
      root.innerHTML = html + evEnvironment();
      const quizSlot = document.querySelector('#daily-quiz-slot');
      if (quizSlot) {
        quizSlot.innerHTML = plan ? quizTileHtml() : '';
        const quizBtn = quizSlot.querySelector('[data-home="daily"]');
        if (quizBtn) {
          quizBtn.onclick = () => {
            if (!valid()) return;
            evPrepareGesture();
            renderDailyPractice();
          };
        }
      }
      if (parentRoot) parentRoot.innerHTML = '';
      paintPractice(data);
      if (typeof syncHomeTilesLayout === 'function') syncHomeTilesLayout();
      root.querySelectorAll('[data-home]').forEach((b) => {
        b.onclick = () => {
          if (!valid()) return;
          evPrepareGesture();
          if (b.dataset.home === 'card-main') startCardMain();
        };
      });
    } catch (error) {
      if (!valid()) return;
      root.innerHTML = `<div class="ev-card ev-center"><p>${evE(error.message || '暂时无法加载今天的练习')}</p><button class="secondary" data-home-retry>重新加载</button></div>`;
      clearQuizSlot();
      if (parentRoot) parentRoot.innerHTML = '';
      paintPractice({});
      if (typeof syncHomeTilesLayout === 'function') syncHomeTilesLayout();
      root.querySelector('[data-home-retry]').onclick = () => bindEvaluationHome();
    }
  }

  function evaluationParentHtml() {
    return `<section class="ev-parent" id="ev-parent"><div class="ev-card">
      <h2>今天的计划</h2>
      <p class="ev-note">这里决定今天练哪几个音、练到哪一阶。评测用来安排和复查这套计划。</p>
      <div class="ev-parent-actions">
        <button type="button" class="primary" data-ev-parent="center">评测中心与历史报告</button>
        <button type="button" class="secondary" data-ev-parent="plan">编辑训练计划</button>
        <button type="button" class="secondary" data-ev-parent="daily">每日小测</button>
      </div></div></section>`;
  }
  function bindEvaluationParent() {
    const root = document.querySelector('#ev-parent');
    if (!root) return;
    root.querySelectorAll('[data-ev-parent]').forEach((b) => {
      b.onclick = () => {
        // 此区域嵌入在已通过验证的家长中心。
        evAuthorize();
        if (b.dataset.evParent === 'center') evRenderCenter();
        else if (b.dataset.evParent === 'plan') evOpenPlan();
        else renderDailyPractice();
      };
    });
  }

  Object.assign(window, {
    renderEvaluationCenter, renderEvaluation, startEvaluation, renderEvaluationReport,
    renderDailyPractice, renderTrainingPlan, evaluationHomeHtml, bindEvaluationHome,
    evaluationParentHtml, bindEvaluationParent, evaluationCleanup,
  });
})();
