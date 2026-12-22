import type { CustomFont, CustomFontFacePart, ScriptTypography } from '../../types/scripty';
import { createId } from '../../utils/metrics';
import { storageService } from '../storage/StorageService';
import type { GoogleFontCatalogEntry } from './googleFontsCatalog';

const loadedFaceKeys = new Set<string>();
let systemFontsPromise: Promise<string[]> | null = null;
let cachedSystemFonts: string[] | null = null;

export const FALLBACK_SYSTEM_FONTS: string[] = [
  'Arial',
  'Calibri',
  'Cambria',
  'Consolas',
  'Courier New',
  'Georgia',
  'Helvetica Neue',
  'Inter',
  'Kalpurush',
  'Nirmala UI',
  'Noto Sans Bengali',
  'SF Pro Display',
  'SF Pro Text',
  'Segoe UI',
  'Shonar Bangla',
  'SolaimanLipi',
  'Tahoma',
  'Times New Roman',
  'Trebuchet MS',
  'Verdana',
  'Vrinda',
];

export class GoogleFontLoadError extends Error {
  readonly reason: 'offline' | 'network' | 'unavailable';

  constructor(reason: 'offline' | 'network' | 'unavailable', message: string) {
    super(message);
    this.name = 'GoogleFontLoadError';
    this.reason = reason;
  }
}

export interface FontFaceRegistrationOptions {
  weight?: string;
  style?: string;
  unicodeRange?: string;
}

function buildFaceKey(family: string, opts?: FontFaceRegistrationOptions): string {
  return `${family.toLowerCase()}|${opts?.weight || '400'}|${opts?.style || 'normal'}|${opts?.unicodeRange || '*'}`;
}

export async function registerFontBuffer(
  family: string,
  buffer: ArrayBuffer,
  optsOrTarget?: FontFaceRegistrationOptions | 'bangla' | 'english' | 'primary' | 'secondary'
): Promise<void> {
  const opts: FontFaceRegistrationOptions =
    typeof optsOrTarget === 'object' && optsOrTarget !== null ? optsOrTarget : {};
  const key = buildFaceKey(family, opts);
  if (loadedFaceKeys.has(key)) return;
  try {
    const descriptors: FontFaceDescriptors = {};
    if (opts.weight) descriptors.weight = opts.weight;
    if (opts.style) descriptors.style = opts.style;
    if (opts.unicodeRange) descriptors.unicodeRange = opts.unicodeRange;

    const face = new FontFace(family, buffer, descriptors);
    const loaded = await face.load();
    document.fonts.add(loaded);
    loadedFaceKeys.add(key);
  } catch (err) {
    console.warn(`Failed to load font "${family}":`, err);
  }
}

export async function restoreCustomFonts(customFonts: CustomFont[]): Promise<void> {
  for (const font of customFonts) {
    if (font.faces && font.faces.length > 0) {
      for (const part of font.faces) {
        const buffer = await storageService.loadFontBuffer(part.mediaId, part.fileName);
        if (buffer) {
          await registerFontBuffer(font.family, buffer, {
            weight: part.weight,
            style: part.style,
            unicodeRange: part.unicodeRange,
          });
        }
      }
    } else {
      const buffer = await storageService.loadFontBuffer(font.mediaId, font.fileName);
      if (buffer) {
        await registerFontBuffer(font.family, buffer);
      }
    }
  }
}

export async function getSystemFontFamilies(): Promise<string[]> {
  if (cachedSystemFonts) return cachedSystemFonts;
  if (!systemFontsPromise) {
    systemFontsPromise = (async () => {
      const collected = new Set<string>();

      // 1. Electron desktop OS registry / fontconfig bridge (silent, zero permissions needed)
      if (typeof window !== 'undefined' && window.scriptyDesktop?.getSystemFonts) {
        try {
          const osFonts = await window.scriptyDesktop.getSystemFonts();
          if (Array.isArray(osFonts)) {
            for (const f of osFonts) {
              if (typeof f === 'string' && f.trim()) collected.add(f.trim());
            }
          }
        } catch {
          // Fall through gracefully
        }
      }

      // 2. Browser Local Font Access API only if already granted (never trigger unprompted startup popups)
      if (
        collected.size === 0 &&
        typeof window !== 'undefined' &&
        typeof window.queryLocalFonts === 'function'
      ) {
        try {
          let granted = false;
          if (navigator.permissions?.query) {
            const status = await navigator.permissions.query({
              name: 'local-fonts' as PermissionName,
            });
            granted = status.state === 'granted';
          }
          if (granted) {
            const fonts = await window.queryLocalFonts();
            for (const f of fonts) {
              if (f.family?.trim()) collected.add(f.family.trim());
            }
          }
        } catch {
          // Unavailable or denied — fallback cleanly
        }
      }

      // 3. Fallback curated system families when OS discovery isn't available
      if (collected.size === 0) {
        for (const fallback of FALLBACK_SYSTEM_FONTS) {
          collected.add(fallback);
        }
      }

      const sorted = Array.from(collected).sort((a, b) => a.localeCompare(b));
      cachedSystemFonts = sorted;
      return sorted;
    })();
  }
  return systemFontsPromise;
}

