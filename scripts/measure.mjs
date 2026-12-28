// Paketlenmiş sürümü açar, oturumları devam ettirir, kaynak tüketimini ölçer: node scripts/measure.mjs <exe> <veri klasörü> <oturum sayısı>
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [exe, data, countArg] = process.argv.slice(2);
const app = spawn(exe, ['--remote-debugging-port=9333', `--user-data-dir=${data}`], { stdio: 'inherit' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(4000);
const page = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.url.startsWith('app://'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const calls = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); calls.get(m.id)?.(m.result); calls.delete(m.id); };
const cdp = (method, params = {}) => new Promise((r) => { calls.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
// Pencere küçültülmüşse ekran görüntüsü hiç dönmez; süre sınırı konur.
const shot = async (n) => { const r = await Promise.race([cdp('Page.captureScreenshot'), wait(5000)]); if (r) writeFileSync(`${data}/${n}.png`, Buffer.from(r.data, 'base64')); };
const sample = () => JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', `
  $all = Get-CimInstance Win32_Process | Select ProcessId,ParentProcessId,Name
  $ids = @(${app.pid}); $todo = @(${app.pid})
  while ($todo.Count) { $kids = @($all | ? { $todo -contains $_.ParentProcessId -and $_.Name -ne 'claude.exe' } | % ProcessId); $ids += $kids; $todo = $kids }
  @(Get-Process -Id $ids -EA SilentlyContinue | % { [pscustomobject]@{ id=$_.Id; n=$_.ProcessName; cpu=$_.CPU; ws=$_.WorkingSet64; priv=$_.PrivateMemorySize64 } }) | ConvertTo-Json -Compress`]).toString());
const measure = async (label, sec) => {
  const a = [sample()].flat(), t = Date.now(); await wait(sec * 1000); const b = [sample()].flat(), dt = (Date.now() - t) / 1000;
  const sum = (l, k) => l.reduce((x, p) => x + (p[k] ?? 0), 0);
  console.log(label, `işlemci %${(((sum(b, 'cpu') - sum(a, 'cpu')) / dt) * 100).toFixed(2)} (tek çekirdek)`, `özel bellek ${Math.round(sum(b, 'priv') / 1048576)} MB`, `çalışma kümesi ${Math.round(sum(b, 'ws') / 1048576)} MB`, b.map((p) => `${p.n} ${(((p.cpu - (a.find((q) => q.id === p.id)?.cpu ?? 0)) / dt) * 100).toFixed(2)}%/${Math.round(p.priv / 1048576)}MB`).join(', '));
};
await wait(5000);
await measure('oturumsuz', 40);
const keys = (await js('panel.list().then(l=>l.filter(s=>s.group==="closed").map(s=>s.key))')).slice(0, Number(countArg));
for (const k of keys) console.log('devam', JSON.stringify(await js(`panel.resume("${k}",{cols:120,rows:40})`)));
await js(`document.querySelector('.item').click()`);
await wait(15000);
console.log(await js('panel.list().then(l=>l.map(s=>s.group+"|"+s.statusText+"|"+s.title.slice(-40)))'));
await shot('paket'); await measure(`${keys.length} oturum boşta, terminal açık`, 40);
await js(`document.getElementById('show-office').click()`);
await wait(3000);
await shot('paket-ofis'); await measure(`${keys.length} oturum boşta, ofis açık`, 40);
for (const k of keys) await js(`panel.close("${k}")`);
await wait(3000);
console.log(await js('panel.list().then(l=>l.map(s=>s.group+"|"+s.statusText))'));
ws.close(); execFileSync('taskkill', ['/PID', String(app.pid)]); 
await new Promise((r) => { app.on('exit', (c) => { console.log('çıkış', c); r(); }); setTimeout(r, 8000); });
process.exit();
