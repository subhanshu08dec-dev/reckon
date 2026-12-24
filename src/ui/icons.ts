import { svg } from './dom.ts';

const line = (d: string): string => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  practise: line('<path d="M4.500 7.500h7M8 4v7M4.500 17h7M15 5l4.500 4.500M19.500 5 15 9.500M14.500 17h5.500M17.250 13.800v.01M17.250 20.200v.01"/>'),
  streak: line('<path d="M12 21c-4 0-6.800-2.700-6.800-6.500 0-4.200 4-6 4.600-11.500 3 1.700 4.300 4.300 4.500 7 .9-.5 1.500-1.400 1.700-2.500 1.800 1.800 2.800 4.200 2.800 6.800C18.800 18.300 16 21 12 21Z"/>'),
  revise: line('<path d="M19.500 12a7.500 7.500 0 1 1-2.300-5.400M19.700 3.600v3.900h-3.900M9 12.200l2.200 2.200 4-4.200"/>'),
  plus: line('<path d="M12 5v14M5 12h14"/>'),
  search: line('<circle cx="10.800" cy="10.800" r="6.300"/><path d="M15.500 15.500 20 20"/>'),
  stats: line('<path d="M5 20v-6M12 20V4M19 20v-9"/>'),
  settings: line('<path d="M4 7.500h8.500M18.500 7.500H20M4 16.500h1.500M11.500 16.500H20"/><circle cx="15.500" cy="7.500" r="2.800"/><circle cx="8.500" cy="16.500" r="2.800"/>'),
  back: line('<path d="M14.500 5 8 12l6.500 7"/>'),
  close: line('<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>'),
  next: line('<path d="M9.500 5.500 16 12l-6.500 6.500"/>'),
  check: line('<path d="M5 12.800 9.800 17.500 19 7.500" stroke-width="3"/>'),
  shuffle: line('<path d="M3.500 7h3c4.500 0 6.500 10 11 10h3M3.500 17h3c1.600 0 2.900-1.300 4-3M13.500 10c1.100-1.700 2.400-3 4-3h3M18 4.500 20.500 7 18 9.500M18 14.500l2.500 2.500-2.500 2.500"/>'),
  sun: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.400" stroke="none"/><path fill="none" d="M12 2.600v2M12 19.400v2M2.600 12h2M19.400 12h2M5.350 5.350l1.400 1.400M17.250 17.250l1.400 1.400M18.650 5.350l-1.400 1.400M6.750 17.250l-1.400 1.400"/></svg>',
  moon: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.500 14.200A8.700 8.700 0 0 1 9.800 3.500a8.700 8.700 0 1 0 10.700 10.700Z"/></svg>',
} as const;
export type IconName = keyof typeof ICONS;
export const icon = (name: IconName): SVGSVGElement => svg(ICONS[name]);

/** Operation signs drawn as parts, so each can act out what it does: join, take away, turn, split. */
const PARTS = {
  add: '<rect class="g-a" x="8" y="42" width="84" height="16" rx="8"/><rect class="g-b" x="42" y="8" width="16" height="84" rx="8"/>',
  sub: '<rect class="g-b" x="8" y="42" width="84" height="16" rx="8"/><rect class="g-a" x="8" y="42" width="84" height="16" rx="8"/>',
  mul: '<g class="g-a"><rect x="8" y="42" width="84" height="16" rx="8"/><rect x="42" y="8" width="16" height="84" rx="8"/></g>',
  div: '<circle class="g-a" cx="50" cy="17" r="10.500"/><rect x="8" y="42" width="84" height="16" rx="8"/><circle class="g-b" cx="50" cy="83" r="10.500"/>',
};
export const sign = (op: keyof typeof PARTS): SVGSVGElement => svg(`<svg class="sign sign-${op}" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">${PARTS[op]}</svg>`);
export const smallFlame = (): SVGSVGElement => svg('<svg class="mini-flame" viewBox="20 0 164 240" aria-hidden="true"><path class="mf-a" d="M100 226C76 224 46 210 33 184 22 160 26 128 52 102 66 88 82 60 86 18 104 30 118 60 126 92 132 106 142 100 152 78 164 92 172 130 172 160 172 184 162 206 132 220 122 225 112 227 100 226Z"/><path class="mf-b" d="M101 214C78 214 62 198 62 176 62 150 88 138 96 104 112 120 128 138 138 158 146 186 128 214 101 214Z"/></svg>');