export async function loadLocalFontFile(
  file: File,
  target: 'primary' | 'secondary'
): Promise<CustomFont | null> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext !== 'ttf' && ext !== 'otf' && ext !== 'woff2') return null;

  const fontId = createId('font');
  const family = file.name
    .replace(/\.(ttf|otf|woff2)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  const buffer = await storageService.saveFontFile(fontId, file, file.name);
  await registerFontBuffer(family, buffer);

  return {
    id: fontId,
    family: family || 'Custom Font',
    fileName: file.name,
    mediaId: fontId,
    format: ext,
    scriptTarget: target,
    source: 'local',
    addedAt: new Date().toISOString(),
  };
}

interface ParsedGoogleFontFace {
  subset: string;
  weight: string;
  style: string;
  url: string;
  unicodeRange?: string;
}

function parseGoogleCssFontFaces(cssText: string): ParsedGoogleFontFace[] {
  const results: ParsedGoogleFontFace[] = [];
  const blockRegex = /(?:\/\*\s*([a-z0-9-]+)\s*\*\/\s*)?@font-face\s*\{([\s\S]*?)\}/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(cssText)) !== null) {
    const subset = (match[1] || 'latin').toLowerCase();
    const body = match[2];

    const urlMatch = body.match(/src:\s*url\(([^)]+)\)\s*format\(['"]?woff2['"]?\)/i)
      || body.match(/src:\s*url\(([^)]+)\)/i);
    if (!urlMatch) continue;

    const url = urlMatch[1].replace(/^['"]|['"]$/g, '').trim();
    const weightMatch = body.match(/font-weight:\s*([^;]+)/i);
    const styleMatch = body.match(/font-style:\s*([^;]+)/i);
    const rangeMatch = body.match(/unicode-range:\s*([^;]+)/i);

    results.push({
      subset,
      weight: weightMatch ? weightMatch[1].trim() : '400',
      style: styleMatch ? styleMatch[1].trim() : 'normal',
      url,
      unicodeRange: rangeMatch ? rangeMatch[1].replace(/\s+/g, ' ').trim() : undefined,
    });
  }

  return results;
}

function selectPracticalFaces(
  faces: ParsedGoogleFontFace[],
  target: 'primary' | 'secondary'
): ParsedGoogleFontFace[] {
  const preferredSubsets =
    target === 'secondary'
      ? new Set(['bengali', 'latin', 'latin-ext', 'devanagari', 'arabic'])
      : new Set(['latin', 'latin-ext', 'bengali']);

  const filtered = faces.filter((f) => {
    if (f.style !== 'normal') return false;
    return preferredSubsets.has(f.subset);
  });

  const pool = filtered.length > 0 ? filtered : faces.filter((f) => f.style === 'normal');
  const fallbackPool = pool.length > 0 ? pool : faces;

  // Keep practical weights (regular + bold/semibold) so switching feels crisp and local cache stays small.
  const weightPriority = fallbackPool.filter((f) => f.weight === '400' || f.weight === '700' || f.weight === '600');
  const chosen = weightPriority.length > 0 ? weightPriority : fallbackPool;
  return chosen.slice(0, 8);
}

async function fetchGoogleFontsCss(family: string): Promise<string> {
  const encoded = encodeURIComponent(family).replace(/%20/g, '+');
  const candidates = [
    `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;600;700&display=swap`,
    `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;700&display=swap`,
    `https://fonts.googleapis.com/css2?family=${encoded}&display=swap`,
  ];

  let lastError: unknown = null;
  for (const url of candidates) {
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        return await resp.text();
      }
      lastError = new Error(`HTTP ${resp.status}`);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to fetch Google Fonts CSS');
}

export async function ensureGoogleFontCached(
  entry: GoogleFontCatalogEntry,
  target: 'primary' | 'secondary',
  existingCustomFonts: CustomFont[]
): Promise<{ font: CustomFont; alreadyCached: boolean }> {
  const existing = existingCustomFonts.find(
    (f) => f.family.toLowerCase() === entry.family.toLowerCase()
  );

  // Use existing locally cached buffers cleanly (works offline!)
  if (existing) {
    let hasAllBuffers = false;
    if (existing.faces && existing.faces.length > 0) {
      let ok = true;
      for (const part of existing.faces) {
        const buf = await storageService.loadFontBuffer(part.mediaId, part.fileName);
        if (!buf) {
          ok = false;
          break;
        }
        await registerFontBuffer(existing.family, buf, {
          weight: part.weight,
          style: part.style,
          unicodeRange: part.unicodeRange,
        });
      }
      hasAllBuffers = ok;
    } else {
      const buf = await storageService.loadFontBuffer(existing.mediaId, existing.fileName);
      if (buf) {
        await registerFontBuffer(existing.family, buf);
        hasAllBuffers = true;
      }
    }

    if (hasAllBuffers) {
      return { font: existing, alreadyCached: true };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new GoogleFontLoadError(
      'offline',
      `"${entry.family}" is not cached locally yet. Connect to the internet once to download it.`
    );
  }

  let cssText: string;
  try {
    cssText = await fetchGoogleFontsCss(entry.family);
  } catch {
    throw new GoogleFontLoadError(
      navigator.onLine === false ? 'offline' : 'network',
      `Could not download "${entry.family}". Check your internet connection and try again.`
    );
  }

  const parsedFaces = parseGoogleCssFontFaces(cssText);
  const selectedFaces = selectPracticalFaces(parsedFaces, target);
  if (selectedFaces.length === 0) {
    throw new GoogleFontLoadError(
      'unavailable',
      `No downloadable font files were returned for "${entry.family}".`
    );
  }

  const safeFamilySlug = entry.family.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '');
  const savedParts: CustomFontFacePart[] = [];

  try {
    const buffers = await Promise.all(
      selectedFaces.map(async (face) => {
        const res = await fetch(face.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { face, buffer: await res.arrayBuffer() };
      })
    );

    const fontId = createId('font');
    for (const { face, buffer } of buffers) {
      const partId = createId('font');
      const fileName = `${safeFamilySlug}-${face.subset}-${face.weight}.woff2`;
      await storageService.saveFontFile(
        partId,
        new Blob([buffer], { type: 'font/woff2' }),
        fileName
      );
      await registerFontBuffer(entry.family, buffer, {
        weight: face.weight,
        style: face.style,
        unicodeRange: face.unicodeRange,
      });
      savedParts.push({
        mediaId: partId,
        fileName,
        weight: face.weight,
        style: face.style,
        unicodeRange: face.unicodeRange,
        subset: face.subset,
      });
    }

    const cachedFont: CustomFont = {
      id: existing?.id || fontId,
      family: entry.family,
      fileName: savedParts[0].fileName,
      mediaId: savedParts[0].mediaId,
      format: 'woff2',
      scriptTarget: target,
      source: 'google',
      subsets: entry.subsets,
      faces: savedParts,
      addedAt: new Date().toISOString(),
    };

    return { font: cachedFont, alreadyCached: false };
  } catch {
    // Clean up any partial files if download failed partway
    for (const part of savedParts) {
      await storageService.deleteFontFile(part.mediaId, part.fileName);
    }
    throw new GoogleFontLoadError(
      navigator.onLine === false ? 'offline' : 'network',
      `Could not download "${entry.family}". Your current font was kept.`
    );
  }
}

export async function removeCustomFontAssets(font: CustomFont): Promise<void> {
  if (font.faces && font.faces.length > 0) {
    for (const part of font.faces) {
      await storageService.deleteFontFile(part.mediaId, part.fileName);
    }
  } else {
    await storageService.deleteFontFile(font.mediaId, font.fileName);
  }

  // Unregister matching faces from document.fonts & loadedFaceKeys
  const targetLower = font.family.toLowerCase();
  for (const key of Array.from(loadedFaceKeys)) {
    if (key.startsWith(`${targetLower}|`)) {
      loadedFaceKeys.delete(key);
    }
  }
  for (const face of Array.from(document.fonts)) {
    if (face.family.replace(/^['"]|['"]$/g, '').toLowerCase() === targetLower) {
      document.fonts.delete(face);
    }
  }
}

export function buildDualFontStack(primaryFont: string, secondaryFont: string): string {
  const primary = primaryFont.includes(' ') ? `"${primaryFont}"` : primaryFont;
  const secondary = secondaryFont.includes(' ') ? `"${secondaryFont}"` : secondaryFont;
  return `${primary}, ${secondary}, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
}

export function applyDualFontCSS(primaryFont: string, secondaryFont: string): void {
  const stack = buildDualFontStack(primaryFont, secondaryFont);
  document.documentElement.style.setProperty('--scripty-font-stack', stack);
}

const GENERIC_CSS_FONTS = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'inter',
  'noto sans bengali',
]);

export function isFontAvailableLocally(
  family: string | null | undefined,
  systemFonts: string[] = [],
  customFonts: CustomFont[] = []
): boolean {
  const clean = family?.trim();
  if (!clean) return false;
  const targetLower = clean.toLowerCase();

  if (customFonts.some((f) => f.family.toLowerCase() === targetLower)) {
    return true;
  }

  if (systemFonts.some((f) => f.toLowerCase() === targetLower)) {
    return true;
  }

  if (typeof document !== 'undefined' && document.fonts) {
    for (const face of Array.from(document.fonts)) {
      const normalized = face.family.replace(/^['"]|['"]$/g, '').trim().toLowerCase();
      if (normalized === targetLower && face.status !== 'error') {
        return true;
      }
    }
  }

  return GENERIC_CSS_FONTS.has(targetLower);
}

export interface ResolvedScriptFonts {
  primaryFont: string;
  secondaryFont: string;
  fontStack: string;
  primarySource: 'script' | 'app' | 'fallback';
  secondarySource: 'script' | 'app' | 'fallback';
  primaryMissing: boolean;
  secondaryMissing: boolean;
}

const SAFE_PRIMARY_FALLBACK = 'Inter';
const SAFE_SECONDARY_FALLBACK = 'Noto Sans Bengali';

/**
 * Deterministic 3-tier font resolution for a script or template:
 * 1. Script's primary/secondary font (when present & available locally)
 * 2. Settings UI primary/secondary font
 * 3. Safe system/editorial fallback ("Inter" / "Noto Sans Bengali" + sans-serif)
 */
export function resolveEffectiveScriptFonts(opts: {
  scriptTypography?: ScriptTypography;
  appPrimaryFont: string;
  appSecondaryFont: string;
  systemFonts?: string[];
  customFonts?: CustomFont[];
  systemFontsReady?: boolean;
}): ResolvedScriptFonts {
  const {
    scriptTypography,
    appPrimaryFont,
    appSecondaryFont,
    systemFonts = [],
    customFonts = [],
    systemFontsReady = false,
  } = opts;

  const checkUsable = (family: string | null | undefined): boolean => {
    const clean = family?.trim();
    if (!clean) return false;
    // Before OS enumeration settles, allow non-empty fonts optimistically so UI doesn't flash.
    if (!systemFontsReady) return true;
    return isFontAvailableLocally(clean, systemFonts, customFonts);
  };

  let primaryFont = SAFE_PRIMARY_FALLBACK;
  let primarySource: 'script' | 'app' | 'fallback' = 'fallback';
  let primaryMissing = false;

  const scriptPrimary = scriptTypography?.primaryFont?.trim();
  if (scriptPrimary) {
    if (checkUsable(scriptPrimary)) {
      primaryFont = scriptPrimary;
      primarySource = 'script';
    } else {
      primaryMissing = true;
    }
  }

  if (primarySource === 'fallback' && checkUsable(appPrimaryFont)) {
    primaryFont = appPrimaryFont.trim();
    primarySource = 'app';
  }

  let secondaryFont = SAFE_SECONDARY_FALLBACK;
  let secondarySource: 'script' | 'app' | 'fallback' = 'fallback';
  let secondaryMissing = false;

  const scriptSecondary = scriptTypography?.secondaryFont?.trim();
  if (scriptSecondary) {
    if (checkUsable(scriptSecondary)) {
      secondaryFont = scriptSecondary;
      secondarySource = 'script';
    } else {
      secondaryMissing = true;
    }
  }

  if (secondarySource === 'fallback' && checkUsable(appSecondaryFont)) {
    secondaryFont = appSecondaryFont.trim();
    secondarySource = 'app';
  }

  return {
    primaryFont,
    secondaryFont,
    fontStack: buildDualFontStack(primaryFont, secondaryFont),
    primarySource,
    secondarySource,
    primaryMissing,
    secondaryMissing,
  };
}
