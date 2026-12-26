import type { Ask, Img, Kind } from '../core/cutout.ts';
import { filled } from '../core/cutout.ts';
import type { Rect } from '../core/pdf.ts';
import { blockBack } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { findSubject, imageUrl, onPdf, saveCut, subjectMask } from '../services/pdf.ts';
import { store } from '../services/store.ts';
import { h } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { animate, clamp, EASE } from '../ui/motion.ts';
import { covers, toast } from '../ui/sheet.ts';
import code from 'worker:src/cutter.worker.ts';

/** One pull with the eraser or the brush that brings back. Places and sizes are 0 to 1 across the picture. */
interface Stroke { back: boolean; size: number; at: [number, number][] }
/** How a cut-out was made, so it can be opened and changed again. */
export interface Recipe { src: string; box: Rect; kind: Kind; keep: number; ink: string | null; inside: boolean; taps: [number, number][]; strokes: Stroke[] }
export interface CutOut { name: string; w: number; h: number; recipe: Recipe }
const INKS = [null, '#111111', '#1b3fc4', '#c81e2b', '#0a7a3e', '#ffffff'], INK_NAMES = ['Original colour', 'Black', 'Blue', 'Red', 'Green', 'White'];
const KINDS: [Kind, string, 'sign' | 'shapes' | 'person'][] = [['ink', 'Signature', 'sign'], ['logo', 'Logo', 'shapes'], ['photo', 'Photo', 'person']];
const BACKS = ['checks', 'white', 'dark', 'bright'];
const MOST = 2200, QUICK = 720;

