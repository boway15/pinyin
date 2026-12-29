// Shared free-practice sizes, random task sampling, and group slicing.
var PRACTICE_QUOTA_SIZES = [8, 16, 24, 32, 40, 48, 56, 64];
var practiceGroupDefault = 8;
var practiceSoundQuotaDefault = 32;

function normalizePracticeSize(value, fallback) {
  const size = Number(value);
  return PRACTICE_QUOTA_SIZES.includes(size) ? size : fallback;
}

function migratePracticePrefs(raw = {}) {
  const limit = PRACTICE_QUOTA_SIZES.includes(Number(raw.limit))
    ? Number(raw.limit)
    : PRACTICE_QUOTA_SIZES.includes(Number(raw.sheetLimit))
      ? Number(raw.sheetLimit)
      : practiceGroupDefault;
  return {
    limit,
    sheetLimit: limit,
    soundQuota: normalizePracticeSize(raw.soundQuota, practiceSoundQuotaDefault),
  };
}

function practiceRandomIndex(length, random) {
  if (length <= 1) return 0;
  const value = Number(random());
  const unit = Number.isFinite(value) ? Math.min(Math.max(value, 0), 0.999999) : 0;
  return Math.floor(unit * length);
}

function shufflePracticeWords(list, random = Math.random) {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = practiceRandomIndex(index + 1, random);
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function uniquePracticeWords(list) {
  const seen = new Set();
  const result = [];
  for (const word of list || []) {
    if (!word?.id || seen.has(word.id)) continue;
    seen.add(word.id);
    result.push(word);
  }
  return result;
}

function sampleSoundWords(list, count, options = {}) {
  const random = typeof options.random === 'function' ? options.random : Math.random;
  const unique = uniquePracticeWords(list);
  const pinned = options.includeId ? unique.find((word) => word.id === options.includeId) : null;
  const rest = shufflePracticeWords(unique.filter((word) => !pinned || word.id !== pinned.id), random);
  const picked = pinned ? [pinned, ...rest] : rest;
  const size = Math.max(0, Math.min(Number(count) || 0, picked.length));
  return picked.slice(0, size);
}

function buildPracticeTask(lists, soundQuota, options = {}) {
  const samples = (lists || []).map((list) => sampleSoundWords(list, soundQuota, options));
  if (samples.length <= 1) return samples[0] || [];
  const seen = new Set();
  const task = [];
  const longest = Math.max(0, ...samples.map((list) => list.length));
  for (let index = 0; index < longest; index += 1) {
    for (const list of samples) {
      const word = list[index];
      if (!word || seen.has(word.id)) continue;
      seen.add(word.id);
      task.push(word);
    }
  }
  return task;
}

function slicePracticeGroup(taskWordIds, offset, groupSize) {
  const ids = Array.isArray(taskWordIds) ? taskWordIds : [];
  const start = Math.max(0, Number(offset) || 0);
  const size = Math.max(1, Number(groupSize) || practiceGroupDefault);
  const words = ids.slice(start, start + size);
  const nextOffset = start + words.length;
  return {
    words,
    nextOffset,
    remaining: Math.max(0, ids.length - nextOffset),
    done: nextOffset >= ids.length,
  };
}

function practiceDoneMessage(remaining) {
  return remaining > 0
    ? `这一组练完了。这次还剩 ${remaining} 个。想继续，还是休息一下？`
    : '这次练完了。还可以再练一次。';
}

function practiceGroupSize() {
  return normalizePracticeSize(state.limit, practiceGroupDefault);
}

function practiceSoundQuota() {
  return normalizePracticeSize(state.soundQuota, practiceSoundQuotaDefault);
}
