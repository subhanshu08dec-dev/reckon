import { feedback } from '../services/feedback.ts';
import { h } from './dom.ts';
import { bendFilter, canBendBehind } from './glass.ts';
import { clamp, frames, mix, reducedMotion, Spring } from './motion.ts';

type Kind = 'segment' | 'switch' | 'tabs';
export interface LensOptions {
  label: string;
  kind: Kind;
  /** Draws the content of one stop. Called twice: once for the track, once for what shows in the glass. */
  items: ((i: number) => Node | string)[];
  names?: string[];
  index: number;
  onChange: (i: number) => void;
  /** The stop that is already chosen was tapped again. */
  onAgain?: (i: number) => void;
}
export interface Lens { el: HTMLElement; readonly index: number; set(i: number, animated?: boolean): void }

/** Knob size at rest and as glass, in px. `cell` is the width of one stop, `H` the height of the track. */
const SIZE: Record<Kind, (cell: number, H: number) => { rest: [number, number]; full: [number, number]; zoom: number }> = {
  switch: () => ({ rest: [39, 24], full: [60, 38], zoom: 1 }),
  segment: (cell, H) => ({ rest: [cell, H - 6], full: [cell + 18, H + 16], zoom: 1.1 }),
  tabs: (cell, H) => ({ rest: [Math.min(cell, H - 5), H - 8], full: [H + 19, H + 17], zoom: 1.16 }),
};
const looks = new WeakMap<Element, () => (() => void) | null>();
/** Puts every knob inside in its place at once, before the first picture of a page. */
export function settleLenses(inside: Element): void { [...inside.querySelectorAll('.lens')].map((e) => looks.get(e)?.()).forEach((write) => write?.()); }
/** After a tap the glass rests this long on its new place before it settles. */
const LINGER = 230;
/** Goes up when a phone cannot keep pace: 1 leaves the symbols unbent, 2 also gives up the bend behind the lens. */
let eased = 0;

/**
 * The glass knob used by switches, pickers and the tab bar. At rest it is a plain knob. Touched, it swells
 * past its track into a clear lens, runs after the finger, pulls against the ends, and settles back.
 */
