import { dayKey } from '../core/dates.ts';
import type { SceneId } from '../core/scenes.ts';
import { readRevision } from '../core/backup.ts';
import { emptyRevision, type Revision } from '../core/revision.ts';
import { emptyFocus, readFocus, type Focus } from '../core/focus.ts';
import { emptyProgress, judgeOldDays, newGoal, type Progress } from '../core/progress.ts';
import { OPS, type Difficulty, type Digits, type Op, type OpConfig, type Problem } from '../core/types.ts';

export interface Settings {
  theme: 'light' | 'dark';
  sound: boolean; haptics: boolean; autoUpdate: boolean;
  difficulty: Difficulty; negatives: boolean; decimals: boolean;
  randomRound: boolean; track: boolean;
  lengthMode: 'questions' | 'time'; questions: number; minutes: number;
  goal: number;
  /** Follow the phone's dark mode instead of the switch. */ autoTheme: boolean; lookSet: boolean;
  /** The last choice on the Relax page. */ relaxScene: SceneId; relaxMinutes: number;
  remind: boolean; remindAt: string; remindEach: boolean;
  /** Focus: ring at the end, and keep the screen on while the timer page is open. */ focusRing: boolean; focusAwake: boolean;
  relaxAwake: boolean;
  /** Friends see when the app was last open, and the other way round. */ showActive: boolean;
  /** PDF editor. */ pdfResume: boolean; pdfSnap: boolean; pdfCuts: boolean;
}
export interface AppData {
  version: 1;
  settings: Settings;
  configs: Record<Op, OpConfig>;
  progress: Progress;
  revision: Revision;
  focus: Focus;
  /** Keys of the latest questions, so they are not asked again too soon. */
  recent: string[];
}
/** Saved after every answer, so a round that the phone closes is not lost. */
export interface LiveRound { op: Op | 'mix'; config: OpConfig | null; day: string; answers: { p: Problem; picked: number; ms: number }[] }

const KEY = 'reckon.data', BACKUP = 'reckon.backup', LIVE = 'reckon.live';

export const DEFAULTS: AppData = {
  version: 1,
  settings: {
    theme: 'light', sound: true, haptics: true, autoUpdate: true, difficulty: 'normal', negatives: false, decimals: false,
    randomRound: true, track: true, lengthMode: 'questions', questions: 20, minutes: 2, goal: 40,
    autoTheme: false, lookSet: false, relaxScene: 'fire', relaxMinutes: 20, remind: true, remindAt: '19:00', remindEach: false,
    focusRing: true, focusAwake: false, relaxAwake: true, showActive: true, pdfResume: true, pdfSnap: true, pdfCuts: true,
  },
  configs: { add: { a: 2, b: 1 }, sub: { a: 2, b: 1 }, mul: { a: 1, b: 1 }, div: { a: 2, b: 1 } },
  progress: emptyProgress(),
  revision: emptyRevision(),
  focus: emptyFocus(),
  recent: [],
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isDigits = (v: unknown): v is Digits => v === 1 || v === 2 || v === 3;

/** Fills gaps with defaults, so data saved by an older version still opens. */
export function restore(raw: string | null): AppData | null {
  if (!raw) return null;
  try {
    const saved: unknown = JSON.parse(raw);
    if (!isObject(saved) || saved.version !== 1 || !isObject(saved.progress)) return null;
    const data = structuredClone(DEFAULTS);
    if (isObject(saved.settings)) {
      for (const k of Object.keys(data.settings) as (keyof Settings)[]) {
        if (typeof saved.settings[k] === typeof data.settings[k]) Object.assign(data.settings, { [k]: saved.settings[k] });
      }
    }
    if (isObject(saved.configs)) for (const op of OPS) {
      const c = saved.configs[op];
      if (isObject(c) && isDigits(c.a) && isDigits(c.b)) data.configs[op] = { a: c.a, b: c.b };
    }
    const p = saved.progress as Partial<Progress>;
    data.progress = {
      days: judgeOldDays(isObject(p.days) ? p.days : {}, data.settings.goal),
      ops: { ...data.progress.ops, ...(isObject(p.ops) ? p.ops : {}) },
      sessions: Array.isArray(p.sessions) ? p.sessions : [],
      best: { ...data.progress.best, ...(isObject(p.best) ? p.best : {}) },
    };
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.settings.remindAt)) data.settings.remindAt = DEFAULTS.settings.remindAt;
    data.focus = readFocus(saved.focus);
    const rev = saved.revision;
    if (isObject(rev)) data.revision = readRevision(rev.topics, rev.logs);
    if (Array.isArray(saved.recent)) data.recent = saved.recent.filter((k) => typeof k === 'string');
    return data;
  } catch { return null; }
}
function read(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function write(key: string, value: string | null): boolean {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); return true; } catch { return false; }
}

type Listener = (data: AppData, before: AppData) => void;

class Store {
  data: AppData = restore(read(KEY)) ?? restore(read(BACKUP)) ?? structuredClone(DEFAULTS);
  /** False when the browser refuses to save, for example in a private tab with storage blocked. */
  canSave = write(KEY, JSON.stringify(this.data));
  private listeners = new Set<Listener>();

  constructor() { if (this.canSave) write(BACKUP, JSON.stringify(this.data)); }

  update(change: Partial<AppData>): void {
    const before = this.data;
    this.data = { ...before, ...change };
    this.canSave = write(KEY, JSON.stringify(this.data));
    for (const l of [...this.listeners]) l(this.data, before);
  }
  set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    const settings = { ...this.data.settings, [key]: value };
    this.update(key === 'goal' ? { settings, progress: { ...this.data.progress, days: newGoal(this.data.progress.days, dayKey(new Date()), settings.goal) } } : { settings });
  }
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  reset(): void {
    write(LIVE, null);
    this.update({ progress: emptyProgress(), recent: [] });
    write(BACKUP, JSON.stringify(this.data));
  }
  saveLive(round: LiveRound | null): void { write(LIVE, round && JSON.stringify(round)); }
  takeLive(): LiveRound | null {
    const raw = read(LIVE);
    write(LIVE, null);
    try {
      const v: unknown = raw && JSON.parse(raw);
      return isObject(v) && Array.isArray(v.answers) && typeof v.day === 'string' ? (v as unknown as LiveRound) : null;
    } catch { return null; }
  }
}
export const store = new Store();
/** Asks the browser not to clear saved progress when storage runs low. */
export const keepData = (): void => { void navigator.storage?.persist?.().catch(() => false); };
