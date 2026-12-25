import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutOut, filled, kindOf, type Img } from '../src/core/cutout.ts';
import { swapCut, type ImagePiece } from '../src/core/pdf.ts';

/** Builds a picture from a function that says how much of the thing covers a place, its colour, and what lies behind. */
function draw(w: number, h: number, a: (x: number, y: number) => number, front: number[], behind: (x: number, y: number) => number[]): Img {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const f = a(x, y), b = behind(x, y), o = (y * w + x) * 4; for (let c = 0; c < 3; c++) d[o + c] = front[c] * f * (b[3] ?? 1) + b[c] * (1 - f); d[o + 3] = 255; }
  return { w, h, d };
}
const soft = (dist: number, r: number): number => Math.min(1, Math.max(0, r - dist + 0.5));
const px = (i: Img, x: number, y: number): number[] => [...i.d.slice((y * i.w + x) * 4, (y * i.w + x) * 4 + 4)];
const wave = (x: number, y: number): number => (x > 60 && x < 540 ? soft(Math.abs(y - 200 - 70 * Math.sin(x / 40)) / Math.hypot(1, 1.75 * Math.cos(x / 40)), 3) : 0);

test('ink comes off paper with a shadow across it, evenly coloured', () => {
  let seed = 7; const noise = (): number => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 10; };
  const img = draw(600, 400, wave, [40, 60, 160], (x, y) => { const light = (1 - 0.25 * x / 600) * (1 - 0.35 / (1 + Math.exp(-(x + y - 520) / 5))), n = noise(); return [230 * light + n, 226 * light + n, 216 * light + n, light]; });
  assert.equal(kindOf(img), 'ink');
  const out = cutOut(img, { kind: 'ink', keep: 0.5 });
  let lost = 0, stray = 0, all = 0;
  for (let y = 0; y < 400; y++) for (let x = 0; x < 600; x++) { const want = wave(x, y), got = out.d[(y * 600 + x) * 4 + 3] / 255; if (want > 0.8) { all++; if (got < 0.6) lost++; } if (want === 0 && got > 0.12) stray++; }
  assert.ok(lost / all < 0.01, `lost ${lost} of ${all}`); assert.ok(stray < 300, `stray ${stray}`);
  // The same pen looks the same in the light and in the shadow.
  const line = (x: number): number[] => px(out, x, Math.round(200 + 70 * Math.sin(x / 40))), a = line(100), b = line(500);
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(a[c] - b[c]) < 26, `${a} and ${b}`);
  assert.deepEqual(px(cutOut(img, { kind: 'ink', keep: 0.5, ink: '#112233' }), 100, Math.round(200 + 70 * Math.sin(2.5))).slice(0, 3), [0x11, 0x22, 0x33]);
});
test('logos: smooth edges without a rim, holes empty, writing on a badge stays', () => {
  const ring = (x: number, y: number): number => { const d = Math.hypot(x - 100, y - 100); return Math.min(soft(d, 60), 1 - soft(d, 30)); };
  const badge = (x: number, y: number): number => (x > 220 && x < 480 && y > 30 && y < 170 && !(x > 340 && x < 352 && y > 80 && y < 120) ? 1 : 0);
  const img = draw(520, 200, (x, y) => Math.max(ring(x, y), badge(x, y)), [220, 40, 30], () => [255, 255, 255]);
  assert.equal(kindOf(img), 'logo');
  const out = cutOut(img, { kind: 'logo', keep: 0.5 });
  assert.equal(px(out, 5, 5)[3], 0); assert.equal(px(out, 100, 100)[3], 0, 'the hole'); assert.equal(px(out, 346, 100)[3], 255, 'white writing'); assert.equal(px(cutOut(img, { kind: 'logo', keep: 0.5, inside: true }), 346, 100)[3], 0, 'unless asked');
  for (let y = 38; y < 60; y++) for (let x = 60; x < 140; x++) { const [r, g, b, a] = px(out, x, y); if (a > 40 && a < 220) assert.ok(r > 180 && g < 90 && b < 90, `rim ${[r, g, b, a]}`); }
  assert.equal(px(cutOut(img, { kind: 'logo', keep: 0.5, taps: [[240 / 520, 0.5]] }), 300, 100)[3], 0, 'tapped colour');
  assert.deepEqual(filled(out)!.map((v) => Math.round(v / 10)), [4, 3, 45, 15]);
});
test('photos: the edge moves onto the edge in the picture', () => {
  const img = draw(300, 300, (x, y) => soft(Math.hypot(x - 150, y - 150), 80), [200, 150, 110], (x) => [40, 80 + x / 6, 60]), w = 40, d = new Uint8Array(w * w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) d[y * w + x] = Math.min(255, Math.max(0, (11 - Math.hypot(x - 19.5, y - 19.5)) * 90 + 127));
  const out = cutOut(img, { kind: 'photo', keep: 0.5, mask: { w, h: w, d } });
  let off = 0; for (let y = 0; y < 300; y++) for (let x = 0; x < 300; x++) off += Math.abs(px(out, x, y)[3] / 255 - soft(Math.hypot(x - 150, y - 150), 80));
  assert.ok(off / (Math.PI * 160) < 1.6, `edge is off by ${off / (Math.PI * 160)} px`);
});
test('what is left of a picture keeps its place on the page', () => {
  const it: ImagePiece = { id: 1, t: 'img', src: 'a', o: 1, x: 100, y: 100, w: 80, h: 40, r: 90 }, recipe = (box: [number, number, number, number]) => ({ src: 'a', box, kind: 'ink' as const, keep: 0.5, ink: null, inside: false, taps: [], strokes: [] });
  const one = swapCut(it, 'b', recipe([0.5, 0, 0.5, 1]));
  assert.deepEqual([one.x, one.y, one.w, one.h].map(Math.round), [100, 120, 40, 40]);
  const two = swapCut(one, 'c', recipe([0, 0, 1, 1]));
  assert.deepEqual([two.x, two.y, two.w, two.h].map(Math.round), [100, 100, 80, 40]);
});
