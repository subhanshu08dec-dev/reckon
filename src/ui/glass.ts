import { svg } from './dom.ts';

/**
 * Lensing. Light passing through the rim of a glass control bends, so what lies behind is squeezed,
 * mirrored and split into colours there. A small map tells the browser, for every point of the glass,
 * where to look instead. `u` runs from 0 on the centre line to 1 at the rim; the bend returns the `u` to show.
 */
export type Bend = 'switch' | 'lens' | 'clear' | 'bar';
const over = (u: number, from: number, to = 1): number => Math.min(1, Math.max(0, (u - from) / (to - from)));
const BENDS: Record<Bend, (u: number) => number> = {
  // The track looks smaller inside, then its colour comes back as a thin line along the rim.
  switch: (u) => (u < 0.8 ? u * 1.3 : 1.04 - 0.72 * ((u - 0.8) / 0.2) ** 1.5),
  // What lies behind the lens: the edge of the bar is lifted towards the middle, then everything folds back at the rim.
  lens: (u) => u + 0.13 * Math.sin((Math.PI / 2) * over(u, 0.3, 0.84)) - 0.86 * over(u, 0.84) ** 1.25,
  // Symbols and words in the lens: untouched, only squeezed at the very rim. Folding them would leave crumbs.
  clear: (u) => u + 0.2 * over(u, 0.85) ** 1.6,
  // The bar: straight in the middle, stretched towards its edges, mirrored along them.
  bar: (u) => (u < 0.36 ? u : 0.36 + 0.25 * Math.sin((Math.PI / 2) * over(u, 0.36, 0.8)) - 0.26 * over(u, 0.8) ** 1.4),
};
/** How far red and blue drift apart. */
const SPLIT = 0.17;
export const canBendBehind = 'chrome' in window && CSS.supports('backdrop-filter', 'url(#a) blur(1px)');
const calm = matchMedia('(prefers-reduced-transparency: reduce)');
const made = new Map<string, Promise<string>>();

/** Returns the id of a filter for glass of this size. Same sizes share one filter. */
export function bendFilter(w: number, h: number, bend: Bend, colours = false): Promise<string> {
  const id = `bend-${bend}-${w}-${h}${colours ? '-c' : ''}`;
  let job = made.get(id);
  if (!job) made.set(id, job = build(id, w, h, bend, colours));
  return job;
}
async function build(id: string, w: number, h: number, bend: Bend, colours: boolean): Promise<string> {
  const { href, scale } = map(w, h, BENDS[bend]), ready = new Image();
  ready.src = href;
  await ready.decode().catch(() => undefined);
  const move = (s: number, out: string): string => `<feDisplacementMap in="SourceGraphic" in2="map" scale="${(scale * s).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="${out}"/>`;
  const only = (from: string, row: number, out: string): string => `<feColorMatrix in="${from}" result="${out}" values="${[0, 1, 2].map((r) => [0, 1, 2, 3, 4].map((c) => (r === row && c === r ? 1 : 0)).join(' ')).join(' ')} 0 0 0 1 0"/>`;
  // Red bends a little less than blue, which gives the rainbow at the rim.
  const steps = colours
    ? move(1 - SPLIT, 'r') + move(1, 'g') + move(1 + SPLIT, 'b') + only('r', 0, 'r1') + only('g', 1, 'g1') + only('b', 2, 'b1') + '<feBlend in="r1" in2="g1" mode="screen" result="rg"/><feBlend in="rg" in2="b1" mode="screen" result="o"/><feGaussianBlur in="o" stdDeviation=".5"/>'
    : move(1, 'o') + (bend === 'clear' ? '' : '<feGaussianBlur in="o" stdDeviation=".45"/>');
  document.body.append(svg(`<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB"><feImage href="${href}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>${steps}</filter></svg>`));
  return id;
}

/** Red holds the sideways shift, green the up-down one. Drawn at double size for smooth curves. */
function map(w: number, h: number, bend: (u: number) => number): { href: string; scale: number } {
  const k = 2, W = w * k, H = h * k, r = Math.min(W, H) / 2, c = document.createElement('canvas'), ctx = c.getContext('2d')!;
  c.width = W; c.height = H;
  let most = 0;
  for (let u = 0; u <= 1; u += 0.01) most = Math.max(most, Math.abs(bend(u) - u));
  const img = ctx.createImageData(W, H), d = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x + 0.5 - Math.min(Math.max(x + 0.5, r), W - r), dy = y + 0.5 - Math.min(Math.max(y + 0.5, r), H - r), dist = Math.hypot(dx, dy) || 1, u = Math.min(1, dist / r), off = (bend(u) - u) / most, i = (y * W + x) * 4;
    d[i] = 127.5 + (dx / dist) * off * 127; d[i + 1] = 127.5 + (dy / dist) * off * 127; d[i + 2] = 128; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { href: c.toDataURL(), scale: (most * r * 2) / k };
}

/** Glass that stays put, such as the tab bar. Clear, with a bent rim. */
export function bendBar(el: HTMLElement, blur: number): void {
  if (!canBendBehind || calm.matches) return;
  new ResizeObserver(() => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    if (w) void bendFilter(w, h, 'bar').then((id) => { el.style.backdropFilter = `blur(${blur}px) url(#${id}) saturate(1.5)`; });
  }).observe(el);
}
