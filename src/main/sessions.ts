import { t } from '../renderer/i18n.ts';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import path from 'node:path';
import * as pty from 'node-pty';
import type { Bubble, Model, Result, Role, SessionView, Size } from '../shared/types.ts';
import { ASK_GRACE, BubbleFeed, DONE_FOR } from './bubble.ts';
import type { Door } from './door.ts';
import { buildArgs, TOKEN_ENV } from './launch.ts';
import { assignLook, sameFolder } from './look.ts';
import { isShortId, isUuid } from './validate.ts';
import { describe, taskTitle, type AgentRow, type LiveGroup } from './status.ts';
import type { SessionRecord } from './store.ts';

const HIGH = 400_000;
const LOW = 100_000;
const FLUSH_VISIBLE = 16;
const FLUSH_HIDDEN = 250;
const WORK_GAP = 500;
const RECENT = 8;

interface Live {
  term: pty.IPty;
  chunks: string[];
  pending: number;
  timer: NodeJS.Timeout | null;
  unacked: number;
  paused: boolean;
  group: LiveGroup;
  text: string;
  since: number | null;
  titled: boolean;
  feed: BubbleFeed;
  /** Oturumdan en az bir hook olayı geldi mi; gelmediyse yedek balon gösterilir. */
  heard: boolean;
  sent: string;
  sentAt: number;
  sendTimer: NodeJS.Timeout | null;
  graceTimer: NodeJS.Timeout | null;
  doneTimer: NodeJS.Timeout | null;
}

export interface SessionDeps {
  claude: string;
  shell: string;
  env: Record<string, string>;
  records: SessionRecord[];
  save: (records: SessionRecord[]) => void;
  changed: () => void;
  data: (key: string, chunk: string) => void;
  reset: (key: string) => void;
  output: (key: string) => void;
  exited: (key: string) => void;
  notify: (key: string, folder: string, text: string) => void;
  door: Pick<Door, 'url' | 'issue' | 'revoke'>;
  bubble: (key: string, bubble: Bubble | null) => void;
  poll: () => void;
  /** Yalnızca testte verilir. */
  spawn?: typeof pty.spawn;
}

const isDir = (p: string): boolean => {
  try { return statSync(p).isDirectory(); } catch { return false; }
};
const fail = (error: string): Result => ({ ok: false, error });

const outsideKey = (r: AgentRow): string => `dis:${r.sessionId ?? r.pid}`;
const activity = (g: LiveGroup | undefined): SessionView['activity'] => (g === 'busy' || g === 'waiting' ? g : null);

/** Arayüzün gördüğü balon: olay akışı, yoksa durumdan üretilen yedek. İki kanal da bunu kullanır. */
function shownBubble(l: Live, name: string | null): Bubble | null {
  const own = l.feed.bubble;
  if (l.group === 'waiting') return own?.kind === 'ask' ? own : { kind: 'ask', text: l.text };
  if (own) return own;
  return !l.heard && l.group === 'busy' ? { kind: 'work', text: name ?? t('New session', 'Yeni oturum') } : null;
}

export class Sessions {
  private readonly live = new Map<string, Live>();
  private readonly closedText = new Map<string, string>();
  private external: AgentRow[] = [];
  /** Dış oturumun son görülen durumu; ilk görüşte bildirim gelmez. */
  private seen = new Map<string, { group: LiveGroup; since: number | null }>();
  /** Burada devam edecek dış oturumun süreci; orada /clear yazılınca kimlik değişse de izlenir. */
  private readonly outsidePid = new Map<string, number>();
  private visibleKey: string | null = null;
  private readonly d: SessionDeps;

  constructor(deps: SessionDeps) {
    this.d = deps;
    // Eski kayıtlarda görünüm yoktur; ilk açılışta verilir.
    const bare = deps.records.filter((r) => r.color === null || r.accessory === null);
    for (const r of bare) Object.assign(r, assignLook(r, deps.records.filter((o) => o !== r)));
    if (bare.length) this.persist();
  }

