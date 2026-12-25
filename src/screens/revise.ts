import { addDays, monthGrid, toDate, type DayKey } from '../core/dates.ts';
import * as R from '../core/revision.ts';
import { back, push, refresh, type Screen } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { markRevised, revision, today } from '../services/revision.ts';
import { Bead } from '../ui/bead.ts';
import { add, h, plural } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { segment } from '../ui/lens.ts';
import { animate, burst, EASE } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { toast } from '../ui/sheet.ts';
import { Tube } from '../ui/tube.ts';
import { longDay } from '../ui/week.ts';

const VIEWS = ['Today', 'Topics', 'Calendar'];
/** Kept while the app is open, so coming back from a topic lands on the same place. */
const kept = { view: 0, open: new Set<string>(), query: '', archived: false, up: 0, day: '', month: '' };
const short = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }), monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });
export const shortDay = (k: DayKey): string => (k === today() ? 'today' : k === addDays(today(), 1) ? 'tomorrow' : short.format(toDate(k)) + (k.slice(0, 4) === today().slice(0, 4) ? '' : ` ${k.slice(0, 4)}`));
export const status = (t: R.Topic): string => { const late = R.overdueBy(t, today()); return t.archived ? 'Archived' : late ? `${plural(late, 'day')} overdue` : `Due ${shortDay(t.nextDue)}`; };

