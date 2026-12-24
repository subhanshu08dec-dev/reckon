import assert from 'node:assert/strict';
import { test } from 'node:test';
import { effectiveConfig, makeQuestion, memorySpan, problemKey } from '../src/core/generator.ts';
import { seeded } from '../src/core/random.ts';
import { strategy } from '../src/core/strategy.ts';
import { OPS, type Difficulty, type Digits, type Op, type Question, type Rules } from '../src/core/types.ts';

const SIZES: Digits[] = [1, 2, 3];
const LEVELS: Difficulty[] = ['easy', 'normal', 'hard'];
const digits = (n: number): number => String(Math.abs(n)).length;

function* cases(): Generator<{ op: Op; a: Digits; b: Digits; rules: Rules }> {
  for (const op of OPS) for (const a of SIZES) for (const b of SIZES) for (const difficulty of LEVELS) {
    for (const special of [false, true]) yield { op, a, b, rules: { difficulty, negatives: special, decimals: special } };
  }
}
const label = (q: Question): string => `${q.a} ${q.op} ${q.b} = ${q.answer} [${q.options}]`;

test('every operation, digit pair and difficulty gives correct questions with four fair options', () => {
  let seed = 1;
  for (const { op, a, b, rules } of cases()) {
    const rng = seeded(seed++), cfg = effectiveConfig(op, { a, b }, rules);
    for (let i = 0; i < 400; i++) {
      const q = makeQuestion(op, { a, b }, rules, [], rng);
      const exact = op === 'add' ? q.a + q.b : op === 'sub' ? q.a - q.b : op === 'mul' ? q.a * q.b : q.a / q.b;
      assert.ok(Math.abs(exact - q.answer) < 1e-9, `wrong answer: ${label(q)}`);
      assert.equal(digits(q.a), cfg.a, label(q));
      assert.equal(digits(q.b), cfg.b, label(q));
      assert.equal(q.options.length, 4, label(q));
      assert.equal(new Set(q.options).size, 4, `duplicate option: ${label(q)}`);
      assert.equal(q.options.filter((o) => o === q.answer).length, 1, `answer must appear once: ${label(q)}`);
      assert.ok(q.options.every(Number.isFinite), label(q));
      if (!rules.negatives) assert.ok(q.answer >= 0 && q.options.every((o) => o >= 0), `negative: ${label(q)}`);
      if (!rules.decimals) assert.ok(q.options.every(Number.isInteger), `fraction: ${label(q)}`);
    }
  }
});

test('the right answer is equally likely in each of the four places', () => {
  for (const op of OPS) {
    const rng = seeded(77), seats = [0, 0, 0, 0], n = 20_000;
    for (let i = 0; i < n; i++) {
      const q = makeQuestion(op, { a: 2, b: 1 }, { difficulty: 'normal', negatives: false, decimals: false }, [], rng);
      seats[q.options.indexOf(q.answer)]++;
    }
    const chi = seats.reduce((t, s) => t + (s - n / 4) ** 2 / (n / 4), 0);
    assert.ok(chi < 16.3, `${op}: ${seats}`); // p < 0.001 for 3 degrees of freedom
  }
});

test('the right answer is not given away by its size', () => {
  const rng = seeded(5), rank = [0, 0, 0, 0], n = 20_000;
  for (let i = 0; i < n; i++) {
    const q = makeQuestion(OPS[i % 4], { a: 2, b: 1 }, { difficulty: 'normal', negatives: false, decimals: false }, [], rng);
    rank[[...q.options].sort((x, y) => x - y).indexOf(q.answer)]++;
  }
  assert.ok(rank.every((r) => r / n > 0.08 && r / n < 0.45), String(rank));
});

test('questions do not come back within the remembered span', () => {
  for (const op of OPS) for (const cfg of [{ a: 1, b: 1 }, { a: 2, b: 1 }, { a: 3, b: 2 }] as const) for (const difficulty of LEVELS) {
    const rng = seeded(9), recent: string[] = [], span = memorySpan(op, cfg);
    for (let i = 0; i < 300; i++) {
      const key = problemKey(makeQuestion(op, cfg, { difficulty, negatives: false, decimals: false }, recent, rng));
      assert.ok(!recent.slice(-span).includes(key), `${key} repeated (${difficulty})`);
      recent.push(key);
    }
  }
});

test('division is exact and never offers a divisor longer than the number', () => {
  assert.deepEqual(effectiveConfig('div', { a: 1, b: 3 }, { negatives: false }), { a: 1, b: 1 });
  assert.deepEqual(effectiveConfig('sub', { a: 1, b: 2 }, { negatives: false }), { a: 2, b: 1 });
  assert.deepEqual(effectiveConfig('sub', { a: 1, b: 2 }, { negatives: true }), { a: 1, b: 2 });
});

test('hard rounds need more carries than easy ones', () => {
  const share = (difficulty: Difficulty): number => {
    const rng = seeded(3);
    let n = 0;
    for (let i = 0; i < 1000; i++) {
      const q = makeQuestion('add', { a: 2, b: 2 }, { difficulty, negatives: false, decimals: false }, [], rng);
      if ((q.a % 10) + (q.b % 10) > 9 || q.a + q.b > 99) n++;
    }
    return n / 1000;
  };
  assert.ok(share('hard') > 0.9); assert.ok(share('easy') < 0.2);
});

test('every mental shortcut really equals the answer', () => {
  const value = (s: string): number => Function(`return ${s.replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-')}`)() as number;
  let seed = 500, shown = 0, total = 0;
  for (const { op, a, b, rules } of cases()) {
    const rng = seeded(seed++);
    for (let i = 0; i < 300; i++) {
      const q = makeQuestion(op, { a, b }, rules, [], rng), s = strategy(q);
      for (const step of s.steps) assert.ok(Math.abs(value(step) - q.answer) < 1e-9, `${label(q)}: ${step}`);
      if (s.check) { const [l, r] = s.check.split(' = '); assert.ok(Math.abs(value(l) - Number(r)) < 1e-9, s.check); }
      total++; if (s.steps.length || s.check) shown++;
    }
  }
  assert.ok(shown / total > 0.75, `only ${shown}/${total} have a shortcut`);
});
