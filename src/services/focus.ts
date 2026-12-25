import * as F from '../core/focus.ts';
import { dayKey } from '../core/dates.ts';
import { feedback } from './feedback.ts';
import { store } from './store.ts';

/**
 * The running focus session. It is only a list of times, never a counter, so it stays right when the app is closed,
 * the phone sleeps or restarts. In the Android app the notification and the bubble can pause it too: Android then
 * changes its copy, and this side takes it over (see Focus.java).
 */
const KEY = 'reckon.focus';
const read = (): F.Live | null => { try { return F.readLive(localStorage.getItem(KEY)); } catch { return null; } };
let live = read();
const listeners = new Set<() => void>();
const tell = (): void => { for (const l of [...listeners]) l(); };

function save(next: F.Live | null): void {
  live = next;
  try { if (next) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY); } catch { /* storage is blocked */ }
  handOver();
  tell();
}
/** Android also gets what was done before this session today, so the bubble can show the way to the goal. */
function handOver(): void {
  if (!live) { window.Shell?.focus?.(''); return; }
  const day = F.focusDay(store.data.focus, dayKey(new Date()));
  window.Shell?.focus?.(JSON.stringify({ ...live, loud: store.data.settings.focusRing, base: day[live.kind], goal: day.goals[live.kind] * 60_000 }));
}
function takeOver(): void {
  const theirs = F.readLive(window.Shell?.focusNow?.());
  if (!window.Shell?.focusNow) return;
  if (!theirs) { if (live) handOver(); return; }
  if (JSON.stringify(theirs) === JSON.stringify(live)) return;
  live = theirs;
  try { localStorage.setItem(KEY, JSON.stringify(live)); } catch { /* storage is blocked */ }
  tell();
}

export const focus = {
  get live(): F.Live | null { return live; },
  days: (now = Date.now()): F.Focus['days'] => F.daysNow(store.data.focus, live, now),
  /** `minutes` 0 has no end. */
  start(kind: F.Kind, minutes = 0): void { const now = Date.now(); if (!live) save({ id: now, kind, parts: [], since: now, ...(minutes ? { target: minutes * 60_000 } : {}) }); },
  /** Goes on for longer after the time was up. */
  extend(minutes: number): void { if (live?.target) save({ ...F.pauseLive(live, Date.now()), target: live.target + minutes * 60_000, since: Date.now() }); },
  pause(): void { if (live?.since) save(F.pauseLive(live, Date.now())); },
  resume(): void { if (live && !live.since && !F.isOver(live, Date.now())) save({ ...live, since: Date.now() }); },
  /** Saves the session and returns how to take that back. */
  finish(): (() => void) | null {
    if (!live) return null;
    const before = store.data.focus, was = F.pauseLive(live, Date.now());
    store.update({ focus: F.addSession(before, was, Date.now()) });
    save(null);
    return () => { store.update({ focus: F.removeSession(store.data.focus, was.id) }); if (!live) save(was); };
  },
  drop(): void { save(null); },
  remove(id: number): () => void { const before = store.data.focus; store.update({ focus: F.removeSession(before, id) }); const after = store.data.focus; tell(); return () => { if (store.data.focus === after) { store.update({ focus: before }); tell(); } }; },
  setGoals(goals: F.Goals): void { store.update({ focus: F.setGoals(store.data.focus, goals, dayKey(new Date())) }); handOver(); tell(); },
  /** A setting that Android has to know changed. */
  tellPhone(): void { if (live) handOver(); },
  subscribe(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); },
};

/** `up` is told when a session reaches its end while the app is in view. When it is not, Android rings (Focus.java). */
export function startFocus(up: (l: F.Live) => void): void {
  setInterval(() => { if (!live?.since || document.hidden || !F.isOver(live, Date.now())) return; focus.pause(); if (store.data.settings.focusRing) feedback.ring(); up(live); }, 500);
  takeOver();
  if (live) handOver();
  window.__focus = takeOver;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) takeOver(); });
}
