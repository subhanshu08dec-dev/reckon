/**
 * Takes the background out of a picture. Three ways, because three kinds of pictures need different thinking:
 * ink on paper (signatures, stamps, handwriting), a drawing on a flat colour (logos), and photos.
 *
 * Every pixel on an edge is a mix of the thing and what lies behind it: seen = a · thing + (1 - a) · behind. All three ways
 * work out `a` and then the colour of the thing alone. Without the second step, a pale rim of the old background stays.
 */
export interface Img { w: number; h: number; d: Uint8ClampedArray }
export type Kind = 'ink' | 'logo' | 'photo';
export interface Ask {
  kind: Kind; /** 0 takes away the most, 1 keeps the most. */ keep: number;
  /** Ink is redrawn in this colour. */ ink?: string | null;
  /** Logos: also take the background colour out of places it is shut in. */ inside?: boolean;
  /** Logos: places that were tapped to be taken out too, 0 to 1 across the picture. */ taps?: [number, number][];
  /** Photos: how sure the phone is that a pixel belongs to the subject. */ mask?: { w: number; h: number; d: Uint8Array } | null;
}
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/* ---- Small tools ---- */
/** The largest (or smallest) value within `r` along both directions. */
function reach(src: Float32Array, w: number, h: number, r: number, most: boolean): Float32Array {
  const pass = (a: Float32Array, n: number, step: number, lines: number, jump: number): Float32Array => {
    const out = new Float32Array(a.length), q = new Int32Array(n);
    for (let l = 0; l < lines; l++) {
      const o = l * jump;
      let head = 0, tail = 0;
      for (let i = 0; i < n + r; i++) {
        if (i < n) { const v = a[o + i * step]; while (tail > head && (most ? a[o + q[tail - 1] * step] <= v : a[o + q[tail - 1] * step] >= v)) tail--; q[tail++] = i; }
        if (i >= r) { while (q[head] < i - 2 * r) head++; out[o + (i - r) * step] = a[o + q[head] * step]; }
      }
    }
    return out;
  };
  return pass(pass(src, w, 1, h, w), h, w, w, 1);
}
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = (a: Float32Array, n: number, step: number, lines: number, jump: number): Float32Array => {
    const out = new Float32Array(a.length);
    for (let l = 0; l < lines; l++) {
      const o = l * jump;
      let sum = 0, cnt = 0;
      for (let i = 0; i < Math.min(r, n); i++) { sum += a[o + i * step]; cnt++; }
      for (let i = 0; i < n; i++) {
        if (i + r < n) { sum += a[o + (i + r) * step]; cnt++; }
        if (i - r > 0) { sum -= a[o + (i - r - 1) * step]; cnt--; }
        out[o + i * step] = sum / cnt;
      }
    }
    return out;
  };
  return pass(pass(src, w, 1, h, w), h, w, w, 1);
}
/** Reads a small grid between its points, one row at a time. */
function rowOf(g: Float32Array, gw: number, gh: number, cell: number, y: number, w: number, out: Float32Array): void {
  const fy = clamp((y + 0.5) / cell - 0.5, 0, gh - 1), y0 = Math.min(gh - 1, fy | 0), y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
  for (let x = 0; x < w; x++) {
    const fx = clamp((x + 0.5) / cell - 0.5, 0, gw - 1), x0 = fx | 0, x1 = Math.min(gw - 1, x0 + 1), tx = fx - x0;
    out[x] = (g[y0 * gw + x0] * (1 - tx) + g[y0 * gw + x1] * tx) * (1 - ty) + (g[y1 * gw + x0] * (1 - tx) + g[y1 * gw + x1] * tx) * ty;
  }
}
/** The colour of the pixels that `take` says yes to, averaged in cells and spread to cells that have none. */
class Tint {
  private c: Float32Array[]; private gw: number; private gh: number;
  /** With `over`, colours are taken relative to that paper, so a shadow does not darken them. */
  constructor(img: Img, private cell: number, take: (i: number) => boolean, spread = 6, over?: Ground) {
    const { w, h, d } = img, gw = this.gw = Math.ceil(w / cell), gh = this.gh = Math.ceil(h / cell), n = new Float32Array(gw * gh), c = this.c = [0, 1, 2].map(() => new Float32Array(gw * gh));
    for (let y = 0, i = 0; y < h; y++) { const gy = ((y / cell) | 0) * gw; for (let x = 0; x < w; x++, i++) if (take(i)) { const g = gy + ((x / cell) | 0); n[g]++; c[0][g] += d[i * 4]; c[1][g] += d[i * 4 + 1]; c[2][g] += d[i * 4 + 2]; } }
    let nn: Float32Array = n, cc: Float32Array[] = c;
    const done = new Uint8Array(gw * gh);
    if (over) for (let k = 0; k < 3; k++) { const row = new Float32Array(gw); for (let gy = 0; gy < gh; gy++) { rowOf(over.g[k], over.gw, over.gh, over.cell / cell, gy, gw, row); for (let gx = 0; gx < gw; gx++) c[k][gy * gw + gx] *= 255 / Math.max(8, row[gx]); } }
    for (let r = 1; r <= spread; r *= 2) {
      nn = blur(nn, gw, gh, r); cc = cc.map((x) => blur(x, gw, gh, r));
      for (let g = 0; g < done.length; g++) if (!done[g] && nn[g] > 1e-3) { done[g] = 1; for (let k = 0; k < 3; k++) c[k][g] = cc[k][g] / nn[g]; }
    }
    for (let g = 0; g < done.length; g++) if (!done[g]) c[0][g] = -1;
  }
  /** Writes the colour near a pixel to `out`. False if there is none anywhere near. */
  at(x: number, y: number, out: number[]): boolean { const g = Math.min(this.gh - 1, (y / this.cell) | 0) * this.gw + Math.min(this.gw - 1, (x / this.cell) | 0); if (this.c[0][g] < 0) return false; out[0] = this.c[0][g]; out[1] = this.c[1][g]; out[2] = this.c[2][g]; return true; }
}

