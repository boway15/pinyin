// Plays a list of { name, src } one after another. Only one list plays at a time.
// onChange(name, error) gets the clip now playing, or '' when playback ends.
const GAP_MS = 400;
let current = null;

function finish(run, error) {
  current = null;
  run.onChange('', error);
}

function next(run) {
  const item = run.items.shift();
  if (!item) { finish(run); return; }
  const ctx = wx.createInnerAudioContext();
  run.ctx = ctx;
  ctx.onEnded(() => {
    if (current !== run) return;
    ctx.destroy();
    run.ctx = null;
    if (run.items.length) run.timer = setTimeout(() => next(run), GAP_MS);
    else finish(run);
  });
  ctx.onError((error) => {
    if (current !== run) return;
    ctx.destroy();
    run.ctx = null;
    finish(run, error);
  });
  ctx.src = item.src;
  run.onChange(item.name);
  ctx.play();
}

function stop() {
  if (!current) return;
  const run = current;
  clearTimeout(run.timer);
  if (run.ctx) run.ctx.destroy();
  finish(run);
}

function play(items, onChange) {
  stop();
  current = { items: items.slice(), onChange, ctx: null, timer: null };
  next(current);
}

module.exports = { play, stop };
