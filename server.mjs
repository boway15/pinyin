import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { synthesizeToFile, promoteDemoSynthesis } from './tts.mjs';
import { allSyllables, syllablesFor, extraWords } from './syllables.mjs';
import { createRequire } from 'node:module';
import { assessRecording, withPronunciationFeedback } from './assessment.mjs';
import { applyPracticeDecision, publicAssessment } from './practice-decision.mjs';
import { COACH_LINES, coachPlan, coachSpeechItems } from './coach.mjs';
import { createHistory } from './history.mjs';
import { buildCurriculum } from './curriculum.mjs';
import { buildHospital } from './hospital.mjs';
import { addPictures } from './pictures.mjs';
import { decodeWav, recognizeLocal, localRecognitionAvailable, preloadRecognition } from './recognition.mjs';
import { createFamilies, fail, DEFAULT_FAMILY, HttpError } from './families.mjs';
import { loadEvaluationContent } from './eval-content.mjs';
import { createEvaluation } from './evaluation.mjs';
import { toWav, encodeWav } from './audio.mjs';
import {
  isSingleHanDemo,
  carrierSentences,
  speechSegments,
  cutSegment,
  extendIsolatedEdges,
  expectedReading,
  judgeIsolatedCut,
  chooseIsolatedCut,
  isolatedClipTooLong,
  segmentLooksIsolated,
} from './isolated-demo.mjs';
import { createWechat } from './wechat.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
const publicDir = path.join(root, 'public');
const contentPath = path.join(root, 'content', 'words.json');
const port = Number(process.env.PORT || 3000);