/* ---- Ink on paper ---- */
interface Ground { g: Float32Array[]; gw: number; gh: number; cell: number }
/** The paper as it would look without anything on it: every shadow and uneven light, but no strokes. */
function paper(img: Img): Ground {
  const { w, h, d } = img, cell = Math.max(1, Math.ceil(Math.max(w, h) / 280)), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), g = [0, 1, 2].map(() => new Float32Array(gw * gh));
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const x1 = Math.min(w, (gx + 1) * cell), y1 = Math.min(h, (gy + 1) * cell);
    let sum = 0, n = 0;
    for (let y = gy * cell; y < y1; y++) for (let x = gx * cell; x < x1; x++) { const i = (y * w + x) * 4; sum += d[i] + d[i + 1] + d[i + 2]; n++; }
    const mean = sum / n;
    let r = 0, gg = 0, b = 0, m = 0;
    for (let y = gy * cell; y < y1; y++) for (let x = gx * cell; x < x1; x++) { const i = (y * w + x) * 4; if (d[i] + d[i + 1] + d[i + 2] >= mean) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; m++; } }
    const at = gy * gw + gx; g[0][at] = r / m; g[1][at] = gg / m; g[2][at] = b / m;
  }
  const r = Math.max(4, Math.round(Math.max(gw, gh) * 0.066));
  return { cell, gw, gh, g: g.map((c) => {
    const shut = reach(reach(c, gw, gh, r, true), gw, gh, r, false), even = blur(blur(shut, gw, gh, 3), gw, gh, 3);
    // Where the cell itself is plain paper, it knows the light best: the edge of a shadow stays exactly where it is.
    return even.map((v, i) => { const t = clamp((c[i] / Math.max(1, shut[i]) - 0.9) / 0.07, 0, 1); return v * (1 - t) + Math.min(shut[i], c[i] * 0.5 + v * 0.5) * t; });
  }) };
}
/** How much light each pixel lacks compared to the paper under it, 0 to 255. Coloured ink counts by the light it swallows most. */
function lack(img: Img, p: Ground): Uint8Array {
  const { w, h, d } = img, out = new Uint8Array(w * h), rows = [0, 1, 2].map(() => new Float32Array(w));
  for (let y = 0, i = 0; y < h; y++) {
    for (let c = 0; c < 3; c++) rowOf(p.g[c], p.gw, p.gh, p.cell, y, w, rows[c]);
    for (let x = 0; x < w; x++, i++) { const r = d[i * 4] / Math.max(8, rows[0][x]), g = d[i * 4 + 1] / Math.max(8, rows[1][x]), b = d[i * 4 + 2] / Math.max(8, rows[2][x]); out[i] = clamp((1 - Math.min(r, g, (b + g) / 2)) * 255, 0, 255); }
  }
  return out;
}
/** What is known of a group of touching pixels. `sharp` is the steepest step in it over three pixels. */
interface Group { n: number; peak: number; sharp: number; edge: boolean; x0: number; y0: number; x1: number; y1: number }
interface Levels { lo: number; hi: number; ink: number; share: number; noise: number }
function levels(l: Uint8Array): Levels {
  const hist = new Float64Array(256);
  for (let i = 0; i < l.length; i++) hist[l[i]]++;
  const at = (share: number, from = 0): number => { let all = 0, n = 0; for (let v = from; v < 256; v++) all += hist[v]; for (let v = from; v < 256; v++) { n += hist[v]; if (n >= all * share) return v; } return 255; };
  const mid = at(0.5);
  let dev = 0; { const d2 = new Float64Array(256); for (let v = 0; v < 256; v++) d2[Math.abs(v - mid)] += hist[v]; let n = 0; for (; dev < 255; dev++) { n += d2[dev]; if (n >= l.length * 0.5) break; } }
  const noise = Math.max(1, dev * 1.48);
  // Where paper ends and ink begins (Otsu), looked for only above the noise of the paper.
  const floor = Math.min(120, Math.round(mid + noise * 3.4 + 3));
  let all = 0, sum = 0; for (let v = floor; v < 256; v++) { all += hist[v]; sum += v * hist[v]; }
  let best = floor + 20, most = -1, n0 = 0, s0 = 0;
  for (let v = floor; v < 255; v++) { n0 += hist[v]; s0 += v * hist[v]; const n1 = all - n0; if (!n0 || !n1) continue; const m = s0 / n0 - (sum - s0) / n1, q = n0 * n1 * m * m; if (q > most) { most = q; best = v; } }
  const ink = Math.max(best + 8, at(0.62, best + 1));
  let over = 0; for (let v = best; v < 256; v++) over += hist[v];
  return { lo: floor, hi: ink, ink: best, share: over / l.length, noise };
}
/** Groups of touching pixels. Calls `judge` with what is known of each; the ones it refuses are wiped. */
function groups(a: Uint8Array, w: number, h: number, judge: (g: Group) => boolean): (i: number) => Group | undefined {
  const up = new Int32Array(w * h).fill(-1), find = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const join = (i: number, j: number): void => { const p = find(i), q = find(j); if (p !== q) up[Math.max(p, q)] = Math.min(p, q); };
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (a[i]) { up[i] = i; if (x && a[i - 1]) join(i, i - 1); if (y) { if (a[i - w]) join(i, i - w); else { if (x && a[i - w - 1]) join(i, i - w - 1); if (x < w - 1 && a[i - w + 1]) join(i, i - w + 1); } } }
  const all = new Map<number, Group & { ok?: boolean }>();
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (a[i]) { const r = up[i] = find(i); let g = all.get(r); if (!g) all.set(r, g = { n: 0, peak: 0, sharp: 0, edge: false, x0: x, y0: y, x1: x, y1: y }); g.n++; if (a[i] > g.peak) g.peak = a[i]; const s = Math.max(x > 2 ? Math.abs(a[i] - a[i - 3]) : 0, y > 2 ? Math.abs(a[i] - a[i - 3 * w]) : 0); if (s > g.sharp) g.sharp = s; if (x < g.x0) g.x0 = x; if (x > g.x1) g.x1 = x; g.y1 = y; if (!x || !y || x === w - 1 || y === h - 1) g.edge = true; }
  for (const g of all.values()) g.ok = judge(g);
  for (let i = 0; i < a.length; i++) if (a[i] && !all.get(up[i])!.ok) a[i] = 0;
  return (i) => all.get(up[i]);
}
function ink(img: Img, ask: Ask): Img {
  const { w, h, d } = img, p = paper(img), l = lack(img, p), v = levels(l), k = (ask.keep - 0.5) * 2;
  // More to the right keeps fainter strokes, more to the left leaves only firm ones.
  const lo = k > 0 ? v.lo * (1 - 0.55 * k) : v.lo + (v.ink - v.lo) * -k, hi = Math.max(lo + 12, k > 0 ? v.hi * (1 - 0.35 * k) : v.hi + (255 - v.hi) * 0.25 * -k), sure = lo + (hi - lo) * 0.42;
  const a = new Uint8Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = clamp(((l[i] - lo) / (hi - lo)) * 255, 0, 255);
  const speck = Math.max(5, w * h * 3e-6), firm = ((sure - lo) / (hi - lo)) * 255;
  groups(a, w, h, (g) => {
    if (g.peak < firm || g.n < speck) return false;
    // A shadow or a crease comes and goes softly, a pen does not.
    if (g.sharp < 52) return false;
    // The rim of a table beside the paper: touches the border, large, and hardly a stroke.
    const bw = g.x1 - g.x0 + 1, bh = g.y1 - g.y0 + 1;
    return !(g.edge && g.n > bw * bh * 0.3 && (g.n > w * h * 0.012 || (g.n > w * h * 8e-4 && g.sharp < 150)));
  });
  const out = new Uint8ClampedArray(w * h * 4), flat = ask.ink ? hex(ask.ink) : null, near = flat ? null : new Tint(img, 4, (i) => a[i] > 215, 6, p), rows = [0, 1, 2].map(() => new Float32Array(w)), t = [0, 0, 0];
  for (let y = 0, i = 0; y < h; y++) {
    if (!flat) for (let c = 0; c < 3; c++) rowOf(p.g[c], p.gw, p.gh, p.cell, y, w, rows[c]);
    for (let x = 0; x < w; x++, i++) {
      if (!a[i]) continue;
      const o = i * 4, f = a[i] / 255;
      out[o + 3] = a[i];
      if (flat) { out[o] = flat[0]; out[o + 1] = flat[1]; out[o + 2] = flat[2]; continue; }
      const has = near!.at(x, y, t), // the ink as it would look on white paper in even light
         mix = clamp((f - 0.35) / 0.5, 0, 1);
      for (let c = 0; c < 3; c++) { const alone = clamp((d[o + c] / Math.max(8, rows[c][x]) - (1 - f)) / f * 255, 0, 255); out[o + c] = has ? t[c] * (1 - mix) + alone * mix : alone; }
    }
  }
  return { w, h, d: out };
}
const hex = (s: string): [number, number, number] => { const n = parseInt(s.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };

/* ---- Drawings on a flat colour ---- */
interface Back { colors: number[][]; tol: number; share: number }
/** The colours along the border. Two when the picture has a printed checkerboard that only looks like transparency. */
function border(img: Img): Back {
  const { w, h, d } = img, rim = Math.max(1, Math.round(Math.min(w, h) * 0.012)), bins = new Map<number, [number, number, number, number]>(), px: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x += y < rim || y >= h - rim || x < rim || x >= w - rim - 1 ? 1 : w - 2 * rim) { const i = (y * w + x) * 4; if (d[i + 3] < 128) continue; px.push(i); const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4, b = bins.get(k); if (b) { b[0]++; b[1] += d[i]; b[2] += d[i + 1]; b[3] += d[i + 2]; } else bins.set(k, [1, d[i], d[i + 1], d[i + 2]]); }
  const colors: number[][] = [], left = new Set(px);
  let got = 0;
  for (let k = 0; k < 2 && left.size; k++) {
    const count = new Map<number, number>();
    for (const i of left) { const q = (d[i] + 4 >> 3) << 12 | (d[i + 1] + 4 >> 3) << 6 | (d[i + 2] + 4 >> 3); count.set(q, (count.get(q) ?? 0) + 1); }
    let top = 0, n = 0; for (const [q, c] of count) if (c > n) { n = c; top = q; }
    let c = [(top >> 12) * 8, (top >> 6 & 63) * 8, (top & 63) * 8], inn = 0;
    for (let r = 0; r < 3; r++) { const s = [0, 0, 0]; inn = 0; for (const i of left) if (Math.max(Math.abs(d[i] - c[0]), Math.abs(d[i + 1] - c[1]), Math.abs(d[i + 2] - c[2])) < 20) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; inn++; } if (inn) c = s.map((v) => v / inn); }
    if (k && inn < px.length * 0.22) break;
    colors.push(c); got += inn;
    for (const i of [...left]) if (Math.max(Math.abs(d[i] - c[0]), Math.abs(d[i + 1] - c[1]), Math.abs(d[i + 2] - c[2])) < 20) left.delete(i);
  }
  const off: number[] = [];
  for (const i of px) { const v = away(d, i, colors); if (v < 24) off.push(v); }
  off.sort((a, b) => a - b);
  return { colors, share: px.length ? got / px.length : 0, tol: clamp((off[(off.length * 0.985) | 0] ?? 0) * 1.4 + 6, 15, 36) };
}
/** Distance of a pixel to the background: to its colour, or to the line between its two colours. */
function away(d: Uint8ClampedArray, i: number, colors: number[][]): number {
  const [a, b] = colors, r = d[i], g = d[i + 1], bl = d[i + 2];
  if (!a) return 255;
  let t = 0;
  if (b) { const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2]; t = clamp(((r - a[0]) * x + (g - a[1]) * y + (bl - a[2]) * z) / (x * x + y * y + z * z || 1), 0, 1); }
  const A = b ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] : a;
  return Math.max(Math.abs(r - A[0]), Math.abs(g - A[1]), Math.abs(bl - A[2]));
}
function logo(img: Img, ask: Ask): Img {
  const { w, h, d } = img, back = border(img), n = w * h, tol = back.tol * 2 ** ((0.5 - ask.keep) * 3.2), gone = new Uint8Array(n), stack = new Int32Array(n);
  const colorOf = (which: number): number[][] => (which === 1 ? back.colors : own[which - 2]), own: number[][][] = [];
  const flood = (seeds: Iterable<number>, mark: number, limit: number): void => {
    const cs = colorOf(mark);
    let top = 0;
    const try1 = (i: number): void => { if (!gone[i] && (d[i * 4 + 3] < 8 || away(d, i * 4, cs) < limit)) { gone[i] = mark; stack[top++] = i; } };
    for (const s of seeds) try1(s);
    while (top) { const i = stack[--top], x = i % w; if (x) try1(i - 1); if (x < w - 1) try1(i + 1); if (i >= w) try1(i - w); if (i < n - w) try1(i + w); }
  };
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(x, n - w + x);
  for (let y = 0; y < h; y++) edge.push(y * w, y * w + w - 1);
  flood(edge, 1, tol);
  {
    // Background colour that is shut in: the hole of an "o" should go, white writing on a coloured badge should stay.
    // The hole takes up a good part of what surrounds it, the writing only a little. `inside` takes out both.
    const shut = new Uint8Array(n), body = new Uint8Array(n);
    for (let i = 0; i < n; i++) body[i] = gone[i] ? 0 : 255;
    const seeds: number[] = [], around = groups(body, w, h, () => true), place = new Map<Group, number>();
    for (let i = 0; i < n; i++) if (!gone[i] && away(d, i * 4, back.colors) < tol * 0.8) shut[i] = 1;
    const hole = groups(shut, w, h, (g) => g.n > Math.max(10, n * 1.2e-5));
    for (let i = 0; i < n; i++) if (shut[i]) { const g = hole(i)!; let ok = place.get(g); if (ok === undefined) { const o = around(i)!; place.set(g, ok = ask.inside || g.n > (o.x1 - o.x0 + 1) * (o.y1 - o.y0 + 1) * 0.045 ? 1 : 0); } if (ok) { gone[i] = 1; if (i % w) seeds.push(i - 1); if (i % w < w - 1) seeds.push(i + 1); if (i >= w) seeds.push(i - w); if (i < n - w) seeds.push(i + w); } }
    flood(seeds, 1, tol);
  }
  for (const [tx, ty] of ask.taps ?? []) {
    const cx = clamp((tx * w) | 0, 0, w - 1), cy = clamp((ty * h) | 0, 0, h - 1), s = [0, 0, 0];
    let m = 0;
    for (let y = Math.max(0, cy - 1); y <= Math.min(h - 1, cy + 1); y++) for (let x = Math.max(0, cx - 1); x <= Math.min(w - 1, cx + 1); x++) { const i = (y * w + x) * 4; s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; m++; }
    own.push([s.map((v) => v / m)]);
    flood([cy * w + cx], own.length + 1, Math.max(tol, 16));
  }
  // Lonely dust in the background belongs to it.
  const rest = new Uint8Array(n);
  for (let i = 0; i < n; i++) rest[i] = gone[i] ? 0 : 255;
  const far = new Uint8Array(n); // how much each pixel differs from the background, for telling dust from fine print
  for (let i = 0; i < n; i++) if (rest[i]) far[i] = clamp(away(d, i * 4, back.colors), 1, 255);
  groups(far, w, h, (g) => (g.peak < tol * 3.2 ? g.n > Math.max(60, n * 1.5e-4) : g.n > Math.max(6, n * 6e-6)));
  for (let i = 0; i < n; i++) if (!far[i]) rest[i] = 0;
  // The rim: pixels close to the background may be half thing, half background.
  const band = clamp(Math.round(Math.max(w, h) / 420), 2, 5), dist = new Uint8Array(n).fill(255), from = new Uint8Array(n);
  let ring: number[] = [];
  for (let i = 0; i < n; i++) if (!rest[i]) { dist[i] = 0; from[i] = gone[i] || 1; }
  for (let i = 0; i < n; i++) if (!dist[i]) { const x = i % w; if ((x && dist[i - 1]) || (x < w - 1 && dist[i + 1]) || (i >= w && dist[i - w]) || (i < n - w && dist[i + w])) ring.push(i); }
  const rim: number[] = [];
  for (let k = 1; k <= band + 3; k++) { const next: number[] = []; for (const i of ring) { const x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && dist[j] === 255) { dist[j] = k; from[j] = from[i]; next.push(j); if (k <= band) rim.push(j); } } ring = next; }
  const out = new Uint8ClampedArray(d);
  for (let i = 0; i < n; i++) if (!dist[i]) out[i * 4 + 3] = 0;
  const R = band + 2;
  for (const i of rim) {
    const x0 = i % w, y0 = (i / w) | 0, o = i * 4, bs = colorOf(from[i]);
    // Between two colours that were both taken out lies a seam that is a mix of just those two.
    if (own.length && dist[i] <= 4) {
      let other = 0;
      for (let y = Math.max(0, y0 - 4); y <= Math.min(h - 1, y0 + 4) && !other; y++) for (let x = Math.max(0, x0 - 4); x <= Math.min(w - 1, x0 + 4); x++) { const j = y * w + x; if (!dist[j] && from[j] !== from[i]) { other = from[j]; break; } }
      if (other && away(d, o, [near2(d, o, bs), near2(d, o, colorOf(other))]) < 64) { out[o + 3] = 0; continue; }
    }
    // The nearest pixels well inside show the thing's own colour. In a thin line, the one furthest from the background does.
    let bx = o, best = -1, sum = [0, 0, 0], m = 0;
    for (let y = Math.max(0, y0 - R); y <= Math.min(h - 1, y0 + R); y++) for (let x = Math.max(0, x0 - R); x <= Math.min(w - 1, x0 + R); x++) {
      const j = y * w + x, q = (x - x0) ** 2 + (y - y0) ** 2;
      if (!dist[j] || q > R * R + 1) continue;
      const v = away(d, j * 4, bs);
      if (dist[j] > band) { const g = 1 / (1 + q); sum[0] += d[j * 4] * g; sum[1] += d[j * 4 + 1] * g; sum[2] += d[j * 4 + 2] * g; m += g; }
      if (v > best) { best = v; bx = j * 4; }
    }
    let F = m ? sum.map((v) => v / m) : [d[bx], d[bx + 1], d[bx + 2]];
    // The deep colour must explain this pixel. If it doesn't, another colour meets the edge here.
    const B = near2(d, o, bs), solve = (f: number[]): [number, number] => { const v = [f[0] - B[0], f[1] - B[1], f[2] - B[2]], q = v[0] ** 2 + v[1] ** 2 + v[2] ** 2; if (q < 60) return [1, 0]; const a = clamp(((d[o] - B[0]) * v[0] + (d[o + 1] - B[1]) * v[1] + (d[o + 2] - B[2]) * v[2]) / q, 0, 1); return [a, Math.hypot(d[o] - B[0] - a * v[0], d[o + 1] - B[1] - a * v[1], d[o + 2] - B[2] - a * v[2])]; };
    let [a, miss] = solve(F);
    if (m && miss > 9) { const G = [d[bx], d[bx + 1], d[bx + 2]], [a2, m2] = solve(G); if (m2 < miss) { a = a2; F = G; } }
    a = clamp((a - 0.055) / 0.91, 0, 1);
    if (a > 0.985) continue;
    out[o + 3] = Math.min(d[o + 3], a * 255);
    const mix = clamp((a - 0.3) / 0.6, 0, 1);
    for (let c = 0; c < 3; c++) out[o + c] = F[c] * (1 - mix) + clamp((d[o + c] - (1 - a) * B[c]) / Math.max(a, 0.05), 0, 255) * mix;
  }
  return { w, h, d: out };
}
function near2(d: Uint8ClampedArray, o: number, cs: number[][]): number[] { return cs.length < 2 || Math.abs(d[o] - cs[0][0]) + Math.abs(d[o + 1] - cs[0][1]) + Math.abs(d[o + 2] - cs[0][2]) <= Math.abs(d[o] - cs[1][0]) + Math.abs(d[o + 1] - cs[1][1]) + Math.abs(d[o + 2] - cs[1][2]) ? cs[0] : cs[1]; }

