import { back, blockBack, type Screen } from '../router.ts';
import { chats, readPicture, type Fx, type Msg } from '../services/chat.ts';
import { feedback } from '../services/feedback.ts';
import { friends } from '../services/friends.ts';
import { onPdf } from '../services/pdf.ts';
import { push } from '../router.ts';
import { h } from '../ui/dom.ts';
import { EMOJI, isBig } from '../ui/emoji.ts';
import { icon } from '../ui/icons.ts';
import { animate, burst, clamp, EASE, frames, reducedMotion, Spring } from '../ui/motion.ts';
import { covers, openSheet, toast } from '../ui/sheet.ts';
import { askRemove, face } from './friends.ts';

/**
 * A chat, with the behaviour people know from the message app of an iPhone: bubbles that belong together sit together and only
 * the last one has a tail, a message flies up out of the field it was written in, three dots breathe while a friend writes,
 * holding a bubble lifts it out of the page to react, and pulling the page to the left shows the times.
 */
const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' }), weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'long' }), date = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const midnight = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** How long ago, the way one would say it: just now, 3 min ago, at 2:10 pm, yesterday at 9:00 pm, on 12 Dec. */
export function since(at: number, now = Date.now()): string {
  const min = Math.floor((now - at) / 60_000), d = new Date(at), days = Math.round((midnight(new Date(now)) - midnight(d)) / 86_400_000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : days <= 0 ? `today at ${clock.format(d)}` : days === 1 ? `yesterday at ${clock.format(d)}` : `on ${shortDate.format(d)}`;
}
const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const size = (n: number): string => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`);
const isPicture = (m: Msg): boolean => !!m.file?.type.startsWith('image/');
/** A message in a few words, for lists and notes. */
export const says = (m: Msg, name: string): string => `${m.state || m.from === chats.me ? 'You: ' : ''}${m.body ?? (isPicture(m) ? 'Photo' : m.file ? m.file.name : name)}`.replace(/\s+/g, ' ').slice(0, 90);
const SIGNS = ['❤️', '👍', '👎', '😂', '‼️', '❓'];
const FX: [Fx, string, string][] = [['slam', 'Slam', 'Lands with a thud'], ['loud', 'Loud', 'Shouts it out'], ['gentle', 'Gentle', 'Arrives softly'], ['ink', 'Invisible ink', 'Hidden until it’s touched']];
/** What was typed and not sent yet, by friend. */
const drafts = new Map<string, string>();
let asked = false;

export function chatScreen(id: string): Screen {
  const who = (): { id: string; name: string; live: 'study' | 'practice' | null } => friends.circle?.friends.find((f) => f.id === id) ?? { id, name: chats.chat(id)?.name || 'Friend', live: null };
  const list = h('div', { class: 'chat-list', role: 'log', 'aria-live': 'polite' }), scroll = h('div', { class: 'chat-scroll' }, list), typingRow = h('div', { class: 'msg them last typing-row', 'data-key': 'typing' }, h('div', { class: 'bub typing', 'aria-label': 'Writing' }, h('i'), h('i'), h('i')));
  const top = h('button', { class: 'chat-who', on: { click: about } }), rows = new Map<string, { el: HTMLElement; sign: string }>();
  const field = h('textarea', { rows: 1, placeholder: 'Message', 'aria-label': 'Message', enterkeyhint: 'enter', autocapitalize: 'sentences' }), tray = h('div', { class: 'chat-tray', hidden: true }), quote = h('div', { class: 'chat-quote', hidden: true });
  const send = h('button', { class: 'chat-send', 'aria-label': 'Send', on: { click: () => go() } }, icon('up')), smile = h('button', { class: 'chat-smile', 'aria-label': 'Emoji', on: { click: () => panel() } }, icon('smile'));
  const plus = h('button', { class: 'chat-plus', 'aria-label': 'Add a photo or PDF', 'aria-expanded': 'false', on: { click: () => more() } }, icon('plus')), pill = h('div', { class: 'chat-pill' }, quote, tray, h('div', { class: 'chat-line' }, field, smile, send)), emoji = h('div', { class: 'chat-emoji', hidden: true });
  const bar = h('div', { class: 'chat-bar' }, plus, pill), down = h('button', { class: 'chat-down', 'aria-label': 'To the newest message', hidden: true, on: { click: () => bottom(true) } }, icon('back'));
  const el = h('main', { class: 'chat' }, scroll, h('header', { class: 'chat-top' }, top), down, h('footer', { class: 'chat-foot' }, bar, emoji));
  let files: { blob: Blob; name: string; w?: number; h?: number; url: string }[] = [], reply: Msg | null = null, near = true, first = true, wasTyping = false, typedAt = 0, ticking = 0, lastTop = 0, olderNow = false, shut: () => void = () => undefined;
  const played = new Set<string>();

  const off = [chats.subscribe((person, fresh) => { if (person !== null && person !== id) return; const p = chats.problem(); if (p) toast(p); draw(fresh.length > 0); }), friends.subscribe(() => header()), chats.onAround(() => header()),
    onPdf((what, a) => { if (what === 'imported') push({ name: 'pdf', id: a }); else if (what === 'busy') toast(`${a}…`, undefined, 2000); else if (what === 'error') toast(a); })];
  const sized = new ResizeObserver(() => { if (near) scroll.scrollTop = scroll.scrollHeight; });
  sized.observe(scroll); sized.observe(bar); pullForTimes(scroll, list);

  /* ---- The top: who it is ---- */
  function header(): void {
    const w = who(), a = chats.around(id), text = chats.isTyping(id) ? 'typing…' : a?.on ? 'Active now' : a ? `Last seen ${since(a.at)}` : '', key = `${w.name}${w.live}${a?.on}`, note = top.querySelector('small');
    if (note && note.textContent !== text) { note.textContent = text; note.classList.toggle('on', !!a?.on); }
    if (top.dataset.key === key) return; top.dataset.key = key; const f = face(w, w.live); if (a?.on) f.append(h('i', { class: 'on-dot' })); top.replaceChildren(f, h('span', null, w.name, icon('next')), h('small', { class: a?.on ? 'on' : '' }, text)); top.setAttribute('aria-label', `${w.name}, details`); }
  function about(): void {
    const w = who();
    feedback.tap();
    openSheet(w.name, (close) => [h('p', { class: 'sheet-text' }, w.live ? `${w.live === 'study' ? 'Studying' : 'Practising'} right now.` : 'Not focusing right now.'), h('p', { class: 'control-note' }, 'Only you two can open this chat in the app. Messages stay on the server until they are deleted. Photos and PDFs are removed after 60 days.'),
      h('button', { class: 'cta red', on: { click: () => { close(); setTimeout(() => askRemove(w, back), 260); } } }, 'Remove friend')]);
  }

  /* ---- The list ---- */
  function bottom(smooth = false): void {
    near = true; down.hidden = true;
    if (!smooth || reducedMotion()) { scroll.scrollTop = scroll.scrollHeight; return; }
    const s = new Spring(scroll.scrollTop, 200, 28);
    s.target = scroll.scrollHeight - scroll.clientHeight;
    const stop = frames((dt) => { if (!near || !el.isConnected) return false; s.target = scroll.scrollHeight - scroll.clientHeight; s.step(dt); scroll.scrollTop = s.value; return Math.abs(s.value - s.target) > 0.6; });
    void stop;
  }
  scroll.addEventListener('scroll', () => {
    const left = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop;
    // Only a finger moving up lets go of the end; a photo that makes the list longer does not.
    if (left < 60) near = true; else if (scroll.scrollTop < lastTop - 1) near = false;
    lastTop = scroll.scrollTop; down.hidden = near || left < 420;
    if (scroll.scrollTop < 300 && !olderNow && chats.of(id).more && chats.of(id).list.length) { olderNow = true; const was = scroll.scrollHeight; void chats.older(id).catch(() => undefined).then(() => { scroll.scrollTop += scroll.scrollHeight - was; olderNow = false; }); }
  }, { passive: true });
  const own = (m: Msg): boolean => !!m.state || m.from === chats.me;
  const stamp = (t: number): HTMLElement => {
    const d = new Date(t), now = new Date(), days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
    return h('div', { class: 'msg-stamp' }, h('b', null, days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? weekday.format(d) : date.format(d)), ` ${clock.format(d)}`);
  };
  /** Only what changed is built anew. Everything else stays the same element, so nothing flickers and nothing stops half way. */
  function draw(came = false, sent?: Msg): void {
    const t = chats.of(id), all = t.list, height = list.scrollHeight, stay = near, want: HTMLElement[] = [], keys = new Set<string>(), byId = new Map(all.map((m) => [m.id, m]));
    const lastOwn = all.findLast((m) => own(m)), added: { m: Msg; el: HTMLElement }[] = [];
    all.forEach((m, i) => {
      const p = all[i - 1], n = all[i + 1], gap = !p || m.at - p.at > 30 * 60_000, ends = !n || own(n) !== own(m) || n.at - m.at > 90_000;
      if (gap) { const k = `t${m.client}`; keys.add(k); let r = rows.get(k); if (!r) rows.set(k, r = { el: stamp(m.at), sign: '' }); want.push(r.el); }
      const say = m === lastOwn && !m.state && t.their ? (t.their.seen >= m.id ? `Seen ${t.their.at ? since(t.their.at) : ''}`.trim() : t.their.got >= m.id ? 'Delivered' : 'Sent') : m === lastOwn && !m.state ? 'Sent' : '';
      const sign = JSON.stringify([m.id, m.body, m.file?.path, m.taps, m.state, m.local, ends, m.reply && byId.has(m.reply)]), had = rows.get(m.client);
      let row = had?.el;
      if (!row || had!.sign !== sign) {
        const made = message(m, ends, m.reply ? byId.get(m.reply) : undefined);
        if (row) row.replaceWith(made); else if (!first) added.push({ m, el: made });
        // A new reaction pops in on its bubble.
        if (row && m.taps && JSON.stringify(m.taps) !== row.dataset.taps) for (const b of made.querySelectorAll('.taps span')) animate(b, [{ transform: 'scale(0)' }, { transform: 'none' }], { ease: EASE.bounce, fill: 'none' });
        row = made; rows.set(m.client, { el: made, sign });
      }
      row.style.setProperty('--done', String(m.done ?? 1)); row.classList.toggle('grouped', !gap && !!p && own(p) === own(m) && m.at - p.at <= 90_000);
      const s = row.querySelector('.msg-state'), text = m.state === 'failed' ? 'Not sent. Tap to try again.' : say;
      if (s && s.textContent !== text) { const from = s.textContent; s.textContent = text; if (text && !m.state && !first && !(from?.startsWith('Seen') && text.startsWith('Seen'))) animate(s, [{ opacity: 0, transform: from ? 'none' : 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, fill: 'none' }); }
      keys.add(m.client); want.push(row);
    });
    const typing = chats.isTyping(id);
    header();
    if (typing) want.push(typingRow);
    for (const [k, r] of rows) if (!keys.has(k)) { rows.delete(k); if (r.el.isConnected && !first && !k.startsWith('t')) leave(r.el); else r.el.remove(); }
    const goners = [...list.children].filter((c) => c.classList.contains('going')).length;
    let at = list.firstElementChild;
    for (const w of want) { while (at?.classList.contains('going')) at = at.nextElementSibling; if (at === w) at = at.nextElementSibling; else list.insertBefore(w, at); }
    if (!typing && typingRow.isConnected) typingRow.remove();
    if (!all.length && !list.querySelector('.chat-hello')) list.append(h('div', { class: 'chat-hello' }, face(who()), h('p', null, `Say hello to ${who().name}.`))); else if (all.length) list.querySelector('.chat-hello')?.remove();
    const grown = list.scrollHeight - height;
    if (stay || sent) scroll.scrollTop = scroll.scrollHeight;
    if (first) { first = false; return; }
    if (reducedMotion()) { wasTyping = typing; return; }
    if ((stay || sent) && grown > 0 && !goners && (added.length || typing !== wasTyping)) animate(list, [{ transform: `translateY(${Math.min(grown, scroll.clientHeight)}px)` }, { transform: 'none' }], { ease: EASE.snap, fill: 'none' });
    for (const a of added) {
      const b = a.el.querySelector<HTMLElement>('.bub')!, mine = own(a.m);
      if (mine) { if (a.m === sent) fly(b, a.m, grown); }
      else if (came) { feedback.got(); animate(b, wasTyping ? [{ transform: 'scale(.86)', opacity: 0.4 }, { transform: 'none', opacity: 1 }] : [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop, fill: 'none' }); }
      if (a.m.fx && (a.m === sent || (came && !mine)) && !played.has(a.m.client)) { played.add(a.m.client); effect(a.m.fx, b, mine ? 260 : 120); }
    }
    if (typing && !wasTyping) animate(typingRow.firstElementChild!, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop, fill: 'none' });
    if (came && !stay) { down.hidden = false; animate(down, [{ transform: 'rotate(-90deg) scale(1.3)' }, { transform: 'rotate(-90deg)' }], { ease: EASE.pop, fill: 'none' }); }
    wasTyping = typing;
  }
  function leave(row: HTMLElement): void {
    row.classList.add('going');
    const tall = row.offsetHeight;
    animate(row, [{ height: `${tall}px`, opacity: 1, transform: 'none' }, { height: `${tall}px`, opacity: 0, transform: 'scale(.6)', offset: 0.45 }, { height: '0px', opacity: 0, transform: 'scale(.6)' }], { duration: 340, easing: 'ease-out' }).finished.catch(() => undefined).then(() => row.remove());
  }
  function message(m: Msg, ends: boolean, to?: Msg): HTMLElement {
    const mine = own(m), big = !!m.body && !m.file && isBig(m.body), pic = isPicture(m), bub = h('div', { class: `bub${big ? ' big' : ''}${pic ? ' pic' : ''}${m.file && !pic ? ' doc' : ''}${m.fx === 'ink' ? ' ink' : ''}` });
    if (pic) {
      const f = m.file!, k = Math.min(1, 236 / (f.w || 236), 300 / (f.h || 300)), img = h('img', { alt: 'Photo', draggable: 'false', style: { width: `${Math.max(90, Math.round((f.w || 236) * k))}px`, 'aspect-ratio': `${f.w || 1} / ${f.h || 1}` } });
      if (m.local) img.src = m.local; else { img.style.opacity = '0'; void chats.urlOf(f.path).then((u) => { img.onload = () => { img.style.transition = 'opacity .25s'; img.style.opacity = ''; }; img.onerror = () => { bub.classList.add('lost'); }; img.src = u; }).catch(() => bub.classList.add('lost')); }
      bub.append(img, h('i', { class: 'load-ring' }));
      bub.addEventListener('click', () => { if (!bub.classList.contains('lost') && !m.state) look(img, m); });
    } else if (m.file) {
      bub.append(h('span', { class: 'doc-icon' }, icon('sheet'), h('i', { class: 'load-ring' })), h('span', { class: 'doc-text' }, h('b', null, m.file.name), h('small', null, `PDF, ${size(m.file.size)}`)));
      bub.addEventListener('click', () => { if (!m.state) document_(m); });
    } else bub.append(...linked(m.body ?? ''));
    if (m.fx === 'ink') { bub.append(h('i', { class: 'dust' })); bub.addEventListener('click', () => { bub.classList.add('seen'); feedback.tick(); setTimeout(() => bub.classList.remove('seen'), 6000); }); }
    const taps = Object.entries(m.taps ?? {}), row = h('div', { class: `msg ${mine ? 'me' : 'them'}${ends ? ' last' : ''}${m.state ? ` is-${m.state}` : ''}${taps.length ? ' tapped' : ''}`, 'data-taps': JSON.stringify(m.taps) },
      to && h('button', { class: 'msg-to', on: { click: () => { const r = rows.get(to.client)?.el; r?.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (r) animate(r, [{ transform: 'none' }, { transform: 'scale(1.05)' }, { transform: 'none' }], { duration: 420, delay: 260, fill: 'none' }); } } }, says(to, who().name)),
      h('div', { class: 'msg-in' }, bub, taps.length > 0 && h('div', { class: 'taps' }, taps.map(([p, s]) => h('span', { class: p === chats.me ? 'mine' : '' }, s)))),
      mine && h('small', { class: 'msg-state' }), h('time', { class: 'msg-time num' }, clock.format(new Date(m.at))));
    if (m.state === 'failed') row.addEventListener('click', () => again(m));
    holdable(bub, () => { if (!m.state) lift(m, bub); });
    return row;
  }
  function linked(text: string): (string | HTMLElement)[] {
    return text.split(/(https?:\/\/[^\s]+)/g).filter(Boolean).map((p) => (/^https?:\/\//.test(p) ? h('a', { href: p, target: '_blank', rel: 'noopener noreferrer' }, p) : p));
  }
  function again(m: Msg): void {
    openSheet('Not sent', (close) => [h('button', { class: 'cta', on: { click: () => { close(); chats.retry(id, m.client); } } }, 'Try again'), h('button', { class: 'cta red', on: { click: () => { close(); chats.forget(id, m.client); } } }, 'Delete')]);
  }

  /* ---- Sending ---- */
  /** The bubble starts as the field it was written in and becomes itself on the way up. */
  function fly(b: HTMLElement, m: Msg, grown: number): void {
    const to = b.getBoundingClientRect(), from = pill.getBoundingClientRect(), dy = from.bottom - 8 - to.bottom - Math.max(0, grown);
    if (m.file || b.classList.contains('big')) { animate(b, [{ transform: `translateY(${dy + 30}px) scale(.5)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop, fill: 'none' }); return; }
    const wide = Math.max(1, (from.width - 6) / to.width), bg = h('i', { class: 'bub-bg' });
    b.classList.add('flying'); b.prepend(bg);
    animate(bg, [{ transform: `scaleX(${wide})` }, { transform: 'none' }], { ease: EASE.pop, fill: 'none' });
    animate(b, [{ transform: `translate(${from.right - to.right}px, ${dy}px)` }, { transform: 'none' }], { ease: EASE.pop, fill: 'none' }).finished.catch(() => undefined).then(() => { b.classList.remove('flying'); bg.remove(); });
  }
  function effect(fx: Fx, b: HTMLElement, delay: number): void {
    if (fx === 'slam') {
      animate(b, [{ transform: 'scale(2.6) rotate(-7deg)', opacity: 0 }, { transform: 'scale(2.4) rotate(-5deg)', opacity: 1, offset: 0.35 }, { transform: 'scale(.94)', opacity: 1, offset: 0.62 }, { transform: 'none', opacity: 1 }], { duration: 620, delay, easing: 'cubic-bezier(.5, 0, .8, .4)' , fill: 'backwards' });
      setTimeout(() => { feedback.finish(); animate(scroll, [{ transform: 'none' }, { transform: 'translateY(9px)' }, { transform: 'translateY(-6px)' }, { transform: 'translateY(3px)' }, { transform: 'none' }], { duration: 380, fill: 'none' }); const r = b.getBoundingClientRect(), s = el.getBoundingClientRect(); burst(el, { x: r.left - s.left + r.width / 2, y: r.bottom - s.top, count: 16, colors: ['#8e8e93', '#c7c7cc', '#636366'], spread: 120, size: 7 }); }, delay + 385);
    } else if (fx === 'loud') animate(b, [{ transform: 'none' }, { transform: 'scale(1.7)', offset: 0.3 }, ...[-3, 3, -3, 3].map((r, i) => ({ transform: `scale(1.75) rotate(${r}deg)`, offset: 0.36 + i * 0.09 })), { transform: 'scale(1.7)', offset: 0.74 }, { transform: 'none' }], { duration: 1150, delay, easing: 'ease-in-out', fill: 'none' });
    else if (fx === 'gentle') animate(b, [{ transform: 'scale(.45)', opacity: 0 }, { transform: 'scale(.5)', opacity: 1, offset: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 1900, delay, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'backwards' });
  }
  function go(fx?: Fx): void {
    const body = field.value.trim();
    if (!body && !files.length) return;
    feedback.sent();
    const out: Parameters<typeof chats.send>[1][] = files.map((f) => ({ file: { blob: f.blob, name: f.name, w: f.w, h: f.h } }));
    if (body) out.push({ body, fx });
    if (reply) { out[0].reply = reply.id; }
    for (const f of files) URL.revokeObjectURL(f.url);
    files = []; reply = null; tray.hidden = quote.hidden = true; field.value = ''; drafts.delete(id); typedAt = 0;
    for (const o of out) { const m = chats.send(id, o); near = true; draw(false, m); }
    fit();
    // Asked once, after something was sent: only then it is clear what for.
    if (!asked && window.Shell) { asked = true; try { if (!localStorage.getItem('reckon.chatasked') && !(JSON.parse(window.Shell.health()) as { notify: boolean }).notify) { localStorage.setItem('reckon.chatasked', '1'); setTimeout(() => toast(`Get a note when ${who().name} replies?`, { label: 'Turn on', run: () => window.Shell?.fix('notify') }, 9000), 1500); } } catch { /* storage is blocked */ } }
  }
  function fit(): void {
    field.style.height = '0'; field.style.height = `${Math.min(132, Math.max(24, field.scrollHeight))}px`;
    const full = !!field.value.trim() || files.length > 0;
    if (full !== send.classList.contains('on')) send.classList.toggle('on', full);
  }
  field.addEventListener('input', () => {
    fit();
    const now = Date.now();
    if (field.value && now - typedAt > 4500) { typedAt = now; chats.typing(id, true); } else if (!field.value && typedAt) { typedAt = 0; chats.typing(id, false); }
  });
  field.addEventListener('focus', () => { emoji.hidden = true; smile.classList.remove('on'); if (near) setTimeout(() => bottom(), 60); });
  // A tap on a control must not take the keyboard away.
  for (const b of [send, plus]) b.addEventListener('pointerdown', (e) => e.preventDefault());
  holdable(send, () => { if (field.value.trim() && !files.length) effects(); });
  function effects(): void { menu(send, FX.map(([fx, name, note]) => ({ name, note, run: () => go(fx) })), undefined, true); }

  /* ---- Adding things ---- */
  function more(): void {
    feedback.tap(); plus.setAttribute('aria-expanded', 'true');
    menu(plus, [{ name: 'Photos', icon: 'photo', colour: '#30b158', run: () => pick('image/*') }, { name: 'PDF', icon: 'sheet', colour: '#ff453a', run: () => pick('application/pdf') }, { name: 'Emoji', icon: 'smile', colour: '#ff9f0a', run: () => panel(true) }], () => plus.setAttribute('aria-expanded', 'false'));
  }
  function pick(accept: string): void {
    const input = h('input', { type: 'file', accept, multiple: true, hidden: true });
    input.addEventListener('change', () => { void add([...(input.files ?? [])]); input.remove(); });
    document.body.append(input); input.click();
  }
  async function add(chosen: File[]): Promise<void> {
    for (const f of chosen.slice(0, 10 - files.length)) {
      try {
        const pdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
        if (!pdf && !f.type.startsWith('image/')) throw new Error('Photos and PDFs can be sent here.');
        if (pdf && f.size > 25 * 1024 * 1024) throw new Error('This PDF is larger than 25 MB. Make it smaller with Compress in the PDF editor.');
        const one = pdf ? { blob: new Blob([f], { type: 'application/pdf' }) } : await readPicture(f);
        files.push({ ...one, name: f.name || 'Photo', url: URL.createObjectURL(one.blob) });
      } catch (e) { toast((e as Error).message); }
    }
    showTray(); fit();
  }
  function showTray(): void {
    tray.hidden = !files.length;
    tray.replaceChildren(...files.map((f, i) => h('div', { class: 'tray-item' }, f.blob.type.startsWith('image/') ? h('img', { src: f.url, alt: '' }) : h('span', { class: 'tray-doc' }, icon('sheet'), h('b', null, f.name)), h('button', { 'aria-label': 'Take away', on: { click: () => { URL.revokeObjectURL(f.url); files.splice(i, 1); showTray(); fit(); } } }, icon('close')))));
    animate(tray, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 200, fill: 'none' });
  }
  function answer(m: Msg): void {
    reply = m; quote.hidden = false;
    quote.replaceChildren(h('span', null, h('b', null, own(m) ? 'You' : who().name), h('small', null, says(m, who().name).replace(/^You: /, ''))), h('button', { 'aria-label': 'Don’t reply to this', on: { click: () => { reply = null; quote.hidden = true; } } }, icon('close')));
    field.focus();
  }
  function panel(on = emoji.hidden === true): void {
    if (!emoji.firstChild) {
      const grid = h('div', { class: 'emoji-grid' }), tabs = h('div', { class: 'emoji-tabs' });
      for (const [sign, name, all] of EMOJI) {
        const part = h('section', { 'aria-label': name }, all.split(' ').map((e) => h('button', { on: { click: () => { feedback.tick(); const a = field.selectionStart ?? field.value.length, z = field.selectionEnd ?? a; field.value = field.value.slice(0, a) + e + field.value.slice(z); field.selectionStart = field.selectionEnd = a + e.length; field.dispatchEvent(new Event('input')); } } }, e)));
        grid.append(part); tabs.append(h('button', { 'aria-label': name, on: { click: () => { grid.scrollTop = part.offsetTop - grid.offsetTop; } } }, sign));
      }
      emoji.append(tabs, grid);
    }
    emoji.hidden = !on; smile.classList.toggle('on', on);
    if (on) { field.blur(); animate(emoji, [{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.snap, fill: 'none' }); } else field.focus();
    if (near) bottom();
  }

  /* ---- Holding a bubble ---- */
  function holdable(b: HTMLElement, run: () => void): void {
    let timer = 0, x = 0, y = 0, done = false;
    b.addEventListener('pointerdown', (e) => { if (e.button) return; x = e.clientX; y = e.clientY; done = false; clearTimeout(timer); timer = window.setTimeout(() => { done = true; feedback.tick(); navigator.vibrate?.(16); run(); }, 380); if (b !== send) b.classList.add('held'); });
    b.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 8) stop(); });
    const stop = (): void => { clearTimeout(timer); b.classList.remove('held'); };
    for (const t of ['pointerup', 'pointercancel', 'pointerleave'] as const) b.addEventListener(t, stop);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', (e) => { if (done) { e.stopImmediatePropagation(); e.preventDefault(); done = false; } }, { capture: true });
  }
  /** What opens under a finger that is still holding listens only after that finger has left. */
  function afterHold(over: HTMLElement): void {
    over.style.pointerEvents = 'none';
    const free = (): void => { removeEventListener('pointerup', free, true); removeEventListener('pointercancel', free, true); setTimeout(() => { over.style.pointerEvents = ''; }, 60); };
    addEventListener('pointerup', free, true); addEventListener('pointercancel', free, true); setTimeout(free, 2500);
  }
  /** The bubble rises out of the page, everything else goes out of focus, and what can be done with it stands around it. */
  function lift(m: Msg, b: HTMLElement): void {
    b.style.transition = 'none'; b.classList.remove('held');
    const r = b.getBoundingClientRect(), mine = own(m), H = innerHeight, copy = b.cloneNode(true) as HTMLElement, acts: [string, Parameters<typeof icon>[0], () => void][] = [['Reply', 'reply', () => answer(m)]];
    b.style.transition = copy.style.transition = '';
    if (m.body) acts.push(['Copy', 'copy', () => { if (window.Shell?.copy) window.Shell.copy(m.body!); else void navigator.clipboard?.writeText(m.body!); toast('Copied'); }]);
    if (m.file) acts.push(['Save', 'save', () => void file(m, 'save')]);
    if (mine) acts.push(['Undo send', 'trash', () => void chats.unsend(id, m).catch((e: Error) => toast(e.message))]);
    const menuTall = acts.length * 48 + 12, tall = Math.min(r.height, H * 0.5), y = clamp(r.top, 128, Math.max(128, H - tall - menuTall - 40)), had = m.taps?.[chats.me];
    const signs = h('div', { class: 'lift-signs' }, SIGNS.map((s) => h('button', { class: s === had ? 'on' : '', 'aria-label': `React with ${s}`, on: { click: () => { shutLift(); feedback.tick(); void chats.tap(id, m, s === had ? '' : s).catch((e: Error) => toast(e.message)); } } }, s)));
    const body = h('div', { class: `lift-in msg ${mine ? 'me' : 'them'} last` }, signs, h('div', { class: 'lift-bub' }, copy), h('div', { class: 'lift-acts' }, acts.map(([name, i, run]) => h('button', { class: i === 'trash' ? 'red' : '', on: { click: () => { shutLift(); run(); } } }, h('span', null, name), icon(i)))));
    const shade = h('div', { class: 'lift', on: { click: (e) => { if (e.target === shade || e.target === body) shutLift(); } } }, body);
    body.style.top = `${y - 62}px`; body.style[mine ? 'right' : 'left'] = `${mine ? innerWidth - r.right : r.left}px`; copy.style.maxHeight = `${tall}px`; copy.style.width = `${Math.ceil(r.width) + 0.5}px`;
    b.style.visibility = 'hidden'; document.body.append(shade); afterHold(shade); covers.count++; covers.changed();
    const unblock = blockBack(shutLift);
    animate(shade, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'none' });
    animate(copy, [{ transform: `translateY(${r.top - y}px)` }, { transform: 'scale(1.03)', offset: 0.5 }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2, .9, .3, 1)', fill: 'none' });
    animate(signs, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop, delay: 60 });
    [...signs.children].forEach((c, i) => animate(c, [{ transform: 'scale(0) rotate(-20deg)' }, { transform: 'none' }], { ease: EASE.bounce, delay: 110 + (mine ? 5 - i : i) * 28 }));
    animate(body.lastElementChild!, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.snap, delay: 40 });
    let closed = false;
    function shutLift(): void {
      if (closed) return;
      closed = true; unblock(); covers.count--; covers.changed(); shade.style.pointerEvents = 'none';
      for (const x of [signs, body.lastElementChild!]) animate(x, [{ opacity: 1 }, { opacity: 0, transform: 'scale(.7)' }], { duration: 140 });
      animate(copy, [{ transform: 'none' }, { transform: `translateY(${r.top - y}px)` }], { duration: 220, easing: 'cubic-bezier(.3, .8, .3, 1)' });
      animate(shade, [{ backgroundColor: 'rgb(0 0 0 / .5)', opacity: 1 }, { backgroundColor: 'rgb(0 0 0 / 0)', opacity: 1, offset: 0.98 }, { opacity: 0 }], { duration: 230 }).finished.catch(() => undefined).then(() => { b.style.visibility = ''; shade.remove(); });
    }
  }
  /** A small glass list that grows out of the button that was pressed. */
  function menu(at: HTMLElement, items: { name: string; note?: string; icon?: Parameters<typeof icon>[0]; colour?: string; run: () => void }[], onClose?: () => void, held = false): void {
    const r = at.getBoundingClientRect(), right = r.left > innerWidth / 2;
    let closed = false;
    const close = (): void => { if (closed) return; closed = true; unblock(); onClose?.(); shade.style.pointerEvents = 'none'; animate(box, [{ transform: 'none', opacity: 1 }, { transform: 'scale(.5)', opacity: 0 }], { duration: 160 }).finished.catch(() => undefined).then(() => shade.remove()); };
    const box = h('div', { class: 'pop', style: { [right ? 'right' : 'left']: `${right ? innerWidth - r.right : r.left}px`, bottom: `${innerHeight - r.top + 10}px`, 'transform-origin': right ? '100% 100%' : '0 100%' } }, items.map((i) => h('button', { on: { click: () => { feedback.tap(); close(); i.run(); } } }, i.icon && h('i', { style: { '--c': i.colour ?? '' } }, icon(i.icon)), h('span', null, h('b', null, i.name), i.note && h('small', null, i.note)))));
    const shade = h('div', { class: 'pop-shade', on: { pointerdown: (e) => { if (e.target === shade) { e.preventDefault(); close(); } } } }, box), unblock = blockBack(close);
    document.body.append(shade);
    if (held) afterHold(shade);
    animate(box, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop, fill: 'none' });
    [...box.children].forEach((c, i) => animate(c, [{ transform: 'translateY(18px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop, delay: (items.length - 1 - i) * 35, fill: 'backwards' }));
  }

  /* ---- Files ---- */
  async function file(m: Msg, what: 'open' | 'save' | 'edit'): Promise<void> {
    try {
      const url = await chats.urlOf(m.file!.path);
      if (window.Shell?.chatFile) { if (what !== 'edit') toast(what === 'save' ? 'Saving…' : 'Opening…', undefined, 1500); window.Shell.chatFile(url, m.file!.name, m.file!.type, what); } else window.open(url, '_blank', 'noopener');
    } catch (e) { toast((e as Error).message); }
  }
  function document_(m: Msg): void {
    feedback.tap();
    if (!window.Shell?.chatFile) { void file(m, 'open'); return; }
    openSheet(m.file!.name, (close) => [h('button', { class: 'cta', on: { click: () => { close(); void file(m, 'open'); } } }, 'Open'), h('button', { class: 'cta quiet', on: { click: () => { close(); void file(m, 'edit'); } } }, 'Open in PDF editor'), h('button', { class: 'cta quiet', on: { click: () => { close(); void file(m, 'save'); } } }, 'Save to phone')]);
  }
  /** The photo grows out of its bubble. Two fingers and double taps enlarge it, pulling it down puts it back. */
  function look(from: HTMLImageElement, m: Msg): void {
    feedback.tap(); field.blur();
    const img = h('img', { src: from.src, alt: 'Photo', draggable: 'false' }), stage = h('div', { class: 'viewer-stage' }, img), acts = h('div', { class: 'viewer-acts' }, h('button', { 'aria-label': 'Close', on: { click: () => shutLook() } }, icon('close')), h('span', null, h('b', null, own(m) ? 'You' : who().name), h('small', null, clock.format(new Date(m.at)))), h('button', { 'aria-label': 'Save', on: { click: () => void file(m, 'save') } }, icon('save')));
    const back_ = h('i', { class: 'viewer-back' }), v = h('div', { class: 'viewer' }, back_, stage, acts), W = innerWidth, H = innerHeight, nw = m.file!.w || from.naturalWidth || 1, nh = m.file!.h || from.naturalHeight || 1, k = Math.min(W / nw, H / nh), w = nw * k, hh = nh * k;
    img.style.width = `${w}px`; img.style.height = `${hh}px`;
    const place = (): string => { const r = from.getBoundingClientRect(); return `translate(${r.left + r.width / 2 - W / 2}px, ${r.top + r.height / 2 - H / 2}px) scale(${r.width / w})`; };
    let z = 1, x = 0, y = 0, closed = false, tapped = 0;
    const set = (): void => { img.style.transform = `translate(${x}px, ${y}px) scale(${z})`; }, pts = new Map<number, { x: number; y: number }>();
    document.body.append(v); from.style.visibility = 'hidden'; covers.count++; covers.changed();
    const unblock = blockBack(shutLook);
    animate(back_, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, fill: 'none' }); animate(acts, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, fill: 'none' });
    animate(img, [{ transform: place(), borderRadius: `${18 / (from.getBoundingClientRect().width / w)}px` }, { transform: 'none', borderRadius: '0' }], { ease: EASE.snap, fill: 'none' });
    function shutLook(): void {
      if (closed) return;
      closed = true; unblock(); covers.count--; covers.changed(); v.style.pointerEvents = 'none';
      animate(back_, [{ opacity: getComputedStyle(back_).opacity }, { opacity: 0 }], { duration: 230 }); animate(acts, [{ opacity: 1 }, { opacity: 0 }], { duration: 120 });
      animate(img, [{ transform: img.style.transform || 'none', borderRadius: '0' }, { transform: place(), borderRadius: `${18 / (from.getBoundingClientRect().width / w)}px` }], { duration: 300, easing: 'cubic-bezier(.25, .9, .3, 1)' }).finished.catch(() => undefined).then(() => { from.style.visibility = ''; v.remove(); });
    }
    const settle = (): void => {
      const s0 = { x, y, z }, mx = Math.max(0, (w * Math.max(1, z) - W) / 2), my = Math.max(0, (hh * Math.max(1, z) - H) / 2), to = { z: clamp(z, 1, 5), x: 0, y: 0 };
      to.x = clamp(x, -mx, mx); to.y = clamp(y, -my, my);
      x = to.x; y = to.y; z = to.z; set();
      animate(img, [{ transform: `translate(${s0.x}px, ${s0.y}px) scale(${s0.z})` }, { transform: img.style.transform }], { ease: EASE.snap, fill: 'none' });
    };
    const mid = (): { x: number; y: number; d: number } => { const p = [...pts.values()], a = p[0], b = p[1] ?? a; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
    let was = { x: 0, y: 0, d: 1 }, moved = 0;
    stage.addEventListener('pointerdown', (e) => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); was = mid(); if (pts.size === 1) moved = 0; });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const n = mid(), f = pts.size > 1 ? n.d / was.d : 1, cx = n.x - W / 2, cy = n.y - H / 2;
      x = cx - (cx - x) * f + n.x - was.x; y = cy - (cy - y) * f + n.y - was.y; z = clamp(z * f, 0.6, 7); moved += Math.abs(n.x - was.x) + Math.abs(n.y - was.y); was = n;
      if (z <= 1.02 && pts.size === 1) back_.style.opacity = String(clamp(1 - Math.abs(y) / 420, 0.2, 1));
      set();
    });
    const up = (e: PointerEvent): void => {
      if (!pts.delete(e.pointerId)) return;
      if (pts.size) { was = mid(); return; }
      if (z <= 1.02 && Math.abs(y) > 90) { shutLook(); return; }
      back_.style.opacity = '';
      if (moved < 8 && e.type === 'pointerup') { const now = performance.now(); if (now - tapped < 300) { const s = { x, y, z }; if (z > 1.1) { z = 1; x = y = 0; } else { z = 2.6; x = -(e.clientX - W / 2) * 1.6; y = -(e.clientY - H / 2) * 1.6; } const mx = Math.max(0, (w * z - W) / 2), my = Math.max(0, (hh * z - H) / 2); x = clamp(x, -mx, mx); y = clamp(y, -my, my); set(); animate(img, [{ transform: `translate(${s.x}px, ${s.y}px) scale(${s.z})` }, { transform: img.style.transform }], { ease: EASE.snap, fill: 'none' }); tapped = 0; return; } tapped = now; }
      settle();
    };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  }

  header(); field.value = drafts.get(id) ?? ''; fit(); draw();

  return {
    el, nav: { back: true },
    enter: () => { shut = chats.open(id); ticking = window.setInterval(() => { header(); draw(); }, 15_000); void chats.pull(id).catch((e: Error) => { if (!chats.of(id).list.length) toast(e.message); }); bottom(); },
    leave: () => { clearInterval(ticking); shut(); off.forEach((f) => f()); sized.disconnect(); drafts.set(id, field.value); if (typedAt) chats.typing(id, false); for (const f of files) URL.revokeObjectURL(f.url); },
    back: () => { if (!emoji.hidden) { emoji.hidden = true; smile.classList.remove('on'); return true; } return false; },
  };
}
/** Pulling a chat to the left shows when each message was written. */
export function pullForTimes(scroll: HTMLElement, list: HTMLElement): void {
  let id = -1, x = 0, y = 0, on = false, at = 0;
  scroll.addEventListener('pointerdown', (e) => { if (id === -1 && !e.button) { id = e.pointerId; x = e.clientX; y = e.clientY; on = false; } });
  scroll.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = x - e.clientX;
    if (!on) { if (Math.abs(e.clientY - y) > 10) { id = -1; return; } if (dx < 10) return; on = true; x = e.clientX; scroll.setPointerCapture(id); return; }
    at = clamp(dx, 0, 400); at = 74 * (1 - Math.exp(-at / 74)); list.style.transform = `translateX(${-at}px)`;
  });
  const end = (e: PointerEvent): void => { if (e.pointerId !== id) return; id = -1; if (!on) return; on = false; list.style.transform = ''; animate(list, [{ transform: `translateX(${-at}px)` }, { transform: 'none' }], { ease: EASE.snap, fill: 'none' }); };
  scroll.addEventListener('pointerup', end); scroll.addEventListener('pointercancel', end);
}
