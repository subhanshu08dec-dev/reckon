import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/core/dates.ts';
import { LINES, linesOf, PACK, PER_DAY, recording, SEAT, words } from '../src/core/motivation.ts';

test('every day has its own five lines until the pack is used up', () => {
  assert.equal(LINES.length % PER_DAY, 0);
  assert.equal(new Set(LINES).size, LINES.length);
  const sets = LINES.length / PER_DAY, seen = Array.from({ length: sets }, (_, i) => linesOf(addDays(PACK.from, i))).flat();
  assert.deepEqual([...seen].sort((a, b) => a - b), LINES.map((_, i) => i));
  assert.deepEqual(linesOf(addDays(PACK.from, sets)), linesOf(PACK.from));
  assert.equal(linesOf(addDays(PACK.from, -400)).every((i) => LINES[i]), true);
});
test('each day has Hindi and English', () => {
  for (let d = 0; d < LINES.length; d += PER_DAY) { const hindi = LINES.slice(d, d + PER_DAY).filter((l) => /[ऀ-ॿ]/.test(l)).length; assert.ok(hindi >= 2 && hindi <= 4, `day ${d / PER_DAY}`); }
});
test('the directions for the voice are never shown', () => {
  for (const l of LINES) { const w = words(l); assert.ok(w.text); assert.doesNotMatch(w.text + w.shout, /[[\]]/); }
  assert.deepEqual(words('[angry] A. [evil laugh] B. [shouting] C!'), { text: 'A. B.', shout: 'C!' });
  assert.equal(recording(1), `${PACK.name}/02.mp3`);
  assert.equal(new Set(LINES.map((_, i) => recording(i))).size, LINES.length);
});
test('every day has a line about the seat and the rivals', () => {
  assert.equal(SEAT.length, LINES.length / PER_DAY);
  SEAT.forEach((n, day) => { assert.equal(Math.floor((n - 1) / PER_DAY), day); assert.match(LINES[n - 1], /सीट|seat|rival|competitor|cut-off|कुर्सी|working harder|रुका नहीं|form/i); });
});
