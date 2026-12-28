import { t } from '../renderer/i18n.ts';
import type { Group } from '../shared/types.ts';

export interface AgentRow {
  /** Yalnızca arka plan oturumunda bulunur. */
  id: string | null;
  cwd: string;
  kind: string;
  pid: number | null;
  sessionId: string | null;
  name: string | null;
  status: string | null;
  state: string | null;
  waitingFor: string | null;
}

const text = (v: unknown, max = 4096): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

/** Dış komut çıktısı güvenilmez: tanınmayan satır atılır, bozuk JSON hata verir. */
export function parseAgents(json: string): AgentRow[] {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data)) throw new Error('Beklenen dizi gelmedi');
  const rows: AgentRow[] = [];
  for (const item of data as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const r = item as Record<string, unknown>;
    const cwd = text(r['cwd']);
    if (cwd === null) continue;
    rows.push({
      id: text(r['id'], 64),
      cwd,
      kind: text(r['kind'], 32) ?? '',
      pid: typeof r['pid'] === 'number' && Number.isInteger(r['pid']) ? r['pid'] : null,
      sessionId: text(r['sessionId'], 64),
      name: text(r['name'], 300),
      status: text(r['status'], 32),
      state: text(r['state'], 32),
      waitingFor: text(r['waitingFor'], 100),
    });
  }
  return rows;
}

/** Claude terminal başlığına işin özetini yazar; listede düz metin olarak gösterilir. */
export function taskTitle(chunk: string): string | null {
  const last = [...chunk.matchAll(/\x1b\][02];([^\x07\x1b]{1,300})(?:\x07|\x1b\\)/g)].at(-1)?.[1];
  const clean = last?.replace(/[\p{C}]/gu, '').replace(/^[^\p{L}\p{N}]+/u, '').trim().slice(0, 120);
  return clean && !/^claude( code)?$/i.test(clean) ? clean : null;
}

export type LiveGroup = Extract<Group, 'waiting' | 'busy' | 'idle' | 'unknown'>;

export function describe(row: Pick<AgentRow, 'status' | 'state' | 'waitingFor'> | undefined): { group: LiveGroup; text: string } {
  const waiting = row?.status === 'waiting' || (!row?.status && row?.state === 'blocked');
  if (waiting) {
    if (row?.waitingFor === 'permission prompt') return { group: 'waiting', text: t('asking permission', 'izin istiyor') };
    if (row?.waitingFor === 'input needed') return { group: 'waiting', text: t('asked a question', 'soru sordu') };
    return { group: 'waiting', text: t('waiting for you', 'seni bekliyor') };
  }
  if (row?.status === 'busy' || (!row?.status && row?.state === 'working')) return { group: 'busy', text: t('working', 'çalışıyor') };
  if (row?.status === 'idle') return { group: 'idle', text: t('idle', 'boşta') };
  return { group: 'unknown', text: t('unknown', 'bilinmiyor') };
}
