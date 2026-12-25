import { addDays, dayKey, monthGrid, toDate, weekday, type DayKey } from '../core/dates.ts';
import * as F from '../core/focus.ts';
import { currentStreak, longestStreak } from '../core/progress.ts';
import { back, type Screen } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { focus } from '../services/focus.ts';
import { store } from '../services/store.ts';
import { Bead } from '../ui/bead.ts';
import { curve } from '../ui/chart.ts';
import { h, percent, plural, svg } from '../ui/dom.ts';
import { Fire } from '../ui/fire.ts';
import { Fuse } from '../ui/fuse.ts';
import { icon } from '../ui/icons.ts';
import { animate, burst } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { openSheet, toast } from '../ui/sheet.ts';
import { Tube } from '../ui/tube.ts';
import { longDay } from '../ui/week.ts';
import { friendsView } from './friends.ts';

/**
 * Focus. The idea: the character is made of ink and his hair is fire. Starting a session lights him, staying with it
 * makes him burn hotter, a pause leaves embers. Everything measured is a row of small marks that light up, like the
 * marks on an oven dial. Study burns violet, practice burns orange.
 */
export const KIND_NAME: Record<F.Kind, string> = { study: 'Study', practice: 'Practice' };
export const KIND_ICON = { study: 'book', practice: 'pencil' } as const;
/** What a screen part needs while it is shown. */
export interface View { el: HTMLElement[]; tick?: () => void; stop?: () => void }