/* ---- Photos ---- */
function photo(img: Img, ask: Ask): Img {
  const { w, h, d } = img, m = ask.mask!, s = Math.max(1, Math.max(w, h) / 900), gw = Math.round(w / s), gh = Math.round(h / s), n = gw * gh;
  // The phone's mask follows the subject but not every hair. A guided filter pulls its edge onto the edges in the picture.
  const I = [0, 1, 2].map(() => new Float32Array(n)), p = new Float32Array(n);
  for (let y = 0, i = 0; y < gh; y++) for (let x = 0; x < gw; x++, i++) {
    const sx = Math.min(w - 1, ((x + 0.5) * w / gw) | 0), sy = Math.min(h - 1, ((y + 0.5) * h / gh) | 0), o = (sy * w + sx) * 4;
    for (let c = 0; c < 3; c++) I[c][i] = d[o + c] / 255;
    const fx = clamp((x + 0.5) * m.w / gw - 0.5, 0, m.w - 1), fy = clamp((y + 0.5) * m.h / gh - 0.5, 0, m.h - 1), x0 = fx | 0, y0 = fy | 0, x1 = Math.min(m.w - 1, x0 + 1), y1 = Math.min(m.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
    p[i] = ((m.d[y0 * m.w + x0] * (1 - tx) + m.d[y0 * m.w + x1] * tx) * (1 - ty) + (m.d[y1 * m.w + x0] * (1 - tx) + m.d[y1 * m.w + x1] * tx) * ty) / 255;
  }
  const mul = (a: Float32Array, b: Float32Array): Float32Array => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o; };
  /** How `p` follows from the colours around each place: three weights and an offset, and the plain average of `p`. */
  const guide = (p: Float32Array, r: number, eps: number): Float32Array[] => {
    const B = (a: Float32Array): Float32Array => blur(a, gw, gh, r), mi = I.map(B), mp = B(p), cp = I.map((c) => B(mul(c, p))), v = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].map(([a, b]) => B(mul(I[a], I[b]))), A = [0, 1, 2].map(() => new Float32Array(n)), q = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = mi[0][i], b = mi[1][i], c = mi[2][i], rr = v[0][i] - a * a + eps, rg = v[1][i] - a * b, rb = v[2][i] - a * c, gg = v[3][i] - b * b + eps, gb = v[4][i] - b * c, bb = v[5][i] - c * c + eps;
      const x = cp[0][i] - a * mp[i], y = cp[1][i] - b * mp[i], z = cp[2][i] - c * mp[i], i0 = gg * bb - gb * gb, i1 = gb * rb - rg * bb, i2 = rg * gb - gg * rb, det = rr * i0 + rg * i1 + rb * i2 || 1e-12;
      A[0][i] = (i0 * x + i1 * y + i2 * z) / det; A[1][i] = (i1 * x + (rr * bb - rb * rb) * y + (rb * rg - rr * gb) * z) / det; A[2][i] = (i2 * x + (rb * rg - rr * gb) * y + (rr * gg - rg * rg) * z) / det;
      q[i] = mp[i] - A[0][i] * a - A[1][i] * b - A[2][i] * c;
    }
    return [...A.map(B), B(q), mp];
  };
  // Twice: the first round finds the edge, the second one, starting from that, draws it finely.
  const wide = Math.max(3, Math.round(Math.max(gw, gh) / 110), Math.round((gw / m.w) * 1.3)), one = guide(p, wide, 2e-4), p2 = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = one[4][i] < 0.01 ? 0 : one[4][i] > 0.99 ? 1 : one[0][i] * I[0][i] + one[1][i] * I[1][i] + one[2][i] * I[2][i] + one[3][i]; p2[i] = clamp((v - 0.22) / 0.56, 0, 1); }
  const [sa, sb, sc, sq, mp] = guide(p2, Math.max(2, Math.round(wide * 0.6)), 1e-4), sm = [sa, sb, sc];
  const rows = [0, 1, 2, 3, 4].map(() => new Float32Array(w)), a = new Uint8Array(w * h), k = (ask.keep - 0.5) * 0.7, lo = 0.17 - k * 0.3, hi = 0.86 - k;
  const cell = w / gw;
  for (let y = 0, i = 0; y < h; y++) {
    rowOf(sm[0], gw, gh, cell, y, w, rows[0]); rowOf(sm[1], gw, gh, cell, y, w, rows[1]); rowOf(sm[2], gw, gh, cell, y, w, rows[2]); rowOf(sq, gw, gh, cell, y, w, rows[3]); rowOf(mp, gw, gh, cell, y, w, rows[4]);
    for (let x = 0; x < w; x++, i++) { const o = i * 4, sure = rows[4][x], g = (rows[0][x] * d[o] + rows[1][x] * d[o + 1] + rows[2][x] * d[o + 2]) / 255 + rows[3][x]; a[i] = clamp(((sure < 0.01 ? 0 : sure > 0.99 ? 1 : g) - Math.max(0, lo)) / Math.max(0.1, hi - Math.max(0, lo)), 0, 1) * 255; }
  }
  groups(a, w, h, (g) => g.peak > 128 && g.n > w * h * 2e-4);
  const out = new Uint8ClampedArray(d), size = Math.max(4, Math.round(Math.max(w, h) / 220)), front = new Tint(img, size, (i) => a[i] > 250, 8), behind = new Tint(img, size, (i) => a[i] < 4, 8), F = [0, 0, 0], G = [0, 0, 0];
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const o = i * 4, f = a[i] / 255;
    out[o + 3] = Math.min(d[o + 3], a[i]);
    if (!a[i] || a[i] > 250) continue;
    const hf = front.at(x, y, F), hb = behind.at(x, y, G);
    for (let c = 0; c < 3; c++) { const alone = hb ? clamp((d[o + c] - (1 - f) * G[c]) / Math.max(f, 0.15), 0, 255) : d[o + c]; out[o + c] = hf ? alone * f + F[c] * (1 - f) : alone; }
  }
  return { w, h, d: out };
}

