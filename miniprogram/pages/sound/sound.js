const { getSound } = require('../../utils/words.js');
const player = require('../../utils/player.js');

Page({
  data: { sound: null, playing: '' },

  onLoad({ id }) {
    const sound = getSound(id);
    if (!sound) { wx.reLaunch({ url: '/pages/index/index' }); return; }
    wx.setNavigationBarTitle({ title: `声母 ${id}` });
    this.setData({ sound });
  },

  onHide() { player.stop(); },
  onUnload() { player.stop(); },

  playWord(e) {
    const word = this.data.sound.words[e.currentTarget.dataset.index];
    if (this.data.playing === word.text) { player.stop(); return; }
    player.play([{ name: word.text, src: word.audio }], (playing, error) => {
      this.setData({ playing });
      if (error) wx.showToast({ title: '播放失败，请再试一次', icon: 'none' });
    });
  },

  openWord(e) {
    wx.navigateTo({ url: `/pages/practice/practice?id=${this.data.sound.id}&index=${e.currentTarget.dataset.index}` });
  },
});
