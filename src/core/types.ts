export type Op = 'add' | 'sub' | 'mul' | 'div';
export type Digits = 1 | 2 | 3;
export type Difficulty = 'easy' | 'normal' | 'hard';
export type Rng = () => number;

/** How many digits the first and second number have. */
export interface OpConfig { a: Digits; b: Digits }

export interface Rules {
  difficulty: Difficulty;
  /** Allow 7 − 45 = −38. When false the larger number always goes first. */
  negatives: boolean;
  /** Allow one-decimal answers in division, such as 7 ÷ 2 = 3.5. */
  decimals: boolean;
}

export interface Problem { op: Op; a: number; b: number; answer: number }
export interface Question extends Problem {
  /** Four different numbers. Exactly one equals `answer`. */
  options: number[];
}

export interface Answered { question: Question; picked: number; correct: boolean; ms: number }

export const OPS: readonly Op[] = ['add', 'sub', 'mul', 'div'];
export const OP_INFO: Record<Op, { name: string; sign: string }> = {
  add: { name: 'Addition', sign: '+' },
  sub: { name: 'Subtraction', sign: '−' },
  mul: { name: 'Multiplication', sign: '×' },
  div: { name: 'Division', sign: '÷' },
};
