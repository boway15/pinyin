// Family accounts, child profiles, consent and per-child progress.
let familyState = null;
let familyAuthSettings = {};
let familyProgress = new Map();
let familyDirty = new Map();
let familySaveTimer = null;
let familySaveQueue = Promise.resolve();
let familySwitching = false;
let familyLastError = 0;
const FAMILY_LEGACY_KEYS = ['speech_practice_kids_v2', 'speech_practice_lessons_v1', 'speech_practice_guides_v1', 'speech_practice_progress_v1'];
const FAMILY_INITIALS = ['b','p','m','f','d','t','n','l','g','k','h','j','q','x','zh','ch','sh','r','z','c','s'];

const childStorage = {
  getItem(key) { return familyProgress.has(key) ? familyProgress.get(key) : null; },
  setItem(key, value) {
    value = String(value);
    if (familyProgress.get(key) === value) return;
    familyProgress.set(key, value);
    if (!familyState?.childId) return;
    familyDirty.set(key, value);
    clearTimeout(familySaveTimer);
    familySaveTimer = setTimeout(() => { familyFlush().catch(() => {}); }, 350);
  },
  removeItem(key) { familyProgress.delete(key); },
};

function familyChild() {
  return familyState?.children.find((c) => c.id === familyState.childId) || null;
}
function familyHeaders(extra = {}) {
  const headers = new Headers(extra);
  if (familyState?.childId && !headers.has('x-child-id')) headers.set('x-child-id', familyState.childId);
  return headers;
}

function familyFlush() {
  clearTimeout(familySaveTimer);
  familySaveTimer = null;
  const cid = familyState?.childId;
  if (cid && familyDirty.size) {
    const values = Object.fromEntries(familyDirty);
    familyDirty = new Map();
    familySaveQueue = familySaveQueue.catch(() => {}).then(async () => {
      try {
        const body = JSON.stringify({ values });
        const res = await fetch('/api/child-progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-child-id': cid },
          body,
          keepalive: body.length < 15000,
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          const error = new Error(data.error || '练习进度暂时没有保存成功');
          error.status = res.status;
          throw error;
        }
      } catch (error) {
        if (familyState?.childId === cid) {
          for (const [key, value] of Object.entries(values)) {
            if (!familyDirty.has(key)) familyDirty.set(key, value);
          }
        }
        if (Date.now() - familyLastError > 10000) {
          familyLastError = Date.now();
          toast('练习进度暂时没有保存成功，请检查网络。');
        }
        throw error;
      }
    });
    familySaveQueue.catch(() => {});
  }
  return familySaveQueue;
}
window.addEventListener('pagehide', () => { familyFlush().catch(() => {}); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) familyFlush().catch(() => {});
});

function familyClearLegacy() {
  try {
    for (const key of [...FAMILY_LEGACY_KEYS, 'speech_practice_prefs_v1']) localStorage.removeItem(key);
  } catch { /* Browser storage may be unavailable. */ }
}

async function familyLoad() {
  const res = await fetch('/api/me', { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || '请先登录');
    error.status = res.status;
    throw error;
  }
  if (data.legacyProgressAvailable) {
    const values = {};
    try {
      for (const key of FAMILY_LEGACY_KEYS) {
        const value = localStorage.getItem(key);
        if (value !== null) values[key] = value;
      }
      const old = localStorage.getItem('speech_practice_prefs_v1');
      if (!values.speech_practice_kids_v2 && old) {
        try {
          const parsed = JSON.parse(old);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            values.speech_practice_kids_v2 = JSON.stringify({ ...parsed, level: 'word' });
          }
        } catch { /* Ignore invalid legacy preferences. */ }
      }
    } catch { /* Browser storage may be unavailable. */ }
    if (Object.keys(values).length) {
      try {
        const migrated = await fetch('/api/child-progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-child-id': data.childId },
          body: JSON.stringify({ values, legacy: true }),
        });
        if (migrated.ok) {
          for (const [key, value] of Object.entries(values)) {
            if (!(key in data.progress)) data.progress[key] = value;
          }
          familyClearLegacy();
        }
      } catch { /* Keep legacy data in this browser and retry next time. */ }
    }
  } else if (data.family.id === 'default' && data.childId === 'default-child') {
    familyClearLegacy();
  }
  familyState = data;
  familyProgress = new Map(Object.entries(data.progress || {}).filter(([, v]) => typeof v === 'string'));
  familyDirty = new Map();
  const p = loadPrefs();
  Object.assign(state, p, { selected: new Set(p.selected) });
  return data;
}

async function familyRefresh() {
  const data = await api('/api/me');
  familyState = data;
  return data;
}

