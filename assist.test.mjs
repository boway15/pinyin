import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { allSyllables } from './syllables.mjs';
import {
  assistCollectedAudioIds,
  assistFadingGuideForTrick,
  assistFilterSounds,
  assistFirstInitialId,
  assistFocusTrickIndex,
  assistStepFrames,
  assistTrickOverlay,
  assistTrickSwabPlace,
} from './assist-shared.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const guides = JSON.parse(fs.readFileSync(path.join(root, 'content', 'guides.json'), 'utf8'));
const assist = JSON.parse(fs.readFileSync(path.join(root, 'content', 'assist.json'), 'utf8'));

const overlays = new Set(['paper', 'swab', 'depressor', 'spoon', 'pinch-nose', 'throat', 'mirror', 'hand-breath', 'none']);
const swabPlaces = new Set(['tip', 'gum', 'palate', 'lower-teeth']);
const tipHoldSounds = ['g', 'k', 'h', 'ang', 'eng', 'ing', 'ong', 'iang', 'uang', 'ueng', 'iong'];
const poses = new Set(['closed', 'teeth', 'front', 'back', 'smile', 'curl', 'flat', 'open', 'round', 'tongue-out', 'tongue-up', 'tongue-left', 'tongue-right', 'puff']);
const mouthIds = ['blow', 'puff', 'press-lips', 'smile', 'tongue-out', 'tongue-up', 'tongue-side', 'open-close'];

test('assist disclaimer is the family-practice note', () => {
  assert.equal(assist.disclaimer, '这些办法只供家庭练习参考，有持续困难时请咨询言语治疗师。');
});

test('every guided sound has 1 to 3 tricks', () => {
  const missing = [];
  for (const soundId of Object.keys(guides)) {
    const tricks = assist.sounds?.[soundId]?.tricks;
    if (!Array.isArray(tricks) || tricks.length < 1 || tricks.length > 3) missing.push(soundId);
  }
  assert.deepEqual(missing, []);
  assert.deepEqual(Object.keys(assist.sounds).sort(), Object.keys(guides).sort());
});

test('each trick has child text, parent text, overlay, and 1 to 3 steps', () => {
  for (const [soundId, entry] of Object.entries(assist.sounds)) {
    for (const trick of entry.tricks) {
      assert.equal(typeof trick.id, 'string', soundId);
      assert.ok(trick.child, `${soundId} ${trick.id} child`);
      assert.ok(trick.parent, `${soundId} ${trick.id} parent`);
      assert.equal(typeof trick.needsAdult, 'boolean', `${soundId} ${trick.id}`);
      assert.ok(overlays.has(trick.overlay), `${soundId} ${trick.id} overlay`);
      assert.ok(trick.steps.length >= 1 && trick.steps.length <= 3, `${soundId} ${trick.id} steps`);
      if (trick.needsAdult) assert.ok(trick.parent.length > 8, `${soundId} ${trick.id} parent detail`);
      for (const step of trick.steps) {
        assert.ok(step.text, `${soundId} ${trick.id} step text`);
        assert.ok(poses.has(step.from), `${soundId} ${trick.id} from`);
        assert.ok(poses.has(step.to), `${soundId} ${trick.id} to`);
      }
    }
  }
});

test('single vowel parent notes stay present', () => {
  for (const id of ['a', 'o', 'e', 'i', 'u', 'v']) {
    assert.ok(assist.sounds[id].tricks[0].parent);
  }
});

test('tip-hold tricks offer three tools and safety notes', () => {
  for (const soundId of tipHoldSounds) {
    const trick = assist.sounds[soundId].tricks.find((item) => item.toolChoices);
    assert.ok(trick, `${soundId} tip-hold trick`);
    assert.deepEqual(trick.toolChoices, ['depressor', 'swab', 'spoon']);
    assert.equal(trick.overlay, 'depressor');
    assert.equal(trick.needsAdult, true);
    assert.match(trick.parent, /只轻轻稳住舌尖/);
    assert.match(trick.parent, /不要压住整条舌头/);
    assert.match(trick.parent, /不要把工具往口腔深处送/);
    assert.match(trick.parent, /压舌板/);
    assert.match(trick.parent, /棉签/);
    assert.match(trick.parent, /小勺/);
    assert.match(trick.parent, /抗拒|恶心|咳嗽/);
  }
});

