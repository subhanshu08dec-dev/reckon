import { addDays, type DayKey } from './dates.ts';
import type { Answered, Op, OpConfig } from './types.ts';

export interface DayRecord { asked: number; correct: number; ms: number; rounds: number; /** The daily goal was reached. */ done: boolean; /** The goal on that day. Missing in days saved before version 1.9. */ goal?: number }
export interface Totals { asked: number; correct: number; ms: number }
export interface SessionRecord {
  at: number; op: Op | 'mix'; config: OpConfig | null;
  asked: number; correct: number; ms: number; run: number; finished: boolean;
}
export interface Best { run: number; round: SessionRecord | null; fastest: SessionRecord | null }
export interface Progress {
  days: Record<DayKey, DayRecord>;
  ops: Record<Op, Totals>;
  sessions: SessionRecord[];
  best: Best;
}

export const MIN_ANSWERS = 10;
export const MIN_ACCURACY = 0.5;
const KEEP_SESSIONS = 300;

const noTotals = (): Totals => ({ asked: 0, correct: 0, ms: 0 });
export const emptyProgress = (): Progress => ({
  days: {}, ops: { add: noTotals(), sub: noTotals(), mul: noTotals(), div: noTotals() },
  sessions: [], best: { run: 0, round: null, fastest: null },
});
export const emptyDay = (): DayRecord => ({ asked: 0, correct: 0, ms: 0, rounds: 0, done: false });

/** A round can be a best round when it was finished, long enough, and not random tapping. */
export function isMeaningful(s: Pick<SessionRecord, 'asked' | 'correct' | 'finished'>): boolean {
  return s.finished && s.asked >= MIN_ANSWERS && s.correct / s.asked >= MIN_ACCURACY;
}

type Days = Record<DayKey, { done: boolean }>;
/** Days in a row up to today. Until today is done it still shows yesterday's count. */
export function currentStreak(days: Days, today: DayKey): number {
  let day = days[today]?.done ? today : addDays(today, -1), n = 0;
  for (; days[day]?.done; day = addDays(day, -1)) n++;
  return n;
}
export function longestStreak(days: Days): number {
  let best = 0, run = 0, prev = '';
  for (const key of Object.keys(days).filter((k) => days[k].done).sort()) {
    run = prev && addDays(prev, 1) === key ? run + 1 : 1;
    best = Math.max(best, run);
    prev = key;
  }
  return best;
}

/** Today is judged by the goal as it is now. Earlier days keep the goal they had. */
export const newGoal = (days: Progress['days'], today: DayKey, goal: number): Progress['days'] => (days[today] ? { ...days, [today]: { ...days[today], goal, done: days[today].asked >= goal } } : days);
/** Before version 1.9 one full round was enough for a day. Those days are judged again by the daily goal. */
export const judgeOldDays = (days: Progress['days'], goal: number): Progress['days'] =>
  Object.fromEntries(Object.entries(days).map(([k, d]) => [k, d.goal === undefined ? { ...d, goal, done: d.asked >= goal } : d]));

export function summarise(op: SessionRecord['op'], config: OpConfig | null, answers: readonly Answered[], finished: boolean, at: number): SessionRecord {
  let run = 0, longest = 0;
  for (const a of answers) { run = a.correct ? run + 1 : 0; longest = Math.max(longest, run); }
  return {
    at, op, config, finished, run: longest, asked: answers.length,
    correct: answers.filter((a) => a.correct).length, ms: Math.round(answers.reduce((t, a) => t + a.ms, 0)),
  };
}

export interface Outcome {
  progress: Progress;
  streakBefore: number; streakAfter: number;
  /** Today's question count crossed the daily goal in this round. */
  goalReached: boolean;
  bestRun: boolean; bestRound: boolean;
  /** Average time per question compared with the last round of the same kind, in ms. Negative is faster. */
  paceChange: number | null;
}

/** Adds a round to the saved progress and reports what changed. Never edits its input. */
export function recordRound(before: Progress, session: SessionRecord, answers: readonly Answered[], today: DayKey, goal: number, track: boolean): Outcome {
  const old = before.days[today] ?? emptyDay();
  const day: DayRecord = {
    asked: old.asked + session.asked, correct: old.correct + session.correct, ms: old.ms + session.ms,
    rounds: old.rounds + (session.finished ? 1 : 0), done: old.asked + session.asked >= goal, goal,
  };
  const progress: Progress = { ...before, days: { ...before.days, [today]: day } };
  const full = isMeaningful(session);
  let bestRun = false, bestRound = false, paceChange: number | null = null;

  if (track && session.asked > 0) {
    const ops = { ...before.ops };
    for (const { question, correct, ms } of answers) {
      const t = ops[question.op];
      ops[question.op] = { asked: t.asked + 1, correct: t.correct + (correct ? 1 : 0), ms: t.ms + ms };
    }
    const twin = before.sessions.find((s) => s.finished && s.op === session.op && s.config?.a === session.config?.a && s.config?.b === session.config?.b);
    if (twin && full) paceChange = pace(session) - pace(twin);
    bestRun = session.run >= 5 && session.run > before.best.run && before.sessions.length > 0;
    bestRound = full && beats(session, before.best.round);
    progress.ops = ops;
    progress.sessions = [session, ...before.sessions].slice(0, KEEP_SESSIONS);
    progress.best = {
      run: Math.max(before.best.run, session.run),
      round: bestRound ? session : before.best.round,
      fastest: full && accuracy(session) >= 0.8 && (!before.best.fastest || pace(session) < pace(before.best.fastest)) ? session : before.best.fastest,
    };
    bestRound &&= before.best.round !== null;
  }
  return {
    progress, bestRun, bestRound, paceChange,
    streakBefore: currentStreak(before.days, today), streakAfter: currentStreak(progress.days, today),
    goalReached: old.asked < goal && day.asked >= goal,
  };
}

export const accuracy = (t: Pick<Totals, 'asked' | 'correct'>): number => (t.asked ? t.correct / t.asked : 0);
export const pace = (t: Pick<Totals, 'asked' | 'ms'>): number => (t.asked ? t.ms / t.asked : 0);
/** More accurate wins. At equal accuracy the faster round wins. */
const beats = (s: SessionRecord, old: SessionRecord | null): boolean =>
  !old || accuracy(s) > accuracy(old) || (accuracy(s) === accuracy(old) && pace(s) < pace(old));
export const totals = (ops: Progress['ops']): Totals =>
  Object.values(ops).reduce((t, o) => ({ asked: t.asked + o.asked, correct: t.correct + o.correct, ms: t.ms + o.ms }), noTotals());
