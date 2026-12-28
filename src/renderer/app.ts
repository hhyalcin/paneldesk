import type { Terminal as XTerm } from '@xterm/xterm';
import type { FitAddon as Fit } from '@xterm/addon-fit';
import { t } from './i18n.js';
import { Office } from './office.js';
import { clamp, CURSORS, DEFAULTS, FONTS, LINES, OFFICE, parseLook, SIZE, THEMES, type Look } from './settings.js';
import { COLOR_NAMES, PALETTE } from './sprite.js';
import type { Group, Model, PanelApi, Result, SessionView, Size } from '../shared/types.ts';

declare const panel: PanelApi;
declare const Terminal: typeof XTerm;
declare const FitAddon: { FitAddon: typeof Fit };

interface View { term: XTerm; fit: Fit; el: HTMLElement }

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const GROUPS: [Group, string, string][] = [
  ['waiting', t('Waiting for you', 'Seni bekliyor'), '●'], ['busy', t('Working', 'Çalışıyor'), '◐'], ['idle', t('Idle', 'Boşta'), '○'],
  ['unknown', t('Unknown', 'Bilinmiyor'), '?'], ['shell', 'Terminal', '›'], ['external', t('Outside', 'Dışarıda'), '◌'], ['closed', t('Closed', 'Kapalı'), '–'],
];
const MODELS: [Model, string][] = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku'], ['fable', 'Fable']];
const mac = navigator.platform.startsWith('Mac');

const views = new Map<string, View>();
let sessions: SessionView[] = [];
let selected: string | null = null;
const office = new Office($('office'), (key) => choose(key));
let look = parseLook(localStorage.getItem('look'));

// index.html İngilizcedir; Türkçe karşılıkları data-tr özniteliklerinde durur.
document.documentElement.lang = t('en', 'tr');
for (const el of document.querySelectorAll<HTMLElement>('[data-tr]')) el.textContent = t(el.textContent!, el.dataset['tr']!);
for (const name of ['title', 'aria-label']) {
  for (const el of document.querySelectorAll(`[data-tr-${name}]`)) el.setAttribute(name, t(el.getAttribute(name)!, el.getAttribute(`data-tr-${name}`)!));
}

const termLook = () => ({
  theme: THEMES[look.theme].colors, fontSize: look.size, lineHeight: look.line, cursorStyle: look.cursor,
  fontFamily: `${look.font ? `"${look.font}", ` : ''}"Cascadia Mono", Menlo, Consolas, monospace`,
});

function applyLook(change: Partial<Look>): void {
  look = { ...look, ...change };
  localStorage.setItem('look', JSON.stringify(look));
  for (const v of views.values()) Object.assign(v.term.options, termLook());
  showLook();
  // Yazı değişince kutunun boyutu değişmez; terminal burada yeniden ölçülür.
  fitSelected();
}

function showLook(): void {
  const main = document.querySelector('main')!;
  main.classList.toggle('wide', look.hidden);
  main.style.setProperty('--office', `${look.office}%`);
  main.style.setProperty('--term-bg', THEMES[look.theme].colors.background!);
  $('split').setAttribute('aria-valuenow', String(look.office));
  document.body.classList.toggle('rail', look.rail);
  const rail = $('rail');
  rail.textContent = look.rail ? '»' : '«';
  rail.setAttribute('aria-expanded', String(!look.rail));
  rail.setAttribute('aria-label', look.rail ? t('Expand sidebar', 'Sol paneli aç') : t('Collapse sidebar', 'Sol paneli daralt'));
  rail.title = `${rail.getAttribute('aria-label')} (${mac ? 'Cmd B' : 'Ctrl Shift B'})`;
  const hide = $('hide-office');
  hide.title = look.hidden ? t('Show office', 'Ofisi göster') : t('Hide office', 'Ofisi gizle');
  hide.setAttribute('aria-label', hide.title);
  $<HTMLSelectElement>('look-theme').value = look.theme;
  $<HTMLSelectElement>('look-font').value = look.font;
  $<HTMLSelectElement>('look-line').value = String(look.line);
  $<HTMLSelectElement>('look-cursor').value = look.cursor;
  $('look-size').textContent = String(look.size);
}

