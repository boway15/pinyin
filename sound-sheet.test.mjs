import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const soundSheetSource = fs.readFileSync(path.join(root, 'public/sound-sheet.js'), 'utf8');

function createHarness(initialGroupSize = 16) {
  const singles = Array.from({ length: 20 }, (_, i) => ({
    id: `single-${i + 1}`,
    sound: 'g',
    level: 'syllable',
    speak: `单${i + 1}`,
    text: `单${i + 1}`,
  }));
  const twoWords = Array.from({ length: 70 }, (_, i) => ({
    id: `two-${i + 1}`,
    sound: 'g',
    level: 'word',
    text: `词${i + 1}`,
    targetIndex: 0,
  }));
  const allItems = new Map([...singles, ...twoWords].map((w) => [w.id, w]));

  const progressStore = {};
  const sessionCalls = [];
  const renderedSounds = [];
  const handlers = {};
  let savePrefsCalls = 0;

  const state = {
    soundSheetGroupSize: initialGroupSize,
    view: 'sound',
    showPinyin: false,
    session: null,
    sessionPlan: null,
    index: 0,
    attemptsByIndex: {},
    marksByIndex: {},
    library: {
      syllables: singles,
      words: twoWords,
      hospital: [
        {
          id: 'g-sheet',
          sound: 'g',
          sections: [
            { id: 'single', title: '单字', ids: singles.map((w) => w.id) },
            { id: 'two', title: '双字词', ids: twoWords.map((w) => w.id) },
          ],
        },
      ],
    },
  };

  const context = {
    console,
    Math,
    JSON,
    Number,
    Array,
    String,
    Boolean,
    state,
    items: allItems,
    learningProgress: { items: {} },
    esc: (v) => String(v ?? ''),
    icon: (name) => `<i data-icon="${name}"></i>`,
    pictureFor: () => '',
    highlightPinyin: () => '',
    highlightWord: (_, text) => text,
    readPracticeProgress: () => ({ ...progressStore }),
    writePracticeProgress: (key, value) => {
      if (value) progressStore[key] = value;
      else delete progressStore[key];
    },
    savePrefs: () => { savePrefsCalls += 1; },
    currentWord: () => state.session?.words?.[state.index] || null,
    currentAttempt: () => state.attemptsByIndex[state.index] || null,
    renderSound: (soundId) => { renderedSounds.push(soundId); },
    on: (selector, handler) => { handlers[selector] = handler; },
    startSession: async (soundIds, exclude, wordIds, level, review, restart, options) => {
      const call = { soundIds, exclude, wordIds, level, review, restart, options };
      sessionCalls.push(call);
      state.session = { words: wordIds.map((id) => allItems.get(id)).filter(Boolean) };
      state.sessionPlan = options;
      state.index = 0;
      return call;
    },
    document: {
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
    },
  };

  vm.createContext(context);
  vm.runInContext(soundSheetSource, context);

  return {
    ctx: context,
    state,
    progressStore,
    sessionCalls,
    renderedSounds,
    handlers,
    getSavePrefsCalls: () => savePrefsCalls,
  };
}

test('group sizes are [8, 16, 24, 32], default is 16, and invalid values fall back to 16', () => {
  const { ctx, state } = createHarness();
  assert.deepEqual([...ctx.SOUND_SHEET_GROUP_SIZES], [8, 16, 24, 32]);
  assert.equal(ctx.SOUND_SHEET_GROUP_DEFAULT, 16);
  assert.equal(ctx.soundSheetLimit(), 16);
  assert.equal(ctx.normalizeSoundSheetGroupSize(8), 8);
  assert.equal(ctx.normalizeSoundSheetGroupSize(24), 24);
  assert.equal(ctx.normalizeSoundSheetGroupSize(32), 32);
  assert.equal(ctx.normalizeSoundSheetGroupSize(64), 16);
  assert.equal(ctx.normalizeSoundSheetGroupSize(0), 16);
  assert.equal(ctx.normalizeSoundSheetGroupSize('bad'), 16);

  state.soundSheetGroupSize = 64;
  assert.equal(ctx.soundSheetLimit(), 16);
  state.soundSheetGroupSize = 24;
  assert.equal(ctx.soundSheetLimit(), 24);
});

test('a 90-item sound traverses all 90 items in order across 6 groups of 16 with no 64-word ceiling', async () => {
  const { ctx, sessionCalls } = createHarness(16);
  const collected = [];
  let startIndex = 0;

  for (let expectedGroup = 1; expectedGroup <= 6; expectedGroup += 1) {
    await ctx.startSoundSheet('g', 'all', { startIndex });
    const call = sessionCalls[sessionCalls.length - 1];
    assert.equal(call.options.type, 'sheet');
    assert.equal(call.options.scope, 'all');
    assert.equal(call.options.totalCount, 90);
    assert.equal(call.options.groupIndex, expectedGroup);
    assert.equal(call.options.groupCount, 6);
    collected.push(...call.wordIds);
    startIndex = call.options.nextIndex;
    if (expectedGroup < 6) {
      assert.equal(call.wordIds.length, 16);
      assert.equal(call.options.remaining, 90 - expectedGroup * 16);
      assert.ok(call.options.nextWordId);
    } else {
      assert.equal(call.wordIds.length, 10);
      assert.equal(call.options.remaining, 0);
      assert.equal(call.options.nextWordId, null);
    }
  }

  assert.equal(collected.length, 90);
  assert.equal(new Set(collected).size, 90);
  assert.equal(collected[0], 'single-1');
  assert.equal(collected[19], 'single-20');
  assert.equal(collected[20], 'two-1');
  assert.equal(collected[89], 'two-70');
});

