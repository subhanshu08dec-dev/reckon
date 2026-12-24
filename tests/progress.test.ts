import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, dayKey, monthGrid, weekOf, weekday } from '../src/core/dates.ts';
import { currentStreak, emptyDay, emptyProgress, isMeaningful, longestStreak, recordRound, summarise, type Progress } from '../src/core/progress.ts';
import { seeded } from '../src/core/random.ts';
import { Round, type RoundSpec } from '../src/core/round.ts';
import type { Answered } from '../src/core/types.ts';

const spec: RoundSpec = {
  op: 'mul', length: { mode: 'questions', count: 10 }, rules: { difficulty: 'normal', negatives: false, decimals: false },
  configs: { add: { a: 1, b: 1 }, sub: { a: 1, b: 1 }, mul: { a: 1, b: 1 }, div: { a: 2, b: 1 } },
};
function play(right: number, wrong = 0): Answered[] {
  const r = new Round({ ...spec, length: { mode: 'questions', count: right + wrong } }, [], seeded(right * 31 + wrong));
  for (let i = 0; i < right + wrong; i++) {
    if (i) r.next();
    r.answer(i < right ? r.current.answer : r.current.options.find((o) => o !== r.current.answer)!, 2000);
  }
  assert.ok(r.isComplete);
  return r.answers;
}
const done = (...keys: string[]): Progress['days'] => Object.fromEntries(keys.map((k) => [k, { ...emptyDay(), done: true }]));
const finish = (p: Progress, day: string, right: number, wrong = 0, finished = true, goal = 30, track = true) => {
  const answers = play(right, wrong);
  return recordRound(p, summarise('mul', { a: 1, b: 1 }, answers, finished, 0), answers, day, goal, track);
};

test('streaks count days in a row and survive month, year and leap-day edges', () => {
  assert.equal(currentStreak(done('2026-12-30', '2026-12-31', '2027-01-01'), '2027-01-01'), 3);
  assert.equal(currentStreak(done('2028-02-28', '2028-02-29', '2028-03-01'), '2028-03-01'), 3);
  assert.equal(currentStreak(done('2026-12-22', '2026-12-23'), '2026-12-24'), 2, 'today can still be done');
  assert.equal(currentStreak(done('2026-12-21', '2026-12-22'), '2026-12-24'), 0, 'a missed day ends it');
  assert.equal(longestStreak(done('2026-01-01', '2026-01-02', '2026-01-03', '2026-02-01', '2026-02-02')), 3);
  assert.equal(longestStreak({}), 0);
});
test('days keep moving through clock changes', () => {
  let k = '2026-01-01';
  for (let i = 0; i < 800; i++) { const next = addDays(k, 1); assert.notEqual(next, k); assert.equal(addDays(next, -1), k); k = next; }
  assert.equal(k, '2028-03-11');
  assert.equal(dayKey(new Date(2026, 11, 24, 0, 0, 1)), '2026-12-24');
  assert.equal(dayKey(new Date(2026, 11, 24, 23, 59, 59)), '2026-12-24');
});
test('weeks start on Monday', () => {
  assert.equal(weekday('2026-12-24'), 3);
  assert.deepEqual([weekOf('2026-12-24')[0], weekOf('2026-12-24')[6]], ['2026-12-21', '2026-12-27']);
  const grid = monthGrid(2026, 11);
  assert.equal(grid.indexOf('2026-12-01'), 1); assert.equal(grid.filter(Boolean).length, 31); assert.equal(grid.length % 7, 0);
});
test('only a finished, long enough, mostly right round moves the streak', () => {
  const day = '2026-12-24', start = emptyProgress();
  assert.equal(finish(start, day, 10).streakAfter, 1);
  assert.equal(finish(start, day, 9).streakAfter, 0, 'too short');
  assert.equal(finish(start, day, 4, 6).streakAfter, 0, 'random tapping');
  assert.equal(finish(start, day, 12, 0, false).streakAfter, 0, 'stopped early');
  assert.equal(isMeaningful({ asked: 10, correct: 5, finished: true }), true);
  const first = finish(start, day, 10).progress, second = finish(first, day, 10);
  assert.equal(second.streakBefore, 1); assert.equal(second.streakAfter, 1, 'once per day');
  assert.equal(finish(first, addDays(day, 1), 10).streakAfter, 2);
  assert.deepEqual(start, emptyProgress(), 'input is not edited');
});
test('totals, goal and tracking add up', () => {
  const day = '2026-12-24';
  const a = finish(emptyProgress(), day, 18, 2), b = finish(a.progress, day, 10);
  assert.deepEqual(b.progress.ops.mul, { asked: 30, correct: 28, ms: 60_000 });
  assert.equal(a.goalReached, false); assert.equal(b.goalReached, true);
  assert.equal(finish(b.progress, day, 10).goalReached, false, 'celebrated once');
  assert.equal(b.progress.best.run, 18);
  assert.equal(b.bestRound, true); assert.equal(b.progress.best.round?.correct, 10);
  const quiet = finish(emptyProgress(), day, 10, 0, true, 30, false);
  assert.equal(quiet.progress.sessions.length, 0); assert.equal(quiet.progress.ops.mul.asked, 0); assert.equal(quiet.streakAfter, 1);
});
test('a mixed round uses all four operations, never three alike in a row', () => {
  const r = new Round({ ...spec, op: 'mix', length: { mode: 'time', seconds: 60 } }, [], seeded(4));
  const ops = [r.current.op];
  for (let i = 0; i < 200; i++) ops.push(r.next().op);
  assert.equal(new Set(ops).size, 4);
  for (let i = 2; i < ops.length; i++) assert.ok(!(ops[i] === ops[i - 1] && ops[i] === ops[i - 2]));
  assert.equal(r.isComplete, false);
});
test('a retry round asks exactly the missed questions', () => {
  const problems = [{ op: 'mul', a: 7, b: 6, answer: 42 }, { op: 'mul', a: 8, b: 9, answer: 72 }] as const;
  const r = new Round({ ...spec, problems: [...problems] }, [], seeded(1));
  const got = [r.current.answer]; r.answer(1, 10); got.push(r.next().answer); r.answer(1, 10);
  assert.deepEqual(got.sort(), [42, 72]); assert.ok(r.isComplete);
});
