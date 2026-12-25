import type { Doc } from '../core/pdf.ts';
import { onPdf, openDoc, saveSmall, sizeOfFile, squeezePdf, touched, viewSaved } from '../services/pdf.ts';
import { feedback } from '../services/feedback.ts';
import { Bead } from '../ui/bead.ts';
import { h } from '../ui/dom.ts';
import { animate, reducedMotion } from '../ui/motion.ts';
import { exportJob } from '../ui/paper.ts';
import { openSheet, toast } from '../ui/sheet.ts';

const size = (b: number): string => (b < 999_500 ? `${Math.max(1, Math.round(b / 1000))} KB` : `${(b / 1e6).toFixed(b < 99.5e6 ? 1 : 0)} MB`);
const LEVELS = [['Light', 'Looks the same, good for printing'], ['Strong', 'Sharp on any screen'], ['Smallest', 'Still readable, pictures get softer']] as const;
/** The limits that upload forms ask for, in KB. */
const LIMITS = [100, 200, 300, 500, 1000, 2000, 5000, 10000, 20000];

/** Makes a whole PDF smaller. The character jumps on the stack of paper until it is flat. */
export function squeezeSheet(id: string, given?: Doc): void {
  let doc = given ?? null, bytes = 0, level = 1, limit = 0, busy = false, closed = false, hop = 0;
  const bead = new Bead('calm'), pile = h('div', { class: 'pile' }, h('i'), h('i'), h('i'), h('i'), h('i'), h('i')), top = h('div', { class: 'pile-top' }, bead.el), say = h('b', { class: 'pile-say', role: 'status' }, ' '), sub = h('small', null, ' '), body = h('div', { class: 'squeeze-body' });
  const press = (to: number): void => { pile.style.setProperty('--tall', String(to)); top.style.setProperty('--tall', String(to)); };
  const jump = (): void => { if (closed || !busy) return; bead.hop(34); if (!reducedMotion()) animate(pile, [{ scale: '1 1' }, { scale: '1 1', offset: 0.62 }, { scale: '1.04 .8', offset: 0.72 }, { scale: '1 1' }], { duration: 620, fill: 'none' }); hop = window.setTimeout(jump, 820); };
  const button = (text: string, cls: string, run: () => void): HTMLButtonElement => h('button', { class: `cta ${cls}`, on: { click: () => { feedback.tap(); run(); } } }, text);
  function ask(): void {
    busy = false; clearTimeout(hop); press(1); bead.mood('calm');
    say.textContent = bytes ? size(bytes) : ' '; sub.textContent = doc ? doc.name : ' ';
    const picks = LEVELS.map(([name, about], i) => h('button', { class: 'sq-level', on: { click: () => { level = i; limit = 0; mark(); } } }, h('b', null, name), h('small', null, about))), chips = LIMITS.filter((k) => !bytes || k * 1000 < bytes).slice(-6).map((k) => h('button', { class: 'sq-limit', 'data-k': k, on: { click: () => { limit = limit === k ? 0 : k; mark(); } } }, k < 1000 ? `${k} KB` : `${k / 1000} MB`));
    const mark = (): void => { feedback.tick(); show(); }, show = (): void => { picks.forEach((p, i) => p.setAttribute('aria-pressed', String(!limit && i === level))); chips.forEach((c) => c.setAttribute('aria-pressed', String(limit === Number(c.dataset.k)))); };
    show();
    body.replaceChildren(h('div', { class: 'sq-levels', role: 'group', 'aria-label': 'How strong' }, picks), ...(chips.length ? [h('div', { class: 'sq-under' }, h('span', null, 'Or keep it under'), h('div', { class: 'sq-limits' }, chips))] : []), button('Compress', 'ed-cta', run));
  }
  function run(): void {
    if (!doc) return;
    busy = true;
    bead.mood('thinking'); say.textContent = 'Compressing'; sub.textContent = ' ';
    body.replaceChildren(h('i', { class: 'sq-bar', style: { '--p': '2%' } }));
    jump();
    const d = doc, edited = touched(d);
    requestAnimationFrame(() => setTimeout(() => squeezePdf(id, JSON.stringify({ ...JSON.parse(exportJob(id, d)), touched: edited }), level, limit)));
  }
  function done(was: number, now: number, met: boolean): void {
    busy = false; clearTimeout(hop);
    const less = 1 - now / was;
    press(Math.max(0.1, now / was));
    bead.mood(less > 0.02 ? 'proud' : 'calm'); bead.hop(30); feedback.finish();
    say.textContent = less > 0.02 ? `${size(was)} is now ${size(now)}` : `${size(now)} is as small as it gets`;
    sub.textContent = !met ? `${limit < 1000 ? `${limit} KB` : `${limit / 1000} MB`} wasn’t possible while it stays readable` : less > 0.02 ? `${Math.round(less * 100)}% smaller` : 'Nothing in this PDF could be packed tighter';
    body.replaceChildren(button('Save to phone', 'ed-cta', () => saveSmall(id, `${doc!.name} compressed`, false)), button('Share', 'quiet', () => saveSmall(id, `${doc!.name} compressed`, true)), h('button', { class: 'sq-again', on: { click: () => { feedback.tap(); ask(); } } }, 'Try another size'));
  }
  const unhear = onPdf((what, a, b) => {
    if (what === 'squeezing') body.querySelector<HTMLElement>('.sq-bar')?.style.setProperty('--p', `${Math.max(2, Number(a))}%`);
    else if (what === 'squeezed') { const r = JSON.parse(a) as { was: number; now: number; met: boolean }; done(r.was, r.now, r.met); }
    else if (what === 'saved') { feedback.tick(); sheet.close(); toast(b ? `Saved in ${b}` : 'Saved', { label: 'Open', run: () => viewSaved(a) }, 8000); }
    else if (what === 'error' && busy) ask();
  });
  const sheet = openSheet('Compress PDF', () => [h('div', { class: 'squeeze-stage' }, top, pile), h('div', { class: 'squeeze-say' }, say, sub), body], () => { closed = true; clearTimeout(hop); unhear(); });
  ask();
  void Promise.all([doc ?? openDoc(id), sizeOfFile(id)]).then(([d, n]) => { if (closed) return; doc = d; bytes = n; if (!busy) ask(); });
}