fs.mkdirSync(path.join(dataDir, 'recordings'), { recursive: true });
fs.mkdirSync(path.join(dataDir, 'demos'), { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'practice.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    sounds TEXT NOT NULL,
    word_ids TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE TABLE IF NOT EXISTS attempts (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    word_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    audio_file TEXT,
    mark TEXT
  );
  CREATE TABLE IF NOT EXISTS demos (
    word_id TEXT PRIMARY KEY,
    audio_file TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const demoColumns = db.prepare('PRAGMA table_info(demos)').all().map((column) => column.name);
if (!demoColumns.includes('source')) {
  db.exec("ALTER TABLE demos ADD COLUMN source TEXT NOT NULL DEFAULT 'legacy'");
}

const library = JSON.parse(fs.readFileSync(contentPath, 'utf8'));
library.words.push(...extraWords);
library.syllables = allSyllables();
library.guides = JSON.parse(fs.readFileSync(path.join(root, 'content', 'guides.json'), 'utf8'));
library.assist = JSON.parse(fs.readFileSync(path.join(root, 'content', 'assist.json'), 'utf8'));
const { pinyin: toPinyin } = createRequire(import.meta.url)('pinyin-pro');
library.guides.o.char = '噢';
library.guides.o.pinyin = 'ō';
library.guides.a.char = '阿';
library.guides.a.pinyin = 'ā';

const spokenVowels = { a: '阿', o: '噢', e: '鹅', i: '衣', u: '乌', ü: '迂' };
const guideItems = [];
for (const sound of library.sounds) {
  const guide = library.guides[sound.id];
  if (!guide) continue;
  guide.audioId = `guide-${sound.id}`;
  guide.tipId = `guide-${sound.id}-tip`;
  const spoken = guide.steps.join('').replace(/[aoeiuü]/g, (letter) => spokenVowels[letter]);
  guideItems.push(
    { id: guide.audioId, text: guide.char, pinyin: guide.pinyin, sound: sound.id, level: 'guide' },
    { id: guide.tipId, text: spoken, pinyin: '', sound: sound.id, level: 'guide' },
  );
  guide.stepAudioIds = guide.steps.map((step, i) => {
    const id = `guide-${sound.id}-step-${i + 1}`;
    guideItems.push({
      id,
      text: step.replace(/[aoeiuü]/g, (letter) => spokenVowels[letter]),
      pinyin: '',
      sound: sound.id,
      level: 'guide',
    });
    return id;
  });
}

// Use unambiguous homophones when an isolated character has several readings.
const homophones = new Map();
const readingCache = new Map();
function readings(ch) {
  if (!readingCache.has(ch)) {
    readingCache.set(ch, {
      main: toPinyin(ch),
      all: toPinyin(ch, { multiple: true, type: 'array' }),
    });
  }
  return readingCache.get(ch);
}
const candidateChars = new Set([
  ...Object.values(library.guides).map((g) => g.char),
  ...library.syllables.flatMap((s) => [...s.speak]),
  ...library.words.flatMap((w) => [...w.text]),
]);
for (const ch of candidateChars) {
  if (!/\p{Script=Han}/u.test(ch)) continue;
  const r = readings(ch);
  const previous = homophones.get(r.main);
  if (!previous || (readings(previous).all.length > 1 && r.all.length === 1)) homophones.set(r.main, ch);
}
function isolatedSpeech(ch, py) {
  if (!ch || !py) return ch;
  const r = readings(ch);
  if (r.main === py) return ch;
  return homophones.get(py) || ch;
}
const partItems = new Map();
for (const word of library.words) {
  const chars = [...word.text];
  if (chars.length < 2) continue;
  const index = Number.isInteger(word.targetIndex) ? word.targetIndex : chars.indexOf(word.mark);
  const ch = chars[index];
  const py = String(word.pinyin || '').split(/\s+/)[index];
  if (!ch || !py || !/\p{Script=Han}/u.test(ch)) continue;
  const spoken = isolatedSpeech(ch, py);
  // Neutral or unresolved syllables use the sound's standard example.
  let id = library.guides[word.sound]?.audioId;
  if (readings(spoken).main === py) {
    id = `part-${spoken.codePointAt(0).toString(16)}`;
    if (!partItems.has(id)) {
      partItems.set(id, { id, text: spoken, pinyin: py, sound: word.sound, level: 'guide' });
    }
  }
  if (id) word.partAudioId = id;
}
guideItems.push(...partItems.values());
for (const syllable of library.syllables) {
  if (syllable.id === 'syl-o-o') syllable.ttsText = '噢';
  if (syllable.id === 'syl-ei-dei') syllable.ttsText = homophones.get('děi') || syllable.speak;
}
// Lesson sentences copy the picture of their word, so this runs first.
addPictures([...library.words, ...library.syllables], library.words);
const curriculum = buildCurriculum(library, isolatedSpeech);
library.lessons = curriculum.lessons;
library.discrimination = curriculum.discrimination;
library.lessonItems = curriculum.items;

const hospital = buildHospital(path.join(root, 'content', 'hospital.json'), library,
  [...library.words, ...library.syllables, ...guideItems, ...library.lessonItems]);
library.hospital = hospital.sheets;
library.hospitalItems = hospital.items;
addPictures([...library.lessonItems, ...library.hospitalItems], library.words);
guideItems.push(...hospital.guideItems);
guideItems.push(...coachSpeechItems());

const itemIndex = new Map([...library.words, ...library.syllables, ...guideItems].map((item) => [item.id, item]));
for (const item of [...library.lessonItems, ...library.hospitalItems]) {
  if (itemIndex.has(item.id)) throw new Error(`练习编号重复：${item.id}`);
  itemIndex.set(item.id, item);
}
const evaluationContent = loadEvaluationContent(root);
for (const item of evaluationContent.speech) {
  if (itemIndex.has(item.id)) throw new Error(`评测编号重复：${item.id}`);
  itemIndex.set(item.id, item);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS assessments (
    attempt_id TEXT PRIMARY KEY,
    audio_file TEXT NOT NULL,
    result TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

// Rare finals have few distinct characters; supplement them with short phrases.
function practicePool(soundId, level) {
  const words = library.words.filter((word) => word.sound === soundId);
  if (level === 'sentence') return library.lessonItems.filter((item) => item.sound === soundId && item.level === 'sentence');
  if (level !== 'syllable') return words;
  const syllables = syllablesFor(soundId);
  if (syllables.length >= 40) return syllables;
  const seen = new Set(syllables.map((item) => item.speak));
  for (const word of words) {
    if (syllables.length >= 40) break;
    if (!seen.has(word.text)) {
      syllables.push(word);
      seen.add(word.text);
    }
  }
  return syllables;
}
library.syllablePractice = Object.fromEntries(
  library.sounds.map((sound) => [sound.id, practicePool(sound.id, 'syllable').map((item) => item.id)]),
);

const families = createFamilies({ db, dataDir, setting, saveSetting });
const wechat = createWechat({ db, families });
let evaluation = null;
const history = createHistory({
  db, wordById: (id) => itemIndex.get(id), soundById: (id) => library.sounds.find((s) => s.id === id), guides: library.guides,
  currentChild: () => {
    const c = families.maybeCtx();
    return c ? (c.childId || '__none__') : null;
  },
});

evaluation = createEvaluation({
  db, dataDir, bank: evaluationContent.bank, library, families, history, itemIndex, setting, saveSetting,
});

function requireRecordingConsent() {
  if (families.multi() && !families.family(families.familyId())?.consent_at) {
    fail(403, '请先由监护人阅读并同意儿童语音练习隐私说明');
  }
}

function assessmentConfig() {
  try {
    return JSON.parse(setting('assessment_config') || '{}');
  } catch {
    return { provider: 'local' };
  }
}

function publicAssessmentConfig() {
  const config = assessmentConfig();
  return {
    provider: config.provider || 'local',
    model: config.model || '',
    baseUrl: config.baseUrl || '',
    hasKey: Boolean(config.apiKey),
    localAvailable: localRecognitionAvailable(),
  };
}

function savedAssessment(id, audioFile) {
  const row = db.prepare('SELECT audio_file, result FROM assessments WHERE attempt_id = ?').get(id);
  if (!row || row.audio_file !== audioFile) return null;
  const stored = JSON.parse(row.result);
  const attempt = db.prepare('SELECT word_id FROM attempts WHERE id = ?').get(id);
  const word = wordById(attempt?.word_id);
  const observation = db.prepare('SELECT observation FROM attempt_reviews WHERE attempt_id = ?').get(id)?.observation || null;
  if (stored?.decision?.version === 1 && word) {
    return publicAssessment(applyPracticeDecision(stored, word, soundById(word.sound), observation));
  }
  return publicAssessment(stored);
}

function readObservation(id) {
  try {
    return db.prepare('SELECT observation FROM attempt_reviews WHERE attempt_id = ?').get(id)?.observation || null;
  } catch {
    return null;
  }
}

function demoRate(row) {
  if (row.source === 'neural3' || row.source === 'carrier4' || row.source === 'carrier5' || row.source === 'direct5' || row.source === 'near4') return 1;
  if (row.source === 'fallback3' || row.source === 'fallback4' || row.source === 'fallback5' || row.source === 'fallbackDirect5' || row.source === 'fallbackNear4') return 0.9;
  if (row.source === 'slow') return 0.85;
  if (row.source === 'parent') return 0.8;
  return 0.75;
}

const upgradeRetryAfter = new Map();
function upgradeRetryActive(id) {
  return (upgradeRetryAfter.get(id) || 0) > Date.now();
}
function needsUpgrade(row, word = itemIndex.get(row?.word_id)) {
  if (!row || row.source === 'parent') return false;
  const single = Boolean(word && isSingleHanDemo(speechInfo(word).text));
  const pendingSingle = single && (
    row.source === 'neural3' || row.source === 'fallback3'
    || row.source === 'carrier4' || row.source === 'fallback4'
    || row.source === 'near4' || row.source === 'fallbackNear4'
  );
  if (upgradeRetryActive(row.word_id)) return pendingSingle;
  if (row.source === 'slow' || row.source === 'legacy') return true;
  if (pendingSingle) return true;
  return (row.source === 'fallback3' || row.source === 'fallback5' || row.source === 'fallbackDirect5') && Date.now() - Date.parse(row.updated_at) > 5 * 60 * 1000;
}

function publicDemoInfo(id) {
  const row = db.prepare('SELECT word_id, audio_file, updated_at, source FROM demos WHERE word_id = ?').get(id);
  if (!row) return null;
  return {
    audioUrl: `/media/demos/${row.audio_file}?v=${encodeURIComponent(row.updated_at)}`,
    rate: demoRate(row),
    source: row.source,
    upgrade: needsUpgrade(row, itemIndex.get(id)),
  };
}

function demoInfo(id) {
  const c = families.maybeCtx();
  if (c?.familyId) {
    const custom = db.prepare('SELECT audio_file, updated_at, source FROM family_demos WHERE family_id = ? AND word_id = ?').get(c.familyId, id);
    if (custom) {
      return {
        audioUrl: `/media/demos/${custom.audio_file}?v=${encodeURIComponent(custom.updated_at)}`,
        rate: demoRate(custom),
        source: 'parent',
        upgrade: false,
      };
    }
  }
  return publicDemoInfo(id);
}

function saveFamilyDemo(fid, id, file) {
  const previous = db.prepare('SELECT audio_file FROM family_demos WHERE family_id = ? AND word_id = ?').get(fid, id);
  db.prepare(`INSERT INTO family_demos (family_id, word_id, audio_file, updated_at, source) VALUES (?, ?, ?, ?, 'parent')
    ON CONFLICT(family_id, word_id) DO UPDATE SET audio_file = excluded.audio_file, updated_at = excluded.updated_at`) 
    .run(fid, id, file, new Date().toISOString());
  if (previous && previous.audio_file !== file) removeAudioFile('demos', previous.audio_file);
}

const RETIRED_DEMO_GRACE_MS = 3 * 60 * 1000;
const retiredDemoFiles = new Map();

function pruneRetiredDemoFiles() {
  const now = Date.now();
  for (const [name, expires] of retiredDemoFiles) {
    if (expires > now) continue;
    retiredDemoFiles.delete(name);
    const referenced = db.prepare('SELECT 1 FROM demos WHERE audio_file = ? UNION ALL SELECT 1 FROM family_demos WHERE audio_file = ?')
      .get(name, name);
    if (!referenced) {
      fs.rmSync(path.join(dataDir, 'demos', name), { force: true });
    }
  }
}

function retireDemoFile(name) {
  if (!name || path.basename(name) !== name) return;
  pruneRetiredDemoFiles();
  retiredDemoFiles.set(name, Date.now() + RETIRED_DEMO_GRACE_MS);
}

function demoMediaAllowed(name, familyId) {
  if (db.prepare('SELECT 1 FROM demos WHERE audio_file = ?').get(name)
    || db.prepare('SELECT 1 FROM family_demos WHERE audio_file = ? AND family_id = ?').get(name, familyId)) {
    return true;
  }
  const expires = retiredDemoFiles.get(name);
  if (!expires || expires <= Date.now()) return false;
  return fs.existsSync(path.join(dataDir, 'demos', name));
}

function removeAudioFile(folder, file) {
  if (!file || !['demos', 'recordings'].includes(folder)) return;
  if (path.basename(file) !== file) return;
  const referenced = folder === 'demos'
    ? db.prepare('SELECT 1 FROM demos WHERE audio_file = ? UNION ALL SELECT 1 FROM family_demos WHERE audio_file = ?').get(file, file)
    : db.prepare('SELECT 1 FROM attempts WHERE audio_file = ?').get(file);
  if (!referenced && !(folder === 'recordings' && extraAudioReferenced(file))) {
    if (folder === 'demos' && (retiredDemoFiles.get(file) || 0) > Date.now()) return;
    fs.rmSync(path.join(dataDir, folder, file), { force: true });
  }
}
const extraAudioReferenced = (file) => Boolean(evaluation?.audioReferenced(file));

const demoJobs = new Map();
const demoJobStates = new Map();

function speechInfo(word) {
  return {
    text: word.ttsText || word.speak || word.text,
    instruction: Boolean(word.instruction) || (word.level === 'guide' && word.id.startsWith('guide-')
      && (word.id.endsWith('-tip') || /^guide-[a-z]+-step-\d+$/.test(word.id))),
  };
}
function speechKey(word) {
  const { text, instruction } = speechInfo(word);
  return `${instruction ? 'instruction' : 'word'}:${text}`;
}
const speechGroups = new Map();
for (const word of itemIndex.values()) {
  const key = speechKey(word);
  if (!speechGroups.has(key)) speechGroups.set(key, []);
  speechGroups.get(key).push(word.id);
}

function reusableDemo(word) {
  const single = isSingleHanDemo(speechInfo(word).text);
  const wanted = single ? ['carrier5', 'direct5'] : ['neural3'];
  for (const id of speechGroups.get(speechKey(word)) || []) {
    if (id === word.id) continue;
    const row = db.prepare('SELECT audio_file, source FROM demos WHERE word_id = ?').get(id);
    if (wanted.includes(row?.source) && fs.existsSync(path.join(dataDir, 'demos', row.audio_file))) {
      return { path: path.join(dataDir, 'demos', row.audio_file), source: row.source };
    }
  }
  return null;
}

function promoteDemo(id) {
  const job = demoJobStates.get(id);
  if (!job || !job.background) return;
  job.background = false;
  if (job.equivalent) promoteDemo(job.equivalent);
  if (job.started) {
    const { text, instruction } = speechInfo(job.word);
    promoteDemoSynthesis(text, instruction);
    if (job.currentCarrierSentence) promoteDemoSynthesis(job.currentCarrierSentence, false);
  }
}

function saveDemo(id, file, source) {
  const previous = db.prepare('SELECT audio_file, source FROM demos WHERE word_id = ?').get(id);
  db.prepare(`
    INSERT INTO demos (word_id, audio_file, updated_at, source) VALUES (?, ?, ?, ?)
    ON CONFLICT(word_id) DO UPDATE SET audio_file = excluded.audio_file, updated_at = excluded.updated_at, source = excluded.source
  `).run(id, file, new Date().toISOString(), source);
  if (previous && previous.audio_file !== file) {
    const oldFile = path.join(dataDir, 'demos', previous.audio_file);
    if (previous.source === 'legacy' && fs.existsSync(oldFile)) {
      const archive = path.join(dataDir, 'legacy-demos');
      fs.mkdirSync(archive, { recursive: true });
      fs.copyFileSync(oldFile, path.join(archive, previous.audio_file));
    }
    retireDemoFile(previous.audio_file);
  }
}

async function synthesizeIsolatedDemo(word, dir, base, jobState) {
  const { text, instruction } = speechInfo(word);
  const char = [...text].find((ch) => /\p{Script=Han}/u.test(ch));
  let expected;
  try {
    expected = expectedReading(char, word.pinyin);
  } catch {
    const direct = await synthesizeToFile(text, dir, base, instruction, jobState.background);
    return { ...direct, version: direct.version || '3' };
  }
  const candidates = [];
  for (const [index, sentence] of carrierSentences(char).entries()) {
    jobState.currentCarrierSentence = sentence;
    const carrierBase = `${base}-c${index}`;
    const synthesized = await synthesizeToFile(sentence, dir, carrierBase, instruction, jobState.background);
    const carrierFallback = Boolean(synthesized.fallback);
    const carrierPath = path.join(dir, synthesized.file);
    try {
      const wav = await toWav(fs.readFileSync(carrierPath));
      const samples = decodeWav(wav);
      const segments = speechSegments(samples);
      for (const [segmentIndex, segment] of segments.entries()) {
        const extended = extendIsolatedEdges(samples, segment, 16000, {
          start: segments[segmentIndex - 1]?.end ?? 0,
          end: segments[segmentIndex + 1]?.start ?? samples.length,
        });
        const clip = cutSegment(samples, extended);
        if (clip.length < 1600) continue;
        if (isolatedClipTooLong(clip)) continue;
        const heard = await recognizeLocal(clip);
        const judged = judgeIsolatedCut({ samples: clip, heard, expected });
        candidates.push({
          ...judged,
          clip,
          fallback: carrierFallback,
          isolated: segmentLooksIsolated(extended, samples.length, sentence, char),
        });
      }
    } finally {
      jobState.currentCarrierSentence = null;
      fs.rmSync(carrierPath, { force: true });
    }
    const sentencePick = chooseIsolatedCut(candidates);
    if (sentencePick?.ok && sentencePick.isolated && sentencePick.clip) {
      const file = `${base}.wav`;
      fs.writeFileSync(path.join(dir, file), encodeWav(sentencePick.clip));
      return { file, slow: true, version: '5', fallback: Boolean(sentencePick.fallback), accepted: true };
    }
  }
  const chosen = chooseIsolatedCut(candidates);
  const direct = await synthesizeToFile(text, dir, `${base}-direct`, instruction, jobState.background);
  const directPath = path.join(dir, direct.file);
  let keepDirect = false;
  try {
    const wav = await toWav(fs.readFileSync(directPath));
    const samples = decodeWav(wav);
    if (samples.length >= 1600) {
      const heard = await recognizeLocal(samples);
      const judged = judgeIsolatedCut({ samples, heard, expected });
      if (judged.ok) {
        const file = `${base}.wav`;
        fs.writeFileSync(path.join(dir, file), encodeWav(samples));
        return {
          file,
          slow: true,
          version: '5',
          fallback: Boolean(direct.fallback),
          accepted: true,
          direct: true,
        };
      }
    }
    if (!chosen?.clip) {
      keepDirect = true;
      return { ...direct, version: direct.version || '3', accepted: false };
    }
  } finally {
    if (!keepDirect) fs.rmSync(directPath, { force: true });
  }
  if (chosen?.clip) {
    const file = `${base}.wav`;
    fs.writeFileSync(path.join(dir, file), encodeWav(chosen.clip));
    if (chosen.ok && chosen.isolated) {
      return { file, slow: true, version: '5', fallback: Boolean(chosen.fallback), accepted: true };
    }
    return { file, slow: true, version: '5', fallback: Boolean(chosen.fallback), accepted: false };
  }
  return { ...direct, version: direct.version || '3', accepted: false };
}

function generatePublicDemo(word, onlyMissing, background = false) {
  const existing = publicDemoInfo(word.id);
  if (onlyMissing && existing && !existing.upgrade) return Promise.resolve(existing);
  if (onlyMissing && existing && upgradeRetryActive(word.id)) return Promise.resolve(existing);
  if (demoJobs.has(word.id)) {
    if (!background) promoteDemo(word.id);
    return demoJobs.get(word.id);
  }
  const before = db.prepare('SELECT audio_file FROM demos WHERE word_id = ?').get(word.id)?.audio_file || null;
  const equivalent = onlyMissing
    ? (speechGroups.get(speechKey(word)) || []).find((id) => id !== word.id && demoJobs.has(id))
    : null;
  const equivalentJob = equivalent ? demoJobs.get(equivalent) : null;
  if (equivalent && !background) promoteDemo(equivalent);
  const jobState = { word, background, started: false, equivalent };
  demoJobStates.set(word.id, jobState);
  const job = (async () => {
    await Promise.resolve();
    const dir = path.join(dataDir, 'demos');
    const base = `${word.id}-${crypto.randomBytes(6).toString('hex')}`;
    const { text, instruction } = speechInfo(word);
    if (equivalentJob) {
      try { await equivalentJob; } catch { /* Generate independently if the other request failed. */ }
    }
    let result;
    let reusable = onlyMissing ? reusableDemo(word) : null;
    if (!reusable && equivalentJob) {
      const other = db.prepare('SELECT audio_file, source FROM demos WHERE word_id = ?').get(equivalent);
      if (other?.source === 'fallback3' || other?.source === 'fallback5' || other?.source === 'fallbackDirect5') {
        const candidate = path.join(dir, other.audio_file);
        if (fs.existsSync(candidate)) {
          reusable = { path: candidate, source: other.source };
        }
      }
    }
    if (reusable) {
      const file = `${base}${path.extname(reusable.path)}`;
      fs.copyFileSync(reusable.path, path.join(dir, file));
      const isV5 = reusable.source === 'carrier5' || reusable.source === 'fallback5' || reusable.source === 'direct5';
      result = {
        file,
        slow: true,
        version: isV5 ? '5' : '3',
        fallback: reusable.source === 'fallback3' || reusable.source === 'fallback5',
        direct: reusable.source === 'direct5',
        accepted: isV5,
      };
    } else {
      jobState.started = true;
      if (isSingleHanDemo(text) && localRecognitionAvailable()) {
        try {
          result = await synthesizeIsolatedDemo(word, dir, base, jobState);
        } catch {
          result = await synthesizeToFile(text, dir, base, instruction, jobState.background);
        }
      } else {
        result = await synthesizeToFile(text, dir, base, instruction, jobState.background);
      }
    }
    const file = typeof result === 'string' ? result : result.file;
    const slow = typeof result === 'object' ? result.slow : true;
    const currentRow = db.prepare('SELECT audio_file, source FROM demos WHERE word_id = ?').get(word.id);
    const current = currentRow?.audio_file || null;
    // A parent recording made during synthesis takes priority.
    if (current !== before || (onlyMissing && currentRow?.source === 'parent')) {
      fs.rmSync(path.join(dir, file), { force: true });
      return publicDemoInfo(word.id);
    }
    if (existing && typeof result === 'object' && (
      (onlyMissing && (result.fallback || result.accepted === false))
      || (isSingleHanDemo(text) && result.version !== '5')
      || (isSingleHanDemo(text) && result.accepted === false)
    )) {
      const upgradingNear = existing.source === 'near4' || existing.source === 'fallbackNear4';
      if (!(upgradingNear && result.accepted && result.version === '5')) {
        fs.rmSync(path.join(dir, file), { force: true });
        upgradeRetryAfter.set(word.id, Date.now() + 60 * 1000);
        return publicDemoInfo(word.id);
      }
    }
    let source = slow ? 'slow' : 'legacy';
    if (typeof result === 'object' && result.version === '5') {
      if (result.accepted === false) source = result.fallback ? 'fallbackNear4' : 'near4';
      else if (result.direct) source = result.fallback ? 'fallbackDirect5' : 'direct5';
      else source = result.fallback ? 'fallback5' : 'carrier5';
    } else if (typeof result === 'object' && result.fallback) source = 'fallback3';
    else if (typeof result === 'object' && result.version === '3') source = 'neural3';
    saveDemo(word.id, file, source);
    if (isSingleHanDemo(text) && (source === 'neural3' || source === 'fallback3' || source === 'near4' || source === 'fallbackNear4')) {
      upgradeRetryAfter.set(word.id, Date.now() + 60 * 1000);
    }
    return publicDemoInfo(word.id);
  })().finally(() => {
    demoJobs.delete(word.id);
    demoJobStates.delete(word.id);
  });
  const safeJob = job.catch((error) => {
    if (onlyMissing && existing) {
      upgradeRetryAfter.set(word.id, Date.now() + 60 * 1000);
      return publicDemoInfo(word.id);
    }
    throw error;
  });
  demoJobs.set(word.id, safeJob);
  return safeJob;
}
function generateDemo(word, onlyMissing, background = false) {
  const custom = demoInfo(word.id);
  if (onlyMissing && custom?.source === 'parent') return Promise.resolve(custom);
  return generatePublicDemo(word, onlyMissing, background).then(() => demoInfo(word.id));
}
function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 12 * 1024 * 1024) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function cookies(req) {
  const header = req.headers.cookie || '';
  return Object.fromEntries(header.split(';').map((part) => {
    const idx = part.indexOf('=');
    if (idx < 0) return ['', ''];
    return [part.slice(0, idx).trim(), decodeURIComponent(part.slice(idx + 1).trim())];
  }).filter(([key]) => key));
}

function setting(key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value || '';
}

function saveSetting(key, value) {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

function hospitalProgress() {
  return families.getProgress(families.childId(), 'hospital', 'progress', {}) || {};
}

function pinEnabled() {
  return setting('pin_enabled') === '1' && Boolean(setting('pin_hash'));
}

function hashPin(pin, salt) {
  return crypto.scryptSync(String(pin), salt, 32).toString('hex');
}

function pinMatches(pin) {
  const salt = setting('pin_salt');
  const hash = setting('pin_hash');
  if (!salt || !hash) return false;
  const next = Buffer.from(hashPin(pin, salt), 'hex');
  const current = Buffer.from(hash, 'hex');
  return next.length === current.length && crypto.timingSafeEqual(next, current);
}

function authed(req) {
  return Boolean(families.resolve(req));
}

function issueSession(req, res, body) {
  families.issue(req, res, DEFAULT_FAMILY, body, 'pin');
}

function mimeFor(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.json') || file.endsWith('.webmanifest')) return 'application/json; charset=utf-8';
  if (file.endsWith('.svg')) return 'image/svg+xml';
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.webp')) return 'image/webp';
  if (file.endsWith('.webm')) return 'audio/webm';
  if (file.endsWith('.ogg')) return 'audio/ogg';
  if (file.endsWith('.mp4') || file.endsWith('.m4a')) return 'audio/mp4';
  if (file.endsWith('.wav')) return 'audio/wav';
  if (file.endsWith('.mp3')) return 'audio/mpeg';
  return 'application/octet-stream';
}

function sendFile(req, res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const stat = fs.statSync(file);
  const size = stat.size;
  const contentType = mimeFor(file);
  const cacheControl = file.endsWith('.html') || file.endsWith('.js') || file.endsWith('.css') ? 'no-store' : 'private, max-age=3600';
  const range = req.headers.range;

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }
    let start = match[1] ? Number(match[1]) : 0;
    let end = match[2] ? Number(match[2]) : size - 1;
    if (!match[1] && match[2]) {
      const suffix = Number(match[2]);
      start = Math.max(0, size - suffix);
      end = size - 1;
    }
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }
    end = Math.min(end, size - 1);
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Length': chunkSize,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': cacheControl,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(file).pipe(res);
}

function extFromType(type) {
  if (!type) return 'webm';
  if (type.includes('mp4') || type.includes('m4a') || type.includes('aac')) return 'm4a';
  if (type.includes('ogg')) return 'ogg';
  if (type.includes('mpeg') || type.includes('mp3')) return 'mp3';
  if (type.includes('wav')) return 'wav';
  return 'webm';
}

function wordById(id) {
  return itemIndex.get(id);
}

function sessionCard(word) {
  if (!word) return null;
  const guide = library.guides[word.sound];
  if (word.level === 'guide' && guide?.audioId === word.id) {
    return { ...word, level: 'syllable', speak: guide.char, text: guide.char };
  }
  return word;
}

function isPlayableSessionCard(word, soundIds) {
  if (!word || !soundIds.includes(word.sound)) return false;
  if (word.level === 'guide') return library.guides[word.sound]?.audioId === word.id;
  return true;
}

function soundById(id) {
  return library.sounds.find((sound) => sound.id === id);
}

const server = http.createServer((req, res) => families.storage.run({}, () => handleRequest(req, res)));

async function handleRequest(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');

    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
      let originHost = '';
      try { originHost = new URL(req.headers.origin).host; } catch { /* invalid origin */ }
      const hosts = [req.headers.host];
      if (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-host']) hosts.push(req.headers['x-forwarded-host']);
      if (!originHost || !hosts.includes(originHost)) fail(403, '请求来源不被允许');
    }

    if (url.pathname === '/api/health') {
      json(res, 200, { ok: true });
      return;
    }

    if (url.pathname === '/api/settings' && req.method === 'GET') {
      json(res, 200, {
        pinEnabled: pinEnabled(),
        unlocked: authed(req),
        multiFamily: families.multi(),
        loginRequired: families.multi() || pinEnabled(),
        needsSetup: families.needsSetup(),
      });
      return;
    }

    if (await families.handlePublic(req, res, url, { json, readBody })) return;
    if (await wechat.handlePublic(req, res, url, { json, readBody })) return;
    if (evaluation && await evaluation.handlePublic(req, res, url, {
      json, readBody,
      sendFile(request, response, file) {
        // Shared recordings must not remain available from the browser cache after revocation.
        const writeHead = response.writeHead;
        response.writeHead = function (status, headers = {}) {
          return writeHead.call(this, status, { ...headers, 'Cache-Control': 'private, no-store' });
        };
        return sendFile(request, response, file);
      },
    })) return;

    if (url.pathname === '/api/login' && req.method === 'POST') {
      const body = await families.readJson(req, readBody);
      if (!pinEnabled()) {
        if (families.multi()) fail(400, '请使用家庭账号登录');
        json(res, 200, { ok: true });
        return;
      }
      families.rateLimit('pin:' + families.clientIp(req), 10);
      if (!pinMatches(body.pin || '')) {
        json(res, 401, { error: '口令不对' });
        return;
      }
      issueSession(req, res, { ok: true });
      return;
    }

    const isPrivate = url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/');
    if (isPrivate) {
      const c = families.resolve(req);
      if (!c) {
        json(res, 401, { error: families.multi() ? '请先登录家庭账号' : '请先输入家庭口令' });
        return;
      }
      Object.assign(families.maybeCtx(), c);
      if (c.childMismatch && !url.pathname.startsWith('/media/')) {
        json(res, 409, { error: '孩子档案已变更，请刷新页面', code: 'CHILD_CHANGED' });
        return;
      }
    }

    if (url.pathname === '/api/settings/pin' && req.method === 'POST') {
      if (!families.ctx().isAdmin) fail(403, '只有管理员可以修改家庭口令');
      const body = await families.readJson(req, readBody);
      const enabled = Boolean(body.enabled);
      if (!enabled) {
        if (families.multi() && !families.family(DEFAULT_FAMILY).account) fail(400, '多家庭模式下请先设置管理员账号');
        saveSetting('pin_enabled', '0');
        db.prepare("DELETE FROM auth_tokens WHERE family_id = ? AND kind = 'pin'").run(DEFAULT_FAMILY);
        json(res, 200, { pinEnabled: false });
        return;
      }
      const nextPin = String(body.pin || '').trim();
      if (nextPin.length < 4) {
        json(res, 400, { error: '口令至少 4 位' });
        return;
      }
      const salt = crypto.randomBytes(16).toString('hex');
      saveSetting('pin_salt', salt);
      saveSetting('pin_hash', hashPin(nextPin, salt));
      saveSetting('pin_enabled', '1');
      db.prepare("DELETE FROM auth_tokens WHERE family_id = ? AND kind = 'pin'").run(DEFAULT_FAMILY);
      issueSession(req, res, { pinEnabled: true });
      return;
    }

    if (isPrivate && await families.handle(req, res, url, { json, readBody })) return;
    if (isPrivate && await wechat.handle(req, res, url, { json, readBody })) return;
    if (isPrivate && evaluation && await evaluation.handle(req, res, url, { json, readBody })) return;

    if (isPrivate && !families.childId() && !url.pathname.startsWith('/media/') && url.pathname !== '/api/library') {
      fail(409, '请先在家长中心创建孩子档案');
    }

    if (isPrivate && await history.handle(req, res, url, { json, readBody })) return;

    if (url.pathname === '/api/progress' && req.method === 'GET') {
      json(res, 200, { ...history.progress(library), hospital: hospitalProgress() });
      return;
    }

    if (url.pathname === '/api/hospital/progress' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      const sheet = library.hospital.find((s) => s.sound === body.sound);
      const scope = body.scope;
      const list = sheet && (scope === 'all' ? sheet.sections.flatMap((s) => s.ids)
        : scope === 'focus' ? sheet.focus : sheet.sections.find((s) => s.id === scope)?.ids);
      if (!list || (body.wordId !== null && !list.includes(body.wordId))) {
        json(res, 400, { error: '医院练习单进度无效' });
        return;
      }
      const progress = hospitalProgress();
      progress[sheet.sound] ||= {};
      progress[sheet.sound][scope] = { wordId: body.wordId, completed: body.wordId === null };
      if (scope === 'all') progress[sheet.sound].lastScope = 'all';
      else progress[sheet.sound].lastScope = scope;
      families.setProgress(families.childId(), 'hospital', 'progress', progress);
      json(res, 200, { ok: true });
      return;
    }

    if (url.pathname === '/api/capabilities' && req.method === 'GET') {
      json(res, 200, await evaluation.capabilities());
      return;
    }

    if (url.pathname === '/api/library' && req.method === 'GET') {
      const demoMap = new Map(db.prepare('SELECT word_id, audio_file, updated_at, source FROM demos').all().map((row) => [row.word_id, row]));
      for (const row of db.prepare('SELECT word_id, audio_file, updated_at, source FROM family_demos WHERE family_id = ?').all(families.familyId())) {
        demoMap.set(row.word_id, row);
      }
      const demoRows = [...demoMap.values()];
      const demos = demoRows.map((row) => row.word_id);
      const demoUrls = Object.fromEntries(
        demoRows.map((row) => [row.word_id, `/media/demos/${row.audio_file}?v=${encodeURIComponent(row.updated_at)}`]),
      );
      const demoRates = Object.fromEntries(demoRows.map((row) => [row.word_id, demoRate(row)]));
      const demoUpgrades = demoRows.filter((row) => needsUpgrade(row, itemIndex.get(row.word_id))).map((row) => row.word_id);
      const demoSources = Object.fromEntries(demoRows.map((row) => [row.word_id, row.source]));
      const payload = { ...library, demos, demoUrls, demoRates, demoSources, demoUpgrades, coachLines: COACH_LINES };
      if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
        const compressed = zlib.gzipSync(JSON.stringify(payload));
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Encoding': 'gzip',
          'Vary': 'Accept-Encoding',
          'Cache-Control': 'no-store',
        });
        res.end(compressed);
        return;
      }
      json(res, 200, payload);
      return;
    }

    if (url.pathname === '/api/sessions' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      const soundIds = Array.isArray(body.sounds) ? body.sounds.filter((id) => soundById(id)) : [];
      if (!soundIds.length) {
        json(res, 400, { error: '请先选择声母或韵母' });
        return;
      }
      if (body.hospital !== undefined) {
        const valid = Array.isArray(body.wordIds) && body.wordIds.length > 0
          && soundIds.length === 1 && soundIds[0] === body.hospital
          && new Set(body.wordIds).size === body.wordIds.length
          && body.wordIds.every((id) => wordById(id)?.hospital === body.hospital);
        if (!valid) {
          json(res, 400, { error: '医院练习单中没有这些练习内容' });
          return;
        }
      }
      const level = ['syllable', 'sentence'].includes(body.level) ? body.level : 'word';
      const allWords = body.limit === 0;
      const limit = allWords
        ? [...new Set(soundIds)].reduce((sum, id) => sum + practicePool(id, level).length, 0)
        : Math.max(1, Math.min(50, Number(body.limit) || 5));
      const prioritizeUnstable = body.prioritizeUnstable !== false;

      const latestMarks = new Map();
      for (const row of db.prepare(`
        SELECT word_id, mark FROM attempts
        WHERE mark IN ('stable', 'unstable')
          AND session_id IN (SELECT id FROM sessions WHERE child_id = ?)
        ORDER BY created_at ASC, rowid ASC
      `).all(families.childId())) latestMarks.set(row.word_id, row.mark);

      const seenCounts = new Map();
      for (const row of db.prepare('SELECT word_ids FROM sessions WHERE child_id = ?').all(families.childId())) {
        for (const id of JSON.parse(row.word_ids)) seenCounts.set(id, (seenCounts.get(id) || 0) + 1);
      }
      const excluded = new Set(Array.isArray(body.exclude) ? body.exclude : []);

      const queues = [...new Set(soundIds)].map((soundId) => {
        const list = practicePool(soundId, level);
        for (let i = list.length - 1; i > 0; i -= 1) {
          const j = crypto.randomInt(i + 1);
          [list[i], list[j]] = [list[j], list[i]];
        }
        list.sort((a, b) =>
          (Number(excluded.has(a.id)) - Number(excluded.has(b.id))) ||
          ((seenCounts.get(a.id) || 0) - (seenCounts.get(b.id) || 0)));
        if (prioritizeUnstable) {
          const review = list.filter((word) => latestMarks.get(word.id) === 'unstable').slice(0, 1);
          return [...review, ...list.filter((word) => !review.includes(word))];
        }
        return list;
      });

      const picked = [];
      const explicitIds = Array.isArray(body.wordIds) && body.wordIds.length ? body.wordIds : null;
      if (explicitIds) {
        const selectedIds = new Set();
        for (const id of explicitIds) {
          const word = wordById(id);
          if (!isPlayableSessionCard(word, soundIds)) {
            json(res, 400, { error: '练习内容无效' });
            return;
          }
          if (selectedIds.has(id)) continue;
          selectedIds.add(id);
          picked.push(id);
        }
      } else {
        if (allWords) {
          // Use the same words and order as the demonstration list.
          const included = new Set();
          for (const soundId of new Set(soundIds)) {
            for (const word of practicePool(soundId, level)) {
              if (!included.has(word.id)) {
                included.add(word.id);
                picked.push(word.id);
              }
            }
          }
        }
        let added = picked.length === 0;
        while (picked.length < limit && added) {
          added = false;
          for (const queue of queues) {
            const next = queue.shift();
            if (!next || picked.includes(next.id)) continue;
            picked.push(next.id);
            added = true;
            if (picked.length >= limit) break;
          }
        }
      }
      if (!picked.length) {
        json(res, 400, { error: level === 'syllable' ? '这些音还没有音节' : '这些音还没有词语' });
        return;
      }
      const id = crypto.randomBytes(8).toString('hex');
      db.prepare('INSERT INTO sessions (id, created_at, sounds, word_ids, level, child_id) VALUES (?, ?, ?, ?, ?, ?)').run(
        id,
        new Date().toISOString(),
        JSON.stringify(soundIds),
        JSON.stringify(picked),
        level,
        families.childId(),
      );
      // Prepare the first demonstration while the browser opens the practice screen.
      if (process.env.PREPARE_AUDIO !== '0') {
        const first = wordById(picked[0]);
        const firstDemo = first ? demoInfo(first.id) : null;
        const prepare = (item) => {
          if (!item) return;
          const info = demoInfo(item.id);
          if (!info || info.upgrade || demoJobs.has(item.id)) generateDemo(item, true).catch(() => {});
        };
        prepare(first);
        if (first?.partAudioId && firstDemo?.source !== 'parent') prepare(wordById(first.partAudioId));
      }
      json(res, 200, {
        id,
        words: picked.map((wordId) => sessionCard(wordById(wordId))),
      });
      return;
    }

    if (url.pathname === '/api/attempts' && req.method === 'POST') {
      const sessionId = url.searchParams.get('sessionId');
      const wordId = url.searchParams.get('wordId');
      const session = db.prepare('SELECT id FROM sessions WHERE id = ? AND child_id = ?').get(sessionId, families.childId());
      if (!session || !wordById(wordId)) {
        json(res, 400, { error: '练习不存在' });
        return;
      }
      requireRecordingConsent();
      const cid = families.childId();
      const gen = evaluation.generation(cid);
      const audio = await readBody(req);
      if (!audio.length) {
        json(res, 400, { error: '没有录到声音' });
        return;
      }
      if (!families.ownsSession(sessionId) || evaluation.generation(cid) !== gen) fail(409, '练习记录已删除，本次录音未保存');
      const now = new Date().toISOString();
      // Keep every retry, including requests from older clients, so parents can follow progress.
      const id = crypto.randomBytes(8).toString('hex');
      const file = `${id}.${extFromType(req.headers['content-type'])}`;
      fs.writeFileSync(path.join(dataDir, 'recordings', file), audio);
      db.prepare('INSERT INTO attempts (id, session_id, word_id, created_at, audio_file) VALUES (?, ?, ?, ?, ?)').run(
        id,
        sessionId,
        wordId,
        now,
        file,
      );
      history.saveSession(sessionId);
      json(res, 200, { id, audioUrl: `/media/recordings/${file}` });
      return;
    }

    if (url.pathname === '/api/attempts/direct-mark' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      const { sessionId, wordId, mark } = body;
      const session = db.prepare('SELECT id FROM sessions WHERE id = ? AND child_id = ?').get(sessionId, families.childId());
      if (!session || !wordById(wordId)) {
        json(res, 400, { error: '练习不存在' });
        return;
      }
      if (!['stable', 'unstable', 'skip'].includes(mark)) {
        json(res, 400, { error: '标记无效' });
        return;
      }
      const id = crypto.randomBytes(8).toString('hex');
      db.prepare('INSERT INTO attempts (id, session_id, word_id, created_at, audio_file, mark) VALUES (?, ?, ?, ?, NULL, ?)').run(
        id,
        sessionId,
        wordId,
        new Date().toISOString(),
        mark,
      );
      history.saveSession(sessionId);
      json(res, 200, { id, ok: true });
      return;
    }

    const markMatch = url.pathname.match(/^\/api\/attempts\/([a-f0-9]+)\/mark$/);
    if (markMatch && req.method === 'POST') {
      if (!families.ownsAttempt(markMatch[1])) fail(404, '没有找到这次练习记录');
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      const mark = body.mark;
      if (!['stable', 'unstable', 'skip'].includes(mark)) {
        json(res, 400, { error: '标记无效' });
        return;
      }
      db.prepare('UPDATE attempts SET mark = ? WHERE id = ?').run(mark, markMatch[1]);
      history.saveAttempt(markMatch[1]);
      json(res, 200, { ok: true });
      return;
    }

    if (url.pathname === '/api/demos/generate' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      const wordIds = Array.isArray(body.wordIds) ? body.wordIds : [];
      const words = wordIds.map((id) => wordById(id)).filter(Boolean);
      if (!words.length) {
        json(res, 400, { error: '没有要生成的词' });
        return;
      }
      const generated = [];
      const items = {};
      for (const word of words) {
        let onlyMissing = body.onlyMissing === true;
        if (!onlyMissing) {
          const custom = db.prepare('SELECT audio_file FROM family_demos WHERE family_id = ? AND word_id = ?').get(families.familyId(), word.id);
          if (custom) {
            db.prepare('DELETE FROM family_demos WHERE family_id = ? AND word_id = ?').run(families.familyId(), word.id);
            removeAudioFile('demos', custom.audio_file);
          }
          if (families.multi() && (custom || !families.ctx().isAdmin)) onlyMissing = true;
        }
        items[word.id] = await generateDemo(word, onlyMissing, body.background === true);
        generated.push(word.id);
      }
      json(res, 200, { ok: true, generated, items });
      return;
    }

    const demoMatch = url.pathname.match(/^\/api\/demos\/([a-z0-9-]+)$/);
    if (demoMatch && req.method === 'POST') {
      const word = wordById(demoMatch[1]);
      if (!word) {
        json(res, 404, { error: '没有这个词' });
        return;
      }
      const audio = await readBody(req);
      if (!audio.length) {
        json(res, 400, { error: '没有录到示范音' });
        return;
      }
      const file = `${word.id}-${crypto.randomBytes(6).toString('hex')}.${extFromType(req.headers['content-type'])}`;
      fs.writeFileSync(path.join(dataDir, 'demos', file), audio);
      saveFamilyDemo(families.familyId(), word.id, file);
      const info = demoInfo(word.id);
      json(res, 200, { ok: true, ...info });
      return;
    }

    if (url.pathname === '/api/assessment/settings' && req.method === 'GET') {
      if (!families.ctx().isAdmin) {
        const config = publicAssessmentConfig();
        json(res, 200, { provider: config.provider, model: '', baseUrl: '', hasKey: false, localAvailable: config.localAvailable, readOnly: true });
        return;
      }
      json(res, 200, publicAssessmentConfig());
      return;
    }

    if (url.pathname === '/api/assessment/settings' && req.method === 'POST') {
      if (!families.ctx().isAdmin) fail(403, '只有管理员可以修改评分设置');
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      const provider = String(body.provider || 'local');
      if (!['local', 'gemini', 'openai'].includes(provider)) {
        json(res, 400, { error: '请选择评分方式' });
        return;
      }
      const previous = assessmentConfig();
      const config = { provider, model: '', baseUrl: '', apiKey: '' };
      if (provider !== 'local') {
        config.model = String(body.model || '').trim();
        config.baseUrl = provider === 'openai' ? String(body.baseUrl || '').trim() : '';
        if (!config.model || config.model.length > 150) {
          json(res, 400, { error: '请填写支持音频输入的模型名称' });
          return;
        }
        if (provider === 'openai') {
          try {
            const parsed = new URL(config.baseUrl);
            if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
          } catch {
            json(res, 400, { error: '请填写正确的接口地址' });
            return;
          }
        }
        const sameDestination = previous.provider === provider && (previous.baseUrl || '') === config.baseUrl;
        config.apiKey = String(body.apiKey || '').trim() || (sameDestination ? previous.apiKey || '' : '');
        if (!config.apiKey && provider === 'gemini') {
          json(res, 400, { error: '请填写 API 密钥' });
          return;
        }
      }
      saveSetting('assessment_config', JSON.stringify(config));
      json(res, 200, publicAssessmentConfig());
      return;
    }

    const assessmentMatch = url.pathname.match(/^\/api\/attempts\/([a-f0-9]+)\/assess$/);
    if (assessmentMatch && req.method === 'POST') {
      const attemptId = assessmentMatch[1];
      const attempt = families.ownsAttempt(attemptId) ? db.prepare('SELECT id, word_id, audio_file FROM attempts WHERE id = ?').get(attemptId) : null;
      if (!attempt || !attempt.audio_file) {
        json(res, 404, { error: '没有找到这次录音' });
        return;
      }
      const word = wordById(attempt.word_id);
      if (!word) {
        json(res, 404, { error: '没有找到练习内容' });
        return;
      }
      const expectedAudio = url.searchParams.get('audio');
      if (expectedAudio && expectedAudio.split('?')[0] !== `/media/recordings/${attempt.audio_file}`) {
        json(res, 409, { error: '录音已经更新，请重新评分' });
        return;
      }
      const body = await readBody(req);
      try {
        let wav = body;
        if (!body.length || url.searchParams.get('stored') === '1') {
          wav = fs.readFileSync(path.join(dataDir, 'recordings', attempt.audio_file));
        }
        if (wav.subarray(0, 4).toString('ascii') !== 'RIFF') {
          try { wav = await toWav(wav); }
          catch (error) {
            if (error.code === 'UNSUPPORTED_AUDIO') {
              json(res, 415, { error: error.message });
              return;
            }
            throw error;
          }
        }
        let config = assessmentConfig();
        let consentWarning = '';
        if (['gemini', 'openai'].includes(config.provider)) {
          const f = families.family(families.familyId());
          if (!f?.consent_at || !f.cloud_consent) {
            config = { provider: 'local' };
            consentWarning = '未开启云端评测，已使用本地识别。';
          } else if (!evaluation.reserveCloud(families.familyId())) {
            config = { provider: 'local' };
            consentWarning = '今天的云端评测次数已用完，已使用本地识别。';
          }
        }
        const sound = soundById(word.sound);
        const result = withPronunciationFeedback(await assessRecording(wav, word, sound, library.guides[word.sound], config), word, sound);
        if (consentWarning) result.warning = [consentWarning, result.warning].filter(Boolean).join(' ');
        const current = db.prepare('SELECT audio_file FROM attempts WHERE id = ?').get(attemptId);
        if (!current || current.audio_file !== attempt.audio_file) {
          json(res, 409, { error: '录音已经更新，请重新评分' });
          return;
        }
        db.prepare(`
          INSERT INTO assessments (attempt_id, audio_file, result, created_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(attempt_id) DO UPDATE SET audio_file = excluded.audio_file, result = excluded.result, created_at = excluded.created_at
        `).run(attemptId, attempt.audio_file, JSON.stringify(result), new Date().toISOString());
        db.prepare('DELETE FROM assessment_errors WHERE attempt_id = ?').run(attemptId);
        history.saveAttempt(attemptId);
        const observation = readObservation(attemptId);
        const effective = publicAssessment(applyPracticeDecision(result, word, sound, observation));
        json(res, 200, {
          ...effective,
          observation,
          coach: coachPlan(effective, word, sound, library.discrimination?.[word.sound]?.sounds || [], library.sounds.map((item) => item.id)),
        });
      } catch (error) {
        const current = db.prepare('SELECT audio_file FROM attempts WHERE id = ?').get(attemptId);
        if (!current || current.audio_file !== attempt.audio_file) {
          json(res, 409, { error: '录音已经更新或删除' });
          return;
        }
        db.prepare(`
          INSERT INTO assessment_errors (attempt_id, audio_file, error) VALUES (?, ?, ?)
          ON CONFLICT(attempt_id) DO UPDATE SET audio_file = excluded.audio_file, error = excluded.error
        `).run(attemptId, attempt.audio_file, `暂时无法评分：${error.message}`);
        history.saveAttempt(attemptId);
        json(res, 422, { error: `暂时无法评分：${error.message}` });
      }
      return;
    }

    if (url.pathname === '/api/history' && req.method === 'GET') {
      const rows = db.prepare(`
        SELECT attempts.id, attempts.created_at, attempts.word_id, attempts.mark, attempts.audio_file, sessions.sounds,
          attempt_reviews.observation
        FROM attempts JOIN sessions ON sessions.id = attempts.session_id
        LEFT JOIN attempt_reviews ON attempt_reviews.attempt_id = attempts.id
        WHERE sessions.child_id = ?
        ORDER BY attempts.created_at DESC
        LIMIT 80
      `).all(families.childId());
      json(res, 200, {
        items: rows.map((row) => ({
          ...row,
          word: wordById(row.word_id),
          sound: soundById(wordById(row.word_id)?.sound),
          audioUrl: row.audio_file ? `/media/recordings/${row.audio_file}` : null,
          observation: row.observation || null,
          assessment: savedAssessment(row.id, row.audio_file),
        })),
      });
      return;
    }

    if (url.pathname === '/api/summary' && req.method === 'GET') {
      const rows = db.prepare(`
        SELECT word_id, mark, COUNT(*) AS count
        FROM attempts
        WHERE mark IS NOT NULL AND session_id IN (SELECT id FROM sessions WHERE child_id = ?)
        GROUP BY word_id, mark
      `).all(families.childId());
      const byWord = new Map();
      for (const row of rows) {
        const word = wordById(row.word_id);
        if (!word) continue;
        if (!byWord.has(word.id)) {
          byWord.set(word.id, { word, sound: soundById(word.sound), stable: 0, unstable: 0, skip: 0 });
        }
        byWord.get(word.id)[row.mark] = row.count;
      }
      json(res, 200, { items: [...byWord.values()] });
      return;
    }

    if (url.pathname.startsWith('/media/')) {
      const match = url.pathname.match(/^\/media\/(recordings|demos)\/([^/]+)$/);
      let name = '';
      try { name = match ? decodeURIComponent(match[2]) : ''; } catch { /* invalid encoding */ }
      if (!match || !name || name === '.' || name === '..' || name.includes('/') || name.includes('\\') || name.includes('\0')) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const folder = match[1];
      const c = families.ctx();
      let allowed = false;
      if (folder === 'demos') {
        allowed = demoMediaAllowed(name, c.familyId);
      } else {
        allowed = Boolean(db.prepare(`SELECT 1 FROM attempts a JOIN sessions s ON s.id = a.session_id
          JOIN children ch ON ch.id = s.child_id WHERE a.audio_file = ? AND ch.family_id = ?`).get(name, c.familyId));
        if (!allowed && evaluation) allowed = evaluation.canAccessAudio(name, c.familyId);
      }
      if (!allowed) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      sendFile(req, res, path.join(dataDir, folder, name));
      return;
    }

    let safePath;
    try { safePath = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname); }
    catch { fail(400, '路径无效'); }
    if (safePath.includes('\0')) fail(400, '路径无效');
    const base = path.resolve(publicDir);
    const file = path.resolve(base, '.' + (safePath.startsWith('/') ? safePath : '/' + safePath));
    if (!file.startsWith(base + path.sep)) {
      res.writeHead(400);
      res.end('Bad path');
      return;
    }
    sendFile(req, res, file);
  } catch (error) {
    if (res.headersSent) { res.end(); return; }
    if (error instanceof HttpError || [400, 401, 403, 404, 409, 413, 415, 422, 429, 503].includes(error?.status)) {
      json(res, error.status, { error: error.message });
      return;
    }
    json(res, 500, { error: error?.message ? `服务出错：${error.message}` : '服务出错' });
  }
}

server.listen(port, '0.0.0.0', () => {
  console.log(`practice app listening on ${port}`);
  families.ensureSetupCode();
  evaluation.start();
  if (process.env.PRELOAD_RECOGNITION !== '0') {
    setTimeout(() => {
      const started = Date.now();
      preloadRecognition()
        .then(() => console.log(`recognition ready (${Date.now() - started} ms)`))
        .catch(error => console.error('Recognition preload failed:', error.message));
    }, 300).unref();
  }
});
