const { getSound } = require('../../utils/words.js');
const config = require('../../config.js');
const player = require('../../utils/player.js');
const recorder = require('../../utils/recorder.js');
const api = require('../../utils/api.js');
const session = require('../../utils/session.js');
const scoring = require('../../utils/scoring.js');

const toast = (title) => wx.showToast({ title, icon: 'none' });
const NO_SCORE = { scoring: false, result: null, scoreError: '', uploaded: false, observation: '' };

Page({
  data: {
    word: null, index: 0, total: 0, mine: '', playing: '',
    recording: false, canRecord: config.recording,
    online: api.online(), signedIn: false, needLogin: false, localOnly: false, ...NO_SCORE,
  },

  onLoad({ id, index }) {
    const sound = getSound(id);
    if (!sound) { wx.reLaunch({ url: '/pages/index/index' }); return; }
    this.soundId = id;
    this.words = sound.words;
    wx.setNavigationBarTitle({ title: `练习 ${id}` });
    this.show(Math.min(Math.max(Number(index) || 0, 0), this.words.length - 1));
  },

  onShow() { this.visible = true; this.connect(); },
  onHide() { this.visible = false; this.stopAll(); },
  onUnload() { this.visible = false; this.stopAll(); this.scoreRun = null; recorder.remove(this.data.mine); },

  // Looking, listening and local recording keep working when this fails.
  async connect() {
    if (!api.online()) return;
    try {
      await session.load();
      this.setData({ signedIn: true, needLogin: false });
    } catch (error) {
      this.setData({ signedIn: false, needLogin: Boolean(error.ticket) });
    }
  },

  stopAll() {
    this.request = null;
    player.stop();
    recorder.cancel();
    if (this.data.recording) this.setData({ recording: false });
  },

  show(index) {
    this.stopAll();
    recorder.remove(this.data.mine);
    this.clearScore();
    this.setData({ word: this.words[index], index, total: this.words.length, mine: '' });
  },

  prev() { if (this.data.index > 0) this.show(this.data.index - 1); },
  next() { if (this.data.index < this.data.total - 1) this.show(this.data.index + 1); },

  play(names) {
    const { word, mine } = this.data;
    const sources = { demo: word.audio, mine };
    player.play(names.map((name) => ({ name, src: sources[name] })), (playing, error) => {
      this.setData({ playing });
      if (error) toast('播放失败，请再试一次');
    });
  },
  playDemo() { this.play(['demo']); },
  playMine() { this.play(['mine']); },
  compare() { this.play(['demo', 'mine']); },

  toggleRecord() {
    if (this.data.recording) { recorder.stop(); return; }
    if (this.request) return;
    if (this.needsConsent()) { this.askConsent(() => this.toggleRecord()); return; }
    player.stop();
    const request = {};
    this.request = request;
    const active = () => this.request === request && this.visible;
    const fail = (error) => {
      if (this.request !== request) return;
      this.request = null;
      this.explainDenied(error);
    };
    const authorize = () => wx.authorize({
      scope: 'scope.record',
      success: () => { if (active()) this.record(request); },
      fail,
    });
    if (wx.requirePrivacyAuthorize) wx.requirePrivacyAuthorize({ success: authorize, fail });
    else authorize();
  },

  record(request) {
    const end = (changes) => {
      if (this.request !== request) return false;
      this.request = null;
      this.setData({ recording: false, ...changes });
      return true;
    };
    const started = recorder.start({
      onStart: () => { if (this.request === request) this.setData({ recording: true }); },
      onDone: ({ tempFilePath, duration }) => {
        if (duration < 300) {
          recorder.remove(tempFilePath);
          if (end({})) toast('录音太短，请再读一次');
          return;
        }
        const old = this.data.mine;
        if (!end({ mine: tempFilePath })) { recorder.remove(tempFilePath); return; }
        recorder.remove(old);
        this.clearScore();
        if (this.data.signedIn && !this.data.localOnly && !this.needsConsent()) this.score();
      },
      onError: () => { if (end({})) toast('录音失败，请再试一次'); },
    });
    if (!started) { this.request = null; toast('请稍等一下再录'); }
  },

  explainDenied(error) {
    if (/privacy/i.test((error && error.errMsg) || '')) { toast('同意隐私指引后才能录音'); return; }
    wx.showModal({
      title: '需要麦克风权限',
      content: this.data.online
        ? '录音用于和示范音对比，登录后还可以评分。不录音也可以继续看图和听示范。'
        : '录音只用于和示范音对比，不会上传。不录音也可以继续看图和听示范。',
      confirmText: '去设置',
      cancelText: '先不录',
      success: ({ confirm }) => { if (confirm) wx.openSetting(); },
    });
  },

  needsConsent() {
    const me = session.current();
    return Boolean(this.data.signedIn && !this.data.localOnly && me && !me.consent);
  },

  askConsent(next) {
    wx.showModal({
      title: '请监护人确认',
      content: '录音会上传到你的家庭服务器，用于评分和练习记录，默认保存 90 天，不发送给第三方。不同意时，录音只留在手机上，不评分。',
      confirmText: '同意',
      cancelText: '不同意',
      success: async ({ confirm }) => {
        if (confirm) {
          try { await session.agree(); } catch (error) { toast(error.message); return; }
        } else {
          this.setData({ localOnly: true });
        }
        if (this.visible) next();
      },
    });
  },

  clearScore() {
    this.scoreRun = null;
    this.attemptId = '';
    this.setData(NO_SCORE);
  },

  requestScore() {
    if (this.data.scoring || this.data.recording || !this.data.mine) return;
    if (this.data.localOnly) this.setData({ localOnly: false });
    if (this.needsConsent()) { this.askConsent(() => { if (!this.data.localOnly) this.score(); }); return; }
    this.score();
  },

  practiceSession() {
    if (!this.sessionTask) {
      this.sessionTask = scoring.createSession(this.soundId, this.words.map((w) => w.serverId));
      this.sessionTask.catch(() => { this.sessionTask = null; });
    }
    return this.sessionTask;
  },

  // A later word, recording or page exit replaces scoreRun, so late results are ignored.
  async score() {
    const run = {};
    this.scoreRun = run;
    const { word, mine } = this.data;
    const active = () => this.scoreRun === run;
    this.setData({ scoring: true, result: null, scoreError: '' });
    try {
      if (!this.attemptId) {
        const sessionId = await this.practiceSession();
        if (!active()) return;
        const id = await scoring.upload(sessionId, word.serverId, mine);
        if (!active()) return;
        this.attemptId = id;
        this.setData({ uploaded: true });
      }
      const result = await scoring.assess(this.attemptId);
      if (active()) this.setData({ scoring: false, result });
    } catch (error) {
      if (active()) this.setData({ scoring: false, scoreError: error.message });
    }
  },

  openLogin() { wx.navigateTo({ url: '/pages/login/login' }); },

  deleteMine() {
    player.stop();
    this.clearScore();
    recorder.remove(this.data.mine);
    this.setData({ mine: '' });
  },
});
