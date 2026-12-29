import { parseTarget, targetLabel } from './training-progress.mjs';

const DAY = 86400000;

export function clockNow(now = process.env.APP_NOW) {
  const parsed = now ? Date.parse(now) : NaN;
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function dayDiff(fromDay, toDay) {
  if (!fromDay || !toDay) return 0;
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / DAY);
}

export function cyclePosition(startedOn, today) {
  const dayIndex = Math.max(0, dayDiff(startedOn, today)) + 1;
  const week = Math.min(12, Math.ceil(dayIndex / 7));
  const round = Math.min(5, Math.floor((dayIndex - 1) / 14));
  return {
    dayIndex,
    week,
    round: round + 1,
    daysIntoRound: ((dayIndex - 1) % 14) + 1,
    retestDue: dayIndex >= (round * 14) + 14,
    summaryDue: dayIndex >= 84,
  };
}

export function recommendCycleGoals({ therapist = [], evidence = [], unknown = [] } = {}) {
  const scored = evidence.map((item) => ({
    ...item,
    target: parseTarget(item.id || item.target),
  })).filter((item) => item.target);
  const weak = scored.filter((item) => ['needs_work', 'stimulable'].includes(item.status));
  const stimulable = weak.filter((item) => item.status === 'stimulable');
  const stable = scored.filter((item) => item.status === 'stable');
  const therapistTargets = therapist.map(parseTarget).filter(Boolean);
  const primary = therapistTargets[0] || stimulable[0]?.target || weak[0]?.target || null;
  const lift = therapistTargets[1]
    || stimulable.find((item) => item.target.id !== primary?.id)?.target
    || weak.find((item) => item.target.id !== primary?.id)?.target
    || null;
  const maintain = stable.filter((item) => item.target.id !== primary?.id && item.target.id !== lift?.id)
    .slice(0, 2)
    .map((item) => item.target);
  const goals = [];
  if (primary) goals.push({ id: primary.id, role: 'primary', label: targetLabel(primary), reason: therapistTargets[0] ? '治疗师或家长指定的目标' : '反复出现、并且比较容易诱发' });
  if (lift) goals.push({ id: lift.id, role: 'lift', label: targetLabel(lift), reason: '作为提升目标，和主目标分开观察' });
  for (const item of maintain) goals.push({ id: item.id, role: 'maintain', label: targetLabel(item), reason: '已经比较稳定，作为巩固目标' });
  return {
    goals: goals.slice(0, 4),
    needMoreScreening: !primary || unknown.length > 0,
    unknown,
    note: unknown.length ? '还有未测项目，先保留为未知，不据此判断孩子不会。' : '目标需由家长确认后才会开始。',
  };
}

export function compatiblePlanTargets(targets = []) {
  return [...new Set(targets.map((item) => parseTarget(item)?.id).filter(Boolean))].slice(0, 4);
}
