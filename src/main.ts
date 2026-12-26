import './styles/index.ts';
import { flow } from './app.ts';
import { recordRound, summarise } from './core/progress.ts';
import type { Answered } from './core/types.ts';
import { openTab, refresh, start, TABS, type Route, type Screen, type Tab, push } from './router.ts';
import { chatScreen, says } from './screens/chat.ts';
import { startChats } from './services/chat.ts';
import { celebrateScreen } from './screens/celebrate.ts';
import { exploreScreen } from './screens/explore.ts';
import { relaxScreen } from './screens/relax.ts';
import { focusScreen } from './screens/focus.ts';
import { editorScreen } from './screens/editor.ts';
import { pdfScreen } from './screens/pdf.ts';
import { reviseScreen } from './screens/revise.ts';
import { editScreen, topicScreen } from './screens/topic.ts';
import { startRevision, takeSnoozes, today } from './services/revision.ts';
import { homeScreen } from './screens/home.ts';
import { practiceScreen } from './screens/practice.ts';
import { resultsScreen } from './screens/results.ts';
import { prefsScreen, settingsScreen } from './screens/settings.ts';
import { setupScreen } from './screens/setup.ts';
import { statsScreen } from './screens/stats.ts';
import { streakScreen } from './screens/streak.ts';
import { feedback } from './services/feedback.ts';
import { hm } from './core/focus.ts';
import { startFocus } from './services/focus.ts';
import { wasOpen } from './services/pdf.ts';
import { startFriends } from './services/friends.ts';
import { keepData, store } from './services/store.ts';
import { onUpdateState, startUpdates } from './services/updates.ts';
import { h } from './ui/dom.ts';
import { bendBar } from './ui/glass.ts';
import { icon } from './ui/icons.ts';
import { lens } from './ui/lens.ts';
import { nav } from './ui/nav.ts';
import { covers, toast } from './ui/sheet.ts';

function build(route: Route): Screen {
  switch (route.name) {
    case 'home': return homeScreen();
    case 'setup': return setupScreen(route.op);
    case 'practice': return practiceScreen();
    case 'results': return resultsScreen();
    case 'celebrate': return celebrateScreen();
    case 'explore': return exploreScreen();
    case 'revise': return reviseScreen();
    case 'focus': return focusScreen();
    case 'pdf': return route.id ? editorScreen(route.id) : pdfScreen();
    case 'relax': return relaxScreen(route.scene);
    case 'topic': return topicScreen(route.id);
    case 'edit': return editScreen(route.id);
    case 'streak': return streakScreen();
    case 'stats': return statsScreen();
    case 'settings': return settingsScreen();
    case 'chat': return chatScreen(route.id);
    case 'prefs': return prefsScreen(route.page);
  }
}

// ---- Tab bar ----
const NAMES: Record<Tab, string> = { home: 'Home', explore: 'Explore', streak: 'Streak', stats: 'Stats', settings: 'Settings' };
const TAB_ICONS = { home: 'tabHome', explore: 'tabExplore', streak: 'tabStreak', stats: 'tabStats', settings: 'tabSettings' } as const;
const tabs = lens({
  kind: 'tabs', label: 'Main', index: 0, names: TABS.map((t) => NAMES[t]), onChange: (i) => openTab(TABS[i]),
  items: TABS.map((t) => () => h('span', { class: 'tab' }, icon(TAB_ICONS[t]), h('span', null, NAMES[t]))),
});
const bar = h('div', { class: 'tabbar' }, tabs.el);
const edgeTop = h('div', { class: 'edge edge-top', 'aria-hidden': 'true' }, [1, 2, 3, 4, 5].map(() => h('i')));
/** Nothing is blurred at the top of a page. It comes in over the first bit of scrolling. */
let shownEdge = -1;
function showEdge(): void {
  const at = Math.round(Math.min(1, document.querySelector('#screen')!.scrollTop / 28) * 20) / 20, scene = document.documentElement.dataset.screen ?? '', bare = scene === 'topic' || scene === 'pdf', key = at + (bare ? 2 : 0);
  if (key === shownEdge) return;
  shownEdge = key;
  if (shell) { shell.edge(at, !bare); return; }
  edgeTop.style.setProperty('--scrolled', String(at)); edgeTop.style.visibility = at ? '' : 'hidden';
}
document.querySelector('#screen')!.addEventListener('scroll', showEdge, { passive: true });
document.body.append(edgeTop, h('i', { class: 'edge edge-bottom' }), nav.el, bar);
// In the Android app the same bar is drawn by the phone's graphics chip. The one here then only serves screen readers.
const shell = window.Shell?.glass?.() ? window.Shell : null;
document.documentElement.classList.toggle('native-bar', !!shell);
if (!shell) bendBar(tabs.el.querySelector<HTMLElement>('.lens-track')!, 0.9);
let tabAt = -1;
const tellBar = (): void => { shell?.bar(tabAt, darkNow(), covers.count > 0); };
covers.changed = tellBar;
window.__tab = (i) => { if (i !== tabAt) feedback.tap(); openTab(TABS[i]); };
window.__tick = () => feedback.tick();
function onRoute(route: Route, screen: Screen): void {
  // Revise lives inside Explore, and the pages of Settings inside Settings.
  const at = TABS.indexOf(route.name === 'revise' ? 'explore' : route.name === 'prefs' ? 'settings' : (route.name as Tab));
  nav.show(screen.nav);
  bar.toggleAttribute('inert', at < 0);
  tabAt = at;
  document.documentElement.classList.toggle('no-tabs', at < 0);
  if (at >= 0 && tabs.index !== at) tabs.set(at);
  paintTheme();
  showEdge();
}

