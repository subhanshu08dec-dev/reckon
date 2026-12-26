/** One word of a recording with its moment, in seconds. '~' stands for a sound without words: a laugh, a breath, a growl. */
export type Mark = [text: string, from: number, to: number];
export interface Phrase { words: Mark[]; from: number; to: number; /** Only a sound: shown as three dots. */ sound: boolean }

/** Short phrases, one for each line on the screen. A line ends with a sentence, a long breath, or before it gets too long. */
export function phrases(marks: readonly Mark[]): Phrase[] {
  const out: Phrase[] = [];
  let open: Mark[] = [];
  const shut = (): void => { if (open.length) out.push({ words: open, from: open[0][1], to: open[open.length - 1][2], sound: false }); open = []; };
  marks.forEach((m, i) => {
    if (m[0] === '~') { if (m[2] - m[1] >= 0.7) { shut(); out.push({ words: [], from: m[1], to: m[2], sound: true }); } return; }
    if (open.length && m[1] - open[open.length - 1][2] > 0.55) shut();
    open.push(m);
    const long = open.reduce((n, w) => n + w[0].length + 1, 0), next = marks[i + 1];
    if (/[।?!.…]$/.test(m[0]) || (long > 22 && /,$/.test(m[0])) || !next) shut();
  });
  shut();
  return out;
}
/** Without the real moments: the words share the length of the sound by how long they are. */
export function guess(text: string, length: number): Mark[] {
  const words = text.split(' ').filter(Boolean), weight = (w: string): number => w.length + 2 + (/[।?!.]$/.test(w) ? 4 : 0), all = words.reduce((n, w) => n + weight(w), 0);
  let t = 0.3; const each = Math.max(0.1, length - 0.6) / Math.max(1, all);
  return words.map((w) => { const a = t; t += weight(w) * each; return [w, a, t - 0.06] as Mark; });
}
/** How far a word is spoken at this moment, 0 to 1. */
export const spoken = (m: Mark, t: number): number => Math.min(1, Math.max(0, (t - m[1]) / Math.max(0.05, m[2] - m[1])));
/** The line that belongs in the light. The next one arrives a little before its first word. */
export function lineAt(list: readonly Phrase[], t: number): number {
  let at = 0;
  for (let i = 1; i < list.length; i++) if (t >= Math.max(Math.min(list[i - 1].to, list[i].from - 0.12), list[i].from - 0.5)) at = i;
  return at;
}
