const RATE = 8000;
const WINDOW = 256;
const HOP = 160;
const MIN_LAG = Math.floor(RATE / 800);
const MAX_LAG = Math.ceil(RATE / 75);

const descriptions = {
  1: '第一声要读得又高又平。',
  2: '第二声要从中音往上升。',
  3: '第三声要先降低，再往上升。',
  4: '第四声要从高音往下降。',
};

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function average(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

function pitch(frame, cmnd) {
  cmnd[0] = 1;
  let sum = 0;
  for (let lag = 1; lag <= MAX_LAG + 1; lag++) {
    let d = 0;
    for (let i = 0; i < WINDOW; i++) {
      const delta = frame[i] - frame[i + lag];
      d += delta * delta;
    }
    sum += d;
    cmnd[lag] = sum > 0 ? d * lag / sum : 1;
  }
  let chosen = -1;
  for (let lag = MIN_LAG; lag <= MAX_LAG; lag++) {
    if (cmnd[lag] < 0.18) {
      while (lag + 1 <= MAX_LAG && cmnd[lag + 1] < cmnd[lag]) lag++;
      chosen = lag;
      break;
    }
  }
  if (chosen < 0) {
    let best = Infinity;
    for (let lag = MIN_LAG; lag <= MAX_LAG; lag++) {
      if (cmnd[lag] < best && cmnd[lag] <= cmnd[lag - 1] && cmnd[lag] <= cmnd[lag + 1]) {
        best = cmnd[lag];
        chosen = lag;
      }
    }
    if (chosen < 0 || best > 0.28) return 0;
  }
  let refined = chosen;
  const a = cmnd[chosen - 1], b = cmnd[chosen], c = cmnd[chosen + 1];
  const denominator = a - 2 * b + c;
  if (Math.abs(denominator) > 1e-9) {
    const shift = 0.5 * (a - c) / denominator;
    if (Math.abs(shift) <= 1) refined += shift;
  }
  return RATE / refined;
}

export function extractPitch(samples) {
  const length = Math.floor((samples?.length || 0) / 2);
  const down = new Float32Array(length);
  // Low-pass filtering before reducing 16 kHz audio to 8 kHz.
  for (let i = 0; i < length; i++) {
    const j = i * 2;
    const get = (k) => (k >= 0 && k < samples.length && Number.isFinite(samples[k]) ? samples[k] : 0);
    down[i] = 0.125 * get(j - 2) + 0.25 * get(j - 1) + 0.25 * get(j) + 0.25 * get(j + 1) + 0.125 * get(j + 2);
  }
  const frames = [];
  for (let start = 0; start + WINDOW + MAX_LAG + 2 <= length; start += HOP) {
    let sum = 0, squares = 0;
    const size = WINDOW + MAX_LAG + 2;
    for (let i = 0; i < size; i++) {
      const v = down[start + i];
      sum += v;
      squares += v * v;
    }
    const mean = sum / size;
    frames.push({ start, mean, rms: Math.sqrt(Math.max(0, squares / size - mean * mean)), f0: 0 });
  }
  const energies = frames.map((f) => f.rms).sort((a, b) => a - b);
  // Use the louder frames directly so long periods of silence do not lower the threshold.
  const peak = energies.length ? energies[Math.max(0, energies.length - 1 - Math.min(2, Math.floor(energies.length / 20)))] : 0;
  const threshold = Math.max(0.002, peak * 0.12);
  const frame = new Float32Array(WINDOW + MAX_LAG + 2);
  const cmnd = new Float64Array(MAX_LAG + 2);
  for (const f of frames) {
    if (f.rms < threshold) continue;
    for (let i = 0; i < frame.length; i++) frame[i] = down[f.start + i] - f.mean;
    f.f0 = pitch(frame, cmnd);
  }
  return { frames, threshold };
}

function classify(contour) {
  // Resample into ten bins to reduce the influence of individual noisy frames.
  const trim = contour.length >= 15 ? 1 : 0;
  const c = contour.slice(trim, contour.length - trim);
  const bins = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.floor(i * c.length / 10);
    const b = Math.max(a + 1, Math.floor((i + 1) * c.length / 10));
    bins.push(median(c.slice(a, b)));
  }
  const start = average(bins.slice(0, 2));
  const end = average(bins.slice(8));
  const net = end - start;
  const max = Math.max(...bins);
  const min = Math.min(...bins);
  const range = max - min;
  let minIndex = 0;
  for (let i = 1; i < bins.length; i++) if (bins[i] < bins[minIndex]) minIndex = i;
  const fall = start - min;
  const rise = end - min;

  let upward = 0, downward = 0;
  for (let i = 1; i < bins.length; i++) {
    const d = bins[i] - bins[i - 1];
    if (d > 0) upward += d;
    else downward -= d;
  }

  const features = { fall, rise, net, range, minIndex };
  const result = (detected, strong) => ({ detected, strong, ...features });
  if (minIndex >= 2 && minIndex <= 7 && fall >= 2.2 && rise >= 2.2) {
    return result(3, fall >= 3 && rise >= 3);
  }
  if (range <= 2.6) return result(1, range <= 1.8);
  if (net >= 2.8 && fall < 2.2 && upward >= downward * 2) {
    return result(2, net >= 4);
  }
  if (net <= -3.2 && rise < 2.2 && downward >= upward * 2) {
    return result(4, net <= -5);
  }
  return result(null, false);
}