function familyRememberDestination(destination) {
  try {
    if (destination) sessionStorage.setItem('family_destination', destination);
    else sessionStorage.removeItem('family_destination');
  } catch { /* Optional navigation memory. */ }
}
function familyTakeDestination() {
  try {
    const value = sessionStorage.getItem('family_destination');
    sessionStorage.removeItem('family_destination');
    return value;
  } catch { return null; }
}
function familyResetPage(destination = '') {
  familySwitching = true;
  clearTimeout(familySaveTimer);
  familyDirty.clear();
  setView('switching', '');
  familyRememberDestination(destination);
  location.reload();
}
async function familyPrepareSwitch(discard = false) {
  // Leaving the current view stops recording and saves the current practice position.
  if (state.view === 'practice') savePracticeProgress();
  setView('switching', '<section class="center-page"><p>正在切换…</p></section>');
  if (discard) {
    clearTimeout(familySaveTimer);
    familyDirty.clear();
    await familySaveQueue.catch(() => {});
  } else {
    await familyFlush();
  }
  await sessionStatusQueue.catch(() => {});
}

async function familySwitchChild(id, destination = 'family') {
  if (familySwitching) return;
  if (id === familyState?.childId) {
    if (destination === 'family') renderFamily();
    else renderHome();
    return;
  }
  familySwitching = true;
  try {
    await familyPrepareSwitch();
    await post(`/api/children/${encodeURIComponent(id)}/select`, {});
    familyResetPage(destination);
  } catch (error) {
    familySwitching = false;
    toast(error.message);
    renderFamily();
  }
}

async function familyLogout() {
  try {
    try { await familyPrepareSwitch(); }
    catch (error) {
      if (!window.confirm('还有练习进度没有保存，仍然退出吗？')) {
        renderFamily();
        return;
      }
    }
    await post('/api/auth/logout', {});
    familyResetPage();
  } catch (error) {
    toast(error.message);
    renderFamily();
  }
}

function familyPrivacyText() {
  const days = familyState?.privacy?.retentionDays || 90;
  return `<div class="family-privacy">
    <p>兔兔构音面向说话不够清楚、需要构音练习的小朋友，帮助家庭一起练构音、学拼音，让发音更清晰。本应用也提供初步筛查，<strong>自动评测结果不是医学诊断</strong>。如有需要，请咨询言语治疗师或医生。</p>
    <ul>
      <li>我们会保存孩子的昵称、可选的出生年月和方言、练习进度、录音及评测结果。建议使用昵称，不必填写真实姓名。</li>
      <li>录音默认保存在本应用的服务器上。只有监护人另行同意后，才会将录音发送给管理员配置的第三方语音评测服务。</li>
      <li>录音默认保留 ${days} 天，家长标星的录音会长期保留。评测文字结果会保留到家长删除为止。</li>
      <li>监护人可以随时在家长中心导出记录、删除录音或删除孩子档案，也可以关闭云端评测。分享报告需要单独生成链接，并可随时撤销。</li>
    </ul>
  </div>`;
}
function familyConsentFields(cloud = false) {
  return `${familyPrivacyText()}
    <label class="family-check"><input type="checkbox" name="consent" required><span>我是孩子的监护人，已阅读并同意上述说明</span></label>
    <label class="family-check"><input type="checkbox" name="cloudConsent" ${cloud ? 'checked' : ''}><span>同意将孩子的录音发送到第三方服务进行语音评测（可选）</span></label>`;
}

function familyEnsureConsent(callback) {
  if (!familyState || familyState.family.consent) {
    if (typeof callback === 'function') callback();
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const show = () => {
      let accepted = false;
      const dialog = modal('儿童语音练习隐私与免责说明', `
        <form id="family-consent-form">${familyConsentFields()}
          <p class="note family-error" role="alert"></p>
          <button class="primary wide" type="submit">同意并继续</button>
        </form>`);
      dialog.addEventListener('close', () => { if (!accepted) resolve(false); });
      familySubmit(dialog.querySelector('form'), async (form) => {
        await post('/api/family/consent', {
          consent: form.elements.consent.checked,
          cloudConsent: form.elements.cloudConsent.checked,
        });
        await familyRefresh();
        accepted = true;
        dialog.close();
        dialog.remove();
        resolve(true);
        if (typeof callback === 'function') callback();
      });
    };
    if (state.view === 'practice' || state.view === 'home') {
      // The parent gate is required before a guardian gives consent from the child screen.
      openParentGate(show);
      const gate = document.querySelector('dialog[open]');
      if (gate) gate.addEventListener('close', () => {
        setTimeout(() => {
          if (!document.querySelector('#family-consent-form') && !familyState?.family.consent) resolve(false);
        }, 0);
      });
    } else show();
  });
}

