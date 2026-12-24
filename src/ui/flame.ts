import { svg } from './dom.ts';
import { frames, reducedMotion, Spring } from './motion.ts';

/** Every shape has the same 15 points, clockwise from the bottom, so any of them can melt into any other. */
type Shape = 'flame' | 'ember' | 'ball' | 'splat' | 'tall' | 'pill' | 'spark';
type P = [number, number];
const FLAME: P[] = [[100, 226], [60, 216], [33, 184], [32, 142], [52, 102], [74, 66], [86, 18], [112, 54], [126, 92], [139, 104], [152, 78], [167, 118], [172, 160], [158, 202], [132, 220]];
const CORE: P[] = [[100, 226], [74, 219], [56, 198], [54, 172], [66, 146], [82, 122], [98, 96], [112, 118], [122, 134], [130, 146], [138, 158], [145, 172], [146, 188], [138, 208], [122, 221]];

const oval = (cx: number, cy: number, rx: number, ry: number, power = 1): P[] => FLAME.map((_, i) => {
  const a = Math.PI / 2 + (i / FLAME.length) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
  return [cx + rx * Math.sign(c) * Math.abs(c) ** power, cy + ry * Math.sign(s) * Math.abs(s) ** power];
});
const stretch = (pts: P[], sx: number, sy: number): P[] => pts.map(([x, y]) => [100 + (x - 100) * sx, 226 + (y - 226) * sy]);
const shapes = (base: P[], k: number): Record<Shape, P[]> => ({
  flame: base,
  tall: stretch(base, 0.78, 1.62).map(([x, y], i) => [i > 8 && i < 12 ? x - 14 * k : x, y]),
  ember: oval(100, 226 - 32 * k, 70 * k, 32 * k, 0.75),
  ball: oval(100, 180, 48 * k, 50 * k),
  splat: oval(100, 226 - 15 * k, 98 * k, 17 * k).map(([x, y], i) => [x, i === 6 ? y - 26 * k : y]),
  pill: oval(100, 180, 58 * k, 28 * k, 0.7),
  spark: FLAME.map((_, i) => { const a = Math.PI / 2 + (i / 15) * Math.PI * 2, r = (6 + 14 * Math.abs(Math.cos(a * 2)) ** 6) * k; return [100 + Math.cos(a) * r, 180 + Math.sin(a) * r]; }),
});

interface Layer { path: SVGPathElement; shapes: Record<Shape, P[]>; scale: number; lift: number; springs: [Spring, Spring][]; wave: number }

function outline(p: P[]): string {
  const n = p.length, f = (v: number): string => v.toFixed(1);
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 0; i < n; i++) {
    const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n], e = p[(i + 2) % n];
    d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`;
  }
  return `${d}Z`;
}
let uid = 0;
const fit = (pts: P[], s: number, lift: number): P[] => pts.map(([x, y]) => [101 + (x - 101) * s, 226 - lift + (y - 226) * s]);

/** The streak flame. Each point hangs on its own spring, so it wobbles and flickers instead of playing a loop. */
export class Flame {
  readonly el: SVGSVGElement;
  private layers: Layer[];
  private stop: (() => void) | null = null;
  private seed = Math.random() * 100;
  constructor(lit: boolean, private shape: Shape = 'flame') {
    const id = `flame${uid++}`;
    this.el = svg(`<svg class="flame" viewBox="-20 -150 240 390" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FF1F5A"/><stop offset=".55" stop-color="#FF4A1C"/><stop offset="1" stop-color="#FF8A00"/></linearGradient></defs>
      <g class="flame-cold"><path/><path/><path/></g><g class="flame-hot"><path/><path fill="url(#${id})"/><path/></g></svg>`);
    const cold = [...this.el.querySelectorAll<SVGPathElement>('.flame-cold path')], hot = [...this.el.querySelectorAll<SVGPathElement>('.flame-hot path')];
    const make = (path: SVGPathElement, base: P[], scale: number, lift: number, k: number, wave: number): Layer => {
      const all = shapes(base, 1), sized = Object.fromEntries(Object.entries(all).map(([name, pts]) => [name, name === 'flame' || name === 'tall' ? fit(pts, scale, lift) : name === 'ball' || name === 'pill' || name === 'spark' ? pts.map(([x, y]): P => [100 + (x - 100) * k, 180 + (y - 180) * k]) : fit(pts, k, lift * 0.45)])) as Record<Shape, P[]>;
      return { path, shapes: sized, scale, lift, wave, springs: sized[shape].map(([x, y], i) => { const tip = i > 3 && i < 12; return [new Spring(x, tip ? 240 : 420, tip ? 13 : 24), new Spring(y, tip ? 220 : 420, tip ? 12 : 24)]; }) };
    };
    this.layers = [make(hot[0], FLAME, 1, 0, 1, 1), make(hot[1], FLAME, 0.76, 13, 0.72, 1.3), make(hot[2], CORE, 0.62, 25, 0.4, 0.8)];
    this.cold = cold;
    this.lit(lit);
    this.draw();
  }
  private cold: SVGPathElement[];
  lit(on: boolean): void { this.el.classList.toggle('is-lit', on); }
  to(shape: Shape): void {
    this.shape = shape;
    if (reducedMotion()) { for (const l of this.layers) l.shapes[shape].forEach(([x, y], i) => { l.springs[i][0].jump(x); l.springs[i][1].jump(y); }); this.draw(); }
  }
  /** Flickers until it leaves the page. */
  burn(): this {
    if (reducedMotion()) return this;
    this.stop ??= frames((dt, time) => {
      if (!this.el.isConnected) { this.stop = null; return false; }
      const t = time * 2.1 + this.seed, sway = this.shape === 'flame' || this.shape === 'tall' ? 1 : 0;
      for (const l of this.layers) {
        l.shapes[this.shape].forEach(([x, y], i) => {
          const high = Math.max(0, (226 - y) / 210) ** 1.4 * sway * l.wave;
          l.springs[i][0].target = x + (Math.sin(t + y * 0.021) * 9 + Math.sin(t * 2.3 + i) * 3) * high;
          l.springs[i][1].target = y + Math.sin(t * 1.7 + i * 1.3) * 7 * high;
          l.springs[i][0].step(dt); l.springs[i][1].step(dt);
        });
      }
      this.draw();
    });
    return this;
  }
  private draw(): void {
    this.layers.forEach((l, i) => {
      const d = outline(l.springs.map(([x, y]): P => [x.value, y.value]));
      l.path.setAttribute('d', d);
      this.cold[i].setAttribute('d', d);
    });
  }
}
