import { setLocale } from '../src/renderer/i18n.ts';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import { ASK_GRACE, BubbleFeed, DONE_FOR } from '../src/main/bubble.ts';
import { cleanEnv, userShell } from '../src/main/claude-path.ts';
import { Door, MAX_BODY } from '../src/main/door.ts';
import { assignLook, sameFolder } from '../src/main/look.ts';
import { buildArgs, TOKEN_ENV } from '../src/main/launch.ts';
import { Sessions, type SessionDeps } from '../src/main/sessions.ts';
import { Board, Seating } from '../src/renderer/layout.ts';
import { ROOMS } from '../src/renderer/rooms.ts';
import { DEFAULTS, parseLook } from '../src/renderer/settings.ts';
import { cells, COLOR_NAMES, PALETTE, type Pose } from '../src/renderer/sprite.ts';
import type { AgentRow } from '../src/main/status.ts';
import { isColor, isOutsideKey } from '../src/main/validate.ts';
import { loadRecords, type SessionRecord } from '../src/main/store.ts';
import type { Accessory, Bubble, Group, Role, SessionView } from '../src/shared/types.ts';

const ID = '05148fc9-325d-4695-8962-d352b2ae960b';
const rec = (cwd: string, color: number | null = null, accessory: Accessory | null = null, role: Role | null = null): SessionRecord => ({
  key: ID, sessionId: ID, cwd: path.resolve(cwd), name: null, lastOpened: 1, pairId: null, role, model: null, color, accessory,
});

setLocale('tr');

test('aynı klasör aynı renk, farklı aksesuar', () => {
  const first = assignLook(rec('/p/a'), []);
  const second = assignLook(rec('/p/a'), [rec('/p/a', first.color, first.accessory)]);
  assert.equal(second.color, first.color);
  assert.notEqual(second.accessory, first.accessory);
});

test('yeni proje kullanılmayan ilk rengi alır', () => {
  assert.equal(assignLook(rec('/p/x'), [rec('/p/a', 0), rec('/p/b', 1), rec('/p/c', 3)]).color, 2);
});

test('11. proje en az kullanılan rengi alır', () => {
  const others = Array.from({ length: 10 }, (_, i) => rec(`/p/${i}`, i)).concat(rec('/p/0b', 0));
  assert.equal(assignLook(rec('/p/yeni'), others).color, 1);
});

test('ikili: fikir bere, uygulama baret', () => {
  assert.equal(assignLook(rec('/p/a', null, null, 'idea'), []).accessory, 'beret');
  assert.equal(assignLook(rec('/p/a', null, null, 'build'), []).accessory, 'helmet');
});

test('Windows harf büyüklüğünü ayırmaz, Linux ayırır', () => {
  assert.equal(sameFolder('C:\\Proje', 'c:\\proje', 'win32'), true);
  assert.equal(sameFolder('/A', '/a', 'linux'), false);
});

test('eski ve bozuk kayıtta görünüm null olur', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'pano-')), 'sessions.json');
  const { color, accessory, ...old } = rec('/p/a', 1, 'cap');
  writeFileSync(file, JSON.stringify([old, { ...old, color: 99, accessory: '<x>' }, { ...old, color: 3, accessory: 'flower' }]));
  assert.deepEqual(loadRecords(file).records.map((r) => [r.color, r.accessory]), [[null, null], [null, null], [3, 'flower']]);
});

const tool = (tool_name: string, tool_input: unknown = {}, hook_event_name = 'PreToolUse') => ({ hook_event_name, tool_name, tool_input });
const say = (delta: string, message_id = 'm1') => ({ hook_event_name: 'MessageDisplay', message_id, delta });
const after = (...events: unknown[]) => { const f = new BubbleFeed(); for (const e of events) f.accept(e, 0); return f; };
const question = tool('AskUserQuestion', { questions: [{ question: 'Renk?' }, { question: 'Boyut?' }, { question: 'Şekil?' }] });