function familySubmit(form, handler) {
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('[type="submit"]');
    const note = form.querySelector('.family-error');
    if (button?.disabled) return;
    if (button) button.disabled = true;
    if (note) note.textContent = '';
    try { await handler(form, new FormData(form)); }
    catch (error) {
      if (note) note.textContent = error.message;
      else toast(error.message);
    } finally {
      if (button) button.disabled = false;
    }
  });
}

async function renderFamilyLogin(message = '', mode = '') {
  try {
    const res = await fetch('/api/settings', { cache: 'no-store' });
    familyAuthSettings = await res.json();
  } catch { /* Use the last known settings. */ }
  const s = familyAuthSettings;
  const params = new URLSearchParams(location.search);
  const invite = params.get('invite') || '';
  if (!mode) {
    if (invite && s.multiFamily) mode = 'register';
    else if (s.needsSetup) mode = 'setup';
    else if (s.multiFamily) mode = 'login';
    else mode = 'pin';
  }
  let content = '';
  if (mode === 'pin') {
    content = `<p class="note">请输入家庭口令</p>
      <form class="family-form" id="family-auth">
        <label>家庭口令<input id="pin" name="pin" class="text-input" type="password" inputmode="numeric" required></label>
        <p class="note family-error" role="alert">${esc(message)}</p>
        <button class="primary wide" type="submit">进入</button>
      </form>`;
  } else if (mode === 'login') {
    content = `<form class="family-form" id="family-auth">
      <label>家庭账号<input name="account" class="text-input" autocomplete="username" autocapitalize="none" required></label>
      <label>密码<input name="password" class="text-input" type="password" autocomplete="current-password" required></label>
      <p class="note family-error" role="alert">${esc(message)}</p>
      <button class="primary wide" type="submit">登录</button>
    </form>`;
  } else if (mode === 'setup') {
    content = `<p class="note">请输入服务器启动日志中的一次性初始化码，创建管理员账号。</p>
      <form class="family-form" id="family-auth">
        <label>初始化码<input name="code" class="text-input" autocomplete="off" required></label>
        <label>管理员账号<input name="account" class="text-input" autocomplete="username" minlength="3" maxlength="32" required></label>
        <label>密码（至少 8 位）<input name="password" class="text-input" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
        <p class="note family-error" role="alert">${esc(message)}</p>
        <button class="primary wide" type="submit">创建管理员</button>
      </form>`;
  } else if (mode === 'register') {
    content = `<form class="family-form" id="family-auth">
      <label>邀请码<input name="invite" class="text-input" autocomplete="off" autocapitalize="characters" value="${esc(invite)}" required></label>
      <label>家庭账号<input name="account" class="text-input" autocomplete="username" autocapitalize="none" minlength="3" maxlength="32" placeholder="3～32 位字母、数字或汉字" required></label>
      <label>密码（至少 8 位）<input name="password" class="text-input" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
      <label>孩子昵称<input name="nickname" class="text-input" maxlength="20" placeholder="小朋友" required></label>
      <label>出生年月（可选）<input name="birthYm" class="text-input" type="month" min="1990-01" max="${new Date().toISOString().slice(0, 7)}"></label>
      <label>家庭常用方言（可选）<input name="dialect" class="text-input" maxlength="40" list="family-dialects" placeholder="普通话"></label>
      ${familyDialectList()}
      ${familyConsentFields()}
      <p class="note family-error" role="alert">${esc(message)}</p>
      <button class="primary wide" type="submit">注册并开始</button>
    </form>`;
  }
  const links = [];
  if (s.multiFamily && mode !== 'login') links.push('<button class="text-btn" data-auth="login">已有账号，去登录</button>');
  if (s.multiFamily && mode !== 'register') links.push('<button class="text-btn" data-auth="register">使用邀请码注册</button>');
  if (s.needsSetup && mode !== 'setup') links.push('<button class="text-btn" data-auth="setup">初始化管理员</button>');
  if (s.pinEnabled && mode !== 'pin') links.push('<button class="text-btn" data-auth="pin">使用原家庭口令</button>');
  if (!s.multiFamily && mode === 'pin') links.push('<button class="text-btn" data-auth="login">使用家庭账号登录</button>');
  setView('login', `<section class="center-page"><div class="panel login family-login">
    <div class="mascot">🐰</div><h1>兔兔构音</h1><p class="brand-slogan">练构音，学拼音，说话清晰</p>
    ${content}<div class="family-actions center">${links.join('')}</div>
  </div></section>`);
  app.querySelectorAll('[data-auth]').forEach((b) => { b.onclick = () => renderFamilyLogin('', b.dataset.auth); });
  familySubmit($('#family-auth'), async (form, fd) => {
    const body = Object.fromEntries(fd);
    const paths = { pin: '/api/login', login: '/api/auth/login', register: '/api/auth/register', setup: '/api/auth/setup' };
    if (mode === 'register') {
      body.consent = form.elements.consent.checked;
      body.cloudConsent = form.elements.cloudConsent.checked;
    }
    familyState = null;
    await post(paths[mode], body);
    if (location.search) history.replaceState(null, '', location.pathname);
    await boot();
  });
}

