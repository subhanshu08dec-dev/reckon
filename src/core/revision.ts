import { addDays, toDate, weekday, type DayKey } from './dates.ts';

/** Spaced revision, the same rules as the Recall app. Every date is worked out on the phone, the same way every time. */
export const LADDER = [0, 1, 3, 5, 8, 12, 17, 24, 32, 42, 55, 70, 90, 120, 150, 180, 210, 240, 270, 300, 330, 360] as const;
export const STEPS = LADDER.length - 1;
const LIFE_MIN = 30, LIFE_MAX = 60, LIFE_STEP = 10;

export interface Topic {
  id: number; name: string; subject: string; chapter: string; notes: string;
  /** Day 0 */ completedOn: DayKey; createdAt: number;
  /** Ladder steps done. At STEPS the topic is in lifetime mode. */ stage: number;
  nextDue: DayKey; maintenanceInterval: number;
  lastRevisedOn: DayKey | null; totalRevisions: number; archived: boolean;
}
export const KIND = { revision: 0, snooze: 1, reschedule: 2 } as const;
export interface LogRow { topicId: number; kind: number; doneOn: DayKey; dueOn: DayKey; stageBefore: number; stageAfter: number; nextDueAfter: DayKey; createdAt: number }
export interface Revision { topics: Topic[]; logs: LogRow[] }
export const emptyRevision = (): Revision => ({ topics: [], logs: [] });

const later = (a: DayKey, b: DayKey): DayKey => (a > b ? a : b);
export const daysBetween = (a: DayKey, b: DayKey): number => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000);
export const isLifetime = (t: Pick<Topic, 'stage'>): boolean => t.stage >= STEPS;
export const overdueBy = (t: Topic, today: DayKey): number => Math.max(0, daysBetween(t.nextDue, today));
export const isDue = (t: Topic, today: DayKey): boolean => !t.archived && t.nextDue <= today;

type Step = Pick<Topic, 'stage' | 'nextDue' | 'maintenanceInterval'>;
export function firstStep(completedOn: DayKey, today: DayKey): Step {
  return { stage: 0, nextDue: later(addDays(completedOn, LADDER[1]), today), maintenanceInterval: LIFE_MIN };
}
/** Counted from the day it was really revised, so a late revision never piles up the next ones. */
export function afterRevision(s: Step, on: DayKey): Step {
  if (s.stage >= STEPS) {
    const gap = Math.min(LIFE_MAX, s.maintenanceInterval + LIFE_STEP);
    return { stage: STEPS, nextDue: addDays(on, gap), maintenanceInterval: gap };
  }
  const stage = s.stage + 1;
  if (stage >= STEPS) return { stage, nextDue: addDays(on, LIFE_MIN), maintenanceInterval: LIFE_MIN };
  return { stage, nextDue: addDays(on, LADDER[stage + 1] - LADDER[stage]), maintenanceInterval: s.maintenanceInterval };
}
export function upcoming(t: Step, count: number): DayKey[] {
  const out: DayKey[] = [];
  for (let s = t; out.length < count; s = afterRevision(s, s.nextDue)) out.push(s.nextDue);
  return out;
}

// ---- Changes. Each returns a new Revision and leaves the old one alone, which also makes Undo easy. ----
export type Draft = Pick<Topic, 'name' | 'subject' | 'chapter' | 'notes' | 'completedOn'>;
const clean = (s: string): string => s.trim().replace(/\s+/g, ' ');
export const keyOf = (s: string): string => clean(s).toLowerCase();

/** Uses the spelling that already exists, so "history " goes under "History". */
const known = (typed: string, used: string[]): string => used.find((u) => keyOf(u) === keyOf(typed)) ?? clean(typed);
/** Without a lecture name a topic is called after its chapter or subject. */
export const isStandIn = (t: Pick<Topic, 'name' | 'chapter' | 'subject'>): boolean => t.name === (t.chapter || t.subject);
function tidy(r: Revision, d: Draft, today: DayKey): Draft {
  const subject = known(d.subject, subjects(r));
  const chapter = known(d.chapter, chapters(r, subject));
  return { name: clean(d.name) || chapter || subject, subject, chapter, notes: d.notes.trim(), completedOn: d.completedOn > today ? today : d.completedOn };
}
export function addTopic(r: Revision, draft: Draft, today: DayKey, now: number): Revision {
  const d = tidy(r, draft, today), id = r.topics.reduce((m, t) => Math.max(m, t.id), 0) + 1;
  return { ...r, topics: [...r.topics, { id, ...d, createdAt: now, ...firstStep(d.completedOn, today), lastRevisedOn: null, totalRevisions: 0, archived: false }] };
}
const change = (r: Revision, id: number, fn: (t: Topic) => Topic, row?: (before: Topic, after: Topic) => LogRow): Revision => {
  const before = r.topics.find((t) => t.id === id);
  if (!before) return r;
  const after = fn(before);
  return { topics: r.topics.map((t) => (t === before ? after : t)), logs: row ? [...r.logs, row(before, after)] : r.logs };
};
const log = (kind: number, today: DayKey, now: number) => (b: Topic, a: Topic): LogRow =>
  ({ topicId: b.id, kind, doneOn: today, dueOn: b.nextDue, stageBefore: b.stage, stageAfter: a.stage, nextDueAfter: a.nextDue, createdAt: now });