export function lens(o: LensOptions): Lens {
  const n = o.items.length, { kind } = o, isSwitch = kind === 'switch';
  let index = o.index;

  const row = h('div', { class: 'lens-row' }, o.items.map((draw, i) => isSwitch
    ? h('span', { class: 'lens-item' }, draw(i))
    : h('button', { class: 'lens-item', role: kind === 'segment' ? 'radio' : undefined, 'aria-label': o.names?.[i] }, draw(i))));
  const cells = [...row.children] as HTMLElement[], track = h('div', { class: 'lens-track' }, row);
  const seen = h('div', { class: 'lens-track lens-seen' }, h('div', { class: 'lens-row' }, o.items.map((draw, i) => h('span', { class: 'lens-item' }, draw(i)))));
  const seenCells = [...seen.firstElementChild!.children] as HTMLElement[];
  const cover = h('i', { class: 'lens-cover' }), view = h('div', { class: 'lens-view' }, isSwitch ? [seen] : [cover, seen]);
  const glass = h('div', { class: 'lens-glass', 'aria-hidden': 'true' }, view, isSwitch && cover, h('i', { class: 'lens-rim' }));
  const el = h('div', {
    class: `lens lens-${kind}`, style: { '--n': n }, 'aria-label': o.label,
    role: isSwitch ? 'switch' : kind === 'segment' ? 'radiogroup' : 'navigation', tabindex: isSwitch ? 0 : undefined,
  }, track, glass);

  const x = new Spring(0, 620, 40), lift = new Spring(0, 520, 27), tint = new Spring(index, 260, 30);
  let W = 0, H = 0, size = SIZE[kind](0, 0), ready = false, live = false, stop: (() => void) | null = null;
  let warp = '', warpBehind = '', holdUntil = 0;

  const centre = (i: number): number => {
    if (isSwitch) return i ? W - size.rest[0] / 2 - 2 : size.rest[0] / 2 + 2;
    return cells[i].offsetLeft + cells[i].offsetWidth / 2;
  };
  const nearest = (at: number): number => {
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(centre(i) - at) < Math.abs(centre(best) - at)) best = i;
    return best;
  };
  const draw = (): void => {
    const c = x.value, up = clamp(lift.value, 0, 1.12), t = clamp(up, 0, 1), speed = clamp(Math.abs(x.velocity) / 5200, 0, 0.12) * t;
    const w = mix(size.rest[0], size.full[0], up) * (1 + speed), ht = mix(size.rest[1], size.full[1], up) * (1 - speed * 0.7), z = mix(1, size.zoom, t);
    const [fw, fh] = size.full;
    glass.style.width = `${w}px`; glass.style.height = `${ht}px`;
    glass.style.transform = `translate(${c - w / 2}px, ${(H - ht) / 2}px)`;
    view.style.transform = `translate(${(w - fw) / 2}px, ${(ht - fh) / 2}px)`;
    seen.style.transform = `translate(${fw / 2 - c * z}px, ${fh / 2 - (H * z) / 2}px) scale(${z})`;
    el.style.setProperty('--up', t.toFixed(3));
    const nowLive = t > 0.3;
    if (nowLive !== live) {
      live = nowLive;
      view.style.filter = live && warp && !eased ? `url(#${warp})` : '';
      if (!live) glass.style.backdropFilter = '';
    }
    // While it swells the frost clears and the bend takes over.
    if (live && warpBehind && eased < 2) { const frost = Math.round((1 - t) * 24) / 4; glass.style.backdropFilter = `${frost ? `blur(${frost}px) ` : ''}url(#${warpBehind}) var(--lens-look)`; }
    if (isSwitch) { el.style.setProperty('--on', clamp(tint.value, 0, 1).toFixed(3)); return; }
    // What the glass covers is cut out of the track, with a sharp edge, so nothing shows twice.
    const l = c - w / 2 - rowLeft, r = l + w, top = (H - ht) / 2, b = top + ht, q = Math.min(w, ht) / 2;
    row.style.clipPath = `path(evenodd, "M-40 -40H${W + 40}V${H + 40}H-40ZM${l + q} ${top}H${r - q}A${q} ${q} 0 0 1 ${r - q} ${b}H${l + q}A${q} ${q} 0 0 1 ${l + q} ${top}Z")`;
    // The bar itself gives a little towards the finger.
    if (kind === 'tabs' && !eased) el.style.translate = `${((c - W / 2) / W) * 9 * t}px`;
  };
  let late = 0;
  const run = (): void => {
    stop ??= frames((dt) => {
      if (live) { late = dt > 0.026 ? late + 1 : Math.max(0, late - 0.5); if (late > 7 && eased < 2) { eased++; late = 0; view.style.filter = ''; if (eased > 1) glass.style.backdropFilter = 'saturate(1.2)'; } }
      if (dragId === -1 && lift.target === 1 && performance.now() > holdUntil && Math.abs(x.value - x.target) < 3) lift.target = 0;
      if (isSwitch) tint.target = nearest(x.value);
      x.step(dt); lift.step(dt); tint.step(dt);
      draw();
      if (!el.isConnected || (dragId === -1 && Math.abs(x.velocity) < 2 && Math.abs(x.value - x.target) < 0.1 && lift.resting && lift.target === 0 && tint.resting)) { x.jump(x.target); lift.jump(0); draw(); stop = null; return false; }
    });
  };
  let rowLeft = 0;
  /** Looks first and writes later, so many of them on a page cost one layout and not one each. */
  const look = (): (() => void) | null => {
    const w = track.clientWidth, ht = track.clientHeight;
    if (!w || (ready && w === W && ht === H)) return null;
    const cell = isSwitch ? 0 : cells[0].offsetWidth, from = row.offsetLeft;
    W = w; H = ht; rowLeft = from; size = SIZE[kind](cell, H);
    const at = centre(index);
    return () => settle(at);
  };
  const settle = (at: number): void => {
    size.full = [Math.round(size.full[0]), Math.round(size.full[1])];
    const [fw, fh] = size.full;
    view.style.width = `${fw}px`; view.style.height = `${fh}px`;
    seen.style.width = `${W}px`; seen.style.height = `${H}px`;
    // The Android app draws its own tab bar.
    if (kind !== 'tabs' || !document.documentElement.classList.contains('native-bar')) void bendFilter(fw, fh, isSwitch ? 'switch' : kind === 'tabs' ? 'icons' : 'lens').then((id) => { warp = id; });
    if (kind === 'tabs' && canBendBehind && !document.documentElement.classList.contains('native-bar')) void bendFilter(fw, fh, 'lens').then((id) => { warpBehind = id; });
    x.jump(at); tint.jump(index);
    draw();
    ready = true;
  };
  new ResizeObserver(() => look()?.()).observe(track);
  looks.set(el, look);

  const mark = (): void => {
    if (isSwitch) el.setAttribute('aria-checked', String(index === 1));
    else cells.forEach((c, i) => {
      if (kind === 'segment') { c.setAttribute('aria-checked', String(i === index)); c.tabIndex = i === index ? 0 : -1; }
      else if (i === index) c.setAttribute('aria-current', 'page'); else c.removeAttribute('aria-current');
    });
  };
  const move = (i: number, animated = true): void => {
    index = i;
    mark();
    if (!ready) return;
    if (!animated || reducedMotion()) { x.jump(centre(i)); tint.jump(i); draw(); } else { x.target = centre(i); run(); }
  };
  const choose = (i: number): void => {
    const changed = i !== index;
    move(i);
    if (!changed) { o.onAgain?.(i); return; }
    feedback.tap();
    if (kind === 'tabs' && !reducedMotion()) play(seenCells[i], i);
    o.onChange(i);
  };

  let dragId = -1, downX = 0, grab = 0, dragged = false, over = 0;
  el.addEventListener('pointerdown', (e) => {
    if (dragId !== -1 || e.button !== 0) return;
    dragId = e.pointerId; downX = e.clientX; dragged = false; over = index;
    if (reducedMotion()) return;
    lift.target = 1;
    run();
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragId) return;
    if (!dragged && Math.abs(e.clientX - downX) > 5) {
      dragged = true;
      el.setPointerCapture(dragId);
      // Held on the knob it keeps its grip. Held elsewhere it comes to the finger.
      const at = downX - track.getBoundingClientRect().left;
      grab = Math.abs(at - x.value) < size.rest[0] * 0.75 ? x.value - at : 0;
    }
    if (!dragged) return;
    const want = e.clientX - track.getBoundingClientRect().left + grab, lo = centre(0), hi = centre(n - 1), past = Math.max(lo - want, want - hi, 0);
    x.target = clamp(want, lo, hi) + (want < lo ? -1 : 1) * 24 * (1 - Math.exp(-past / 60));
    const at = nearest(x.target);
    if (at !== over) { over = at; feedback.tick(); }
    if (reducedMotion()) { x.jump(x.target); draw(); }
  });
  const end = (e: PointerEvent): void => {
    if (e.pointerId !== dragId) return;
    dragId = -1;
    holdUntil = performance.now() + (dragged ? 40 : LINGER);
    if (e.type === 'pointercancel') { holdUntil = 0; move(index); }
    else if (dragged) choose(nearest(x.target)); // Where the finger let go, not where the lens has got to.
    else choose(isSwitch ? 1 - index : nearest(e.clientX - track.getBoundingClientRect().left));
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { choose(clamp(index + step, 0, n - 1)); if (!isSwitch) cells[index].focus(); }
    else if (e.key === ' ' || e.key === 'Enter') choose(isSwitch ? 1 - index : Math.max(0, cells.indexOf(document.activeElement as HTMLElement)));
    else return;
    e.preventDefault();
  });
  // Screen readers press a control without touching it.
  el.addEventListener('click', (e) => { if (e.detail === 0) choose(isSwitch ? 1 - index : Math.max(0, cells.findIndex((c) => c.contains(e.target as Node)))); });
  mark();
  return { el, get index() { return index; }, set: move };
}
/** Every symbol comes to life in its own way when its tab is chosen. Each move eases in and out of its turning points. */
function play(cell: HTMLElement, i: number): void {
  const icon = cell.querySelector('.icon');
  if (!icon) return;
  const part = (n: number): Element | undefined => icon.querySelectorAll('[data-part]')[n];
  const go = (el: Element | null | undefined, duration: number, delay: number, ...steps: [at: number, transform: string][]): void => {
    el?.animate([{ transform: 'none', easing: SWAY }, ...steps.map(([offset, transform]) => ({ offset, transform, easing: SWAY })), { transform: i === 4 ? 'rotate(90deg)' : 'none' }], { duration, delay, fill: 'backwards' });
  };
  switch (i) {
    case 0: // The roof lifts and lands.
      go(part(0), 900, 60, [0.36, 'translateY(-2.6px)'], [0.74, 'translateY(.4px)']);
      go(part(1), 900, 60, [0.36, 'scaleY(.93)'], [0.74, 'scaleY(1.02)']); break;
    case 1: // The tiles breathe in, one after another.
      for (let n = 0; n < 4; n++) go(part(n), 680, 60 + n * 90, [0.4, 'scale(.7)'], [0.78, 'scale(1.05)']);
      break;
    case 2: // The flame sways and grows, like a real one.
      go(icon, 1250, 60, [0.2, 'rotate(-5deg) scale(1.03, .95)'], [0.46, 'rotate(5deg) scale(.96, 1.1)'], [0.72, 'rotate(-2.5deg) scale(1.01, .98)'], [0.88, 'rotate(1deg)']); break;
    case 3: // The bars dip and rise in turn.
      for (let n = 0; n < 3; n++) go(part(n), 820, 60 + n * 130, [0.4, 'scaleY(.5)'], [0.78, 'scaleY(1.05)']);
      break;
    default: // The gear turns on by a quarter.
      go(icon, 1100, 60);
  }
}
const SWAY = 'cubic-bezier(.42, 0, .58, 1)';

export const segment = (label: string, options: string[], index: number, onChange: (i: number) => void, onAgain?: (i: number) => void): Lens =>
  lens({ kind: 'segment', label, index, onChange, onAgain, names: options, items: options.map((t) => () => h('b', null, t)) });
export const toggle = (label: string, on: boolean, onChange: (on: boolean) => void): Lens =>
  lens({ kind: 'switch', label, index: on ? 1 : 0, onChange: (i) => onChange(i === 1), items: [() => h('i'), () => h('i')] });