test('her aracın çalışma ve izin metni', () => {
  const file = { file_path: 'C:\\gizli\\yol\\sepet.ts' };
  const table: [string, unknown, string, string][] = [
    ['Read', file, 'sepet.ts okuyor', 'sepet.ts okumak'],
    ['Edit', file, 'sepet.ts düzenliyor', 'sepet.ts düzenlemek'],
    ['Write', { file_path: '/gizli/a.md' }, 'a.md düzenliyor', 'a.md düzenlemek'],
    ['NotebookEdit', { notebook_path: '/x/n.ipynb' }, 'n.ipynb düzenliyor', 'n.ipynb düzenlemek'],
    ['Bash', { description: 'Testleri çalıştırır' }, 'Testleri çalıştırır', 'Testleri çalıştırır'],
    ['PowerShell', {}, 'Komut çalıştırıyor', 'komut çalıştırmak'],
    ['Grep', {}, 'Kodda arıyor', 'kodda aramak'],
    ['Glob', {}, 'Kodda arıyor', 'kodda aramak'],
    ['WebFetch', {}, 'İnternette arıyor', 'internete erişmek'],
    ['WebSearch', {}, 'İnternette arıyor', 'internete erişmek'],
    ['Agent', {}, 'Alt ajan çalıştırıyor', 'alt ajan çalıştırmak'],
    ['mcp__x__y', {}, 'Çalışıyor', 'araç kullanmak'],
  ];
  for (const [name, input, work, ask] of table) {
    assert.deepEqual(after(tool(name, input)).bubble, { kind: 'work', text: work }, name);
    assert.deepEqual(after(tool(name, input, 'PermissionRequest')).bubble, { kind: 'ask', text: `İzin istiyor: ${ask}` }, name);
  }
});

test('komut metni balona girmez', () => {
  const input = { command: 'curl -H "x: PAROLA"' };
  for (const e of ['PreToolUse', 'PermissionRequest']) assert.ok(!after(tool('Bash', input, e)).bubble!.text.includes('PAROLA'));
});

test('soru ve plan onayı', () => {
  const f = new BubbleFeed();
  assert.deepEqual(f.accept(question, 0), { changed: true, poll: true });
  assert.deepEqual(f.bubble, { kind: 'ask', text: 'Renk? (+2 soru)' });
  assert.equal(after(tool('ExitPlanMode', { plan: 'x' }, 'PermissionRequest')).bubble!.text, 'Planı onaylamanı bekliyor');
});

test('gecikmiş metin ve araç soruyu silmez, yeni istek siler', () => {
  assert.equal(after(question, say('Soruyorum.\n'), tool('Read', { file_path: 'a' })).bubble!.kind, 'ask');
  assert.equal(after(question, { hook_event_name: 'UserPromptSubmit' }).bubble, null);
});

test('hızlı yanıtlanan soru takılı kalmaz', () => {
  const f = after(question);
  assert.equal(f.onGroup('busy', 1000), false);
  assert.equal(f.onGroup('busy', ASK_GRACE + 100), true);
  assert.equal(f.bubble, null);
  const g = after(question);
  g.onGroup('waiting', 2000);
  assert.equal(g.onGroup('busy', 3000), true);
});

test('metin parçaları birikir, son dolu satır temiz gösterilir', () => {
  assert.equal(after(say('Plan:\n'), say('- **Testleri** yazıyorum\n\n')).bubble!.text, 'Testleri yazıyorum');
  assert.equal(after(say('yarım '), say('cümle')).bubble!.text, 'yarım cümle');
  assert.equal(after(say('eski'), say('yeni', 'm2')).bubble!.text, 'yeni');
});

test('bitiş balonu ilk cümledir ve süreyle silinir', () => {
  const f = after({ hook_event_name: 'Stop', last_assistant_message: 'Tamam oldu. Ayrıntı aşağıda.' });
  assert.deepEqual(f.bubble, { kind: 'done', text: 'Tamam oldu.' });
  assert.equal(f.onGroup('idle', 100), false);
  assert.equal(f.expire(DONE_FOR - 1), false);
  assert.equal(f.expire(DONE_FOR), true);
  assert.equal(after(say('x'), { hook_event_name: 'Stop' }).bubble, null);
});

test('boşta veya bilinmiyorken çalışma balonu silinir', () => {
  for (const g of ['idle', 'unknown'] as const) assert.equal(after(say('x')).onGroup(g, 0), true);
});

test('alt ajan ve kötü girdi balonu bozmaz', () => {
  assert.equal(after({ ...tool('Read'), agent_id: 'a1' }).bubble, null);
  for (const bad of [null, 5, 'x', [], {}, tool(7 as unknown as string), tool('Read', 'x'), tool('AskUserQuestion', { questions: 'x' }), say(5 as unknown as string)]) after(bad);
  const text = after(say('a\u202Eb\x1b[31m ' + 'u'.repeat(500))).bubble!.text;
  assert.ok(!/\p{C}/u.test(text));
  assert.equal(text.length, 200);
  assert.ok(text.endsWith('…'));
});

interface Sent { token?: string; method?: string; path?: string; host?: string; headers?: Record<string, string>; body?: string }
const send = (door: Door, o: Sent): Promise<{ status: number; body: string; close: boolean }> => new Promise((resolve, reject) => {
  const url = new URL(door.url!);
  const req = request({ host: '127.0.0.1', port: url.port, method: o.method ?? 'POST', path: o.path ?? '/olay', agent: false, headers: {
    'Content-Type': 'application/json', Host: o.host ?? url.host, ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}), ...o.headers,
  } }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve({ status: res.statusCode ?? 0, body, close: res.headers.connection === 'close' }));
  });
  req.on('error', reject);
  req.end(o.body ?? '{"hook_event_name":"Stop"}');
});
const later = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

