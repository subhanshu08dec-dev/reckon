import { toDate, weekOf, type DayKey } from '../core/dates.ts';
import type { Progress } from '../core/progress.ts';
import { h } from './dom.ts';
import { icon } from './icons.ts';

const NAMES = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const full = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
export const longDay = (k: DayKey): string => full.format(toDate(k));

/** Marks whether a finished day joins its neighbour, so runs of days merge into one glowing bar. */
export function joins(days: Progress['days'], row: (DayKey | null)[], i: number): string {
  const done = (k: DayKey | null | undefined): boolean => Boolean(k && days[k]?.done);
  if (!done(row[i])) return '';
  return `done${done(row[i - 1]) ? ' join-l' : ''}${done(row[i + 1]) ? ' join-r' : ''}`;
}
/** This week as seven places. `hide` leaves one day empty so it can drop in later. */
export function weekStrip(days: Progress['days'], today: DayKey, hide?: DayKey): HTMLElement {
  const shown = hide ? { ...days, [hide]: { ...days[hide], done: false } } : days, row = weekOf(today);
  return h('div', { class: 'week', role: 'list', 'aria-label': 'This week' }, row.map((k, i) => {
    const state = joins(shown, row, i);
    return h('div', { class: `week-day ${state}${k === today ? ' is-today' : ''}`, role: 'listitem', 'data-day': k, 'aria-label': `${longDay(k)}: ${shown[k]?.done ? 'practised' : k > today ? 'to come' : 'no full round'}` },
      h('span', { class: 'week-name' }, NAMES[i]), h('span', { class: 'week-dot' }, state && icon('check')));
  }));
}
