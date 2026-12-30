import { createRequire } from 'node:module';
import { parsePinyin } from './pinyin-parts.mjs';
import { toneOf } from './curriculum.mjs';
import { detectTone } from './tone.mjs';

const { pinyin } = createRequire(import.meta.url)('pinyin-pro');

const HAN = /\p{Script=Han}/u;
export const ISOLATED_CLIP_MAX_SECONDS = 1.5;

export function spokenHan(text) {
  return [...String(text || '')].filter((ch) => HAN.test(ch)).join('');
}

export function isolatedClipTooLong(samples, sampleRate = 16000) {
  if (!samples?.length) return false;
  return samples.length > Math.round(sampleRate * ISOLATED_CLIP_MAX_SECONDS);
}

export function isolatedOccurrenceIndex(sentence, char) {
  const target = spokenHan(char);
  const text = String(sentence || '');
  if (!target || !text) return -1;
  for (const pattern of [`，${target}，`, `，${target}。`, `,${target},`, `,${target}.`]) {
    const at = text.indexOf(pattern);
    if (at >= 0) return at + 1;
  }
  return text.indexOf(target);
}

export function segmentLooksIsolated(segment, samplesLength, sentence, char, sampleRate = 16000) {
  if (!segment || !samplesLength) return false;
  const text = String(sentence || '');
  const index = isolatedOccurrenceIndex(text, char);
  if (index < 0 || !text.length) return false;
  const expected = ((index + 0.5) / text.length) * samplesLength;
  const mid = (segment.start + segment.end) / 2;
  const charSpan = samplesLength / text.length;
  const slack = Math.max(Math.round(sampleRate * 0.45), Math.round(charSpan * 1.6));
  return Math.abs(mid - expected) <= slack;
}

export function isSingleHanDemo(text) {
  return spokenHan(text).length === 1;
}

export function carrierSentences(char) {
  const target = spokenHan(char);
  return [
    `请你跟我一起说，${target}，再来说一遍。`,
    `今天我们来学这个字，${target}，大家听清楚了吗？`,
    `请跟我读，${target}。`,
  ];
}

export function speechSegments(samples, sampleRate = 16000) {
  const frame = Math.max(1, Math.round(sampleRate * 0.01));
  const rms = [];
  for (let i = 0; i < samples.length; i += frame) {
    const end = Math.min(samples.length, i + frame);
    let sum = 0;
    for (let j = i; j < end; j++) sum += samples[j] * samples[j];
    rms.push(Math.sqrt(sum / (end - i)));
  }
  const peak = rms.reduce((max, value) => Math.max(max, value), 0);
  const threshold = peak * 0.08;
  const raw = [];
  let start = -1;
  let last = -1;
  rms.forEach((value, index) => {
    if (value < threshold) return;
    if (start < 0) start = index;
    else if (index - last > 8) {
      raw.push([start, last]);
      start = index;
    }
    last = index;
  });
  if (start >= 0) raw.push([start, last]);
  const pad = Math.round(sampleRate * 0.05);
  return raw.map(([from, to]) => ({
    start: Math.max(0, from * frame - pad),
    end: Math.min(samples.length, (to + 1) * frame + pad),
  }));
}

export function cutSegment(samples, segment) {
  return samples.subarray(segment.start, segment.end);
}

export function extendIsolatedEdges(samples, segment, sampleRate = 16000, bounds = {}) {
  if (!samples?.length || !segment) return segment;
  const leftLimit = Math.max(0, bounds.start ?? 0);
  const rightLimit = Math.min(samples.length, bounds.end ?? samples.length);
  let peak = 0;
  for (let i = segment.start; i < segment.end; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (peak <= 0) return segment;
  const floor = peak * 0.01;
  const quietNeed = Math.max(1, Math.round(sampleRate * 0.02));
  let start = segment.start;
  let quiet = 0;
  while (start > leftLimit) {
    start -= 1;
    if (Math.abs(samples[start]) < floor) {
      quiet += 1;
      if (quiet >= quietNeed) {
        start += quiet;
        break;
      }
    } else {
      quiet = 0;
    }
  }
  let end = segment.end;
  quiet = 0;
  while (end < rightLimit) {
    if (Math.abs(samples[end]) < floor) {
      quiet += 1;
      end += 1;
      if (quiet >= quietNeed) {
        end -= quiet;
        break;
      }
    } else {
      quiet = 0;
      end += 1;
    }
  }
  return {
    start: Math.max(leftLimit, start),
    end: Math.min(rightLimit, end),
  };
}

export function expectedReading(char, pinyinHint) {
  const target = spokenHan(char);
  const hinted = String(pinyinHint || '').trim().split(/\s+/)[0];
  const py = toneOf(hinted) ? hinted : pinyin(target);
  const parts = parsePinyin(py);
  return { char: target, pinyin: py, initial: parts.initial, final: parts.final, tone: toneOf(py) };
}

export function judgeIsolatedCut({ samples, heard, expected, detectToneFn = detectTone }) {
  const han = spokenHan(heard);
  if (han.length !== 1) {
    return { ok: false, initialOk: false, finalOk: false, toneOk: false, heard: han, heardPinyin: '' };
  }
  const heardPinyin = pinyin(han);
  const parts = parsePinyin(heardPinyin);
  const initialOk = parts.initial === expected.initial;
  const finalOk = parts.final === expected.final;
  let toneOk = true;
  if (expected.tone) {
    const tone = detectToneFn(samples, expected.tone);
    toneOk = tone?.status === 'good';
  }
  return {
    ok: Boolean(initialOk && finalOk && toneOk),
    initialOk,
    finalOk,
    toneOk,
    heard: han,
    heardPinyin,
  };
}

function singleHanCandidate(item) {
  return spokenHan(item?.heard).length === 1;
}

function clipWithinLimit(item) {
  if (item?.clip) return !isolatedClipTooLong(item.clip);
  if (item?.samples) return !isolatedClipTooLong(item.samples);
  return true;
}

export function chooseIsolatedCut(candidates) {
  const usable = (candidates || []).filter((item) => singleHanCandidate(item) && clipWithinLimit(item));
  const isolated = usable.filter((item) => item.isolated);
  const pool = isolated.length ? isolated : usable;
  return pool.find((item) => item.ok)
    || pool.find((item) => item.initialOk && item.finalOk)
    || pool.find((item) => item.heard)
    || null;
}
