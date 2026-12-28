import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, protocol, session, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { setLocale, t } from '../renderer/i18n.ts';
import type { Result, Size } from '../shared/types.ts';
import { cleanEnv, findClaude, loginPath, userShell } from './claude-path.ts';
import { Door } from './door.ts';
import { Poller } from './poller.ts';
import { Sessions } from './sessions.ts';
import { parseAgents, type AgentRow } from './status.ts';
import { loadRecords, saveRecords } from './store.ts';
import { isColor, isCount, isInput, isModel, isOutsideKey, isSize, isUuid } from './validate.ts';

const ORIGIN = 'app://panel';
const FILES: Record<string, string> = {
  '/index.html': 'text/html', '/app.js': 'text/javascript', '/xterm.js': 'text/javascript',
  '/addon-fit.js': 'text/javascript', '/i18n.js': 'text/javascript', '/xterm.css': 'text/css', '/style.css': 'text/css',
  '/layout.js': 'text/javascript', '/rooms.js': 'text/javascript', '/sprite.js': 'text/javascript', '/office.js': 'text/javascript', '/settings.js': 'text/javascript',
};
for (const room of ['small', 'medium', 'large']) {
  for (const layer of ['back', 'front']) for (const x of [1, 2]) FILES[`/office/${room}-${layer}@${x}x.webp`] = 'image/webp';
}
// xterm.js çalışırken <style> eklediği için yalnızca stilde satır içi izin var; betikte yok.
const CSP = "default-src 'none'; script-src 'self'; img-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
app.enableSandbox();
app.setAppUserModelId('io.github.hhyalcin.paneldesk');

let win: BrowserWindow | null = null;
let quitting = false;

function serveFiles(): void {
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    const type = url.host === 'panel' && request.method === 'GET' ? FILES[url.pathname] : undefined;
    if (!type) return new Response(t('Not found', 'Bulunamadı'), { status: 404 });
    const body = await readFile(path.join(import.meta.dirname, '..', 'renderer', url.pathname));
    return new Response(new Uint8Array(body), {
      headers: { 'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`, 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff' },
    });
  });
}

function hardenSession(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', (e) => e.preventDefault());
  // Uygulamanın penceresi internete çıkmaz; yalnızca paketteki dosyalar yüklenir.
  session.defaultSession.webRequest.onBeforeRequest((details, done) => {
    done({ cancel: !/^(app|devtools):/.test(details.url) });
  });
}

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    width: 1280, height: 800, minWidth: 720, minHeight: 420, show: false, backgroundColor: '#15171c', title: 'Paneldesk',
    webPreferences: {
      preload: path.join(import.meta.dirname, '..', 'preload', 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
      webviewTag: false, spellcheck: false, devTools: !app.isPackaged,
    },
  });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.on('will-attach-webview', (e) => e.preventDefault());
  w.once('ready-to-show', () => w.show());
  return w;
}

function isElevated(): Promise<boolean> {
  const root = process.env['SystemRoot'];
  if (process.platform !== 'win32' || !root) return Promise.resolve(process.getuid?.() === 0);
  return new Promise((resolve) => {
    execFile(path.join(root, 'System32', 'net.exe'), ['session'], { windowsHide: true, timeout: 5000 }, (err) => resolve(!err));
  });
}

