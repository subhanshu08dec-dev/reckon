import { addDays, dayKey, toDate, type DayKey } from './dates.ts';

/** The focus timer: two goals a day, and only a day that meets both of them counts. */
export type Kind = 'study' | 'practice';
export const KINDS: Kind[] = ['study', 'practice'];
/** Minutes a day. */
export type Goals = Record<Kind, number>;
/** A session that is going on. `since` is when it last started running, 0 while it is paused. Android changes the same record from the bubble. */
export interface Live { id: number; kind: Kind; parts: [from: number, to: number][]; since: number; /** Ends by itself after this many ms of focus. Without it, it goes on until it is stopped. */ target?: number }
export interface FocusSession { id: number; kind: Kind; /** Focused time by day, because a session can cross midnight. */ by: Record<DayKey, number> }
/** Times in ms. The goals are kept with the day, so changing them later never rewrites the past. */
export interface FocusDay { study: number; practice: number; goals: Goals; done: boolean }
export interface Focus { goals: Goals; days: Record<DayKey, FocusDay>; sessions: FocusSession[] }

const MINUTE = 60_000, KEEP = 500;
export const emptyFocus = (): Focus => ({ goals: { study: 300, practice: 180 }, days: {}, sessions: [] });

const before = (l: Live): number => l.parts.reduce((t, [a, b]) => t + (b - a), 0);
/** A session with an end never counts past it, however late it is looked at. */
export const pauseLive = (l: Live, now: number): Live => (l.since ? { ...l, parts: [...l.parts, [l.since, Math.max(l.since, l.target ? Math.min(now, l.since + l.target - before(l)) : now)]], since: 0 } : l);
export const isOver = (l: Live, now: number): boolean => !!l.target && liveMs(l, now) >= l.target;
export const liveMs = (l: Live, now: number): number => before(pauseLive(l, now));
export function byDay(l: Live, now: number): Record<DayKey, number> {
  const out: Record<DayKey, number> = {};
  for (const [from, to] of pauseLive(l, now).parts) for (let at = from; at < to;) {
    const key = dayKey(new Date(at)), next = toDate(addDays(key, 1));
    next.setHours(0, 0, 0, 0);
    const end = Math.min(to, next.getTime());
    out[key] = (out[key] ?? 0) + end - at;
    at = end;
  }
  return out;
}

const judge = (d: Omit<FocusDay, 'done'>): FocusDay => ({ ...d, done: KINDS.every((k) => d[k] >= d.goals[k] * MINUTE) && d.study + d.practice > 0 });
export const focusDay = (f: Focus, day: DayKey): FocusDay => f.days[day] ?? { study: 0, practice: 0, goals: f.goals, done: false };
function change(f: Focus, kind: Kind, by: Record<DayKey, number>, sign: 1 | -1): Focus['days'] {
  const days = { ...f.days };
  for (const [key, ms] of Object.entries(by)) {
    const d = focusDay(f, key), next = judge({ ...d, [kind]: Math.max(0, d[kind] + sign * ms) });
    if (next.study + next.practice > 0) days[key] = next; else delete days[key];
  }
  return days;
}
export function addSession(f: Focus, l: Live, now: number): Focus {
  const by = byDay(l, now);
  return { ...f, days: change(f, l.kind, by, 1), sessions: [{ id: l.id, kind: l.kind, by }, ...f.sessions].slice(0, KEEP) };
}
export function removeSession(f: Focus, id: number): Focus {
  const s = f.sessions.find((x) => x.id === id);
  return s ? { ...f, days: change(f, s.kind, s.by, -1), sessions: f.sessions.filter((x) => x !== s) } : f;
}
/** All days as they stand this second, with the running session counted in. */
export const daysNow = (f: Focus, l: Live | null, now: number): Focus['days'] => (l ? change(f, l.kind, byDay(l, now), 1) : f.days);
/** New goals count from today on. */
export function setGoals(f: Focus, goals: Goals, today: DayKey): Focus {
  const d = f.days[today];
  return { ...f, goals, days: d ? { ...f.days, [today]: judge({ ...d, goals }) } : f.days };
}

