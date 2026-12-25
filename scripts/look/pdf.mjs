// The PDF editor on a real Android: import through the phone's file picker, edit, close the app, open it again, save, and fetch the finished file.
import { execSync, execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
const sh = (c) => execSync(c, { encoding: 'utf8', maxBuffer: 1e8, timeout: 60000 }).trim(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = (...a) => console.log('LOG PDF', ...a);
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
const k = await js('devicePixelRatio'), box = async (sel, i = 0) => JSON.parse(await js(`(()=>{const e=document.querySelectorAll('${sel}')[${i}];if(!e)return 'null';const r=e.getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()`));
const tap = async (sel, i = 0) => { const b = await box(sel, i); if (!b) { log('missing', sel); return; } sh(`adb shell input tap ${Math.round(b[0] * k)} ${Math.round(b[1] * k)}`); };
/** Taps something with this text in Android's own windows. */
const native = async (text) => { for (let t = 0; t < 4; t++) { const x = sh('adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb shell cat /sdcard/u.xml || true'), m = new RegExp(`(?:text|content-desc)="${text}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, 'i').exec(x); if (m) { sh(`adb shell input tap ${(+m[1] + +m[3]) / 2 | 0} ${(+m[2] + +m[4]) / 2 | 0}`); return true; } await wait(1200); } return false; };
sh('adb push scripts/look/sample.pdf /sdcard/Download/sample.pdf'); sh('timeout 20 adb shell content call --method scan_volume --uri content://media --arg external_primary || true');
await js(`location.hash='#/pdf'`); await wait(2500); shot('pdf-empty');
await wait(2500); shot('pdf-empty2'); await tap('.desk-open'); await wait(5000); shot('pdf-picker');
let got = await native('sample.pdf');
if (!got) { await native('Show roots'); await wait(1500); await native('Downloads'); await wait(2500); shot('pdf-picker2'); got = await native('sample.pdf'); }
const t0 = Date.now(); log('picked', got);
for (let i = 0; i < 40 && (await js(`document.querySelectorAll('.pg-art').length`)) < 1; i++) await wait(250);
log('opened after', Date.now() - t0, 'ms', await js('location.hash')); await wait(2500); shot('pdf-open');
log('page picture took', await js(`(async()=>{const t=performance.now();const r=await fetch(document.querySelector('.pg-art').src);const b=await r.blob();return Math.round(performance.now()-t)+' ms, '+b.size+' bytes'})()`));
log('words', await js(`(async()=>{const t=performance.now(),w=await(await fetch('/pdf/'+location.hash.split('/')[2]+'/words/0')).json();return w.length+' in '+Math.round(performance.now()-t)+' ms, first '+JSON.stringify(w[0])})()`), 'turned page:', await js(`(async()=>JSON.stringify((await(await fetch('/pdf/'+location.hash.split('/')[2]+'/words/2')).json()).slice(0,2)))()`));
await tap('.ed-tool', 0); await wait(2500); sh('adb shell input text "Typed%son%sAndroid"'); await wait(1500); shot('pdf-typing');
await tap('.ed-done'); await wait(1500); shot('pdf-text'); log('keyboard gone, page whole again', await js('innerHeight'));
await tap('.ed-done'); await wait(700); await tap('.ed-tool', 2); await wait(2500);
const art = JSON.parse(await js(`(()=>{const r=document.querySelector('.pg-art').getBoundingClientRect();return JSON.stringify([r.x,r.y,r.width/595])})()`)), P = (x, y) => `${Math.round((art[0] + x * art[2]) * k)} ${Math.round((art[1] + y * art[2]) * k)}`;
sh(`adb shell input swipe ${P(120, 116)} ${P(400, 155)} 500`); await wait(1500); shot('pdf-marked'); await tap('.ed-done'); await wait(800);
// Now every kind of piece on every kind of page, to compare the saved file with the screen.
const pic = (type) => js(`(async()=>{const c=document.createElement('canvas');c.width=300;c.height=200;const x=c.getContext('2d');${type === 'png' ? '' : "x.fillStyle='#39c';x.fillRect(0,0,300,200);"}x.fillStyle='#e22';x.beginPath();x.moveTo(20,180);x.lineTo(150,20);x.lineTo(280,180);x.fill();x.fillStyle='#fff';x.font='bold 60px sans-serif';x.fillText('A',130,150);return c.toDataURL('image/${type}').split(',')[1]})()`);
const id = await js(`location.hash.split('/')[2]`);
for (const type of ['png', 'jpeg']) { writeFileSync('p.' + type, Buffer.from(await pic(type), 'base64')); sh(`adb push p.${type} /data/local/tmp/p.${type} && adb shell chmod 644 /data/local/tmp/p.${type} && adb shell run-as app.reckon cp /data/local/tmp/p.${type} files/pdf/${id}/i1.${type === 'png' ? 'png' : 'jpg'}`); }
log('pieces', await js(`(async()=>{const id='${id}',d=await(await fetch('/pdf/'+id+'/edit')).json();const T=(o)=>({t:'text',font:'sans-serif',b:false,i:false,u:false,color:'#1b52e0',bg:null,align:'left',size:22,auto:true,w:10,h:10,r:0,...o});let n=d.next;
 const on=(p)=>{const w=p.w,h=p.h;p.items.push(T({id:n++,text:'Plain text, two lines\\nsecond line here',x:w*.3,y:h*.42}),T({id:n++,text:'नमस्ते दुनिया, प्रतिशत क्या है?',x:w*.62,y:h*.52,b:true,bg:'#ffe23d',color:'#111111'}),T({id:n++,text:'Turned under',x:w*.75,y:h*.35,r:-30,u:true,i:true,font:'serif',size:30,color:'#e0232e'}),T({id:n++,text:'A longer text that has to wrap onto several lines, centred and marked',auto:false,w:190,align:'center',x:w*.3,y:h*.62,bg:'#a6f06f'}),T({id:n++,text:'Script and Typed',font:'cursive',size:34,x:w*.7,y:h*.62}),T({id:n++,text:'mono 0123',font:'monospace',x:w*.7,y:h*.68}),
  {t:'img',id:n++,src:'i1.png',o:1,x:w*.3,y:h*.78,w:150,h:100,r:20},{t:'img',id:n++,src:'i1.jpg',o:.5,x:w*.7,y:h*.8,w:150,h:100,r:0},{t:'mark',id:n++,k:'hl',color:'#8fe0ff',x:w*.5,y:h*.2,w:200,h:30,r:0,rects:[[0,0,200,12],[0,18,120,12]]},{t:'mark',id:n++,k:'ul',color:'#e0232e',x:w*.5,y:h*.25,w:200,h:2,r:0,rects:[[0,0,200,2]]})};
 on(d.pages[1]);on(d.pages[2]);d.pages.splice(3,0,{id:n++,src:-1,w:d.pages[1].w,h:d.pages[1].h,items:[]});on(d.pages[3]);d.pages.splice(6,1);d.next=n;d.page=1;d.name='Reckon test: 100%';
 // The sizes are measured the way the editor does it when a piece is touched.
 Shell.pdfKeep(id,JSON.stringify(d),JSON.stringify({id,name:d.name,count:d.pages.length,page:1,at:Date.now()}));return 'written'})()`));
await wait(800); log('open flag', await js(`localStorage['reckon.pdf.open']`));
// The phone throws the app away in the middle of the work.
sh('adb shell am force-stop app.reckon'); await wait(1500); ws.close(); sh('adb shell am start -W -n app.reckon/.Main'); await wait(7000); shot('pdf-reopened');
sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${sh('adb shell pidof app.reckon').split(' ')[0]}`);
{ const page2 = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((p) => p.type === 'page'), w2 = new WebSocket(page2.webSocketDebuggerUrl); await new Promise((r) => { w2.onopen = r; }); w2.onmessage = ws.onmessage; ws.send = (d) => w2.send(d); }
log('reopened at', await js('location.hash'), await js(`document.querySelector('.ed-count')?.textContent`));
// How the first zoom and page turns feel: frames while two pages are turned.
await js(`(()=>{window.__f=[];let l=performance.now();const t=(n)=>{__f.push(n-l);l=n;requestAnimationFrame(t)};requestAnimationFrame(t)})()`);
const [w, hh] = [await js('innerWidth'), await js('innerHeight')].map((v) => v * k);
for (let i = 0; i < 2; i++) { sh(`adb shell input swipe ${w * 0.85 | 0} ${hh * 0.45 | 0} ${w * 0.15 | 0} ${hh * 0.45 | 0} 180`); await wait(1800); shot('pdf-page' + (i + 3)); }
log('frames', await js(`(()=>{const f=__f.slice(5).sort((a,b)=>a-b);return f.length+' median '+f[f.length>>1].toFixed(1)+' p95 '+f[f.length*.95|0].toFixed(1)+' worst '+f.at(-1).toFixed(0)})()`));
await tap('.ed-save'); await wait(1500); shot('pdf-save'); const t1 = Date.now(); await tap('.sheet .ed-cta'); for (let i = 0; i < 80 && !(await js(`document.querySelector('.sheet .ed-cta')?.textContent==='Open it'||!!document.querySelector('.toast')`)); i++) await wait(250);
log('saved after', Date.now() - t1, 'ms', await js(`document.querySelector('.sheet')?.textContent`), await js(`document.querySelector('.toast')?.textContent??''`)); await wait(800); shot('pdf-saved');
log(sh('adb shell ls -la /sdcard/Download')); sh('adb pull /sdcard/Download shots/down || true');
await tap('.sheet .quiet'); await wait(900); await tap('.ed-save'); await wait(900); await tap('.sheet .ed-cta'); await wait(5000); log('second save, same file:', sh('adb shell ls /sdcard/Download').replace(/\n/g, ' | ')); await tap('.sheet .quiet'); await wait(600);
await tap('.ed-save'); await wait(900); await tap('.sheet .quiet'); await wait(4500); shot('pdf-share'); sh('adb shell input keyevent BACK'); await wait(1000);
log('picture picker'); await js(`document.querySelectorAll('.ed-tool')[1]?.click()`); await wait(4000); shot('pdf-pictures'); sh('adb shell input keyevent BACK');
await wait(2500); log('before back', await js(`document.visibilityState+' '+location.hash+' '+document.querySelectorAll('.sheet-wrap').length`));
for (const name of ['desk', 'explore']) { log(name, await js(`new Promise((ok)=>{const t=performance.now(),was=document.querySelector('main').className;history.back();const f=()=>{const m=document.querySelector('main').className;if(m!==was||performance.now()-t>4000){const at=Math.round(performance.now()-t);setTimeout(()=>ok(was+' -> '+m+' after '+at+' ms, '+location.hash),0)}else requestAnimationFrame(f)};f()})`)); await wait(600); shot('pdf-' + name + '-soon'); await wait(2500); shot('pdf-' + name); }
// Compressing needs a heavy file, which is not in the repository. Put one at scripts/look/heavy.pdf.
if (existsSync('scripts/look/heavy.pdf')) {
// It should hold scans, a see-through logo that is stored again on every page, and a page of thousands of lines.
sh('adb push scripts/look/heavy.pdf /sdcard/Download/heavy.pdf'); await js(`location.hash='#/pdf'`); await wait(1500);
const hid = 'heavy1'; sh(`adb push scripts/look/heavy.pdf /data/local/tmp/h.pdf && adb shell chmod 644 /data/local/tmp/h.pdf && adb shell run-as app.reckon mkdir -p files/pdf/${hid} && adb shell run-as app.reckon cp /data/local/tmp/h.pdf files/pdf/${hid}/source.pdf`);
for (const [level, limit, mode] of [[0, 0, 'light'], [1, 0, 'strong'], [2, 0, 'smallest'], [0, 300, 'under300']]) {
  const r = await js(`new Promise((ok)=>{const t=performance.now(),old=window.__pdf;window.__pdf=(w,a,b)=>{if(w==='squeezed'||w==='error'){window.__pdf=old;ok(w+' '+a+' '+Math.round(performance.now()-t)+' ms')}};Shell.pdfSqueeze('${hid}',JSON.stringify({name:'x',pages:[]}),${level},${limit})})`);
  log('squeeze', mode, r); await js(`new Promise((ok)=>{const old=window.__pdf;window.__pdf=(w,a)=>{if(w==='saved'||w==='error'){window.__pdf=old;ok(w)}};Shell.pdfKeepSmall('${hid}','heavy ${mode}',false)})`);
}
{ const r = await js(`new Promise((ok)=>{const old=window.__pdf;window.__pdf=(w,a)=>{if(w==='squeezed'||w==='error'){window.__pdf=old;ok(w+' '+a)}};Shell.pdfSqueeze('${id}',JSON.stringify({name:'x',pages:[]}),0,0)})`); log('text only file', r); await js(`Shell.pdfKeepSmall('${id}','sample small',false)`); await wait(2000); }
}
sh('rm -rf shots/down; adb pull /sdcard/Download shots/down || true');
log('errors', sh("adb logcat -d | grep -E 'FATAL EXCEPTION|W Reckon|SkSL|at app.reckon|Caused by' | head -20 || true") || 'none'); process.exit(0);
