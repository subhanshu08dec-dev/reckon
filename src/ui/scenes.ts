import type { SceneId } from '../core/scenes.ts';
import { Bead, type Mood } from './bead.ts';
import { h, svg } from './dom.ts';
import { Flame } from './flame.ts';
import { frames, reducedMotion } from './motion.ts';

/**
 * The moving pictures of the Relax page. Each is one drawing, 360 by 800, with the character at (180, 350). Slow parts move
 * with CSS, which the browser runs by itself. Small things in great number (sparks, rain, fireflies) are painted on a canvas.
 */
const waves = (y: number, cls: string, fill: string, tall = 9): string => {
  let d = `M-360 ${y}`;
  for (let x = -360; x < 720; x += 60) d += `q15 ${-tall} 30 0t30 0`;
  return `<path class="${cls}" d="${d}V820H-360Z" fill="${fill}"/>`;
};
const pine = (x: number, y: number, s: number, c: string): string => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-120 26-76H14L36-40H20L46 0H-46L-20-40H-36L-14-76H-26Z" fill="${c}"/>`;
const cloud = (x: number, y: number, s: number, c: string, cls: string): string => `<g class="${cls}"><path transform="translate(${x} ${y}) scale(${s})" d="M-60 20a22 22 0 0 1 4-43 34 34 0 0 1 62-14 28 28 0 0 1 44 20 19 19 0 0 1 4 37Z" fill="${c}"/></g>`;
const gull = (x: number, y: number, s: number, cls: string): string => `<g class="gull ${cls}"><g transform="translate(${x} ${y}) scale(${s})"><path class="wing" d="M0 0C-8-13-20-15-31-8M0 0C8-13 20-15 31-8" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/></g></g>`;
const star = (x: number, y: number, r: number, i: number): string => `<circle class="star" style="animation-delay:${-i * 0.7}s" cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`;
const stars = (list: number[][]): string => list.map(([x, y, r], i) => star(x, y, r, i)).join('');
const sky = (id: string, ...stops: [number, string][]): string => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient></defs><rect x="-200" y="-200" width="760" height="1200" fill="url(#${id})"/>`;

interface Picture { mood: Mood; back: string; front: string; paint?: Paint }
type Paint = (c: CanvasRenderingContext2D, t: number, dt: number, seeds: number[][]) => void;
const dot = (c: CanvasRenderingContext2D, x: number, y: number, r: number): void => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };

const PICTURES: Record<SceneId, Picture> = {
  fire: {
    mood: 'calm',
    back: `${sky('sk-fire', [0, '#191231'], [0.45, '#3a2049'], [0.62, '#5a2b46'])}${stars([[40, 90, 1.6], [92, 210, 1.2], [150, 60, 1.4], [226, 120, 1.7], [300, 70, 1.3], [330, 200, 1.6], [262, 226, 1.1]])}
      ${pine(20, 424, 1.75, '#241634')}${pine(84, 418, 1.15, '#2e1b3d')}${pine(338, 424, 1.9, '#241634')}${pine(280, 416, 1.2, '#2e1b3d')}
      <path d="M-200 408Q180 384 560 408V1000H-200Z" fill="#2a1626"/>
      <radialGradient id="glow-fire"><stop offset="0" stop-color="#ffb347" stop-opacity=".75"/><stop offset=".45" stop-color="#ff6a2a" stop-opacity=".26"/><stop offset="1" stop-color="#ff5a1f" stop-opacity="0"/></radialGradient>
      <circle class="fire-glow" cx="244" cy="378" r="210" fill="url(#glow-fire)"/><ellipse cx="244" cy="424" rx="86" ry="13" fill="#ff8a3a" opacity=".22"/>`,
    front: `<g stroke-linecap="round"><path d="M206 424 284 408" stroke="#5a2f1c" stroke-width="17"/><path d="M284 424 206 408" stroke="#7a4326" stroke-width="17"/><path d="M212 422 226 419M276 422 264 419" stroke="#ff9a4a" stroke-width="4" opacity=".8"/></g>
      <g class="stick"><path d="M150 386 214 350" stroke="#c99a6b" stroke-width="5" stroke-linecap="round"/><rect x="205" y="336" width="24" height="19" rx="8" transform="rotate(-30 217 345)" fill="#fff6ea"/></g>`,
    paint: (c, t, _dt, seeds) => { // sparks
      for (const [a, b, d] of seeds.slice(0, 26)) {
        const life = (t * (0.1 + a * 0.12) + b) % 1, y = 372 - life * (150 + d * 190), x = 244 + Math.sin(life * 7 + d * 9) * (10 + life * 34) + (a - 0.5) * 34;
        c.fillStyle = `rgba(255,${Math.round(210 - life * 110)},${Math.round(110 - life * 80)},${Math.sin(Math.PI * Math.min(1, life * 1.05)) * 0.9})`;
        dot(c, x, y, (1 + d * 1.5) * (1 - life * 0.55));
      }
    },
  },
  sea: {
    mood: 'happy',
    back: `${sky('sk-sea', [0, '#3d4a86'], [0.24, '#a8668f'], [0.42, '#f2926f'], [0.47, '#ffc07a'])}
      <circle cx="262" cy="352" r="47" fill="#ffe3a3"/><radialGradient id="glow-sun"><stop offset=".2" stop-color="#ffe3a3" stop-opacity=".7"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient><circle class="halo" cx="262" cy="352" r="150" fill="url(#glow-sun)"/>
      ${cloud(70, 236, 0.8, 'rgb(255 255 255 / .2)', 'drift-a')}${cloud(300, 180, 0.62, 'rgb(255 255 255 / .16)', 'drift-b')}
      ${gull(0, 236, 0.72, 'gull-a')}${gull(0, 282, 0.5, 'gull-b')}${gull(0, 206, 0.42, 'gull-c')}
      <rect x="-200" y="362" width="760" height="700" fill="#4a7fa8"/><g class="shine" fill="#ffe0a0" opacity=".7"><rect x="226" y="367" width="72" height="4" rx="2"/><rect x="236" y="377" width="50" height="4" rx="2"/><rect x="230" y="388" width="62" height="4" rx="2"/></g>
      ${waves(384, 'wave-c', '#3f74a3')}<g class="bob"><ellipse cx="180" cy="386" rx="66" ry="15" fill="none" stroke="#ffe9e4" stroke-width="15"/><path d="M120 379a66 15 0 0 1 20-7M220 372a66 15 0 0 1 20 7" fill="none" stroke="#ff5a4d" stroke-width="15"/></g>`,
    front: `<g class="bob"><path d="M114 386a66 15 0 0 0 132 0" fill="none" stroke="#fff" stroke-width="17"/><path d="M118 392a66 15 0 0 0 24 9M168 401.5a66 15 0 0 0 24 0M218 401a66 15 0 0 0 24-9" fill="none" stroke="#ff5a4d" stroke-width="17"/><path d="M124 385a58 10 0 0 0 112 0" fill="none" stroke="#fff" stroke-width="3" opacity=".6"/></g>${waves(412, 'wave-b', '#2f628f', 11)}${waves(450, 'wave-a', '#224e78', 13)}${waves(500, 'wave-b', '#1a3f65', 14)}`,
    paint: (c, t, _dt, seeds) => { // light on the water
      for (const [a, b, d] of seeds.slice(0, 34)) {
        const glint = Math.sin(t * (0.7 + d) + b * 20);
        if (glint < 0.35) continue;
        c.fillStyle = `rgba(255,236,196,${(glint - 0.35) * 0.55})`;
        c.beginPath(); c.ellipse((a * 420 + t * 5) % 420 - 30, 424 + b * 150, 5 + d * 7, 1.2, 0, 0, 7); c.fill();
      }
    },
  },
  rain: {
    mood: 'calm',
    back: `${sky('sk-rain', [0, '#333f5f'], [0.4, '#56688c'], [0.55, '#6f82a3'])}
      ${cloud(60, 176, 1.5, '#8291ad', 'drift-a')}${cloud(292, 132, 1.7, '#75849f', 'drift-b')}${cloud(196, 206, 1.1, '#97a5bd', 'drift-a')}
      <path d="M-200 372Q60 330 220 366T560 356V1000H-200Z" fill="#4b6072"/><path d="M-200 408Q180 390 560 408V1000H-200Z" fill="#3b4e60"/>
      <ellipse cx="180" cy="424" rx="118" ry="15" fill="#6a83a0" opacity=".55"/>${[[120, 428, 0], [226, 422, 1.1], [180, 434, 2]].map(([x, y, d]) => `<ellipse class="ripple" style="animation-delay:${-d}s" cx="${x}" cy="${y}" rx="26" ry="5" fill="none" stroke="#cfe0f5" stroke-width="2"/>`).join('')}`,
    front: `<g class="umbrella"><g transform="translate(29 50) scale(.86)"><path d="M214 392V262" stroke="#f4ead8" stroke-width="6" stroke-linecap="round"/><path d="M214 388q0 13-12 13" fill="none" stroke="#f4ead8" stroke-width="6" stroke-linecap="round"/><path d="M94 278C98 214 150 186 206 186S314 214 318 278q-19-17-37 0-19-17-37 0-19-17-38 0-19-17-37 0-19-17-37 0-19-17-38 0Z" fill="#ffc93d"/><path d="M168 278C170 226 186 200 206 186 226 200 242 226 244 278q-19-17-38 0-19-17-38 0Z" fill="#ffdf86"/><path d="M206 186v-13" stroke="#f4ead8" stroke-width="7" stroke-linecap="round"/></g></g>`,
    paint: (c, t, _dt, seeds) => { // rain, but none under the umbrella
      c.lineCap = 'round';
      for (const [i, [a, b, d]] of seeds.slice(0, 120).entries()) {
        const near = i % 3 === 0, speed = near ? 1.15 : 0.8, y = ((b + t * speed * (0.9 + d * 0.3)) % 1) * 1000 - 100, x = a * 470 - 30 - y * 0.06;
        if (x > 96 && x < 316 && y > 200 && y < 420) continue;
        c.strokeStyle = near ? 'rgba(222,236,255,.5)' : 'rgba(200,218,245,.26)'; c.lineWidth = near ? 2.1 : 1.4;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x - (near ? 1.7 : 1.1), y + (near ? 24 : 15)); c.stroke();
      }
    },
  },
  nature: {
    mood: 'happy',
    back: `${sky('sk-nature', [0, '#1f6f78'], [0.3, '#4fa58c'], [0.52, '#cfe39a'])}
      <g class="rays" opacity=".2">${Array.from({ length: 12 }, (_, i) => `<path d="M330 104 320-106H340Z" fill="#fff3b8" transform="rotate(${i * 30} 330 104)"/>`).join('')}</g><circle cx="330" cy="104" r="31" fill="#ffefae"/>
      ${cloud(76, 172, 0.72, 'rgb(255 255 255 / .4)', 'drift-a')}
      <path d="M-200 352Q-20 262 130 340T420 318 560 350V1000H-200Z" fill="#69ae72"/><path d="M-200 386Q40 320 210 376T560 372V1000H-200Z" fill="#4c9a63"/>
      <g class="sway"><path d="M52 396V318" stroke="#7a5230" stroke-width="13" stroke-linecap="round"/><circle cx="52" cy="276" r="45" fill="#2f8553"/><circle cx="24" cy="302" r="29" fill="#38935d"/><circle cx="82" cy="300" r="31" fill="#38935d"/></g>
      <path d="M-200 418Q180 384 560 418V1000H-200Z" fill="#37824f"/>`,
    front: `<g class="grass" stroke="#79c777" stroke-width="5" stroke-linecap="round">${[104, 116, 244, 258, 304].map((x, i) => `<path d="M${x} 418q${i % 2 ? 5 : -5}-13 ${i % 2 ? 10 : -8}-22"/>`).join('')}</g>
      ${[[290, 412, '#ff8fb0'], [84, 424, '#ffd84d'], [322, 424, '#fff']].map(([x, y, c]) => `<g transform="translate(${x} ${y})"><path d="M0 0V-16" stroke="#79c777" stroke-width="4"/>${[0, 72, 144, 216, 288].map((r) => `<circle r="5" cx="0" cy="-7" transform="translate(0 -20) rotate(${r})" fill="${c}"/>`).join('')}<circle cy="-20" r="4" fill="#f5a300"/></g>`).join('')}
      <path d="M-200 470Q20 440 170 470T560 462V506Q380 486 170 512T-200 506Z" fill="#7cc4d8"/><path class="flow" d="M-160 480q60-14 120 0t120 0 120 0 120 0 120 0 120 0" fill="none" stroke="#c9ecf5" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="34 46"/>
      <g class="butterfly"><g class="flap"><path d="M0 0C-16-20-30-8-19 3-28 14-10 18 0 0Z" fill="#ffb03a"/><path d="M0 0C16-20 30-8 19 3 28 14 10 18 0 0Z" fill="#ffc766"/></g><path d="M0-7V9" stroke="#4a2c12" stroke-width="3" stroke-linecap="round"/></g>`,
    paint: (c, t, _dt, seeds) => { // seeds and small leaves on the air
      for (const [i, [a, b, d]] of seeds.slice(0, 22).entries()) {
        const life = (t * (0.025 + d * 0.025) + b) % 1, x = (a * 420 + life * 260 + Math.sin(t * 0.8 + i) * 12) % 440 - 40, y = 130 + b * 230 + Math.sin(t * 0.6 + i * 2) * 16 + life * 60, alpha = Math.sin(Math.PI * life);
        if (i % 4) { c.fillStyle = `rgba(255,252,220,${alpha * 0.75})`; dot(c, x, y, 1.4 + d * 1.4); continue; }
        c.save(); c.translate(x, y); c.rotate(t * 0.9 + i); c.fillStyle = `rgba(190,226,120,${alpha * 0.9})`; c.beginPath(); c.ellipse(0, 0, 6.5, 2.8, 0, 0, 7); c.fill(); c.restore();
      }
    },
  },
  night: {
    mood: 'asleep',
    back: `${sky('sk-night', [0, '#0c1030'], [0.4, '#262a66'], [0.6, '#4b3f86'])}
      ${stars([[34, 84, 1.8], [78, 160, 1.3], [126, 74, 1.5], [170, 176, 1.2], [214, 92, 2], [250, 196, 1.3], [300, 120, 1.7], [338, 74, 1.4], [330, 238, 1.6], [28, 250, 1.4], [60, 330, 1.2], [318, 330, 1.3]])}
      <path class="shooting" d="M0 0-54 22" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>
      <radialGradient id="glow-moon"><stop offset="0" stop-color="#ffe9a8" stop-opacity=".5"/><stop offset=".5" stop-color="#d9c8ff" stop-opacity=".16"/><stop offset="1" stop-color="#d9c8ff" stop-opacity="0"/></radialGradient><circle class="halo" cx="180" cy="336" r="210" fill="url(#glow-moon)"/>
      <g class="swing"><path d="M68 292A122 122 0 0 0 292 292 106 72 0 0 1 68 292Z" fill="#ffeab0" stroke="#ffeab0" stroke-width="12" stroke-linejoin="round"/></g>
      <path d="M-200 484Q-20 420 150 470T560 452V1000H-200Z" fill="#231f50"/><path d="M-200 520Q120 470 560 512V1000H-200Z" fill="#191640"/>${pine(36, 500, 0.9, '#191640')}${pine(322, 496, 1.1, '#191640')}${pine(288, 498, 0.7, '#191640')}`,
    front: `<g class="zzz" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M248 262h13l-13 15h13"/><path d="M270 236h10l-10 12h10"/><path d="M286 214h8l-8 9h8"/></g>`,
    paint: (c, t, _dt, seeds) => { // fireflies
      for (const [i, [a, b, d]] of seeds.slice(0, 18).entries()) {
        const x = a * 380 - 10 + Math.sin(t * (0.25 + d * 0.3) + i) * 26, y = 430 + b * 130 + Math.cos(t * (0.3 + a * 0.3) + i * 2) * 16, on = Math.max(0, Math.sin(t * (0.7 + d * 0.6) + i * 1.7));
        c.fillStyle = `rgba(222,255,130,${on * 0.16})`; dot(c, x, y, 9);
        c.fillStyle = `rgba(238,255,170,${on})`; dot(c, x, y, 2);
      }
    },
  },
  calm: {
    mood: 'asleep',
    back: `${sky('sk-calm', [0, '#2b2a63'], [0.42, '#2f6f8f'], [0.7, '#2b8f8b'])}
      <g fill="none" stroke="#fff">${[74, 104, 138, 176].map((r, i) => `<circle class="ring" style="animation-delay:${i * 0.22}s" cx="180" cy="346" r="${r}" stroke-width="${3 - i * 0.5}" opacity="${0.42 - i * 0.09}"/>`).join('')}</g>
      <circle class="ring" cx="180" cy="346" r="92" fill="#fff" opacity=".08"/>
      ${waves(470, 'wave-c', '#247b7d', 6)}${waves(506, 'wave-b', '#1e6a70', 7)}`,
    front: '',
    paint: (c, t, _dt, seeds) => { // slow motes of light
      for (const [i, [a, b, d]] of seeds.slice(0, 26).entries()) {
        const life = (t * (0.02 + d * 0.02) + b) % 1, x = a * 360 + Math.sin(t * 0.3 + i) * 18, y = 520 - life * 420;
        c.fillStyle = `rgba(226,255,246,${Math.sin(Math.PI * life) * 0.5})`; dot(c, x, y, 1.2 + d * 2.2);
      }
    },
  },
};

