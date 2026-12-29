import { hasScore, isClearResult, withPronunciationFeedback } from './assessment.mjs';
import {
  applyPracticeDecision, effectiveStatus, isObservation, publicAssessment,
} from './practice-decision.mjs';

function average(values) {
  const scores = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  return scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
}

function parseJson(value, fallback) {
  try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
}

function usesPracticeDecision(words) {
  return words.some((word) => word.attempts?.some((attempt) => attempt.assessment?.decision?.version === 1 || attempt.observation));
}

function aggregateIssues(words) {
  const groups = new Map();
  for (const word of words) {
    if (word.status === 'skip' || word.mark === 'stable' || word.status === 'matched' || word.status === 'uncertain' || word.status === 'retry' || word.status === 'legacy') continue;
    const seen = new Set();
    for (const issue of word.issues) {
      if (seen.has(issue.key)) continue;
      seen.add(issue.key);
      if (!groups.has(issue.key)) {
        groups.set(issue.key, { key: issue.key, type: issue.type, count: 0, words: [], sounds: [] });
      }
      const group = groups.get(issue.key);
      group.count += 1;
      group.words.push(word.text);
      if (word.sound && !group.sounds.includes(word.sound)) group.sounds.push(word.sound);
    }
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}

function summarize(words) {
  const practiced = words.filter((w) => w.status !== 'skip');
  const modern = usesPracticeDecision(words);
  const score = modern ? null : average(practiced.map((w) => w.score));
  const firstScore = modern ? null : average(practiced.map((w) => w.firstScore));
  const paired = practiced.filter((w) => w.retried && w.firstScore !== null && w.score !== null);
  const stats = {
    practiced: practiced.length,
    skipped: words.length - practiced.length,
    attempts: words.reduce((sum, w) => sum + w.attempts.length, 0),
    recordings: words.reduce((sum, w) => sum + w.attempts.filter((a) => a.audioUrl).length, 0),
    scored: practiced.filter((w) => w.score !== null).length,
    parentScored: practiced.filter((w) => w.parentScore !== null).length,
    parentScore: average(practiced.map((w) => w.parentScore)),
    good: practiced.filter((w) => w.status === 'good').length,
    review: practiced.filter((w) => w.status === 'review').length,
    pending: practiced.filter((w) => w.status === 'pending').length,
    matched: practiced.filter((w) => w.status === 'matched').length,
    uncertain: practiced.filter((w) => w.status === 'uncertain').length,
    retry: practiced.filter((w) => w.status === 'retry').length,
    reference: practiced.filter((w) => w.status === 'matched' || w.status === 'good').length,
    improved: practiced.filter((w) => w.improved).length,
    score,
    firstScore,
    retryChange: !modern && paired.length
      ? Math.round(paired.reduce((sum, w) => sum + w.score - w.firstScore, 0) / paired.length)
      : null,
  };
  const evaluated = stats.good + stats.review;
  stats.clearRate = modern ? null : (evaluated ? Math.round(stats.good / evaluated * 100) : null);
  let label = '暂无评分';
  let kind = 'neutral';
  if (modern) {
    if (!stats.practiced) label = '暂无练习';
    else if ((stats.uncertain || stats.retry || stats.pending) && !stats.reference) {
      label = '本组已练习，暂不判断发音';
      kind = 'neutral';
    } else if (stats.uncertain || stats.retry || stats.pending || stats.matched) {
      label = '本组已练习';
      kind = 'neutral';
    } else {
      label = '本组已练习';
    }
  } else if (score !== null) {
    if (score >= 90) { label = '发音清楚'; kind = 'good'; }
    else if (score >= 80) { label = '表现良好'; kind = 'good'; }
    else if (score >= 70) { label = '比较接近，需要巩固'; kind = 'close'; }
    else { label = '需要继续练习'; kind = 'review'; }
    if (kind === 'good' && stats.review > stats.good) {
      label = '部分发音需要巩固';
      kind = 'close';
    }
  } else if (evaluated) {
    if (!stats.review) { label = '读得清楚'; kind = 'good'; }
    else if (stats.good >= stats.review) { label = '部分发音需要巩固'; kind = 'close'; }
    else { label = '需要继续练习'; kind = 'review'; }
  }
  const parts = [];
  if (stats.practiced) {
    if (modern) {
      parts.push(`本组已练习 ${stats.practiced} 个词，共 ${stats.attempts} 次尝试。`);
      if (stats.reference) parts.push(`其中 ${stats.reference} 个词可以参考。`);
      if (stats.uncertain) parts.push(`${stats.uncertain} 个词暂不判断。`);
      if (stats.retry) parts.push(`${stats.retry} 个词建议重录。`);
      if (stats.pending) parts.push(`${stats.pending} 个词尚未评分。`);
      if (stats.uncertain && !stats.reference && !stats.review) parts.push('本组已练习，暂不判断发音。');
    } else {
      parts.push(`练习了 ${stats.practiced} 个词，其中 ${stats.good} 个读得清楚，${stats.review} 个需要再练。`);
      if (stats.improved) parts.push(`${stats.improved} 个词在重练后读清楚了。`);
      if (stats.pending) parts.push(`${stats.pending} 个词尚未评分。`);
    }
  } else {
    parts.push('这次没有实际练习的词语。');
  }
  stats.effect = { label, kind, text: parts.join('') };
  return stats;
}

export function createHistory({ db, wordById, soundById, guides, currentChild = () => null }) {
  const sessionColumns = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
  if (!sessionColumns.includes('end_status')) db.exec('ALTER TABLE sessions ADD COLUMN end_status TEXT');
  if (!sessionColumns.includes('level')) db.exec('ALTER TABLE sessions ADD COLUMN level TEXT');
  db.exec(`
    CREATE INDEX IF NOT EXISTS attempts_session_id ON attempts(session_id);
    CREATE TABLE IF NOT EXISTS session_reports (
      session_id TEXT PRIMARY KEY,
      report TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS session_notes (
      session_id TEXT PRIMARY KEY,
      note TEXT NOT NULL,
      effect TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS attempt_reviews (
      attempt_id TEXT PRIMARY KEY,
      parent_score INTEGER,
      note TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  const reviewColumns = db.prepare('PRAGMA table_info(attempt_reviews)').all().map((c) => c.name);
  if (!reviewColumns.includes('observation')) db.exec('ALTER TABLE attempt_reviews ADD COLUMN observation TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS assessment_errors (
      attempt_id TEXT PRIMARY KEY,
      audio_file TEXT NOT NULL,
      error TEXT NOT NULL
    );
  `);

  // Backfill descriptions for assessments saved before pronunciation history existed.
  const legacy = db.prepare('SELECT attempt_id, result FROM assessments').all();
  const updateAssessment = db.prepare('UPDATE assessments SET result = ? WHERE attempt_id = ?');
  db.exec('BEGIN');
  try {
    for (const row of legacy) {
      const result = parseJson(row.result, null);
      if (result && (!Array.isArray(result.issues) || !result.effect || result.feedbackVersion !== 2)) {
        updateAssessment.run(JSON.stringify(withPronunciationFeedback(result)), row.attempt_id);
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  function presentAssessment(stored, word, observation) {
    if (!stored) return null;
    const described = Array.isArray(stored.issues) && stored.effect && stored.feedbackVersion === 2
      ? stored : withPronunciationFeedback(stored, word, word ? soundById(word.sound) : null);
    if (described?.decision?.version === 1 && word) {
      return publicAssessment(applyPracticeDecision(described, word, soundById(word.sound), observation));
    }
    return publicAssessment(described);
  }

  function describeAttempt(row) {
    const word = wordById(row.word_id);
    const stored = row.assessment_result && row.assessment_audio === row.audio_file
      ? parseJson(row.assessment_result, null) : null;
    const observation = row.observation || null;
    const assessment = presentAssessment(stored, word, observation);
    const score = hasScore(assessment) ? assessment.score : null;
    const parentScore = typeof row.parent_score === 'number' ? row.parent_score : null;
    const status = effectiveStatus({ mark: row.mark, parentScore, assessment, observation });
    const decided = assessment?.decision?.version === 1;

    const issues = decided || status === 'uncertain' || status === 'retry' || status === 'matched' || status === 'legacy'
      ? [] : [...(assessment?.issues || [])];
    if (row.mark === 'unstable' || (row.mark !== 'stable' && row.mark !== 'skip' && parentScore !== null && parentScore < 80)) {
      issues.push({ key: '家长记录需要再练', text: '家长记录：这个词还需要再练。', type: 'parent', target: false });
    }
    let effect = assessment?.effect || '未评分';
    if (row.mark === 'skip') effect = '已跳过';
    else if (row.mark === 'stable') effect = '读得清楚';
    else if (row.mark === 'unstable') effect = '需要继续练习';
    else if (parentScore !== null) effect = parentScore >= 80 ? '家长评分：读得清楚' : '家长评分：需要继续练习';
    else if (observation === 'understood') effect = '家长：我能听懂';
    else if (observation === 'unclear') effect = '家长：我听不太清楚';
    else if (status === 'uncertain') effect = '暂不判断';
    else if (status === 'retry') effect = '建议重录';
    else if (status === 'matched') effect = '这次听到了';
    else if (status === 'legacy') effect = '旧版参考分';
    return {
      id: row.id,
      createdAt: row.created_at,
      mark: row.mark || null,
      observation,
      audioUrl: row.audio_file ? `/media/recordings/${row.audio_file}` : null,
      score: decided ? null : score,
      legacyScore: decided ? null : score,
      parentScore,
      parentNote: row.parent_note || '',
      status,
      effect,
      issues,
      assessment: assessment ? {
        score,
        noSpeech: Boolean(assessment.noSpeech),
        recognized: assessment.recognized || '',
        feedback: assessment.feedback || '',
        provider: assessment.provider || '',
        warning: assessment.warning || '',
        details: assessment.details || [],
        ...(assessment.decision ? { decision: assessment.decision } : {}),
        ...(assessment.tone ? { tone: assessment.tone } : {}),
        ...(assessment.extraSpeech ? { extraSpeech: true, unrelatedCount: assessment.unrelatedCount } : {}),
      } : null,
      error: row.assessment_error && row.error_audio === row.audio_file && !assessment ? row.assessment_error : '',
    };
  }

  function load(sessionId = null) {
    const cid = sessionId ? null : currentChild();
    const sessionRows = sessionId
      ? db.prepare('SELECT * FROM sessions WHERE id = ?').all(sessionId)
      : cid ? db.prepare(`
          SELECT * FROM sessions
          WHERE child_id = ? AND EXISTS (SELECT 1 FROM attempts WHERE attempts.session_id = sessions.id)
          ORDER BY created_at ASC, rowid ASC
        `).all(cid)
      : db.prepare(`
          SELECT * FROM sessions
          WHERE EXISTS (SELECT 1 FROM attempts WHERE attempts.session_id = sessions.id)
          ORDER BY created_at ASC, rowid ASC
        `).all();
    const query = `
      SELECT a.*, s.result AS assessment_result, s.audio_file AS assessment_audio,
        r.parent_score, r.note AS parent_note, r.observation,
        e.error AS assessment_error, e.audio_file AS error_audio
      FROM attempts a
      LEFT JOIN assessments s ON s.attempt_id = a.id
      LEFT JOIN attempt_reviews r ON r.attempt_id = a.id
      LEFT JOIN assessment_errors e ON e.attempt_id = a.id
      ${sessionId ? 'WHERE a.session_id = ?' : cid ? 'WHERE a.session_id IN (SELECT id FROM sessions WHERE child_id = ?)' : ''}
      ORDER BY a.created_at ASC, a.rowid ASC
    `;
    const rows = sessionId ? db.prepare(query).all(sessionId) : cid ? db.prepare(query).all(cid) : db.prepare(query).all();
    const bySession = new Map();
    for (const row of rows) {
      if (!bySession.has(row.session_id)) bySession.set(row.session_id, []);
      bySession.get(row.session_id).push(row);
    }
    const notes = new Map((sessionId
      ? db.prepare('SELECT * FROM session_notes WHERE session_id = ?').all(sessionId)
      : db.prepare('SELECT * FROM session_notes').all()).map((n) => [n.session_id, n]));

    const reports = [];
    for (const session of sessionRows) {
      const attempts = bySession.get(session.id) || [];
      if (!attempts.length) continue;
      const groups = new Map();
      for (const row of attempts) {
        if (!groups.has(row.word_id)) groups.set(row.word_id, []);
        groups.get(row.word_id).push(describeAttempt(row));
      }
      const words = [...groups.entries()].map(([id, list]) => {
        const word = wordById(id);
        const latest = list[list.length - 1];
        const scored = list.filter((a) => a.score !== null);
        const firstScore = scored.length ? scored[0].score : null;
        const earlierDifficult = list.slice(0, -1).some((a) => a.status === 'review');
        return {
          id,
          text: word ? (word.level === 'syllable' ? word.speak : word.text) : id,
          pinyin: word?.pinyin || '',
          sound: word?.sound || '',
          level: word?.level || 'word',
          score: latest.status === 'skip' ? null : latest.score,
          firstScore,
          parentScore: latest.status === 'skip' ? null : latest.parentScore,
          mark: latest.mark,
          observation: latest.observation,
          status: latest.status,
          effect: latest.effect,
          issues: latest.issues,
          retried: list.length > 1,
          improved: latest.status === 'good' && earlierDifficult,
          attempts: list,
        };
      });
      const note = notes.get(session.id);
      const planned = parseJson(session.word_ids, []);
      reports.push({
        id: session.id,
        createdAt: session.created_at,
        finishedAt: session.finished_at,
        lastActivityAt: attempts[attempts.length - 1].created_at,
        endStatus: session.end_status || (session.finished_at ? 'completed' : 'saved'),
        level: session.level || (words.every((w) => w.level === 'syllable') ? 'syllable' : 'word'),
        selectedSounds: parseJson(session.sounds, []),
        planned: planned.length,
        words,
        parentNote: note?.note || '',
        parentEffect: note?.effect || '',
      });
    }
    return reports;
  }

  function view(report, sound = '') {
    const words = sound ? report.words.filter((w) => w.sound === sound) : report.words;
    const sounds = [...new Set(words.filter((w) => w.status !== 'skip').map((w) => w.sound).filter(Boolean))];
    const { words: ignored, ...meta } = report;
    return {
      ...meta,
      sounds: sounds.length ? sounds : (sound ? [sound] : report.selectedSounds),
      ...summarize(words),
      issues: aggregateIssues(words),
    };
  }

  function persist(reports) {
    const existing = new Map();
    if (reports.length === 1) {
      const row = db.prepare('SELECT session_id, report FROM session_reports WHERE session_id = ?').get(reports[0].id);
      if (row) existing.set(row.session_id, row.report);
    } else if (reports.length) {
      for (const row of db.prepare('SELECT session_id, report FROM session_reports').all()) {
        existing.set(row.session_id, row.report);
      }
    }
    const changes = [];
    for (const report of reports) {
      const text = JSON.stringify({ ...view(report), words: report.words });
      if (existing.get(report.id) !== text) changes.push([report.id, text]);
    }
    if (!changes.length) return;
    const save = db.prepare(`
      INSERT INTO session_reports (session_id, report, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET report = excluded.report, updated_at = excluded.updated_at
    `);
    db.exec('BEGIN');
    try {
      const now = new Date().toISOString();
      for (const [id, text] of changes) save.run(id, text, now);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function progress(library) {
    const rows = db.prepare(`
      SELECT a.*, s.result AS assessment_result, s.audio_file AS assessment_audio,
        r.parent_score, r.note AS parent_note, r.observation,
        e.error AS assessment_error, e.audio_file AS error_audio
      FROM attempts a
      LEFT JOIN assessments s ON s.attempt_id = a.id
      LEFT JOIN attempt_reviews r ON r.attempt_id = a.id
      LEFT JOIN assessment_errors e ON e.attempt_id = a.id
      ${currentChild() ? 'WHERE a.session_id IN (SELECT id FROM sessions WHERE child_id = ?)' : ''}
      ORDER BY a.created_at ASC, a.rowid ASC
    `).all(...(currentChild() ? [currentChild()] : []));
    const latest = new Map();
    for (const row of rows) {
      if (!wordById(row.word_id)) continue;
      const { status, assessment } = describeAttempt(row);
      if (status === 'uncertain' || status === 'retry' || status === 'pending' || status === 'skip' || status === 'matched') continue;
      if (status === 'legacy') {
        if (isClearResult(assessment)) {
          latest.delete(row.word_id);
          latest.set(row.word_id, 'good');
        }
        continue;
      }
      if (status !== 'good' && status !== 'review') continue;
      latest.delete(row.word_id);
      latest.set(row.word_id, status);
    }
    const sounds = Object.fromEntries(library.sounds.map((sound) => [sound.id, { mastered: 0, total: 0 }]));
    const curatedSounds = new Set((library.hospital || []).map((sheet) => sheet.sound));
    const curatedIds = new Set((library.hospitalItems || []).map((word) => word.id));
    const counted = [
      ...library.words.filter((word) => !curatedSounds.has(word.sound)),
      ...(library.hospitalItems || []),
    ];
    for (const word of counted) {
      const sound = sounds[word.sound];
      if (!sound) continue;
      sound.total++;
      if (latest.get(word.id) === 'good') sound.mastered++;
    }
    const review = [...latest].reverse().filter(([id, status]) => {
      if (status !== 'review') return false;
      const word = wordById(id);
      if (!word || word.level === 'guide') return false;
      if (curatedSounds.has(word.sound) && !curatedIds.has(id)) return false;
      return true;
    }).map(([id]) => id);
    return { items: Object.fromEntries(latest), sounds, review };
  }

  function saveSession(id) {
    if (!id) return;
    persist(load(id));
  }

  function saveAttempt(id) {
    const row = db.prepare('SELECT session_id FROM attempts WHERE id = ?').get(id);
    if (row) saveSession(row.session_id);
  }

  function addComparisons(reports) {
    // Compare only sessions that practiced the same sounds.
    const previous = new Map();
    return reports.map((report) => {
      const key = [...report.sounds].sort().join(',');
      const prev = previous.get(key);
      const comparison = prev && report.score !== null ? {
        sessionId: prev.id,
        createdAt: prev.createdAt,
        score: prev.score,
        change: report.score - prev.score,
      } : null;
      if (report.score !== null) previous.set(key, report);
      return { ...report, comparison };
    });
  }

  function filtered(params) {
    const sound = params.get('sound') || '';
    const from = params.get('from') || '';
    const to = params.get('to') || '';
    const all = load();
    const relevant = sound ? all.filter((r) => r.words.some((w) => w.sound === sound)) : all;
    const views = addComparisons(relevant.map((r) => view(r, sound)));
    const viewById = new Map(views.map((v) => [v.id, v]));
    const selected = relevant.filter((r) => {
      const time = Date.parse(r.createdAt);
      if (from && Number.isFinite(Date.parse(from)) && time < Date.parse(from)) return false;
      if (to && Number.isFinite(Date.parse(to)) && time >= Date.parse(to)) return false;
      return true;
    });
    return { sound, selected, viewById };
  }

  function list(params) {
    const { sound, selected, viewById } = filtered(params);
    const sessions = selected.map((r) => viewById.get(r.id));
    const scored = sessions.filter((s) => s.score !== null);
    const allWords = selected.flatMap((r) => sound ? r.words.filter((w) => w.sound === sound) : r.words);
    const practiced = allWords.filter((w) => w.status !== 'skip');

    const soundIds = [...new Set(practiced.map((w) => w.sound).filter(Boolean))];
    const bySound = soundIds.map((id) => {
      const entries = [];
      for (const report of selected) {
        const words = report.words.filter((w) => w.sound === id && w.status !== 'skip');
        if (words.length) entries.push({ report, words, stats: summarize(words) });
      }
      const soundScores = entries.filter((e) => e.stats.score !== null);
      const words = entries.flatMap((e) => e.words);
      const first = soundScores[0];
      const last = soundScores[soundScores.length - 1];
      const latest = entries[entries.length - 1];
      return {
        sound: id,
        sessions: entries.length,
        practiced: words.length,
        score: average(words.map((w) => w.score)),
        firstScore: first ? first.stats.score : null,
        latestScore: last ? last.stats.score : null,
        change: soundScores.length > 1 ? last.stats.score - first.stats.score : null,
        issues: latest ? aggregateIssues(latest.words).slice(0, 3) : [],
      };
    });

    const pageSize = 10;
    const pages = Math.max(1, Math.ceil(sessions.length / pageSize));
    const requested = Number.parseInt(params.get('page') || '1', 10);
    const page = Math.max(1, Math.min(pages, Number.isFinite(requested) ? requested : 1));
    const descending = [...sessions].reverse();
    const first = scored[0];
    const last = scored[scored.length - 1];
    return {
      items: descending.slice((page - 1) * pageSize, page * pageSize),
      total: sessions.length,
      page,
      pages,
      overview: {
        sessions: sessions.length,
        practiced: practiced.length,
        score: average(practiced.map((w) => w.score)),
        firstScore: first ? first.score : null,
        latestScore: last ? last.score : null,
        change: scored.length > 1 ? last.score - first.score : null,
      },
      trend: scored.slice(-20).map((s) => ({
        id: s.id, createdAt: s.createdAt, score: s.score, firstScore: s.firstScore, sounds: s.sounds,
      })),
      bySound,
      issues: aggregateIssues(allWords).slice(0, 8).map((issue) => ({
        ...issue,
        words: [...new Set(issue.words)].slice(0, 8),
        tips: issue.sounds.map((id) => ({
          sound: id,
          label: soundById(id)?.label || id,
          tip: guides[id]?.tip || '',
        })).filter((t) => t.tip).slice(0, 3),
      })),
      availableSounds: [...new Set(loadSounds())],
    };
  }

  function loadSounds() {
    return (currentChild() ? db.prepare('SELECT DISTINCT word_id FROM attempts WHERE session_id IN (SELECT id FROM sessions WHERE child_id = ?)').all(currentChild()) : db.prepare('SELECT DISTINCT word_id FROM attempts').all())
      .map((row) => wordById(row.word_id)?.sound).filter(Boolean);
  }

  function detail(id, sound = '') {
    const all = load();
    const relevant = sound ? all.filter((r) => r.words.some((w) => w.sound === sound)) : all;
    const report = relevant.find((r) => r.id === id);
    if (!report) return null;
    const summary = addComparisons(relevant.map((r) => view(r, sound))).find((r) => r.id === id);
    const words = sound ? report.words.filter((w) => w.sound === sound) : report.words;
    return {
      ...summary,
      filterSound: sound,
      words,
      bySound: [...new Set(words.map((w) => w.sound))].map((sid) => ({
        sound: sid,
        ...summarize(words.filter((w) => w.sound === sid)),
        tip: guides[sid]?.tip || '',
      })),
    };
  }

  function exportCsv(params) {
    const { sound, selected, viewById } = filtered(params);
    const cell = (value) => {
      let text = value === null || value === undefined ? '' : String(value);
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows = [[
      '练习编号', '练习开始时间', '词语', '拼音', '练习音', '第几次', '记录时间',
      '自动评分', '练习效果', '识别内容', '发音问题', '家长标记', '家长观察', '家长评分', '家长词语备注', '本次练习家长备注',
    ]];
    const marks = { stable: '读得清楚', unstable: '需要再练', skip: '跳过' };
    for (const report of selected) {
      for (const word of report.words) {
        if (sound && word.sound !== sound) continue;
        word.attempts.forEach((a, i) => {
          rows.push([
            report.id, report.createdAt, word.text, word.pinyin, soundById(word.sound)?.label || word.sound,
            i + 1, a.createdAt, a.score, a.effect, a.assessment?.recognized || '',
            a.issues.map((issue) => issue.text).join('；'), marks[a.mark] || '', a.observation || '', a.parentScore,
            a.parentNote, viewById.get(report.id)?.parentNote || '',
          ]);
        });
      }
    }
    return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n');
  }

  persist(load());

  async function handle(req, res, url, { json, readBody }) {
    const pathname = url.pathname;
    const cid = currentChild();
    if (cid) {
      const sm = pathname.match(/^\/api\/(?:practice-history|sessions)\/([a-f0-9]+)(?:\/(?:status|notes))?$/);
      if (sm && !db.prepare('SELECT id FROM sessions WHERE id = ? AND child_id = ?').get(sm[1], cid)) {
        json(res, 404, { error: '没有找到这次练习记录' });
        return true;
      }
      const am = pathname.match(/^\/api\/attempts\/([a-f0-9]+)\/(?:review|observation)$/);
      if (am && !db.prepare('SELECT a.id FROM attempts a JOIN sessions s ON s.id = a.session_id WHERE a.id = ? AND s.child_id = ?').get(am[1], cid)) {
        json(res, 404, { error: '没有找到这次练习记录' });
        return true;
      }
    }
    if (pathname === '/api/practice-history' && req.method === 'GET') {
      json(res, 200, list(url.searchParams));
      return true;
    }
    if (pathname === '/api/practice-history/export' && req.method === 'GET') {
      const csv = exportCsv(url.searchParams);
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="practice-history.csv"',
        'Cache-Control': 'no-store',
      });
      res.end(csv);
      return true;
    }
    const historyMatch = pathname.match(/^\/api\/practice-history\/([a-f0-9]+)$/);
    if (historyMatch && req.method === 'GET') {
      const report = detail(historyMatch[1], url.searchParams.get('sound') || '');
      json(res, report ? 200 : 404, report || { error: '没有找到这次练习记录' });
      return true;
    }

    const statusMatch = pathname.match(/^\/api\/sessions\/([a-f0-9]+)\/status$/);
    if (statusMatch && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      if (!['completed', 'early', 'active'].includes(body.status)) {
        json(res, 400, { error: '练习状态无效' });
        return true;
      }
      const id = statusMatch[1];
      if (!db.prepare('SELECT id FROM sessions WHERE id = ?').get(id)) {
        json(res, 404, { error: '练习不存在' });
        return true;
      }
      db.prepare('UPDATE sessions SET finished_at = ?, end_status = ? WHERE id = ?').run(
        body.status === 'active' ? null : new Date().toISOString(),
        body.status === 'active' ? null : body.status,
        id,
      );
      saveSession(id);
      json(res, 200, { ok: true });
      return true;
    }

    const noteMatch = pathname.match(/^\/api\/practice-history\/([a-f0-9]+)\/notes$/);
    if (noteMatch && req.method === 'POST') {
      const id = noteMatch[1];
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      if (!db.prepare('SELECT id FROM sessions WHERE id = ?').get(id)) {
        json(res, 404, { error: '练习不存在' });
        return true;
      }
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      const effect = body.effect || '';
      if (note.length > 1000 || !['', 'improved', 'same', 'needs_practice'].includes(effect)) {
        json(res, 400, { error: '备注最多 1000 字，请检查填写内容' });
        return true;
      }
      db.prepare(`
        INSERT INTO session_notes (session_id, note, effect, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET note = excluded.note, effect = excluded.effect, updated_at = excluded.updated_at
      `).run(id, note, effect, new Date().toISOString());
      saveSession(id);
      json(res, 200, { ok: true });
      return true;
    }

    const reviewMatch = pathname.match(/^\/api\/attempts\/([a-f0-9]+)\/review$/);
    if (reviewMatch && req.method === 'POST') {
      const id = reviewMatch[1];
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      if (!db.prepare('SELECT id FROM attempts WHERE id = ?').get(id)) {
        json(res, 404, { error: '没有找到这次练习记录' });
        return true;
      }
      const mark = body.mark || null;
      const parentScore = body.parentScore === '' || body.parentScore === null || body.parentScore === undefined
        ? null : body.parentScore;
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      if (![null, 'stable', 'unstable', 'skip'].includes(mark)
        || (parentScore !== null && (typeof parentScore !== 'number' || !Number.isInteger(parentScore) || parentScore < 0 || parentScore > 100))
        || note.length > 500) {
        json(res, 400, { error: '请填写 0 到 100 的整数分数，备注最多 500 字' });
        return true;
      }
      db.exec('BEGIN');
      try {
        db.prepare('UPDATE attempts SET mark = ? WHERE id = ?').run(mark, id);
        db.prepare(`
          INSERT INTO attempt_reviews (attempt_id, parent_score, note, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(attempt_id) DO UPDATE SET parent_score = excluded.parent_score, note = excluded.note, updated_at = excluded.updated_at
        `).run(id, parentScore, note, new Date().toISOString());
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      saveSession(db.prepare('SELECT session_id FROM attempts WHERE id = ?').get(id).session_id);
      json(res, 200, { ok: true });
      return true;
    }

    const observationMatch = pathname.match(/^\/api\/attempts\/([a-f0-9]+)\/observation$/);
    if (observationMatch && req.method === 'POST') {
      const id = observationMatch[1];
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      const attempt = db.prepare('SELECT id, word_id, audio_file FROM attempts WHERE id = ?').get(id);
      if (!attempt) {
        json(res, 404, { error: '没有找到这次练习记录' });
        return true;
      }
      const observation = body.observation === undefined ? undefined : body.observation;
      if (!Object.prototype.hasOwnProperty.call(body, 'observation') || !isObservation(observation)) {
        json(res, 400, { error: '观察内容无效' });
        return true;
      }
      db.prepare(`
        INSERT INTO attempt_reviews (attempt_id, parent_score, note, observation, updated_at) VALUES (?, NULL, '', ?, ?)
        ON CONFLICT(attempt_id) DO UPDATE SET observation = excluded.observation, updated_at = excluded.updated_at
      `).run(id, observation, new Date().toISOString());
      const stored = db.prepare('SELECT result, audio_file FROM assessments WHERE attempt_id = ?').get(id);
      const word = wordById(attempt.word_id);
      const assessment = stored && stored.audio_file === attempt.audio_file
        ? presentAssessment(parseJson(stored.result, null), word, observation)
        : null;
      saveSession(db.prepare('SELECT session_id FROM attempts WHERE id = ?').get(id).session_id);
      json(res, 200, { observation, decision: assessment?.decision || null });
      return true;
    }
    return false;
  }

  return { handle, saveSession, saveAttempt, progress };
}
