import { svg } from './dom.ts';

/**
 * Glass that bends light. The rim of a thick piece of glass is round, so light entering near the edge is
 * thrown inwards: what lies behind is stretched, then mirrored along the edge, and split into colours.
 *
 * `depth` is how far the round part reaches in from the edge, `power` how far light is thrown at the very
 * edge, both in px. `split` pulls red and blue apart. It is strongest on the diagonals and nothing on the
 * two axes, which is why real glass shows colour only here and there along its rim.
 */
interface Glass { depth: number; power: number; split: number; soften: number; spread: number }
export type Bend = 'switch' | 'lens' | 'icons' | 'bar';
const GLASS: Record<Exclude<Bend, 'switch'>, Glass> = {
  lens: { depth: 9, power: 9.4, split: 2, soften: 0.3, spread: 0 },
  icons: { depth: 9, power: 9.4, split: 0, soften: 0, spread: 0.1 },
  bar: { depth: 20, power: 40, split: 0, soften: 0.35, spread: 0.045 },
};
/** Each step of the rainbow: how much further it is thrown, and its share of red, green and blue. */
const RAINBOW: [number, number, number, number][] = [
  [1, 2, 0, 0], [2 / 3, 2, 1, 0], [1 / 3, 2, 2, 0], [0, 0, 2, 0], [-1 / 3, 0, 2, 2], [-2 / 3, 0, 0, 2], [-1, 1, 0, 2],
];
/** Without colours a few close steps are averaged, which keeps curves smooth. `spread` says how far apart they are. */
const PLAIN = [-1, -0.6, -0.2, 0.2, 0.6, 1];

/** Chromium can bend what is behind an element. That includes the web view inside Android apps, which has no `window.chrome`. */
export const canBendBehind = /Chrome\/\d/.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#a) blur(1px)');
const calm = matchMedia('(prefers-reduced-transparency: reduce)');
const made = new Map<string, Promise<string>>();

/** Returns the id of a filter for glass of this size. Same sizes share one filter. */
export function bendFilter(w: number, h: number, bend: Bend): Promise<string> {
  const id = `bend-${bend}-${w}-${h}`;
  let job = made.get(id);
  if (!job) made.set(id, job = build(id, w, h, bend));
  return job;
}
/** This is heavy work, so it waits for a moment in which nothing moves. Until then the glass is clear but does not bend. */
const quiet = (after: number): Promise<void> => new Promise((r) => setTimeout(() => { if ('requestIdleCallback' in window) requestIdleCallback(() => r(), { timeout: 2000 }); else r(); }, after));
async function build(id: string, w: number, h: number, bend: Bend): Promise<string> {
  const glass = bend === 'switch' ? null : GLASS[bend], steps: [number, string][] = [];
  if (glass?.split) {
    const sum = [1, 2, 3].map((c) => RAINBOW.reduce((s, r) => s + r[c], 0));
    for (const [far, ...rgb] of RAINBOW) steps.push([far, rgb.map((v, c) => [0, 1, 2, 3, 4].map((k) => (k === c ? (v / sum[c]).toFixed(4) : 0)).join(' ')).join(' ') + ' 0 0 0 1 0']);
  }
  await quiet(450);
  const maps: { href: string; scale: number }[] = [];
  for (const far of steps.length ? steps.map(([f]) => f) : [0]) {
    if (maps.length) await quiet(0);
    const m = map(w, h, glass ? thrown(w, h, glass, far) : pressed(w, h)), ready = new Image();
    ready.src = m.href;
    await ready.decode().catch(() => undefined);
    maps.push(m);
  }
  const image = (i: number): string => `<feImage href="${maps[i].href}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m${i}"/>`;
  const move = (i: number, k: number, out: string): string => `<feDisplacementMap in="SourceGraphic" in2="m${i}" scale="${(maps[i].scale * k).toFixed(3)}" xChannelSelector="R" yChannelSelector="G" result="${out}"/>`;
  const add = (n: number, share: number): string => Array.from({ length: n - 1 }, (_, i) => `<feComposite operator="arithmetic" in="${i ? `s${i}` : 'c0'}" in2="c${i + 1}" k1="0" k2="${i ? 1 : share}" k3="${share}" k4="0" result="s${i + 1}"/>`).join('');
  const soften = glass?.soften ?? 0.4;
  let body: string;
  if (steps.length) body = steps.map(([, share], i) => `${image(i)}${move(i, 1, `d${i}`)}<feColorMatrix in="d${i}" values="${share}" result="c${i}"/>`).join('') + add(steps.length, 1);
  else if (glass) body = image(0) + PLAIN.map((k, i) => move(0, 1 + k * glass.spread, `c${i}`)).join('') + add(PLAIN.length, 1 / PLAIN.length);
  else body = image(0) + move(0, 1, 'c0');
  document.body.append(svg(`<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB">${body}${soften ? `<feGaussianBlur stdDeviation="${soften}"/>` : ''}</filter></svg>`));
  return id;
}