  get liveCount(): number { return this.live.size; }
  get outsideCount(): number { return this.external.length; }
  get activeCount(): number { return this.d.records.filter((r) => this.isActive(r.key)).length; }
  /** Kapatınca işi yarıda kalacak oturum. Bağlanılan arka plan oturumu kapatınca da sürer. */
  isActive(key: string): boolean {
    const l = this.live.get(key);
    const rec = this.record(key);
    if (!l || !rec || rec.attached) return false;
    // Kabuğun önünde başka program varsa komut sürüyordur. Windows bunu bildirmez; orada hep sorulur.
    if (rec.shell) return process.platform === 'win32' || path.basename(l.term.process) !== path.basename(this.d.shell);
    return l.group === 'busy' || l.group === 'waiting';
  }
  isShell(key: string): boolean { return this.record(key)?.shell === true; }
  pairKeys(pairId: string): string[] { return this.d.records.filter((r) => r.pairId === pairId && this.live.has(r.key)).map((r) => r.key); }

  views(): SessionView[] {
    const outside = new Map(this.external.map((r) => [r.sessionId, r]));
    const own = this.d.records.map((r): SessionView => {
      const l = this.live.get(r.key);
      // Kapalı kayıt başka yerde açıksa tek satır görünür; orada kapanınca aynı satırda "Devam et" çıkar.
      const row = l ? undefined : outside.get(r.sessionId);
      if (row) { outside.delete(r.sessionId); return { ...this.outsideView(row), key: r.key, place: 'adopted', color: r.color ?? 0, accessory: r.accessory }; }
      return {
        key: r.key, title: r.name ?? (r.shell ? 'Terminal' : t('New session', 'Yeni oturum')), folder: path.basename(r.cwd) || r.cwd, cwd: r.cwd,
        group: r.shell ? 'shell' : (l?.group ?? 'closed'), activity: activity(l?.group), place: r.attached ? 'attached' : 'own', statusText: r.shell ? t('open', 'açık') : l?.text ?? this.closedText.get(r.key) ?? t('closed', 'kapalı'), since: l?.since ?? null,
        pairId: r.pairId, role: r.role, model: r.model, color: r.color ?? 0, accessory: r.accessory, bubble: l ? shownBubble(l, r.name) : null,
      };
    });
    return [...own, ...[...outside.values()].map((r) => this.outsideView(r))];
  }

  private outsideView(r: AgentRow): SessionView {
    const { group, text } = describe(r);
    return {
      key: outsideKey(r), title: r.name ?? t('Untitled', 'Adsız'), folder: path.basename(r.cwd) || r.cwd, cwd: r.cwd,
      group: 'external', activity: activity(group), place: r.kind === 'background' && isShortId(r.id) ? 'background' : 'elsewhere', statusText: text,
      since: this.seen.get(outsideKey(r))?.since ?? null, pairId: null, role: null, model: null, color: 0, accessory: null, bubble: null,
    };
  }

  /** Son kullanılan proje klasörleri; yeni oturum yalnızca bunlarda seçicisiz açılabilir. */
  recent(): string[] {
    const all = [...this.d.records].sort((a, b) => b.lastOpened - a.lastOpened).map((r) => r.cwd).concat(this.external.map((r) => r.cwd));
    return all.filter((cwd, i) => all.findIndex((o) => sameFolder(o, cwd)) === i && isDir(cwd)).slice(0, RECENT);
  }

  /** Arka plan oturumuna terminal bağlar. Terminal kapanınca kayıt silinir, oturum arkada sürer. */
  attach(key: string, size: Size): Result {
    const row = this.external.find((r) => outsideKey(r) === key);
    if (!row || row.kind !== 'background' || !isShortId(row.id)) return fail(t('Cannot attach to this session.', 'Bu oturuma bağlanılamaz.'));
    const rec = this.fromRow(row, { attached: row.id });
    this.d.records.push(rec);
    const result = this.start(rec, size, false);
    if (!result.ok) { this.d.records.pop(); return result; }
    this.external = this.external.filter((r) => r !== row);
    // Bilinen durum taşınır; yoksa bekleyen soru "başlıyor" görünür ve ikinci kez bildirilir.
    const l = this.live.get(rec.key);
    if (l) Object.assign(l, describe(row), { since: this.seen.get(key)?.since ?? null });
    this.d.changed();
    this.d.poll();
    return result;
  }

  /** Başka terminalde açık oturumu listeye alır; orada kapanınca "Devam et" ile burada açılır. */
  adopt(key: string): Result {
    const row = this.external.find((r) => outsideKey(r) === key);
    if (!row || !isUuid(row.sessionId)) return fail(t('This session cannot be moved here.', 'Bu oturum buraya alınamaz.'));
    const old = this.d.records.find((r) => r.sessionId === row.sessionId);
    if (old) return { ok: true, key: old.key };
    const rec = this.fromRow(row, {});
    this.d.records.push(rec);
    if (row.pid !== null) this.outsidePid.set(rec.key, row.pid);
    this.persist();
    this.d.changed();
    return { ok: true, key: rec.key };
  }

