import { pickWeighted, shuffle } from './random.ts';
import type { Problem, Rng, Rules } from './types.ts';

interface Candidate { value: number; weight: number }

const tidy = (n: number): number => Math.round(n * 10) / 10;
const lastDigit = (n: number): number => Math.abs(Math.round(n * 10)) % 100;

/**
 * Three wrong answers built from mistakes people really make (a lost carry, one step off in
 * the table, swapped digits), then shuffled in with the right one.
 */
export function buildOptions(p: Problem, rules: Rules, rng: Rng): number[] {
  const { answer } = p;
  const floor = p.op === 'sub' ? 0 : 1;
  const usable = (n: number): boolean =>
    n !== answer && Number.isFinite(n) && (Number.isInteger(n) || rules.decimals) &&
    (answer < 0 || (rules.negatives && p.op === 'sub' && answer < 10) || n >= (answer < 1 ? 0.1 : floor));

  let pool = merge(mistakes(p).map((c) => ({ ...c, value: tidy(c.value) })).filter((c) => usable(c.value)));
  if (rules.difficulty === 'easy' && Math.abs(answer) > 20) {
    const spaced = pool.filter((c) => Math.abs(c.value - answer) > 1);
    if (spaced.length >= 3) pool = spaced;
  }

  const wrong: number[] = [];
  const take = (from: Candidate[]): void => {
    const open = from.filter((c) => !wrong.includes(c.value));
    if (open.length) wrong.push(pickWeighted(rng, open).value);
  };
  // Share the last digit with some wrong answers, so checking only that digit is not enough.
  const twins = Math.abs(answer) < 12 ? 0 : rules.difficulty === 'hard' ? 2 : rules.difficulty === 'normal' ? 1 : 0;
  const sameEnding = pool.filter((c) => lastDigit(c.value) === lastDigit(answer));
  for (let i = 0; i < twins; i++) take(sameEnding);
  while (wrong.length < 3 && pool.some((c) => !wrong.includes(c.value))) {
    const last = wrong[wrong.length - 1];
    // Sometimes pair two wrong answers the same way, so a matching pair gives nothing away.
    const echo = last === undefined ? NaN : last + (rng() < 0.5 ? 10 : -10);
    if (wrong.length === 2 && answer >= 12 && rng() < 0.45 && usable(echo) && !wrong.includes(echo)) wrong.push(echo);
    else take(pool);
  }
  for (let step = 1; wrong.length < 3; step++) {
    for (const n of [answer + step, answer - step]) if (wrong.length < 3 && usable(n) && !wrong.includes(n)) wrong.push(n);
  }
  return shuffle(rng, [answer, ...wrong]);
}

function mistakes(p: Problem): Candidate[] {
  const { op, a, b, answer: r } = p;
  const size = Math.abs(r);
  const list: Candidate[] = [];
  const near = (delta: number, weight: number): void => { list.push({ value: r + delta, weight }, { value: r - delta, weight }); };
  const add = (value: number, weight: number): void => { list.push({ value, weight }); };

  if (op === 'div') {
    if (!Number.isInteger(r)) { near(0.5, 2); near(1, 2); near(0.1, 1.5); near(0.2, 1); near(2, 1); return list; }
    near(1, 3); near(2, 2); near(3, 1);
    if (size >= 12) { near(10, 2.5); add(swapDigits(r), 1.2); }
    if (size >= 100) near(100, 1);
    return list;
  }
  if (op === 'mul') {
    add((a + 1) * b, 3); add((a - 1) * b, 3); add(a * (b + 1), 3); add(a * (b - 1), 3);
    if (size < 200) { near(1, 0.8); near(2, 1); near(10, 2); add(swapDigits(r), 1.2); }
    else { near(10, 2); near(20, 1); near(100, 2); }
    if (size > 5000) { near(1000, 1.5); near(200, 1); }
    if (a > 9 && b > 9) add(Math.floor(a / 10) * Math.floor(b / 10) * 100 + (a % 10) * (b % 10), 1);
    return list.filter((c) => Math.abs(c.value - r) <= Math.max(12, size * 0.4));
  }
  near(1, 2); near(2, 1.6);
  if (size < 12) near(3, 1);
  if (size >= 11) { near(10, 3); near(9, 0.7); near(11, 0.7); }
  if (size >= 20 && size < 100) add(swapDigits(r), 1);
  if (size >= 60) near(20, 0.8);
  if (size >= 200) { near(100, 1.6); near(90, 0.5); near(110, 0.5); }
  if (r >= 0) add(op === 'add' ? withoutCarry(a, b) : withoutBorrow(a, b), 2.5);
  return list.filter((c) => Math.abs(c.value - r) <= Math.max(14, size * 0.7));
}

/** 48 + 37 → 75: every column added, the carry forgotten. */
function withoutCarry(a: number, b: number): number {
  let out = 0;
  for (let p = 1; a > 0 || b > 0; p *= 10, a = Math.floor(a / 10), b = Math.floor(b / 10)) out += (((a % 10) + (b % 10)) % 10) * p;
  return out;
}
/** 83 − 47 → 44: the smaller digit taken from the larger in every column. */
function withoutBorrow(a: number, b: number): number {
  let out = 0;
  for (let p = 1; a > 0 || b > 0; p *= 10, a = Math.floor(a / 10), b = Math.floor(b / 10)) out += Math.abs((a % 10) - (b % 10)) * p;
  return out;
}
function swapDigits(n: number): number {
  const s = String(Math.abs(n));
  if (s.length < 2) return NaN;
  const v = Number(s.slice(0, -2) + s.at(-1) + s.at(-2));
  return String(v).length === s.length ? Math.sign(n) * v : NaN;
}
function merge(list: Candidate[]): Candidate[] {
  const byValue = new Map<number, number>();
  for (const c of list) byValue.set(c.value, Math.max(byValue.get(c.value) ?? 0, c.weight));
  return [...byValue].map(([value, weight]) => ({ value, weight }));
}
