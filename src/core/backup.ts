import { dayKey, toDate, type DayKey } from './dates.ts';
import { STEPS, isLifetime, natural, type LogRow, type Revision, type Topic } from './revision.ts';

export interface Backup { exportedAt: number; revision: Revision; /** Practice data. Missing in files made by Recall. */ practice: unknown }
const FORMATS = ['reckon-backup', 'recall-backup'];

export const encodeBackup = (revision: Revision, practice: unknown, at: number): string =>
  JSON.stringify({ format: FORMATS[0], version: 1, app: 'Reckon', exportedAt: at, topics: revision.topics, logs: revision.logs, practice }, null, 1);

const isDay = (v: unknown): v is DayKey => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && dayKey(toDate(v)) === v;
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const whole = (v: unknown, lo: number, hi: number, other: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : other);

/** Reads topics from saved data or a file. Throws a readable message when something required is broken. */
export function readRevision(topics: unknown, logs: unknown): Revision {
  if (!Array.isArray(topics)) throw new Error('This backup has no topic list.');
  const ids = new Set<number>();
  const list = topics.map((o: Record<string, unknown>, i): Topic => {
    const name = text(o?.name).trim(), id = o?.id;
    if (!name) throw new Error(`Topic ${i + 1} in this file has no name.`);
    if (typeof id !== 'number' || ids.has(id)) throw new Error(`Topic ${i + 1} in this file has a damaged id.`);
    if (!isDay(o.completedOn) || !isDay(o.nextDue)) throw new Error(`“${name}” has a damaged date.`);
    ids.add(id);
    return {
      id, name, subject: text(o.subject), chapter: text(o.chapter), notes: text(o.notes), completedOn: o.completedOn, createdAt: whole(o.createdAt, 0, 1e15, 0),
      stage: whole(o.stage, 0, STEPS, 0), nextDue: o.nextDue, maintenanceInterval: whole(o.maintenanceInterval, 30, 60, 30),
      lastRevisedOn: isDay(o.lastRevisedOn) ? o.lastRevisedOn : null, totalRevisions: whole(o.totalRevisions, 0, 1e6, 0), archived: o.archived === true,
    };
  });
  const rows = (Array.isArray(logs) ? logs : []).filter((l) => l && ids.has(l.topicId) && [0, 1, 2].includes(l.kind) && isDay(l.doneOn) && isDay(l.dueOn) && isDay(l.nextDueAfter))
    .map((l): LogRow => ({ topicId: l.topicId, kind: l.kind, doneOn: l.doneOn, dueOn: l.dueOn, stageBefore: whole(l.stageBefore, 0, STEPS, 0), stageAfter: whole(l.stageAfter, 0, STEPS, 0), nextDueAfter: l.nextDueAfter, createdAt: whole(l.createdAt, 0, 1e15, 0) }));
  return { topics: list, logs: rows };
}
export function decodeBackup(raw: string): Backup {
  let o: Record<string, unknown>;
  try { o = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { throw new Error('This file isn’t a Reckon or Recall backup.'); }
  if (!o || !FORMATS.includes(o.format as string)) throw new Error('This file isn’t a Reckon or Recall backup.');
  if (o.version !== 1) throw new Error('This backup was made by a newer version. Update Reckon first.');
  return { exportedAt: whole(o.exportedAt, 0, 1e15, 0), revision: readRevision(o.topics, o.logs), practice: o.practice ?? null };
}

const same = (t: Topic): string => [t.name, t.subject, t.chapter].map((s) => s.trim().toLowerCase()).concat(t.completedOn).join('\u0001');
/** Adds only topics that aren't there yet, under new ids, so nothing existing is overwritten. */
export function mergeRevision(mine: Revision, theirs: Revision): { revision: Revision; added: number; skipped: number } {
  const have = new Set(mine.topics.map(same)), ids = new Map<number, number>(), topics = [...mine.topics];
  let next = mine.topics.reduce((m, t) => Math.max(m, t.id), 0);
  for (const t of theirs.topics) {
    if (have.has(same(t))) continue;
    have.add(same(t)); ids.set(t.id, ++next); topics.push({ ...t, id: next });
  }
  const logs = theirs.logs.filter((l) => ids.has(l.topicId)).map((l) => ({ ...l, topicId: ids.get(l.topicId)! }));
  return { revision: { topics, logs: [...mine.logs, ...logs] }, added: ids.size, skipped: theirs.topics.length - ids.size };
}

/** A spreadsheet runs cells that start with = + - @ as formulas. A quote mark in front stops that. */
function cell(v: string): string {
  const safe = /^[\s]*[=+\-@]/.test(v) || /^[\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]|^\s/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
export function toCsv(r: Revision): string {
  const rows = [...r.topics].sort((a, b) => natural(a.subject, b.subject) || natural(a.chapter, b.chapter) || natural(a.name, b.name)).map((t) => [
    t.subject, t.chapter, t.name, t.completedOn, String(t.totalRevisions), t.lastRevisedOn ?? '', t.nextDue,
    isLifetime(t) ? `Lifetime, every ${t.maintenanceInterval} days` : `Step ${t.stage + 1} of ${STEPS}`, t.archived ? 'Archived' : 'Active', t.notes]);
  return `\uFEFF${[['Subject', 'Chapter', 'Topic', 'Day 0', 'Revisions done', 'Last revised', 'Next revision', 'Stage', 'Status', 'Notes'], ...rows].map((x) => x.map(cell).join(',')).join('\n')}\n`;
}
