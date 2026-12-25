import { feedback } from '../services/feedback.ts';
import { h } from './dom.ts';
import { animate, frames, reducedMotion } from './motion.ts';

/**
 * Hold a tile, and it comes loose: it follows the finger, the others make room, and near an edge the list moves on. Works
 * for a row and for a grid. Until the hold is complete, a finger scrolls as always.
 */
export function sortable(box: HTMLElement, moved: (from: number, to: number) => void): void {
  const HOLD = 330;
  let id = -1, timer = 0, x = 0, y = 0, x0 = 0, y0 = 0, tile: HTMLElement | null = null, ghost: HTMLElement | null = null, from = 0, to = 0, stop: (() => void) | null = null, done = 0;
  let slots: { x: number; y: number; w: number; h: number }[] = [], all: HTMLElement[] = [], s0 = { x: 0, y: 0 }, start = { left: 0, top: 0 };

  const nearest = (cx: number, cy: number): number => { let best = from, d = Infinity; for (let i = 0; i < slots.length; i++) { const s = slots[i], q = (s.x + s.w / 2 - cx) ** 2 + (s.y + s.h / 2 - cy) ** 2; if (q < d) { d = q; best = i; } } return best; };
  function lift(): void {
    timer = 0;
    if (!tile) return;
    all = [...box.children] as HTMLElement[]; from = to = all.indexOf(tile);
    if (from < 0) { tile = null; return; }
    slots = all.map((t) => ({ x: t.offsetLeft, y: t.offsetTop, w: t.offsetWidth, h: t.offsetHeight }));
    s0 = { x: box.scrollLeft, y: box.scrollTop };
    const r = tile.getBoundingClientRect();
    start = { left: r.left, top: r.top };
    ghost = h('div', { class: 'sort-ghost', style: { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` } }, tile.cloneNode(true));
    document.body.append(ghost);
    if (!reducedMotion()) animate(ghost.firstElementChild!, [{ transform: 'none' }, { transform: 'scale(1.16)' }], { duration: 190, easing: 'cubic-bezier(.3, 1.6, .5, 1)' });
    tile.classList.add('sort-gap'); box.classList.add('sorting');
    feedback.tick(); navigator.vibrate?.(18);
    try { box.setPointerCapture(id); } catch { /* the finger is gone already */ }
    x0 = x; y0 = y;
    stop = frames(follow);
  }
  function follow(): void {
    if (!ghost) return;
    ghost.style.transform = `translate(${x - x0}px,${y - y0}px)`;
    const r = box.getBoundingClientRect(), pull = (at: number, lo: number, hi: number): number => (at < lo + 44 ? -((lo + 44 - at) / 44) : at > hi - 44 ? (at - hi + 44) / 44 : 0);
    if (box.scrollWidth > box.clientWidth + 2) box.scrollLeft += Math.max(-1.6, Math.min(1.6, pull(x, r.left, r.right))) * 8;
    if (box.scrollHeight > box.clientHeight + 2) box.scrollTop += Math.max(-1.6, Math.min(1.6, pull(y, r.top, r.bottom))) * 8;
    const own = slots[from], at = nearest(own.x + own.w / 2 + x - x0 + box.scrollLeft - s0.x, own.y + own.h / 2 + y - y0 + box.scrollTop - s0.y);
    if (at === to) return;
    to = at; feedback.tick();
    all.forEach((t, i) => { const n = i === from ? to : from < to ? (i > from && i <= to ? i - 1 : i) : i >= to && i < from ? i + 1 : i, a = slots[i], b = slots[n]; t.style.transform = n === i ? '' : `translate(${b.x + b.w / 2 - a.x - a.w / 2}px,${b.y - a.y}px)`; });
  }
  function drop(ok: boolean): void {
    clearTimeout(timer); timer = 0; id = -1;
    stop?.(); stop = null;
    const g = ghost, t = tile;
    ghost = tile = null;
    if (!g || !t) return;
    done = performance.now();
    const end = ok ? to : from, a = slots[from], b = slots[end], tx = b.x + b.w / 2 - a.x - a.w / 2 - (box.scrollLeft - s0.x), ty = b.y - a.y - (box.scrollTop - s0.y);
    const finish = (): void => { g.remove(); box.classList.remove('sorting'); t.classList.remove('sort-gap'); for (const e of all) e.style.transform = ''; if (end !== from) moved(from, end); };
    if (reducedMotion()) { finish(); return; }
    animate(g.firstElementChild!, [{ transform: 'scale(1.16)' }, { transform: 'none' }], { duration: 200 });
    animate(g, [{ transform: g.style.transform }, { transform: `translate(${tx}px,${ty}px)` }], { duration: 200, easing: 'cubic-bezier(.2, .8, .3, 1)' }).finished.then(finish, finish);
    void start;
  }
  box.addEventListener('pointerdown', (e) => {
    if (id !== -1 || e.button !== 0) return;
    const t = (e.target as Element).closest<HTMLElement>('.ed-thumb');
    if (!t || t.parentElement !== box || box.children.length < 2) return;
    id = e.pointerId; tile = t; x = x0 = e.clientX; y = y0 = e.clientY;
    timer = window.setTimeout(lift, HOLD);
  });
  box.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; x = e.clientX; y = e.clientY; if (timer && Math.hypot(x - x0, y - y0) > 9) { clearTimeout(timer); timer = 0; id = -1; tile = null; } });
  box.addEventListener('pointerup', (e) => { if (e.pointerId === id) drop(true); });
  box.addEventListener('pointercancel', (e) => { if (e.pointerId === id) drop(false); });
  // While a tile is loose the list must not scroll under it, and the tap that ends the hold opens nothing.
  box.addEventListener('touchmove', (e) => { if (ghost) e.preventDefault(); }, { passive: false });
  box.addEventListener('contextmenu', (e) => e.preventDefault());
  box.addEventListener('click', (e) => { if (performance.now() - done < 350) { e.stopPropagation(); e.preventDefault(); } }, { capture: true });
}
