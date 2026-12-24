import { isOp } from './app.ts';
import type { Op } from './core/types.ts';
import { animate, reducedMotion } from './ui/motion.ts';

export type Tab = 'home' | 'revise' | 'streak' | 'stats' | 'settings';
export type Route = { name: Tab } | { name: 'setup'; op: Op | 'mix' } | { name: 'topic'; id: number } | { name: 'edit'; id?: number } | { name: 'practice' } | { name: 'results' } | { name: 'celebrate' };
export interface Screen {
  el: HTMLElement;
  /** Runs once the screen is on the page. */ enter?: () => void;
  leave?: () => void;
  /** Return true to keep the screen open when the phone's back button is used. */ back?: () => boolean;
}
type Move = 'push' | 'pop' | 'tab' | 'fade';
interface Entry { route: Route; depth: number }

export const TABS: Tab[] = ['home', 'revise', 'streak', 'stats', 'settings'];
const host = document.getElementById('screen')!;
const root = document.documentElement;
let build: (route: Route) => Screen;
let onChange: (route: Route) => void;
let screen: Screen | null = null;
let entry: Entry = { route: { name: 'home' }, depth: 0 };
/** Some previews forbid history. Then the app navigates by itself and only the phone's back button is lost. */
let locked = false;
const blockers: (() => void)[] = [];

const hash = (r: Route): string => (r.name === 'home' ? '#/' : r.name === 'setup' ? `#/setup/${r.op}` : r.name === 'topic' ? `#/topic/${r.id}` : `#/${r.name}`);
/** Only screens that make sense on their own can be opened from a link. */
function fromHash(): Route {
  const [, name, op] = location.hash.split('/');
  if (name === 'setup' && (isOp(op) || op === 'mix')) return { name, op };
  if (name === 'topic' && Number(op) > 0) return { name, id: Number(op) };
  return { name: TABS.includes(name as Tab) ? (name as Tab) : 'home' };
}
function save(how: 'pushState' | 'replaceState'): void { try { history[how](entry, '', __SINGLE__ ? undefined : hash(entry.route)); } catch { locked = true; } }

/** Open sheets register here, so the back button closes them first. */
export function blockBack(close: () => void): () => void {
  blockers.push(close);
  return () => { const i = blockers.indexOf(close); if (i >= 0) blockers.splice(i, 1); };
}

function show(move: Move, shared?: Shared): void {
  const swap = (): void => {
    screen?.leave?.();
    screen = build(entry.route);
    host.replaceChildren(screen.el);
    host.scrollTop = 0;
    root.dataset.screen = entry.route.name;
    onChange(entry.route);
  };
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
  void vt.finished.finally(() => { if (root.dataset.nav === move) delete root.dataset.nav; });
}
/** Elements that turn into a matching element on the next screen. */
export type Shared = Record<string, HTMLElement | null>;

export function push(route: Route, shared?: Shared): void { entry = { route, depth: entry.depth + 1 }; save('pushState'); show('push', shared); }
export function replace(route: Route, move: Move = 'fade'): void { entry = { route, depth: entry.depth }; save('replaceState'); show(move); }
export function back(): void { if (locked) { entry.depth = 0; replace({ name: 'home' }, 'pop'); } else if (entry.depth > 0) history.back(); else if (entry.route.name !== 'home') replace({ name: 'home' }, 'pop'); }
/** Draws the current screen again after its data changed underneath it. */
export function refresh(): void { const top = host.scrollTop; screen?.leave?.(); screen = build(entry.route); host.replaceChildren(screen.el); host.scrollTop = top; screen.enter?.(); }
export function home(): void { if (entry.depth > 0 && !locked) history.go(-entry.depth); else replace({ name: 'home' }, 'pop'); }
export function openTab(name: Tab): void {
  if (entry.route.name === name) { host.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  root.dataset.dir = TABS.indexOf(name) > TABS.indexOf(entry.route.name as Tab) ? 'right' : 'left';
  if (name === 'home') { entry.depth > 0 && !locked ? history.go(-entry.depth) : replace({ name }, 'tab'); return; }
  const first = entry.depth === 0;
  entry = { route: { name }, depth: Math.max(1, entry.depth) };
  save(first ? 'pushState' : 'replaceState');
  show('tab');
}

export function start(makeScreen: typeof build, changed: typeof onChange): void {
  build = makeScreen; onChange = changed;
  const linked = fromHash();
  save('replaceState');
  if (linked.name !== 'home') { entry = { route: linked, depth: 1 }; save('pushState'); }
  screen = build(entry.route);
  host.replaceChildren(screen.el);
  root.dataset.screen = entry.route.name;
  onChange(entry.route);
  screen.enter?.();

  addEventListener('popstate', (e: PopStateEvent) => {
    // No state means a link or home-screen shortcut was opened while the app was already running.
    const opened = e.state === null, to: Entry = opened ? { route: fromHash(), depth: entry.depth + 1 } : (e.state as Entry);
    const blocker = blockers.at(-1);
    if (blocker || screen?.back?.()) { save('pushState'); blocker?.(); return; }
    const from = entry.route.name;
    entry = to.route.name === 'practice' || to.route.name === 'results' || to.route.name === 'celebrate' ? { route: { name: 'home' }, depth: to.depth } : to;
    if (opened) save('replaceState');
    root.dataset.dir = 'left';
    show(TABS.includes(from as Tab) ? 'tab' : 'pop');
  });
}