  private fromRow(row: AgentRow, extra: Pick<SessionRecord, 'attached'>): SessionRecord {
    const key = randomUUID();
    const rec: SessionRecord = { key, sessionId: row.sessionId ?? key, cwd: row.cwd, name: row.name, lastOpened: Date.now(), pairId: null, role: null, model: null, color: null, accessory: null, ...extra };
    return Object.assign(rec, assignLook(rec, this.d.records));
  }

  create(cwd: string, size: Size, extra?: { pairId: string; role: Role; model: Model }): Result {
    if (!isDir(cwd)) return fail(t('Folder not found.', 'Klasör bulunamadı.'));
    const id = randomUUID();
    const rec: SessionRecord = {
      key: id, sessionId: id, cwd, name: null, lastOpened: Date.now(),
      pairId: extra?.pairId ?? null, role: extra?.role ?? null, model: extra?.model ?? null, color: null, accessory: null,
    };
    Object.assign(rec, assignLook(rec, this.d.records));
    this.d.records.push(rec);
    const result = this.start(rec, size, false);
    if (!result.ok) this.d.records.pop();
    return result;
  }

  openShell(cwd: string, size: Size): Result {
    if (!isDir(cwd)) return fail(t('Folder not found.', 'Klasör bulunamadı.'));
    const id = randomUUID();
    const rec: SessionRecord = { key: id, sessionId: id, cwd, name: null, lastOpened: Date.now(), pairId: null, role: null, model: null, color: null, accessory: null, shell: true };
    Object.assign(rec, assignLook(rec, this.d.records));
    this.d.records.push(rec);
    const result = this.start(rec, size, false);
    if (!result.ok) this.d.records.pop();
    return result;
  }

  resume(key: string, size: Size): Result {
    const rec = this.record(key);
    if (!rec || this.live.has(key)) return fail(t('This session cannot be resumed.', 'Oturum devam ettirilemez.'));
    if (this.external.some((r) => r.sessionId === rec.sessionId)) return fail(t('This session is open elsewhere. Close it there first.', 'Bu oturum başka bir yerde açık. Önce orada kapat.'));
    return this.start(rec, size, true);
  }

  /** Konuşması bulunamayan oturum için aynı klasörde ve rolde temiz başlangıç. */
  restart(key: string, size: Size): Result {
    const rec = this.record(key);
    if (!rec || this.live.has(key)) return fail(t('This session cannot be restarted.', 'Oturum yeniden başlatılamaz.'));
    const old = rec.sessionId;
    rec.sessionId = randomUUID();
    const result = this.start(rec, size, false);
    if (!result.ok) rec.sessionId = old;
    return result;
  }

  close(key: string): void { this.live.get(key)?.term.kill(); }

  remove(key: string): void {
    if (this.live.has(key)) return;
    const i = this.d.records.findIndex((r) => r.key === key);
    if (i < 0) return;
    this.d.records.splice(i, 1);
    this.closedText.delete(key);
    this.outsidePid.delete(key);
    this.persist();
    this.d.changed();
  }

  /** Renk projeyi gösterir: aynı klasördeki bütün oturumlarda birlikte değişir. */
  setColor(key: string, color: number): Result {
    const rec = this.record(key);
    if (!rec) return fail(t('Session not found.', 'Oturum bulunamadı.'));
    for (const r of this.d.records) if (sameFolder(r.cwd, rec.cwd)) r.color = color;
    this.persist();
    this.d.changed();
    return { ok: true };
  }

  write(key: string, data: string): void { this.live.get(key)?.term.write(data); }

  resize(key: string, size: Size): void {
    const l = this.live.get(key);
    if (l && (l.term.cols !== size.cols || l.term.rows !== size.rows)) l.term.resize(size.cols, size.rows);
  }

  ack(key: string, count: number): void {
    const l = this.live.get(key);
    if (!l) return;
    l.unacked = Math.max(0, l.unacked - count);
    if (l.paused && l.unacked + l.pending < LOW) { l.paused = false; l.term.resume(); }
  }

  /** Görünmeyen terminalin çıktısı seyrek gönderilir. Pencere gizliyse null verilir. */
  setVisible(key: string | null): void {
    this.visibleKey = key;
    if (key) this.flush(key);
  }

