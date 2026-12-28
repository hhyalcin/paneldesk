import { t } from './i18n.ts';
import type { Bubble, Group, SessionView } from '../shared/types.ts';
import { Board, Seating, type Place, type Rect, type Plan } from './layout.ts';
import { ROOMS, type Point, type RoomMap } from './rooms.ts';
import { cells, PALETTE, type Pose } from './sprite.ts';

const FRAME_MS = 250;
const WALK_MS = 900;
const TYPING_MS = 1500;
const MIN_SPRITE = 20;
/** Bunun altında balonlar yüzleri kapatır; kısaltılır. */
const COMPACT_BELOW = 0.8;
/** Kısaltılmış balonun boyutu. */
const ICON = { w: 28, h: 24 };
/** İki komşu masa arasında yazıya kalan genişlik (oda ölçüsünde). */
const TEXT_ROOM = 94;
const RANK: Partial<Record<Group, number>> = { waiting: 0, busy: 1, unknown: 1, idle: 2, external: 3 };

interface Actor {
  view: SessionView;
  place: Place;
  el: HTMLElement;
  button: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  tag: HTMLElement;
  bubble: HTMLElement;
  /** Masadakinin adı masada yazar, diğerlerininki ayaklarının altında. */
  sign: HTMLElement | null;
  walkUntil: number;
  drawn: string;
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = cls;
  parent.append(el);
  return el;
}

/** Karakterin gerçek durumuna göre duruşu; ofis ve terminal sahnesi ortak kullanır. */
function poseOf(view: SessionView, typing: boolean): Pose {
  if (view.group === 'waiting') return 'wave';
  if (view.group === 'idle') return 'cup';
  return view.group === 'busy' && typing ? 'type' : 'still';
}

const label = (v: SessionView): string => (v.role ? `${v.folder} · ${v.role === 'idea' ? t('Idea', 'Fikir') : t('Build', 'Uygulama')}` : v.folder);

/** Sanal ofis: oturumları gerçek durumlarıyla karakter olarak gösterir. */
export class Office {
  private readonly root: HTMLElement;
  private readonly open: (key: string) => void;
  private readonly stage: HTMLElement;
  private readonly rooms: HTMLElement;
  private readonly actorLayer: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly seating = new Seating();
  private readonly actors = new Map<string, Actor>();
  private readonly outputs = new Map<string, number>();
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private screens: { key: string; canvas: HTMLCanvasElement; quad: Point[] }[] = [];
  private notes: { el: HTMLElement; at: [number, number] }[] = [];
  private list: SessionView[] = [];
  private map: RoomMap = ROOMS.small;
  private scale = 1;
  private started = false;
  private built = '';
  private shown = false;
  private scene: { canvas: HTMLCanvasElement; key: string | null; drawn: string } | null = null;
  private timer = 0;
  private frame: 0 | 1 = 0;

  constructor(root: HTMLElement, open: (key: string) => void) {
    this.root = root;
    this.open = open;
    this.stage = node('div', 'stage', root);
    this.rooms = node('div', 'layer', this.stage);
    this.actorLayer = node('div', 'layer', this.stage);
    this.overlay = node('div', 'layer', this.stage);
    // Çizim kaydırma çubuğunu değiştirebilir; aynı karede yeniden ölçmek döngü uyarısı üretir.
    new ResizeObserver(() => requestAnimationFrame(() => this.render(false))).observe(root);
    document.addEventListener('visibilitychange', () => this.kick());
    this.calm.addEventListener('change', () => this.render(false));
  }

  setSessions(list: SessionView[]): void {
    this.list = list;
    this.render(this.started);
    this.started = true;
  }

  setBubble(key: string, bubble: Bubble | null): void {
    const actor = this.actors.get(key);
    this.list = this.list.map((v) => (v.key === key ? { ...v, bubble } : v));
    if (!actor) return;
    actor.view = { ...actor.view, bubble };
    this.describe(actor);
    this.declutter();
  }

  output(key: string): void {
    this.outputs.set(key, Date.now());
    this.kick();
  }

  /** Seçili terminalin üstündeki karakter; ofis gizliyken de çizilir. */
  watch(canvas: HTMLCanvasElement, key: string | null): void {
    this.scene = { canvas, key, drawn: this.scene?.drawn ?? '' };
    this.paint();
    this.kick();
  }

  private moving(): boolean {
    return !document.hidden && !this.calm.matches;
  }

  /** Zamanlayıcı yalnızca gerekirken kurulur. */
  private kick(): void {
    if (!this.timer && this.moving()) this.timer = window.setTimeout(() => this.tick(), FRAME_MS);
  }

  private tick(): void {
    this.timer = 0;
    if (!this.moving()) return;
    this.frame = this.frame ? 0 : 1;
    if (this.paint()) this.kick();
  }