function openTerm(key: string): View {
  const old = views.get(key);
  if (old) return old;
  const el = document.createElement('div');
  el.className = 'term';
  el.hidden = key !== selected;
  $('terms').append(el);
  const term = new Terminal({
    scrollback: 5000, cursorBlink: false, ...termLook(),
    // Terminal çıktısından gelen bağlantılar (OSC 8) açılmaz.
    linkHandler: { activate: () => {} },
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(el);
  term.onData((d) => panel.write(key, d));
  term.onBinary((d) => panel.write(key, d));
  term.attachCustomKeyEventHandler((e) => {
    if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey) {
      if (e.type === 'keydown') panel.write(key, '\x1b\r');
      e.preventDefault();
      return false;
    }
    if (mac || !e.ctrlKey || e.altKey) return true;
    // false: tarayıcının kendi kopyala/yapıştır olayı çalışır, pano izni gerekmez.
    if (e.code === 'KeyV') return false;
    if (e.code === 'KeyC' && term.hasSelection()) {
      if (e.type === 'keydown') setTimeout(() => term.clearSelection());
      return false;
    }
    return true;
  });
  el.addEventListener('paste', (e) => {
    const data = e.clipboardData;
    if (!data || data.types.includes('text/plain') || ![...data.items].some((i) => i.type.startsWith('image/'))) return;
    if (sessions.find((s) => s.key === key)?.group === 'shell') return;
    // Panoda yalnızca görsel varsa Claude'un kendi görsel yapıştırma tuşu gönderilir.
    e.preventDefault();
    e.stopPropagation();
    panel.write(key, mac ? '\x16' : '\x1bv');
  }, true);
  const v = { term, fit, el };
  views.set(key, v);
  return v;
}

function fitSelected(): Size {
  const v = selected ? views.get(selected) : undefined;
  if (v && selected) {
    v.fit.fit();
    panel.resize(selected, { cols: v.term.cols, rows: v.term.rows });
    return { cols: v.term.cols, rows: v.term.rows };
  }
  // Terminal henüz yok: bölünmüş görünümdeki sağ yarı tahmin edilir, seçilince gerçek boyuta oturur.
  const box = document.querySelector('main')!;
  const width = box.clientWidth * (look.hidden ? 1 : 1 - look.office / 100) - 30;
  return { cols: Math.max(40, Math.floor(width / (look.size * 0.61))), rows: Math.max(10, Math.floor((box.clientHeight - 150) / (look.size * 1.2 * look.line))) };
}

function select(key: string | null): void {
  selected = key;
  for (const [k, v] of views) v.el.hidden = k !== key;
  panel.select(key);
  render();
  if (key && views.has(key)) { fitSelected(); views.get(key)?.term.focus(); }
}

/** Arka plan oturumuna tıklayınca terminali bağlanır; diğerleri yalnızca seçilir. */
function choose(key: string): void {
  if (sessions.find((s) => s.key === key)?.place === 'background') void perform(() => panel.attach(key, fitSelected()));
  else select(key);
}

const waiting = (): SessionView[] => sessions.filter((s) => s.activity === 'waiting').sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity));

/** En uzun bekleyen; zaten o açıksa ondan sonraki. */
function next(): void {
  const list = waiting();
  const to = list[(list.findIndex((s) => s.key === selected) + 1) % list.length];
  if (to) choose(to.key);
}

function elapsed(since: number | null): string {
  if (since === null) return '';
  const min = Math.floor((Date.now() - since) / 60_000);
  return min < 1 ? t('now', 'şimdi') : min < 60 ? `${min} ${t('min', 'dk')}` : min < 1440 ? `${Math.floor(min / 60)} ${t('h', 'sa')}` : `${Math.floor(min / 1440)} ${t('d', 'gün')}`;
}

