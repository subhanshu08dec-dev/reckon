import { store } from './store.ts';
import { friends, KEY, rpc, SERVER, secretOf } from './friends.ts';

/**
 * Messages between friends. The server keeps them; this phone keeps a copy of the latest ones, so a chat opens at once and also
 * without a connection. While the app is open a live line tells it that something is new. It never carries the message itself.
 */
export type Fx = 'slam' | 'loud' | 'gentle' | 'ink';
export interface FileInfo { path: string; name: string; type: string; size: number; w?: number; h?: number }
export interface Msg { id: number; rev: number; from: string; client: string; at: number; body?: string; file?: FileInfo; fx?: Fx; reply?: number; taps?: Record<string, string>;
  /** Only while it is on its way from this phone. */ state?: 'sending' | 'failed'; local?: string; done?: number }
interface Thread { list: Msg[]; rev: number; their: { seen: number; got: number; /** By the clock of this phone. */ at: number } | null; /** Older ones may be on the server. */ more: boolean }
export interface Chat { person: string; name: string; last: Msg; unread: number }
type Wire = Msg & { gone?: boolean };

const PLACE = 'reckon.chat', threads = new Map<string, Thread>(), listeners = new Set<(person: string | null, fresh: Msg[]) => void>(), files = new Map<string, Blob>();
const read = <T>(key: string, other: T): T => { try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? other; } catch { return other; } };
const write = (key: string, v: unknown): void => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* full or blocked: the server has it all */ } };
let box = read<{ me: string; topic: string; chats: Chat[] }>(PLACE, { me: '', topic: '', chats: [] }), open = '';
const typing = new Map<string, number>();
const tell = (person: string | null, fresh: Msg[] = []): void => { for (const l of [...listeners]) l(person, fresh); };
/** Sent ones by number, the ones still leaving after them. */
const order = (a: Msg, b: Msg): number => (a.id || Infinity) - (b.id || Infinity) || a.at - b.at || 0;

function of(person: string): Thread {
  let t = threads.get(person);
  if (!t) {
    t = read<Thread>(`${PLACE}.${person}`, { list: [], rev: 0, their: null, more: true });
    for (const m of t.list) if (m.state) m.state = 'failed';
    threads.set(person, t);
  }
  return t;
}
/** Words that are not sent yet are kept too. A picture that is not sent is not, it would be too large. */
const keep = (person: string): void => { const t = of(person); write(`${PLACE}.${person}`, { ...t, more: t.more || t.list.length > 120, list: t.list.filter((m) => !m.state || !m.file).slice(-120).map(({ local: _l, done: _d, ...m }) => m) }); };
function merge(t: Thread, wire: Wire[]): Msg[] {
  const fresh: Msg[] = [];
  for (const w of wire) {
    const at = t.list.findIndex((m) => (w.id && m.id === w.id) || (w.client && m.client === w.client));
    if (w.gone) { if (at >= 0) t.list.splice(at, 1); continue; }
    if (at >= 0) { if (t.list[at].rev > w.rev) continue; t.list[at] = { ...w, local: t.list[at].local }; } else { t.list.push(w); if (w.from !== box.me) fresh.push(w); }
  }
  t.list.sort(order);
  return fresh;
}

const pulling = new Map<string, Promise<void>>();
/** Asks for what changed. Asked again meanwhile, it runs once more afterwards. */
function pull(person: string): Promise<void> {
  const running = pulling.get(person);
  if (running) return running.then(() => pull(person));
  const work = (async () => {
    const s = secretOf(), t = of(person), first = !t.rev, seen = open === person && !document.hidden;
    if (!s) return;
    const r = await rpc<{ list: Wire[]; rev: number; their: (NonNullable<Thread['their']> & { now?: number }) | null }>('reckon_chat', { secret: s, person, after: t.rev, seen });
    const fresh = merge(t, r.list);
    if (first) t.more = r.list.length >= 50;
    t.rev = r.list.length >= 200 ? r.list[r.list.length - 1].rev : Math.max(t.rev, first ? r.rev : (r.list.at(-1)?.rev ?? t.rev)); t.their = r.their && { seen: r.their.seen, got: r.their.got, at: r.their.at ? r.their.at + (r.their.now ? Date.now() - r.their.now : 0) : 0 };
    if (seen) { const c = box.chats.find((x) => x.person === person); if (c?.unread) c.unread = 0; window.Shell?.chatSeen?.(person); }
    keep(person); preview(person); tell(person, first ? [] : fresh);
  })().finally(() => pulling.delete(person));
  pulling.set(person, work);
  return work;
}
function preview(person: string): void {
  const last = of(person).list.at(-1), c = box.chats.find((x) => x.person === person);
  if (!last) { box.chats = box.chats.filter((x) => x.person !== person); } else if (c) c.last = last; else box.chats.push({ person, name: '', last, unread: 0 });
  write(PLACE, box);
}
async function inbox(): Promise<void> {
  const s = secretOf();
  if (!s) return;
  const r = await rpc<typeof box>('reckon_inbox', { secret: s }), old = new Map(box.chats.map((c) => [c.person, c]));
  const topic = r.topic !== box.topic, news = r.chats.filter((c) => c.unread && c.last.from !== r.me && c.last.id > (old.get(c.person)?.last.id ?? 0) && c.person !== open);
  box = r;
  const here = box.chats.find((c) => c.person === open);
  if (here && !document.hidden) here.unread = 0;
  write(PLACE, box);
  if (topic) line(true);
  tell(null, news.map((c) => c.last));
}

