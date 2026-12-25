import { addDays, dayKey, toDate } from '../core/dates.ts';
import { accuracy, pace, totals, type DayRecord, type SessionRecord } from '../core/progress.ts';
import { isDue, isLifetime, KIND, revisionStreak, weekly } from '../core/revision.ts';
import { OPS, OP_INFO } from '../core/types.ts';
import { openTab, push, type Screen } from '../router.ts';
import { store } from '../services/store.ts';
import { Bead } from '../ui/bead.ts';
import { Chart, type ChartData, type Point } from '../ui/chart.ts';
import { h, percent, plural, seconds } from '../ui/dom.ts';
import { icon, sign } from '../ui/icons.ts';
import { segment } from '../ui/lens.ts';
import { animate, EASE } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { longDay } from '../ui/week.ts';

const DAYS = 7, PAGE = 8;
const shortDay = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const timeOf = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

let view = 0;
export function statsScreen(): Screen {
  const pages = [practiceStats, revisionStats], hold = h('div'), pick = segment('Stats for', ['Practice', 'Revision'], view, (i) => { view = i; hold.replaceChildren(...pages[i]()); animate(hold, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out', fill: 'none' }); });
  pick.el.classList.add('wide');
  hold.append(...pages[view]());
  return { nav: { title: 'Stats' }, el: h('main', { class: 'page stats' }, h('header', { class: 'top' }, h('h1', null, 'Stats')), h('div', { class: 'stats-pick' }, pick.el), hold) };
}
function revisionStats(): HTMLElement[] {
  const r = store.data.revision, now = dayKey(new Date()), active = r.topics.filter((t) => !t.archived), weeks = weekly(r, now, 8);
  if (!r.topics.length) return [h('section', { class: 'empty' }, new Bead('asleep', 'rev').el, h('h2', null, 'Nothing to show yet'), h('p', null, 'Add a topic to revise and your progress appears here.'), pressable(h('button', { class: 'cta', on: { click: () => push({ name: 'revise' }) } }, 'Open Revise')))];
  const cell = (n: number, name: string): HTMLElement => h('div', null, h('b', { class: 'num' }, n), h('span', null, name));
  const chart = new Chart({ kind: 'bars', name: 'Revisions per week, last 8 weeks', points: weeks.map((w, i) => ({ tick: i % 2 ? shortDay.format(toDate(w.from)) : '', label: i === weeks.length - 1 ? 'This week' : `Week of ${longDay(w.from)}`, value: w.count || null })),
    text: (v) => plural(v, 'revision'), mark: String, range: [0, niceTop(Math.max(...weeks.map((w) => w.count)), 2)], empty: 'No revisions', side: [String(weeks.reduce((n, w) => n + w.count, 0)), 'in 8 weeks'] });
  return [h('section', { class: 'panel  card rev-facts' }, cell(active.length, 'active topics'), cell(r.logs.filter((l) => l.kind === KIND.revision).length, 'revisions done'), cell(revisionStreak(r, now), 'day streak'), cell(active.filter((t) => isDue(t, now)).length, 'pending now'), cell(active.filter(isLifetime).length, 'in lifetime mode')),
    h('section', { class: 'panel  card' }, h('h2', null, 'Revisions per week'), chart.el)];
}
function practiceStats(): (HTMLElement | string)[] {
  const { ops, sessions, best } = store.data.progress, all = totals(ops), wrong = all.asked - all.correct;
  if (!all.asked) return [
      h('section', { class: 'empty' }, new Bead('asleep').el, h('h2', null, 'Nothing to show yet'),
        h('p', null, store.data.settings.track ? 'Finish a round and your accuracy, speed and history appear here.' : 'Tracking is off. Turn it on in Settings to build up your stats.'),
        pressable(h('button', { class: 'cta', on: { click: () => openTab(store.data.settings.track ? 'home' : 'settings') } }, store.data.settings.track ? 'Start practising' : 'Open Settings')))];

  const share = accuracy(all);
  return [
    h('section', { class: 'panel  card total' },
      h('div', { class: 'total-row' },
        h('div', null, h('b', { class: 'num big' }, all.asked.toLocaleString('en-IN')), h('span', null, 'questions answered')),
        h('div', { class: 'total-side' }, h('b', { class: 'num' }, percent(share)), h('span', null, 'accuracy'))),
      h('div', { class: 'split', role: 'img', 'aria-label': `${all.correct} correct, ${wrong} incorrect` }, h('i', { class: 'split-right', style: { 'flex-grow': all.correct } }), wrong > 0 && h('i', { class: 'split-wrong', style: { 'flex-grow': wrong } })),
      h('div', { class: 'split-key' },
        h('span', null, h('i', { class: 'key right' }, icon('check')), h('b', { class: 'num' }, all.correct.toLocaleString('en-IN')), ' correct'),
        h('span', null, h('i', { class: 'key wrong' }, icon('close')), h('b', { class: 'num' }, wrong.toLocaleString('en-IN')), ' incorrect')),
      h('p', { class: 'total-time' }, h('span', null, 'Average response time'), h('b', { class: 'num' }, seconds(pace(all))))),
    activity(),
    h('section', { class: 'panel  card' }, h('h2', null, 'By operation'), OPS.map((op) => {
      const t = ops[op], a = accuracy(t);
      return h('div', { class: 'op-row', 'data-op': op }, h('i', { class: 'op-dot' }, sign(op)),
        h('div', { class: 'op-main' }, h('div', null, h('b', null, OP_INFO[op].name), h('span', { class: 'num' }, t.asked ? percent(a) : 'Not yet')), h('div', { class: 'meter' }, h('i', { style: { width: percent(a) } })),
          h('small', { class: 'num' }, t.asked ? `${plural(t.asked, 'question')}, ${seconds(pace(t))} each` : 'No questions so far')));
    })),
    h('section', { class: 'panel  card' }, h('h2', null, 'Personal bests'), h('div', { class: 'bests' },
      bestItem('Best round', best.round ? `${best.round.correct}/${best.round.asked}` : null, best.round && roundName(best.round)),
      bestItem('Fastest round', best.fastest ? seconds(pace(best.fastest)) : null, best.fastest && roundName(best.fastest)),
      bestItem('Longest run', best.run ? String(best.run) : null, 'right in a row'))),
    history(sessions) || ''];
}

const bestItem = (name: string, value: string | null, note: string | null): HTMLElement =>
  h('div', null, h('span', null, name), h('b', { class: 'num' }, value ?? '–'), h('small', null, value ? note : 'After a full round'));
const roundName = (s: SessionRecord): string => (s.op === 'mix' ? 'Random round' : s.config ? `${s.config.a}-digit ${OP_INFO[s.op].sign} ${s.config.b}-digit` : OP_INFO[s.op].name);

const niceTop = (max: number, step: number): number => Math.max(step * 2, Math.ceil(max / (step * 2)) * step * 2);
const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'narrow' });
/** The last seven days. Tap a day, or slide along them, to read it. */
function activity(): HTMLElement {
  const today = dayKey(new Date()), { days } = store.data.progress, keys = Array.from({ length: DAYS }, (_, i) => addDays(today, i - DAYS + 1));
  const points = (of: (d: DayRecord) => number): Point[] => keys.map((k) => ({ tick: weekday.format(toDate(k)), label: k === today ? 'Today' : longDay(k), value: days[k]?.asked ? of(days[k]) : null }));
  const week = keys.reduce((t, k) => { const d = days[k]; return d ? { asked: t.asked + d.asked, correct: t.correct + d.correct, ms: t.ms + d.ms } : t; }, { asked: 0, correct: 0, ms: 0 }), any = week.asked > 0;
  const views: (() => ChartData)[] = [
    () => { const p = points((d) => d.asked); return { kind: 'bars', name: 'Questions a day', points: p, text: (v) => plural(v, 'question'), mark: String, range: [0, niceTop(Math.max(...p.map((x) => x.value ?? 0)), 10)], empty: 'No practice', side: [week.asked.toLocaleString('en-IN'), 'in 7 days'] }; },
    () => { const p = points(accuracy), low = Math.min(1, ...p.flatMap((x) => x.value ?? [])); return { kind: 'line', name: 'Accuracy a day', points: p, text: (v) => `${percent(v)} right`, mark: percent, range: [low >= 0.6 ? 0.5 : 0, 1], empty: 'No practice', side: any ? [percent(accuracy(week)), '7-day average'] : undefined }; },
    () => { const p = points(pace); return { kind: 'line', name: 'Seconds per question', points: p, text: (v) => `${seconds(v)} each`, mark: (v) => `${v / 1000}s`, range: [0, niceTop(Math.max(...p.map((x) => x.value ?? 0)), 1000)], empty: 'No practice', side: any ? [seconds(pace(week)), '7-day average'] : undefined }; },
  ];
  const chart = new Chart(views[0]()), pick = segment('Show', ['Questions', 'Accuracy', 'Speed'], 0, (i) => chart.show(views[i]()));
  pick.el.classList.add('wide');
  return h('section', { class: 'panel  card' }, h('h2', null, 'Last 7 days'), pick.el, chart.el);
}

function history(sessions: SessionRecord[]): HTMLElement | false {
  if (!sessions.length) return false;
  const list = h('div', { class: 'history' }), more = pressable(h('button', { class: 'cta quiet slim', on: { click: () => show() } }, 'Show earlier rounds'), { grow: 1.02 }), today = dayKey(new Date());
  let shown = 0;
  function show(): void {
    const next = sessions.slice(shown, shown + PAGE).map((s) => {
      const when = new Date(s.at), k = dayKey(when), date = k === today ? 'Today' : k === addDays(today, -1) ? 'Yesterday' : shortDay.format(when);
      return h('div', { class: 'row', 'data-op': s.op }, h('i', { class: 'op-dot' }, s.op === 'mix' ? icon('shuffle') : sign(s.op)),
        h('span', { class: 'row-text' }, h('b', null, roundName(s)), h('small', null, `${date}, ${timeOf.format(when)}${s.finished ? '' : ', stopped early'}`)),
        h('span', { class: 'row-score num' }, h('b', null, `${s.correct}/${s.asked}`), h('small', null, `${seconds(pace(s))} each`)));
    });
    list.append(...next);
    if (shown) next.forEach((r, i) => animate(r, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { ease: EASE.snap, delay: i * 25, fill: 'backwards' }));
    shown += next.length;
    more.hidden = shown >= sessions.length;
  }
  show();
  return h('section', { class: 'panel  card' }, h('h2', null, 'History'), list, more);
}