/** The length that was set last, in minutes. 0 is no limit. */
const LENGTH = 'reckon.fuse', LENGTHS = [0, 25, 45, 60, 90];
const readLength = (): number => { try { return Math.min(180, Math.max(0, Math.round(Number(localStorage.getItem(LENGTH))) || 0)); } catch { return 0; } };
const kept = { view: 0, kind: 'study' as F.Kind, heat: 0 };
const today = (): DayKey => dayKey(new Date());
const two = (n: number): string => String(n).padStart(2, '0');
const digits = (ms: number): string => { const s = Math.floor(ms / 1000); return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`; };
const plain = (ms: number): string => { const m = Math.floor(ms / 60_000); return `${Math.floor(m / 60)}h ${two(m % 60)}m`; };

/** Large figures in which every digit has its own fixed place, so running time never wobbles. */
function setFigures(el: HTMLElement, text: string): void {
  if (el.dataset.text === text) return;
  el.dataset.text = text; el.setAttribute('aria-label', text);
  const have = [...el.children] as HTMLElement[];
  if (have.length !== text.length) el.replaceChildren(...[...text].map(() => h('i')));
  [...el.children].forEach((c, i) => { if (c.textContent !== text[i]) { c.textContent = text[i]; c.className = /\d/.test(text[i]) ? '' : text[i] === ':' ? 'colon' : text[i] === ' ' ? 'gap' : text[i] === ',' ? 'comma' : 'unit'; } });
}
/** A choice between words. The chosen one lights up, nothing slides. */
export function words(names: string[], at: number, choose: (i: number) => void, cls = ''): HTMLElement {
  const all = names.map((n, i) => h('button', { 'aria-pressed': String(i === at), on: { click: () => { if (all[i].getAttribute('aria-pressed') === 'true') return; all.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j))); feedback.tick(); choose(i); } } }, n));
  return h('div', { class: `words ${cls}`, role: 'group' }, all);
}
/** A row of marks, lit up to `share`. */
export const marks = (share: number, cls = ''): HTMLElement => h('span', { class: `marks ${cls}`, style: { '--p': percent(Math.min(1, share)) } }, h('i'));

export function focusScreen(): Screen {
  let view: View = { el: [] };
  const hold = h('div', { class: 'focus-body' }), makers = [timerView, dashboardView, friendsView];
  const show = (): void => { view.stop?.(); view = makers[kept.view](); hold.replaceChildren(...view.el); };
  const pick = words(['Timer', 'Progress', 'Friends'], kept.view, (i) => { kept.view = i; show(); animate(hold, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out', fill: 'none' }); }, 'focus-nav');
  show();
  const beat = window.setInterval(() => view.tick?.(), 250);
  return {
    el: h('main', { class: 'focus' }, h('header', { class: 'focus-top' }, h('button', { class: 'bare', 'aria-label': 'Back', on: { click: back } }, icon('back')), pick, h('button', { class: 'bare', 'aria-label': 'Daily goals', on: { click: openGoals } }, icon('settings'))), hold),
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
const N = 104, FROM = 140, SWEEP = 260;
const point = (deg: number, r: number): [number, number] => { const a = (deg * Math.PI) / 180; return [170 + Math.cos(a) * r, 170 + Math.sin(a) * r]; };
/** The dial: one mark for every hundredth of the goal, a longer one with a number for every hour. */
class Dial {
  readonly el = svg('<svg class="dial" viewBox="0 0 340 340" aria-hidden="true"><g class="dial-off"></g><g class="dial-lit"></g><g class="dial-hours"></g><circle class="dial-head" r="5"/></svg>');
  private lit = this.el.querySelector('.dial-lit')!; private head = this.el.querySelector<SVGElement>('.dial-head')!; private hours = this.el.querySelector('.dial-hours')!;
  private goal = 0; private shown = -1;
  constructor() {
    const mark = (i: number): string => { const a = FROM + (SWEEP * i) / (N - 1), [x, y] = point(a, 164), [u, v] = point(a, 151); return `<path d="M${x.toFixed(1)} ${y.toFixed(1)}L${u.toFixed(1)} ${v.toFixed(1)}"${i % 2 ? '' : ''} style="--i:${(i / N).toFixed(3)}"/>`; };
    const all = Array.from({ length: N }, (_, i) => mark(i)).join('');
    for (const g of ['.dial-off', '.dial-lit']) this.el.querySelector(g)!.append(...svg(`<svg>${all}</svg>`).childNodes);
  }
  set(share: number, goal: number): void {
    if (goal !== this.goal) {
      this.goal = goal;
      const every = goal > 480 ? 120 : 60, list: string[] = [];
      for (let m = every; m <= goal; m += every) { const [x, y] = point(FROM + (SWEEP * m) / goal, 134); list.push(`<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" data-at="${m / goal}">${m / 60}h</text>`); }
      this.hours.replaceChildren(...svg(`<svg>${list.join('')}</svg>`).childNodes);
      this.shown = -1;
    }
    const n = share <= 0 ? 0 : Math.max(1, Math.round(share * N));
    const [x, y] = point(FROM + SWEEP * share, 157.5);
    this.head.setAttribute('cx', x.toFixed(1)); this.head.setAttribute('cy', y.toFixed(1)); this.head.style.opacity = share > 0 && share < 1 ? '1' : '0';
    if (n === this.shown) return;
    [...this.lit.children].forEach((m, i) => m.classList.toggle('on', i < n));
    this.hours.querySelectorAll('text').forEach((t) => t.classList.toggle('on', Number(t.dataset.at) <= share + 0.001));
    this.shown = n;
  }
}