function familyDialectList() {
  return `<datalist id="family-dialects">${['普通话','粤语','闽南语','吴语','客家话','西南官话','湘语','赣语','其他'].map((d) => `<option value="${d}">`).join('')}</datalist>`;
}
function familyAge(child) {
  if (child.ageMonths == null) return '未填写年龄';
  const years = Math.floor(child.ageMonths / 12);
  const months = child.ageMonths % 12;
  return years ? `${years} 岁${months ? ` ${months} 个月` : ''}` : `${months} 个月`;
}

function familyParentHtml() {
  if (!familyState) return '';
  const child = familyChild();
  return `<div class="panel family-panel">
    <div class="family-between"><div><h2>${esc(child ? child.nickname : '还没有孩子档案')}</h2>
      <p class="note">${child ? esc(familyAge(child)) + (child.dialect ? ' · ' + esc(child.dialect) : '') + ` · 说完后等待 ${child.vadSilenceMs / 1000} 秒` : '请先创建孩子档案'}</p></div>
      <button class="secondary small" id="family-manage">孩子与家庭管理</button></div>
    ${familyState.children.length > 1 ? `<div class="family-actions">${familyState.children.map((c) =>
      `<button class="${c.id === child?.id ? 'primary' : 'secondary'} small" data-family-switch="${esc(c.id)}" aria-pressed="${c.id === child?.id}">${esc(c.nickname)}</button>`).join('')}</div>` : ''}
    ${!familyState.family.consent ? '<p class="note">开始评测前，请先阅读隐私说明。</p><button class="secondary small" id="family-consent">阅读并同意隐私说明</button>' : ''}
  </div>`;
}
function bindFamilyParent() {
  on('#family-manage', () => renderFamily());
  on('#family-consent', () => familyEnsureConsent(() => renderParent()));
  app.querySelectorAll('[data-family-switch]').forEach((b) => {
    b.onclick = () => familySwitchChild(b.dataset.familySwitch, 'parent');
  });
}

