// Films the app opening from nothing, light and dark, and after coming back from another app. Then scrolls and changes tabs right away.
import { execSync, execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const sh = (c) => execSync(c, { encoding: 'utf8', maxBuffer: 1e8, timeout: 90000 }).trim(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync('shots', { recursive: true });
sh('adb shell settings put global hide_error_dialogs 1'); sh('adb logcat -c');
const start = () => sh('adb shell am start -W -n app.reckon/.Main'), stop = () => sh('adb shell am force-stop app.reckon');
const film = async (name, act, s = 24) => { const rec = spawn('adb', ['shell', 'screenrecord', '--time-limit', String(s), '--bit-rate', '16000000', `/sdcard/${name}.mp4`]); await wait(1300); await act(); await Promise.race([new Promise((r) => rec.on('close', r)), wait(45000)]); await wait(600); try { sh(`adb pull /sdcard/${name}.mp4 shots/${name}.mp4`); } catch { console.log('LOG no film', name); } };
const link = async () => {
  sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${sh('adb shell pidof app.reckon').split(' ')[0]}`);
  const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((p) => p.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let n = 0; const waiting = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
  return { ws, js: (expression) => new Promise((r) => { const id = ++n; waiting.set(id, (x) => r(x?.result?.value)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); }) };
};
const set = async (theme) => { const { ws, js } = await link(); await js(`(()=>{const x=${readFileSync('scripts/look/state.json', 'utf8')};Object.assign(x.settings,{theme:'${theme}',autoTheme:false,lookSet:true});localStorage['reckon.data']=JSON.stringify(x);location.hash='#/';location.reload()})()`); await wait(5000); ws.close(); };

const alive = () => sh('adb shell pidof app.reckon || echo gone') !== 'gone';
const shot = (n) => writeFileSync(`shots/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
const report = (when) => { console.log('LOG LAUNCH', when, alive() ? 'alive' : 'GONE'); if (alive()) return; for (const l of sh("adb logcat -d -b crash,main,system | grep -E 'DEBUG|FATAL|AndroidRuntime: (java|Caused|.at)|libc  |has died|Fatal signal|Force finishing|lowmemory|Killing|chromium' | grep -v 'VM exiting' | tail -70 || true").split('\n')) console.log('LOG CRASH', l.slice(0, 230)); sh('adb logcat -b all -c || true'); };
start(); await wait(12000); report('first');
if (!alive()) { start(); await wait(12000); }
await set('light'); sh('adb shell input keyevent 3'); await wait(4000); start(); await wait(5000); shot('l-returned'); report('returned');
for (const theme of ['dark', 'light', 'dark']) { if (!alive()) { start(); await wait(12000); } await set(theme); stop(); await wait(1500); for (let i = 0; i < 1; i++) { start(); await wait(11000); report(`${theme} ${i}`); if (alive() && !i) shot(`l-${theme}`); stop(); await wait(1500); } }
start(); await wait(14000); report('before tabs');
// The page's own errors, a wild run through the tabs, and the time from the first moment to the finished picture.
const { ws, js } = await link(), k = await js('devicePixelRatio'), t = JSON.parse(await js("JSON.stringify(document.querySelector('.lens-tabs').getBoundingClientRect())"));
for (const i of [1, 3, 4, 2, 0, 4, 1, 0]) { sh(`adb shell input tap ${Math.round((t.x + 4 + ((t.width - 8) * (i + 0.5)) / 5) * k)} ${Math.round((t.y + 34) * k)}`); await wait(250); }
await wait(15000); console.log('LOG LAUNCH tabs end on', await js('document.documentElement.dataset.screen+" "+getComputedStyle(document.querySelector("#screen")).opacity')); shot('l-tabs');
for (let i = 0; i < 3; i++) { sh('adb shell input keyevent 3'); await wait(1200); start(); await wait(1200); } await wait(9000); shot('l-returned'); report('in and out');
for (const l of sh("adb logcat -d | grep -E 'Reckon|CONSOLE|FontsProvider' | tail -40 || true").split('\n')) console.log('LOG SAID', l.slice(0, 200));
ws.close(); process.exit(0);
