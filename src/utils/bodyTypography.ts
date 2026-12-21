import type { CSSProperties } from 'react';
import type { BodyFontSizePreset } from '../types/scripty';

export interface BodyTypographyPreset {
  id: BodyFontSizePreset;
  label: string;
  sizeLabel: string;
  fontSize: string;
  lineHeight: string;
}

export const BODY_TYPOGRAPHY_PRESETS: BodyTypographyPreset[] = [
  {
    id: 'default',
    label: 'Default',
    sizeLabel: '17px · 1.65',
    fontSize: '17px',
    lineHeight: '1.65',
  },
  {
    id: 'medium',
    label: 'Medium',
    sizeLabel: '19px · 1.72',
    fontSize: '19px',
    lineHeight: '1.72',
  },
  {
    id: 'comfortable',
    label: 'Comfortable',
    sizeLabel: '21px · 1.78',
    fontSize: '21px',
    lineHeight: '1.78',
  },
  {
    id: 'large',
    label: 'Large',
    sizeLabel: '23px · 1.85',
    fontSize: '23px',
    lineHeight: '1.85',
  },
];

export function resolveBodyTypographyPreset(
  preset?: BodyFontSizePreset | string
): BodyTypographyPreset {
  return (
    BODY_TYPOGRAPHY_PRESETS.find((p) => p.id === preset) ??
    BODY_TYPOGRAPHY_PRESETS[0]
  );
}

/**
 * Produces scoped CSS custom properties strictly for paragraph, quote, and list blocks.
 */
export function buildBodyTypographyStyle(preset?: BodyFontSizePreset | string): CSSProperties {
  const cfg = resolveBodyTypographyPreset(preset);
  return {
    '--script-body-font-size': cfg.fontSize,
    '--script-body-line-height': cfg.lineHeight,
  } as CSSProperties;
}