async function withDoor(run: (door: Door, seen: [string, unknown][]) => Promise<void>, onEvent?: () => void): Promise<void> {
  const seen: [string, unknown][] = [];
  const door = new Door((key, event) => { seen.push([key, event]); onEvent?.(); });
  assert.equal(await door.start(), true);
  try { await run(door, seen); } finally { door.stop(); }
}

test('kapı: doğru anahtar olayı kendi oturumuna verir, yalnızca yereli dinler', () => withDoor(async (door, seen) => {
  assert.equal(new URL(door.url!).hostname, '127.0.0.1');
  const token = door.issue('A');
  assert.match(token, /^[0-9a-f]{64}$/);
  const r = await send(door, { token, body: '{"session_id":"B"}', headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  assert.deepEqual(r, { status: 200, body: '{}', close: true });
  await later();
  assert.deepEqual(seen, [['A', { session_id: 'B' }]]);
}));

test('kapı: reddedilenler 404 alır ve olay üretmez', () => withDoor(async (door, seen) => {
  const revoked = door.issue('B');
  door.revoke('B');
  const old = door.issue('A');
  const token = door.issue('A');
  const bad: Sent[] = [
    {}, { token: 'f'.repeat(64) }, { token: revoked }, { token: old }, { token, headers: { Origin: 'https://x.com' } },
    { token, host: 'evil.com' }, { token, method: 'GET' }, { token, path: '/baska' }, { token, headers: { 'Content-Type': 'text/plain' } },
  ];
  for (const o of bad) assert.equal((await send(door, o)).status, 404, JSON.stringify(o));
  await later();
  assert.deepEqual(seen, []);
}));

test('kapı: büyük ve bozuk gövde 200 alır, olay üretmez, kapı çalışır', () => withDoor(async (door, seen) => {
  const token = door.issue('A');
  for (const body of [`{"a":"${'x'.repeat(MAX_BODY + 1024 * 1024)}"}`, '{yarım']) {
    const r = await send(door, { token, body });
    assert.deepEqual([r.status, r.body], [200, '{}']);
  }
  await later();
  assert.deepEqual(seen, []);
  await send(door, { token });
  await later();
  assert.equal(seen.length, 1);
}));

test('kapı: işleyici hata atsa da çalışmayı sürdürür', () => {
  const log = mock.method(console, 'error', () => {});
  return withDoor(async (door, seen) => {
    const token = door.issue('A');
    await send(door, { token });
    await later();
    assert.equal((await send(door, { token })).status, 200);
    await later();
    assert.equal(seen.length, 2);
  }, () => { throw new Error('patladı'); }).finally(() => log.mock.restore());
});

const HOOKS = ['UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'MessageDisplay', 'Stop'];

test('argümanlar: kapı varken yalnızca o oturuma hook eklenir, anahtar argümanda geçmez', () => {
  const r = rec('/p/a', 0, 'cap', 'idea');
  r.pairId = ID;
  const settings = (args: string[]) => JSON.parse(args.at(-1)!);
  assert.equal(settings(buildArgs(r, 'a', false)).hooks, undefined);
  assert.deepEqual(buildArgs(r, 'a', false, null), buildArgs(r, 'a', false));
  const s = settings(buildArgs(r, 'a', false, 'http://127.0.0.1:5/olay'));
  assert.deepEqual(Object.keys(s.hooks), HOOKS);
  for (const name of HOOKS) assert.deepEqual(s.hooks[name], [{ hooks: [{ type: 'http', url: 'http://127.0.0.1:5/olay', timeout: 2, headers: { Authorization: `Bearer $${TOKEN_ENV}` }, allowedEnvVars: [TOKEN_ENV] }] }]);
  assert.deepEqual(s.permissions, { ask: ['SendMessage'] });
});

test('üst oturumdan gelen eski anahtar yeni oturuma geçmez', () => {
  assert.equal(cleanEnv({ [TOKEN_ENV]: 'eski' }, 'p')[TOKEN_ENV], undefined);
});

function harness() {
  const seen = { env: {} as Record<string, string>, args: [] as string[], bubbles: [] as (Bubble | null)[], polls: 0, revoked: [] as string[], exit: (): void => {} };
  const deps: SessionDeps = {
    claude: 'claude', shell: '/bin/zsh', env: {}, records: [], save: () => {}, changed: () => {}, data: () => {}, reset: () => {}, output: () => {}, exited: () => {}, notify: () => {},
    door: { url: 'http://127.0.0.1:5/olay', issue: () => 'anahtar', revoke: (k) => { seen.revoked.push(k); } },
    bubble: (_key, b) => { seen.bubbles.push(b); },
    poll: () => { seen.polls++; },
    spawn: ((_file: string, args: string[], o: { env: Record<string, string> }) => {
      seen.env = o.env;
      seen.args = args;
      return { pid: 7, process: 'zsh', cols: 80, rows: 24, onData: () => {}, onExit: (cb: (e: { exitCode: number }) => void) => { seen.exit = () => cb({ exitCode: 0 }); }, write: () => {}, kill: () => {}, resize: () => {}, pause: () => {}, resume: () => {} };
    }) as unknown as NonNullable<SessionDeps['spawn']>,
  };
  const sessions = new Sessions(deps);
  const result = sessions.create(process.cwd(), { cols: 80, rows: 24 });
  assert.ok(result.ok && result.key);
  const key = result.key!;
  const view = () => sessions.views().find((v) => v.key === key)!;
  const row = (status: string, waitingFor: string | null = null, sessionId = key) =>
    sessions.apply([{ cwd: process.cwd(), kind: 'interactive', pid: 7, sessionId, name: null, status, state: null, waitingFor }]);
  return { sessions, seen, key, view, row };
}

test('oturum: claude çıktısındaki geçersiz kimlik --resume argümanı olmaz', () => {
  const h = harness();
  h.row('busy', null, '--dangerously-skip-permissions');
  h.seen.exit();
  h.sessions.resume(h.key, { cols: 80, rows: 24 });
  assert.equal(h.seen.args[h.seen.args.indexOf('--resume') + 1], h.key);
  h.seen.exit();
});

test('oturum: anahtar yalnızca ortamda gider, çıkışta geri alınır', () => {
  const h = harness();
  assert.equal(h.seen.env[TOKEN_ENV], 'anahtar');
  assert.ok(!h.seen.args.join(' ').includes('anahtar'));
  h.seen.exit();
  assert.deepEqual(h.seen.revoked, [h.key]);
  assert.equal(h.view().bubble, null);
});

test('oturum: olay gelmemişse yedek balon, beklerken soru olayı yoksa durum yazısı', () => {
  const h = harness();
  h.row('busy');
  assert.deepEqual(h.view().bubble, { kind: 'work', text: 'Yeni oturum' });
  h.row('idle');
  assert.equal(h.view().bubble, null);
  h.row('busy');
  h.sessions.hook(h.key, say('çalışıyorum'));
  h.row('waiting', 'permission prompt');
  assert.deepEqual(h.view().bubble, { kind: 'ask', text: 'izin istiyor' });
  h.seen.exit();
});

test('oturum: /clear ile kimlik değişse de balon aynı karakterde kalır', () => {
  const h = harness();
  h.row('busy', null, '11111111-1111-1111-1111-111111111111');
  h.sessions.hook(h.key, say('devam'));
  assert.equal(h.view().bubble?.text, 'devam');
  h.seen.exit();
});

test('oturum: hızlı yanıtlanan soru için ek okuma planlanır', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const h = harness();
    h.row('busy');
    h.sessions.hook(h.key, question);
    assert.equal(h.seen.polls, 1);
    assert.equal(h.seen.bubbles.at(-1)?.kind, 'ask');
    h.row('busy');
    mock.timers.tick(ASK_GRACE + 300);
    assert.equal(h.seen.polls, 2);
    h.row('busy');
    assert.notEqual(h.view().bubble?.kind, 'ask');
    // Arayüze de gönderilir; yalnızca ana süreçte silinmesi yetmez.
    assert.notEqual(h.seen.bubbles.at(-1)?.kind, 'ask');
    h.seen.exit();
  } finally { mock.timers.reset(); }
});

test('oturum: çalışma balonu yarım saniyede bir ve son metinle gider, bitiş silinir', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const h = harness();
    h.row('busy');
    mock.timers.tick(500);
    h.seen.bubbles.length = 0;
    for (const t of ['bir', 'iki', 'üç']) h.sessions.hook(h.key, say(`${t}\n`));
    assert.deepEqual(h.seen.bubbles.map((b) => b?.text), ['bir']);
    mock.timers.tick(500);
    assert.deepEqual(h.seen.bubbles.map((b) => b?.text), ['bir', 'üç']);
    h.sessions.hook(h.key, { hook_event_name: 'Stop', last_assistant_message: 'Bitti.' });
    assert.equal(h.seen.bubbles.at(-1)?.kind, 'done');
    mock.timers.tick(DONE_FOR);
    assert.equal(h.seen.bubbles.at(-1), null);
    h.seen.exit();
  } finally { mock.timers.reset(); }
});