  /** null: durum okunamadı; terminaller sürer, durumlar bilinmiyor olur. */
  apply(rows: AgentRow[] | null): void {
    const rest = new Set(rows ?? []);
    let dirty = false;
    for (const rec of this.d.records) {
      const l = this.live.get(rec.key);
      if (!l || rec.shell) continue;
      const row = [...rest].find((r) => (rec.attached ? r.id === rec.attached : r.pid === l.term.pid)) ?? [...rest].find((r) => r.sessionId === rec.sessionId && r.kind === 'interactive');
      if (row) rest.delete(row);
      const next = describe(row);
      if (row && isUuid(row.sessionId) && row.sessionId !== rec.sessionId) { rec.sessionId = row.sessionId; dirty = true; }
      if (!l.titled && !rec.name && row?.name) { rec.name = row.name; dirty = true; }
      l.feed.onGroup(next.group, Date.now());
      const before = l.group;
      const text = l.text;
      if (before !== next.group) l.since = Date.now();
      l.group = next.group;
      l.text = next.text;
      this.send(rec.key);
      const asks = next.group === 'waiting' && (before !== 'waiting' || text !== next.text);
      const done = next.group === 'idle' && before === 'busy';
      if (asks || done) this.d.notify(rec.key, path.basename(rec.cwd) || rec.cwd, done ? t('finished its work', 'işini bitirdi') : next.text);
    }
    // Süreci olmayan satır eski bir arka plan kaydıdır; hiçbir yerde açık değil, listeye girmez.
    if (rows) {
      this.external = [...rest].filter((r) => r.pid !== null);
      if (this.watchOutside()) dirty = true;
    }
    if (dirty) this.persist();
    this.d.changed();
  }

  /** Dış oturumların geçişlerini izler. true: bir kaydın kimliği değişti. */
  private watchOutside(): boolean {
    let dirty = false;
    for (const rec of this.d.records) {
      if (this.live.has(rec.key)) continue;
      const pid = this.outsidePid.get(rec.key);
      const row = this.external.find((r) => r.sessionId === rec.sessionId) ?? this.external.find((r) => r.pid === pid && r.cwd === rec.cwd);
      if (!row || row.pid === null) { this.outsidePid.delete(rec.key); continue; }
      this.outsidePid.set(rec.key, row.pid);
      if (isUuid(row.sessionId) && row.sessionId !== rec.sessionId) { rec.sessionId = row.sessionId; dirty = true; }
      if (row.name && row.name !== rec.name) { rec.name = row.name; dirty = true; }
    }
    const next: typeof this.seen = new Map();
    for (const r of this.external) {
      const key = outsideKey(r);
      const { group, text } = describe(r);
      const before = this.seen.get(key);
      next.set(key, before?.group === group ? before : { group, since: before ? Date.now() : null });
      if (before && before.group !== 'waiting' && group === 'waiting') {
        this.d.notify(this.d.records.find((o) => o.sessionId === r.sessionId)?.key ?? key, path.basename(r.cwd) || r.cwd, text);
      }
    }
    this.seen = next;
    return dirty;
  }

  hook(key: string, event: unknown): void {
    const l = this.live.get(key);
    if (!l) return;
    l.heard = true;
    const { poll } = l.feed.accept(event, Date.now());
    if (poll) {
      this.d.poll();
      const kind = l.feed.bubble?.kind;
      // Soru 2 saniyeden kısa sürede yanıtlanırsa hiçbir okuma "bekliyor" görmez; süre dolunca bir kez daha okunur.
      if (kind === 'ask') {
        if (l.graceTimer) clearTimeout(l.graceTimer);
        l.graceTimer = setTimeout(() => this.d.poll(), ASK_GRACE + 200);
      }
      if (kind === 'done') {
        if (l.doneTimer) clearTimeout(l.doneTimer);
        l.doneTimer = setTimeout(() => { if (l.feed.expire(Date.now())) this.send(key); }, DONE_FOR);
      }
    }
    this.send(key);
  }

  private send(key: string): void {
    const l = this.live.get(key);
    if (!l) return;
    const bubble = shownBubble(l, this.record(key)?.name ?? null);
    const text = JSON.stringify(bubble);
    if (text === l.sent) return;
    const wait = l.sentAt + WORK_GAP - Date.now();
    // Akan metin sık değişir; soru, bitiş ve silme bekletilmez.
    if (bubble?.kind === 'work' && wait > 0) {
      l.sendTimer ??= setTimeout(() => { l.sendTimer = null; this.send(key); }, wait);
      return;
    }
    l.sent = text;
    l.sentAt = Date.now();
    this.d.bubble(key, bubble);
  }