async function renderFamily() {
  const token = setView('family', `<section class="page">${pageHeader('孩子、账号与隐私')}<div id="family-content"><p class="note">正在加载…</p></div></section>`);
  bindBack();
  try {
    await familyFlush().catch(() => {});
    await familyRefresh();
    if (token !== state.viewToken) return;
    const f = familyState.family;
    const child = familyChild();
    const usage = familyState.cloudUsage;
    $('#family-content').innerHTML = `
      <div class="panel family-panel">
        <div class="family-between"><h2>孩子档案</h2><button class="primary small" id="family-add">添加孩子</button></div>
        ${familyState.children.map((c) => `<div class="list-item family-child">
          <div><strong>${esc(c.nickname)} ${c.id === child?.id ? '<span class="family-tag">当前</span>' : ''}</strong>
          <span class="note">${esc(familyAge(c))}${c.dialect ? ' · ' + esc(c.dialect) : ''}${c.therapistTargets.length ? ' · 指定音：' + esc(c.therapistTargets.join('、')) : ''}</span></div>
          <div class="family-actions">
            ${c.id !== child?.id ? `<button class="secondary small" data-select-child="${esc(c.id)}">切换</button>` : ''}
            <button class="secondary small" data-edit-child="${esc(c.id)}">编辑</button>
          </div></div>`).join('') || '<p class="note">还没有孩子档案，请添加一个孩子。</p>'}
      </div>
      ${child ? `<div class="panel family-panel">
        <h2>${esc(child.nickname)}的录音与隐私</h2>
        <p class="note">录音保留 ${familyState.privacy?.retentionDays || 90} 天，标星录音会长期保留。导出的文件包含练习和评测记录，不包含录音文件本身；录音可在下方单独下载。</p>
        ${usage ? `<p class="note">今天已使用云端评测 ${usage.used} / ${usage.limit} 次。</p>` : ''}
        <div class="family-actions">
          <button class="secondary" id="family-export">导出全部记录</button>
          <button class="secondary" id="family-audio">管理录音</button>
        </div>
        <div id="family-audio-list"></div>
      </div>` : ''}
      <div class="panel family-panel">
        <h2>监护人同意</h2>
        <form class="family-form" id="family-privacy-form">
          <details ${f.consent ? '' : 'open'}><summary>儿童语音练习隐私与免责说明</summary>${familyPrivacyText()}</details>
          ${f.consent ? `<p class="note">已于 ${esc(formatTime(f.consentAt))} 同意。</p>` : '<label class="family-check"><input type="checkbox" name="consent" required><span>我是孩子的监护人，已阅读并同意上述说明</span></label>'}
          <label class="family-check"><input type="checkbox" name="cloudConsent" ${f.cloudConsent ? 'checked' : ''}><span>允许将录音发送到第三方服务进行语音评测</span></label>
          <p class="note family-error" role="alert"></p>
          <div><button class="secondary" type="submit">保存隐私设置</button></div>
        </form>
      </div>
      <div class="panel family-panel">
        <h2>家庭账号</h2>
        <p class="note">${f.account ? `当前账号：<strong>${esc(f.account)}</strong>。登录后可在其他设备继续练习。` : '设置账号后，可以在其他手机或平板上继续使用。'}</p>
        <form class="family-form" id="family-account-form">
          <label>账号<input class="text-input" name="account" value="${esc(f.account)}" autocomplete="username" minlength="3" maxlength="32" ${f.account && !f.isAdmin ? 'readonly' : ''} required></label>
          ${f.account ? '<label>当前密码<input class="text-input" name="currentPassword" type="password" autocomplete="current-password" required></label>' : ''}
          <label>新密码（至少 8 位）<input class="text-input" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
          <label>再次输入新密码<input class="text-input" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
          ${f.isAdmin && !familyState.multiFamily ? '<label class="family-check"><input type="checkbox" name="enableMultiFamily"><span>同时开启多家庭模式，邀请其他家庭使用</span></label>' : ''}
          <p class="note family-error" role="alert"></p>
          <div class="family-actions"><button class="primary" type="submit">保存账号</button>
          ${!f.anonymous ? '<button class="secondary" type="button" id="family-logout">退出登录</button>' : ''}</div>
        </form>
      </div>
      ${f.isAdmin ? `<div class="panel family-panel"><h2>分享给其他家庭</h2>
        <p class="note">${familyState.multiFamily ? '多家庭模式已开启。每个家庭只能看到自己孩子的记录。' : '开启多家庭模式后，所有访问者都需要登录，管理员可通过邀请码邀请其他家庭。'}</p>
        <div class="family-actions">
        ${familyState.multiFamily ? '<button class="primary" id="family-admin">邀请家庭与试用统计</button>' : (f.account ? '<button class="primary" id="family-enable-multi">开启多家庭模式</button>' : '<p class="note">请先在上方设置管理员账号。</p>')}
        </div></div>` : ''}
      <div class="panel family-panel"><h2>使用反馈</h2>
        <form class="family-form" id="family-feedback">
          <label>使用体验<select name="rating" class="text-input"><option value="5">5 分 · 很好用</option><option value="4">4 分</option><option value="3" selected>3 分 · 一般</option><option value="2">2 分</option><option value="1">1 分 · 不好用</option></select></label>
          <label>遇到的问题或建议<textarea name="message" class="text-input" maxlength="1000" rows="3" placeholder="请不要填写孩子的真实姓名或联系方式"></textarea></label>
          <p class="note family-error" role="alert"></p>
          <div><button class="secondary" type="submit">提交反馈</button></div>
        </form>
      </div>
      ${child ? `<div class="panel family-panel"><h2>删除数据</h2>
        <p class="note">删除后无法恢复。家长录制的家庭示范音由同一家庭共享，可在示范音管理中替换。</p>
        <div class="family-actions">
          <button class="secondary family-danger" id="family-clear">清空${esc(child.nickname)}的全部记录</button>
          <button class="secondary family-danger" id="family-delete">删除${esc(child.nickname)}的档案</button>
        </div></div>` : ''}`;
    on('#family-add', () => familyEditChild(null));
    app.querySelectorAll('[data-select-child]').forEach((b) => { b.onclick = () => familySwitchChild(b.dataset.selectChild); });
    app.querySelectorAll('[data-edit-child]').forEach((b) => {
      b.onclick = () => familyEditChild(familyState.children.find((c) => c.id === b.dataset.editChild));
    });
    on('#family-export', familyExport);
    on('#family-audio', () => familyAudio().catch((e) => toast(e.message)));
    on('#family-logout', familyLogout);
    on('#family-admin', () => renderFamilyAdmin());
    on('#family-enable-multi', async () => {
      if (!window.confirm('开启后，所有访问者都需要登录。确定开启多家庭模式吗？')) return;
      try {
        await familyFlush();
        await post('/api/admin/multi-family', { enabled: true });
        await familyRestoreSelection();
        familyResetPage('admin');
      } catch (e) { toast(e.message); }
    });
    on('#family-clear', () => familyDeleteChild(child, true));
    on('#family-delete', () => familyDeleteChild(child, false));
    familySubmit($('#family-privacy-form'), async (form) => {
      await post('/api/family/consent', { consent: true, cloudConsent: form.elements.cloudConsent.checked });
      await familyRefresh();
      toast('隐私设置已保存。');
    });
    familySubmit($('#family-account-form'), async (form, fd) => {
      const body = Object.fromEntries(fd);
      if (body.password !== body.confirmPassword) throw new Error('两次输入的新密码不一致');
      await familyFlush();
      await post('/api/family/account', {
        account: body.account, password: body.password, currentPassword: body.currentPassword || '',
        enableMultiFamily: Boolean(form.elements.enableMultiFamily?.checked),
      });
      await familyRestoreSelection();
      familyResetPage(form.elements.enableMultiFamily?.checked ? 'admin' : 'family');
    });
    familySubmit($('#family-feedback'), async (form, fd) => {
      await post('/api/feedback', { rating: Number(fd.get('rating')), message: fd.get('message') });
      form.reset();
      toast('谢谢，反馈已提交。');
    });
  } catch (error) {
    if (token === state.viewToken) $('#family-content').innerHTML = `<p class="note">${esc(error.message)}</p>`;
  }
}

