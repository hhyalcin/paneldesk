import { setLocale } from '../src/renderer/i18n.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import { cleanEnv, findClaude } from '../src/main/claude-path.ts';
import { buildArgs, pairName } from '../src/main/launch.ts';
import { MIN_GAP, Poller, QUIET } from '../src/main/poller.ts';
import { describe, parseAgents, taskTitle } from '../src/main/status.ts';
import { loadRecords, saveRecords, type SessionRecord } from '../src/main/store.ts';
import { isInput, isModel, isSize, isUuid } from '../src/main/validate.ts';

const ID = '05148fc9-325d-4695-8962-d352b2ae960b';
const rec = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  key: ID, sessionId: ID, cwd: path.resolve('/projeler/Şirket Sitesi'), name: null, lastOpened: 1, pairId: null, role: null, model: null, color: null, accessory: null, ...over,
});

setLocale('tr');

test('durum eşlemesi tasarımdaki tabloyla aynı', () => {
  const g = (status: string | null, waitingFor: string | null = null, state: string | null = null) => describe({ status, waitingFor, state });
  assert.deepEqual(g('waiting', 'permission prompt'), { group: 'waiting', text: 'izin istiyor' });
  assert.deepEqual(g('waiting', 'input needed'), { group: 'waiting', text: 'soru sordu' });
  assert.deepEqual(g('waiting', 'dialog open'), { group: 'waiting', text: 'seni bekliyor' });
  assert.equal(g('busy').group, 'busy');
  assert.equal(g('idle').group, 'idle');
  assert.equal(g('yeni-deger').group, 'unknown');
  assert.equal(g(null, null, 'blocked').group, 'waiting');
  assert.equal(g(null, null, 'working').group, 'busy');
  assert.equal(g(null, null, 'done').group, 'unknown');
  assert.equal(describe(undefined).group, 'unknown');
});

test('agents çıktısı: bozuk JSON hata verir, geçersiz satır atılır', () => {
  assert.throws(() => parseAgents('{yarım'));
  assert.throws(() => parseAgents('{}'));
  const rows = parseAgents(JSON.stringify([null, 5, { pid: 1 }, { cwd: '/a', pid: '7', status: 'busy', name: 'x'.repeat(400) }]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.pid, null);
  assert.equal(rows[0]?.name, null);
});

test('iş özeti terminal başlığından temizlenerek alınır', () => {
  assert.equal(taskTitle('a\x1b]0;✳ Giriş hatası\x07b\x1b]0;⠂ Sepet testi\x07'), 'Sepet testi');
  assert.equal(taskTitle('\x1b]0;✳ Claude Code\x07'), null);
  assert.equal(taskTitle('\x1b]52;c;aGF5\x07'), null);
  assert.equal(taskTitle('\x1b]0;yarım'), null);
});

test('claude yalnızca mutlak PATH girdilerinde aranır', () => {
  const all = (): boolean => true;
  const real = 'C:\\Araçlar\\claude.exe';
  assert.equal(findClaude('.;bin;;\\kok;C:proje;C:\\Araçlar', 'win32', all), real);
  assert.equal(findClaude('.:bin:/opt/bin', 'linux', all), '/opt/bin/claude');
  assert.equal(findClaude('C:\\npm', 'win32', (p) => p.endsWith('claude.cmd')), null);
});

test('ana oturumun kimliği ve Electron ayarları yeni oturuma geçmez', () => {
  const env = cleanEnv({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_CODE_MESSAGING_TOKEN: 'x', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '-r x', PATH: 'eski', HOME: '/h' }, 'yeni');
  assert.deepEqual(Object.keys(env).sort(), ['COLORTERM', 'HOME', process.platform === 'win32' ? 'Path' : 'PATH'].sort());
});

test('kayıt: gidiş dönüş, geçersiz satır ve bozuk dosya', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'pano-')), 'sessions.json');
  assert.deepEqual(loadRecords(file), { records: [], corrupt: false });
  saveRecords(file, [rec()]);
  assert.deepEqual(loadRecords(file).records, [rec()]);
  writeFileSync(file, JSON.stringify([{ ...rec(), sessionId: '--dangerously-skip-permissions' }, { ...rec(), cwd: 'göreli' }, { ...rec(), model: 'x', fazla: 1 }]));
  assert.deepEqual(loadRecords(file).records, [rec()]);
  writeFileSync(file, '[{yarım');
  assert.deepEqual(loadRecords(file), { records: [], corrupt: true });
  assert.equal(readFileSync(`${file}.bozuk`, 'utf8'), '[{yarım');
});