test('swab tricks name a contact place', () => {
  for (const [soundId, entry] of Object.entries(assist.sounds)) {
    for (const trick of entry.tricks) {
      if (trick.overlay === 'swab') {
        assert.ok(swabPlaces.has(trick.swabPlace), `${soundId} ${trick.id} swabPlace`);
      }
      if (trick.toolChoices) {
        assert.equal(trick.swabPlace, undefined, `${soundId} ${trick.id} toolChoices swabPlace`);
      }
    }
  }
});

test('k l r and back nasals have the detailed trick sets', () => {
  assert.equal(assist.sounds.k.tricks.length, 3);
  assert.ok(assist.sounds.k.tricks.some((trick) => /哥/.test(trick.child + trick.parent)));
  assert.equal(assist.sounds.l.tricks.length, 3);
  assert.ok(assist.sounds.l.tricks.some((trick) => trick.swabPlace === 'gum'));
  assert.ok(assist.sounds.l.tricks.some((trick) => trick.overlay === 'pinch-nose'));
  assert.ok(assist.sounds.l.tricks.some((trick) => trick.overlay === 'mirror'));
  assert.equal(assist.sounds.r.tricks.length, 3);
  assert.ok(assist.sounds.r.tricks.some((trick) => trick.swabPlace === 'palate'));
  assert.ok(assist.sounds.r.tricks.some((trick) => trick.overlay === 'throat'));
  assert.ok(assist.sounds.r.tricks.some((trick) => /诗/.test(trick.child + trick.parent)));
  for (const soundId of ['ang', 'eng', 'ing', 'ong']) {
    assert.equal(assist.sounds[soundId].tricks.length, 3, soundId);
    assert.ok(assist.sounds[soundId].tricks.some((trick) => trick.toolChoices), soundId);
    assert.ok(assist.sounds[soundId].tricks.some((trick) => trick.overlay === 'pinch-nose'), soundId);
  }
  assert.match(assist.sounds.ang.tricks.map((trick) => trick.parent).join('\n'), /an/);
  assert.match(assist.sounds.ing.tricks.map((trick) => trick.parent).join('\n'), /in/);
  assert.match(assist.sounds.ong.tricks.map((trick) => trick.child + trick.parent).join('\n'), /东/);
});

test('flat and curled sounds include mirror paper or swab cues', () => {
  assert.ok(assist.sounds.z.tricks.some((trick) => trick.overlay === 'mirror'));
  assert.ok(assist.sounds.z.tricks.some((trick) => trick.swabPlace === 'lower-teeth'));
  assert.ok(assist.sounds.c.tricks.some((trick) => trick.overlay === 'paper'));
  assert.ok(assist.sounds.c.tricks.some((trick) => trick.swabPlace === 'lower-teeth'));
  assert.ok(assist.sounds.s.tricks.some((trick) => trick.overlay === 'paper'));
  assert.ok(assist.sounds.s.tricks.some((trick) => trick.swabPlace === 'lower-teeth'));
  assert.ok(assist.sounds.zh.tricks.some((trick) => trick.swabPlace === 'palate'));
  assert.ok(assist.sounds.ch.tricks.some((trick) => trick.overlay === 'paper'));
  assert.ok(assist.sounds.sh.tricks.some((trick) => trick.overlay === 'paper'));
});

test('adult tool notes include hygiene force and stop conditions', () => {
  for (const [soundId, entry] of Object.entries(assist.sounds)) {
    for (const trick of entry.tricks) {
      if (!trick.needsAdult) continue;
      assert.match(trick.parent, /干净/, `${soundId} ${trick.id}`);
      assert.match(trick.parent, /轻轻|轻点/, `${soundId} ${trick.id}`);
      assert.match(trick.parent, /抗拒|恶心|咳嗽/, `${soundId} ${trick.id}`);
    }
  }
});

test('mouth exercises are the eight warm-ups in order', () => {
  assert.deepEqual(assist.mouthExercises.map((item) => item.id), mouthIds);
  for (const item of assist.mouthExercises) {
    assert.ok(item.title);
    assert.ok(item.child);
    assert.ok(poses.has(item.from), item.id);
    assert.ok(poses.has(item.to), item.id);
    assert.ok(overlays.has(item.overlay), item.id);
  }
});