/* ---- Sending: one after the other, so they arrive in the order they were written ---- */
const queue = new Map<string, Promise<void>>();
function put(person: string, m: Msg): void {
  const before = queue.get(person) ?? Promise.resolve();
  queue.set(person, before.then(async () => {
    const t = of(person), s = secretOf(), mine = (): Msg | undefined => t.list.find((x) => x.client === m.client);
    if (!s || !mine()) return;
    try {
      let file = m.file;
      const blob = files.get(m.client);
      if (blob && file && !file.path) file = { ...file, path: await upload(s, person, blob, (share) => { const x = mine(); if (x) { x.done = share; tell(person); } }) };
      if (file && !file.path) throw new Error('This file is no longer here. Choose it again.');
      if (file) m.file = file;
      const w = await rpc<Wire>('reckon_say', { secret: s, person, message: { client: m.client, body: m.body, file, fx: m.fx, reply: m.reply } });
      files.delete(m.client); merge(t, [{ ...w, rev: Math.max(w.rev, 1) }]);
      // The next question starts from where the last answer ended, so nothing a friend wrote meanwhile is skipped.
    } catch (e) { const x = mine(); if (x) { x.state = 'failed'; x.done = undefined; } problem = (e as Error).message; }
    keep(person); preview(person); tell(person);
  }));
}
let problem = '';
async function hand<T>(body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try { res = await fetch(`${SERVER}/functions/v1/reckon-files`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) }); } catch { throw new Error('You’re offline. It is sent when you try again.'); }
  const r = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error({ large: 'This file is larger than 25 MB.', today: 'You’ve sent a lot today. Files can be sent again tomorrow.', space: 'The space for files is full right now. Try again in a few days.', stranger: 'You’re no longer friends.' }[r.message ?? ''] ?? 'The file couldn’t be sent.');
  return r;
}
async function upload(secret: string, person: string, blob: Blob, step: (share: number) => void): Promise<string> {
  const { path, url } = await hand<{ path: string; url: string }>({ secret, person, type: blob.type, size: blob.size });
  await new Promise<void>((ok, bad) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url); x.setRequestHeader('content-type', blob.type); x.setRequestHeader('cache-control', 'max-age=31536000');
    x.upload.onprogress = (e) => step(e.total ? e.loaded / e.total : 0);
    x.onload = () => (x.status < 300 ? ok() : bad(new Error('The file couldn’t be sent.'))); x.onerror = () => bad(new Error('The connection broke off.')); x.send(blob);
  });
  return path;
}
/** Large photos become a size that looks sharp on any phone and is quick to send. */
export async function readPicture(file: File): Promise<{ blob: Blob; w: number; h: number }> {
  const map = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('This picture can’t be read. Try a JPG or PNG.'); });
  const k = Math.min(1, 1800 / Math.max(map.width, map.height)), w = Math.max(1, Math.round(map.width * k)), hh = Math.max(1, Math.round(map.height * k));
  if (file.type === 'image/gif' && file.size < 8e6) return { blob: file, w, h: hh };
  const c = document.createElement('canvas');
  c.width = w; c.height = hh; c.getContext('2d')!.drawImage(map, 0, 0, w, hh); map.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, file.type === 'image/png' ? 'image/webp' : 'image/jpeg', 0.84));
  if (!blob) throw new Error('This picture can’t be read. Try a JPG or PNG.');
  return { blob, w, h: hh };
}

