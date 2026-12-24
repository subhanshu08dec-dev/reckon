import { flow, roundSpec, sizeText } from '../app.ts';
import { effectiveConfig, makeQuestion } from '../core/generator.ts';
import { pick } from '../core/random.ts';
import { OPS, OP_INFO, type Difficulty, type Digits, type Op } from '../core/types.ts';
import { back, push, type Screen } from '../router.ts';
import { store } from '../services/store.ts';
import { h, plural } from '../ui/dom.ts';
import { icon, sign } from '../ui/icons.ts';
import { segment, type Lens } from '../ui/lens.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { openSheet } from '../ui/sheet.ts';
import { Tube } from '../ui/tube.ts';

const SIZES = ['1', '2', '3'];
const LEVELS: { id: Difficulty; name: string; about: string }[] = [
  { id: 'easy', name: 'Easy', about: 'Friendlier numbers, with few carries or borrows.' },
  { id: 'normal', name: 'Normal', about: 'Any numbers of the size you picked.' },
  { id: 'hard', name: 'Hard', about: 'Mostly carries, borrows and big tables. Wrong answers look very close.' },
];

export function setupScreen(op: Op | 'mix'): Screen {
  const mix = op === 'mix';
  const sample = (): ReturnType<typeof makeQuestion> => { const o = mix ? pick(Math.random, OPS) : op; return makeQuestion(o, store.data.configs[o], roundSpec(o).rules); };
  let q = sample(), shownOp = q.op;
  const a = new Roll(q.a, 'num'), b = new Roll(q.b, 'num'), signBox = h('span', { class: 'q-sign' }, sign(q.op));
  const line = h('div', { class: 'q', 'aria-hidden': 'true' }, a.el, signBox, b.el);
  const size = (): void => { line.style.setProperty('--len', String(String(q.a).length + String(q.b).length)); };
  const another = (): void => {
    q = sample();
    a.set(q.a); b.set(q.b); size();
    if (q.op !== shownOp) { shownOp = q.op; signBox.replaceChildren(sign(q.op)); }
  };
  size();

  const hero = h('section', { class: 'hero', 'data-op': op },
    h('header', { class: 'top' }, pressable(h('button', { class: 'round-btn on-color', 'aria-label': 'Back', on: { click: back } }, icon('back')), { grow: 1.14 }), h('h1', null, mix ? 'Random round' : OP_INFO[op].name)),
    pressable(h('button', { class: 'hero-sample', 'aria-label': 'Show another example', on: { click: another } }, line), { grow: 1.02 }));

  const summary = h('span', { class: 'plan-text' });
  const describe = (): void => {
    const s = store.data.settings;
    summary.replaceChildren(h('b', null, s.lengthMode === 'time' ? plural(s.minutes, 'minute') : plural(s.questions, 'question')), h('small', null, LEVELS.find((l) => l.id === s.difficulty)!.name));
  };
  describe();
  const plan = pressable(h('button', { class: 'plan  card', on: { click: () => openPlan(() => { describe(); another(); }) } }, summary, h('span', { class: 'plan-more' }, 'Change', icon('next'))), { grow: 1.015 });
  const start = pressable(h('button', { class: 'cta', on: { click: () => { flow.spec = roundSpec(op); push({ name: 'practice' }, { question: line }); } } }, 'Start'), { grow: 1.03 });

  const el = h('main', { class: 'setup', 'data-op': op }, hero, h('div', { class: 'setup-body' }, mix ? mixList() : pickers(op, another), plan), h('footer', { class: 'dock' }, start));
  let timer = 0;
  return { el, enter: () => { if (mix) timer = window.setInterval(() => { if (!document.hidden) another(); }, 2600); }, leave: () => clearInterval(timer) };
}

