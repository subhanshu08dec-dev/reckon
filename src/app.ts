import type { Outcome, SessionRecord } from './core/progress.ts';
import type { Round, RoundSpec } from './core/round.ts';
import { effectiveConfig } from './core/generator.ts';
import { OPS, type Op, type Problem } from './core/types.ts';
import { store } from './services/store.ts';

/** What one screen hands to the next: the round being played, then how it went. */
export const flow: {
  spec: RoundSpec | null;
  finished: { round: Round; session: SessionRecord; outcome: Outcome } | null;
  /** Today's count as last shown on Home, so the tube can rise from there. */
  shownToday: number | null;
  celebrateGoal: boolean;
} = { spec: null, finished: null, shownToday: null, celebrateGoal: false };

/** Builds a round from the saved settings. */
export function roundSpec(op: Op | 'mix', problems?: Problem[]): RoundSpec {
  const { settings: s, configs } = store.data;
  return {
    op, configs, problems,
    rules: { difficulty: s.difficulty, negatives: s.negatives, decimals: s.decimals },
    length: s.lengthMode === 'time' ? { mode: 'time', seconds: s.minutes * 60 } : { mode: 'questions', count: s.questions },
  };
}
export const sizeText = (op: Op): string => {
  const c = effectiveConfig(op, store.data.configs[op], store.data.settings);
  return `${c.a}-digit ${{ add: '+', sub: '−', mul: '×', div: '÷' }[op]} ${c.b}-digit`;
};
export const isOp = (v: unknown): v is Op => OPS.includes(v as Op);
