const { groups } = require('../../utils/words.js');
const api = require('../../utils/api.js');
const session = require('../../utils/session.js');

Page({
  data: { groups, online: api.online(), child: null, needLogin: false, message: '' },

  async onShow() {
    if (!api.online()) return;
    try {
      const { child } = await session.load();
      this.setData({ child, needLogin: false, message: child ? '' : '请先在网页版创建孩子档案' });
    } catch (error) {
      this.setData({ child: null, needLogin: Boolean(error.ticket), message: error.ticket ? '' : error.message });
    }
  },

  onShareAppMessage() {
    return { title: '兔兔构音：看图听音，陪孩子练发音', path: '/pages/index/index' };
  },
});
