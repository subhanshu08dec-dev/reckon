/** The PDF editor's document: the original pages, blank pages in between, and free pieces lying on them. All places are in points from the top left of a page. */
export interface Piece { id: number; /** Middle. */ x: number; y: number; w: number; h: number; /** Degrees, clockwise. */ r: number }
export type Align = 'left' | 'center' | 'right';
export interface TextStyle { size: number; font: string; b: boolean; i: boolean; u: boolean; color: string; bg: string | null; align: Align }
export interface TextPiece extends Piece, TextStyle { t: 'text'; text: string; /** As wide as its words need, until the width is pulled by hand. */ auto: boolean }
export interface ImagePiece extends Piece { t: 'img'; src: string; /** Opacity. */ o: number; /** How it was cut out of another picture, see screens/cutter.ts. */ from?: Recipe }
export interface MarkPiece extends Piece { t: 'mark'; k: 'hl' | 'ul'; color: string; /** x, y, width, height from the top left of the piece. */ rects: Rect[] }
interface Recipe { src: string; box: Rect; kind: 'ink' | 'logo' | 'photo'; keep: number; ink: string | null; inside: boolean; taps: [number, number][]; strokes: { back: boolean; size: number; at: [number, number][] }[] }
/** Puts a cut-out in the place of the picture it was made from, so what is left does not move. `box` is the part that is left, 0 to 1. */
export function swapCut(it: ImagePiece, src: string, recipe: Recipe): ImagePiece {
  const [x, y, w, h] = it.from?.box ?? [0, 0, 1, 1], W = it.w / w, H = it.h / h, [nx, ny, nw, nh] = recipe.box, a = (it.r * Math.PI) / 180;
  const dx = (nx + nw / 2 - x - w / 2) * W, dy = (ny + nh / 2 - y - h / 2) * H;
  return { ...it, src, from: recipe, w: W * nw, h: H * nh, x: it.x + dx * Math.cos(a) - dy * Math.sin(a), y: it.y + dx * Math.sin(a) + dy * Math.cos(a) };
}
export type Item = TextPiece | ImagePiece | MarkPiece;
export type Rect = [x: number, y: number, w: number, h: number];
export interface Page { id: number; /** Page of the original file, -1 for a blank one. */ src: number; w: number; h: number; items: Item[] }
export interface Doc { name: string; page: number; next: number; pages: Page[] }

export const fresh = (name: string, sizes: [number, number][]): Doc => ({ name, page: 0, next: sizes.length + 1, pages: sizes.map(([w, h], i) => ({ id: i + 1, src: i, w, h, items: [] })) });
/** A new page takes the size of the one before it. */
export function addBlank(d: Doc, after: number): Doc {
  const p = d.pages[after];
  return { ...d, page: after + 1, next: d.next + 1, pages: [...d.pages.slice(0, after + 1), { id: d.next, src: -1, w: p.w, h: p.h, items: [] }, ...d.pages.slice(after + 1)] };
}
export function dropPage(d: Doc, at: number): Doc {
  if (d.pages.length < 2) return d;
  const pages = d.pages.filter((_, i) => i !== at);
  return { ...d, pages, page: Math.min(at, pages.length - 1) };
}
/** Puts a page in another place. The page that is open stays the one that is open. */
export function movePage(d: Doc, from: number, to: number): Doc {
  const pages = [...d.pages], open = d.pages[d.page].id, [p] = pages.splice(from, 1);
  pages.splice(to, 0, p);
  return { ...d, pages, page: pages.findIndex((x) => x.id === open) };
}
export function readDoc(v: unknown): Doc | null {
  const d = v as Doc | null;
  return d && typeof d.name === 'string' && Array.isArray(d.pages) && d.pages.length > 0 && d.pages.every((p) => p && typeof p.src === 'number' && p.w > 0 && p.h > 0 && Array.isArray(p.items)) ? { ...d, page: Math.min(Math.max(0, d.page | 0), d.pages.length - 1), next: Math.max(d.next | 0, ...d.pages.map((p) => p.id + 1)) } : null;
}

