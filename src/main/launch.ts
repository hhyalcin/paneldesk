import { t } from '../renderer/i18n.ts';
import type { Role } from '../shared/types.ts';
import type { SessionRecord } from './store.ts';

const ROLE_PROMPT: Record<Role, (peer: string) => string> = {
  idea: (peer) => t(`This session is the "Idea" side of a pair. Talk with the user, design the solution and write the plan; do not change code yourself. Once the user approves the plan, send it with SendMessage to the session named "${peer}": include goal, files, steps and done criteria. Answer that session's questions, review the work when it is finished and summarise it to the user. Send messages only when needed; no thank-you or acknowledgement messages.`, `Bu oturum bir ikilinin "Fikir" tarafıdır. Kullanıcıyla konuş, çözümü tasarla ve planı yaz; kodu kendin değiştirme. Kullanıcı planı onaylayınca SendMessage ile "${peer}" adlı oturuma gönder: amaç, dosyalar, adımlar ve bitti ölçütü yazsın. O oturumun sorularını yanıtla, bitince işi incele ve kullanıcıya özetle. Yalnızca gerekli olduğunda mesaj gönder; teşekkür veya onay mesajı gönderme.`),
  build: (peer) => t(`This session is the "Build" side of a pair. You receive the plan from the session named "${peer}" and implement it. If the plan is unclear or needs a design decision, ask "${peer}" one precise question with SendMessage. When done, send the changed files and test result in a single message. Send messages only when needed; no thank-you or acknowledgement messages.`, `Bu oturum bir ikilinin "Uygulama" tarafıdır. Planı "${peer}" adlı oturumdan alırsın ve uygularsın. Plan belirsizse veya tasarım kararı gerekiyorsa SendMessage ile "${peer}" oturumuna tek ve net bir soru sor. İş bitince değişen dosyaları ve test sonucunu tek mesajda gönder. Yalnızca gerekli olduğunda mesaj gönder; teşekkür veya onay mesajı gönderme.`),
};

/** İkilideki oturum adı: mesajlaşma adresidir, bu yüzden benzersiz ve sade tutulur. */
export function pairName(folder: string, role: Role, pairId: string): string {
  const safe = folder.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || t('project', 'proje');
  return `${safe}-${role === 'idea' ? t('idea', 'fikir') : t('build', 'uygulama')}-${pairId.slice(0, 6)}`;
}

/** Kapı anahtarı yalnızca ortam değişkeniyle verilir; komut satırında görünmez. */
export const TOKEN_ENV = 'PANELDESK_KEY';
const EVENTS = ['UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'MessageDisplay', 'Stop'];

export function buildArgs(rec: SessionRecord, folder: string, resume: boolean, doorUrl: string | null = null): string[] {
  if (rec.attached) return ['attach', rec.attached];
  // Boş satırdaki ← tuşu ve /bg oturumu arka plana alıp panodan koparırdı; yalnızca bu oturumda kapatılır.
  const settings: Record<string, unknown> = { disableAgentView: true };
  const args = resume ? ['--resume', rec.sessionId] : ['--session-id', rec.sessionId];
  if (rec.role && rec.pairId) {
    const peer = pairName(folder, rec.role === 'idea' ? 'build' : 'idea', rec.pairId);
    if (rec.role === 'idea') settings['permissions'] = { ask: ['SendMessage'] };
    args.push('--name', pairName(folder, rec.role, rec.pairId), '--append-system-prompt', ROLE_PROMPT[rec.role](peer));
  }
  if (rec.model) args.push('--model', rec.model);
  // Kapı dinlemiyorken hook eklenmez; yoksa her olayda terminale "hook error" yazılır.
  if (doorUrl) {
    const hook = { type: 'http', url: doorUrl, timeout: 2, headers: { Authorization: `Bearer $${TOKEN_ENV}` }, allowedEnvVars: [TOKEN_ENV] };
    settings['hooks'] = Object.fromEntries(EVENTS.map((e) => [e, [{ hooks: [hook] }]]));
  }
  args.push('--settings', JSON.stringify(settings));
  return args;
}
