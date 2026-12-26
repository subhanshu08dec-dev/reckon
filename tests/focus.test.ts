import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayKey } from '../src/core/dates.ts';
import * as F from '../src/core/focus.ts';
import { currentStreak } from '../src/core/progress.ts';
import { addTopic, contextLine, emptyRevision, isStandIn } from '../src/core/revision.ts';

const H = 3_600_000, at = (d: number, h: number, m = 0): number => new Date(2026, 11, d, h, m).getTime();
const run = (kind: F.Kind, from: number, to: number): F.Live => ({ id: from, kind, parts: [[from, to]], since: 0 });

test('a session counts running time only, through pauses', () => {
  let l: F.Live = { id: 1, kind: 'study', parts: [], since: at(24, 9) };
  assert.equal(F.liveMs(l, at(24, 10)), H);
  l = F.pauseLive(l, at(24, 10));
  assert.equal(F.liveMs(l, at(24, 15)), H); assert.equal(F.pauseLive(l, at(24, 16)), l);
  assert.equal(F.liveMs({ ...l, since: at(24, 15) }, at(24, 15, 30)), 1.5 * H);
  assert.equal(F.liveMs({ ...l, since: at(24, 15) }, at(24, 14)), H, 'a clock set back takes nothing away');
});
test('a session across midnight is shared between both days', () => {
  assert.deepEqual(F.byDay(run('study', at(24, 23), at(25, 1, 30)), 0), { '2026-12-24': H, '2026-12-25': 1.5 * H });
});
test('a day needs both goals', () => {
  let f = F.emptyFocus();
  assert.deepEqual(f.goals, { study: 300, practice: 180 });
  f = F.addSession(f, run('study', at(24, 6), at(24, 16)), 0);
  assert.equal(f.days['2026-12-24'].done, false); assert.equal(F.completion(f.days['2026-12-24']), 300 / 480, 'extra study does not count as practice'); assert.equal(F.heat(f.days['2026-12-24']), 3);
  const l = run('practice', at(24, 17), at(24, 20)), days = F.daysNow(f, l, 0);
  assert.equal(days['2026-12-24'].done, true); assert.equal(f.days['2026-12-24'].done, false, 'the running session is only counted in');
  f = F.addSession(f, l, 0);
  assert.equal(currentStreak(f.days, '2026-12-25'), 1); assert.equal(F.heat(f.days['2026-12-24']), 5);
  const less = F.removeSession(f, l.id);
  assert.equal(less.days['2026-12-24'].done, false); assert.equal(less.sessions.length, 1);
  assert.deepEqual(F.removeSession(less, at(24, 6)).days, {}, 'nothing left, no day left');
});
test('new goals start today and leave the past alone', () => {
  let f = F.addSession(F.addSession(F.emptyFocus(), run('study', at(23, 6), at(23, 8)), 0), run('study', at(24, 6), at(24, 8)), 0);
  f = F.addSession(F.addSession(f, run('practice', at(23, 9), at(23, 10)), 0), run('practice', at(24, 9), at(24, 10)), 0);
  f = F.setGoals(f, { study: 120, practice: 60 }, '2026-12-24');
  assert.equal(f.days['2026-12-24'].done, true); assert.equal(f.days['2026-12-23'].done, false);
});
test('the average counts missed days, and today only once it is done', () => {
  let f = F.setGoals(F.emptyFocus(), { study: 60, practice: 60 }, '2026-12-20');
  f = F.addSession(F.addSession(f, run('study', at(20, 6), at(20, 7)), 0), run('practice', at(20, 8), at(20, 9)), 0);
  assert.equal(F.averageCompletion(f.days, '2026-12-20'), 1); assert.equal(F.averageCompletion(f.days, '2026-12-22'), 0.5); assert.equal(F.averageCompletion({}, '2026-12-22'), 0);
});
test('saved data is read back, damaged parts are dropped', () => {
  const f = F.addSession(F.emptyFocus(), run('study', at(24, 6), at(24, 8)), 0);
  assert.deepEqual(F.readFocus(JSON.parse(JSON.stringify(f))), f);
  assert.deepEqual(F.readFocus({ days: { x: 1, '2026-12-24': 'no' }, sessions: [{ id: 'a' }], goals: { study: -5 } }), F.emptyFocus()); assert.deepEqual(F.readFocus(undefined), F.emptyFocus());
  const l: F.Live = { id: 5, kind: 'practice', parts: [[1, 2]], since: 3 };
  assert.deepEqual(F.readLive(JSON.stringify({ ...l, base: 4, goal: 9 })), l);
  for (const bad of ['', 'x', '{}', 'null', '{"id":1,"kind":"nap","parts":[],"since":0}']) assert.equal(F.readLive(bad), null);
});
test('times read naturally', () => { assert.deepEqual([0, 900, 12_000, 60_000, 45 * 60_000, H, 2 * H + 10 * 60_000].map(F.hm), ['0m', '1s', '12s', '1m', '45m', '1h', '2h 10m']); });
test('a topic needs no lecture name', () => {
  const draft = { name: ' ', subject: 'Physics', chapter: 'Optics', notes: '', completedOn: dayKey(new Date(2026, 11, 24)) }, r = addTopic(emptyRevision(), draft, '2026-12-24', 1), t = r.topics[0];
  assert.equal(t.name, 'Optics'); assert.equal(contextLine(t), 'Physics'); assert.equal(isStandIn(t), true);
  assert.equal(addTopic(r, { ...draft, chapter: '' }, '2026-12-24', 1).topics[1].name, 'Physics');
});
test('a session with a length stops there, however late it is looked at', () => {
  const l: F.Live = { id: 1, kind: 'study', parts: [[1000, 61_000]], since: 100_000, target: 25 * 60_000 };
  assert.equal(F.isOver(l, 200_000), false); assert.equal(F.liveMs(l, 200_000), 160_000);
  assert.equal(F.liveMs(l, 9e8), 25 * 60_000); assert.equal(F.isOver(l, 9e8), true);
  const p = F.pauseLive(l, 9e8); assert.equal(p.parts[1][1], 100_000 + 24 * 60_000); assert.equal(F.isOver(p, 9e9), true);
  assert.equal(F.readLive(JSON.stringify(l))!.target, 25 * 60_000); assert.equal('target' in F.readLive(JSON.stringify({ ...l, target: -4 }))!, false);
});
test('a day climbs one colour with every quarter, and only a finished one is green', () => {
  assert.deepEqual([[0, false], [0.004, true], [0.249, true], [0.25, true], [0.5, true], [0.75, true], [0.999, true], [1, true]].map(([s, some]) => F.heatStep(s as number, some as boolean, false)), [0, 1, 1, 2, 3, 4, 4, 4]);
  assert.equal(F.heatStep(1, true, true), 5); assert.equal(F.heat(undefined), 0);
});
