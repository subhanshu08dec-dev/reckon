// The focus timer on a real Android: background timer, notification, bubble over other apps, and friends on the live server.
import { execSync, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const sh = (c) => execSync(c, { encoding: 'utf8', maxBuffer: 1e8, timeout: 60000 }).trim(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = (...a) => console.log('LOG FOCUS', ...a);
mkdirSync('shots', { recursive: true });
const shot = (n) => writeFileSync(`shots/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
sh('adb shell settings put global hide_error_dialogs 1'); sh('adb shell pm grant app.reckon android.permission.POST_NOTIFICATIONS || true'); sh('adb shell appops set app.reckon SYSTEM_ALERT_WINDOW allow');
sh('adb logcat -c'); await wait(15000);
// A slow emulator sometimes says that its own home screen hangs, right over the app.
if (sh('adb shell dumpsys window windows').includes('Not Responding')) { sh('adb shell am force-stop com.google.android.apps.nexuslauncher'); await wait(3000); }
sh('adb shell am start -W -n app.reckon/.Main'); await wait(9000);
sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${sh('adb shell pidof app.reckon').split(' ')[0]}`);
const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((p) => p.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let n = 0; const waiting = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
const js = (expression) => new Promise((r) => { const id = ++n; waiting.set(id, (x) => r(x?.result?.value ?? x?.exceptionDetails?.exception?.description)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); });
const live = () => js(`localStorage['reckon.focus'] ?? 'none'`), native = () => js('Shell.focusNow()'), k = await js('devicePixelRatio');
// Where the bubble's window is, in screen pixels.
const frame = () => { const w = sh('adb shell dumpsys window windows').split(/Window #\d+/).find((x) => x.includes('Reckon focus')); const m = w && /(?:mFrame=|frame=)\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(w); return m ? m.slice(1).map(Number) : null; };
const at = (f, x, y) => sh(`adb shell input tap ${Math.round(f[0] + (f[2] - f[0]) * x)} ${Math.round(f[1] + (f[3] - f[1]) * y)}`);
await js(`location.hash='#/focus'`); await wait(3000);
for (let i = 0; i < 4 && sh('adb shell dumpsys window windows').includes('Not Responding'); i++) { sh('adb shell am force-stop com.google.android.apps.nexuslauncher'); sh('adb shell am start -n app.reckon/.Main'); await wait(4000); }
const go = JSON.parse(await js(`JSON.stringify(document.querySelector('.focus-go').getBoundingClientRect())`));
sh(`adb shell input tap ${Math.round((go.x + go.width / 2) * k)} ${Math.round((go.y + go.height / 2) * k)}`); await wait(2500); shot('focus-running'); log('started', await live());
log('bubble while the app is open (want null):', JSON.stringify(frame()));
await js(`(()=>{const l=JSON.parse(localStorage['reckon.focus']);l.since-=1925000;localStorage['reckon.focus']=JSON.stringify(l);location.reload()})()`); await wait(5000);
sh('adb shell input keyevent HOME'); await wait(2200); shot('bubble'); log('bubble:', JSON.stringify(frame())); await wait(3500); shot('bubble-tucked'); log('tucked:', JSON.stringify(frame()));
let f = frame();
if (f) {
  at(f, 0.3, 0.5); await wait(1800); shot('bubble-open'); f = frame(); log('open:', JSON.stringify(f));
  at(f, 1 - 64 / 236, 0.5); await wait(1800); shot('bubble-paused'); log('paused natively:', await native());
  f = frame(); at(f, 1 - 64 / 236, 0.5); await wait(1000); log('running again:', JSON.parse(await native()).since > 0);
  await wait(9500); f = frame(); log('shut by itself:', JSON.stringify(f));
  sh(`adb shell input swipe ${Math.round((f[0] + Math.min(f[2], 1080)) / 2)} ${Math.round((f[1] + f[3]) / 2)} 200 1500 700`); await wait(1500); shot('bubble-left'); log('dragged left:', JSON.stringify(frame()));
  sh('adb shell cmd statusbar expand-notifications'); await wait(2500); shot('focus-note'); sh('adb shell cmd statusbar collapse'); await wait(1500);
  await wait(2500); f = frame(); at(f, 0.8, 0.5); await wait(1500); f = frame(); at(f, 0.42, 0.5); await wait(5000); shot('focus-back'); log('tap beside opens the app:', await js('document.visibilityState + " " + document.documentElement.dataset.screen'), 'bubble gone:', frame() === null);
}
log('page took over:', await js(`(()=>{const a=JSON.parse(localStorage['reckon.focus']),b=JSON.parse(Shell.focusNow());return a.since===b.since&&JSON.stringify(a.parts)===JSON.stringify(b.parts)})()`), await live());
// Two people meet on the live server and leave again.
log('friends:', await js(`(async()=>{const go=async(w,b)=>{const r=await fetch('https://wsrrwnwzhtyifgayjggo.supabase.co/rest/v1/rpc/reckon_'+w,{method:'POST',headers:{apikey:'sb_publishable_dyXAA82xKy7sRIYfs5ELAw_62hUa1EQ','content-type':'application/json'},body:JSON.stringify(b)});return r.status===204?null:r.json()};
  const later=(ms)=>new Promise(r=>setTimeout(r,ms)), tap=(s)=>document.querySelector(s).click(), segs=document.querySelectorAll('.focus > .lens-segment .lens-track .lens-item');
  const r=segs[2].getBoundingClientRect(), t=segs[2].closest('.lens'); for(const type of ['pointerdown','pointerup']) t.dispatchEvent(new PointerEvent(type,{bubbles:true,clientX:r.x+r.width/2,clientY:r.y+9,pointerId:1,button:0,isPrimary:true}));
  await later(1500); document.querySelector('.friends-start input').value='Tester'; tap('.friends-start .cta'); await later(5000);
  const mine=JSON.parse(localStorage['reckon.friends']??'null'); if(!mine) return 'could not join: '+(document.querySelector('.toast')?.textContent??'');
  const pal=await go('join',{name:'Pal'}); await go('add',{secret:pal.secret,code:mine.circle.code}); window.pal=pal;
  await later(1200); return 'joined, code '+mine.circle.code.length+' letters'})()`));
await wait(22000); shot('friends-ask');
log('request shown, accepting:', await js(`(async()=>{const b=document.querySelector('.add-go.slim');if(!b)return 'no request';b.click();await new Promise(r=>setTimeout(r,4000));return document.querySelectorAll('.friend').length+' in the list'})()`)); shot('friends-list');
log('the friend sees:', await js(`(async()=>{const r=await fetch('https://wsrrwnwzhtyifgayjggo.supabase.co/rest/v1/rpc/reckon_sync',{method:'POST',headers:{apikey:'sb_publishable_dyXAA82xKy7sRIYfs5ELAw_62hUa1EQ','content-type':'application/json'},body:JSON.stringify({secret:pal.secret})});return JSON.stringify((await r.json()).friends)})()`));
await js(`(async()=>{for(const s of [pal.secret,JSON.parse(localStorage['reckon.friends']).secret])await fetch('https://wsrrwnwzhtyifgayjggo.supabase.co/rest/v1/rpc/reckon_leave',{method:'POST',headers:{apikey:'sb_publishable_dyXAA82xKy7sRIYfs5ELAw_62hUa1EQ','content-type':'application/json'},body:JSON.stringify({secret:s})});localStorage.removeItem('reckon.friends')})()`);
log('errors', sh("adb logcat -d | grep -E 'FATAL EXCEPTION|W Reckon|SkSL|at app.reckon' | head -12 || true") || 'none'); ws.close(); process.exit(0);
