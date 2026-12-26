import { heatStep } from '../core/focus.ts';
import { dayKey, monthGrid, toDate, type DayKey } from '../core/dates.ts';
import { currentStreak, longestStreak } from '../core/progress.ts';
import type { Screen } from '../router.ts';
import { openTab } from '../router.ts';
import { store } from '../services/store.ts';
import { h, percent, plural } from '../ui/dom.ts';
import { Flame } from '../ui/flame.ts';
import { icon } from '../ui/icons.ts';
import { animate, EASE } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Tube } from '../ui/tube.ts';
import { joins, longDay, weekStrip } from '../ui/week.ts';

const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });

export function streakScreen(): Screen {
  const { progress: { days }, settings: { goal } } = store.data, today = dayKey(new Date());
  const now = currentStreak(days, today), best = longestStreak(days), doneToday = Boolean(days[today]?.done), asked = days[today]?.asked ?? 0;
  const flame = new Flame(doneToday).burn();
  const poke = h('button', { class: 'streak-flame', 'aria-label': 'Flame', on: { click: () => { flame.to('splat'); setTimeout(() => flame.to('tall'), 130); setTimeout(() => flame.to('flame'), 520); } } }, flame.el);
  const status = doneToday ? 'Today is done. See you tomorrow.' : `${plural(goal - asked, 'more question')} today ${now ? `to make it ${now + 1}` : 'to light the flame'}.`;

  const el = h('main', { class: 'page streak' },
    h('section', { class: 'streak-hero' }, poke,
      h('p', { class: `streak-number num${doneToday ? ' is-lit' : ''}` }, now), h('h1', { class: 'streak-words' }, 'day streak'),
      h('p', { class: 'streak-status' }, status)),
    h('section', { class: 'panel  card' }, weekStrip(days, today)),
    h('section', { class: 'panel  card goal-panel' }, h('div', { class: 'panel-head' }, h('h2', null, 'Daily goal'), h('span', { class: 'num' }, `${asked} of ${goal}`)), new Tube({ value: Math.min(1, asked / goal) }).el),
    calendar(days, today),
    h('section', { class: 'panel  card pair' },
      h('div', null, h('b', { class: 'num' }, best), h('span', null, `longest streak`)),
      h('div', null, h('b', { class: 'num' }, Object.values(days).filter((d) => d.done).length), h('span', null, 'days completed'))),
    h('p', { class: 'fine' }, `A day counts once you reach your daily goal of ${plural(goal, 'question')}. You can change the goal in Settings.`),
    !doneToday && h('div', { class: 'streak-go' }, pressable(h('button', { class: 'cta', on: { click: () => openTab('home') } }, 'Practise now'), { grow: 1.03 })));
  return { el, nav: { title: 'Streak' } };
}

function calendar(days: typeof store.data.progress.days, today: DayKey): HTMLElement {
  const t = toDate(today);
  let y = t.getFullYear(), m = t.getMonth();
  const first = Object.keys(days).sort()[0] ?? today;
  const name = h('h2', { 'aria-live': 'polite' }), grid = h('div', { class: 'cal-grid' }), detail = h('p', { class: 'cal-detail', 'aria-live': 'polite' });
  const older = pressable(h('button', { class: 'round-btn small', 'aria-label': 'Earlier month', on: { click: () => move(-1) } }, icon('back')), { grow: 1.12 });
  const newer = pressable(h('button', { class: 'round-btn small', 'aria-label': 'Later month', on: { click: () => move(1) } }, icon('next')), { grow: 1.12 });

  const describe = (k: DayKey): string => { const d = days[k]; return d?.asked ? `${longDay(k)}: ${plural(d.asked, 'question')}, ${percent(d.correct / d.asked)} right` : `${longDay(k)}: no practice`; };
  function draw(): void {
    name.textContent = monthName.format(new Date(y, m, 1));
    const cells = monthGrid(y, m), monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
    older.disabled = monthKey <= first.slice(0, 7);
    newer.disabled = monthKey >= today.slice(0, 7);
    grid.replaceChildren(...['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('span', { class: 'cal-head', 'aria-hidden': 'true' }, d)),
      ...cells.map((k, i) => {
        if (!k) return h('span');
        const row = cells.slice(i - (i % 7), i - (i % 7) + 7);
        return h('button', { class: `cal-day ${joins(days, row, i % 7)}${days[k]?.asked && !days[k].done ? ` some heat-ink-${heatStep(days[k].asked / (days[k].goal ?? store.data.settings.goal), true, false)}` : ''}${k === today ? ' is-today' : ''}`, disabled: k > today, 'aria-label': describe(k),
          on: { click: (e) => { grid.querySelector('.picked')?.classList.remove('picked'); (e.currentTarget as HTMLElement).classList.add('picked'); detail.textContent = describe(k); } } }, h('span', { class: 'num' }, toDate(k).getDate()));
      }));
    detail.textContent = y === t.getFullYear() && m === t.getMonth() ? describe(today) : 'Tap a day to see its practice.';
  }
  function move(by: number): void {
    const d = new Date(y, m + by, 1);
    y = d.getFullYear(); m = d.getMonth();
    draw();
    animate(grid, [{ opacity: 0, transform: `translateX(${by * 36}px)` }, { opacity: 1, transform: 'none' }], { ease: EASE.snap, fill: 'none' });
  }
  draw();
  return h('section', { class: 'panel  card cal' }, h('div', { class: 'panel-head' }, name, h('span', { class: 'cal-nav' }, older, newer)), grid, detail);
}
