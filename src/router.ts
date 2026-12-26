import { isOp } from './app.ts';
import type { Op } from './core/types.ts';
import { isScene, type SceneId } from './core/scenes.ts';
import { animate, reducedMotion } from './ui/motion.ts';
import { settleLenses } from './ui/lens.ts';
import type { NavSpec } from './ui/nav.ts';

export type Tab = 'home' | 'explore' | 'streak' | 'stats' | 'settings';
export type Route = { name: Tab } | { name: 'setup'; op: Op | 'mix' } | { name: 'revise' } | { name: 'focus' } | { name: 'pdf'; id?: string } | { name: 'relax'; scene?: SceneId } | { name: 'topic'; id: number } | { name: 'edit'; id?: number } | { name: 'prefs'; page: string } | { name: 'chat'; id: string } | { name: 'practice' } | { name: 'results' } | { name: 'celebrate' };
export interface Screen {
  el: HTMLElement;
  /** The glass at the top. Screens without it have a top of their own. */ nav?: NavSpec;
  /** Runs once the screen is on the page. */ enter?: () => void;
  leave?: () => void;
  /** Return true to keep the screen open when the phone's back button is used. */ back?: () => boolean;
}
type Move = 'push' | 'pop' | 'tab' | 'fade';
interface Entry { route: Route; depth: number }

export const TABS: Tab[] = ['home', 'explore', 'streak', 'stats', 'settings'];
const host = document.getElementById('screen')!;
const root = document.documentElement;
let build: (route: Route) => Screen;
let onChange: (route: Route, screen: Screen) => void;
let screen: Screen | null = null;
let entry: Entry = { route: { name: 'home' }, depth: 0 };
/** Some previews forbid history. Then the app navigates by itself and only the phone's back button is lost. */
let locked = false;
const blockers: (() => void)[] = [];
/** Stepping back through history takes the browser a moment. A tab tapped meanwhile waits for it, the last one wins. */
let stepping = 0, next: Tab | null = null;
function step(by: number): void {
  if (stepping) return;
  stepping = window.setTimeout(stepped, 2500); // Only if no answer comes at all. A slow phone may need a second.
  history.go(by);
}
function stepped(): void {
  clearTimeout(stepping);
  stepping = 0;
  const tab = next;
  next = null;
  if (tab) openTab(tab);
}

const hash = (r: Route): string => (r.name === 'home' ? '#/' : r.name === 'setup' ? `#/setup/${r.op}` : r.name === 'topic' ? `#/topic/${r.id}` : r.name === 'chat' ? `#/chat/${r.id}` : r.name === 'prefs' ? `#/settings/${r.page}` : r.name === 'pdf' && r.id ? `#/pdf/${r.id}` : r.name === 'relax' && r.scene ? `#/relax/${r.scene}` : `#/${r.name}`);
/** Only screens that make sense on their own can be opened from a link. */
function fromHash(): Route {
  const [, name, op] = location.hash.split('/');
  if (name === 'setup' && (isOp(op) || op === 'mix')) return { name, op };
  if (name === 'topic' && Number(op) > 0) return { name, id: Number(op) };
  if (name === 'revise' || name === 'focus') return { name };
  if (name === 'chat' && op) return { name, id: op };
  if (name === 'settings' && op) return { name: 'prefs', page: op };
  if (name === 'pdf') return { name, id: op || undefined };
  if (name === 'relax') return { name, scene: isScene(op) ? op : undefined };
  return { name: TABS.includes(name as Tab) ? (name as Tab) : 'home' };
}
function save(how: 'pushState' | 'replaceState'): void { try { history[how](entry, '', __SINGLE__ ? undefined : hash(entry.route)); } catch { locked = true; } }

/** Open sheets register here, so the back button closes them first. */
export function blockBack(close: () => void): () => void {
  blockers.push(close);
  return () => { const i = blockers.indexOf(close); if (i >= 0) blockers.splice(i, 1); };
}

