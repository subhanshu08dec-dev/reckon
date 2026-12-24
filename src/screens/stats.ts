import { addDays, dayKey, toDate } from '../core/dates.ts';
import { accuracy, emptyDay, pace, totals, type DayRecord, type SessionRecord } from '../core/progress.ts';
import { isDue, isLifetime, KIND, revisionStreak, weekly } from '../core/revision.ts';
import { OPS, OP_INFO } from '../core/types.ts';
import { openTab, push, type Screen } from '../router.ts';
import { store } from '../services/store.ts';
import { Bead } from '../ui/bead.ts';
import { h, percent, plural, seconds } from '../ui/dom.ts';
import { icon, sign } from '../ui/icons.ts';
import { segment } from '../ui/lens.ts';
import { animate, EASE } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { longDay } from '../ui/week.ts';

const DAYS = 14, PAGE = 8;
const shortDay = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const timeOf = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

let view = 0;
export function statsScreen(): Screen {
  const pages = [practiceStats, revisionStats], hold = h('div'), pick = segment('Stats for', ['Practice', 'Revision'], view, (i) => { view = i; hold.replaceChildren(...pages[i]()); });
  pick.el.classList.add('wide');
  hold.append(...pages[view]());
  return { el: h('main', { class: 'page stats' }, h('header', { class: 'top' }, h('h1', null, 'Stats')), h('div', { class: 'stats-pick' }, pick.el), hold) };
}
function revisionStats(): HTMLElement[] {
  const r = store.data.revision, now = dayKey(new Date()), active = r.topics.filter((t) => !t.archived), weeks = weekly(r, now), top = Math.max(5, ...weeks.map((w) => w.count));
  if (!r.topics.length) return [h('section', { class: 'empty' }, new Bead('asleep', 'rev').el, h('h2', null, 'Nothing to show yet'), h('p', null, 'Add a topic to revise and your progress appears here.'), pressable(h('button', { class: 'cta', on: { click: () => push({ name: 'revise' }) } }, 'Open Revise')))];
  const cell = (n: number, name: string): HTMLElement => h('div', null, h('b', { class: 'num' }, n), h('span', null, name)), read = h('p', { class: 'chart-read', 'aria-live': 'polite' });
  const bars = weeks.map((w, i) => h('button', { class: `bar${w.count ? '' : ' none'}`, 'aria-label': `Week of ${longDay(w.from)}`, on: { click: () => choose(i), focus: () => choose(i) } }, h('i', { style: { height: `${w.count ? Math.max(4, (w.count / top) * 100) : 0}%` } })));
  const choose = (i: number): void => { bars.forEach((b, j) => b.classList.toggle('on', i === j)); read.replaceChildren(h('b', { class: 'num' }, plural(weeks[i].count, 'revision')), h('span', null, i === weeks.length - 1 ? 'This week' : `Week of ${shortDay.format(toDate(weeks[i].from))}`)); };
  choose(weeks.length - 1);
  return [h('section', { class: 'panel  card rev-facts' }, cell(active.length, 'active topics'), cell(r.logs.filter((l) => l.kind === KIND.revision).length, 'revisions done'), cell(revisionStreak(r, now), 'day streak'), cell(active.filter((t) => isDue(t, now)).length, 'pending now'), cell(active.filter(isLifetime).length, 'in lifetime mode')),
    h('section', { class: 'panel  card chart' }, h('h2', null, 'Revisions per week'), read, h('div', { class: 'chart-box' }, h('span', { class: 'chart-top num' }, top), h('div', { class: 'chart-plot', role: 'group', 'aria-label': 'Revisions per week, last 12 weeks', style: { 'grid-template-columns': 'repeat(12, 1fr)' } }, bars)), h('div', { class: 'chart-days', 'aria-hidden': 'true' }, h('span', null, shortDay.format(toDate(weeks[0].from))), h('span', null, 'This week')))];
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

type Metric = { name: string; of: (d: DayRecord) => number; text: (v: number) => string; top: (max: number) => number };
const METRICS: Metric[] = [
  { name: 'Questions', of: (d) => d.asked, text: (v) => plural(v, 'question'), top: (m) => Math.max(10, Math.ceil(m / 10) * 10) },
  { name: 'Accuracy', of: accuracy, text: (v) => `${percent(v)} right`, top: () => 1 },
  { name: 'Speed', of: pace, text: (v) => `${seconds(v)} per question`, top: (m) => Math.max(2000, Math.ceil(m / 1000) * 1000) },
];
/** The last two weeks, one bar a day. Tap a bar, or slide along them, to read it. */
function activity(): HTMLElement {
  const today = dayKey(new Date()), { days } = store.data.progress, keys = Array.from({ length: DAYS }, (_, i) => addDays(today, i - DAYS + 1));
  let metric = METRICS[0], at = Math.max(0, keys.findLastIndex((k) => days[k]?.asked));
  const read = h('p', { class: 'chart-read', 'aria-live': 'polite' }), plot = h('div', { class: 'chart-plot', role: 'group', 'aria-label': 'Daily activity, last 14 days' }), axis = h('span', { class: 'chart-top num' });
  const bars = keys.map((k, i) => h('button', { class: 'bar', 'aria-label': longDay(k), on: { click: () => choose(i), focus: () => choose(i) } }, h('i')));
  plot.append(...bars);
  function choose(i: number): void {
    at = i;
    const d = days[keys[i]] ?? emptyDay();
    bars.forEach((b, j) => b.classList.toggle('on', j === i));
    read.replaceChildren(h('b', { class: 'num' }, d.asked ? metric.text(metric.of(d)) : 'No practice'), h('span', null, keys[i] === today ? 'Today' : longDay(keys[i])));
  }
  function draw(): void {
    const values = keys.map((k) => metric.of(days[k] ?? emptyDay())), top = metric.top(Math.max(...values));
    axis.textContent = metric.text(top).replace(/ (questions?|right|per question)/, '');
    bars.forEach((b, i) => { (b.firstElementChild as HTMLElement).style.height = `${values[i] ? Math.max(4, (values[i] / top) * 100) : 0}%`; b.classList.toggle('none', !values[i]); });
    choose(at);
  }
  plot.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'mouse') { const r = plot.getBoundingClientRect(); const i = Math.floor(((e.clientX - r.left) / r.width) * DAYS); if (i >= 0 && i < DAYS && i !== at) choose(i); } });
  const pickMetric = segment('Show', METRICS.map((m) => m.name), 0, (i) => { metric = METRICS[i]; draw(); });
  pickMetric.el.classList.add('wide');
  draw();
  return h('section', { class: 'panel  card chart' }, h('h2', null, 'Daily activity'), pickMetric.el, read, h('div', { class: 'chart-box' }, axis, plot),
    h('div', { class: 'chart-days', 'aria-hidden': 'true' }, h('span', null, shortDay.format(toDate(keys[0]))), h('span', null, 'Today')));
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
