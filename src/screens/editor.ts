import * as P from '../core/pdf.ts';
import { back, type Screen } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { closeDoc, cuts, dropCut, exportDoc, imageUrl, useCut, keepDoc, onPdf, openDoc, pageUrl, pickImage, setOpen, viewSaved, wordsOf } from '../services/pdf.ts';
import { store } from '../services/store.ts';
import { Bead } from '../ui/bead.ts';
import { h } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { animate, clamp, EASE, frames } from '../ui/motion.ts';
import { dress, exportJob, FONTS, fontCss, makeItem, place, sizeOf, widest } from '../ui/paper.ts';
import { openSheet, toast, type Sheet } from '../ui/sheet.ts';
import { sortable } from '../ui/sort.ts';
import { openCutter } from './cutter.ts';
import { squeezeSheet } from './squeeze.ts';

/**
 * The PDF editor. A sheet of white paper lies on a dark desk. Text, pictures and marks are free pieces on it: tap one to
 * take it, move it with a finger, turn and stretch it with two or by its corner. Where nothing is taken, the same fingers
 * move the paper, and a swipe turns the page. While something moves only transforms change; it is drawn sharp when it rests.
 */
interface Cam { z: number; x: number; y: number }
interface View { page: P.Page; el: HTMLElement; art: HTMLImageElement | null; tile: HTMLElement; layer: HTMLElement; els: Map<number, HTMLElement>; cam: Cam }
type Icon = Parameters<typeof icon>[0];
type Tool = 'hl' | 'ul' | null;
const INKS = ['#111111', '#1b52e0', '#e0232e', '#0a8f47', '#f07a00', '#8a38f5', '#e6318f', '#0b8f9e', '#7a4a21', '#6b7280', '#c9ccd3', '#ffffff'];
const LIGHTS = ['#ffe23d', '#a6f06f', '#8fe0ff', '#ffb0d9', '#ffc27d', '#d5baff', '#e4e6ea'];
const LINES = ['#e0232e', '#1b52e0', '#111111', '#0a8f47', '#f07a00', '#8a38f5'];
const GAP = 22, RIM = 12;
const cap = (s: string): string => s[0].toUpperCase() + s.slice(1);
const COLOR_NAMES: Record<string, string> = { '#111111': 'black', '#1b52e0': 'blue', '#e0232e': 'red', '#0a8f47': 'green', '#f07a00': 'orange', '#8a38f5': 'violet', '#e6318f': 'pink', '#0b8f9e': 'teal', '#7a4a21': 'brown', '#6b7280': 'grey', '#c9ccd3': 'light grey', '#ffffff': 'white', '#ffe23d': 'yellow', '#a6f06f': 'green', '#8fe0ff': 'blue', '#ffb0d9': 'pink', '#ffc27d': 'orange', '#d5baff': 'violet', '#e4e6ea': 'grey' };
/** What was used last is used again. */
const last = { text: { size: 0, font: 'sans-serif', b: false, i: false, u: false, color: INKS[0], bg: null as string | null, align: 'left' as P.Align }, hl: LIGHTS[0], ul: LINES[0], shelf: 'color' as 'color' | 'bg' | 'font' };
try { const s = JSON.parse(localStorage.getItem('reckon.pdf.style') ?? '{}'); Object.assign(last.text, s.text, { size: 0 }); if (s.hl) last.hl = s.hl; if (s.ul) last.ul = s.ul; } catch { /* start plain */ }
const keepStyle = (): void => { try { localStorage.setItem('reckon.pdf.style', JSON.stringify({ text: last.text, hl: last.hl, ul: last.ul })); } catch { /* storage is off */ } };

