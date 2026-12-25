import { SCENES } from '../core/scenes.ts';
import { dayKey } from '../core/dates.ts';
import { hm } from '../core/focus.ts';
import { isDue } from '../core/revision.ts';
import { push, type Screen } from '../router.ts';
import { today } from '../services/revision.ts';
import { canPdf, docs } from '../services/pdf.ts';
import { focus } from '../services/focus.ts';
import { store } from '../services/store.ts';
import { Bead } from '../ui/bead.ts';
import { h, plural } from '../ui/dom.ts';
import { Fire } from '../ui/fire.ts';
import { icon } from '../ui/icons.ts';
import { animate } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';

/** Everything the app can do besides practice. */
export function exploreScreen(): Screen {
  const topics = store.data.revision.topics.filter((t) => !t.archived), due = topics.filter((t) => isDue(t, today())).length;
  const revise = pressable(h('button', { class: 'duo duo-revise', 'data-op': 'rev', on: { click: () => push({ name: 'revise' }) } }, h('b', null, 'Revise'), h('small', null, due ? `${plural(due, 'topic')} due today` : topics.length ? 'Nothing due today' : 'Never forget what you study'), new Bead(due ? 'happy' : 'calm', 'rev').el), { grow: 1.03 });
  // The PDF worked on last is one tap away.
  const pdfSay = h('small', null, 'Write, highlight, compress'), sheet = h('i', { class: 'duo-paper' }, h('u'), h('u'), h('u'), h('u'), h('u'));
  const pdf = pressable(h('button', { class: 'duo duo-pdf', on: { click: () => push({ name: 'pdf' }) } }, h('b', null, 'PDF editor'), pdfSay, sheet, h('span', { class: 'duo-pen' })), { grow: 1.03 });
  if (canPdf) void docs().then(([d]) => { if (d) pdfSay.textContent = d.name; });
  const d = focus.days()[dayKey(new Date())], ms = d ? d.study + d.practice : 0;
  // The page comes first. Setting up the fire takes slow phones a moment, so he is lit once the page stands.
  let fire: Fire | null = null, soon = 0;
  const light = (): void => { fire = new Fire({ x: 0.5, y: 0.7, radius: 0.135 }, focus.live?.kind ?? 'study', focus.live && !focus.live.since ? 0.12 : 0.85); focusCard.insertBefore(fire.el, focusCard.lastElementChild); animate(fire.el, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, fill: 'none' }); };
  const focusCard = pressable(h('button', { class: 'feature feature-focus', on: { click: () => push({ name: 'focus' }) } },
    h('span', { class: 'feature-text' }, h('b', null, 'Focus'), h('small', null, focus.live ? `${focus.live.kind === 'study' ? 'Study' : 'Practice'} timer is ${focus.live.since ? 'running' : 'paused'}` : ms ? `${hm(ms)} today` : 'Time your study, build a streak and focus with friends')),
    new Bead('calm').el), { grow: 1.02 });
  const places = SCENES.map((s) => pressable(h('button', { class: `place place-${s.id}`, on: { click: () => push({ name: 'relax', scene: s.id }) } }, icon(s.id), h('span', null, h('b', null, s.name), h('small', null, s.about))), { grow: 1.03 }));
  return { nav: { title: 'Explore' }, enter: () => { clearTimeout(soon); soon = window.setTimeout(light, 380); }, leave: () => { clearTimeout(soon); fire?.stop(); }, el: h('main', { class: 'page explore' }, h('header', { class: 'top' }, h('h1', null, 'Explore')), focusCard, h('div', { class: 'duos' }, revise, pdf),
    h('section', { 'aria-label': 'Relax' }, h('h2', { class: 'explore-h' }, 'Relax'), h('p', { class: 'explore-p' }, 'Pick a place, set a timer and take a break.'), h('div', { class: 'places' }, places))) };
}
