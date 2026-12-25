import { back } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { h } from './dom.ts';
import { bendBar } from './glass.ts';
import { icon } from './icons.ts';
import { pressable } from './press.ts';

/**
 * The top of every page, laid out the way iOS does it: a round glass button to go back, the page's large title in the page
 * itself, the same title small and centred once the large one has scrolled away, and at most a few actions on the right.
 * The glass is the material of the tab bar. In the Android app the phone draws it (Crown.java); the buttons here then are
 * invisible but still the ones that are pressed and read out.
 */
export interface NavItem { label: string; run: () => void; icon?: Parameters<typeof icon>[0]; text?: string; /** Colour of the symbol. */ colour?: string }
export interface NavSpec { title?: string; back?: boolean; actions?: NavItem[]; /** The page starts on a strong colour that ends at this element's lower edge, or never. */ colour?: HTMLElement | true }

const shell = window.Shell?.glass?.() && window.Shell.crown ? window.Shell : null, screen = document.querySelector<HTMLElement>('#screen')!;
const title = h('span', { class: 'nav-title', 'aria-hidden': 'true' }), left = h('div', { class: 'nav-side' }), right = h('div', { class: 'nav-side' }), bar = h('nav', { class: `nav${shell ? ' is-drawn' : ''}`, 'aria-label': 'Page' }, left, title, right);
let spec: NavSpec | null = null, small = false, clear = false, titleFrom = Infinity, clearTo = 0, away = false;

