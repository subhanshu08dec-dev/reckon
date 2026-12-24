import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { occasion } from '../src/core/occasion.ts';
import festivals from '../public/festivals.json' with { type: 'json' };

test('the logo follows the time of day', () => {
  const at = (h: number, m = 0): string => occasion(new Date(2027, 5, 9, h, m)).art;
  assert.deepEqual([at(4, 59), at(5), at(11, 59), at(12), at(17, 59), at(18), at(23), at(0)], ['night', 'morning', 'morning', 'afternoon', 'afternoon', 'night', 'night', 'night']);
});
test('festivals win over the time of day', () => {
  assert.deepEqual(occasion(new Date(2026, 11, 25, 23)), { art: 'christmas', hello: 'Merry Christmas' });
  assert.deepEqual(occasion(new Date(2027, 0, 26, 9)), { art: 'tricolor', hello: 'Happy Republic Day' });
  assert.equal(occasion(new Date(2027, 9, 29)).hello, 'Happy Diwali');
  assert.equal(occasion(new Date(2028, 9, 17)).hello, 'Happy Diwali');
});
test('every festival has a picture, an app icon and a greeting', () => {
  for (const [day, name] of Object.entries(festivals.days)) {
    const [y, m, d] = day.split('-').map(Number), o = occasion(new Date(y, m - 1, d, 12));
    assert.ok(o.hello, `${name} has no greeting`);
    assert.ok(existsSync(`public/marks/${o.art}.webp`) && existsSync(`android/app/src/main/res/mipmap-anydpi-v26/icon_${o.art}.xml`), `${name} has no picture`);
  }
});