function timerView(): View {
  if (focus.live) kept.kind = focus.live.kind;
  let kind = kept.kind, won = false, length = readLength();
  const bead = new Bead('calm'), dial = new Dial(), fire = new Fire({ x: 0.5, y: 0.585, radius: 0.108 }, kind, 0);
  const time = h('div', { class: 'figures', role: 'timer' }), say = h('b'), next = h('span', { class: 'num' }), line = h('p', { class: 'focus-say' }, say, next);
  const go = pressable(h('button', { class: 'ignite', on: { click: begin } }), { grow: 1.03 });
  const hold = pressable(h('button', { class: 'hold', on: { click: () => { if (over()) { finish(); return; } feedback.tap(); if (focus.live?.since) focus.pause(); else { focus.resume(); fire.flare(); offerBubble(); } } } }), { grow: 1.04 });
  const right = pressable(h('button', { class: 'side-act', on: { click: () => { if (over()) { feedback.leap(); focus.extend(5); fire.flare(); } else finish(); } } }), { grow: 1.08 });
  const run = h('div', { class: 'focus-controls' }, pressable(h('button', { class: 'side-act', 'aria-label': 'Delete this session', on: { click: askDrop } }, icon('trash'), h('span', null, 'Delete')), { grow: 1.08 }), hold,
    right);
  const fuse = new Fuse(length, setLength), picks = LENGTHS.map((m) => h('button', { on: { click: () => fuse.to(m) } }, m ? `${m}m` : 'No limit')), fuseBox = h('section', { class: 'fuse-box' }, fuse.el, h('div', { class: 'words fuse-words', role: 'group', 'aria-label': 'Usual lengths' }, picks));
  const stage = h('section', { class: 'hearth' }, h('i', { class: 'hearth-floor' }), fire.el, dial.el, h('button', { class: 'hearth-bead', 'aria-label': 'Poke him', on: { click: () => { bead.hop(14); fire.flare(); feedback.tap(); } } }, bead.el), time, line);

  const lanes = F.KINDS.map((k) => {
    const done = h('b'), of = h('small', { class: 'num' }), bar = marks(0);
    const el = pressable(h('button', { class: 'lane goal-card', 'data-kind': k, on: { click: () => choose(k) } }, h('span', { class: 'lane-top' }, h('span', { class: 'lane-name' }, KIND_NAME[k]), done, of), bar), { grow: 1.02 });
    return { k, el, draw: (d: F.FocusDay): void => { const full = d[k] >= d.goals[k] * 60_000; done.textContent = F.hm(d[k]); of.textContent = full ? 'goal reached' : `of ${F.mins(d.goals[k])}`; bar.style.setProperty('--p', percent(Math.min(1, d[k] / (d.goals[k] * 60_000 || 1)))); el.classList.toggle('is-done', full); } };
  });
  const list = h('div'), wrap = h('div', { class: 'burn' }, stage, fuseBox, h('div', { class: 'focus-acts' }, go, run), h('div', { class: 'lanes' }, lanes.map((l) => l.el)), list);
  const off = focus.subscribe(state);
  state(); won = reached(); setLength(length);

  return { el: [wrap], tick, stop: () => { off(); fire.stop(); fuse.end(); } };

  function over(): boolean { return !!focus.live && F.isOver(focus.live, Date.now()); }
  function startText(): void { go.replaceChildren(`Start ${KIND_NAME[kind].toLowerCase()}${length ? ` for ${F.mins(length)}` : ''}`); }
  function setLength(m: number): void {
    length = m;
    try { localStorage.setItem(LENGTH, String(m)); } catch { /* storage is blocked */ }
    picks.forEach((b, i) => b.setAttribute('aria-pressed', String(LENGTHS[i] === m)));
    startText();
  }

  function day(): F.FocusDay { return focus.days()[today()] ?? F.focusDay(store.data.focus, today()); }
  function reached(): boolean { const d = day(); return d[kind] >= d.goals[kind] * 60_000; }
  function choose(k: F.Kind): void {
    if (k === kind) return;
    if (focus.live) { toast(`Save your ${KIND_NAME[kind].toLowerCase()} session first, then switch.`); return; }
    kind = kept.kind = k; won = reached();
    state(); bead.nudge();
  }
  /** Everything that changes when a session starts, pauses or ends. */
  function state(): void {
    const l = focus.live, up = over(), now = l ? (up ? 'over' : l.since ? 'running' : 'paused') : 'ready';
    if (l && l.kind !== kind) kind = kept.kind = l.kind;
    const was = wrap.dataset.state;
    wrap.dataset.state = now; wrap.dataset.kind = kind;
    fuseBox.hidden = !!l && !l.target; fuseBox.classList.toggle('lit', !!l);
    if (kind === 'study') fuse.tint('#a62bff', '#ff5ce1', '#ffd9f8'); else fuse.tint('#ff4a0f', '#ffb01f', '#fff1c4');
    if (!l) fuse.ready(length);
    if (up && was === 'running') { bead.hop(30); fire.flare(); }
    bead.mood(up ? 'proud' : now === 'running' ? 'calm' : now === 'paused' ? 'asleep' : reached() ? 'happy' : 'calm');
    startText();
    go.hidden = !!l; run.hidden = !l;
    if (up) hold.replaceChildren(icon('check'), `Save ${F.hm(l!.target!)}`); else hold.replaceChildren(icon(now === 'paused' ? 'play' : 'pause'), now === 'paused' ? 'Continue' : 'Pause');
    right.replaceChildren(icon(up ? 'plus' : 'check'), h('span', null, up ? '5 more' : 'Save')); right.setAttribute('aria-label', up ? 'Five more minutes' : 'Finish and save');
    for (const x of lanes) x.el.setAttribute('aria-pressed', String(x.k === kind));
    sessions(); tick();
  }
  function tick(): void {
    const l = focus.live;
    const ms = l ? F.liveMs(l, Date.now()) : 0, left = l?.target ? l.target - ms : 0, face = l?.target ? Math.ceil(left / 1000) * 1000 : ms, d = day(), share = Math.min(1, d[kind] / (d.goals[kind] * 60_000 || 1)), hot = F.stageOf(ms);
    setFigures(time, l ? digits(face) : plain(d[kind]));
    time.classList.toggle('long', !!l && face >= 3_600_000);
    if (l?.target) fuse.burn(left / 60_000, !!l.since);
    const [a, b] = l && over() ? ['Time’s up', `${F.hm(l.target!)} of ${KIND_NAME[l.kind].toLowerCase()} done`] : !l ? [reached() ? 'Goal reached' : `of ${F.mins(d.goals[kind])} today`, ''] : !l.since ? ['Paused', 'He keeps the embers warm'] : l.target ? [hot.name, `Ends at ${clockTime.format(new Date(Date.now() + left))}`] : [hot.name, hot.next ? `${hot.next} in ${hot.left} min` : 'As hot as it gets'];
    if (say.textContent !== a) say.textContent = a;
    if (next.textContent !== b) next.textContent = b;
    dial.set(share, d.goals[kind]);
    fire.burn(l?.since ? F.heatOf(ms) : l ? 0.13 : 0, kind);
    wrap.style.setProperty('--hot', String(l?.since ? F.heatOf(ms) : l ? 0.22 : 0.1));
    for (const x of lanes) x.draw(d);
    if (!won && share >= 1) {
      won = true;
      bead.mood('happy'); bead.hop(30); fire.flare(); feedback.finish();
      const r = stage.getBoundingClientRect();
      burst(stage, { x: r.width / 2, y: 190, count: 30, colors: kind === 'study' ? ['#fff', '#ff5ce1', '#a62bff'] : ['#fff', '#ffb01f', '#ff4a0f'], spread: 210, size: 7 });
      toast(d.done ? 'Both goals reached. This day is complete.' : `${KIND_NAME[kind]} goal reached for today`);
    }
  }
  function begin(): void { feedback.leap(); focus.start(kind, length); bead.hop(22); fire.flare(); offerBubble(); }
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
    list.replaceChildren(...(all.length ? [h('h2', { class: 'focus-h' }, 'Today’s sessions'), h('div', { class: 'log' }, all.map((s) => h('div', { class: 'log-row', 'data-kind': s.kind }, h('i'), h('span', null, h('b', null, KIND_NAME[s.kind]), h('small', null, `Started ${clockTime.format(new Date(s.id))}`)), h('b', { class: 'fig' }, F.hm(s.by[k])),
      h('button', { class: 'row-act', 'aria-label': `Delete ${KIND_NAME[s.kind]} session, ${F.hm(s.by[k])}`, on: { click: () => { const undo = focus.remove(s.id); toast('Session deleted', { label: 'Undo', run: undo }, 5000); } } }, icon('trash')))))] : []));
  }
}
const clockTime = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Once per start of the app at most: the bubble needs a permission only the person can give. */
let offered = false;
function offerBubble(): void {
  if (offered || !window.Shell?.canFloat || window.Shell.canFloat()) return;
  offered = true;
  try { if (localStorage.getItem('reckon.nobubble')) return; } catch { /* storage is blocked */ }
  openSheet('Show the timer over other apps?', (close) => [h('p', { class: 'sheet-text' }, 'Your burning friend sits at the edge of the screen while you use other apps. Tap him to see the time, pause, or come back here. Turn on “Reckon” on the next screen.'),
    h('p', { class: 'control-note' }, 'If Android calls it a restricted setting: open App info for Reckon, tap the three dots and allow restricted settings, then try again.'),
    pressable(h('button', { class: 'cta', on: { click: () => { close(); window.Shell!.fix('float'); } } }, 'Turn it on')), pressable(h('button', { class: 'cta quiet', on: { click: () => { try { localStorage.setItem('reckon.nobubble', '1'); } catch { /* storage is blocked */ } close(); } } }, 'Not now'))]);
}

