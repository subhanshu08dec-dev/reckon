import { effectiveConfig, makeQuestion, problemKey } from './generator.ts';
import { buildOptions } from './options.ts';
import { pick, shuffle } from './random.ts';
import type { Answered, Op, OpConfig, Problem, Question, Rng, Rules } from './types.ts';

export type RoundLength = { mode: 'questions'; count: number } | { mode: 'time'; seconds: number };
export interface RoundSpec {
  op: Op | 'mix';
  configs: Record<Op, OpConfig>;
  rules: Rules;
  length: RoundLength;
  /** Ask exactly these, for example the ones missed last round. */
  problems?: Problem[];
}
/** One slow answer (phone put down) should not spoil the average. */
const MAX_MS = 60_000;
const RECENT = 160;

/** One practice round: hands out questions and keeps the answers. Knows nothing about the screen. */
export class Round {
  readonly answers: Answered[] = [];
  current: Question;
  run = 0;
  private queue: Problem[] | null;
  private lastOps: Op[] = [];

  constructor(readonly spec: RoundSpec, public recent: string[], private rng: Rng = Math.random) {
    this.queue = spec.problems ? shuffle(rng, spec.problems) : null;
    this.current = this.draw();
  }

  get target(): number | null {
    if (this.spec.problems) return this.spec.problems.length;
    return this.spec.length.mode === 'questions' ? this.spec.length.count : null;
  }
  get isComplete(): boolean { return this.target !== null && this.answers.length >= this.target; }
  get correct(): number { return this.answers.filter((a) => a.correct).length; }
  get missed(): Answered[] { return this.answers.filter((a) => !a.correct); }
  /** Digit sizes for the record. A mixed round has none. */
  get config(): OpConfig | null {
    const { op, configs, rules, problems } = this.spec;
    return op === 'mix' || problems ? null : effectiveConfig(op, configs[op], rules);
  }

  answer(picked: number, ms: number): Answered {
    const correct = picked === this.current.answer;
    const entry: Answered = { question: this.current, picked, correct, ms: Math.min(Math.max(0, ms), MAX_MS) };
    this.answers.push(entry);
    this.run = correct ? this.run + 1 : 0;
    return entry;
  }

  next(): Question {
    this.current = this.draw();
    return this.current;
  }

  private draw(): Question {
    const { spec, rng } = this;
    let q: Question;
    const queued = this.queue?.shift();
    if (queued) q = { ...queued, options: buildOptions(queued, spec.rules, rng) };
    else {
      const op = spec.op === 'mix' ? this.drawOp() : spec.op;
      q = makeQuestion(op, spec.configs[op], spec.rules, this.recent, rng);
    }
    this.recent = [...this.recent, problemKey(q)].slice(-RECENT);
    return q;
  }

  /** Any operation at random, but never the same one three times in a row. */
  private drawOp(): Op {
    const [x, y] = this.lastOps;
    const op = pick(this.rng, (['add', 'sub', 'mul', 'div'] as const).filter((o) => !(o === x && o === y)));
    this.lastOps = [...this.lastOps, op].slice(-2);
    return op;
  }
}