async function familyRestoreSelection() {
  if (familyState?.childId) await post(`/api/children/${encodeURIComponent(familyState.childId)}/select`, {});
}

function familyEditChild(child) {
  const c = child || { nickname: '', birthYm: '', dialect: '', therapistTargets: [], vadSilenceMs: 2000 };
  const waits = [...new Set([1200, 1500, 2000, 2500, 3000, 4000, 5000, c.vadSilenceMs])].sort((a, b) => a - b);
  const dialog = modal(child ? '编辑孩子档案' : '添加孩子', `
    <form class="family-form">
      <label>昵称<input class="text-input" name="nickname" maxlength="20" value="${esc(c.nickname)}" required></label>
      <label>出生年月（可选）<input class="text-input" name="birthYm" type="month" min="1990-01" max="${new Date().toISOString().slice(0, 7)}" value="${esc(c.birthYm)}"></label>
      <label>家庭常用方言（可选）<input class="text-input" name="dialect" maxlength="40" list="family-dialects" value="${esc(c.dialect)}" placeholder="普通话"></label>
      ${familyDialectList()}
      <label>说完后等待多久结束录音<select class="text-input" name="vadSilenceMs">${waits.map((w) => `<option value="${w}" ${w === c.vadSilenceMs ? 'selected' : ''}>${w / 1000} 秒${w === 2000 ? '（默认）' : ''}</option>`).join('')}</select></label>
      <fieldset class="family-targets"><legend>治疗师指定的目标音（可选，最多 4 个）</legend>
        <div class="family-sound-options">${FAMILY_INITIALS.map((s) => `<label><input type="checkbox" name="target" value="${s}" ${c.therapistTargets.includes(s) ? 'checked' : ''}><span>${s}</span></label>`).join('')}</div>
      </fieldset>
      <p class="note family-error" role="alert"></p>
      <button class="primary wide" type="submit">保存</button>
    </form>`);
  familySubmit(dialog.querySelector('form'), async (form, fd) => {
    const targets = fd.getAll('target');
    if (targets.length > 4) throw new Error('最多选择 4 个目标音');
    const body = {
      nickname: fd.get('nickname'), birthYm: fd.get('birthYm'), dialect: fd.get('dialect'),
      vadSilenceMs: Number(fd.get('vadSilenceMs')), therapistTargets: targets,
    };
    const result = await post(child ? `/api/children/${encodeURIComponent(child.id)}` : '/api/children', body);
    dialog.close();
    if (!child && !familyState.childId) await familySwitchChild(result.child.id);
    else await renderFamily();
  });
}

function familyDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function familyExport() {
  try {
    await familyFlush();
    const res = await fetch('/api/privacy/export', { headers: familyHeaders(), cache: 'no-store' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '导出失败');
    }
    familyDownload(await res.blob(), `练习记录-${new Date().toISOString().slice(0, 10)}.json`);
  } catch (e) { toast(e.message); }
}

