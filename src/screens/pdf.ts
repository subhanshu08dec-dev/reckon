import { push, type Screen } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { canPdf, deleteDoc, docs, imageUrl, importPdf, onPdf, pageUrl, pickImage, savePicture, viewSaved, type Head } from '../services/pdf.ts';
import { Bead } from '../ui/bead.ts';
import { h, plural } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { animate, EASE } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { openSheet, toast, type Sheet } from '../ui/sheet.ts';
import { openCutter } from './cutter.ts';
import { squeezeSheet } from './squeeze.ts';

/** The desk with every PDF on it. */
let known: Head[] | null = null;
export function pdfScreen(): Screen {
  const list = h('div', { class: 'desk' }), say = h('span', null, 'Open a PDF');
  /** What the file that is being picked is for. */
  let wanted: 'edit' | 'squeeze' = 'edit';
  const open = pressable(h('button', { class: 'desk-open', on: { click: () => { wanted = 'edit'; importPdf(); } } }, icon('plus'), say), { grow: 1.02 });
  const small = pressable(h('button', { class: 'desk-small', on: { click: () => { wanted = 'squeeze'; importPdf(); } } }, icon('squeeze'), 'Compress'), { grow: 1.03 });
  /** Pictures that belong to no PDF. */
  const LOOSE = 'cut';
  const cut = pressable(h('button', { class: 'desk-small', on: { click: () => { wanted = 'edit'; pickImage(LOOSE); } } }, icon('scissors'), 'Cut out image'), { grow: 1.03 });
  function cutReady(name: string): void {
    const s = openSheet('Background removed', () => [h('div', { class: 'cut-ready' }, h('img', { src: imageUrl(LOOSE, name), alt: '' })), h('button', { class: 'cta ed-cta', on: { click: () => { feedback.tap(); savePicture(LOOSE, name, 'Cut-out', false); } } }, 'Save to gallery'), h('button', { class: 'cta quiet', on: { click: () => { feedback.tap(); savePicture(LOOSE, name, 'Cut-out', true); } } }, 'Share')], () => { ready = null; });
    ready = s;
  }
  let ready: Sheet | null = null;
  const sheetFor = (d: Head): void => {
    openSheet(d.name, (close) => [h('button', { class: 'cta ed-cta', on: { click: () => { feedback.tap(); close(); squeezeSheet(d.id); } } }, 'Compress'), h('p', { class: 'sheet-text' }, 'Deleting removes it from this app. A copy you saved to your phone stays there.'),
      h('button', { class: 'cta red', on: { click: () => { feedback.tap(); close(); deleteDoc(d.id); } } }, 'Delete from the app'), h('button', { class: 'cta quiet', on: { click: () => { feedback.tap(); close(); } } }, 'Cancel')]);
  };
  const item = (d: Head, i: number): HTMLElement => h('div', { class: 'desk-item' },
    pressable(h('button', { class: 'desk-doc', 'aria-label': `${d.name}, page ${d.page + 1} of ${d.count}`, on: { click: () => push({ name: 'pdf', id: d.id }) } },
      h('span', { class: 'desk-sheet', style: { '--lean': `${[-1.4, 1.1, 0.8, -0.9][i % 4]}deg` } }, h('img', { src: pageUrl(d.id, 0, 0.7), alt: '', decoding: 'async', draggable: 'false' })), h('b', null, d.name)), { grow: 1.03 }),
    h('div', { class: 'desk-foot' }, h('small', null, d.page ? `Page ${d.page + 1} of ${d.count}` : plural(d.count, 'page')), h('button', { class: 'desk-more', 'aria-label': `More for ${d.name}`, on: { click: () => { feedback.tap(); sheetFor(d); } } }, icon('dots'))));
  const empty = (): HTMLElement => h('div', { class: 'desk-empty' }, h('div', { class: 'desk-hero' }, h('i'), h('i', null, h('u'), h('u'), h('u'), h('u')), new Bead('happy').el),
    h('p', null, canPdf ? 'Write on any PDF, highlight it, put pictures on it and add blank pages. You can also make big PDFs smaller.' : 'The PDF editor works in the Android app. This browser can’t open and save PDFs the same way.'));
  const lay = (all: Head[]): void => { known = all; list.classList.toggle('bare-desk', !all.length); list.replaceChildren(...(all.length ? all.map(item) : [empty()])); };
  /** What was on the desk last time is there at once. It is only laid out anew if something is different. */
  const load = async (): Promise<void> => {
    const all = canPdf ? await docs() : [], first = !list.firstChild;
    if (!first && JSON.stringify(all) === JSON.stringify(known)) return;
    lay(all);
    if (first) animate(list, [{ opacity: 0 }, { opacity: 1 }], { duration: 180, fill: 'none' });
  };
  const calm = (): void => { open.disabled = small.disabled = cut.disabled = false; say.textContent = 'Open a PDF'; };
  const unhear = onPdf((what, a, b) => {
    if (what === 'image') { calm(); openCutter(LOOSE, a, (c) => cutReady(c.name)); return; }
    if (what === 'saved' && ready) { ready.close(); feedback.finish(); toast('Saved in your gallery', { label: 'Open', run: () => viewSaved(a) }, 8000); return; }
    if (what === 'shared') { ready?.close(); return; }
    void b;
    if (what === 'busy') { open.disabled = small.disabled = cut.disabled = true; say.textContent = `${a}…`; }
    else if (what === 'imported') { calm(); if (wanted === 'edit') push({ name: 'pdf', id: a }); else { void load(); squeezeSheet(a); } }
    else if (what === 'error') { calm(); toast(a); }
    else if (what === 'idle') calm();
    else if (what === 'list') void load();
  });
  if (canPdf) { if (known) lay(known); void load(); } else { list.classList.add('bare-desk'); list.append(empty()); }
  return {
    enter: () => { animate(open, [{ transform: 'translateY(90px)' }, { transform: 'none' }], { ease: EASE.pop, fill: 'none' }); },
    leave: unhear,
    nav: { back: true, title: 'PDF editor' },
    el: h('main', { class: 'page desk-page' }, h('header', { class: 'top deep' }, h('h1', null, 'PDF editor')), list, canPdf && h('div', { class: 'desk-dock' }, h('div', { class: 'desk-acts' }, open, small, cut))),
  };
}
