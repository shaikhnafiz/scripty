export interface OptionColorPreset {
  id: string;
  label: string;
  bg: string;
  text: string;
  dot: string;
  docxFill: string;
  docxText: string;
}

export const OPTION_COLOR_PRESETS: OptionColorPreset[] = [
  {
    id: 'blue',
    label: 'Blue',
    bg: 'rgba(0, 122, 255, 0.12)',
    text: '#0066D6',
    dot: '#007AFF',
    docxFill: 'E5F1FF',
    docxText: '0066D6',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    bg: 'rgba(88, 86, 214, 0.12)',
    text: '#4B49C8',
    dot: '#5856D6',
    docxFill: 'ECEBFA',
    docxText: '4B49C8',
  },
  {
    id: 'green',
    label: 'Green',
    bg: 'rgba(52, 199, 89, 0.15)',
    text: '#1F7A34',
    dot: '#34C759',
    docxFill: 'E6F7EB',
    docxText: '1F7A34',
  },
  {
    id: 'amber',
    label: 'Amber',
    bg: 'rgba(255, 149, 0, 0.16)',
    text: '#B25000',
    dot: '#FF9500',
    docxFill: 'FFF2DC',
    docxText: 'B25000',
  },
  {
    id: 'rose',
    label: 'Rose',
    bg: 'rgba(255, 45, 85, 0.13)',
    text: '#C81E42',
    dot: '#FF2D55',
    docxFill: 'FFE6EC',
    docxText: 'C81E42',
  },
  {
    id: 'purple',
    label: 'Purple',
    bg: 'rgba(175, 82, 222, 0.14)',
    text: '#8932B8',
    dot: '#AF52DE',
    docxFill: 'F5E8FB',
    docxText: '8932B8',
  },
  {
    id: 'teal',
    label: 'Teal',
    bg: 'rgba(48, 176, 199, 0.15)',
    text: '#147A8C',
    dot: '#30B0C7',
    docxFill: 'E4F6F9',
    docxText: '147A8C',
  },
  {
    id: 'gray',
    label: 'Gray',
    bg: 'rgba(142, 142, 147, 0.14)',
    text: '#48484A',
    dot: '#8E8E93',
    docxFill: 'EFEFF4',
    docxText: '48484A',
  },
];

export const CURATED_TAG_COLOR_PRESETS: OptionColorPreset[] = OPTION_COLOR_PRESETS.filter((c) =>
  ['rose', 'amber', 'green', 'blue', 'purple'].includes(c.id)
);

function buildCustomHexOptionColor(hex: string): OptionColorPreset {
  const clean = hex.toUpperCase();
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);

  // Darken brighter hues slightly for crisp text legibility on soft tinted pill backgrounds
  const dr = Math.round(r * 0.72);
  const dg = Math.round(g * 0.72);
  const db = Math.round(b * 0.72);
  const textHex = `#${dr.toString(16).padStart(2, '0')}${dg.toString(16).padStart(2, '0')}${db.toString(16).padStart(2, '0')}`.toUpperCase();

  // Compute subtle light tint for DOCX export compatibility
  const fr = Math.round(255 - (255 - r) * 0.14);
  const fg = Math.round(255 - (255 - g) * 0.14);
  const fb = Math.round(255 - (255 - b) * 0.14);
  const fillHex = `${fr.toString(16).padStart(2, '0')}${fg.toString(16).padStart(2, '0')}${fb.toString(16).padStart(2, '0')}`.toUpperCase();

  return {
    id: clean,
    label: clean,
    bg: `rgba(${r}, ${g}, ${b}, 0.14)`,
    text: textHex,
    dot: clean,
    docxFill: fillHex,
    docxText: textHex.slice(1),
  };
}

import { getDocumentDarkTheme } from './theme';

function adaptHexForDarkPill(hex: string): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#F2EAE0';
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  // Lift chroma toward warm ivory (#F2EAE0) for crisp legibility on espresso surfaces
  const lr = Math.round(r + (242 - r) * 0.56);
  const lg = Math.round(g + (234 - g) * 0.56);
  const lb = Math.round(b + (224 - b) * 0.56);
  return `#${lr.toString(16).padStart(2, '0')}${lg.toString(16).padStart(2, '0')}${lb.toString(16).padStart(2, '0')}`.toUpperCase();
}

function toDarkPillPreset(preset: OptionColorPreset): OptionColorPreset {
  const m = /^#?([0-9a-f]{6})$/i.exec(preset.dot || preset.id);
  const bg = m
    ? `rgba(${Number.parseInt(m[1].slice(0, 2), 16)}, ${Number.parseInt(m[1].slice(2, 4), 16)}, ${Number.parseInt(m[1].slice(4, 6), 16)}, 0.22)`
    : preset.bg;
  return {
    ...preset,
    bg,
    text: adaptHexForDarkPill(preset.dot || preset.text),
  };
}

export function resolveOptionColor(
  colorId: string | undefined,
  fallbackId = 'blue',
  darkMode?: boolean
): OptionColorPreset {
  const isDark = darkMode ?? getDocumentDarkTheme();
  let resolved: OptionColorPreset;
  if (colorId && /^#[0-9a-fA-F]{6}$/.test(colorId.trim())) {
    resolved = buildCustomHexOptionColor(colorId.trim());
  } else {
    resolved =
      OPTION_COLOR_PRESETS.find((c) => c.id === colorId) ||
      OPTION_COLOR_PRESETS.find((c) => c.id === fallbackId) ||
      OPTION_COLOR_PRESETS[0];
  }
  return isDark ? toDarkPillPreset(resolved) : resolved;
}
