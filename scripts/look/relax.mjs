// The Relax page on a real web view: sound, screen, and the alarm when the app is out of sight.
import { execSync, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const sh = (c) => execSync(c, { encoding: 'utf8', maxBuffer: 1e8, timeout: 60000 }).trim(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync('shots', { recursive: true });
const shot = (n) => writeFileSync(`shots/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
sh('adb logcat -c'); sh('adb shell pm grant app.reckon android.permission.POST_NOTIFICATIONS'); sh('adb shell am start -W -n app.reckon/.Main'); await wait(9000);
sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${sh('adb shell pidof app.reckon').split(' ')[0]}`);
const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((p) => p.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let n = 0; const waiting = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
const js = (expression) => new Promise((r) => { const id = ++n; waiting.set(id, (x) => r(x?.result?.value)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true, userGesture: true } })); });
const k = await js('devicePixelRatio'), tap = async (sel) => { const [x, y] = JSON.parse(await js(`(()=>{const r=document.querySelector('${sel}').getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()`)); sh(`adb shell input tap ${Math.round(x * k)} ${Math.round(y * k)}`); };
const awake = () => sh("adb shell dumpsys power | grep -E 'WAKE_LOCK.*WindowManager' || true").replace(/\s+/g, ' ').slice(0, 70) || 'no', playing = () => sh("adb shell dumpsys audio | grep -E 'AudioPlaybackConfiguration' | grep -c 'state:started' || true");
await js(`window.__tab(1)`); await wait(5000);
// The screen may sleep everywhere but on the Relax page.
sh('adb shell settings put system screen_off_timeout 15000'); sh('adb shell svc power stayon false'); sh('adb shell settings put global stay_on_while_plugged_in 0');
const state = () => sh("adb shell dumpsys power | grep -m1 mWakefulness=").split('=')[1], up = async () => { sh('adb shell input keyevent WAKEUP'); sh('adb shell wm dismiss-keyguard'); await wait(1500); };
const who = () => sh("adb shell dumpsys window | grep -E 'mHoldScreenWindow|mHoldScreen=|KeepScreenOn|mObscuringWindow' || true").replace(/\\s+/g, ' ') + ' | ' + sh("adb shell dumpsys power | grep -E 'WAKE_LOCK|mStayOn=|mScreenOffTimeout|mUserActivityTimeoutOverride' || true").replace(/\\s+/g, ' ').slice(0, 420);
// An attached debugger keeps the screen on by itself, so it goes away first. From here on only real touches.
await up(); sh('adb shell am start -W -n app.reckon/.Main'); await wait(4000);
const [px, py] = JSON.parse(await js(`(()=>{const r=document.querySelector('.place-fire').getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()`)).map((v) => Math.round(v * k));
ws.close(); sh('adb forward --remove-all'); await wait(3000);
console.log('LOG RELAX Explore:', who().slice(0, 90)); await wait(45000); console.log('LOG RELAX Explore after 45 s:', state());
await up(); sh(`adb shell input tap ${px} ${py}`); await wait(6000); shot('relax-open'); console.log('LOG RELAX Relax:', who().slice(0, 90)); await wait(45000); console.log('LOG RELAX Relax after 45 s:', state());
await up(); sh('adb shell input keyevent BACK'); await wait(3000); shot('relax-left'); console.log('LOG RELAX left:', who().slice(0, 90)); await wait(45000); console.log('LOG RELAX left after 45 s:', state());
await up(); sh('adb shell settings put system screen_off_timeout 600000');
sh('adb shell am start -W -n app.reckon/.Main'); await wait(4000);
console.log('LOG RELAX errors', sh("adb logcat -d | grep -E 'FATAL EXCEPTION|W Reckon' | head -5 || true") || 'none'); process.exit(0);