const view = (key: string, group: Group = 'busy', over: Partial<SessionView> = {}): SessionView => ({
  key, title: key, folder: key, cwd: `/p/${key}`, group, statusText: '', since: null, pairId: null, role: null, model: null, color: 0, accessory: null, bubble: null, ...over,
});
const many = (n: number, group: Group = 'busy') => Array.from({ length: n }, (_, i) => view(`s${i}`, group));

test('yerleşim: oda boyu oturum sayısına göre', () => {
  const rooms = [0, 4, 5, 8, 9, 10, 12, 13].map((n) => new Seating().update(many(n)));
  assert.deepEqual(rooms.map((p) => p.room), ['small', 'small', 'medium', 'medium', 'large', 'large', 'large', 'large']);
  assert.equal(rooms.at(-1)!.halls, 2);
  assert.deepEqual(rooms.at(-1)!.desks.get('s12'), { hall: 1, index: 0 });
});

test('yerleşim: kimse yerinden oynamaz, boşalan masa yeniden dolar', () => {
  const seating = new Seating();
  const list = many(5);
  const before = seating.update(list).desks;
  const rest = list.filter((v) => v.key !== 's1');
  const after = seating.update(rest).desks;
  for (const v of rest) assert.deepEqual(after.get(v.key), before.get(v.key));
  assert.deepEqual(seating.update([...rest, view('yeni')]).desks.get('yeni'), before.get('s1'));
});