async function loadLibrary(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'assist-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), PREPARE_AUDIO: '0', PRELOAD_RECOGNITION: '0', MULTI_FAMILY: '0' },
  });
  t.after(async () => {
    const closed = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await closed;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/library`);
      if (res.ok) return res.json();
    } catch { /* still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

test('library includes assist content', async (t) => {
  const library = await loadLibrary(t);
  assert.deepEqual(library.assist, assist);
});

test('assist step frames ignore stale selected step', () => {
  const steps = assist.sounds.g.tricks[0].steps;
  assert.doesNotThrow(() => assistStepFrames(steps, 'depressor', 9, 'g'));
  const stale = assistStepFrames(steps, 'depressor', 9, 'g');
  const full = assistStepFrames(steps, 'depressor', null, 'g');
  assert.deepEqual(stale, full);
});

test('home assist entry targets the first initial in the sound list', async (t) => {
  const library = await loadLibrary(t);
  const listed = library.sounds.filter((sound) => assist.sounds[sound.id]);
  assert.equal(assistFirstInitialId(listed), listed.find((sound) => sound.kind === 'initial')?.id);
});

test('release and glide steps change mouth pose', () => {
  assert.equal(assist.sounds.b.tricks[0].steps[1].to, 'open');
  assert.equal(assist.sounds.p.tricks[0].steps[1].to, 'open');
  assert.equal(assist.sounds.d.tricks[0].steps[1].to, 'open');
  assert.equal(assist.sounds.ou.tricks[0].steps[1].to, 'flat');
  assert.equal(assist.sounds.uo.tricks[0].steps[1].to, 'open');
});

test('nasal opening finals start on the vowel mouth', () => {
  assert.equal(assist.sounds.en.tricks[0].steps[0].to, 'flat');
  assert.equal(assist.sounds.en.tricks[0].steps[1].to, 'front');
  assert.equal(assist.sounds.ang.tricks[0].steps[0].to, 'open');
  assert.equal(assist.sounds.eng.tricks[0].steps[0].to, 'flat');
  assert.equal(assist.sounds.iang.tricks[0].steps[0].to, 'smile');
  assert.equal(assist.sounds.uang.tricks[0].steps[0].to, 'round');
  assert.equal(assist.sounds.ing.tricks[0].steps[0].to, 'smile');
  assert.equal(assist.sounds.ong.tricks[0].steps[0].to, 'round');
});

test('compound back nasals open the mouth before raising the tongue root', () => {
  for (const [soundId, start] of [['iang', 'smile'], ['uang', 'round'], ['ueng', 'round']]) {
    const mouth = assist.sounds[soundId].tricks.find((trick) => trick.id === `${soundId}-mouth`);
    assert.ok(mouth, `${soundId} mouth trick`);
    assert.equal(mouth.steps[0].to, start, `${soundId} starts on the opening mouth`);
    assert.ok(mouth.steps.some((step) => step.to === 'open'), `${soundId} mouth trick opens the mouth`);
    assert.equal(mouth.steps.at(-1).to, 'back', `${soundId} ends on the back nasal pose`);
  }
});

test('hand and mouth contact notes include a stop condition', () => {
  const contactOverlays = new Set(['pinch-nose', 'throat', 'hand-breath']);
  for (const [soundId, entry] of Object.entries(assist.sounds)) {
    for (const trick of entry.tricks) {
      const contact = contactOverlays.has(trick.overlay) || trick.id === 'm-nose';
      if (!contact) continue;
      assert.match(trick.parent, /抗拒|恶心|咳嗽/, `${soundId} ${trick.id}`);
      assert.match(trick.parent, /哭闹/, `${soundId} ${trick.id}`);
    }
  }
});

test('assist content has no gif field and no spoon overlay', () => {
  for (const [soundId, entry] of Object.entries(assist.sounds)) {
    for (const trick of entry.tricks) {
      assert.equal(trick.gif, undefined, `${soundId} ${trick.id} gif`);
      assert.notEqual(trick.overlay, 'spoon', `${soundId} ${trick.id} overlay`);
    }
  }
  for (const item of assist.mouthExercises) {
    assert.equal(item.gif, undefined, item.id);
  }
});

test('tool and swab parent notes keep the full stop sentence', () => {
  for (const [soundId, entry] of Object.entries(assist.sounds)) {
    for (const trick of entry.tricks) {
      if (!trick.needsAdult) continue;
      assert.match(trick.parent, /哭闹/, `${soundId} ${trick.id}`);
      assert.match(trick.parent, /并拿开工具/, `${soundId} ${trick.id}`);
    }
  }
});

test('presets, fading guides, contrast audio and starter syllables are valid', async (t) => {
  assert.equal(assist.presets.length, 7);
  const presetIds = assist.presets.map((preset) => preset.id);
  assert.deepEqual(presetIds, ['g-anchor', 'l-n', 'r-curl', 'flat-tongue', 'curl-tongue', 'aspiration', 'nasal-contrast']);
  for (const preset of assist.presets) {
    assert.ok(preset.label);
    assert.ok(preset.hint);
    assert.ok(Array.isArray(preset.sounds) && preset.sounds.length);
    for (const soundId of preset.sounds) {
      assert.ok(assist.sounds[soundId], `${preset.id} ${soundId}`);
    }
    for (const [soundId, trickId] of Object.entries(preset.focusTrickIds || {})) {
      assert.ok(preset.sounds.includes(soundId), `${preset.id} focus ${soundId}`);
      assert.ok(assist.sounds[soundId].tricks.some((trick) => trick.id === trickId), `${preset.id} ${trickId}`);
    }
  }
  for (const key of ['tip-hold', 'swab']) {
    assert.equal(assist.fadingGuides[key].length, 3, key);
    for (const line of assist.fadingGuides[key]) assert.ok(line);
  }
  const library = await loadLibrary(t);
  const audioIds = new Set([
    ...Object.keys(library.guides).map((id) => `guide-${id}`),
    ...library.syllables.map((item) => item.id),
  ]);
  for (const [soundId, entry] of Object.entries(assist.sounds)) {
    assert.ok(Array.isArray(entry.starterSyllables) && entry.starterSyllables.length >= 2 && entry.starterSyllables.length <= 4, soundId);
    assert.ok(entry.starterNote, `${soundId} starterNote`);
    for (const syllableId of entry.starterSyllables) {
      assert.ok(audioIds.has(syllableId), `${soundId} ${syllableId}`);
    }
    for (const trick of entry.tricks) {
      if (!trick.contrastAudio) continue;
      assert.ok(trick.contrastAudio.from);
      assert.ok(trick.contrastAudio.to);
      assert.ok(trick.contrastAudio.label);
      assert.ok(audioIds.has(trick.contrastAudio.from), `${trick.id} from`);
      assert.ok(audioIds.has(trick.contrastAudio.to), `${trick.id} to`);
    }
  }
  assert.deepEqual(assist.sounds.k.tricks.find((trick) => trick.id === 'k-from-g').contrastAudio, {
    from: 'guide-g', to: 'guide-k', label: '听 哥 → 科',
  });
  assert.deepEqual(assist.sounds.r.tricks.find((trick) => trick.id === 'r-from-sh').contrastAudio, {
    from: 'guide-sh', to: 'guide-r', label: '听 诗 → 日',
  });
  assert.deepEqual(assist.sounds.l.tricks.find((trick) => trick.id === 'l-pinch').contrastAudio, {
    from: 'syl-n-na', to: 'syl-l-la', label: '听 拿 → 拉',
  });
  assert.deepEqual(assist.sounds.ang.tricks.find((trick) => trick.id === 'ang-compare').contrastAudio, {
    from: 'guide-an', to: 'guide-ang', label: '听 安 → 昂',
  });
  assert.ok(assist.sounds.ang.starterSyllables.includes('syl-g-gang'));
  assert.ok(assist.sounds.ang.starterSyllables.includes('syl-k-kang'));
  assert.ok(assist.sounds.ang.starterSyllables.includes('syl-h-hang'));
  assert.deepEqual(assistCollectedAudioIds(assist).every((id) => audioIds.has(id)), true);
  const listed = library.sounds.filter((sound) => assist.sounds[sound.id]);
  const gPreset = assist.presets.find((preset) => preset.id === 'g-anchor');
  assert.deepEqual(
    assistFilterSounds(listed, gPreset).map((sound) => sound.id),
    listed.filter((sound) => gPreset.sounds.includes(sound.id)).map((sound) => sound.id),
  );
  assert.deepEqual([...gPreset.sounds].sort(), [...assistFilterSounds(listed, gPreset).map((sound) => sound.id)].sort());
  assert.equal(assistFilterSounds(listed, null).length, listed.length);
  assert.equal(assistFocusTrickIndex(assist.sounds.k, gPreset, 'k'), assist.sounds.k.tricks.findIndex((trick) => trick.id === 'k-from-g'));
  assert.equal(assistFadingGuideForTrick(assist, assist.sounds.g.tricks[0]), assist.fadingGuides['tip-hold']);
  assert.equal(assistFadingGuideForTrick(assist, assist.sounds.l.tricks[0]), assist.fadingGuides.swab);
  assert.equal(assistTrickOverlay(assist.sounds.g.tricks[0], 'swab'), 'swab');
  assert.equal(assistTrickSwabPlace(assist.sounds.g.tricks[0], 'swab'), 'tip');
  assert.equal(allSyllables().some((item) => item.id === 'syl-k-ka'), true);
});