// ---- Theme ----
/** Focus is always dark: its light comes from the fire. So is the PDF desk: there, the paper is the bright thing. */
const darkNow = (): boolean => store.data.settings.theme === 'dark' || ['focus', 'pdf', 'chat'].includes(document.documentElement.dataset.screen ?? '');
let told0 = '';
function paintTheme(): void {
  const root = document.documentElement, dark = darkNow();
  root.dataset.look = dark ? 'dark' : 'light';
  const scene = root.dataset.screen;
  if (window.Shell?.theme && told0 !== store.data.settings.theme) { told0 = store.data.settings.theme; window.Shell.theme(told0 === 'dark'); }
  window.Shell?.look(dark || scene === 'celebrate' || scene === 'relax');
  tellBar();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', scene === 'celebrate' ? '#121013' : dark ? '#000000' : '#F2F2F7');
}
const phoneDark = matchMedia('(prefers-color-scheme: dark)');
function followPhone(): void {
  const s = store.data.settings, want = (window.Shell ? window.Shell.phoneDark() : phoneDark.matches) ? 'dark' : 'light';
  if (s.autoTheme && s.theme !== want) store.set('theme', want);
}
phoneDark.addEventListener('change', followPhone);
window.__dark = followPhone;
window.__say = (text) => toast(text);
window.__file = (ok) => toast(ok ? 'File saved' : 'The file couldn’t be saved.');
store.subscribe((now, before) => { if (now.settings.autoTheme && !before.settings.autoTheme) followPhone(); });
store.subscribe((now, before) => { if (now.settings.theme !== before.settings.theme) paintTheme(); });

// ---- A round the phone closed half way: keep its answers. It does not count as finished. ----
const live = store.takeLive();
if (live?.answers.length) {
  const answers: Answered[] = live.answers.map(({ p, picked, ms }) => ({ question: { ...p, options: [] }, picked, ms, correct: picked === p.answer }));
  const { goal, track } = store.data.settings;
  store.update({ progress: recordRound(store.data.progress, summarise(live.op, live.config, answers, false, Date.now()), answers, live.day, goal, track).progress });
}

// The app is not a web page: two fingers never zoom it. Browsers that ignore the setting in index.html are told here.
for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
addEventListener('pointerdown', () => { feedback.unlock(); keepData(); }, { once: true });
followPhone();
startRevision();
startFocus((l) => { if (document.documentElement.dataset.screen !== 'focus') toast(`Time’s up: ${hm(l.target ?? 0)} of ${l.kind} done`, { label: 'Open', run: () => push({ name: 'focus' }) }, 12_000); });
// Follow the phone's dark mode once by default. The switch in Settings still decides after that.
if (!store.data.settings.lookSet) store.update({ settings: { ...store.data.settings, lookSet: true, autoTheme: true } });
const pdf = wasOpen(), [safeTop, safeBottom] = window.Shell?.safe?.()?.split(',') ?? [];
if (safeTop) { document.documentElement.style.setProperty('--safe-top', `${safeTop}px`); document.documentElement.style.setProperty('--safe-bottom', `${safeBottom}px`); }
start(build, onRoute, pdf ? [{ name: 'explore' }, { name: 'pdf' }, { name: 'pdf', id: pdf }] : []);
startFriends();
startChats((c) => { feedback.got(); if (document.querySelector('.friend-chat')) return; toast(`${c.name}: ${says(c.last, c.name)}`, { label: 'Reply', run: () => push({ name: 'chat', id: c.person }) }, 5000); });
// The phone keeps its opening picture in front until the first page is complete: letters loaded, everything measured, drawn once.
const twoFrames = (): Promise<void> => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(() => r())); });
void Promise.race([Promise.all([...document.fonts].map((f) => f.load().catch(() => null))).then(twoFrames), new Promise((r) => setTimeout(r, 1500))]).then(() => { window.Shell?.ready?.(); setTimeout(() => feedback.warm(), 700); });
// Coming back to the app: a new day may have begun, or a reminder was snoozed.
let seenDay = today();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  followPhone();
  const changed = takeSnoozes() || seenDay !== today(), scene = document.documentElement.dataset.screen ?? '';
  seenDay = today();
  if (changed && ['home', 'explore', 'revise', 'streak', 'topic', 'stats'].includes(scene)) refresh();
});
if (!store.canSave) toast('This browser is blocking storage, so progress won’t be saved.', undefined, 9000);

void startUpdates();
let told = false;
onUpdateState((u) => {
  // Never interrupts a round: the message waits for a screen with tabs.
  if (u.kind !== 'available' || told) return;
  const tell = (): void => {
    if (location.hash === '#/settings/app') { told = true; return; }
    if (document.documentElement.classList.contains('no-tabs') || flow.celebrateGoal) { setTimeout(tell, 4000); return; }
    told = true;
    toast(`Version ${u.release.version} is ready`, { label: 'See update', run: () => push({ name: 'prefs', page: 'app' }) }, 9000);
  };
  tell();
});
