import { t } from '../renderer/i18n.ts';
import type { Bubble } from '../shared/types.ts';
import type { LiveGroup } from './status.ts';

export const ASK_GRACE = 4000;
export const DONE_FOR = 20_000;
const MAX_TEXT = 200;
const MAX_STREAM = 4000;

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Olay metni güvenilmez: kontrol ve yön değiştiren karakterler ile markdown işaretleri atılır. */
function clean(s: string): string {
  const out = s.slice(0, MAX_STREAM).replace(/\p{C}/gu, ' ').replace(/^\s*(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+)+/, '').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim();
  return out.length > MAX_TEXT ? `${out.slice(0, MAX_TEXT - 1)}…` : out;
}

/** Açık kod bloğunun çiti: ``` veya ~~~. Kapanış aynı karakterden ve en az o kadar uzun olur. */
function step(fence: string, line: string): { fence: string; prose: boolean } {
  const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
  if (!fence) return mark ? { fence: mark[1]!, prose: false } : { fence, prose: true };
  const closes = mark !== null && mark[1]!.startsWith(fence) && !mark[2]!.trim();
  return { fence: closes ? '' : fence, prose: false };
}

/** Kod bloklarındaki satırlar (komut, dosya içeriği olabilir) balona girmez. */
function prose(text: string): string[] {
  let fence = '';
  return text.split('\n').filter((line) => {
    const next = step(fence, line);
    fence = next.fence;
    return next.prose;
  });
}

/** Komutun kendisi hiç okunmaz: içinde parola olabilir. */
function describeTool(tool: string, input: Record<string, unknown>): [work: string, ask: string] {
  const file = clean(str(input['file_path'] || input['notebook_path']).split(/[\\/]/).at(-1) ?? '') || t('file', 'dosya');
  switch (tool) {
    case 'Read': return [t(`reading ${file}`, `${file} okuyor`), t(`read ${file}`, `${file} okumak`)];
    case 'Edit': case 'Write': case 'NotebookEdit': return [t(`editing ${file}`, `${file} düzenliyor`), t(`edit ${file}`, `${file} düzenlemek`)];
    case 'Bash': case 'PowerShell': {
      const d = clean(str(input['description']));
      return d ? [d, d] : [t('Running a command', 'Komut çalıştırıyor'), t('run a command', 'komut çalıştırmak')];
    }
    case 'Grep': case 'Glob': return [t('Searching the code', 'Kodda arıyor'), t('search the code', 'kodda aramak')];
    case 'WebFetch': case 'WebSearch': return [t('Searching the web', 'İnternette arıyor'), t('access the web', 'internete erişmek')];
    case 'Agent': return [t('Running a subagent', 'Alt ajan çalıştırıyor'), t('run a subagent', 'alt ajan çalıştırmak')];
    default: return [t('Working', 'Çalışıyor'), t('use a tool', 'araç kullanmak')];
  }
}

function question(tool: string, input: Record<string, unknown>): string | null {
  if (tool === 'ExitPlanMode') return t('Waiting for you to approve the plan', 'Planı onaylamanı bekliyor');
  if (tool !== 'AskUserQuestion') return null;
  const list = Array.isArray(input['questions']) ? (input['questions'] as unknown[]) : [];
  const first = clean(str(obj(list[0])['question'])) || t('Asked a question', 'Soru sordu');
  return list.length > 1 ? `${first} (+${list.length - 1} ${t('more', 'soru')})` : first;
}

export class BubbleFeed {
  bubble: Bubble | null = null;
  private since = 0;
  private sawWaiting = false;
  private message = '';
  // Akan mesaj satır satır işlenir; çit durumu mesaj boyunca saklanır.
  private partial = '';
  private fence = '';
  private line = '';
  /** Soru balonunun altında kalan son çalışma metni. */
  private under = '';

  /** changed: balon değişti; poll: durum hemen okunmalı. */
  accept(event: unknown, now: number): { changed: boolean; poll: boolean } {
    const before = JSON.stringify(this.bubble);
    const poll = this.apply(obj(event), now);
    return { changed: JSON.stringify(this.bubble) !== before, poll };
  }

  /** Durum okunduğunda çağrılır; balon değiştiyse true döner. */
  onGroup(group: LiveGroup, now: number): boolean {
    if (this.bubble?.kind === 'ask') {
      // Okunamayan durum yanıt sayılmaz.
      if (group === 'unknown') return false;
      if (group === 'waiting') { this.sawWaiting = true; return false; }
      if (!this.sawWaiting && now - this.since < ASK_GRACE) return false;
    } else if (this.bubble?.kind !== 'work' || (group !== 'idle' && group !== 'unknown')) return false;
    // İzin verilen komut çalışırken son çalışma metni geri gelir.
    if (group !== 'busy') this.under = '';
    this.bubble = this.under ? { kind: 'work', text: this.under } : null;
    return true;
  }

  /** 'done' balonunun süresi dolduysa siler. */
  expire(now: number): boolean {
    if (this.bubble?.kind !== 'done' || now - this.since < DONE_FOR) return false;
    this.bubble = null;
    return true;
  }

  private apply(e: Record<string, unknown>, now: number): boolean {
    if (str(e['agent_id'])) return false;
    switch (e['hook_event_name']) {
      case 'UserPromptSubmit':
        this.bubble = null;
        this.under = '';
        return true;
      case 'Stop': {
        this.under = '';
        const text = clean(prose(str(e['last_assistant_message'])).find((l) => l.trim()) ?? '');
        const first = /^.*?[.!?…](?=\s|$)/.exec(text)?.[0] ?? text;
        this.set(first ? { kind: 'done', text: first } : null, now);
        return true;
      }
      case 'PreToolUse':
      case 'PermissionRequest': {
        const tool = str(e['tool_name']);
        if (!tool) return false;
        const input = obj(e['tool_input']);
        const asked = question(tool, input);
        const [work, permission] = describeTool(tool, input);
        if (asked !== null) this.set({ kind: 'ask', text: asked }, now);
        else if (e['hook_event_name'] === 'PermissionRequest') this.set({ kind: 'ask', text: clean(t(`Permission needed: ${permission}`, `İzin istiyor: ${permission}`)) }, now);
        else { this.work(work); return false; }
        return true;
      }
      case 'MessageDisplay': {
        const id = str(e['message_id']);
        if (id !== this.message) { this.message = id; this.partial = this.fence = this.line = ''; }
        const lines = (this.partial + str(e['delta'])).split('\n');
        this.partial = lines.pop()!.slice(0, MAX_STREAM);
        for (const raw of lines) {
          const next = step(this.fence, raw);
          this.fence = next.fence;
          if (next.prose) this.line = clean(raw) || this.line;
        }
        const tail = step(this.fence, this.partial).prose ? clean(this.partial) : '';
        const shown = tail || this.line;
        if (shown) this.work(shown);
        return false;
      }
      default:
        return false;
    }
  }

  /** Soru veya izin balonunun yerine çalışma metni geçmez. */
  private work(text: string): void {
    this.under = text;
    if (this.bubble?.kind !== 'ask') this.bubble = { kind: 'work', text };
  }

  private set(bubble: Bubble | null, now: number): void {
    this.bubble = bubble;
    this.since = now;
    this.sawWaiting = false;
  }
}
