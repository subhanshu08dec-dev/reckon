import { flow, roundSpec } from '../app.ts';
import { dayKey } from '../core/dates.ts';
import { recordRound, summarise } from '../core/progress.ts';
import { Round } from '../core/round.ts';
import { strategy } from '../core/strategy.ts';
import { back, replace, type Screen } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { store } from '../services/store.ts';
import { h, minus, plural } from '../ui/dom.ts';
import { icon, sign } from '../ui/icons.ts';
import { animate, burst, EASE } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { openSheet } from '../ui/sheet.ts';
import { Tube } from '../ui/tube.ts';

const RIGHT_MS = 430, WRONG_MS = 1500, WRONG_WITH_TIP_MS = 3000;
const clock = (ms: number): string => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function practiceScreen(): Screen {
  const spec = flow.spec ?? roundSpec('add'), round = new Round(spec, store.data.recent);
  const limit = !spec.problems && spec.length.mode === 'time' ? spec.length.seconds * 1000 : null;
  let used = 0, askedAt = 0, locked = false, over = false, leaving = false, sheet: { close: () => void } | null = null;
  let pending: { timer: number; since: number } | null = null, lastTick = 0;

  // ---- Pieces that stay put while questions change ----
  const a = new Roll('', 'num'), b = new Roll('', 'num'), signBox = h('span', { class: 'q-sign' });
  const line = h('div', { class: 'q' }, a.el, signBox, b.el);
  const result = h('p', { class: 'q-result', 'aria-live': 'polite' }), tip = h('p', { class: 'q-tip' });
  const stage = h('section', { class: 'stage' }, line, h('div', { class: 'q-under' }, result, tip));
  const count = new Roll('', 'num'), tube = new Tube({ value: 0, tone: 1 });
  const pads = [0, 1, 2, 3].map((i) => {
    const text = new Roll('', 'num'), flood = h('i', { class: 'flood' }), mark = h('i', { class: 'pad-mark' });
    const btn = pressable(h('button', { class: 'pad  card', on: { click: (e) => answer(i, e) } }, flood, text.el, mark), { grow: 1.03, silent: true });
    return { btn, text, flood, mark };
  });
  const el = h('main', { class: 'practice', 'data-op': round.current.op },
    h('header', { class: 'top' }, pressable(h('button', { class: 'round-btn', 'aria-label': 'Stop round', on: { click: askToStop } }, icon('close')), { grow: 1.14 }), tube.el, h('span', { class: 'p-count' }, count.el)),
    stage, h('div', { class: 'pads' }, pads.map((p) => p.btn)));
  // After a miss, a tap anywhere moves on.
  let swallow = false;
  el.addEventListener('pointerdown', (e) => {
    swallow = Boolean(pending && performance.now() - pending.since > 350 && !(e.target as Element).closest('.top'));
    if (swallow) { e.stopPropagation(); advance(); }
  }, true);
  // That same tap must not also answer the question it brought up.
  el.addEventListener('click', (e) => { if (swallow) { swallow = false; e.stopPropagation(); } }, true);

  function showCount(animated = true): void {
    const target = round.target;
    if (target !== null) { count.set(`${Math.min(round.answers.length + (over ? 0 : 1), target)}/${target}`, animated); }
    else count.set(clock(Math.max(0, limit! - used)), animated);
  }
  function ask(first = false): void {
    const q = round.current;
    el.dataset.op = q.op;
    line.style.setProperty('--len', String(String(q.a).length + String(q.b).length));
    line.setAttribute('aria-label', `${q.a} ${{ add: 'plus', sub: 'minus', mul: 'times', div: 'divided by' }[q.op]} ${q.b}`);
    a.set(q.a, !first); b.set(q.b, !first);
    if (signBox.dataset.op !== q.op) {
      signBox.dataset.op = q.op;
      const s = sign(q.op);
      signBox.replaceChildren(s);
      if (!first) animate(s, [{ transform: 'rotate(-90deg) scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop });
    }
    result.replaceChildren(); tip.replaceChildren(); stage.classList.remove('told');
    pads.forEach((p, i) => {
      p.btn.classList.remove('is-right', 'is-wrong', 'is-answer', 'is-dim');
      p.btn.setAttribute('aria-label', minus(q.options[i]));
      p.mark.replaceChildren();
      p.text.set(minus(q.options[i]), !first);
      p.text.el.style.setProperty('--chars', String(minus(q.options[i]).length));
      if (first) animate(p.btn, [{ transform: 'translateY(60px) scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop, delay: 90 + i * 45, fill: 'backwards' });
    });
    locked = false;
    askedAt = performance.now();
    showCount(!first);
  }

  function answer(i: number, e: MouseEvent): void {
    if (locked || over) return;
    locked = true;
    const q = round.current, entry = round.answer(q.options[i], performance.now() - askedAt), pad = pads[i], r = pad.btn.getBoundingClientRect();
    // Light floods the button from where the finger touched it.
    const x = e.detail ? e.clientX - r.left : r.width / 2, y = e.detail ? e.clientY - r.top : r.height / 2;
    flood(pad, entry.correct ? 'is-right' : 'is-wrong', x, y);
    const right = pads[q.options.indexOf(q.answer)];
    tube.set(limit ? used / limit : round.answers.length / round.target!, round.correct / round.answers.length);
    result.replaceChildren(h('span', null, '= '), h('b', { class: 'num' }, minus(q.answer)));
    stage.classList.toggle('good', entry.correct);
    animate(result, [{ transform: 'translateY(14px) scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop });
    store.saveLive({ op: spec.op, config: round.config, day: dayKey(new Date()), answers: round.answers.map((x2) => ({ p: { op: x2.question.op, a: x2.question.a, b: x2.question.b, answer: x2.question.answer }, picked: x2.picked, ms: x2.ms })) });

    if (entry.correct) {
      feedback.right(round.run);
      burst(pad.btn, { x, y, count: 9, colors: ['#fff', '#E8FF14', '#B8FF5A'], spread: 76, size: 5 });
      setTimeout(advance, RIGHT_MS);
      return;
    }
    feedback.wrong();
    animate(pad.btn, [0, -7, 6, -4, 3, 0].map((d) => ({ transform: `translateX(${d}px)` })), { duration: 340, easing: 'ease-out', fill: 'none' });
    flood(right, 'is-answer', r.width / 2, r.height / 2);
    pads.forEach((p) => { if (p !== pad && p !== right) p.btn.classList.add('is-dim'); });
    const s = strategy(q), steps = s.steps.length ? s.steps : s.check ? [s.check] : [];
    if (steps.length) {
      tip.append(...steps.slice(0, 2).map((t, k) => h('span', { class: 'num' }, k ? `= ${t}` : t)));
      stage.classList.add('told');
      animate(tip, [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.snap, delay: 160 });
    }
    pending = { since: performance.now(), timer: window.setTimeout(advance, steps.length ? WRONG_WITH_TIP_MS : WRONG_MS) };
  }
  function flood(p: (typeof pads)[number], kind: string, x: number, y: number): void {
    p.btn.classList.add(kind);
    p.btn.style.setProperty('--fx', `${x}px`); p.btn.style.setProperty('--fy', `${y}px`);
    const w = p.btn.offsetWidth, ht = p.btn.offsetHeight, reach = Math.hypot(Math.max(x, w - x), Math.max(y, ht - y));
    p.flood.getAnimations().forEach((f) => f.cancel());
    animate(p.flood, [{ clipPath: `circle(0px at ${x}px ${y}px)`, opacity: 1 }, { clipPath: `circle(${reach + 4}px at ${x}px ${y}px)`, opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.75,.3,1)' });
    p.mark.replaceChildren(icon(kind === 'is-wrong' ? 'close' : 'check'));
    animate(p.mark, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop, delay: 60 });
  }
  function clearFloods(): void {
    for (const p of pads) if (p.btn.matches('.is-right,.is-wrong,.is-answer')) animate(p.flood, [{ opacity: 1 }, { opacity: 0 }], { duration: 160 });
  }
  function advance(): void {
    if (pending) { clearTimeout(pending.timer); pending = null; }
    if (over || leaving || !el.isConnected) return;
    if (round.isComplete || (limit !== null && used >= limit)) { finish(); return; }
    if (sheet) { waiting = true; return; }
    clearFloods();
    round.next();
    ask();
  }
  let waiting = false;

  function save(finished: boolean): void {
    const session = summarise(spec.op, round.config, round.answers, finished, Date.now());
    const { goal, track } = store.data.settings, before = store.data.progress.days[dayKey(new Date())]?.asked ?? 0;
    const outcome = recordRound(store.data.progress, session, round.answers, dayKey(new Date()), goal, track);
    store.update({ progress: outcome.progress, recent: round.recent });
    store.saveLive(null);
    flow.shownToday = before;
    flow.celebrateGoal = outcome.goalReached;
    flow.finished = { round, session, outcome };
  }
  function finish(): void {
    if (over) return;
    over = true;
    if (!round.answers.length) { leaving = true; back(); return; }
    save(true);
    replace({ name: 'results' });
  }
  function askToStop(): void {
    if (sheet || over) return;
    const n = round.answers.length;
    if (!n) { leaving = true; back(); return; }
    const pausedAt = performance.now();
    sheet = openSheet('Stop this round?', (close) => [
      h('p', { class: 'sheet-text' }, `${plural(n, 'answer')} will be saved. Only finished rounds count towards your streak.`),
      pressable(h('button', { class: 'cta', on: { click: close } }, 'Keep going')),
      pressable(h('button', { class: 'cta quiet', on: { click: () => { leaving = true; over = true; save(false); close(); setTimeout(back, 30); } } }, 'Stop and save')),
    ], () => {
      sheet = null;
      askedAt += performance.now() - pausedAt;
      if (!leaving && waiting) { waiting = false; advance(); }
    });
  }

  // ---- Clock. It stands still while a miss is explained, a sheet is open, or the app is in the background. ----
  const interval = window.setInterval(() => {
    const now = performance.now(), dt = now - lastTick;
    lastTick = now;
    if (limit === null || over || locked || sheet || document.hidden || dt > 1500) return;
    used += dt;
    showCount(true);
    tube.set(Math.min(1, used / limit), round.answers.length ? round.correct / round.answers.length : 1);
    if (used >= limit) { locked = true; finish(); }
  }, 200);
  let hiddenAt = 0;
  const onHide = (): void => { if (document.hidden) hiddenAt = performance.now(); else if (hiddenAt) { askedAt += performance.now() - hiddenAt; hiddenAt = 0; lastTick = performance.now(); } };
  const onKey = (e: KeyboardEvent): void => { const i = ['1', '2', '3', '4'].indexOf(e.key); if (i >= 0 && !sheet) { if (pending) advance(); else pads[i].btn.click(); } };
  document.addEventListener('visibilitychange', onHide);
  addEventListener('keydown', onKey);

  ask(true);
  return {
    el,
    enter: () => { lastTick = askedAt = performance.now(); },
    leave: () => { clearInterval(interval); if (pending) clearTimeout(pending.timer); document.removeEventListener('visibilitychange', onHide); removeEventListener('keydown', onKey); },
    back: () => { if (leaving || over || !round.answers.length) return false; askToStop(); return true; },
  };
}
