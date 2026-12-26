import { blockBack } from '../router.ts';
import { h } from './dom.ts';
import { settleLenses } from './lens.ts';
import { animate, EASE } from './motion.ts';

export interface Sheet { close: () => void }
/** Told when the first sheet opens and when the last one starts to close. */
export const covers = { count: 0, changed: (): void => undefined };

/** A glass panel from the bottom. Closes by dragging down, tapping outside, Escape, or the back button. */
export function openSheet(title: string, content: (close: () => void) => (Node | string)[], onClose?: () => void): Sheet {
  const before = document.activeElement as HTMLElement | null;
  let open = true;
  const close = (): void => {
    if (!open) return;
    open = false;
    // From here on it is only leaving: taps already belong to the page below.
    wrap.classList.add('going'); wrap.style.pointerEvents = 'none';
    covers.count--; covers.changed();
    unblock();
    removeEventListener('keydown', key);
    const y = panel.getBoundingClientRect().height;
    animate(shade, [{ opacity: 1 }, { opacity: 0 }], { duration: 220 });
    animate(panel, [{ transform: `translateY(${dragY}px)`, opacity: 1 }, { transform: `translateY(${y + 40}px)`, opacity: 0.99 }], { duration: 240, easing: 'cubic-bezier(.4,0,.8,.4)' }).finished.catch(() => undefined).then(() => { wrap.remove(); before?.focus?.({ preventScroll: true }); });
    onClose?.();
  };
  // The end of the very tap that opened the sheet also lands here. Only a tap that began on the shade closes it.
  let began = false;
  const shade = h('div', { class: 'sheet-shade', on: { pointerdown: () => { began = true; }, click: () => { if (began) close(); } } });
  const panel = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: -1 }, h('i', { class: 'sheet-grip' }), h('h2', null, title), content(close));
  const wrap = h('div', { class: 'sheet-wrap' }, shade, panel);
  const unblock = blockBack(close);
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key !== 'Tab') return;
    const stops = [...panel.querySelectorAll<HTMLElement>('button:not([disabled]),[tabindex="0"]')], first = stops[0], last = stops.at(-1);
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  };
  addEventListener('keydown', key);

  let dragY = 0, startY = 0, startT = 0, id = -1;
  panel.addEventListener('pointerdown', (e) => {
    if ((e.target as Element).closest('.lens,.tube,button')) return;
    id = e.pointerId; startY = e.clientY; startT = e.timeStamp;
    panel.setPointerCapture(id);
  });
  panel.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const d = e.clientY - startY;
    dragY = d > 0 ? d : d * 0.15;
    panel.getAnimations().forEach((a) => a.cancel());
    panel.style.transform = `translateY(${dragY}px)`;
  });
  const end = (e: PointerEvent): void => {
    if (e.pointerId !== id) return;
    id = -1;
    const speed = dragY / Math.max(1, e.timeStamp - startT);
    if (dragY > 110 || (dragY > 30 && speed > 0.55)) { close(); return; }
    panel.style.transform = '';
    animate(panel, [{ transform: `translateY(${dragY}px)` }, { transform: 'none' }], { ease: EASE.snap, fill: 'none' });
    dragY = 0;
  };
  panel.addEventListener('pointerup', end);
  panel.addEventListener('pointercancel', end);

  document.querySelectorAll('.sheet-wrap.going').forEach((e) => e.remove());
  document.body.append(wrap);
  settleLenses(panel);
  covers.count++; covers.changed();
  animate(shade, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, fill: 'none' });
  animate(panel, [{ transform: 'translateY(100%)', opacity: 1 }, { transform: 'none', opacity: 1 }], { ease: EASE.snap, fill: 'none' });
  panel.focus({ preventScroll: true });
  return { close };
}

let current: HTMLElement | null = null;
export function toast(text: string, action?: { label: string; run: () => void }, ms = 6000): void {
  current?.remove();
  const hide = (): void => { if (el.isConnected) animate(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-24px) scale(.94)' }], { duration: 200 }).finished.catch(() => undefined).then(() => el.remove()); };
  const el = h('div', { class: 'toast', role: 'status' }, h('span', null, text), action && h('button', { on: { click: () => { hide(); action.run(); } } }, action.label));
  current = el;
  document.body.append(el);
  animate(el, [{ opacity: 0, transform: 'translateY(-32px) scale(.92)' }, { opacity: 1, transform: 'none' }], { ease: EASE.pop, fill: 'none' });
  setTimeout(hide, ms);
}
