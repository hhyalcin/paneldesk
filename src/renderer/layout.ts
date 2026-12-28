import type { SessionView } from '../shared/types.ts';

export type Room = 'small' | 'medium' | 'large';
export interface Place { spot: 'desk' | 'wait' | 'lounge' | 'window'; hall: number; index: number }
export interface Plan {
  room: Room;
  halls: number;
  desks: Map<string, { hall: number; index: number }>;
  places: Map<string, Place>;
  moreWaiting: number;
  moreOutside: number;
}

const HALL = 12;
const QUEUE = 4;
const WINDOW = 3;

export interface Rect { x: number; y: number; w: number; h: number }

/** Yazılar öncelik sırasıyla yer ister; dolu yere yazı konmaz. */
export class Board {
  private readonly taken: Rect[] = [];
  add(r: Rect): void { this.taken.push(r); }
  claim(r: Rect): boolean {
    if (this.taken.some((t) => r.x < t.x + t.w && t.x < r.x + r.w && r.y < t.y + t.h && t.y < r.y + r.h)) return false;
    this.add(r);
    return true;
  }
}

/** Kim nerede durur. Masalar oturum kapanana dek sabit kalır. */
export class Seating {
  private readonly taken = new Map<string, number>();

  update(list: SessionView[]): Plan {
    const seated = list.filter((v) => v.group !== 'closed' && v.group !== 'external' && v.group !== 'shell');
    const keys = new Set(seated.map((v) => v.key));
    for (const key of this.taken.keys()) if (!keys.has(key)) this.taken.delete(key);
    for (const v of seated) if (!this.taken.has(v.key)) this.taken.set(v.key, this.pick(v, seated));

    const last = Math.max(-1, ...this.taken.values());
    const desks = new Map([...this.taken].map(([key, i]) => [key, { hall: Math.floor(i / HALL), index: i % HALL }]));
    const places = new Map<string, Place>([...desks].map(([key, d]) => [key, { spot: 'desk', ...d }]));
    const move = (spot: Place['spot'], group: SessionView[], max: number) =>
      group.slice(0, max).forEach((v, index) => places.set(v.key, { spot, hall: 0, index }));

    const waiting = seated.filter((v) => v.group === 'waiting').sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity));
    // Çalışmayan dış oturum ofiste yer kaplamaz, yalnızca listededir.
    const outside = list.filter((v) => v.group === 'external' && v.activity !== null);
    move('wait', waiting, QUEUE);
    move('lounge', seated.filter((v) => v.group === 'idle'), QUEUE);
    move('window', outside, WINDOW);

    return {
      room: last < 4 ? 'small' : last < 8 ? 'medium' : 'large',
      halls: Math.max(1, Math.ceil((last + 1) / HALL)),
      desks,
      places,
      moreWaiting: Math.max(0, waiting.length - QUEUE),
      moreOutside: Math.max(0, outside.length - WINDOW),
    };
  }

  private pick(v: SessionView, seated: SessionView[]): number {
    const used = new Set(this.taken.values());
    const free = (i: number): boolean => i >= 0 && !used.has(i);
    const first = (ok: (i: number) => boolean): number => { let i = 0; while (!ok(i)) i++; return i; };
    const desksOf = (match: (o: SessionView) => boolean): number[] =>
      seated.filter((o) => o.key !== v.key && match(o)).map((o) => this.taken.get(o.key)).filter((i): i is number => i !== undefined);

    if (v.pairId !== null) {
      const mate = desksOf((o) => o.pairId === v.pairId)[0];
      if (mate !== undefined && free(mate ^ 1)) return mate ^ 1;
      // Eşi henüz oturmadıysa yan masası da boş olan bir yer seçilir.
      if (mate === undefined) return first((i) => free(i) && free(i ^ 1));
    }
    // Windows'ta klasör adı büyük/küçük harfe duyarsızdır.
    const near = desksOf((o) => o.cwd.toLowerCase() === v.cwd.toLowerCase()).flatMap((i) => [i ^ 1, i + 2, i - 2]);
    return near.find(free) ?? first(free);
  }
}
