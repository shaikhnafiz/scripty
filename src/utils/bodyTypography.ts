import type { CSSProperties } from 'react';
import type { BodyFontSizePreset } from '../types/scripty';

export interface BodyTypographyPreset {
  id: BodyFontSizePreset;
  label: string;
  sizeLabel: string;
  fontSize: string;
  lineHeight: string;
  cellPadY: string;
  cellPadX: string;
  cellMinHeight: string;
  tagPadY: string;
  tagGap: string;
}

export const BODY_TYPOGRAPHY_PRESETS: BodyTypographyPreset[] = [
  {
    id: 'compact',
    label: 'Compact',
    sizeLabel: '14px · 1.55',
    fontSize: '14px',
    lineHeight: '1.55',
    cellPadY: '0.5rem',
    cellPadX: '0.75rem',
    cellMinHeight: '42px',
    tagPadY: '0.125rem',
    tagGap: '0.25rem',
  },
  {
    id: 'default',
    label: 'Default',
    sizeLabel: '14px · 1.65',
    fontSize: '14px',
    lineHeight: '1.65',
    cellPadY: '0.625rem',
    cellPadX: '0.75rem',
    cellMinHeight: '46px',
    tagPadY: '0.125rem',
    tagGap: '0.25rem',
  },
  {
    id: 'comfortable',
    label: 'Comfortable',
    sizeLabel: '17px · 1.75',
    fontSize: '17px',
    lineHeight: '1.75',
    cellPadY: '0.75rem',
    cellPadX: '0.875rem',
    cellMinHeight: '54px',
    tagPadY: '0.25rem',
    tagGap: '0.375rem',
  },
  {
    id: 'large',
    label: 'Large',
    sizeLabel: '19px · 1.8',
    fontSize: '19px',
    lineHeight: '1.8',
    cellPadY: '0.875rem',
    cellPadX: '1rem',
    cellMinHeight: '60px',
    tagPadY: '0.3125rem',
    tagGap: '0.5rem',
  },
];

export function resolveBodyTypographyPreset(
  preset?: BodyFontSizePreset
): BodyTypographyPreset {
  return (
    BODY_TYPOGRAPHY_PRESETS.find((p) => p.id === preset) ??
    BODY_TYPOGRAPHY_PRESETS[1]
  );
}

/**
 * Produces scoped CSS custom properties for paragraph, quote, list, and table blocks.
 */
export function buildBodyTypographyStyle(preset?: BodyFontSizePreset): CSSProperties {
  const cfg = resolveBodyTypographyPreset(preset);
  return {
    '--script-body-font-size': cfg.fontSize,
    '--script-body-line-height': cfg.lineHeight,
    '--script-cell-pad-y': cfg.cellPadY,
    '--script-cell-pad-x': cfg.cellPadX,
    '--script-cell-min-height': cfg.cellMinHeight,
    '--script-tag-pad-y': cfg.tagPadY,
    '--script-tag-gap': cfg.tagGap,
  } as CSSProperties;
}
