import { dayKey } from '../core/dates.ts';
import { focusDay, hm, KINDS, type Kind } from '../core/focus.ts';
import { currentStreak } from '../core/progress.ts';
import { feedback } from '../services/feedback.ts';
import { focus } from '../services/focus.ts';
import { chats, type Chat } from '../services/chat.ts';
import { push } from '../router.ts';
import { says } from './chat.ts';
import { friends, type Friend, type Person } from '../services/friends.ts';
import { store } from '../services/store.ts';
import { Bead } from '../ui/bead.ts';
import { h, percent } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { pressable } from '../ui/press.ts';
import { openSheet, toast } from '../ui/sheet.ts';
import { marks, type View } from './focus.ts';

const RIMS = ['#ff5ce1', '#ffb01f', '#4fd8ff', '#c6ff3d', '#a88bff', '#ff7a6b'];
const APP = 'https://github.com/subhanshu08dec-dev/reckon/releases/latest';
const pretty = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;
/** Everyone is the same character with their own colour. He burns while they focus, and naps while they don’t. */
export const face = (p: Person, live: Kind | null = null, awake = true): HTMLElement => h('span', { class: `face${live ? ' is-live' : ''}`, 'data-kind': live ?? 'none', style: { '--c': RIMS[[...p.id].reduce((t, c) => t + c.charCodeAt(0), 0) % RIMS.length] }, 'aria-hidden': 'true' }, live && h('i', { class: 'mini-fire' }), new Bead(live ? 'happy' : awake ? 'calm' : 'asleep').el);

/** Runs one thing at a time and says what went wrong in plain words. */
async function act(button: HTMLButtonElement | null, work: () => Promise<void>, done?: string): Promise<boolean> {
  if (button?.disabled) return false;
  if (button) { button.disabled = true; button.classList.add('busy'); }
  try { await work(); if (done) toast(done); return true; } catch (e) { toast((e as Error).message); return false; } finally { if (button) { button.disabled = false; button.classList.remove('busy'); } }
}

/** One line of the list. The time of a friend who is focusing right now keeps running between two visits to the server. */
interface Line { who: Person; me: boolean; live: Kind | null; since: number; study: number; practice: number; goal: number; streak: number; friend?: Friend }