/* ---- Pictures of symbols and words, for Android ---- */
const pen = document.createElement('canvas'), g = pen.getContext('2d')!, D = Math.min(4, Math.max(2, devicePixelRatio)), kept = new Map<string, { png: string; w: number; h: number }>();
function shot(key: string, w: number, hh: number, paint: () => void): { png: string; w: number; h: number } {
  const had = kept.get(key);
  if (had) return had;
  pen.width = Math.ceil(w * D); pen.height = Math.ceil(hh * D);
  g.setTransform(D, 0, 0, D, 0, 0);
  g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round';
  paint();
  const one = { png: pen.toDataURL('image/png').split(',')[1], w, h: hh };
  kept.set(key, one);
  return one;
}
const FONT = '600 17px Inter, sans-serif';
function wordShot(text: string, most = 400): { png: string; w: number; h: number } {
  g.font = FONT; g.letterSpacing = '-0.3px';
  let s = text;
  if (g.measureText(s).width > most) { while (s.length > 1 && g.measureText(`${s}…`).width > most) s = s.slice(0, -1); s = `${s.trimEnd()}…`; }
  const w = Math.ceil(g.measureText(s).width) + 4;
  return shot(`t:${s}`, w, 26, () => { g.font = FONT; g.letterSpacing = '-0.3px'; g.textBaseline = 'middle'; g.fillText(s, 2, 13.5); });
}
/** An icon of ours, drawn from its own shapes at the size it has on the page. */
function iconShot(name: string, el: SVGElement, size: number): { png: string; w: number; h: number } {
  return shot(`i:${name}:${size}`, size, size, () => {
    for (const s of el.querySelectorAll<SVGGeometryElement>('path,circle,rect')) {
      const m = s.getCTM(), css = getComputedStyle(s), n = (a: string): number => Number(s.getAttribute(a) ?? 0), p = new Path2D(s.tagName === 'path' ? s.getAttribute('d')! : undefined);
      g.save();
      if (m) g.transform(m.a, m.b, m.c, m.d, m.e, m.f);
      if (s.tagName === 'circle') p.arc(n('cx'), n('cy'), n('r'), 0, 7); else if (s.tagName === 'rect') p.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx'));
      if (css.fill !== 'none') g.fill(p, css.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
      if (css.stroke !== 'none') { g.lineWidth = parseFloat(css.strokeWidth) || 2; g.stroke(p); }
      g.restore();
    }
  });
}
function draw(): void {
  if (!shell) return;
  if (!spec) { shell.crown!(JSON.stringify({ pads: [], away: true })); return; }
  const pads = [...bar.querySelectorAll<HTMLElement>('.nav-pad')].map((b) => {
    const r = b.getBoundingClientRect(), marks: object[] = [], svg = b.querySelector('svg'), text = b.querySelector('b')?.textContent, size = 24, words = text ? wordShot(text) : null, colour = b.dataset.colour;
    let x = -((svg ? size : 0) + (svg && words ? 5 : 0) + (words?.w ?? 0)) / 2;
    if (svg) { const s = iconShot(b.dataset.icon!, svg, size); marks.push({ ...s, x, y: -size / 2, ...(colour ? { colour } : {}) }); x += size + 5; }
    if (words) marks.push({ ...words, x, y: -words.h / 2 });
    return { id: b.dataset.id, key: `${b.dataset.icon}|${text}|${colour}`, x: r.left, y: r.top, w: r.width, h: r.height, marks };
  });
  const box = bar.getBoundingClientRect(), t = spec.title ? wordShot(spec.title, innerWidth - 2 * Math.max(left.offsetWidth, right.offsetWidth, 44) - 64) : null;
  shell.crown!(JSON.stringify({ pads, away, clear, ...(t ? { title: { ...t, x: innerWidth / 2 - t.w / 2, y: box.top + box.height / 2 - t.h / 2 } } : {}) }));
  shell.crownTitle!(small);
}

/* ---- What the page is showing ---- */
function pad(item: NavItem, id: string): HTMLElement {
  const b = h('button', { class: `nav-pad${item.text ? ' has-text' : ''}`, 'data-id': id, 'data-icon': item.icon, 'data-colour': item.colour, 'aria-label': item.label, on: { click: item.run } }, item.icon && icon(item.icon), item.text && h('b', null, item.text));
  if (item.colour) b.style.setProperty('--mark', item.colour);
  if (shell) {
    b.addEventListener('click', () => feedback.tap());
    b.addEventListener('pointerdown', () => shell.crownTouch!(id));
    for (const e of ['pointerup', 'pointercancel', 'pointerleave'] as const) b.addEventListener(e, () => shell.crownTouch!(''));
  } else pressable(b, { grow: 1.12 });
  return b;
}
/** Where the large title and the colour end is measured once and not on every step of scrolling. */
function measure(): void {
  if (!spec) return;
  const top = screen.scrollTop, box = bar.getBoundingClientRect(), line = box.top + box.height * 0.42, big = screen.querySelector('h1')?.getBoundingClientRect();
  titleFrom = big ? Math.max(8, big.bottom + top - line) : 8;
  clearTo = spec.colour === true ? Infinity : spec.colour ? spec.colour.getBoundingClientRect().bottom + top - line : 0;
  scrolled();
}
function scrolled(): void {
  const at = screen.scrollTop, s = !!spec?.title && at > titleFrom, c = at < clearTo;
  if (s !== small) { small = s; bar.classList.toggle('is-small', s); shell?.crownTitle!(s); }
  if (c !== clear) { clear = c; bar.classList.toggle('on-colour', c); shell?.crownClear!(c); }
}
let late = 0;
export const nav = {
  el: bar,
  show(next: NavSpec | undefined): void {
    spec = next ?? null; away = false;
    bar.hidden = !spec; bar.classList.remove('is-away');
    clearTimeout(late);
    if (!spec) { draw(); return; }
    title.textContent = spec.title ?? '';
    left.replaceChildren(...(spec.back ? [pad({ label: 'Back', icon: 'back', run: back }, 'back')] : []));
    right.replaceChildren(...(spec.actions ?? []).map((a, i) => pad(a, `act${(spec!.actions!.length - 1) - i}`)));
    if (!shell) for (const b of bar.querySelectorAll<HTMLElement>('.nav-pad')) bendBar(b, 0.9);
    small = false; clear = false; bar.classList.remove('is-small', 'on-colour');
    measure(); draw();
    // Once more when the page has settled: fonts and pictures may have moved the title.
    late = window.setTimeout(measure, 420);
  },
  /** Steps back while nothing is needed, as on the Relax page. */
  rest(on: boolean): void { if (!spec || on === away) return; away = on; bar.classList.toggle('is-away', on); draw(); },
};
screen.addEventListener('scroll', scrolled, { passive: true });
addEventListener('resize', () => { measure(); draw(); });
void document.fonts?.ready.then(() => { kept.clear(); measure(); draw(); });
