import * as F from '../core/focus.ts';
import { SCENES } from '../core/scenes.ts';
import { push, type Screen } from '../router.ts';
import { canVibrate, feedback } from '../services/feedback.ts';
import { focus } from '../services/focus.ts';
import { canPdf, cuts, dropCut } from '../services/pdf.ts';
import { store, type Settings } from '../services/store.ts';
import { canInstall, check, install, isAndroidApp, onInstallable, onUpdateState, promptInstall, updateState } from '../services/updates.ts';
import { h, plural } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { segment, toggle } from '../ui/lens.ts';
import { animate, EASE } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { openSheet, toast } from '../ui/sheet.ts';
import { Tube } from '../ui/tube.ts';
import { openBackups, openExport, openHowItWorks, pickImport, shareBackup } from './backup.ts';
import { keepLength, readLength, showFriends } from './focus.ts';
import { difficultyControl, lengthControl } from './setup.ts';

/**
 * Settings, in the order people look for them: by the part of the app they belong to. The first page is a list of those parts
 * and a search. The search finds single settings and shows them ready to use, so nobody has to know where they live.
 */
interface Item { name: string; /** Other words people look for. */ words: string; make: () => HTMLElement | null }
interface Part { id: string; name: string; about: string; icon: Parameters<typeof icon>[0]; colour: string; groups: { title?: string; note?: string; items: Item[] }[] }
type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

/** What rows on the page do when it is left. */
let off: (() => void)[] = [];
const text = (name: string, about?: string | null): HTMLElement => h('span', { class: 'row-text' }, h('b', null, name), about && h('small', null, about));
const still = (name: string, about: string | null, control: Node | null, cls = ''): HTMLElement => h('div', { class: `row still${cls}` }, text(name, about), control);

function flag(key: Flag, name: string, about: string | null, words = '', turned?: (on: boolean) => void, disabled = false): Item {
  return { name, words: `${words} ${about ?? ''}`, make: () => {
    const t = toggle(name, store.data.settings[key] && !disabled, (on) => { store.set(key, on); turned?.(on); });
    if (disabled) { t.el.setAttribute('aria-disabled', 'true'); t.el.tabIndex = -1; }
    return still(name, about, t.el, disabled ? ' off' : '');
  } };
}
const act = (name: string, about: string | null, words: string, run: () => void): Item => ({ name, words: `${words} ${about ?? ''}`, make: () => h('button', { class: 'row', on: { click: () => { feedback.tap(); run(); } } }, text(name, about), icon('next')) });
/** A number that is set by dragging: the value large, the tube under it. */
function amount(name: string, words: string, o: { value: () => number; min: number; max: number; step: number; show: (v: number) => string; set: (v: number) => void; note?: string }): Item {
  return { name, words: `${words} ${o.note ?? ''}`, make: () => {
    const roll = new Roll(o.show(o.value()), 'num');
    return h('div', { class: 'pad-in dial-row' }, h('div', { class: 'dial-head-row' }, h('b', null, name), roll.el), new Tube({ value: o.value(), tint: true, input: { label: name, min: o.min, max: o.max, step: o.step, text: o.show, onInput: (v) => { roll.set(o.show(v)); o.set(v); } } }).el, o.note && h('p', { class: 'control-note' }, o.note));
  } };
}
const pad = (name: string, words: string, make: () => Node): Item => ({ name, words, make: () => h('div', { class: 'pad-in' }, make()) });
const android = !!window.Shell;