function span(cls: string, text: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

const roleName = (s: SessionView): string => (s.role ? `${s.role === 'idea' ? t('Idea', 'Fikir') : t('Build', 'Uygulama')} (${MODELS.find(([m]) => m === s.model)?.[1] ?? t('default', 'varsayılan')})` : s.title);

function render(): void {
  const list = $('list');
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset['key'] : undefined;
  const out: HTMLElement[] = [];
  for (const [group, label, icon] of GROUPS) {
    const rows = sessions.filter((s) => s.group === group);
    if (!rows.length) continue;
    const h = document.createElement('h2');
    h.className = group;
    h.textContent = `${label} (${rows.length})`;
    out.push(h);
    for (const s of rows) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `item ${group}`;
      b.dataset['key'] = s.key;
      b.dataset['initial'] = [...s.folder].slice(0, 3).join('');
      b.title = `${s.folder} · ${s.statusText}\n${s.cwd}`;
      if (s.key === selected) b.setAttribute('aria-current', 'true');
      const mark = span('icon', icon);
      mark.setAttribute('aria-hidden', 'true');
      const sub = span('sub', '');
      sub.append(span('state', s.statusText), ` · ${roleName(s)}`);
      b.append(mark, span('name', s.folder), span('time', elapsed(s.since)), sub);
      b.addEventListener('click', () => choose(s.key));
      out.push(b);
    }
  }
  list.replaceChildren(...out);
  if (focused) list.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus();
  const count = waiting().length;
  $('next').hidden = !count;
  $('next').textContent = `${t('Next waiting', 'Sıradaki bekleyen')} (${count})`;
  $('next').dataset['short'] = String(count);
  renderHead();
}

function action(label: string, run: () => Promise<Result>, primary = false): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  if (primary) b.className = 'primary';
  b.addEventListener('click', () => void perform(run));
  return b;
}

function renderHead(): void {
  const s = sessions.find((x) => x.key === selected);
  $('head').hidden = !s;
  office.watch($<HTMLCanvasElement>('head-char'), selected);
  const hasTerm = selected !== null && views.has(selected);
  const empty = $('empty');
  const inOffice = selected === null;
  document.querySelector('main')!.classList.toggle('split', !inOffice);
  if (inOffice) $('show-office').setAttribute('aria-current', 'true'); else $('show-office').removeAttribute('aria-current');
  empty.hidden = hasTerm || (inOffice && sessions.length > 0);
  empty.classList.toggle('top', inOffice);
  if (!s) { empty.textContent = t('Pick a session, or choose a project folder to start one.', 'Bir oturum seç veya proje klasörü seçerek yeni oturum aç.'); return; }
  $('head-title').textContent = `${s.folder} · ${roleName(s)}`;
  $('head-path').textContent = s.cwd;
  $('head-path').title = s.cwd;
  renderSay(s);
  const work = $('work');
  work.style.setProperty('--project', PALETTE[s.color] ?? PALETTE[0]!);
  work.classList.toggle('waiting', s.group === 'waiting');
  work.classList.toggle('away', !s.activity && (s.group === 'closed' || s.group === 'external'));
  work.classList.toggle('plain', s.group === 'shell');
  work.classList.toggle('bare', !hasTerm);
  for (const b of $('look-color').querySelectorAll('button')) {
    b.disabled = s.group === 'external';
    b.setAttribute('aria-pressed', String(b.value === String(s.color)));
  }
  const actions: HTMLElement[] = [];
  if (s.group === 'closed') {
    actions.push(
      action(t('Remove from list', 'Listeden kaldır'), () => panel.remove(s.key)),
      action(t('Start over', 'Baştan başlat'), () => panel.restart(s.key, fitSelected()), s.statusText === t('could not resume', 'devam edilemedi')),
      action(t('Resume', 'Devam et'), () => panel.resume(s.key, fitSelected()), s.statusText !== t('could not resume', 'devam edilemedi')),
    );
    empty.textContent = t('This session is closed. Resume to continue the conversation.', 'Bu oturum kapalı. Devam edince konuşma kaldığı yerden açılır.');
  } else if (s.group === 'external') {
    if (s.place === 'adopted') {
      actions.push(action(t('Remove from list', 'Listeden kaldır'), () => panel.remove(s.key)));
      empty.textContent = t('This session is open in another terminal. Close it there; a "Resume" button will appear here.', 'Bu oturum başka bir terminalde açık. Orada kapat; kapanınca burada "Devam et" düğmesi çıkar.');
    } else if (s.place === 'background') {
      actions.push(action(t('Attach', 'Bağlan'), () => panel.attach(s.key, fitSelected()), true));
      empty.textContent = t('This session runs in the background. Attach to open its terminal here.', 'Bu oturum arka planda çalışıyor. Bağlanınca terminali burada açılır.');
    } else {
      actions.push(action(t('Move here', 'Buraya al'), () => panel.adopt(s.key), true));
      empty.textContent = t('This session is open in another terminal. Move it here, close it there, then resume it here.', 'Bu oturum başka bir terminalde açık. Buraya alırsan, orada kapattıktan sonra kaldığı yerden burada devam edebilirsin.');
    }
  } else if (s.place === 'attached') {
    actions.push(action(t('Detach', 'Ayrıl'), () => panel.close(s.key)));
  } else {
    if (s.pairId) { const id = s.pairId; actions.push(action(t('Stop pair', 'İkiliyi durdur'), () => panel.closePair(id))); }
    actions.push(action(t('Close', 'Kapat'), () => panel.close(s.key)));
  }
  $('head-actions').replaceChildren(...actions);
}

