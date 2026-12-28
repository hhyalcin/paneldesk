import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Accessory, Model, Role } from '../shared/types.ts';
import { isAccessory, isColor, isModel, isRole, isUuid } from './validate.ts';

export interface SessionRecord {
  key: string;
  sessionId: string;
  cwd: string;
  name: string | null;
  lastOpened: number;
  pairId: string | null;
  role: Role | null;
  model: Model | null;
  color: number | null;
  accessory: Accessory | null;
  /** Bağlanılan arka plan oturumunun kısa kimliği. Bu kayıt diske yazılmaz. */
  attached?: string;
  /** Düz terminal; diske yazılmaz, kapanınca silinir. */
  shell?: boolean;
}

function toRecord(v: unknown): SessionRecord | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  const { key, sessionId, cwd, name, lastOpened, pairId, role, model, color, accessory } = r;
  if (!isUuid(key) || !isUuid(sessionId)) return null;
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd) || cwd.length > 4096 || cwd.includes('\0')) return null;
  return {
    key, sessionId, cwd,
    name: typeof name === 'string' ? name.slice(0, 300) : null,
    lastOpened: typeof lastOpened === 'number' ? lastOpened : 0,
    pairId: isUuid(pairId) ? pairId : null,
    role: isRole(role) ? role : null,
    model: isModel(model) ? model : null,
    color: isColor(color) ? color : null,
    accessory: isAccessory(accessory) ? accessory : null,
  };
}

export function loadRecords(file: string): { records: SessionRecord[]; corrupt: boolean } {
  if (!existsSync(file)) return { records: [], corrupt: false };
  try {
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(data)) throw new Error('not an array');
    return { records: data.map(toRecord).filter((r) => r !== null), corrupt: false };
  } catch {
    copyFileSync(file, `${file}.bozuk`);
    return { records: [], corrupt: true };
  }
}

export function saveRecords(file: string, records: SessionRecord[]): void {
  mkdirSync(path.dirname(file), { recursive: true });
  // Yazma yarıda kesilirse eski kayıt bozulmaz.
  writeFileSync(`${file}.tmp`, JSON.stringify(records, null, 2), { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}
