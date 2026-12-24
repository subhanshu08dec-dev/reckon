import { svg } from './dom.ts';

/**
 * Real lensing: content passing under the rim of a glass control bends, as it does in Liquid Glass.
 * A map holds, for each point, which way and how far to look. Only Chromium (and so Android) can use
 * one behind an element. Everywhere else the frosted glass from glass.css stays as it is.
 */
const works = 'chrome' in window && CSS.supports('backdrop-filter', 'url(#a) blur(1px)');
let uid = 0;

export function bendEdges(el: HTMLElement, blur: number, rim: number): void {
  if (!works || matchMedia('(prefers-reduced-transparency: reduce)').matches) return;
  const id = `bend${uid++}`;
  const box = svg(`<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" color-interpolation-filters="sRGB"><feImage result="map" x="0" y="0" preserveAspectRatio="none"/><feDisplacementMap in="SourceGraphic" in2="map" scale="${rim * 2}" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`);
  document.body.append(box);
  const filter = box.querySelector('filter')!, image = box.querySelector('feImage')!;
  let last = '';
  new ResizeObserver(() => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight), key = `${w}x${h}`;
    if (!w || key === last) return;
    last = key;
    const href = map(w, h, rim), ready = new Image();
    // The style points at the filter only once its map has loaded, so the glass never flashes empty.
    ready.onload = () => {
      for (const n of [filter, image]) { n.setAttribute('width', String(w)); n.setAttribute('height', String(h)); }
      image.setAttribute('href', href);
      el.style.backdropFilter = `blur(${blur}px) url(#${id}) saturate(1.8)`;
    };
    ready.src = href;
  }).observe(el);
}

/** Red and green store the sideways and up-down pull. Flat in the middle, steep at the rim. */
function map(w: number, h: number, rim: number): string {
  const c = document.createElement('canvas'), ctx = c.getContext('2d')!, r = Math.min(w, h) / 2;
  c.width = w; c.height = h;
  const img = ctx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const cx = Math.min(Math.max(x + 0.5, r), w - r), cy = Math.min(Math.max(y + 0.5, r), h - r), dx = x + 0.5 - cx, dy = y + 0.5 - cy, dist = Math.hypot(dx, dy) || 1;
    const t = Math.min(1, Math.max(0, 1 - (r - dist) / rim)), pull = 1 - Math.sqrt(1 - t * t), i = (y * w + x) * 4;
    d[i] = 128 - (dx / dist) * pull * 127; d[i + 1] = 128 - (dy / dist) * pull * 127; d[i + 2] = 128; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}
