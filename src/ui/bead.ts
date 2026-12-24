import type { Op } from '../core/types.ts';
import { svg } from './dom.ts';
import { animate, EASE } from './motion.ts';

export type Mood = 'calm' | 'happy' | 'proud' | 'asleep' | 'thinking';
let uid = 0;

/** The app's character: one bead off an abacus. It takes the colour of whatever is being practised. */
export class Bead {
  readonly el: SVGSVGElement;
  constructor(mood: Mood = 'calm', op: Op | 'mix' | 'rev' = 'mix') {
    const id = `bead${uid++}`;
    this.el = svg(`<svg class="bead" data-op="${op}" viewBox="0 0 160 132" aria-hidden="true">
      <defs>
        <radialGradient id="${id}a" cx=".36" cy=".2" r=".95"><stop offset="0" stop-color="#fff"/><stop offset=".22" stop-color="var(--op-lit)"/><stop offset=".62" stop-color="var(--op)"/><stop offset="1" stop-color="var(--op-deep)"/></radialGradient>
        <clipPath id="${id}c"><path d="M80 8c18 0 27 2 37 11l33 35q11 11 0 23l-33 36c-10 9-19 11-37 11s-27-2-37-11L10 77Q-1 65 10 54l33-35C53 10 62 8 80 8Z"/></clipPath>
      </defs>
      <g class="bead-all">
        <g clip-path="url(#${id}c)">
          <rect width="160" height="132" fill="url(#${id}a)"/>
          <path d="M0 66C40 78 120 78 160 66V132H0Z" fill="var(--op-deep)" opacity=".28"/>
          <ellipse cx="80" cy="11" rx="26" ry="6.5" fill="#1b1a16" opacity=".5"/>
          <path d="M31 45C42 30 50 23 66 19" stroke="#fff" stroke-width="7" stroke-linecap="round" fill="none" opacity=".8"/>
          <path d="M40 112C62 122 98 122 120 112" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".35"/>
        </g>
        <g class="bead-face" stroke-linecap="round">
          <g class="eyes-open"><g class="bead-blink"><ellipse cx="59" cy="60" rx="9" ry="12"/><ellipse cx="101" cy="60" rx="9" ry="12"/><circle cx="62.5" cy="55" r="3.6" fill="#fff"/><circle cx="104.500" cy="55" r="3.6" fill="#fff"/></g></g>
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