/** How much of a day's plan was done, 0 to 1. Extra study does not make up for missing practice. */
export function completion(d: FocusDay | undefined): number {
  if (!d) return 0;
  const goal = KINDS.reduce((t, k) => t + d.goals[k], 0) * MINUTE;
  return goal ? KINDS.reduce((t, k) => t + Math.min(d[k], d.goals[k] * MINUTE), 0) / goal : 0;
}
/** Colour step for a day: nothing, then a quarter at a time from deep red to light yellow, and green only for a day that is done. */
export type Heat = 0 | 1 | 2 | 3 | 4 | 5;
export const heatStep = (share: number, some: boolean, done: boolean): Heat => (!some ? 0 : done ? 5 : ((1 + Math.min(3, Math.floor(share * 4))) as Heat));
export const heat = (d: FocusDay | undefined): Heat => (d ? heatStep(completion(d), d.study + d.practice > 0, d.done) : 0);

/** Every day since the first one counts, also those without focus. Today joins in once it is done. */
export function averageCompletion(days: Focus['days'], today: DayKey): number {
  const first = Object.keys(days).sort()[0];
  if (!first) return 0;
  let sum = 0, n = 0;
  for (let k = first; k < today; k = addDays(k, 1)) { sum += completion(days[k]); n++; }
  if (days[today]?.done || !n) { sum += completion(days[today]); n++; }
  return sum / n;
}
export const totalMs = (days: Focus['days']): number => Object.values(days).reduce((t, d) => t + d.study + d.practice, 0);

/** 2h 10m, 45m, or 12s for the very first moments. */
export function hm(ms: number): string {
  const m = Math.floor(ms / MINUTE), h = Math.floor(m / 60);
  return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : m || !ms ? `${m}m` : `${Math.max(1, Math.floor(ms / 1000))}s`;
}
export const mins = (minutes: number): string => hm(minutes * MINUTE);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const amount = (v: unknown, most: number): number | null => (typeof v === 'number' && v >= 0 && v <= most ? v : null);
const isDay = (k: string): boolean => /^\d{4}-\d\d-\d\d$/.test(k);
function readGoals(v: unknown): Goals {
  const g = emptyFocus().goals;
  if (isRecord(v)) for (const k of KINDS) g[k] = amount(v[k], 1440) ?? g[k];
  return g;
}
/** Reads saved data or a backup, and leaves out anything damaged. */
export function readFocus(v: unknown): Focus {
  const f = emptyFocus();
  if (!isRecord(v)) return f;
  f.goals = readGoals(v.goals);
  if (isRecord(v.days)) for (const [k, d] of Object.entries(v.days)) if (isDay(k) && isRecord(d)) f.days[k] = judge({ study: amount(d.study, 1e9) ?? 0, practice: amount(d.practice, 1e9) ?? 0, goals: readGoals(d.goals) });
  if (Array.isArray(v.sessions)) f.sessions = v.sessions.filter((s) => isRecord(s) && typeof s.id === 'number' && KINDS.includes(s.kind as Kind) && isRecord(s.by) && Object.entries(s.by).every(([k, ms]) => isDay(k) && amount(ms, 1e9) !== null)) as unknown as FocusSession[];
  return f;
}
export function readLive(raw: string | null | undefined): Live | null {
  try {
    const v: unknown = raw && JSON.parse(raw);
    if (!isRecord(v) || typeof v.id !== 'number' || !KINDS.includes(v.kind as Kind) || typeof v.since !== 'number' || !Array.isArray(v.parts)) return null;
    const target = amount(v.target, 864e5);
    return { id: v.id, kind: v.kind as Kind, since: v.since, ...(target ? { target } : {}), parts: v.parts.filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number' && p[1] >= p[0]) };
  } catch { return null; }
}

/** How hot a session has become. It starts burning at once, and every stretch without stopping makes it hotter. */
const STAGES: [minute: number, name: string][] = [[0, 'Warming up'], [10, 'Burning'], [25, 'Blazing'], [50, 'On fire'], [90, 'White hot']];
export const heatOf = (ms: number): number => 0.42 + 0.58 * (1 - Math.exp(-ms / MINUTE / 38));
export function stageOf(ms: number): { name: string; next: string | null; left: number } {
  const m = ms / MINUTE, i = STAGES.findLastIndex(([at]) => m >= at), after = STAGES[i + 1];
  return { name: STAGES[Math.max(0, i)][1], next: after?.[1] ?? null, left: after ? Math.ceil(after[0] - m) : 0 };
}
