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

export function resolveOptionColor(
  colorId: string | undefined,
  fallbackId = 'blue'
): OptionColorPreset {
  return (
    OPTION_COLOR_PRESETS.find((c) => c.id === colorId) ||
    OPTION_COLOR_PRESETS.find((c) => c.id === fallbackId) ||
    OPTION_COLOR_PRESETS[0]
  );
}
