import { flow, sizeText } from '../app.ts';
import { dayKey } from '../core/dates.ts';
import { occasion } from '../core/occasion.ts';
import { currentStreak } from '../core/progress.ts';
import { isDue } from '../core/revision.ts';
import { OPS, OP_INFO, type Op } from '../core/types.ts';
import { openTab, push, type Screen } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { store } from '../services/store.ts';
import { Bead, type Mood } from '../ui/bead.ts';
import { h, plural } from '../ui/dom.ts';
import { icon, sign, smallFlame } from '../ui/icons.ts';
import { animate, burst, EASE, reducedMotion, wait } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { Tube } from '../ui/tube.ts';

export function homeScreen(): Screen {
  const { progress, settings } = store.data, today = dayKey(new Date());
  const day = progress.days[today], asked = day?.asked ?? 0, goal = settings.goal, streak = currentStreak(progress.days, today);
  const from = Math.min(flow.shownToday ?? asked, asked), celebrate = flow.celebrateGoal;
  flow.shownToday = asked; flow.celebrateGoal = false;

  const chip = pressable(h('button', { class: `streak-chip${day?.done ? ' is-lit' : ''}`, 'aria-label': `${plural(streak, 'day')} streak`, on: { click: () => openTab('streak') } }, smallFlame(), h('b', null, streak)), { grow: 1.1 });

  // The logo and the greeting follow the time of day and festivals, like the app icon.
  const now = occasion(new Date()), mark = h('img', { class: 'mark', src: `marks/${now.art}.webp`, alt: '', width: 46, height: 46 });

  // The day's practice as a tube that fills from red to green.
  const mood: Mood = asked >= goal ? 'happy' : asked ? 'calm' : 'asleep';
  const bead = new Bead(celebrate ? 'calm' : mood), count = new Roll(from, 'num');
  const card = h('section', { class: 'today', 'aria-label': `Today: ${asked} of ${goal} questions` });
  const tube = new Tube({ value: Math.min(1, from / goal), glow: card });
  const wake = h('button', { class: 'today-bead', 'aria-label': 'Wake it up', on: { click: () => { feedback.collect(3); bead.mood('happy'); bead.hop(30); setTimeout(() => bead.mood(mood === 'asleep' ? 'calm' : mood), 1600); } } }, bead.el);
  card.append(h('div', { class: 'today-glow' }), h('div', { class: 'today-body' },
    h('div', { class: 'today-head' }, h('div', null, h('h2', null, 'Today'), h('p', { class: 'today-count' }, count.el, ` of ${plural(goal, 'question')}`)), wake),
    h('div', { class: 'today-scale', 'aria-hidden': 'true' }, h('span', null, 0), h('span', null, goal / 2), h('span', null, goal)), tube.el));

  const cards = OPS.map((op) => opCard(op));
  const random = settings.randomRound && pressable(h('button', { class: 'random  card', on: { click: () => push({ name: 'setup', op: 'mix' }) } },
    h('span', { class: 'random-beads', 'aria-hidden': 'true' }, OPS.map((op) => h('i', { 'data-op': op }, sign(op)))),
    h('span', { class: 'random-text' }, h('b', null, 'Random round'), h('small', null, 'All four, shuffled')), icon('shuffle')), { grow: 1.02 });

  const due = store.data.revision.topics.filter((t) => isDue(t, today)).length;
  const reviseRow = due > 0 && pressable(h('button', { class: 'random  card revise-row', 'data-op': 'rev', on: { click: () => push({ name: 'revise' }) } }, h('i', { class: 'op-dot' }, icon('revise')), h('span', { class: 'random-text' }, h('b', null, `${plural(due, 'topic')} to revise`), h('small', null, 'Due today')), icon('next')), { grow: 1.02 });
  const el = h('main', { class: 'page home' },
    h('header', { class: 'top' }, h('div', { class: 'brand' }, mark, h('div', null, h('h1', { class: 'wordmark' }, 'Reckon'), h('p', { class: 'hello' }, now.hello))), chip),
    card, reviseRow, h('div', { class: 'ops' }, cards), random);

  let timer = 0;
  return {
    el,
    enter: () => {
      cards.forEach((c, i) => setTimeout(() => act(c), 160 + i * 110));
      // Now and then one card shows what its operation does.
      let i = 0;
      timer = window.setInterval(() => { if (!document.hidden) act(cards[i++ % 4]); }, 4200);
      if (asked > from) setTimeout(() => {
        tube.set(Math.min(1, asked / goal));
        void count.count(asked, 700);
        bead.mood(asked >= goal ? 'happy' : 'calm');
        if (celebrate) void goalMoment();
      }, 420);
    },
    leave: () => clearInterval(timer),
  };

  async function goalMoment(): Promise<void> {
    await wait(780);
    if (!el.isConnected) return;
    const note = h('div', { class: 'today-done', role: 'status' }, h('i', null, icon('check')), h('b', null, 'Daily goal reached'), h('span', null, `${asked} questions today`));
    card.append(note);
    feedback.finish();
    const r = card.getBoundingClientRect();
    animate(note, [{ clipPath: `circle(0px at 88% 82%)` }, { clipPath: `circle(${Math.hypot(r.width, r.height) + 40}px at 88% 82%)` }], { duration: 520, easing: 'cubic-bezier(.3,.7,.2,1)' });
    animate(note.firstElementChild!, [{ transform: 'scale(0) rotate(-30deg)' }, { transform: 'none' }], { ease: EASE.bounce, delay: 220 });
    burst(card, { x: r.width / 2, y: r.height / 2, count: 22, colors: ['#FFF', '#E8FF14', '#3EFF2C'], spread: 190, size: 7 });
    await wait(2600);
    if (el.isConnected) { animate(note, [{ opacity: 1 }, { opacity: 0 }], { duration: 420 }).finished.finally(() => note.remove()); bead.hop(30); }
  }
}

function act(card: HTMLElement): void {
  if (reducedMotion() || !card.isConnected) return;
  card.classList.remove('act');
  void card.offsetWidth;
  card.classList.add('act');
}
function opCard(op: Op): HTMLElement {
  const card = h('button', { class: 'op-card', 'data-op': op, on: { click: () => push({ name: 'setup', op }, { hero: card }) } },
    sign(op), h('span', { class: 'op-text' }, h('b', null, OP_INFO[op].name), h('small', null, sizeText(op))));
  card.addEventListener('pointerdown', () => act(card));
  return pressable(card, { grow: 1.025 });
}