const PARTS: Part[] = [
  { id: 'practice', name: 'Practice', about: 'Rounds, difficulty, goal', icon: 'practise', colour: '#f57c00', groups: [
    { items: [pad('Round length', 'questions minutes time how many kitne sawal', lengthControl), pad('Difficulty', 'easy normal hard level mushkil aasan', difficultyControl)] },
    { items: [amount('Daily goal', 'streak target questions a day roz', { value: () => store.data.settings.goal, min: 10, max: 150, step: 10, show: (v) => plural(v, 'question'), set: (v) => store.set('goal', v), note: 'A day counts for your streak once you reach it.' })] },
    { title: 'Questions', items: [
      flag('randomRound', 'Random question mode', 'Adds a round on Home that shuffles all four operations.', 'mix shuffle'),
      flag('negatives', 'Negative answers', 'Allows questions like 7 − 45 in subtraction.', 'minus below zero'),
      flag('decimals', 'Decimal answers', 'Allows questions like 7 ÷ 2 in division.', 'point fraction')] },
    { items: [flag('track', 'Track performance', 'Saves rounds to Stats. Your streak and goal count either way.', 'history stats')] },
    { items: [{ name: 'Reset practice progress', words: 'delete clear stats streak history start over', make: () => h('button', { class: 'row danger', on: { click: askReset } }, text('Reset practice progress')) }] }] },
  { id: 'revision', name: 'Revision', about: 'Daily reminder', icon: 'revise', colour: '#6155f5', groups: android ? [
    { items: [flag('remind', 'Daily reminder', 'One a day at most, and only if something is due.', 'notification alarm yaad', () => redrawChecks()),
      { name: 'Reminder time', words: 'when clock hour notification', make: () => {
        const time = h('input', { type: 'time', value: store.data.settings.remindAt, 'aria-label': 'Reminder time', on: { change: () => { if (time.value) store.set('remindAt', time.value); } } });
        return h('label', { class: 'row still' }, text('Reminder time'), time);
      } }] },
    { items: [{ name: 'Notification style', words: 'one for all one per topic snooze', make: () => {
      const style = segment('Notification style', ['One for all', 'One per topic'], store.data.settings.remindEach ? 1 : 0, (i) => store.set('remindEach', i === 1));
      style.el.classList.add('wide');
      return h('div', { class: 'pad-in dial-row' }, h('div', { class: 'dial-head-row' }, h('b', null, 'Notification style')), style.el, h('p', { class: 'control-note' }, 'One per topic shows up to five, each with its own Snooze.'));
    } }] },
    { title: 'If reminders don’t arrive', items: [{ name: 'Reminder checks', words: 'notifications blocked exact alarms battery restricted fix late missing', make: checksRow }, act('Send a test reminder', null, 'try notification', () => window.Shell!.testReminder())] },
    { items: [act('How revision works', null, 'help days spaced interval schedule', openHowItWorks)] },
  ] : [{ note: 'Reminders need the Android app. A web page can’t send them while it’s closed.', items: [act('How revision works', null, 'help days spaced interval schedule', openHowItWorks)] }] },
  { id: 'focus', name: 'Focus', about: 'Goals, timer, widget', icon: 'timer', colour: '#e8430f', groups: [
    { title: 'Daily goals', note: 'A day is complete when both goals are met. Earlier days keep the goals they had.', items: (['study', 'practice'] as const).map((k) => amount(k === 'study' ? 'Study' : 'Practice', 'focus goal hours target padhai', { value: () => store.data.focus.goals[k], min: 15, max: 720, step: 15, show: (v) => F.mins(v), set: (v) => focus.setGoals({ ...store.data.focus.goals, [k]: v }) })) },
    { title: 'Timer', items: [
      amount('Usual timer length', 'fuse countdown minutes set limit', { value: readLength, min: 0, max: 180, step: 5, show: (v) => (v ? F.mins(v) : 'No limit'), set: keepLength }),
      flag('focusRing', 'Ring when time is up', 'Off, you get a silent notification.', 'sound alarm bell', () => focus.tellPhone()),
      flag('focusAwake', 'Keep the screen on', 'While the Focus page is open.', 'awake sleep display')] },
    ...(window.Shell?.canFloat ? [{ items: [{ name: 'Floating widget', words: 'bubble overlay popup over other apps permission', make: floatRow }] }] : []),
    { title: 'Friends', items: [flag('showActive', 'Show when I’m active', 'Off, friends don’t see your green dot and last seen, and you don’t see theirs.', 'last seen online green dot privacy hide friends chat'), act('Friends', 'Your code, and who is studying now.', 'code add invite dost', showFriends)] }] },
  { id: 'pdf', name: 'PDF editor', about: 'Highlighter, cut-outs', icon: 'pencil', colour: '#0a84ff', groups: [
    { items: [
      flag('pdfResume', 'Reopen where I left', 'Closed in the middle of a PDF, the app opens on the same page.', 'resume continue last page'),
      flag('pdfSnap', 'Highlighter follows the text', 'Off, highlights and underlines stay exactly as you draw them.', 'marker underline snap words line'),
      flag('pdfCuts', 'Remember cut-outs', 'Keeps signatures and logos ready for the next PDF.', 'signature logo background removed')] },
    ...(canPdf ? [{ items: [act('Clear saved cut-outs', null, 'delete signature logo remove', askCuts)] }] : [])] },
  { id: 'relax', name: 'Relax', about: 'Scene, minutes, screen', icon: 'night', colour: '#3b3fb6', groups: [
    { items: [{ name: 'Scene to start with', words: SCENES.map((s) => s.name).join(' '), make: () => {
      const all = SCENES.map((s) => h('button', { class: 'scene-pick', 'aria-pressed': String(s.id === store.data.settings.relaxScene), on: { click: () => { feedback.tick(); store.set('relaxScene', s.id); all.forEach((b, i) => b.setAttribute('aria-pressed', String(SCENES[i].id === s.id))); } } }, icon(s.id), s.name));
      return h('div', { class: 'pad-in dial-row' }, h('div', { class: 'dial-head-row' }, h('b', null, 'Scene to start with')), h('div', { class: 'scene-picks' }, all));
    } }, amount('Minutes', 'relax timer time length', { value: () => store.data.settings.relaxMinutes, min: 1, max: 120, step: 1, show: (v) => plural(v, 'minute'), set: (v) => store.set('relaxMinutes', v) })] },
    { items: [flag('relaxAwake', 'Keep the screen on', 'While the Relax page is open.', 'awake sleep display')] }] },
  { id: 'look', name: 'Appearance', about: 'Dark mode', icon: 'half', colour: '#48484e', groups: [{ items: [
    { name: 'Dark mode', words: 'theme night black light raat', make: () => {
      const t = toggle('Dark mode', store.data.settings.theme === 'dark', (on) => store.update({ settings: { ...store.data.settings, theme: on ? 'dark' : 'light', autoTheme: false } }));
      t.el.classList.add('theme-switch');
      off.push(store.subscribe((n) => { const on = n.settings.theme === 'dark' ? 1 : 0; if (t.index !== on) t.set(on); }));
      return still('Dark mode', null, t.el);
    } },
    { name: 'Match the phone', words: 'theme automatic system dark', make: () => {
      const t = toggle('Match the phone', store.data.settings.autoTheme, (on) => store.set('autoTheme', on));
      off.push(store.subscribe((n) => t.set(n.settings.autoTheme ? 1 : 0)));
      return still('Match the phone', 'Follows the phone’s dark mode.', t.el);
    } }] }] },
  { id: 'sound', name: 'Sound and vibration', about: 'When you tap and answer', icon: 'speaker', colour: '#e0245e', groups: [{ items: [
    flag('sound', 'Sound', null, 'mute audio volume awaaz effects', (on) => { if (on) feedback.right(1); }),
    flag('haptics', 'Vibration', canVibrate ? null : 'This browser can’t control vibration.', 'haptics touch', (on) => { if (on) feedback.tap(); }, !canVibrate)] }] },
  { id: 'data', name: 'Data and backup', about: 'Export, import, copies', icon: 'vault', colour: '#1f9d55', groups: [
    { items: [act('Export', 'A full backup, or a spreadsheet of your topics.', 'save file json csv download', openExport), act('Share backup', 'Send it to WhatsApp, Drive or email.', 'send whatsapp drive', shareBackup), act('Import', 'From Reckon or from the Recall app.', 'restore load file', pickImport)] },
    { items: [act('Automatic backups', 'Daily, the last 7 are kept.', 'restore copies', openBackups)] }] },
  { id: 'app', name: 'Updates', about: `Version ${__VERSION__}`, icon: 'phone', colour: '#6e6e76', groups: [
    { items: [{ name: 'Version', words: 'update build new check install about', make: updateRow }] },
    { items: [flag('autoUpdate', 'Check automatically', 'Looks for a new version when you open the app and tells you.', 'update')] },
    ...(canInstall() ? [{ items: [{ name: 'Install on this phone', words: 'home screen app', make: installRow }] }] : [])] },
];

