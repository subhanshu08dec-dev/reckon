import { dayKey } from '../core/dates.ts';
import * as R from '../core/revision.ts';
import { back, push, refresh, type Screen } from '../router.ts';
import { addTopic, editTopic, remove, reschedule, revision, setArchived, snooze, today } from '../services/revision.ts';
import { h, plural } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { pressable } from '../ui/press.ts';
import { openSheet, toast } from '../ui/sheet.ts';
import { longDay } from '../ui/week.ts';
import { reviseWithUndo, shortDay, status } from './revise.ts';

const backButton = (): HTMLElement => pressable(h('button', { class: 'round-btn', 'aria-label': 'Back', on: { click: back } }, icon('back')), { grow: 1.14 });
const fact = (name: string, value: string): HTMLElement => h('div', { class: 'row still' }, h('span', { class: 'row-text' }, name), h('b', null, value[0].toUpperCase() + value.slice(1)));
const quiet = (label: string, run: () => void): HTMLElement => pressable(h('button', { class: 'cta quiet slim', on: { click: run } }, label), { grow: 1.02 });

export function topicScreen(id: number): Screen {
  const t = revision().topics.find((x) => x.id === id);
  if (!t) return { el: h('main', { class: 'page' }, h('header', { class: 'top' }, backButton()), h('p', { class: 'fine' }, 'This topic was deleted.')) };
  const life = R.isLifetime(t), late = R.overdueBy(t, today()) > 0 && !t.archived;
  const el = h('main', { class: 'setup topic', 'data-op': 'rev' },
    h('section', { class: 'hero' }, h('header', { class: 'top' }, pressable(h('button', { class: 'round-btn on-color', 'aria-label': 'Back', on: { click: back } }, icon('back')), { grow: 1.14 }), h('button', { class: 'hero-edit', on: { click: () => push({ name: 'edit', id }) } }, 'Edit')),
      h('div', { class: 'topic-name' }, h('p', null, R.contextLine(t) || 'General'), h('h1', null, t.name), h('span', { class: `badge${late ? ' late' : ''}` }, status(t)))),
    h('div', { class: 'setup-body' },
      h('div', { class: 'list glass' }, fact('Next revision', t.archived ? 'Paused' : shortDay(t.nextDue)), fact('Revision number', String(t.totalRevisions + 1)), fact('Stage', life ? `Lifetime, every ${t.maintenanceInterval} days` : `${t.stage + 1} of ${R.STEPS}`),
        fact('Revisions done', String(t.totalRevisions)), fact('Last revised', t.lastRevisedOn ? shortDay(t.lastRevisedOn) : 'Not yet'), fact('Day 0', shortDay(t.completedOn))),
      t.notes && h('section', { class: 'panel glass' }, h('h2', null, 'Notes'), h('p', { class: 'topic-notes' }, t.notes)),
      !t.archived && h('section', { class: 'panel glass' }, h('h2', null, 'Coming up'), h('ol', { class: 'ahead' }, R.upcoming(t, 6).map((d, i) => h('li', null, h('b', { class: 'num' }, t.totalRevisions + 1 + i), h('span', null, longDay(d)), h('small', null, d.slice(0, 4) === today().slice(0, 4) ? '' : d.slice(0, 4))))), h('p', { class: 'control-note' }, 'If each one is done on time.')),
      h('div', { class: 'topic-acts' }, !t.archived && quiet('Snooze 1 day', () => { snooze(id); refresh(); toast(`Snoozed to ${shortDay(revision().topics.find((x) => x.id === id)!.nextDue)}`); }), !t.archived && quiet('Reschedule', () => pickDate(t)),
        quiet(t.archived ? 'Bring back' : 'Archive', () => { setArchived(id, !t.archived); refresh(); toast(t.archived ? 'Topic is active again' : 'Archived. Its history is kept.'); }), quiet('Delete', () => askDelete(t)))),
    !t.archived && h('footer', { class: 'dock' }, pressable(h('button', { class: 'cta', on: { click: () => reviseWithUndo([id]) } }, 'Mark as revised'), { grow: 1.03 })));
  return { el };
}
const remindersReady = (): boolean => !window.Shell || (JSON.parse(window.Shell.health()) as { notify: boolean }).notify;
function pickDate(t: R.Topic): void {
  openSheet('Next revision', (close) => {
    const date = h('input', { type: 'date', min: today(), value: t.nextDue < today() ? today() : t.nextDue, 'aria-label': 'Date' });
    return [date, h('p', { class: 'sheet-text' }, 'The topic keeps its place in the schedule. Only the date changes.'), pressable(h('button', { class: 'cta', on: { click: () => { if (!date.value || date.value < today()) { toast('Pick today or a later date.'); return; } reschedule(t.id, date.value); close(); refresh(); toast(`Moved to ${shortDay(date.value)}`); } } }, 'Set date'))];
  });
}
function askDelete(t: R.Topic): void {
  openSheet('Delete this topic?', (close) => [h('p', { class: 'sheet-text' }, `“${t.name}” and its ${plural(t.totalRevisions, 'revision')} will be removed. This can’t be undone. Archive it instead to keep the history.`),
    pressable(h('button', { class: 'cta red', on: { click: () => { close(); remove(t.id); setTimeout(back, 30); toast('Topic deleted'); } } }, 'Delete topic')), pressable(h('button', { class: 'cta quiet', on: { click: close } }, 'Keep it'))]);
}

