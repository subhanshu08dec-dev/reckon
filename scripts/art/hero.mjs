// The character's shapes. Each tuft is a lick of hair with its own root, so it can sway and burn by itself.
const C=[80,82], RX=47, RY=37;
const on=(a,k=1)=>{const t=a*Math.PI/180;return[C[0]+Math.cos(t)*RX*k,C[1]+Math.sin(t)*RY*k]};
const f=n=>Number(n.toFixed(1));
// angle on the head, half width of the root, length, how far the tip leans (deg), belly
export const TUFTS=[
 [-207,16,15,-22,.34],[-182,17,22,15,.42],[-158,17,27,19,.45],[-133,18,31,20,.46],
 [30,13,11,12,-.3],[6,16,17,15,-.4],[-19,17,22,8,-.42],[-46,18,27,16,.44],
 [-104,19,40,19,.5],[-74,18,33,17,.46],
];
export function tuft([a,w,L,lean,b]){
  const p=on(a-w,.94),q=on(a+w,.94),t0=on(a+lean*.9,1),d=[t0[0]-C[0],t0[1]-C[1]],l=Math.hypot(...d),tip=[t0[0]+d[0]/l*L,t0[1]+d[1]/l*L];
  // both sides bend the same way, like a flame
  const side=(s,k)=>{const m=[(s[0]+tip[0])/2,(s[1]+tip[1])/2],n=[-(tip[1]-s[1]),tip[0]-s[0]];return[m[0]+n[0]*k,m[1]+n[1]*k]};
  const c1=side(p,-b*.62),c2=side(q,-b*.42);
  const root=on(a,.3);
  return{d:`M${f(root[0])} ${f(root[1])}L${f(p[0])} ${f(p[1])}Q${f(c1[0])} ${f(c1[1])} ${f(tip[0])} ${f(tip[1])}Q${f(c2[0])} ${f(c2[1])} ${f(q[0])} ${f(q[1])}Z`,root:on(a,.8).map(f)};
}
export const HEAD=`M${f(C[0]-RX)} ${C[1]}C${f(C[0]-RX)} ${f(C[1]-RY*1.02)} ${f(C[0]+RX)} ${f(C[1]-RY*1.02)} ${f(C[0]+RX)} ${C[1]}C${f(C[0]+RX+.5)} ${f(C[1]+RY*.72)} ${f(C[0]+RX*.55)} ${f(C[1]+RY)} ${C[0]} ${f(C[1]+RY)}S${f(C[0]-RX-.5)} ${f(C[1]+RY*.72)} ${f(C[0]-RX)} ${C[1]}Z`;
export const EYES=[[62,87,7.2,13.2,-7],[95,86,10,15.6,3]];
export function markup({rim='#3b3b40',eye='#fff',ink='#000',w=5}={}){
  const all=TUFTS.map(tuft).map(t=>t.d).concat(HEAD);
  return `<g fill="${rim}" stroke="${rim}" stroke-width="${w}" stroke-linejoin="round">${all.map(d=>`<path d="${d}"/>`).join('')}</g><g fill="${ink}">${all.map(d=>`<path d="${d}"/>`).join('')}</g><g fill="${eye}">${EYES.map(([x,y,a,b,r])=>`<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" transform="rotate(${r} ${x} ${y})"/>`).join('')}</g>`;
}