test('yerleşim: oda yalnızca uzak masa boşalınca küçülür', () => {
  const seating = new Seating();
  const list = many(5);
  seating.update(list);
  assert.equal(seating.update(list.slice(4)).room, 'medium');
  assert.equal(seating.update([]).room, 'small');
});

test('yerleşim: aynı proje, ilk boş masa yerine yakın masaya oturur', () => {
  const seating = new Seating();
  const same = { cwd: '/p/ortak' };
  const list = [view('x'), view('y'), view('z'), view('a', 'busy', same)];
  seating.update(list);
  const desks = seating.update([...list.slice(1), view('d', 'busy', same)]).desks;
  assert.equal(desks.get('a')!.index, 3);
  assert.equal(desks.get('d')!.index, 5);
});

test('yerleşim: ikili, eşi sonra gelse de i ve i^1 masalarına oturur', () => {
  const seating = new Seating();
  const pair = (key: string) => view(key, 'busy', { pairId: 'p', cwd: '/p/ikili' });
  const solo = view('tek');
  seating.update([solo]);
  seating.update([solo, pair('fikir')]);
  const desks = seating.update([solo, pair('fikir'), pair('uygulama')]).desks;
  assert.equal(desks.get('fikir')!.index ^ 1, desks.get('uygulama')!.index);
});

test('yerleşim: beş bekleyenin dördü senin masanda, en uzun bekleyen önde', () => {
  const list = [50, 10, 30, 20, 40].map((since, i) => view(`w${i}`, 'waiting', { since }));
  const plan = new Seating().update(list);
  assert.equal(plan.moreWaiting, 1);
  assert.deepEqual(plan.places.get('w1'), { spot: 'wait', hall: 0, index: 0 });
  assert.equal(plan.places.get('w0')!.spot, 'desk');
  assert.equal([...plan.places.values()].filter((p) => p.spot === 'wait').length, 4);
});

test('yerleşim: boştakiler molada, taşan masasında kalır', () => {
  const plan = new Seating().update(many(5, 'idle'));
  assert.deepEqual(['s0', 's3', 's4'].map((k) => plan.places.get(k)!.spot), ['lounge', 'lounge', 'desk']);
});

test('yazı yeri: üst üste binen reddedilir, bitişik olan kabul edilir', () => {
  const board = new Board();
  board.add({ x: 0, y: 0, w: 10, h: 10 });
  assert.equal(board.claim({ x: 9, y: 9, w: 5, h: 5 }), false);
  assert.equal(board.claim({ x: 10, y: 0, w: 5, h: 5 }), true);
  assert.equal(board.claim({ x: 12, y: 2, w: 1, h: 1 }), false);
});

test('yerleşim: çalışan dış oturum camda ve masasız; çalışmayan ve kapalı oturum yok', () => {
  const plan = new Seating().update([...many(5, 'external').map((v) => ({ ...v, activity: 'busy' as const })), { ...view('bos', 'external'), activity: null }, view('kapali', 'closed')]);
  assert.equal(plan.places.has('bos'), false);
  assert.equal([...plan.places.values()].filter((p) => p.spot === 'window').length, 3);
  assert.equal(plan.moreOutside, 2);
  assert.equal(plan.desks.size, 0);
  assert.equal(plan.places.has('kapali'), false);
});

const SIZES = [['small', 4], ['medium', 8], ['large', 12]] as const;

