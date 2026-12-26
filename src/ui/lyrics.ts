import { lineAt, phrases, spoken, type Mark, type Phrase } from '../core/spoken.ts';
import { voice, type Recording } from '../services/voice.ts';
import { h } from './dom.ts';
import { animate, clamp, frames, reducedMotion, smooth, Spring } from './motion.ts';

/** A piece of text that the light passes through on its own: a word, or a letter of a word that is held for long. */
interface Bit { el: HTMLElement; glow: HTMLElement | null; left: number; width: number; lift: Spring; grow: Spring; at: number; shown: number }
interface Word { mark: Mark; el: HTMLElement; bits: Bit[]; long: number; width: number; lit: number; done: boolean }
interface Line { p: Phrase; el: HTMLElement; words: Word[]; dots: HTMLElement[]; tall: number; y: Spring; wait: number; to: number }

const letters = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
/** Letters may only move apart where the script lets them: Devanagari hangs on one line, so there a word stays whole. */
const apart = (s: string): boolean => !!letters && /^[\u0020-\u024f\u2010-\u2027]+$/.test(s);

/**
 * The words as they are spoken, inside the card. Every word fills with light in time with the voice and rises a little,
 * one that is held swells letter by letter, and the lines move up one after the other, each on its own spring.
 * All that changes from frame to frame is a transform, or the light on the one word being said.
 */
