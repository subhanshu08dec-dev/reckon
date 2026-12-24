import type { Problem } from './types.ts';

/**
 * A way to work the answer out in the head instead of counting.
 * Every part of `steps` equals the answer: ["5 × 7 + 7", "35 + 7"].
 */
export interface Strategy { steps: string[]; check?: string }

const n = (v: number): string => (v < 0 ? `−${-v}` : String(v));

export function strategy(p: Problem): Strategy {
  switch (p.op) {
    case 'add': return add(Math.max(p.a, p.b), Math.min(p.a, p.b));
    case 'sub': return p.answer < 0 ? { steps: [`−(${p.b} − ${p.a})`] } : sub(p.a, p.b);
    case 'mul': return mul(p.a, p.b);
    case 'div': return div(p);
  }
}

function add(a: number, b: number): Strategy {
  if (a < 10) {
    if (a === b) return { steps: [`2 × ${a}`] };
    if (a + b <= 10) return { steps: [] };
    const gap = 10 - a;
    return gap === 0 ? { steps: [] } : { steps: [`${a} + ${gap} + ${b - gap}`, `10 + ${b - gap}`] };
  }
  // Round whichever number sits just below a ten.
  const [stay, move] = b % 10 >= 7 ? [a, b] : a % 10 >= 7 ? [b, a] : [a, b];
  if (move % 10 >= 7) {
    const up = Math.ceil(move / 10) * 10;
    return { steps: [`${stay} + ${up} − ${up - move}`, `${stay + up} − ${up - move}`] };
  }
  const parts = places(b);
  if (parts.length < 2) return { steps: [] };
  return { steps: [`${a} + ${parts.join(' + ')}`, `${a + parts[0]} + ${b - parts[0]}`] };
}

function sub(a: number, b: number): Strategy {
  if (b < 10) {
    const down = a % 10;
    if (a < 10 || down >= b || down === 0) return { steps: [] };
    return { steps: [`${a} − ${down} − ${b - down}`, `${a - down} − ${b - down}`] };
  }
  const up = Math.ceil(b / 10) * 10;
  if (b % 10 >= 7 && up <= a) return { steps: [`${a} − ${up} + ${up - b}`, `${a - up} + ${up - b}`] };
  const parts = places(b);
  if (parts.length < 2) return { steps: [] };
  return { steps: [`${a} − ${parts.join(' − ')}`, `${a - parts[0]} − ${b - parts[0]}`] };
}

function mul(a: number, b: number): Strategy {
  if (a < 10 && b < 10) return table(a, b);
  const [split, by] = b >= 10 && (a < 10 || places(b).length <= places(a).length) ? [b, a] : [a, b];
  const up = Math.ceil(split / 10) * 10, gap = up - split;
  if (split < 100 && (gap === 1 || gap === 2)) return { steps: [`${by} × ${up} − ${by} × ${gap}`, `${by * up} − ${by * gap}`] };
  const parts = places(split);
  if (parts.length < 2) {
    const zeros = 10 ** (String(split).length - 1), lead = split / zeros;
    return lead === 1 ? { steps: [] } : { steps: [`${by} × ${lead} × ${zeros}`, `${by * lead} × ${zeros}`] };
  }
  return { steps: [parts.map((x) => `${by} × ${x}`).join(' + '), parts.map((x) => by * x).join(' + ')] };
}

function table(a: number, b: number): Strategy {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  if (lo === 1) return { steps: [] };
  const by = [9, 5, 2, 4, 8, 6, 3, 7].find((x) => x === hi || x === lo)!;
  const m = by === hi ? lo : hi;
  switch (by) {
    case 9: return { steps: [`10 × ${m} − ${m}`, `${10 * m} − ${m}`] };
    case 5: return { steps: [`10 × ${m} ÷ 2`, `${10 * m} ÷ 2`] };
    case 2: return { steps: [`${m} + ${m}`] };
    case 4: return { steps: [`2 × ${m} + 2 × ${m}`, `${2 * m} + ${2 * m}`] };
    case 8: return { steps: [`4 × ${m} + 4 × ${m}`, `${4 * m} + ${4 * m}`] };
    case 6: return { steps: [`5 × ${m} + ${m}`, `${5 * m} + ${m}`] };
    case 3: return { steps: [`2 × ${m} + ${m}`, `${2 * m} + ${m}`] };
    default: return { steps: [`5 × ${m} + 2 × ${m}`, `${5 * m} + ${2 * m}`] };
  }
}

function div({ a, b, answer }: Problem): Strategy {
  const check = `${b} × ${n(answer)} = ${a}`;
  if (!Number.isInteger(answer) || answer <= 10) return { steps: [], check };
  const big = answer >= 100 ? Math.floor(answer / 100) * 100 : Math.floor(answer / 10) * 10;
  if (big === answer) return { steps: [], check };
  return { steps: [`${b * big} ÷ ${b} + ${a - b * big} ÷ ${b}`, `${big} + ${answer - big}`] };
}

/** 347 → [300, 40, 7] */
function places(v: number): number[] {
  return String(v).split('').map((d, i, all) => Number(d) * 10 ** (all.length - 1 - i)).filter((x) => x > 0);
}