test('odalar: masa ve nokta sayıları, noktalar resmin içinde, büyük oda 1000 piksele sığar', () => {
  for (const [name, count] of SIZES) {
    const room = ROOMS[name];
    assert.deepEqual([room.desks.length, room.wait.length, room.lounge.length, room.window.length], [count, 4, 4, 3]);
    const points = [...room.desks.flatMap((d) => [d.seat, d.sign, ...d.screen]), ...room.wait, ...room.lounge, ...room.window, room.door, room.boss];
    for (const [x, y] of points) assert.ok(x >= 0 && x <= room.width && y >= 0 && y <= room.height, `${name} ${x},${y}`);
    assert.ok(room.width <= 1000 && room.sprite >= 32);
  }
});

test('odalar: bir masanın balonu başka masadaki yüzü kapatmaz', () => {
  for (const [name] of SIZES) {
    const { desks, sprite } = ROOMS[name];
    const tall = sprite * 0.75;
    for (const a of desks) for (const b of desks) {
      if (a === b) continue;
      const top = a.seat[1] - tall;
      const clear = Math.abs(a.seat[0] - b.seat[0]) >= 64 + sprite / 2 || top - 2 <= b.seat[1] - tall || top - 24 >= b.seat[1] - tall / 2;
      assert.ok(clear, `${name}: ${a.seat} balonu ${b.seat} yüzünü kapatıyor`);
    }
  }
});

test('odalar: on iki resim var ve her biri 400 KB altında', () => {
  for (const [name] of SIZES) for (const layer of ['back', 'front']) for (const x of [1, 2]) {
    const size = statSync(new URL(`../src/renderer/office/${name}-${layer}@${x}x.webp`, import.meta.url)).size;
    assert.ok(size > 1000 && size < 400 * 1024, `${name}-${layer}@${x}x ${size}`);
  }
});

test('karakter: her poz ve aksesuar 16x12 alanın içinde kalır', () => {
  const accessories: (Accessory | null)[] = [null, 'headphones', 'scarf', 'glasses', 'bowtie', 'cap', 'flower', 'beret', 'helmet'];
  const poses: Pose[] = ['still', 'type', 'wave', 'cup', 'walk'];
  for (const a of accessories) for (const pose of poses) for (const frame of [0, 1] as const) {
    for (const [x, y, w, h] of cells(0, a, pose, frame)) assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 16 && y + h <= 12, `${a} ${pose} ${frame}: ${x},${y},${w},${h}`);
  }
  for (const pose of ['type', 'wave', 'walk'] as const) assert.notDeepEqual(cells(0, null, pose, 0), cells(0, null, pose, 1), pose);
  assert.equal(new Set(PALETTE).size, 10);
  assert.equal(PALETTE[0], '#5dcaa5');
});

test('kod bloğundaki satırlar balona girmez', () => {
  assert.equal(after(say('Şunu çalıştır:\n```bash\n'), say('curl -H "x: PAROLA"\n')).bubble!.text, 'Şunu çalıştır:');
  assert.equal(after(say('```\nPAROLA\n```\nBitti\n')).bubble!.text, 'Bitti');
  assert.equal(after({ hook_event_name: 'Stop', last_assistant_message: '```\nPAROLA\n```\nHazır.' }).bubble!.text, 'Hazır.');
});

test('uzun kod bloğu parça parça gelse de balona girmez, sonraki yazı görünür', () => {
  for (const fence of ['```', '~~~']) {
    const f = after(say(`Bak:\n${fence}env\n`));
    for (let i = 0; i < 300; i++) f.accept(say(`DB_PASSWORD=hunter2 satir ${i}\n`), 0);
    assert.equal(f.bubble!.text, 'Bak:', fence);
    f.accept(say(`${fence}\nBitti, simdi test.\n`), 0);
    assert.equal(f.bubble!.text, 'Bitti, simdi test.', fence);
  }
});

test('okunamayan durum soruyu silmez', () => {
  const f = after(question);
  f.onGroup('waiting', 1000);
  assert.equal(f.onGroup('unknown', 9000), false);
  assert.equal(f.bubble?.kind, 'ask');
});

test('onaylanan komut çalışırken çalışma balonu geri gelir, boşta gelmez', () => {
  const run = () => after(tool('Bash', { description: 'Testleri çalıştırır' }), tool('Bash', { description: 'Testleri çalıştırır' }, 'PermissionRequest'));
  const f = run();
  f.onGroup('waiting', 1000);
  f.onGroup('busy', 2000);
  assert.deepEqual(f.bubble, { kind: 'work', text: 'Testleri çalıştırır' });
  const g = run();
  g.onGroup('waiting', 1000);
  g.onGroup('idle', 2000);
  assert.equal(g.bubble, null);
});