/* ---- Rows that change while they are on the page ---- */
let redrawChecks = (): void => {};
/** The three things Android can switch off without telling. */
function checksRow(): HTMLElement {
  const box = h('div', { class: 'row-stack' });
  redrawChecks = (): void => {
    const ok = JSON.parse(window.Shell!.health()) as Record<string, boolean>;
    box.replaceChildren(...([['notify', 'Notifications', 'Blocked, so no reminder can appear.'], ['exact', 'Exact alarms', 'Off, so reminders can come late.'], ['battery', 'Battery', 'Restricted, so reminders can be missed.']] as const).map(([k, name, bad]) =>
      still(name, ok[k] ? 'Allowed' : bad, ok[k] ? h('i', { class: 'key right' }, icon('check')) : h('button', { class: 'chip', on: { click: () => window.Shell!.fix(k) } }, 'Fix'))));
  };
  whenBack(redrawChecks);
  return box;
}
function floatRow(): HTMLElement {
  const box = h('div', { class: 'row-stack' });
  whenBack(() => { const on = window.Shell!.canFloat!(); box.replaceChildren(still('Floating widget', on ? 'Shows over other apps while a timer runs.' : 'Needs permission to show over other apps.', h('button', { class: 'chip', on: { click: () => window.Shell!.fix('float') } }, on ? 'Change' : 'Turn on'))); });
  return box;
}
/** Runs now and each time the person comes back from Android's settings. */
function whenBack(run: () => void): void {
  const seen = (): void => { if (!document.hidden) run(); };
  document.addEventListener('visibilitychange', seen);
  off.push(() => document.removeEventListener('visibilitychange', seen));
  run();
}
function installRow(): HTMLElement {
  const box = h('div', { class: 'pad-in' }), draw = (): void => box.replaceChildren(...(canInstall() ? [pressable(h('button', { class: 'cta quiet slim', on: { click: () => void promptInstall() } }, 'Install on this phone'))] : []));
  off.push(onInstallable(draw)); draw();
  return box;
}
function updateRow(): HTMLElement {
  const box = h('div', { class: 'update row-stack', 'aria-live': 'polite' });
  const draw = (): void => {
    const u = updateState(), busy = u.kind === 'checking' || u.kind === 'installing';
    const say = { idle: 'Look for a newer version.', checking: 'Checking…', current: 'You have the latest version.', installing: !isAndroidApp ? 'Downloading the update. The app restarts by itself.' : u.kind === 'installing' ? { progress: `Downloading, ${u.percent ?? 0}%`, permission: 'Turn on “Allow from this source”, then come back. The update goes on by itself.', confirm: 'Tap Update in Android’s message.', restart: 'Installing. Reckon closes for a moment.' }[u.step ?? 'progress'] : '', ready: 'The update is downloaded. Tap Install to finish.', available: '', error: '', unsupported: 'This is a preview copy. Updates work in the installed app.' }[u.kind];
    const line = u.kind === 'error' ? u.message : u.kind === 'available' ? `Version ${u.release.version}${u.release.version === __VERSION__ ? ' has a newer build' : ' is available'}.` : say;
    const button = pressable(u.kind === 'available' || u.kind === 'ready'
      ? h('button', { class: 'cta slim', on: { click: () => void install() } }, u.kind === 'ready' ? 'Install' : 'Update and restart')
      : h('button', { class: `cta quiet slim${busy ? ' busy' : ''}`, disabled: busy || u.kind === 'unsupported', on: { click: () => void check() } }, u.kind === 'installing' ? 'Updating…' : 'Check for updates'), { grow: 1.02 });
    box.replaceChildren(
      h('div', { class: 'row still' }, h('span', { class: 'row-text' }, h('b', null, 'Version'), h('small', { class: 'num' }, `Build ${__BUILD__}`)), h('span', { class: 'row-value num' }, __VERSION__)),
      h('div', { class: 'pad-in' }, button, h('p', { class: `update-line is-${u.kind}` }, u.kind === 'current' && icon('check'), line),
        u.kind === 'available' && u.release.notes.length > 0 && h('ul', { class: 'update-notes' }, u.release.notes.map((n) => h('li', null, n)))));
    if (u.kind === 'available') animate(button, [{ transform: 'scale(.94)' }, { transform: 'none' }], { ease: EASE.pop, fill: 'none' });
  };
  off.push(onUpdateState(draw)); draw();
  return box;
}

