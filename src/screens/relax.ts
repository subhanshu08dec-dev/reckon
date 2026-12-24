import { clock, isScene, SCENES, type SceneId } from '../core/scenes.ts';
import { back, type Screen } from '../router.ts';
import { hush, keepAwake, play, ring, silence } from '../services/ambience.ts';
import { feedback } from '../services/feedback.ts';
import { store } from '../services/store.ts';
import { h, plural } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { segment } from '../ui/lens.ts';
import { animate, burst, EASE, reducedMotion } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { makeScene, type Scene } from '../ui/scenes.ts';
import { openSheet, toast } from '../ui/sheet.ts';
import { Tube } from '../ui/tube.ts';

const TIMES = [20, 30, 40];
type State = 'setup' | 'running' | 'paused' | 'done';

/** A place to rest: one scene, its sound, and a timer that ends with soft bells. */
export function relaxScreen(asked?: SceneId): Screen {
  const s = store.data.settings;
  let id: SceneId = asked ?? (isScene(s.relaxScene) ? s.relaxScene : 'fire'), minutes = Math.min(120, Math.max(1, s.relaxMinutes)), state: State = 'setup';
  let endAt = 0, left = minutes * 60, tick = 0, quiet = 0, hops = 0, scene: Scene = makeScene(id);

  const stage = h('div', { class: 'relax-stage' }, scene.el), time = h('div', { class: 'relax-time num', role: 'timer' }), say = h('p', { class: 'relax-say', 'aria-live': 'polite' });
  const picks = SCENES.map((x) => h('button', { class: `pick place-${x.id}`, 'aria-label': x.name, on: { click: () => choose(x.id) } }, h('i', null, icon(x.id)), h('span', null, x.name)));
  const custom = (): boolean => !TIMES.includes(minutes);
  const times = segment('Minutes', [...TIMES.map((t) => `${t} min`), 'Custom'], custom() ? 3 : TIMES.indexOf(minutes), (i) => { if (i === 3) askTime(); else setMinutes(TIMES[i]); });
  times.el.classList.add('wide');
  // Tapping "Custom" again opens it again.
  times.el.addEventListener('click', (e) => { if ((e.target as Element).closest('.lens-item') === times.el.querySelector('.lens-track .lens-item:last-child') && times.index === 3 && !document.querySelector('.sheet')) askTime(); });
  const start = pressable(h('button', { class: 'cta relax-go', on: { click: begin } }, icon('play'), 'Start'), { grow: 1.03 });
  const panel = h('section', { class: 'relax-panel' }, h('div', { class: 'picks', role: 'group', 'aria-label': 'Sound' }, picks), times.el, start);
  const hold = h('button', { class: 'round-btn on-color big', on: { click: () => (state === 'paused' ? resume() : pause()) } });
  const stop = h('button', { class: 'round-btn on-color big', 'aria-label': 'End now', on: { click: reset } }, icon('close'));
  const controls = h('div', { class: 'relax-controls' }, pressable(stop, { grow: 1.12 }), pressable(hold, { grow: 1.12 }));
  const okay = h('div', { class: 'relax-end' }, pressable(h('button', { class: 'cta', on: { click: reset } }, 'I’m refreshed'), { grow: 1.03 }), pressable(h('button', { class: 'cta quiet', on: { click: more } }, '5 more minutes'), { grow: 1.03 }));
  const el = h('main', { class: 'relax' }, stage, h('i', { class: 'relax-veil' }), h('i', { class: 'relax-rays', 'aria-hidden': 'true' }),
    h('header', { class: 'top' }, pressable(h('button', { class: 'round-btn on-color', 'aria-label': 'Back', on: { click: back } }, icon('back')), { grow: 1.14 }), h('h1', null, 'Relax')),
    h('div', { class: 'relax-clock' }, time, say), panel, controls, okay);
  el.addEventListener('pointerdown', () => { if (state === 'running') wake(); });
  document.addEventListener('visibilitychange', seen);
  mark(); draw(); to('setup');

  return { el, enter: () => { keepAwake(true); void sound(); }, leave: () => { clearInterval(tick); clearTimeout(quiet); clearInterval(hops); document.removeEventListener('visibilitychange', seen); scene.stop(); hush(); silence(); keepAwake(false); window.Shell?.timer?.(0); } };

  async function sound(): Promise<void> { if (!(await play(id)) && el.isConnected) toast('This sound could not be loaded.'); }
  function to(next: State): void {
    state = next;
    el.dataset.state = next;
    for (const [part, on] of [[panel, next === 'setup'], [controls, next === 'running' || next === 'paused'], [okay, next === 'done']] as const) part.inert = !on;
    hold.replaceChildren(icon(next === 'paused' ? 'play' : 'pause'));
    hold.setAttribute('aria-label', next === 'paused' ? 'Continue' : 'Pause');
    say.textContent = next === 'done' ? 'Time’s up. Welcome back.' : next === 'paused' ? 'Paused' : SCENES.find((x) => x.id === id)!.about;
    wake();
  }
  /** While resting, everything but the time steps back. A touch brings it forward. */
  function wake(): void {
    el.classList.remove('is-still');
    clearTimeout(quiet);
    if (state === 'running') quiet = window.setTimeout(() => el.classList.add('is-still'), 4000);
  }
  function mark(): void { picks.forEach((p, i) => p.setAttribute('aria-pressed', String(SCENES[i].id === id))); }
  function choose(next: SceneId): void {
    if (next === id) { scene.bead.hop(16); return; }
    id = next;
    feedback.tap();
    store.set('relaxScene', id);
    const old = scene, coming = makeScene(id);
    scene = coming;
    stage.append(coming.el);
    animate(coming.el, [{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-in-out' }).finished.finally(() => { old.stop(); old.el.remove(); });
    mark(); to(state);
    void sound();
  }
  function setMinutes(m: number): void { minutes = m; left = m * 60; store.set('relaxMinutes', m); draw(); }
  function draw(): void {
    const text = clock(state === 'done' ? 0 : left);
    if (time.textContent !== text) time.textContent = text;
  }
  function askTime(): void {
    const roll = new Roll(minutes, 'num'), unit = h('span', null, minutes === 1 ? ' minute' : ' minutes');
    let m = minutes;
    const tube = new Tube({ value: m, tint: true, input: { label: 'Minutes', min: 1, max: 120, step: 1, text: (v) => plural(v, 'minute'), onInput: (v) => { m = v; roll.set(v); unit.textContent = v === 1 ? ' minute' : ' minutes'; } } });
    openSheet('Set your own time', (close) => [h('p', { class: 'length-value' }, roll.el, unit), tube.el, pressable(h('button', { class: 'cta', on: { click: () => { setMinutes(m); close(); } } }, 'Set timer'), { grow: 1.02 })],
      () => times.set(custom() ? 3 : TIMES.indexOf(minutes)));
  }
  function run(): void {
    endAt = Date.now() + left * 1000;
    window.Shell?.timer?.(endAt);
    clearInterval(tick);
    tick = window.setInterval(() => { left = (endAt - Date.now()) / 1000; if (left <= 0) finish(); else draw(); }, 200);
  }
  function begin(): void { feedback.tap(); store.set('relaxScene', id); left = minutes * 60; to('running'); run(); void sound(); scene.bead.nudge(); }
  function pause(): void { left = Math.max(1, (endAt - Date.now()) / 1000); clearInterval(tick); window.Shell?.timer?.(0); hush(0.8); to('paused'); draw(); }
  function resume(): void { to('running'); run(); void sound(); }
  function finish(): void {
    clearInterval(tick);
    const late = Date.now() - endAt;
    left = 0;
    to('done'); draw(); hush(2.5);
    // In the background Android rings instead. Coming back much later needs no alarm at all.
    if (!document.hidden && late < 60_000) alarm();
  }
  function alarm(): void {
    window.Shell?.timer?.(0);
    ring(store.data.settings.haptics);
    scene.bead.mood('happy');
    if (reducedMotion()) return;
    const jump = (): void => {
      scene.bead.hop(20);
      const r = scene.bead.el.getBoundingClientRect(), box = el.getBoundingClientRect();
      burst(el, { x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2, count: 16, colors: ['#fff', '#ffd34d', '#ff8fb0', '#8fe3ff'], spread: 170, size: 8, lift: 30 });
    };
    jump();
    hops = window.setInterval(() => { if (state === 'done') jump(); else clearInterval(hops); }, 2500);
    animate(time, [{ transform: 'scale(.86)' }, { transform: 'none' }], { ease: EASE.bounce, fill: 'none' });
  }
  function seen(): void { if (!document.hidden && state === 'running' && Date.now() >= endAt) finish(); }
  function calmDown(): void { clearInterval(hops); silence(); window.Shell?.timer?.(0); clearInterval(tick); const old = scene; if (state === 'done') { scene = makeScene(id); stage.append(scene.el); animate(scene.el, [{ opacity: 0 }, { opacity: 1 }], { duration: 500 }).finished.finally(() => { old.stop(); old.el.remove(); }); } }
  function reset(): void { feedback.tap(); calmDown(); left = minutes * 60; to('setup'); draw(); void sound(); }
  function more(): void { feedback.tap(); calmDown(); left = 300; to('running'); run(); draw(); void sound(); }
}
