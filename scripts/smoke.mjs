// Elle çalıştırılan uçtan uca deneme: electron scripts/smoke.mjs <proje klasörü> <çıktı klasörü>
import { app, BrowserWindow, dialog } from 'electron';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
const [project, out] = process.argv.slice(-2);
app.setPath('userData', path.join(out, 'veri'));
// Pencere başka pencerenin arkasında kalsa da çizim sürsün; yoksa ekran görüntüsü bayat çıkar.
app.commandLine.appendSwitch('disable-features', 'MacWebContentsOcclusion,CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] });
dialog.showMessageBox = async (_w, o) => { console.log('DIALOG', o.message); return { response: 1 }; };
dialog.showMessageBoxSync = (_w, o) => { console.log('DIALOG', o.message); return 1; };
if (process.env.SMOKE === 'balon') process.env.ANTHROPIC_MODEL = 'haiku';
await import('../dist/main/main.js');
/** Görünen yazıların birbiriyle çakışan çiftleri; 0 olmalı. */
const OVERLAP = `(() => {
  const r = [...document.querySelectorAll('#office .tag, #office .sign, #office .bubble:not([hidden]) span')].filter((e) => e.checkVisibility({ visibilityProperty: true }) && e.textContent).map((e) => [e.textContent, e.getBoundingClientRect()]);
  const bad = [];
  r.forEach(([a, p], i) => r.slice(i + 1).forEach(([b, q]) => { if (p.left + 1 < q.right && q.left + 1 < p.right && p.top + 1 < q.bottom && q.top + 1 < p.bottom) bad.push(a.slice(0, 15) + ' / ' + b.slice(0, 15)); }));
  return bad.length + ' ' + bad.join('; ');
})()`;

// Son klasörler varsa önce liste açılır; "Başka klasör" seçiciye götürür.
const openNew = () => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(`document.getElementById('new').click(); new Promise((r) => setTimeout(() => { if (document.getElementById('recent').open) document.getElementById('other-folder').click(); r(); }, 500))`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// ESM ana dosyada üst düzey await, 'ready' olayını kilitler; bu yüzden işlev içinde.
async function run() {
await app.whenReady();
while (!BrowserWindow.getAllWindows()[0]?.isVisible()) await wait(100);
const w = BrowserWindow.getAllWindows()[0];
w.webContents.on('console-message', (e) => console.log('KONSOL', e.message));
const js = (code) => w.webContents.executeJavaScript(code);
const states = () => js(`panel.list().then(l=>l.map(s=>[s.group,s.statusText,s.folder.slice(0,20),s.title.slice(0,40),s.role].join('|')))`);
const shot = async (n) => { writeFileSync(path.join(out, `${n}.png`), (await w.webContents.capturePage()).toPNG()); console.log(n, await states()); };
const press = async (key, ...modifiers) => { for (const type of ['keyDown', 'char', 'keyUp']) if (type !== 'char' || key.length === 1) w.webContents.sendInputEvent({ type, keyCode: key, modifiers }); await wait(150); };
const type = async (t) => { w.webContents.insertText(t); await wait(400); };
const until = async (g, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if ((await states()).some((s) => s.startsWith(g))) return console.log('OK', g, Date.now() - t, 'ms'); await wait(200); } console.log('ZAMAN ASIMI', g); };
w.focus(); w.webContents.focus();
if (process.env.SMOKE === 'balon') return bubbles();
if (process.env.SMOKE === 'ofis') return office();
if (process.env.SMOKE === 'ikili') return pair();
if (process.env.SMOKE === 'guvenlik') return attack();
await openNew();
await wait(9000); await shot('1-acilis');
await press('Left'); await wait(2500); await shot('2-sol-ok');
await type('birinci satır ığüşöç'); await press('Return', 'shift'); await type('ikinci satır'); await wait(500); await shot('3-shift-enter');
await press('C', 'control'); await wait(700); await shot('4-ctrl-c');
await type('Başka hiçbir şey yapmadan AskUserQuestion aracıyla bana "Renk?" diye sor, seçenekler: mavi, yeşil.'); await press('Return');
await until('busy'); await until('waiting'); await shot('5-bekliyor');
await press('Escape'); await until('idle', 20000); await shot('6-bosta');
await js(`[...document.querySelectorAll('#head-actions button')].at(-1).click()`); await wait(2500); await shot('7-kapali');
await js(`[...document.querySelectorAll('#head-actions button')].at(-1).click()`); await wait(9000); await shot('8-devam');
w.close();
async function bubbles() {
  const seen = []; let screen = '';
  const send = w.webContents.send.bind(w.webContents);
  w.webContents.send = (channel, ...args) => {
    if (channel === 'bubble') { seen.push(args); console.log('BALON', JSON.stringify(args[1])); }
    if (channel === 'data') screen += args[1];
    send(channel, ...args);
  };
  const bubbleOf = () => js(`panel.list().then(l=>l.find(s=>s.group!=='external'&&s.group!=='closed')?.bubble)`);
  const expect = async (name, ok, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (ok(await bubbleOf())) return console.log('OK', name, Date.now() - t, 'ms'); await wait(200); } console.log('ZAMAN ASIMI', name); };
  await openNew();
  await wait(9000);
  await type('Başka hiçbir şey yapmadan AskUserQuestion aracıyla bana "Renk?" diye sor, seçenekler: mavi, yeşil.'); await press('Return');
  await expect('soru balonu', (b) => b?.kind === 'ask' && b.text.includes('Renk'));
  await shot('b1-soru');
  await press('Escape');
  await expect('soru silindi', (b) => b?.kind !== 'ask', 20000);
  const before = new Set(seen.map(([k]) => k));
  await type('/clear'); await press('Return'); await wait(3000);
  const count = seen.length;
  await type('Yalnızca "tamam" yaz.'); await press('Return');
  await expect('/clear sonrasi balon', (b) => b?.kind === 'done', 45000);
  console.log('aynı key', seen.slice(count).every(([k]) => before.has(k)), 'hook error', /hook error|ECONNREFUSED/i.test(screen.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ' ')));
  w.close();
}
async function office() {
  // Gerçek oturum listesi ve çıktı arayüze gitmez; yalnızca sahte veri gider.
  const send = w.webContents.send.bind(w.webContents);
  w.webContents.send = (channel, ...args) => { if (!['sessions', 'bubble', 'data'].includes(channel)) send(channel, ...args); };
  let errors = 0;
  w.webContents.on('console-message', () => { errors++; });
  const names = ['web-app', 'blog', 'shop', 'shop', 'automation', 'demo', 'video', 'service', 'server', 'admin', 'mobile', 'api', 'docs'];
  const acc = ['headphones', 'scarf', 'beret', 'helmet', 'glasses', 'bowtie', 'cap', 'flower'];
  const fake = (i, group = 'busy', bubble = { kind: 'work', text: 'Running tests' }) => ({
    key: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, title: names[i], folder: names[i], cwd: `C:/p/${names[i]}`, group,
    statusText: { busy: 'working', waiting: 'asked a question', idle: 'idle', external: 'outside', unknown: 'unknown' }[group],
    activity: { busy: 'busy', waiting: 'waiting', external: 'busy' }[group] ?? null, place: group === 'external' ? 'elsewhere' : 'own', since: Date.now() - (20 - i) * 60_000, pairId: i === 2 || i === 3 ? 'p' : null, role: i === 2 ? 'idea' : i === 3 ? 'build' : null, model: null,
    color: i === 3 ? 2 : i % 10, accessory: acc[i % 8], bubble: group === 'idle' ? null : bubble,
  });
  const ask = { kind: 'ask', text: 'Should the cart total include shipping, or show it separately? (+2 more)' };
  const mixed = (n) => Array.from({ length: n }, (_, i) => (i === 1 ? fake(i, 'idle') : i === 2 ? fake(i, 'waiting', ask) : i === 4 ? fake(i, 'waiting', { kind: 'ask', text: '<img src=x onerror=alert(1)>' }) : fake(i)));
  let list = [];
  const show = async (next, name, pause = 1500) => {
    list = next;
    send('sessions', list);
    const typing = setInterval(() => { for (const s of list) if (s.group === 'busy') send('data', s.key, '.'); }, 500);
    await wait(pause);
    if (name) {
      writeFileSync(path.join(out, `${name}.png`), (await w.webContents.capturePage()).toPNG());
      console.log('  üst üste yazı', await js(OVERLAP));
      console.log(name, await js(`JSON.stringify({kisi:document.querySelectorAll('#office .actor').length,balon:[...document.querySelectorAll('#office .bubble:not([hidden])')].length,oda:document.querySelector('#office .room')?.src.split('/').at(-1),kayma:[document.getElementById('office').scrollWidth>document.getElementById('office').clientWidth,document.getElementById('office').scrollHeight>document.getElementById('office').clientHeight]})`));
    }
    clearInterval(typing);
  };
  await wait(1500);
  if (process.env.OLCUM) return measureOffice(send, fake);
  await show([], 'o0');
  await show(mixed(1), 'o1');
  await show(mixed(4), 'o4');
  await show(mixed(5), 'o5');
  await show(mixed(10), 'o10');
  await show(mixed(13), 'o13');
  await show(Array.from({ length: 6 }, (_, i) => fake(i, i < 5 ? 'waiting' : 'external', ask)), 'o-bekleyen');
  await show(Array.from({ length: 5 }, (_, i) => (i < 4 ? { ...fake(i, 'external'), activity: null } : fake(i, 'idle'))), 'o-dis-bosta');
  console.log('çalışmayan dış oturum ofiste yok', await js(`document.querySelectorAll('#office .actor').length === 1`));
  await scene(show, mixed, send);
  await show(mixed(10), null);
  w.setSize(720, 420); await show(mixed(10), 'o-kucuk'); w.setSize(1280, 800);
  w.webContents.debugger.attach();
  await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await show(mixed(5), 'o-sakin');
  console.log('sakin geçiş', await js(`getComputedStyle(document.querySelector('#office .actor')).transitionDuration`));
  await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [] });
  w.webContents.debugger.detach();
  send('reset', list[0].key); send('data', list[0].key, 'sahte terminal\r\n'); await wait(300);
  await js(`document.querySelector('#office .char').click()`); await wait(400);
  console.log('karaktere tik -> ofis + terminal', await js(`document.getElementById('office').clientWidth > 0 && !!document.querySelector('.term:not([hidden])')`), 'boyut', await js(`document.getElementById('terms').clientWidth`));
  writeFileSync(path.join(out, 'o-bolunmus.png'), (await w.webContents.capturePage()).toPNG());
  await js(`document.getElementById('show-office').click()`); await wait(400);
  console.log('Ofis -> tam ofis', await js(`!document.querySelector('main').classList.contains('split') && document.getElementById('office').clientHeight > 400`));
  await js(`document.querySelector('#office .char').focus()`);
  for (const type of ['keyDown', 'char', 'keyUp']) w.webContents.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : 'Return' });
  await wait(400);
  console.log('klavye: odak + Enter -> terminal', await js(`document.querySelector('main').classList.contains('split')`));
  await js(`document.getElementById('show-office').click()`); await wait(400);
  await js(`document.getElementById('show-office').focus()`);
  let reached = false;
  for (let i = 0; i < 40 && !reached; i++) { await press('Tab'); reached = await js(`document.activeElement?.classList.contains('char') ?? false`); }
  console.log('klavye: Tab ile karaktere ulaşıldı', reached);
  console.log('ölçek', await js('devicePixelRatio'));
  console.log('img enjekte edilmedi', await js(`document.querySelectorAll('#office img:not(.room)').length === 0`), 'konsol mesajı', errors);
  w.close();
}
/** Seçili terminalin sahnesi: durum değişince terminal kutusu aynı boyda kalmalı, ofis gizliyken karakter oynamalı. */
async function scene(show, mixed, send) {
  const box = () => js(`[document.getElementById('terms').clientWidth, document.getElementById('terms').clientHeight].join('x')`);
  const list = mixed(3);
  const key = list[0].key;
  const as = (group, statusText, bubble) => list.map((s) => (s.key === key ? { ...s, group, statusText, bubble } : s));
  const line = 'Update(sepet.ts)\r\n\x1b[31m- eski\x1b[0m\r\n\x1b[32m+ yeni\x1b[0m\r\n\x1b[90msoluk\x1b[0m \x1b[33msarı\x1b[0m \x1b[36mcam göbeği\x1b[0m\r\n┌──────┐\r\n│ kutu │\r\n└──────┘\r\n';
  await show(list, null);
  send('data', key, line);
  await js(`document.querySelector('[data-key="${key}"]').click()`);
  const sizes = {};
  const long = 'Çok uzun bir soru: '.repeat(20);
  for (const [n, v] of Object.entries({ calisan: as('busy', 'çalışıyor', { kind: 'work', text: 'Sepet toplamını düzeltiyor' }), bekleyen: as('waiting', 'soru sordu', { kind: 'ask', text: long }), bosta: as('idle', 'boşta', null) })) {
    await show(v, `t-${n}`);
    sizes[n] = await box();
  }
  console.log('sahne sabit boy', new Set(Object.values(sizes)).size === 1, JSON.stringify(sizes));
  for (const theme of ['calm', 'classic', 'office']) {
    await js(`{ const s = document.getElementById('look-theme'); s.value = '${theme}'; s.dispatchEvent(new Event('change')); }`);
    await show(list, `t-tema-${theme}`);
  }
  const before = await box();
  await js(`document.getElementById('hide-office').click()`);
  await show(as('waiting', 'soru sordu', { kind: 'ask', text: 'Devam mı?' }), 't-gizli');
  const frames = new Set();
  for (let i = 0; i < 12; i++) { frames.add(await js(`document.getElementById('head-char').toDataURL()`)); await wait(100); }
  console.log('ofis gizli: terminal genişledi', before, await box(), 'karakter oynuyor', frames.size > 1);
  await js(`document.getElementById('hide-office').click()`);
  for (const [x, y] of [[720, 800], [720, 420], [1280, 540]]) { w.setSize(x, y); await show(as('waiting', 'soru sordu', { kind: 'ask', text: long }), `t-${x}x${y}`); console.log(await box()); }
  // Terminali hiç açılmamış oturumlar: uygulama yeniden açılınca kapalı kayıt ve dışarıdaki oturum.
  const other = (group, statusText) => list.map((s, i) => (i === 1 ? { ...s, key: s.key.replace(/.$/, '9'), group, activity: null, statusText, bubble: null } : s));
  for (const [x, y] of [[1280, 800], [720, 420]]) for (const [group, text] of [['closed', 'kapalı'], ['external', 'çalışıyor']]) {
    w.setSize(x, y);
    await show(other(group, text), null, 300);
    await js(`document.querySelector('[data-key$="9"]').click()`);
    await show(other(group, text), `t-${group}-${x}`);
  }
  await js(`document.getElementById('look').click()`); await show(other('external', 'çalışıyor'), 't-ayar-720');
  console.log('ayar penceresi sığıyor', await js(`document.getElementById('look-box').getBoundingClientRect().bottom <= innerHeight`));
  await js(`document.querySelector('#look-box .primary').click()`);
  await show(list, null, 300); await js(`document.querySelector('[data-key="${key}"]').click()`);
  w.setSize(1280, 800); await wait(400);
  await press('=', process.platform === 'darwin' ? 'meta' : 'control'); await press('=', process.platform === 'darwin' ? 'meta' : 'control');
  console.log('yazı 16', await js(`localStorage.getItem('look')`));
  await js(`document.getElementById('split').focus()`); await press('Right');
  console.log('sınır 40', await js(`document.getElementById('split').getAttribute('aria-valuenow')`));
  await js(`document.getElementById('look').click()`); await show(list, 't-ayar');
  await js(`document.getElementById('look-reset').click(); document.querySelector('#look-box .primary').click(); document.getElementById('show-office').click()`);
  await wait(300);
}