  killAll(): void { for (const l of this.live.values()) l.term.kill(); }

  private record(key: string): SessionRecord | undefined { return this.d.records.find((r) => r.key === key); }
  private persist(): void { this.d.save(this.d.records.filter((r) => !r.attached && !r.shell)); }

  private start(rec: SessionRecord, size: Size, resume: boolean): Result {
    if (!isDir(rec.cwd)) return fail(t(`Folder not found: ${rec.cwd}`, `Klasör bulunamadı: ${rec.cwd}`));
    let term: pty.IPty;
    // Bağlanılan oturum başka süreçte çalışır; hook ve anahtar verilmez.
    const url = rec.attached || rec.shell ? null : this.d.door.url;
    const env = { ...this.d.env, ...(url ? { [TOKEN_ENV]: this.d.door.issue(rec.key) } : {}) } as Record<string, string>;
    const [file, args] = rec.shell ? [this.d.shell, process.platform === 'win32' ? [] : ['-l']] : [this.d.claude, buildArgs(rec, path.basename(rec.cwd), resume, url)];
    // Finder'dan açılan uygulamada dil ayarı yoktur; kabukta Türkçe harfler bozulmasın.
    if (rec.shell && process.platform !== 'win32' && !env['LANG'] && !env['LC_ALL']) env['LANG'] = 'en_US.UTF-8';
    try {
      // useConptyDll: RunAsNode kapalıyken child_process.fork kullanan kapatma yolunu atlar.
      term = (this.d.spawn ?? pty.spawn)(file, args, {
        name: 'xterm-256color', cols: size.cols, rows: size.rows, cwd: rec.cwd, env, useConptyDll: true,
      });
    } catch (err) {
      this.d.door.revoke(rec.key);
      console.error('Could not open terminal:', err);
      return fail(rec.shell ? t('Could not start the terminal.', 'Terminal başlatılamadı.') : t('Could not start Claude Code.', 'Claude Code başlatılamadı.'));
    }
    const l: Live = { term, chunks: [], pending: 0, timer: null, unacked: 0, paused: false, group: 'unknown', text: t('starting', 'başlıyor'), since: Date.now(), titled: false, feed: new BubbleFeed(), heard: false, sent: 'null', sentAt: 0, sendTimer: null, graceTimer: null, doneTimer: null };
    this.live.set(rec.key, l);
    this.closedText.delete(rec.key);
    this.d.reset(rec.key);
    term.onData((chunk) => {
      l.chunks.push(chunk);
      l.pending += chunk.length;
      const title = chunk.includes('\x1b]') ? taskTitle(chunk) : null;
      if (title) {
        l.titled = true;
        if (title !== rec.name) { rec.name = title; this.persist(); this.d.changed(); }
      }
      if (!l.paused && l.unacked + l.pending > HIGH) { l.paused = true; term.pause(); }
      l.timer ??= setTimeout(() => this.flush(rec.key), this.visibleKey === rec.key ? FLUSH_VISIBLE : FLUSH_HIDDEN);
      this.d.output(rec.key);
    });
    term.onExit(({ exitCode }) => {
      this.flush(rec.key);
      this.live.delete(rec.key);
      for (const t of [l.sendTimer, l.graceTimer, l.doneTimer]) if (t) clearTimeout(t);
      this.d.door.revoke(rec.key);
      if (rec.attached || rec.shell) this.d.records.splice(this.d.records.indexOf(rec), 1);
      else this.closedText.set(rec.key, resume && exitCode !== 0 && Date.now() - rec.lastOpened < 15_000 ? t('could not resume', 'devam edilemedi') : t('closed', 'kapalı'));
      this.d.exited(rec.key);
      this.d.changed();
    });
    rec.lastOpened = Date.now();
    this.persist();
    this.d.changed();
    return { ok: true, key: rec.key };
  }

  private flush(key: string): void {
    const l = this.live.get(key);
    if (!l) return;
    if (l.timer) { clearTimeout(l.timer); l.timer = null; }
    if (l.pending === 0) return;
    const chunk = l.chunks.join('');
    l.chunks = [];
    l.pending = 0;
    l.unacked += chunk.length;
    this.d.data(key, chunk);
  }
}
