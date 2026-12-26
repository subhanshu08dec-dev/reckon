import { linesOf, LINES, words } from '../core/motivation.ts';
import type { DayKey } from '../core/dates.ts';
import { feedback } from '../services/feedback.ts';
import { voice } from '../services/voice.ts';
import { h } from './dom.ts';
import { icon } from './icons.ts';
import { animate, EASE, frames, reducedMotion } from './motion.ts';
import { toast } from './sheet.ts';

/** Which of today's lines was last on the card, so it is still there on coming back. */
const kept = { day: '', at: 0 };

/** The card with the day's hard words. A tap brings the next of the five, the button speaks it. */
export function kickCard(day: DayKey): { el: HTMLElement; leave: () => void } {
  if (kept.day !== day) { kept.day = day; kept.at = 0; }
  const five = linesOf(day);
  const say = h('div', { class: 'kick-words', 'aria-live': 'polite' }), marks = h('div', { class: 'kick-marks', 'aria-hidden': 'true' }, five.map(() => h('i')));
  const bars = h('span', { class: 'kick-bars', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4].map(() => h('i')));
  const button = h('button', { class: 'kick-voice', 'aria-label': 'Hear it', on: { click: (e: Event) => { e.stopPropagation(); void speak(); } } }, icon('speaker'), bars);
  const face = h('button', { class: 'kick-face', 'aria-label': 'Next line', on: { click: next } });
  const el = h('section', { class: 'kick', 'aria-label': 'Motivation' }, h('div', { class: 'kick-heat', 'aria-hidden': 'true' }), face, say, h('div', { class: 'kick-foot' }, marks, h('small', null, 'Voice by ElevenLabs'), button));
  let state: 'still' | 'loading' | 'speaking' = 'still', halt: () => void = () => undefined;
  draw();
  const early = window.setTimeout(() => void voice.ready(), 2500), hidden = (): void => { if (document.hidden) hush(); };
  document.addEventListener('visibilitychange', hidden);

  function draw(): void {
    const { text, shout } = words(LINES[five[kept.at]]);
    say.lang = /[ऀ-ॿ]/.test(text) ? 'hi' : 'en';
    say.replaceChildren(h('p', null, text), ...(shout ? [h('strong', null, shout)] : []));
    [...marks.children].forEach((m, i) => m.classList.toggle('on', i === kept.at));
  }
  function next(): void {
    hush(); feedback.tap();
    kept.at = (kept.at + 1) % five.length;
    if (reducedMotion()) { draw(); return; }
    const from = say.offsetHeight;
    draw();
    const to = say.offsetHeight, [p, s] = say.children;
    if (from !== to) animate(say, [{ height: `${from}px` }, { height: `${to}px` }], { duration: 260, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'none' });
    animate(p, [{ opacity: 0, transform: 'translateX(26px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'none' });
    // The shout lands like a stamp.
    if (s) { animate(s, [{ opacity: 0, transform: 'scale(1.5)' }, { opacity: 1, transform: 'none' }], { ease: EASE.snap, delay: 110, fill: 'backwards' }); }
  }
  function show(to: typeof state): void { state = to; el.dataset.voice = to; button.setAttribute('aria-label', to === 'still' ? 'Hear it' : 'Stop'); }
  function hush(): void { voice.stop(); halt(); halt = () => undefined; el.style.removeProperty('--loud'); if (state !== 'still') show('still'); }
  async function speak(): Promise<void> {
    if (state !== 'still') { hush(); return; }
    feedback.tap(); show('loading');
    try {
      if (!await voice.play(five[kept.at], hush)) return;
      show('speaking');
      let loud = 0;
      halt = frames(() => {
        const now = voice.level(); loud += (now - loud) * (now > loud ? 0.5 : 0.16);
        el.style.setProperty('--loud', loud.toFixed(3));
        [...bars.children].forEach((b, i) => { (b as HTMLElement).style.transform = `scaleY(${(0.16 + loud * [0.55, 0.85, 1, 0.8, 0.5][i] * (0.8 + 0.2 * Math.sin(performance.now() / 70 + i * 2))).toFixed(3)})`; });
      });
    } catch (e) { hush(); toast((e as Error).message === 'not yet' ? 'This voice is still being recorded. Try again later.' : navigator.onLine ? 'The voice could not be loaded. Try again.' : 'Connect to the internet once to get today’s voices.'); }
  }
  return { el, leave: () => { clearTimeout(early); document.removeEventListener('visibilitychange', hidden); hush(); } };
}
