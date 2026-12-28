export interface PollerDeps {
  poll: () => Promise<void>;
  /** Yedek okuma aralığı; null ise yedek okuma yapılmaz. */
  idleInterval: () => number | null;
}

export const MIN_GAP = 2000;
export const QUIET = 1500;
export const SUSTAINED = 800;
const ECHO = 150;

interface Flow { start: number; lastData: number; lastInput: number; asked: boolean; acted: boolean; timer: NodeJS.Timeout | null }

/** Durum okuma pahalıdır (~0,2 sn işlemci); yalnızca terminal hareketi değişince yapılır. */
export class Poller {
  private last = -Infinity;
  private running = false;
  private again = false;
  private stopped = false;
  private timer: NodeJS.Timeout | null = null;
  private due = Infinity;
  private readonly flow = new Map<string, Flow>();
  private readonly deps: PollerDeps;

  constructor(deps: PollerDeps) { this.deps = deps; }

  /** Enter, Esc ve Ctrl+C durumu değiştirebilir; diğer tuşların yankısı sayılmaz. */
  onInput(key: string, data: string): void {
    const e = this.entry(key);
    if (/^[\r\x1b\x03]$/.test(data)) e.acted = true;
    else e.lastInput = Date.now();
  }

  onOutput(key: string): void {
    const now = Date.now();
    const e = this.entry(key);
    if (now - e.lastInput < ECHO) return;
    e.lastData = now;
    // Boştaki durum satırının tek seferlik çizimi okuma başlatmaz; çıktının sürmesi gerekir.
    if (e.timer) {
      if (!e.asked && now - e.start >= SUSTAINED) { e.asked = true; this.request(); }
      return;
    }
    e.start = now;
    const check = (): void => {
      const left = QUIET - (Date.now() - e.lastData);
      if (left > 0) { e.timer = setTimeout(check, left); return; }
      e.timer = null;
      if (e.asked || e.acted) this.request();
      e.asked = e.acted = false;
    };
    e.timer = setTimeout(check, QUIET);
  }

  forget(key: string): void {
    const e = this.flow.get(key);
    if (e?.timer) clearTimeout(e.timer);
    this.flow.delete(key);
  }

  request(): void {
    if (this.stopped) return;
    if (this.running) { this.again = true; return; }
    this.arm(Math.max(0, MIN_GAP - (Date.now() - this.last)));
  }

  /** Aralık koşulları değişince (pencere gizlendi, oturum açıldı) yedek zamanlayıcıyı yeniler. */
  refresh(): void {
    if (this.stopped || this.running) return;
    const idle = this.deps.idleInterval();
    if (idle !== null) this.arm(Math.max(0, idle - (Date.now() - this.last)));
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    for (const key of [...this.flow.keys()]) this.forget(key);
  }

  private entry(key: string): Flow {
    let e = this.flow.get(key);
    if (!e) this.flow.set(key, (e = { start: 0, lastData: 0, lastInput: -Infinity, asked: false, acted: false, timer: null }));
    return e;
  }

  private arm(delay: number): void {
    const at = Date.now() + delay;
    if (this.timer && this.due <= at) return;
    if (this.timer) clearTimeout(this.timer);
    this.due = at;
    this.timer = setTimeout(() => void this.run(), delay);
  }

  private async run(): Promise<void> {
    this.timer = null;
    this.due = Infinity;
    this.running = true;
    this.last = Date.now();
    try { await this.deps.poll(); } finally {
      this.running = false;
      if (this.again) { this.again = false; this.request(); } else this.refresh();
    }
  }
}