// ---- Progress ----
const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }), shortMonth = new Intl.DateTimeFormat('en-IN', { month: 'short' }), narrow = new Intl.DateTimeFormat('en-IN', { weekday: 'narrow' });
function dashboardView(): View {
  const el = h('div', { class: 'board' }), bead = new Bead('calm'), fire = new Fire({ x: 0.5, y: 0.7, radius: 0.165 }, 'study', 0);
  const number = h('div', { class: 'figures' }), words2 = h('p'), week = h('div', { class: 'streak-week' });
  const hero = h('section', { class: 'streak-hero2' }, h('div', { class: 'streak-say' }, number, h('h2', null, 'day focus streak'), words2), h('div', { class: 'streak-fire' }, fire.el, bead.el), week);
  const rest = h('div');
  const draw = (): void => {
    const days = focus.days(), k = today(), now = currentStreak(days, k), d = days[k] ?? F.focusDay(store.data.focus, k), left = F.KINDS.filter((x) => d[x] < d.goals[x] * 60_000).map((x) => `${F.hm(Math.ceil((d.goals[x] * 60_000 - d[x]) / 60_000) * 60_000)} of ${KIND_NAME[x].toLowerCase()}`);
    setFigures(number, String(now));
    words2.textContent = d.done ? 'Today is complete.' : `${left.join(' and ')} to go today.`;
    bead.mood(d.done ? 'happy' : now ? 'calm' : 'asleep'); fire.burn(d.done ? 1 : now ? 0.72 + Math.min(0.28, now / 30) : 0.1);
    week.replaceChildren(...Array.from({ length: 7 }, (_, i) => addDays(k, i - 6)).map((x) => h('div', { class: `ember${days[x]?.done ? ' on' : ''}${x === k ? ' now' : ''}`, 'aria-label': `${longDay(x)}: ${percent(F.completion(days[x]))} done` }, h('i', { style: { '--p': percent(F.completion(days[x])) } }, days[x]?.done && icon('check')), h('span', { 'aria-hidden': 'true' }, narrow.format(toDate(x))))));
    rest.replaceChildren(...tiles(days, k, now), heatCard(days, k), graphCard(days, k));
  };
  el.append(hero, rest);
  draw();
  return { el: [el], stop: ((off) => () => { off(); fire.stop(); })(focus.subscribe(draw)) };
}
function tiles(days: F.Focus['days'], k: DayKey, now: number): HTMLElement[] {
  const best = longestStreak(days), won = Object.values(days).filter((d) => d.done).length, avg = F.averageCompletion(days, k), minutes = Math.floor(F.totalMs(days) / 60_000);
  const last = (n: number): DayKey[] => Array.from({ length: n }, (_, i) => addDays(k, i - n + 1));
  const fig = (text: string): HTMLElement => { const e = h('div', { class: 'figures' }); setFigures(e, text); return e; };
  // Completion as a sun on its way over the sky.
  const X = (t: number): number => 14 + t * 292, Y = (t: number): number => 62 - Math.sin(Math.PI * (0.14 + t * 0.72)) * 48 + 18, path = (to: number): string => Array.from({ length: 41 }, (_, i) => `${i ? 'L' : 'M'}${X((i / 40) * to).toFixed(1)} ${Y((i / 40) * to).toFixed(1)}`).join('');
  const sun = svg(`<svg class="sun" viewBox="0 0 320 82" aria-hidden="true"><path d="${path(1)}" class="sun-off"/><path d="${path(Math.max(0.01, avg))}" class="sun-glow"/><path d="${path(Math.max(0.01, avg))}" class="sun-on"/><circle cx="${X(avg)}" cy="${Y(avg)}" r="8" fill="#fff"/></svg>`);
  const fort = last(14).map((x) => (days[x] ? (days[x].study + days[x].practice) / 60_000 : 0)), top = Math.max(60, ...fort), line = curve(fort.map((v, i) => [(i / 13) * 320, 66 - (v / top) * 56] as const));
  const wave = svg(`<svg class="wave" viewBox="0 0 320 74" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="wv" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#c6ff3d" stop-opacity=".42"/><stop offset="1" stop-color="#c6ff3d" stop-opacity="0"/></linearGradient></defs><path d="${line}L320 74L0 74Z" fill="url(#wv)"/><path d="${line}" class="wave-line"/></svg>`);
  return [h('div', { class: 'tiles' },
    h('section', { class: 'tile tile-long' }, h('h3', null, 'Longest streak'), fig(String(best)), h('p', null, best > now ? `${plural(best - now, 'day')} to match it` : best ? 'You’re on it right now' : 'Starts with one full day'), marks(best ? now / best : 0)),
    h('section', { class: 'tile tile-won' }, h('h3', null, 'Successful days'), fig(String(won)), h('div', { class: 'dots', 'aria-hidden': 'true' }, last(28).map((x) => h('i', { class: days[x]?.done ? 'on' : '' }))), h('p', null, 'last 4 weeks')),
    h('section', { class: 'tile tile-avg wide' }, h('h3', null, 'Average completion'), fig(percent(avg)), sun),
    h('section', { class: 'tile tile-sum wide' }, h('h3', null, 'Total focus minutes'), fig(minutes.toLocaleString('en-IN')), h('p', null, 'last 2 weeks'), wave))];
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
  const pick = words(['Month', '6 months'], kept.heat, (i) => { kept.heat = i; draw(); });
  draw();
  return h('section', { class: 'tile tile-heat' }, h('div', { class: 'tile-head' }, h('h2', null, 'Heat map'), pick), body, detail,
    h('div', { class: 'heat-key', 'aria-hidden': 'true' }, h('span', null, h('i', { class: 'heat heat-1' }), 'Under half'), h('span', null, h('i', { class: 'heat heat-2' }), 'Over half'), h('span', null, h('i', { class: 'heat heat-3' }, h('i')), 'Completed')));
}
/** One column a day, one mark for every half hour: study below, practice on top. */
function graphCard(days: F.Focus['days'], now: DayKey): HTMLElement {
  const keys = Array.from({ length: 7 }, (_, i) => addDays(now, i - 6)), of = (k: DayKey): F.FocusDay => days[k] ?? F.focusDay(store.data.focus, k), most = Math.max(8, ...keys.map((k) => Math.ceil((of(k).study + of(k).practice) / 1_800_000))), rows = Math.min(24, most);
  const say = h('div', { class: 'graph-say', 'aria-live': 'polite' }), cols = keys.map((k) => {
    const d = of(k), study = Math.round(d.study / 1_800_000), practice = Math.round(d.practice / 1_800_000);
    return h('button', { class: 'dash-col', 'aria-label': `${longDay(k)}: ${F.hm(d.study)} study, ${F.hm(d.practice)} practice`, on: { click: () => read(k) } }, h('span', null, Array.from({ length: rows }, (_, i) => { const n = rows - i; return h('i', { class: n <= study ? 'a' : n <= study + practice ? 'b' : '' }); })), h('small', { 'aria-hidden': 'true' }, narrow.format(toDate(k))));
  });
  const part = (kind: F.Kind, ms: number): HTMLElement => h('span', { 'data-kind': kind }, h('i'), KIND_NAME[kind], ' ', h('b', { class: 'num' }, F.hm(ms)));
  function read(k: DayKey): void { cols.forEach((c, i) => c.classList.toggle('on', keys[i] === k)); say.replaceChildren(h('b', null, k === now ? 'Today' : longDay(k)), part('study', of(k).study), part('practice', of(k).practice)); }
  read(now);
  return h('section', { class: 'tile tile-graph' }, h('div', { class: 'tile-head' }, h('h2', null, 'Last 7 days'), h('small', null, 'one mark is 30 min')), say, h('div', { class: 'dashes', style: { '--rows': rows } }, cols));
}
