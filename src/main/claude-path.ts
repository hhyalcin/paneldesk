import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const isFile = (p: string): boolean => {
  try { return statSync(p).isFile(); } catch { return false; }
};

/** Göreli PATH girdileri atlanır: proje klasörüne konmuş sahte claude çalıştırılamaz. */
export function findClaude(pathValue: string, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = isFile): string | null {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const file = platform === 'win32' ? 'claude.exe' : 'claude';
  const dirs = pathValue.split(p.delimiter).map((d) => d.replace(/^"|"$/g, ''));
  dirs.push(p.join(homedir(), '.local', 'bin'));
  for (const dir of dirs) {
    // Windows'ta "\klasör" mutlak sayılır ama sürücüye göre değişir; sürücü harfi veya UNC şart.
    const absolute = platform === 'win32' ? /^([a-z]:[\\/]|\\\\)/i.test(dir) : p.isAbsolute(dir);
    if (absolute && exists(p.join(dir, file))) return p.join(dir, file);
  }
  return null;
}

/** Kullanıcının oturum kabuğu; göreli veya var olmayan yol kullanılmaz. */
export function userShell(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = isFile): string {
  if (platform === 'win32') return path.win32.join(env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const shell = env['SHELL'];
  return shell && path.posix.isAbsolute(shell) && exists(shell) ? shell : '/bin/zsh';
}

/** Finder'dan açılan Mac uygulaması terminalin PATH değerini almaz; oturum kabuğundan bir kez okunur. */
export function loginPath(): Promise<string> {
  const current = process.env['PATH'] ?? process.env['Path'] ?? '';
  if (process.platform === 'win32') return Promise.resolve(current);
  return new Promise((resolve) => {
    execFile(userShell(), ['-ilc', 'printf "__PATH__%s__PATH__" "$PATH"'], { timeout: 5000 }, (_err, stdout) => {
      resolve(/__PATH__(.*?)__PATH__/s.exec(stdout)?.[1] || current);
    });
  });
}

/** Uygulama bir Claude oturumundan başlatıldıysa o oturumun kimliği yeni oturumlara sızmaz. */
export function cleanEnv(env: NodeJS.ProcessEnv, pathValue: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined || /^PATH$/i.test(k)) continue;
    if (/^(CLAUDECODE|CLAUDE_CODE_(SESSION|CHILD|ENTRYPOINT|MESSAGING|SSE).*|PANELDESK_.*|ELECTRON_.*|NODE_OPTIONS)$/i.test(k)) continue;
    out[k] = v;
  }
  out[process.platform === 'win32' ? 'Path' : 'PATH'] = pathValue;
  out['COLORTERM'] = 'truecolor';
  return out;
}