/** Two independent digit pickers. Sizes that can't work together are explained instead of failing later. */
function pickers(op: Op, changed: () => void): HTMLElement {
  const note = h('p', { class: 'setup-note', 'aria-live': 'polite' });
  const cfg = (): { a: Digits; b: Digits } => store.data.configs[op];
  const say = (): void => {
    const c = cfg(), real = effectiveConfig(op, c, store.data.settings);
    note.textContent = op === 'sub' && real.a !== c.a ? 'The larger number goes first, so answers stay above zero.' : '';
  };
  const save = (next: { a: Digits; b: Digits }): void => { store.update({ configs: { ...store.data.configs, [op]: next } }); say(); changed(); };
  const first: Lens = segment('Digits in the first number', SIZES, cfg().a - 1, (i) => {
    const a = (i + 1) as Digits, b = op === 'div' && cfg().b > a ? a : cfg().b;
    if (b !== cfg().b) second.set(b - 1);
    save({ a, b });
  });
  const second: Lens = segment('Digits in the second number', SIZES, cfg().b - 1, (i) => {
    const b = (i + 1) as Digits, a = op === 'div' && b > cfg().a ? b : cfg().a;
    if (a !== cfg().a) first.set(a - 1);
    save({ a, b });
  });
  say();
  return h('div', { class: 'pickers' },
    h('div', { class: 'picker' }, h('span', null, h('b', null, op === 'div' ? 'Number' : 'First number'), h('small', null, 'digits')), first.el),
    h('div', { class: 'picker' }, h('span', null, h('b', null, op === 'div' ? 'Divided by' : 'Second number'), h('small', null, 'digits')), second.el), note);
}
function mixList(): HTMLElement {
  return h('div', { class: 'list  card' }, OPS.map((op) => pressable(h('button', { class: 'row', 'data-op': op, on: { click: () => push({ name: 'setup', op }) } },
    h('i', { class: 'op-dot' }, sign(op)), h('span', { class: 'row-text' }, h('b', null, OP_INFO[op].name)), h('span', { class: 'row-value' }, sizeText(op)), icon('next')), { grow: 1 })));
}

function openPlan(done: () => void): void {
  openSheet('Your round', (close) => [lengthControl(), difficultyControl(), pressable(h('button', { class: 'cta', on: { click: close } }, 'Done'))], done);
}

/** Questions or minutes, each with its own slider. Shared with Settings. */
export function lengthControl(): HTMLElement {
  const s = store.data.settings, body = h('div', { class: 'length-slider' });
  const draw = (): void => {
    const time = store.data.settings.lengthMode === 'time';
    const text = (v: number): string => plural(v, time ? 'minute' : 'question');
    const value = time ? store.data.settings.minutes : store.data.settings.questions;
    const label = new Roll(value, 'num'), unit = h('span', null, text(value).replace(/^\d+/, ''));
    const tube = new Tube({ value, tint: true, input: {
      label: time ? 'Minutes per round' : 'Questions per round', min: time ? 1 : 10, max: time ? 10 : 50, step: time ? 1 : 5, text,
      onInput: (v) => { label.set(v); unit.textContent = text(v).replace(/^\d+/, ''); store.set(time ? 'minutes' : 'questions', v); },
    } });
    body.replaceChildren(h('p', { class: 'length-value' }, label.el, unit), tube.el);
  };
  draw();
  const mode = segment('Round length', ['Questions', 'Time'], s.lengthMode === 'time' ? 1 : 0, (i) => { store.set('lengthMode', i ? 'time' : 'questions'); draw(); });
  mode.el.classList.add('wide');
  return h('div', { class: 'control' }, h('h3', null, 'Round length'), mode.el, body);
}
export function difficultyControl(): HTMLElement {
  const at = LEVELS.findIndex((l) => l.id === store.data.settings.difficulty), about = h('p', { class: 'control-note', 'aria-live': 'polite' }, LEVELS[at].about);
  const pickLevel = segment('Difficulty', LEVELS.map((l) => l.name), at, (i) => { store.set('difficulty', LEVELS[i].id); about.textContent = LEVELS[i].about; });
  pickLevel.el.classList.add('wide');
  return h('div', { class: 'control' }, h('h3', null, 'Difficulty'), pickLevel.el, about);
}
