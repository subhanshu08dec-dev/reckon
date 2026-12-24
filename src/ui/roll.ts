import { h } from './dom.ts';
import { animate, EASE } from './motion.ts';

/** Text whose characters roll over one by one when it changes, like a counter. */
export class Roll {
  readonly el: HTMLElement;
  private text = '';
  private live = h('span', { class: 'sr' });
  private cells = h('span', { class: 'roll-cells', 'aria-hidden': 'true' });

  constructor(text: string | number, className = '') {
    this.el = h('span', { class: `roll ${className}` }, this.live, this.cells);
    this.set(text, false);
  }
  set(value: string | number, animated = true, up = true): void {
    const next = String(value), old = this.text;
    if (next === old) return;
    this.text = next;
    this.live.textContent = next;
    const kept = [...this.cells.children] as HTMLElement[];
    const grown = next.length !== old.length;
    const cells = [...next].map((ch, i) => {
      // Compare from the right, so 9 → 10 keeps units under units.
      const from = old.length - next.length + i, prev = old[from], cell = kept[from];
      if (cell && prev === ch) return cell;
      const now = h('span', { class: 'roll-now' }, ch), box = h('span', { class: `roll-cell${/\d/.test(ch) ? ' num' : ''}` }, now);
      if (animated) {
        const dir = up ? 1 : -1, delay = (next.length - 1 - i) * 28;
        animate(now, [{ transform: `translateY(${70 * dir}%) scale(.7)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { ease: EASE.pop, delay });
        if (prev !== undefined) {
          const out = h('span', { class: 'roll-old' }, prev);
          box.append(out);
          animate(out, [{ transform: 'none', opacity: 1 }, { transform: `translateY(${-60 * dir}%) scale(.7)`, opacity: 0 }], { duration: 200, easing: 'ease-in', delay }).finished.then(() => out.remove(), () => out.remove());
        }
      }
      return box;
    });
    this.cells.replaceChildren(...cells);
    if (animated && grown && old) animate(this.cells, [{ transform: 'scale(.96)' }, { transform: 'none' }], { ease: EASE.snap });
  }
  /** Counts through the values in between. */
  async count(to: number, ms = 700, format: (n: number) => string = String): Promise<void> {
    const from = Number.parseInt(this.text, 10) || 0, steps = Math.min(Math.abs(to - from), 14);
    for (let i = 1; i <= steps; i++) {
      this.set(format(Math.round(from + ((to - from) * i) / steps)), true);
      if (i < steps) await new Promise((r) => setTimeout(r, ms / steps));
    }
    if (!steps) this.set(format(to), false);
  }
}
