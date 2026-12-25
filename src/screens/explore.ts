import { SCENES } from '../core/scenes.ts';
import { dayKey } from '../core/dates.ts';
import { hm } from '../core/focus.ts';
import { isDue } from '../core/revision.ts';
import { push, type Screen } from '../router.ts';
import { today } from '../services/revision.ts';
import { focus } from '../services/focus.ts';
import { store } from '../services/store.ts';
import { Bead } from '../ui/bead.ts';
import { h, plural } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { pressable } from '../ui/press.ts';

/** Everything the app can do besides practice. */
export function exploreScreen(): Screen {
  const topics = store.data.revision.topics.filter((t) => !t.archived), due = topics.filter((t) => isDue(t, today())).length;
  const revise = pressable(h('button', { class: 'feature', 'data-op': 'rev', on: { click: () => push({ name: 'revise' }) } },
    h('span', { class: 'feature-text' }, h('b', null, 'Revise'), h('small', null, due ? `${plural(due, 'topic')} due today` : topics.length ? 'Nothing due today' : 'Remember what you study, with revisions planned for you')),
    new Bead(due ? 'happy' : 'calm', 'rev').el), { grow: 1.02 });
  const d = focus.days()[dayKey(new Date())], ms = d ? d.study + d.practice : 0;
  const focusCard = pressable(h('button', { class: 'feature feature-focus', on: { click: () => push({ name: 'focus' }) } },
    h('span', { class: 'feature-text' }, h('b', null, 'Focus'), h('small', null, focus.live ? `${focus.live.kind === 'study' ? 'Study' : 'Practice'} timer is ${focus.live.since ? 'running' : 'paused'}` : ms ? `${hm(ms)} today` : 'Time your study, build a streak and focus with friends')),
    new Bead(focus.live?.since ? 'happy' : 'calm', 'rev').el), { grow: 1.02 });
  const places = SCENES.map((s) => pressable(h('button', { class: `place place-${s.id}`, on: { click: () => push({ name: 'relax', scene: s.id }) } }, icon(s.id), h('span', null, h('b', null, s.name), h('small', null, s.about))), { grow: 1.03 }));
  return { el: h('main', { class: 'page explore' }, h('header', { class: 'top' }, h('h1', null, 'Explore')), focusCard, revise,
    h('section', { 'aria-label': 'Relax' }, h('h2', { class: 'explore-h' }, 'Relax'), h('p', { class: 'explore-p' }, 'Pick a place, set a timer and take a break.'), h('div', { class: 'places' }, places))) };
}
