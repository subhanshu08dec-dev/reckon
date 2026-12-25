import type { Op } from '../core/types.ts';
import { svg } from './dom.ts';
import { EYES, HAIR, HEAD } from './hero.ts';
import { animate, EASE } from './motion.ts';

export type Mood = 'calm' | 'happy' | 'proud' | 'asleep' | 'thinking';

const eye = ([x, y, a, b, r]: number[]): string => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" transform="rotate(${r} ${x} ${y})"/>`;
/** Closed eyes as strokes: arched up when happy, resting down when asleep. */
const arc = ([x, y, a]: number[], up: number): string => { const w = a * 1.35; return `<path d="M${x - w} ${y + up * 5}Q${x} ${y - up * 11} ${x + w} ${y + up * 5}"/>`; };
const hair = HAIR.map(([d, x, y]) => `<path class="lick" style="transform-origin:${x}px ${y}px" d="${d}"/>`).join('') + `<path d="${HEAD}"/>`;

/** The app's character: a head of ink with hair like licks of fire, the same one as on the icon. It speaks with its eyes. */
export class Bead {
  readonly el: SVGSVGElement;
  constructor(mood: Mood = 'calm', op: Op | 'mix' | 'rev' = 'mix') {
    this.el = svg(`<svg class="bead" data-op="${op}" viewBox="0 0 160 132" aria-hidden="true"><g class="bead-all"><g class="bead-rim">${hair}</g><g class="bead-ink">${hair}</g>
      <g class="bead-look"><g class="eyes-open"><g class="bead-blink">${EYES.map(eye).join('')}</g></g><g class="eyes-happy">${EYES.map((e) => arc(e, 1)).join('')}</g><g class="eyes-asleep">${EYES.map((e) => arc([e[0], e[1] + 6, e[2]], -0.7)).join('')}</g></g></g></svg>`);
    this.mood(mood);
  }
  mood(m: Mood): void { this.el.dataset.mood = m; }
  /** The hair swings behind every move. */
  private swing(size: number, delay = 0): void {
    this.el.querySelectorAll<SVGElement>('.lick').forEach((l, i) => {
      const k = size * (i % HAIR.length < 4 ? 1 : -1) * (0.7 + (i % 3) * 0.25);
      animate(l, [{ transform: 'none' }, { transform: `rotate(${k}deg)`, offset: 0.24 }, { transform: `rotate(${-k * 0.7}deg)`, offset: 0.52 }, { transform: `rotate(${k * 0.3}deg)`, offset: 0.78 }, { transform: 'none' }], { duration: 760, delay: delay + (i % HAIR.length) * 9, easing: 'ease-in-out', fill: 'none' });
    });
  }
  /** A small jump with squash on both ends. */
  hop(height = 26): void {
    animate(this.el, [
      { transform: 'none' }, { transform: 'scale(1.12,.84)', offset: 0.14 }, { transform: `translateY(${-height}%) scale(.94,1.08)`, offset: 0.42 },
      { transform: 'translateY(0) scale(1.1,.88)', offset: 0.68 }, { transform: 'scale(.98,1.03)', offset: 0.85 }, { transform: 'none' },
    ], { duration: 620, easing: 'ease-in-out', fill: 'none' });
    this.swing(9);
  }
  nudge(): void { animate(this.el, [{ transform: 'scale(1.1,.92)' }, { transform: 'none' }], { ease: EASE.pop, fill: 'none' }); this.swing(5); }
}