  private pose(a: Actor, now: number): Pose {
    if (!this.calm.matches && now < a.walkUntil) return 'walk';
    // Sıraya veya mola köşesine sığmayan masasında durur.
    if (a.place.spot === 'desk' && a.view.group !== 'busy') return 'still';
    return poseOf(a.view, this.typing(a.view.key, now));
  }

  private typing(key: string, now: number): boolean {
    return now - (this.outputs.get(key) ?? 0) < TYPING_MS;
  }

  /** true: hâlâ hareket eden bir şey var. */
  private paint(): boolean {
    const now = Date.now();
    let alive = false;
    const scene = this.scene;
    const view = scene && this.list.find((v) => v.key === scene.key);
    if (scene && view) alive = this.draw(scene, view, poseOf(view, this.typing(view.key, now)));
    if (!this.shown) return alive;
    for (const a of this.actors.values()) alive = this.draw(a, a.view, this.pose(a, now)) || alive;
    for (const s of this.screens) this.paintScreen(s, now);
    return alive;
  }

  /** true: bu duruş hareketli. */
  private draw(to: { canvas: HTMLCanvasElement; drawn: string }, view: SessionView, pose: Pose): boolean {
    const moves = pose === 'walk' || pose === 'type' || pose === 'wave';
    const frame = moves && !this.calm.matches ? this.frame : 0;
    const look = `${view.color} ${view.accessory} ${pose} ${frame}`;
    if (look === to.drawn) return moves;
    to.drawn = look;
    const g = to.canvas.getContext('2d')!;
    g.clearRect(0, 0, 16, 12);
    for (const [x, y, w, h, fill] of cells(view.color, view.accessory, pose, frame)) { g.fillStyle = fill; g.fillRect(x, y, w, h); }
    return moves;
  }

  private paintScreen(s: Office['screens'][number], now: number): void {
    const g = s.canvas.getContext('2d')!;
    const [tl, tr, br, bl] = s.quad as [Point, Point, Point, Point];
    g.clearRect(0, 0, s.canvas.width, s.canvas.height);
    g.fillStyle = '#1d3247';
    g.beginPath();
    g.moveTo(...tl); g.lineTo(...tr); g.lineTo(...br); g.lineTo(...bl);
    g.fill();
    const actor = this.actors.get(s.key);
    if (!actor) return;
    const step = this.typing(s.key, now) && !this.calm.matches ? Math.floor(now / FRAME_MS) : 0;
    g.strokeStyle = PALETTE[actor.view.color] ?? '#ffffff';
    g.lineWidth = 2;
    const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    [0.25, 0.5, 0.75].forEach((t, j) => {
      const from = mix(mix(tl, bl, t), mix(tr, br, t), 0.1);
      const to = mix(mix(tl, bl, t), mix(tr, br, t), 0.35 + 0.55 * (((step + j * 2) % 4) / 3));
      g.beginPath(); g.moveTo(...from); g.lineTo(...to); g.stroke();
    });
  }

  private at(point: Point, hall: number): [number, number] {
    return [Math.round(point[0] * this.scale), Math.round((point[1] + hall * this.map.height) * this.scale)];
  }

  private spot(place: Place): [number, number] {
    const map = this.map;
    const point = place.spot === 'desk' ? map.desks[place.index]!.seat : (map[place.spot][place.index] ?? map.door);
    return this.at(point, place.hall);
  }

  private render(animate: boolean): void {
    this.shown = this.root.clientWidth > 0;
    if (!this.shown) { this.paint(); this.kick(); return; }
    const plan = this.seating.update(this.list);
    this.map = ROOMS[plan.room];
    // clientWidth yukarı yuvarlanabilir; 1 piksel pay olmazsa kaydırma çubuğu çıkar.
    const fit = Math.min((this.root.clientWidth - 1) / this.map.width, (this.root.clientHeight - 1) / this.map.height);
    this.scale = Math.max(MIN_SPRITE / this.map.sprite, fit);
    this.stage.style.width = `${Math.floor(this.map.width * this.scale)}px`;
    this.stage.style.height = `${Math.floor(this.map.height * plan.halls * this.scale)}px`;
    this.stage.style.setProperty('--text', `${Math.max(80, Math.round(TEXT_ROOM * this.scale))}px`);
    this.stage.classList.toggle('still', !animate || this.calm.matches);
    this.buildRooms(plan);
    this.placeActors(plan, animate && !this.calm.matches);
    this.buildOverlay(plan);
    this.declutter();
    this.paint();
    this.kick();
  }

