const api = require('../../utils/api.js');
const session = require('../../utils/session.js');
const player = require('../../utils/player.js');
const recorder = require('../../utils/recorder.js');

const MARKS = { stable: '家长：清楚', unstable: '家长：需再练', skip: '已跳过' };
const OBSERVE = {
  understood: '我能听懂', unclear: '我听不太清楚', unsure: '我也拿不准', interference: '录音有干扰',
};
const STATUS = {
  matched: '读得清楚', practice: '需要再练', uncertain: '建议回听', retry: '建议重录', legacy: '参考分',
};
const pad = (n) => String(n).padStart(2, '0');

function timeText(iso) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function view(item) {
  const result = item.assessment;
  const decision = result && result.decision && result.decision.version === 1 ? result.decision : null;
  let score = '未评分';
  if (decision && decision.state === 'retry_audio') score = '建议重录';
  else if (result && result.noSpeech) score = '没听清';
  else if (result && typeof result.score === 'number') {
    score = decision && decision.state === 'uncertain' ? `${result.score} 分 · 建议回听` : `${result.score} 分`;
  } else if (decision) {
    score = STATUS[decision.state] || '建议回听';
  }
  return {
    id: item.id,
    text: (item.word && (item.word.speak || item.word.text)) || '已移除的词',
    sound: (item.sound && item.sound.label) || '',
    time: timeText(item.created_at),
    score,
    mark: MARKS[item.mark] || '',
    observation: item.observation || '',
    observationText: OBSERVE[item.observation] || '',
    parentMessage: decision ? (decision.parentMessage || '') : '',
    audioUrl: item.audioUrl || '',
  };
}

Page({
  data: { items: [], children: [], child: null, loading: true, message: '', needLogin: false, playing: '' },

  onShow() { this.refresh(); },
  onHide() { this.stop(); },
  onUnload() { this.refreshRun = null; this.stop(); },
  async onPullDownRefresh() {
    await this.refresh();
    wx.stopPullDownRefresh();
  },

  async refresh() {
    const run = {};
    this.refreshRun = run;
    this.setData({ loading: true, message: '', needLogin: false });
    try {
      const { children, child } = await session.load();
      const { items } = await api.request({ path: '/api/history' });
      if (this.refreshRun === run) this.setData({ loading: false, children, child, items: items.map(view) });
    } catch (error) {
      if (this.refreshRun !== run) return;
      this.setData({ loading: false, items: [], message: error.message, needLogin: Boolean(error.ticket) });
    }
  },

  chooseChild() {
    const { children } = this.data;
    wx.showActionSheet({
      itemList: children.slice(0, 6).map((c) => c.nickname),
      success: async ({ tapIndex }) => {
        this.stop();
        try { await session.selectChild(children[tapIndex].id); } catch (error) { this.setData({ message: error.message }); return; }
        this.refresh();
      },
    });
  },

  stop() {
    this.playRun = null;
    player.stop();
    if (this.data.playing) this.setData({ playing: '' });
  },

  async play(e) {
    const { id, url } = e.currentTarget.dataset;
    const same = this.data.playing === id;
    this.stop();
    if (same) return;
    const run = {};
    this.playRun = run;
    this.setData({ playing: id });
    let file = '';
    try {
      file = await api.download(url);
    } catch (error) {
      if (this.playRun !== run) return;
      this.setData({ playing: '' });
      wx.showToast({ title: error.message, icon: 'none' });
      return;
    }
    if (this.playRun !== run) { recorder.remove(file); return; }
    player.play([{ name: id, src: file }], (playing, error) => {
      if (!playing) recorder.remove(file);
      if (this.playRun !== run) return;
      this.setData({ playing });
      if (error) wx.showToast({ title: '这段录音的格式无法在手机上播放', icon: 'none' });
    });
  },

  openLogin() { wx.navigateTo({ url: '/pages/login/login' }); },

  observe(e) {
    const { id } = e.currentTarget.dataset;
    wx.showActionSheet({
      itemList: ['我能听懂', '我听不太清楚', '我也拿不准', '录音有干扰', '撤销观察'],
      success: async ({ tapIndex }) => {
        const values = ['understood', 'unclear', 'unsure', 'interference', null];
        try {
          await api.request({
            path: `/api/attempts/${id}/observation`,
            method: 'POST',
            data: { observation: values[tapIndex] },
          });
          this.refresh();
        } catch (error) {
          wx.showToast({ title: error.message, icon: 'none' });
        }
      },
    });
  },
});