test('oturum: süreci olmayan dış kayıt listeye girmez', () => {
  const h = harness();
  const row = { cwd: process.cwd(), kind: 'background', name: null, status: null, state: 'blocked', waitingFor: null };
  h.sessions.apply([{ ...row, pid: null, sessionId: 'olu' }, { ...row, pid: 99, sessionId: 'canli' }]);
  assert.deepEqual(h.sessions.views().filter((v) => v.group === 'external').map((v) => v.key), ['dis:canli']);
});

test('görünüm: bozuk ve sınır dışı ayar varsayılana döner', () => {
  for (const raw of [null, '', '{bozuk', '5', 'null', '[]', '{"theme":"toString","font":"x\\";}","size":"9","line":0.5,"cursor":1,"office":null,"hidden":"evet"}']) assert.deepEqual(parseLook(raw), DEFAULTS);
  const own = { theme: 'classic', font: 'Menlo', size: 18, line: 1.2, cursor: 'bar', office: 50, hidden: true, rail: true };
  assert.deepEqual(parseLook(JSON.stringify(own)), own);
  assert.equal(parseLook('{"size":500}').size, 24);
  assert.equal(parseLook('{"office":-3}').office, 20);
});

test('proje rengi: aynı klasördeki oturumlara yayılır ve kaydedilir', () => {
  const rec = (n: number, cwd: string): SessionRecord => ({ key: `k${n}`, sessionId: `s${n}`, cwd, name: null, lastOpened: 0, pairId: null, role: null, model: null, color: 0, accessory: 'cap' });
  const saved: (number | null)[][] = [];
  const sessions = new Sessions({
    claude: 'claude', shell: '/bin/zsh', env: {}, records: [rec(1, '/a'), rec(2, '/a'), rec(3, '/b')], save: (r) => { saved.push(r.map((x) => x.color)); }, changed: () => {}, data: () => {}, reset: () => {},
    output: () => {}, exited: () => {}, notify: () => {}, door: { url: null, issue: () => '', revoke: () => {} }, bubble: () => {}, poll: () => {},
  });
  assert.deepEqual(sessions.setColor('k1', 4), { ok: true });
  assert.deepEqual(saved, [[4, 4, 0]]);
  assert.equal(sessions.setColor('yok', 5).ok, false);
  assert.equal(saved.length, 1);
});

test('renk doğrulaması: yalnızca 0-9 tam sayı', () => {
  for (const v of [-1, 10, 1.5, NaN, '3', null, undefined]) assert.equal(isColor(v), false);
  assert.equal(isColor(9), true);
  assert.equal(COLOR_NAMES.length, PALETTE.length);
});

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const outsideRow = (over: Partial<AgentRow> = {}): AgentRow => ({ id: null, cwd: process.cwd(), kind: 'interactive', pid: 50, sessionId: ID1, name: 'Dış iş', status: 'busy', state: null, waitingFor: null, ...over });

function outsideHarness() {
  const seen = { args: [] as string[], env: {} as Record<string, string>, saved: [] as SessionRecord[], notes: [] as string[], exit: (): void => {} };
  const sessions = new Sessions({
    claude: 'claude', shell: '/bin/zsh', env: {}, records: [], save: (r) => { seen.saved = structuredClone(r); }, changed: () => {}, data: () => {}, reset: () => {}, output: () => {}, exited: () => {},
    notify: (key, _folder, text) => { seen.notes.push(`${key} ${text}`); }, door: { url: 'http://127.0.0.1:5/olay', issue: () => 'anahtar', revoke: () => {} }, bubble: () => {}, poll: () => {},
    spawn: ((_f: string, args: string[], o: { env: Record<string, string> }) => {
      seen.args = args; seen.env = o.env;
      return { pid: 7, process: 'zsh', cols: 80, rows: 24, onData: () => {}, onExit: (cb: (e: { exitCode: number }) => void) => { seen.exit = () => cb({ exitCode: 0 }); }, write: () => {}, kill: () => {}, resize: () => {}, pause: () => {}, resume: () => {} };
    }) as unknown as NonNullable<SessionDeps['spawn']>,
  });
  return { sessions, seen };
}
const SIZE80 = { cols: 80, rows: 24 };