type Shift = (x: number, y: number) => [number, number];
/** How deep a point lies inside a pill of this size, and which way its nearest edge is. */
function edge(w: number, h: number, x: number, y: number): { deep: number; nx: number; ny: number } {
  const r = Math.min(w, h) / 2, dx = x - Math.min(Math.max(x, r), w - r), dy = y - Math.min(Math.max(y, r), h - r), dist = Math.hypot(dx, dy);
  return { deep: r - dist, nx: dist ? dx / dist : 0, ny: dist ? dy / dist : 0 };
}
function thrown(w: number, h: number, g: Glass, far: number): Shift {
  return (x, y) => {
    const { deep, nx, ny } = edge(w, h, x, y), t = Math.min(1, 1 - deep / g.depth);
    if (t <= 0) return [0, 0];
    const diagonal = ((x - w / 2) * (y - h / 2)) / ((w / 2) * (h / 2)), by = -g.power * (1 - Math.sqrt(1 - t * t)) * (1 + g.split * far * diagonal);
    return [nx * by, ny * by];
  };
}
/** The switch: its track looks smaller inside the glass, then its colour comes back as a thin line along the rim. */
function pressed(w: number, h: number): Shift {
  const r = Math.min(w, h) / 2;
  return (x, y) => {
    const { deep, nx, ny } = edge(w, h, x, y), u = Math.min(1, 1 - deep / r), by = ((u < 0.8 ? u * 1.3 : 1.04 - 0.72 * ((u - 0.8) / 0.2) ** 1.5) - u) * r;
    return [nx * by, ny * by];
  };
}

/** Red holds the sideways shift, green the up-down one. Drawn at double size for smooth curves. */
function map(w: number, h: number, shift: Shift): { href: string; scale: number } {
  const k = 2, W = w * k, H = h * k, c = document.createElement('canvas'), ctx = c.getContext('2d')!, all = new Float32Array(W * H * 2);
  c.width = W; c.height = H;
  let most = 0.01;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 2) {
    const s = shift((x + 0.5) / k, (y + 0.5) / k);
    all[i] = s[0]; all[i + 1] = s[1];
    most = Math.max(most, Math.abs(s[0]), Math.abs(s[1]));
  }
  const img = ctx.createImageData(W, H), d = img.data;
  for (let i = 0, j = 0; i < all.length; i += 2, j += 4) {
    d[j] = Math.round(127.5 + (all[i] / most) * 127.5); d[j + 1] = Math.round(127.5 + (all[i + 1] / most) * 127.5); d[j + 2] = 128; d[j + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { href: c.toDataURL(), scale: most * 2 };
}

/** Glass that stays put, such as the tab bar. */
export function bendBar(el: HTMLElement, blur: number): void {
  if (!canBendBehind || calm.matches) return;
  new ResizeObserver(() => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    if (w) void bendFilter(w, h, 'bar').then((id) => { el.style.backdropFilter = `blur(${blur}px) url(#${id}) saturate(1.3)`; });
  }).observe(el);
}
