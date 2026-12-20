import type { CustomFont } from '../../types/scripty';
import { storageService } from '../storage/StorageService';

const loadedFontKeys = new Set<string>();

const BANGLA_UNICODE_RANGE = 'U+0964-0965, U+0980-09FF, U+200C-200D, U+25CC';
const LATIN_UNICODE_RANGE = 'U+0000-024F, U+2000-206F, U+20A0-20CF';

export async function registerFontBuffer(
  family: string,
  buffer: ArrayBuffer,
  scriptTarget: 'bangla' | 'english'
): Promise<void> {
  const key = `${family}:${scriptTarget}`;
  if (loadedFontKeys.has(key)) return;
  try {
    const face = new FontFace(family, buffer, {
      unicodeRange: scriptTarget === 'bangla' ? BANGLA_UNICODE_RANGE : LATIN_UNICODE_RANGE,
    });
    const loaded = await face.load();
    document.fonts.add(loaded);
    loadedFontKeys.add(key);
  } catch (err) {
    console.warn(`Failed to load font "${family}":`, err);
  }
}

export async function restoreCustomFonts(customFonts: CustomFont[]): Promise<void> {
  for (const font of customFonts) {
    const key = `${font.family}:${font.scriptTarget}`;
    if (loadedFontKeys.has(key)) continue;
    const buffer = await storageService.loadFontBuffer(font.mediaId);
    if (buffer) {
      await registerFontBuffer(font.family, buffer, font.scriptTarget);
    }
  }
}

export function buildDualFontStack(englishFont: string, banglaFont: string): string {
  const eng = englishFont.includes(' ') ? `"${englishFont}"` : englishFont;
  const ban = banglaFont.includes(' ') ? `"${banglaFont}"` : banglaFont;
  return `${eng}, ${ban}, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
}

export function applyDualFontCSS(englishFont: string, banglaFont: string): void {
  const stack = buildDualFontStack(englishFont, banglaFont);
  document.documentElement.style.setProperty('--scripty-font-stack', stack);
}
