import { store } from './store.ts';

/**
 * App updates, the way an installed web app really gets them:
 *  1. every deploy publishes version.json next to the app, never cached
 *  2. a different build there means a newer version is live
 *  3. the service worker downloads the new files in the background and waits
 *  4. only after "Update" is tapped does it take over, and the app reloads once
 *
 * The Android app works the same way, but compares its build number with the newest GitHub
 * release and hands the APK to Android, which asks before installing.
 */
export interface Release { apk?: string; version: string; build: string; date: string; notes: string[] }
export type UpdateState =
  | { kind: 'idle' } | { kind: 'checking' } | { kind: 'current' }
  | { kind: 'available'; release: Release } | { kind: 'installing'; release: Release; /** Where the Android app stands. */ step?: 'progress' | 'permission' | 'confirm' | 'restart'; percent?: number }
  | { kind: 'ready'; release: Release }
  | { kind: 'error'; message: string } | { kind: 'unsupported' };

const shell = window.Shell;
const supported = Boolean(shell) || (!__SINGLE__ && 'serviceWorker' in navigator && location.protocol.startsWith('http'));
export const isAndroidApp = Boolean(shell);
const listeners = new Set<(s: UpdateState) => void>();
let state: UpdateState = supported ? { kind: 'idle' } : { kind: 'unsupported' };
let registration: ServiceWorkerRegistration | null = null;
let reloading = false;
let latest: Release | null = null;

function set(next: UpdateState): void { state = next; for (const l of [...listeners]) l(state); }
export const updateState = (): UpdateState => state;
export function onUpdateState(l: (s: UpdateState) => void): () => void { listeners.add(l); return () => listeners.delete(l); }

export async function startUpdates(): Promise<void> {
  if (!supported) return;
  // By itself: when the app opens, when it comes back after an hour, and hourly while open.
  const auto = (): void => { if (store.data.settings.autoUpdate && !document.hidden && navigator.onLine && Date.now() - lastCheck > 3_600_000) void check(true); };
  document.addEventListener('visibilitychange', auto);
  setInterval(auto, 600_000);
  if (shell) {
    window.__update = (what, detail) => {
      if (what === 'error') { set({ kind: 'error', message: detail }); return; }
      if (!('release' in state) && !latest) return;
      const release = 'release' in state ? state.release : latest!;
      if (what === 'ready') set({ kind: 'ready', release }); else set({ kind: 'installing', release, step: what as 'progress', percent: Number(detail) || 0 });
    };
    auto();
    return;
  }
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // The very first install also fires this. There is nothing to reload then.
    if (reloading || (!hadController && state.kind !== 'installing')) return;
    reloading = true;
    location.reload();
  });
  try {
    registration = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  } catch { return; }
  auto();
}

let lastCheck = 0;
async function fetchApk(app: NonNullable<Window['Shell']>): Promise<Release> {
  const res = await fetch(`https://api.github.com/repos/${app.repo()}/releases/latest`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(String(res.status));
  const r = (await res.json()) as { tag_name: string; name: string; body?: string; published_at?: string; assets: { name: string; browser_download_url: string }[] };
  const build = Number(r.tag_name.replace('build-', '')), apk = r.assets.find((a) => a.name === 'reckon.apk')?.browser_download_url;
  if (!build || !apk) throw new Error('bad release');
  return { version: r.name.replace('Reckon ', ''), build: build > app.build() ? String(build) : __BUILD__, date: r.published_at ?? '', apk, notes: [...(r.body ?? '').matchAll(/^- (.+)$/gm)].map((m) => m[1].trim()) };
}
async function fetchRelease(): Promise<Release> {
  if (shell) return fetchApk(shell);
  const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(String(res.status));
  const r = (await res.json()) as Partial<Release>;
  if (!r.build || !r.version) throw new Error('bad version file');
  return { version: r.version, build: r.build, date: r.date ?? '', notes: Array.isArray(r.notes) ? r.notes.map(String) : [] };
}

/** `quiet` checks run by themselves and stay silent unless there is something new. */
export async function check(quiet = false): Promise<void> {
  if (!supported || state.kind === 'installing' || state.kind === 'ready' || state.kind === 'checking') return;
  const before = state;
  if (!quiet) set({ kind: 'checking' });
  try {
    const [release] = await Promise.all([fetchRelease(), quiet ? null : new Promise((r) => setTimeout(r, 650))]);
    lastCheck = Date.now();
    latest = release;
    if (release.build !== __BUILD__) set({ kind: 'available', release });
    else if (!quiet) set({ kind: 'current' });
  } catch {
    if (quiet) set(before);
    else set({ kind: 'error', message: navigator.onLine ? 'Couldn’t reach the update server. Try again in a minute.' : 'You’re offline. Connect to the internet and check again.' });
  }
}

/** Downloads the new version, hands over to it, and reloads. */
export async function install(): Promise<void> {
  if (state.kind !== 'available' && state.kind !== 'ready') return;
  const { release } = state;
  set({ kind: 'installing', release });
  if (shell) { if (release.apk) shell.update(release.apk); return; }
  try {
    registration ??= (await navigator.serviceWorker.getRegistration()) ?? null;
    if (!registration) throw new Error('no worker');
    if (!registration.waiting) {
      const next = await registration.update();
      registration = next ?? registration;
    }
    const worker = registration.waiting ?? (await settled(registration));
    if (!worker) throw new Error('not published yet');
    worker.postMessage('activate');
    setTimeout(() => { if (!reloading) { reloading = true; location.reload(); } }, 4000);
  } catch {
    set({ kind: 'error', message: 'The new version is still being published. Try again in a few minutes.' });
  }
}

function settled(reg: ServiceWorkerRegistration): Promise<ServiceWorker | null> {
  return new Promise((resolve) => {
    const worker = reg.installing;
    if (!worker) return resolve(reg.waiting);
    const timer = setTimeout(() => resolve(null), 30_000);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' || worker.state === 'redundant') { clearTimeout(timer); resolve(worker.state === 'installed' ? worker : null); }
    });
  });
}

/** Android offers installation through this event. It is kept until the button is tapped. */
let installPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e as BeforeInstallPromptEvent; promptListeners.forEach((l) => l()); });
window.addEventListener('appinstalled', () => { installPrompt = null; promptListeners.forEach((l) => l()); });
export const canInstall = (): boolean => installPrompt !== null;
export function onInstallable(l: () => void): () => void { promptListeners.add(l); return () => promptListeners.delete(l); }
export async function promptInstall(): Promise<void> {
  const p = installPrompt;
  if (!p) return;
  installPrompt = null;
  await p.prompt();
  await p.userChoice;
  promptListeners.forEach((l) => l());
}