/** Words put together to lines, in reading order. A wide gap starts a new line, so columns stay apart. */
export function linesOf(words: Rect[]): Rect[][] {
  const lines: Rect[][] = [];
  for (const w of [...words].sort((a, b) => a[1] + a[3] / 2 - (b[1] + b[3] / 2))) {
    const mid = w[1] + w[3] / 2, line = lines.findLast((l) => { const f = l[0]; return mid > f[1] + f[3] * 0.2 && mid < f[1] + f[3] * 0.8; });
    if (line) line.push(w); else lines.push([w]);
  }
  return lines.flatMap((l) => {
    l.sort((a, b) => a[0] - b[0]);
    const parts: Rect[][] = [[l[0]]];
    for (const w of l.slice(1)) { const last = parts.at(-1)!.at(-1)!; if (w[0] - (last[0] + last[2]) > Math.max(w[3], last[3]) * 2.2) parts.push([w]); else parts.at(-1)!.push(w); }
    return parts;
  });
}
const span = (ws: Rect[]): Rect => { const x = Math.min(...ws.map((w) => w[0])), y = Math.min(...ws.map((w) => w[1])); return [x, y, Math.max(...ws.map((w) => w[0] + w[2])) - x, Math.max(...ws.map((w) => w[1] + w[3])) - y]; };
/** What a finger marks on its way from one point to another: whole words, line by line, within the column it began in. */
export function markWords(lines: Rect[][], from: [number, number], to: [number, number]): Rect[] {
  const near = (p: [number, number], among: Rect[][]): number => {
    let best = -1, dist = Infinity;
    among.forEach((l, i) => { const [x, y, w, h] = span(l), dx = Math.max(x - p[0], 0, p[0] - x - w), dy = Math.max(y - p[1], 0, p[1] - y - h), d = dy * 3 + dx; if (d < dist) { dist = d; best = i; } });
    return best;
  };
  const start = near(from, lines);
  if (start < 0) return [];
  const home = span(lines[start]);
  if (from[1] < home[1] - home[3] || from[1] > home[1] + home[3] * 2 || from[0] < home[0] - 40 || from[0] > home[0] + home[2] + 40) return [];
  const column = lines.filter((l) => { const s = span(l); return Math.min(s[0] + s[2], home[0] + home[2]) - Math.max(s[0], home[0]) > Math.min(s[2], home[2]) * 0.3; }).sort((a, b) => span(a)[1] - span(b)[1]);
  let a = column.indexOf(lines[start]), b = near(to, column), [p, q] = [from, to];
  if (a > b || (a === b && p[0] > q[0])) { [a, b] = [b, a]; [p, q] = [q, p]; }
  const out: Rect[] = [];
  for (let i = a; i <= b; i++) {
    const ws = column[i].filter((w) => (i > a || w[0] + w[2] > p[0]) && (i < b || w[0] < q[0]));
    if (ws.length) out.push(span(ws));
  }
  return out;
}
/** Rects on a page as one piece that can be moved as a whole. */
export function asMark(id: number, k: MarkPiece['k'], color: string, rects: Rect[]): MarkPiece {
  const flat = k === 'ul' ? rects.map(([x, y, w, h]): Rect => { const thick = Math.max(0.9, h * 0.075); return [x, y + h * 0.9 - thick / 2, w, thick]; }) : rects, [x, y, w, h] = span(flat);
  return { id, t: 'mark', k, color, x: x + w / 2, y: y + h / 2, w, h, r: 0, rects: flat.map((r) => [r[0] - x, r[1] - y, r[2], r[3]]) };
}
/** Grows or shrinks a piece around its middle. */
export function scaled(p: Item, s: number): Item {
  const base = { ...p, w: p.w * s, h: p.h * s };
  if (base.t === 'text') return { ...base, size: base.size * s };
  if (base.t === 'mark') return { ...base, rects: base.rects.map((r) => r.map((v) => v * s) as unknown as Rect) };
  return base;
}
/** Turns stick near a right angle, so straight things are easy to get straight. */
export function settle(r: number, within = 5): number { const n = ((((r + 180) % 360) + 360) % 360) - 180, near = Math.round(n / 90) * 90; return Math.abs(n - near) < within ? (near === -180 ? 180 : near) : n; }

/** Steps back and forth. A step is a whole picture of the pages, which is small because pictures and files are only named in it. */
export class Steps {
  private past: string[] = []; private future: string[] = [];
  constructor(private now: string) {}
  /** Returns false if nothing changed. */
  add(next: string): boolean { if (next === this.now) return false; this.past.push(this.now); if (this.past.length > 80) this.past.shift(); this.now = next; this.future = []; return true; }
  back(): string | null { const p = this.past.pop(); if (p === undefined) return null; this.future.push(this.now); return this.now = p; }
  forth(): string | null { const f = this.future.pop(); if (f === undefined) return null; this.past.push(this.now); return this.now = f; }
  get canBack(): boolean { return this.past.length > 0; }
  get canForth(): boolean { return this.future.length > 0; }
}
