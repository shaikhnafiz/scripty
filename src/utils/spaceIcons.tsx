import { Clapperboard, Film, Sparkles, Video, Zap } from 'lucide-react';

export const SPACE_ICONS = [
  { id: 'Film', Icon: Film },
  { id: 'Clapperboard', Icon: Clapperboard },
  { id: 'Zap', Icon: Zap },
  { id: 'Video', Icon: Video },
  { id: 'Sparkles', Icon: Sparkles },
];

export const SPACE_COLORS = ['#007AFF', '#5856D6', '#FF2D55', '#FF9500', '#34C759', '#AF52DE'];

export function renderSpaceIcon(
  iconName: string,
  className = 'w-5 h-5',
  color?: string
) {
  const found = SPACE_ICONS.find((i) => i.id === iconName);
  const IconComp = found ? found.Icon : Film;
  return <IconComp className={className} style={color ? { color } : undefined} />;
}
