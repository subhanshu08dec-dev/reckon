import { addDays, dayKey, monthGrid, toDate, weekday, type DayKey } from '../core/dates.ts';
import * as F from '../core/focus.ts';
import { currentStreak, longestStreak } from '../core/progress.ts';
import { back, type Screen } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { focus } from '../services/focus.ts';
import { store } from '../services/store.ts';
import { Bead } from '../ui/bead.ts';
import { Chart, type ChartData } from '../ui/chart.ts';
import { h, percent, plural, svg } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { segment } from '../ui/lens.ts';
import { animate, burst, EASE } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { openSheet, toast } from '../ui/sheet.ts';
import { Tube } from '../ui/tube.ts';
import { longDay } from '../ui/week.ts';
import { friendsView } from './friends.ts';

export const KIND_NAME: Record<F.Kind, string> = { study: 'Study', practice: 'Practice' };
export const KIND_ICON = { study: 'book', practice: 'pencil' } as const;
/** What a screen part needs while it is shown. */
export interface View { el: HTMLElement[]; tick?: () => void; stop?: () => void }

const kept = { view: 0, kind: 'study' as F.Kind, heat: 0, graph: 0 };
const today = (): DayKey => dayKey(new Date());
const digits = (ms: number): string => { const s = Math.floor(ms / 1000), two = (n: number): string => String(n).padStart(2, '0'); return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`; };

export function focusScreen(): Screen {
  let view: View = { el: [] };
  const hold = h('div', { class: 'focus-body' }), makers = [timerView, dashboardView, friendsView];
  const show = (): void => { view.stop?.(); view = makers[kept.view](); hold.replaceChildren(...view.el); };
  const pick = segment('View', ['Timer', 'Dashboard', 'Friends'], kept.view, (i) => { kept.view = i; show(); animate(hold, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out', fill: 'none' }); });
  pick.el.classList.add('wide');
  show();
  const beat = window.setInterval(() => view.tick?.(), 500);
  return {
    el: h('main', { class: 'page focus' }, h('header', { class: 'top' }, pressable(h('button', { class: 'round-btn', 'aria-label': 'Back', on: { click: back } }, icon('back')), { grow: 1.14 }), h('h1', null, 'Focus'),
      pressable(h('button', { class: 'round-btn', 'aria-label': 'Daily goals', on: { click: openGoals } }, icon('settings')), { grow: 1.14 })), pick.el, hold),
    leave: () => { clearInterval(beat); view.stop?.(); },
  };
}

function openGoals(): void {
  const goals = { ...store.data.focus.goals };
  const row = (k: F.Kind): HTMLElement => {
    const roll = new Roll(F.mins(goals[k]), 'num');
    return h('div', { class: 'goal-set', 'data-kind': k }, h('p', null, h('i', { class: 'kind-dot' }, icon(KIND_ICON[k])), h('b', null, KIND_NAME[k]), roll.el),
      new Tube({ value: goals[k], tint: true, input: { label: `${KIND_NAME[k]} goal`, min: 15, max: 720, step: 15, text: (v) => F.mins(v), onInput: (v) => { goals[k] = v; roll.set(F.mins(v)); } } }).el);
  };
  openSheet('Daily goals', (close) => [row('study'), row('practice'), h('p', { class: 'sheet-text' }, 'A day is complete when both goals are met. Earlier days keep the goals they had.'),
    pressable(h('button', { class: 'cta', on: { click: () => { focus.setGoals(goals); close(); toast('Goals saved'); } } }, 'Save goals'), { grow: 1.02 })]);
}

// ---- Timer ----
const R = 104, ROUND = 2 * Math.PI * R;
const PROP = {
  study: '<g stroke-linejoin="round"><path d="M80 112C68 103 48 101 30 104V74c18-3 38-1 50 8 12-9 32-11 50-8v30c-18-3-38-1-50 8Z" fill="#0c5b3e"/><path d="M80 106C69 98 51 96 35 98V71c17-2 34 0 45 8 11-8 28-10 45-8v27c-16-2-34 0-45 8Z" fill="#fff"/><path d="M80 79v27" stroke="#c9d6cf" stroke-width="2.500"/><path d="M43 79c10-1 20 1 28 5M43 87c10-1 20 1 28 5M117 79c-10-1-20 1-28 5M117 87c-10-1-20 1-28 5" stroke="#b9c9c1" stroke-width="2.500" fill="none" stroke-linecap="round"/></g>',
  practice: '<rect x="32" y="84" width="96" height="34" rx="7" fill="#0b4aa3"/><rect x="36" y="80" width="88" height="32" rx="5" fill="#fff"/><path d="M46 91h12M52 85v12M66 91h12M94 87l8 8M102 87l-8 8" stroke="#9db7dc" stroke-width="3.200" stroke-linecap="round"/><g class="pencil"><path d="m92 104 4-14 26-32 10 8-26 32Z" fill="#ffc531"/><path d="m92 104 4-14 10 8Z" fill="#ffe6bd"/><path d="m92 104 1.600-5.500 4 3.200Z" fill="#2b2b2e"/><path d="m122 58 5-6 10 8-5 6Z" fill="#ff7d92"/></g>',
};
function timerView(): View {
  const l0 = focus.live;
  if (l0) kept.kind = l0.kind;
  let kind = kept.kind, won = false;
  const bead = new Bead('calm', 'mix'), prop = h('div', { class: 'dial-prop' });
  const ring = svg(`<svg class="dial-ring" viewBox="0 0 240 240" aria-hidden="true"><circle cx="120" cy="120" r="${R}" class="ring-track"/><circle cx="120" cy="120" r="${R}" class="ring-fill" stroke-dasharray="${ROUND}" transform="rotate(-90 120 120)"/></svg>`), arc = ring.querySelector<SVGCircleElement>('.ring-fill')!;
  const time = h('div', { class: 'dial-time num', role: 'timer' }), say = h('p', { class: 'dial-say num' });
  const go = pressable(h('button', { class: 'cta focus-go', on: { click: begin } }), { grow: 1.03 });
  const hold = pressable(h('button', { class: 'round-btn on-color big', on: { click: () => { if (focus.live?.since) focus.pause(); else { focus.resume(); offerBubble(); } } } }), { grow: 1.12 });
  const run = h('div', { class: 'focus-controls' }, labelled(pressable(h('button', { class: 'round-btn on-color', 'aria-label': 'Delete this session', on: { click: askDrop } }, icon('trash')), { grow: 1.12 }), 'Delete'), hold,
    labelled(pressable(h('button', { class: 'round-btn on-color', 'aria-label': 'Finish and save', on: { click: finish } }, icon('check')), { grow: 1.12 }), 'Save'));
  const stage = h('section', { class: 'focus-stage' }, h('div', { class: 'motes', 'aria-hidden': 'true' }, Array.from({ length: 9 }, (_, i) => h('i', { style: { '--x': `${(i * 37 + 9) % 96}%`, '--d': `${-i * 1.7}s`, '--s': `${3 + (i % 3) * 1.6}px` } }))),
    h('div', { class: 'dial' }, h('i', { class: 'dial-halo' }), ring, h('div', { class: 'dial-in' }, h('div', { class: 'dial-bead' }, bead.el, prop), time, say)), h('div', { class: 'focus-foot' }, go, run));

  const cards = F.KINDS.map((k) => {
    const done = h('b', { class: 'num' }), of = h('small', { class: 'num' }), bar = h('i');
    const el = pressable(h('button', { class: 'goal-card  card', 'data-kind': k, on: { click: () => choose(k) } }, h('span', { class: 'goal-top' }, h('i', { class: 'kind-dot' }, icon(KIND_ICON[k])), h('span', null, KIND_NAME[k])), done, of, h('span', { class: 'meter' }, bar)), { grow: 1.03 });
    return { k, el, draw: (d: F.FocusDay): void => { done.textContent = F.hm(d[k]); of.textContent = d[k] >= d.goals[k] * 60_000 ? `Goal of ${F.mins(d.goals[k])} reached` : `of ${F.mins(d.goals[k])}`; bar.style.width = percent(Math.min(1, d[k] / (d.goals[k] * 60_000 || 1))); el.classList.toggle('is-done', d[k] >= d.goals[k] * 60_000); } };
  });
  const list = h('div');
  const off = focus.subscribe(state);
  state(); won = reached();

  return { el: [stage, h('div', { class: 'goal-cards' }, cards.map((c) => c.el)), list], tick, stop: off };

  function labelled(b: HTMLElement, text: string): HTMLElement { return h('div', { class: 'under' }, b, h('span', { 'aria-hidden': 'true' }, text)); }
  function day(): F.FocusDay { return focus.days()[today()] ?? F.focusDay(store.data.focus, today()); }
  function reached(): boolean { const d = day(); return d[kind] >= d.goals[kind] * 60_000; }
  function choose(k: F.Kind): void {
    if (k === kind) return;
    if (focus.live) { toast(`Save your ${KIND_NAME[kind].toLowerCase()} session first, then switch.`); return; }
    kind = kept.kind = k; won = reached();
    state();
    animate(bead.el.parentElement!, [{ transform: 'scale(.8) translateY(8px)' }, { transform: 'none' }], { ease: EASE.pop, fill: 'none' });
  }
  /** Everything that changes when a session starts, pauses or ends. */
  function state(): void {
    const l = focus.live, now = l ? (l.since ? 'running' : 'paused') : 'ready';
    if (l && l.kind !== kind) kind = kept.kind = l.kind;
    stage.dataset.state = now; stage.dataset.kind = kind;
    prop.replaceChildren(svg(`<svg viewBox="0 0 160 132" aria-hidden="true">${PROP[kind]}</svg>`));
    bead.mood(now === 'paused' ? 'asleep' : reached() ? 'happy' : 'calm');
    go.replaceChildren(icon('play'), `Start ${KIND_NAME[kind].toLowerCase()}`);
    go.hidden = !!l; run.hidden = !l;
    hold.replaceChildren(icon(now === 'paused' ? 'play' : 'pause')); hold.setAttribute('aria-label', now === 'paused' ? 'Continue' : 'Pause');
    for (const c of cards) c.el.setAttribute('aria-pressed', String(c.k === kind));
    sessions();
    tick();
  }
  function tick(): void {
    const l = focus.live, d = day(), text = digits(l ? F.liveMs(l, Date.now()) : 0), share = Math.min(1, d[kind] / (d.goals[kind] * 60_000 || 1));
    if (time.textContent !== text) time.textContent = text;
    time.classList.toggle('long', text.length > 5);
    const line = l && !l.since ? 'Paused' : `${F.hm(d[kind])} of ${F.mins(d.goals[kind])} today`;
    if (say.textContent !== line) say.textContent = line;
    arc.style.strokeDashoffset = String(ROUND * (1 - share)); arc.style.opacity = share > 0 ? '1' : '0';
    for (const c of cards) c.draw(d);
    if (!won && share >= 1) {
      won = true;
      bead.mood('happy'); bead.hop(30); feedback.finish();
      const r = stage.getBoundingClientRect();
      burst(stage, { x: r.width / 2, y: 160, count: 26, colors: ['#fff', '#b9f5cf', '#ffe27a'], spread: 200, size: 7 });
      toast(d.done ? 'Both goals reached. This day is complete.' : `${KIND_NAME[kind]} goal reached for today`);
    }
  }
  function begin(): void { feedback.tap(); focus.start(kind); bead.hop(18); offerBubble(); }
  function finish(): void {
    const l = focus.live;
    if (!l) return;
    const ms = F.liveMs(l, Date.now()), undo = focus.finish();
    feedback.right(4); bead.mood('happy'); bead.hop(26);
    toast(`${F.hm(ms)} saved to ${KIND_NAME[l.kind]}`, undo ? { label: 'Undo', run: undo } : undefined, 5000);
  }
  function askDrop(): void {
    const l = focus.live;
    if (!l) return;
    openSheet('Delete this session?', (close) => [h('p', { class: 'sheet-text' }, `${F.hm(F.liveMs(l, Date.now()))} of ${KIND_NAME[l.kind].toLowerCase()} will not be saved. This can’t be undone.`),
      pressable(h('button', { class: 'cta red', on: { click: () => { close(); focus.drop(); toast('Session deleted'); } } }, 'Delete session')), pressable(h('button', { class: 'cta quiet', on: { click: close } }, 'Keep it'))]);
  }
  function sessions(): void {
    const k = today(), all = store.data.focus.sessions.filter((s) => s.by[k]);
    list.replaceChildren(...(all.length ? [h('h2', { class: 'focus-h' }, 'Today’s sessions'), h('div', { class: 'list  card' }, all.map((s) => h('div', { class: 'row', 'data-kind': s.kind }, h('i', { class: 'kind-dot' }, icon(KIND_ICON[s.kind])), h('span', { class: 'row-text' }, h('b', null, KIND_NAME[s.kind]), h('small', null, clockTime.format(new Date(s.id)))), h('b', { class: 'num' }, F.hm(s.by[k])),
      pressable(h('button', { class: 'row-act', 'aria-label': `Delete ${KIND_NAME[s.kind]} session, ${F.hm(s.by[k])}`, on: { click: () => { const undo = focus.remove(s.id); toast('Session deleted', { label: 'Undo', run: undo }, 5000); } } }, icon('trash')), { grow: 1.12 }))))] : []));
  }
}
const clockTime = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Once per start of the app at most: the bubble needs a permission only the person can give. */
let offered = false;
function offerBubble(): void {
  if (offered || !window.Shell?.canFloat || window.Shell.canFloat()) return;
  offered = true;
  try { if (localStorage.getItem('reckon.nobubble')) return; } catch { /* storage is blocked */ }
  openSheet('Show the timer over other apps?', (close) => [h('p', { class: 'sheet-text' }, 'A small bubble shows your focus time while you use other apps. Tap it to pause or to come back here. Turn on “Reckon” on the next screen.'),
    h('p', { class: 'control-note' }, 'If Android calls it a restricted setting: open App info for Reckon, tap the three dots and allow restricted settings, then try again.'),
    pressable(h('button', { class: 'cta', on: { click: () => { close(); window.Shell!.fix('float'); } } }, 'Turn it on')), pressable(h('button', { class: 'cta quiet', on: { click: () => { try { localStorage.setItem('reckon.nobubble', '1'); } catch { /* storage is blocked */ } close(); } } }, 'Not now'))]);
}

// ---- Dashboard ----
const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }), shortMonth = new Intl.DateTimeFormat('en-IN', { month: 'short' }), narrow = new Intl.DateTimeFormat('en-IN', { weekday: 'narrow' });
function dashboardView(): View {
  const el = h('div');
  const draw = (): void => {
    const days = focus.days(), k = today(), now = currentStreak(days, k), done = days[k]?.done, d = days[k] ?? F.focusDay(store.data.focus, k), left = F.KINDS.filter((x) => d[x] < d.goals[x] * 60_000).map((x) => `${F.hm(Math.ceil((d.goals[x] * 60_000 - d[x]) / 60_000) * 60_000)} of ${KIND_NAME[x].toLowerCase()}`);
    const cell = (value: string, name: string): HTMLElement => h('div', { class: 'card' }, h('b', { class: 'num' }, value), h('span', null, name));
    el.replaceChildren(
      h('section', { class: `focus-streak${done ? ' is-lit' : ''}` }, h('div', null, h('p', { class: 'num' }, now), h('h2', null, 'day focus streak'), h('small', null, done ? 'Today is complete. Well done.' : `${left.join(' and ')} left today`)), new Bead(done ? 'happy' : now ? 'calm' : 'asleep', 'mix').el),
      h('div', { class: 'focus-facts' }, cell(plural(longestStreak(days), 'day'), 'longest streak'), cell(String(Object.values(days).filter((x) => x.done).length), 'successful days'),
        cell(Math.floor(F.totalMs(days) / 60_000).toLocaleString('en-IN'), 'total focus minutes'), cell(percent(F.averageCompletion(days, k)), 'avg. completion')),
      heatCard(days, k), graphCard(days, k));
  };
  draw();
  return { el: [el], stop: focus.subscribe(draw) };
}
function heatCard(days: F.Focus['days'], now: DayKey): HTMLElement {
  const body = h('div'), detail = h('p', { class: 'cal-detail', 'aria-live': 'polite' });
  let [y, m] = now.split('-').map(Number);
  const first = Object.keys(days).sort()[0] ?? now;
  const about = (k: DayKey): string => { const d = days[k]; return d ? `${longDay(k)}: ${F.hm(d.study)} study, ${F.hm(d.practice)} practice, ${percent(F.completion(d))} done` : `${longDay(k)}: no focus time`; };
  const tap = (k: DayKey) => ({ click: (e: Event): void => { body.querySelector('.picked')?.classList.remove('picked'); (e.currentTarget as HTMLElement).classList.add('picked'); detail.textContent = about(k); } });
  const cell = (k: DayKey, number: boolean): HTMLElement => h('button', { class: `heat heat-${F.heat(days[k])}${k === now ? ' is-today' : ''}`, disabled: k > now, 'aria-label': `${about(k)}${days[k]?.done ? ', completed' : ''}`, on: tap(k) }, number && h('span', { class: 'num' }, toDate(k).getDate()), days[k]?.done && h('i'));
  const name = h('h3', { 'aria-live': 'polite' }), move = (by: number) => (): void => { const d = new Date(y, m - 1 + by, 1); y = d.getFullYear(); m = d.getMonth() + 1; draw(); };
  const older = pressable(h('button', { class: 'round-btn small', 'aria-label': 'Earlier month', on: { click: move(-1) } }, icon('back'))), newer = pressable(h('button', { class: 'round-btn small', 'aria-label': 'Later month', on: { click: move(1) } }, icon('next')));
  function month(): HTMLElement[] {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    name.textContent = monthName.format(new Date(y, m - 1, 1)); older.disabled = key <= first.slice(0, 7); newer.disabled = key >= now.slice(0, 7);
    return [h('div', { class: 'panel-head heat-head' }, name, h('span', { class: 'cal-nav' }, older, newer)),
      h('div', { class: 'heat-month' }, ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('span', { class: 'cal-head', 'aria-hidden': 'true' }, d)), monthGrid(y, m - 1).map((k) => (k ? cell(k, true) : h('span'))))];
  }
  /** Half a year: one column a week. */
  function halfYear(): HTMLElement[] {
    const weeks = 26, start = addDays(now, -weekday(now) - (weeks - 1) * 7), names: HTMLElement[] = [], cols: HTMLElement[] = [];
    let last = '';
    for (let w = 0; w < weeks; w++) {
      const from = addDays(start, w * 7), mon = from.slice(0, 7);
      if (mon !== last && w < weeks - 1) names.push(h('span', { style: { 'grid-column': `${w + 1} / span 3` } }, w === 0 && toDate(from).getDate() > 14 ? '' : shortMonth.format(toDate(from))));
      last = mon;
      for (let i = 0; i < 7; i++) cols.push(cell(addDays(from, i), false));
    }
    return [h('div', { class: 'heat-names', 'aria-hidden': 'true' }, names), h('div', { class: 'heat-year' }, cols)];
  }
  const draw = (): void => { body.replaceChildren(...(kept.heat ? halfYear() : month())); detail.textContent = about(now); };
  const pick = segment('Heat map', ['Month', '6 months'], kept.heat, (i) => { kept.heat = i; draw(); });
  draw();
  return h('section', { class: 'panel  card' }, h('div', { class: 'panel-head' }, h('h2', null, 'Heat map'), pick.el), body, detail,
    h('div', { class: 'heat-key', 'aria-hidden': 'true' }, h('span', null, h('i', { class: 'heat heat-1' }), 'Under half'), h('span', null, h('i', { class: 'heat heat-2' }), 'Over half'), h('span', null, h('i', { class: 'heat heat-3' }, h('i')), 'Completed')));
}
function graphCard(days: F.Focus['days'], now: DayKey): HTMLElement {
  const keys = Array.from({ length: 7 }, (_, i) => addDays(now, i - 6));
  const data = (i: number): ChartData => {
    const of = (k: DayKey): number => { const d = days[k]; return d ? (i === 1 ? d.study : i === 2 ? d.practice : d.study + d.practice) / 60_000 : 0; }, values = keys.map(of), top = Math.max(2, Math.ceil(Math.max(...values) / 120) * 2) * 60;
    return { kind: 'bars', name: 'Focus time a day', points: keys.map((k, j) => ({ tick: narrow.format(toDate(k)), label: k === now ? 'Today' : longDay(k), value: values[j] || null })), text: (v) => F.mins(v), mark: (v) => `${v / 60}h`, range: [0, top], empty: 'No focus', side: [F.mins(values.reduce((a, b) => a + b, 0)), 'in 7 days'] };
  };
  const chart = new Chart(data(kept.graph)), paint = (): void => { chart.el.dataset.kindof = ['all', 'study', 'practice'][kept.graph]; };
  const pick = segment('Show', ['Both', 'Study', 'Practice'], kept.graph, (i) => { kept.graph = i; paint(); chart.show(data(i)); });
  pick.el.classList.add('wide');
  paint();
  return h('section', { class: 'panel  card graph-card' }, h('h2', null, 'Last 7 days'), pick.el, chart.el);
}
