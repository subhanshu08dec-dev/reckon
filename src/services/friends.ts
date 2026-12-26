import { dayKey } from '../core/dates.ts';
import { byDay, focusDay, KINDS, type Kind } from '../core/focus.ts';
import { currentStreak } from '../core/progress.ts';
import { focus } from './focus.ts';
import { store } from './store.ts';

/**
 * Friends see each other's focus time. There is no account: joining gives this phone a secret, and the server only
 * keeps its hash. The key below is a publishable one, made to be seen: it can only call the functions in
 * the migration "reckon_friends" of that project, and each of them asks for the secret.
 */
export const SERVER = 'https://wsrrwnwzhtyifgayjggo.supabase.co', KEY = 'sb_publishable_dyXAA82xKy7sRIYfs5ELAw_62hUa1EQ';
const PLACE = 'reckon.friends';

export interface Person { id: string; name: string }
export interface Friend extends Person { day: string | null; study: number; practice: number; /** Minutes. */ goal: number; streak: number; live: Kind | null; live_for: number }
export interface Circle { name: string; code: string; friends: Friend[]; asks: Person[]; sent: Person[] }
interface Kept { secret: string; circle: Circle; at: number }

let kept: Kept | null = (() => { try { const v = JSON.parse(localStorage.getItem(PLACE) ?? 'null') as Kept | null; return v?.secret && v.circle ? v : null; } catch { return null; } })();
const listeners = new Set<() => void>();
function keep(next: Kept | null): void {
  kept = next;
  try { if (next) localStorage.setItem(PLACE, JSON.stringify(next)); else localStorage.removeItem(PLACE); } catch { /* storage is blocked */ }
  for (const l of [...listeners]) l();
}

const SAY: Record<string, string> = {
  code: 'No one has this code. Check it and try again.', self: 'That’s your own code. Ask your friend for theirs.', full: 'Your friends list is full.',
  stranger: 'You’re no longer friends.', fast: 'That was a lot at once. Wait a minute.', missing: 'This message is no longer there.',
  name: 'Enter your name first.', busy: 'Too many people are joining right now. Try again later.',
};
export const secretOf = (): string => kept?.secret ?? '';
export const rpc = <T>(what: string, body: Record<string, unknown>): Promise<T> => call<T>(what, body);
async function call<T>(what: string, body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try { res = await fetch(`${SERVER}/rest/v1/rpc/${what}`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) }); }
  catch { throw new Error('You’re offline, or the friends server can’t be reached.'); }
  if (res.ok) return (res.status === 204 ? null : await res.json()) as T;
  const { message = '' } = (await res.json().catch(() => ({}))) as { message?: string };
  // The server no longer knows this phone, so it starts afresh.
  if (message === 'gone') { keep(null); throw new Error('Your friends profile was removed. Join again to continue.'); }
  throw new Error(SAY[message] ?? 'The friends server has a problem. Try again later.');
}
const take = (secret: string) => (circle: Circle): void => keep({ secret, circle, at: Date.now() });

/** Today as friends see it. The running part is sent as its length, so a wrong phone clock does no harm. */
function mine(): Record<string, unknown> {
  const now = Date.now(), today = dayKey(new Date()), days = focus.days(now), d = days[today] ?? focusDay(store.data.focus, today), l = focus.live;
  const running = l?.since ? Math.min(now - l.since, byDay({ ...l, parts: [] }, now)[today] ?? 0) : 0;
  const part = (k: Kind): number => Math.round((d[k] - (l?.since && l.kind === k ? running : 0)) / 1000);
  return { name: kept?.circle.name, day: today, study: part('study'), practice: part('practice'), goal: KINDS.reduce((t, k) => t + d.goals[k], 0), streak: currentStreak(days, today), live: l?.since ? l.kind : null, live_for: Math.round(running / 1000) };
}

export const friends = {
  get circle(): Circle | null { return kept?.circle ?? null; },
  /** When the list came in, to keep running timers going between two visits to the server. */ get at(): number { return kept?.at ?? 0; },
  subscribe(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); },
  async join(name: string): Promise<void> {
    const { secret, ...circle } = await call<Circle & { secret: string }>('reckon_join', { name });
    take(secret)(circle);
    void friends.sync().catch(() => undefined);
  },
  async sync(): Promise<void> { if (kept) { const s = kept.secret, c = await call<Circle>('reckon_sync', { secret: s, state: mine() }); if (kept?.secret === s) take(s)(c); } },
  async rename(name: string): Promise<void> { if (kept) { const s = kept.secret; take(s)(await call<Circle>('reckon_sync', { secret: s, state: { ...mine(), name } })); } },
  async add(code: string): Promise<void> { if (kept) { const s = kept.secret; take(s)(await call<Circle>('reckon_add', { secret: s, code })); } },
  async accept(person: string): Promise<void> { if (kept) { const s = kept.secret; take(s)(await call<Circle>('reckon_accept', { secret: s, person })); } },
  async drop(person: string): Promise<void> { if (kept) { const s = kept.secret; take(s)(await call<Circle>('reckon_drop', { secret: s, person })); } },
  async leave(): Promise<void> { if (kept) { await call('reckon_leave', { secret: kept.secret }); keep(null); } },
};
/** Friends hear about every start, pause and end. */
export function startFriends(): void {
  let timer = 0;
  const soon = (): void => { if (!kept) return; clearTimeout(timer); timer = window.setTimeout(() => void friends.sync().catch(() => undefined), 400); };
  focus.subscribe(soon);
  addEventListener('online', soon);
  soon();
}
