import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assistFadingGuideForTrick,
  assistFilterSounds,
  assistFocusTrickIndex,
  assistTrickOverlay,
  assistTrickSwabPlace,
} from './assist-shared.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const learning = fs.readFileSync(path.join(root, 'public', 'learning.js'), 'utf8');
const assist = JSON.parse(fs.readFileSync(path.join(root, 'content', 'assist.json'), 'utf8'));
const words = JSON.parse(fs.readFileSync(path.join(root, 'content', 'words.json'), 'utf8'));

function loadAssistOverlaySvg() {
  const match = learning.match(/function assistOverlaySvg\([\s\S]*?\n\}/);
  assert.ok(match, 'assistOverlaySvg');
  return new Function(`${match[0]}; return assistOverlaySvg;`)();
}

test('assist figure helper exists beside the original diagram', () => {
  assert.match(learning, /function articulationSvg\(soundId\)/);
  assert.match(learning, /function assistFigureSvg\(/);
  assert.match(learning, /function updateAssistFigure\(/);
  assert.match(learning, /assist-overlay-layer/);
  assert.match(learning, /soundId/);
  assert.match(learning, /assist-paper--drift/);
  assert.match(learning, /tongue-out/);
  assert.match(learning, /depressor/);
  assert.match(learning, /pinch-nose/);
  assert.match(learning, /prefers-reduced-motion/);
});

test('original sound-page diagram stays tool-free', () => {
  const start = learning.indexOf('function articulationSvg(soundId)');
  const end = learning.indexOf('function assistFigureSvg(');
  const source = learning.slice(start, end);
  assert.match(source, /overlay: 'none'/);
  assert.doesNotMatch(source, /depressor|spoon|swab/);
});

test('assist center script exposes the page renderer', () => {
  const assistJs = fs.readFileSync(path.join(root, 'public', 'assist.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  assert.match(assistJs, /function renderAssist\(/);
  assert.match(assistJs, /发音辅助/);
  assert.match(assistJs, /发音妙招/);
  assert.match(assistJs, /口部练习/);
  assert.match(assistJs, /我做好了/);
  assert.match(assistJs, /小嘴巴热身好了/);
  assert.match(assistJs, /preserveTrickState/);
  assert.match(assistJs, /assistFirstInitialId/);
  assert.match(assistJs, /!steps\[stepIndex\]/);
  assert.match(assistJs, /updateAssistFigure/);
  assert.match(assistJs, /data-assist-loop-toggle/);
  assert.match(assistJs, /aria-pressed/);
  assert.match(html, /\/assist\.js/);
  assert.match(html, /\/assist\.css/);
});

test('home and sound pages link to the assist center', () => {
  const appJs = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
  const learningJs = fs.readFileSync(path.join(root, 'public', 'learning.js'), 'utf8');
  assert.match(appJs, /id="open-assist"|id='open-assist'|id=\\"open-assist\\"/);
  assert.match(appJs, /发音辅助/);
  assert.match(appJs, /妙招和口部练习/);
  assert.match(learningJs, /sound-assist/);
  assert.match(learningJs, /的发音妙招/);
  assert.match(learningJs, /renderAssist\(/);
});

test('assist diagram can draw a spoon and place the swab', () => {
  assert.match(learning, /assist-spoon/);
  assert.match(learning, /swabPlace/);
  assert.match(learning, /lower-teeth/);
  const shared = fs.readFileSync(path.join(root, 'assist-shared.mjs'), 'utf8');
  assert.match(shared, /swabPlace/);
});

test('assist center can switch tongue-tip tools', () => {
  const assistJs = fs.readFileSync(path.join(root, 'public', 'assist.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public', 'assist.css'), 'utf8');
  assert.match(assistJs, /assistTool/);
  assert.match(assistJs, /data-assist-tool/);
  assert.match(assistJs, /压舌板/);
  assert.match(assistJs, /小勺/);
  assert.match(assistJs, /toolChoices/);
  assert.match(css, /assist-tool-btn/);
});

test('preset filtering, fading match and swab overlay places execute', () => {
  const listed = words.sounds.filter((sound) => assist.sounds[sound.id]);
  const preset = assist.presets.find((item) => item.id === 'g-anchor');
  const filtered = assistFilterSounds(listed, preset);
  assert.ok(filtered.every((sound) => preset.sounds.includes(sound.id)));
  assert.equal(assistFilterSounds(listed, null).length, listed.length);
  assert.equal(
    assistFocusTrickIndex(assist.sounds.k, preset, 'k'),
    assist.sounds.k.tricks.findIndex((trick) => trick.id === 'k-from-g'),
  );
  assert.equal(assistTrickOverlay(assist.sounds.g.tricks[0], 'spoon'), 'spoon');
  assert.equal(assistTrickSwabPlace(assist.sounds.g.tricks[0], 'swab'), 'tip');
  assert.deepEqual(assistFadingGuideForTrick(assist, assist.sounds.g.tricks[0]), assist.fadingGuides['tip-hold']);
  assert.deepEqual(assistFadingGuideForTrick(assist, assist.sounds.d.tricks[0]), assist.fadingGuides.swab);
  const overlay = loadAssistOverlaySvg();
  const tip = overlay('swab', false, 'tip');
  const gum = overlay('swab', false, 'gum');
  const palate = overlay('swab', false, 'palate');
  assert.notEqual(tip, gum);
  assert.notEqual(gum, palate);
  assert.match(tip, /cx="88"/);
  assert.match(gum, /cx="80"/);
  assert.match(palate, /cx="120"/);
});

test('assist scenes, steps, playback and safety follow the practice path', () => {
  const assistJs = fs.readFileSync(path.join(root, 'public', 'assist.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public', 'assist.css'), 'utf8');
  assert.equal(assist.presets.find((item) => item.id === 'r-curl').primary, 'r');
  assert.equal(assist.presets.find((item) => item.id === 'l-n').primary, 'l');
  assert.match(assistJs, /nextPreset\?\.primary/);
  assert.match(assistJs, /document\.getElementById\('assist-body'\)/);
  assert.match(assistJs, /assistStepIndex = null/);
  assert.match(assistJs, /data-playing="assist-demo"/);
  assert.match(assistJs, /data-playing="assist-contrast"/);
  assert.match(assistJs, /assistPlayToken/);
  assert.match(assistJs, /口内工具只给家长/);
  assert.match(assistJs, /renderDailyPractice/);
  assert.match(assistJs, /回到每日小测/);
  assert.doesNotMatch(assistJs, /assistTool = 'depressor'/);
  assert.match(css, /max-height: 28vh/);
  const eng = assist.sounds.eng.tricks.flatMap((trick) => trick.contrastAudio ? [trick.contrastAudio] : []);
  assert.ok(eng.every((item) => item.from === 'syl-en-fen' && item.to === 'syl-eng-feng'));
});

test('child home keeps today first and leaves extra practice to sound cards', () => {
  const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
  const ui = fs.readFileSync(path.join(root, 'public', 'evaluation-ui.js'), 'utf8');
  const paint = app.slice(app.indexOf('function paintHomePractice'), app.indexOf('function renderHome'));
  assert.match(ui, /每日小测/);
  assert.doesNotMatch(ui, /约 5 分钟/);
  assert.doesNotMatch(paint, /if \(hasPlan\) \{[\s\S]*homeTileHtml\('pick-sound'/);
  assert.doesNotMatch(paint, /if \(hasPlan\) \{[\s\S]*homeContinueTileHtml/);
  assert.match(paint, /daily-review-slot/);
  assert.match(app, /id="home-sounds"/);
  assert.doesNotMatch(ui, /parentRoot\.innerHTML = parentHtml/);
});

test('assist page can play demo and contrast audio and show starter syllables', () => {
  const assistJs = fs.readFileSync(path.join(root, 'public', 'assist.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public', 'assist.css'), 'utf8');
  assert.match(assistJs, /听示范音/);
  assert.match(assistJs, /contrastAudio/);
  assert.match(assistJs, /ensureDemo/);
  assert.match(assistJs, /playAudioUrl/);
  assert.match(assistJs, /stopAudio/);
  assert.match(assistJs, /starterSyllables/);
  assert.match(assistJs, /去练这个音/);
  assert.match(assistJs, /怎么慢慢撤掉工具/);
  assert.match(assistJs, /data-assist-preset/);
  assert.match(css, /assist-preset-btn/);
  assert.match(css, /assist-starter-chip/);
});
