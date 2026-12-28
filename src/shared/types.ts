export type Group = 'waiting' | 'busy' | 'idle' | 'unknown' | 'shell' | 'external' | 'closed';
export type Role = 'idea' | 'build';
export type Model = 'opus' | 'sonnet' | 'haiku' | 'fable';
export type Accessory = 'headphones' | 'scarf' | 'glasses' | 'bowtie' | 'cap' | 'flower' | 'beret' | 'helmet';

/**
 * own: uygulamanın oturumu. attached: arka plan oturumuna bağlı terminal; kapatınca oturum sürer.
 * background: bağlanılabilir arka plan oturumu. elsewhere: başka terminalde açık. adopted: orada kapanınca burada devam edecek.
 */
export type Place = 'own' | 'attached' | 'background' | 'elsewhere' | 'adopted';

export interface SessionView {
  key: string;
  title: string;
  folder: string;
  cwd: string;
  group: Group;
  statusText: string;
  /** Çalışıyor mu, bekliyor mu; dış oturumda grup bunu söylemez. */
  activity: 'waiting' | 'busy' | null;
  place: Place;
  since: number | null;
  pairId: string | null;
  role: Role | null;
  model: Model | null;
  color: number;
  accessory: Accessory | null;
  bubble: Bubble | null;
}

export interface Bubble { kind: 'work' | 'ask' | 'done'; text: string }
export interface Size { cols: number; rows: number }
export type Result = { ok: true; key?: string } | { ok: false; error: string };

export interface PanelApi {
  list(): Promise<SessionView[]>;
  recent(): Promise<string[]>;
  /** cwd yalnızca recent() listesinden olabilir; yoksa klasör seçici açılır. */
  create(size: Size, cwd?: string): Promise<Result>;
  /** Claude'suz düz terminal; cwd kuralı create ile aynıdır. */
  openShell(size: Size, cwd?: string): Promise<Result>;
  attach(key: string, size: Size): Promise<Result>;
  adopt(key: string): Promise<Result>;
  createPair(size: Size, idea: Model, build: Model): Promise<Result>;
  resume(key: string, size: Size): Promise<Result>;
  restart(key: string, size: Size): Promise<Result>;
  close(key: string): Promise<Result>;
  closePair(pairId: string): Promise<Result>;
  remove(key: string): Promise<Result>;
  setColor(key: string, color: number): Promise<Result>;
  select(key: string | null): void;
  write(key: string, data: string): void;
  resize(key: string, size: Size): void;
  ack(key: string, count: number): void;
  onSessions(cb: (list: SessionView[]) => void): void;
  onData(cb: (key: string, data: string) => void): void;
  onReset(cb: (key: string) => void): void;
  onSelect(cb: (key: string) => void): void;
  onBubble(cb: (key: string, bubble: Bubble | null) => void): void;
}
