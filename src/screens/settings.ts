import type { Screen } from '../router.ts';
import { feedback, canVibrate } from '../services/feedback.ts';
import { openBackups, openExport, openHowItWorks, pickImport, shareBackup } from './backup.ts';
import { store, type Settings } from '../services/store.ts';
import { canInstall, isAndroidApp, check, install, onInstallable, onUpdateState, promptInstall, updateState } from '../services/updates.ts';
import { h, plural } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { segment, toggle } from '../ui/lens.ts';
import { animate, EASE } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { openSheet, toast } from '../ui/sheet.ts';
import { Tube } from '../ui/tube.ts';
import { difficultyControl, lengthControl } from './setup.ts';

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

export function settingsScreen(): Screen {
  const s = store.data.settings;
  const themeSwitch = toggle('Dark mode', s.theme === 'dark', (on) => store.update({ settings: { ...store.data.settings, theme: on ? 'dark' : 'light', autoTheme: false } }));
  themeSwitch.el.classList.add('theme-switch');

  const goal = new Roll(s.goal, 'num');
  const goalTube = new Tube({ value: s.goal, tint: true, input: { label: 'Daily goal', min: 10, max: 150, step: 10, text: (v) => plural(v, 'question'), onInput: (v) => { goal.set(v); store.set('goal', v); } } });

  const off = [onUpdateState(drawUpdate), onInstallable(drawInstall), store.subscribe((n) => {
    autoTheme.set(n.settings.autoTheme ? 1 : 0); if (themeSwitch.index !== (n.settings.theme === 'dark' ? 1 : 0)) themeSwitch.set(n.settings.theme === 'dark' ? 1 : 0);
  })];
  const autoTheme = toggle('Match the phone', s.autoTheme, (on) => store.set('autoTheme', on));
  const time = h('input', { type: 'time', value: s.remindAt, 'aria-label': 'Reminder time', on: { change: () => { if (time.value) store.set('remindAt', time.value); } } });
  const style = segment('Notification style', ['One for all', 'One per topic'], s.remindEach ? 1 : 0, (i) => store.set('remindEach', i === 1));
  style.el.classList.add('wide');
  const checks = h('div'), onShow = (): void => { if (!document.hidden) drawChecks(); };
  document.addEventListener('visibilitychange', onShow);
  drawChecks();
  const update = h('div', { class: 'update', 'aria-live': 'polite' }), installRow = h('div');
  const el = h('main', { class: 'page settings' },
    h('header', { class: 'top' }, h('h1', null, 'Settings')),
    group('Appearance', h('div', { class: 'row still' }, h('span', { class: 'row-text' }, h('b', null, 'Dark mode')), themeSwitch.el),
      h('div', { class: 'row still' }, h('span', { class: 'row-text' }, h('b', null, 'Match the phone'), h('small', null, 'Follows the phone’s dark mode.')), autoTheme.el)),
    group('Practice', h('div', { class: 'pad-in' }, lengthControl(), difficultyControl()),
      flag('randomRound', 'Random question mode', 'Adds a round on Home that shuffles all four operations.'),
      flag('negatives', 'Negative answers', 'Allows questions like 7 − 45 in subtraction.'),
      flag('decimals', 'Decimal answers', 'Allows questions like 7 ÷ 2 in division.')),
    group('Daily goal', h('div', { class: 'pad-in control' }, h('p', { class: 'length-value' }, goal.el, ' questions a day'), goalTube.el, h('p', { class: 'control-note' }, 'A day counts for your streak once you reach it.'))),
    group('Revision reminder', ...(window.Shell ? [flag('remind', 'Daily reminder', 'One a day at most, and only if something is due.', drawChecks),
      h('label', { class: 'row still' }, h('span', { class: 'row-text' }, h('b', null, 'Time')), time),
      h('div', { class: 'pad-in control' }, h('h3', null, 'Notification style'), style.el, h('p', { class: 'control-note' }, 'One per topic shows up to five, each with its own Snooze.')),
      checks, action('Send a test reminder', null, () => window.Shell!.testReminder())] : [h('div', { class: 'row still' }, h('small', null, 'Reminders need the Android app. A web page can’t send them while it’s closed.'))]),
      action('How revision works', null, openHowItWorks)),
    group('Data', action('Export', 'A full backup, or a spreadsheet of your topics.', openExport), action('Share backup', 'Send it to WhatsApp, Drive or email.', shareBackup), action('Import', 'From Reckon or from the Recall app.', pickImport), action('Automatic backups', 'Daily, the last 7 are kept.', openBackups)),
    group('Feedback', flag('sound', 'Sound', null, () => feedback.right(1)), flag('haptics', 'Vibration', canVibrate ? null : 'This browser can’t control vibration.', () => feedback.tap(), !canVibrate)),
    group('Progress', flag('track', 'Track performance', 'Saves rounds to Stats. Your streak and goal count either way.'),
      h('button', { class: 'row danger', on: { click: askReset } }, h('span', { class: 'row-text' }, h('b', null, 'Reset practice progress')))),
    group('App', flag('autoUpdate', 'Check automatically', 'Looks for a new version when you open the app and tells you.'), update, installRow));
  drawUpdate(); drawInstall();
  return { el, leave: () => { off.forEach((f) => f()); document.removeEventListener('visibilitychange', onShow); } };

  function drawChecks(): void {
    if (!window.Shell) return;
    const ok = JSON.parse(window.Shell.health()) as Record<string, boolean>;
    checks.replaceChildren(...([['notify', 'Notifications', 'Blocked, so no reminder can appear.'], ['exact', 'Exact alarms', 'Off, so reminders can come late.'], ['battery', 'Battery', 'Restricted, so reminders can be missed.']] as const).map(([k, name, bad]) =>
      h('div', { class: 'row still' }, h('span', { class: 'row-text' }, h('b', null, name), h('small', null, ok[k] ? 'Allowed' : bad)), ok[k] ? h('i', { class: 'key right' }, icon('check')) : h('button', { class: 'chip', on: { click: () => window.Shell!.fix(k) } }, 'Fix'))));
  }

  function drawUpdate(): void {
    const u = updateState(), busy = u.kind === 'checking' || u.kind === 'installing';
    const text = { idle: 'Look for a newer version.', checking: 'Checking…', current: 'You have the latest version.', installing: !isAndroidApp ? 'Downloading the update. The app restarts by itself.' : u.kind === 'installing' ? { progress: `Downloading, ${u.percent ?? 0}%`, permission: 'Turn on “Allow from this source”, then come back. The update goes on by itself.', confirm: 'Tap Update in Android’s message.', restart: 'Installing. Reckon closes for a moment.' }[u.step ?? 'progress'] : '', ready: 'The update is downloaded. Tap Install to finish.', available: '', error: '', unsupported: 'This is a preview copy. Updates work in the installed app.' }[u.kind];
    const line = u.kind === 'error' ? u.message : u.kind === 'available' ? `Version ${u.release.version}${u.release.version === __VERSION__ ? ' has a newer build' : ' is available'}.` : text;
    const button = pressable(u.kind === 'available' || u.kind === 'ready'
      ? h('button', { class: 'cta slim', on: { click: () => void install() } }, u.kind === 'ready' ? 'Install' : 'Update and restart')
      : h('button', { class: `cta quiet slim${busy ? ' busy' : ''}`, disabled: busy || u.kind === 'unsupported', on: { click: () => void check() } }, u.kind === 'installing' ? 'Updating…' : 'Check for updates'), { grow: 1.02 });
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

const action = (name: string, about: string | null, run: () => void): HTMLElement => h('button', { class: 'row', on: { click: run } }, h('span', { class: 'row-text' }, h('b', null, name), about && h('small', null, about)), icon('next'));
const group = (title: string, ...rows: (Node | false)[]): HTMLElement => h('section', { class: 'group' }, h('h2', null, title), h('div', { class: 'list  card' }, rows));

function flag(key: Flag, name: string, about: string | null, onTurnedOn?: () => void, disabled = false): HTMLElement {
  const t = toggle(name, store.data.settings[key] && !disabled, (on) => { store.set(key, on); if (on) onTurnedOn?.(); });
  if (disabled) { t.el.setAttribute('aria-disabled', 'true'); t.el.tabIndex = -1; }
  return h('div', { class: `row still${disabled ? ' off' : ''}` }, h('span', { class: 'row-text' }, h('b', null, name), about && h('small', null, about)), t.el);
}
function askReset(): void {
  openSheet('Reset progress?', (close) => [
    h('p', { class: 'sheet-text' }, 'This deletes your practice streak, stats and history from this phone. It can’t be undone. Your revision topics and settings stay.'),
    pressable(h('button', { class: 'cta red', on: { click: () => { store.reset(); close(); toast('Progress reset'); } } }, 'Delete all progress')),
    pressable(h('button', { class: 'cta quiet', on: { click: close } }, 'Keep it')),
  ]);
}
