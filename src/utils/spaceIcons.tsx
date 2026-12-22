import type { LucideIcon } from 'lucide-react';
import {
  Archive,
  Bookmark,
  BookOpen,
  Calendar,
  Camera,
  Clapperboard,
  Clock,
  Coffee,
  Compass,
  Feather,
  FileText,
  Film,
  Flag,
  Flame,
  Folder,
  Gamepad2,
  Globe,
  Hash,
  Heart,
  Layers,
  Lightbulb,
  List,
  Mic,
  Music,
  NotebookPen,
  Palette,
  PenTool,
  Podcast,
  Rocket,
  Sparkles,
  Star,
  Tag,
  Tv,
  User,
  Video,
  Zap,
} from 'lucide-react';

export interface SpaceIconOption {
  id: string;
  label: string;
  keywords: string;
  Icon: LucideIcon;
}

export const SPACE_ICONS: SpaceIconOption[] = [
  { id: 'Film', label: 'Film', keywords: 'film movie cinema reel script', Icon: Film },
  { id: 'Clapperboard', label: 'Clapper', keywords: 'clapperboard scene director production', Icon: Clapperboard },
  { id: 'Video', label: 'Video', keywords: 'video youtube shorts camera vlog', Icon: Video },
  { id: 'Camera', label: 'Camera', keywords: 'camera photo shoot lens', Icon: Camera },
  { id: 'Zap', label: 'Shorts / Spark', keywords: 'zap fast shorts reels hook flash', Icon: Zap },
  { id: 'Sparkles', label: 'Ideas', keywords: 'sparkles magic creative pitch', Icon: Sparkles },
  { id: 'Flame', label: 'Trending', keywords: 'flame viral hot trending', Icon: Flame },
  { id: 'Mic', label: 'Voiceover', keywords: 'mic podcast audio narration voice', Icon: Mic },
  { id: 'Podcast', label: 'Podcast', keywords: 'podcast broadcast radio talk', Icon: Podcast },
  { id: 'Music', label: 'Audio', keywords: 'music soundtrack score rhythm', Icon: Music },
  { id: 'Tv', label: 'Series', keywords: 'tv television show episode', Icon: Tv },
  { id: 'Rocket', label: 'Launch', keywords: 'rocket startup campaign growth', Icon: Rocket },
  { id: 'BookOpen', label: 'Story', keywords: 'book narrative storytelling literature', Icon: BookOpen },
  { id: 'Feather', label: 'Poetry', keywords: 'feather poetry prose lyric essay', Icon: Feather },
  { id: 'NotebookPen', label: 'Notebook', keywords: 'notebook draft scriptwriting journal', Icon: NotebookPen },
  { id: 'PenTool', label: 'Design', keywords: 'pen editorial creative craft', Icon: PenTool },
  { id: 'FileText', label: 'Document', keywords: 'file document notes outline', Icon: FileText },
  { id: 'Folder', label: 'Folder', keywords: 'folder archive collection space', Icon: Folder },
  { id: 'Layers', label: 'Series Stack', keywords: 'layers anthology season bundle', Icon: Layers },
  { id: 'Bookmark', label: 'Saved', keywords: 'bookmark reference swipe', Icon: Bookmark },
  { id: 'Star', label: 'Featured', keywords: 'star favorite highlight best', Icon: Star },
  { id: 'Flag', label: 'Milestone', keywords: 'flag target goal series', Icon: Flag },
  { id: 'Tag', label: 'Topic', keywords: 'tag category genre niche', Icon: Tag },
  { id: 'Globe', label: 'Social / Web', keywords: 'globe internet social channel facebook', Icon: Globe },
  { id: 'Compass', label: 'Explore', keywords: 'compass travel vlog documentary', Icon: Compass },
  { id: 'Lightbulb', label: 'Concept', keywords: 'lightbulb idea brainstorm concept', Icon: Lightbulb },
  { id: 'Heart', label: 'Passion', keywords: 'heart personal lifestyle vlog', Icon: Heart },
  { id: 'Gamepad2', label: 'Gaming', keywords: 'gaming esports stream letsplay', Icon: Gamepad2 },
  { id: 'Coffee', label: 'Casual', keywords: 'coffee chat daily lifestyle talk', Icon: Coffee },
  { id: 'Palette', label: 'Art', keywords: 'palette visual color art animation', Icon: Palette },
  { id: 'User', label: 'Personal', keywords: 'user profile creator avatar bio', Icon: User },
  { id: 'Calendar', label: 'Schedule', keywords: 'calendar timeline weekly plan', Icon: Calendar },
  { id: 'Clock', label: 'Timely', keywords: 'clock fast news recap', Icon: Clock },
  { id: 'Hash', label: 'Episodes', keywords: 'hash episode list series count', Icon: Hash },
  { id: 'List', label: 'Playlist', keywords: 'list queue playlist curation', Icon: List },
  { id: 'Archive', label: 'Vault', keywords: 'archive vault storage past', Icon: Archive },
];

export const SPACE_COLORS = [
  '#800020',
  '#D45060',
  '#4A1C2A',
  '#2B579A',
  '#248A3D',
];

const SPACE_ICON_MAP = new Map<string, LucideIcon>(
  SPACE_ICONS.map((entry) => [entry.id, entry.Icon])
);

export function renderSpaceIcon(
  iconName: string,
  className = 'w-5 h-5',
  color?: string,
  strokeWidth?: number
) {
  const IconComp = SPACE_ICON_MAP.get(iconName) || Film;
  return (
    <IconComp
      className={className}
      strokeWidth={strokeWidth}
      style={color ? { color } : undefined}
    />
  );
}

/**
 * Center-crops an uploaded avatar/DP image into a crisp square asset + compact Data URL
 * so Space rows render consistently without distorting aspect ratio.
 */
export async function prepareSquareAvatarImage(
  file: File,
  targetSize = 256
): Promise<{ blob: Blob; dataUrl: string }> {
  const fallbackDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined') {
    return { blob: file, dataUrl: fallbackDataUrl };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file'));
      el.src = fallbackDataUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      return { blob: file, dataUrl: fallbackDataUrl };
    }

    const side = Math.min(natW, natH);
    const sx = (natW - side) / 2;
    const sy = (natH - side) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: file, dataUrl: fallbackDataUrl };
    }
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

    const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(mime, 0.9);
    const blob = await new Promise<Blob>((resolve) => {
      canvas.toBlob((out) => resolve(out || file), mime, 0.9);
    });
    return { blob, dataUrl };
  } catch {
    return { blob: file, dataUrl: fallbackDataUrl };
  }
}