export function detectTone(samples, expected) {
  const unknown = (message = '这次没有听清楚声调，可以再慢慢读一个字。') => ({
    expected: expected || 0, detected: null, status: 'unknown', message,
  });
  if (![1, 2, 3, 4].includes(expected) || !samples || !samples.length) return unknown();
  // Avoid spending too much time on unusually long recordings.
  if (samples.length > 16000 * 12) return unknown();

  const { frames, threshold } = extractPitch(samples);
  const voiced = frames.map((f, i) => ({ ...f, i })).filter((f) => f.f0 > 0);
  if (voiced.length < 8) return unknown();

  // Group voiced frames. Third tones can briefly lose voicing at their lowest point.
  const segments = [];
  for (const f of voiced) {
    const last = segments[segments.length - 1];
    if (!last) {
      segments.push([f]);
      continue;
    }
    const prev = last[last.length - 1];
    const gap = f.i - prev.i - 1;
    let silent = 0;
    for (let k = prev.i + 1; k < f.i; k++) if (frames[k].rms < threshold * 1.5) silent++;
    if (gap >= 12 || (gap >= 6 && silent >= 5)) segments.push([f]);
    else last.push(f);
  }
  const meaningful = segments.filter((s) => s.length >= 4);
  if (meaningful.length > 1) return unknown('听到了不止一次声音，请只读一个字。');
  if (!meaningful.length || meaningful[0].length < 8) return unknown();
  const segment = meaningful[0];
  const span = segment[segment.length - 1].i - segment[0].i + 1;
  if (span > 125 || segment.length / span < 0.65) return unknown();

  const raw = segment.map((f) => 12 * Math.log2(f.f0));
  const smooth = raw.map((_, i) => median(raw.slice(Math.max(0, i - 2), Math.min(raw.length, i + 3))));
  let jumps = 0;
  for (let i = 1; i < smooth.length; i++) if (Math.abs(smooth[i] - smooth[i - 1]) > 4) jumps++;
  if (jumps > 1) return unknown();
  const center = median(smooth);
  const contour = smooth.map((v) => v - center);
  const sorted = [...contour].sort((a, b) => a - b);
  if (sorted[sorted.length - 1] - sorted[0] > 18) return unknown();

  const { detected, strong, fall, rise, net, minIndex } = classify(contour);
  const good = () => ({ expected, detected: expected, status: 'good', message: `声调读得很好，是第${['', '一', '二', '三', '四'][expected]}声。` });
  if (detected === expected) return good();
  // Accept gentle dips and rising tones that begin with a slight dip.
  if (expected === 3 && minIndex >= 2 && minIndex <= 8 && fall >= 0.8 && rise >= 0.8) return good();
  if (expected === 2 && minIndex <= 6 && rise >= 3.5 && net >= 1.5 && fall < rise) return good();
  if (!detected) return unknown();

  // Children often produce a low, falling half third tone, which resembles a falling tone.
  // Rising tones may also begin with a small dip.
  const ambiguousPair =
    // A low third tone can sound relatively level, and absolute pitch differs between children.
    (expected === 3 && detected === 4) ||
    (expected === 3 && detected === 1) ||
    (expected === 4 && detected === 3 && !strong) ||
    (expected === 2 && detected === 3) ||
    (expected === 3 && detected === 2 && !strong);
  if (!strong || ambiguousPair) return unknown();

  return {
    expected,
    detected,
    status: 'retry',
    message: `听起来像第${['', '一', '二', '三', '四'][detected]}声。${descriptions[expected]}再试一次吧。`,
  };
}