/** Tabs change one after the other: the old page is gone before the new one appears, so the two never mix. The old page is not touched. */
let fade: Animation | null = null, leaving = false;
function fadeThrough(swap: () => void): void {
  // Tapped again while the old page is still going: it simply makes way for the tab chosen last.
  if (leaving) return;
  leaving = true;
  const old = fade, from = Number(getComputedStyle(host).opacity), out = host.animate([{ opacity: from }, { opacity: 0 }], { duration: 80, easing: 'ease-in', fill: 'forwards' });
  old?.cancel();
  fade = out;
  host.style.pointerEvents = 'none';
  // However busy the phone is, the old page makes way and the new one is seen.
  Promise.race([out.finished, new Promise((r) => setTimeout(r, 260))]).then(() => {
    leaving = false;
    swap();
    // This starts counting with the first picture of the new page, however long that takes to lay out.
    fade = host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2, 0, .2, 1)' });
    out.cancel();
    const shown = fade;
    setTimeout(() => shown.cancel(), 600);
    const now = screen;
    requestAnimationFrame(() => { if (screen === now) now?.enter?.(); });
  }, () => undefined);
}
function show(move: Move, shared?: Shared): void {
  const swap = (): void => {
    host.style.pointerEvents = '';
    screen?.leave?.();
    screen = build(entry.route);
    host.replaceChildren(screen.el); settleLenses(host);
    host.scrollTop = 0;
    root.dataset.screen = entry.route.name;
    onChange(entry.route, screen);
  };
  if (move === 'tab' && !reducedMotion() && !document.hidden) {
    fadeThrough(swap);
    return;
  }
  fade?.cancel(); fade = null; leaving = false;
  if (!document.startViewTransition || reducedMotion() || document.hidden) {
    swap();
    animate(host, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: 'none' });
    screen?.enter?.();
    return;
  }
  root.dataset.nav = move;
  const names = shared ?? {};
  for (const [name, el] of Object.entries(names)) el?.style.setProperty('view-transition-name', name);
  const vt = document.startViewTransition(() => { swap(); for (const el of Object.values(names)) el?.style.removeProperty('view-transition-name'); });
  void vt.updateCallbackDone.then(() => screen?.enter?.());
  vt.ready.catch(() => undefined);
  void vt.finished.catch(() => undefined).then(() => { if (root.dataset.nav === move) delete root.dataset.nav; });
}
/** Elements that turn into a matching element on the next screen. */
export type Shared = Record<string, HTMLElement | null>;

export function push(route: Route, shared?: Shared): void { entry = { route, depth: entry.depth + 1 }; save('pushState'); show('push', shared); }
export function replace(route: Route, move: Move = 'fade'): void { entry = { route, depth: entry.depth }; save('replaceState'); show(move); }
export function back(): void { if (locked) { entry.depth = 0; replace({ name: 'home' }, 'pop'); } else if (entry.depth > 0) step(-1); else if (entry.route.name !== 'home') replace({ name: 'home' }, 'pop'); }
/** Draws the current screen again after its data changed underneath it. */
export function refresh(): void { const top = host.scrollTop; screen?.leave?.(); screen = build(entry.route); host.replaceChildren(screen.el); settleLenses(host); host.scrollTop = top; onChange(entry.route, screen); screen.enter?.(); }
export function home(): void { if (entry.depth > 0 && !locked) step(-entry.depth); else replace({ name: 'home' }, 'pop'); }
export function openTab(name: Tab): void {
  if (stepping) { next = name; return; }
  if (entry.route.name === name) { host.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  root.dataset.dir = TABS.indexOf(name) > TABS.indexOf(entry.route.name as Tab) ? 'right' : 'left';
  if (name === 'home') { entry.depth > 0 && !locked ? step(-entry.depth) : replace({ name }, 'tab'); return; }
  // From a page inside a tab, first go back to the level of the tabs. The back button then leads Home.
  if (entry.depth > 1 && !locked) { step(1 - entry.depth); next = name; return; }
  const first = entry.depth === 0;
  entry = { route: { name }, depth: Math.max(1, entry.depth) };
  save(first ? 'pushState' : 'replaceState');
  show('tab');
}

/** `resume` are the screens to walk through again after the app was closed in the middle of something. A link that was opened comes first. */
export function start(makeScreen: typeof build, changed: typeof onChange, resume: Route[] = []): void {
  build = makeScreen; onChange = changed;
  const linked = fromHash();
  save('replaceState');
  (linked.name !== 'home' ? [linked] : resume).forEach((route, i) => { entry = { route, depth: i + 1 }; save('pushState'); });
  screen = build(entry.route);
  host.replaceChildren(screen.el); settleLenses(host);
  root.dataset.screen = entry.route.name;
  onChange(entry.route, screen);
  screen.enter?.();

  addEventListener('popstate', (e: PopStateEvent) => {
    // No state means a link or home-screen shortcut was opened while the app was already running.
    const opened = e.state === null, to: Entry = opened ? { route: fromHash(), depth: entry.depth + 1 } : (e.state as Entry);
    const blocker = blockers.at(-1);
    if (blocker || screen?.back?.()) { save('pushState'); blocker?.(); if (stepping) stepped(); return; }
    if (stepping && next && next !== 'home' && !opened && to.depth > 0) {
      entry = { route: { name: next }, depth: to.depth };
      next = null;
      save('replaceState'); show('tab'); stepped();
      return;
    }
    const from = entry.route.name;
    entry = to.route.name === 'practice' || to.route.name === 'results' || to.route.name === 'celebrate' ? { route: { name: 'home' }, depth: to.depth } : to;
    if (opened) save('replaceState');
    root.dataset.dir = 'left';
    show(TABS.includes(from as Tab) ? 'tab' : 'pop');
    if (stepping) stepped();
  });
}
