import { t } from './i18n.ts';
import type { Accessory } from '../shared/types.ts';

export type Pose = 'still' | 'type' | 'wave' | 'cup' | 'walk';
export type Cell = readonly [x: number, y: number, w: number, h: number, color: string];
/** PALETTE ile aynı sırada. */
export const COLOR_NAMES: readonly string[] = [t('Green', 'Yeşil'), t('Purple', 'Mor'), t('Orange', 'Turuncu'), t('Pink', 'Pembe'), t('Yellow', 'Sarı'), t('Blue', 'Mavi'), t('Grass', 'Çimen'), t('Coral', 'Mercan'), t('Grey', 'Gri'), t('Lilac', 'Eflatun')];
export const PALETTE: readonly string[] = ['#5dcaa5', '#afa9ec', '#e8a24c', '#ed93b1', '#fac775', '#85b7eb', '#97c459', '#f09595', '#d3d1c7', '#c58fe0'];

const EYE = '#15171c';
const NAVY = '#26215c';
// Aksesuar hücreleri gövdenin sol üst köşesine göredir (gövde 16x12 alanda 3,3 noktasında başlar).
const GLASSES: Cell[] = [[3, 1, 3, 1, EYE], [8, 1, 3, 1, EYE], [3, 4, 3, 1, EYE], [8, 4, 3, 1, EYE], [6, 2, 2, 1, EYE]];
const EXTRAS: Record<Accessory, Cell[]> = {
  headphones: [[3, -1, 8, 1, '#e6e8ec'], [1, 0, 2, 3, '#e6e8ec'], [11, 0, 2, 3, '#e6e8ec']],
  scarf: [[2, 4, 10, 1, NAVY], [9, 5, 2, 2, NAVY]],
  glasses: GLASSES,
  bowtie: [[5, 4, 1, 3, '#a32d2d'], [6, 5, 2, 1, '#a32d2d'], [8, 4, 1, 3, '#a32d2d']],
  cap: [[3, -2, 8, 2, '#2f5fa8'], [10, -1, 4, 1, '#2f5fa8']],
  flower: [[9, -2, 3, 2, '#f4c0d1'], [10, -1, 1, 1, '#ba7517']],
  beret: [[2, -2, 9, 2, NAVY], [6, -3, 1, 1, NAVY], ...GLASSES],
  helmet: [[3, -2, 8, 2, '#f2c230'], [1, 0, 12, 1, '#c98a10']],
};

export function cells(color: number, accessory: Accessory | null, pose: Pose, frame: 0 | 1): Cell[] {
  const c = PALETTE[color] ?? PALETTE[0]!;
  const left = pose === 'type' && frame ? 4 : 3;
  const right = pose === 'wave' ? frame : pose === 'type' && !frame ? 4 : 3;
  // Masa kedisi: kulaklar, yuvarlak gövde, iki pati ve kuyruk.
  const out: Cell[] = [
    [2, -2, 1, 1, c], [2, -1, 2, 1, c], [11, -2, 1, 1, c], [10, -1, 2, 1, c],
    [3, 0, 8, 1, c], [2, 1, 10, 5, c], [3, 6, 8, 1, c],
    [1, left, 1, 2, c], [12, right, 1, 2, c],
    [13, 5, 1, 2, c], [14, 3, 1, 3, c],
  ];
  // Yürürken patiler sırayla kısalır.
  [3, 8].forEach((x, i) => out.push([x, 7, 3, pose === 'walk' && i === frame ? 1 : 2, c]));
  out.push([4, 2, 1, 2, EYE], [9, 2, 1, 2, EYE], [6, 4, 2, 1, '#c4507a']);
  if (accessory) out.push(...EXTRAS[accessory]);
  if (pose === 'cup') out.push([13, 1, 2, 2, '#ffffff']);
  return out.map(([x, y, w, h, fill]) => [x + 1, y + 3, w, h, fill]);
}