/** Metin güvenilmez: yalnızca textContent. */
function renderSay(s: SessionView): void {
  const say = $('head-say');
  say.textContent = s.bubble?.text ?? s.statusText;
  say.title = say.textContent;
}

async function perform(run: () => Promise<Result>): Promise<void> {
  const box = $('error');
  box.hidden = true;
  const r = await run().catch((): Result => ({ ok: false, error: t('The action failed.', 'İşlem tamamlanamadı.') }));
  if (!r.ok) { box.textContent = r.error; box.hidden = false; } else if (r.key) select(r.key);
}

panel.onSessions((list) => {
  sessions = list;
  office.setSessions(list);
  const keys = new Set(list.map((s) => s.key));
  for (const [k, v] of views) if (!keys.has(k)) { v.term.dispose(); v.el.remove(); views.delete(k); }
  if (selected && !keys.has(selected)) select(null); else render();
});
panel.onReset((key) => { openTerm(key).term.reset(); });
panel.onData((key, data) => {
  office.output(key);
  openTerm(key).term.write(data, () => panel.ack(key, data.length));
});
panel.onBubble((key, bubble) => {
  sessions = sessions.map((s) => (s.key === key ? { ...s, bubble } : s));
  office.setBubble(key, bubble);
  const s = key === selected && sessions.find((x) => x.key === key);
  if (s) renderSay(s);
});
panel.onSelect(choose);

const recent = $<HTMLDialogElement>('recent');
let opener: PanelApi['create'] = panel.create;
async function pick(title: string, open: PanelApi['create']): Promise<void> {
  opener = open;
  $('recent-title').textContent = title;
  const folders = await panel.recent();
  if (!folders.length) return perform(() => open(fitSelected()));
  $('recent-list').replaceChildren(...folders.map((cwd) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = cwd;
    b.append(span('name', cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? cwd), span('path', cwd));
    b.addEventListener('click', () => { recent.close('cancel'); void perform(() => open(fitSelected(), cwd)); });
    return b;
  }));
  recent.returnValue = '';
  recent.showModal();
}
$('new').addEventListener('click', () => void pick(t('New session', 'Yeni oturum'), panel.create));
$('new-shell').addEventListener('click', () => void pick(t('Plain terminal', 'Düz terminal'), panel.openShell));
recent.addEventListener('close', () => { if (recent.returnValue === 'other') void perform(() => opener(fitSelected())); });
$('next').title = mac ? 'Cmd J' : 'Ctrl Shift J';
$('next').addEventListener('click', next);
const pair = $<HTMLDialogElement>('pair');
for (const [id, def] of [['idea', 'opus'], ['build', 'sonnet']] as const) {
  $<HTMLSelectElement>(id).append(...MODELS.map(([value, label]) => new Option(label, value, value === def, value === def)));
}
$('new-pair').addEventListener('click', () => { pair.returnValue = ''; pair.showModal(); });
pair.addEventListener('close', () => {
  if (pair.returnValue !== 'ok') return;
  const value = (id: string): Model => $<HTMLSelectElement>(id).value as Model;
  void perform(() => panel.createPair(fitSelected(), value('idea'), value('build')));
});

$('list').addEventListener('keydown', (e) => {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  e.preventDefault();
  const items = [...$('list').querySelectorAll<HTMLElement>('.item')];
  items[items.indexOf(document.activeElement as HTMLElement) + step]?.focus();
});

let resizeTimer = 0;
new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = window.setTimeout(fitSelected, 100); }).observe($('terms'));
setInterval(() => { if (!document.hidden) render(); }, 30_000);

