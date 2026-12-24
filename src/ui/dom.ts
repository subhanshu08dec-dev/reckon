type Child = Node | string | number | null | undefined | false | Child[];
type Handlers = { [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void };
type Props = { class?: string; style?: Record<string, string | number>; on?: Handlers } & Record<string, unknown>;

/** Builds an element: h('button', { class: 'pill', on: { click } }, 'Start') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'on') for (const [type, fn] of Object.entries(value as Handlers)) el.addEventListener(type, fn as EventListener);
    else if (key === 'style') for (const [p, v] of Object.entries(value as Record<string, string | number>)) el.style.setProperty(p, String(v));
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  if (tag === 'button' && !el.hasAttribute('type')) el.setAttribute('type', 'button');
  add(el, children);
  return el;
}
export function add(el: Element, children: Child[]): void {
  for (const c of children) {
    if (Array.isArray(c)) add(el, c);
    else if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  }
}
/** Turns fixed markup from this code base into an SVG element. Never pass user text here. */
export function svg(markup: string): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild as SVGSVGElement;
}
export const minus = (n: number): string => (n < 0 ? `−${Math.abs(n)}` : String(n));
export const percent = (x: number): string => `${Math.round(x * 100)}%`;
export const seconds = (ms: number): string => (ms ? `${(ms / 1000).toFixed(ms < 9950 ? 1 : 0)}s` : '0s');
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
