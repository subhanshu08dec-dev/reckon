import type { Op } from '../core/types.ts';
import { svg } from './dom.ts';
import { animate, EASE } from './motion.ts';

export type Mood = 'calm' | 'happy' | 'proud' | 'asleep' | 'thinking';
let uid = 0;

/** The app's character: a soft plus sign, the same creature as on the icon. It takes the colour of whatever is being practised. */
export class Bead {
  readonly el: SVGSVGElement;
  constructor(mood: Mood = 'calm', op: Op | 'mix' | 'rev' = 'mix') {
    const id = `bead${uid++}`;
    this.el = svg(`<svg class="bead" data-op="${op}" viewBox="0 0 160 132" aria-hidden="true">
      <defs>
        <radialGradient id="${id}a" gradientUnits="userSpaceOnUse" cx="58" cy="16" r="124"><stop offset="0" stop-color="#fff"/><stop offset=".2" stop-color="var(--op-lit)"/><stop offset=".6" stop-color="var(--op)"/><stop offset="1" stop-color="var(--op-deep)"/></radialGradient>
        <filter id="${id}s" filterUnits="userSpaceOnUse" x="-10" y="-10" width="180" height="152"><feGaussianBlur stdDeviation="4"/><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 22 -10"/></filter>
      </defs>
      <g class="bead-all">
        <g fill="none" stroke="url(#${id}a)" stroke-linecap="round" filter="url(#${id}s)"><path stroke-width="58" d="M80 34V98M46 66H114"/></g>
        <path d="M62 30C65 20 73 15 82 14M28 58C31 51 36 48 43 47" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".75"/>
        <g class="bead-face" stroke-linecap="round">
          <g class="eyes-open"><g class="bead-blink"><rect x="57" y="48" width="13" height="25" rx="6.500" transform="rotate(-8 63 60)"/><rect x="91" y="48" width="13" height="25" rx="6.500" transform="rotate(-8 97 60)"/></g></g>
          <g class="eyes-happy" fill="none" stroke="#17150F" stroke-width="6"><path d="M49 63q10-15 20 0"/><path d="M91 63q10-15 20 0"/></g>
          <g class="eyes-asleep" fill="none" stroke="#17150F" stroke-width="5"><path d="M50 60q9 8 18 0"/><path d="M92 60q9 8 18 0"/></g>
          <path class="mouth-calm" d="M72 82q8 7 16 0" fill="none" stroke="#17150F" stroke-width="5"/>
          <path class="mouth-happy" d="M66 78h28q-1 18-14 18T66 78Z" stroke="#17150F" stroke-width="3" stroke-linejoin="round"/>
          <path class="mouth-flat" d="M73 85h14" fill="none" stroke="#17150F" stroke-width="5"/>
        </g>
      </g></svg>`);
    this.mood(mood);
  }
  mood(m: Mood): void { this.el.dataset.mood = m; }
  /** A small jump with squash on both ends. */
  hop(height = 26): void {
    animate(this.el, [
      { transform: 'none' }, { transform: 'scale(1.14,.82)', offset: 0.14 }, { transform: `translateY(${-height}%) scale(.92,1.1)`, offset: 0.42 },
      { transform: 'translateY(0) scale(1.12,.86)', offset: 0.68 }, { transform: 'scale(.97,1.04)', offset: 0.85 }, { transform: 'none' },
    ], { duration: 620, easing: 'ease-in-out', fill: 'none' });
  }
  nudge(): void { animate(this.el, [{ transform: 'scale(1.12,.9)' }, { transform: 'none' }], { ease: EASE.pop, fill: 'none' }); }
}
