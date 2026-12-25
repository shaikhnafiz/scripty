import type { BadgeColorId, ScriptBadge } from '../types/scripty';

export const BUILTIN_SCRIPT_BADGES: readonly ScriptBadge[] = [
  { id: 'broll', label: 'B-Roll', color: 'amber', builtIn: true },
  { id: 'cut', label: 'Cut', color: 'burgundy', builtIn: true },
  { id: 'sfx', label: 'SFX', color: 'plum', builtIn: true },
  { id: 'screen', label: 'Screen', color: 'slate', builtIn: true },
];

export const BADGE_COLOR_CHOICES: Array<{
  id: BadgeColorId;
  label: string;
  swatch: string;
}> = [
  { id: 'amber', label: 'Warm Ochre', swatch: '#B57B2E' },
  { id: 'burgundy', label: 'Burgundy', swatch: '#800020' },
  { id: 'rose', label: 'Editorial Rose', swatch: '#D45060' },
  { id: 'plum', label: 'Muted Plum', swatch: '#7C4B6E' },
  { id: 'slate', label: 'Studio Slate', swatch: '#4B647A' },
  { id: 'sage', label: 'Olive Sage', swatch: '#4D7358' },
];

const LIGHT_BADGE_STYLES: Record<
  BadgeColorId,
  { bg: string; border: string; text: string; dot: string }
> = {
  amber: {
    bg: 'rgba(181, 123, 46, 0.12)',
    border: 'rgba(181, 123, 46, 0.28)',
    text: '#7A4F16',
    dot: '#B57B2E',
  },
  burgundy: {
    bg: 'rgba(128, 0, 32, 0.09)',
    border: 'rgba(128, 0, 32, 0.22)',
    text: '#750924',
    dot: '#800020',
  },
  rose: {
    bg: 'rgba(212, 80, 96, 0.11)',
    border: 'rgba(212, 80, 96, 0.26)',
    text: '#9B2B3A',
    dot: '#D45060',
  },
  plum: {
    bg: 'rgba(124, 75, 110, 0.11)',
    border: 'rgba(124, 75, 110, 0.25)',
    text: '#613454',
    dot: '#7C4B6E',
  },
  slate: {
    bg: 'rgba(75, 100, 122, 0.11)',
    border: 'rgba(75, 100, 122, 0.25)',
    text: '#344B5F',
    dot: '#4B647A',
  },
  sage: {
    bg: 'rgba(77, 115, 88, 0.11)',
    border: 'rgba(77, 115, 88, 0.25)',
    text: '#2F563A',
    dot: '#4D7358',
  },
};

const DARK_BADGE_STYLES: Record<
  BadgeColorId,
  { bg: string; border: string; text: string; dot: string }
> = {
  amber: {
    bg: 'rgba(196, 146, 72, 0.16)',
    border: 'rgba(222, 174, 100, 0.30)',
    text: '#ECC88E',
    dot: '#DDA85E',
  },
  burgundy: {
    bg: 'rgba(158, 27, 59, 0.24)',
    border: 'rgba(232, 122, 136, 0.32)',
    text: '#F2B8C0',
    dot: '#E06575',
  },
  rose: {
    bg: 'rgba(212, 80, 96, 0.20)',
    border: 'rgba(232, 122, 136, 0.32)',
    text: '#F5BEC5',
    dot: '#E87A88',
  },
  plum: {
    bg: 'rgba(155, 105, 140, 0.18)',
    border: 'rgba(198, 152, 184, 0.30)',
    text: '#E4C4DA',
    dot: '#C28FB3',
  },
  slate: {
    bg: 'rgba(104, 138, 168, 0.18)',
    border: 'rgba(148, 182, 212, 0.30)',
    text: '#C6DDF0',
    dot: '#8BB2D3',
  },
  sage: {
    bg: 'rgba(98, 148, 112, 0.18)',
    border: 'rgba(142, 194, 156, 0.30)',
    text: '#C2E3CB',
    dot: '#84BE95',
  },
};

export function normalizeBadgeColorId(color?: string): BadgeColorId {
  if (
    color === 'amber' ||
    color === 'burgundy' ||
    color === 'rose' ||
    color === 'plum' ||
    color === 'slate' ||
    color === 'sage'
  ) {
    return color;
  }
  return 'rose';
}

export function normalizeCustomBadges(raw?: ScriptBadge[] | null): ScriptBadge[] {
  if (!Array.isArray(raw)) return [];
  const builtinIds = new Set(BUILTIN_SCRIPT_BADGES.map((b) => b.id));
  const seen = new Set<string>();
  const out: ScriptBadge[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 28) : '';
    if (!id || !label || builtinIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label,
      color: normalizeBadgeColorId(item.color),
      builtIn: false,
    });
  }
  return out;
}

export function resolveAllBadges(customBadges?: ScriptBadge[] | null): ScriptBadge[] {
  return [...BUILTIN_SCRIPT_BADGES, ...normalizeCustomBadges(customBadges)];
}

export function getBadgeVisualStyle(
  color: string,
  isDark: boolean
): { bg: string; border: string; text: string; dot: string } {
  const key = normalizeBadgeColorId(color);
  return isDark ? DARK_BADGE_STYLES[key] : LIGHT_BADGE_STYLES[key];
}
