import type { Doc, Rect } from '../core/pdf.ts';
import { fresh, readDoc } from '../core/pdf.ts';

/** The page's side of Pdf.java, which opens, draws and saves the files. */
export interface Head { id: string; name: string; count: number; page: number; at: number }
export type Told = 'busy' | 'idle' | 'error' | 'imported' | 'image' | 'list' | 'saved' | 'shared' | 'squeezing' | 'squeezed';

const shell = window.Shell;
/** Only the Android app has a PDF engine. */
export const canPdf = !!shell?.pdfImport;
const listeners = new Set<(what: Told, a: string, b: string) => void>();
window.__pdf = (what, a, b) => { for (const l of [...listeners]) l(what as Told, a, b); };
export function onPdf(fn: (what: Told, a: string, b: string) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

async function get(path: string): Promise<unknown> { try { const r = await fetch(`/pdf/${path}`); return r.ok ? await r.json() : null; } catch { return null; } }
export async function docs(): Promise<Head[]> { const all = await get('docs'); return Array.isArray(all) ? (all as Head[]).filter((d) => d?.id).sort((a, b) => b.at - a.at) : []; }
export async function openDoc(id: string): Promise<Doc | null> {
  const [edit, head] = await Promise.all([get(`${id}/edit`), get(`${id}/head`)]), at = (head as Head | null)?.page;
  const had = readDoc(edit);
  if (had) return readDoc({ ...had, page: at ?? had.page });
  const meta = (await get(`${id}/meta`)) as { name: string; sizes: [number, number][] } | null;
  return meta?.sizes?.length ? readDoc({ ...fresh(meta.name, meta.sizes), page: at ?? 0 }) : null;
}
export async function wordsOf(id: string, page: number): Promise<Rect[]> { const w = await get(`${id}/words/${page}`); return Array.isArray(w) ? (w as Rect[]) : []; }
export const pageUrl = (id: string, page: number, s: number, part?: Rect): string => `/pdf/${id}/p/${page}?s=${s.toFixed(2)}${part ? `&x=${part[0].toFixed(1)}&y=${part[1].toFixed(1)}&w=${part[2].toFixed(1)}&h=${part[3].toFixed(1)}` : ''}`;
export const imageUrl = (id: string, name: string): string => `/pdf/${id}/img/${name}`;

const headOf = (id: string, d: Doc): string => JSON.stringify({ id, name: d.name, count: d.pages.length, page: d.page, at: Date.now() } satisfies Head);
/** `whole` also writes the edits, not just the page that is open. */
export function keepDoc(id: string, d: Doc, whole: boolean): void { shell?.pdfKeep?.(id, whole ? JSON.stringify(d) : '', headOf(id, d)); }
export const importPdf = (): void => shell?.pdfImport?.();
export const pickImage = (id: string): void => shell?.pdfImage?.(id);
export const deleteDoc = (id: string): void => shell?.pdfDelete?.(id);
export const exportDoc = (id: string, job: string, share: boolean): void => shell?.pdfExport?.(id, job, share);
/** The size of the imported file in bytes. */
export async function sizeOfFile(id: string): Promise<number> { return Number(((await get(`${id}/size`)) as { size?: number } | null)?.size) || 0; }
/** Whether anything was changed since the import. If not, the original itself is compressed. */
export const touched = (d: Doc): boolean => d.pages.some((p, i) => p.src !== i || p.items.length > 0) || d.next > d.pages.length + 1;
/** `limit` in KB, or 0 to go by the level. */
export const squeezePdf = (id: string, job: string, level: number, limit: number): void => shell?.pdfSqueeze?.(id, job, level, limit);
export const saveSmall = (id: string, name: string, share: boolean): void => shell?.pdfKeepSmall?.(id, name, share);
export const viewSaved = (address: string): void => shell?.pdfView?.(address);
export const closeDoc = (): void => shell?.pdfClose?.();

/** The document that is open right now. Still set at the next start only if the app was closed in the middle of it. */
const KEY = 'reckon.pdf.open';
export function setOpen(id: string | null): void { try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* storage is off */ } }
export function wasOpen(): string | null { try { return canPdf ? localStorage.getItem(KEY) : null; } catch { return null; } }
