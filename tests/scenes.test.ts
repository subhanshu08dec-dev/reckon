import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { clock, SCENES } from '../src/core/scenes.ts';

test('the timer reads like a clock', () => {
  assert.deepEqual([clock(1200), clock(75), clock(59.2), clock(0), clock(-3), clock(3600), clock(7200)], ['20:00', '1:15', '1:00', '0:00', '0:00', '1:00:00', '2:00:00']);
});
test('every place has a sound', () => { for (const s of SCENES) assert.ok(existsSync(`public/sounds/${s.id}.mp3`), s.id); });