export interface Scene { el: HTMLElement; bead: Bead; stop: () => void }

export function makeScene(id: SceneId): Scene {
  const p = PICTURES[id], bead = new Bead(p.mood), art = svg(`<svg class="scene-art" viewBox="0 0 360 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${p.back}<g class="who"></g>${p.front}</svg>`);
  const [x, y, w] = { fire: [54, 306, 126], sea: [116, 276, 128], rain: [112, 290, 138], nature: [112, 292, 142], night: [122, 282, 116], calm: [112, 290, 136] }[id];
  for (const [k, v] of Object.entries({ x, y, width: w, height: (w * 132) / 160 })) bead.el.setAttribute(k, String(v));
  art.querySelector('.who')!.append(bead.el);
  if (id === 'fire') {
    const flame = new Flame(true);
    for (const [k, v] of Object.entries({ x: 179, y: 214, width: 130, height: 211 })) flame.el.setAttribute(k, String(v));
    flame.burn();
    art.querySelector('.who')!.after(flame.el);
  }
  const canvas = h('canvas', { class: 'scene-air', 'aria-hidden': 'true' }), el = h('div', { class: `scene scene-${id}` }, art, canvas);
  const seeds = Array.from({ length: 120 }, () => [Math.random(), Math.random(), Math.random()]), c = canvas.getContext('2d')!;
  let halt = (): void => undefined;
  const size = new ResizeObserver(() => {
    // One and a half dots per point is plenty for specks of light, and keeps old phones cool.
    const k = Math.min(devicePixelRatio, 1.5), W = canvas.clientWidth, H = canvas.clientHeight;
    // A tablet on its side sees further left and right, instead of the middle very large.
    const wide = W > H * 1.1, across = wide ? 760 : 360, x0 = wide ? -200 : 0, y0 = wide ? -75 : 0, s = Math.max(W / across, H / 800);
    art.setAttribute('viewBox', `${x0} ${y0} ${across} 800`);
    canvas.width = W * k; canvas.height = H * k;
    c.setTransform(s * k, 0, 0, s * k, ((W - across * s) / 2 - x0 * s) * k, ((H - 800 * s) / 2 - y0 * s) * k);
    if (reducedMotion()) p.paint?.(c, 3, 0, seeds);
  });
  size.observe(canvas);
  if (p.paint && !reducedMotion()) halt = frames((dt, t) => { c.clearRect(-400, -400, 1200, 1700); p.paint!(c, t, dt, seeds); });
  return { el, bead, stop: () => { halt(); size.disconnect(); } };
}