/* ---- Pages ---- */
const group = (title: string | undefined, note: string | undefined, rows: (HTMLElement | null)[]): HTMLElement | false => rows.length > 0 && h('section', { class: 'group' }, title && h('h2', null, title), h('div', { class: 'list  card' }, rows), note && h('p', { class: 'group-note' }, note));
const partRow = (p: Part): HTMLElement => h('button', { class: 'row part', on: { click: () => { feedback.tap(); push({ name: 'prefs', page: p.id }); } } }, h('i', { class: 'part-icon', style: { '--c': p.colour } }, icon(p.icon)), text(p.name, p.about), icon('next'));
const begin = (): (() => void)[] => (off = []), end = (all: (() => void)[]): void => all.splice(0).forEach((f) => f());

export function prefsScreen(id: string): Screen {
  const part = PARTS.find((p) => p.id === id);
  if (!part) return settingsScreen();
  const mine = begin();
  return { el: h('main', { class: 'page settings' }, h('header', { class: 'top deep' }, h('h1', null, part.name)), part.groups.map((g) => group(g.title, g.note, g.items.map((i) => i.make())))), nav: { back: true, title: part.name }, leave: () => end(mine) };
}

const plain = (s: string): string[] => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]+/gu, ' ').split(' ').filter(Boolean);
/** Every word that was typed has to begin a word of the setting. Hits in the name come first. */
function look(q: string): { part: Part; items: Item[]; whole: boolean }[] {
  const want = plain(q), fits = (s: string): boolean => { const have = plain(s); return want.every((w) => have.some((x) => x.startsWith(w))); };
  return PARTS.map((part) => {
    const all = part.groups.flatMap((g) => g.items), hits = all.filter((i) => fits(`${i.name} ${i.words} ${part.name}`)).filter((i) => fits(`${i.name} ${i.words}`) || !fits(part.name));
    return { part, items: hits.sort((a, b) => Number(fits(b.name)) - Number(fits(a.name))), whole: fits(`${part.name} ${part.about}`) };
  }).filter((r) => r.whole || r.items.length).sort((a, b) => Number(b.items.some((i) => fits(i.name)) || fits(b.part.name)) - Number(a.items.some((i) => fits(i.name)) || fits(a.part.name)));
}

