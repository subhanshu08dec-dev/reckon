// Removing backgrounds on a real Android: a signature, a logo and a photo, on a page and in the saved file. Pictures go in scripts/look/pics.
import { execSync, execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
const sh = (c) => execSync(c, { encoding: 'utf8', maxBuffer: 1e8, timeout: 60000 }).trim(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = (...a) => console.log('LOG CUT', ...a);
mkdirSync('shots', { recursive: true });
const shot = (n) => writeFileSync(`shots/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
sh('adb shell settings put global hide_error_dialogs 1'); sh('adb shell pm grant app.reckon android.permission.POST_NOTIFICATIONS || true'); sh('adb shell appops set app.reckon SYSTEM_ALERT_WINDOW allow');
sh('adb logcat -c'); await wait(15000);
// A slow emulator sometimes says that its own home screen hangs, right over the app.
if (sh('adb shell dumpsys window windows').includes('Not Responding')) { sh('adb shell am force-stop com.google.android.apps.nexuslauncher'); await wait(3000); }
sh('adb shell am start -W -n app.reckon/.Main'); await wait(9000);
sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${sh('adb shell pidof app.reckon').split(' ')[0]}`);
let tabs = null;
for (let i = 0; i < 12 && !tabs; i++) { try { sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${sh('adb shell pidof app.reckon || true').split(' ')[0]}`); tabs = await (await fetch('http://127.0.0.1:9222/json')).json(); } catch (e) { log('not yet', String(e).slice(0, 60), sh('adb shell dumpsys activity activities | grep -m1 ResumedActivity || true')); if (i === 3) shot('cut-start'); await wait(5000); } }
const page = tabs.find((p) => p.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let n = 0; const waiting = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
const js = (expression) => new Promise((r) => { const id = ++n; waiting.set(id, (x) => r(x?.result?.value ?? x?.exceptionDetails?.exception?.description)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); });
const k = await js('devicePixelRatio'), box = async (sel, i = 0) => JSON.parse(await js(`(()=>{const e=document.querySelectorAll('${sel}')[${i}];if(!e)return 'null';const r=e.getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()`));
const tap = async (sel, i = 0) => { const b = await box(sel, i); if (!b) { log('missing', sel); return; } sh(`adb shell input tap ${Math.round(b[0] * k)} ${Math.round(b[1] * k)}`); };

const put = (from, to) => sh(`adb push ${from} /data/local/tmp/x && adb shell chmod 644 /data/local/tmp/x && adb shell run-as app.reckon cp /data/local/tmp/x files/pdf/test1/${to}`);
sh('adb shell run-as app.reckon mkdir -p files/pdf/test1');
put('scripts/look/sample.pdf', 'source.pdf');
writeFileSync('m.json', JSON.stringify({ name: 'Signed', sizes: Array.from({ length: 12 }, (_, i) => (i === 2 ? [842, 595] : [595, 842])) })); put('m.json', 'meta.json');
writeFileSync('h.json', JSON.stringify({ id: 'test1', name: 'Signed', count: 12, page: 0, at: 1 })); put('h.json', 'head.json');
for (const n of ['sig', 'logo', 'person']) put(`scripts/look/pics/${n}.jpg`, `i${n}.jpg`);
await js(`location.hash='#/pdf/test1'`); await wait(4000);
const until = async (e, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(e)) return Date.now() - t; await wait(150); } return 'never'; };
let n2 = 0;
for (const [name, w, h] of [['sig', 1600, 1000], ['logo', 900, 700], ['person', 1400, 1400]]) {
  if (n2) await js(`document.querySelectorAll('.ed-thumb')[${n2}]?.click()`); n2++; await wait(1500);
  await js(`window.__pdf('image','i${name}.jpg','${w}x${h}')`); await wait(1500); await tap('.ed-act.lead');
  log(name, 'opened after', await until(`document.querySelector('.cut-pic')?.width===${w}`), 'ms');
  if (name !== 'person') log(name, 'cut out after', await until(`document.querySelector('.cut-spin').hidden`), 'ms'); await wait(name === 'person' ? 4000 : 2500);
  if (name === 'person') { await wait(3000); log('photo mode took', 7000 + (await until(`!document.querySelector('.cut-note:not([hidden])')`, 100000)), 'ms', await js(`document.querySelector('.toast')?.textContent??'no message'`)); await wait(6000); }
  log(name, 'is', await js(`document.querySelector('.cut-kind[aria-pressed=true]')?.textContent`)); shot('cut-' + name);
  await js(`document.querySelector('.cutter .ed-save')?.click()`); await wait(4500); shot('cut-' + name + '-page'); await js(`document.querySelector('.cutter .bare')?.click()`); await wait(600);
  await js(`document.querySelector('.ed-done')?.click()`); await wait(500);
}
await js(`document.querySelectorAll('.ed-tool')[1].click()`); await wait(1800); shot('cut-again'); await js(`history.back()`); await wait(800);
log('edit', await js(`(async()=>JSON.stringify((await(await fetch('/pdf/test1/edit')).json()).pages.slice(0,3).map((p)=>p.items.map((i)=>[i.src,Math.round(i.x),Math.round(i.y),Math.round(i.w),Math.round(i.h),i.from?.kind]))))()`));
await js(`(()=>{const c=JSON.parse(localStorage['reckon.data']??'{}');document.querySelector('.ed-save').click()})()`); await wait(900); await js(`document.querySelector('.sheet .ed-cta').click()`); await wait(7000); shot('cut-saved');
await js(`document.querySelector('.sheet .quiet')?.click()`); await wait(800);
const made = await js(`(async()=>{const d=await(await fetch('/pdf/test1/edit')).json();const s=d.pages[0].items[0].src;return new Promise((ok)=>{const old=window.__pdf;window.__pdf=(w,a,b)=>{if(w==='saved'||w==='error'){window.__pdf=old;ok(w+' '+a+' '+b)}};Shell.pdfPicture('test1',s,'Cut-out',false)})})()`); log('gallery', made);
sh('adb exec-out run-as app.reckon cat files/pdf/test1/mask > shots/mask || true'); sh('rm -rf shots/down; adb pull /sdcard/Download shots/down || true'); sh('adb pull /sdcard/Pictures shots/pictures || true');
log('errors', sh("adb logcat -d | grep -E 'FATAL EXCEPTION|W Reckon|at app.reckon|MlKit|subject' | head -20 || true") || 'none'); process.exit(0);