/** Works out which of the three ways fits a picture. */
export function kindOf(img: Img): Kind {
  const b = border(img), l = levels(lack(img, paper(img)));
  if (b.share > 0.93 && b.tol < 16) {
    // Flat behind it. Thin dark strokes on white are writing, everything else is a drawing.
    let color = 0, seen = 0;
    for (let i = 0; i < img.d.length; i += 4 * 7) if (away(img.d, i, b.colors) > 40) { seen++; if (Math.max(img.d[i], img.d[i + 1], img.d[i + 2]) > 150) color++; }
    return b.colors.length === 1 && Math.min(...b.colors[0]) > 205 && seen < (img.d.length / 28) * 0.09 && color < seen * 0.3 ? 'ink' : 'logo';
  }
  const g = paper(img), light = g.g[1].slice().sort(), dark = light[(light.length * 0.05) | 0], mid = light[light.length >> 1];
  return mid > 80 && dark > mid * 0.35 && l.noise < 9 && l.share < 0.2 && l.hi > 40 ? 'ink' : 'photo';
}
export function cutOut(img: Img, ask: Ask): Img { return ask.kind === 'ink' ? ink(img, ask) : ask.kind === 'photo' && ask.mask ? photo(img, ask) : logo(img, ask); }
/** The part of a picture that is not empty, with a little air around it: x, y, width, height. Null if nothing is left. */
export function filled(img: Img, air = 3): [number, number, number, number] | null {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0, i = 3; y < img.h; y++) for (let x = 0; x < img.w; x++, i += 4) if (img.d[i] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - air); y0 = Math.max(0, y0 - air);
  return [x0, y0, Math.min(img.w, x1 + 1 + air) - x0, Math.min(img.h, y1 + 1 + air) - y0];
}