  private buildRooms(plan: Plan): void {
    const x = this.scale * devicePixelRatio > 1.1 ? 2 : 1;
    const key = `${plan.room} ${plan.halls} ${x}`;
    if (key !== this.built) this.loadRooms(plan, x);
    this.built = key;
    // Boyut değişince resimler yeniden yüklenmez; sınır sürüklenirken titreme olmaz.
    [...this.rooms.children].forEach((el, i) => {
      const img = el as HTMLImageElement;
      img.style.top = `${Math.round(Math.floor(i / 2) * this.map.height * this.scale)}px`;
      img.style.width = `${Math.floor(this.map.width * this.scale)}px`;
    });
  }

  private loadRooms(plan: Plan, x: 1 | 2): void {
    this.rooms.replaceChildren();
    for (let hall = 0; hall < plan.halls; hall++) for (const layer of ['back', 'front']) {
      const img = node('img', `room ${layer}`, this.rooms);
      img.alt = '';
      // Resim yüklenemezse zemin rengi görünür.
      img.addEventListener('error', () => { img.hidden = true; this.stage.classList.add('bare'); });
      img.src = `office/${plan.room}-${layer}@${x}x.webp`;
    }
  }

  private placeActors(plan: Plan, animate: boolean): void {
    const now = Date.now();
    const byKey = new Map(this.list.map((v) => [v.key, v]));
    for (const [key, a] of this.actors) {
      if (plan.places.has(key)) continue;
      this.actors.delete(key);
      this.outputs.delete(key);
      a.bubble.remove();
      if (!animate) { a.el.remove(); continue; }
      a.button.disabled = true;
      a.tag.remove();
      this.move(a.el, this.at(this.map.door, 0));
      window.setTimeout(() => a.el.remove(), WALK_MS);
    }
    for (const [key, place] of plan.places) {
      const view = byKey.get(key)!;
      let a = this.actors.get(key);
      const target = this.spot(place);
      if (!a) {
        a = this.create(view, place);
        this.actors.set(key, a);
        // Uygulama dışındaki oturum ofise yürüyerek girmez.
        if (animate && place.spot !== 'window') {
          this.move(a.el, this.at(this.map.door, 0));
          this.move(a.bubble, this.at(this.map.door, 0));
          void a.el.offsetWidth; // başlangıç noktası uygulanmadan geçiş başlamaz
          a.walkUntil = now + WALK_MS;
        }
      } else if (animate && (a.place.spot !== place.spot || a.place.index !== place.index || a.place.hall !== place.hall)) {
        a.walkUntil = now + WALK_MS;
      }
      a.view = view;
      a.place = place;
      this.move(a.el, target);
      // Masadaki karakter ön katmanın arkasında, ayaktakiler önünde ve aşağıdaki önde kalır.
      a.el.style.zIndex = place.spot === 'desk' ? '1' : String(3 + Math.round(target[1]));
      const width = Math.round(this.map.sprite * this.scale);
      a.button.style.width = `${width}px`;
      a.button.style.height = `${Math.round(width * 0.75)}px`;
      a.tag.textContent = place.spot === 'desk' ? '' : label(view);
      a.tag.hidden = place.spot === 'desk';
      this.describe(a);
    }
  }

  private create(view: SessionView, place: Place): Actor {
    const el = node('div', 'actor', this.actorLayer);
    const button = node('button', 'char', el);
    button.type = 'button';
    const canvas = node('canvas', '', button);
    canvas.width = 16;
    canvas.height = 12;
    const tag = node('span', 'tag', el);
    tag.setAttribute('aria-hidden', 'true');
    const bubble = node('div', 'bubble', this.actorLayer);
    bubble.setAttribute('aria-hidden', 'true');
    button.addEventListener('click', () => this.open(view.key));
    bubble.addEventListener('click', () => this.open(view.key));
    button.addEventListener('focus', () => bubble.classList.add('full'));
    button.addEventListener('blur', () => bubble.classList.remove('full'));
    button.addEventListener('mouseenter', () => bubble.classList.add('full'));
    button.addEventListener('mouseleave', () => { if (document.activeElement !== button) bubble.classList.remove('full'); });
    return { view, place, el, button, canvas, tag, bubble, sign: null, walkUntil: 0, drawn: '' };
  }

