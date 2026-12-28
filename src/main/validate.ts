import type { Accessory, Model, Role, Size } from '../shared/types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MODELS: readonly string[] = ['opus', 'sonnet', 'haiku', 'fable'] satisfies Model[];

const ACCESSORIES: readonly string[] = ['headphones', 'scarf', 'glasses', 'bowtie', 'cap', 'flower', 'beret', 'helmet'] satisfies Accessory[];

export const isColor = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 10;
export const isAccessory = (v: unknown): v is Accessory => typeof v === 'string' && ACCESSORIES.includes(v);
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
/** Dış oturumun anahtarı; yalnızca listedeki satırı bulmak için kullanılır. */
export const isOutsideKey = (v: unknown): v is string => typeof v === 'string' && /^dis:[0-9a-f-]{1,64}$/.test(v);
export const isShortId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}$/.test(v);
export const isModel = (v: unknown): v is Model => typeof v === 'string' && MODELS.includes(v);
export const isRole = (v: unknown): v is Role => v === 'idea' || v === 'build';
/** Yapıştırılan metin için üst sınır 5 milyon karakter. */
export const isInput = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 5_000_000;
export const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 50_000_000;
export function isSize(v: unknown): v is Size {
  if (typeof v !== 'object' || v === null) return false;
  const { cols, rows } = v as Record<string, unknown>;
  const ok = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 2 && n <= 1000;
  return ok(cols) && ok(rows);
}
