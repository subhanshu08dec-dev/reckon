import { feedback } from '../services/feedback.ts';
import { h } from './dom.ts';
import { clamp, frames, reducedMotion } from './motion.ts';
import { Roll } from './roll.ts';

/**
 * A length of time as a fuse. One mark is one minute. A match stands still in the middle, and the fuse is pulled along
 * under it: what lies left of the match is the time that was chosen. Once it is lit, the same fuse burns down to nothing.
 */
const GAP = 11, MAX = 180, TALL = 92;
export class Fuse {
  readonly el: HTMLElement;
  private canvas = h('canvas'); private g = this.canvas.getContext('2d')!; private roll = new Roll('No limit', 'num');
  private head = h('div', { class: 'match-head', 'aria-hidden': 'true' }, h('i', { class: 'mini-fire' }), this.roll.el);
  private v = 0; private shown = -1; private w = 0; private burning = false; private stop: (() => void) | null = null; private ticked = 0;
  private sparks: { x: number; y: number; vx: number; vy: number; t: number; life: number }[] = [];
  private colors = ['#a62bff', '#ff5ce1', '#ffd9f8'];
  private sized = new ResizeObserver(() => { const w = this.el.clientWidth, d = Math.min(3, devicePixelRatio); if (!w) return; this.w = w; this.canvas.width = w * d; this.canvas.height = TALL * d; this.g.setTransform(d, 0, 0, d, 0, 0); this.draw(); });

  constructor(value: number, private changed: (minutes: number) => void) {
    this.v = value;
    this.el = h('div', { class: 'fuse', role: 'slider', tabindex: '0', 'aria-label': 'Length of the session in minutes', 'aria-valuemin': 0, 'aria-valuemax': MAX }, this.canvas, h('i', { class: 'match-stick' }), this.head);
    this.drag();
    this.sized.observe(this.el);
    this.label(false);
  }
  get value(): number { return Math.round(clamp(this.v, 0, MAX)); }
  tint(mid: string, lit: string, core: string): void { this.colors = [mid, lit, core]; this.draw(); }
  /** Pulls the fuse to a length. */
  to(minutes: number): void {
    this.halt();
    const from = this.v, t0 = performance.now(), ms = reducedMotion() ? 1 : 420 + Math.min(260, Math.abs(minutes - from) * 4);
    this.stop = frames(() => { const t = Math.min(1, (performance.now() - t0) / ms); this.move(from + (minutes - from) * (1 - (1 - t) ** 4)); if (t === 1) { this.v = minutes; this.stop = null; this.label(); this.draw(); return false; } });
  }
  /** Burns with this many minutes left. Call it again and again while time passes. */
  burn(left: number, on: boolean): void {
    if (!this.burning) { this.halt(); this.burning = true; this.el.classList.add('burns'); this.el.setAttribute('aria-disabled', 'true'); }
    this.el.classList.toggle('glows', on);
    this.v = Math.max(0, left); this.label(true);
    if (on && !this.stop && !reducedMotion()) {
      let was = performance.now();
      this.stop = frames(() => { const now = performance.now(); if (now - was < 30) return; const dt = Math.min(0.1, (now - was) / 1000); was = now; this.v = Math.max(0, this.v - dt / 60); this.fly(dt); this.draw(); });
    } else if (!on) { this.halt(); this.sparks = []; this.draw(); } else this.draw();
  }
  /** Back to choosing. */
  ready(value: number): void { if (!this.burning) return; this.burning = false; this.sparks = []; this.el.classList.remove('burns', 'glows'); this.el.removeAttribute('aria-disabled'); this.to(value); }
  end(): void { this.halt(); this.sized.disconnect(); }

