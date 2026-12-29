import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const context = { console };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'public/practice-view.js'), 'utf8'), context);

const {
  practiceCanAutoAdvance, practiceChildMessage, practiceParentMessage, practiceSummaryCandidates,
} = context;

test('a high score with extra content does not auto-advance or claim a wrong sound', () => {
  const result = {
    score: 96,
    recognized: '故事书啊',
    feedback: '再试一次吧。',
    decision: { version: 1, state: 'uncertain', action: 'continue', message: '谢谢你说给我听。', parentMessage: '这次没把握判断「故」的 g。' },
  };
  assert.equal(practiceCanAutoAdvance(result), false);
  assert.equal(practiceChildMessage(result), '谢谢你说给我听。');
  assert.doesNotMatch(practiceChildMessage(result) + practiceParentMessage(result, { mark: '故', sound: 'g' }, { label: 'g' }), /读错|发成/);
});

test('a low mismatched transcript stays encouraging and undecided', () => {
  const result = {
    score: 14,
    recognized: '皮皮不',
    decision: { version: 1, state: 'uncertain', action: 'continue', message: '谢谢你说给我听。', parentMessage: '这次没把握判断「果」的 g。' },
  };
  assert.equal(practiceCanAutoAdvance(result), false);
  assert.match(practiceParentMessage(result, { mark: '果', sound: 'g' }, { label: 'g' }), /没把握判断/);
  assert.doesNotMatch(practiceChildMessage(result), /发成了|读错/);
});

test('a result without a decision version only allows replay and manual continue', () => {
  const result = { score: 100, recognized: '苹果' };
  assert.equal(practiceCanAutoAdvance(result), false);
  assert.match(practiceChildMessage(result), /再听示范|下一个/);
});

test('only matched continue can auto-advance', () => {
  assert.equal(practiceCanAutoAdvance({ decision: { version: 1, state: 'matched', action: 'continue' } }), true);
  assert.equal(practiceCanAutoAdvance({ decision: { version: 1, state: 'matched', action: 'listen_tone' } }), false);
});

test('iPad practice scoring stacks in one column and portrait controls stay above the next buttons', () => {
  const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
  assert.match(css, /\.drill \.assessment \{[^}]*display: flex;[^}]*flex-direction: column;/);
  assert.doesNotMatch(css, /\.drill \.assessment \{[^}]*grid-template-columns: auto minmax\(0, 1fr\)/);
  assert.match(css, /@media \(min-width: 700px\) and \(max-width: 1024px\) \{[\s\S]*?\.drill-layout \{ display: flex; flex-direction: column;/);
  assert.match(css, /\.drill-footer \{[^}]*flex: none;/);
});

test('end-of-group replay recommends at most three unique words', () => {
  const words = [
    { id: 'a', text: '苹果' }, { id: 'b', text: '饼干' }, { id: 'c', text: '故事书' }, { id: 'd', text: '老公公' },
  ];
  const attempts = {
    0: { audioUrl: '/a', assessment: { decision: { version: 1, state: 'uncertain' } } },
    1: { audioUrl: '/b', assessment: { decision: { version: 1, state: 'retry_audio' } } },
    2: { audioUrl: '/c', assessment: { decision: { version: 1, state: 'uncertain' } } },
    3: { audioUrl: '/d', assessment: { decision: { version: 1, state: 'matched' } } },
  };
  const picks = practiceSummaryCandidates(words, attempts, { 0: 'understood' });
  assert.equal(picks.length, 3);
  assert.equal(new Set(picks.map((item) => item.word.id)).size, 3);
});
