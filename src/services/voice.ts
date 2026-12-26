import { addDays, dayKey } from '../core/dates.ts';
import { linesOf, LINES, recording, words } from '../core/motivation.ts';
import { guess, type Mark } from '../core/spoken.ts';
import { SERVER } from './friends.ts';

/** The recorded lines, each with a file that says when every word comes. Fetched once and then kept on the phone, today's and tomorrow's ahead of time. */
const KEPT = 'voice', address = (i: number): string => `${SERVER}/storage/v1/object/public/reckon-voice/${recording(i)}`, times = (i: number): string => address(i).replace(/mp3$/, 'json');
let ctx: AudioContext | null = null, out: AudioNode, ear: AnalyserNode, heard: Uint8Array<ArrayBuffer>, src: AudioBufferSourceNode | null = null, turn = 0, fetched = false, began = 0;

async function get(url: string): Promise<Response> {
  const box = await caches.open(KEPT).catch(() => null), had = await box?.match(url);
  if (had) return had;
  const r = await fetch(url);
  // Recordings are added on the server over time, so one can be missing for now.
  if (!r.ok) throw new Error(r.status === 400 || r.status === 404 ? 'not yet' : 'voice');
  await box?.put(url, r.clone()).catch(() => undefined);
  return r;
}
function setUp(): AudioContext {
  if (ctx) return ctx;
  const c = ctx = new AudioContext({ latencyHint: 'interactive' });
  // More chest, and loud without breaking up on a small speaker.
  const chest = c.createBiquadFilter(), press = c.createDynamicsCompressor(), gain = c.createGain();
  chest.type = 'lowshelf'; chest.frequency.value = 170; chest.gain.value = 5;
  press.threshold.value = -20; press.ratio.value = 4; press.attack.value = 0.004; press.release.value = 0.16;
  gain.gain.value = 1.25; ear = c.createAnalyser(); ear.fftSize = 512; heard = new Uint8Array(ear.fftSize);
  chest.connect(press).connect(gain).connect(ear).connect(c.destination); out = chest;
  return c;
}
export interface Recording { sound: AudioBuffer; marks: Mark[] }
export const voice = {
  /** Gets a line ready to speak. */
  async load(i: number): Promise<Recording> {
    const c = setUp();
    void c.resume();
    const [data, marks] = await Promise.all([get(address(i)).then((r) => r.arrayBuffer()), get(times(i)).then((r) => r.json() as Promise<Mark[]>).catch(() => null)]), sound = await c.decodeAudioData(data), w = words(LINES[i]);
    return { sound, marks: marks?.length ? marks : guess(`${w.text} ${w.shout}`, sound.duration) };
  },
  start(r: Recording, done: () => void): void {
    voice.stop();
    const c = setUp(), s = src = c.createBufferSource();
    void c.resume();
    s.buffer = r.sound; s.connect(out); s.onended = () => { if (src === s) { src = null; done(); } };
    began = c.currentTime + 0.04; s.start(began);
  },
  /** Seconds into the line, as the ear hears it. */
  now: (): number => (ctx ? ctx.currentTime - began - Math.min(0.25, ctx.outputLatency || 0) : 0),
  hold(on: boolean): void { void (on ? ctx?.suspend() : ctx?.resume()); },
  stop(): void { turn++; const s = src; src = null; try { s?.stop(); } catch { /* already over */ } },
  /** Changes with every start and stop, so that a slow load can tell it is no longer wanted. */
  get turn(): number { return turn; },
  /** How loud it is this moment, 0 to 1. */
  level(): number {
    if (!src || ctx?.state !== 'running') return 0;
    ear.getByteTimeDomainData(heard);
    let sum = 0; for (const v of heard) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / heard.length) * 3.2);
  },
  /** Gets the lines of today and tomorrow, and lets go of the ones that no longer belong to the pack. */
  async ready(): Promise<void> {
    if (fetched || !navigator.onLine) return;
    fetched = true;
    const t = dayKey(new Date());
    try {
      for (const i of [...linesOf(t), ...linesOf(addDays(t, 1))]) for (const url of [address(i), times(i)]) await get(url).catch(() => { fetched = false; });
      const box = await caches.open(KEPT), now = new Set(LINES.flatMap((_, i) => [address(i), times(i)]));
      for (const r of await box.keys()) if (!now.has(r.url)) await box.delete(r);
    } catch { fetched = false; }
  },
};
