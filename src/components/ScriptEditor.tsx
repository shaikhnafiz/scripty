import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Clock,
  Code2,
  Columns2,
  Copy,
  Crosshair,
  Database,
  EyeOff,
  FileDown,
  FileText,
  Film,
  GripVertical,
  Handshake,
  Hash,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Image as ImageIcon,
  Info,
  LayoutTemplate,
  Lightbulb,
  List,
  ListCollapse,
  ListOrdered,
  Megaphone,
  MessageSquareQuote,
  Mic,
  Minus,
  MonitorPlay,
  MoonStar,
  MoreVertical,
  Palette,
  Pencil,
  Pilcrow,
  Pin,
  Pipette,
  Plus,
  Quote,
  RectangleVertical,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Smartphone,
  Sparkles,
  Sun,
  Table as TableIcon,
  Tag,
  Timer,
  Trash2,
  Type,
  Undo2,
  Video,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { createDefaultInfoTable } from '../data/seedData';
import {
  instantiateSceneSnippetBlocks,
  SCENE_SNIPPET_TEMPLATES,
  type SceneSnippetTemplate,
} from '../data/snippetTemplates';
import { triggerBlobDownload } from '../services/export/docxExport';
import { generateDocxBlobInBackground } from '../services/export/docxWorkerClient';
import { generateAndDownloadPdf } from '../services/export/pdfExport';
import { triggerTextScriptDownload } from '../services/export/textExport';
import {
  ensureGoogleFontCached,
  getSystemFontFamilies,
  GoogleFontLoadError,
  resolveEffectiveScriptFonts,
} from '../services/fonts/fontLoader';
import {
  type GoogleFontCatalogEntry,
  loadGoogleFontsCatalog,
} from '../services/fonts/googleFontsCatalog';
import { storageService } from '../services/storage/StorageService';
import type {
  BlockTextAlign,
  BlockType,
  BodyFontSizePreset,
  CardDisplayMode,
  CustomFont,
  InfoTableData,
  ScriptBadge,
  ScriptBlock,
  ScriptDocument,
  ScriptTemplate,
  ScriptTypography,
  SpotlightIntensity,
  TimingPacingPrefs,
  WriterMode,
  WriterModePrefs,
} from '../types/scripty';
import { getBadgeVisualStyle, resolveAllBadges } from '../utils/badges';
import {
  type CalloutCueKey,
  getBlockListItems,
  isListBlockType,
  makeRichFieldKey,
  mergeInlineHtml,
  parseRichFieldKey,
  resolveCalloutCueKey,
  splitBlockIntoListItems,
  splitInlineContentAtOffset,
  syncBlockFromListItems,
} from '../utils/listBlocks';
import {
  BODY_TYPOGRAPHY_PRESETS,
  buildBodyTypographyStyle,
  resolveBodyTypographyPreset,
} from '../utils/bodyTypography';
import {
  clampSpeakingWpm,
  collectScriptMediaRefs,
  computeIncrementalScriptMetrics,
  computeScriptMetrics,
  countBlockWords,
  countBlocksWords,
  createId,
  ensureTrailingParagraph,
  estimateSpeakingSeconds,
  extractFirstInlineImageId,
  extractInfoTable,
  formatCompactSpeakingTime,
  formatDuration,
  metricsFromWordCount,
  normalizeTemplateKeyword,
  normalizeTimingPacingPrefs,
} from '../utils/metrics';
import { type AnchorRect, computeApplePopoverPosition } from '../utils/popoverPosition';
import { isDarkInkColor, resolveThemeHighlight, useIsDarkTheme } from '../utils/theme';
import {
  getBlockHtml,
  plainTextToHtml,
  replaceAllInInlineHtml,
  sanitizeInlineHtml,
  stripTrailingTriggerFromBlock,
} from '../utils/richText';
import { AppleColorPickerPopover } from './AppleColorPickerPopover';
import { CustomBadgesModal } from './editor/CustomBadgesModal';
import { FindReplaceBar } from './editor/FindReplaceBar';
import { InlineBubbleMenu } from './editor/InlineBubbleMenu';
import { AudioBlockView, VideoBlockView } from './editor/MediaBlocks';
import {
  type RichEditableHandle,
  RichInlineField,
  type RichSelectionInfo,
} from './editor/RichInlineField';
import { ScriptPropertiesInspector } from './editor/ScriptPropertiesInspector';
import { TeleprompterOverlay } from './editor/TeleprompterOverlay';
import { WriterSpotlightOverlay } from './editor/WriterSpotlightOverlay';
import { FontPickerDropdown } from './FontPickerDropdown';
import { MediaImage } from './MediaImage';
import { Tooltip } from './Tooltip';

interface ScriptEditorProps {
  document: ScriptDocument;
  templates: ScriptTemplate[];
  defaultDisplayMode: CardDisplayMode;
  banglaFont: string;
  englishFont: string;
  customFonts?: CustomFont[];
  onCacheCustomFont?: (font: CustomFont) => void;
  writingEffectsEnabled: boolean;
  writerMode?: WriterMode;
  writerModePrefs?: WriterModePrefs;
  customBadges?: ScriptBadge[];
  timingPacingPrefs?: TimingPacingPrefs;
  saveStatus?: 'idle' | 'saving' | 'saved' | 'error';
  readOnlyReason?: string | null;
  onFlushSave?: () => void;
  onToggleWritingEffects: () => void;
  onChangeWriterMode?: (next: WriterMode) => void;
  onUpdateWriterModePrefs?: (next: WriterModePrefs) => void;
  onUpdateCustomBadges?: (next: ScriptBadge[]) => void;
  onUpdateTimingPacingPrefs?: (next: TimingPacingPrefs) => void;
  onChange: (doc: ScriptDocument) => void;
  onPatchScriptById?: (
    scriptId: string,
    updater: (latestDoc: ScriptDocument) => ScriptDocument
  ) => void;
  onBack: () => void;
  onSaveTemplate: (
    name: string,
    keyword: string,
    blocks: ScriptBlock[],
    paragraphFontSize: BodyFontSizePreset,
    previewMedia?: {
      previewMediaId?: string;
      thumbnailMediaId?: string;
      posterMediaId?: string;
    },
    overwriteTemplateId?: string,
    typography?: ScriptTypography,
    infoTable?: InfoTableData
  ) => void;
  onDeleteTemplate: (templateId: string) => void;
  templateEditMode?: {
    template: ScriptTemplate;
    hasUnsavedChanges: boolean;
    onOverwriteTemplate: (doc: ScriptDocument) => void;
    onSaveAsNewTemplate: (name: string, keyword: string, doc: ScriptDocument) => void;
    onRenameTemplate: (name: string, keyword: string) => void;
    onDeleteTemplate: () => void;
  };
}

interface SlashItem {
  id: string;
  label: string;
  category: 'Database' | 'Headings' | 'Blocks' | 'Cue Badges' | 'Scene Templates' | 'Media';
  icon: React.ReactNode;
  keywords: string;
  action: (blockId: string) => void;
}

const TEXT_COLORS = ['#1D1D1F', '#800020', '#D45060', '#007AFF', '#248A3D'];
const HIGHLIGHT_COLORS = ['', '#FCE7F3', '#F3E6D5', '#FFF2CC', '#DBEAFE'];

const TEXT_MERGEABLE_TYPES = new Set<BlockType>([
  'paragraph',
  'heading1',
  'heading2',
  'heading3',
  'heading4',
  'heading5',
  'heading6',
  'bullet-list',
  'numbered-list',
  'todo',
  'quote',
  'callout',
  'toggle',
]);

const CALLOUT_CUE_PRESETS: Array<{
  key: CalloutCueKey;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'lightbulb', label: 'Note', Icon: Lightbulb },
  { key: 'mic', label: '[Voiceover]', Icon: Mic },
  { key: 'volume2', label: '[SFX]', Icon: Volume2 },
  { key: 'video', label: '[B-Roll]', Icon: Video },
  { key: 'clapperboard', label: 'Scene Cue', Icon: Clapperboard },
  { key: 'zap', label: 'Hook / Beat', Icon: Zap },
  { key: 'pin', label: 'Reminder', Icon: Pin },
];

const CALLOUT_ICON_COMPONENT_MAP: Record<
  CalloutCueKey,
  React.ComponentType<{ className?: string }>
> = {
  lightbulb: Lightbulb,
  mic: Mic,
  volume2: Volume2,
  video: Video,
  clapperboard: Clapperboard,
  zap: Zap,
  pin: Pin,
};

function renderCalloutCueIcon(rawIcon?: string, className = 'w-4 h-4'): React.ReactNode {
  const IconComp = CALLOUT_ICON_COMPONENT_MAP[resolveCalloutCueKey(rawIcon)] || Lightbulb;
  return <IconComp className={className} />;
}

const SEGMENT_ICON_MAP: Record<
  SceneSnippetTemplate['id'],
  React.ComponentType<{ className?: string }>
> = {
  'youtube-long': Film,
  'shorts-reels': Smartphone,
  hook: Zap,
  'sponsor-segment': Handshake,
  cta: Megaphone,
};

function renderSegmentIcon(
  id: SceneSnippetTemplate['id'],
  className = 'w-4 h-4'
): React.ReactNode {
  const IconComp = SEGMENT_ICON_MAP[id] || LayoutTemplate;
  return <IconComp className={className} />;
}

function normalizeDisplayMode(mode?: string): CardDisplayMode {
  const m = (mode || '').toLowerCase().trim();
  if (m === 'poster' || m === 'poster-only') return 'poster';
  if (m === 'thumbnail' || m === 'thumb' || m === 'thumbnail-only') return 'thumbnail';
  if (m === 'hidden' || m === 'hide') return 'hidden';
  return 'both';
}

interface AutoResizeTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> {
  value: string;
  onChangeValue: (val: string) => void;
  resizeKey?: string;
  textareaRef?: (el: HTMLTextAreaElement | null) => void;
}

const AutoResizeTextarea: React.FC<AutoResizeTextareaProps> = ({
  value,
  onChangeValue,
  resizeKey,
  textareaRef,
  className = '',
  style,
  ...rest
}) => {
  const ref = useRef<HTMLTextAreaElement>(null);

  const assignRef = useCallback(
    (el: HTMLTextAreaElement | null) => {
      ref.current = el;
      textareaRef?.(el);
    },
    [textareaRef]
  );

  const syncHeight = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    syncHeight();
  }, [value, resizeKey, syncHeight]);

  useEffect(() => {
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [syncHeight]);

  return (
    <textarea
      ref={assignRef}
      rows={1}
      value={value}
      onChange={(e) => onChangeValue(e.target.value)}
      style={{ fontFamily: 'inherit', ...style }}
      className={`w-full resize-none break-words whitespace-normal overflow-visible bg-transparent outline-none pb-0.5 placeholder:font-[inherit] ${className}`}
      {...rest}
    />
  );
};

function TactileSwitch({ checked }: { checked: boolean }) {
  return (
    <span
      className={`w-[46px] h-[26px] sq-toggle-track p-[2.5px] transition-colors duration-200 motion-reduce:transition-none flex items-center border shrink-0 ${
        checked
          ? 'bg-gradient-to-b from-[#7B1A32] to-[#8F243E] border-[#6A1026]/45 shadow-[inset_0_1.5px_3px_rgba(32,0,8,0.28)]'
          : 'bg-[var(--sc-inset-deep)] border-[var(--sc-border-neutral)] shadow-[inset_0_1.5px_3px_rgba(0,0,0,0.14)]'
      }`}
    >
      <span
        className={`w-[19px] h-[19px] sq-toggle-thumb block transition-transform duration-150 ease-out motion-reduce:transition-none bg-gradient-to-b from-[#FFFFFF] via-[#FFFDF9] to-[#F3EBE0] border border-black/[0.06] shadow-[0_1.5px_3.5px_rgba(24,16,12,0.2),inset_0_1px_0_rgba(255,255,255,0.95)] ${
          checked ? 'translate-x-[20px]' : 'translate-x-0'
        }`}
      />
    </span>
  );
}

const MAX_HISTORY = 100;
const BLOCK_ROW_GAP = 16;
const VIRTUAL_OVERSCAN_PX = 950;

interface DocHistoryPatch {
  titleBefore: string;
  titleAfter: string;
  startIndex: number;
  removed: ScriptBlock[];
  inserted: ScriptBlock[];
  focusBeforeId?: string | null;
  focusAfterId?: string | null;
}

function cloneBlockForHistory(b: ScriptBlock): ScriptBlock {
  return b.tableData ? { ...b, tableData: b.tableData.map((r) => [...r]) } : b;
}

function computeBlockSliceDiff(
  prevBlocks: ScriptBlock[],
  nextBlocks: ScriptBlock[]
): { startIndex: number; removed: ScriptBlock[]; inserted: ScriptBlock[] } {
  let prefix = 0;
  const minLen = Math.min(prevBlocks.length, nextBlocks.length);
  while (prefix < minLen && prevBlocks[prefix] === nextBlocks[prefix]) {
    prefix += 1;
  }

  let prevEnd = prevBlocks.length;
  let nextEnd = nextBlocks.length;
  while (
    prevEnd > prefix &&
    nextEnd > prefix &&
    prevBlocks[prevEnd - 1] === nextBlocks[nextEnd - 1]
  ) {
    prevEnd -= 1;
    nextEnd -= 1;
  }

  return {
    startIndex: prefix,
    removed: prevBlocks.slice(prefix, prevEnd),
    inserted: nextBlocks.slice(prefix, nextEnd),
  };
}

function applyHistoryPatch(
  currentBlocks: ScriptBlock[],
  patch: DocHistoryPatch,
  direction: 'undo' | 'redo'
): ScriptBlock[] {
  const removeCount = direction === 'undo' ? patch.inserted.length : patch.removed.length;
  const insertItems = (direction === 'undo' ? patch.removed : patch.inserted).map(
    cloneBlockForHistory
  );
  const next = [...currentBlocks];
  next.splice(patch.startIndex, removeCount, ...insertItems);
  return next;
}

function estimateBlockHeight(block: ScriptBlock, showTimingMeta = false): number {
  const isSpeakable =
    block.type !== 'divider' &&
    block.type !== 'infotable' &&
    block.type !== 'image' &&
    block.type !== 'audio' &&
    block.type !== 'video';
  const metaExtra =
    (showTimingMeta && isSpeakable ? 22 : 0) +
    (block.badges && block.badges.length > 0 && !(showTimingMeta && isSpeakable) ? 22 : 0);

  switch (block.type) {
    case 'divider':
      return 34;
    case 'image':
      return 320 + (block.badges?.length ? 22 : 0);
    case 'audio':
      return 136 + (block.badges?.length ? 22 : 0);
    case 'video':
      return 260 + (block.badges?.length ? 22 : 0);
    case 'table':
      return 84 + Math.max(1, block.tableData?.length ?? 2) * 44 + metaExtra;
    case 'heading1':
      return 54 + metaExtra;
    case 'heading2':
      return 46 + metaExtra;
    case 'heading3':
    case 'heading4':
    case 'heading5':
    case 'heading6':
      return 40 + metaExtra;
    case 'toggle': {
      const lines =
        Math.max(1, Math.ceil((block.content || '').length / 68)) +
        ((block.content || '').match(/\n/g)?.length ?? 0);
      return (block.collapsed ? 56 : 56 + lines * 26) + metaExtra;
    }
    case 'bullet-list':
    case 'numbered-list':
    case 'todo': {
      const items = getBlockListItems(block);
      const itemLines = items.reduce(
        (acc, it) =>
          acc + Math.max(1, Math.ceil((it.content || '').length / 72)) + ((it.content || '').match(/\n/g)?.length ?? 0),
        0
      );
      const rowGaps = Math.max(0, items.length - 1) * 6;
      const extraPad = block.highlightColor ? 28 : 12;
      return Math.max(36, itemLines * 28 + rowGaps + extraPad) + metaExtra;
    }
    default: {
      const text = block.content || '';
      const lines =
        Math.max(1, Math.ceil(text.length / 72)) + (text.match(/\n/g)?.length ?? 0);
      const extraPad = block.highlightColor ? 28 : 12;
      return Math.max(36, lines * 28 + extraPad) + metaExtra;
    }
  }
}

