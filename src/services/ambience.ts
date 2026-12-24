import type { SceneId } from '../core/scenes.ts';

/** Endless background sound. A recording never just starts again: its end melts into its beginning. */
const CROSS = 4;
let ctx: AudioContext | null = null;
const loaded = new Map<SceneId, Promise<AudioBuffer>>();
interface Player { gain: GainNode; id: SceneId; timer: number; voices: AudioBufferSourceNode[] }
let now: Player | null = null, wanted: SceneId | null = null, bell = 0;

function context(): AudioContext { ctx ??= new AudioContext({ latencyHint: 'playback' }); if (ctx.state !== 'running') void ctx.resume(); return ctx; }
function load(id: SceneId): Promise<AudioBuffer> {
  let job = loaded.get(id);
  if (!job) {
    loaded.clear(); // one decoded recording is over 20 MB, so only the current one is kept
    job = fetch(`sounds/${id}.mp3`).then((r) => { if (!r.ok) throw new Error('sound'); return r.arrayBuffer(); }).then((d) => context().decodeAudioData(d));
    job.catch(() => loaded.delete(id));
    loaded.set(id, job);
  }
  return job;
}
const curve = (up: boolean): Float32Array => Float32Array.from({ length: 33 }, (_, i) => (up ? Math.sin : Math.cos)((i / 32) * (Math.PI / 2)));

/** Fades to this sound. Resolves to false if it could not be loaded. */
export async function play(id: SceneId, seconds = 1.6): Promise<boolean> {
  wanted = id;
  const c = context();
  if (now?.id === id) { fade(now.gain, 1, seconds); return true; }
  let buffer: AudioBuffer;
  try { buffer = await load(id); } catch { return false; }
  if (wanted !== id) return true;
  if (now) end(now, 1.4);
  const gain = c.createGain(), me: Player = { gain, id, timer: 0, voices: [] };
  gain.gain.value = 0;
  gain.connect(c.destination);
  const voice = (at: number, offset: number): void => {
    const src = c.createBufferSource(), g = c.createGain(), stop = at + buffer.duration - offset;
    src.buffer = buffer;
    g.gain.setValueCurveAtTime(curve(true), at, CROSS); g.gain.setValueCurveAtTime(curve(false), stop - CROSS, CROSS);
    src.connect(g).connect(gain);
    src.start(at, offset); src.stop(stop);
    me.voices.push(src);
    src.onended = () => { me.voices = me.voices.filter((v) => v !== src); };
    // Always one repetition ahead, because timers get lazy when the app is in the background.
    me.timer = window.setTimeout(() => voice(stop - CROSS, 0), Math.max(0, (at - c.currentTime) * 1000 + 1500));
  };
  voice(c.currentTime + 0.05, Math.random() * buffer.duration * 0.5);
  now = me;
  fade(gain, 1, seconds);
  return true;
}
function fade(g: GainNode, to: number, seconds: number): void {
  const t = context().currentTime;
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(g.gain.value, t);
  g.gain.linearRampToValueAtTime(to, t + seconds);
}
function end(p: Player, seconds: number): void {
  clearTimeout(p.timer);
  fade(p.gain, 0, seconds);
  setTimeout(() => { p.voices.forEach((v) => { try { v.stop(); } catch { /* not started yet */ } }); p.gain.disconnect(); }, seconds * 1000 + 100);
}
export function hush(seconds = 1.2): void { wanted = null; if (now) end(now, seconds); now = null; }

/** The alarm: soft bells that grow a little louder every time, with vibration, until stopped or for a minute and a half. */
export function ring(vibrate: boolean): void {
  silence();
  let round = 0;
  const strike = (): void => {
    if (round >= 36) { silence(); return; }
    const c = context(), loud = Math.min(1, 0.3 + round * 0.12);
    [0, 4, 7, 12, 7, 12].forEach((s, i) => {
      const at = c.currentTime + 0.05 + i * 0.2, f = 523.25 * 2 ** (s / 12);
      for (const [k, v, len] of [[1, 0.2, 1.7], [2.01, 0.07, 1.0], [3.98, 0.025, 0.5]] as const) {
        const osc = c.createOscillator(), g = c.createGain();
        osc.frequency.value = f * k;
        g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(v * loud, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
        osc.connect(g).connect(c.destination); osc.start(at); osc.stop(at + len + 0.05);
      }
    });
    if (vibrate && 'vibrate' in navigator) try { navigator.vibrate([260, 140, 260, 140, 420]); } catch { /* blocked by the browser */ }
    round++;
  };
  strike();
  bell = window.setInterval(strike, 2500);
}
export function silence(): void { clearInterval(bell); bell = 0; try { navigator.vibrate?.(0); } catch { /* blocked by the browser */ } }

/** Keeps the screen on. The Android app does it itself, browsers have a lock that ends whenever the page is hidden. */
let lock: { release(): Promise<void> } | null = null, awake = false;
export function keepAwake(on: boolean): void {
  awake = on;
  if (window.Shell?.awake) { window.Shell.awake(on); return; }
  if (!on) { void lock?.release().catch(() => undefined); lock = null; return; }
  void navigator.wakeLock?.request('screen').then((l) => { if (awake) lock = l; else void l.release(); }).catch(() => undefined);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && awake) keepAwake(true); });
