import type { Doc, Item, Page, TextPiece } from '../core/pdf.ts';
import { imageUrl } from '../services/pdf.ts';
import { h } from './dom.ts';

/** Turns the pieces on a page into elements. One CSS pixel is one point of the PDF; the camera scales the whole page, so lines always break in the same places. */
export const FONTS: { css: string; name: string }[] = [
  { css: 'sans-serif', name: 'Plain' }, { css: 'serif', name: 'Book' }, { css: 'sans-serif-condensed', name: 'Narrow' }, { css: 'casual', name: 'Hand' }, { css: 'cursive', name: 'Script' }, { css: 'monospace', name: 'Typed' },
];
const GENERIC = new Set(['sans-serif', 'serif', 'cursive', 'monospace']);
export const fontCss = (f: string): string => (GENERIC.has(f) ? f : `"${f}", sans-serif`);
/** Text that sizes itself never gets wider than this. */
export const widest = (p: { w: number }): number => p.w * 0.92;

/** Laid down by its middle, whatever size it really has. */
export function place(el: HTMLElement, it: { x: number; y: number; r: number }, s = 1): void { el.style.transform = `translate(${it.x}px,${it.y}px) translate(-50%,-50%) rotate(${it.r}deg)${s === 1 ? '' : ` scale(${s})`}`; }
export function dress(el: HTMLElement, it: TextPiece, page: { w: number }): void {
  const s = el.style;
  s.fontSize = `${it.size}px`; s.fontFamily = fontCss(it.font); s.fontWeight = it.b ? '700' : '400'; s.fontStyle = it.i ? 'italic' : 'normal';
  s.color = it.color; s.textAlign = it.align; s.width = it.auto ? 'max-content' : `${it.w}px`; s.maxWidth = it.auto ? `${widest(page)}px` : 'none'; s.height = 'auto';
  el.classList.toggle('pale', ['#ffffff', '#c9ccd3'].includes(it.color));
  const span = el.firstElementChild as HTMLElement;
  span.style.textDecorationLine = it.u ? 'underline' : 'none'; span.style.backgroundColor = it.bg ?? 'transparent';
}
export function makeItem(id: string, it: Item, page: { w: number }): HTMLElement {
  let el: HTMLElement;
  if (it.t === 'text') {
    el = h('div', { class: 'it it-text', 'data-id': it.id }, h('span', null, it.text));
    dress(el, it, page);
  } else if (it.t === 'img') {
    el = h('img', { class: 'it it-img', 'data-id': it.id, src: imageUrl(id, it.src), draggable: 'false', alt: '', decoding: 'async', style: { width: `${it.w}px`, height: `${it.h}px`, opacity: it.o } });
  } else {
    el = h('div', { class: `it it-${it.k}`, 'data-id': it.id, style: { width: `${it.w}px`, height: `${it.h}px` } }, it.rects.map(([x, y, w, hh]) => h('i', { style: { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${hh}px`, background: it.color } })));
  }
  place(el, it);
  return el;
}
/** How large a text came out. Not touched by zoom or turning. */
export function sizeOf(el: HTMLElement): { w: number; h: number } { const s = getComputedStyle(el); return { w: parseFloat(s.width) || 1, h: parseFloat(s.height) || 1 }; }

/** What the phone needs to write the file: every line of text with the place it has here. */
export function exportJob(id: string, d: Doc): string {
  const host = h('div', { class: 'paper-measure' }), pen = document.createElement('canvas').getContext('2d')!;
  document.body.append(host);
  const pages = d.pages.map((p: Page) => ({ src: p.src, w: p.w, h: p.h, items: p.items.map((it) => {
    if (it.t !== 'text') return it;
    const el = makeItem(id, it, p);
    el.style.transform = 'none';
    host.replaceChildren(el);
    const at = el.getBoundingClientRect(), span = el.firstElementChild as HTMLElement, node = span.firstChild as Text | null, lines: { s: string; x: number; y: number; w: number; bg?: number[] }[] = [];
    pen.font = `${it.i ? 'italic ' : ''}${it.b ? 700 : 400} ${it.size}px ${fontCss(it.font)}`;
    const rise = Math.round(pen.measureText('x').fontBoundingBoxAscent), boxes = it.bg ? [...span.getClientRects()] : [];
    if (node) {
      const text = node.data, range = document.createRange();
      let start = 0, top = NaN;
      const cut = (end: number): void => {
        const s = text.slice(start, end).replace(/[\s\n]+$/, '');
        if (!s) return;
        range.setStart(node, start); range.setEnd(node, start + s.length);
        const rs = [...range.getClientRects()].filter((r) => r.width > 0);
        if (!rs.length) return;
        const x = Math.min(...rs.map((r) => r.left)), right = Math.max(...rs.map((r) => r.right)), y = rs[0].top, mid = y + rs[0].height / 2, b = boxes.find((r) => r.width > 0 && r.top <= mid && r.bottom >= mid);
        lines.push({ s, x: x - at.left, y: y - at.top + rise, w: right - x, ...(b ? { bg: [b.left - at.left, b.top - at.top, b.width, b.height] } : {}) });
      };
      for (let i = 0; i < text.length; i++) {
        if (text[i] === '\n') { cut(i); start = i + 1; top = NaN; continue; }
        range.setStart(node, i); range.setEnd(node, i + 1);
        const r = range.getClientRects()[0];
        if (!r || !r.width) continue;
        if (!Number.isNaN(top) && r.top > top + r.height * 0.5) { cut(i); start = i; }
        top = r.top;
      }
      cut(text.length);
    }
    return { ...it, text: undefined, w: at.width, h: at.height, lines };
  }) }));
  host.remove();
  return JSON.stringify({ name: d.name, pages });
}
