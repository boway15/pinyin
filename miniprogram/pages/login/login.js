const session = require('../../utils/session.js');

Page({
  data: { state: 'loading', message: '', account: '', password: '', saving: false },

  onLoad() { this.check(); },

  async check() {
    this.setData({ state: 'loading', message: '' });
    try {
      await session.load(true);
      this.leave();
    } catch (error) {
      this.ticket = error.ticket || '';
      this.setData(this.ticket ? { state: 'bind' } : { state: 'error', message: error.message });
    }
  },

  leave() {
    if (getCurrentPages().length > 1) wx.navigateBack();
    else wx.reLaunch({ url: '/pages/index/index' });
  },

  onAccount(e) { this.setData({ account: e.detail.value }); },
  onPassword(e) { this.setData({ password: e.detail.value }); },

  async submit() {
    const { account, password, saving } = this.data;
    if (saving) return;
    if (!account.trim() || !password) { this.setData({ message: '请填写账号和密码' }); return; }
    this.setData({ saving: true, message: '' });
    try {
      await session.bind(this.ticket, account.trim(), password);
      this.setData({ saving: false, password: '' });
      this.leave();
    } catch (error) {
      // The ticket has expired: get a new one, then let the parent submit again.
      if (error.status === 400) await this.check();
      this.setData({ saving: false, message: error.message });
    }
  },
});
