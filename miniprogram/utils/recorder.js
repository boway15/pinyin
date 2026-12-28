// Wraps the global RecorderManager, whose listeners cannot be removed.
// Recordings stay in WeChat's temporary files and are never uploaded.
const MAX_MS = 10000;
let manager = null;
let session = null;

function remove(filePath) {
  if (!filePath) return;
  // Best effort: WeChat also clears temporary files by itself.
  wx.getFileSystemManager().unlink({ filePath, fail() {} });
}

function setup() {
  manager = wx.getRecorderManager();
  manager.onStart(() => {
    if (!session || session.cancelled) manager.stop();
    else session.onStart();
  });
  manager.onStop((result) => {
    const ended = session;
    session = null;
    if (!ended || ended.cancelled) remove(result.tempFilePath);
    else ended.onDone(result);
  });
  manager.onError((error) => {
    const ended = session;
    session = null;
    if (ended && !ended.cancelled) ended.onError(error);
  });
  manager.onInterruptionBegin(() => { if (session) manager.stop(); });
}

// Returns false while a previous recording is still closing.
function start(handlers) {
  if (!manager) setup();
  if (session) return false;
  session = { ...handlers, cancelled: false };
  manager.start({ duration: MAX_MS, sampleRate: 16000, numberOfChannels: 1, encodeBitRate: 48000, format: 'mp3' });
  return true;
}

function stop() {
  if (session) manager.stop();
}

function cancel() {
  if (!session) return;
  session.cancelled = true;
  manager.stop();
}

module.exports = { start, stop, cancel, remove };