export function settingsScreen(): Screen {
  let mine = begin();
  const list = h('div', { class: 'set-list' }), clear = h('button', { class: 'find-clear', 'aria-label': 'Clear search', hidden: true, on: { click: () => { field.value = ''; draw(); field.focus(); } } }, icon('close'));
  const field = h('input', { type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings', autocomplete: 'off', enterkeyhint: 'search', on: { input: () => draw(), keydown: (e) => { if ((e as KeyboardEvent).key === 'Enter') field.blur(); } } });
  const draw = (): void => {
    end(mine); mine = begin();
    const q = field.value.trim();
    clear.hidden = !field.value;
    if (!plain(q).length) {
      const at = (ids: string[]): HTMLElement[] => ids.map((id) => partRow(PARTS.find((p) => p.id === id)!));
      list.replaceChildren(...[group(undefined, undefined, at(['practice', 'revision', 'focus', 'pdf', 'relax'])), group(undefined, undefined, at(['look', 'sound'])), group(undefined, undefined, at(['data', 'app']))].filter(Boolean) as HTMLElement[]);
      return;
    }
    const found = look(q);
    list.replaceChildren(...(found.length ? found.map((r) => h('section', { class: 'group' }, h('div', { class: 'list  card' }, r.items.length ? [h('button', { class: 'found-in', on: { click: () => { feedback.tap(); push({ name: 'prefs', page: r.part.id }); } } }, h('i', { class: 'part-icon', style: { '--c': r.part.colour } }, icon(r.part.icon)), r.part.name, icon('next')), ...r.items.map((i) => i.make())] : partRow(r.part))))
      : [h('section', { class: 'empty small' }, h('h2', null, 'Nothing found'), h('p', null, `No setting matches “${q}”. Try a shorter word, like “sound” or “goal”.`))]));
  };
  draw();
  const start = (): void => { document.querySelector('#screen')!.scrollTop = 0; field.focus(); };
  return {
    el: h('main', { class: 'page settings' }, h('header', { class: 'top' }, h('h1', null, 'Settings')), h('label', { class: 'find' }, icon('search'), field, clear), list),
    nav: { title: 'Settings', actions: [{ label: 'Search settings', icon: 'search', run: start }] }, leave: () => end(mine),
  };
}

function askReset(): void {
  openSheet('Reset progress?', (close) => [
    h('p', { class: 'sheet-text' }, 'This deletes your practice streak, stats and history from this phone. It can’t be undone. Your revision topics and settings stay.'),
    pressable(h('button', { class: 'cta', on: { click: close } }, 'Keep it')),
    pressable(h('button', { class: 'cta red', on: { click: () => { store.reset(); close(); toast('Progress reset'); } } }, 'Delete all progress')),
  ]);
}
async function askCuts(): Promise<void> {
  const all = await cuts();
  if (!all.length) { toast('There are no saved cut-outs.'); return; }
  openSheet(`Clear ${plural(all.length, 'cut-out')}?`, (close) => [
    h('p', { class: 'sheet-text' }, 'They are no longer offered for new PDFs. PDFs that use them stay as they are.'),
    pressable(h('button', { class: 'cta', on: { click: close } }, 'Keep them')),
    pressable(h('button', { class: 'cta red', on: { click: () => { for (const [name] of all) dropCut(name); close(); toast('Saved cut-outs cleared'); } } }, 'Clear')),
  ]);
}
