import { t } from './i18n.ts';
import type { ITheme } from '@xterm/xterm';

export type ThemeName = 'office' | 'calm' | 'classic';
export type Cursor = 'block' | 'bar' | 'underline';
export interface Look { theme: ThemeName; font: string; size: number; line: number; cursor: Cursor; office: number; hidden: boolean; rail: boolean }

export const DEFAULTS: Readonly<Look> = { theme: 'office', font: '', size: 14, line: 1, cursor: 'block', office: 38, hidden: false, rail: false };
export const SIZE = { min: 10, max: 24 };
export const OFFICE = { min: 20, max: 70 };
/** Boş ad varsayılan yazı türüdür. */
export const FONTS: readonly string[] = ['', 'Menlo', 'Monaco', 'Cascadia Mono', 'Consolas'];
/** xterm 1'in altında satır aralığı kabul etmez. */
export const LINES: readonly (readonly [number, string])[] = [[1, 'Normal'], [1.2, t('Wide', 'Geniş')], [1.4, t('Very wide', 'Çok geniş')]];
export const CURSORS: readonly (readonly [Cursor, string])[] = [['block', t('Block', 'Blok')], ['bar', t('Bar', 'Çizgi')], ['underline', t('Underline', 'Alt çizgi')]];

export const THEMES: Record<ThemeName, { label: string; colors: ITheme }> = {
  office: { label: t('Office', 'Ofis'), colors: {
    background: '#2a211d', foreground: '#f1e4d6', cursor: '#fac775', cursorAccent: '#2a211d', selectionBackground: '#6b5140',
    black: '#4a3b33', red: '#f2a08c', green: '#a9d27c', yellow: '#fac775', blue: '#93bdec', magenta: '#e3a8d0', cyan: '#7fd0c0', white: '#e3d3c3',
    brightBlack: '#b7a08e', brightRed: '#ffb8a6', brightGreen: '#c3e69a', brightYellow: '#ffdc9a', brightBlue: '#b3d2f5', brightMagenta: '#f1c3e2', brightCyan: '#a3e4d7', brightWhite: '#fff8f0',
  } },
  calm: { label: t('Calm', 'Sakin'), colors: {
    background: '#15171c', foreground: '#e6e8ec', cursor: '#e6e8ec', cursorAccent: '#15171c', selectionBackground: '#3a4560',
    black: '#353a45', red: '#e58f8f', green: '#8bd49c', yellow: '#e8c07d', blue: '#6cb6ff', magenta: '#c4a7e7', cyan: '#7cc7d0', white: '#cdd2db',
    brightBlack: '#8b93a2', brightRed: '#f2adad', brightGreen: '#a9e3b6', brightYellow: '#f3d6a0', brightBlue: '#9accff', brightMagenta: '#d9c4f3', brightCyan: '#a2dce3', brightWhite: '#ffffff',
  } },
  classic: { label: t('Classic', 'Klasik'), colors: {
    background: '#000000', foreground: '#ffffff', cursor: '#ffffff', cursorAccent: '#000000', selectionBackground: '#4a4a4a',
    black: '#3a3a3a', red: '#ff6b6b', green: '#3dff7c', yellow: '#ffe14d', blue: '#6fa8ff', magenta: '#ff7de9', cyan: '#5ce1ff', white: '#e0e0e0',
    brightBlack: '#a0a0a0', brightRed: '#ff9a9a', brightGreen: '#8affae', brightYellow: '#fff08a', brightBlue: '#a3c8ff', brightMagenta: '#ffaef2', brightCyan: '#a0eeff', brightWhite: '#ffffff',
  } },
};

export const clamp = (n: number, { min, max }: { min: number; max: number }): number => Math.min(max, Math.max(min, Math.round(n)));

/** Kayıtlı ayar elle bozulmuş olabilir: tanınmayan her değer varsayılana döner. */
export function parseLook(raw: string | null): Look {
  let data: unknown = null;
  try { data = JSON.parse(raw ?? 'null'); } catch { /* bozuk kayıt: varsayılanlar */ }
  const r = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  const number = (v: unknown, range: { min: number; max: number }, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, range) : or);
  return {
    theme: typeof r['theme'] === 'string' && Object.hasOwn(THEMES, r['theme']) ? (r['theme'] as ThemeName) : DEFAULTS.theme,
    font: FONTS.find((f) => f === r['font']) ?? DEFAULTS.font,
    size: number(r['size'], SIZE, DEFAULTS.size),
    line: LINES.find(([n]) => n === r['line'])?.[0] ?? DEFAULTS.line,
    cursor: CURSORS.find(([c]) => c === r['cursor'])?.[0] ?? DEFAULTS.cursor,
    office: number(r['office'], OFFICE, DEFAULTS.office),
    hidden: r['hidden'] === true,
    rail: r['rail'] === true,
  };
}