  private move(el: HTMLElement, [x, y]: [number, number]): void {
    el.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** Balon ve erişilebilir ad. Metin güvenilmez: yalnızca textContent. */
  private describe(a: Actor): void {
    const bubble: Bubble | null = a.view.group === 'unknown' ? { kind: 'work', text: '?' } : a.view.bubble;
    a.button.setAttribute('aria-label', [label(a.view), a.view.statusText, bubble?.text].filter(Boolean).join(', '));
    a.button.title = label(a.view);
    a.bubble.hidden = !bubble;
    if (!bubble) return;
    a.bubble.textContent = '';
    node('span', '', a.bubble).textContent = bubble.text;
    a.bubble.classList.toggle('ask', bubble.kind === 'ask');
    this.move(a.bubble, this.above(a));
  }

  private above(a: Actor): [number, number] {
    const [x, y] = this.spot(a.place);
    return [x, y - Math.round(this.map.sprite * this.scale * 0.75) - 2];
  }

  /** Yazılar karakterlerin ve birbirinin üstüne binmez: sığmayan balon simgeye iner, sığmayan ad üzerine gelince görünür. */
  private declutter(): void {
    const actors = [...this.actors.values()].sort((a, b) => (RANK[a.view.group] ?? 9) - (RANK[b.view.group] ?? 9) || a.place.index - b.place.index);
    // Önce hepsi açılır ve tek seferde ölçülür.
    for (const a of actors) { a.bubble.classList.remove('compact', 'gone'); (a.sign ?? a.tag).classList.remove('gone'); }
    const box = (el: HTMLElement, [x, y]: [number, number]): Rect => ({ x: x - el.offsetWidth / 2, y, w: el.offsetWidth, h: el.offsetHeight });
    const items = actors.map((a) => {
      const text = a.bubble.firstElementChild as HTMLElement | null;
      const [x, y] = this.above(a);
      const name = a.sign ?? a.tag;
      return {
        a, name, nameBox: box(name, a.sign ? this.at(this.map.desks[a.place.index]!.sign, a.place.hall) : this.spot(a.place)),
        open: text && !a.bubble.hidden ? { x: x - text.offsetWidth / 2, y: y - text.offsetHeight, w: text.offsetWidth, h: text.offsetHeight } : null,
        icon: { x: x - ICON.w / 2, y: y - ICON.h, ...ICON },
      };
    });
    const board = new Board();
    const size = this.map.sprite * this.scale;
    for (const a of actors) { const [x, y] = this.spot(a.place); board.add({ x: x - size * 0.44, y: y - size * 0.56, w: size * 0.88, h: size * 0.56 }); }
    for (const n of this.notes) board.add(box(n.el, n.at));
    const bubble = ({ a, open, icon }: (typeof items)[number], full: boolean): void => {
      if (!open || (full && this.scale >= COMPACT_BELOW && board.claim(open))) return;
      a.bubble.classList.add('compact');
      if (board.claim(icon)) return;
      // Sıranın başındaki her zaman görünür.
      if (a.place.spot === 'wait' && a.place.index === 0) board.add(icon); else a.bubble.classList.add('gone');
    };
    // Yalnızca en uzun bekleyenin sorusu açık durur.
    for (const it of items) if (it.a.view.group === 'waiting') bubble(it, it.a.place.spot === 'wait' && it.a.place.index === 0);
    for (const it of items) if (!board.claim(it.nameBox)) it.name.classList.add('gone');
    for (const it of items) if (it.a.view.group !== 'waiting') bubble(it, true);
  }

  /** Tabelalar, ekranlar ve "+N" yazıları. */
  private buildOverlay(plan: Plan): void {
    this.overlay.replaceChildren();
    this.screens = [];
    this.notes = [];
    for (const a of this.actors.values()) a.sign = null;
    const byKey = new Map(this.list.map((v) => [v.key, v]));
    for (const [key, desk] of plan.desks) {
      const view = byKey.get(key)!;
      const map = this.map.desks[desk.index]!;
      // Sahibi masada değilse adı burada yazmaz; her ad ofiste bir kez geçer.
      const actor = this.actors.get(key);
      if (!actor || actor.place.spot !== 'desk') continue;
      const sign = node('span', 'sign', this.overlay);
      sign.textContent = label(view);
      sign.setAttribute('aria-hidden', 'true');
      this.move(sign, this.at(map.sign, desk.hall));
      actor.sign = sign;
      if (view.group !== 'busy') continue;
      const points = map.screen.map((p) => this.at(p, desk.hall));
      const left = Math.min(...points.map((p) => p[0]));
      const top = Math.min(...points.map((p) => p[1]));
      const canvas = node('canvas', 'screen', this.overlay);
      canvas.width = Math.max(1, Math.max(...points.map((p) => p[0])) - left);
      canvas.height = Math.max(1, Math.max(...points.map((p) => p[1])) - top);
      this.move(canvas, [left, top]);
      this.screens.push({ key, canvas, quad: points.map(([x, y]) => [x - left, y - top] as const) });
    }
    const more = (text: string, point: Point): void => {
      const el = node('span', 'sign more', this.overlay);
      el.textContent = text;
      const at = this.at(point, 0);
      this.move(el, at);
      this.notes.push({ el, at });
    };
    if (plan.moreWaiting) more(`+${plan.moreWaiting} ${t('waiting', 'bekleyen')}`, [this.map.boss[0] - 40, this.map.boss[1] + 60]);
    if (plan.moreOutside) more(`+${plan.moreOutside}`, [this.map.window[2]![0], this.map.window[2]![1] - this.map.sprite - 14]);
  }
}