export function editScreen(id?: number): Screen {
  const r = revision(), t = id === undefined ? null : r.topics.find((x) => x.id === id) ?? null, last = r.topics.reduce<R.Topic | null>((m, x) => (!m || x.id > m.id ? x : m), null);
  const input = (value: string, attrs: Record<string, unknown> = {}): HTMLInputElement => h('input', { type: 'text', value, maxlength: 120, autocomplete: 'off', autocapitalize: 'words', ...attrs });
  const subject = input(t?.subject ?? last?.subject ?? '', { required: true }), chapter = input(t?.chapter ?? last?.chapter ?? ''), name = input(t?.name ?? '', { required: true, placeholder: 'Lecture 3' });
  const notes = h('textarea', { rows: 3, maxlength: 4000 }, t?.notes ?? ''), date = h('input', { type: 'date', max: today(), value: t?.completedOn ?? today() }), hint = h('p', { class: 'control-note' }), error = h('p', { class: 'form-error', role: 'alert' });
  const subjectChips = h('div', { class: 'chips' }), chapterChips = h('div', { class: 'chips' });
  const chips = (box: HTMLElement, field: HTMLInputElement, list: string[]): void => box.replaceChildren(...list.filter((s) => R.keyOf(s) !== R.keyOf(field.value)).slice(0, 12).map((s) => h('button', { class: 'chip', on: { click: () => { field.value = s; redraw(); } } }, s)));
  const redraw = (): void => {
    chips(subjectChips, subject, R.subjects(revision())); chips(chapterChips, chapter, R.chapters(revision(), subject.value));
    hint.textContent = t && t.totalRevisions ? 'Revisions already recorded keep their dates.' : date.value ? `First revision ${shortDay(R.firstStep(date.value, today()).nextDue)}.` : '';
  };
  for (const f of [subject, chapter, date]) f.addEventListener('input', redraw);
  const field = (label: string, control: HTMLElement, extra?: HTMLElement): HTMLElement => h('div', { class: 'field' }, h('label', null, h('span', null, label), control), extra);
  const save = (): boolean => {
    const missing = !subject.value.trim() ? subject : !name.value.trim() ? name : !date.value || date.value > dayKey(new Date()) ? date : null;
    error.textContent = missing === subject ? 'Enter a subject.' : missing === name ? 'Enter the topic or lecture name.' : missing ? 'Pick today or an earlier date.' : '';
    if (missing) { missing.focus(); return false; }
    const draft = { subject: subject.value, chapter: chapter.value, name: name.value, notes: notes.value, completedOn: date.value };
    if (t) editTopic(t.id, draft); else addTopic(draft);
    return true;
  };
  redraw();
  const el = h('main', { class: 'setup edit', 'data-op': 'rev' }, h('header', { class: 'top' }, backButton(), h('h1', null, t ? 'Edit topic' : 'Add topic'), h('i')),
    h('form', { class: 'edit-form', novalidate: true, on: { submit: (e) => { e.preventDefault(); if (save()) { back(); if (t || remindersReady()) toast(t ? 'Changes saved' : 'Topic saved'); else toast('Topic saved. Reminders are blocked.', { label: 'Allow', run: () => window.Shell!.fix('notify') }, 9000); } } } },
      field('Subject', subject, subjectChips), field('Chapter (optional)', chapter, chapterChips), field('Topic or lecture', name), field('Date completed (Day 0)', date, hint), field('Notes (optional)', notes), error,
      h('div', { class: 'edit-acts' }, pressable(h('button', { class: 'cta', type: 'submit' }, t ? 'Save changes' : 'Save topic')),
        !t && pressable(h('button', { class: 'cta quiet', on: { click: () => { if (!save()) return; toast(`${name.value.trim()} saved`); name.value = ''; notes.value = ''; redraw(); name.focus(); } } }, 'Save & add another')))));
  return { el, enter: () => { if (!t) (subject.value ? name : subject).focus({ preventScroll: true }); } };
}
