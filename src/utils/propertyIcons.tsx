import React from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Bookmark,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clapperboard,
  Clock,
  FileText,
  Film,
  Flag,
  Flame,
  Folder,
  Gauge,
  Globe,
  Hash,
  Layers,
  Link2,
  List,
  Mic,
  Sparkles,
  Star,
  Tag,
  Tags,
  Type,
  User,
  Video,
} from 'lucide-react';
import type { InfoColumnType } from '../types/scripty';

export interface PropertyIconOption {
  name: string;
  label: string;
  keywords: string;
  Icon: LucideIcon;
}

export const PROPERTY_ICON_CATALOG: PropertyIconOption[] = [
  { name: 'Tag', label: 'Tag', keywords: 'tag category genre badge', Icon: Tag },
  { name: 'Tags', label: 'Tags', keywords: 'tags labels multi', Icon: Tags },
  { name: 'Calendar', label: 'Calendar', keywords: 'calendar date schedule year', Icon: Calendar },
  { name: 'Clock', label: 'Clock', keywords: 'clock time duration updated', Icon: Clock },
  { name: 'Film', label: 'Film', keywords: 'film movie cinema reel', Icon: Film },
  { name: 'Clapperboard', label: 'Clapper', keywords: 'clapper scene director cut', Icon: Clapperboard },
  { name: 'Hash', label: 'Hash', keywords: 'hash number count episode', Icon: Hash },
  { name: 'CheckCircle2', label: 'Status', keywords: 'status check done complete', Icon: CheckCircle2 },
  { name: 'Globe', label: 'Globe', keywords: 'globe web publish platform', Icon: Globe },
  { name: 'Sparkles', label: 'Sparkles', keywords: 'sparkles highlight hook idea', Icon: Sparkles },
  { name: 'Layers', label: 'Layers', keywords: 'layers stack series act', Icon: Layers },
  { name: 'Folder', label: 'Folder', keywords: 'folder project group space', Icon: Folder },
  { name: 'Star', label: 'Star', keywords: 'star rating favorite priority', Icon: Star },
  { name: 'Gauge', label: 'Progress', keywords: 'progress meter percentage gauge bar', Icon: Gauge },
  { name: 'Flag', label: 'Flag', keywords: 'flag milestone review target', Icon: Flag },
  { name: 'FileText', label: 'Document', keywords: 'file document notes script', Icon: FileText },
  { name: 'Link2', label: 'Link', keywords: 'link url reference source', Icon: Link2 },
  { name: 'User', label: 'Person', keywords: 'user person author host sponsor', Icon: User },
  { name: 'List', label: 'List', keywords: 'list dropdown select options', Icon: List },
  { name: 'CheckSquare', label: 'Checkbox', keywords: 'checkbox toggle uploaded bool', Icon: CheckSquare },
  { name: 'Type', label: 'Text', keywords: 'text title string word', Icon: Type },
  { name: 'Mic', label: 'Mic', keywords: 'mic voiceover audio narration', Icon: Mic },
  { name: 'Video', label: 'Video', keywords: 'video clip b-roll camera', Icon: Video },
  { name: 'Bookmark', label: 'Bookmark', keywords: 'bookmark save reference', Icon: Bookmark },
  { name: 'Flame', label: 'Flame', keywords: 'flame viral trending hot', Icon: Flame },
];

const ICON_MAP = new Map<string, LucideIcon>(
  PROPERTY_ICON_CATALOG.map((entry) => [entry.name, entry.Icon])
);

function resolvePropertyIcon(
  iconName?: string,
  colType?: InfoColumnType,
  systemKey?: 'created' | 'updated'
): LucideIcon {
  if (iconName && ICON_MAP.has(iconName)) {
    return ICON_MAP.get(iconName)!;
  }
  if (systemKey === 'created') return Calendar;
  if (systemKey === 'updated') return Clock;
  switch (colType) {
    case 'dropdown':
      return List;
    case 'multi-select':
      return Tags;
    case 'checkbox':
      return CheckSquare;
    case 'number':
      return Hash;
    case 'progress':
      return Gauge;
    case 'rating':
      return Star;
    default:
      return Type;
  }
}

export function renderPropertyIcon(
  iconName: string | undefined,
  colType: InfoColumnType | undefined,
  systemKey: 'created' | 'updated' | undefined,
  className: string
): React.ReactNode {
  const Icon = resolvePropertyIcon(iconName, colType, systemKey);
  return <Icon className={className} />;
}