/** A new Day 0 re-plans the topic only while nothing has been revised yet. */
export const editTopic = (r: Revision, id: number, draft: Draft, today: DayKey): Revision => change(r, id, (t) => {
  const d = tidy({ ...r, topics: r.topics.filter((x) => x.id !== id) }, draft, today);
  return { ...t, ...d, ...(d.completedOn !== t.completedOn && t.totalRevisions === 0 ? firstStep(d.completedOn, today) : {}) };
});
export const revise = (r: Revision, id: number, today: DayKey, now: number): Revision =>
  change(r, id, (t) => ({ ...t, ...afterRevision(t, today), lastRevisedOn: today, totalRevisions: t.totalRevisions + 1 }), log(KIND.revision, today, now));
export const snooze = (r: Revision, id: number, today: DayKey, now: number): Revision =>
  change(r, id, (t) => ({ ...t, nextDue: addDays(later(t.nextDue, today), 1) }), log(KIND.snooze, today, now));
export const reschedule = (r: Revision, id: number, to: DayKey, today: DayKey, now: number): Revision =>
  change(r, id, (t) => ({ ...t, nextDue: later(to, today) }), log(KIND.reschedule, today, now));
/** Brought back after a pause, a topic is due today, not months overdue. */
export const archive = (r: Revision, id: number, on: boolean, today: DayKey): Revision =>
  change(r, id, (t) => ({ ...t, archived: on, nextDue: on ? t.nextDue : later(t.nextDue, today) }));
export const removeTopic = (r: Revision, id: number): Revision => ({ topics: r.topics.filter((t) => t.id !== id), logs: r.logs.filter((l) => l.topicId !== id) });

// ---- Subject → Chapter → Topic ----
export const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
export interface Group { key: string; name: string; topics: Topic[] }
export function groupBy(topics: Topic[], field: 'subject' | 'chapter'): Group[] {
  const map = new Map<string, Topic[]>();
  for (const t of topics) { const k = keyOf(t[field]) || 'general'; map.set(k, [...(map.get(k) ?? []), t]); }
  return [...map].map(([key, list]) => {
    const spelt = new Map<string, number>();
    for (const t of list) { const s = clean(t[field]); if (s) spelt.set(s, (spelt.get(s) ?? 0) + 1); }
    const name = [...spelt].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'General';
    return { key, name, topics: [...list].sort((a, b) => natural(a.name, b.name)) };
  }).sort((a, b) => natural(a.name, b.name));
}
export const subjects = (r: Revision): string[] => groupBy(r.topics.filter((t) => t.subject), 'subject').map((g) => g.name);
export const chapters = (r: Revision, subject: string): string[] => groupBy(r.topics.filter((t) => t.chapter && keyOf(t.subject) === keyOf(subject)), 'chapter').map((g) => g.name);

/** ["Lecture 2", "Lecture 3"] → "Lecture 2, 3" */
export function mergedTitle(names: string[]): string {
  const runs = new Map<string, { prefix: string; nums: string[] }>(), plain: string[] = [];
  for (const name of [...names].sort(natural)) {
    const m = /^(.*\D)(\d+)$/.exec(name.trim()), prefix = m?.[1].trim();
    if (!m || !prefix) { plain.push(name.trim()); continue; }
    const run = runs.get(prefix.toLowerCase()) ?? { prefix, nums: [] };
    run.nums.push(String(Number(m[2])));
    runs.set(prefix.toLowerCase(), run);
  }
  return [...[...runs.values()].map((x) => `${x.prefix} ${x.nums.join(', ')}`), ...plain].join(' · ');
}
export interface DueCard { key: string; subject: string; chapter: string; title: string; overdue: number; topics: Topic[] }
/** One card per chapter with something due, the most overdue first. */
export function dueCards(r: Revision, today: DayKey): DueCard[] {
  return groupBy(r.topics.filter((t) => isDue(t, today)), 'subject').flatMap((s) => groupBy(s.topics, 'chapter').map((c) => ({
    key: `${s.key}/${c.key}`, subject: s.name, chapter: c.name, title: mergedTitle(c.topics.map((t) => t.name)),
    overdue: Math.max(...c.topics.map((t) => overdueBy(t, today))), topics: c.topics,
  }))).sort((a, b) => b.overdue - a.overdue);
}
export function search(topics: Topic[], text: string): Topic[] {
  const words = keyOf(text).split(' ');
  return topics.filter((t) => { const all = keyOf(`${t.subject} ${t.chapter} ${t.name} ${t.notes}`); return words.every((w) => all.includes(w)); });
}
export const contextLine = (t: Topic): string => [t.chapter, t.subject].filter((s) => s && s !== t.name).join(' · ');

// ---- Numbers for the progress view ----
const revisions = (r: Revision): LogRow[] => r.logs.filter((l) => l.kind === KIND.revision);
export const revisedOn = (r: Revision, day: DayKey): number => revisions(r).filter((l) => l.doneOn === day).length;
export function revisionStreak(r: Revision, today: DayKey): number {
  const days = new Set(revisions(r).map((l) => l.doneOn));
  let n = 0;
  for (let d = days.has(today) ? today : addDays(today, -1); days.has(d); d = addDays(d, -1)) n++;
  return n;
}
/** Revisions in each of the last 12 Monday-first weeks, oldest first. */
export function weekly(r: Revision, today: DayKey, weeks = 12): { from: DayKey; count: number }[] {
  const monday = addDays(today, -weekday(today)), rows = revisions(r);
  return Array.from({ length: weeks }, (_, i) => {
    const from = addDays(monday, (i - weeks + 1) * 7), to = addDays(from, 7);
    return { from, count: rows.filter((l) => l.doneOn >= from && l.doneOn < to).length };
  });
}