export function friendsView(): View {
  const el = h('div'), paint: (() => void)[] = [];
  let error = '', seen = Date.now(), was: string | null = null;
  const sync = (): void => { if (!friends.circle || document.hidden) return; seen = Date.now(); void chats.inbox().catch(() => undefined); friends.sync().then(() => { if (error) { error = ''; draw(); } }, (e: Error) => { if (error !== e.message) { error = e.message; draw(); } }); };
  const off = [friends.subscribe(draw), focus.subscribe(draw), chats.subscribe((person) => { if (person === null) draw(); }), chats.onAround(draw)];
  draw(); sync();
  return { el: [el], tick: () => { paint.forEach((p) => p()); if (Date.now() - seen > 20_000) sync(); }, stop: () => off.forEach((f) => f()) };

  function draw(): void {
    const circle = friends.circle, mode = circle ? 'in' : 'out';
    // A half typed name or code stays when only the list around it changes.
    const typed = was === mode ? el.querySelector<HTMLInputElement>('input') : null, value = typed?.value ?? '', active = typed && document.activeElement === typed;
    was = mode; paint.length = 0;
    el.replaceChildren(...(circle ? inside(circle) : [welcome()]));
    const field = el.querySelector<HTMLInputElement>('input');
    if (field && value) field.value = value;
    if (field && active) field.focus({ preventScroll: true });
  }
  function welcome(): HTMLElement {
    const name = h('input', { type: 'text', maxlength: 24, placeholder: 'Your name', 'aria-label': 'Your name', autocomplete: 'off', autocapitalize: 'words' });
    const go = pressable(h('button', { class: 'ignite', type: 'submit' }, 'Get my friend code'), { grow: 1.02 }) as HTMLButtonElement;
    return h('form', { class: 'friends-start', on: { submit: (e) => { e.preventDefault(); if (!name.value.trim()) { toast('Enter your name first.'); name.focus(); return; } name.blur(); void act(go, () => friends.join(name.value.trim())); } } },
      h('div', { class: 'pair-beads', 'aria-hidden': 'true' }, face({ id: 'e', name: '' }, 'study'), face({ id: 'f', name: '' }, 'practice')), h('h2', null, 'Focus with friends'),
      h('p', null, 'See when a friend is focusing and how far they are today. They see the same about you. You can also send each other messages, photos and PDFs.'), h('div', { class: 'field' }, name), go,
      h('p', { class: 'control-note' }, 'Shared with friends you accept: your name, today’s focus time and goal, your focus streak, whether your timer is running, and when you last had the app open (you can turn that off in Settings). Messages, photos and PDFs you send are kept on the server until you delete them or stop being friends. Files go after 60 days. You can leave at any time.'));
  }
  function inside(c: NonNullable<typeof friends.circle>): (HTMLElement | string)[] {
    const code = h('input', { type: 'text', maxlength: 12, placeholder: 'Friend’s code', 'aria-label': 'Friend’s code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    const go = pressable(h('button', { class: 'add-go', type: 'submit' }, 'Add'), { grow: 1.05 }) as HTMLButtonElement;
    const now = Date.now(), today = dayKey(new Date()), days = focus.days(now), d = days[today] ?? focusDay(store.data.focus, today), l = focus.live;
    const lines: Line[] = [{ who: { id: c.code, name: c.name }, me: true, live: l?.since ? l.kind : null, since: now, study: d.study, practice: d.practice, goal: KINDS.reduce((t, k) => t + d.goals[k], 0), streak: currentStreak(days, today) },
      ...c.friends.map((f): Line => { const fresh = f.day === today, live = fresh || f.live_for < 43_200 ? f.live : null; return { who: f, me: false, live, since: friends.at - f.live_for * 1000, study: fresh ? f.study * 1000 : 0, practice: fresh ? f.practice * 1000 : 0, goal: f.goal, streak: f.streak, friend: f }; })];
    const sum = (x: Line): number => x.study + x.practice + (x.live ? Date.now() - x.since : 0);
    lines.sort((a, b) => sum(b) - sum(a));
    return [
      h('section', { class: 'code-card' }, h('div', null, h('span', null, 'Your friend code'), h('b', null, pretty(c.code))),
        h('div', { class: 'code-acts' }, pressable(h('button', { class: 'bare', 'aria-label': 'Copy code', on: { click: () => void copy(pretty(c.code)) } }, icon('copy')), { grow: 1.12 }), pressable(h('button', { class: 'bare', 'aria-label': 'Send code', on: { click: () => void send(c.code) } }, icon('send')), { grow: 1.12 }))),
      h('form', { class: 'add-friend', on: { submit: (e) => { e.preventDefault(); if (code.value.replace(/[^a-z0-9]/gi, '').length !== 8) { toast('A friend code has 8 letters and numbers.'); return; } code.blur(); const before = c.friends.length; void act(go, () => friends.add(code.value)).then((ok) => { if (!ok) return; el.querySelector<HTMLInputElement>('input')!.value = ''; toast((friends.circle?.friends.length ?? 0) > before ? 'You’re friends now' : 'Request sent. Your friend has to accept it.'); }); } } }, code, go),
      error && h('p', { class: 'fine' }, error),
      c.asks.length > 0 && h('section', null, h('h2', { class: 'focus-h' }, 'Friend requests'), h('div', { class: 'log' }, c.asks.map((p) => h('div', { class: 'row' }, face(p), h('span', { class: 'row-text' }, h('b', null, p.name)), choice('Accept', p, () => friends.accept(p.id), `${p.name} is your friend now`), pressable(h('button', { class: 'row-act', 'aria-label': `Decline ${p.name}`, on: { click: (e) => void act(e.currentTarget as HTMLButtonElement, () => friends.drop(p.id)) } }, icon('close'))))))),
      h('h2', { class: 'focus-h' }, 'Today'), h('div', { class: 'log' }, lines.map((x) => friendRow(x, sum))),
      !c.friends.length && h('p', { class: 'fine' }, 'Send your code to a friend, or enter theirs, to see each other here.'),
      c.sent.length > 0 && h('section', null, h('h2', { class: 'focus-h' }, 'Waiting for an answer'), h('div', { class: 'log' }, c.sent.map((p) => h('div', { class: 'row' }, face(p), h('span', { class: 'row-text' }, h('b', null, p.name)), pressable(h('button', { class: 'row-act', 'aria-label': `Take back the request to ${p.name}`, on: { click: (e) => void act(e.currentTarget as HTMLButtonElement, () => friends.drop(p.id)) } }, icon('close'))))))),
      h('button', { class: 'text-btn', on: { click: askLeave } }, 'Leave friends'),
    ].filter(Boolean) as HTMLElement[];
  }
  function choice(label: string, p: Person, work: () => Promise<void>, done: string): HTMLElement { return pressable(h('button', { class: 'add-go slim', 'aria-label': `${label} ${p.name}`, on: { click: (e) => void act(e.currentTarget as HTMLButtonElement, work, done) } }, label), { grow: 1.05 }); }
  function friendRow(x: Line, sum: (x: Line) => number): HTMLElement {
    const line = h('small', { class: `num${x.live ? ' is-live' : ''}${!x.me && chats.around(x.who.id)?.on ? ' is-here' : ''}` }), total = h('b', { class: 'num' }), bar = marks(0);
    const draw = (): void => {
      const t = sum(x), text = x.live ? `${x.live === 'study' ? 'Studying' : 'Practising'} now` : !x.me && chats.around(x.who.id)?.on ? 'Active now' : x.streak ? `${x.streak}-day streak` : t ? 'Taking a break' : 'Not started yet';
      if (line.textContent !== text) line.textContent = text;
      const time = x.live ? running(t) : hm(t);
      if (total.textContent !== time) total.textContent = time;
      bar.style.setProperty('--p', percent(Math.min(1, t / (x.goal * 60_000 || 1))));
    };
    draw(); paint.push(draw);
    const f = face(x.who, x.live, sum(x) > 0);
    if (!x.me && chats.around(x.who.id)?.on) f.append(h('i', { class: 'on-dot', role: 'img', 'aria-label': 'Active now' }));
    const inner = [f, h('span', { class: 'row-text' }, h('b', null, x.me ? `${x.who.name} (you)` : x.who.name), line, bar), h('span', { class: 'friend-time' }, total, h('small', { class: 'num' }, `of ${hm(x.goal * 60_000)}`))];
    if (x.me) return h('div', { class: 'row friend' }, inner);
    // The whole line opens the chat, and the button says so.
    const c: Chat | undefined = chats.chat(x.who.id), open = (): void => { feedback.tap(); push({ name: 'chat', id: x.who.id }); };
    return h('div', { class: `friend-card${c?.unread ? ' has-new' : ''}` }, h('button', { class: 'row friend', on: { click: open } }, inner),
      h('button', { class: 'friend-chat', 'aria-label': `Message ${x.who.name}${c?.unread ? `, ${c.unread} new` : ''}`, on: { click: open } }, icon('bubble'), h('span', null, c ? says(c.last, x.who.name) : `Message ${x.who.name}`), c?.unread ? h('b', { class: 'num' }, c.unread > 99 ? '99+' : c.unread) : icon('next')));
  }
}
const running = (ms: number): string => { const s = Math.floor(ms / 1000), two = (n: number): string => String(n).padStart(2, '0'); return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };

async function copy(text: string): Promise<void> {
  try { if (window.Shell?.copy) window.Shell.copy(text); else await navigator.clipboard.writeText(text); toast('Code copied'); } catch { toast('The code couldn’t be copied.'); }
}
async function send(code: string): Promise<void> {
  const text = `Focus with me on Reckon. My friend code is ${pretty(code)}\nGet the app: ${APP}`;
  if (window.Shell?.send) { window.Shell.send(text); return; }
  if (navigator.share) await navigator.share({ text }).catch(() => undefined); else await copy(text);
}
export function askRemove(p: Person, gone?: () => void): void {
  openSheet(p.name, (close) => [h('p', { class: 'sheet-text' }, 'If you remove this friend, you no longer see each other’s focus time, and your chat is deleted for both of you.'),
    pressable(h('button', { class: 'cta red', on: { click: (e) => void act(e.currentTarget as HTMLButtonElement, () => friends.drop(p.id), `${p.name} removed`).then((ok) => { if (ok) { close(); gone?.(); } }) } }, 'Remove friend')), pressable(h('button', { class: 'cta quiet', on: { click: close } }, 'Close'))]);
}
function askLeave(): void {
  openSheet('Leave friends?', (close) => [h('p', { class: 'sheet-text' }, 'Your name, code, shared times and all your chats are deleted from the server, and you disappear from your friends’ lists. Your own focus history stays on this phone.'),
    pressable(h('button', { class: 'cta red', on: { click: (e) => void act(e.currentTarget as HTMLButtonElement, () => friends.leave(), 'You left').then((ok) => { if (ok) close(); }) } }, 'Leave and delete')), pressable(h('button', { class: 'cta quiet', on: { click: close } }, 'Stay'))]);
}
