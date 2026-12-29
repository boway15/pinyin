import test from 'node:test';
import assert from 'node:assert/strict';
import { cyclePosition, recommendCycleGoals, compatiblePlanTargets } from './training-cycle.mjs';

test('cycle day 1, 14, 28 and 84 follow the observation window', () => {
  assert.equal(cyclePosition('2026-01-01', '2026-01-01').dayIndex, 1);
  assert.equal(cyclePosition('2026-01-01', '2026-01-01').retestDue, false);
  assert.equal(cyclePosition('2026-01-01', '2026-01-14').retestDue, true);
  assert.equal(cyclePosition('2026-01-01', '2026-01-14').round, 1);
  assert.equal(cyclePosition('2026-01-01', '2026-01-15').round, 2);
  assert.equal(cyclePosition('2026-01-01', '2026-01-28').retestDue, true);
  assert.equal(cyclePosition('2026-01-01', '2026-03-25').summaryDue, true);
  assert.equal(cyclePosition('2026-01-01', '2026-03-25').week, 12);
});

test('old initial plan ids remain compatible and recommendations stay parent-confirmed', () => {
  assert.deepEqual(compatiblePlanTargets(['k', 'final:ang', 'tone:4', 'nope', 'l']), ['k', 'final:ang', 'tone:4', 'l']);
  const rec = recommendCycleGoals({
    therapist: ['final:ang'],
    evidence: [
      { id: 'k', status: 'stimulable' },
      { id: 'final:eng', status: 'needs_work' },
      { id: 'b', status: 'stable' },
    ],
    unknown: ['tone:1', 'tone:2'],
  });
  assert.equal(rec.goals[0].id, 'final:ang');
  assert.equal(rec.needMoreScreening, true);
  assert.match(rec.note, /未知/);
});
