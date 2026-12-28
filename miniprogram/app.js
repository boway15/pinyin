App({
  onLaunch() {
    // Play demo audio even when an iPhone is switched to silent.
    if (wx.setInnerAudioOption) wx.setInnerAudioOption({ obeyMuteSwitch: false });
  },
});
