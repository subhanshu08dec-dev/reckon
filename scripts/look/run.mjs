// Drives the installed app on an emulator: real touches through adb, page set-up through the web view's debugger.
import { execSync, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const sh = (c) => execSync(c, { encoding: 'utf8', maxBuffer: 1e8 }).trim(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync('shots', { recursive: true });
const shot = (n) => writeFileSync(`shots/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
sh('adb shell am start -W -n app.reckon/.MainActivity'); await wait(9000);
const pid = sh('adb shell pidof app.reckon').split(' ')[0];
sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${pid}`);
const v = await (await fetch('http://127.0.0.1:9222/json/version')).json(); console.log(JSON.stringify(v));
const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((p) => p.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let n = 0; const waiting = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
const js = (expression) => new Promise((r) => { const id = ++n; waiting.set(id, (x) => r(x?.result?.value)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); });
console.log('ua', await js('navigator.userAgent'), 'chrome' , await js("'chrome' in window"), 'dpr', await js('devicePixelRatio'), await js('innerWidth+"x"+innerHeight'));
const state = readFileSync('scripts/look/state.json', 'utf8');
for (const look of ['dark', 'light']) {
  await js(`(()=>{const x=${state};Object.assign(x.settings,{theme:'${look}',autoTheme:false,lookSet:true});localStorage['reckon.data']=JSON.stringify(x);location.hash='#/streak';location.reload()})()`);
  await wait(6000);
  console.log(await js(`getComputedStyle(document.querySelector('.lens-tabs>.lens-track')).backdropFilter`));
  await js(`document.querySelector('#screen').scrollTo(0,150)`); await wait(1500); shot(`${look}-rest`);
  await js(`window.__ev=[];['pointerdown','pointermove','pointerup','pointercancel'].forEach(t=>addEventListener(t,e=>__ev.push(t.slice(7)+Math.round(e.clientX)),true))`);
  const k = await js('devicePixelRatio'), t = JSON.parse(await js(`JSON.stringify(document.querySelector('.lens-tabs').getBoundingClientRect())`));
  const X = (i) => Math.round((t.x + 4 + ((t.width - 8) * (i + 0.5)) / 5) * k), Y = Math.round((t.y + 34) * k);
  const m = (a, x) => sh(`adb shell input motionevent ${a} ${Math.round(x)} ${Y}`);
  m('DOWN', X(2)); await wait(300);
  for (const [name, at] of [['a', 1], ['b', 1.5], ['c', 3], ['d', 4]]) { m('MOVE', X(at) - 6); m('MOVE', X(at)); await wait(2200); shot(`${look}-${name}`); console.log(name, await js(`document.querySelector('.lens-tabs .lens-glass').style.backdropFilter+' up '+document.querySelector('.lens-tabs').style.getPropertyValue('--up')+' '+__ev.splice(0).join(' ')`)); }
  m('MOVE', X(2)); await wait(500); m('UP', X(2)); await wait(1500);
  await js(`document.querySelector('#screen').scrollTo(0,340)`); await wait(1500); shot(`${look}-top`);
  await js(`document.querySelector('#screen').scrollTo(0,0);location.hash='#/stats'`); await wait(2500); await js(`document.querySelector('#screen').scrollTo(0,420)`); await wait(1200); m('DOWN', X(3)); await wait(300); m('MOVE', X(2.8)); m('MOVE', X(2.1)); await wait(2200); shot(`${look}-stats`); m('MOVE', X(3)); await wait(400); m('UP', X(3)); await wait(1200);
  await js(`location.hash='#/settings'`); await wait(3000); await js(`document.querySelector('#screen').scrollTo(0,260)`); await wait(1500); shot(`${look}-settings`);
}
ws.close();
