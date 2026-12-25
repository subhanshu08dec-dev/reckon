import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as P from '../src/core/pdf.ts';

const line = (y: number, x = 50, n = 5): P.Rect[] => Array.from({ length: n }, (_, i): P.Rect => [x + i * 40, y, 34, 12]);
test('blank pages copy the size of the page before them', () => {
  const d = P.addBlank(P.fresh('Notes', [[595, 842], [842, 595]]), 1);
  assert.deepEqual(d.pages.map((p) => [p.src, p.w, p.h]), [[0, 595, 842], [1, 842, 595], [-1, 842, 595]]); assert.equal(d.page, 2);
  assert.equal(P.dropPage(d, 2).pages.length, 2); assert.equal(P.dropPage(P.fresh('x', [[1, 1]]), 0).pages.length, 1, 'one page always stays');
  assert.equal(new Set(P.addBlank(d, 0).pages.map((p) => p.id)).size, 4);
});
test('the highlighter follows words', () => {
  const lines = P.linesOf([...line(100), ...line(120), ...line(140)]);
  assert.equal(lines.length, 3);
  assert.deepEqual(P.markWords(lines, [95, 106], [180, 107]), [[90, 100, 114, 12]], 'part of one line');
  assert.deepEqual(P.markWords(lines, [180, 107], [95, 106]), [[90, 100, 114, 12]], 'the same backwards');
  assert.deepEqual(P.markWords(lines, [135, 106], [95, 146]), [[130, 100, 114, 12], [50, 120, 194, 12], [50, 140, 74, 12]], 'over three lines');
  assert.deepEqual(P.markWords(lines, [100, 400], [200, 400]), [], 'far from any words');
  const two = P.linesOf([...line(100), ...line(100, 330), ...line(120), ...line(120, 330)]);
  assert.equal(two.length, 4); assert.deepEqual(P.markWords(two, [55, 106], [245, 126]), [[50, 100, 194, 12], [50, 120, 194, 12]], 'stays in its column');
});
test('pieces grow around their middle and turns settle', () => {
  const m = P.asMark(1, 'hl', '#ff0', [[10, 20, 100, 10], [10, 40, 50, 10]]);
  assert.deepEqual([m.x, m.y, m.w, m.h], [60, 35, 100, 30]); assert.deepEqual(m.rects[1], [0, 20, 50, 10]);
  assert.deepEqual((P.scaled(m, 2) as P.MarkPiece).rects[0], [0, 0, 200, 20]);
  assert.deepEqual([3, -87, 178, -179, 30, 362].map((r) => P.settle(r)), [0, -90, 180, 180, 30, 0]);
});
test('steps go back and forth', () => {
  const s = new P.Steps('a');
  assert.equal(s.add('a'), false); s.add('b'); s.add('c');
  assert.equal(s.back(), 'b'); assert.equal(s.back(), 'a'); assert.equal(s.back(), null); assert.equal(s.forth(), 'b'); s.add('d'); assert.equal(s.canForth, false); assert.equal(s.back(), 'b');
});
test('damaged records are refused', () => { for (const v of [null, {}, { name: 'x', pages: [] }, { name: 'x', pages: [{}] }]) assert.equal(P.readDoc(v), null); assert.equal(P.readDoc({ ...P.fresh('x', [[1, 1]]), page: 9 })!.page, 0); });
test('a page that is moved takes its things along, and the open page stays open', () => {
  let d = P.fresh('x', [[1, 1], [2, 2], [3, 3], [4, 4]]); d = { ...d, page: 2 };
  const m = P.movePage(d, 0, 2);
  assert.deepEqual(m.pages.map((p) => p.src), [1, 2, 0, 3]); assert.equal(m.pages[m.page].src, 2);
  assert.deepEqual(P.movePage(m, 2, 0).pages.map((p) => p.src), [0, 1, 2, 3]);
});
