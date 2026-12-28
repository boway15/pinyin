const config = require('../../config.js');
const api = require('../../utils/api.js');
const session = require('../../utils/session.js');

Page({
  data: { recording: config.recording, demoAudio: config.demoAudio, online: api.online(), account: '' },

  onShow() {
    const me = session.current();
    this.setData({ account: me ? me.account : '' });
  },

  unbind() {
    wx.showModal({
      title: '解除微信绑定',
      content: '解除后需要重新输入家庭账号和密码。练习记录不会删除。',
      confirmText: '解除',
      success: async ({ confirm }) => {
        if (!confirm) return;
        try {
          await session.unbind();
          this.setData({ account: '' });
          wx.showToast({ title: '已解除绑定', icon: 'none' });
        } catch (error) {
          wx.showToast({ title: error.message, icon: 'none' });
        }
      },
    });
  },
});