// node scripts/art/hero.mjs   writes the same character for the app, for Android, and all icons
if (process.argv[1]?.endsWith('hero.mjs')) {
  const { readFileSync, writeFileSync, mkdirSync } = await import('node:fs');
  const list = TUFTS.map(tuft);
  writeFileSync('src/ui/hero.ts', `// Written by scripts/art/hero.mjs. Drawn in a box of 160 by 132.
export const HEAD = '${HEAD}';
/** Each lick of hair and the point it grows from. */
export const HAIR: [path: string, x: number, y: number][] = [
${list.map((t) => `  ['${t.d}', ${t.root.join(', ')}],`).join('\n')}
];
/** x, y, half width, half height, tilt */
export const EYES: [number, number, number, number, number][] = ${JSON.stringify(EYES)};
`);
  const nums = (d) => d.match(/-?[\d.]+/g).map((n) => `${n}f`).join(', ');
  const java = (d) => { let last = null; return d.replace(/[A-Z][^A-Z]*/g, (s) => { const c = s[0], n = s.slice(1).trim().split(/[ ,]+/).filter(Boolean).map(Number);
    const fs = (a) => a.map((v) => `${v}f`).join(', ');
    if (c === 'M') return `p.moveTo(${fs(n)}); `; if (c === 'L') return `p.lineTo(${fs(n)}); `; if (c === 'Q') return `p.quadTo(${fs(n)}); `;
    if (c === 'C') { last = n; return `p.cubicTo(${fs(n)}); `; } if (c === 'S') return `p.cubicTo(${fs([2 * last[4] - last[2], 2 * last[5] - last[3], ...n].map((v) => Number(v.toFixed(1))))}); `; return 'p.close(); '; }); };
  writeFileSync('android/app/src/main/java/app/reckon/Hero.java', `package app.reckon;

import android.graphics.Path;

/** The character's outline. Written by scripts/art/hero.mjs, in a box of 160 by 132. */
final class Hero {
  static final float[][] ROOTS = { ${list.map((t) => `{ ${t.root.map((v) => `${v}f`).join(', ')} }`).join(', ')} };
  static final float[][] EYES = { ${EYES.map((e) => `{ ${e.map((v) => `${v}f`).join(', ')} }`).join(', ')} };
  static Path head() { Path p = new Path(); ${java(HEAD)}return p; }
  static Path[] hair() {
    Path[] all = new Path[${list.length}];
    Path p;
${list.map((t, i) => `    p = all[${i}] = new Path(); ${java(t.d).trim()}`).join('\n')}
    return all;
  }
  private Hero() { }
}
`);
  const { createRequire } = await import('node:module');
  const { chromium } = createRequire(import.meta.url)('/opt/npm-tools/node_modules/playwright');
  const b = await chromium.launch(), page = await b.newPage();
  const shot = async (path, size, body, clear) => { await page.setViewportSize({ width: size, height: size }); await page.setContent(`<style>*{margin:0}svg{display:block}</style>${body}`); await page.screenshot({ path, omitBackground: clear }); };
  // The head is about 128 wide and 106 high inside its box, its middle at (80, 66).
  const art = (size, share, opt, back) => { const w = 132 / share, x = 81 - w / 2, y = 67 - w / 2; return `<svg width="${size}" height="${size}" viewBox="${x} ${y} ${w} ${w}">${back ? `<defs><radialGradient id="g" cx=".5" cy=".36" r=".8"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#e3e3e9"/></radialGradient></defs><rect x="${x}" y="${y}" width="${w}" height="${w}" ${back}/>` : ''}${markup(opt)}</svg>`; };
  const round = (share) => `fill="url(#g)" rx="${(132 / share) * 0.225}"`;
  mkdirSync('public/icons', { recursive: true });
  await shot('public/icons/icon-192.png', 192, art(192, 0.76, {}, round(0.76)), true); await shot('public/icons/icon-512.png', 512, art(512, 0.76, {}, round(0.76)), true);
  await shot('public/icons/maskable-512.png', 512, art(512, 0.6, {}, 'fill="url(#g)"'));
  const res = 'android/app/src/main/res/drawable-nodpi/';
  await shot(`${res}icon_front.png`, 432, art(432, 0.52, {}), true);
  await shot(`${res}icon_back.png`, 432, '<div style="width:432px;height:432px;background:radial-gradient(circle at 50% 38%,#fff,#e3e3e9 82%)"></div>');
  await shot(`${res}icon_mono.png`, 432, art(432, 0.52, {}).replace(/<g fill="#fff">/, '<g fill="#fff" class="eyes">').replace('<svg ', '<svg ').replace(/<g fill="#3b3b40"[\s\S]*?<\/g>/, '').replace(/(<svg[^>]*>)([\s\S]*?)<g fill="#fff" class="eyes">([\s\S]*?)<\/g><\/svg>/, '$1<mask id="m"><rect x="-200" y="-200" width="600" height="600" fill="#fff"/><g fill="#000">$3</g></mask><g mask="url(#m)">$2</g></svg>'), true);
  const mono = readFileSync(`${res}icon_mono.png`).toString('base64');
  mkdirSync('android/app/src/main/res/drawable-xxxhdpi', { recursive: true });
  await shot('android/app/src/main/res/drawable-xxxhdpi/note.png', 96, `<div style="width:96px;height:96px;background:url(data:image/png;base64,${mono}) center/172px"></div>`, true);
  await b.close();
}
