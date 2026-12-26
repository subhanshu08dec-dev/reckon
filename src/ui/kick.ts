import { linesOf, LINES, words } from '../core/motivation.ts';
import type { DayKey } from '../core/dates.ts';
import { feedback } from '../services/feedback.ts';
import { voice } from '../services/voice.ts';
import { h } from './dom.ts';
import { icon } from './icons.ts';
import { sing } from './lyrics.ts';
import { animate, EASE, reducedMotion } from './motion.ts';
import { toast } from './sheet.ts';

/** Which of today's lines was last on the card, so it is still there on coming back. */
const kept = { day: '', at: 0 };

/** The card with the day's hard words. A tap brings the next of the five, the button speaks it, and the words light up as they are said. */
export function kickCard(day: DayKey): { el: HTMLElement; leave: () => void } {
  if (kept.day !== day) { kept.day = day; kept.at = 0; }
  const five = linesOf(day);
  const say = h('div', { class: 'kick-words', 'aria-live': 'polite' }), marks = h('div', { class: 'kick-marks', 'aria-hidden': 'true' }, five.map(() => h('i')));
  const heat = h('div', { class: 'kick-heat', 'aria-hidden': 'true' }), ring = h('i', { class: 'kick-ring', 'aria-hidden': 'true' });
  const button = h('button', { class: 'kick-voice', 'aria-label': 'Hear it', on: { click: (e: Event) => { e.stopPropagation(); void speak(); } } }, ring, icon('speaker'), icon('pause'), icon('play'));
  const face = h('button', { class: 'kick-face', 'aria-label': 'Next line', on: { click: next } });
  const el = h('section', { class: 'kick', 'aria-label': 'Motivation' }, heat, face, say, h('div', { class: 'kick-foot' }, marks, h('small', null, 'Voice by ElevenLabs'), button));
  let state: 'still' | 'loading' | 'speaking' | 'held' = 'still', song: { stop: () => void; hold: (on: boolean) => void } | null = null;
  draw();
  const early = window.setTimeout(() => void voice.ready(), 2500), hidden = (): void => { if (document.hidden) hush(); };
  document.addEventListener('visibilitychange', hidden);

  function draw(): void {
    const { text, shout } = words(LINES[five[kept.at]]);
    say.lang = /[ऀ-ॿ]/.test(text) ? 'hi' : 'en';
    say.replaceChildren(h('div', { class: 'kick-text' }, h('p', null, text), shout && h('strong', null, shout)));
    [...marks.children].forEach((m, i) => m.classList.toggle('on', i === kept.at));
  }
  function next(): void {
    hush(); feedback.tap();
    kept.at = (kept.at + 1) % five.length;
    if (reducedMotion()) { draw(); return; }
    const from = say.offsetHeight;
    draw();
    const to = say.offsetHeight, [p, s] = say.firstElementChild!.children;
    if (from !== to) animate(say, [{ height: `${from}px` }, { height: `${to}px` }], { duration: 260, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'none' });
    animate(p, [{ opacity: 0, transform: 'translateX(26px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'none' });
    // The shout lands like a stamp.
    if (s) { animate(s, [{ opacity: 0, transform: 'scale(1.5)' }, { opacity: 1, transform: 'none' }], { ease: EASE.snap, delay: 110, fill: 'backwards' }); }
  }
  function show(to: typeof state): void { state = to; el.dataset.voice = to; button.setAttribute('aria-label', to === 'still' ? 'Hear it' : to === 'held' ? 'Go on' : 'Pause'); }
  function hush(): void { voice.stop(); song?.stop(); song = null; if (state !== 'still') show('still'); }
  async function speak(): Promise<void> {
    if (song) { feedback.tap(); const on = state === 'speaking'; song.hold(on); show(on ? 'held' : 'speaking'); return; }
    if (state !== 'still') { hush(); return; }
    feedback.tap(); show('loading');
    const mine = voice.turn;
    try {
      const r = await voice.load(five[kept.at]);
      if (mine !== voice.turn) return;
      show('speaking');
      song = sing(say, r, { feel: (loud) => { heat.style.transform = `scale(${(1 + loud * 0.3).toFixed(3)})`; heat.style.opacity = (0.55 + loud * 0.45).toFixed(3); ring.style.transform = `scale(${(1 + loud * 0.42).toFixed(3)})`; }, over: hush });
    } catch (e) { hush(); sorry(e); }
  }
  function sorry(e: unknown): void { toast((e as Error)?.message === 'not yet' ? 'This voice is still being recorded. Try again later.' : navigator.onLine ? 'The voice could not be loaded. Try again.' : 'Connect to the internet once to get today’s voices.'); }
  return { el, leave: () => { clearTimeout(early); document.removeEventListener('visibilitychange', hidden); hush(); } };
}