test('argümanlar: agent view kapalı, izin atlama bayrağı yok, ikili birbirini tanır', () => {
  const plain = buildArgs(rec(), 'site', false);
  assert.deepEqual(plain, ['--session-id', ID, '--settings', '{"disableAgentView":true}']);
  assert.deepEqual(buildArgs(rec(), 'site', true).slice(0, 2), ['--resume', ID]);
  const idea = buildArgs(rec({ role: 'idea', pairId: ID, model: 'opus' }), 'Şirket Sitesi', false);
  const build = buildArgs(rec({ role: 'build', pairId: ID, model: 'sonnet' }), 'Şirket Sitesi', false);
  const name = (a: string[]): string => a[a.indexOf('--name') + 1]!;
  assert.match(name(idea), /^[a-zA-Z0-9-]+$/);
  assert.ok(idea.join(' ').includes(name(build)) && build.join(' ').includes(name(idea)));
  assert.deepEqual(JSON.parse(idea.at(-1)!).permissions, { ask: ['SendMessage'] });
  assert.equal(JSON.parse(build.at(-1)!).permissions, undefined);
  assert.equal([...idea, ...build].some((a) => a.includes('dangerously')), false);
  assert.match(pairName('日本', 'idea', ID), /^proje-fikir-/);
});

test('köprü girdileri', () => {
  assert.ok(isUuid(ID) && !isUuid(`${ID}\n`) && !isUuid('../x') && !isUuid(null));
  assert.ok(isSize({ cols: 80, rows: 24 }) && !isSize({ cols: 80.5, rows: 24 }) && !isSize({ cols: 1e9, rows: 24 }) && !isSize(null));
  assert.ok(isModel('opus') && !isModel('--x') && !isModel(['opus']));
  assert.ok(isInput('a') && !isInput('') && !isInput(5) && !isInput('x'.repeat(5_000_001)));
});

test('durum okuma sürekli çıktıda tekrarlanmaz, susunca bir kez yapılır', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    let polls = 0;
    const poller = new Poller({ poll: async () => { polls++; }, idleInterval: () => 15_000 });
    const tick = async (ms: number): Promise<void> => { for (let i = 0; i < ms; i += 100) { mock.timers.tick(100); await Promise.resolve(); await Promise.resolve(); } };
    for (let i = 0; i < 100; i++) { poller.onOutput('a'); await tick(100); }
    assert.equal(polls, 1, '10 saniyelik kesintisiz çıktıda tek okuma');
    await tick(QUIET + MIN_GAP);
    assert.equal(polls, 2, 'susunca bir okuma daha');
    for (let i = 0; i < 20; i++) { poller.onInput('a', 'x'); poller.onOutput('a'); await tick(100); }
    poller.onOutput('a');
    await tick(3000);
    assert.equal(polls, 2, 'yazma yankısı ve tek seferlik çizim okuma başlatmaz');
    poller.onInput('a', '\x1b'); poller.onOutput('a');
    await tick(2000);
    assert.equal(polls, 3, 'Esc sonrası kısa çizim okuma başlatır');
    await tick(16_000);
    assert.equal(polls, 4, 'yedek okuma');
    poller.stop();
    await tick(60_000);
    assert.equal(polls, 4);
  } finally { mock.timers.reset(); }
});