async function start(): Promise<void> {
  setLocale(app.getLocale());
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  const pathValue = await loginPath();
  const claude = findClaude(pathValue);
  if (!claude) {
    dialog.showErrorBox(t('Claude Code not found', 'Claude Code bulunamadı'), process.platform === 'win32'
      ? t('claude.exe not found. Install Claude Code with the official installer (winget or install script) and reopen the app. The npm claude.cmd is not supported.', 'claude.exe bulunamadı. Claude Code\'u resmî kurulumla (winget veya kurulum betiği) yükleyip uygulamayı yeniden aç. npm ile kurulan claude.cmd desteklenmez.')
      : t('Install Claude Code and reopen the app.', 'Claude Code\'u yükleyip uygulamayı yeniden aç.'));
    app.quit();
    return;
  }
  const env = cleanEnv(process.env, pathValue);
  const file = path.join(app.getPath('userData'), 'sessions.json');
  const { records, corrupt } = loadRecords(file);

  serveFiles();
  hardenSession();
  const w = (win = createWindow());
  const send = (channel: string, ...args: unknown[]): void => { if (!w.isDestroyed()) w.webContents.send(channel, ...args); };
  let selected: string | null = null;
  const shown = (): boolean => w.isVisible() && !w.isMinimized();

  const readAgents = (): Promise<AgentRow[] | null> => new Promise((resolve) => {
    // Proje klasöründe değil, ev klasöründe çalışır.
    execFile(claude, ['agents', '--json'], { cwd: homedir(), env, timeout: 5000, maxBuffer: 4 << 20, windowsHide: true }, (err, stdout) => {
      if (err) { resolve(null); return; }
      try { resolve(parseAgents(stdout)); } catch { resolve(null); }
    });
  });

  const poller = new Poller({
    poll: async () => { const rows = await readAgents(); if (!quitting) sessions.apply(rows); },
    idleInterval: () => (sessions.liveCount + sessions.outsideCount > 0 ? 30_000 : 60_000),
  });

  // Kapı açılamazsa url null kalır; oturumlar hook'suz başlar. Oturumlar ölene kadar açık tutulur.
  const door = new Door((key, event) => sessions.hook(key, event));
  if (!(await door.start())) console.error('Could not open the event port');
  app.on('will-quit', () => door.stop());

  const sessions = new Sessions({
    claude, shell: userShell(), env, records,
    save: (r) => saveRecords(file, r),
    changed: () => {
      const views = sessions.views();
      send('sessions', views);
      const waiting = views.filter((v) => v.activity === 'waiting').length;
      app.dock?.setBadge(waiting ? String(waiting) : '');
    },
    data: (key, chunk) => send('data', key, chunk),
    reset: (key) => send('reset', key),
    output: (key) => poller.onOutput(key),
    exited: (key) => { poller.forget(key); poller.request(); },
    door,
    bubble: (key, bubble) => send('bubble', key, bubble),
    poll: () => poller.request(),
    notify: (key, folder, text) => {
      if ((w.isFocused() && selected === key) || !Notification.isSupported()) return;
      const n = new Notification({ title: folder, body: `Claude: ${text}` });
      n.on('click', () => { if (w.isMinimized()) w.restore(); w.show(); w.focus(); send('selectKey', key); });
      n.show();
    },
  });

  const syncVisible = (): void => { sessions.setVisible(shown() ? selected : null); poller.refresh(); };
  w.on('show', syncVisible);
  w.on('hide', syncVisible);
  w.on('minimize', syncVisible);
  w.on('restore', syncVisible);

  const trusted = (e: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    e.sender === w.webContents && e.senderFrame === w.webContents.mainFrame && e.senderFrame?.url === `${ORIGIN}/index.html`;
  const handle = (channel: string, fn: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, (e, ...args: unknown[]) => {
      if (!trusted(e)) throw new Error(t('Rejected', 'Reddedildi'));
      return fn(...args);
    });
  };
  const listen = (channel: string, fn: (...args: unknown[]) => void): void => {
    ipcMain.on(channel, (e, ...args: unknown[]) => { if (trusted(e)) fn(...args); });
  };
  const invalid: Result = { ok: false, error: t('Invalid request.', 'Geçersiz istek.') };
  const confirm = async (message: string, detail: string, button: string): Promise<boolean> => {
    const { response } = await dialog.showMessageBox(w, { type: 'warning', message, detail, buttons: [t('Cancel', 'Vazgeç'), button], defaultId: 0, cancelId: 0, noLink: true });
    return response === 1;
  };
  const pickFolder = async (): Promise<string | null> => {
    const { canceled, filePaths } = await dialog.showOpenDialog(w, { title: t('Choose the project folder', 'Proje klasörünü seç'), properties: ['openDirectory'] });
    return canceled ? null : (filePaths[0] ?? null);
  };
  const RESUMABLE = t('The conversation is kept; you can return with "Resume".', 'Konuşma kaydı silinmez, sonra "Devam et" ile dönebilirsin.');

  handle('list', () => sessions.views());
  handle('recent', () => sessions.recent());
  const opener = (open: (cwd: string, size: Size) => Result) => async (size: unknown, folder: unknown): Promise<Result> => {
    if (!isSize(size)) return invalid;
    // Arayüz serbest yol veremez; yalnızca ana sürecin kendi listesindeki klasör kabul edilir.
    if (folder !== undefined) return typeof folder === 'string' && sessions.recent().includes(folder) ? open(folder, size) : invalid;
    const cwd = await pickFolder();
    return cwd ? open(cwd, size) : { ok: true };
  };
  handle('create', opener((cwd, size) => sessions.create(cwd, size)));
  handle('openShell', opener((cwd, size) => sessions.openShell(cwd, size)));
  handle('createPair', async (size, idea, build) => {
    if (!isSize(size) || !isModel(idea) || !isModel(build)) return invalid;
    const cwd = await pickFolder();
    if (!cwd) return { ok: true };
    const pairId = randomUUID();
    const first = sessions.create(cwd, size, { pairId, role: 'idea', model: idea });
    if (!first.ok) return first;
    const second = sessions.create(cwd, size, { pairId, role: 'build', model: build });
    return second.ok ? first : second;
  });
  const reopen = (fn: (key: string, size: Size) => Result) => (key: unknown, size: unknown): Result => (isUuid(key) && isSize(size) ? fn(key, size) : invalid);
  handle('resume', reopen((key, size) => sessions.resume(key, size)));
  handle('restart', reopen((key, size) => sessions.restart(key, size)));
  handle('attach', (key, size) => (isOutsideKey(key) && isSize(size) ? sessions.attach(key, size) : invalid));
  handle('adopt', (key) => (isOutsideKey(key) ? sessions.adopt(key) : invalid));
  handle('close', async (key) => {
    if (!isUuid(key)) return invalid;
    const ask = (): Promise<boolean> => (sessions.isShell(key)
      ? confirm(t('A command may be running in the terminal.', 'Terminalde bir komut çalışıyor olabilir.'), t('Closing stops the command. A plain terminal cannot be reopened.', 'Kapatırsan komut durur. Düz terminal sonradan geri açılmaz.'), t('Close terminal', 'Terminali kapat'))
      : confirm(t('Claude is still working or waiting for you.', 'Claude hâlâ çalışıyor veya seni bekliyor.'), t(`Closing interrupts its work. ${RESUMABLE}`, `Kapatırsan işi yarıda kalır. ${RESUMABLE}`), t('Close session', 'Oturumu kapat')));
    if (sessions.isActive(key) && !(await ask())) return { ok: true };
    sessions.close(key);
    return { ok: true };
  });
  handle('closePair', async (pairId) => {
    if (!isUuid(pairId)) return invalid;
    const keys = sessions.pairKeys(pairId);
    if (keys.some((k) => sessions.isActive(k)) && !(await confirm(t('Stop the pair?', 'İkili durdurulsun mu?'), t(`Both sessions will close. ${RESUMABLE}`, `İki oturum da kapanır. ${RESUMABLE}`), t('Stop pair', 'İkiliyi durdur')))) return { ok: true };
    for (const k of keys) sessions.close(k);
    return { ok: true };
  });
  handle('remove', (key) => { if (!isUuid(key)) return invalid; sessions.remove(key); return { ok: true }; });
  handle('setColor', (key, color) => (isUuid(key) && isColor(color) ? sessions.setColor(key, color) : invalid));
  listen('select', (key) => { selected = isUuid(key) ? key : null; syncVisible(); });
  listen('write', (key, data) => { if (isUuid(key) && isInput(data)) { poller.onInput(key, data); sessions.write(key, data); } });
  listen('resize', (key, size) => { if (isUuid(key) && isSize(size)) sessions.resize(key, size); });
  listen('ack', (key, count) => { if (isUuid(key) && isCount(count)) sessions.ack(key, count); });

  w.on('close', (e) => {
    if (quitting) return;
    const n = sessions.activeCount;
    if (n > 0) {
      const choice = dialog.showMessageBoxSync(w, {
        type: 'warning', message: t(`Sessions or terminals still working or waiting: ${n}`, `${n} oturum veya terminal hâlâ çalışıyor ya da seni bekliyor.`), detail: t(`Quitting stops them. Claude sessions: ${RESUMABLE} Plain terminals cannot be reopened.`, `Uygulama kapanırsa durur. Claude oturumları: ${RESUMABLE} Düz terminaller geri açılmaz.`),
        buttons: [t('Cancel', 'Vazgeç'), t('Close anyway', 'Yine de kapat')], defaultId: 0, cancelId: 0, noLink: true,
      });
      if (choice !== 1) { e.preventDefault(); return; }
    }
    quitting = true;
    poller.stop();
    sessions.killAll();
  });

  await w.loadURL(`${ORIGIN}/index.html`);
  poller.request();
  if (corrupt) void dialog.showMessageBox(w, { type: 'warning', message: t('Could not read the session list.', 'Oturum listesi okunamadı.'), detail: t(`The damaged file was backed up: ${file}.bozuk\nYour Claude conversations are unaffected.`, `Bozuk dosya yedeklendi: ${file}.bozuk\nClaude konuşmaların etkilenmedi.`) });
  if (await isElevated()) void dialog.showMessageBox(w, { type: 'warning', message: t('The app is running with administrator rights.', 'Uygulama yönetici yetkisiyle açıldı.'), detail: t('Every command Claude runs also gets administrator rights. Close it and open it as a normal user.', 'Claude\'un çalıştırdığı her komut da yönetici yetkisi alır. Kapatıp normal kullanıcıyla açman önerilir.') });
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(start);
} else {
  app.quit();
}