test('section practice scopes strictly to the chosen section with group size 32', async () => {
  const { ctx, sessionCalls } = createHarness(32);
  await ctx.startSoundSheet('g', 'two');
  const call = sessionCalls[sessionCalls.length - 1];

  assert.equal(call.options.type, 'sheet');
  assert.equal(call.options.scope, 'two');
  assert.equal(call.wordIds.length, 32);
  assert.equal(call.options.totalCount, 70);
  assert.equal(call.options.remaining, 38);
  assert.equal(call.options.groupIndex, 1);
  assert.equal(call.options.groupCount, 3);
  assert.equal(call.options.nextIndex, 32);
  assert.equal(call.options.nextWordId, 'two-33');
  assert.ok(call.wordIds.every((id) => id.startsWith('two-')));
});

test('breakpoint resume starts from saved wordId and restart resets to the beginning', async () => {
  const { ctx, sessionCalls } = createHarness(16);

  ctx.writeSoundSheetPosition('g', 'all', 'two-5');
  assert.equal(ctx.soundSheetHasResume('g', 'all'), true);

  await ctx.startSoundSheet('g', 'all');
  const resumed = sessionCalls[sessionCalls.length - 1];
  assert.equal(resumed.wordIds[0], 'two-5');
  assert.equal(resumed.options.groupIndex, 2);
  assert.equal(resumed.options.groupCount, 6);

  await ctx.startSoundSheet('g', 'all', { restart: true });
  const restarted = sessionCalls[sessionCalls.length - 1];
  assert.equal(restarted.wordIds[0], 'single-1');
  assert.equal(restarted.options.groupIndex, 1);
  assert.equal(restarted.restart, true);
  assert.equal(ctx.soundSheetHasResume('g', 'all'), false);
});

test('finishing the final group clears resume state cleanly via saveSoundSheetProgress(true)', async () => {
  const { ctx } = createHarness(16);

  ctx.writeSoundSheetPosition('g', 'all', 'two-61');
  assert.equal(ctx.soundSheetHasResume('g', 'all'), true);

  await ctx.startSoundSheet('g', 'all', { startIndex: 80 });
  assert.ok(ctx.state.session);
  assert.equal(ctx.state.sessionPlan.nextWordId, null);

  ctx.saveSoundSheetProgress(true);
  assert.equal(ctx.soundSheetHasResume('g', 'all'), false);
  assert.deepEqual({ ...ctx.soundSheetSaved('g', 'all') }, { completed: true });
});

test('buildSoundSheetGroup keeps groupCount consistent when resuming mid-group and on empty lists', () => {
  const { ctx } = createHarness(16);
  const list33 = Array.from({ length: 33 }, (_, i) => ({ id: `w-${i + 1}` }));
  const group = ctx.buildSoundSheetGroup(list33, 17, 16);
  assert.equal(group.groupIndex, 2);
  assert.equal(group.groupCount, 2);
  assert.equal(group.remaining, 0);
  assert.equal(group.done, true);

  const empty = ctx.buildSoundSheetGroup([], 0, 16);
  assert.equal(empty.groupIndex, 1);
  assert.equal(empty.groupCount, 1);
  assert.equal(empty.remaining, 0);
  assert.equal(empty.done, true);
});

test('tapping one word card still starts a 1-word sheet-word session', async () => {
  const { ctx, sessionCalls } = createHarness(16);
  await ctx.startSoundWord('g', 'two-12');
  const call = sessionCalls[sessionCalls.length - 1];

  assert.deepEqual([...call.wordIds], ['two-12']);
  assert.equal(call.options.type, 'sheet-word');
  assert.equal(call.options.soundId, 'g');
});

test('soundSheetDoneHtml and bindSoundSheetDone continue next group when remaining > 0 and restart when remaining === 0', async () => {
  const { ctx, state, handlers, sessionCalls, renderedSounds } = createHarness(32);

  // Case 1: remaining > 0 -> continues with startIndex: plan.nextIndex on same scope
  state.sessionPlan = {
    type: 'sheet',
    soundId: 'g',
    scope: 'two',
    nextIndex: 32,
    nextWordId: 'two-33',
    remaining: 38,
    groupIndex: 1,
    groupCount: 3,
  };
  const midHtml = ctx.soundSheetDoneHtml(state.sessionPlan);
  assert.match(midHtml, /38/);
  assert.match(midHtml, /id="sheet-next"/);
  assert.match(midHtml, /id="sheet-rest"/);

  ctx.bindSoundSheetDone();
  await handlers['#sheet-next']();
  const nextCall = sessionCalls[sessionCalls.length - 1];
  assert.equal(nextCall.options.scope, 'two');
  assert.equal(nextCall.wordIds[0], 'two-33');
  assert.equal(nextCall.options.groupIndex, 2);

  handlers['#sheet-rest']();
  assert.deepEqual(renderedSounds, ['g']);

  // Case 2: remaining === 0 -> restarts on same scope
  state.sessionPlan = {
    type: 'sheet',
    soundId: 'g',
    scope: 'two',
    nextIndex: 70,
    nextWordId: null,
    remaining: 0,
    groupIndex: 3,
    groupCount: 3,
  };
  const doneHtml = ctx.soundSheetDoneHtml(state.sessionPlan);
  assert.match(doneHtml, /id="sheet-next"/);

  ctx.bindSoundSheetDone();
  await handlers['#sheet-next']();
  const restartCall = sessionCalls[sessionCalls.length - 1];
  assert.equal(restartCall.options.scope, 'two');
  assert.equal(restartCall.wordIds[0], 'two-1');
  assert.equal(restartCall.options.groupIndex, 1);
  assert.equal(restartCall.restart, true);
});