/** Marks topics and offers to take it back, since one tap is all it needs. */
export function reviseWithUndo(ids: number[], from?: HTMLElement): void {
  const undo = markRevised(ids);
  if (!undo) return;
  feedback.right(3);
  const say = ids.length === 1 ? `Revised. Next ${shortDay(revision().topics.find((t) => t.id === ids[0])!.nextDue)}` : `${plural(ids.length, 'topic')} revised`;
  toast(say, { label: 'Undo', run: () => { undo(); refresh(); } }, 5000);
  if (!from) { refresh(); return; }
  const r = from.getBoundingClientRect();
  burst(from, { x: r.width / 2, y: r.height / 2, count: 14, colors: ['#fff', '#E8FF14', '#3EFF2C'], spread: 120, size: 6 });
  animate(from, [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.03)', opacity: 1, offset: 0.35 }, { transform: 'scale(.9)', opacity: 0 }], { duration: 380 }).finished.finally(() => { if (from.isConnected) refresh(); });
}

export function reviseScreen(): Screen {
  const body = h('div', { class: 'rev-body' }), draw = (): void => body.replaceChildren(...[todayView, topicsView, calendarView][kept.view]());
  const tabs = segment('View', VIEWS, kept.view, (i) => { kept.view = i; draw(); animate(body, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { ease: EASE.snap, fill: 'none' }); });
  tabs.el.classList.add('wide');
  draw();
  return { el: h('main', { class: 'page revise', 'data-op': 'rev' },
    h('header', { class: 'top' }, pressable(h('button', { class: 'round-btn', 'aria-label': 'Back', on: { click: back } }, icon('back')), { grow: 1.14 }), h('h1', null, 'Revise'), pressable(h('button', { class: 'round-btn', 'aria-label': 'Add topic', on: { click: () => push({ name: 'edit' }) } }, icon('plus')), { grow: 1.14 })), tabs.el, body) };
}
const addButton = (): HTMLElement => pressable(h('button', { class: 'cta', on: { click: () => push({ name: 'edit' }) } }, 'Add a topic'));
const empty = (title: string, text: string, action?: HTMLElement): HTMLElement => h('section', { class: 'empty small' }, new Bead(action ? 'calm' : 'happy', 'rev').el, h('h2', null, title), h('p', null, text), action);

// ---- Today ----
function todayView(): HTMLElement[] {
  const r = revision(), now = today(), cards = R.dueCards(r, now), due = cards.flatMap((c) => c.topics).sort((a, b) => (a.nextDue < b.nextDue ? -1 : a.nextDue > b.nextDue ? 1 : 0)), done = R.revisedOn(r, now);
  if (!r.topics.some((t) => !t.archived)) return [empty('Nothing to revise yet', 'Add a topic on the day you finish it. Reckon plans every revision after that.', addButton())];
  const out: HTMLElement[] = [];
  if (due.length || done) out.push(hero(due, done));
  if (!due.length) {
    const next = r.topics.filter((t) => !t.archived).map((t) => t.nextDue).sort()[0];
    out.push(empty(done ? 'All done for today' : 'Nothing due today', `The next revision is ${shortDay(next)}.`));
  }
  return [...out, ...cards.map(dueCard)];
}
/** The same tube as on Home: it turns green when today's revisions are finished. */
function hero(due: R.Topic[], done: number): HTMLElement {
  const card = h('section', { class: 'today' }), total = done + due.length, tube = new Tube({ value: done / total, glow: card });
  const up = h('div', { class: 'upnext' });
  const show = (): void => {
    const t = due[kept.up % due.length];
    up.replaceChildren(h('button', { class: 'upnext-text', on: { click: () => push({ name: 'topic', id: t.id }) } }, h('small', null, 'Up next'), h('b', null, t.name), h('span', null, R.contextLine(t) || status(t))),
      pressable(h('button', { class: 'upnext-go', on: { click: () => reviseWithUndo([t.id]) } }, 'Mark revised')));
    if (due.length > 1) up.append(pressable(h('button', { class: 'round-btn small', 'aria-label': 'Skip to the next due topic', on: { click: () => { kept.up = (kept.up + 1) % due.length; show(); animate(up, [{ opacity: 0, transform: 'translateX(22px)' }, { opacity: 1, transform: 'none' }], { ease: EASE.snap, fill: 'none' }); } } }, icon('next')), { grow: 1.12 }));
  };
  if (due.length) show();
  add(card, [h('div', { class: 'today-glow' }), h('div', { class: 'today-body' }, h('div', { class: 'rev-count' }, h('h2', null, due.length ? `${due.length} to revise` : 'All revised'), h('span', { class: 'num' }, `${done} done today`)), tube.el, due.length > 0 && up)]);
  return card;
}
function dueCard(c: R.DueCard): HTMLElement {
  const many = c.topics.length > 1, list = h('div', { class: 'due-list' }, c.topics.map((t) => h('div', { class: 'row' },
    h('button', { class: 'row-text', on: { click: () => push({ name: 'topic', id: t.id }) } }, h('b', null, t.name), h('small', null, `Revision ${t.totalRevisions + 1}, ${status(t).toLowerCase()}`)),
    pressable(h('button', { class: 'tick', 'aria-label': `Mark ${t.name} as revised`, on: { click: () => reviseWithUndo([t.id], many ? undefined : el) } }, icon('check')), { grow: 1.14 }))));
  const head = h('button', { class: 'due-head', 'aria-expanded': String(kept.open.has(c.key)), on: { click: () => { const open = !kept.open.has(c.key); if (open) kept.open.add(c.key); else kept.open.delete(c.key); head.setAttribute('aria-expanded', String(open)); list.hidden = !open; if (open) animate(list, [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { ease: EASE.snap, fill: 'none' }); } } },
    h('span', { class: `badge${c.overdue ? ' late' : ''}` }, c.overdue ? 'Overdue' : 'Revision pending'), h('b', null, c.title), h('span', { class: 'due-where' }, [c.chapter, c.subject].filter((s) => s !== c.title).join(' · ')), icon('next'));
  list.hidden = !kept.open.has(c.key);
  const el = h('section', { class: 'panel  card due' }, head, list, pressable(h('button', { class: 'cta slim', on: { click: () => reviseWithUndo(c.topics.map((t) => t.id), el) } }, many ? 'Mark all revised' : 'Mark as revised'), { grow: 1.02 }));
  return el;
}

// ---- Topics ----
export const topicRow = (t: R.Topic, withPlace = false): HTMLElement => h('button', { class: 'row', on: { click: () => push({ name: 'topic', id: t.id }) } },
  h('span', { class: 'row-text' }, h('b', null, t.name), withPlace && R.contextLine(t) && h('small', null, R.contextLine(t))), h('span', { class: `row-value${!t.archived && R.overdueBy(t, today()) ? ' late' : ''}` }, status(t)), icon('next'));

function topicsView(): HTMLElement[] {
  const all = revision().topics, results = h('div');
  if (!all.length) return [empty('No topics yet', 'Everything you add is sorted by subject and chapter here.', addButton())];
  const archived = all.filter((t) => t.archived);
  if (!archived.length) kept.archived = false;
  const field = h('input', { type: 'search', placeholder: 'Search topics and notes', 'aria-label': 'Search topics and notes', enterkeyhint: 'search', value: kept.query, on: { input: () => { kept.query = field.value; draw(); } } });
  const draw = (): void => {
    const pool = all.filter((t) => t.archived === kept.archived);
    if (kept.query.trim()) { const found = R.search(pool, kept.query); results.replaceChildren(found.length ? h('div', { class: 'list  card' }, found.map((t) => topicRow(t, true))) : h('p', { class: 'fine' }, `No topic matches “${kept.query.trim()}”.`)); return; }
    results.replaceChildren(...R.groupBy(pool, 'subject').map(subjectCard), ...(archived.length ? [h('button', { class: 'text-btn', on: { click: () => { kept.archived = !kept.archived; draw(); } } }, kept.archived ? 'Back to active topics' : `Archived topics (${archived.length})`)] : []));
    if (kept.archived) results.prepend(h('h2', { class: 'rev-title' }, 'Archived'));
  };
  draw();
  return [h('label', { class: 'search  card' }, icon('search'), field), results];
}
function subjectCard(s: R.Group): HTMLElement {
  const chapters = R.groupBy(s.topics, 'chapter'), due = s.topics.filter((t) => R.isDue(t, today())).length, id = `s:${s.key}:${kept.archived}`;
  const list = h('div', { class: 'subject-list' }, chapters.map((c) => [h('h3', null, c.name), c.topics.map((t) => topicRow(t))])), open = (): boolean => kept.open.has(id);
  const head = h('button', { class: 'due-head', 'aria-expanded': String(open()), on: { click: () => { if (open()) kept.open.delete(id); else kept.open.add(id); list.hidden = !open(); head.setAttribute('aria-expanded', String(open())); } } },
    h('b', null, s.name), h('span', { class: 'due-where' }, `${plural(chapters.length, 'chapter')}, ${plural(s.topics.length, 'topic')}`), due > 0 && h('span', { class: 'badge side' }, `${due} due`), icon('next'));
  list.hidden = !open();
  return h('section', { class: 'panel  card due' }, head, list);
}

// ---- Calendar ----
function calendarView(): HTMLElement[] {
  const now = today(), byDay = new Map<DayKey, R.Topic[]>();
  // Anything overdue is waiting today, so it is shown today.
  for (const t of revision().topics) if (!t.archived) { const d = t.nextDue < now ? now : t.nextDue; byDay.set(d, [...(byDay.get(d) ?? []), t]); }
  kept.month ||= now.slice(0, 7); kept.day ||= now;
  if (kept.month < now.slice(0, 7)) { kept.month = now.slice(0, 7); kept.day = now; }
  const name = h('h2', { 'aria-live': 'polite' }), grid = h('div', { class: 'cal-grid' }), list = h('div');
  const move = (by: number) => (): void => { const d = toDate(`${kept.month}-01`); d.setMonth(d.getMonth() + by); kept.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; draw(); };
  const older = pressable(h('button', { class: 'round-btn small', 'aria-label': 'Earlier month', on: { click: move(-1) } }, icon('back'))), newer = pressable(h('button', { class: 'round-btn small', 'aria-label': 'Later month', on: { click: move(1) } }, icon('next')));
  function draw(): void {
    const [y, m] = kept.month.split('-').map(Number);
    name.textContent = monthName.format(new Date(y, m - 1, 1)); older.disabled = kept.month <= now.slice(0, 7);
    grid.replaceChildren(...['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('span', { class: 'cal-head', 'aria-hidden': 'true' }, d)), ...monthGrid(y, m - 1).map((k) => {
      const n = k ? byDay.get(k)?.length ?? 0 : 0;
      return k ? h('button', { class: `cal-day rev-day${k === kept.day ? ' picked' : ''}${k === now ? ' is-today' : ''}`, disabled: k < now, 'aria-label': `${longDay(k)}: ${n ? `${n} due` : 'nothing due'}`, on: { click: () => { kept.day = k; draw(); } } }, h('span', { class: 'num' }, toDate(k).getDate()), n > 0 && h('i', { class: 'num' }, n)) : h('span');
    }));
    const due = [...(byDay.get(kept.day) ?? [])].sort((p, q) => R.natural(p.subject + p.chapter + p.name, q.subject + q.chapter + q.name));
    list.replaceChildren(h('h2', { class: 'rev-title' }, kept.day === now ? 'Due today' : longDay(kept.day)), due.length ? h('div', { class: 'list  card' }, due.map((t) => topicRow(t, true))) : h('p', { class: 'fine' }, 'Nothing is due on this day.'));
  }
  draw();
  return [h('section', { class: 'panel  card cal' }, h('div', { class: 'panel-head' }, name, h('span', { class: 'cal-nav' }, older, newer)), grid), list];
}