export function sing(host: HTMLElement, r: Recording, o: { /** Told how loud the voice is, every frame. */ feel: (loud: number) => void; over: () => void }): { stop: () => void; hold: (on: boolean) => void } {
  const calm = reducedMotion(), stage = h('div', { class: 'ly', 'aria-hidden': 'true', lang: r.marks.some((m) => /[ऀ-ॿ]/.test(m[0])) ? 'hi' : 'en' });
  const lines = phrases(r.marks).map(build);
  let active = 0, open = true, clock = 0, going = true, loud = 0, size = 26, bye = 0, held = false;
  stage.append(...lines.map((l) => l.el));
  host.append(stage); host.classList.add('is-sung');
  size = parseFloat(getComputedStyle(stage).fontSize);
  measure(); go(0, true);
  animate(stage, [{ opacity: 0, transform: 'translate3d(0,14px,0)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'none' });
  voice.start(r, () => { going = false; bye = window.setTimeout(() => { stop(); o.over(); }, 700); });
  const halt = frames(tick), sized = new ResizeObserver(() => { measure(); settle(true); });
  sized.observe(host);

  /* ---- Building a line ---- */
  function build(p: Phrase): Line {
    const el = h('p', { class: `ly-line${p.sound ? ' is-sound' : ''}` });
    if (p.sound) { const dots = [0, 1, 2].map(() => h('i')); el.append(h('span', { class: 'ly-dots' }, dots)); return { p, el, words: [], dots, tall: 0, y: new Spring(0, 132, 20), wait: 0, to: 0 }; }
    const words = p.words.map((mark, i): Word => {
      const held = mark[2] - mark[1], long = calm ? 0 : clamp((held - 0.5) / 0.7, 0, 1), split = long > 0 && apart(mark[0]) && mark[0].length > 2;
      const parts = split ? [...letters!.segment(mark[0])].map((s) => s.segment) : [mark[0]];
      const bits = parts.map((t): Bit => ({ el: h('b', null, t), glow: long > 0 ? h('i', { class: 'ly-glow' }, t) : null, left: 0, width: 0, lift: new Spring(0, 150, 19), grow: new Spring(0, 120, 17), at: 0, shown: -1 }));
      const w = h('span', { class: 'ly-word' }, bits.map((b) => b.glow), bits.map((b) => b.el));
      if (i) el.append(' ');
      el.append(w);
      return { mark, el: w, bits, long, width: 0, lit: -1, done: false };
    });
    return { p, el, words, dots: [], tall: 0, y: new Spring(0, 132, 20), wait: 0, to: 0 };
  }
  function measure(): void {
    // Read everything first, then write: one layout for the whole page.
    for (const l of lines) { l.tall = l.el.offsetHeight; for (const w of l.words) { w.width = w.el.offsetWidth; for (const b of w.bits) { b.left = b.el.offsetLeft; b.width = b.el.offsetWidth; b.shown = -1; } } }
    for (const l of lines) for (const w of l.words) for (const b of w.bits) if (b.glow) b.glow.style.left = `${b.left}px`;
  }

  /* ---- Moving from line to line ---- */
  /** Where each line belongs. The three dots only take up room while they are shown. */
  function settle(at_once = false): void {
    const gap = 12, top = (stage.clientHeight - lines[active].tall) * 0.36;
    let y = 0; const spots = lines.map((l, i) => { const here = y; if (!l.p.sound || i === active) y += l.tall + gap; return here; });
    lines.forEach((l, i) => { l.to = top + spots[i] - spots[active]; if (at_once) { l.y.jump(l.to); l.wait = 0; } });
  }
  function go(to: number, at_once = false): void {
    active = to;
    settle(at_once);
    lines.forEach((l, i) => {
      // The lit line and those above leave first. Every one below follows a moment after the one before it.
      if (!at_once) l.wait = Math.max(0, i - to + 1) * 0.045;
      const far = Math.abs(i - to);
      l.el.classList.toggle('is-on', i === to); l.el.classList.toggle('is-past', i < to);
      l.el.style.setProperty('--far', String(Math.min(4, far)));
      if (i < to) for (const w of l.words) finish(w);
    });
  }
  function light(b: Bit, x: number): void { if (Math.abs(x - b.shown) < 0.2) return; b.shown = x; b.el.style.setProperty('--x', `${x.toFixed(1)}px`); }
  function finish(w: Word): void { if (w.done) return; w.done = true; w.lit = 1; for (const b of w.bits) { light(b, b.width + edge()); b.lift.target = 1; b.grow.target = 0; } }
  /** How wide the soft edge of the light is. */
  function edge(): number { return size * 0.95; }

  /* ---- Every frame ---- */
  function tick(dt: number): boolean {
    if (!open) return false;
    if (held) { /* Everything stands still, only the springs come to rest. */ } else if (going) {
      // The clock of the sound moves in steps. This one runs evenly beside it and is only nudged, so nothing trembles.
      const real = voice.now(), off = real - (clock + dt);
      clock = Math.abs(off) > 0.12 ? Math.max(clock > real + 0.5 ? 0 : clock, real) : clock + dt + off * 0.06;
      const line = lineAt(lines.map((l) => l.p), clock);
      if (line !== active) go(line);
    } else clock += dt;
    const now = voice.level(); loud += (now - loud) * Math.min(1, dt * (now > loud ? 26 : 7));
    o.feel(loud);
    lines.forEach((l, i) => {
      if (l.wait > 0) l.wait -= dt; else l.y.target = l.to;
      if (calm) l.y.jump(l.to);
      if (!l.y.resting || l.y.value !== l.y.target) { l.y.step(dt); if (l.y.resting) l.y.jump(l.y.target); }
      l.el.style.transform = `translate3d(0,${l.y.value.toFixed(2)}px,0)`;
      if (l.p.sound) { if (i === active) breathe(l); }
      else if (Math.abs(i - active) <= 1) for (const w of l.words) speak(w, dt, i === active);
    });
    return true;
  }
  function speak(w: Word, dt: number, on: boolean): void {
    if (on && !w.done) {
      const part = spoken(w.mark, clock);
      if (part !== w.lit) {
        w.lit = part;
        const x = part * (w.width + edge());
        for (const b of w.bits) {
          light(b, clamp(x - b.left, 0, b.width + edge()));
          if (x > b.left + edge() * 0.35) b.lift.target = 1;
          // A held letter swells while the light is on it and sinks back after.
          if (w.long) { const near = 1 - clamp(Math.abs(x - edge() * 0.6 - (b.left + b.width / 2)) / Math.max(size * 1.3, w.width * 0.45), 0, 1); b.grow.target = part > 0 && part < 1 ? near * w.long : 0; }
        }
        if (part === 1) finish(w);
      }
    }
    for (const b of w.bits) {
      if (b.lift.resting && b.grow.resting && b.lift.target === b.at) continue;
      b.lift.step(dt); b.grow.step(dt);
      if (b.lift.resting && b.grow.resting) { b.lift.jump(b.lift.target); b.grow.jump(b.grow.target); b.at = b.lift.target; }
      if (!calm) b.el.style.transform = `translate3d(0,${(-(b.lift.value * 0.055 + b.grow.value * 0.075) * size).toFixed(2)}px,0) scale(${(1 + b.grow.value * 0.11).toFixed(4)})`;
      // The glow belongs to the letters that the light has reached.
      if (b.glow) b.glow.style.opacity = (Math.max(0, b.grow.value) * clamp(b.shown / Math.max(1, b.width), 0, 1) * (0.45 + loud * 0.55)).toFixed(3);
    }
  }
  /** Three dots for a laugh or a breath: they light up one by one and shake with the voice. */
  function breathe(l: Line): void {
    const { from, to } = l.p, part = clamp((clock - from) / (to - from), 0, 1), come = smooth(from - 0.06, from + 0.26, clock), gone = smooth(to - 0.22, to, clock);
    l.dots.forEach((d, i) => { d.style.opacity = (0.28 + 0.72 * clamp(part * 3.2 - i, 0, 1)).toFixed(3); if (!calm) d.style.transform = `translate3d(0,${(-loud * 8 * Math.sin(clock * 21 + i * 1.7)).toFixed(2)}px,0)`; });
    const box = l.el.firstElementChild as HTMLElement;
    box.style.opacity = (come * (1 - gone)).toFixed(3);
    if (!calm) box.style.transform = `scale(${((0.7 + 0.3 * come) * (1 + loud * 0.16) * (1 + 0.25 * gone)).toFixed(4)})`;
  }

  /** Back to the plain words of the card. */
  function stop(): void {
    if (!open) return;
    open = false; halt(); clearTimeout(bye); sized.disconnect(); voice.stop(); o.feel(0);
    host.classList.remove('is-sung');
    animate(stage, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).finished.catch(() => undefined).then(() => stage.remove());
  }
  return { stop, hold: (on) => { held = on; voice.hold(on); } };
}