export function editorScreen(id: string): Screen {
  let doc: P.Doc, steps: P.Steps, gone = false, ready = false;
  const views = new Map<number, View>(), words = new Map<number, P.Rect[][]>();
  let W = 0, H = 0, deck = 0, tool: Tool = null, sel: number | null = null, editing: { el: HTMLElement; before: Cam; fresh: boolean; tall: number; low: boolean } | null = null;

  /* ---- The parts of the screen ---- */
  const btn = (name: string, ic: Icon | null, run: () => void, cls = '', text = ''): HTMLButtonElement => h('button', { class: cls, 'aria-label': text ? undefined : name, on: { click: () => { feedback.tap(); run(); } } }, ic && icon(ic), text && h('span', null, text));
  const undoB = btn('Undo', 'undo', () => step(-1), 'bare'), redoB = btn('Redo', 'redo', () => step(1), 'bare');
  const nameB = h('button', { class: 'ed-name', 'aria-label': 'Rename', on: { click: () => { feedback.tap(); renameSheet(); } } }, h('b'), icon('pencil'));
  const top = h('header', { class: 'ed-top' }, btn('Back', 'back', back, 'bare'), nameB, undoB, redoB, btn('Save', null, () => saveSheet(), 'ed-save', 'Save'));
  const paper = h('div', { class: 'ed-paper' }), guideX = h('i', { class: 'ed-guide ed-guide-x' }), guideY = h('i', { class: 'ed-guide ed-guide-y' });
  const handle = (cls: string, ic: Icon | null, name: string): HTMLButtonElement => h('button', { class: `grip ${cls}`, 'data-grip': cls, 'aria-label': name }, ic && icon(ic));
  const frame = h('div', { class: 'ed-frame', hidden: true }, handle('g-del', 'close', 'Delete'), handle('g-dup', 'copy', 'Duplicate'), handle('g-edit', 'pencil', 'Edit text'), handle('g-turn', 'grow', 'Turn and resize'), handle('g-wide', null, 'Width'));
  const count = h('button', { class: 'ed-count', on: { click: () => { feedback.tap(); pagesSheet(); } } });
  const stage = h('div', { class: 'ed-stage' }, paper, guideX, guideY, frame, count);
  const dock = h('footer', { class: 'ed-dock' });
  // Styling a text while it is being typed must not take the keyboard away.
  dock.addEventListener('pointerdown', (e) => { if (editing && !(e.target as Element).closest('input')) e.preventDefault(); });
  dock.addEventListener('mousedown', (e) => { if (editing) e.preventDefault(); });
  const el = h('main', { class: 'editor' }, top, stage, dock);

  /* ---- Reading and writing the document ---- */
  const page = (): P.Page => doc.pages[doc.page];
  const item = (i = sel): P.Item | undefined => page().items.find((x) => x.id === i);
  const view = (): View => views.get(page().id)!;
  const snap = (): string => JSON.stringify({ page: doc.page, pages: doc.pages, next: doc.next });
  let late = 0, unsaved = false;
  const write = (): void => { clearTimeout(late); late = 0; if (ready && unsaved) { unsaved = false; keepDoc(id, doc, true); } };
  const soon = (): void => { unsaved = true; late ||= window.setTimeout(write, 350); };
  /** A finished change: it can be undone from here, and it is stored. */
  function commit(): void { if (steps.add(snap())) soon(); shownSteps(); thumb(doc.page); }
  function shownSteps(): void { undoB.disabled = !steps.canBack; redoB.disabled = !steps.canForth; }
  function step(by: -1 | 1): void {
    if (editing) finishText();
    const to = by < 0 ? steps.back() : steps.forth();
    if (!to) return;
    const before = doc.pages, next = JSON.parse(to) as Pick<P.Doc, 'page' | 'pages' | 'next'>;
    // Show the page on which something changed, not the one that happens to be open.
    let at = next.pages.findIndex((p, i) => JSON.stringify(p) !== JSON.stringify(before[i]));
    if (at < 0) at = next.pages.length - 1;
    const same = next.pages.length === before.length && next.pages.every((p, i) => p.id === before[i].id);
    doc = { ...doc, pages: next.pages, next: next.next, page: at };
    select(null, false); clearViews(); show(); soon(); shownSteps();
    if (same) thumb(at); else strip();
    markStrip(true);
  }

  /* ---- The paper and the camera ---- */
  const fit = (p: P.Page): Cam => { const z = Math.min((W - RIM * 2) / p.w, (H - RIM * 2) / p.h); return { z, x: (W - p.w * z) / 2, y: (H - p.h * z) / 2 }; };
  const isFit = (): boolean => view().cam.z <= fit(page()).z * 1.02;
  const sharp = (p: P.Page): number => clamp(Math.min((innerWidth - RIM * 2) / p.w, 1400 / p.h) * devicePixelRatio, 0.5, 4);
  function makeView(p: P.Page): View {
    const art = p.src >= 0 ? h('img', { class: 'pg-art', src: pageUrl(id, p.src, sharp(p)), draggable: 'false', alt: '', decoding: 'async' }) : null;
    const tile = h('div', { class: 'pg-tile' }), layer = h('div', { class: 'pg-layer' }), node = h('div', { class: 'pg', style: { width: `${p.w}px`, height: `${p.h}px` } }, art, tile, layer);
    if (art && !art.complete) { node.classList.add('waits'); art.onload = () => node.classList.remove('waits'); art.onerror = () => { node.classList.remove('waits'); node.classList.add('lost'); }; }
    const v: View = { page: p, el: node, art, tile, layer, els: new Map(), cam: fit(p) };
    fill(v);
    return v;
  }
  function fill(v: View): void { v.els.clear(); v.layer.replaceChildren(...v.page.items.map((it) => { const n = makeItem(id, it, v.page); v.els.set(it.id, n); return n; })); }
  function clearViews(): void { for (const v of views.values()) v.el.remove(); views.clear(); }
  /** Keeps the open page and its neighbours on the desk, and puts everything where the camera says. */
  function show(): void {
    if (!W) return;
    const near = [doc.page - 1, doc.page, doc.page + 1].filter((i) => doc.pages[i]);
    for (const [k, v] of views) { const i = near.find((n) => doc.pages[n].id === k); if (i === undefined) { v.el.remove(); views.delete(k); } else v.page = doc.pages[i]; }
    // The open page is asked for first, so the phone draws it first.
    for (const i of [...near].sort((a, b) => Math.abs(a - doc.page) - Math.abs(b - doc.page))) { const p = doc.pages[i]; if (!views.has(p.id)) { const v = makeView(p); views.set(p.id, v); paper.append(v.el); } }
    count.textContent = `${doc.page + 1} / ${doc.pages.length}`; count.setAttribute('aria-label', `Page ${doc.page + 1} of ${doc.pages.length}. All pages`);
    draw();
  }
  function draw(): void {
    for (const v of views.values()) {
      const k = doc.pages.indexOf(v.page) - doc.page, c = v.cam;
      v.el.style.transform = `translate(${c.x + k * (W + GAP) + deck}px,${c.y}px) scale(${c.z})`;
      v.el.style.visibility = k === 0 || deck ? '' : 'hidden';
    }
    drawFrame();
  }
  function drawFrame(): void {
    const it = item();
    if (!it || tool || deck) { frame.hidden = true; return; }
    frame.hidden = false;
    const c = view().cam, s = held?.s ?? 1, live = held?.it ?? it;
    frame.dataset.kind = it.t; frame.classList.toggle('writing', !!editing);
    frame.style.width = `${Math.max(live.w * s * c.z, 26) + 12}px`; frame.style.height = `${Math.max(live.h * s * c.z, 18) + 12}px`;
    frame.style.transform = `translate(${c.x + live.x * c.z}px,${c.y + live.y * c.z}px) rotate(${live.r}deg) translate(-50%,-50%)`;
  }
  let stopCam: (() => void) | null = null, resting = 0;
  /** While the paper moves it is one picture that the graphics chip shifts and scales. At rest it is drawn sharp again. */
  function moving(): void { clearTimeout(resting); if (!paper.classList.contains('moving')) paper.classList.add('moving'); }
  function rest(): void { clearTimeout(resting); resting = window.setTimeout(() => { paper.classList.remove('moving'); tile(); }, 90); }
  function halt(): void { stopCam?.(); stopCam = null; }
  function glide(to: Cam, ms = 300, done?: () => void): void {
    halt(); moving();
    const v = view(), from = { ...v.cam }, d0 = deck, start = performance.now();
    stopCam = frames(() => {
      const t = Math.min(1, (performance.now() - start) / ms), e = 1 - (1 - t) ** 4;
      v.cam = { z: from.z + (to.z - from.z) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      deck = d0 * (1 - e);
      if (t === 1) { deck = 0; stopCam = null; draw(); rest(); done?.(); return false; }
      draw();
    });
  }
  /** Where the camera may rest: small paper in the middle, large paper without empty desk beside it. */
  function legal(c: Cam, p = page()): Cam {
    const f = fit(p), z = clamp(c.z, f.z, f.z * 9), w = p.w * z, hh = p.h * z;
    return { z, x: w <= W - RIM * 2 + 1 ? (W - w) / 2 : clamp(c.x, W - w - RIM, RIM), y: hh <= H - RIM * 2 + 1 ? (H - hh) / 2 : clamp(c.y, H - hh - RIM, RIM) };
  }
  const zoomAt = (c: Cam, z: number, sx: number, sy: number): Cam => ({ z, x: sx - ((sx - c.x) / c.z) * z, y: sy - ((sy - c.y) / c.z) * z });
  const near = (a: Cam, b: Cam): boolean => Math.abs(a.z / b.z - 1) < 0.002 && Math.abs(a.x - b.x) < 0.7 && Math.abs(a.y - b.y) < 0.7;
  /** Zoomed in, the part in sight is drawn once more by the phone, as sharp as the screen. */
  let tileNo = 0;
  function tile(): void {
    const v = views.get(page().id);
    if (!v?.art || gone) return;
    const c = v.cam, p = v.page, need = c.z * devicePixelRatio, no = ++tileNo;
    if (need < sharp(p) * 1.15) { v.tile.replaceChildren(); return; }
    const x = clamp(-c.x / c.z, 0, p.w), y = clamp(-c.y / c.z, 0, p.h), w = Math.min(p.w, (W - c.x) / c.z) - x, hh = Math.min(p.h, (H - c.y) / c.z) - y;
    if (w <= 1 || hh <= 1) return;
    const s = Math.min(need, 2200 / Math.max(w, hh)), img = h('img', { src: pageUrl(id, p.src, s, [x, y, w, hh]), alt: '', draggable: 'false', style: { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${hh}px` } });
    img.decode().then(() => { if (no === tileNo && views.get(page().id) === v) v.tile.replaceChildren(img); }, () => undefined);
  }
  function go(to: number, ms = 300): void {
    const n = clamp(to, 0, doc.pages.length - 1), by = n - doc.page;
    if (!by) { glide(legal(view().cam), ms); return; }
    if (editing) finishText();
    select(null, false);
    const from = view();
    doc = { ...doc, page: n };
    // One page on: the paper slides over. Further away: the new page comes in from the side it lies on.
    deck += Math.sign(by) * (W + GAP);
    if (Math.abs(by) > 1) { views.delete(from.page.id); from.el.remove(); }
    show(); feedback.tick(); markStrip(true); loadWords();
    keepDoc(id, doc, false);
    const f = fit(page());
    view().cam = f;
    glide(f, ms, () => { for (const v of views.values()) if (v !== view()) { v.cam = fit(v.page); v.tile.replaceChildren(); } draw(); });
  }
  function loadWords(): void { const src = page().src; if (tool && src >= 0 && !words.has(src)) void wordsOf(id, src).then((w) => words.set(src, P.linesOf(w))); }

  /* ---- Taking a piece ---- */
  function select(to: number | null, redock = true): void {
    if (editing && to !== sel) finishText();
    const had = sel;
    sel = to;
    drawFrame();
    if (redock && had !== to) showDock();
    if (to !== null && had !== to) { feedback.tick(); animate(frame, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, fill: 'none' }); }
  }
  /** Puts a changed piece back into the document. */
  function put(it: P.Item, draws: 'no' | 'move' | 'all' = 'all'): void {
    const p = page(), i = p.items.findIndex((x) => x.id === it.id);
    if (i < 0) return;
    p.items[i] = it;
    const v = view(), old = v.els.get(it.id)!;
    if (draws === 'all') { const n = makeItem(id, it, p); old.replaceWith(n); v.els.set(it.id, n); if (it.t === 'text') Object.assign(it, sizeOf(n)); place(n, it); }
    else if (draws === 'move') place(old, it);
    drawFrame();
  }
  function add(it: P.Item): HTMLElement {
    page().items.push(it); doc.next = Math.max(doc.next, it.id + 1);
    const v = view(), n = makeItem(id, it, page());
    v.els.set(it.id, n); v.layer.append(n);
    if (it.t === 'text') { Object.assign(it, sizeOf(n)); place(n, it); }
    return n;
  }
  function remove(i: number): void {
    const v = view(), n = v.els.get(i);
    page().items = page().items.filter((x) => x.id !== i); v.els.delete(i);
    if (sel === i) select(null);
    if (n) { const t = n.style.transform; animate(n, [{ transform: t, opacity: 1 }, { transform: `${t} scale(.7)`, opacity: 0 }], { duration: 130 }).finished.catch(() => undefined).then(() => n.remove()); }
    commit();
  }
  /** Text keeps the corner it grows from: left text its left side, centred text its middle. */
  function anchored(it: P.TextPiece, w: number, hh: number): P.TextPiece {
    const k = it.align === 'left' ? -0.5 : it.align === 'right' ? 0.5 : 0, a = (it.r * Math.PI) / 180, dx = k * (it.w - w), dy = (hh - it.h) / 2;
    return { ...it, w, h: hh, x: it.x + dx * Math.cos(a) - dy * Math.sin(a), y: it.y + dx * Math.sin(a) + dy * Math.cos(a) };
  }
  function restyle(change: Partial<P.TextStyle>, done = true): void {
    const it = item();
    if (it?.t !== 'text') return;
    Object.assign(last.text, change, { size: 0 }); keepStyle();
    const next = { ...it, ...change }, node = view().els.get(it.id)!;
    dress(node, next, page());
    const { w, h: hh } = sizeOf(node);
    put(anchored(next, w, hh), 'move');
    if (done && !editing) commit(); else soon();
  }

  /* ---- Typing ---- */
  function writeText(fresh = false): void {
    const it = item();
    if (it?.t !== 'text' || editing) return;
    halt();
    const node = view().els.get(it.id)!, span = node.firstElementChild as HTMLElement;
    editing = { el: span, before: { ...view().cam }, fresh, tall: H, low: false };
    span.contentEditable = 'plaintext-only'; span.spellcheck = false; span.setAttribute('autocapitalize', 'sentences');
    node.classList.add('writing');
    // Turned text is held straight while it is written.
    if (it.r) { node.style.transition = 'transform .2s'; place(node, { ...it, r: 0 }); }
    span.focus({ preventScroll: true });
    const range = document.createRange(), s = getSelection();
    range.selectNodeContents(span); if (!fresh) range.collapse(false);
    s?.removeAllRanges(); s?.addRange(range);
    showDock(); drawFrame();
    const c = view().cam, z = clamp(17 / it.size, c.z, fit(page()).z * 5);
    lookAt(it, z);
  }
  /** Brings a piece into the upper part of what the keyboard leaves free. */
  function lookAt(it: P.Item, z: number): void {
    const c = view().cam, x = it.w * z > W - 40 ? 20 - (it.x - it.w / 2) * z : clamp(c.x + (it.x * c.z - it.x * z), 20 - (it.x - it.w / 2) * z, W - 20 - (it.x + it.w / 2) * z);
    glide({ z, x, y: Math.min(H * 0.4, 150) - it.y * z }, 260);
  }
  function typed(): void {
    const it = item();
    if (!editing || it?.t !== 'text') return;
    const text = (editing.el.innerText || '').replace(/\u00a0/g, ' ').replace(/\n$/, ''), node = view().els.get(it.id)!, { w, h: hh } = sizeOf(node);
    editing.el.classList.toggle('blank', !text);
    const next = anchored({ ...it, text }, w, hh);
    page().items[page().items.findIndex((x) => x.id === it.id)] = next;
    place(node, { ...next, r: 0 }); node.style.transition = '';
    drawFrame(); soon(); keepCaret();
  }
  function keepCaret(): void {
    const s = getSelection();
    if (!editing || !s?.rangeCount) return;
    let r = s.getRangeAt(0).getClientRects()[0];
    if (!r) { const all = editing.el.getClientRects(); r = all[all.length - 1]; }
    if (!r) return;
    const at = stage.getBoundingClientRect(), v = view(), low = r.bottom - at.top - (H - 24), high = 24 - (r.top - at.top), right = r.right - at.left - (W - 16), left = 16 - (r.left - at.left), dy = low > 0 ? -low : high > 0 ? high : 0, dx = right > 0 ? -right : left > 0 ? left : 0;
    if (!stopCam && (dy || dx)) { v.cam = { ...v.cam, x: v.cam.x + dx, y: v.cam.y + dy }; draw(); }
  }
  function finishText(): void {
    const it = item(), was = editing;
    if (!was || it?.t !== 'text') { editing = null; return; }
    editing = null;
    was.el.blur(); getSelection()?.removeAllRanges();
    const v = view(), empty = !it.text.trim();
    if (empty) { page().items = page().items.filter((x) => x.id !== it.id); v.els.get(it.id)?.remove(); v.els.delete(it.id); sel = null; commit(); }
    else { put({ ...it, text: it.text.replace(/\s+$/, '') }); commit(); }
    showDock();
    glide(legal(was.before));
  }
  stage.addEventListener('input', typed);

  /* ---- Fingers ---- */
  interface Held { it: P.Item; s: number; el: HTMLElement }
  interface Finger { x: number; y: number; x0: number; y0: number; t0: number }
  type Mode = null | 'wait' | 'pan' | 'swipe' | 'zoom' | 'drag' | 'pinch' | 'turn' | 'wide' | 'mark' | 'done';
  const fingers = new Map<number, Finger>();
  let held: Held | null = null, mode: Mode = null, hit: P.Item | undefined, began: { cam: Cam; it?: P.Item; mx: number; my: number; d: number; a: number; deck: number }, queued = false, vx = 0, vy = 0, seen = { x: 0, y: 0, t: 0 }, tapped = { t: 0, x: 0, y: 0 }, lines: { x: boolean; y: boolean; r: boolean } = { x: false, y: false, r: false }, ghost: { el: HTMLElement; mark: P.MarkPiece } | null = null;
  const toPage = (sx: number, sy: number): [number, number] => { const c = view().cam; return [(sx - c.x) / c.z, (sy - c.y) / c.z]; };
  function inside(it: P.Item, sx: number, sy: number, slop: number): boolean {
    const c = view().cam, a = (-it.r * Math.PI) / 180, dx = sx - c.x - it.x * c.z, dy = sy - c.y - it.y * c.z;
    return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) < Math.max(it.w * c.z / 2 + slop, 22) && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) < Math.max(it.h * c.z / 2 + slop, 20);
  }
  const pick = (sx: number, sy: number): P.Item | undefined => { const it = item(); return it && inside(it, sx, sy, 8) ? it : page().items.findLast((x) => inside(x, sx, sy, 0)); };
  /** Text and small pictures can be grabbed straight away. A picture that fills the page would get in the way of turning it. */
  const loose = (it: P.Item): boolean => it.id === sel || it.t === 'text' || (it.t === 'img' && it.w * it.h < page().w * page().h * 0.45);
  function take(it: P.Item): void { const n = view().els.get(it.id)!; held = { it: { ...it }, s: 1, el: n }; n.style.willChange = 'transform'; lines = { x: false, y: false, r: false }; }
  function start(): void {
    const f = [...fingers.values()], [a, b] = f;
    began = { cam: { ...view().cam }, it: item() && { ...item()! }, mx: b ? (a.x + b.x) / 2 : a.x, my: b ? (a.y + b.y) / 2 : a.y, d: b ? Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) : 1, a: b ? Math.atan2(b.y - a.y, b.x - a.x) : 0, deck };
  }
  // All fingers here are ours. If the browser took a quick swipe for a fling, it would swallow the next tap to stop it.
  stage.addEventListener('touchstart', (e) => { const t = e.target as Element; if (!t.closest('.ed-count') && !editing?.el.parentElement!.contains(t)) e.preventDefault(); }, { passive: false });
  stage.addEventListener('pointerdown', (e) => {
    if (!ready || (e.target as Element).closest('.ed-count')) return;
    if (editing) {
      if (editing.el.contains(e.target as Node) || editing.el.parentElement === e.target) return;
      e.preventDefault(); finishText(); mode = 'done'; return;
    }
    const at = stage.getBoundingClientRect(), x = e.clientX - at.left, y = e.clientY - at.top, gripEl = (e.target as Element).closest<HTMLElement>('[data-grip]'), grip = gripEl && ownGrip(gripEl, e, x, y) ? gripEl.dataset.grip : undefined;
    if (fingers.size >= 2) return;
    if (stopCam) { halt(); if (Math.abs(deck) < 40) deck = 0; draw(); }
    fingers.set(e.pointerId, { x, y, x0: x, y0: y, t0: e.timeStamp });
    stage.setPointerCapture(e.pointerId);
    seen = { x, y, t: e.timeStamp }; vx = vy = 0;
    if (fingers.size === 1) {
      const it = item();
      if (grip && it) {
        start();
        if (grip === 'g-turn') { mode = 'turn'; take(it); }
        else if (grip === 'g-wide') { mode = 'wide'; take(it); }
        else { mode = 'done'; pressed = grip; }
        return;
      }
      hit = pick(x, y); mode = 'wait'; start();
      return;
    }
    // A second finger: it turns the piece that is held, or else zooms the paper.
    if (mode === 'turn' || mode === 'wide' || mode === 'done') {
      // Both fingers may have come down on grips. As long as nothing was pulled, they mean the piece.
      const one = [...fingers.values()][0];
      if (sel === null || Math.hypot(one.x - one.x0, one.y - one.y0) > 12) return;
      if (held && began.it) { held.el.style.willChange = ''; held = null; put(began.it); }
      pressed = '';
    }
    if (mode === 'mark') { ghost?.el.remove(); ghost = null; }
    const [a, b] = [...fingers.values()], it = held?.it ?? item();
    if (held) { drop(false); }
    const whole = it && item();
    start();
    if (whole && !tool && (inside(whole, a.x, a.y, 26) || inside(whole, b.x, b.y, 26) || inside(whole, (a.x + b.x) / 2, (a.y + b.y) / 2, 10))) { mode = 'pinch'; take(whole); } else { mode = 'zoom'; moving(); }
  });
  let pressed = '';
  /** On a small piece the grips reach over it. A finger that lands on the piece itself means the piece. */
  function ownGrip(g: HTMLElement, e: PointerEvent, x: number, y: number): boolean {
    const r = g.getBoundingClientRect(), it = item();
    return !it || Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) < 13 || !within(it, x, y);
  }
  function within(it: P.Item, sx: number, sy: number): boolean {
    const c = view().cam, a = (-it.r * Math.PI) / 180, dx = sx - c.x - it.x * c.z, dy = sy - c.y - it.y * c.z;
    return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) < (it.w * c.z) / 2 + 3 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) < (it.h * c.z) / 2 + 3;
  }
  stage.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const at = stage.getBoundingClientRect();
    f.x = e.clientX - at.left; f.y = e.clientY - at.top;
    const dt = e.timeStamp - seen.t;
    if (dt > 0 && fingers.size === 1) { const k = Math.min(1, dt / 40); vx += ((f.x - seen.x) / dt - vx) * k; vy += ((f.y - seen.y) / dt - vy) * k; seen = { x: f.x, y: f.y, t: e.timeStamp }; }
    if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (fingers.size) move(); }); }
  });
  function move(): void {
    const [a, b] = [...fingers.values()], v = view(), c0 = began.cam;
    if (mode === 'wait') {
      const dx = a.x - a.x0, dy = a.y - a.y0;
      if (Math.hypot(dx, dy) < 7) return;
      if (tool) mode = 'mark';
      else if (hit && loose(hit)) { if (hit.id !== sel) select(hit.id); start(); began.mx = a.x0; began.my = a.y0; mode = 'drag'; take(item()!); }
      else if (isFit()) { if (Math.abs(dx) < Math.abs(dy)) { mode = 'done'; return; } mode = 'swipe'; frame.hidden = true; moving(); }
      else { mode = 'pan'; moving(); }
    }
    const mx = b ? (a.x + b.x) / 2 : a.x, my = b ? (a.y + b.y) / 2 : a.y, it = began.it;
    if (mode === 'swipe') { const d = a.x - a.x0, end = (d > 0 && doc.page === 0) || (d < 0 && doc.page === doc.pages.length - 1); deck = began.deck + (end ? d * 0.28 : d); draw(); }
    else if (mode === 'pan') {
      const soft = (n: number, l: number): number => l + (n - l) * 0.35, raw = { z: c0.z, x: c0.x + mx - began.mx, y: c0.y + my - began.my }, ok = legal(raw);
      v.cam = { z: c0.z, x: soft(raw.x, ok.x), y: soft(raw.y, ok.y) }; draw();
    } else if (mode === 'zoom' && b) {
      const f = fit(page()).z, want = c0.z * Math.hypot(a.x - b.x, a.y - b.y) / began.d, z = want < f ? f * (want / f) ** 0.4 : want > f * 9 ? f * 9 * (want / (f * 9)) ** 0.2 : want, c = zoomAt(c0, z, began.mx, began.my);
      v.cam = { z, x: c.x + mx - began.mx, y: c.y + my - began.my }; deck = 0; draw();
    } else if (mode === 'mark') marking([a.x0, a.y0], [a.x, a.y]);
    else if (held && it) {
      const z = c0.z, n = held.it;
      if (mode === 'drag') { n.x = it.x + (mx - began.mx) / z; n.y = it.y + (my - began.my) / z; centre(n, z); }
      else if (mode === 'pinch' && b) {
        const s = Math.hypot(a.x - b.x, a.y - b.y) / began.d, turn = ((Math.atan2(b.y - a.y, b.x - a.x) - began.a) * 180) / Math.PI;
        held.s = fair(it, s); n.r = square(it.r + turn);
        const w = ((n.r - it.r) * Math.PI) / 180, px = it.x - (began.mx - c0.x) / z, py = it.y - (began.my - c0.y) / z;
        n.x = (mx - c0.x) / z + (px * Math.cos(w) - py * Math.sin(w)) * held.s; n.y = (my - c0.y) / z + (px * Math.sin(w) + py * Math.cos(w)) * held.s;
      } else if (mode === 'turn') {
        const cx = c0.x + it.x * z, cy = c0.y + it.y * z, r0 = Math.hypot(a.x0 - cx, a.y0 - cy), turn = ((Math.atan2(a.y - cy, a.x - cx) - Math.atan2(a.y0 - cy, a.x0 - cx)) * 180) / Math.PI;
        held.s = fair(it, Math.hypot(a.x - cx, a.y - cy) / Math.max(12, r0)); n.r = square(it.r + turn);
      } else if (mode === 'wide' && it.t === 'text') {
        const w0 = (it.r * Math.PI) / 180, d = ((a.x - a.x0) * Math.cos(w0) + (a.y - a.y0) * Math.sin(w0)) / z, w = clamp(it.w + d, it.size * 2.5, page().w * 1.2);
        const t: P.TextPiece = { ...it, auto: false, w, align: it.align };
        dress(held.el, t, page());
        const hh = sizeOf(held.el).h;
        // The left side stays where it is.
        held.it = { ...anchored({ ...it, align: 'left' }, w, hh), auto: false, align: it.align } as P.TextPiece;
      }
      place(held.el, held.it, held.s); drawFrame();
    }
  }
  const fair = (it: P.Item, s: number): number => it.t === 'text' ? clamp(s, 4 / it.size, 260 / it.size) : clamp(s, 8 / Math.max(it.w, it.h), (page().w * 4) / it.w);
  function square(r: number): number { const n = P.settle(r), on = n % 90 === 0; if (on && !lines.r) feedback.tick(); lines.r = on; return n; }
  /** The middle of a piece sticks to the middle of the page. */
  function centre(n: P.Item, z: number): void {
    const p = page(), x = Math.abs(n.x - p.w / 2) * z < 6, y = Math.abs(n.y - p.h / 2) * z < 6;
    if (x) n.x = p.w / 2; if (y) n.y = p.h / 2;
    if ((x && !lines.x) || (y && !lines.y)) feedback.tick();
    lines.x = x; lines.y = y;
    const c = view().cam;
    guideX.style.transform = `translateX(${c.x + (p.w / 2) * c.z}px)`; guideY.style.transform = `translateY(${c.y + (p.h / 2) * c.z}px)`;
    guideX.classList.toggle('on', x); guideY.classList.toggle('on', y);
  }
  /** Lets go of the held piece. Only now is it laid out anew at its new size. */
  function drop(save = true): void {
    if (!held) return;
    const { it, s, el: n } = held;
    held = null; n.style.willChange = '';
    guideX.classList.remove('on'); guideY.classList.remove('on');
    let next = s === 1 ? it : P.scaled(it, s);
    // Text that broke its lines at the widest keeps those breaks when it grows.
    if (next.t === 'text' && next.auto && s !== 1 && (it.w >= widest(page()) - 1 || next.w > widest(page()))) next = { ...next, auto: false, w: next.w + 0.5 };
    put(next, s === 1 ? 'move' : 'all');
    if (save) commit();
  }
  /** The highlighter lies down on real words when the page has them, and is a free band on scans. */
  function marking(from: [number, number], to: [number, number]): void {
    const a = toPage(...from), b = toPage(...to), ws = store.data.settings.pdfSnap ? words.get(page().src) ?? [] : [], onto = ws.length ? P.markWords(ws, a, b) : [];
    const tall = page().w * 0.026, x = Math.min(a[0], b[0]), w = Math.max(1, Math.abs(a[0] - b[0])), box = Math.abs(a[1] - b[1]) > tall * 2;
    const rects: P.Rect[] = onto.length ? onto : [[x, box ? Math.min(a[1], b[1]) : a[1] - tall / 2, w, box ? Math.abs(a[1] - b[1]) : tall]];
    const mark = P.asMark(doc.next, tool!, tool === 'hl' ? last.hl : last.ul, rects), n = makeItem(id, mark, page());
    if (ghost) ghost.el.replaceWith(n); else view().layer.append(n);
    ghost = { el: n, mark };
  }
  function up(e: PointerEvent): void {
    const f = fingers.get(e.pointerId);
    if (!f) { if (mode === 'done' && !fingers.size) mode = null; return; }
    if (queued && e.type === 'pointerup') { move(); }
    fingers.delete(e.pointerId);
    const quick = Math.hypot(f.x - f.x0, f.y - f.y0) < 8 && e.timeStamp - f.t0 < 450 && e.type === 'pointerup';
    if (fingers.size) {
      // One of two fingers is lifted: the other carries on as if it had just come down.
      const rest1 = [...fingers.values()][0];
      rest1.x0 = rest1.x; rest1.y0 = rest1.y; rest1.t0 = 0; vx = vy = 0; seen = { x: rest1.x, y: rest1.y, t: e.timeStamp };
      if (mode === 'pinch') { drop(); start(); mode = 'drag'; take(item()!); } else if (mode === 'zoom') { start(); mode = 'pan'; }
      return;
    }
    const m = mode;
    mode = null;
    if (m === 'wait' && quick) tap(f);
    else if (m === 'done') { if (pressed && quick) gripTap(pressed); pressed = ''; }
    else if (m === 'mark' && ghost) { const g = ghost; ghost = null; g.el.remove(); if (e.type === 'pointerup') { add(g.mark); feedback.tick(); commit(); } }
    else if (m === 'swipe') { const d = deck, fast = Math.abs(vx) > 0.35; go(doc.page + (d < 0 && (d < -W * 0.28 || (fast && vx < 0)) ? 1 : d > 0 && (d > W * 0.28 || (fast && vx > 0)) ? -1 : 0), fast ? 240 : 300); }
    else if (m === 'pan' || m === 'zoom') settle(e.timeStamp);
    else if (held) drop();
  }
  function settle(now: number): void {
    const v = view(), c = v.cam, ok = legal(c);
    if (now - seen.t > 60) vx = vy = 0;
    // Pulled well past its edge, a zoomed page gives way to the next one.
    const past = c.x - ok.x;
    if (Math.abs(past) > 38 && Math.abs(vx) > Math.abs(vy) && doc.pages[doc.page - Math.sign(past)]) { go(doc.page - Math.sign(past)); return; }
    const speed = Math.hypot(vx, vy);
    if (speed > 0.15 && near(c, { ...ok, z: c.z })) { const k = 210 * Math.min(1, speed); glide(legal({ z: c.z, x: c.x + vx * k * 1.6, y: c.y + vy * k * 1.6 }), 620); }
    else if (near(c, ok)) { v.cam = ok; draw(); rest(); } else glide(ok, 260);
  }
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  function tap(f: Finger): void {
    const twice = performance.now() - tapped.t < 320 && Math.hypot(f.x - tapped.x, f.y - tapped.y) < 30;
    tapped = { t: twice ? 0 : performance.now(), x: f.x, y: f.y };
    if (tool) { const m = page().items.findLast((x) => x.t === 'mark' && inside(x, f.x, f.y, 3)); if (m) { feedback.tap(); remove(m.id); } return; }
    if (hit) {
      if (hit.id === sel && hit.t === 'text') writeText(); else select(hit.id);
      return;
    }
    if (sel !== null) { select(null); return; }
    if (twice) { const z = fit(page()).z; glide(isFit() ? legal(zoomAt(view().cam, z * 2.4, f.x, f.y)) : fit(page()), 320); }
  }
  function gripTap(g: string): void {
    const it = item();
    if (!it) return;
    feedback.tap();
    if (g === 'g-del') remove(it.id);
    else if (g === 'g-edit') writeText();
    else if (g === 'g-dup') duplicate();
  }
  // Keyboard, switch and screen reader users press the grips without a pointer.
  frame.addEventListener('click', (e) => { if (e.detail === 0) gripTap((e.target as Element).closest<HTMLElement>('[data-grip]')?.dataset.grip ?? ''); });
  function duplicate(): void {
    const it = item();
    if (!it) return;
    const copy = { ...structuredClone(it), id: doc.next, x: it.x + 14 / view().cam.z, y: it.y + 14 / view().cam.z };
    add(copy); commit(); select(copy.id);
  }
  function order(by: 'front' | 'behind'): void {
    const p = page(), it = item();
    if (!it) return;
    p.items = p.items.filter((x) => x !== it);
    if (by === 'front') p.items.push(it); else p.items.unshift(it);
    const v = view(), n = v.els.get(it.id)!;
    if (by === 'front') v.layer.append(n); else v.layer.prepend(n);
    commit();
  }

  /* ---- Adding things ---- */
  /** The middle of what is in sight, or a little lower where something already lies. */
  const middle = (): [number, number] => {
    const [mx, my] = toPage(W / 2, H * 0.42), p = page(), x = clamp(mx, p.w * 0.1, p.w * 0.9);
    let y = clamp(my, p.h * 0.06, p.h * 0.94);
    while (y < p.h * 0.9 && p.items.some((i) => i.t !== 'mark' && Math.abs(i.x - x) < 14 && Math.abs(i.y - y) < 14)) y += 34;
    return [x, y];
  };
  function newText(): void {
    setTool(null); select(null, false);
    const p = page(), [x, y] = middle(), size = Math.round(Math.min(p.w, p.h) / 595 * 18);
    const it: P.TextPiece = { ...last.text, size, id: doc.next, t: 'text', text: '', auto: true, x, y, w: 1, h: size * 1.3, r: 0 };
    const n = add(it);
    n.firstElementChild!.classList.add('blank');
    sel = it.id;
    writeText(true); typed();
  }
  function newPicture(name: string, size: string): void {
    const [pw, ph] = size.split('x').map(Number), p = page(), [x, y] = middle(), k = Math.min((p.w * 0.6) / pw, (p.h * 0.45) / ph);
    const it: P.ImagePiece = { id: doc.next, t: 'img', src: name, o: 1, x, y, w: pw * k, h: ph * k, r: 0 }, n = add(it), t = n.style.transform;
    commit(); select(it.id);
    animate(n, [{ transform: `${t} scale(.8)`, opacity: 0 }, { transform: t, opacity: 1 }], { ease: EASE.pop, fill: 'none' });
  }
  /** Takes the background out of the picture that is taken. A picture that was cut out before is opened with its original. */
  function cutOut(): void {
    const it = item(), at = page().id;
    if (it?.t !== 'img') return;
    openCutter(id, it.from?.src ?? it.src, (c) => { if (gone || page().id !== at) return; const now = item(it.id); if (now?.t !== 'img') return; put(P.swapCut(now, c.name, c.recipe)); commit(); }, it.from);
  }
  /** Signatures and logos that were cut out before come first. Without any, the phone's own picker opens at once. */
  async function addPicture(): Promise<void> {
    select(null);
    const all = await cuts();
    if (gone) return;
    if (!all.length) { pickImage(id); return; }
    openSheet('Add an image', (close) => {
      const grid = h('div', { class: 'cuts-grid' }, all.map(([name, w, hh]) => { const cell = h('div', { class: 'cuts-item' }, h('button', { class: 'cuts-pic', 'aria-label': 'Use this cut-out again', on: { click: () => { feedback.tap(); close(); if (useCut(id, name)) newPicture(name, `${w}x${hh}`); } } }, h('img', { src: imageUrl('cuts', name), alt: '', draggable: 'false' })), h('button', { class: 'cuts-del', 'aria-label': 'Remove from this list', on: { click: () => { feedback.tap(); dropCut(name); cell.remove(); } } }, icon('close'))); return cell; }));
      return [h('p', { class: 'sheet-text' }, 'Your cut-outs, ready to use again'), grid, h('button', { class: 'cta ed-cta', on: { click: () => { feedback.tap(); close(); pickImage(id); } } }, 'Choose from gallery')];
    });
  }
  function setTool(t: Tool): void { if (tool === t) return; tool = t; stage.classList.toggle('inks', !!t); if (t) { select(null, false); loadWords(); } showDock(); drawFrame(); }
  function blank(after = doc.page): void {
    if (editing) finishText();
    select(null, false); halt(); deck = 0;
    const src = doc.page;
    doc = P.addBlank(doc, after); doc.page = src;
    clearViews(); show(); commit(); strip();
    go(after + 1, 380);
    toast('Blank page added');
  }
  function dropPage(at: number): void {
    select(null, false); halt(); deck = 0;
    doc = P.dropPage(doc, at);
    clearViews(); show(); commit(); strip(); markStrip(false);
    toast('Page deleted', { label: 'Undo', run: () => step(-1) });
  }

  /* ---- The dock: pages and tools, or what the taken piece can do ---- */
  const rail = h('div', { class: 'ed-rail' });
  sortable(rail, (from, to) => reorder(from, to));
  function reorder(from: number, to: number, quiet = false): void {
    select(null, false); halt(); deck = 0;
    doc = P.movePage(doc, from, to);
    show(); commit(); strip(); markStrip(false);
    if (!quiet) toast(`Page ${from + 1} is now page ${to + 1}`, { label: 'Undo', run: () => step(-1) }, 4000);
  }
  let thumbs: HTMLElement[] = [];
  const seenThumbs = new IntersectionObserver((all) => { for (const e of all) if (e.isIntersecting) { seenThumbs.unobserve(e.target); fillThumb(e.target as HTMLElement); } }, { root: rail, rootMargin: '0px 160px' });
  function mini(p: P.Page, height: number): HTMLElement {
    const k = height / p.h, sheet = h('span', { class: 'mini', style: { width: `${p.w * k}px`, height: `${height}px` } });
    sheet.dataset.k = String(k);
    return sheet;
  }
  function fillMini(sheet: HTMLElement, p: P.Page): void {
    const k = Number(sheet.dataset.k), art = sheet.querySelector('img.mini-art') ?? (p.src >= 0 ? h('img', { class: 'mini-art', src: pageUrl(id, p.src, k * 2), alt: '', decoding: 'async', draggable: 'false' }) : '');
    sheet.replaceChildren(art, h('span', { class: 'mini-in', style: { width: `${p.w}px`, height: `${p.h}px`, transform: `scale(${k})` } }, p.items.map((it) => makeItem(id, it, p))));
  }
  function fillThumb(t: HTMLElement): void { const p = doc.pages[thumbs.indexOf(t)]; if (p) fillMini(t.firstElementChild as HTMLElement, p); }
  const thumb = (i: number): void => { const t = thumbs[i]; if (t?.firstElementChild?.childElementCount) fillThumb(t); };
  function strip(): void {
    seenThumbs.disconnect();
    thumbs = doc.pages.map((p, i) => h('button', { class: 'ed-thumb', 'aria-label': `Page ${i + 1}`, on: { click: () => { if (i === doc.page) { feedback.tap(); pagesSheet(); } else go(i); } } }, mini(p, 54), h('small', null, i + 1)));
    rail.replaceChildren(...thumbs);
    for (const t of thumbs) seenThumbs.observe(t);
    markStrip(false);
  }
  let marked: HTMLElement | null = null, stopRail: (() => void) | null = null;
  rail.addEventListener('pointerdown', () => { stopRail?.(); stopRail = null; });
  function markStrip(smooth: boolean): void {
    marked?.removeAttribute('aria-current');
    marked = thumbs[doc.page] ?? null;
    marked?.setAttribute('aria-current', 'page');
    stopRail?.(); stopRail = null;
    if (!marked || !rail.isConnected) return;
    const from = rail.scrollLeft, to = clamp(marked.offsetLeft - (rail.clientWidth - marked.offsetWidth) / 2, 0, rail.scrollWidth - rail.clientWidth), t0 = performance.now();
    if (!smooth || Math.abs(to - from) > 1500) { rail.scrollLeft = to; return; }
    // Moved by hand: the browser's own smooth scrolling swallows a tap that lands while it still runs.
    stopRail = frames(() => { const t = Math.min(1, (performance.now() - t0) / 280); rail.scrollLeft = from + (to - from) * (1 - (1 - t) ** 3); return t < 1; });
  }
  const swatches = (all: (string | null)[], now: () => string | null, choose: (c: string | null) => void): HTMLElement => {
    const row = h('div', { class: 'ed-row swatches' }, all.map((c) => h('button', { class: `swatch${c ? '' : ' none'}`, style: { '--c': c ?? '#fff' }, 'aria-label': c ? cap(COLOR_NAMES[c] ?? 'colour') : 'None', 'aria-pressed': String(c === now()), on: { click: (e) => { feedback.tick(); choose(c); row.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false'); (e.currentTarget as HTMLElement).setAttribute('aria-pressed', 'true'); } } })));
    return row;
  };
  const toggle = (name: string, ic: Icon, on: boolean, run: (b: boolean) => void): HTMLElement => { const b = h('button', { class: 'ed-key', 'aria-label': name, 'aria-pressed': String(on), on: { click: () => { feedback.tick(); const now = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(now)); run(now); } } }, icon(ic)); return b; };
  const doneB = (run: () => void): HTMLElement => h('button', { class: 'ed-done', 'aria-label': 'Done', on: { click: () => { feedback.tap(); run(); } } }, icon('check'));
  /** A button that repeats while it is held. */
  function repeat(name: string, text: string, run: () => void, end: () => void): HTMLElement {
    let t = 0, n = 0;
    const stop = (): void => { if (!t) return; clearTimeout(t); t = 0; end(); }, again = (): void => { run(); t = window.setTimeout(again, n++ ? 70 : 380); };
    return h('button', { class: 'ed-key', 'aria-label': name, on: { pointerdown: () => { n = 0; feedback.tick(); again(); }, pointerup: stop, pointercancel: stop, pointerleave: stop, click: (e) => { if (e.detail === 0) { run(); end(); } } } }, text);
  }
  function textDock(it: P.TextPiece): HTMLElement[] {
    const size = h('output', { class: 'ed-size', 'aria-label': 'Text size' }, Math.round(it.size)), shelf = h('div', { class: 'ed-shelf' });
    const bigger = (by: number): void => { const t = item(); if (t?.t !== 'text') return; const s = clamp(Math.round(t.size) + by, 4, 260); size.textContent = String(s); restyle({ size: s }, false); }, now = (): P.TextPiece => item() as P.TextPiece;
    const aligns: P.Align[] = ['left', 'center', 'right'], alignIcon = { left: 'alignLeft', center: 'alignCenter', right: 'alignRight' } as const;
    const align = h('button', { class: 'ed-key', 'aria-label': 'Alignment', on: { click: () => { feedback.tick(); const n = aligns[(aligns.indexOf(now().align) + 1) % 3]; restyle({ align: n }); align.replaceChildren(icon(alignIcon[n])); } } }, icon(alignIcon[it.align]));
    const tabs = (['color', 'bg', 'font'] as const).map((k) => h('button', { class: `ed-tab tab-${k}`, 'aria-label': { color: 'Text colour', bg: 'Highlight', font: 'Font' }[k], 'aria-pressed': String(last.shelf === k), on: { click: () => { feedback.tick(); last.shelf = k; tabs.forEach((t) => t.setAttribute('aria-pressed', String(t.classList.contains(`tab-${k}`)))); fillShelf(); } } }, k === 'bg' ? icon('marker') : k === 'font' ? 'Aa' : h('i')));
    const fillShelf = (): void => {
      shelf.replaceChildren(last.shelf === 'color' ? swatches(INKS, () => now().color, (c) => restyle({ color: c! })) : last.shelf === 'bg' ? swatches([null, ...LIGHTS], () => now().bg, (c) => restyle({ bg: c }))
        : h('div', { class: 'ed-row fonts' }, FONTS.map((f) => h('button', { class: 'ed-font', style: { 'font-family': fontCss(f.css) }, 'aria-pressed': String(now().font === f.css), on: { click: (e) => { feedback.tick(); restyle({ font: f.css }); shelf.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false'); (e.currentTarget as HTMLElement).setAttribute('aria-pressed', 'true'); } } }, f.name))));
    };
    fillShelf();
    return [h('div', { class: 'ed-row keys' }, toggle('Bold', 'boldB', it.b, (b) => restyle({ b })), toggle('Italic', 'slant', it.i, (i) => restyle({ i })), toggle('Underline', 'under', it.u, (u) => restyle({ u })), align,
      h('span', { class: 'ed-sizes' }, repeat('Smaller', '−', () => bigger(-1), () => { if (!editing) commit(); }), size, repeat('Larger', '+', () => bigger(1), () => { if (!editing) commit(); })), doneB(() => (editing ? finishText() : select(null)))),
    h('div', { class: 'ed-row' }, h('div', { class: 'ed-tabs' }, tabs), shelf)];
  }
  const act = (name: string, ic: Icon, run: () => void): HTMLElement => btn(name, ic, run, 'ed-act', name);
  function imageDock(it: P.ImagePiece): HTMLElement[] {
    const fade = h('input', { type: 'range', class: 'ed-fade', min: 10, max: 100, value: Math.round(it.o * 100), 'aria-label': 'Opacity' });
    const paint = (): void => fade.style.setProperty('--at', `${((Number(fade.value) - 10) / 90) * 100}%`);
    paint();
    fade.addEventListener('input', () => { const t = item(); if (t?.t !== 'img') return; t.o = Number(fade.value) / 100; view().els.get(t.id)!.style.opacity = String(t.o); paint(); });
    fade.addEventListener('change', () => commit());
    return [h('div', { class: 'ed-row' }, h('span', { class: 'ed-label' }, 'Opacity'), fade, doneB(() => select(null))),
      h('div', { class: 'ed-row acts' }, btn('Cut out', 'scissors', cutOut, 'ed-act lead', 'Cut out'), act('Turn', 'turn90', () => { const t = item(); if (t) { put({ ...t, r: P.settle(Math.round((t.r + 90) / 90) * 90) }, 'move'); commit(); } }),
        act('Fill page', 'fill', () => { const t = item(), p = page(); if (!t) return; const side = Math.round(t.r / 90) % 2 !== 0, w = side ? t.h : t.w, hh = side ? t.w : t.h; put({ ...P.scaled(t, Math.min(p.w / w, p.h / hh)), x: p.w / 2, y: p.h / 2, r: Math.round(t.r / 90) * 90 }); commit(); }),
        act('In front', 'front', () => order('front')), act('Behind', 'behind', () => order('behind')), act('Delete', 'trash', () => remove(sel!)))];
  }
  function markDock(it: P.MarkPiece): HTMLElement[] {
    return [h('div', { class: 'ed-row' }, swatches(it.k === 'hl' ? LIGHTS : LINES, () => it.color, (c) => { const t = item(); if (t?.t === 'mark') { last[t.k] = c!; keepStyle(); put({ ...t, color: c! }); commit(); } }), doneB(() => select(null))),
      h('div', { class: 'ed-row acts' }, act('Duplicate', 'copy', duplicate), act('In front', 'front', () => order('front')), act('Behind', 'behind', () => order('behind')), act('Delete', 'trash', () => remove(sel!)))];
  }
  function toolDock(t: 'hl' | 'ul'): HTMLElement[] {
    return [h('div', { class: 'ed-row' }, swatches(t === 'hl' ? LIGHTS : LINES, () => last[t], (c) => { last[t] = c!; keepStyle(); }), doneB(() => setTool(null))),
      h('p', { class: 'ed-hint' }, h('b', null, t === 'hl' ? 'Swipe over words to highlight them.' : 'Swipe over words to underline them.'), h('span', null, 'Tap a mark to remove it. Two fingers zoom.'))];
  }
  const toolB = (name: string, ic: Icon, run: () => void): HTMLElement => btn(name, ic, run, 'ed-tool', name);
  const home = [rail, h('div', { class: 'ed-tools' }, toolB('Text', 'words', newText), toolB('Image', 'picture', () => void addPicture()), toolB('Highlight', 'marker', () => setTool('hl')), toolB('Underline', 'under', () => setTool('ul')), toolB('Blank page', 'sheetAdd', () => blank()))];
  let docked = '';
  function showDock(): void {
    const it = item(), key = tool ?? (it ? it.t + it.id : 'home');
    if (key === docked) return;
    docked = key;
    dock.dataset.kind = tool ? 'tool' : it ? it.t : 'home';
    dock.replaceChildren(...(tool ? toolDock(tool) : !it ? home : it.t === 'text' ? textDock(it) : it.t === 'img' ? imageDock(it) : markDock(it)));
    if (key === 'home') { thumb(doc.page); markStrip(false); }
    animate(dock, [{ opacity: 0.2 }, { opacity: 1 }], { duration: 160, fill: 'none' });
  }

  /* ---- Sheets ---- */
  const field = (): HTMLInputElement => h('input', { class: 'ed-field', type: 'text', value: doc.name, maxlength: 90, 'aria-label': 'Name', enterkeyhint: 'done', autocomplete: 'off', spellcheck: 'false' });
  function rename(to: string): void { const name = to.trim(); if (!name || name === doc.name) return; doc = { ...doc, name }; nameB.firstElementChild!.textContent = name; unsaved = true; write(); }
  function renameSheet(): void {
    if (editing) finishText();
    const f = field();
    const s = openSheet('Rename', (close) => { f.addEventListener('keydown', (e) => { if (e.key === 'Enter') close(); }); return [f, h('button', { class: 'cta ed-cta', on: { click: () => { feedback.tap(); close(); } } }, 'Done')]; }, () => { rename(f.value); f.blur(); });
    void s; f.focus({ preventScroll: true }); f.select();
  }
  let saving: { say: (t: string) => void; done: (address: string, where: string) => void; fail: () => void; sheet: Sheet } | null = null;
  function saveSheet(): void {
    if (editing) finishText();
    write();
    const f = field(), bead = new Bead('calm'), body = h('div', { class: 'save-body' });
    const run = (share: boolean): void => {
      rename(f.value); f.blur();
      const say = h('p', { class: 'sheet-text', role: 'status' }, 'Writing your PDF');
      body.replaceChildren(h('div', { class: 'save-busy' }, bead.el, say, h('i', { class: 'save-line' })));
      bead.mood('thinking');
      saving = { sheet, say: (t) => { say.textContent = t; }, fail: () => { bead.mood('calm'); ask(); },
        done: (address, where) => { bead.mood('proud'); body.replaceChildren(h('div', { class: 'save-busy' }, bead.el, h('p', { class: 'sheet-text' }, where ? `${doc.name}.pdf is in your ${where}.` : `${doc.name}.pdf is saved.`)), h('button', { class: 'cta ed-cta', on: { click: () => { feedback.tap(); viewSaved(address); } } }, 'Open it'), h('button', { class: 'cta quiet', on: { click: () => { feedback.tap(); sheet.close(); } } }, 'Keep editing')); bead.hop(); feedback.finish(); } };
      // One picture of the screen first, so the tap is answered before the work starts.
      requestAnimationFrame(() => setTimeout(() => exportDoc(id, exportJob(id, doc), share)));
    };
    const ask = (): void => body.replaceChildren(f, h('button', { class: 'cta ed-cta', on: { click: () => { feedback.tap(); run(false); } } }, 'Save to phone'), h('button', { class: 'cta quiet', on: { click: () => { feedback.tap(); run(true); } } }, 'Share'), h('button', { class: 'cta quiet', on: { click: () => { feedback.tap(); rename(f.value); sheet.close(); squeezeSheet(id, doc); } } }, 'Compress'));
    ask();
    const sheet = openSheet('Save PDF', () => [body], () => { rename(f.value); saving = null; });
  }
  function pagesSheet(): void {
    if (editing) finishText();
    const n = doc.page + 1;
    openSheet(`Page ${n} of ${doc.pages.length}`, (close) => {
      const grid = h('div', { class: 'pages-grid' }), look = new IntersectionObserver((all) => { for (const e of all) if (e.isIntersecting) { look.unobserve(e.target); fillMini(e.target.firstElementChild as HTMLElement, doc.pages[Number((e.target as HTMLElement).dataset.i)]); } }, { root: grid, rootMargin: '120px 0px' });
      const lay = (): void => { grid.replaceChildren();
        doc.pages.forEach((p, i) => { const b = h('button', { class: 'ed-thumb', 'data-i': i, 'aria-label': `Page ${i + 1}`, 'aria-current': i === doc.page ? 'page' : undefined, on: { click: () => { close(); go(i); } } }, mini(p, Math.min(96, (76 * p.h) / p.w)), h('small', null, i + 1)); grid.append(b); look.observe(b); });
      };
      lay();
      sortable(grid, (from, to) => { const at = grid.scrollTop; reorder(from, to, true); lay(); grid.scrollTop = at; grid.closest('.sheet')!.querySelector('h2')!.textContent = `Page ${doc.page + 1} of ${doc.pages.length}`; });
      requestAnimationFrame(() => { const now = grid.children[doc.page] as HTMLElement; grid.scrollTop = now.offsetTop - grid.clientHeight / 2 + now.offsetHeight / 2; });
      return [doc.pages.length > 1 && h('p', { class: 'sheet-text' }, 'Hold a page and drag it to move it.'), grid, h('div', { class: 'pages-acts' }, btn('', 'sheetAdd', () => { close(); blank(); }, 'ed-wide', 'Blank page after this'), doc.pages.length > 1 && btn('', 'trash', () => { close(); dropPage(doc.page); }, 'ed-wide red', 'Delete this page'))].filter(Boolean) as HTMLElement[];
    });
  }

  /* ---- Life ---- */
  const unhear = onPdf((what, a, b) => {
    if (what === 'image' && ready) { busy.hidden = true; newPicture(a, b); }
    else if (what === 'busy') { if (saving) saving.say(b ? `Writing your PDF, ${b} done` : 'Writing your PDF'); else { busy.textContent = a; busy.hidden = false; } }
    else if (what === 'saved') { if (saving) saving.done(a, b); }
    else if (what === 'shared') saving?.sheet.close();
    else if (what === 'idle') { busy.hidden = true; saving?.fail(); }
    else if (what === 'error') { busy.hidden = true; saving?.fail(); toast(a); }
  });
  const busy = h('div', { class: 'ed-busy', role: 'status', hidden: true });
  stage.append(busy);
  /** The keyboard makes the stage shorter. The paper then stays as large as it is. */
  const sized = new ResizeObserver(() => {
    const w = stage.clientWidth, hh = stage.clientHeight;
    if (!w || !hh || (w === W && hh === H)) return;
    const first = !W, wide = w !== W, atFit = !first && views.size > 0 && isFit(), was = H;
    W = w; H = hh;
    if (!ready) return;
    if (first) { show(); rest(); return; }
    if (editing) {
      if (hh < editing.tall - 90) editing.low = true;
      // The keyboard was put away with its own key: writing is over.
      else if (editing.low && hh > was) { finishText(); return; }
      const it = item(); if (it) lookAt(it, view().cam.z);
      return;
    }
    if (document.activeElement?.classList.contains('ed-field') && !wide) return;
    for (const v of views.values()) if (v !== view()) v.cam = fit(v.page);
    view().cam = atFit ? fit(page()) : legal(view().cam); if (!fingers.size) deck = 0; draw(); rest();
  });
  const hidden = (): void => { if (document.hidden) write(); };
  document.addEventListener('visibilitychange', hidden);
  addEventListener('pagehide', write);

  void openDoc(id).then((d) => {
    if (gone) return;
    if (!d) { setOpen(null); toast('This PDF is no longer here.'); back(); return; }
    doc = d; steps = new P.Steps(snap()); ready = true;
    nameB.firstElementChild!.textContent = d.name;
    W = stage.clientWidth; H = stage.clientHeight;
    shownSteps(); show(); strip(); showDock(); rest();
    animate(paper, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'none' });
    keepDoc(id, doc, false);
  });
  setOpen(id);
  return {
    el,
    enter: () => { sized.observe(stage); requestAnimationFrame(() => { if (ready) markStrip(false); }); },
    back: () => { if (editing) { finishText(); return true; } if (tool) { setTool(null); return true; } if (sel !== null) { select(null); return true; } return false; },
    leave: () => { if (editing) finishText(); gone = true; write(); halt(); clearTimeout(resting); sized.disconnect(); seenThumbs.disconnect(); unhear(); stopRail?.(); document.removeEventListener('visibilitychange', hidden); removeEventListener('pagehide', write); setOpen(null); closeDoc(); },
  };
}