test('arka plan oturumu: bağlanır, kaydedilmez, ayrılınca dışarıya döner', () => {
  const { sessions, seen } = outsideHarness();
  const bg = outsideRow({ kind: 'background', id: 'abcdef12', status: 'waiting' });
  sessions.apply([bg]);
  assert.equal(sessions.views()[0]!.place, 'background');
  const r = sessions.attach(`dis:${ID1}`, SIZE80);
  assert.ok(r.ok);
  assert.deepEqual(seen.args, ['attach', 'abcdef12']);
  assert.equal(seen.env[TOKEN_ENV], undefined);
  assert.equal(sessions.views()[0]!.activity, 'waiting');
  sessions.apply([bg]);
  assert.deepEqual(sessions.views().map((v) => [v.place, v.group]), [['attached', 'waiting']]);
  assert.deepEqual(seen.saved, []);
  assert.deepEqual(seen.notes, []);
  // Kapatmak işi yarıda bırakmaz; onay istenmez.
  assert.equal(sessions.activeCount, 0);
  seen.exit();
  sessions.apply([bg]);
  assert.deepEqual(sessions.views().map((v) => v.place), ['background']);
});

test('bağlanma: normal terminal, bozuk kimlik ve bilinmeyen anahtar reddedilir', () => {
  const { sessions, seen } = outsideHarness();
  sessions.apply([outsideRow(), outsideRow({ kind: 'background', id: '--settings', sessionId: ID2, pid: 51 })]);
  for (const key of [`dis:${ID1}`, `dis:${ID2}`, 'dis:yok']) assert.equal(sessions.attach(key, SIZE80).ok, false);
  assert.deepEqual(seen.args, []);
  for (const v of ['dis:../x', 'dis:', ID1, `dis:${'a'.repeat(65)}`, null]) assert.equal(isOutsideKey(v), false);
});

test('buraya alma: orada kapanınca aynı satırda devam edilir, /clear izlenir', () => {
  const { sessions, seen } = outsideHarness();
  sessions.apply([outsideRow()]);
  const r = sessions.adopt(`dis:${ID1}`);
  assert.ok(r.ok && r.key);
  const at = () => sessions.views().map((v) => [v.key, v.place, v.group]);
  assert.deepEqual(at(), [[r.key, 'adopted', 'external']]);
  assert.equal(sessions.resume(r.key!, SIZE80).ok, false);
  sessions.apply([outsideRow({ sessionId: ID2 })]);
  assert.deepEqual(at(), [[r.key, 'adopted', 'external']]);
  sessions.apply([]);
  assert.deepEqual(at(), [[r.key, 'own', 'closed']]);
  assert.equal(seen.saved[0]!.sessionId, ID2);
  assert.ok(sessions.resume(r.key!, SIZE80).ok);
  assert.deepEqual(seen.args.slice(0, 2), ['--resume', ID2]);
});

test('dış bildirim: ilk görüşte gelmez, beklemeye geçince bir kez gelir', () => {
  const { sessions, seen } = outsideHarness();
  sessions.apply([outsideRow({ status: 'waiting' })]);
  assert.deepEqual(seen.notes, []);
  sessions.apply([outsideRow()]);
  sessions.apply([outsideRow({ status: 'waiting', waitingFor: 'input needed' })]);
  sessions.apply([outsideRow({ status: 'waiting', waitingFor: 'input needed' })]);
  assert.deepEqual(seen.notes, [`dis:${ID1} soru sordu`]);
  assert.ok(sessions.views()[0]!.since);
});

test('son klasörler: tekrarsız, var olmayan klasör yok', () => {
  const { sessions } = outsideHarness();
  sessions.apply([outsideRow(), outsideRow({ sessionId: ID2, pid: 51 }), outsideRow({ cwd: '/yok/boyle', sessionId: null, pid: 52 })]);
  sessions.create(process.cwd(), SIZE80);
  assert.deepEqual(sessions.recent(), [process.cwd()]);
});

test('düz terminal: kabuk açılır, anahtar ve hook verilmez, kaydedilmez, ofiste oturmaz', () => {
  const { sessions, seen } = outsideHarness();
  const r = sessions.openShell(process.cwd(), SIZE80);
  assert.ok(r.ok && r.key);
  assert.deepEqual(seen.args, process.platform === 'win32' ? [] : ['-l']);
  assert.equal(seen.env[TOKEN_ENV], undefined);
  assert.deepEqual(seen.saved, []);
  sessions.apply([]);
  assert.deepEqual(sessions.views().map((v) => [v.group, v.activity]), [['shell', null]]);
  assert.equal(new Seating().update(sessions.views()).places.size, 0);
  assert.equal(sessions.openShell('/yok/boyle', SIZE80).ok, false);
  seen.exit();
  assert.deepEqual(sessions.views(), []);
});

test('kabuk seçimi: göreli veya var olmayan SHELL kullanılmaz', () => {
  const pick = (SHELL: string | undefined, ok = true) => userShell({ SHELL }, 'darwin', () => ok);
  assert.equal(pick('/opt/fish'), '/opt/fish');
  assert.equal(pick('./sahte'), '/bin/zsh');
  assert.equal(pick('/yok', false), '/bin/zsh');
  assert.equal(pick(undefined), '/bin/zsh');
});