/* ---- Addresses of files. They are private and run out, so they are asked for when needed, many at once. ---- */
const urls = new Map<string, { url: string; till: number }>();
let asked: { paths: Set<string>; answer: Promise<void> } | null = null;
async function urlOf(path: string): Promise<string> {
  const have = urls.get(path);
  if (have && have.till > Date.now()) return have.url;
  if (!asked) {
    const mine = { paths: new Set<string>(), answer: Promise.resolve() };
    mine.answer = new Promise((r) => setTimeout(r, 30)).then(async () => {
      asked = null;
      const r = await hand<{ urls: Record<string, string> }>({ secret: secretOf(), see: [...mine.paths] });
      for (const [p, url] of Object.entries(r.urls)) urls.set(p, { url, till: Date.now() + 5 * 3_600_000 });
    });
    asked = mine;
  }
  asked.paths.add(path);
  await asked.answer;
  const now = urls.get(path);
  if (!now) throw new Error('This file is no longer on the server.');
  return now.url;
}

/* ---- Who is here ---- */
const around = new Map<string, { on: boolean; at: number }>();
let telling = 0;
/** Says that this phone has the app open, or no longer has, and hears the same about the friends. */
async function here(on = !document.hidden): Promise<void> {
  const secret = secretOf(), shown = store.data.settings.showActive;
  if (!secret) return;
  const mine = ++telling;
  if (!on) { void fetch(`${SERVER}/rest/v1/rpc/reckon_here`, { method: 'POST', keepalive: true, headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify({ secret, here: false, shown }) }).catch(() => undefined); return; }
  const r = await rpc<Record<string, { on: boolean; ago: number }>>('reckon_here', { secret, here: true, shown });
  if (mine !== telling) return;
  around.clear();
  for (const [id, x] of Object.entries(r)) around.set(id, { on: x.on, at: Date.now() - x.ago * 1000 });
  for (const l of [...hereListeners]) l();
}
const hereListeners = new Set<() => void>();

/* ---- The live line ---- */
let ws: WebSocket | null = null, joined = false, beat = 0, wait = 1000, again = 0;
function line(fresh = false): void {
  if (fresh) { ws?.close(); ws = null; }
  if (ws || !box.topic || !secretOf() || document.hidden) return;
  clearTimeout(again);
  const mine = ws = new WebSocket(`${SERVER.replace('https', 'wss')}/realtime/v1/websocket?apikey=${KEY}&vsn=1.0.0`), topic = `realtime:${box.topic}`;
  let ref = 1;
  const say = (t: string, event: string, payload: object): void => { if (mine.readyState === 1) mine.send(JSON.stringify({ topic: t, event, payload, ref: String(ref++), join_ref: '1' })); };
  mine.onopen = () => { say(topic, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '' }, postgres_changes: [], private: false } }); clearInterval(beat); beat = window.setInterval(() => say('phoenix', 'heartbeat', {}), 25_000); };
  mine.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as { topic: string; event: string; payload: { status?: string; event?: string; payload?: { from?: string } } };
    if (m.event === 'phx_reply' && m.topic === topic) { joined = m.payload.status === 'ok'; if (joined) { wait = 1000; catchUp(); } }
    if (m.event !== 'broadcast') return;
    const from = m.payload.payload?.from ?? '', what = m.payload.event;
    if (what === 'typing' || what === 'still') { if (what === 'typing') typing.set(from, Date.now() + 7000); else typing.delete(from); tell(from); setTimeout(() => tell(from), 7100); return; }
    if (what === 'here') { void here().catch(() => undefined); return; }
    if (what === 'message') typing.delete(from);
    if (from === open) void pull(from).catch(() => undefined); else if (what === 'message') void inbox().catch(() => undefined);
  };
  mine.onclose = () => { if (ws !== mine) return; ws = null; joined = false; clearInterval(beat); wait = Math.min(30_000, wait * 1.7); again = window.setTimeout(() => line(), wait); };
}
function catchUp(): void {
  void inbox().then(() => (open ? pull(open) : undefined)).catch(() => undefined);
}

