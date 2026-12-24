import { useSyncExternalStore } from 'react';
import type { AppThemeMode } from '../types/scripty';

export type ResolvedTheme = 'light' | 'dark';

export function resolveAppTheme(mode?: AppThemeMode): ResolvedTheme {
  if (mode === 'dark') return 'dark';
  if (mode === 'system' && typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function getDocumentDarkTheme(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.theme === 'dark';
}

const listeners = new Set<() => void>();
let observerStarted = false;

function ensureObserver() {
  if (observerStarted || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return;
  }
  observerStarted = true;
  const obs = new MutationObserver(() => {
    for (const cb of listeners) cb();
  });
  obs.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
}

function subscribeTheme(cb: () => void): () => void {
  ensureObserver();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useIsDarkTheme(): boolean {
  return useSyncExternalStore(subscribeTheme, getDocumentDarkTheme, () => false);
}

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Curated Warm Espresso Studio dark-mode highlight shades for Light-mode pastel presets & Word highlights. */
const DARK_HIGHLIGHT_MAP: Record<string, string> = {
  // Warm Cream / Ivory / Paper
  '#F3E6D5': 'rgba(176, 136, 98, 0.26)',
  '#FFF9F2': 'rgba(176, 136, 98, 0.26)',
  '#EAE0CE': 'rgba(176, 136, 98, 0.26)',
  '#F5EEDB': 'rgba(176, 136, 98, 0.26)',
  // Butter / Light Yellow / Amber
  '#FFF2CC': 'rgba(186, 134, 34, 0.28)',
  '#FEF3C7': 'rgba(186, 134, 34, 0.28)',
  '#FEF08A': 'rgba(186, 134, 34, 0.28)',
  '#FEF9C3': 'rgba(186, 134, 34, 0.28)',
  '#FDE68A': 'rgba(186, 134, 34, 0.28)',
  // Soft Rose / Blush / Magenta / Red
  '#FCE7F3': 'rgba(188, 66, 92, 0.28)',
  '#FDE2E4': 'rgba(188, 66, 92, 0.28)',
  '#FBCFE8': 'rgba(188, 66, 92, 0.28)',
  '#FECACA': 'rgba(188, 66, 92, 0.28)',
  '#FEE2E2': 'rgba(188, 66, 92, 0.28)',
  // Warm Peach / Orange
  '#FFE8D6': 'rgba(194, 102, 52, 0.28)',
  '#FFEDD5': 'rgba(194, 102, 52, 0.28)',
  // Mint / Sage Green
  '#DCFCE7': 'rgba(58, 146, 92, 0.26)',
  '#BBF7D0': 'rgba(58, 146, 92, 0.26)',
  '#D1FAE5': 'rgba(58, 146, 92, 0.26)',
  // Sky Tint / Cyan / Slate Blue
  '#DBEAFE': 'rgba(66, 122, 186, 0.28)',
  '#BAE6FD': 'rgba(66, 122, 186, 0.28)',
  '#CFFAFE': 'rgba(66, 122, 186, 0.28)',
  '#E0E7FF': 'rgba(66, 122, 186, 0.28)',
  // Soft Lavender / Purple
  '#EDE9FE': 'rgba(138, 92, 184, 0.28)',
  '#F5D0FE': 'rgba(138, 92, 184, 0.28)',
  '#F3E8FF': 'rgba(138, 92, 184, 0.28)',
  // Neutral Light Gray
  '#E5E7EB': 'rgba(156, 145, 134, 0.24)',
  '#D1D5DB': 'rgba(156, 145, 134, 0.24)',
};

export function parseCssColor(color?: string): RgbaColor | null {
  if (!color) return null;
  const raw = color.trim();
  if (!raw || raw.toLowerCase() === 'transparent') return null;

  const hex6 = /^#?([0-9a-f]{6})$/i.exec(raw);
  if (hex6) {
    const h = hex6[1];
    return {
      r: Number.parseInt(h.slice(0, 2), 16),
      g: Number.parseInt(h.slice(2, 4), 16),
      b: Number.parseInt(h.slice(4, 6), 16),
      a: 1,
    };
  }

  const hex8 = /^#?([0-9a-f]{8})$/i.exec(raw);
  if (hex8) {
    const h = hex8[1];
    const a = Number.parseInt(h.slice(6, 8), 16) / 255;
    if (a <= 0.001) return null;
    return {
      r: Number.parseInt(h.slice(0, 2), 16),
      g: Number.parseInt(h.slice(2, 4), 16),
      b: Number.parseInt(h.slice(4, 6), 16),
      a,
    };
  }

  const hex3 = /^#([0-9a-f]{3,4})$/i.exec(raw);
  if (hex3) {
    const h = hex3[1];
    const a = h.length === 4 ? (Number.parseInt(h[3], 16) * 17) / 255 : 1;
    if (a <= 0.001) return null;
    return {
      r: Number.parseInt(h[0], 16) * 17,
      g: Number.parseInt(h[1], 16) * 17,
      b: Number.parseInt(h[2], 16) * 17,
      a,
    };
  }

  const rgbComma =
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(raw);
  if (rgbComma) {
    const a = rgbComma[4] !== undefined ? Number.parseFloat(rgbComma[4]) : 1;
    if (!Number.isFinite(a) || a <= 0.001) return null;
    return {
      r: Math.max(0, Math.min(255, Math.round(Number.parseFloat(rgbComma[1])))),
      g: Math.max(0, Math.min(255, Math.round(Number.parseFloat(rgbComma[2])))),
      b: Math.max(0, Math.min(255, Math.round(Number.parseFloat(rgbComma[3])))),
      a: Math.max(0, Math.min(1, a)),
    };
  }

  const rgbSpace =
    /^rgba?\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(raw);
  if (rgbSpace) {
    let a = 1;
    if (rgbSpace[4] !== undefined) {
      a = rgbSpace[4].endsWith('%')
        ? Number.parseFloat(rgbSpace[4]) / 100
        : Number.parseFloat(rgbSpace[4]);
    }
    if (!Number.isFinite(a) || a <= 0.001) return null;
    return {
      r: Math.max(0, Math.min(255, Math.round(Number.parseFloat(rgbSpace[1])))),
      g: Math.max(0, Math.min(255, Math.round(Number.parseFloat(rgbSpace[2])))),
      b: Math.max(0, Math.min(255, Math.round(Number.parseFloat(rgbSpace[3])))),
      a: Math.max(0, Math.min(1, a)),
    };
  }

  return null;
}

function rgbToHex6({ r, g, b }: { r: number; g: number; b: number }): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function getCssColorLuminance({ r, g, b }: { r: number; g: number; b: number }): number {
  const linearize = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;

  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (h < 60) [r1, g1, b1] = [c, x, 0];
  else if (h < 120) [r1, g1, b1] = [x, c, 0];
  else if (h < 180) [r1, g1, b1] = [0, c, x];
  else if (h < 240) [r1, g1, b1] = [0, x, c];
  else if (h < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

/** Returns true when a CSS color has high relative luminance (pastel/light highlight background). */
export function isLightHexColor(color?: string): boolean {
  const parsed = parseCssColor(color);
  if (!parsed) return false;
  return getCssColorLuminance(parsed) > 0.45;
}

/** Returns true when a CSS foreground ink color is too dark to read on Warm Espresso dark paper. */
export function isDarkInkColor(color?: string): boolean {
  const parsed = parseCssColor(color);
  if (!parsed) return false;
  return getCssColorLuminance(parsed) < 0.035;
}

/**
 * Maps any Light-mode highlight color into a rich, muted Warm Espresso Studio dark-mode fill
 * that maintains >= 4.5:1 (typically 8:1–11:1) contrast with `#F2EAE0` light text.
 * Returns `null` only if `color` cannot be parsed as hex/rgb.
 */
export function resolveDarkHighlightColor(color?: string): string | null {
  const parsed = parseCssColor(color);
  if (!parsed) return null;

  const hex6 = rgbToHex6(parsed);
  if (DARK_HIGHLIGHT_MAP[hex6]) {
    return DARK_HIGHLIGHT_MAP[hex6];
  }

  const lum = getCssColorLuminance(parsed);
  // Already dark enough for crisp `#F2EAE0` foreground contrast (>= ~4.8:1)
  if (parsed.a >= 0.85 && lum <= 0.12) {
    return color!.trim();
  }

  // Transform any custom pastel, neon, or midtone color into a warm, muted translucent tint
  const { h, s } = rgbToHsl(parsed.r, parsed.g, parsed.b);
  const targetSat = s < 0.1 ? s : Math.min(0.62, Math.max(0.36, s * 0.78));
  const targetRgb = hslToRgb(h, targetSat, 0.48);
  return `rgba(${targetRgb.r}, ${targetRgb.g}, ${targetRgb.b}, 0.28)`;
}

/** Resolves a block or swatch highlight color for the current paper theme without mutating stored data. */
export function resolveThemeHighlight(
  color: string | undefined,
  isPaperDark: boolean
): { backgroundColor: string | undefined; forceDarkText: boolean } {
  if (!color || !color.trim() || color.trim().toLowerCase() === 'transparent') {
    return { backgroundColor: undefined, forceDarkText: false };
  }
  if (!isPaperDark) {
    return { backgroundColor: color, forceDarkText: false };
  }
  const mapped = resolveDarkHighlightColor(color);
  if (mapped) {
    return { backgroundColor: mapped, forceDarkText: false };
  }
  // Fallback guard for unparseable custom CSS colors
  return { backgroundColor: color, forceDarkText: true };
}
