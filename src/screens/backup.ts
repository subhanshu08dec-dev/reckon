import { decodeBackup, mergeRevision, toCsv, type Backup } from '../core/backup.ts';
import { refresh } from '../router.ts';
import { backupText, keepSafety, listBackups, readBackup, revision, sendFile, today } from '../services/revision.ts';
import { restore, store } from '../services/store.ts';
import { h, plural } from '../ui/dom.ts';
import { pressable } from '../ui/press.ts';
import { openSheet, toast } from '../ui/sheet.ts';

const file = (ext: string): string => `reckon-${today()}.${ext}`;
const button = (label: string, run: () => void, cls = 'cta quiet'): HTMLElement => pressable(h('button', { class: cls, on: { click: run } }, label), { grow: 1.02 });
export const shareBackup = (): void => void sendFile('share', file('json'), 'application/json', backupText());

export function openExport(): void {
  openSheet('Export', (close) => [h('p', { class: 'sheet-text' }, 'The backup holds everything and can be imported again. The spreadsheet lists your revision topics only.'),
    button('Backup file (JSON)', () => { close(); void sendFile('save', file('json'), 'application/json', backupText()); }, 'cta'), button('Spreadsheet (CSV)', () => { close(); void sendFile('save', file('csv'), 'text/csv', toCsv(revision())); })]);
}
export function pickImport(): void {
  const input = h('input', { type: 'file', accept: '.json,application/json,application/octet-stream,text/plain' });
  input.addEventListener('change', () => { const f = input.files?.[0]; if (f) void f.text().then(offer, () => toast('Couldn’t read that file.')); });
  input.click();
}
function offer(text: string): void {
  let b: Backup;
  try { b = decodeBackup(text); } catch (e) { toast((e as Error).message, undefined, 7000); return; }
  const practice = b.practice ? restore(JSON.stringify(b.practice)) : null, n = b.revision.topics.length;
  openSheet(`Import ${plural(n, 'topic')}?`, (close) => [
    h('p', { class: 'sheet-text' }, `Merge adds topics you don’t have yet and changes nothing else. Replace all swaps your topics${practice ? ', practice stats and settings' : ''} for the ones in the file. A safety copy is kept first.`),
    button('Merge', () => { const m = mergeRevision(revision(), b.revision); store.update({ revision: m.revision }); close(); refresh(); toast(`${plural(m.added, 'topic')} added${m.skipped ? `, ${m.skipped} already here` : ''}`); }, 'cta'),
    button('Replace all', () => {
      if (!keepSafety()) { toast('No room for a safety copy, so nothing was replaced. Export a backup first.', undefined, 7000); return; }
      store.update({ ...(practice ?? {}), revision: b.revision }); close(); refresh(); toast('Data replaced');
    })]);
}
export function openBackups(): void {
  const list = listBackups();
  openSheet('Automatic backups', (close) => [h('p', { class: 'sheet-text' }, list.length ? 'One copy a day, the last 7 are kept on this phone. For a lost or broken phone, use Share as well.' : 'No copies yet. One is saved every day once you have topics.'),
    h('div', { class: 'list  card' }, list.map((x) => h('button', { class: 'row', on: { click: () => { close(); setTimeout(() => offer(readBackup(x.name)), 280); } } }, h('b', { class: 'num' }, x.label))))]);
}
export function openHowItWorks(): void {
  openSheet('How revision works', (close) => [h('div', { class: 'how' },
    ['Add a topic on the day you finish it. That day is Day 0.', 'You revise it on days 1, 3, 5, 8, 12, 17, 24, 32, 42, 55, 70, 90 and 120, then every 30 days up to day 360.', 'After that it comes back for life, first after 30 days, then up to every 60.', 'If you are late, the next date counts from the day you really revised.', 'Snooze and Reschedule only move the date. Topics are never removed on their own.'].map((t) => h('p', null, t))), button('Got it', close, 'cta')]);
}
