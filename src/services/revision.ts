import { encodeBackup } from '../core/backup.ts';
import { dayKey, type DayKey } from '../core/dates.ts';
import * as R from '../core/revision.ts';
import { store, type AppData } from './store.ts';

export const today = (): DayKey => dayKey(new Date());
export const revision = (): R.Revision => store.data.revision;
const save = (r: R.Revision): void => store.update({ revision: r });

/** Practice data that goes into a backup next to the topics. */
const practice = (): Omit<AppData, 'revision'> => { const { revision: _, ...rest } = store.data; return rest; };
export const backupText = (): string => encodeBackup(revision(), practice(), Date.now());

const lastTap = new Map<number, number>();
/** Marks topics revised. A second tap on the same topic within a second is ignored. Returns how to undo it, or null. */
export function markRevised(ids: number[]): (() => void) | null {
  const now = Date.now(), fresh = ids.filter((id) => now - (lastTap.get(id) ?? 0) > 1000);
  if (!fresh.length) return null;
  const before = revision();
  for (const id of fresh) lastTap.set(id, now);
  save(fresh.reduce((r, id) => R.revise(r, id, today(), now), before));
  const after = revision();
  return () => { for (const id of fresh) lastTap.delete(id); if (revision() === after) save(before); };
}
export const snooze = (id: number): void => save(R.snooze(revision(), id, today(), Date.now()));
export const reschedule = (id: number, to: DayKey): void => save(R.reschedule(revision(), id, to, today(), Date.now()));
export const setArchived = (id: number, on: boolean): void => save(R.archive(revision(), id, on, today()));
export const remove = (id: number): void => save(R.removeTopic(revision(), id));
export const addTopic = (d: R.Draft): void => save(R.addTopic(revision(), d, today(), Date.now()));
export const editTopic = (id: number, d: R.Draft): void => save(R.editTopic(revision(), id, d, today()));

// ---- Link to Android ----
let timer = 0;
function push(): void {
  const s = store.data.settings;
  window.Shell?.sync(JSON.stringify({
    remind: s.remind, at: s.remindAt, each: s.remindEach,
    topics: revision().topics.filter((t) => !t.archived).map((t) => ({ id: t.id, name: t.name, subject: t.subject, due: t.nextDue, n: t.totalRevisions + 1 })),
  }), backupText());
}
/** Applies snoozes made on notifications while the app was closed. Returns true if anything changed. */
export function takeSnoozes(): boolean {
  if (!window.Shell) return false;
  try {
    const list = JSON.parse(window.Shell.takeSnoozes()) as [number, DayKey][];
    if (!list.length) return false;
    save(list.reduce((r, [id, day]) => (r.topics.some((t) => t.id === id && t.nextDue <= day) ? R.snooze(r, id, day, Date.now()) : r), revision()));
    return true;
  } catch { return false; }
}
export function startRevision(): void {
  takeSnoozes();
  push();
  store.subscribe((now, old) => {
    if (now.revision === old.revision && now.settings === old.settings && now.progress === old.progress) return;
    clearTimeout(timer);
    timer = window.setTimeout(push, 250);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) { clearTimeout(timer); push(); } });
  if (!window.Shell) autoBackup();
}

// ---- Copies kept on this device ----
const AUTO = 'reckon.auto.', SAFETY = 'reckon.safety', KEEP = 7;
/** In a browser the daily copy is made when the app opens. The Android app does it in the background, as files. */
function autoBackup(): void {
  try {
    if (!revision().topics.length || localStorage.getItem(AUTO + today())) return;
    localStorage.setItem(AUTO + today(), backupText());
    for (const old of Object.keys(localStorage).filter((k) => k.startsWith(AUTO)).sort().slice(0, -KEEP)) localStorage.removeItem(old);
  } catch { /* storage is full: the main data matters more */ }
}
export function listBackups(): { name: string; label: string }[] {
  const names = window.Shell ? (JSON.parse(window.Shell.backups()) as string[]) : Object.keys(localStorage).filter((k) => k.startsWith(AUTO) || k === SAFETY).sort().reverse();
  return names.map((name) => ({ name, label: name.includes('safety') ? 'Before the last “Replace all”' : /\d{4}-\d\d-\d\d/.exec(name)?.[0] ?? name }));
}
export const readBackup = (name: string): string => (window.Shell ? window.Shell.readBackup(name) : localStorage.getItem(name) ?? '');
/** Returns false if no safety copy could be written, and then nothing may be replaced. */
export function keepSafety(): boolean {
  try { if (window.Shell) window.Shell.safety(backupText()); else localStorage.setItem(SAFETY, backupText()); return true; } catch { return false; }
}
export async function sendFile(how: 'save' | 'share', name: string, type: string, text: string): Promise<void> {
  if (window.Shell) { window.Shell[how](name, type, text); return; }
  const file = new File([text], name, { type });
  if (how === 'share' && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }).catch(() => undefined); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
