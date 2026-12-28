import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc'], { stdio: 'inherit' });
for (const [from, to] of [
  ['src/renderer/index.html', 'index.html'],
  ['src/renderer/style.css', 'style.css'],
  ['node_modules/@xterm/xterm/lib/xterm.js', 'xterm.js'],
  ['node_modules/@xterm/xterm/css/xterm.css', 'xterm.css'],
  ['node_modules/@xterm/addon-fit/lib/addon-fit.js', 'addon-fit.js'],
]) copyFileSync(from, `dist/renderer/${to}`);
cpSync('src/renderer/office', 'dist/renderer/office', { recursive: true });
// node-pty 1.1.0 paketi spawn-helper dosyasını çalıştırma izni olmadan dağıtıyor; izin verilmezse Mac'te terminal açılmaz.
if (process.platform === 'darwin') {
  for (const arch of ['arm64', 'x64']) chmodSync(`node_modules/node-pty/prebuilds/darwin-${arch}/spawn-helper`, 0o755);
}