// SMOKE=ofis OLCUM=1: 10 sahte oturumla ofisin kendi yükü (Claude süreçleri yok).
async function measureOffice(send, fake) {
  const used = () => Object.fromEntries(app.getAppMetrics().map((m) => [`${m.type} ${m.pid}`, m.cpu.cumulativeCPUUsage]));
  const measure = async (label, list) => {
    send('sessions', list);
    const busy = list.filter((s) => s.group === 'busy');
    let n = 0;
    const typing = setInterval(() => {
      n++;
      for (const s of busy) {
        send('data', s.key, 'satir ciktisi\r\n');
        if (n % 2 === 0) send('bubble', s.key, { kind: 'work', text: `dosya${n}.ts okuyor` });
      }
    }, 250);
    await wait(5000);
    const a = used(), t = Date.now();
    await wait(40000);
    const b = used(), dt = (Date.now() - t) / 1000;
    clearInterval(typing);
    const each = Object.keys(b).map((k) => [k.split(' ')[0], ((b[k] - (a[k] ?? 0)) / dt) * 100]);
    console.log('OLCUM', label, `toplam %${each.reduce((x, e) => x + e[1], 0).toFixed(2)} (tek çekirdek)`, each.map(([n, v]) => `${n} ${v.toFixed(2)}`).join(', '));
  };
  const ten = (group) => Array.from({ length: 10 }, (_, i) => fake(i, group));
  await measure('10 çalışan', ten('busy'));
  await measure('10 boşta', ten('idle'));
  w.close();
}
async function attack() {
  const { clipboard } = await import('electron');
  const key = '00000000-0000-4000-8000-000000000000';
  const before = await clipboard.readText();
  await wait(4000);
  const send = (d) => w.webContents.send('data', key, d);
  w.webContents.send('reset', key); w.webContents.send('selectKey', key); await wait(500);
  send('\x1b]52;c;c2FsZGlyaQ==\x07\x1b]0;SAHTE\x07\x1b]8;;https://example.com\x07BAGLANTI-BAGLANTI\x1b]8;;\x07 <img src=x onerror=alert(1)>\r\n');
  await wait(800);
  const box = await js(`(()=>{const r=document.querySelector('.term:not([hidden]) .xterm-screen').getBoundingClientRect();return {x:Math.round(r.x+40),y:Math.round(r.y+8)}})()`);
  w.webContents.sendInputEvent({ type: 'mouseMove', ...box }); await wait(300);
  for (const type of ['mouseDown', 'mouseUp']) w.webContents.sendInputEvent({ type, ...box, button: 'left', clickCount: 1 });
  await wait(800);
  console.log('OSC 52 pano değişmedi:', (await clipboard.readText()) === before, '| pencere:', w.getTitle(), BrowserWindow.getAllWindows().length, w.webContents.getURL());
  console.log('arayüzde:', await js(`(async()=>{const o={};
    o.require=typeof require; o.process=typeof process; o.ipc=typeof ipcRenderer; o.kopru=Object.keys(panel).length;
    try{eval('1');o.eval='AÇIK'}catch{o.eval='kapalı'}
    const s=document.createElement('script');s.textContent='window.sizdi=1';document.body.append(s);o.satirici=window.sizdi?'AÇIK':'kapalı';
    o.fetch=await fetch('https://example.com').then(()=>'AÇIK',()=>'kapalı');
    o.pano=await navigator.clipboard.readText().then(()=>'AÇIK',()=>'kapalı');
    o.pencere=window.open('https://example.com')?'AÇIK':'kapalı';
    o.kotuDevam=(await panel.resume('../../x',{cols:80,rows:24})).ok; o.kotuModel=(await panel.createPair({cols:80,rows:24},'--dangerously-skip-permissions','opus')).ok;
    o.dosya=(await new Promise(r=>{const i=document.createElement('iframe');i.onload=()=>r('yüklendi (boş)');i.src='app://panel/../../package.json';document.body.append(i);setTimeout(()=>r('kapalı'),1000)}));
    location.href='https://example.com'; await new Promise(r=>setTimeout(r,500)); o.adres=location.href; return o})()`));
  const t = Date.now(); const line = 'x'.repeat(110) + '\r\n';
  for (let i = 0; i < 50; i++) send(line.repeat(3000));
  let worst = 0; for (let i = 0; i < 30; i++) { const a = Date.now(); await js('1'); worst = Math.max(worst, Date.now() - a); await wait(50); }
  console.log('yoğun çıktı 16 MB: en uzun arayüz gecikmesi', worst, 'ms, toplam', Date.now() - t, 'ms');
  w.close();
}
async function pair() {
  const role = (name) => js(`[...document.querySelectorAll('.item')].find(b=>b.textContent.includes('${name} ('))?.click()`);
  await js(`document.getElementById('new-pair').click();idea.value='haiku';build.value='haiku'`);
  await wait(300); await shot('p0-secim');
  await js(`document.querySelector('#pair .primary').click()`);
  await wait(11000); await shot('p1-acilis');
  await role('Uygulama'); await wait(500);
  await type('Deneme: başka araç kullanmadan SendMessage ile diğer oturuma tek satır "merhaba fikir" gönder.'); await press('Return');
  await wait(25000); await shot('p2-uygulama');
  await role('Fikir'); await wait(500); await shot('p3-fikir');
  await type('Deneme: başka araç kullanmadan SendMessage ile Uygulama oturumuna tek satır "selam" gönder.'); await press('Return');
  await until('waiting', 40000); await shot('p4-onay');
  await press('Escape'); await wait(3000); await shot('p5-reddedildi');
  await js(`[...document.querySelectorAll('#head-actions button')][0].click()`); await wait(4000); await shot('p6-durdu');
  w.close();
}
}
run().catch((e) => { console.log('HATA', e); app.exit(1); });