const options = (id: string, list: readonly (readonly [string | number, string])[], pick: (value: string) => Partial<Look>): void => {
  const box = $<HTMLSelectElement>(id);
  box.append(...list.map(([value, text]) => new Option(text, String(value))));
  box.addEventListener('change', () => applyLook(pick(box.value)));
};
// Kurulu yazı türü, yedeği ne olursa olsun aynı genişlikte çizilir.
const pen = document.createElement('canvas').getContext('2d')!;
const width = (font: string): number => { pen.font = `72px ${font}`; return pen.measureText('mmiiWW').width; };
const installed = FONTS.filter((f) => !f || width(`"${f}", monospace`) === width(`"${f}", serif`));
// Seçim kutusu değerleri de kayıtla aynı denetimden geçer.
const picked = (field: keyof Look) => (value: string): Partial<Look> => ({ [field]: parseLook(JSON.stringify({ [field]: field === 'line' ? Number(value) : value }))[field] });
options('look-theme', Object.entries(THEMES).map(([k, theme]) => [k, theme.label] as const), picked('theme'));
options('look-font', installed.map((f) => [f, f || t('Default', 'Varsayılan')] as const), picked('font'));
options('look-line', LINES, picked('line'));
options('look-cursor', CURSORS, picked('cursor'));
const resizeText = (step: number): void => applyLook({ size: clamp(look.size + step, SIZE) });
$('look-minus').addEventListener('click', () => resizeText(-1));
$('look-plus').addEventListener('click', () => resizeText(1));
$('look-reset').addEventListener('click', () => applyLook({ ...DEFAULTS, office: look.office, hidden: look.hidden, rail: look.rail }));
$('look-color').append(...PALETTE.map((color, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.value = String(i);
  b.title = COLOR_NAMES[i]!;
  b.setAttribute('aria-label', b.title);
  b.style.background = color;
  b.addEventListener('click', () => { const key = selected; if (key) void perform(() => panel.setColor(key, i)); });
  return b;
}));
$('look').addEventListener('click', () => $<HTMLDialogElement>('look-box').showModal());
$('rail').addEventListener('click', () => applyLook({ rail: !look.rail }));
$('hide-office').addEventListener('click', () => applyLook({ hidden: !look.hidden }));

// Terminal tuşu almadan önce yakalanır. Türkçe klavyede "+" yerine aynı bölgedeki "*" ve "=" de geçer.
window.addEventListener('keydown', (e) => {
  // Ctrl+J ve Ctrl+B Claude'da kullanılır; Windows'ta bu yüzden Shift de gerekir.
  const run = e.code === 'KeyJ' ? next : e.code === 'KeyB' ? () => applyLook({ rail: !look.rail }) : null;
  if (run && !e.altKey && !document.querySelector('dialog[open]') && (mac ? e.metaKey && !e.ctrlKey && !e.shiftKey : e.ctrlKey && e.shiftKey)) {
    e.preventDefault();
    e.stopPropagation();
    run();
    return;
  }
  if (!(mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) || e.altKey) return;
  if (['+', '=', '*'].includes(e.key)) resizeText(1);
  else if (e.key === '-') resizeText(-1);
  else if (e.key === '0') applyLook({ size: DEFAULTS.size });
  else return;
  e.preventDefault();
  e.stopPropagation();
}, true);

const split = $('split');
split.setAttribute('aria-valuemin', String(OFFICE.min));
split.setAttribute('aria-valuemax', String(OFFICE.max));
split.addEventListener('pointerdown', (e) => { split.setPointerCapture(e.pointerId); });
split.addEventListener('pointermove', (e) => {
  if (!split.hasPointerCapture(e.pointerId)) return;
  const box = document.querySelector('main')!.getBoundingClientRect();
  look = { ...look, office: clamp(((e.clientX - box.left) / box.width) * 100, OFFICE) };
  showLook();
});
split.addEventListener('lostpointercapture', () => applyLook({}));
split.addEventListener('keydown', (e) => {
  const step = e.key === 'ArrowRight' ? 2 : e.key === 'ArrowLeft' ? -2 : 0;
  if (!step) return;
  e.preventDefault();
  applyLook({ office: clamp(look.office + step, OFFICE) });
});
showLook();

$('show-office').addEventListener('click', () => select(null));
sessions = await panel.list();
office.setSessions(sessions);
render();
