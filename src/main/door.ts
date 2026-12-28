import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const MAX_BODY = 2 * 1024 * 1024;
const PATH = '/olay';
const hash = (v: string): Buffer => createHash('sha256').update(v).digest();

/** Claude Code hook olaylarını alan, yalnızca bu bilgisayara açık tek yönlü kapı. */
export class Door {
  private server: Server | null = null;
  private host = '';
  private readonly keys = new Map<string, Buffer>();
  private readonly onEvent: (key: string, event: unknown) => void;

  constructor(onEvent: (key: string, event: unknown) => void) { this.onEvent = onEvent; }

  get url(): string | null { return this.host ? `http://${this.host}${PATH}` : null; }

  /** false: port açılamadı; uygulama balonsuz çalışır. */
  start(): Promise<boolean> {
    const server = createServer({ headersTimeout: 2000, requestTimeout: 2000, connectionsCheckingInterval: 1000 }, (req, res) => this.handle(req, res));
    server.maxConnections = 64;
    return new Promise((resolve) => {
      // Dinlemeye başladıktan sonraki hata da yakalanır; yoksa ana süreç çöker.
      server.on('error', () => resolve(false));
      server.listen(0, '127.0.0.1', () => {
        this.server = server;
        this.host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
        resolve(true);
      });
    });
  }

  /** Oturuma özel anahtar üretir; eskisi geçersiz olur. */
  issue(key: string): string {
    const token = randomBytes(32).toString('hex');
    this.keys.set(key, hash(token));
    return token;
  }

  revoke(key: string): void { this.keys.delete(key); }

  stop(): void {
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
    this.host = '';
    this.keys.clear();
  }

  private owner(header: string | undefined): string | null {
    const token = /^Bearer ([0-9a-f]{64})$/.exec(header ?? '')?.[1];
    if (!token) return null;
    const given = hash(token);
    for (const [key, known] of this.keys) if (timingSafeEqual(given, known)) return key;
    return null;
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    req.on('error', () => {});
    const h = req.headers;
    const allowed = req.method === 'POST' && req.url === PATH && h.host === this.host && h.origin === undefined
      && h['content-type']?.split(';')[0]?.trim() === 'application/json';
    const key = allowed ? this.owner(h.authorization) : null;
    // Bağlantı yeniden kullanılmaz: boşta kapanan soket Claude'da "hook error" satırı üretirdi.
    if (key === null) { res.writeHead(404, { Connection: 'close' }).end(); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); else chunks.length = 0; });
    req.on('end', () => {
      // Önce yanıt: Claude bu isteği bekler.
      res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' }).end('{}');
      if (size > MAX_BODY) return;
      setImmediate(() => {
        try { this.onEvent(key, JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown); }
        catch { console.error('Could not process event'); }
      });
    });
  }
}
