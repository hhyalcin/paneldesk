import type { Accessory } from '../shared/types.ts';
import type { SessionRecord } from './store.ts';

export const COLORS = 10;
const ORDER: readonly Accessory[] = ['headphones', 'scarf', 'glasses', 'bowtie', 'cap', 'flower'];

export function sameFolder(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Renk projeyi, aksesuar oturumu gösterir. */
export function assignLook(rec: Pick<SessionRecord, 'cwd' | 'role'>, others: SessionRecord[]): { color: number; accessory: Accessory } {
  const mates = others.filter((o) => sameFolder(o.cwd, rec.cwd));
  let color = mates.find((o) => o.color !== null)?.color ?? null;
  if (color === null) {
    const used = Array.from({ length: COLORS }, () => new Set<string>());
    for (const o of others) if (o.color !== null) used[o.color]?.add(o.cwd.toLowerCase());
    const counts = used.map((s) => s.size);
    color = counts.indexOf(Math.min(...counts));
  }
  if (rec.role) return { color, accessory: rec.role === 'idea' ? 'beret' : 'helmet' };
  const free = ORDER.find((a) => !mates.some((o) => o.accessory === a));
  return { color, accessory: free ?? ORDER[mates.length % ORDER.length]! };
}