async function familyAudio() {
  const token = state.viewToken;
  const data = await api('/api/privacy/audio');
  if (token !== state.viewToken) return;
  const box = $('#family-audio-list');
  box.innerHTML = `<p class="note">显示最近的练习录音和评测录音，每类最多 100 条。</p>` + (data.items.length ? data.items.map((a, i) => `
    <div class="family-audio">
      <div><strong>${esc(a.text)}</strong> <span class="note">${a.kind === 'evaluation' ? '评测' : '练习'} · ${esc(formatTime(a.createdAt))}</span></div>
      <audio controls preload="none" src="${esc(a.audioUrl)}"></audio>
      <div class="family-actions">
        <button class="secondary small" data-audio-star="${i}">${a.starred ? '★ 取消长期保留' : '☆ 长期保留'}</button>
        <a class="secondary small" href="${esc(a.audioUrl)}" download>下载</a>
        <button class="secondary small family-danger" data-audio-delete="${i}">删除录音</button>
      </div>
    </div>`).join('') : '<p class="note">还没有保存的录音。</p>');
  const change = async (a, body) => {
    try {
      await post('/api/privacy/audio', { id: a.id, kind: a.kind, ...body });
      await familyAudio();
    } catch (e) { toast(e.message); }
  };
  box.querySelectorAll('[data-audio-star]').forEach((b) => {
    b.onclick = () => { const a = data.items[Number(b.dataset.audioStar)]; change(a, { action: 'star', starred: !a.starred }); };
  });
  box.querySelectorAll('[data-audio-delete]').forEach((b) => {
    b.onclick = () => {
      if (window.confirm('确定删除这条录音吗？文字记录会保留。')) change(data.items[Number(b.dataset.audioDelete)], { action: 'delete' });
    };
  });
}

function familyDeleteChild(child, keepProfile) {
  const dialog = modal(keepProfile ? '清空孩子的全部记录' : '删除孩子档案', `
    <form class="family-form">
      <p>将永久删除<strong>${esc(child.nickname)}</strong>的全部录音、练习进度、评测报告和分享链接，无法恢复。${keepProfile ? '孩子的基本档案会保留。' : ''}</p>
      <label>请输入孩子的昵称确认<input class="text-input" name="confirm" autocomplete="off" required></label>
      <p class="note family-error" role="alert"></p>
      <button class="primary wide family-danger-solid" type="submit">永久删除</button>
    </form>`);
  familySubmit(dialog.querySelector('form'), async (form, fd) => {
    if (fd.get('confirm') !== child.nickname) throw new Error('昵称不一致，请重新输入');
    await familyFlush().catch(() => {});
    await post(`/api/children/${encodeURIComponent(child.id)}/delete`, { confirm: child.nickname, keepProfile });
    if (child.id === 'default-child') familyClearLegacy();
    familyResetPage('family');
  });
}

function familyCopyFallback(text) {
  const dialog = modal('复制邀请', `<p class="note">请长按或选中下面的内容进行复制。</p><textarea class="text-input family-copy" readonly rows="4">${esc(text)}</textarea>`);
  const area = dialog.querySelector('textarea');
  area.focus();
  area.select();
}
async function familyCopy(text) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('unavailable');
    await navigator.clipboard.writeText(text);
    toast('已复制');
  } catch { familyCopyFallback(text); }
}

