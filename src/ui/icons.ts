import { svg } from './dom.ts';

const line = (d: string): string => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const solid = (d: string): string => `<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${d}</svg>`;
const ICONS = {
  tabHome: solid('<path fill-rule="evenodd" d="M5.200 2.500h3.100a2.700 2.700 0 0 1 2.700 2.700v3.100A2.700 2.700 0 0 1 8.300 11H5.200a2.700 2.700 0 0 1-2.700-2.700V5.200a2.700 2.700 0 0 1 2.700-2.700ZM6 4.700V6H4.700v1.500H6v1.300h1.500V7.500h1.300V6H7.500V4.700Z"/><path fill-rule="evenodd" d="M15.700 2.500h3.100a2.700 2.700 0 0 1 2.700 2.700v3.100a2.700 2.700 0 0 1-2.700 2.700h-3.100A2.700 2.700 0 0 1 13 8.300V5.200a2.700 2.700 0 0 1 2.700-2.700ZM15.200 6v1.500h4.100V6Z"/><path fill-rule="evenodd" d="M5.200 13h3.100a2.700 2.700 0 0 1 2.700 2.700v3.100a2.700 2.700 0 0 1-2.700 2.700H5.200a2.700 2.700 0 0 1-2.700-2.700v-3.100A2.700 2.700 0 0 1 5.200 13Zm.2 1.800-1.060 1.060 1.390 1.390-1.390 1.390L5.400 19.700l1.390-1.390 1.390 1.390 1.060-1.060-1.390-1.390 1.390-1.390-1.060-1.060-1.390 1.390Z"/><path fill-rule="evenodd" d="M15.700 13h3.100a2.700 2.700 0 0 1 2.700 2.700v3.100a2.700 2.700 0 0 1-2.700 2.700h-3.100a2.700 2.700 0 0 1-2.700-2.700v-3.100a2.700 2.700 0 0 1 2.700-2.700Zm-.5 2.300v1.300h4.100v-1.300Zm0 2.600v1.300h4.100v-1.300Z"/>'),
  tabRevise: solid('<path d="M8 2.600h8a.8.8 0 0 1 0 1.600H8a.8.8 0 0 1 0-1.600ZM6.300 5.400h11.400a.85.85 0 0 1 0 1.700H6.300a.85.85 0 0 1 0-1.700Z"/><path fill-rule="evenodd" d="M6.800 8.400h10.400A2.800 2.800 0 0 1 20 11.200v7.500a2.800 2.800 0 0 1-2.800 2.800H6.800A2.800 2.800 0 0 1 4 18.700v-7.500a2.800 2.800 0 0 1 2.800-2.800Zm8.100 3.650-3.950 4.150-1.850-1.850-1.200 1.200 3.100 3.050 5.150-5.400Z"/>'),
  tabStreak: solid('<path fill-rule="evenodd" d="M12 22c-4.500 0-7.700-3-7.700-7.200C4.300 10.200 8.600 8.200 9.300 2.300c3.400 1.800 4.900 4.700 5.100 7.600.9-.5 1.500-1.400 1.800-2.500 2.200 2 3.500 4.600 3.500 7.400C19.700 19 16.500 22 12 22Zm0-2.200c1.800 0 3-1.150 3-2.750 0-1.900-1.600-2.750-2.300-4.450-1.700 1.250-3.700 2.550-3.700 4.450 0 1.600 1.200 2.750 3 2.750Z"/>'),
  tabStats: solid('<rect x="3.200" y="12.500" width="4.800" height="8.500" rx="1.700"/><rect x="9.600" y="3" width="4.800" height="18" rx="1.700"/><rect x="16" y="8" width="4.800" height="13" rx="1.700"/>'),
  tabSettings: solid('<path fill-rule="evenodd" stroke="currentColor" stroke-width="1.200" stroke-linejoin="round" d="M10.23 4.61L10.47 1.81L13.53 1.81L13.77 4.61L15.97 5.52L18.12 3.71L20.29 5.88L18.48 8.03L19.39 10.23L22.19 10.47L22.19 13.53L19.39 13.77L18.48 15.97L20.29 18.12L18.12 20.29L15.97 18.48L13.77 19.39L13.53 22.19L10.47 22.19L10.23 19.39L8.03 18.48L5.88 20.29L3.71 18.12L5.52 15.97L4.61 13.77L1.81 13.53L1.81 10.47L4.61 10.23L5.52 8.03L3.71 5.88L5.88 3.71L8.03 5.52ZM12 8.700a3.300 3.300 0 1 0 0 6.600 3.300 3.300 0 0 0 0-6.600Z"/>'),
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
