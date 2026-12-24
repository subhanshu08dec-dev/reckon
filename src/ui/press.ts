import { feedback } from '../services/feedback.ts';
import { clamp, frames, reducedMotion, Spring } from './motion.ts';

interface PressOptions { /** How much the glass swells under the finger. */ grow?: number; silent?: boolean }

/**
 * Glass that answers a touch: light spreads from the exact point, the piece swells,
 * leans after the finger, and springs back when let go. Styling is in press.css.
 */
export function pressable<T extends HTMLElement>(el: T, { grow = 1.03, silent = false }: PressOptions = {}): T {
  el.classList.add('press');
  const size = new Spring(1, 620, 24), x = new Spring(0, 420, 22), y = new Spring(0, 420, 22), wide = new Spring(0, 420, 20);
  const all = [size, x, y, wide];
  let id = -1, startX = 0, startY = 0, stop: (() => void) | null = null;

  const run = (): void => {
    // One picture that is scaled. Drawing the text again at every size makes it shiver.
    el.style.willChange = 'transform';
    stop ??= frames((dt) => {
      for (const s of all) s.step(dt);
      el.style.scale = `${size.value + wide.value} ${size.value - wide.value * 0.6}`;
      el.style.translate = `${x.value}px ${y.value}px`;
      if (all.every((s) => s.resting) && id === -1) { el.style.scale = el.style.translate = el.style.willChange = ''; stop = null; return false; }
      if (!el.isConnected) { stop = null; return false; }
    });
  };
  const light = (e: PointerEvent): void => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--px', `${e.clientX - r.left}px`);
    el.style.setProperty('--py', `${e.clientY - r.top}px`);
  };
  const release = (e: PointerEvent): void => {
    if (e.pointerId !== id) return;
    id = -1;
    el.classList.remove('lit');
    size.target = 1; x.target = y.target = wide.target = 0;
    if (!reducedMotion()) run();
  };
  el.addEventListener('pointerdown', (e) => {
    if (id !== -1 || e.button !== 0 || (el as Partial<HTMLButtonElement>).disabled) return;
    id = e.pointerId; startX = e.clientX; startY = e.clientY;
    light(e);
    el.classList.add('lit');
    if (reducedMotion()) return;
    size.target = grow;
    run();
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    light(e);
    // Large pieces stay put: the finger may only be scrolling past.
    if (el.offsetWidth > 120) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    x.target = clamp(dx * 0.14, -10, 10); y.target = clamp(dy * 0.14, -10, 10);
    wide.target = clamp((Math.abs(dx) - Math.abs(dy)) * 0.0012, -0.05, 0.07);
  });
  if (!silent) el.addEventListener('click', () => feedback.tap(), { capture: true });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(type, release);
  return el;
}
