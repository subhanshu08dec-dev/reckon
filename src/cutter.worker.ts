import { cutOut, filled, kindOf, type Ask, type Img } from './core/cutout.ts';

/** Does the heavy work beside the page, so sliders and fingers never wait. The picture is kept here in two sizes: a small one for while something is being changed, and the real one. */
let small: Img, full: Img;
self.onmessage = (e: MessageEvent<{ load?: [Img, Img]; ask?: Ask; quick?: boolean; no: number }>) => {
  const m = e.data;
  if (m.load) { [small, full] = m.load; postMessage({ no: m.no, kind: kindOf(small) }); return; }
  const out = cutOut(m.quick ? small : full, m.ask!);
  (postMessage as (v: unknown, t: Transferable[]) => void)({ no: m.no, quick: m.quick, img: out, empty: !filled(out) }, [out.d.buffer]);
};
