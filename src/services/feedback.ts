import { store } from './store.ts';

/** Short synthesised tones and vibration. Nothing to download, nothing to wait for. */
let ctx: AudioContext | null = null;
let out: AudioNode | null = null;

function audio(wake = true): AudioContext | null {
  if (!store.data.settings.sound) return null;
  try {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      const master = ctx.createGain(), soft = ctx.createDynamicsCompressor();
      master.gain.value = 0.5;
      master.connect(soft).connect(ctx.destination);
      out = master;
    }
    if (wake && ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}

function tone(freq: number, at: number, length: number, volume: number, type: OscillatorType = 'sine', slideTo?: number): void {
  const c = audio();
  if (!c || !out) return;
  const t = c.currentTime + at, osc = c.createOscillator(), gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + length);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + length + 0.02);
}
function whoosh(at: number, length: number, volume: number): void {
  const c = audio();
  if (!c || !out) return;
  const t = c.currentTime + at, size = Math.ceil(c.sampleRate * length), buffer = c.createBuffer(1, size, c.sampleRate), d = buffer.getChannelData(0);
  for (let i = 0; i < size; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource(), band = c.createBiquadFilter(), gain = c.createGain();
  src.buffer = buffer;
  band.type = 'bandpass'; band.Q.value = 0.8;
  band.frequency.setValueAtTime(240, t);
  band.frequency.exponentialRampToValueAtTime(1500, t + length);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + length * 0.35);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  src.connect(band).connect(gain).connect(out);
  src.start(t);
}

const SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
const note = (semitones: number): number => 587.33 * 2 ** (semitones / 12);

export const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;
function buzz(pattern: number | number[]): void {
  if (canVibrate && store.data.settings.haptics) try { navigator.vibrate(pattern); } catch { /* blocked by the browser */ }
}

let tapped = 0;
export const feedback = {
  /** Browsers only start sound after a touch, so this runs on the first one. */
  unlock: (): void => { audio(); },
  /** Setting sound up takes a moment. It happens while nothing moves, not during the first tap. */
  warm: (): void => { if (window.Shell) audio(false); },
  tap: (): void => { if (performance.now() - tapped < 80) return; tapped = performance.now(); tone(1100, 0, 0.03, 0.05, 'sine', 700); buzz(6); },
  tick: (): void => { tone(1500, 0, 0.018, 0.035); buzz(4); },
  /** A message leaves, a message comes. */
  sent: (): void => { tone(520, 0, 0.11, 0.09, 'sine', 940); buzz(8); },
  got: (): void => { tone(880, 0, 0.09, 0.09); tone(1320, 0.07, 0.14, 0.07); buzz([10, 40, 10]); },
  /** The pitch climbs with every right answer in a row. */
  right: (run: number): void => {
    const f = note(SCALE[Math.min(run - 1, SCALE.length - 1)]);
    tone(f, 0, 0.22, 0.22); tone(f * 2, 0, 0.12, 0.07); tone(f * 3, 0, 0.05, 0.03);
    buzz(12);
  },
  wrong: (): void => { tone(196, 0, 0.2, 0.2, 'triangle', 130); buzz([18, 50, 28]); },
  collect: (i: number): void => { tone(note(SCALE[i % SCALE.length]), 0, 0.12, 0.11); buzz(5); },
  finish: (): void => { [0, 4, 7, 12].forEach((s, i) => tone(note(s), i * 0.07, 0.5, 0.14)); buzz([14, 60, 30]); },
  /** The time is up. */
  ring: (): void => { for (let k = 0; k < 3; k++) [0, 7, 12].forEach((s, i) => tone(note(s), k * 0.62 + i * 0.1, 0.55, 0.2)); buzz([120, 90, 120, 260, 120, 90, 120]); },
  leap: (): void => { whoosh(0, 0.5, 0.16); buzz(10); },
  land: (): void => { tone(92, 0, 0.35, 0.4, 'sine', 48); whoosh(0, 0.7, 0.2); [0, 7, 12, 16].forEach((s, i) => tone(note(s - 12), 0.05 + i * 0.05, 0.8, 0.12)); buzz([40, 40, 20]); },
};