/** The screen that takes the background out of a picture. It lies over whatever is open. */
export function openCutter(id: string, src: string, done: (c: CutOut) => void, again?: Recipe, label = 'Done'): void {
  let W = 0, H = 0, kind: Kind = again?.kind ?? 'ink', keep = again?.keep ?? 0.5, ink = again?.ink ?? null, inside = again?.inside ?? false, taps = again?.taps ?? [], strokes: Stroke[] = again?.strokes ?? [];
  let tool: 'erase' | 'back' | null = null, brush = 26, backdrop = 0, closed = false, ready = false, mask: Ask['mask'] = null, finding: 'no' | 'busy' | 'failed' = 'no', wantPhoto = false;
  /** What was done, in order, so it can be undone: settings are not part of it. */
  const done1: ('stroke' | 'tap')[] = [...strokes.map(() => 'stroke' as const), ...taps.map(() => 'tap' as const)];
  /** `read`: kept in plain memory, because its pixels are taken out again. */
  const make = (read = false): [HTMLCanvasElement, CanvasRenderingContext2D] => { const c = document.createElement('canvas'); return [c, c.getContext('2d', { willReadFrequently: read })!]; };
  const [orig, og] = make(true), [auto, ag] = make(), [more, mg] = make(), [view, vg] = make(), [step, sg] = make(true);
  let hasMore = false;

  /* ---- The worker ---- */
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), worker = new Worker(url);
  let no = 0, busyNo = 0, next: { ask: Ask; quick: boolean } | null = null, after = false, fresh = false, empty = false;
  const waiting = new Map<number, (m: { kind?: Kind; img?: Img; quick?: boolean; empty?: boolean }) => void>();
  worker.onmessage = (e) => { const f = waiting.get(e.data.no); waiting.delete(e.data.no); f?.(e.data); };
  worker.onerror = () => { toast('This picture couldn’t be cut out.'); close(); };
  const send = (m: object, back: Transferable[] = []): Promise<{ kind?: Kind; img?: Img; quick?: boolean; empty?: boolean }> => new Promise((r) => { waiting.set(++no, r); worker.postMessage({ ...m, no }, back); });
  const ask = (): Ask => ({ kind, keep, ink, inside, taps, mask });
  /** Only the newest wish counts. While one is worked on, later ones replace each other. A small, quick version always comes first; the real one follows unless `quick` says that more changes are on their way. */
  function cut(quick = false): void {
    if (!ready || (kind === 'photo' && !mask)) return;
    next = { ask: ask(), quick: true }; after = !quick; fresh = false;
    if (!busyNo) void run();
  }
  async function run(): Promise<void> {
    while (next && !closed) {
      const n = next; next = null; busyNo = 1; spin(!n.quick);
      const m = await send({ ask: n.ask, quick: n.quick });
      busyNo = 0;
      if (closed) return;
      const img = m.img!;
      step.width = img.w; step.height = img.h; sg.putImageData(new ImageData(img.d as Uint8ClampedArray<ArrayBuffer>, img.w, img.h), 0, 0);
      ag.clearRect(0, 0, W, H); ag.imageSmoothingQuality = 'high'; ag.drawImage(step, 0, 0, W, H);
      if (!next && after) { after = false; next = { ask: ask(), quick: false }; }
      empty = !!m.empty; hasMore = false; fresh = !n.quick && !next;
      paint();
    }
    spin(false);
  }
  /** What the bring-back brush paints with: for ink, a cut that keeps nearly everything; otherwise the picture itself. */
  async function prepareMore(): Promise<void> {
    if (hasMore) return;
    hasMore = true;
    mg.globalCompositeOperation = 'copy'; mg.drawImage(orig, 0, 0);
    if (kind !== 'ink') return;
    const m = await send({ ask: { ...ask(), keep: 1 }, quick: false });
    if (closed || !m.img) return;
    mg.globalCompositeOperation = 'source-over'; mg.putImageData(new ImageData(m.img.d as Uint8ClampedArray<ArrayBuffer>, W, H), 0, 0); paint();
  }

  /* ---- Drawing ---- */
  function lay(g: CanvasRenderingContext2D, s: Stroke, from = 0): void {
    g.save();
    g.lineCap = g.lineJoin = 'round'; g.lineWidth = s.size * W;
    if (s.back) { g.globalCompositeOperation = 'source-over'; g.strokeStyle = g.createPattern(more, 'no-repeat')!; } else g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    const p = s.at.slice(Math.max(0, from - 1));
    p.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H)));
    if (p.length === 1) g.lineTo(p[0][0] * W + 0.01, p[0][1] * H);
    g.stroke(); g.restore();
  }
  function paint(): void {
    vg.globalCompositeOperation = 'copy'; vg.drawImage(auto, 0, 0); vg.globalCompositeOperation = 'source-over';
    if (strokes.some((s) => s.back) && !hasMore) void prepareMore();
    for (const s of strokes) lay(vg, s);
    undoB.disabled = !done1.length;
  }

  /* ---- The parts of the screen ---- */
  const btn = (name: string, ic: Parameters<typeof icon>[0] | null, run: () => void, cls = '', text = ''): HTMLButtonElement => h('button', { class: cls, 'aria-label': text ? undefined : name, on: { click: () => { feedback.tap(); run(); } } }, ic && icon(ic), text && h('span', null, text));
  view.className = 'cut-pic'; orig.className = 'cut-pic cut-orig';
  const table = h('div', { class: 'cut-table' }, view, orig), lens = h('canvas', { class: 'cut-lens', width: 240, height: 240 }), dot = h('i', { class: 'cut-dot' }), note = h('div', { class: 'cut-note', role: 'status', hidden: true }), wheel = h('i', { class: 'cut-spin', hidden: true });
  const stage = h('div', { class: 'cut-stage' }, table, dot, lens, wheel, note);
  const go = btn(label, null, () => void finish(), 'ed-save', label);
  const kinds = KINDS.map(([k, name, ic]) => h('button', { class: 'cut-kind', 'aria-pressed': 'false', on: { click: () => { feedback.tick(); choose(k); } } }, icon(ic), h('span', null, name)));
  const slide = h('input', { type: 'range', class: 'ed-fade', min: 0, max: 100, 'aria-label': 'Amount' }), slideName = h('span', { class: 'ed-label' });
  const extra = h('div', { class: 'cut-extra' }), eraseB = btn('Erase', 'eraser', () => take('erase'), 'ed-tool', 'Erase'), backB = btn('Bring back', 'brush', () => take('back'), 'ed-tool', 'Bring back'), undoB = btn('Undo', 'undo', undo, 'ed-tool', 'Undo');
  const lookB = btn('Backdrop', 'half', () => { backdrop = (backdrop + 1) % BACKS.length; stage.dataset.back = BACKS[backdrop]; }, 'ed-tool', 'Backdrop'), seeB = h('button', { class: 'ed-tool' }, icon('eye'), h('span', null, 'Original'));
  const el = h('section', { class: 'cutter', role: 'dialog', 'aria-label': 'Remove background' }, h('header', { class: 'ed-top' }, btn('Cancel', 'close', () => close(), 'bare'), h('b', { class: 'cut-title' }, 'Remove background'), go), stage,
    h('footer', { class: 'cut-dock' }, h('div', { class: 'cut-kinds', role: 'group', 'aria-label': 'What it is' }, kinds), h('div', { class: 'ed-row cut-slide' }, slideName, slide), extra, h('div', { class: 'ed-tools' }, eraseB, backB, undoB, lookB, seeB)));
  stage.dataset.back = BACKS[0];
  for (const t of ['pointerdown', 'keydown'] as const) seeB.addEventListener(t, (e) => { if (t === 'keydown' && (e as KeyboardEvent).key !== ' ') return; feedback.tick(); stage.classList.add('compare'); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave', 'keyup'] as const) seeB.addEventListener(t, () => stage.classList.remove('compare'));
  let spinT = 0;
  const spin = (on: boolean): void => { clearTimeout(spinT); if (on) spinT = window.setTimeout(() => { wheel.hidden = false; }, 260); else wheel.hidden = true; };
  const say = (t: string): void => { note.textContent = t; note.hidden = !t; };

  function showSlide(): void {
    const paintAt = (): void => slide.style.setProperty('--at', `${slide.value}%`);
    slideName.textContent = tool ? 'Brush' : 'Keep';
    slide.value = String(Math.round(tool ? ((brush - 6) / 84) * 100 : keep * 100)); paintAt();
    slide.oninput = () => { paintAt(); if (tool) { brush = 6 + (Number(slide.value) / 100) * 84; ring(stage.clientWidth / 2, stage.clientHeight / 2, true); } else { keep = Number(slide.value) / 100; cut(true); } };
    slide.onchange = () => { if (tool) dot.classList.remove('on'); else cut(); };
  }
  function showExtra(): void {
    kinds.forEach((b, i) => b.setAttribute('aria-pressed', String(KINDS[i][0] === kind)));
    eraseB.setAttribute('aria-pressed', String(tool === 'erase')); backB.setAttribute('aria-pressed', String(tool === 'back'));
    undoB.disabled = !done1.length;
    slide.disabled = !tool && kind === 'photo' && !mask;
    const hint = (t: string): HTMLElement => h('p', { class: 'cut-hint' }, t);
    if (tool) extra.replaceChildren(hint(tool === 'erase' ? 'Rub out what should not be there. Two fingers zoom in.' : 'Paint over what is missing. Two fingers zoom in.'));
    else if (kind === 'ink') extra.replaceChildren(h('div', { class: 'ed-row swatches' }, INKS.map((c, i) => h('button', { class: `swatch${c ? '' : ' own'}`, style: { '--c': c ?? '#fff' }, 'aria-label': INK_NAMES[i], 'aria-pressed': String(c === ink), on: { click: () => { feedback.tick(); ink = c; showExtra(); cut(); } } }))));
    else if (kind === 'logo') { const b = h('button', { class: 'cut-toggle', 'aria-pressed': String(inside), on: { click: () => { feedback.tick(); inside = !inside; showExtra(); cut(); } } }, h('i', null, icon('check')), h('span', null, 'Clear it inside too')); extra.replaceChildren(b, hint('Tap any colour to remove it')); }
    else extra.replaceChildren(hint(finding === 'failed' ? 'Use the brushes, or try Logo.' : 'Finds people, animals and things.'));
    showSlide();
  }
  function take(t: 'erase' | 'back'): void { tool = tool === t ? null : t; if (tool === 'back') void prepareMore(); showExtra(); }
  function choose(k: Kind): void {
    if (k === kind && !tool && finding !== 'failed') return;
    if (k !== kind) keep = 0.5;
    tool = null; kind = k; say('');
    showExtra();
    if (k === 'photo' && !mask) { find(); return; }
    cut();
  }
  function undo(): void {
    const w = done1.pop();
    if (w === 'stroke') { strokes = strokes.slice(0, -1); paint(); } else if (w === 'tap') { taps = taps.slice(0, -1); cut(); undoB.disabled = !done1.length; }
  }
  /** Photos: the phone's own model finds the subject. */
  function find(): void {
    wantPhoto = true;
    ag.globalCompositeOperation = 'copy'; ag.drawImage(orig, 0, 0); ag.globalCompositeOperation = 'source-over'; paint();
    if (finding === 'busy') return;
    finding = 'busy'; spin(true); say('Looking for the subject'); showExtra(); findSubject(id, src);
  }
  const unhear = onPdf((what, a, b) => {
    if (what !== 'subject') return;
    if (a === 'loading') { say('Getting photo mode ready, only this once'); return; }
    if (a === 'ready') void subjectMask(id).then((m) => { mask = m; finding = m ? 'no' : 'failed'; spin(false); say(''); showExtra(); if (kind === 'photo') { if (m) cut(); else toast('Nothing was found in this photo.'); } });
    else { finding = 'failed'; spin(false); say(''); showExtra(); if (wantPhoto && kind === 'photo') toast(b, undefined, 7000); }
  });

  /* ---- Fingers ---- */
  let cam = { z: 1, x: 0, y: 0 }, live: Stroke | null = null, drawn = 0;
  const fit = (): typeof cam => { const w = stage.clientWidth, hh = stage.clientHeight, z = Math.min((w - 32) / W, (hh - 32) / H); return { z, x: (w - W * z) / 2, y: (hh - H * z) / 2 }; };
  const place = (): void => { const t = `translate(${cam.x}px,${cam.y}px) scale(${cam.z})`; table.style.transform = t; table.style.setProperty('--z', String(cam.z)); };
  function legal(): void { const f = fit(), w = stage.clientWidth, hh = stage.clientHeight; if (cam.z <= f.z) { cam = f; return; } cam.x = W * cam.z < w ? (w - W * cam.z) / 2 : clamp(cam.x, w - W * cam.z - 40, 40); cam.y = H * cam.z < hh ? (hh - H * cam.z) / 2 : clamp(cam.y, hh - H * cam.z - 40, 40); }
  const fingers = new Map<number, { x: number; y: number; x0: number; y0: number }>();
  let from = { cam: { ...cam }, mx: 0, my: 0, d: 1 }, mode: 'wait' | 'draw' | 'pan' | 'zoom' | null = null, queued = false;
  const begin = (): void => { const [a, b] = [...fingers.values()]; from = { cam: { ...cam }, mx: b ? (a.x + b.x) / 2 : a.x, my: b ? (a.y + b.y) / 2 : a.y, d: b ? Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) : 1 }; };
  const spot = (x: number, y: number): [number, number] => [Math.round(((x - cam.x) / cam.z / W) * 5000) / 5000, Math.round(((y - cam.y) / cam.z / H) * 5000) / 5000];
  function ring(x: number, y: number, on: boolean): void { dot.classList.toggle('on', on); dot.style.width = dot.style.height = `${brush}px`; dot.style.transform = `translate(${x - brush / 2}px,${y - brush / 2}px)`; }
  /** The finger hides what it touches, so the place under it is shown larger in the corner. */
  function magnify(x: number, y: number): void {
    const g = lens.getContext('2d')!, s = 1 / cam.z / 2.4, px = (x - cam.x) / cam.z, py = (y - cam.y) / cam.z;
    lens.classList.add('on'); lens.classList.toggle('right', x < 170 && y < 190);
    g.clearRect(0, 0, 240, 240); g.imageSmoothingEnabled = cam.z < 3;
    if (tool === 'back') { g.globalAlpha = 0.35; g.drawImage(orig, px - 60 * s, py - 60 * s, 120 * s, 120 * s, 0, 0, 240, 240); g.globalAlpha = 1; }
    g.drawImage(view, px - 60 * s, py - 60 * s, 120 * s, 120 * s, 0, 0, 240, 240);
    g.lineWidth = 3; g.strokeStyle = '#17181c'; g.beginPath(); g.arc(120, 120, brush * 2.4, 0, 7); g.stroke(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke();
  }
  stage.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  stage.addEventListener('pointerdown', (e) => {
    if (!ready || fingers.size > 1) return;
    const r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    stage.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x, y, x0: x, y0: y });
    if (fingers.size === 2) { if (live) { live = null; paint(); } hideBrush(); mode = 'zoom'; begin(); return; }
    mode = 'wait'; begin();
    if (tool) { ring(x, y, true); magnify(x, y); }
  });
  stage.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const r = stage.getBoundingClientRect();
    if (tool && mode === 'draw' && live) for (const c of e.getCoalescedEvents?.() ?? []) live.at.push(spot(c.clientX - r.left, c.clientY - r.top));
    f.x = e.clientX - r.left; f.y = e.clientY - r.top;
    if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (fingers.size) move(); }); }
  });
  function move(): void {
    const [a, b] = [...fingers.values()];
    if (mode === 'wait') { if (Math.hypot(a.x - a.x0, a.y - a.y0) < (tool ? 3 : 7)) return; mode = tool ? 'draw' : 'pan'; if (tool) startStroke(a.x0, a.y0); }
    if (mode === 'draw' && live) { const p = spot(a.x, a.y), l = live.at.at(-1)!; if (p[0] !== l[0] || p[1] !== l[1]) live.at.push(p); if (live.at.length > drawn) { lay(vg, live, drawn); drawn = live.at.length; } ring(a.x, a.y, true); magnify(a.x, a.y); return; }
    const mx = b ? (a.x + b.x) / 2 : a.x, my = b ? (a.y + b.y) / 2 : a.y, c = from.cam;
    if (mode === 'zoom' && b) { const f = fit().z, z = clamp((c.z * Math.hypot(a.x - b.x, a.y - b.y)) / from.d, f * 0.8, Math.max(f * 14, 8)); cam = { z, x: mx - ((from.mx - c.x) / c.z) * z, y: my - ((from.my - c.y) / c.z) * z }; }
    else if (mode === 'pan') cam = { z: c.z, x: c.x + mx - from.mx, y: c.y + my - from.my };
    place();
  }
  function startStroke(x: number, y: number): void { live = { back: tool === 'back', size: brush / cam.z / W, at: [spot(x, y)] }; drawn = 0; lay(vg, live); drawn = 1; }
  const hideBrush = (): void => { dot.classList.remove('on'); lens.classList.remove('on'); };
  const up = (e: PointerEvent): void => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    if (queued) move();
    fingers.delete(e.pointerId);
    if (fingers.size) { mode = tool ? null : 'pan'; const o = [...fingers.values()][0]; o.x0 = o.x; o.y0 = o.y; begin(); return; }
    const m = mode; mode = null; hideBrush();
    if (e.type === 'pointerup' && m === 'wait') { if (tool) { startStroke(f.x0, f.y0); keepStroke(); } else if (kind === 'logo') { const p = spot(f.x, f.y); if (p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1) { feedback.tap(); taps = [...taps, p]; done1.push('tap'); undoB.disabled = false; cut(); } } }
    else if (m === 'draw') keepStroke();
    else if (m === 'pan' || m === 'zoom') { legal(); table.classList.add('ease'); place(); setTimeout(() => table.classList.remove('ease'), 240); }
  };
  function keepStroke(): void { if (!live) return; strokes = [...strokes, live]; live = null; done1.push('stroke'); feedback.tick(); paint(); }
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  const sized = new ResizeObserver(() => { if (ready) { cam = fit(); place(); } });

  /* ---- Begin and end ---- */
  async function finish(): Promise<void> {
    if (!ready || go.disabled) return;
    if (kind === 'photo' && !mask && !strokes.length) { toast('Rub the background out first, or pick another mode.'); return; }
    go.disabled = true; spin(true);
    for (let i = 0; i < 400 && !fresh && !(kind === 'photo' && !mask); i++) await new Promise((r) => setTimeout(r, 25));
    if (closed) return;
    paint();
    const all = vg.getImageData(0, 0, W, H), box = empty && !strokes.length ? null : filled({ w: W, h: H, d: all.data });
    if (!box) { go.disabled = false; spin(false); toast('Nothing is left of the picture. Move Keep to the right.'); return; }
    const [c, g] = make(); c.width = box[2]; c.height = box[3]; g.drawImage(view, -box[0], -box[1]);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    const text = blob && await new Promise<string>((r) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1] ?? ''); f.onerror = () => r(''); f.readAsDataURL(blob); });
    const name = text ? saveCut(id, text, kind === 'photo', kind !== 'photo' && store.data.settings.pdfCuts) : '';
    if (!name) { go.disabled = false; spin(false); toast('The cut-out couldn’t be stored. Is the phone full?'); return; }
    feedback.finish();
    close();
    done({ name, w: box[2], h: box[3], recipe: { src, box: [box[0] / W, box[1] / H, box[2] / W, box[3] / H], kind, keep, ink, inside, taps, strokes } });
  }
  function close(): void {
    if (closed) return;
    closed = true; covers.count--; covers.changed(); unblock(); unhear(); sized.disconnect(); worker.terminate(); URL.revokeObjectURL(url); clearTimeout(spinT);
    animate(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(40px)' }], { duration: 200 }).finished.catch(() => undefined).then(() => { el.remove(); for (const c of [orig, auto, more, view, step]) c.width = c.height = 0; });
  }
  const unblock = blockBack(close);
  document.body.append(el);
  covers.count++; covers.changed();
  animate(el, [{ opacity: 0, transform: 'translateY(60px)' }, { opacity: 1, transform: 'none' }], { ease: EASE.snap, fill: 'none' });
  sized.observe(stage); showExtra(); spin(true);
  const pic = new Image();
  pic.src = imageUrl(id, src);
  pic.decode().then(async () => {
    const k = Math.min(1, MOST / Math.max(pic.naturalWidth, pic.naturalHeight));
    W = Math.max(1, Math.round(pic.naturalWidth * k)); H = Math.max(1, Math.round(pic.naturalHeight * k));
    for (const c of [orig, auto, more, view]) { c.width = W; c.height = H; }
    table.style.width = `${W}px`; table.style.height = `${H}px`;
    og.imageSmoothingQuality = 'high'; og.drawImage(pic, 0, 0, W, H); ag.drawImage(orig, 0, 0); vg.drawImage(orig, 0, 0);
    cam = fit(); place();
    const q = Math.min(1, QUICK / Math.max(W, H)), qw = Math.max(1, Math.round(W * q)), qh = Math.max(1, Math.round(H * q));
    step.width = qw; step.height = qh; sg.imageSmoothingQuality = 'high'; sg.drawImage(orig, 0, 0, qw, qh);
    const full = og.getImageData(0, 0, W, H).data, small = sg.getImageData(0, 0, qw, qh).data;
    const m = await send({ load: [{ w: qw, h: qh, d: small }, { w: W, h: H, d: full }] }, [full.buffer, small.buffer]);
    if (closed) return;
    ready = true;
    if (!again) kind = m.kind!;
    showExtra(); spin(false);
    if (kind === 'photo') find(); else cut();
  }).catch(() => { toast('This picture couldn’t be opened.'); close(); });
}