async function renderFamilyAdmin() {
  const token = setView('family-admin', `<section class="page">${pageHeader('邀请家庭与试用统计')}<div id="family-admin-content"><p class="note">正在加载…</p></div></section>`);
  bindBack();
  try {
    const [inv, metrics, caps] = await Promise.all([
      api('/api/admin/invitations'), api('/api/admin/metrics'), api('/api/capabilities'),
    ]);
    if (token !== state.viewToken) return;
    const percent = (v) => v == null ? '暂无数据' : `${v}%`;
    const names = { local: '本地识别', iflytek: '讯飞', tencent: '腾讯云', http: '自定义评测服务' };
    const name = (n) => names[n] || n;
    const providers = caps.assessment?.providers || {};
    $('#family-admin-content').innerHTML = `
      <div class="panel family-panel"><h2>邀请其他家庭</h2>
        <p class="note">每个邀请码只能使用一次，14 天内有效。邀请不会让对方看到你孩子的记录。</p>
        <form class="family-actions" id="invite-form"><label>数量 <input class="text-input family-count" type="number" name="count" min="1" max="20" value="1" required></label>
          <button class="primary" type="submit">生成邀请码</button></form>
        <div>${inv.invitations.map((i) => {
          const available = !i.used_by && i.expires_at > Date.now();
          return `<div class="list-item family-child"><div><strong class="family-code">${esc(i.code)}</strong>
            <span class="note">${i.used_by ? '已使用' + (i.used_account ? ' · ' + esc(i.used_account) : '') : available ? '有效期至 ' + esc(formatTime(new Date(i.expires_at).toISOString())) : '已过期'}</span></div>
            ${available ? `<div class="family-actions"><button class="secondary small" data-copy-invite="${esc(i.code)}">复制邀请链接</button><button class="quiet" data-revoke-invite="${esc(i.code)}">撤销</button></div>` : ''}
          </div>`;
        }).join('') || '<p class="note">还没有邀请码。</p>'}</div>
      </div>
      <div class="panel family-panel"><h2>试用统计</h2>
        <div class="family-stats">
          <div><strong>${metrics.families}</strong><span>家庭</span></div>
          <div><strong>${metrics.children}</strong><span>孩子</span></div>
          <div><strong>${percent(metrics.evaluations.completionRate)}</strong><span>评测完成率（${metrics.evaluations.completed}/${metrics.evaluations.total}）</span></div>
          <div><strong>${metrics.practice.averageDays}</strong><span>近 7 天平均练习天数（${metrics.practice.activeChildren} 个孩子）</span></div>
          <div><strong>${percent(metrics.audio.successRate)}</strong><span>近 7 天评测录音处理成功率</span></div>
          <div><strong>${metrics.audio.p95Ms == null ? '暂无数据' : (metrics.audio.p95Ms / 1000).toFixed(1) + ' 秒'}</strong><span>评测耗时 P95</span></div>
        </div>
        <p class="note">音频转码：${caps.ffmpeg ? '可用' : '未安装 FFmpeg，将使用浏览器转换'}。当前评测引擎：${esc(name(caps.assessment?.primary || 'local'))}。</p>
        <p class="note">${Object.entries(providers).map(([n, p]) => `${esc(name(n))}：${p.available ? '可用' : '未配置'}`).join(' · ')}</p>
        ${Object.keys(metrics.engines).length ? `<div class="family-table-wrap"><table class="family-table"><thead><tr><th>引擎</th><th>评测数</th><th>人工复核</th><th>一致率</th><th>错误检出率</th><th>误报率</th><th>不确定率</th></tr></thead><tbody>
          ${Object.entries(metrics.engines).map(([n, e]) => `<tr><td>${esc(name(n))}</td><td>${e.total}</td><td>${e.reviewed}</td><td>${percent(e.agreementRate)}</td><td>${percent(e.errorDetectionRate)}</td><td>${percent(e.falseErrorRate)}</td><td>${percent(e.uncertainRate)}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="note">完成评测和人工复核后，这里会显示各评测引擎的对比。</p>'}
      </div>
      <div class="panel family-panel"><h2>已注册家庭</h2>
        ${inv.families.map((f) => `<div class="list-item family-child"><div><strong>${esc(f.account || (f.is_admin ? '默认家庭' : '未命名家庭'))}</strong>
          <span class="note">${f.children} 个孩子${f.is_admin ? ' · 管理员' : ''}${f.disabled ? ' · 已停用' : ''}</span></div>
          ${f.is_admin ? '' : `<button class="secondary small" data-family-status="${esc(f.id)}" data-disabled="${f.disabled ? 0 : 1}">${f.disabled ? '恢复使用' : '停用'}</button>`}
        </div>`).join('')}
      </div>
      <div class="panel family-panel"><h2>家长反馈</h2>
        ${metrics.feedback.map((f) => `<div class="family-audio"><strong>${esc(f.rating)} / 5</strong> <span class="note">${esc(formatTime(f.created_at))}</span><p class="family-message">${esc(f.message || '未填写文字')}</p></div>`).join('') || '<p class="note">还没有反馈。</p>'}
      </div>`;
    familySubmit($('#invite-form'), async (form, fd) => {
      await post('/api/admin/invitations', { count: Number(fd.get('count')) });
      await renderFamilyAdmin();
    });
    app.querySelectorAll('[data-copy-invite]').forEach((b) => {
      b.onclick = () => familyCopy(`${location.origin}/?invite=${encodeURIComponent(b.dataset.copyInvite)}`);
    });
    app.querySelectorAll('[data-revoke-invite]').forEach((b) => {
      b.onclick = async () => {
        try { await post('/api/admin/invitations/revoke', { code: b.dataset.revokeInvite }); await renderFamilyAdmin(); }
        catch (e) { toast(e.message); }
      };
    });
    app.querySelectorAll('[data-family-status]').forEach((b) => {
      b.onclick = async () => {
        const disabled = b.dataset.disabled === '1';
        if (disabled && !window.confirm('停用后，这个家庭将无法登录。确定停用吗？')) return;
        try { await post('/api/admin/families/status', { id: b.dataset.familyStatus, disabled }); await renderFamilyAdmin(); }
        catch (e) { toast(e.message); }
      };
    });
  } catch (e) {
    if (token === state.viewToken) $('#family-admin-content').innerHTML = `<p class="note">${esc(e.message)}</p>`;
  }
}

function familyReportEvent(kind) {
  if (!familyState?.childId) return;
  fetch('/api/events', {
    method: 'POST', headers: familyHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ kind }), keepalive: true,
  }).catch(() => {});
}