export const chats = {
  get me(): string { return box.me; }, get live(): boolean { return joined; }, get all(): Chat[] { return box.chats; },
  get unread(): number { return box.chats.reduce((t, c) => t + (friends.circle?.friends.some((f) => f.id === c.person) ? c.unread : 0), 0); },
  chat: (person: string): Chat | undefined => box.chats.find((c) => c.person === person),
  of, pull, inbox, urlOf,
  /** What went wrong last, told once. */ problem(): string { const p = problem; problem = ''; return p; },
  /** Whether a friend has the app open, and when that was last. Unknown for someone who hides it. */
  around: (person: string): { on: boolean; at: number } | undefined => around.get(person),
  onAround(fn: () => void): () => void { hereListeners.add(fn); return () => hereListeners.delete(fn); },
  isTyping: (person: string): boolean => (typing.get(person) ?? 0) > Date.now(),
  subscribe(fn: (person: string | null, fresh: Msg[]) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); },
  open(person: string): () => void {
    open = person;
    const c = box.chats.find((x) => x.person === person);
    if (c?.unread) { c.unread = 0; write(PLACE, box); }
    const poll = window.setInterval(() => { if (!document.hidden && (!joined || Date.now() % 30_000 < 5000)) void pull(person).catch(() => undefined); }, 5000);
    if (!box.me) void inbox().then(() => tell(person)).catch(() => undefined);
    return () => { clearInterval(poll); if (open === person) open = ''; };
  },
  async older(person: string): Promise<void> {
    const t = of(person), first = t.list.find((m) => m.id)?.id, s = secretOf();
    if (!t.more || !first || !s) return;
    const r = await rpc<{ list: Wire[] }>('reckon_chat', { secret: s, person, before: first });
    t.more = r.list.length >= 50; merge(t, r.list); tell(person);
  },
  send(person: string, what: { body?: string; file?: { blob: Blob; name: string; w?: number; h?: number }; fx?: Fx; reply?: number }): Msg {
    const { file } = what, m: Msg = { id: 0, rev: 0, from: box.me || 'me', client: crypto.randomUUID(), at: Date.now(), body: what.body, fx: what.fx, reply: what.reply, state: 'sending',
      ...(file ? { file: { path: '', name: file.name, type: file.blob.type, size: file.blob.size, w: file.w, h: file.h }, local: URL.createObjectURL(file.blob), done: 0 } : {}) };
    if (file) files.set(m.client, file.blob);
    of(person).list.push(m); keep(person); preview(person); put(person, m);
    return m;
  },
  retry(person: string, client: string): void { const m = of(person).list.find((x) => x.client === client); if (m?.state !== 'failed') return; m.state = 'sending'; m.from = box.me || m.from; tell(person); put(person, m); },
  /** Takes away one that never left. */
  forget(person: string, client: string): void { const t = of(person); t.list = t.list.filter((x) => x.client !== client || !x.state); files.delete(client); keep(person); preview(person); tell(person); },
  async tap(person: string, m: Msg, sign: string): Promise<void> {
    const had = m.taps, next = { ...had };
    if (sign) next[box.me] = sign; else delete next[box.me];
    m.taps = next; tell(person);
    try { merge(of(person), [await rpc<Wire>('reckon_tap', { secret: secretOf(), message: m.id, tap: sign })]); keep(person); } catch (e) { m.taps = had; tell(person); throw e; }
  },
  async unsend(person: string, m: Msg): Promise<void> { merge(of(person), [await rpc<Wire>('reckon_unsend', { secret: secretOf(), message: m.id })]); keep(person); preview(person); tell(person); },
  typing(person: string, on: boolean): void { const s = secretOf(); if (s) void rpc('reckon_typing', { secret: s, person, typing: on }).catch(() => undefined); },
};

/** Runs while the app does. `arrived` hears about messages of friends whose chat is not open. */
export function startChats(arrived: (chat: Chat) => void): void {
  chats.subscribe((person, fresh) => { if (person === null) for (const m of fresh) { const c = chats.chat(m.from); if (c) arrived(c); } });
  let had = secretOf();
  const phone = (): void => { window.Shell?.chat?.(secretOf(), SERVER, KEY); };
  friends.subscribe(() => {
    const s = secretOf();
    // A friend who is gone takes the conversation along.
    const ids = new Set(friends.circle?.friends.map((f) => f.id));
    for (const c of box.chats) if (!ids.has(c.person)) { threads.delete(c.person); try { localStorage.removeItem(`${PLACE}.${c.person}`); } catch { /* blocked */ } }
    if (box.chats.some((c) => !ids.has(c.person))) { box.chats = box.chats.filter((c) => ids.has(c.person)); write(PLACE, box); }
    if (s === had) return;
    around.clear(); if (s) void here().catch(() => undefined);
    had = s; box = { me: '', topic: '', chats: [] }; threads.clear(); write(PLACE, box); ws?.close(); phone(); catchUp();
  });
  document.addEventListener('visibilitychange', () => { void here().catch(() => undefined); if (document.hidden) { const w = ws; ws = null; joined = false; clearInterval(beat); clearTimeout(again); w?.close(); } else { line(); catchUp(); } });
  addEventListener('online', () => { line(true); for (const [person, t] of threads) for (const m of t.list) if (m.state === 'failed') chats.retry(person, m.client); });
  setInterval(() => { if (!document.hidden && !joined && secretOf()) void inbox().catch(() => undefined); }, 25_000);
  setInterval(() => { if (!document.hidden) void here().catch(() => undefined); }, 40_000);
  store.subscribe((n, b) => { if (n.settings.showActive !== b.settings.showActive) void here().catch(() => undefined); });
  void here().catch(() => undefined);
  phone(); line(); if (had) catchUp();
}
