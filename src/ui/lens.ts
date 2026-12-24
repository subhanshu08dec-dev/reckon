import { feedback } from '../services/feedback.ts';
import { h } from './dom.ts';
import { clamp, frames, reducedMotion, smooth, Spring } from './motion.ts';

export interface LensOptions {
  label: string;
  kind: 'segment' | 'switch' | 'tabs';
  /** Draws the content of one stop. Called twice: once for the track, once magnified in the glass. */
  items: ((i: number) => Node | string)[];
  names?: string[];
  index: number;
  magnify?: number;
  onChange: (i: number) => void;
}
export interface Lens { el: HTMLElement; readonly index: number; set(i: number, animated?: boolean): void }

/**
 * The glass control used across the app: a lens, larger than its track, that slides over the
 * options and magnifies what is under it. It can be tapped, dragged, thrown, or moved with keys.
 */
export function lens(o: LensOptions): Lens {
  const n = o.items.length, isSwitch = o.kind === 'switch', m = o.magnify ?? 1.16;
  let index = o.index;

  const row = h('div', { class: 'lens-row' }, o.items.map((draw, i) => isSwitch
    ? h('span', { class: 'lens-item' }, draw(i))
    : h('button', { class: 'lens-item', role: o.kind === 'segment' ? 'radio' : undefined, 'aria-label': o.names?.[i] }, draw(i))));
  const cells = [...row.children] as HTMLElement[];
  const track = h('div', { class: 'lens-track' }, row);
  const seen = h('div', { class: 'lens-track lens-seen' }, h('div', { class: 'lens-row' }, o.items.map((draw, i) => h('span', { class: 'lens-item' }, draw(i)))));
  const glass = h('div', { class: 'lens-glass', 'aria-hidden': 'true' }, seen, h('i', { class: 'lens-rim' }));
  const el = h('div', {
    class: `lens lens-${o.kind}`, style: { '--n': n }, 'aria-label': o.label,
    role: isSwitch ? 'switch' : o.kind === 'segment' ? 'radiogroup' : 'navigation', tabindex: isSwitch ? 0 : undefined,
  }, track, glass);

  const x = new Spring(0, 460, 32), lift = new Spring(0, 520, 28);
  let W = 0, H = 0, gw = 0, gh = 0, ready = false, stop: (() => void) | null = null;

  const centre = (i: number): number => {
    if (isSwitch) { const edge = gw / 2 + 2; return i ? W - edge : edge; }
    return cells[i].offsetLeft + cells[i].offsetWidth / 2;
  };
  const draw = (): void => {
    const c = x.value, speed = clamp(Math.abs(x.velocity) / 2600, 0, 0.2), up = clamp(Math.max(lift.value, speed * 7), 0, 1), z = 1 + (m - 1) * up;
    glass.style.transform = `translate(${c - gw / 2}px, ${(H - gh) / 2}px) scale(${1 + speed + up * (isSwitch ? 0.36 : 0.14)}, ${1 - speed * 0.4 + up * (isSwitch ? 0.5 : o.kind === 'tabs' ? 0.24 : 0.42)})`;
    el.style.setProperty('--up', up.toFixed(3));
    seen.style.transform = `translate(${gw / 2 - c * z}px, ${gh / 2 - (H * z) / 2}px) scale(${z})`;
    cells.forEach((cell) => {
      const d = Math.abs(cell.offsetLeft + cell.offsetWidth / 2 - c);
      (cell.firstElementChild as HTMLElement | null)?.style.setProperty('opacity', String(smooth(gw * 0.44, gw * 0.7, d)));
    });
    if (isSwitch) el.style.setProperty('--on', String(clamp((c - centre(0)) / (centre(1) - centre(0)), 0, 1)));
  };
  const run = (): void => {
    stop ??= frames((dt) => {
      x.step(dt); lift.step(dt);
      draw();
      if (!el.isConnected || (Math.abs(x.velocity) < 2 && Math.abs(x.value - x.target) < 0.1 && lift.resting && dragId === -1)) { x.jump(x.target); draw(); stop = null; return false; }
    });
  };
  const measure = (): void => {
    if (!track.clientWidth) return;
    W = track.clientWidth; H = track.clientHeight; gw = glass.offsetWidth; gh = glass.offsetHeight;
    seen.style.width = `${W}px`; seen.style.height = `${H}px`;
    x.jump(centre(index));
    draw();
    ready = true;
  };
  new ResizeObserver(measure).observe(track);

  const mark = (): void => {
    if (isSwitch) el.setAttribute('aria-checked', String(index === 1));
    else cells.forEach((c, i) => {
      if (o.kind === 'segment') { c.setAttribute('aria-checked', String(i === index)); c.tabIndex = i === index ? 0 : -1; }
      else if (i === index) c.setAttribute('aria-current', 'page'); else c.removeAttribute('aria-current');
    });
  };
  const move = (i: number, animated = true): void => {
    index = i;
    mark();
    if (!ready) return;
    if (!animated || reducedMotion()) { x.jump(centre(i)); draw(); } else { x.target = centre(i); run(); }
  };
  const choose = (i: number): void => {
    const changed = i !== index;
    move(i);
    if (changed) { feedback.tap(); o.onChange(i); }
  };
  const nearest = (at: number): number => {
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(centre(i) - at) < Math.abs(centre(best) - at)) best = i;
    return best;
  };

  let dragId = -1, downX = 0, dragged = false, over = 0;
  el.addEventListener('pointerdown', (e) => {
    if (dragId !== -1 || e.button !== 0) return;
    dragId = e.pointerId; downX = e.clientX; dragged = false; over = index;
    lift.target = 1;
    if (!reducedMotion()) run();
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragId) return;
    if (!dragged && Math.abs(e.clientX - downX) > 5) { dragged = true; el.setPointerCapture(dragId); }
    if (!dragged) return;
    x.target = clamp(e.clientX - track.getBoundingClientRect().left, centre(0), centre(n - 1));
    const at = nearest(x.target);
    if (at !== over) { over = at; feedback.tick(); }
    if (reducedMotion()) { x.jump(x.target); draw(); }
  });
  const end = (e: PointerEvent): void => {
    if (e.pointerId !== dragId) return;
    dragId = -1;
    lift.target = 0;
    if (!reducedMotion()) run();
    if (e.type === 'pointercancel') move(index);
    else if (dragged) choose(nearest(x.value + x.velocity * 0.05));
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
  mark();
  return { el, get index() { return index; }, set: move };
}

export const segment = (label: string, options: string[], index: number, onChange: (i: number) => void): Lens =>
  lens({ kind: 'segment', label, index, onChange, names: options, items: options.map((t) => () => h('b', null, t)) });
export const toggle = (label: string, on: boolean, onChange: (on: boolean) => void): Lens =>
  lens({ kind: 'switch', label, index: on ? 1 : 0, magnify: 1.1, onChange: (i) => onChange(i === 1), items: [() => h('i'), () => h('i')] });
