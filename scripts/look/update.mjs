// Lets an old build update itself to the newest release: first without the permission to install, then with it.
import { execSync, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const sh = (c) => { try { return execSync(c, { encoding: 'utf8', maxBuffer: 1e8, timeout: 60000 }).trim(); } catch (e) { return `! ${e.message.slice(0, 80)}`; } }, wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = (...a) => console.log('LOG UPDATE', ...a);
mkdirSync('shots', { recursive: true });
const shot = (n) => writeFileSync(`shots/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
const code = () => /versionCode=(\d+)/.exec(sh('adb shell dumpsys package app.reckon'))?.[1], top = () => sh('adb shell dumpsys activity activities | grep -m1 topResumedActivity').replace(/.* u0 /, '');
sh('adb shell settings put global hide_error_dialogs 1'); sh('adb shell pm grant app.reckon android.permission.POST_NOTIFICATIONS'); sh('adb logcat -c'); sh('adb shell am start -W -n app.reckon/.Main'); await wait(9000);
sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${sh('adb shell pidof app.reckon').split(' ')[0]}`);
const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((p) => p.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let n = 0; const waiting = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
const js = (expression) => Promise.race([wait(4000), new Promise((r) => { const id = ++n; waiting.set(id, (x) => r(x?.result?.value)); try { ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); } catch { r('closed'); } })]);
log('build', code());
await js(`location.hash='#/settings'`); await wait(2500);
const press = () => js(`(()=>{const b=document.querySelector('.update button');b.click();return b.textContent})()`), says = () => js(`document.querySelector('.update-line')?.textContent`);
if (!/Update/.test(await js(`document.querySelector('.update button').textContent`))) { log('pressed', await press()); await wait(5000); }
log('offered:', await says()); log('pressed', await press()); await wait(3500);
log('without permission the screen is', top(), '|', await says()); shot('up-permission');
sh('adb shell appops set app.reckon REQUEST_INSTALL_PACKAGES allow'); sh('adb shell input keyevent BACK');
for (let i = 1; i <= 20; i++) { await wait(2500); const c = code(); log(`${i * 2.5}s build ${c},`, top(), '|', c === '1' ? await says() : ''); if (i === 3) shot('up-going'); if (c !== '1') break; }
await wait(3000); shot('up-done'); log('launcher entry:', sh('adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER app.reckon').split('\n').pop());
log(sh("adb logcat -d | grep -E 'W Reckon|FATAL|at app.reckon' | head -8") || 'no errors'); process.exit(0);
