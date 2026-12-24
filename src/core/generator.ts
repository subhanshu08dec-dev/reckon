import { buildOptions } from './options.ts';
import { int } from './random.ts';
import type { Difficulty, Digits, Op, OpConfig, Problem, Question, Rng, Rules } from './types.ts';

const LOW: Record<Digits, number> = { 1: 1, 2: 10, 3: 100 };
const HIGH: Record<Digits, number> = { 1: 9, 2: 99, 3: 999 };
const TRIES = 120;

/**
 * The digit sizes a round really uses. A smaller number can't be divided exactly by a
 * larger one, and subtraction puts the larger number first unless negatives are on.
 */
export function effectiveConfig(op: Op, cfg: OpConfig, rules: Pick<Rules, 'negatives'>): OpConfig {
  if (op === 'div' && cfg.b > cfg.a) return { a: cfg.a, b: cfg.a };
  if (op === 'sub' && !rules.negatives && cfg.b > cfg.a) return { a: cfg.b, b: cfg.a };
  return cfg;
}

/** 7 × 6 and 6 × 7 share a key, so one does not follow the other straight away. */
export function problemKey({ op, a, b }: Pick<Problem, 'op' | 'a' | 'b'>): string {
  return (op === 'add' || op === 'mul') && a > b ? `${op}:${b}:${a}` : `${op}:${a}:${b}`;
}

/** How many of the latest questions must not come back. Small number ranges allow fewer. */
export function memorySpan(op: Op, cfg: OpConfig): number {
  if (cfg.a === 1 && cfg.b === 1) return op === 'div' ? 10 : 20;
  return 60;
}

export function solve(op: Op, a: number, b: number): number {
  switch (op) {
    case 'add': return a + b;
    case 'sub': return a - b;
    case 'mul': return a * b;
    case 'div': return Math.round((a / b) * 10) / 10;
  }
}

function sample(op: Op, cfg: OpConfig, rules: Rules, rng: Rng): Problem {
  const loA = LOW[cfg.a], hiA = HIGH[cfg.a], loB = LOW[cfg.b], hiB = HIGH[cfg.b];
  if (op === 'div') {
    for (;;) {
      const b = int(rng, loB, hiB);
      // With decimals on, half the questions may land on .5, .2 and so on.
      const step = rules.decimals && rng() < 0.6 ? b / gcd(b, 10) : b;
      const lo = Math.ceil(loA / step), hi = Math.floor(hiA / step);
      if (lo > hi) continue;
      const a = int(rng, lo, hi) * step;
      return { op, a, b, answer: solve(op, a, b) };
    }
  }
  let a = int(rng, loA, hiA), b = int(rng, loB, hiB);
  if (op === 'sub' && !rules.negatives && a < b) [a, b] = [b, a];
  return { op, a, b, answer: solve(op, a, b) };
}

/** Chance (0–1) of keeping a sampled question, so rounds feel right for the difficulty. */
function fit(p: Problem, difficulty: Difficulty): number {
  if (isTrivial(p)) return difficulty === 'hard' ? 0.01 : 0.05;
  if (difficulty === 'normal') return 1;
  return isDemanding(p) === (difficulty === 'hard') ? 1 : 0.04;
}

function isTrivial({ op, a, b, answer }: Problem): boolean {
  switch (op) {
    case 'add': return a + b <= 3;
    case 'sub': return answer === 0;
    case 'mul': return a === 1 || b === 1 || isPowerOfTen(a) || isPowerOfTen(b);
    case 'div': return b === 1 || answer === 1 || isPowerOfTen(b);
  }
}

/** Needs a carry, a borrow, or the harder part of the tables. */
export function isDemanding({ op, a, b, answer }: Problem): boolean {
  switch (op) {
    case 'add': return carries(a, b);
    case 'sub': return borrows(Math.max(a, b), Math.min(a, b));
    case 'mul': return hasDigitFrom(a, 6) && hasDigitFrom(b, 6);
    case 'div': return a < 10 ? answer >= 3 : answer >= 13 || (b % 10 >= 6 && answer >= 3);
  }
}

export function carries(a: number, b: number): boolean {
  for (; a > 0 && b > 0; a = Math.floor(a / 10), b = Math.floor(b / 10)) if ((a % 10) + (b % 10) > 9) return true;
  return false;
}
export function borrows(a: number, b: number): boolean {
  for (; b > 0; a = Math.floor(a / 10), b = Math.floor(b / 10)) if (a % 10 < b % 10) return true;
  return false;
}
const hasDigitFrom = (n: number, min: number): boolean => String(n).split('').some((d) => Number(d) >= min);
const isPowerOfTen = (n: number): boolean => n === 10 || n === 100;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** A new question that is not among the recent ones. `recent` holds problem keys, newest last. */
export function makeQuestion(op: Op, config: OpConfig, rules: Rules, recent: readonly string[] = [], rng: Rng = Math.random): Question {
  const cfg = effectiveConfig(op, config, rules);
  const seen = new Set(recent.filter((k) => k.startsWith(op)).slice(-memorySpan(op, cfg)));
  let best: Problem | null = null, bestFit = -1;
  for (let i = 0; i < TRIES; i++) {
    const p = sample(op, cfg, rules, rng);
    if (seen.has(problemKey(p))) continue;
    const f = fit(p, rules.difficulty);
    if (rng() < f) { best = p; break; }
    if (f > bestFit) { best = p; bestFit = f; }
  }
  best ??= sample(op, cfg, rules, rng);
  return { ...best, options: buildOptions(best, rules, rng) };
}
