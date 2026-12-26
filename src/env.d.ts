declare const __VERSION__: string;
declare const __BUILD__: string;
/** True in the single-file preview, which has no service worker. */
declare const __SINGLE__: boolean;
/** Present only inside the Android app. See Main.java. */
interface Window { Shell?: { build(): number; repo(): string; look(dark: boolean): void; update(address: string): void;
  phoneDark(): boolean;
  /** Keeps the screen on. */ awake?(on: boolean): void;
  /** Lets Android ring at this moment (0 for never) in case the app is out of sight by then. */ timer?(at: number): void;
  /** True when Android draws the tab bar itself. See GlassBar.java. */ glass?(): boolean;
  /** The open tab, or -1 for none. `covered` while a sheet lies over the bar. */ bar(tab: number, dark: boolean, covered: boolean): void;
  /** How far the page is scrolled under the clock, 0 to 1. */ edge(amount: number, tinted: boolean): void;
  /** Opening, see Main.java: the space for the system bars as "top,bottom", the page is complete, the theme to open with next time. */ safe?(): string; ready?(): void; theme?(dark: boolean): void;
  /** The glass at the top. See Crown.java and ui/nav.ts. */ crown?(wish: string): void; crownTitle?(show: boolean): void; crownClear?(yes: boolean): void; crownTouch?(id: string): void;
  /** Hands Android what it needs to remind and back up while the app is closed. */ sync(due: string, backup: string): void;
  /** Topics snoozed from a notification: [[id, day]]. Reading clears them. */ takeSnoozes(): string;
  /** The running focus session, shared with the notification and the bubble. '' ends it. */ focus?(live: string): void; focusNow?(): string;
  /** Whether the bubble may lie over other apps. */ canFloat?(): boolean;
  /** Messages: lets Android look for new ones while the app is closed. '' ends that. See Chats.java. */ chat?(secret: string, server: string, key: string): void; chatSeen?(person: string): void;
  /** Fetches a file of a chat. `what` is open, save or edit. */ chatFile?(url: string, name: string, type: string, what: string): void;
  copy?(text: string): void; send?(text: string): void;
  /** The PDF editor. See Pdf.java and services/pdf.ts. */ pdfImport?(): void; pdfImage?(id: string): void; pdfKeep?(id: string, edit: string, head: string): void; pdfDelete?(id: string): void;
  pdfExport?(id: string, job: string, share: boolean): void; pdfView?(address: string): void; pdfClose?(): void; pdfCut?(id: string, base64: string, photo: boolean, keep: boolean): string; pdfUseCut?(id: string, name: string): boolean; pdfDropCut?(name: string): void; pdfSubject?(id: string, src: string): void; pdfPicture?(id: string, name: string, title: string, share: boolean): void; pdfSqueeze?(id: string, job: string, level: number, limitKb: number): void; pdfKeepSmall?(id: string, name: string, share: boolean): void;
  health(): string; fix(what: string): void; testReminder(): void;
  save(name: string, type: string, text: string): void; share(name: string, type: string, text: string): void;
  backups(): string; readBackup(name: string): string; safety(text: string): void };
  __tab?: (i: number) => void; __tick?: () => void; __dark?: () => void; __focus?: () => void; __file?: (ok: boolean) => void; __say?: (text: string) => void; __pdf?: (what: string, a: string, b: string) => void; __update?: (what: string, detail: string) => void }
declare module '*.css';
interface Document { startViewTransition?(update: () => void | Promise<void>): { finished: Promise<void>; ready: Promise<void>; updateCallbackDone: Promise<void>; skipTransition(): void } }
interface BeforeInstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
