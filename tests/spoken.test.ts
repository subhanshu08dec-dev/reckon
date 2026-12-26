import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guess, lineAt, phrases, spoken, type Mark } from '../src/core/spoken.ts';

const M: Mark[] = [['~', 0.08, 0.56], ['कल', 0.64, 0.8], ['से', 0.88, 1.04], ['पढ़ूँगा?', 1.08, 1.76], ['~', 1.92, 4.76], ['तेरा', 4.8, 5.12], ['कल...', 5.28, 5.96], ['तीन', 6.32, 6.64], ['साल', 6.72, 6.96], ['आया।', 7.44, 7.88]];
test('sentences and long laughs get a line each, short breaths none', () => {
  assert.deepEqual(phrases(M).map((p) => (p.sound ? '•••' : p.words.map((w) => w[0]).join(' '))), ['कल से पढ़ूँगा?', '•••', 'तेरा कल...', 'तीन साल आया।']);
  assert.deepEqual(phrases([]), []);
});
test('the lines follow the voice and never go back', () => {
  const p = phrases(M); let last = 0;
  for (let t = 0; t < 9; t += 0.02) { const at = lineAt(p, t); assert.ok(at >= last && at - last <= 1); last = at; }
  assert.equal(last, p.length - 1);
  // No line leaves before its last word has been said.
  p.slice(0, -1).forEach((x, i) => { assert.equal(lineAt(p, x.to - 0.15), i); });
});
test('a word fills from nothing to all', () => { assert.deepEqual([spoken(['a', 1, 2], 0.5), spoken(['a', 1, 2], 1.5), spoken(['a', 1, 2], 3)], [0, 0.5, 1]); });
test('without real moments the words still come in order and fit', () => { const g = guess('उठ! रोना बाद में, पहले पढ़!', 4); assert.equal(g.length, 6); g.forEach((w, i) => assert.ok(w[1] < w[2] && w[2] <= 4 && (!i || w[1] >= g[i - 1][1]))); });
