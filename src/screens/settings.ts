import type { Screen } from '../router.ts';
import { feedback, canVibrate } from '../services/feedback.ts';
import { store, type Settings } from '../services/store.ts';
import { canInstall, isAndroidApp, check, install, onInstallable, onUpdateState, promptInstall, updateState } from '../services/updates.ts';
import { h, plural } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { lens, toggle } from '../ui/lens.ts';
import { animate, EASE } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { openSheet, toast } from '../ui/sheet.ts';
import { Tube } from '../ui/tube.ts';
import { difficultyControl, lengthControl } from './setup.ts';

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

export function settingsScreen(): Screen {
  const s = store.data.settings;
  // The Dark / Light switch: the lens carries the sun or moon, the other side names the mode.
  const themeSwitch = lens({
    kind: 'switch', label: 'Dark mode', index: s.theme === 'dark' ? 1 : 0, magnify: 1.12, onChange: (i) => store.set('theme', i ? 'dark' : 'light'),
    items: [() => h('b', null, 'Dark'), () => h('b', null, 'Light')],
  });
  themeSwitch.el.classList.add('theme-switch');
  themeSwitch.el.querySelector('.lens-glass')!.append(h('span', { class: 'theme-icons' }, icon('sun'), icon('moon')));

  const goal = new Roll(s.goal, 'num');
  const goalTube = new Tube({ value: s.goal, tint: true, input: { label: 'Daily goal', min: 10, max: 150, step: 10, text: (v) => plural(v, 'question'), onInput: (v) => { goal.set(v); store.set('goal', v); } } });

  const off = [onUpdateState(drawUpdate), onInstallable(drawInstall)];
  const update = h('div', { class: 'update', 'aria-live': 'polite' }), installRow = h('div');
  const el = h('main', { class: 'page settings' },
    h('header', { class: 'top' }, h('h1', null, 'Settings')),
    h('section', { class: 'theme-stage' }, themeSwitch.el),
    group('Practice', h('div', { class: 'pad-in' }, lengthControl(), difficultyControl()),
      flag('randomRound', 'Random question mode', 'Adds a round on Home that shuffles all four operations.'),
      flag('negatives', 'Negative answers', 'Allows questions like 7 − 45 in subtraction.'),
      flag('decimals', 'Decimal answers', 'Allows questions like 7 ÷ 2 in division.')),
    group('Daily goal', h('div', { class: 'pad-in control' }, h('p', { class: 'length-value' }, goal.el, ' questions a day'), goalTube.el)),
    group('Feedback', flag('sound', 'Sound', null, () => feedback.right(1)), flag('haptics', 'Vibration', canVibrate ? null : 'This browser can’t control vibration.', () => feedback.tap(), !canVibrate)),
    group('Progress', flag('track', 'Track performance', 'Saves rounds to Stats. Your streak and goal count either way.'),
      h('button', { class: 'row danger', on: { click: askReset } }, h('span', { class: 'row-text' }, h('b', null, 'Reset progress')))),
    group('App', flag('autoUpdate', 'Check automatically', 'Looks for a new version when you open the app and tells you.'), update, installRow));
  drawUpdate(); drawInstall();
  return { el, leave: () => off.forEach((f) => f()) };

  function drawUpdate(): void {
    const u = updateState(), busy = u.kind === 'checking' || u.kind === 'installing';
    const text = { idle: 'Look for a newer version.', checking: 'Checking…', current: 'You have the latest version.', installing: isAndroidApp ? 'Downloading. Android then asks you to confirm.' : 'Downloading the update. The app restarts by itself.', available: '', error: '', unsupported: 'This is a preview copy. Updates work in the installed app.' }[u.kind];
    const line = u.kind === 'error' ? u.message : u.kind === 'available' ? `Version ${u.release.version}${u.release.version === __VERSION__ ? ' has a newer build' : ' is available'}.` : text;
    const button = pressable(u.kind === 'available'
      ? h('button', { class: 'cta slim', on: { click: () => void install() } }, 'Update and restart')
      : h('button', { class: `cta quiet slim${busy ? ' busy' : ''}`, disabled: busy || u.kind === 'unsupported', on: { click: () => void check() } }, 'Check for updates'), { grow: 1.02 });
    update.replaceChildren(
      h('div', { class: 'row still' }, h('span', { class: 'row-text' }, h('b', null, 'Version'), h('small', { class: 'num' }, `Build ${__BUILD__}`)), h('span', { class: 'row-value num' }, __VERSION__)),
      h('div', { class: 'pad-in' }, button, h('p', { class: `update-line is-${u.kind}` }, u.kind === 'current' && icon('check'), line),
        u.kind === 'available' && u.release.notes.length > 0 && h('ul', { class: 'update-notes' }, u.release.notes.map((n) => h('li', null, n)))));
    if (u.kind === 'available') animate(button, [{ transform: 'scale(.94)' }, { transform: 'none' }], { ease: EASE.pop, fill: 'none' });
  }
  function drawInstall(): void {
    installRow.replaceChildren(...(canInstall() ? [h('div', { class: 'pad-in' }, pressable(h('button', { class: 'cta quiet slim', on: { click: () => void promptInstall() } }, 'Install on this phone')))] : []));
  }
}

const group = (title: string, ...rows: (Node | false)[]): HTMLElement => h('section', { class: 'group' }, h('h2', null, title), h('div', { class: 'list glass' }, rows));

function flag(key: Flag, name: string, about: string | null, onTurnedOn?: () => void, disabled = false): HTMLElement {
  const t = toggle(name, store.data.settings[key] && !disabled, (on) => { store.set(key, on); if (on) onTurnedOn?.(); });
  if (disabled) { t.el.setAttribute('aria-disabled', 'true'); t.el.tabIndex = -1; }
  return h('div', { class: `row still${disabled ? ' off' : ''}` }, h('span', { class: 'row-text' }, h('b', null, name), about && h('small', null, about)), t.el);
}
function askReset(): void {
  openSheet('Reset progress?', (close) => [
    h('p', { class: 'sheet-text' }, 'This deletes your streak, stats and history from this phone. It can’t be undone. Your settings stay.'),
    pressable(h('button', { class: 'cta red', on: { click: () => { store.reset(); close(); toast('Progress reset'); } } }, 'Delete all progress')),
    pressable(h('button', { class: 'cta quiet', on: { click: close } }, 'Keep it')),
  ]);
}
