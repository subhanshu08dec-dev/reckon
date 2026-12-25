import { h, svg } from './dom.ts';
import { animate, clamp, EASE } from './motion.ts';

export interface Point { /** Shown under the graph. */ tick: string; label: string; value: number | null }
export interface ChartData {
  kind: 'bars' | 'line';
  name: string;
  points: Point[];
  text: (v: number) => string;
  /** Short form for the scale at the side. */ mark: (v: number) => string;
  range: [number, number];
  empty: string;
  /** What stands on the right above the graph. */ side?: [value: string, name: string];
}

/**
 * One graph for the whole app: bars for amounts, a line for rates. Everything has a fixed place and height,
 * so nothing below or beside it moves when another day or another measure is chosen.
 */
export class Chart {
  readonly el: HTMLElement;
  private readonly value = h('b', { class: 'num' });
  private readonly label = h('span');
  private readonly side = h('div', { class: 'graph-side' });
  private readonly plot = h('div', { class: 'graph-plot', role: 'group' });
  private readonly scale = h('div', { class: 'graph-scale num', 'aria-hidden': 'true' });
  private readonly ticks = h('div', { class: 'graph-ticks', 'aria-hidden': 'true' });
  private cols: HTMLElement[] = [];
  private data!: ChartData;
  private at = -1;

  constructor(first: ChartData) {
    this.el = h('div', { class: 'graph' }, h('div', { class: 'graph-head' }, h('div', { 'aria-live': 'polite' }, this.value, this.label), this.side),
      h('div', { class: 'graph-box' }, h('div', { class: 'graph-lines', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), this.plot, this.scale), this.ticks);
    // A sideways slide reads one day after another. An up or down swipe stays with the page.
    let startX = 0, sliding = false, down = false;
    this.plot.addEventListener('pointerdown', (e) => { down = true; sliding = false; startX = e.clientX; });
    this.plot.addEventListener('pointermove', (e) => {
      if (!down) return;
      if (!sliding && Math.abs(e.clientX - startX) > 8) sliding = true;
      if (!sliding) return;
      const r = this.plot.getBoundingClientRect();
      this.choose(clamp(Math.floor(((e.clientX - r.left) / r.width) * this.cols.length), 0, this.cols.length - 1));
    });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave'] as const) this.plot.addEventListener(t, () => { down = false; });
    this.show(first, false);
  }

  show(data: ChartData, moving = true): void {
    this.data = data;
    const { points: all, range: [lo, hi] } = data, n = all.length, up = (v: number): number => clamp((v - lo) / (hi - lo), 0, 1) * 100;
    this.el.dataset.kind = data.kind;
    this.el.style.setProperty('--n', String(n));
    this.plot.setAttribute('aria-label', data.name);
    this.side.replaceChildren(...(data.side ? [h('b', { class: 'num' }, data.side[0]), h('span', null, data.side[1])] : []));
    this.scale.replaceChildren(...[hi, (lo + hi) / 2, lo].map((v) => h('span', null, data.mark(v))));
    this.ticks.replaceChildren(...all.map((p) => h('span', null, p.tick)));
    const fills: HTMLElement[] = [];
    this.cols = all.map((p, i) => {
      const y = p.value === null ? 0 : Math.max(data.kind === 'bars' ? 5 : 0, up(p.value)), mark = h('i', { style: data.kind === 'bars' ? { transform: `translateY(${100 - y}%)` } : { bottom: `${y}%` } });
      if (p.value !== null) fills.push(mark);
      return h('button', { class: `graph-col${p.value === null ? ' none' : ''}`, 'aria-label': `${p.label}: ${p.value === null ? data.empty : data.text(p.value)}`, on: { click: () => this.choose(i) } }, h('span', null, mark));
    });
    const known = all.flatMap((p, i) => (p.value === null ? [] : [[((i + 0.5) / n) * 100, 100 - up(p.value)] as const]));
    const line = data.kind === 'line' && known.length > 1 && curve(known);
    this.plot.replaceChildren(...(line ? [h('div', { class: 'graph-curve' }, svg(`<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="graph-area" d="${line}L${known.at(-1)![0]} 100L${known[0][0]} 100Z"/><path class="graph-stroke" d="${line}"/></svg>`))] : []), ...this.cols);
    const last = all.findLastIndex((p) => p.value !== null);
    this.choose(this.at < 0 ? (last < 0 ? n - 1 : last) : this.at);
    if (!moving) return;
    if (data.kind === 'bars') fills.forEach((f, i) => animate(f, [{ transform: 'translateY(100%)' }, { transform: f.style.transform }], { ease: EASE.glide, delay: i * 25, fill: 'backwards' }));
    else animate(this.plot, [{ opacity: 0, clipPath: 'inset(-12px 100% -12px -12px)' }, { opacity: 1, offset: 0.3 }, { opacity: 1, clipPath: 'inset(-12px -12px -12px -12px)' }], { duration: 620, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'none' });
  }

  private choose(i: number): void {
    this.at = i;
    const p = this.data.points[i];
    this.cols.forEach((c, j) => { c.classList.toggle('on', i === j); (this.ticks.children[j] as HTMLElement).classList.toggle('on', i === j); });
    this.value.textContent = p.value === null ? this.data.empty : this.data.text(p.value);
    this.label.textContent = p.label;
  }
}

/** A smooth line that never swings past its own points. */
export function curve(p: (readonly [number, number])[]): string {
  const slope = p.slice(1).map((b, i) => (b[1] - p[i][1]) / (b[0] - p[i][0]));
  const at = p.map((_, i) => (i === 0 ? slope[0] : i === p.length - 1 ? slope[i - 1] : slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])));
  const f = (v: number): string => v.toFixed(2);
  return `M${f(p[0][0])} ${f(p[0][1])}` + p.slice(1).map((b, i) => { const a = p[i], third = (b[0] - a[0]) / 3; return `C${f(a[0] + third)} ${f(a[1] + at[i] * third)} ${f(b[0] - third)} ${f(b[1] - at[i + 1] * third)} ${f(b[0])} ${f(b[1])}`; }).join('');
}
