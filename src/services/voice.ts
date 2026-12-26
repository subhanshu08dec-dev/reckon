import { addDays, dayKey } from '../core/dates.ts';
import { linesOf, LINES, recording } from '../core/motivation.ts';
import { SERVER } from './friends.ts';

/** The recorded lines. Each is fetched once and then kept on the phone, today's and tomorrow's ahead of time. */
const KEPT = 'voice', address = (i: number): string => `${SERVER}/storage/v1/object/public/reckon-voice/${recording(i)}`;
let ctx: AudioContext | null = null, out: AudioNode, ear: AnalyserNode, src: AudioBufferSourceNode | null = null, turn = 0, fetched = false;

async function bytes(i: number): Promise<ArrayBuffer> {
  const url = address(i), box = await caches.open(KEPT).catch(() => null), had = await box?.match(url);
  if (had) return had.arrayBuffer();
  const r = await fetch(url);
  // Recordings are added on the server over time, so one can be missing for now.
  if (!r.ok) throw new Error(r.status === 400 || r.status === 404 ? 'not yet' : 'voice');
  await box?.put(url, r.clone()).catch(() => undefined);
  return r.arrayBuffer();
}
function setUp(): AudioContext {
  if (ctx) return ctx;
  const c = ctx = new AudioContext({ latencyHint: 'interactive' });
  // More chest, and loud without breaking up on a small speaker.
  const chest = c.createBiquadFilter(), press = c.createDynamicsCompressor(), gain = c.createGain();
  chest.type = 'lowshelf'; chest.frequency.value = 170; chest.gain.value = 5;
  press.threshold.value = -20; press.ratio.value = 4; press.attack.value = 0.004; press.release.value = 0.16;
  gain.gain.value = 1.25; ear = c.createAnalyser(); ear.fftSize = 512;
  chest.connect(press).connect(gain).connect(ear).connect(c.destination); out = chest;
  return c;
}
export const voice = {
  /** Plays a line. Resolves once it speaks: to false if it could not be had, or another tap came first. */
  async play(i: number, done: () => void): Promise<boolean> {
    voice.stop();
    const mine = turn, c = setUp();
    void c.resume();
    const sound = await c.decodeAudioData(await bytes(i));
    if (mine !== turn) return false;
    const s = src = c.createBufferSource();
    s.buffer = sound; s.connect(out); s.onended = () => { if (src === s) { src = null; done(); } };
    s.start();
    return true;
  },
  stop(): void { turn++; const s = src; src = null; try { s?.stop(); } catch { /* already over */ } },
  /** How loud it is this moment, 0 to 1. */
  level(): number {
    if (!src) return 0;
    const d = new Uint8Array(ear.fftSize); ear.getByteTimeDomainData(d);
    let sum = 0; for (const v of d) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / d.length) * 3.2);
  },
  /** Gets the lines of today and tomorrow, and lets go of the ones that no longer belong to the pack. */
  async ready(): Promise<void> {
    if (fetched || !navigator.onLine) return;
    fetched = true;
    const t = dayKey(new Date());
    try {
      for (const i of [...linesOf(t), ...linesOf(addDays(t, 1))]) await bytes(i).catch(() => { fetched = false; });
      const box = await caches.open(KEPT), now = new Set(LINES.map((_, i) => address(i)));
      for (const r of await box.keys()) if (!now.has(r.url)) await box.delete(r);
    } catch { fetched = false; }
  },
};
