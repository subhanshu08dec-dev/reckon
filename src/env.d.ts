declare const __VERSION__: string;
declare const __BUILD__: string;
/** True in the single-file preview, which has no service worker. */
declare const __SINGLE__: boolean;
/** Present only inside the Android app. See MainActivity.java. */
interface Window { Shell?: { build(): number; repo(): string; look(dark: boolean): void; update(address: string): void }; __update?: (what: string, detail: string) => void }
declare module '*.css';
interface Document { startViewTransition?(update: () => void | Promise<void>): { finished: Promise<void>; ready: Promise<void>; updateCallbackDone: Promise<void>; skipTransition(): void } }
interface BeforeInstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
