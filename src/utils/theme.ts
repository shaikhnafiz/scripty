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

/** Returns true when a CSS hex color has high relative luminance (pastel highlight background). */
export function isLightHexColor(color?: string): boolean {
  if (!color) return false;
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return false;
  const hex = m[1];
  const r = Number.parseInt(hex.slice(0, 2), 16) / 255;
  const g = Number.parseInt(hex.slice(2, 4), 16) / 255;
  const b = Number.parseInt(hex.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.56;
}
