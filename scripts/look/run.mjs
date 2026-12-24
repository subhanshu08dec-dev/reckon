// Drives the installed app on an emulator: real touches through adb, page set-up through the web view's debugger.
import { execSync, execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const sh = (c) => execSync(c, { encoding: 'utf8', maxBuffer: 1e8, timeout: 60000 }).trim(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync('shots', { recursive: true });
// If any step stalls, say where, and what every thread of the app was doing.
let step = 'start', beat = Date.now(); const at = (s) => { step = s; beat = Date.now(); };
setInterval(() => {
  if (Date.now() - beat < 150000) return;
  console.log('LOG STALLED at', step);
  try { execSync('adb root', { timeout: 20000 }); execSync('sleep 4'); const pid = execSync('adb shell pidof app.reckon', { timeout: 20000, encoding: 'utf8' }).trim().split(' ')[0]; const t = execSync(`adb shell debuggerd -b ${pid}`, { timeout: 60000, encoding: 'utf8', maxBuffer: 1e8 }); writeFileSync('shots/threads.txt', t); console.log('LOG threads', t.length); } catch (e) { console.log('LOG no threads', String(e).slice(0, 200)); }
  try { console.log('LOG', execSync('adb logcat -d -t 300', { timeout: 30000, encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter((l) => /ANR|not responding|reckon|chromium|HWUI|hwui/i.test(l)).slice(-25).join('\nLOG ')); } catch {}
  process.exit(0);
}, 5000).unref?.();
const shot = (n) => at('shot ' + n) || writeFileSync(`shots/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8, timeout: 60000 }));
sh('adb logcat -c'); sh('adb shell am start -W -n app.reckon/.MainActivity'); await wait(9000);
const crash = sh('adb logcat -d').split('\n').filter((l) => /E AndroidRuntime|W Reckon|SkSL|RuntimeShader/.test(l)).slice(0, 30).join('\n'); if (crash) console.log('LOG', crash);
const pid = sh('adb shell pidof app.reckon').split(' ')[0];
sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${pid}`);
const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((p) => p.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let n = 0; const waiting = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
const js = (expression) => new Promise((r) => { const id = ++n; waiting.set(id, (x) => r(x?.result?.value)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); });
console.log('MODE', await js(`document.documentElement.className`), 'dpr', await js('devicePixelRatio'), await js('innerWidth+"x"+innerHeight'));
const state = readFileSync('scripts/look/state.json', 'utf8');
const frames = (name) => { const g = sh('adb shell dumpsys gfxinfo app.reckon'); if (!/Total frames/.test(g)) console.log('RAW', g.slice(0, 400).replace(/\n/g, ' | ')); const pick = (k) => g.match(new RegExp(`${k}: (.+)`))?.[1]; console.log('FRAMES', name, 'total', pick('Total frames rendered'), 'p50', pick('50th percentile'), 'p90', pick('90th percentile'), 'gpu50', pick('50th gpu percentile'), 'gpu90', pick('90th gpu percentile')); };
for (const look of ['light', 'dark']) {
  await js(`(()=>{const x=${state};Object.assign(x.settings,{theme:'${look}',autoTheme:false,lookSet:true});localStorage['reckon.data']=JSON.stringify(x);location.hash='#/streak';location.reload()})()`);
  await wait(6000);
  await js(`document.querySelector('#screen').scrollTo(0,150)`); await wait(1500); shot(`${look}-rest`);
  const k = await js('devicePixelRatio'), t = JSON.parse(await js(`JSON.stringify(document.querySelector('.lens-tabs').getBoundingClientRect())`));
  const X = (i) => Math.round((t.x + 4 + ((t.width - 8) * (i + 0.5)) / 5) * k), Y = Math.round((t.y + 34) * k);
  const m = (a, x) => sh(`adb shell input motionevent ${a} ${Math.round(x)} ${Y}`);
  m('DOWN', X(2)); await wait(300);
  for (const [name, at] of [['a', 1], ['b', 1.5], ['c', 3], ['d', 4]]) { m('MOVE', X((at + 2) / 2)); m('MOVE', X(at)); await wait(1200); shot(`${look}-${name}`); }
  m('MOVE', X(3)); m('MOVE', X(2)); await wait(500); m('UP', X(2)); await wait(1500);
  // Frames drawn while the lens is dragged there and back for four seconds.
  const cpu = () => { const pid = sh('adb shell pidof app.reckon').split(' ')[0]; return sh(`adb shell "for t in /proc/${pid}/task/*; do cat \\$t/stat; done"`).split('\n').filter((l) => /RenderThread|\(app.reckon\)/.test(l)).map((l) => { const f = l.slice(l.lastIndexOf(')') + 2).split(' '); return `${l.match(/\((.+)\)/)[1]} ${(+f[11] + +f[12]) * 10}ms`; }).join(', '); };
  console.log('CPU before', cpu());
  sh('adb shell dumpsys gfxinfo app.reckon reset');
  sh(`adb shell "input swipe ${X(2)} ${Y} ${X(4)} ${Y} 2000; input swipe ${X(4)} ${Y} ${X(1)} ${Y} 2000"`); frames(`${look} drag`); console.log('CPU after', cpu());
  for (let i = 0; i < 12; i++) { await wait(3000); const now = await js('location.hash+" "+document.documentElement.dataset.screen+" "+document.querySelector(".top h1")?.textContent'); if (now.startsWith('#/revise') || i === 11) { console.log('now on', now, 'after', i * 3 + 3, 's'); break; } } await wait(3000); shot(`${look}-after-drag`);
  await js(`location.hash='#/settings'`); await wait(2500);
  sh('adb shell dumpsys gfxinfo app.reckon reset'); sh(`adb shell input swipe 500 1700 500 700 1500`); frames(`${look} scroll`); await wait(800); shot(`${look}-settings`);
  if (look === 'light') {
    const rec = spawn('adb', ['shell', 'screenrecord', '--time-limit', '7', '--bit-rate', '16000000', '/sdcard/tabs.mp4']); await wait(1200);
    for (const i of [0, 1, 3, 2]) { sh(`adb shell input tap ${X(i)} ${Y}`); await wait(700); }
    at('recording'); await Promise.race([new Promise((r) => rec.on('close', r)), wait(25000).then(() => { console.log('LOG recorder did not stop'); rec.kill(); })]); await wait(500); try { sh('adb pull /sdcard/tabs.mp4 shots/tabs.mp4'); } catch { /* nothing recorded */ }
    console.log('now on', await js('location.hash'));
  }
  await js(`location.hash='#/revise'`); await wait(2000); shot(`${look}-revise`); m('DOWN', X(1)); await wait(900); shot(`${look}-revise-held`); m('UP', X(1)); await wait(600);
  await js(`document.querySelector('.page .top button')?.click()`); await wait(1800); shot(`${look}-sheet`); console.log('after +', await js('location.hash'), await js(`!!document.querySelector('.sheet')`));
  await js(`history.back()`); await wait(1500);
}
await js(`location.hash='#/'`); await wait(2000); sh('adb shell input tap 300 1000'); await wait(1500); shot('setup');
await js(`history.back()`); await wait(1800); shot('home');
const bad = sh('adb logcat -d').split('\n').filter((l) => /FATAL|E AndroidRuntime|SkSL|W Reckon/.test(l)).slice(0, 20).join('\n'); console.log('LOG END', bad || 'clean');
ws.close(); process.exit(0);
