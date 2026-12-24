/** Springs drive everything that moves, so motion can be caught and turned around at any moment. */
export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Spring {
  velocity = 0;
  target: number;
  constructor(public value: number, public stiffness = 320, public damping = 26) { this.target = value; }
  step(dt: number): void {
    // Small fixed steps keep stiff springs stable when a frame is late.
    for (let left = Math.min(dt, 0.064); left > 0; left -= 0.004) {
      const s = Math.min(left, 0.004);
      this.velocity += (-this.stiffness * (this.value - this.target) - this.damping * this.velocity) * s;
      this.value += this.velocity * s;
    }
  }
  get resting(): boolean { return Math.abs(this.velocity) < 0.02 && Math.abs(this.value - this.target) < 0.002; }
  jump(value: number): void { this.value = this.target = value; this.velocity = 0; }
}

/** Calls `fn` every frame until it returns false or the returned function is called. */
export function frames(fn: (dt: number, time: number) => boolean | void): () => void {
  let id = 0, last = 0;
  const tick = (now: number): void => {
    const dt = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    if (fn(dt, now / 1000) !== false) id = requestAnimationFrame(tick);
    else id = 0;
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}

interface Ease { easing: string; duration: number }
const linearWorks = typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', 'linear(0, 1)');

/** Records a spring as a CSS easing, so the browser can run it off the main thread. */
function bake(stiffness: number, damping: number): Ease {
  const s = new Spring(0, stiffness, damping), points = [0];
  s.target = 1;
  while (points.length < 160) {
    s.step(1 / 60);
    points.push(Number(s.value.toFixed(4)));
    if (Math.abs(1 - s.value) < 0.001 && Math.abs(s.velocity) < 0.01) break;
  }
  points[points.length - 1] = 1;
  return { easing: linearWorks ? `linear(${points.join(',')})` : 'cubic-bezier(.2,.9,.25,1)', duration: ((points.length - 1) * 1000) / 60 };
}
export const EASE = {
  /** Fast and firm, for interface moves. */ snap: bake(560, 42),
  /** One soft overshoot, for things that arrive. */ pop: bake(420, 22),
  /** Loose and playful, for celebrations. */ bounce: bake(300, 14),
  /** Slow and calm, for large areas. */ glide: bake(150, 25),
};
for (const [name, e] of Object.entries(EASE)) {
  document.documentElement.style.setProperty(`--${name}`, e.easing);
  document.documentElement.style.setProperty(`--${name}-ms`, `${Math.round(e.duration)}ms`);
}

type Options = KeyframeAnimationOptions & { ease?: Ease };
/** Web Animations with spring easings. With reduced motion on, it only fades. */
export function animate(el: Element, keyframes: Keyframe[], { ease, ...opts }: Options = {}): Animation {
  const quiet = reducedMotion();
  const kf = quiet ? keyframes.map(({ opacity, offset }) => ({ ...(opacity === undefined ? {} : { opacity }), ...(offset === undefined ? {} : { offset }) }) as Keyframe) : keyframes;
  return el.animate(kf, { fill: 'both', ...(ease ? { duration: ease.duration, easing: ease.easing } : {}), ...opts, ...(quiet ? { duration: 120, delay: 0, iterations: 1 } : {}) });
}
export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (lo: number, hi: number, v: number): number => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };

/** Throws small shapes outward from a point inside `host`. They remove themselves. */
export function burst(host: HTMLElement, o: { x: number; y: number; count: number; colors: string[]; spread?: number; size?: number; from?: number; to?: number; dash?: boolean; lift?: number }): void {
  if (reducedMotion()) return;
  const { spread = 90, size = 6, from = 0, to = Math.PI * 2, lift = 0 } = o;
  for (let i = 0; i < o.count; i++) {
    const p = document.createElement('i'), angle = mix(from, to, (i + Math.random() * 0.8) / o.count), dist = spread * (0.55 + Math.random() * 0.6), s = size * (0.6 + Math.random() * 0.8);
    p.className = 'spark';
    p.style.cssText = `left:${o.x}px;top:${o.y}px;width:${o.dash ? s * 0.55 : s}px;height:${o.dash ? s * 2.4 : s}px;background:${o.colors[i % o.colors.length]}`;
    host.append(p);
    const x = Math.cos(angle) * dist, y = Math.sin(angle) * dist, turn = `rotate(${angle + Math.PI / 2}rad)`;
    p.animate([
      { transform: `translate(-50%,-50%) ${turn} scale(.3)`, opacity: 1 },
      { transform: `translate(calc(-50% + ${x * 0.8}px), calc(-50% + ${y * 0.8 - lift * 0.5}px)) ${turn} scale(1)`, opacity: 1, offset: 0.4 },
      { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y - lift}px)) ${turn} scale(0)`, opacity: 0.6 },
    ], { duration: 520 + Math.random() * 380, easing: 'cubic-bezier(.15,.8,.3,1)', fill: 'both' }).finished.then(() => p.remove(), () => p.remove());
  }
}
