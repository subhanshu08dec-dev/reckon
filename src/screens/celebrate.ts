import { flow } from '../app.ts';
import { dayKey } from '../core/dates.ts';
import { home, type Screen } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { store } from '../services/store.ts';
import { h, plural } from '../ui/dom.ts';
import { Flame } from '../ui/flame.ts';
import { animate, burst, EASE, reducedMotion, wait } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { weekStrip } from '../ui/week.ts';

const EMBERS = ['#FFC9A3', '#FF8A00', '#FF4A1C', '#FF1F5A'];

/** The streak moment: a cold flame gathers itself, leaps, lands alight, and lights today in the week. */
export function celebrateScreen(): Screen {
  const { streakBefore = 0, streakAfter = 1 } = flow.finished?.outcome ?? {}, today = dayKey(new Date()), { days } = store.data.progress;
  const flame = new Flame(false).burn(), number = new Roll(streakBefore, 'num streak-number');
  const pit = h('div', { class: 'pit' }, h('i', { class: 'pit-ring' }), h('i', { class: 'pit-shadow' }), h('div', { class: 'pit-flame' }, flame.el));
  const words = h('p', { class: 'streak-words' }, 'day streak');
  const week = weekStrip(days, today, today);
  const text = h('p', { class: 'celebrate-text' }, streakAfter === 1 ? 'Your streak starts today. Come back tomorrow for day two.' : `${plural(streakAfter, 'day')} in a row. Tomorrow makes ${streakAfter + 1}.`);
  const next = pressable(h('button', { class: 'cta fire', on: { click: () => void leave() } }, 'Continue'), { grow: 1.03 });
  const top = h('div', { class: 'celebrate-top' }, pit, number.el, words);
  const el = h('main', { class: 'celebrate' }, top, h('div', { class: 'celebrate-rest' }, week, text), h('footer', { class: 'dock' }, next));

  let skip = false, going = false;
  const pause = (ms: number): Promise<void> => (skip ? Promise.resolve() : wait(ms));
  el.addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('button')) skip = true; });
  for (const part of [words, week, text, next]) part.style.opacity = '0';
  const show = (part: HTMLElement, y = 18): void => { part.style.opacity = ''; animate(part, [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'none' }], { ease: EASE.pop, fill: 'backwards' }); };

  async function play(): Promise<void> {
    const mover = pit.querySelector<HTMLElement>('.pit-flame')!, ring = pit.querySelector('.pit-ring')!, shadow = pit.querySelector('.pit-shadow')!;
    if (!reducedMotion()) {
      await pause(420);
      flame.to('ember');
      await pause(330);
      flame.lit(true); el.classList.add('warm'); feedback.collect(0);
      animate(mover, [{ transform: 'scale(1)' }, { transform: 'scale(1.1,.86)' }], { duration: 150 });
      await pause(210);
      if (!skip) {
        // The leap: up, a turn at the top with trails around it, then straight down.
        flame.to('ball'); feedback.leap();
        const up = Math.min(230, innerHeight * 0.24);
        animate(shadow, [{ transform: 'scale(1)', opacity: 0.5 }, { transform: 'scale(.35)', opacity: 0.25, offset: 0.5 }, { transform: 'scale(1.1)', opacity: 0.6 }], { duration: 760 });
        const jump = animate(mover, [
          { transform: 'scale(.8,1.25)', easing: 'cubic-bezier(.15,.8,.35,1)' },
          { transform: `translateY(${-up}px) scale(.56) rotate(200deg)`, offset: 0.46, easing: 'ease-in-out' },
          { transform: `translateY(${-up + 8}px) scale(.6) rotate(360deg)`, offset: 0.66, easing: 'cubic-bezier(.6,0,.9,.4)' },
          { transform: 'translateY(0) scale(.6,.9) rotate(360deg)' },
        ], { duration: 760 });
        for (let i = 0; i < 3; i++) trail(pit, i, up);
        setTimeout(() => flame.to('flame'), 200);
        const r = pit.getBoundingClientRect();
        setTimeout(() => burst(pit, { x: r.width / 2, y: r.height * 0.7 - up, count: 14, colors: EMBERS, spread: 80, size: 6, dash: true }), 270);
        await Promise.race([jump.finished, wait(780)]);
      }
      if (!el.isConnected) return;
      flame.to('splat'); mover.getAnimations().forEach((a) => a.cancel());
      feedback.land();
      const r = pit.getBoundingClientRect();
      animate(ring, [{ transform: 'translateX(-50%) scale(.2)', opacity: 0.95, borderWidth: '46px' }, { transform: 'translateX(-50%) scale(1.25)', opacity: 0, borderWidth: '2px' }], { duration: 560, easing: 'cubic-bezier(.15,.7,.3,1)' });
      burst(pit, { x: r.width / 2, y: r.height * 0.86, count: 16, colors: EMBERS, spread: 170, size: 6, from: -Math.PI * 1.02, to: 0.02, lift: 16, dash: true });
      animate(top, [0, 9, -5, 2, 0].map((d) => ({ transform: `translateY(${d}px)` })), { duration: 320, fill: 'none' });
    } else { flame.lit(true); el.classList.add('warm'); }
    number.el.classList.add('is-lit');
    number.set(streakAfter);
    await pause(130);
    flame.to('tall');
    await pause(560);
    flame.to('flame');
    await pause(260);
    show(words, 10);
    await pause(240);
    show(week);
    await pause(420);
    dropToday();
    await pause(520);
    show(text);
    await pause(160);
    show(next, 40);
  }
  /** Today falls into its place in the week and melts into the days before it. */
  function dropToday(): void {
    const full = weekStrip(days, today), old = week.querySelector(`[data-day="${today}"]`)!, dot = full.querySelector(`[data-day="${today}"]`)!, at = [...week.children].indexOf(old);
    [...week.children].forEach((c, i) => { c.className = full.children[i].className; });
    old.replaceWith(dot);
    const ball = dot.querySelector('.week-dot')!;
    animate(ball, [{ transform: 'translateY(-64px) scale(.7,1.3)', opacity: 0 }, { transform: 'translateY(0) scale(1.35,.7)', opacity: 1, offset: 0.55 }, { transform: 'scale(.92,1.1)', offset: 0.78 }, { transform: 'none', opacity: 1 }], { duration: 480, easing: 'ease-in' });
    setTimeout(() => {
      if (!week.isConnected) return;
      feedback.collect(5);
      const w = week.getBoundingClientRect(), b = ball.getBoundingClientRect();
      burst(week, { x: b.left - w.left + b.width / 2, y: b.top - w.top + b.height / 2, count: 12, colors: ['#fff', ...EMBERS], spread: 46, size: 5 });
      if (at > 0) week.classList.add('swept');
    }, 270);
  }
  async function leave(): Promise<void> {
    if (going) return;
    going = true;
    if (!reducedMotion()) {
      for (const part of [week, text, next, words, number.el]) animate(part, [{ opacity: 1 }, { opacity: 0 }], { duration: 160 });
      flame.to('pill');
      await wait(210);
      flame.to('spark');
      await wait(260);
    }
    home();
  }
  return { el, enter: () => void play() };
}

function trail(pit: HTMLElement, i: number, up: number): void {
  const t = h('i', { class: 'trail', style: { '--c': EMBERS[i] } });
  pit.append(t);
  animate(t, [
    { transform: `translate(-50%, 0) rotate(${i * 120}deg) scale(.4)`, opacity: 0, easing: 'cubic-bezier(.15,.8,.35,1)' },
    { transform: `translate(-50%, ${-up}px) rotate(${i * 120 + 200}deg) scale(1.1)`, opacity: 1, offset: 0.46, easing: 'ease-in-out' },
    { transform: `translate(-50%, ${-up + 8}px) rotate(${i * 120 + 400}deg) scale(.95)`, opacity: 0.85, offset: 0.68, easing: 'ease-in' },
    { transform: `translate(-50%, ${-up * 0.5}px) rotate(${i * 120 + 470}deg) scale(.2)`, opacity: 0 },
  ], { duration: 760 }).finished.catch(() => undefined).then(() => t.remove());
}