  private halt(): void { this.stop?.(); this.stop = null; }
  private move(v: number): void { this.v = v; this.label(); this.draw(); }
  private label(animated = true): void {
    const n = this.burning ? Math.ceil(this.v) : this.value, text = this.burning ? (this.v <= 0 ? 'Done' : this.v < 1 ? `${Math.ceil(this.v * 60)}s` : `${n} min`) : n ? `${n} min` : 'No limit';
    this.roll.set(text, animated, n >= this.shown);
    if (n === this.shown) return;
    const first = this.shown < 0;
    this.shown = n;
    this.el.classList.toggle('is-set', n > 0);
    this.el.setAttribute('aria-valuenow', String(n)); this.el.setAttribute('aria-valuetext', n ? `${n} minutes` : 'No limit');
    if (first || this.burning) return;
    if (performance.now() - this.ticked > 38) { this.ticked = performance.now(); feedback.tick(); }
    this.changed(n);
  }
  private fly(dt: number): void {
    const cx = this.w / 2;
    if (Math.random() < dt * 26) this.sparks.push({ x: cx, y: 46 + Math.random() * 8, vx: (Math.random() - 0.35) * 90, vy: -30 - Math.random() * 80, t: 0, life: 0.35 + Math.random() * 0.5 });
    for (const s of this.sparks) { s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 190 * dt; }
    this.sparks = this.sparks.filter((s) => s.t < s.life);
  }
  private draw(): void {
    const { g, w, v } = this, cx = w / 2, mid = 50;
    if (!w) return;
    g.clearRect(0, 0, w, TALL);
    g.lineCap = 'round';
    for (let i = Math.max(0, Math.ceil(v - cx / GAP)); i <= Math.min(MAX, Math.floor(v + cx / GAP)); i++) {
      const x = cx + (i - v) * GAP, far = Math.abs(x - cx) / cx, near = Math.max(0, 1 - Math.abs(x - cx) / 74), tall = (i % 5 ? 13 : 21) + 15 * near * near * (3 - 2 * near), lit = i <= v && v > 0, fade = Math.min(1, (1 - far) * 2.4);
      g.globalAlpha = fade * (lit ? 1 : 0.34);
      g.strokeStyle = lit ? (near > 0.72 ? this.colors[2] : near > 0.25 ? this.colors[1] : this.colors[0]) : '#fff';
      g.lineWidth = i % 5 ? 2.6 : 3.2;
      g.beginPath(); g.moveTo(x, mid - tall / 2); g.lineTo(x, mid + tall / 2); g.stroke();
      if (i % 10 === 0 && Math.abs(x - cx) > 15) { g.globalAlpha = fade * (lit ? 0.95 : 0.6); g.fillStyle = '#fff'; g.font = '600 12px Inter, sans-serif'; g.textAlign = 'center'; g.fillText(String(i), x, 88); }
    }
    if (this.burning && this.el.classList.contains('glows')) {
      const r = 26 + Math.random() * 5, glow = g.createRadialGradient(cx, mid, 0, cx, mid, r);
      glow.addColorStop(0, '#fff'); glow.addColorStop(0.18, this.colors[2]); glow.addColorStop(0.42, `${this.colors[1]}99`); glow.addColorStop(1, `${this.colors[0]}00`);
      g.globalAlpha = 0.95; g.fillStyle = glow; g.beginPath(); g.arc(cx, mid, r, 0, 7); g.fill();
      for (const s of this.sparks) { g.globalAlpha = 1 - s.t / s.life; g.fillStyle = s.t < s.life / 3 ? '#fff' : this.colors[1]; g.beginPath(); g.arc(s.x, s.y, 1.7, 0, 7); g.fill(); }
    }
    g.globalAlpha = 1;
  }
  private drag(): void {
    let id = -1, x0 = 0, y0 = 0, v0 = 0, x = 0, t = 0, speed = 0, moved = false;
    this.el.addEventListener('pointerdown', (e) => { if (this.burning || id >= 0) return; this.halt(); id = e.pointerId; x0 = x = e.clientX; y0 = e.clientY; v0 = this.v; t = e.timeStamp; speed = 0; moved = false; });
    this.el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      if (!moved) { if (Math.abs(e.clientX - x0) < 5 || Math.abs(e.clientY - y0) > Math.abs(e.clientX - x0)) return; moved = true; this.el.setPointerCapture(id); this.el.classList.add('pulled'); x0 = e.clientX; }
      const dt = e.timeStamp - t;
      if (dt > 0) { speed += ((e.clientX - x) / dt - speed) * Math.min(1, dt / 40); x = e.clientX; t = e.timeStamp; }
      const want = v0 - (e.clientX - x0) / GAP;
      this.move(want < 0 ? want * 0.25 : want > MAX ? MAX + (want - MAX) * 0.25 : want);
    });
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      id = -1; this.el.classList.remove('pulled');
      if (!moved) { if (e.type === 'pointerup') { const r = this.el.getBoundingClientRect(); this.to(clamp(Math.round(this.v + (e.clientX - r.left - r.width / 2) / GAP), 0, MAX)); } return; }
      const push = e.timeStamp - t > 70 ? 0 : -speed * 260 / GAP;
      this.to(clamp(Math.round(this.v + push), 0, MAX));
    };
    this.el.addEventListener('pointerup', up); this.el.addEventListener('pointercancel', up);
    this.el.addEventListener('keydown', (e) => { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key]; if (!by || this.burning) return; e.preventDefault(); this.to(clamp(this.value + by, 0, MAX)); });
  }
}
