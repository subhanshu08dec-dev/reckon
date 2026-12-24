import { feedback } from '../services/feedback.ts';
import { h, svg } from './dom.ts';
import { clamp, frames, mix, reducedMotion, Spring } from './motion.ts';

/** deep, body and hot edge of the liquid, from empty (red) to full (green). */
const HEAT: [number, number[], number[], number[]][] = [
  [0, [214, 20, 40], [240, 40, 56], [255, 66, 69]],
  [0.38, [232, 96, 10], [250, 124, 24], [255, 146, 48]],
  [0.68, [240, 160, 0], [250, 188, 0], [255, 204, 0]],
  [0.92, [70, 176, 70], [84, 200, 84], [120, 216, 90]],
  [1, [34, 170, 72], [52, 199, 89], [72, 214, 108]],
];
function heat(v: number): string[] {
  const i = Math.max(1, HEAT.findIndex(([at]) => at >= v)), [a, ...from] = HEAT[i - 1], [b, ...to] = HEAT[i], t = clamp((v - a) / (b - a), 0, 1);
  return from.map((c, k) => `rgb(${c.map((x, j) => Math.round(mix(x, to[k][j], t))).join(' ')})`);
}
/** One full wave. Two of them stacked can scroll forever without a seam. */
const WAVE = 'M0 0C7 12.5 7 37.5 0 50S-7 87.5 0 100C7 112.5 7 137.5 0 150S-7 187.5 0 200H-12V0Z';

interface TubeOptions {
  value: number;
  /** Take the colour from this value instead of the level, e.g. accuracy while the level shows progress. */
  tone?: number;
  /** Let this element share the light, for the glow under a card. */
  glow?: HTMLElement;
  /** Fixed colour of an operation instead of red to green. */
  tint?: boolean;
  input?: { label: string; min: number; max: number; step: number; text: (v: number) => string; onInput: (v: number) => void; onCommit?: (v: number) => void };
}

/** A glass tube of glowing liquid with a moving edge. Shows progress, or works as a slider. */
export class Tube {
  readonly el: HTMLElement;
  private level: Spring;
  private tone: Spring;
  private fill: HTMLElement;
  private edge: SVGSVGElement;
  private stop: (() => void) | null = null;
  private followsLevel: boolean;

  constructor(private o: TubeOptions) {
    this.edge = svg(`<svg class="tube-edge" viewBox="-6 0 20 200" preserveAspectRatio="none" aria-hidden="true"><path d="${WAVE}"/></svg>`);
    this.fill = h('div', { class: 'tube-fill' }, h('div', { class: 'tube-body' }), this.edge);
    this.el = h('div', { class: `tube${o.tint ? ' tube-tint' : ''}` }, this.fill, h('i', { class: 'tube-rim' }));
    this.followsLevel = o.tone === undefined;
    const { input } = o, start = input ? this.toLevel(o.value) : this.shown(o.value);
    this.level = new Spring(start, 120, 13);
    this.tone = new Spring(o.tone ?? o.value, 90, 18);
    if (input) this.makeSlider(input);
    this.draw();
  }
  set(value: number, tone = value): void {
    this.o.value = value;
    this.level.target = this.o.input ? this.toLevel(value) : this.shown(value);
    this.tone.target = clamp(tone, 0, 1);
    if (reducedMotion() || !this.el.isConnected) { this.level.jump(this.level.target); this.tone.jump(this.tone.target); this.draw(); return; }
    this.stop ??= frames((dt) => {
      this.level.step(dt); this.tone.step(dt);
      this.draw();
      if (!this.el.isConnected || (this.level.resting && this.tone.resting)) { this.stop = null; return false; }
    });
  }
  /** An empty tube keeps a red sliver, a full one hides the edge. */
  private shown(v: number): number { return v <= 0 ? 0.1 : v >= 1 ? 1.05 : 0.1 + v * 0.86; }
  private toLevel(v: number): number { const { min, max } = this.o.input!; return 0.12 + ((v - min) / (max - min)) * 0.8; }

  private draw(): void {
    const v = this.level.value, t = clamp(this.followsLevel ? (this.o.input ? v : (v - 0.1) / 0.86) : this.tone.value, 0, 1);
    this.fill.style.transform = `translateX(${(v - 1) * 100}%)`;
    this.edge.style.transform = `scaleX(${1 + clamp(Math.abs(this.level.velocity) * 1.6, 0, 1.6)})`;
    this.el.style.setProperty('--lv', String(clamp(v, 0, 1)));
    if (this.o.tint) return;
    const [deep, body, hot] = heat(t);
    for (const el of [this.el, this.o.glow]) if (el) { el.style.setProperty('--deep', deep); el.style.setProperty('--body', body); el.style.setProperty('--hot', hot); }
  }
  private makeSlider(i: NonNullable<TubeOptions['input']>): void {
    const { el } = this;
    let value = this.o.value, id = -1, startX = 0, startY = 0, active = false;
    const say = (): void => { el.setAttribute('aria-valuenow', String(value)); el.setAttribute('aria-valuetext', i.text(value)); };
    const change = (v: number): void => {
      const next = clamp(Math.round((v - i.min) / i.step) * i.step + i.min, i.min, i.max);
      if (next === value) return;
      value = next;
      feedback.tick(); say(); this.set(value); i.onInput(value);
    };
    const at = (e: PointerEvent): number => { const r = el.getBoundingClientRect(); return i.min + clamp(((e.clientX - r.left) / r.width - 0.12) / 0.8, 0, 1) * (i.max - i.min); };
    for (const [k, v] of Object.entries({ role: 'slider', tabindex: '0', 'aria-label': i.label, 'aria-valuemin': i.min, 'aria-valuemax': i.max })) el.setAttribute(k, String(v));
    el.classList.add('tube-input');
    say();
    el.addEventListener('pointerdown', (e) => { if (e.button) return; id = e.pointerId; startX = e.clientX; startY = e.clientY; active = false; });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      if (!active && Math.abs(e.clientX - startX) > 4 && Math.abs(e.clientX - startX) > Math.abs(e.clientY - startY)) { active = true; el.setPointerCapture(id); }
      if (active) change(at(e));
    });
    const end = (e: PointerEvent): void => { if (e.pointerId !== id) return; id = -1; if (e.type === 'pointerup') change(at(e)); i.onCommit?.(value); };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      if (!d) return;
      e.preventDefault(); change(value + d * i.step); i.onCommit?.(value);
    });
  }
}