function findBlockIndexAtOffset(
  layouts: { top: number; height: number }[],
  offsetY: number
): number {
  if (layouts.length === 0) return 0;
  let lo = 0;
  let hi = layouts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const slot = layouts[mid];
    if (slot.top + slot.height < offsetY) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

export const ScriptEditor: React.FC<ScriptEditorProps> = ({
  document: doc,
  templates,
  defaultDisplayMode,
  banglaFont,
  englishFont,
  customFonts = [],
  onCacheCustomFont,
  writingEffectsEnabled,
  writerMode = 'off',
  writerModePrefs = {
    spotlightIntensity: 'focused',
    lineFocusDimming: true,
    carriageRail: true,
    dayCarriageSlider: true,
    typewriterSliderEnabled: true,
    lampEnabled: true,
  },
  customBadges = [],
  timingPacingPrefs,
  saveStatus = 'saved',
  readOnlyReason = null,
  onFlushSave,
  onToggleWritingEffects,
  onChangeWriterMode,
  onUpdateWriterModePrefs,
  onUpdateCustomBadges,
  onUpdateTimingPacingPrefs,
  onChange,
  onPatchScriptById,
  onBack,
  onSaveTemplate,
  onDeleteTemplate,
  templateEditMode,
}) => {
  const isNightWriter = writerMode === 'night';
  const docRef = useRef<ScriptDocument>(doc);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);
  const isDayWriter = writerMode === 'day';
  const isWriterAny = writerMode !== 'off';
  const isAppDark = useIsDarkTheme();
  const isPaperDark = !isWriterAny && isAppDark;
  const isPanelDark = isNightWriter || isAppDark;
  const typewriterSliderEnabled =
    writerModePrefs.typewriterSliderEnabled ??
    (isDayWriter ? writerModePrefs.dayCarriageSlider : writerModePrefs.carriageRail) ??
    true;
  const lampEnabled = writerModePrefs.lampEnabled ?? true;
  const typewriterSliderActive = typewriterSliderEnabled;
  const toggleTypewriterSlider = () => {
    const next = !typewriterSliderEnabled;
    onUpdateWriterModePrefs?.({
      ...writerModePrefs,
      typewriterSliderEnabled: next,
      carriageRail: next,
      dayCarriageSlider: next,
    });
  };
  const toggleLampEnabled = () => {
    onUpdateWriterModePrefs?.({
      ...writerModePrefs,
      lampEnabled: !lampEnabled,
    });
  };
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(
    doc.blocks[0]?.id ?? null
  );
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [colorPaletteBlockId, setColorPaletteBlockId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [turnIntoMenu, setTurnIntoMenu] = useState<{
    blockId: string;
    anchor: AnchorRect;
  } | null>(null);
  const [customColorPopover, setCustomColorPopover] = useState<{
    blockId: string;
    target: 'text' | 'highlight';
    anchor: AnchorRect;
  } | null>(null);
  const [calloutIconMenu, setCalloutIconMenu] = useState<{
    blockId: string;
    anchor: AnchorRect;
  } | null>(null);
  const [badgePopover, setBadgePopover] = useState<{
    blockId: string;
    fieldKey?: string;
    anchor: AnchorRect;
    clickedBadgeEl?: HTMLElement;
    clickedBadgeId?: string;
    selectedIndex?: number;
  } | null>(null);
  const [pendingAutoFocusKey, setPendingAutoFocusKey] = useState<string | null>(null);
  const lastManualScrollAtRef = useRef<number>(0);
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [badgesModalOpen, setBadgesModalOpen] = useState(false);

  const timingEnabled = Boolean(timingPacingPrefs?.enabled);
  const timingWpm = timingPacingPrefs?.wpm;
  const timingPrefs = useMemo(
    () => normalizeTimingPacingPrefs({ enabled: timingEnabled, wpm: timingWpm }),
    [timingEnabled, timingWpm]
  );
  const timingPrefsRef = useRef<TimingPacingPrefs>(timingPrefs);
  useEffect(() => {
    timingPrefsRef.current = timingPrefs;
  }, [timingPrefs]);

  const updateTimingPacing = useCallback(
    (patch: Partial<TimingPacingPrefs>) => {
      const next = normalizeTimingPacingPrefs({ ...timingPrefsRef.current, ...patch });
      timingPrefsRef.current = next;
      onUpdateTimingPacingPrefs?.(next);
    },
    [onUpdateTimingPacingPrefs]
  );

  const allBadges = useMemo(() => resolveAllBadges(customBadges), [customBadges]);
  const badgeById = useMemo(() => {
    const map = new Map<string, ScriptBadge>();
    for (const badge of allBadges) {
      map.set(badge.id, badge);
    }
    return map;
  }, [allBadges]);
  const [dragBlockId, setDragBlockId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<{
    blockId: string;
    position: 'above' | 'below';
  } | null>(null);
  const [selectionInfo, setSelectionInfo] = useState<RichSelectionInfo | null>(null);
  const [bubbleLinkTrigger, setBubbleLinkTrigger] = useState(0);
  const [copiedCodeBlockId, setCopiedCodeBlockId] = useState<string | null>(null);

  // Undo / Redo 3-Part Authoritative Operation-Delta History Stack (past, present, future)
  const isApplyingHistoryRef = useRef(false);
  const historyRef = useRef<{
    docId: string;
    past: DocHistoryPatch[];
    future: DocHistoryPatch[];
    lastTypingAt: number;
    lastBurstStartAt: number;
    lastEditKey: string;
  }>({
    docId: doc.metadata.id,
    past: [],
    future: [],
    lastTypingAt: 0,
    lastBurstStartAt: 0,
    lastEditKey: '',
  });
  const [historyState, setHistoryState] = useState({
    docId: doc.metadata.id,
    canUndo: false,
    canRedo: false,
  });
  const canUndo = historyState.docId === doc.metadata.id && historyState.canUndo;
  const canRedo = historyState.docId === doc.metadata.id && historyState.canRedo;

  // Find & Replace
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  const menuRef = useRef<HTMLDivElement>(null);
  const rightPanelsRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const floatingPortalRef = useRef<HTMLDivElement>(null);
  const slashMenuRef = useRef<HTMLDivElement>(null);
  const bubblePortalRef = useRef<HTMLDivElement>(null);
  const colorBarRef = useRef<HTMLDivElement>(null);
  const activeBlockRowRef = useRef<HTMLDivElement>(null);
  const blockRowMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const blockInputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const richFieldRefs = useRef<Map<string, RichEditableHandle>>(new Map());
  const blockHeightsRef = useRef<Map<string, number>>(new Map());
  const blockRowObserverRef = useRef<ResizeObserver | null>(null);
  const layoutRafRef = useRef<number | null>(null);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [windowRange, setWindowRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: 60,
  });
  const blockLayoutsRef = useRef<{ top: number; height: number }[]>([]);
  const blockIndexMapRef = useRef<Map<string, number>>(new Map());

  const scheduleLayoutRefresh = useCallback(() => {
    if (layoutRafRef.current !== null) return;
    layoutRafRef.current = requestAnimationFrame(() => {
      layoutRafRef.current = null;
      setLayoutVersion((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const bid = el.getAttribute('data-block-id');
        if (!bid) continue;
        const h = Math.round(el.offsetHeight);
        if (h > 0 && Math.abs((blockHeightsRef.current.get(bid) ?? 0) - h) >= 2) {
          blockHeightsRef.current.set(bid, h);
          changed = true;
        }
      }
      if (changed) scheduleLayoutRefresh();
    });
    blockRowObserverRef.current = ro;
    for (const el of blockRowMapRef.current.values()) {
      ro.observe(el);
    }
    return () => {
      ro.disconnect();
      blockRowObserverRef.current = null;
      if (layoutRafRef.current !== null) {
        cancelAnimationFrame(layoutRafRef.current);
        layoutRafRef.current = null;
      }
    };
  }, [scheduleLayoutRefresh]);

  const registerBlockRow = useCallback(
    (blockId: string) => (el: HTMLDivElement | null) => {
      const prev = blockRowMapRef.current.get(blockId);
      if (prev && prev !== el) {
        blockRowObserverRef.current?.unobserve(prev);
      }
      if (el) {
        blockRowMapRef.current.set(blockId, el);
        blockRowObserverRef.current?.observe(el);
        const h = Math.round(el.offsetHeight);
        if (h > 0 && Math.abs((blockHeightsRef.current.get(blockId) ?? 0) - h) >= 2) {
          blockHeightsRef.current.set(blockId, h);
          scheduleLayoutRefresh();
        }
      } else {
        blockRowMapRef.current.delete(blockId);
      }
    },
    [scheduleLayoutRefresh]
  );

  const registerBlockInput = useCallback(
    (blockId: string) => (el: HTMLTextAreaElement | null) => {
      if (el) {
        blockInputRefs.current.set(blockId, el);
      } else {
        blockInputRefs.current.delete(blockId);
      }
    },
    []
  );

  const registerRichField = useCallback(
    (blockId: string) => (el: RichEditableHandle | null) => {
      if (el) richFieldRefs.current.set(blockId, el);
      else richFieldRefs.current.delete(blockId);
    },
    []
  );

  const scrollBlockIntoViewIfNeeded = useCallback((blockId: string, center = false) => {
    const scroller = scrollContainerRef.current;
    const { blockId: baseId } = parseRichFieldKey(blockId);
    const idx = blockIndexMapRef.current.get(baseId);
    if (!scroller || idx === undefined) return;
    if (!center && Date.now() - lastManualScrollAtRef.current < 450) return;
    const slot = blockLayoutsRef.current[idx];
    if (!slot) return;
    const viewTop = scroller.scrollTop;
    const viewBottom = viewTop + scroller.clientHeight;
    const headerOffset = blockListRef.current?.offsetTop ?? 180;
    const targetTop = slot.top + headerOffset;
    if (center) {
      scroller.scrollTo({
        top: Math.max(0, targetTop - scroller.clientHeight * 0.42),
        behavior: 'smooth',
      });
    } else if (targetTop < viewTop + 40 || targetTop + slot.height > viewBottom - 40) {
      scroller.scrollTop = Math.max(0, targetTop - scroller.clientHeight * 0.35);
    }
  }, []);

  const focusBlockAtEnd = useCallback(
    (fieldKey: string, caretOffset?: number, options?: { preventScroll?: boolean }) => {
      const { blockId } = parseRichFieldKey(fieldKey);
      setPendingAutoFocusKey(fieldKey);
      setFocusedBlockId(blockId);
      if (!options?.preventScroll) {
        scrollBlockIntoViewIfNeeded(blockId, false);
      }
      requestAnimationFrame(() => {
        const rich = richFieldRefs.current.get(fieldKey) || richFieldRefs.current.get(blockId);
        if (rich) {
          rich.focusAt(caretOffset);
          setPendingAutoFocusKey((cur) => (cur === fieldKey ? null : cur));
          document.dispatchEvent(new Event('selectionchange'));
          return;
        }
        const el = blockInputRefs.current.get(blockId);
        if (!el) return;
        el.focus({ preventScroll: true });
        setPendingAutoFocusKey((cur) => (cur === fieldKey ? null : cur));
        const pos =
          caretOffset !== undefined
            ? Math.max(0, Math.min(caretOffset, el.value.length))
            : el.value.length;
        if (typeof el.setSelectionRange === 'function') {
          el.setSelectionRange(pos, pos);
        }
        document.dispatchEvent(new Event('selectionchange'));
      });
    },
    [scrollBlockIntoViewIfNeeded]
  );

  // Single delegated document selectionchange listener replacing O(N) per-block listeners
  useEffect(() => {
    const handleDelegatedSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const node = sel.getRangeAt(0).commonAncestorContainer;
      const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
      const richHost = el?.closest<HTMLElement>('[data-rich-block-id]');
      if (!richHost || !paperRef.current?.contains(richHost)) return;
      const bid = richHost.getAttribute('data-rich-block-id');
      if (bid) {
        richFieldRefs.current.get(bid)?.inspectSelection();
      }
    };
    document.addEventListener('selectionchange', handleDelegatedSelectionChange);
    return () => document.removeEventListener('selectionchange', handleDelegatedSelectionChange);
  }, []);

  const [slashState, setSlashState] = useState<{
    blockId: string;
    fieldKey?: string;
    query: string;
    selectedIndex: number;
    anchor: AnchorRect;
  } | null>(null);

  const [hashState, setHashState] = useState<{
    blockId: string;
    fieldKey?: string;
    query: string;
    selectedIndex: number;
  } | null>(null);

  const [undoBlocksSnapshot, setUndoBlocksSnapshot] = useState<ScriptBlock[] | null>(null);
  const [pendingTemplatePrompt, setPendingTemplatePrompt] = useState<{
    template: ScriptTemplate;
    blockId: string;
  } | null>(null);

  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplKeyword, setTplKeyword] = useState('');
  const [overwriteConfirmOpen, setOverwriteConfirmOpen] = useState(false);
  const [saveCopyModal, setSaveCopyModal] = useState<{ name: string; keyword: string } | null>(
    null
  );
  const [renameTplModal, setRenameTplModal] = useState<{ name: string; keyword: string } | null>(
    null
  );
  const [deleteTplConfirmOpen, setDeleteTplConfirmOpen] = useState(false);
  const [discardLeaveConfirmOpen, setDiscardLeaveConfirmOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const [systemFontsReady, setSystemFontsReady] = useState(false);
  const [googleFonts, setGoogleFonts] = useState<GoogleFontCatalogEntry[]>([]);
  const [loadingScriptFont, setLoadingScriptFont] = useState<{
    target: 'primary' | 'secondary';
    family: string;
  } | null>(null);
  const [scriptFontNotice, setScriptFontNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getSystemFontFamilies().then((list) => {
      if (active) {
        setSystemFonts(list);
        setSystemFontsReady(true);
      }
    });
    void loadGoogleFontsCatalog().then((catalog) => {
      if (active) setGoogleFonts(catalog);
    });
    return () => {
      active = false;
    };
  }, []);

  const thumbInputRef = useRef<HTMLInputElement>(null);
  const posterInputRef = useRef<HTMLInputElement>(null);
  const blockImageInputRef = useRef<HTMLInputElement>(null);
  const blockAudioInputRef = useRef<HTMLInputElement>(null);
  const pendingImageBlockId = useRef<string | null>(null);
  const pendingAudioBlockId = useRef<string | null>(null);

  const effectiveFonts = useMemo(
    () =>
      resolveEffectiveScriptFonts({
        scriptTypography: doc.metadata.typography,
        appPrimaryFont: englishFont,
        appSecondaryFont: banglaFont,
        systemFonts,
        customFonts,
        systemFontsReady,
      }),
    [banglaFont, customFonts, doc.metadata.typography, englishFont, systemFonts, systemFontsReady]
  );
  const fontStack = effectiveFonts.fontStack;

  const isBodyCompletelyBlank = useMemo(
    () =>
      doc.blocks.length === 1 &&
      doc.blocks[0].type === 'paragraph' &&
      doc.blocks[0].content === '',
    [doc.blocks]
  );

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2600);
  }, []);

  const syncHistoryState = useCallback(() => {
    const h = historyRef.current;
    setHistoryState({
      docId: h.docId,
      canUndo: h.past.length > 0,
      canRedo: h.future.length > 0,
    });
  }, []);

  const areBlocksEqual = (a: ScriptBlock[], b: ScriptBlock[]): boolean => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      const y = b[i];
      if (x === y) continue;
      if (
        x.id !== y.id ||
        x.type !== y.type ||
        x.content !== y.content ||
        (x.htmlContent || '') !== (y.htmlContent || '') ||
        x.textAlign !== y.textAlign ||
        x.label !== y.label ||
        x.checked !== y.checked ||
        x.calloutIcon !== y.calloutIcon ||
        x.codeLanguage !== y.codeLanguage ||
        x.textColor !== y.textColor ||
        x.highlightColor !== y.highlightColor ||
        x.collapsed !== y.collapsed ||
        (x.badges?.join('|') || '') !== (y.badges?.join('|') || '') ||
        x.imageId !== y.imageId ||
        x.imageCaption !== y.imageCaption ||
        x.audioId !== y.audioId ||
        x.audioTitle !== y.audioTitle ||
        x.videoUrl !== y.videoUrl ||
        x.videoCaption !== y.videoCaption
      ) {
        return false;
      }
      if (x.tableData || y.tableData) {
        if (JSON.stringify(x.tableData) !== JSON.stringify(y.tableData)) return false;
      }
    }
    return true;
  };

  const breakHistoryBurst = useCallback(() => {
    historyRef.current.lastEditKey = '';
    historyRef.current.lastTypingAt = 0;
  }, []);

  const updateDoc = useCallback(
    (
      nextBlocks: ScriptBlock[],
      metaPatch?: Partial<ScriptDocument['metadata']>,
      options?: { skipHistory?: boolean; immediateHistory?: boolean; editKey?: string }
    ) => {
      if (readOnlyReason) return;
      const curDoc = docRef.current;
      const normalizedBlocks = ensureTrailingParagraph(nextBlocks);
      const nextTitle = metaPatch?.title !== undefined ? metaPatch.title : curDoc.metadata.title;

      const diff = computeBlockSliceDiff(curDoc.blocks, normalizedBlocks);
      const blocksChanged =
        diff.removed.length !== diff.inserted.length ||
        !areBlocksEqual(diff.removed, diff.inserted);
      const titleChanged = curDoc.metadata.title !== nextTitle;

      if (!options?.skipHistory && !isApplyingHistoryRef.current) {
        const h = historyRef.current;
        if (h.docId !== curDoc.metadata.id) {
          h.docId = curDoc.metadata.id;
          h.past = [];
          h.future = [];
          h.lastTypingAt = 0;
          h.lastBurstStartAt = 0;
          h.lastEditKey = '';
        }

        if (blocksChanged || titleChanged) {
          const now = Date.now();
          const blockIdSig = diff.inserted[0]?.id || diff.removed[0]?.id || 'slice';
          const editKey =
            options?.editKey ||
            (titleChanged && !blocksChanged
              ? 'title'
              : `${diff.startIndex}:${diff.removed.length}:${diff.inserted.length}:${blockIdSig}`);
          const prevLast = h.past[h.past.length - 1];
          const canCoalesceSingleBlock =
            !options?.immediateHistory &&
            prevLast &&
            editKey === h.lastEditKey &&
            diff.removed.length === 1 &&
            diff.inserted.length === 1 &&
            prevLast.removed.length === 1 &&
            prevLast.inserted.length === 1 &&
            prevLast.startIndex === diff.startIndex &&
            now - h.lastTypingAt < 500 &&
            now - h.lastBurstStartAt < 1800;

          if (canCoalesceSingleBlock) {
            prevLast.inserted = diff.inserted.map(cloneBlockForHistory);
            prevLast.titleAfter = nextTitle;
            prevLast.focusAfterId = diff.inserted[0]?.id ?? prevLast.focusAfterId;
          } else {
            const patch: DocHistoryPatch = {
              titleBefore: curDoc.metadata.title,
              titleAfter: nextTitle,
              startIndex: diff.startIndex,
              removed: diff.removed.map(cloneBlockForHistory),
              inserted: diff.inserted.map(cloneBlockForHistory),
              focusBeforeId: diff.removed[0]?.id ?? diff.inserted[0]?.id ?? null,
              focusAfterId: diff.inserted[0]?.id ?? diff.removed[0]?.id ?? null,
            };
            h.past.push(patch);
            if (h.past.length > MAX_HISTORY) h.past.shift();
            h.lastBurstStartAt = now;
          }
          h.lastTypingAt = now;
          h.lastEditKey = editKey;
          h.future = [];
          syncHistoryState();
        }
      }

      const metrics =
        typeof curDoc.metadata.wordCount === 'number' && curDoc.blocks.length > 0
          ? computeIncrementalScriptMetrics(
              curDoc.metadata.wordCount,
              diff.removed,
              diff.inserted
            )
          : metricsFromWordCount(countBlocksWords(normalizedBlocks));

      const hasImageOrAudioInDelta =
        diff.removed.some((b) => Boolean(b.imageId || b.audioId || b.type === 'image')) ||
        diff.inserted.some((b) => Boolean(b.imageId || b.audioId || b.type === 'image'));

      const firstInlineImageId =
        !hasImageOrAudioInDelta && curDoc.metadata.firstInlineImageId !== undefined
          ? curDoc.metadata.firstInlineImageId
          : hasImageOrAudioInDelta
            ? extractFirstInlineImageId(normalizedBlocks)
            : curDoc.metadata.firstInlineImageId;

      const hasInfoTableInDelta =
        diff.removed.some((b) => b.type === 'infotable') ||
        diff.inserted.some((b) => b.type === 'infotable');

      const mergedMeta: ScriptDocument['metadata'] = {
        ...curDoc.metadata,
        ...metaPatch,
        ...metrics,
        infoTable:
          metaPatch?.infoTable ??
          (hasInfoTableInDelta ? extractInfoTable(normalizedBlocks) : undefined) ??
          curDoc.metadata.infoTable,
        firstInlineImageId,
        updatedAt: new Date().toISOString(),
      };
      if (
        hasImageOrAudioInDelta ||
        metaPatch?.thumbnailMediaId !== undefined ||
        metaPatch?.posterMediaId !== undefined ||
        !Array.isArray(curDoc.metadata.mediaRefs)
      ) {
        mergedMeta.mediaRefs = collectScriptMediaRefs(mergedMeta, normalizedBlocks);
      }

      const nextDoc: ScriptDocument = {
        metadata: mergedMeta,
        blocks: normalizedBlocks,
      };
      docRef.current = nextDoc;
      onChange(nextDoc);
    },
    [onChange, readOnlyReason, syncHistoryState]
  );

  const handleUndo = useCallback(() => {
    const curDoc = docRef.current;
    const h = historyRef.current;
    if (isApplyingHistoryRef.current || h.docId !== curDoc.metadata.id || h.past.length === 0) {
      return;
    }
    isApplyingHistoryRef.current = true;
    const patch = h.past.pop()!;
    h.future.push(patch);
    if (h.future.length > MAX_HISTORY) h.future.shift();
    h.lastTypingAt = 0;
    h.lastBurstStartAt = 0;
    h.lastEditKey = '';
    syncHistoryState();

    const nextBlocks = applyHistoryPatch(curDoc.blocks, patch, 'undo');
    updateDoc(
      nextBlocks,
      patch.titleBefore !== curDoc.metadata.title ? { title: patch.titleBefore } : undefined,
      { skipHistory: true }
    );
    setSelectionInfo(null);
    const titleOnly =
      patch.removed.length === 0 &&
      patch.inserted.length === 0 &&
      patch.titleBefore !== curDoc.metadata.title;
    if (titleOnly) {
      requestAnimationFrame(() => document.dispatchEvent(new Event('selectionchange')));
    } else {
      const targetId =
        patch.removed[0]?.id ||
        patch.focusBeforeId ||
        nextBlocks[Math.min(patch.startIndex, Math.max(0, nextBlocks.length - 1))]?.id ||
        nextBlocks[0]?.id;
      if (targetId) focusBlockAtEnd(targetId);
    }
    requestAnimationFrame(() => {
      isApplyingHistoryRef.current = false;
    });
  }, [focusBlockAtEnd, syncHistoryState, updateDoc]);

  const handleRedo = useCallback(() => {
    const curDoc = docRef.current;
    const h = historyRef.current;
    if (isApplyingHistoryRef.current || h.docId !== curDoc.metadata.id || h.future.length === 0) {
      return;
    }
    isApplyingHistoryRef.current = true;
    const patch = h.future.pop()!;
    h.past.push(patch);
    if (h.past.length > MAX_HISTORY) h.past.shift();
    h.lastTypingAt = 0;
    h.lastBurstStartAt = 0;
    h.lastEditKey = '';
    syncHistoryState();

    const nextBlocks = applyHistoryPatch(curDoc.blocks, patch, 'redo');
    updateDoc(
      nextBlocks,
      patch.titleAfter !== curDoc.metadata.title ? { title: patch.titleAfter } : undefined,
      { skipHistory: true }
    );
    setSelectionInfo(null);
    const titleOnly =
      patch.removed.length === 0 &&
      patch.inserted.length === 0 &&
      patch.titleAfter !== curDoc.metadata.title;
    if (titleOnly) {
      requestAnimationFrame(() => document.dispatchEvent(new Event('selectionchange')));
    } else {
      const targetId =
        patch.inserted[0]?.id ||
        patch.focusAfterId ||
        nextBlocks[Math.min(patch.startIndex, Math.max(0, nextBlocks.length - 1))]?.id ||
        nextBlocks[0]?.id;
      if (targetId) focusBlockAtEnd(targetId);
    }
    requestAnimationFrame(() => {
      isApplyingHistoryRef.current = false;
    });
  }, [focusBlockAtEnd, syncHistoryState, updateDoc]);

  const updateMetadata = useCallback(
    (
      patchOrUpdater:
        | Partial<ScriptDocument['metadata']>
        | ((prev: ScriptDocument['metadata']) => Partial<ScriptDocument['metadata']>)
    ) => {
      if (readOnlyReason) return;
      const curDoc = docRef.current;
      const patch =
        typeof patchOrUpdater === 'function'
          ? patchOrUpdater(curDoc.metadata)
          : patchOrUpdater;
      const nextMeta: ScriptDocument['metadata'] = {
        ...curDoc.metadata,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      nextMeta.mediaRefs = collectScriptMediaRefs(nextMeta, curDoc.blocks);
      const nextDoc: ScriptDocument = {
        ...curDoc,
        metadata: nextMeta,
      };
      docRef.current = nextDoc;
      onChange(nextDoc);
    },
    [onChange, readOnlyReason]
  );

  const applyTemplateBlocks = (
    template: ScriptTemplate,
    mode: 'replace' | 'insert',
    targetBlockId?: string
  ) => {
    setUndoBlocksSnapshot(doc.blocks);
    const instantiated: ScriptBlock[] = template.blocks.map((b) => ({
      ...b,
      id: createId('blk'),
      tableData: b.tableData ? b.tableData.map((r) => [...r]) : undefined,
      infoTable: b.infoTable
        ? {
            columns: b.infoTable.columns.map((c) => ({
              ...c,
              options: c.options ? [...c.options] : undefined,
              optionColors: c.optionColors ? { ...c.optionColors } : undefined,
            })),
            values: { ...b.infoTable.values },
          }
        : undefined,
    }));

    const tplInfoTable = extractInfoTable(instantiated);
    const bodyOnlyBlocks = instantiated.filter((b) => b.type !== 'infotable');

    const tplPreset = resolveBodyTypographyPreset(template.paragraphFontSize).id;
    const hasScriptCustomFonts = Boolean(
      doc.metadata.typography?.primaryFont || doc.metadata.typography?.secondaryFont
    );
    const templateMetaPatch: Partial<ScriptDocument['metadata']> = {
      appliedTemplateId: template.id,
      templateBodyFontSizePreset: tplPreset,
      bodyFontSizePreset: undefined,
      ...(mode === 'replace' || !hasScriptCustomFonts
        ? {
            typography: template.typography ? { ...template.typography } : undefined,
          }
        : {}),
      ...(tplInfoTable && !doc.metadata.infoTable ? { infoTable: tplInfoTable } : {}),
    };

    if (mode === 'replace') {
      updateDoc(bodyOnlyBlocks, templateMetaPatch);
      setFocusedBlockId(bodyOnlyBlocks[0]?.id ?? null);
    } else {
      const idx = targetBlockId
        ? doc.blocks.findIndex((b) => b.id === targetBlockId)
        : doc.blocks.length - 1;
      const next = [...doc.blocks];
      next.splice(idx + 1, 0, ...bodyOnlyBlocks);
      updateDoc(next, templateMetaPatch);
      setFocusedBlockId(bodyOnlyBlocks[0]?.id ?? null);
    }
    showToast(`Applied #${template.keyword}`);
  };

  const stripTrigger = useCallback(
    (blockIdOrKey: string, prefixChar: '/' | '#'): ScriptBlock[] => {
      const { blockId, itemId } = parseRichFieldKey(blockIdOrKey);
      return docRef.current.blocks.map((b) => {
        if (b.id !== blockId) return b;
        if (itemId && isListBlockType(b.type)) {
          const updatedItems = getBlockListItems(b).map((it) => {
            if (it.id !== itemId) return it;
            const stripped = stripTrailingTriggerFromBlock(
              it.content,
              it.htmlContent,
              prefixChar
            );
            return {
              ...it,
              content: stripped.content,
              htmlContent: stripped.htmlContent,
            };
          });
          return syncBlockFromListItems(b, updatedItems);
        }
        const stripped = stripTrailingTriggerFromBlock(b.content, b.htmlContent, prefixChar);
        return {
          ...b,
          content: stripped.content,
          htmlContent: stripped.htmlContent,
        };
      });
    },
    []
  );

  const insertSceneSnippet = useCallback(
    (snippet: SceneSnippetTemplate, targetBlockIdOrKey?: string, stripSlash = false) => {
      const { blockId: resolvedTargetId } = targetBlockIdOrKey
        ? parseRichFieldKey(targetBlockIdOrKey)
        : { blockId: focusedBlockId ?? '' };
      const baseBlocks =
        stripSlash && targetBlockIdOrKey
          ? stripTrigger(targetBlockIdOrKey, '/')
          : docRef.current.blocks;
      const inserted = instantiateSceneSnippetBlocks(snippet);
      if (inserted.length === 0) return;

      const targetIdx = resolvedTargetId
        ? baseBlocks.findIndex((b) => b.id === resolvedTargetId)
        : -1;
      const targetBlk = targetIdx >= 0 ? baseBlocks[targetIdx] : undefined;
      const shouldReplaceBlankTarget =
        targetBlk !== undefined &&
        targetBlk.type === 'paragraph' &&
        targetBlk.content.trim() === '' &&
        !targetBlk.htmlContent?.includes('data-scripty-badge') &&
        (!targetBlk.badges || targetBlk.badges.length === 0);

      const next = [...baseBlocks];
      if (shouldReplaceBlankTarget) {
        next.splice(targetIdx, 1, ...inserted);
      } else if (targetIdx >= 0) {
        next.splice(targetIdx + 1, 0, ...inserted);
      } else {
        const lastIdx = next.length - 1;
        const lastBlk = next[lastIdx];
      const hasTrailingBlockContent =
        lastIdx >= 0 &&
        (lastBlk.type !== 'paragraph' ||
          lastBlk.content.trim() !== '' ||
          Boolean(lastBlk.htmlContent?.includes('data-scripty-badge')) ||
          Boolean(lastBlk.badges?.length));
      if (lastIdx >= 0 && !hasTrailingBlockContent) {
        next.splice(lastIdx, 1, ...inserted);
      } else {
        next.push(...inserted);
      }
      }

      setSlashState(null);
      updateDoc(next, undefined, { immediateHistory: true });
      const firstBlk = inserted[0];
      const focusKey = isListBlockType(firstBlk.type)
        ? makeRichFieldKey(firstBlk.id, getBlockListItems(firstBlk)[0]?.id)
        : firstBlk.id;
      focusBlockAtEnd(focusKey);
      showToast(`Inserted ${snippet.label}`);
    },
    [focusBlockAtEnd, focusedBlockId, showToast, stripTrigger, updateDoc]
  );

  const insertOrAttachBadge = useCallback(
    (blockIdOrKey: string, badge: ScriptBadge, replaceSlashTrigger = false) => {
      const { blockId } = parseRichFieldKey(blockIdOrKey);
      const richHandle =
        richFieldRefs.current.get(blockIdOrKey) || richFieldRefs.current.get(blockId);
      if (richHandle) {
        setSlashState(null);
        richHandle.insertInlineBadge(badge, replaceSlashTrigger);
        return;
      }
      const next = docRef.current.blocks.map((b) => {
        if (b.id !== blockId) return b;
        const current = Array.isArray(b.badges) ? b.badges : [];
        const exists = current.includes(badge.id);
        const updated = exists
          ? current.filter((id) => id !== badge.id)
          : [...current, badge.id];
        return {
          ...b,
          badges: updated.length > 0 ? updated : undefined,
        };
      });
      updateDoc(next, undefined, { immediateHistory: true });
    },
    [updateDoc]
  );

  const handleClickInlineBadge = useCallback(
    (fieldKey: string, badgeEl: HTMLElement, badgeId: string) => {
      const { blockId } = parseRichFieldKey(fieldKey);
      const rect = badgeEl.getBoundingClientRect();
      setTurnIntoMenu(null);
      setColorPaletteBlockId(null);
      setCustomColorPopover(null);
      setBadgePopover({
        blockId,
        fieldKey,
        clickedBadgeEl: badgeEl,
        clickedBadgeId: badgeId,
        anchor: {
          top: rect.top,
          left: rect.left,
          bottom: rect.bottom,
          right: rect.right,
        },
      });
    },
    []
  );

  const convertBlockType = useCallback(
    (blockIdOrKey: string, newType: BlockType, extra?: Partial<ScriptBlock>) => {
      const { blockId } = parseRichFieldKey(blockIdOrKey);
      const strippedBlocks = stripTrigger(blockIdOrKey, '/');
      const next = strippedBlocks.map((b) => {
        if (b.id !== blockId) return b;
        if (isListBlockType(newType)) {
          const seedItems = isListBlockType(b.type)
            ? getBlockListItems(b)
            : splitBlockIntoListItems(b.content, b.htmlContent);
          return syncBlockFromListItems(
            {
              ...b,
              type: newType,
              ...extra,
            },
            seedItems.map((it) => ({
              ...it,
              checked: newType === 'todo' ? Boolean(it.checked) : undefined,
            }))
          );
        }
        return {
          ...b,
          type: newType,
          listItems: undefined,
          checked: undefined,
          htmlContent: newType === 'code' || newType === 'divider' ? undefined : b.htmlContent,
          ...extra,
        };
      });
      updateDoc(next, undefined, { immediateHistory: true });
      setSlashState(null);
      const updatedBlock = next.find((b) => b.id === blockId);
      const focusTarget =
        updatedBlock && isListBlockType(updatedBlock.type)
          ? makeRichFieldKey(updatedBlock.id, getBlockListItems(updatedBlock)[0]?.id)
          : blockId;
      focusBlockAtEnd(focusTarget);
    },
    [focusBlockAtEnd, stripTrigger, updateDoc]
  );

  const slashItems: SlashItem[] = useMemo(() => {
    const headingIcons = [
      Heading1,
      Heading2,
      Heading3,
      Heading4,
      Heading5,
      Heading6,
    ] as const;

    return [
      {
        id: 'infotable',
        label: 'Script Properties',
        category: 'Database',
        icon: <Database className="w-5 h-5" />,
        keywords: 'infotable metadata database properties inspector',
        action: (blockId) => {
          const cleaned = stripTrigger(blockId, '/');
          setSlashState(null);
          if (!docRef.current.metadata.infoTable) {
            updateDoc(cleaned, { infoTable: createDefaultInfoTable() }, { immediateHistory: true });
          } else {
            updateDoc(cleaned, undefined, { immediateHistory: true });
          }
          setInspectorOpen(true);
        },
      },
      ...headingIcons.map((IconComp, i) => {
        const lvl = i + 1;
        return {
          id: `h${lvl}`,
          label: `Heading ${lvl}`,
          category: 'Headings' as const,
          icon: <IconComp className="w-5 h-5" />,
          keywords: `h${lvl} heading title`,
          action: (blockId: string) =>
            convertBlockType(blockId, `heading${lvl}` as BlockType),
        };
      }),
      {
        id: 'bullet-list',
        label: 'Bullet List',
        category: 'Blocks',
        icon: <List className="w-5 h-5" />,
        keywords: 'bullet list unordered points',
        action: (blockId) => convertBlockType(blockId, 'bullet-list'),
      },
      {
        id: 'numbered-list',
        label: 'Numbered List',
        category: 'Blocks',
        icon: <ListOrdered className="w-5 h-5" />,
        keywords: 'numbered list ordered steps',
        action: (blockId) => convertBlockType(blockId, 'numbered-list'),
      },
      {
        id: 'todo',
        label: 'Checklist / Todo',
        category: 'Blocks',
        icon: <CheckSquare className="w-5 h-5" />,
        keywords: 'todo checklist task checkbox done',
        action: (blockId) => convertBlockType(blockId, 'todo', { checked: false }),
      },
      {
        id: 'toggle',
        label: 'Toggle Section',
        category: 'Blocks',
        icon: <ListCollapse className="w-5 h-5" />,
        keywords: 'toggle scene collapsible section fold',
        action: (blockId) =>
          convertBlockType(blockId, 'toggle', {
            label: 'Section Heading',
            collapsed: false,
          }),
      },
      {
        id: 'callout',
        label: 'Callout Box',
        category: 'Blocks',
        icon: <MessageSquareQuote className="w-5 h-5" />,
        keywords: 'callout cue sfx b-roll voiceover note box',
        action: (blockId) =>
          convertBlockType(blockId, 'callout', {
            calloutIcon: 'lightbulb',
          }),
      },
      {
        id: 'quote',
        label: 'Quote',
        category: 'Blocks',
        icon: <Quote className="w-5 h-5" />,
        keywords: 'quote blockquote dialogue',
        action: (blockId) => convertBlockType(blockId, 'quote'),
      },
      {
        id: 'code',
        label: 'Code Block',
        category: 'Blocks',
        icon: <Code2 className="w-5 h-5" />,
        keywords: 'code monospace snippet script prompt',
        action: (blockId) =>
          convertBlockType(blockId, 'code', { codeLanguage: 'Plain' }),
      },
      {
        id: 'table',
        label: 'Table',
        category: 'Blocks',
        icon: <TableIcon className="w-5 h-5" />,
        keywords: 'table grid rows columns',
        action: (blockId) =>
          convertBlockType(blockId, 'table', {
            label: 'Table',
            tableData: [
              ['Column 1', 'Column 2', 'Column 3'],
              ['', '', ''],
            ],
          }),
      },
      {
        id: 'divider',
        label: 'Divider',
        category: 'Blocks',
        icon: <Minus className="w-5 h-5" />,
        keywords: 'divider hr line break ---',
        action: (blockId) => convertBlockType(blockId, 'divider'),
      },
      ...allBadges.map((badge) => ({
        id: `badge:${badge.id}`,
        label: `[${badge.label}]`,
        category: 'Cue Badges' as const,
        icon: <Tag className="w-4 h-4" />,
        keywords: `badge cue tag ${badge.label} ${badge.label.replace(/[-_\s]+/g, '')}`,
        action: (blockId: string) => insertOrAttachBadge(blockId, badge, true),
      })),
      ...SCENE_SNIPPET_TEMPLATES.map((snippet) => ({
        id: `tpl:${snippet.id}`,
        label: snippet.label,
        category: 'Scene Templates' as const,
        icon: renderSegmentIcon(snippet.id, 'w-5 h-5'),
        keywords: snippet.keywords,
        action: (blockIdOrKey: string) =>
          insertSceneSnippet(snippet, blockIdOrKey, true),
      })),
      {
        id: 'image',
        label: 'Image',
        category: 'Media',
        icon: <ImageIcon className="w-5 h-5" />,
        keywords: 'image photo picture inline',
        action: (blockId) => {
          updateDoc(stripTrigger(blockId, '/'), undefined, { immediateHistory: true });
          setSlashState(null);
          pendingImageBlockId.current = blockId;
          blockImageInputRef.current?.click();
        },
      },
      {
        id: 'audio',
        label: 'Audio Note Clip',
        category: 'Media',
        icon: <Mic className="w-5 h-5" />,
        keywords: 'audio voiceover sound mp3 wav clip',
        action: (blockId) => {
          convertBlockType(blockId, 'audio', { audioTitle: 'Voiceover Note' });
          pendingAudioBlockId.current = blockId;
        },
      },
      {
        id: 'video',
        label: 'Video Embed',
        category: 'Media',
        icon: <Video className="w-5 h-5" />,
        keywords: 'video youtube vimeo embed reference clip',
        action: (blockId) =>
          convertBlockType(blockId, 'video', { videoUrl: '', videoCaption: '' }),
      },
    ];
  }, [
    stripTrigger,
    updateDoc,
    convertBlockType,
    insertSceneSnippet,
    allBadges,
    insertOrAttachBadge,
  ]);

  const filteredSlashItems = useMemo(() => {
    if (!slashState) return [];
    const q = slashState.query.trim().toLowerCase();
    if (!q) return slashItems;
    return slashItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [slashState, slashItems]);

  const groupedSlashItems = useMemo(() => {
    const groups: { category: string; items: { item: SlashItem; flatIndex: number }[] }[] = [];
    const map = new Map<string, { item: SlashItem; flatIndex: number }[]>();

    filteredSlashItems.forEach((item, flatIndex) => {
      const list = map.get(item.category) || [];
      list.push({ item, flatIndex });
      map.set(item.category, list);
    });

    for (const [category, items] of map.entries()) {
      groups.push({ category, items });
    }
    return groups;
  }, [filteredSlashItems]);

  const filteredHashTemplates = useMemo(() => {
    if (!hashState) return [];
    const q = hashState.query.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) => t.keyword.toLowerCase().includes(q) || t.name.toLowerCase().includes(q)
    );
  }, [hashState, templates]);

  const getCaretAnchorRect = useCallback((targetKey: string): AnchorRect => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0).cloneRange();
      range.collapse(true);
      let rect = range.getBoundingClientRect();
      if (rect.height === 0 || (rect.left === 0 && rect.top === 0)) {
        const rects = range.getClientRects();
        if (rects.length > 0 && rects[0].height > 0) rect = rects[0];
      }
      if (rect.height > 0 && (rect.left !== 0 || rect.top !== 0)) {
        return {
          top: rect.top,
          left: rect.left,
          bottom: rect.bottom,
          right: Math.max(rect.right, rect.left + 8),
        };
      }
    }
    const { blockId } = parseRichFieldKey(targetKey);
    const host =
      richFieldRefs.current.get(targetKey)?.getElement() ||
      richFieldRefs.current.get(blockId)?.getElement() ||
      blockRowMapRef.current.get(blockId);
    if (host) {
      const r = host.getBoundingClientRect();
      return {
        top: r.top,
        left: r.left + 8,
        bottom: Math.min(r.bottom, r.top + 32),
        right: r.left + 28,
      };
    }
    return { top: 200, left: 200, bottom: 228, right: 220 };
  }, []);

  const handleBlockTextChange = (
    blockId: string,
    value: string,
    htmlValue?: string,
    immediateHistory = false,
    itemId?: string
  ) => {
    const targetBlock = doc.blocks.find((b) => b.id === blockId);
    if (!targetBlock) return;

    if (targetBlock.type === 'paragraph' && value === '---') {
      const next = doc.blocks.map((b) =>
        b.id === blockId ? { ...b, type: 'divider' as const, content: '', htmlContent: undefined } : b
      );
      updateDoc(next, undefined, { immediateHistory: true });
      setSlashState(null);
      setHashState(null);
      return;
    }

    let lineBreakAdded = false;
    const next = doc.blocks.map((b) => {
      if (b.id !== blockId) return b;
      if (itemId && isListBlockType(b.type)) {
        const items = getBlockListItems(b);
        const updatedItems = items.map((it) =>
          it.id === itemId
            ? {
                ...it,
                content: value,
                htmlContent: htmlValue,
              }
            : it
        );
        const prevItem = items.find((it) => it.id === itemId);
        lineBreakAdded =
          prevItem !== undefined &&
          value.split('\n').length !== prevItem.content.split('\n').length;
        return syncBlockFromListItems(b, updatedItems);
      }
      lineBreakAdded = value.split('\n').length !== b.content.split('\n').length;
      return {
        ...b,
        content: value,
        htmlContent: b.type === 'code' ? undefined : htmlValue,
      };
    });

    updateDoc(next, undefined, {
      immediateHistory: immediateHistory || lineBreakAdded,
      editKey: itemId ? `text:${blockId}:${itemId}` : `text:${blockId}`,
    });

    if (targetBlock.type === 'code') {
      setSlashState(null);
      setHashState(null);
      return;
    }

    const fieldKey = makeRichFieldKey(blockId, itemId);
    const richHandle =
      richFieldRefs.current.get(fieldKey) || richFieldRefs.current.get(blockId);
    const caretOffset = richHandle ? richHandle.getCaretOffset() : value.length;
    const textUpToCaret =
      caretOffset >= 0 && caretOffset <= value.length
        ? value.slice(0, caretOffset)
        : value;

    const slashMatch = textUpToCaret.match(/(?:^|\s)\/([^\s/]*)$/);
    if (slashMatch) {
      setSlashState({
        blockId,
        fieldKey,
        query: slashMatch[1],
        selectedIndex: 0,
        anchor: getCaretAnchorRect(fieldKey),
      });
      setHashState(null);
      return;
    }
    setSlashState(null);

    const hashMatch = textUpToCaret.match(/(?:^|\s)#([a-zA-Z0-9\u0980-\u09ff_-]*)$/);
    if (hashMatch) {
      setHashState({ blockId, fieldKey, query: hashMatch[1], selectedIndex: 0 });
      return;
    }
    setHashState(null);
  };

  const triggerHashTemplate = (tpl: ScriptTemplate, blockIdOrKey: string) => {
    const cleanedBlocks = stripTrigger(blockIdOrKey, '#');
    const { blockId } = parseRichFieldKey(blockIdOrKey);
    const hasContent = cleanedBlocks.some(
      (b) =>
        (b.type !== 'infotable' && b.content.trim().length > 0) ||
        (b.tableData && b.tableData.length > 0)
    );

    setHashState(null);

    if (hasContent) {
      updateDoc(cleanedBlocks);
      setPendingTemplatePrompt({ template: tpl, blockId });
    } else {
      onChange({ ...doc, blocks: cleanedBlocks });
      applyTemplateBlocks(tpl, 'replace');
    }
  };

  const insertBlankSectionAfter = (index: number) => {
    const isLastEmptyTrailing =
      index === doc.blocks.length - 1 &&
      doc.blocks[index]?.type === 'paragraph' &&
      doc.blocks[index]?.content === '';
    if (isLastEmptyTrailing) {
      focusBlockAtEnd(doc.blocks[index].id, 0);
      return;
    }

    const nextBlock = doc.blocks[index + 1];
    const nextIsOnlyTrailingBlank =
      index + 1 === doc.blocks.length - 1 &&
      nextBlock?.type === 'paragraph' &&
      nextBlock?.content === '';
    if (nextIsOnlyTrailingBlank) {
      focusBlockAtEnd(nextBlock.id, 0);
      return;
    }

    const newBlk: ScriptBlock = {
      id: createId('blk'),
      type: 'paragraph',
      content: '',
    };
    const next = [...doc.blocks];
    next.splice(index + 1, 0, newBlk);
    updateDoc(next, undefined, { immediateHistory: true });
    focusBlockAtEnd(newBlk.id, 0);
  };

  const addBlockAfter = (index: number, type: BlockType = 'paragraph') => {
    if (
      type === 'paragraph' &&
      index === doc.blocks.length - 1 &&
      doc.blocks[index]?.type === 'paragraph' &&
      doc.blocks[index]?.content === ''
    ) {
      focusBlockAtEnd(doc.blocks[index].id, 0);
      return;
    }

    const existingNext = doc.blocks[index + 1];
    if (
      type === 'paragraph' &&
      existingNext?.type === 'paragraph' &&
      existingNext.content === ''
    ) {
      focusBlockAtEnd(existingNext.id, 0);
      return;
    }

    const newBlk: ScriptBlock = {
      id: createId('blk'),
      type,
      content: '',
    };
    const next = [...doc.blocks];
    next.splice(index + 1, 0, newBlk);
    updateDoc(next, undefined, { immediateHistory: true });
    focusBlockAtEnd(newBlk.id, 0);
  };

  const removeBlock = (blockId: string) => {
    if (doc.blocks.length <= 1) {
      const freshId = createId('blk');
      updateDoc([{ id: freshId, type: 'paragraph', content: '' }], undefined, {
        immediateHistory: true,
      });
      focusBlockAtEnd(freshId, 0);
      return;
    }
    const idx = doc.blocks.findIndex((b) => b.id === blockId);
    const filtered = doc.blocks.filter((b) => b.id !== blockId);
    updateDoc(filtered, undefined, { immediateHistory: true });
    const prev = filtered[Math.max(0, idx - 1)];
    if (prev) focusBlockAtEnd(prev.id);
  };

  const handleBlockKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement | HTMLDivElement>,
    block: ScriptBlock,
    index: number,
    itemIndex?: number
  ) => {
    if (slashState && slashState.blockId === block.id && filteredSlashItems.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashState((s) =>
          s ? { ...s, selectedIndex: (s.selectedIndex + 1) % filteredSlashItems.length } : null
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashState((s) =>
          s
            ? {
                ...s,
                selectedIndex:
                  (s.selectedIndex - 1 + filteredSlashItems.length) %
                  filteredSlashItems.length,
              }
            : null
        );
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = filteredSlashItems[slashState.selectedIndex];
        if (chosen) chosen.action(slashState.fieldKey || block.id);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashState(null);
        return;
      }
    }

    if (hashState && hashState.blockId === block.id && filteredHashTemplates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHashState((s) =>
          s
            ? { ...s, selectedIndex: (s.selectedIndex + 1) % filteredHashTemplates.length }
            : null
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHashState((s) =>
          s
            ? {
                ...s,
                selectedIndex:
                  (s.selectedIndex - 1 + filteredHashTemplates.length) %
                  filteredHashTemplates.length,
              }
            : null
        );
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = filteredHashTemplates[hashState.selectedIndex];
        if (chosen) triggerHashTemplate(chosen, hashState.fieldKey || block.id);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setHashState(null);
        return;
      }
    }

    if (e.key === 'Enter' && e.altKey) {
      e.preventDefault();
      insertBlankSectionAfter(index);
      return;
    }

    // Unified Single-Block Lists: Enter adds items inside the same block; Enter on empty item exits list cleanly
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && isListBlockType(block.type)) {
      e.preventDefault();
      const items = getBlockListItems(block);
      const activeIdx = Math.max(0, Math.min(items.length - 1, itemIndex ?? 0));
      const activeItem = items[activeIdx];
      const fieldKey = makeRichFieldKey(block.id, activeItem.id);

      if (activeItem.content.trim() === '') {
        if (items.length <= 1) {
          turnBlockIntoType(block.id, 'paragraph');
          return;
        }
        const beforeItems = items.slice(0, activeIdx);
        const afterItems = items.slice(activeIdx + 1);
        const exitPara: ScriptBlock = {
          id: createId('blk'),
          type: 'paragraph',
          content: '',
        };
        const replacementBlocks: ScriptBlock[] = [];
        if (beforeItems.length > 0) {
          replacementBlocks.push(syncBlockFromListItems(block, beforeItems));
        }
        replacementBlocks.push(exitPara);
        if (afterItems.length > 0) {
          replacementBlocks.push(
            syncBlockFromListItems({ ...block, id: createId('blk') }, afterItems)
          );
        }
        const nextBlocks = [...doc.blocks];
        nextBlocks.splice(index, 1, ...replacementBlocks);
        updateDoc(nextBlocks, undefined, { immediateHistory: true });
        focusBlockAtEnd(exitPara.id, 0);
        return;
      }

      const caretOffset =
        richFieldRefs.current.get(fieldKey)?.getCaretOffset() ?? activeItem.content.length;
      const { leftContent, leftHtml, rightContent, rightHtml } = splitInlineContentAtOffset(
        activeItem.content,
        activeItem.htmlContent,
        caretOffset
      );
      const newItemId = createId('li');
      const nextItems = [
        ...items.slice(0, activeIdx),
        { ...activeItem, content: leftContent, htmlContent: leftHtml },
        {
          id: newItemId,
          content: rightContent,
          htmlContent: rightHtml,
          checked: block.type === 'todo' ? false : undefined,
        },
        ...items.slice(activeIdx + 1),
      ];
      const nextBlocks = doc.blocks.map((b) =>
        b.id === block.id ? syncBlockFromListItems(b, nextItems) : b
      );
      updateDoc(nextBlocks, undefined, { immediateHistory: true });
      focusBlockAtEnd(makeRichFieldKey(block.id, newItemId), 0);
      return;
    }

    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.altKey &&
      (block.type.startsWith('heading') || block.type === 'paragraph')
    ) {
      e.preventDefault();
      addBlockAfter(index, 'paragraph');
      return;
    }

    const activeListItem = isListBlockType(block.type)
      ? getBlockListItems(block)[Math.max(0, itemIndex ?? 0)]
      : undefined;
    const activeFieldKey = activeListItem
      ? makeRichFieldKey(block.id, activeListItem.id)
      : block.id;
    const richHandle =
      richFieldRefs.current.get(activeFieldKey) || richFieldRefs.current.get(block.id);
    const isAtStart = richHandle
      ? richHandle.isSelectionAtStart()
      : e.currentTarget instanceof HTMLTextAreaElement ||
          e.currentTarget instanceof HTMLInputElement
        ? e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0
        : false;

    if (e.key === 'Backspace' && isAtStart) {
      if (isListBlockType(block.type)) {
        const items = getBlockListItems(block);
        const activeIdx = Math.max(0, Math.min(items.length - 1, itemIndex ?? 0));
        if (activeIdx > 0) {
          e.preventDefault();
          const prevItem = items[activeIdx - 1];
          const curItem = items[activeIdx];
          const merged = mergeInlineHtml(
            prevItem.content,
            prevItem.htmlContent,
            curItem.content,
            curItem.htmlContent
          );
          const nextItems = items
            .map((it, i) =>
              i === activeIdx - 1
                ? { ...it, content: merged.content, htmlContent: merged.htmlContent }
                : it
            )
            .filter((_, i) => i !== activeIdx);
          const nextBlocks = doc.blocks.map((b) =>
            b.id === block.id ? syncBlockFromListItems(b, nextItems) : b
          );
          updateDoc(nextBlocks, undefined, { immediateHistory: true });
          focusBlockAtEnd(makeRichFieldKey(block.id, prevItem.id), prevItem.content.length);
          return;
        }
        if (items.length === 1 && items[0].content === '') {
          e.preventDefault();
          turnBlockIntoType(block.id, 'paragraph');
          return;
        }
      }

      if (index > 0) {
        const prev = doc.blocks[index - 1];
        if (prev && TEXT_MERGEABLE_TYPES.has(prev.type)) {
          e.preventDefault();
          if (isListBlockType(prev.type)) {
            const prevItems = getBlockListItems(prev);
            const tailItem = prevItems[prevItems.length - 1];
            const firstCur = isListBlockType(block.type) ? getBlockListItems(block)[0] : null;
            const rightContent = firstCur ? firstCur.content : block.content;
            const rightHtml = firstCur ? firstCur.htmlContent : block.htmlContent;
            const merged = mergeInlineHtml(
              tailItem.content,
              tailItem.htmlContent,
              rightContent,
              rightHtml
            );
            const remList =
              isListBlockType(block.type) && getBlockListItems(block).length > 1
                ? getBlockListItems(block).slice(1)
                : [];
            const combinedItems = [
              ...prevItems.slice(0, -1),
              { ...tailItem, content: merged.content, htmlContent: merged.htmlContent },
              ...remList,
            ];
            const nextBlocks = doc.blocks
              .map((b) =>
                b.id === prev.id ? syncBlockFromListItems(b, combinedItems) : b
              )
              .filter((b) => b.id !== block.id);
            updateDoc(nextBlocks, undefined, { immediateHistory: true });
            focusBlockAtEnd(makeRichFieldKey(prev.id, tailItem.id), tailItem.content.length);
            return;
          }

          const rightFirst = isListBlockType(block.type)
            ? getBlockListItems(block)[0]
            : undefined;
          const rightContent = rightFirst ? rightFirst.content : block.content;
          const rightHtml = rightFirst ? rightFirst.htmlContent : block.htmlContent;
          const caretOffset = prev.content.length;
          const merged = mergeInlineHtml(prev.content, prev.htmlContent, rightContent, rightHtml);
          const remainingRightItems =
            isListBlockType(block.type) ? getBlockListItems(block).slice(1) : [];
          const mergedBlocks = doc.blocks.flatMap((b) => {
            if (b.id === prev.id) {
              return [{ ...b, content: merged.content, htmlContent: merged.htmlContent }];
            }
            if (b.id === block.id) {
              return remainingRightItems.length > 0
                ? [syncBlockFromListItems(b, remainingRightItems)]
                : [];
            }
            return [b];
          });
          updateDoc(mergedBlocks, undefined, { immediateHistory: true });
          focusBlockAtEnd(prev.id, caretOffset);
          return;
        }

        if (block.content === '') {
          let prevEditable: ScriptBlock | null = null;
          for (let p = index - 1; p >= 0; p--) {
            if (TEXT_MERGEABLE_TYPES.has(doc.blocks[p].type)) {
              prevEditable = doc.blocks[p];
              break;
            }
          }
          e.preventDefault();
          if (index < doc.blocks.length - 1) {
            const filtered = doc.blocks.filter((b) => b.id !== block.id);
            updateDoc(filtered, undefined, { immediateHistory: true });
          }
          if (prevEditable) {
            const prevFocus = isListBlockType(prevEditable.type)
              ? makeRichFieldKey(
                  prevEditable.id,
                  getBlockListItems(prevEditable).slice(-1)[0]?.id
                )
              : prevEditable.id;
            focusBlockAtEnd(prevFocus);
          }
        }
      }
    }
  };

  const turnBlockIntoType = (blockId: string, nextType: BlockType) => {
    let focusTarget: string = blockId;
    const next = doc.blocks.map((b) => {
      if (b.id !== blockId || b.type === nextType) return b;

      let nextContent = b.content;
      let nextHtml = b.htmlContent;
      let nextLabel = b.label;

      if (b.type === 'toggle' && nextType !== 'toggle') {
        const hasLabel = Boolean(b.label && b.label.trim());
        const hasBody = Boolean(b.content && b.content.trim());
        nextContent = [b.label, b.content].filter((x) => x && x.trim()).join('\n');
        if (nextType === 'code') {
          nextHtml = undefined;
        } else if (b.htmlContent || hasLabel) {
          const bodyHtml = hasBody ? getBlockHtml(b.content, b.htmlContent) : '';
          const labelHtml = hasLabel ? plainTextToHtml(b.label!.trim()) : '';
          nextHtml =
            labelHtml && bodyHtml
              ? sanitizeInlineHtml(`${labelHtml}<br>${bodyHtml}`)
              : sanitizeInlineHtml(labelHtml || bodyHtml);
        } else {
          nextHtml = undefined;
        }
        nextLabel = undefined;
      } else if (b.type !== 'toggle' && nextType === 'toggle') {
        if (b.type.startsWith('heading') && b.content.trim()) {
          nextLabel = b.label || b.content.trim();
          nextContent = '';
          nextHtml = undefined;
        } else {
          nextLabel = b.label || 'Section Heading';
          nextContent = b.content;
          nextHtml = b.type === 'code' ? undefined : b.htmlContent;
        }
      }

      if (isListBlockType(nextType)) {
        const nextItems = isListBlockType(b.type)
          ? getBlockListItems(b).map((it) => ({
              ...it,
              checked: nextType === 'todo' ? Boolean(it.checked) : undefined,
            }))
          : splitBlockIntoListItems(nextContent, nextHtml).map((it) => ({
              ...it,
              checked: nextType === 'todo' ? Boolean(b.checked) : undefined,
            }));
        focusTarget = makeRichFieldKey(blockId, nextItems[0]?.id);
        return syncBlockFromListItems(
          {
            ...b,
            type: nextType,
            label: nextLabel,
            calloutIcon: undefined,
            codeLanguage: undefined,
            collapsed: undefined,
          },
          nextItems
        );
      }

      return {
        ...b,
        type: nextType,
        content: nextContent,
        htmlContent: nextType === 'code' ? undefined : nextHtml,
        label: nextLabel,
        listItems: undefined,
        checked: undefined,
        calloutIcon: nextType === 'callout' ? b.calloutIcon || 'lightbulb' : undefined,
        codeLanguage: nextType === 'code' ? b.codeLanguage || 'Plain' : undefined,
        collapsed: nextType === 'toggle' ? false : undefined,
      };
    });
    updateDoc(next, undefined, { immediateHistory: true });
    focusBlockAtEnd(focusTarget);
  };

  const wrapBlockIntoToggleSection = (blockId: string) => {
    const blocks = doc.blocks;
    const idx = blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) return;
    const target = blocks[idx];
    if (target.type === 'toggle') return;

    const sectionBreakTypes = new Set<BlockType>([
      'heading1',
      'heading2',
      'heading3',
      'heading4',
      'heading5',
      'heading6',
      'toggle',
      'divider',
      'image',
      'audio',
      'video',
      'table',
      'infotable',
    ]);

    if (target.type.startsWith('heading')) {
      const absorbed: ScriptBlock[] = [];
      for (let i = idx + 1; i < blocks.length; i++) {
        const candidate = blocks[i];
        if (sectionBreakTypes.has(candidate.type)) break;
        const isLastBlank =
          i === blocks.length - 1 &&
          candidate.type === 'paragraph' &&
          candidate.content.trim() === '';
        if (isLastBlank) break;
        absorbed.push(candidate);
      }

      const bodyLines = absorbed.map((b) => b.content).filter((t) => t.length > 0);
      const bodyHtmlParts = absorbed
        .filter((b) => b.content.length > 0 || Boolean(b.htmlContent))
        .map((b) => getBlockHtml(b.content, b.htmlContent));
      const wrapped: ScriptBlock = {
        ...target,
        type: 'toggle',
        label: target.content.trim() || 'Section Heading',
        content: bodyLines.join('\n'),
        htmlContent:
          bodyHtmlParts.length > 0 ? sanitizeInlineHtml(bodyHtmlParts.join('<br>')) : undefined,
        collapsed: false,
      };
      const next = [...blocks];
      next.splice(idx, 1 + absorbed.length, wrapped);
      updateDoc(next, undefined, { immediateHistory: true });
      focusBlockAtEnd(wrapped.id);
      return;
    }

    turnBlockIntoType(blockId, 'toggle');
  };

  const moveBlockByDelta = (blockId: string, delta: -1 | 1) => {
    const idx = doc.blocks.findIndex((b) => b.id === blockId);
    const target = idx + delta;
    if (idx === -1 || target < 0 || target >= doc.blocks.length) return;
    const next = [...doc.blocks];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    updateDoc(next, undefined, { immediateHistory: true });
    setFocusedBlockId(blockId);
  };

  const reorderBlockOnDrop = (
    sourceId: string,
    targetId: string,
    position: 'above' | 'below'
  ) => {
    if (sourceId === targetId) return;
    const fromIdx = doc.blocks.findIndex((b) => b.id === sourceId);
    const toIdx = doc.blocks.findIndex((b) => b.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;

    const insertAt =
      fromIdx < toIdx
        ? position === 'above'
          ? toIdx - 1
          : toIdx
        : position === 'above'
          ? toIdx
          : toIdx + 1;

    const next = [...doc.blocks];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(Math.max(0, Math.min(next.length, insertAt)), 0, moved);
    updateDoc(next, undefined, { immediateHistory: true });
    setFocusedBlockId(sourceId);
  };

  const duplicateBlock = (blockId: string) => {
    const idx = doc.blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) return;
    const src = doc.blocks[idx];
    const copy: ScriptBlock = {
      ...src,
      id: createId('blk'),
      tableData: src.tableData ? src.tableData.map((r) => [...r]) : undefined,
    };
    const next = [...doc.blocks];
    next.splice(idx + 1, 0, copy);
    updateDoc(next, undefined, { immediateHistory: true });
    setFocusedBlockId(copy.id);
  };

  const updateBlockColors = (
    blockId: string,
    patch: { textColor?: string | undefined; highlightColor?: string | undefined }
  ) => {
    updateDoc(
      doc.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
      undefined,
      { immediateHistory: true }
    );
  };

  const updateBlockAlign = (blockId: string, textAlign: BlockTextAlign) => {
    updateDoc(
      doc.blocks.map((b) =>
        b.id === blockId ? { ...b, textAlign: textAlign === 'left' ? undefined : textAlign } : b
      ),
      undefined,
      { immediateHistory: true }
    );
  };

  const handleUploadMedia = async (
    file: File,
    kind: 'thumbnail' | 'poster' | 'inline' | 'audio',
    targetBlockId?: string | null
  ) => {
    const targetDocId = docRef.current.metadata.id;
    const mediaId = createId('med');
    const ext = file.name.split('.').pop() || (kind === 'audio' ? 'mp3' : 'png');
    await storageService.saveMedia(mediaId, file, `media/${mediaId}.${ext}`);

    const cleanAudioName = file.name.replace(/\.[^.]+$/, '');
    const applyToDoc = (latest: ScriptDocument): ScriptDocument => {
      if (kind === 'thumbnail' || kind === 'poster') {
        const meta: ScriptDocument['metadata'] = {
          ...latest.metadata,
          ...(kind === 'thumbnail' ? { thumbnailMediaId: mediaId } : { posterMediaId: mediaId }),
          updatedAt: new Date().toISOString(),
        };
        meta.mediaRefs = collectScriptMediaRefs(meta, latest.blocks);
        return { ...latest, metadata: meta };
      }
      const nextBlocks = latest.blocks.map((b) => {
        if (b.id !== targetBlockId) return b;
        if (kind === 'inline') {
          return { ...b, type: 'image' as const, imageId: mediaId, imageCaption: file.name };
        }
        return {
          ...b,
          type: 'audio' as const,
          audioId: mediaId,
          audioTitle:
            b.audioTitle && b.audioTitle !== 'Voiceover Note' ? b.audioTitle : cleanAudioName,
        };
      });
      const firstInline = extractFirstInlineImageId(nextBlocks);
      const nextMeta: ScriptDocument['metadata'] = {
        ...latest.metadata,
        ...computeScriptMetrics(nextBlocks),
        firstInlineImageId: firstInline,
        updatedAt: new Date().toISOString(),
      };
      nextMeta.mediaRefs = collectScriptMediaRefs(nextMeta, nextBlocks);
      return { metadata: nextMeta, blocks: nextBlocks };
    };

    if (docRef.current.metadata.id === targetDocId) {
      if (kind === 'thumbnail') {
        updateMetadata({ thumbnailMediaId: mediaId });
        showToast('Thumbnail added');
      } else if (kind === 'poster') {
        updateMetadata({ posterMediaId: mediaId });
        showToast('Poster added');
      } else if (kind === 'inline' && targetBlockId) {
        const next = docRef.current.blocks.map((b) =>
          b.id === targetBlockId
            ? { ...b, type: 'image' as const, imageId: mediaId, imageCaption: file.name }
            : b
        );
        updateDoc(next, undefined, { immediateHistory: true });
        showToast('Image inserted');
      } else if (kind === 'audio' && targetBlockId) {
        const next = docRef.current.blocks.map((b) =>
          b.id === targetBlockId
            ? {
                ...b,
                type: 'audio' as const,
                audioId: mediaId,
                audioTitle:
                  b.audioTitle && b.audioTitle !== 'Voiceover Note' ? b.audioTitle : cleanAudioName,
              }
            : b
        );
        updateDoc(next, undefined, { immediateHistory: true });
        showToast('Audio clip attached');
      }
    } else if (onPatchScriptById) {
      onPatchScriptById(targetDocId, applyToDoc);
    }
  };

  const handleExportDocx = async () => {
    const latestDoc = docRef.current;
    const blob = await generateDocxBlobInBackground(
      latestDoc,
      effectiveFonts.primaryFont,
      defaultDisplayMode,
      effectiveFonts.secondaryFont
    );
    const filename =
      latestDoc.metadata.docxFileName ||
      `${(latestDoc.metadata.title || 'script').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.docx`;
    triggerBlobDownload(blob, filename);
    showToast(`Exported ${filename}`);
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const filename = await generateAndDownloadPdf(doc, fontStack, defaultDisplayMode);
      showToast(`Exported ${filename}`);
    } finally {
      setExportingPdf(false);
    }
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (menuRef.current && target && menuRef.current.contains(target)) return;
      if (target?.closest?.('[data-apple-dropdown-portal="true"]')) return;
      setMenuOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-apple-dropdown-portal="true"]')) return;
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!inspectorOpen && !findOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rightPanelsRef.current && rightPanelsRef.current.contains(target)) return;
      if ((target as HTMLElement)?.closest?.('[data-inspector-portal="true"]')) return;
      setInspectorOpen(false);
      setFindOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInspectorOpen(false);
        setFindOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [inspectorOpen, findOpen]);

  useEffect(() => {
    if (
      !turnIntoMenu &&
      !customColorPopover &&
      !colorPaletteBlockId &&
      !calloutIconMenu &&
      !badgePopover
    )
      return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (floatingPortalRef.current && floatingPortalRef.current.contains(target)) {
        return;
      }
      if (colorBarRef.current && colorBarRef.current.contains(target)) {
        return;
      }
      setTurnIntoMenu(null);
      setCustomColorPopover(null);
      setCalloutIconMenu(null);
      setBadgePopover(null);
      if (activeBlockRowRef.current && activeBlockRowRef.current.contains(target)) {
        return;
      }
      setColorPaletteBlockId(null);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (customColorPopover) {
          setCustomColorPopover(null);
        } else if (badgePopover) {
          setBadgePopover(null);
        } else if (calloutIconMenu) {
          setCalloutIconMenu(null);
        } else if (turnIntoMenu) {
          setTurnIntoMenu(null);
        } else if (colorPaletteBlockId) {
          setColorPaletteBlockId(null);
        }
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [turnIntoMenu, customColorPopover, colorPaletteBlockId, calloutIconMenu, badgePopover]);

  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isNativeField =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      const richBlockHost = target?.closest('[data-rich-block-id]') as HTMLElement | null;
      const isBlockField =
        richBlockHost !== null ||
        target?.closest('[data-editor-code]') !== null ||
        target?.closest('[data-editor-title]') !== null;

      // Dedicated Alt + / shortcut: opens inline Cue Badge picker at caret (IME-safe; leaves ?, Alt+Enter, AltGr, Ctrl shortcuts untouched)
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        e.altKey &&
        !e.getModifierState?.('AltGraph') &&
        (e.code === 'Slash' || e.key === '/') &&
        !e.isComposing &&
        e.keyCode !== 229
      ) {
        const activeFieldKey =
          richBlockHost?.getAttribute('data-rich-block-id') ||
          (!isNativeField &&
          target?.closest('[data-editor-code]') === null &&
          target?.closest('[data-editor-title]') === null
            ? focusedBlockId
            : null);
        if (activeFieldKey) {
          const { blockId: baseBlockId } = parseRichFieldKey(activeFieldKey);
          const targetBlk = docRef.current.blocks.find((b) => b.id === baseBlockId);
          const resolvedFieldKey =
            targetBlk && isListBlockType(targetBlk.type) && activeFieldKey === baseBlockId
              ? makeRichFieldKey(baseBlockId, getBlockListItems(targetBlk)[0]?.id)
              : activeFieldKey;
          if (richFieldRefs.current.has(resolvedFieldKey)) {
            e.preventDefault();
            e.stopPropagation();
            setMenuOpen(false);
            setTurnIntoMenu(null);
            setColorPaletteBlockId(null);
            setCustomColorPopover(null);
            setCalloutIconMenu(null);
            setSlashState(null);
            setHashState(null);
            setBadgePopover((cur) =>
              cur && (cur.fieldKey || cur.blockId) === resolvedFieldKey && !cur.clickedBadgeEl
                ? null
                : {
                    blockId: baseBlockId,
                    fieldKey: resolvedFieldKey,
                    anchor: getCaretAnchorRect(resolvedFieldKey),
                    selectedIndex: 0,
                  }
            );
            return;
          }
        }
      }

      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (key === 'f') {
        e.preventDefault();
        setMenuOpen(false);
        setInspectorOpen(false);
        setFindOpen(true);
        return;
      }

      if (isNativeField && !isBlockField) return;

    if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };

    const handleWriterEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !isWriterAny) return;
      if (
        slashState ||
        hashState ||
        menuOpen ||
        turnIntoMenu ||
        customColorPopover ||
        calloutIconMenu ||
        badgePopover ||
        badgesModalOpen ||
        teleprompterOpen ||
        colorPaletteBlockId ||
        selectionInfo ||
        findOpen ||
        tplModalOpen
      ) {
        return;
      }
      e.preventDefault();
      onChangeWriterMode?.('off');
    };

    window.addEventListener('keydown', handleGlobalShortcuts);
    window.addEventListener('keydown', handleWriterEscape);
    return () => {
      window.removeEventListener('keydown', handleGlobalShortcuts);
      window.removeEventListener('keydown', handleWriterEscape);
    };
  }, [
    handleUndo,
    handleRedo,
    isWriterAny,
    slashState,
    hashState,
    menuOpen,
    turnIntoMenu,
    customColorPopover,
    calloutIconMenu,
    badgePopover,
    badgesModalOpen,
    teleprompterOpen,
    colorPaletteBlockId,
    selectionInfo,
    findOpen,
    tplModalOpen,
    focusedBlockId,
    getCaretAnchorRect,
    onChangeWriterMode,
  ]);

  useEffect(() => {
    if (!badgePopover || allBadges.length === 0) return;
    const handleBadgeKeys = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setBadgePopover((cur) =>
          cur
            ? {
                ...cur,
                selectedIndex: ((cur.selectedIndex ?? 0) + 1) % allBadges.length,
              }
            : null
        );
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setBadgePopover((cur) =>
          cur
            ? {
                ...cur,
                selectedIndex:
                  ((cur.selectedIndex ?? 0) - 1 + allBadges.length) % allBadges.length,
              }
            : null
        );
      } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
        const chosen = allBadges[badgePopover.selectedIndex ?? 0] ?? allBadges[0];
        if (!chosen) return;
        e.preventDefault();
        e.stopPropagation();
        insertOrAttachBadge(badgePopover.fieldKey || badgePopover.blockId, chosen, false);
        setBadgePopover(null);
      }
    };
    window.addEventListener('keydown', handleBadgeKeys, true);
    return () => window.removeEventListener('keydown', handleBadgeKeys, true);
  }, [badgePopover, allBadges, insertOrAttachBadge]);

  const searchMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return [];
    const results: { blockId: string; offset: number }[] = [];
    for (const blk of doc.blocks) {
      const hay = (blk.content || '').toLowerCase();
      let idx = hay.indexOf(q);
      while (idx !== -1) {
        results.push({ blockId: blk.id, offset: idx });
        idx = hay.indexOf(q, idx + Math.max(1, q.length));
      }
    }
    return results;
  }, [doc.blocks, findQuery]);

  const safeMatchIndex =
    searchMatches.length > 0 ? activeMatchIndex % searchMatches.length : 0;
  const activeMatch = searchMatches[safeMatchIndex] ?? null;

  useEffect(() => {
    if (!slashState) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (slashMenuRef.current && slashMenuRef.current.contains(target)) return;
      setSlashState(null);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [slashState]);

  const jumpToSearchMatch = (match: { blockId: string; offset: number } | undefined) => {
    if (!match) return;
    scrollBlockIntoViewIfNeeded(match.blockId, true);
    requestAnimationFrame(() => {
      const rowEl = blockRowMapRef.current.get(match.blockId);
      rowEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    setFocusedBlockId(match.blockId);
  };

  const handleReplaceOne = () => {
    if (!findQuery || !activeMatch) return;
    const targetBlock = doc.blocks.find((b) => b.id === activeMatch.blockId);
    if (!targetBlock) return;
    const qLen = findQuery.length;
    const nextPlain =
      targetBlock.content.slice(0, activeMatch.offset) +
      replaceText +
      targetBlock.content.slice(activeMatch.offset + qLen);
    const replacedHtml = replaceAllInInlineHtml(
      targetBlock.content,
      targetBlock.htmlContent,
      findQuery,
      replaceText
    );
    const next = doc.blocks.map((b) =>
      b.id === targetBlock.id
        ? {
            ...b,
            content:
              searchMatches.filter((m) => m.blockId === targetBlock.id).length === 1
                ? replacedHtml.content
                : nextPlain,
            htmlContent:
              searchMatches.filter((m) => m.blockId === targetBlock.id).length === 1
                ? replacedHtml.htmlContent
                : undefined,
          }
        : b
    );
    updateDoc(next, undefined, { immediateHistory: true });
    showToast('Replaced 1 match');
  };

  const handleReplaceAll = () => {
    if (!findQuery || searchMatches.length === 0) return;
    let totalReplaced = 0;
    const next = doc.blocks.map((b) => {
      if (!b.content) return b;
      const res = replaceAllInInlineHtml(b.content, b.htmlContent, findQuery, replaceText);
      if (res.count === 0) return b;
      totalReplaced += res.count;
      return {
        ...b,
        content: res.content,
        htmlContent: b.type === 'code' ? undefined : res.htmlContent,
      };
    });
    if (totalReplaced > 0) {
      updateDoc(next, undefined, { immediateHistory: true });
      setActiveMatchIndex(0);
      showToast(`Replaced ${totalReplaced} ${totalReplaced === 1 ? 'match' : 'matches'}`);
    }
  };

  useEffect(() => {
    const last = doc.blocks[doc.blocks.length - 1];
    if (!last || last.type !== 'paragraph' || last.content.trim() !== '') {
      updateDoc(doc.blocks, undefined, { skipHistory: true });
    }
  }, [doc.metadata.id, doc.blocks, updateDoc]);

  useEffect(() => {
    historyRef.current = {
      docId: doc.metadata.id,
      past: [],
      future: [],
      lastTypingAt: 0,
      lastBurstStartAt: 0,
      lastEditKey: '',
    };
    blockHeightsRef.current.clear();
    syncHistoryState();
    return () => {
      setSlashState(null);
      setHashState(null);
      setMenuOpen(false);
      setTurnIntoMenu(null);
      setCustomColorPopover(null);
      setCalloutIconMenu(null);
      setColorPaletteBlockId(null);
      setSelectionInfo(null);
      setFindOpen(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.metadata.id]);

  const effectiveDisplayMode = normalizeDisplayMode(
    doc.metadata.displayModeOverride || defaultDisplayMode
  );
  const appliedTemplate = doc.metadata.appliedTemplateId
    ? templates.find((t) => t.id === doc.metadata.appliedTemplateId)
    : undefined;
  const templateBasePreset = resolveBodyTypographyPreset(
    appliedTemplate?.paragraphFontSize || doc.metadata.templateBodyFontSizePreset
  ).id;
  const activeBodyPreset = resolveBodyTypographyPreset(
    doc.metadata.bodyFontSizePreset || templateBasePreset
  ).id;
  const activeBodyPresetCfg = resolveBodyTypographyPreset(activeBodyPreset);
  const canResetBodyPreset = activeBodyPreset !== 'default';
  const bodyTypographyStyle = useMemo(
    () => buildBodyTypographyStyle(activeBodyPreset),
    [activeBodyPreset]
  );
  const hasAssignedVisuals = Boolean(doc.metadata.thumbnailMediaId || doc.metadata.posterMediaId);

  const focusedBlockIndex = useMemo(
    () => (focusedBlockId ? doc.blocks.findIndex((b) => b.id === focusedBlockId) : -1),
    [doc.blocks, focusedBlockId]
  );

  const computeWriterRowOpacity = (blockIndex: number): number => {
    if (focusedBlockIndex === -1) return 1;
    const isBelowActive = blockIndex > focusedBlockIndex;
    const dist = Math.abs(blockIndex - focusedBlockIndex);
    if (dist === 0) return 1;

    // Explicit per-row fade for mounted blocks below the active line/rail (no full-document CSS mask)
    const railDimFactor =
      typewriterSliderActive && !selectionInfo && !slashState && !hashState ? 0.28 : 1;
    const belowStepOpacity = (dist === 1 ? 1 : dist === 2 ? 0.86 : 0.78) * railDimFactor;

    if (!isWriterAny) {
      if (!typewriterSliderActive) return 1;
      if (isBelowActive) return belowStepOpacity;
      return Math.max(0.55, 0.86 - (dist - 1) * 0.08);
    }

    if (isDayWriter) {
      if (!typewriterSliderActive) return 1;
      if (isBelowActive) return belowStepOpacity;
      return Math.max(0.45, 0.72 - (dist - 1) * 0.09);
    }

    if (!writerModePrefs.lineFocusDimming) {
      return typewriterSliderActive && isBelowActive ? belowStepOpacity : 1;
    }
    if (isBelowActive) return belowStepOpacity;
    if (writerModePrefs.spotlightIntensity === 'subtle') {
      return Math.max(0.42, 0.7 - (dist - 1) * 0.09);
    }
    if (writerModePrefs.spotlightIntensity === 'wide') {
      return Math.max(0.48, 0.76 - (dist - 1) * 0.08);
    }
    return Math.max(0.36, 0.64 - (dist - 1) * 0.09);
  };

  const blockListRef = useRef<HTMLDivElement>(null);

  const blockLayoutSummary = useMemo(() => {
    const slots: { top: number; height: number }[] = new Array(doc.blocks.length);
    const idMap = new Map<string, number>();
    let y = 0;
    const len = doc.blocks.length;
    for (let i = 0; i < len; i++) {
      const b = doc.blocks[i];
      idMap.set(b.id, i);
      if (b.type === 'infotable') {
        slots[i] = { top: y, height: 0 };
        continue;
      }
      const measured = blockHeightsRef.current.get(b.id);
      const rawH = measured ?? estimateBlockHeight(b, timingPrefs.enabled);
      const gap = i < len - 1 ? BLOCK_ROW_GAP : 0;
      const totalSlotH = rawH + gap;
      slots[i] = { top: y, height: totalSlotH };
      y += totalSlotH;
    }
    return { slots, idMap, totalHeight: y };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.blocks, layoutVersion, timingPrefs.enabled]);

  useLayoutEffect(() => {
    blockLayoutsRef.current = blockLayoutSummary.slots;
    blockIndexMapRef.current = blockLayoutSummary.idMap;
  }, [blockLayoutSummary]);

  const recomputeWindowRange = useCallback(() => {
    const scroller = scrollContainerRef.current;
    const slots = blockLayoutsRef.current;
    if (!scroller || slots.length === 0) return;

    const listOffsetTop = blockListRef.current?.offsetTop ?? 180;
    const relScrollTop = scroller.scrollTop - listOffsetTop;
    const viewH = scroller.clientHeight || 800;
    const startOffset = Math.max(0, relScrollTop - VIRTUAL_OVERSCAN_PX);
    const endOffset = Math.max(viewH, relScrollTop + viewH + VIRTUAL_OVERSCAN_PX);

    const start = Math.max(0, findBlockIndexAtOffset(slots, startOffset));
    const end = Math.min(slots.length - 1, findBlockIndexAtOffset(slots, endOffset));

    setWindowRange((prev) =>
      prev.start === start && prev.end === end ? prev : { start, end }
    );
  }, []);

  useEffect(() => {
    recomputeWindowRange();
  }, [blockLayoutSummary, recomputeWindowRange]);

  useEffect(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    let scrollRaf: number | null = null;
    const markManualScroll = () => {
      lastManualScrollAtRef.current = Date.now();
    };
    const onScrollOrResize = () => {
      if (scrollRaf !== null) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = null;
        recomputeWindowRange();
      });
    };
    scroller.addEventListener('wheel', markManualScroll, { passive: true });
    scroller.addEventListener('touchstart', markManualScroll, { passive: true });
    scroller.addEventListener('pointerdown', markManualScroll, { passive: true });
    scroller.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      scroller.removeEventListener('wheel', markManualScroll);
      scroller.removeEventListener('touchstart', markManualScroll);
      scroller.removeEventListener('pointerdown', markManualScroll);
      scroller.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
      if (scrollRaf !== null) cancelAnimationFrame(scrollRaf);
    };
  }, [recomputeWindowRange]);

  const resolveBlockTextColor = (
    textColor: string | undefined,
    highlightColor: string | undefined,
    quoteMode = false
  ): string => {
    const darkHighlight = isPaperDark
      ? resolveThemeHighlight(highlightColor, true)
      : { backgroundColor: highlightColor, forceDarkText: false };

    if (textColor) {
      if (isPaperDark && isDarkInkColor(textColor) && !darkHighlight.forceDarkText) {
        return quoteMode ? 'var(--sc-text-secondary)' : 'var(--sc-text)';
      }
      return textColor;
    }
    if (isWriterAny) {
      return quoteMode ? '#3A2D25' : '#241B16';
    }
    if (isPaperDark && darkHighlight.forceDarkText) {
      return quoteMode ? '#3A3A3C' : '#1C1715';
    }
    return quoteMode ? 'var(--sc-text-secondary)' : 'var(--sc-text)';
  };

  return (
    <div
      className={`h-full flex flex-col transition-colors duration-300 ${
        isNightWriter
          ? 'bg-[#0E0C0C] text-[#F5EFE6]'
          : `bg-[var(--sc-bg)] text-[var(--sc-text)] ${writingEffectsEnabled ? 'writing-effects-on' : ''}`
      }`}
    >
      <input
        ref={thumbInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadMedia(f, 'thumbnail');
          e.target.value = '';
        }}
      />
      <input
        ref={posterInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadMedia(f, 'poster');
          e.target.value = '';
        }}
      />
      <input
        ref={blockImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadMedia(f, 'inline', pendingImageBlockId.current);
          e.target.value = '';
        }}
      />
      <input
        ref={blockAudioInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadMedia(f, 'audio', pendingAudioBlockId.current);
          e.target.value = '';
        }}
      />

      {/* Minimal Top Glass Header (dims into deep night chrome ONLY in Night Writer Mode) */}
      <header
        className={`border-b px-6 py-3 flex items-center justify-between gap-3 z-30 transition-all duration-300 ${
          isNightWriter
            ? 'bg-[#0E0C0C]/95 border-white/[0.06] text-[#A8A29A] opacity-35 hover:opacity-100 focus-within:opacity-100'
            : 'apple-glass border-[var(--sc-border-neutral)]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <Tooltip content={templateEditMode ? 'Back to Dashboard' : 'Back to Space'} side="bottom">
            <button
              onClick={() => {
                if (templateEditMode?.hasUnsavedChanges) {
                  setDiscardLeaveConfirmOpen(true);
                } else {
                  onBack();
                }
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 sq-sm text-[14px] font-medium transition-colors shrink-0 ${
                isNightWriter
                  ? 'bg-white/[0.06] hover:bg-white/[0.1] text-[#E6DDD0]'
                  : 'bg-[var(--sc-inset)]/75 hover:bg-[var(--sc-inset)] text-[var(--sc-text)]'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
          </Tooltip>

          {templateEditMode ? (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 sq-sm bg-[var(--sc-inset)] border border-[var(--sc-border-strong)] text-[14px] font-semibold text-[var(--sc-accent)] min-w-0">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span className="truncate">
                Template Mode · {templateEditMode.template.name}
              </span>
              <span
                className={`px-2 py-0.5 sq-xs text-[13px] font-medium shrink-0 ${
                  templateEditMode.hasUnsavedChanges
                    ? 'bg-[var(--sc-accent-cta)] text-white'
                    : 'bg-[var(--sc-surface)] text-[var(--sc-text-secondary)]'
                }`}
              >
                {templateEditMode.hasUnsavedChanges ? 'Unsaved edits' : 'Saved'}
              </span>
            </div>
          ) : (
            <Tooltip
              content={
                saveStatus === 'error'
                  ? 'Local JSON save failed — click to retry'
                  : saveStatus === 'saving'
                    ? 'Saving to local storage — click to flush immediately'
                    : 'All changes saved locally'
              }
              side="bottom"
            >
              <button
                type="button"
                onClick={() => onFlushSave?.()}
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[14px] font-medium transition-colors ${
                  saveStatus === 'error'
                    ? 'text-[var(--sc-accent)] bg-[var(--sc-accent-tint)] hover:opacity-90'
                    : saveStatus === 'saving'
                      ? 'text-[var(--sc-accent-soft)] bg-[var(--sc-accent-tint)]'
                      : isNightWriter
                        ? 'text-[#A8A29A]'
                        : 'text-[var(--sc-muted-soft)]'
                }`}
              >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  saveStatus === 'error'
                    ? 'bg-[var(--sc-accent)]'
                    : saveStatus === 'saving'
                      ? 'bg-[var(--sc-accent-soft)] animate-pulse'
                      : 'bg-[#248A3D]/70'
                }`}
              />
              <span>
                {saveStatus === 'error'
                  ? 'Needs Attention · Retry'
                  : saveStatus === 'saving'
                    ? 'Saving...'
                    : 'Saved'}
              </span>
            </button>
            </Tooltip>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {selectionInfo && (
            <span
              className={`hidden sm:inline-flex items-center px-3 py-1 sq-xs text-[14px] font-medium tabular-nums mr-1 ${
                isNightWriter
                  ? 'bg-[#800020]/30 text-[#F3E6D5]'
                  : 'bg-[var(--sc-inset)]/75 text-[var(--sc-accent)]'
              }`}
            >
              Selected: {selectionInfo.words} {selectionInfo.words === 1 ? 'word' : 'words'} ·{' '}
              {selectionInfo.chars} chars
            </span>
          )}

          <Tooltip content="Undo (Cmd/Ctrl+Z)" side="bottom" disabled={!canUndo}>
            <button
              type="button"
              disabled={!canUndo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleUndo}
              aria-label="Undo"
              className={`p-2 sq-sm disabled:opacity-30 transition-colors ${
                isNightWriter
                  ? 'text-[#E6DDD0] hover:bg-white/[0.08]'
                  : 'text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
              }`}
            >
              <Undo2 className="w-[18px] h-[18px]" />
            </button>
          </Tooltip>

          <Tooltip content="Redo (Cmd/Ctrl+Shift+Z)" side="bottom" disabled={!canRedo}>
            <button
              type="button"
              disabled={!canRedo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleRedo}
              aria-label="Redo"
              className={`p-2 sq-sm disabled:opacity-30 transition-colors ${
                isNightWriter
                  ? 'text-[#E6DDD0] hover:bg-white/[0.08]'
                  : 'text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
              }`}
            >
              <Redo2 className="w-[18px] h-[18px]" />
            </button>
          </Tooltip>

          <div ref={rightPanelsRef} className="relative flex items-center gap-1.5">
            <Tooltip content="Teleprompter / Cue Mode" side="bottom">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setFindOpen(false);
                  setInspectorOpen(false);
                  setTeleprompterOpen(true);
                }}
                aria-label="Open Teleprompter"
                className={`p-2 sq-sm transition-colors ${
                  teleprompterOpen
                    ? 'bg-[var(--sc-accent-cta)] text-white'
                    : isNightWriter
                      ? 'text-[#E6DDD0] hover:bg-white/[0.08]'
                      : 'text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
                }`}
              >
                <MonitorPlay className="w-[18px] h-[18px]" />
              </button>
            </Tooltip>

            <Tooltip content="Find & Replace (Cmd/Ctrl+F)" side="bottom">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setInspectorOpen(false);
                  setFindOpen((v) => !v);
                }}
                aria-label="Find and Replace"
                aria-expanded={findOpen}
                className={`p-2 sq-sm transition-colors ${
                  findOpen
                    ? 'bg-[var(--sc-accent-cta)] text-white'
                    : isNightWriter
                      ? 'text-[#E6DDD0] hover:bg-white/[0.08]'
                      : 'text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
                }`}
              >
                <Search className="w-[18px] h-[18px]" />
              </button>
            </Tooltip>

            <Tooltip content="Script Properties" side="bottom">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setFindOpen(false);
                  setInspectorOpen((v) => !v);
                }}
                aria-label="Toggle Script Properties"
                aria-expanded={inspectorOpen}
                className={`p-2 sq-sm transition-colors ${
                  inspectorOpen
                    ? 'bg-[var(--sc-accent-cta)] text-white'
                    : isNightWriter
                      ? 'text-[#E6DDD0] hover:bg-white/[0.08]'
                      : 'text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
                }`}
              >
                <Info className="w-[18px] h-[18px]" />
              </button>
            </Tooltip>

            <div ref={menuRef}>
              <Tooltip content="Script actions & reading menu" side="bottom">
                <button
                  onClick={() => {
                    setFindOpen(false);
                    setInspectorOpen(false);
                    setMenuOpen((v) => !v);
                  }}
                  aria-label="Script actions menu"
                  aria-expanded={menuOpen}
                  className={`p-2 sq-sm transition-colors ${
                    isNightWriter
                      ? 'text-[#E6DDD0] hover:bg-white/[0.08]'
                      : 'text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
                  }`}
                >
                  <MoreVertical className="w-5 h-5" />
                </button>
              </Tooltip>

              {menuOpen && (
                <div
                  role="dialog"
                  aria-label="Script actions and reading settings"
                  data-panel-dark={isNightWriter ? 'true' : undefined}
                  className="app-ui-font absolute right-0 top-full mt-2.5 w-[356px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-84px)] overflow-y-auto apple-popover p-5 z-50 animate-apple-popover space-y-4"
                >
              {/* Reading & Typewriter */}
              {(onChangeWriterMode || onUpdateWriterModePrefs) && (
                <>
                  <div className="space-y-3">
                    <div className="px-1 text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
                      Reading & Typewriter
                    </div>

                    {onChangeWriterMode && (
                      <div
                        role="radiogroup"
                        aria-label="Writing Mode"
                        className="grid grid-cols-3 gap-1 p-1 sq-md bg-[var(--sc-inset)]/75"
                      >
                        {(
                          [
                            {
                              id: 'off',
                              label: 'Standard',
                              tooltip: 'Standard Editorial Sheet',
                              Icon: Pilcrow,
                              iconSizeClass: 'w-[19px] h-[19px]',
                            },
                            {
                              id: 'day',
                              label: 'Day',
                              tooltip: 'Day Writer Mode (Soft-Cream Paper)',
                              Icon: Sun,
                              iconSizeClass: 'w-[23px] h-[23px]',
                            },
                            {
                              id: 'night',
                              label: 'Night',
                              tooltip: 'Night Writer Mode (Knob-Lamp Spotlight)',
                              Icon: MoonStar,
                              iconSizeClass: 'w-[19px] h-[19px]',
                            },
                          ] as const
                        ).map(({ id, label, tooltip, Icon, iconSizeClass }) => {
                          const active = writerMode === id;
                          return (
                            <Tooltip key={id} content={tooltip} side="top">
                              <button
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() =>
                                  onChangeWriterMode(active && id !== 'off' ? 'off' : id)
                                }
                                className={`flex flex-col items-center justify-center gap-1 py-2 px-2 sq-sm transition-all ${
                                  active
                                    ? 'bg-[var(--sc-surface)] text-[var(--sc-text)] shadow-xs ring-1 ring-[var(--sc-border-neutral)]'
                                    : 'text-[var(--sc-muted)] hover:bg-[var(--sc-hover-neutral)] hover:text-[var(--sc-text)]'
                                }`}
                              >
                                <span className="h-[24px] flex items-center justify-center">
                                  <Icon
                                    className={`${iconSizeClass} shrink-0 ${
                                      active ? 'text-[var(--sc-accent)]' : 'text-current'
                                    }`}
                                    strokeWidth={1.85}
                                  />
                                </span>
                                <span className="text-[12.5px] font-medium leading-none">
                                  {label}
                                </span>
                              </button>
                            </Tooltip>
                          );
                        })}
                      </div>
                    )}

                    {onUpdateWriterModePrefs && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={typewriterSliderEnabled}
                          onClick={toggleTypewriterSlider}
                          className="w-full flex items-center justify-between gap-4 px-2 py-1.5 sq-sm hover:bg-[var(--sc-hover-neutral)] transition-colors"
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.75"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className={`w-5 h-5 shrink-0 transition-colors ${
                                typewriterSliderEnabled
                                  ? 'text-[var(--sc-accent)]'
                                  : 'text-[var(--sc-text-secondary)]'
                              }`}
                            >
                              <path d="M6 9V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v5" />
                              <path d="M9.5 6.5h5" />
                              <path d="M2 9.5v2" />
                              <path d="M22 9.5v2" />
                              <path d="M5 10.5h14a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5.5a2 2 0 0 1 2-2Z" />
                              <path d="M7.5 14h.01M10.5 14h.01M13.5 14h.01M16.5 14h.01" />
                              <path d="M9 17h6" />
                            </svg>
                            <span className="text-[14px] font-medium text-[var(--sc-text)] truncate">
                              Typewriter Mode
                            </span>
                          </span>
                          <TactileSwitch checked={typewriterSliderEnabled} />
                        </button>

                        {isNightWriter && (
                          <div className="px-2.5 py-2.5 sq-md bg-[var(--sc-inset)]/55 space-y-2.5">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={lampEnabled}
                              onClick={toggleLampEnabled}
                              className="w-full flex items-center justify-between gap-4 px-0.5 py-0.5 sq-xs transition-colors"
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <MoonStar
                                  className={`w-[19px] h-[19px] shrink-0 ${
                                    lampEnabled ? 'text-[var(--sc-accent)]' : 'text-[var(--sc-muted)]'
                                  }`}
                                  strokeWidth={1.85}
                                />
                                <span className="text-[13.5px] font-medium text-[var(--sc-text)] truncate">
                                  Carriage Lamp
                                </span>
                              </span>
                              <TactileSwitch checked={lampEnabled} />
                            </button>

                            <div
                              role="radiogroup"
                              aria-label="Lamp beam spread"
                              className={`grid grid-cols-3 gap-1 p-1 sq-sm bg-[var(--sc-inset-deep)]/75 transition-opacity ${
                                lampEnabled ? 'opacity-100' : 'opacity-45 pointer-events-none'
                              }`}
                            >
                              {(
                                [
                                  { id: 'subtle', label: 'Subtle' },
                                  { id: 'focused', label: 'Focused' },
                                  { id: 'wide', label: 'Wide' },
                                ] as { id: SpotlightIntensity; label: string }[]
                              ).map((opt) => {
                                const active = writerModePrefs.spotlightIntensity === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    disabled={!lampEnabled}
                                    onClick={() =>
                                      onUpdateWriterModePrefs({
                                        ...writerModePrefs,
                                        spotlightIntensity: opt.id,
                                      })
                                    }
                                    className={`py-1.5 sq-xs text-[13px] font-medium transition-all ${
                                      active
                                        ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-2xs ring-1 ring-[var(--sc-border-neutral)]'
                                        : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={writerModePrefs.lineFocusDimming}
                              onClick={() =>
                                onUpdateWriterModePrefs({
                                  ...writerModePrefs,
                                  lineFocusDimming: !writerModePrefs.lineFocusDimming,
                                })
                              }
                              className="w-full flex items-center justify-between gap-4 px-0.5 pt-0.5 sq-xs transition-colors"
                            >
                              <span className="text-[13px] font-medium text-[var(--sc-text-secondary)] truncate">
                                Line Focus Dimming
                              </span>
                              <TactileSwitch checked={writerModePrefs.lineFocusDimming} />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <hr className="border-[var(--sc-border-neutral)]" />
                </>
              )}

              {/* Voiceover Timing & Pacing */}
              {onUpdateTimingPacingPrefs && (
                <>
                  <div className="space-y-2.5">
                    <div className="px-1 text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
                      Voiceover & Pacing
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={timingPrefs.enabled}
                      onClick={() =>
                        updateTimingPacing({
                          enabled: !timingPrefsRef.current.enabled,
                        })
                      }
                      className="w-full flex items-center justify-between gap-4 px-2 py-1.5 sq-sm hover:bg-[var(--sc-hover-neutral)] transition-colors"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Timer
                          className={`w-5 h-5 shrink-0 transition-colors ${
                            timingPrefs.enabled
                              ? 'text-[var(--sc-accent)]'
                              : 'text-[var(--sc-text-secondary)]'
                          }`}
                          strokeWidth={1.85}
                        />
                        <span className="text-[14px] font-medium text-[var(--sc-text)] truncate">
                          Show Timing & Pacing
                        </span>
                      </span>
                      <TactileSwitch checked={timingPrefs.enabled} />
                    </button>

                    <div className="px-2.5 py-2.5 sq-md bg-[var(--sc-inset)]/55 space-y-2">
                      <div className="flex items-center justify-between gap-2 px-0.5">
                        <span className="text-[12.5px] font-medium text-[var(--sc-text-secondary)]">
                          Speaking Speed
                        </span>
                        <span className="text-[12.5px] font-semibold text-[var(--sc-accent)] tabular-nums">
                          {timingPrefs.wpm} wpm
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="flex-1 grid grid-cols-3 gap-1 p-0.5 sq-sm bg-[var(--sc-inset-deep)]/75">
                          {[130, 145, 160].map((presetWpm) => {
                            const active = timingPrefs.wpm === presetWpm;
                            return (
                              <button
                                key={presetWpm}
                                type="button"
                                onClick={() => updateTimingPacing({ wpm: presetWpm })}
                                className={`py-1 sq-xs text-[12.5px] font-medium tabular-nums transition-all ${
                                  active
                                    ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-2xs ring-1 ring-[var(--sc-border-neutral)]'
                                    : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                                }`}
                              >
                                {presetWpm}
                              </button>
                            );
                          })}
                        </div>
                        <div className="inline-flex items-center gap-0.5 p-0.5 sq-sm bg-[var(--sc-inset-deep)]/75 shrink-0">
                          <button
                            type="button"
                            aria-label="Decrease speaking WPM"
                            onClick={() =>
                              updateTimingPacing({
                                wpm: clampSpeakingWpm(timingPrefsRef.current.wpm - 5),
                              })
                            }
                            className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)]"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Increase speaking WPM"
                            onClick={() =>
                              updateTimingPacing({
                                wpm: clampSpeakingWpm(timingPrefsRef.current.wpm + 5),
                              })
                            }
                            className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)]"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <hr className="border-[var(--sc-border-neutral)]" />
                </>
              )}

              {/* Cue Mode & Production Badges */}
              <div className="space-y-2">
                <div className="px-1 text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
                  Teleprompter & Cue Badges
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setTeleprompterOpen(true);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 sq-sm hover:bg-[var(--sc-hover-neutral)] transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <MonitorPlay
                      className="w-[18px] h-[18px] text-[var(--sc-accent)]/85 shrink-0"
                      strokeWidth={1.85}
                    />
                    <span className="text-[13.5px] font-medium text-[var(--sc-text)] truncate">
                      Teleprompter / Cue Mode
                    </span>
                  </span>
                  <span className="px-2 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-muted)] text-[11.5px] font-medium shrink-0">
                    Space
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setBadgesModalOpen(true);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 sq-sm hover:bg-[var(--sc-hover-neutral)] transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Tag
                      className="w-[18px] h-[18px] text-[var(--sc-accent)]/85 shrink-0"
                      strokeWidth={1.85}
                    />
                    <span className="text-[13.5px] font-medium text-[var(--sc-text)] truncate">
                      Cue Badges
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span className="px-1.5 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-muted)] text-[11px] font-medium">
                      Alt+/
                    </span>
                    <span className="px-2 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-text-secondary)] text-[11.5px] font-medium tabular-nums">
                      {allBadges.length}
                    </span>
                  </span>
                </button>
              </div>

              <hr className="border-[var(--sc-border-neutral)]" />

              {/* Visuals */}
              <div className="space-y-2.5">
                <div className="px-1 text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
                  Visuals
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      thumbInputRef.current?.click();
                    }}
                    className="h-9 px-3 sq-sm bg-[var(--sc-inset)]/75 hover:bg-[var(--sc-inset)] flex items-center justify-center gap-2 transition-colors"
                  >
                    <ImageIcon className="w-[18px] h-[18px] text-[var(--sc-text-secondary)] shrink-0" strokeWidth={1.8} />
                    <span className="text-[13px] font-medium text-[var(--sc-text)] whitespace-nowrap">
                      {doc.metadata.thumbnailMediaId ? 'Change Thumb' : 'Add Thumbnail'}
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      posterInputRef.current?.click();
                    }}
                    className="h-9 px-3 sq-sm bg-[var(--sc-inset)]/75 hover:bg-[var(--sc-inset)] flex items-center justify-center gap-2 transition-colors"
                  >
                    <Film className="w-[18px] h-[18px] text-[var(--sc-text-secondary)] shrink-0" strokeWidth={1.8} />
                    <span className="text-[13px] font-medium text-[var(--sc-text)] whitespace-nowrap">
                      {doc.metadata.posterMediaId ? 'Change Poster' : 'Add Poster'}
                    </span>
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1 p-1 sq-md bg-[var(--sc-inset)]/75">
                  {(
                    [
                      { id: 'thumbnail', label: 'Thumb', Icon: ImageIcon },
                      { id: 'poster', label: 'Poster', Icon: RectangleVertical },
                      { id: 'both', label: 'Both', Icon: Columns2 },
                      { id: 'hidden', label: 'Hide', Icon: EyeOff },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = effectiveDisplayMode === id;
                    return (
                      <button
                        key={id}
                        onClick={() => updateMetadata({ displayModeOverride: id })}
                        className={`flex flex-col items-center gap-1 py-2 sq-sm transition-all ${
                          active
                            ? 'bg-[var(--sc-surface)] text-[var(--sc-text)] shadow-xs ring-1 ring-[var(--sc-border-neutral)]'
                            : 'text-[var(--sc-muted)] hover:bg-[var(--sc-hover-neutral)] hover:text-[var(--sc-text)]'
                        }`}
                      >
                        <Icon
                          className={`w-[19px] h-[19px] ${
                            active ? 'text-[var(--sc-accent)]' : 'text-current'
                          }`}
                          strokeWidth={1.8}
                        />
                        <span className="text-[12px] font-medium leading-none">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <hr className="border-[var(--sc-border-neutral)]" />

              {/* Script Typography (Per-Document Primary & Secondary Overrides) */}
              <div className="space-y-2.5">
                <div className="px-1 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
                    <Type className="w-3.5 h-3.5 text-[var(--sc-accent)]/80" />
                    <span>Script Typography</span>
                  </span>
                  {(doc.metadata.typography?.primaryFont ||
                    doc.metadata.typography?.secondaryFont) && (
                    <Tooltip content="Revert both fonts to App Default" side="top">
                      <button
                        type="button"
                        onClick={() => {
                          setScriptFontNotice(null);
                          updateMetadata({ typography: undefined });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 sq-xs text-[12.5px] font-medium text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-hover-neutral)] transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Use Default</span>
                      </button>
                    </Tooltip>
                  )}
                </div>

                {scriptFontNotice && (
                  <div className="px-3 py-2 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-accent-soft)]/30 flex items-center justify-between gap-2 text-[13px] text-[var(--sc-accent)]">
                    <span>{scriptFontNotice}</span>
                    <button
                      type="button"
                      onClick={() => setScriptFontNotice(null)}
                      aria-label="Dismiss notice"
                      className="p-0.5 opacity-75 hover:opacity-100 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {(effectiveFonts.primaryMissing || effectiveFonts.secondaryMissing) && (
                  <div className="px-3 py-1.5 sq-sm bg-[var(--sc-inset)]/80 text-[12.5px] text-[var(--sc-muted)]">
                    Saved font unavailable locally — falling back cleanly.
                  </div>
                )}

                <div className="space-y-2">
                  <div className="space-y-1">
                    <div className="px-1 text-[12.5px] font-medium text-[var(--sc-text-secondary)]">
                      Primary Font
                    </div>
                    <FontPickerDropdown
                      compact
                      allowInherit
                      ariaLabel="Script Primary Font"
                      target="primary"
                      inheritLabel="Use App Default"
                      inheritFontFamily={englishFont}
                      value={doc.metadata.typography?.primaryFont}
                      customFonts={customFonts}
                      systemFonts={systemFonts}
                      googleFonts={googleFonts}
                      missingFont={effectiveFonts.primaryMissing}
                      loadingGoogleFamily={
                        loadingScriptFont?.target === 'primary'
                          ? loadingScriptFont.family
                          : null
                      }
                      onSelectInherit={() => {
                        setScriptFontNotice(null);
                        const sec = doc.metadata.typography?.secondaryFont?.trim() || undefined;
                        updateMetadata({
                          typography: sec ? { secondaryFont: sec } : undefined,
                        });
                      }}
                      onSelectFont={(family) => {
                        setScriptFontNotice(null);
                        const sec = doc.metadata.typography?.secondaryFont?.trim() || undefined;
                        updateMetadata({
                          typography: {
                            primaryFont: family,
                            ...(sec ? { secondaryFont: sec } : {}),
                          },
                        });
                      }}
                      onSelectGoogleFont={async (entry) => {
                        setScriptFontNotice(null);
                        setLoadingScriptFont({ target: 'primary', family: entry.family });
                        try {
                          const { font, alreadyCached } = await ensureGoogleFontCached(
                            entry,
                            'primary',
                            customFonts
                          );
                          if (!alreadyCached) onCacheCustomFont?.(font);
                          const sec = doc.metadata.typography?.secondaryFont?.trim() || undefined;
                          updateMetadata({
                            typography: {
                              primaryFont: font.family,
                              ...(sec ? { secondaryFont: sec } : {}),
                            },
                          });
                        } catch (err) {
                          setScriptFontNotice(
                            err instanceof GoogleFontLoadError
                              ? err.message
                              : `Could not download "${entry.family}". Your current font was kept active.`
                          );
                        } finally {
                          setLoadingScriptFont(null);
                        }
                      }}
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="px-1 text-[12.5px] font-medium text-[var(--sc-text-secondary)]">
                      Secondary Font
                    </div>
                    <FontPickerDropdown
                      compact
                      allowInherit
                      ariaLabel="Script Secondary Font"
                      target="secondary"
                      inheritLabel="Use App Default"
                      inheritFontFamily={banglaFont}
                      value={doc.metadata.typography?.secondaryFont}
                      customFonts={customFonts}
                      systemFonts={systemFonts}
                      googleFonts={googleFonts}
                      missingFont={effectiveFonts.secondaryMissing}
                      loadingGoogleFamily={
                        loadingScriptFont?.target === 'secondary'
                          ? loadingScriptFont.family
                          : null
                      }
                      onSelectInherit={() => {
                        setScriptFontNotice(null);
                        const pri = doc.metadata.typography?.primaryFont?.trim() || undefined;
                        updateMetadata({
                          typography: pri ? { primaryFont: pri } : undefined,
                        });
                      }}
                      onSelectFont={(family) => {
                        setScriptFontNotice(null);
                        const pri = doc.metadata.typography?.primaryFont?.trim() || undefined;
                        updateMetadata({
                          typography: {
                            ...(pri ? { primaryFont: pri } : {}),
                            secondaryFont: family,
                          },
                        });
                      }}
                      onSelectGoogleFont={async (entry) => {
                        setScriptFontNotice(null);
                        setLoadingScriptFont({ target: 'secondary', family: entry.family });
                        try {
                          const { font, alreadyCached } = await ensureGoogleFontCached(
                            entry,
                            'secondary',
                            customFonts
                          );
                          if (!alreadyCached) onCacheCustomFont?.(font);
                          const pri = doc.metadata.typography?.primaryFont?.trim() || undefined;
                          updateMetadata({
                            typography: {
                              ...(pri ? { primaryFont: pri } : {}),
                              secondaryFont: font.family,
                            },
                          });
                        } catch (err) {
                          setScriptFontNotice(
                            err instanceof GoogleFontLoadError
                              ? err.message
                              : `Could not download "${entry.family}". Your current font was kept active.`
                          );
                        } finally {
                          setLoadingScriptFont(null);
                        }
                      }}
                    />
                  </div>
                </div>
              </div>

              <hr className="border-[var(--sc-border-neutral)]" />

              {/* Scoped Paragraph Font Size Presets */}
              <div className="space-y-2.5">
                <div className="px-1 flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
                    Paragraph Font Size
                  </span>
                  <Tooltip
                    content="Reset paragraph font size"
                    side="top"
                    disabled={!canResetBodyPreset}
                  >
                    <button
                      type="button"
                      disabled={!canResetBodyPreset}
                      onClick={() =>
                        updateMetadata({
                          bodyFontSizePreset:
                            templateBasePreset !== 'default' ? 'default' : undefined,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 sq-xs text-[12.5px] font-medium text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-hover-neutral)] disabled:opacity-35 disabled:pointer-events-none transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset</span>
                    </button>
                  </Tooltip>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Paragraph Font Size"
                  className="grid grid-cols-2 gap-1 p-1 sq-md bg-[var(--sc-inset)]/75"
                >
                  {BODY_TYPOGRAPHY_PRESETS.map((preset) => {
                    const isActive = activeBodyPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        onClick={() => updateMetadata({ bodyFontSizePreset: preset.id })}
                        className={`px-3 py-2 sq-sm text-center text-[13px] font-medium transition-all ${
                          isActive
                            ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-xs ring-1 ring-[var(--sc-border-neutral)]'
                            : 'text-[var(--sc-text-secondary)] hover:bg-[var(--sc-hover-neutral)] hover:text-[var(--sc-text)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <hr className="border-[var(--sc-border-neutral)]" />

              {/* Tactile Focus Mode Toggle */}
              <button
                type="button"
                role="switch"
                aria-checked={writingEffectsEnabled}
                onClick={onToggleWritingEffects}
                className="w-full flex items-center justify-between gap-4 px-2 py-1.5 sq-sm hover:bg-[var(--sc-hover-neutral)] transition-colors"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Crosshair
                    className={`w-[20px] h-[20px] shrink-0 transition-colors ${
                      writingEffectsEnabled ? 'text-[var(--sc-accent)]' : 'text-[var(--sc-text-secondary)]'
                    }`}
                    strokeWidth={1.85}
                  />
                  <span className="text-[13.5px] font-medium text-[var(--sc-text)] truncate">
                    Focus Mode
                  </span>
                </span>
                <TactileSwitch checked={writingEffectsEnabled} />
              </button>

              <hr className="border-[var(--sc-border-neutral)]" />

              {/* Make it a Template + Saved Templates */}
              <div className="space-y-2">
                <div className="px-1 text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
                  Templates
                </div>

                <button
                  onClick={() => {
                    setMenuOpen(false);
                    setTplName(doc.metadata.title || 'Custom Template');
                    setTplKeyword(
                      normalizeTemplateKeyword(doc.metadata.title || 'custom-template')
                    );
                    setTplModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 sq-sm hover:bg-[var(--sc-hover-neutral)] text-[13.5px] font-medium text-[var(--sc-text-secondary)] hover:text-[var(--sc-text)] whitespace-nowrap transition-colors"
                >
                  <BookmarkPlus className="w-[19px] h-[19px] text-[var(--sc-accent)]/85 shrink-0" strokeWidth={1.85} />
                  <span>Make it a Template</span>
                </button>

                {templates.length > 0 && (
                  <div className="max-h-40 overflow-y-auto space-y-0.5">
                    {templates.map((tpl) => {
                      const tplPresetInfo = resolveBodyTypographyPreset(tpl.paragraphFontSize);
                      const isCurrentTpl = doc.metadata.appliedTemplateId === tpl.id;
                      return (
                        <div
                          key={tpl.id}
                          className={`group/tpl flex items-center justify-between gap-2 px-2.5 py-1.5 sq-sm transition-colors ${
                            isCurrentTpl ? 'bg-[var(--sc-inset)]/85' : 'hover:bg-[var(--sc-hover-neutral)]'
                          }`}
                        >
                          <button
                            onClick={() => {
                              setMenuOpen(false);
                              applyTemplateBlocks(tpl, 'insert');
                            }}
                            className="flex-1 flex items-center justify-between gap-2 text-left min-w-0"
                          >
                            <span className="text-[13.5px] font-medium text-[var(--sc-text)] truncate">
                              {tpl.name}
                            </span>
                            <span className="px-2 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-text-secondary)] text-[12px] font-medium shrink-0">
                              {tplPresetInfo.label}
                            </span>
                          </button>
                          <Tooltip content="Delete saved template" side="top">
                            <button
                              onClick={() => onDeleteTemplate(tpl.id)}
                              aria-label={`Delete template ${tpl.name}`}
                              className="p-1.5 sq-xs text-[var(--sc-muted)] opacity-65 group-hover/tpl:opacity-100 hover:text-[var(--sc-accent)] transition-all shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </Tooltip>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <hr className="border-[var(--sc-border-neutral)]" />

              {/* Compact Lightweight Export Bar */}
              <div className="space-y-1.5">
                <div className="px-1 text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
                  Export
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      void handleExportDocx();
                    }}
                    className="h-9 px-3 sq-sm hover:bg-[var(--sc-hover-neutral)] flex items-center justify-center gap-2 text-[var(--sc-text-secondary)] hover:text-[var(--sc-text)] transition-colors"
                  >
                    <FileText className="w-[18px] h-[18px] text-[var(--sc-muted)] shrink-0" strokeWidth={1.8} />
                    <span className="text-[13.5px] font-medium">DOCX</span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      void handleExportPdf();
                    }}
                    disabled={exportingPdf}
                    className="h-9 px-3 sq-sm hover:bg-[var(--sc-hover-neutral)] flex items-center justify-center gap-2 text-[var(--sc-text-secondary)] hover:text-[var(--sc-text)] disabled:opacity-50 transition-colors"
                  >
                    <FileDown className="w-[18px] h-[18px] text-[var(--sc-muted)] shrink-0" strokeWidth={1.8} />
                    <span className="text-[13.5px] font-medium">
                      {exportingPdf ? 'Exporting...' : 'PDF'}
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      const file = triggerTextScriptDownload(docRef.current, 'txt', allBadges);
                      showToast(`Exported ${file}`);
                    }}
                    className="h-9 px-3 sq-sm hover:bg-[var(--sc-hover-neutral)] flex items-center justify-center gap-2 text-[var(--sc-text-secondary)] hover:text-[var(--sc-text)] transition-colors"
                  >
                    <FileText className="w-[18px] h-[18px] text-[var(--sc-muted)] shrink-0" strokeWidth={1.8} />
                    <span className="text-[13.5px] font-medium">TXT</span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      const file = triggerTextScriptDownload(docRef.current, 'md', allBadges);
                      showToast(`Exported ${file}`);
                    }}
                    className="h-9 px-3 sq-sm hover:bg-[var(--sc-hover-neutral)] flex items-center justify-center gap-2 text-[var(--sc-text-secondary)] hover:text-[var(--sc-text)] transition-colors"
                  >
                    <FileDown className="w-[18px] h-[18px] text-[var(--sc-muted)] shrink-0" strokeWidth={1.8} />
                    <span className="text-[13.5px] font-medium">Markdown</span>
                  </button>
                </div>
              </div>
            </div>
          )}
            </div>

            {/* Unified 3-Dot Drawer Shell for Script Properties (ⓘ) */}
            {inspectorOpen && (
              <div
                className={`app-ui-font absolute right-0 top-full mt-2.5 w-[356px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-84px)] overflow-y-auto apple-popover p-5 z-50 animate-apple-popover ${
                  isPanelDark
                    ? '!bg-[#1E1816]/96 !border-[rgba(243,230,213,0.12)] shadow-[0_18px_46px_rgba(0,0,0,0.48)]'
                    : '!bg-[#FFF9F2]/96 !border-[#E8DFD3] shadow-[0_18px_46px_rgba(36,27,22,0.12),0_4px_12px_rgba(36,27,22,0.05)]'
                }`}
              >
                <ScriptPropertiesInspector
                  createdAt={doc.metadata.createdAt}
                  updatedAt={doc.metadata.updatedAt}
                  fallbackDate={doc.metadata.date}
                  infoTable={doc.metadata.infoTable}
                  darkMode={isPanelDark}
                  onClose={() => setInspectorOpen(false)}
                  onChangeInfoTable={(nextInfo) => {
                    updateMetadata({ infoTable: nextInfo });
                  }}
                  onInitializeDefaults={() => {
                    updateMetadata({
                      infoTable: createDefaultInfoTable({
                        genre: '',
                        year: String(new Date().getFullYear()),
                        status: 'Idea',
                        uploaded: false,
                        platforms: [],
                      }),
                    });
                  }}
                />
              </div>
            )}

            {/* Unified 3-Dot Drawer Shell for Find & Replace (🔍) */}
            {findOpen && (
              <div
                className={`app-ui-font absolute right-0 top-full mt-2.5 w-[356px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-84px)] overflow-y-auto apple-popover p-5 z-50 animate-apple-popover ${
                  isPanelDark
                    ? '!bg-[#1E1816]/96 !border-[rgba(243,230,213,0.12)] shadow-[0_18px_46px_rgba(0,0,0,0.48)]'
                    : '!bg-[#FFF9F2]/96 !border-[#E8DFD3] shadow-[0_18px_46px_rgba(36,27,22,0.12),0_4px_12px_rgba(36,27,22,0.05)]'
                }`}
              >
                <FindReplaceBar
                  query={findQuery}
                  replaceText={replaceText}
                  matchCount={searchMatches.length}
                  activeMatchIndex={safeMatchIndex}
                  darkMode={isPanelDark}
                  onChangeQuery={(val) => {
                    setFindQuery(val);
                    setActiveMatchIndex(0);
                  }}
                  onChangeReplaceText={setReplaceText}
                  onPrev={() => {
                    if (searchMatches.length === 0) return;
                    const prevIdx =
                      (safeMatchIndex - 1 + searchMatches.length) % searchMatches.length;
                    setActiveMatchIndex(prevIdx);
                    jumpToSearchMatch(searchMatches[prevIdx]);
                  }}
                  onNext={() => {
                    if (searchMatches.length === 0) return;
                    const nextIdx = (safeMatchIndex + 1) % searchMatches.length;
                    setActiveMatchIndex(nextIdx);
                    jumpToSearchMatch(searchMatches[nextIdx]);
                  }}
                  onReplaceOne={handleReplaceOne}
                  onReplaceAll={handleReplaceAll}
                  onClose={() => setFindOpen(false)}
                />
              </div>
            )}
          </div>
        </div>
      </header>

      {readOnlyReason && (
        <div className="px-6 py-2.5 bg-[var(--sc-card)] border-b border-[var(--sc-border-strong)] text-[14px] text-[var(--sc-accent)] font-medium text-center">
          {readOnlyReason}
        </div>
      )}

      {/* Template Edit Mode Bar */}
      {templateEditMode && (
        <div
          className={`px-6 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 ${
            isNightWriter
              ? 'bg-[#1D1716] border-white/[0.08] text-[#E6DDD0]'
              : 'bg-[var(--sc-inset)]/70 border-[var(--sc-border-strong)] text-[var(--sc-text)]'
          }`}
        >
          <div className="text-[14px] min-w-0">
            <span className="font-semibold text-[var(--sc-accent)]">Editing Template:</span>{' '}
            <span className="font-medium">{templateEditMode.template.name}</span>{' '}
            <span className={isNightWriter ? 'text-[#A8A29A]' : 'text-[var(--sc-muted)]'}>
              (#{templateEditMode.template.keyword}) — Existing scripts stay unchanged.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setRenameTplModal({
                  name: templateEditMode.template.name,
                  keyword: templateEditMode.template.keyword,
                })
              }
              className="inline-flex items-center gap-1.5 h-9 px-3 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] hover:border-[var(--sc-accent-soft)]/45 text-[var(--sc-text)] text-[14px] font-medium transition-colors"
            >
              <Pencil className="w-3.5 h-3.5 text-[var(--sc-accent)]" />
              <span>Rename</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setSaveCopyModal({
                  name: `${doc.metadata.title || templateEditMode.template.name} Copy`,
                  keyword: normalizeTemplateKeyword(
                    `${templateEditMode.template.keyword}-copy`
                  ),
                })
              }
              className="inline-flex items-center gap-1.5 h-9 px-3 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] hover:border-[var(--sc-accent-soft)]/45 text-[var(--sc-text)] text-[14px] font-medium transition-colors"
            >
              <Copy className="w-3.5 h-3.5 text-[var(--sc-accent)]" />
              <span>Save as Copy</span>
            </button>

            <button
              type="button"
              onClick={() => setDeleteTplConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-accent-soft)]/35 hover:bg-[var(--sc-accent-tint)] text-[var(--sc-accent)] text-[14px] font-medium transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>

            <button
              type="button"
              onClick={() => setOverwriteConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-4 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold shadow-2xs transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>Overwrite Template</span>
            </button>
          </div>
        </div>
      )}

      {/* Confirm Replace/Insert Prompt for #keyword */}
      {pendingTemplatePrompt && (
        <div className="bg-[var(--sc-inset)]/80 border-b border-[var(--sc-border-strong)] px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[14px] text-[var(--sc-text)]">
            Apply template <strong className="text-[var(--sc-accent)]">#{pendingTemplatePrompt.template.keyword}</strong> ({pendingTemplatePrompt.template.name})?
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                applyTemplateBlocks(
                  pendingTemplatePrompt.template,
                  'insert',
                  pendingTemplatePrompt.blockId
                );
                setPendingTemplatePrompt(null);
              }}
              className="px-3.5 py-1.5 sq-sm bg-[var(--sc-surface)] text-[14px] font-medium text-[var(--sc-text)] shadow-xs"
            >
              Insert Below
            </button>
            <button
              onClick={() => {
                applyTemplateBlocks(pendingTemplatePrompt.template, 'replace');
                setPendingTemplatePrompt(null);
              }}
              className="px-3.5 py-1.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-[14px] font-medium text-white transition-colors"
            >
              Replace Content
            </button>
            <button
              onClick={() => setPendingTemplatePrompt(null)}
              className="px-3 py-1.5 text-[14px] text-[var(--sc-muted)]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Undo Banner */}
      {undoBlocksSnapshot && !pendingTemplatePrompt && (
        <div className="bg-[var(--sc-surface)]/90 border-b border-[var(--sc-border-neutral)] px-6 py-2 flex items-center justify-between text-[14px] text-[var(--sc-muted)]">
          <span>Template inserted. You can undo this change.</span>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                updateDoc(undoBlocksSnapshot);
                setUndoBlocksSnapshot(null);
                showToast('Restored previous content');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--sc-hover-neutral)] hover:bg-[var(--sc-inset)] text-[var(--sc-text)] font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Undo
            </button>
            <button
              onClick={() => setUndoBlocksSnapshot(null)}
              className="text-[var(--sc-muted-soft)] hover:text-[var(--sc-text)]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Row: Editor Canvas (shifts left on desktop) + Right Inspector Drawer */}
      <div className="flex-1 flex overflow-hidden relative">
        <div
          ref={scrollContainerRef}
          style={{ overflowAnchor: 'none' }}
          className="flex-1 min-w-0 h-full overflow-y-auto px-4 sm:px-8 py-8 transition-all duration-300 ease-out"
        >
          <div
            className={`mx-auto flex flex-col lg:flex-row items-start justify-center gap-7 ${
              effectiveDisplayMode === 'poster' ? 'max-w-7xl' : 'max-w-4xl'
            }`}
          >
          {/* Left Docked 2:3 Poster Column (Outside White Paper, explicit non-collapsing size) */}
          {effectiveDisplayMode === 'poster' && (
            <div className="relative group shrink-0 w-[260px] md:w-[290px] aspect-[2/3] lg:sticky lg:top-0 sq-lg overflow-hidden shadow-md border border-[var(--sc-border-neutral)] bg-[var(--sc-inset-soft)] flex items-center justify-center mx-auto lg:mx-0">
              <MediaImage
                mediaId={doc.metadata.posterMediaId}
                alt="Script poster"
                variant="poster"
                fit="cover"
                fadedPlaceholder={!doc.metadata.posterMediaId}
                className="w-full h-full"
              />
              <button
                type="button"
                onClick={() => posterInputRef.current?.click()}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3.5 py-1.5 sq-sm bg-black/60 backdrop-blur-md text-white text-[14px] font-medium whitespace-nowrap opacity-75 group-hover:opacity-100 hover:bg-black/80 transition-all shadow-sm"
              >
                <Film className="w-3.5 h-3.5" />
                <span>{doc.metadata.posterMediaId ? 'Change Poster' : 'Add Poster'}</span>
              </button>
            </div>
          )}

          {/* Right Editor Column: Uniform Soft-Cream #F5EEDB Paper (No Corner Vignette) in Both Day & Night Writer Modes */}
          <div
            ref={paperRef}
            onFocusCapture={() => {
              if (inspectorOpen) setInspectorOpen(false);
              if (findOpen) setFindOpen(false);
            }}
            onInputCapture={() => {
              if (inspectorOpen) setInspectorOpen(false);
              if (findOpen) setFindOpen(false);
            }}
            className={`relative flex-1 min-w-0 w-full max-w-4xl sq-lg px-11 sm:px-14 py-10 min-h-[78vh] transition-all duration-300 ${
              typewriterSliderActive && !selectionInfo ? 'writer-hide-native-caret' : ''
            } ${
              isNightWriter
                ? `writer-mode-paper writer-mode-night writer-typewriter-paper ${
                    writerModePrefs.lineFocusDimming || typewriterSliderActive
                      ? 'writer-line-dimming'
                      : ''
                  } border-0 shadow-none`
                : isDayWriter
                  ? `writer-mode-paper writer-mode-day writer-typewriter-paper ${
                      typewriterSliderActive ? 'writer-line-dimming' : ''
                    } border border-black/[0.08] shadow-[0_12px_36px_rgba(62,52,34,0.08)]`
                  : `standard-dark-paper bg-[var(--sc-paper)] border border-[var(--sc-border-neutral)] shadow-[0_2px_8px_rgba(0,0,0,0.06),0_12px_32px_rgba(0,0,0,0.1)] ${
                      typewriterSliderActive ? 'writer-mode-paper writer-line-dimming' : ''
                    }`
            }`}
            style={{ fontFamily: fontStack }}
          >
            {/* Non-interactive Paper Texture, Night Knob-Projected Lamp Shadow & Universal Typewriter Slider */}
            <WriterSpotlightOverlay
              mode={writerMode}
              paperRef={paperRef}
              scrollContainerRef={scrollContainerRef}
              focusedBlockId={focusedBlockId}
              intensity={writerModePrefs.spotlightIntensity}
              carriageRail={typewriterSliderActive}
              lampEnabled={lampEnabled}
              hasTextSelection={Boolean(selectionInfo)}
              suppressShadow={Boolean(slashState || hashState)}
            />

            <div
              data-writer-content="true"
              className="relative z-10"
            >
            {/* Top Visuals for Thumbnail-Only & Both Modes */}
            {effectiveDisplayMode === 'thumbnail' && hasAssignedVisuals && doc.metadata.thumbnailMediaId && (
              <div className="mb-7 w-full">
                <div className="w-full sq-md overflow-hidden border border-[var(--sc-border-neutral)]">
                  <MediaImage
                    mediaId={doc.metadata.thumbnailMediaId}
                    alt="Script thumbnail"
                    variant="thumbnail"
                    fit="contain"
                    className="w-full h-auto block"
                  />
                </div>
              </div>
            )}

            {effectiveDisplayMode === 'both' && hasAssignedVisuals && (
              <div className="mb-7 w-full flex items-stretch gap-3.5">
                <div
                  className="min-w-0 aspect-video sq-md overflow-hidden border border-[var(--sc-border-neutral)] bg-[var(--sc-inset-soft)] flex items-center justify-center"
                  style={{ flex: '1.7778 1 0%' }}
                >
                  <MediaImage
                    mediaId={doc.metadata.thumbnailMediaId}
                    alt="Script thumbnail"
                    variant="thumbnail"
                    fit="contain"
                    fadedPlaceholder={!doc.metadata.thumbnailMediaId}
                    className="w-full h-full"
                  />
                </div>
                <div
                  className="min-w-0 aspect-[9/16] sq-md overflow-hidden border border-[var(--sc-border-neutral)] bg-[var(--sc-inset-soft)] flex items-center justify-center"
                  style={{ flex: '0.5625 1 0%' }}
                >
                  <MediaImage
                    mediaId={doc.metadata.posterMediaId}
                    alt="Script poster"
                    variant="poster"
                    fit="contain"
                    fadedPlaceholder={!doc.metadata.posterMediaId}
                    className="w-full h-full"
                  />
                </div>
              </div>
            )}

            {/* Script Title + Subtle Faded Stats */}
            <div data-editor-title="true" onBlurCapture={breakHistoryBurst}>
              <AutoResizeTextarea
                value={doc.metadata.title}
                onChangeValue={(val) =>
                  updateDoc(
                    doc.blocks,
                    { title: val.replace(/\r?\n/g, ' ') },
                    { editKey: 'title' }
                  )
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (doc.blocks[0]) setFocusedBlockId(doc.blocks[0].id);
                  }
                }}
                resizeKey={`${effectiveDisplayMode}:${doc.metadata.id}`}
                placeholder="Untitled Script"
                className={`text-[32px] sm:text-[34px] font-bold leading-tight tracking-tight ${
                  isWriterAny
                    ? 'text-[#241B16] placeholder:text-[#8C7862]'
                    : 'text-[var(--sc-text)] placeholder:text-[var(--sc-muted-soft)]'
                }`}
              />
            </div>

            <div
              className={`app-ui-font mt-2 mb-6 pb-4 border-b flex flex-wrap items-center gap-4 text-[14px] tabular-nums ${
                isWriterAny
                  ? 'border-[#8C7853]/25 text-[#5D4C3E]'
                  : 'border-[var(--sc-border-neutral)] text-[var(--sc-muted)]'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <FileText className="w-4 h-4 shrink-0 text-[var(--sc-accent)]/80" />
                <span>{doc.metadata.wordCount} words</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 shrink-0 text-[var(--sc-accent)]/80" />
                <span>
                  {doc.metadata.pageCount} {doc.metadata.pageCount === 1 ? 'page' : 'pages'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-4 h-4 shrink-0 text-[var(--sc-accent)]/80" />
                <span>
                  {timingPrefs.enabled
                    ? `${formatCompactSpeakingTime(
                        estimateSpeakingSeconds(doc.metadata.wordCount, timingPrefs.wpm)
                      )} · ${timingPrefs.wpm} wpm`
                    : formatDuration(doc.metadata.durationMinutes)}
                </span>
              </span>
            </div>

            {/* Virtualized Blocks List (scoped body typography CSS variables) */}
            <div ref={blockListRef} className="mt-8" style={bodyTypographyStyle}>
              {(() => {
                const totalBlocks = doc.blocks.length;
                if (totalBlocks === 0) return null;

                const vStart = Math.max(0, Math.min(windowRange.start, totalBlocks - 1));
                const vEnd = Math.max(vStart, Math.min(windowRange.end, totalBlocks - 1));
                const slots = blockLayoutSummary.slots;

                const pinnedSet = new Set<number>();
                const addPinById = (bid?: string | null) => {
                  if (!bid) return;
                  const idx = blockLayoutSummary.idMap.get(bid);
                  if (idx !== undefined) pinnedSet.add(idx);
                };
                if (focusedBlockIndex >= 0) {
                  pinnedSet.add(focusedBlockIndex);
                  if (focusedBlockIndex > 0) pinnedSet.add(focusedBlockIndex - 1);
                  if (focusedBlockIndex < totalBlocks - 1) pinnedSet.add(focusedBlockIndex + 1);
                }
                addPinById(dragBlockId);
                addPinById(activeMatch?.blockId);
                addPinById(slashState?.blockId);
                addPinById(hashState?.blockId);
                addPinById(turnIntoMenu?.blockId);
                addPinById(colorPaletteBlockId);
                addPinById(calloutIconMenu?.blockId);
                addPinById(customColorPopover?.blockId);

                const pinnedAbove: number[] = [];
                const pinnedBelow: number[] = [];
                for (const idx of pinnedSet) {
                  if (idx < vStart) pinnedAbove.push(idx);
                  else if (idx > vEnd) pinnedBelow.push(idx);
                }

                const topSpacerHeight = slots[vStart]?.top ?? 0;
                const bottomStartOffset =
                  (slots[vEnd]?.top ?? 0) + (slots[vEnd]?.height ?? 0);
                const bottomSpacerHeight = Math.max(
                  0,
                  blockLayoutSummary.totalHeight - bottomStartOffset
                );

                const renderBlockRow = (
                  block: ScriptBlock,
                  index: number,
                  pinnedStyle?: React.CSSProperties
                ) => {
                  if (block.type === 'infotable') return null;
                  const isFocused = focusedBlockId === block.id;
                  const isDimmed =
                    writingEffectsEnabled && focusedBlockId !== null && !isFocused;
                  const writerRowOpacity = computeWriterRowOpacity(index);
                  const showFloatingColorBar =
                    colorPaletteBlockId === block.id &&
                    !(slashState?.blockId === block.id) &&
                    !(hashState?.blockId === block.id);
                  const applyBlockMask =
                    isFocused &&
                    typewriterSliderActive &&
                    !selectionInfo &&
                    !slashState &&
                    !hashState;

                  // Compute sequential starting number for numbered-list blocks across single & multi-item lists
                  let numberedOrder = 1;
                  if (block.type === 'numbered-list') {
                    for (let p = index - 1; p >= 0; p--) {
                      if (doc.blocks[p].type === 'numbered-list') {
                        numberedOrder += getBlockListItems(doc.blocks[p]).length;
                      } else {
                        break;
                      }
                    }
                  }

                  const hasHighlight = Boolean(block.highlightColor);
                  const resolvedBlockHighlight = resolveThemeHighlight(
                    block.highlightColor,
                    isPaperDark
                  );
                  const isSearchHighlighted =
                    findOpen && findQuery.trim() !== '' && activeMatch?.blockId === block.id;
                  const dropPos =
                    dragOverTarget?.blockId === block.id ? dragOverTarget.position : null;

                  const isSpeakableBlock =
                    block.type !== 'divider' &&
                    block.type !== 'image' &&
                    block.type !== 'audio' &&
                    block.type !== 'video';
                  const showTimingLine = timingPrefs.enabled && isSpeakableBlock;
                  const resolvedBlockBadges = (block.badges || [])
                    .map((id) => badgeById.get(id))
                    .filter((b): b is ScriptBadge => Boolean(b));
                  const hasMetaHeaderStrip = showTimingLine || resolvedBlockBadges.length > 0;

                  const blockActionCluster = (compactInHeader = false) => (
                    <div
                      data-block-action-cluster="true"
                      className={`flex items-center gap-0.5 ${
                        compactInHeader
                          ? 'shrink-0'
                          : `absolute z-20 ${
                              hasHighlight
                                ? 'right-2 sm:-right-[58px] top-2.5'
                                : 'right-1 sm:-right-[54px] top-1'
                            }`
                      }`}
                    >
                      <Tooltip content="Insert Cue Badge (Alt+/)" side="top">
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setTurnIntoMenu(null);
                            setColorPaletteBlockId(null);
                            setCustomColorPopover(null);
                            const rect = e.currentTarget.getBoundingClientRect();
                            setBadgePopover((cur) =>
                              cur?.blockId === block.id
                                ? null
                                : {
                                    blockId: block.id,
                                    anchor: {
                                      top: rect.top,
                                      left: rect.left,
                                      bottom: rect.bottom,
                                      right: rect.right,
                                    },
                                    selectedIndex: 0,
                                  }
                            );
                          }}
                          aria-label="Insert cue badge"
                          aria-expanded={badgePopover?.blockId === block.id}
                          className={`${
                            compactInHeader ? 'w-6 h-6' : 'w-7 h-7'
                          } sq-sm flex items-center justify-center transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060] ${
                            badgePopover?.blockId === block.id
                              ? 'opacity-100 pointer-events-auto text-[var(--sc-accent)] bg-[var(--sc-inset)]/80'
                              : 'opacity-0 pointer-events-none group-hover/block:opacity-75 group-hover/block:pointer-events-auto hover:!opacity-100 focus-visible:opacity-100 focus-visible:pointer-events-auto text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)]/60'
                          }`}
                        >
                          <Tag className="w-[15px] h-[15px]" />
                        </button>
                      </Tooltip>

                      <Tooltip content="Text & Highlight Colors" side="top">
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setTurnIntoMenu(null);
                            setBadgePopover(null);
                            setCustomColorPopover(null);
                            setColorPaletteBlockId((cur) =>
                              cur === block.id ? null : block.id
                            );
                          }}
                          aria-label="Toggle block color palette"
                          aria-expanded={showFloatingColorBar}
                          className={`${
                            compactInHeader ? 'w-6 h-6' : 'w-7 h-7'
                          } sq-sm flex items-center justify-center transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060] ${
                            showFloatingColorBar
                              ? 'opacity-100 pointer-events-auto text-[var(--sc-accent)] bg-[var(--sc-inset)]/80'
                              : 'opacity-0 pointer-events-none group-hover/block:opacity-75 group-hover/block:pointer-events-auto hover:!opacity-100 focus-visible:opacity-100 focus-visible:pointer-events-auto text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)]/60'
                          }`}
                        >
                          <Palette className="w-[16px] h-[16px]" />
                        </button>
                      </Tooltip>
                    </div>
                  );

                  return (
                    <div
                      key={block.id}
                      data-block-id={block.id}
                      ref={(el) => {
                        registerBlockRow(block.id)(el);
                        if (colorPaletteBlockId === block.id) {
                          activeBlockRowRef.current = el;
                        }
                      }}
                      onDragOver={(e) => {
                        if (!dragBlockId || dragBlockId === block.id) return;
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const position: 'above' | 'below' =
                          e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
                        setDragOverTarget({ blockId: block.id, position });
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          if (dragOverTarget?.blockId === block.id) setDragOverTarget(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragBlockId && dragOverTarget) {
                          reorderBlockOnDrop(
                            dragBlockId,
                            dragOverTarget.blockId,
                            dragOverTarget.position
                          );
                        }
                        setDragBlockId(null);
                        setDragOverTarget(null);
                      }}
                      className={`script-block-row relative group/block transition-shadow ${
                        hasHighlight
                          ? '-mx-2.5 rounded-[14px] px-5 py-3.5'
                          : 'sq-md px-2.5 py-1.5'
                      } ${
                        block.type === 'paragraph' &&
                        block.content === '' &&
                        index === doc.blocks.length - 1 &&
                        index > 0 &&
                        !hasHighlight
                          ? 'mt-2'
                          : ''
                      } ${isFocused ? 'is-focused' : isDimmed ? 'is-dimmed' : ''} ${
                        isSearchHighlighted
                          ? isWriterAny
                            ? 'ring-2 ring-[#800020]/45 bg-[#FFF9F2]/65'
                            : 'ring-2 ring-[var(--sc-accent-soft)]/55 bg-[var(--sc-accent-tint)]'
                          : ''
                      }`}
                      style={{
                        backgroundColor: resolvedBlockHighlight.backgroundColor || undefined,
                        marginBottom:
                          pinnedStyle || index === totalBlocks - 1 ? 0 : BLOCK_ROW_GAP,
                        ...pinnedStyle,
                      }}
                      onFocus={() => setFocusedBlockId(block.id)}
                      onBlurCapture={breakHistoryBurst}
                    >
                    {/* Drag & Drop Target Line Indicator */}
                    {dropPos === 'above' && (
                      <div className="pointer-events-none absolute -top-2 inset-x-0 flex items-center z-30">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#800020] -ml-1 shrink-0" />
                        <span className="h-[2.5px] flex-1 bg-[#D45060] rounded-full" />
                      </div>
                    )}
                    {dropPos === 'below' && (
                      <div className="pointer-events-none absolute -bottom-2 inset-x-0 flex items-center z-30">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#800020] -ml-1 shrink-0" />
                        <span className="h-[2.5px] flex-1 bg-[#D45060] rounded-full" />
                      </div>
                    )}
                    {/* When Timing/Meta Header Strip is off, float action cluster in right margin so block text uses full width */}
                    {!hasMetaHeaderStrip && blockActionCluster(false)}

                    {/* Top-Right Thicker Floating Color Palette Popover (Trigger-Controlled) */}
                    {showFloatingColorBar && (
                      <div
                        ref={colorBarRef}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => e.stopPropagation()}
                        className="app-ui-font absolute right-0 bottom-full mb-2.5 z-30 rounded-[18px] bg-[var(--sc-surface)]/96 backdrop-blur-xl border border-[var(--sc-border-neutral)] shadow-[0_14px_38px_rgba(0,0,0,0.22)] px-4 py-3 flex items-center gap-3.5 animate-apple-popover"
                      >
                        {/* Text Color Swatches + Frameless Pipette Custom Picker */}
                        <div className="flex items-center gap-2">
                          <span className="text-[14px] font-medium text-[var(--sc-muted)] select-none mr-0.5">
                            Text
                          </span>
                          {TEXT_COLORS.map((c) => {
                            const active =
                              (block.textColor || (isPaperDark ? '#F2EAE0' : '#1D1D1F')).toUpperCase() === c;
                            return (
                              <Tooltip key={c} content={`Text color ${c}`} side="top">
                                <button
                                  type="button"
                                  aria-label={`Text color ${c}`}
                                  onClick={() => updateBlockColors(block.id, { textColor: c })}
                                  className={`w-6 h-6 rounded-[8px] border border-black/15 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060] ${
                                    active ? 'scale-110 ring-2 ring-[var(--sc-accent)]' : 'hover:scale-105'
                                  }`}
                                  style={{ backgroundColor: c }}
                                />
                              </Tooltip>
                            );
                          })}
                          <Tooltip content="Custom text color" side="top">
                            <button
                              type="button"
                              aria-label="Custom text color"
                              onClick={(e) => {
                                const rect = e.currentTarget.getBoundingClientRect();
                                setTurnIntoMenu(null);
                                setCustomColorPopover((cur) =>
                                  cur?.blockId === block.id && cur.target === 'text'
                                    ? null
                                    : {
                                        blockId: block.id,
                                        target: 'text',
                                        anchor: {
                                          top: rect.top,
                                          left: rect.left,
                                          bottom: rect.bottom,
                                          right: rect.right,
                                        },
                                      }
                                );
                              }}
                              className="w-7 h-7 sq-xs flex items-center justify-center text-[var(--sc-accent)] hover:bg-[var(--sc-inset)]/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060] transition-colors"
                            >
                              <Pipette className="w-[18px] h-[18px]" />
                            </button>
                          </Tooltip>
                        </div>

                        <span className="w-px h-6 bg-[var(--sc-border-strong)] shrink-0" />

                        {/* Highlight Swatches + Frameless Pipette Custom Picker + Clear */}
                        <div className="flex items-center gap-2">
                          <span className="text-[14px] font-medium text-[var(--sc-muted)] select-none mr-0.5">
                            Fill
                          </span>
                          {HIGHLIGHT_COLORS.map((c, idx) => {
                            const active = (block.highlightColor || '') === c;
                            return (
                              <Tooltip
                                key={idx}
                                content={c ? `Highlight ${c}` : 'Clear highlight'}
                                side="top"
                              >
                                <button
                                  type="button"
                                  aria-label={c ? `Highlight ${c}` : 'Clear highlight'}
                                  onClick={() =>
                                    updateBlockColors(block.id, { highlightColor: c || undefined })
                                  }
                                  className={`w-6 h-6 rounded-[8px] border border-[var(--sc-border-neutral)] flex items-center justify-center text-[15px] leading-none transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060] ${
                                    active ? 'scale-110 ring-2 ring-[var(--sc-accent)]' : 'hover:scale-105'
                                  }`}
                                  style={{
                                    backgroundColor: c
                                      ? resolveThemeHighlight(c, isPaperDark).backgroundColor || c
                                      : isPaperDark
                                        ? '#2B221F'
                                        : '#FFFFFF',
                                  }}
                                >
                                  {!c && <span className="text-[var(--sc-muted)] -mt-0.5">×</span>}
                                </button>
                              </Tooltip>
                            );
                          })}
                          <Tooltip content="Custom highlight color" side="top">
                            <button
                              type="button"
                              aria-label="Custom highlight color"
                              onClick={(e) => {
                                const rect = e.currentTarget.getBoundingClientRect();
                                setTurnIntoMenu(null);
                                setCustomColorPopover((cur) =>
                                  cur?.blockId === block.id && cur.target === 'highlight'
                                    ? null
                                    : {
                                        blockId: block.id,
                                        target: 'highlight',
                                        anchor: {
                                          top: rect.top,
                                          left: rect.left,
                                          bottom: rect.bottom,
                                          right: rect.right,
                                        },
                                      }
                                );
                              }}
                              className="w-7 h-7 sq-xs flex items-center justify-center text-[var(--sc-accent-soft)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)]/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060] transition-colors"
                            >
                              <Pipette className="w-[18px] h-[18px]" />
                            </button>
                          </Tooltip>
                        </div>

                        {block.type !== 'divider' &&
                          block.type !== 'image' &&
                          block.type !== 'audio' &&
                          block.type !== 'video' &&
                          block.type !== 'table' &&
                          block.type !== 'code' && (
                            <>
                              <span className="w-px h-6 bg-[var(--sc-border-strong)] shrink-0" />
                              <div className="flex items-center gap-1" role="group" aria-label="Text alignment">
                                {(
                                  [
                                    { id: 'left', label: 'Align Left', Icon: AlignLeft },
                                    { id: 'center', label: 'Align Center', Icon: AlignCenter },
                                    { id: 'right', label: 'Align Right', Icon: AlignRight },
                                    { id: 'justify', label: 'Justify', Icon: AlignJustify },
                                  ] as const
                                ).map(({ id, label, Icon }) => {
                                  const active = (block.textAlign || 'left') === id;
                                  return (
                                    <Tooltip key={id} content={label} side="top">
                                      <button
                                        type="button"
                                        aria-label={label}
                                        aria-pressed={active}
                                        onClick={() => updateBlockAlign(block.id, id)}
                                        className={`w-7 h-7 sq-xs flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060] ${
                                          active
                                            ? 'bg-[var(--sc-accent-cta)] text-white shadow-xs'
                                            : 'text-[var(--sc-text-secondary)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)]/80'
                                        }`}
                                      >
                                        <Icon className="w-4 h-4" />
                                      </button>
                                    </Tooltip>
                                  );
                                })}
                              </div>
                            </>
                          )}

                        <span className="w-px h-6 bg-[var(--sc-border-strong)] shrink-0" />

                        <Tooltip content="Close color palette" side="top">
                          <button
                            type="button"
                            onClick={() => {
                              setColorPaletteBlockId(null);
                              setCustomColorPopover(null);
                            }}
                            aria-label="Close color palette"
                            className="w-7 h-7 sq-xs flex items-center justify-center text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)]/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060] transition-colors"
                          >
                            <X className="w-[18px] h-[18px]" />
                          </button>
                        </Tooltip>
                      </div>
                    )}

                    {/* Left Gutter: Grip Handle (⋮⋮) visible on focus as well as hover, outside dimming */}
                    <div
                      className={`absolute select-none z-20 ${
                        hasHighlight ? '-left-6 sm:-left-7 top-3.5' : '-left-8 sm:-left-9 top-2'
                      }`}
                    >
                      <Tooltip content="Turn Into or drag to reorder" side="left">
                        <button
                          type="button"
                          draggable
                          onDragStart={(e) => {
                            setDragBlockId(block.id);
                            e.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragEnd={() => {
                            setDragBlockId(null);
                            setDragOverTarget(null);
                          }}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setCustomColorPopover(null);
                            setTurnIntoMenu((cur) =>
                              cur?.blockId === block.id
                                ? null
                                : {
                                    blockId: block.id,
                                    anchor: {
                                      top: rect.top,
                                      left: rect.left,
                                      bottom: rect.bottom,
                                      right: rect.right,
                                    },
                                  }
                            );
                          }}
                          aria-label="Block Turn Into and actions"
                          className={`w-7 h-7 sq-xs flex items-center justify-center text-[var(--sc-muted-soft)] cursor-grab active:cursor-grabbing hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)]/80 transition-all ${
                            turnIntoMenu?.blockId === block.id
                              ? 'opacity-100 pointer-events-auto text-[var(--sc-accent)] bg-[var(--sc-inset)]/80'
                              : isFocused
                                ? 'opacity-55 pointer-events-auto hover:opacity-100 group-hover/block:opacity-100 focus-visible:opacity-100'
                                : 'opacity-0 pointer-events-none group-hover/block:opacity-100 group-hover/block:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto'
                          }`}
                        >
                          <GripVertical className="w-[18px] h-[18px]" />
                        </button>
                      </Tooltip>
                    </div>

                  <div
                    data-writer-block-mask={applyBlockMask ? 'true' : undefined}
                    className={`script-block-content ${applyBlockMask ? 'writer-block-rail-mask' : ''}`}
                    style={{ '--writer-row-opacity': writerRowOpacity } as React.CSSProperties}
                  >
                  {(() => {
                    if (!hasMetaHeaderStrip) return null;
                    const blkWords = showTimingLine ? countBlockWords(block) : 0;
                    const blkSecs = showTimingLine
                      ? estimateSpeakingSeconds(blkWords, timingPrefs.wpm)
                      : 0;

                    return (
                      <div
                        data-block-meta-line="true"
                        className="app-ui-font flex flex-wrap items-center justify-end gap-2 mb-1 select-none min-h-[24px]"
                      >
                        {resolvedBlockBadges.map((badge) => {
                          const style = getBadgeVisualStyle(badge.color, isPaperDark);
                          return (
                            <button
                              key={badge.id}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                setBadgePopover({
                                  blockId: block.id,
                                  anchor: {
                                    top: rect.top,
                                    left: rect.left,
                                    bottom: rect.bottom,
                                    right: rect.right,
                                  },
                                });
                              }}
                              title={`${badge.label} — click to insert/remove cues`}
                              className="inline-flex items-center gap-1 px-1.5 py-[1px] sq-xs text-[11.5px] font-semibold leading-tight border transition-opacity hover:opacity-90"
                              style={{
                                backgroundColor: style.bg,
                                borderColor: style.border,
                                color: style.text,
                              }}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: style.dot }}
                              />
                              <span>{badge.label}</span>
                            </button>
                          );
                        })}
                        {showTimingLine && (
                          <span
                            className={`text-[13px] font-medium tabular-nums tracking-tight ${
                              isWriterAny ? 'text-[#6E5C4B]' : 'text-[var(--sc-muted)]'
                            } ${blkWords > 0 ? 'opacity-85' : 'opacity-45'}`}
                          >
                            {blkWords}w · {formatCompactSpeakingTime(blkSecs)}
                          </span>
                        )}
                        {blockActionCluster(true)}
                      </div>
                    );
                  })()}

                  {block.type === 'divider' && (
                    <div className="py-3 flex items-center gap-2">
                      <hr
                        className={`flex-1 ${
                          isWriterAny ? 'border-[#9C8465]/40' : 'border-[var(--sc-border-strong)]'
                        }`}
                      />
                    </div>
                  )}

                  {block.type.startsWith('heading') && (
                    <RichInlineField
                      ref={registerRichField(block.id)}
                      blockId={block.id}
                      singleLine
                      autoFocus={pendingAutoFocusKey === block.id}
                      onAutoFocusHandled={() => {
                        setPendingAutoFocusKey((cur) => (cur === block.id ? null : cur));
                      }}
                      content={block.content}
                      htmlContent={block.htmlContent}
                      textAlign={block.textAlign}
                      onChangeRich={(val, html, imm) =>
                        handleBlockTextChange(block.id, val.replace(/\r?\n/g, ' '), html, imm)
                      }
                      onDetectPasteAlign={(align) => updateBlockAlign(block.id, align)}
                      onKeyDown={(e) => handleBlockKeyDown(e, block, index)}
                      onSelectionActive={setSelectionInfo}
                      badgeLookup={badgeById}
                      isDarkPaper={isPaperDark}
                      onClickInlineBadge={handleClickInlineBadge}
                      onRequestLink={() => setBubbleLinkTrigger((n) => n + 1)}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      placeholder={`Heading ${block.type.replace('heading', '')}...`}
                      placeholderClassName={isWriterAny ? 'text-[#8C7862]' : 'text-[var(--sc-muted-soft)]'}
                      style={{
                        color: resolveBlockTextColor(block.textColor, block.highlightColor),
                      }}
                      className={`font-bold leading-snug tracking-tight ${
                        block.type === 'heading1'
                          ? 'text-[28px]'
                          : block.type === 'heading2'
                            ? 'text-[23px]'
                            : block.type === 'heading3'
                              ? 'text-[19px]'
                              : block.type === 'heading4'
                                ? 'text-[17px]'
                                : 'text-[16px]'
                      }`}
                    />
                  )}

                  {isListBlockType(block.type) && (
                    <div className="space-y-1.5 pl-1">
                      {getBlockListItems(block).map((listItem, itemIdx) => {
                        const fieldKey = makeRichFieldKey(block.id, listItem.id);
                        return (
                          <div
                            key={listItem.id}
                            data-list-item-id={listItem.id}
                            className={`flex items-start ${
                              block.type === 'todo' ? 'gap-3' : 'gap-2.5'
                            }`}
                          >
                            {block.type === 'bullet-list' && (
                              <span
                                className="inline-flex items-center shrink-0"
                                style={{
                                  height:
                                    'calc(var(--script-body-font-size, 17px) * var(--script-body-line-height, 1.65))',
                                }}
                                aria-hidden="true"
                              >
                                <span className="w-2 h-2 rounded-full bg-[var(--sc-accent)]" />
                              </span>
                            )}
                            {block.type === 'numbered-list' && (
                              <span
                                style={{
                                  fontSize: 'var(--script-body-font-size, 17px)',
                                  lineHeight: 'var(--script-body-line-height, 1.65)',
                                }}
                                className="font-semibold text-[var(--sc-accent)] tabular-nums shrink-0 select-none"
                              >
                                {numberedOrder + itemIdx}.
                              </span>
                            )}
                            {block.type === 'todo' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextItems = getBlockListItems(block).map((it) =>
                                    it.id === listItem.id
                                      ? { ...it, checked: !it.checked }
                                      : it
                                  );
                                  updateDoc(
                                    doc.blocks.map((b) =>
                                      b.id === block.id
                                        ? syncBlockFromListItems(b, nextItems)
                                        : b
                                    ),
                                    undefined,
                                    { immediateHistory: true }
                                  );
                                }}
                                aria-label={listItem.checked ? 'Mark unchecked' : 'Mark checked'}
                                style={{
                                  marginTop:
                                    'calc((var(--script-body-font-size, 17px) * var(--script-body-line-height, 1.65) - 20px) / 2)',
                                }}
                                className={`w-5 h-5 rounded-[6px] border flex items-center justify-center shrink-0 transition-all ${
                                  listItem.checked
                                    ? 'bg-[var(--sc-accent-cta)] border-[var(--sc-accent-cta)] text-white'
                                    : isWriterAny
                                      ? 'bg-[#EFE4D2]/85 border-[#8C7862] hover:border-[#800020]'
                                      : 'bg-[var(--sc-surface)] border-[var(--sc-border-strong)] hover:border-[var(--sc-accent)]'
                                }`}
                              >
                                {listItem.checked && (
                                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                )}
                              </button>
                            )}
                            <RichInlineField
                              ref={registerRichField(fieldKey)}
                              blockId={fieldKey}
                              autoFocus={pendingAutoFocusKey === fieldKey}
                              onAutoFocusHandled={() => {
                                setPendingAutoFocusKey((cur) => (cur === fieldKey ? null : cur));
                              }}
                              content={listItem.content}
                              htmlContent={listItem.htmlContent}
                              textAlign={block.textAlign}
                              onChangeRich={(val, html, imm) =>
                                handleBlockTextChange(block.id, val, html, imm, listItem.id)
                              }
                              onDetectPasteAlign={(align) => updateBlockAlign(block.id, align)}
                              onKeyDown={(e) => handleBlockKeyDown(e, block, index, itemIdx)}
                              onSelectionActive={setSelectionInfo}
                              badgeLookup={badgeById}
                              isDarkPaper={isPaperDark}
                              onClickInlineBadge={handleClickInlineBadge}
                              onRequestLink={() => setBubbleLinkTrigger((n) => n + 1)}
                              onUndo={handleUndo}
                              onRedo={handleRedo}
                              placeholder={
                                block.type === 'todo'
                                  ? 'To-do / Script beat...'
                                  : 'List item...'
                              }
                              placeholderClassName={
                                isWriterAny ? 'text-[#8C7862]' : 'text-[var(--sc-muted-soft)]'
                              }
                              style={{
                                color: resolveBlockTextColor(
                                  block.textColor,
                                  block.highlightColor
                                ),
                                fontSize: 'var(--script-body-font-size, 17px)',
                                lineHeight: 'var(--script-body-line-height, 1.65)',
                              }}
                              className={
                                block.type === 'todo' && listItem.checked
                                  ? 'line-through opacity-55 transition-all'
                                  : block.type === 'todo'
                                    ? 'transition-all'
                                    : ''
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {block.type === 'toggle' && (
                    <div
                      data-scoped-rail-box="true"
                      className={`writer-toggle-card sq-md border p-4 ${
                        isWriterAny
                          ? 'border-[#8C7853]/25 bg-[#EDE4CC]/70'
                          : 'border-[var(--sc-border-neutral)] bg-[var(--sc-inset)]/55'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateDoc(
                              doc.blocks.map((b) =>
                                b.id === block.id ? { ...b, collapsed: !b.collapsed } : b
                              )
                            )
                          }
                          className={
                            isWriterAny
                              ? 'text-[#5D4C3E] hover:text-[#800020]'
                              : 'text-[var(--sc-muted)] hover:text-[var(--sc-accent)]'
                          }
                        >
                          {block.collapsed ? (
                            <ChevronRight className="w-5 h-5" />
                          ) : (
                            <ChevronDown className="w-5 h-5" />
                          )}
                        </button>
                        <input
                          value={block.label || ''}
                          onChange={(e) =>
                            updateDoc(
                              doc.blocks.map((b) =>
                                b.id === block.id ? { ...b, label: e.target.value } : b
                              )
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && e.altKey) {
                              e.preventDefault();
                              insertBlankSectionAfter(index);
                            }
                          }}
                          placeholder="Section heading..."
                          style={{ fontFamily: 'inherit' }}
                          className={`writer-toggle-heading flex-1 text-[16px] font-semibold bg-transparent outline-none placeholder:font-[inherit] text-[var(--sc-accent)] ${
                            isWriterAny ? 'placeholder:text-[#8C7862]' : 'placeholder:text-[var(--sc-muted-soft)]'
                          }`}
                        />
                      </div>
                      {!block.collapsed && (
                        <div className="writer-toggle-body pl-7">
                          <RichInlineField
                            ref={registerRichField(block.id)}
                            blockId={block.id}
                            content={block.content}
                            htmlContent={block.htmlContent}
                            textAlign={block.textAlign}
                            onChangeRich={(val, html, imm) =>
                              handleBlockTextChange(block.id, val, html, imm)
                            }
                            onDetectPasteAlign={(align) => updateBlockAlign(block.id, align)}
                            onKeyDown={(e) => handleBlockKeyDown(e, block, index)}
                            onSelectionActive={setSelectionInfo}
                            badgeLookup={badgeById}
                      isDarkPaper={isPaperDark}
                      onClickInlineBadge={handleClickInlineBadge}
                      onRequestLink={() => setBubbleLinkTrigger((n) => n + 1)}
                            onUndo={handleUndo}
                            onRedo={handleRedo}
                            placeholder="Write inside this collapsible scene or section..."
                            placeholderClassName={
                              isWriterAny ? 'text-[#8C7862]' : 'text-[#9E968C]'
                            }
                            style={{
                              color: resolveBlockTextColor(block.textColor, block.highlightColor),
                              fontSize: '16px',
                              lineHeight: '1.65',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {block.type === 'callout' && (
                    <div
                      data-scoped-rail-box="true"
                      className={`rounded-[14px] border px-5 py-3.5 flex items-start gap-3 ${
                        isWriterAny ? 'border-[#800020]/[0.15]' : 'border-[var(--sc-border-strong)]'
                      } ${
                        block.highlightColor
                          ? ''
                          : isWriterAny
                            ? 'bg-[#EDE4CC]/75'
                            : 'bg-[var(--sc-inset)]/70'
                      }`}
                    >
                      <Tooltip content="Customize callout icon / cue" side="top">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setCalloutIconMenu((cur) =>
                              cur?.blockId === block.id
                                ? null
                                : {
                                    blockId: block.id,
                                    anchor: {
                                      top: rect.top,
                                      left: rect.left,
                                      bottom: rect.bottom,
                                      right: rect.right,
                                    },
                                  }
                            );
                          }}
                          aria-label="Customize callout icon or cue"
                          className={`shrink-0 min-w-[32px] h-8 px-1.5 sq-xs border text-[var(--sc-accent)] flex items-center justify-center font-semibold transition-colors ${
                            isWriterAny
                              ? 'bg-[#F7EFE2] border-[#B8A182]/55 hover:border-[#800020]/45'
                              : 'bg-[var(--sc-surface)]/90 border-[var(--sc-border-neutral)] hover:border-[var(--sc-accent-soft)]/50'
                          }`}
                        >
                          {renderCalloutCueIcon(block.calloutIcon, 'w-4 h-4')}
                        </button>
                      </Tooltip>
                      <div className="flex-1 min-w-0">
                        <RichInlineField
                          ref={registerRichField(block.id)}
                          blockId={block.id}
                          autoFocus={pendingAutoFocusKey === block.id}
                          onAutoFocusHandled={() => {
                            setPendingAutoFocusKey((cur) => (cur === block.id ? null : cur));
                          }}
                          content={block.content}
                          htmlContent={block.htmlContent}
                          textAlign={block.textAlign}
                          onChangeRich={(val, html, imm) =>
                            handleBlockTextChange(block.id, val, html, imm)
                          }
                          onDetectPasteAlign={(align) => updateBlockAlign(block.id, align)}
                          onKeyDown={(e) => handleBlockKeyDown(e, block, index)}
                          onSelectionActive={setSelectionInfo}
                          badgeLookup={badgeById}
                      isDarkPaper={isPaperDark}
                      onClickInlineBadge={handleClickInlineBadge}
                      onRequestLink={() => setBubbleLinkTrigger((n) => n + 1)}
                          onUndo={handleUndo}
                          onRedo={handleRedo}
                          placeholder="Director cue, [SFX], [B-Roll], or voiceover note..."
                          placeholderClassName={
                            isWriterAny ? 'text-[#7A6855]' : 'text-[var(--sc-muted-soft)]'
                          }
                          style={{
                            color: resolveBlockTextColor(block.textColor, block.highlightColor),
                            fontSize: 'var(--script-body-font-size, 17px)',
                            lineHeight: 'var(--script-body-line-height, 1.65)',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {block.type === 'code' && (
                    <div
                      data-editor-code="true"
                      data-scoped-rail-box="true"
                      className={`rounded-[14px] border px-5 py-3.5 space-y-2 ${
                        isWriterAny
                          ? 'border-[#8C7853]/25 bg-[#EAE0C5]/75'
                          : 'border-[var(--sc-border-neutral)] bg-[var(--sc-inset)]/65'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          value={block.codeLanguage || ''}
                          onChange={(e) =>
                            updateDoc(
                              doc.blocks.map((b) =>
                                b.id === block.id ? { ...b, codeLanguage: e.target.value } : b
                              )
                            )
                          }
                          placeholder="Code / Prompt"
                          className={`bg-transparent text-[14px] font-semibold outline-none w-36 text-[var(--sc-accent)] ${
                            isWriterAny ? 'placeholder:text-[#8C7862]' : 'placeholder:text-[var(--sc-muted-soft)]'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(block.content || '');
                            setCopiedCodeBlockId(block.id);
                            setTimeout(() => setCopiedCodeBlockId(null), 1600);
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs border text-[14px] font-medium transition-colors ${
                            isWriterAny
                              ? 'bg-[#F7EFE2] border-[#B8A182]/55 hover:border-[#800020]/45 text-[#241B16]'
                              : 'bg-[var(--sc-surface)] border-[var(--sc-border-neutral)] hover:border-[var(--sc-accent-soft)]/50 text-[var(--sc-text)]'
                          }`}
                        >
                          {copiedCodeBlockId === block.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[var(--sc-success-text)]" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-[var(--sc-accent)]" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      <AutoResizeTextarea
                        textareaRef={registerBlockInput(block.id)}
                        autoFocus={pendingAutoFocusKey === block.id}
                        value={block.content}
                        onChangeValue={(val) => handleBlockTextChange(block.id, val)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, index)}
                        resizeKey={`${effectiveDisplayMode}:${doc.metadata.id}:code`}
                        placeholder="Write or paste monospace text / prompt..."
                        style={{
                          color: resolveBlockTextColor(block.textColor, block.highlightColor),
                          fontFamily:
                            '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                        }}
                        className={`text-[14px] leading-relaxed ${
                          isWriterAny ? 'placeholder:text-[#8C7862]' : ''
                        }`}
                      />
                    </div>
                  )}

                  {block.type === 'quote' && (
                    <div className="border-l-4 border-[var(--sc-accent)] pl-4 py-1.5 flex items-start gap-2.5">
                      <span
                        className="inline-flex items-center shrink-0"
                        style={{
                          height:
                            'calc(var(--script-body-font-size, 17px) * var(--script-body-line-height, 1.65))',
                        }}
                        aria-hidden="true"
                      >
                        <Quote className="w-5 h-5 text-[var(--sc-accent)] opacity-75" />
                      </span>
                      <RichInlineField
                        ref={registerRichField(block.id)}
                        blockId={block.id}
                        autoFocus={pendingAutoFocusKey === block.id}
                        onAutoFocusHandled={() => {
                          setPendingAutoFocusKey((cur) => (cur === block.id ? null : cur));
                        }}
                        content={block.content}
                        htmlContent={block.htmlContent}
                        textAlign={block.textAlign}
                        onChangeRich={(val, html, imm) => handleBlockTextChange(block.id, val, html, imm)}
                        onDetectPasteAlign={(align) => updateBlockAlign(block.id, align)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, index)}
                        onSelectionActive={setSelectionInfo}
                        badgeLookup={badgeById}
                      isDarkPaper={isPaperDark}
                      onClickInlineBadge={handleClickInlineBadge}
                      onRequestLink={() => setBubbleLinkTrigger((n) => n + 1)}
                        onUndo={handleUndo}
                        onRedo={handleRedo}
                        placeholder="Quotation or memorable line..."
                        placeholderClassName={isWriterAny ? 'text-[#8C7862]' : 'text-[var(--sc-muted-soft)]'}
                        style={{
                          color: resolveBlockTextColor(
                            block.textColor,
                            block.highlightColor,
                            true
                          ),
                          fontSize: 'var(--script-body-font-size, 17px)',
                          lineHeight: 'var(--script-body-line-height, 1.65)',
                        }}
                        className="italic"
                      />
                    </div>
                  )}

                  {block.type === 'table' && block.tableData && (
                    <div
                      data-scoped-rail-box="true"
                      className={`sq-md border overflow-hidden ${
                        isWriterAny
                          ? 'border-[#8C7853]/30 bg-[#FAF5E8]/90'
                          : 'border-[var(--sc-border-neutral)] bg-[var(--sc-surface)]'
                      }`}
                    >
                      <div
                        className={`px-4 py-2.5 border-b flex items-center justify-between ${
                          isWriterAny
                            ? 'bg-[#EDE4CC]/85 border-[#8C7853]/25'
                            : 'bg-[var(--sc-inset)]/75 border-[var(--sc-border-neutral)]'
                        }`}
                      >
                        <div
                          className={`flex items-center gap-2 text-[14px] font-semibold ${
                            isWriterAny ? 'text-[#241B16]' : 'text-[var(--sc-text-secondary)]'
                          }`}
                        >
                          <TableIcon className="w-4 h-4 text-[var(--sc-accent)]" />
                          <input
                            value={block.label || 'Table'}
                            onChange={(e) =>
                              updateDoc(
                                doc.blocks.map((b) =>
                                  b.id === block.id ? { ...b, label: e.target.value } : b
                                )
                              )
                            }
                            className="bg-transparent outline-none"
                          />
                        </div>
                        <div className="flex items-center gap-2 text-[14px]">
                          <button
                            type="button"
                            onClick={() => {
                              const cols = block.tableData![0]?.length || 3;
                              const nextData = [...block.tableData!, Array(cols).fill('')];
                              updateDoc(
                                doc.blocks.map((b) =>
                                  b.id === block.id ? { ...b, tableData: nextData } : b
                                )
                              );
                            }}
                            className={`px-2.5 py-1 sq-xs border ${
                              isWriterAny
                                ? 'bg-[#FFF9F2] border-[#B8A182]/55 text-[#241B16] hover:border-[#800020]/45'
                                : 'bg-[var(--sc-surface)] border-[var(--sc-border-neutral)] text-[var(--sc-text)] hover:border-[var(--sc-accent-soft)]/50'
                            }`}
                          >
                            + Row
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const nextData = block.tableData!.map((row, rIdx) => [
                                ...row,
                                rIdx === 0 ? 'Column' : '',
                              ]);
                              updateDoc(
                                doc.blocks.map((b) =>
                                  b.id === block.id ? { ...b, tableData: nextData } : b
                                )
                              );
                            }}
                            className={`px-2.5 py-1 sq-xs border ${
                              isWriterAny
                                ? 'bg-[#FFF9F2] border-[#B8A182]/55 text-[#241B16] hover:border-[#800020]/45'
                                : 'bg-[var(--sc-surface)] border-[var(--sc-border-neutral)] text-[var(--sc-text)] hover:border-[var(--sc-accent-soft)]/50'
                            }`}
                          >
                            + Col
                          </button>
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-[14px]">
                          <tbody>
                            {block.tableData.map((row, rIdx) => (
                              <tr
                                key={rIdx}
                                className={
                                  rIdx === 0
                                    ? isWriterAny
                                      ? 'bg-[#EFE4D2]/75 font-semibold'
                                      : 'bg-[var(--sc-bg)] font-semibold'
                                    : ''
                                }
                              >
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className={`border-t border-r last:border-r-0 p-2.5 align-top ${
                                      isWriterAny
                                        ? 'border-[#B8A182]/40'
                                        : 'border-[var(--sc-border-neutral)]'
                                    }`}
                                  >
                                    <AutoResizeTextarea
                                      value={cell}
                                      onChangeValue={(nextVal) => {
                                        const nextData = block.tableData!.map((r, ri) =>
                                          ri === rIdx
                                            ? r.map((c, ci) =>
                                                ci === cIdx ? nextVal : c
                                              )
                                            : r
                                        );
                                        updateDoc(
                                          doc.blocks.map((b) =>
                                            b.id === block.id
                                              ? { ...b, tableData: nextData }
                                              : b
                                          )
                                        );
                                      }}
                                      resizeKey={`${effectiveDisplayMode}:${doc.metadata.id}:tbl:${block.id}:${block.tableData?.length}`}
                                      className={`text-[14px] leading-normal ${
                                        isWriterAny ? 'text-[#241B16]' : 'text-[var(--sc-text)]'
                                      }`}
                                    />
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {block.type === 'image' && (
                    <div
                      className={`sq-md border p-3.5 ${
                        isWriterAny
                          ? 'border-[#B8A182]/50 bg-[#EFE4D2]/60'
                          : 'border-[var(--sc-border-neutral)] bg-[var(--sc-inset)]/45'
                      }`}
                    >
                      <div className="w-full sq-sm overflow-hidden flex items-center justify-center">
                        <MediaImage
                          mediaId={block.imageId}
                          alt={block.imageCaption || 'Script image'}
                          variant="inline"
                          fit="contain"
                          className="w-full h-auto block"
                        />
                      </div>
                      <input
                        value={block.imageCaption || ''}
                        onChange={(e) =>
                          updateDoc(
                            doc.blocks.map((b) =>
                              b.id === block.id ? { ...b, imageCaption: e.target.value } : b
                            )
                          )
                        }
                        placeholder="Image caption..."
                        className={`mt-2.5 w-full text-center text-[14px] bg-transparent outline-none ${
                          isWriterAny
                            ? 'text-[#5D4C3E] placeholder:text-[#8C7862]'
                            : 'text-[var(--sc-muted)]'
                        }`}
                      />
                    </div>
                  )}

                  {block.type === 'audio' && (
                    <AudioBlockView
                      audioId={block.audioId}
                      audioTitle={block.audioTitle}
                      onSelectFile={(file) => void handleUploadMedia(file, 'audio', block.id)}
                      onChangeTitle={(title) =>
                        updateDoc(
                          doc.blocks.map((b) =>
                            b.id === block.id ? { ...b, audioTitle: title } : b
                          )
                        )
                      }
                    />
                  )}

                  {block.type === 'video' && (
                    <VideoBlockView
                      videoUrl={block.videoUrl}
                      videoCaption={block.videoCaption}
                      onChangeUrl={(url) =>
                        updateDoc(
                          doc.blocks.map((b) =>
                            b.id === block.id ? { ...b, videoUrl: url } : b
                          ),
                          undefined,
                          { immediateHistory: true }
                        )
                      }
                      onChangeCaption={(caption) =>
                        updateDoc(
                          doc.blocks.map((b) =>
                            b.id === block.id ? { ...b, videoCaption: caption } : b
                          )
                        )
                      }
                    />
                  )}

                  {block.type === 'paragraph' && (
                    <RichInlineField
                      ref={registerRichField(block.id)}
                      blockId={block.id}
                      autoFocus={pendingAutoFocusKey === block.id}
                      onAutoFocusHandled={() => {
                        setPendingAutoFocusKey((cur) => (cur === block.id ? null : cur));
                      }}
                      content={block.content}
                      htmlContent={block.htmlContent}
                      textAlign={block.textAlign}
                      onChangeRich={(val, html, imm) => handleBlockTextChange(block.id, val, html, imm)}
                      onDetectPasteAlign={(align) => updateBlockAlign(block.id, align)}
                      onKeyDown={(e) => handleBlockKeyDown(e, block, index)}
                      onSelectionActive={setSelectionInfo}
                      badgeLookup={badgeById}
                      isDarkPaper={isPaperDark}
                      onClickInlineBadge={handleClickInlineBadge}
                      onRequestLink={() => setBubbleLinkTrigger((n) => n + 1)}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      placeholder={
                        block.content === '' &&
                        !block.htmlContent?.includes('data-scripty-badge') &&
                        (index === doc.blocks.length - 1 || isFocused || isBodyCompletelyBlank)
                          ? 'Type / to add a block  ·  Press Alt + Enter to insert a new section below'
                          : ''
                      }
                      placeholderClassName={
                        isWriterAny
                          ? 'italic text-[#7A6855] opacity-65 tracking-[0.015em] [word-spacing:0.06em]'
                          : 'italic text-[var(--sc-muted-soft)] opacity-60 tracking-[0.015em] [word-spacing:0.06em]'
                      }
                      style={{
                        color: resolveBlockTextColor(block.textColor, block.highlightColor),
                        fontSize: 'var(--script-body-font-size, 17px)',
                        lineHeight: 'var(--script-body-line-height, 1.65)',
                      }}
                    />
                  )}

                  {/* Hash (#) Quick-Template Autocomplete */}
                  {hashState && hashState.blockId === block.id && (
                    <div className="mt-2 w-80 max-h-64 overflow-y-auto apple-popover border-[var(--sc-border-strong)] p-2 z-40 animate-apple-popover">
                      <div className="px-2.5 py-1 flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-wider text-[var(--sc-accent)]">
                        <Hash className="w-3.5 h-3.5" />
                        <span>Templates</span>
                      </div>
                      {filteredHashTemplates.length === 0 ? (
                        <div className="px-3 py-3 text-[14px] text-[var(--sc-muted-soft)] text-center">
                          No matching template
                        </div>
                      ) : (
                        filteredHashTemplates.map((tpl, idx) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              triggerHashTemplate(tpl, block.id);
                            }}
                            className={`w-full text-left px-3 py-2 sq-sm transition-colors flex items-center justify-between ${
                              idx === hashState.selectedIndex
                                ? 'bg-[var(--sc-accent-cta)] text-white'
                                : 'hover:bg-[var(--sc-inset)]/60 text-[var(--sc-text)]'
                            }`}
                          >
                            <span className="text-[15px] font-medium truncate">{tpl.name}</span>
                            <span
                              className={`text-[13px] font-mono ${
                                idx === hashState.selectedIndex
                                  ? 'text-white/85'
                                  : 'text-[var(--sc-muted-soft)]'
                              }`}
                            >
                              #{tpl.keyword}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                  </div>
                </div>
                  );
                };

                const visibleNodes: React.ReactNode[] = [];
                for (let idx = vStart; idx <= vEnd; idx++) {
                  visibleNodes.push(renderBlockRow(doc.blocks[idx], idx));
                }

                return (
                  <>
                    {topSpacerHeight > 0 && (
                      <div
                        className="relative"
                        style={{ height: `${topSpacerHeight}px` }}
                      >
                        {pinnedAbove.map((idx) =>
                          renderBlockRow(doc.blocks[idx], idx, {
                            position: 'absolute',
                            top: `${slots[idx].top}px`,
                            left: 0,
                            right: 0,
                          })
                        )}
                      </div>
                    )}
                    {visibleNodes}
                    {bottomSpacerHeight > 0 && (
                      <div
                        className="relative"
                        style={{ height: `${bottomSpacerHeight}px` }}
                      >
                        {pinnedBelow.map((idx) =>
                          renderBlockRow(doc.blocks[idx], idx, {
                            position: 'absolute',
                            top: `${slots[idx].top - bottomStartOffset}px`,
                            left: 0,
                            right: 0,
                          })
                        )}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
            </div>
          </div>
        </div>
        </div>
      </div>

      {/* Make it a Template Modal */}
      {tplModalOpen && (
        <div className="fixed inset-0 bg-black/35 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-md sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-fade-up">
            <h3 className="text-[20px] font-bold text-[var(--sc-text)]">Make it a Template</h3>
            <p className="text-[14px] text-[var(--sc-muted)] mt-1">
              Set a quick keyword to trigger this script layout via{' '}
              <code className="px-1.5 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-accent)]">#keyword</code>.
            </p>
            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-[13px] font-semibold uppercase text-[var(--sc-muted-soft)] mb-1">
                  Template Title
                </label>
                <input
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="w-full px-3.5 py-2.5 sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] text-[14px] text-[var(--sc-text)] outline-none focus:bg-[var(--sc-surface)] focus:ring-2 focus:ring-[var(--sc-accent-soft)]/30"
                />
              </div>
              <div>
                <label className="block text-[13px] font-semibold uppercase text-[var(--sc-muted-soft)] mb-1">
                  Shortcut Keyword
                </label>
                <div className="flex items-center sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] px-3.5 py-2.5 focus-within:bg-[var(--sc-surface)] focus-within:ring-2 focus-within:ring-[var(--sc-accent-soft)]/30">
                  <span className="text-[16px] font-bold text-[var(--sc-accent)] mr-1">#</span>
                  <input
                    autoFocus
                    value={tplKeyword}
                    onChange={(e) => setTplKeyword(normalizeTemplateKeyword(e.target.value))}
                    placeholder="movie-recap"
                    className="flex-1 bg-transparent font-mono text-[14.5px] text-[var(--sc-text)] outline-none"
                  />
                </div>
              </div>
              <div className="px-3.5 py-2.5 sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border)] text-[14px] text-[var(--sc-text-secondary)] space-y-1">
                <div>
                  Saves active Paragraph Font Size:{' '}
                  <strong className="text-[var(--sc-accent)]">
                    {activeBodyPresetCfg.label} ({activeBodyPresetCfg.sizeLabel})
                  </strong>
                </div>
                {(doc.metadata.typography?.primaryFont ||
                  doc.metadata.typography?.secondaryFont) && (
                  <div>
                    Saves Script Fonts:{' '}
                    <strong className="text-[var(--sc-accent)]">
                      {effectiveFonts.primaryFont} / {effectiveFonts.secondaryFont}
                    </strong>
                  </div>
                )}
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setTplModalOpen(false)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)]/70"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const kw = normalizeTemplateKeyword(tplKeyword || tplName);
                  if (!kw) return;
                  const latestDoc = docRef.current;
                  onSaveTemplate(
                    tplName.trim() || kw,
                    kw,
                    latestDoc.blocks,
                    activeBodyPreset,
                    {
                      previewMediaId:
                        latestDoc.metadata.thumbnailMediaId ||
                        latestDoc.metadata.posterMediaId ||
                        latestDoc.metadata.firstInlineImageId,
                      thumbnailMediaId: latestDoc.metadata.thumbnailMediaId,
                      posterMediaId: latestDoc.metadata.posterMediaId,
                    },
                    undefined,
                    latestDoc.metadata.typography,
                    latestDoc.metadata.infoTable
                  );
                  setTplModalOpen(false);
                  showToast(`Saved template #${kw}`);
                }}
                className="px-5 py-2 sq-sm bg-[var(--sc-accent-cta)] text-white text-[14px] font-semibold hover:bg-[var(--sc-accent-cta-hover)] transition-colors"
              >
                Save Template
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Overwrite Template Confirmation Modal */}
      {templateEditMode && overwriteConfirmOpen && (
        <div
          className="fixed inset-0 bg-black/35 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOverwriteConfirmOpen(false);
          }}
        >
          <div className="w-full max-w-[480px] sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover space-y-4">
            <h3 className="text-[19px] font-bold text-[var(--sc-text)]">Overwrite Saved Template?</h3>
            <p className="text-[14px] text-[var(--sc-muted)]">
              Update <strong className="text-[var(--sc-text)]">{templateEditMode.template.name}</strong>{' '}
              (#{templateEditMode.template.keyword}) with your current edits. Future scripts using
              this template will use the updated structure.
            </p>
            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setOverwriteConfirmOpen(false)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)]/70"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setOverwriteConfirmOpen(false);
                  setSaveCopyModal({
                    name: `${doc.metadata.title || templateEditMode.template.name} Copy`,
                    keyword: normalizeTemplateKeyword(
                      `${templateEditMode.template.keyword}-copy`
                    ),
                  });
                }}
                className="px-4 py-2 sq-sm bg-[var(--sc-inset)] text-[var(--sc-accent)] text-[14px] font-semibold hover:bg-[var(--sc-inset-deep)] transition-colors"
              >
                Save as New Copy
              </button>
              <button
                type="button"
                onClick={() => {
                  templateEditMode.onOverwriteTemplate(doc);
                  setOverwriteConfirmOpen(false);
                  showToast('Saved changes to template');
                }}
                className="px-5 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors"
              >
                Overwrite Template
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save Template as New Copy Modal */}
      {templateEditMode && saveCopyModal && (
        <div
          className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSaveCopyModal(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanName = saveCopyModal.name.trim();
              if (!cleanName) return;
              const cleanKw =
                normalizeTemplateKeyword(saveCopyModal.keyword || cleanName) ||
                `tpl-${Date.now().toString().slice(-4)}`;
              templateEditMode.onSaveAsNewTemplate(cleanName, cleanKw, doc);
              setSaveCopyModal(null);
              showToast(`Saved copy #${cleanKw}`);
            }}
            className="w-full max-w-md sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover space-y-4"
          >
            <h3 className="text-[19px] font-bold text-[var(--sc-text)]">Save as New Template Copy</h3>
            <div>
              <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
                Template Name
              </label>
              <input
                autoFocus
                value={saveCopyModal.name}
                onChange={(e) => setSaveCopyModal({ ...saveCopyModal, name: e.target.value })}
                className="w-full px-3.5 py-2.5 sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] text-[14px] text-[var(--sc-text)] outline-none focus:bg-[var(--sc-surface)] focus:ring-2 focus:ring-[var(--sc-accent-soft)]/30"
              />
            </div>
            <div>
              <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
                Shortcut Keyword
              </label>
              <div className="flex items-center sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] px-3.5 py-2.5 focus-within:bg-[var(--sc-surface)] focus-within:ring-2 focus-within:ring-[var(--sc-accent-soft)]/30">
                <span className="text-[15px] font-bold text-[var(--sc-accent)] mr-1">#</span>
                <input
                  value={saveCopyModal.keyword}
                  onChange={(e) =>
                    setSaveCopyModal({
                      ...saveCopyModal,
                      keyword: normalizeTemplateKeyword(e.target.value),
                    })
                  }
                  className="flex-1 bg-transparent text-[14px] text-[var(--sc-text)] outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setSaveCopyModal(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)]/70"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors"
              >
                Save Copy
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Template Modal (Template Edit Mode) */}
      {templateEditMode && renameTplModal && (
        <div
          className="fixed inset-0 bg-black/35 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setRenameTplModal(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanName = renameTplModal.name.trim();
              if (!cleanName) return;
              const cleanKw =
                normalizeTemplateKeyword(renameTplModal.keyword || cleanName) ||
                templateEditMode.template.keyword;
              templateEditMode.onRenameTemplate(cleanName, cleanKw);
              setRenameTplModal(null);
              showToast(`Renamed template to ${cleanName}`);
            }}
            className="w-full max-w-md sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover space-y-4"
          >
            <h3 className="text-[19px] font-bold text-[var(--sc-text)]">Rename Template</h3>
            <div>
              <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
                Template Name
              </label>
              <input
                autoFocus
                value={renameTplModal.name}
                onChange={(e) => setRenameTplModal({ ...renameTplModal, name: e.target.value })}
                className="w-full px-3.5 py-2.5 sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] text-[14px] text-[var(--sc-text)] outline-none focus:bg-[var(--sc-surface)] focus:ring-2 focus:ring-[var(--sc-accent-soft)]/30"
              />
            </div>
            <div>
              <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
                Shortcut Keyword
              </label>
              <div className="flex items-center sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] px-3.5 py-2.5 focus-within:bg-[var(--sc-surface)] focus-within:ring-2 focus-within:ring-[var(--sc-accent-soft)]/30">
                <span className="text-[15px] font-bold text-[var(--sc-accent)] mr-1">#</span>
                <input
                  value={renameTplModal.keyword}
                  onChange={(e) =>
                    setRenameTplModal({
                      ...renameTplModal,
                      keyword: normalizeTemplateKeyword(e.target.value),
                    })
                  }
                  className="flex-1 bg-transparent text-[14px] text-[var(--sc-text)] outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRenameTplModal(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)]/70"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors"
              >
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Template Confirmation Modal (Template Edit Mode) */}
      {templateEditMode && deleteTplConfirmOpen && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDeleteTplConfirmOpen(false);
          }}
        >
          <div className="w-full max-w-[460px] sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover space-y-4">
            <h3 className="text-[19px] font-bold text-[var(--sc-text)]">Delete Saved Template?</h3>
            <p className="text-[14px] text-[var(--sc-muted)]">
              Delete <strong className="text-[var(--sc-text)]">{templateEditMode.template.name}</strong>?
              Existing scripts remain safe.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTplConfirmOpen(false)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)]/70"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeleteTplConfirmOpen(false);
                  templateEditMode.onDeleteTemplate();
                }}
                className="px-5 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors"
              >
                Delete Template
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Template Edits Prompt on Back */}
      {templateEditMode && discardLeaveConfirmOpen && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDiscardLeaveConfirmOpen(false);
          }}
        >
          <div className="w-full max-w-[480px] sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover space-y-4">
            <h3 className="text-[19px] font-bold text-[var(--sc-text)]">Unsaved Template Changes</h3>
            <p className="text-[14px] text-[var(--sc-muted)]">
              Save your changes to{' '}
              <strong className="text-[var(--sc-text)]">{templateEditMode.template.name}</strong> before
              leaving, or discard them?
            </p>
            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDiscardLeaveConfirmOpen(false)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)]/70"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setDiscardLeaveConfirmOpen(false);
                  onBack();
                }}
                className="px-4 py-2 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-accent-soft)]/35 text-[var(--sc-accent)] text-[14px] font-semibold hover:bg-[var(--sc-accent-tint)] transition-colors"
              >
                Discard & Leave
              </button>
              <button
                type="button"
                onClick={() => {
                  templateEditMode.onOverwriteTemplate(doc);
                  setDiscardLeaveConfirmOpen(false);
                  onBack();
                }}
                className="px-5 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors"
              >
                Save & Leave
              </button>
            </div>
          </div>
        </div>
      )}

      {toastMsg && (
        <div className="fixed bottom-6 right-6 px-4 py-3 sq-sm bg-[var(--sc-tooltip-bg)] text-[var(--sc-tooltip-text)] text-[14px] font-medium shadow-xl border border-[var(--sc-border-neutral)] flex items-center gap-2 z-50 animate-fade-up">
          <Check className="w-4 h-4 text-[var(--sc-accent-soft)]" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* PORTAL: Caret-Anchored Compact Slash (/) Command Palette */}
      {slashState &&
        (() => {
          const pos = computeApplePopoverPosition(slashState.anchor, 260, 276);
          const isUnfiltered = slashState.query.trim() === '';
          return createPortal(
            <div
              ref={slashMenuRef}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                maxHeight: Math.min(284, pos.maxHeight),
                zIndex: 9999,
              }}
              className="w-[260px] overflow-y-auto apple-popover p-2 animate-apple-popover"
            >
              {groupedSlashItems.length === 0 ? (
                <div className="px-3 py-3 text-[14px] text-[var(--sc-muted-soft)] text-center">
                  No matching blocks
                </div>
              ) : (
                groupedSlashItems.map((group) => (
                  <div key={group.category} className="mb-1.5 last:mb-0">
                    <div className="px-2 py-0.5 text-[13px] font-semibold uppercase tracking-wider text-[var(--sc-muted-soft)]">
                      {group.category}
                    </div>
                    {group.category === 'Headings' && isUnfiltered ? (
                      <div className="grid grid-cols-6 gap-1 px-1 py-0.5">
                        {group.items.map(({ item, flatIndex }, i) => {
                          const active = flatIndex === slashState.selectedIndex;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                item.action(slashState.blockId);
                              }}
                              className={`h-8 sq-xs flex items-center justify-center text-[14px] font-semibold transition-colors ${
                                active
                                  ? 'bg-[var(--sc-accent-cta)] text-white'
                                  : 'bg-[var(--sc-inset)]/45 hover:bg-[var(--sc-inset)] text-[var(--sc-text)]'
                              }`}
                            >
                              H{i + 1}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        {group.items.map(({ item, flatIndex }) => {
                          const active = flatIndex === slashState.selectedIndex;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                item.action(slashState.blockId);
                              }}
                              className={`w-full text-left px-2.5 py-1.5 sq-xs flex items-center gap-2.5 transition-colors ${
                                active
                                  ? 'bg-[var(--sc-accent-cta)] text-white'
                                  : 'hover:bg-[var(--sc-inset)]/60 text-[var(--sc-text)]'
                              }`}
                            >
                              <span
                                className={`shrink-0 ${
                                  active ? 'text-white' : 'text-[var(--sc-muted)]'
                                }`}
                              >
                                {item.icon}
                              </span>
                              <span className="text-[14px] font-medium truncate">
                                {item.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>,
            document.body
          );
        })()}

      {/* PORTAL: Notion-Style Grip "Turn Into" & Block Actions Menu */}
      {turnIntoMenu &&
        (() => {
          const targetBlock = doc.blocks.find((b) => b.id === turnIntoMenu.blockId);
          if (!targetBlock) return null;
          const targetIndex = doc.blocks.findIndex((b) => b.id === targetBlock.id);
          const pos = computeApplePopoverPosition(turnIntoMenu.anchor, 240, 410);
          const turnIntoOptions: Array<{
            type: BlockType;
            label: string;
            Icon: React.ComponentType<{ className?: string }>;
          }> = [
            { type: 'paragraph', label: 'Paragraph', Icon: Pilcrow },
            { type: 'heading1', label: 'Heading 1', Icon: Heading1 },
            { type: 'heading2', label: 'Heading 2', Icon: Heading2 },
            { type: 'heading3', label: 'Heading 3', Icon: Heading3 },
            { type: 'bullet-list', label: 'Bullet List', Icon: List },
            { type: 'numbered-list', label: 'Numbered List', Icon: ListOrdered },
            { type: 'todo', label: 'Checklist / Todo', Icon: CheckSquare },
            { type: 'toggle', label: 'Toggle Section', Icon: ListCollapse },
            { type: 'callout', label: 'Callout Box', Icon: MessageSquareQuote },
            { type: 'quote', label: 'Quote', Icon: Quote },
            { type: 'code', label: 'Code Block', Icon: Code2 },
          ];
          const convertibleTypes = new Set<BlockType>([
            'paragraph',
            'heading1',
            'heading2',
            'heading3',
            'heading4',
            'heading5',
            'heading6',
            'bullet-list',
            'numbered-list',
            'todo',
            'toggle',
            'callout',
            'quote',
            'code',
          ]);

          return createPortal(
            <div
              ref={floatingPortalRef}
              data-panel-dark={isPanelDark ? 'true' : undefined}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
                zIndex: 9999,
              }}
              className="w-[240px] apple-popover p-2 overflow-y-auto animate-apple-popover"
            >
              {convertibleTypes.has(targetBlock.type) && (
                <div className="mb-2">
                  <div className="px-2.5 py-1 text-[13px] font-semibold uppercase tracking-wider text-[var(--sc-muted-soft)]">
                    Turn Into
                  </div>
                  <div className="space-y-0.5">
                    {turnIntoOptions.map(({ type, label, Icon }) => {
                      const active = targetBlock.type === type;
                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={() => {
                            turnBlockIntoType(targetBlock.id, type);
                            setTurnIntoMenu(null);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 sq-xs flex items-center justify-between gap-2 text-[14px] transition-colors ${
                            active
                              ? 'bg-[var(--sc-accent-cta)] text-white font-medium'
                              : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/65'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon className="w-4 h-4 shrink-0" />
                            <span>{label}</span>
                          </span>
                          {active && <Check className="w-4 h-4 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  <hr className="my-2 border-[var(--sc-border-neutral)]" />
                </div>
              )}

              <div className="mb-2">
                <div className="px-2.5 py-1 text-[12.5px] font-semibold uppercase tracking-wider text-[var(--sc-muted-soft)]">
                  Insert Segment
                </div>
                <div className="space-y-0.5">
                  {SCENE_SNIPPET_TEMPLATES.map((snippet) => (
                    <button
                      key={snippet.id}
                      type="button"
                      onClick={() => {
                        insertSceneSnippet(snippet, targetBlock.id, false);
                        setTurnIntoMenu(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 sq-xs flex items-center gap-2.5 text-[14px] text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/65 transition-colors"
                    >
                      <span className="text-[var(--sc-accent)] shrink-0">
                        {renderSegmentIcon(snippet.id, 'w-4 h-4')}
                      </span>
                      <span className="truncate">{snippet.label}</span>
                    </button>
                  ))}
                </div>
                <hr className="my-2 border-[var(--sc-border-neutral)]" />
              </div>

              <div className="mb-2">
                <div className="px-2.5 py-1 flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold uppercase tracking-wider text-[var(--sc-muted-soft)]">
                    Cue Badges
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTurnIntoMenu(null);
                      setBadgesModalOpen(true);
                    }}
                    className="text-[12px] font-medium text-[var(--sc-accent)] hover:underline"
                  >
                    Manage
                  </button>
                </div>
                <div className="px-2 py-1 flex flex-wrap gap-1.5">
                  {allBadges.map((badge) => {
                    const attached = Boolean(targetBlock.badges?.includes(badge.id));
                    const style = getBadgeVisualStyle(badge.color, isPanelDark);
                    return (
                      <button
                        key={badge.id}
                        type="button"
                        onClick={() => {
                          insertOrAttachBadge(targetBlock.id, badge, false);
                          setTurnIntoMenu(null);
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 sq-xs text-[12px] font-medium border transition-all ${
                          attached
                            ? 'ring-1 ring-[var(--sc-accent)]'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{
                          backgroundColor: style.bg,
                          borderColor: style.border,
                          color: style.text,
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: style.dot }}
                        />
                        <span>{badge.label}</span>
                      </button>
                    );
                  })}
                </div>
                <hr className="my-2 border-[var(--sc-border-neutral)]" />
              </div>

              <div className="space-y-0.5">
                {targetBlock.type !== 'toggle' &&
                  convertibleTypes.has(targetBlock.type) && (
                    <button
                      type="button"
                      onClick={() => {
                        wrapBlockIntoToggleSection(targetBlock.id);
                        setTurnIntoMenu(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 sq-xs flex items-center gap-2.5 text-[14px] font-medium text-[var(--sc-accent)] hover:bg-[var(--sc-inset)]/70"
                    >
                      <ListCollapse className="w-4 h-4 shrink-0" />
                      <span>Wrap into Section (Toggle)</span>
                    </button>
                  )}
                <button
                  type="button"
                  disabled={targetIndex <= 0}
                  onClick={() => {
                    moveBlockByDelta(targetBlock.id, -1);
                    setTurnIntoMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 sq-xs flex items-center gap-2.5 text-[14px] text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/65 disabled:opacity-35"
                >
                  <ArrowUp className="w-4 h-4 text-[var(--sc-muted)]" />
                  <span>Move Up</span>
                </button>
                <button
                  type="button"
                  disabled={targetIndex >= doc.blocks.length - 1}
                  onClick={() => {
                    moveBlockByDelta(targetBlock.id, 1);
                    setTurnIntoMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 sq-xs flex items-center gap-2.5 text-[14px] text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/65 disabled:opacity-35"
                >
                  <ArrowDown className="w-4 h-4 text-[var(--sc-muted)]" />
                  <span>Move Down</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    duplicateBlock(targetBlock.id);
                    setTurnIntoMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 sq-xs flex items-center gap-2.5 text-[14px] text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/65"
                >
                  <Copy className="w-4 h-4 text-[var(--sc-muted)]" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    removeBlock(targetBlock.id);
                    setTurnIntoMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 sq-xs flex items-center gap-2.5 text-[14px] font-medium text-[var(--sc-accent-soft)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-accent-tint)]"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Block</span>
                </button>
              </div>
            </div>,
            document.body
          );
        })()}

      {/* PORTAL: Custom Apple-Squircle Color Picker Popover (Text & Highlight) */}
      {customColorPopover &&
        (() => {
          const targetBlock = doc.blocks.find((b) => b.id === customColorPopover.blockId);
          if (!targetBlock) return null;
          const isText = customColorPopover.target === 'text';
          const currentVal = isText ? targetBlock.textColor : targetBlock.highlightColor;

          return (
            <AppleColorPickerPopover
              key={`${targetBlock.id}-${customColorPopover.target}`}
              anchor={customColorPopover.anchor}
              target={customColorPopover.target}
              value={currentVal}
              portalRef={floatingPortalRef}
              onChangeColor={(hex) => {
                if (isText) {
                  updateBlockColors(targetBlock.id, { textColor: hex });
                } else {
                  updateBlockColors(targetBlock.id, { highlightColor: hex });
                }
              }}
              onClose={() => setCustomColorPopover(null)}
            />
          );
        })()}

      {/* PORTAL: Floating Selection Formatting Bubble Menu */}
      {selectionInfo && (
        <InlineBubbleMenu
          key={`${selectionInfo.blockId}:${selectionInfo.href || ''}:${bubbleLinkTrigger}`}
          selection={selectionInfo}
          blockElement={selectionInfo.blockElement}
          textAlign={
            doc.blocks.find(
              (b) => b.id === parseRichFieldKey(selectionInfo.blockId).blockId
            )?.textAlign
          }
          isDarkPaper={isPaperDark}
          initialSubPanel={bubbleLinkTrigger > 0 ? 'link' : 'none'}
          portalRef={bubblePortalRef}
          onChangeTextAlign={(align) =>
            updateBlockAlign(parseRichFieldKey(selectionInfo.blockId).blockId, align)
          }
          onCommitHtml={() => {
            richFieldRefs.current.get(selectionInfo.blockId)?.syncNow(true);
          }}
          onRefreshSelection={() => {
            const el = selectionInfo.blockElement;
            const sel = window.getSelection();
            if (!el || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
              setSelectionInfo(null);
              return;
            }
            const range = sel.getRangeAt(0);
            const text = sel.toString();
            if (!text.trim()) {
              setSelectionInfo(null);
              return;
            }
            const rect = range.getBoundingClientRect();
            const words = text.trim().split(/\s+/).filter(Boolean).length;
            setSelectionInfo((cur) =>
              cur
                ? {
                    ...cur,
                    rect,
                    text,
                    words,
                    chars: text.length,
                    range: range.cloneRange(),
                    bold: document.queryCommandState('bold'),
                    italic: document.queryCommandState('italic'),
                    underline: document.queryCommandState('underline'),
                    strike: document.queryCommandState('strikeThrough'),
                  }
                : null
            );
          }}
          onClose={() => {
            setBubbleLinkTrigger(0);
            setSelectionInfo(null);
          }}
        />
      )}

      {/* PORTAL: Callout Icon / Cue Preset Picker */}
      {calloutIconMenu &&
        (() => {
          const targetBlock = doc.blocks.find((b) => b.id === calloutIconMenu.blockId);
          if (!targetBlock) return null;
          const pos = computeApplePopoverPosition(calloutIconMenu.anchor, 250, 260);
          return createPortal(
            <div
              ref={floatingPortalRef}
              data-panel-dark={isPanelDark ? 'true' : undefined}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
                zIndex: 9999,
              }}
              className="w-[250px] apple-popover p-2.5 animate-apple-popover space-y-2"
            >
              <div className="px-2 py-0.5 text-[14px] font-semibold text-[var(--sc-accent)]">
                Director Cue / Icon
              </div>
              <div className="space-y-0.5">
                {CALLOUT_CUE_PRESETS.map(({ key, label, Icon }) => {
                  const isActive = resolveCalloutCueKey(targetBlock.calloutIcon) === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        updateDoc(
                          doc.blocks.map((b) =>
                            b.id === targetBlock.id
                              ? { ...b, calloutIcon: key }
                              : b
                          ),
                          undefined,
                          { immediateHistory: true }
                        );
                        setCalloutIconMenu(null);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 sq-xs flex items-center gap-2.5 text-[14px] transition-colors ${
                        isActive
                          ? 'bg-[var(--sc-accent-cta)] text-white font-medium'
                          : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/70'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>,
            document.body
          );
        })()}

      {/* PORTAL: Block Cue Badges Picker (Inline Insert or Remove Clicked Badge) */}
      {badgePopover &&
        (() => {
          const targetBlock = doc.blocks.find((b) => b.id === badgePopover.blockId);
          if (!targetBlock) return null;
          const pos = computeApplePopoverPosition(badgePopover.anchor, 256, 280);
          const clickedBadge = badgePopover.clickedBadgeId
            ? badgeById.get(badgePopover.clickedBadgeId)
            : undefined;
          return createPortal(
            <div
              ref={floatingPortalRef}
              data-panel-dark={isPanelDark ? 'true' : undefined}
              onMouseDown={(e) => e.preventDefault()}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
                zIndex: 9999,
              }}
              className="app-ui-font w-[256px] apple-popover p-3 animate-apple-popover space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[12px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
                  {badgePopover.clickedBadgeEl ? 'Cue Badge' : 'Insert Inline Cue'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setBadgePopover(null);
                    setBadgesModalOpen(true);
                  }}
                  className="text-[12px] font-medium text-[var(--sc-accent)] hover:underline"
                >
                  Manage Badges
                </button>
              </div>
              {badgePopover.clickedBadgeEl && (
                <button
                  type="button"
                  onClick={() => {
                    const el = badgePopover.clickedBadgeEl;
                    const key = badgePopover.fieldKey || targetBlock.id;
                    setBadgePopover(null);
                    if (el) {
                      (richFieldRefs.current.get(key) || richFieldRefs.current.get(targetBlock.id))?.removeInlineBadgeElement(el);
                    }
                  }}
                  className="w-full px-2.5 py-1.5 sq-xs bg-[var(--sc-accent-tint)] text-[var(--sc-accent)] text-[12.5px] font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    Remove {clickedBadge ? `[${clickedBadge.label}]` : 'Badge'}
                  </span>
                </button>
              )}
              <div className="flex flex-wrap gap-1.5">
                {allBadges.map((badge, badgeIdx) => {
                  const active = Boolean(targetBlock.badges?.includes(badge.id));
                  const kbSelected =
                    typeof badgePopover.selectedIndex === 'number' &&
                    badgePopover.selectedIndex === badgeIdx;
                  const style = getBadgeVisualStyle(badge.color, isPanelDark);
                  return (
                    <button
                      key={badge.id}
                      type="button"
                      onClick={() => {
                        insertOrAttachBadge(badgePopover.fieldKey || targetBlock.id, badge, false);
                        setBadgePopover(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[12.5px] font-medium border transition-all ${
                        kbSelected || active
                          ? 'ring-2 ring-[var(--sc-accent)]/75'
                          : 'opacity-85 hover:opacity-100'
                      }`}
                      style={{
                        backgroundColor: style.bg,
                        borderColor: style.border,
                        color: style.text,
                      }}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: style.dot }}
                      />
                      <span>{badge.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="pt-0.5 text-[11.5px] text-[var(--sc-muted)] flex items-center justify-between gap-2">
                <span>Alt+/ to open</span>
                <span>Arrows + Enter to insert</span>
              </div>
            </div>,
            document.body
          );
        })()}

      {badgesModalOpen && (
        <CustomBadgesModal
          customBadges={customBadges}
          isDark={isPanelDark}
          onChangeCustomBadges={(next) => onUpdateCustomBadges?.(next)}
          onClose={() => setBadgesModalOpen(false)}
        />
      )}

      {teleprompterOpen && (
        <TeleprompterOverlay
          title={doc.metadata.title}
          blocks={doc.blocks}
          initialBlockId={focusedBlockId}
          allBadges={allBadges}
          wpm={timingPrefs.wpm}
          isDark={isPanelDark}
          fontStack={fontStack}
          onExit={(lastBlockId) => {
            setTeleprompterOpen(false);
            if (lastBlockId) {
              focusBlockAtEnd(lastBlockId);
            }
          }}
        />
      )}
    </div>
  );
};
