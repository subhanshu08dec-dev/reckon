import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeBackup, encodeBackup, mergeRevision, toCsv } from '../src/core/backup.ts';
import { addDays } from '../src/core/dates.ts';
import * as R from '../src/core/revision.ts';

const T = '2026-12-24', d = (name: string, over: Partial<R.Draft> = {}): R.Draft => ({ name, subject: 'History', chapter: 'Indus Valley', notes: '', completedOn: T, ...over });
const add = (r: R.Revision, x: R.Draft, today = T): R.Revision => R.addTopic(r, x, today, 1);

test('on-time revisions fall on exactly the 21 ladder days, then every 30 to 60 days for life', () => {
  let r = add(R.emptyRevision(), d('Lecture 1'));
  const days: number[] = [];
  for (let i = 0; i < 27; i++) { const due = r.topics[0].nextDue; days.push(R.daysBetween(T, due)); r = R.revise(r, 1, due, i); }
  assert.deepEqual(days.slice(0, 21), [1, 3, 5, 8, 12, 17, 24, 32, 42, 55, 70, 90, 120, 150, 180, 210, 240, 270, 300, 330, 360]);
  assert.deepEqual(days.slice(21).map((x, i) => x - days[20 + i]), [30, 40, 50, 60, 60, 60]);
  assert.equal(r.topics[0].totalRevisions, 27); assert.equal(r.logs.length, 27);
  assert.deepEqual(R.upcoming(add(R.emptyRevision(), d('x')).topics[0], 4), [1, 3, 5, 8].map((n) => addDays(T, n)));
});
test('a late revision counts from the day it was done', () => {
  const r = R.revise(add(R.emptyRevision(), d('L')), 1, addDays(T, 11), 1);
  assert.equal(r.topics[0].nextDue, addDays(T, 13));
});
test('back-dated topics are due today; future Day 0 becomes today', () => {
  assert.equal(add(R.emptyRevision(), d('L', { completedOn: '2026-10-01' })).topics[0].nextDue, T);
  assert.equal(add(R.emptyRevision(), d('L', { completedOn: '2027-10-01' })).topics[0].completedOn, T);
});
test('snooze, reschedule, archive and delete', () => {
  const r = add(R.emptyRevision(), d('L')), day = addDays(T, 6);
  const s = R.snooze(r, 1, day, 1); assert.equal(s.topics[0].nextDue, addDays(day, 1)); assert.equal(s.topics[0].stage, 0); assert.equal(s.logs[0].kind, R.KIND.snooze);
  const m = R.reschedule(r, 1, '2027-03-01', T, 1); assert.equal(m.topics[0].nextDue, '2027-03-01'); assert.equal(m.topics[0].stage, 0);
  const a = R.archive(r, 1, true, T); assert.equal(R.dueCards(a, day).length, 0); assert.equal(R.archive(a, 1, false, day).topics[0].nextDue, day);
  assert.deepEqual(R.removeTopic(s, 1), R.emptyRevision()); assert.equal(r.logs.length, 0);
});
test('changing Day 0 re-plans only before the first revision', () => {
  const r = add(R.emptyRevision(), d('L')), back = { ...d('L'), completedOn: '2026-12-23' };
  assert.equal(R.editTopic(r, 1, back, T).topics[0].nextDue, T);
  const done = R.revise(r, 1, T, 1); assert.equal(R.editTopic(done, 1, back, T).topics[0].nextDue, done.topics[0].nextDue);
});
test('grouping ignores case and spaces, sorts naturally and merges titles', () => {
  let r = add(R.emptyRevision(), d('Lecture 10')); r = add(r, d('Lecture 2', { subject: ' history ' })); r = add(r, d('Map work', { subject: 'HISTORY' })); r = add(r, d('Unit 1', { subject: 'Maths', chapter: '' }));
  const c = R.dueCards(r, addDays(T, 3)); assert.equal(c.length, 2); assert.equal(c[0].title, 'Lecture 2, 10 · Map work'); assert.equal(c[0].subject, 'History'); assert.equal(c[1].chapter, 'General'); assert.equal(c[0].overdue, 2);
  assert.equal(R.mergedTitle(['Lecture 5', 'Lecture 3', 'Lecture 4', 'Lecture 2']), 'Lecture 2, 3, 4, 5'); assert.equal(R.mergedTitle(['1857', 'Class 12']), 'Class 12 · 1857');
  assert.equal(R.search(r.topics, 'hist 10').length, 1);
});
test('streak and weekly counts', () => {
  let r = add(R.emptyRevision(), d('L')); r = R.revise(R.revise(r, 1, addDays(T, -1), 1), 1, T, 2);
  assert.equal(R.revisionStreak(r, T), 2); assert.equal(R.revisionStreak(r, addDays(T, 1)), 2); assert.equal(R.revisionStreak(r, addDays(T, 2)), 0);
  assert.equal(R.weekly(r, T).length, 12); assert.equal(R.weekly(r, T)[11].count, 2);
});
test('backups come back whole, Recall files open, bad files are refused', () => {
  const r = R.revise(add(add(R.emptyRevision(), d('A')), d('B')), 1, T, 5);
  assert.deepEqual(decodeBackup(encodeBackup(r, { x: 1 }, 9)).revision, r);
  const recall = JSON.stringify({ format: 'recall-backup', version: 1, topics: [{ id: 7, name: 'Lecture 3', exam: 'SSC', subject: 'History', chapter: 'Mauryas', notes: '', completedOn: '2026-12-01', createdAt: 1, stage: 4, nextDue: '2026-12-25', maintenanceInterval: 30, lastRevisedOn: '2026-12-13', totalRevisions: 4, lapses: 0, archived: false }], logs: [{ topicId: 7, kind: 0, doneOn: '2026-12-13', dueOn: '2026-12-13', recall: 2, stageBefore: 3, stageAfter: 4, nextDueAfter: '2026-12-25', createdAt: 1 }, { topicId: 7, kind: 3, doneOn: '2026-12-01', dueOn: '2026-12-01', nextDueAfter: '2026-12-02' }] });
  const b = decodeBackup(recall); assert.equal(b.practice, null); assert.equal(b.revision.topics[0].stage, 4); assert.equal(b.revision.logs.length, 1);
  const m = mergeRevision(r, b.revision); assert.equal(m.added, 1); assert.equal(m.revision.topics[2].id, 3); assert.equal(m.revision.logs.at(-1)!.topicId, 3);
  assert.equal(mergeRevision(m.revision, b.revision).added, 0);
  for (const bad of ['', '[]', 'null', '{"format":"x"}', recall.replace('2026-12-25"', '2026-13-45"'), recall.replace('Lecture 3', ' '), recall.replace('"version":1', '"version":9')]) assert.throws(() => decodeBackup(bad));
});
test('CSV cannot run formulas', () => {
  const csv = toCsv(add(R.emptyRevision(), d('=HYPERLINK("x")', { notes: '+1, "two"' })));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`)); assert.ok(csv.includes(`"'+1, ""two"""`));
});
