import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Clock,
  FilePlus2,
  FileText,
  Film,
  GripVertical,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import type {
  DashboardSectionId,
  DashboardWidget,
  ScriptMetadata,
  ScriptTemplate,
  Space,
  WidgetKind,
} from '../types/scripty';
import { resolveBodyTypographyPreset } from '../utils/bodyTypography';
import { useFlipSortable } from '../utils/dragSort';
import { createId, formatFullDuration, normalizeTemplateKeyword } from '../utils/metrics';
import { AppleSelect } from './AppleDropdown';
import { MediaImage } from './MediaImage';

interface DashboardViewProps {
  scripts: ScriptMetadata[];
  spaces: Space[];
  widgets: DashboardWidget[];
  sectionOrder: DashboardSectionId[];
  templates: ScriptTemplate[];
  onUpdateWidgets: (widgets: DashboardWidget[]) => void;
  onUpdateSectionOrder: (order: DashboardSectionId[]) => void;
  onRestoreDefaultWidgets: () => void;
  onOpenScript: (scriptId: string) => void;
  onCreateScript: (targetSpaceId?: string, dateOverride?: string, templateId?: string) => void;
  onEditTemplate: (templateId: string) => void;
  onRenameTemplate: (templateId: string, name: string, keyword: string) => void;
  onDeleteTemplate: (templateId: string) => void;
}

const PERMANENT_WIDGET_META: Record<
  WidgetKind,
  { defaultTitle: string; label: string; defaultSize: DashboardWidget['size'] }
> = {
  'week-scripts': {
    defaultTitle: "This Week's Scripts",
    label: "This Week's Scripts",
    defaultSize: 'sm',
  },
  'month-scripts': {
    defaultTitle: "This Month's Scripts",
    label: "This Month's Scripts",
    defaultSize: 'sm',
  },
  'total-scripts': {
    defaultTitle: 'Total Scripts',
    label: 'Total Scripts Counter',
    defaultSize: 'sm',
  },
  'total-words': {
    defaultTitle: 'Total Words',
    label: 'Total Words Counter',
    defaultSize: 'sm',
  },
  'total-pages': {
    defaultTitle: 'Total Pages',
    label: 'Total Pages Counter',
    defaultSize: 'sm',
  },
  'total-runtime': {
    defaultTitle: 'Total Runtime',
    label: 'Total Runtime / Screen Time',
    defaultSize: 'sm',
  },
  'recent-scripts': {
    defaultTitle: 'Recent & Active Scripts',
    label: 'Recent & Active Scripts',
    defaultSize: 'lg',
  },
};

function getActivityTimestamp(sc: ScriptMetadata): number {
  const updated = Date.parse(sc.updatedAt || '');
  if (!Number.isNaN(updated)) return updated;
  const created = Date.parse(sc.createdAt || '');
  if (!Number.isNaN(created)) return created;
  const dated = Date.parse(`${sc.date}T12:00:00`);
  return Number.isNaN(dated) ? 0 : dated;
}

function getTimeBoundaries(nowMs: number) {
  const now = new Date(nowMs);
  const startOfWeek = new Date(now);
  const mondayOffset = (startOfWeek.getDay() + 6) % 7;
  startOfWeek.setHours(0, 0, 0, 0);
  startOfWeek.setDate(startOfWeek.getDate() - mondayOffset);

  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);

  return {
    startOfWeekMs: startOfWeek.getTime(),
    startOfMonthMs: startOfMonth.getTime(),
  };
}

function formatRelativeUpdated(isoOrDate: string, nowMs: number): string {
  const ts = Date.parse(isoOrDate);
  if (Number.isNaN(ts)) return isoOrDate || 'Recently';
  const diffMs = Math.max(0, nowMs - ts);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatDateBadge(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function summarizeTemplateBlocks(tpl: ScriptTemplate): string {
  const contentBlocks = tpl.blocks.filter((b) => b.type !== 'infotable');
  const sectionCount = contentBlocks.filter(
    (b) =>
      b.type === 'toggle' ||
      b.type === 'heading1' ||
      b.type === 'heading2' ||
      b.type === 'heading3'
  ).length;
  const blockCount = contentBlocks.length;
  if (sectionCount > 0) {
    return `${blockCount} ${blockCount === 1 ? 'block' : 'blocks'} · ${sectionCount} ${
      sectionCount === 1 ? 'section' : 'sections'
    }`;
  }
  return `${blockCount} ${blockCount === 1 ? 'block' : 'blocks'}`;
}

function nudgeInList<T>(list: T[], idx: number, delta: -1 | 1): T[] | null {
  const target = idx + delta;
  if (target < 0 || target >= list.length) return null;
  const next = [...list];
  const [moved] = next.splice(idx, 1);
  next.splice(target, 0, moved);
  return next;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  scripts,
  spaces,
  widgets,
  sectionOrder,
  templates,
  onUpdateWidgets,
  onUpdateSectionOrder,
  onRestoreDefaultWidgets,
  onOpenScript,
  onCreateScript,
  onEditTemplate,
  onRenameTemplate,
  onDeleteTemplate,
}) => {
  const [configuringWidget, setConfiguringWidget] = useState<DashboardWidget | null>(null);
  const [openMenuWidgetId, setOpenMenuWidgetId] = useState<string | null>(null);
  const [templateViewMode, setTemplateViewMode] = useState<'grid' | 'list'>('grid');
  const [newScriptModal, setNewScriptModal] = useState<{
    spaceId: string;
    templateId: string;
  } | null>(null);
  const [renamingTemplate, setRenamingTemplate] = useState<{
    id: string;
    name: string;
    keyword: string;
  } | null>(null);
  const [deletingTemplate, setDeletingTemplate] = useState<ScriptTemplate | null>(null);
  const [nowTs] = useState(() => Date.now());
  const widgetMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenuWidgetId) return;
    const handleOutside = (e: MouseEvent) => {
      if (widgetMenuRef.current?.contains(e.target as Node)) return;
      setOpenMenuWidgetId(null);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuWidgetId(null);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuWidgetId]);

  useEffect(() => {
    if (!configuringWidget && !newScriptModal && !renamingTemplate && !deletingTemplate) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfiguringWidget(null);
        setNewScriptModal(null);
        setRenamingTemplate(null);
        setDeletingTemplate(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [configuringWidget, newScriptModal, renamingTemplate, deletingTemplate]);

  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  const { startOfWeekMs, startOfMonthMs } = useMemo(() => getTimeBoundaries(nowTs), [nowTs]);

  const metricWidgets = useMemo(
    () => widgets.filter((w) => w.kind !== 'recent-scripts'),
    [widgets]
  );
  const recentWidgets = useMemo(
    () => widgets.filter((w) => w.kind === 'recent-scripts'),
    [widgets]
  );

  const metricIds = useMemo(() => metricWidgets.map((w) => w.id), [metricWidgets]);

  const visibleSections = useMemo(() => {
    const allowed = new Set<DashboardSectionId>(['templates']);
    if (metricWidgets.length > 0) allowed.add('metrics');
    if (recentWidgets.length > 0) allowed.add('recent');
    const ordered = sectionOrder.filter((id) => allowed.has(id));
    for (const fallback of ['metrics', 'recent', 'templates'] as DashboardSectionId[]) {
      if (allowed.has(fallback) && !ordered.includes(fallback)) ordered.push(fallback);
    }
    return ordered;
  }, [metricWidgets.length, recentWidgets.length, sectionOrder]);

  const commitMetricOrder = (nextMetricIds: string[]) => {
    const metricById = new Map(metricWidgets.map((w) => [w.id, w]));
    const reorderedMetrics = nextMetricIds
      .map((id) => metricById.get(id))
      .filter((w): w is DashboardWidget => Boolean(w));
    onUpdateWidgets([...reorderedMetrics, ...recentWidgets]);
  };

  const commitSectionOrder = (nextVisible: DashboardSectionId[]) => {
    // Preserve any temporarily hidden section id cleanly in relative order
    const hidden = sectionOrder.filter((id) => !nextVisible.includes(id));
    onUpdateSectionOrder([...nextVisible, ...hidden]);
  };

  const sectionSortable = useFlipSortable<DashboardSectionId>({
    items: visibleSections,
    axis: 'vertical',
    onCommit: commitSectionOrder,
  });

  const metricSortable = useFlipSortable<string>({
    items: metricIds,
    axis: 'grid',
    onCommit: commitMetricOrder,
  });

  const widgetById = useMemo(() => new Map(metricWidgets.map((w) => [w.id, w])), [metricWidgets]);

  const removeWidget = (id: string) => {
    setOpenMenuWidgetId(null);
    onUpdateWidgets(widgets.filter((w) => w.id !== id));
  };

  const openAddWidget = () => {
    setConfiguringWidget({
      id: createId('wgt'),
      title: PERMANENT_WIDGET_META['week-scripts'].defaultTitle,
      kind: 'week-scripts',
      spaceId: 'all',
      size: 'sm',
    });
  };

  const saveConfiguredWidget = () => {
    if (!configuringWidget) return;
    const meta = PERMANENT_WIDGET_META[configuringWidget.kind];
    const normalized: DashboardWidget = {
      ...configuringWidget,
      title: configuringWidget.title.trim() || meta.defaultTitle,
      recentViewMode:
        configuringWidget.kind === 'recent-scripts'
          ? configuringWidget.recentViewMode || 'poster'
          : undefined,
    };
    const exists = widgets.some((w) => w.id === normalized.id);
    if (exists) {
      onUpdateWidgets(widgets.map((w) => (w.id === normalized.id ? normalized : w)));
    } else {
      onUpdateWidgets([...widgets, normalized]);
    }
    setConfiguringWidget(null);
  };

  const setRecentViewMode = (widgetId: string, mode: 'poster' | 'thumbnail') => {
    onUpdateWidgets(
      widgets.map((w) => (w.id === widgetId ? { ...w, recentViewMode: mode } : w))
    );
  };

  const openNewScriptFlow = (preselectedTemplateId = '') => {
    if (spaces.length === 0) return;
    setNewScriptModal({
      spaceId: spaces[0].id,
      templateId: preselectedTemplateId,
    });
  };

  const renderCounterBody = (
    primaryValue: string,
    unitLabel: string,
    supportingText: string,
    isTextHero = false
  ) => (
    <div className="flex-1 flex flex-col justify-between pt-3 min-h-[92px]">
      <div className="flex items-baseline gap-2">
        <span
          className={`${
            isTextHero ? 'text-[30px] sm:text-[32px]' : 'text-[38px] sm:text-[42px]'
          } font-bold tracking-tight text-[#1C1917] tabular-nums leading-none`}
        >
          {primaryValue}
        </span>
        {unitLabel && (
          <span className="text-[14px] font-medium text-[#78716C]">{unitLabel}</span>
        )}
      </div>
      <div className="mt-3 text-[14px] text-[#78716C] leading-snug">{supportingText}</div>
    </div>
  );

  const renderWidgetBody = (widget: DashboardWidget) => {
    const scopedScripts =
      widget.spaceId === 'all' ? scripts : scripts.filter((s) => s.spaceId === widget.spaceId);

    if (widget.kind === 'week-scripts') {
      const weekList = scopedScripts.filter((s) => getActivityTimestamp(s) >= startOfWeekMs);
      const weekWords = weekList.reduce((acc, s) => acc + s.wordCount, 0);
      const weekRuntime = weekList.reduce((acc, s) => acc + s.durationMinutes, 0);
      return renderCounterBody(
        String(weekList.length),
        weekList.length === 1 ? 'script' : 'scripts',
        `${weekWords.toLocaleString()} words · ${formatFullDuration(weekRuntime)}`
      );
    }

    if (widget.kind === 'month-scripts') {
      const monthList = scopedScripts.filter((s) => getActivityTimestamp(s) >= startOfMonthMs);
      const monthWords = monthList.reduce((acc, s) => acc + s.wordCount, 0);
      return renderCounterBody(
        String(monthList.length),
        monthList.length === 1 ? 'script' : 'scripts',
        `${monthWords.toLocaleString()} words written this month`
      );
    }

    if (widget.kind === 'total-scripts') {
      const contextLabel =
        widget.spaceId === 'all'
          ? `Across ${spaces.length} ${spaces.length === 1 ? 'space' : 'spaces'}`
          : `Inside ${spaceMap.get(widget.spaceId)?.name || 'Space'}`;
      return renderCounterBody(
        String(scopedScripts.length),
        scopedScripts.length === 1 ? 'script' : 'scripts',
        contextLabel
      );
    }

    if (widget.kind === 'total-words') {
      const totalWords = scopedScripts.reduce((acc, s) => acc + s.wordCount, 0);
      const avgWords =
        scopedScripts.length > 0 ? Math.round(totalWords / scopedScripts.length) : 0;
      return renderCounterBody(
        totalWords.toLocaleString(),
        'words',
        `~${avgWords.toLocaleString()} words per script`
      );
    }

    if (widget.kind === 'total-pages') {
      const rawPages = scopedScripts.reduce((acc, s) => acc + s.pageCount, 0);
      const roundedPages = Math.round(rawPages * 10) / 10;
      return renderCounterBody(
        roundedPages.toLocaleString(),
        roundedPages === 1 ? 'page' : 'pages',
        'Estimated at 250 words/page'
      );
    }

    if (widget.kind === 'total-runtime') {
      const totalMinutes = scopedScripts.reduce((acc, s) => acc + s.durationMinutes, 0);
      return renderCounterBody(
        formatFullDuration(totalMinutes),
        '',
        'Estimated spoken screen time',
        true
      );
    }

    // 'recent-scripts' — Dual Media Grids (Poster 2:3 Grid or Thumbnail 16:9 Grid)
    const viewMode = widget.recentViewMode === 'thumbnail' ? 'thumbnail' : 'poster';
    const sortedRecent = [...scopedScripts].sort(
      (a, b) => getActivityTimestamp(b) - getActivityTimestamp(a)
    );

    if (sortedRecent.length === 0) {
      return (
        <div className="text-[14px] text-[#78716C] py-8 text-center">
          No scripts created yet. Click New Script to get started.
        </div>
      );
    }

    if (viewMode === 'poster') {
      const posterScripts = sortedRecent.filter((s) => Boolean(s.posterMediaId)).slice(0, 10);

      if (posterScripts.length === 0) {
        return (
          <div className="py-8 text-center space-y-2">
            <p className="text-[14px] text-[#78716C]">
              No scripts have a poster assigned yet.
            </p>
            <button
              type="button"
              onClick={() => setRecentViewMode(widget.id, 'thumbnail')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 sq-sm bg-[#F3ECE2] hover:bg-[#EAE0D2] text-[#1C1917] text-[14px] font-medium transition-colors"
            >
              <ImageIcon className="w-4 h-4 text-[#78716C]" />
              <span>Switch to Thumbnail Grid</span>
            </button>
          </div>
        );
      }

      return (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 pt-2">
          {posterScripts.map((sc) => {
            const sp = spaceMap.get(sc.spaceId);
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => onOpenScript(sc.id)}
                aria-label={sc.title || 'Untitled Script'}
                className="group relative aspect-[2/3] sq-md overflow-hidden cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060]"
              >
                <MediaImage
                  mediaId={sc.posterMediaId}
                  alt={sc.title || 'Poster'}
                  variant="poster"
                  fit="cover"
                  className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
                />

                <div className="absolute inset-0 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-200 bg-gradient-to-t from-black/85 via-black/35 to-transparent flex flex-col justify-end p-3.5 pointer-events-none">
                  <div className="text-[15px] font-semibold text-white leading-snug line-clamp-2">
                    {sc.title || 'Untitled Script'}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[14px] text-white/90 tabular-nums">
                    {sp && (
                      <span className="inline-flex items-center px-2 py-0.5 sq-xs bg-white/20 backdrop-blur-sm text-white font-medium">
                        {sp.name}
                      </span>
                    )}
                    <span>{sc.date}</span>
                    <span>·</span>
                    <span>{sc.wordCount} words</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      );
    }

    // Thumbnail Grid Mode: clean 16:9 edge-to-edge thumbnails with zero heavy NO THUMBNAIL frames
    const thumbGridItems = sortedRecent.slice(0, 6);

    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 pt-2">
        {thumbGridItems.map((sc) => {
          const sp = spaceMap.get(sc.spaceId);
          const thumbId = sc.thumbnailMediaId || sc.firstInlineImageId;

          if (thumbId) {
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => onOpenScript(sc.id)}
                aria-label={sc.title || 'Untitled Script'}
                className="group relative aspect-video sq-md overflow-hidden cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060]"
              >
                <MediaImage
                  mediaId={thumbId}
                  alt={sc.title || 'Thumbnail'}
                  variant="thumbnail"
                  fit="cover"
                  className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
                />

                <div className="absolute inset-0 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-200 bg-gradient-to-t from-black/85 via-black/35 to-transparent flex flex-col justify-end p-4 pointer-events-none">
                  <div className="text-[15.5px] font-semibold text-white leading-snug line-clamp-2">
                    {sc.title || 'Untitled Script'}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[14px] text-white/90 tabular-nums">
                    {sp && (
                      <span className="inline-flex items-center px-2 py-0.5 sq-xs bg-white/20 backdrop-blur-sm text-white font-medium">
                        {sp.name}
                      </span>
                    )}
                    <span>{formatRelativeUpdated(sc.updatedAt || sc.createdAt, nowTs)}</span>
                    <span>·</span>
                    <span>{sc.wordCount} words</span>
                  </div>
                </div>
              </button>
            );
          }

          return (
            <button
              key={sc.id}
              type="button"
              onClick={() => onOpenScript(sc.id)}
              className="group aspect-video sq-md p-4 bg-[#FFF9F2] hover:bg-[#F3ECE2] border border-[#E8DFD3]/80 flex flex-col justify-between text-left transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060]"
            >
              <div className="text-[16px] font-semibold text-[#1C1917] leading-snug line-clamp-2 group-hover:text-[#800020] transition-colors">
                {sc.title || 'Untitled Script'}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[14px] text-[#78716C] tabular-nums">
                {sp && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 sq-xs bg-white border border-black/[0.06] text-[#44403C] font-medium">
                    <span
                      className="w-2 h-2 rounded-[3px] shrink-0"
                      style={{ backgroundColor: sp.color }}
                    />
                    <span>{sp.name}</span>
                  </span>
                )}
                <span>Updated {formatRelativeUpdated(sc.updatedAt || sc.createdAt, nowTs)}</span>
                <span>·</span>
                <span>{sc.wordCount} words</span>
              </div>
            </button>
          );
        })}
      </div>
    );
  };

  const widgetIcon = (kind: WidgetKind) => {
    const cls = 'w-[18px] h-[18px] text-[#78716C] shrink-0';
    switch (kind) {
      case 'week-scripts':
        return <CalendarDays className={cls} strokeWidth={1.75} />;
      case 'month-scripts':
        return <CalendarRange className={cls} strokeWidth={1.75} />;
      case 'total-scripts':
        return <FileText className={cls} strokeWidth={1.75} />;
      case 'total-words':
        return <Type className={cls} strokeWidth={1.75} />;
      case 'total-pages':
        return <BookOpen className={cls} strokeWidth={1.75} />;
      case 'total-runtime':
        return <Clock className={cls} strokeWidth={1.75} />;
      case 'recent-scripts':
        return <CalendarClock className={cls} strokeWidth={1.75} />;
    }
  };

  const getTemplatePreviewLines = (tpl: ScriptTemplate): string[] => {
    return tpl.blocks
      .filter((b) => b.type !== 'infotable' && (b.label?.trim() || b.content?.trim()))
      .slice(0, 2)
      .map((b) => (b.label || b.content).trim());
  };

  const renderWidgetOptionsMenu = (widget: DashboardWidget, revealed: boolean) => {
    const isMenuOpen = openMenuWidgetId === widget.id;
    return (
      <div
        className="relative shrink-0"
        ref={isMenuOpen ? widgetMenuRef : undefined}
      >
        <button
          type="button"
          onClick={() =>
            setOpenMenuWidgetId((cur) => (cur === widget.id ? null : widget.id))
          }
          aria-label={`Widget settings for ${widget.title}`}
          aria-expanded={isMenuOpen}
          title="Widget options"
          className={`p-1.5 sq-xs transition-all duration-150 ${
            isMenuOpen
              ? 'opacity-100 pointer-events-auto bg-black/[0.06] text-[#1C1917]'
              : revealed
                ? 'opacity-100 pointer-events-auto text-[#78716C] hover:text-[#1C1917] hover:bg-black/[0.04]'
                : 'opacity-0 pointer-events-none group-hover/card:opacity-100 group-hover/card:pointer-events-auto group-focus-within/card:opacity-100 group-focus-within/card:pointer-events-auto text-[#A8A29E] hover:text-[#1C1917] hover:bg-black/[0.04]'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        {isMenuOpen && (
          <div className="absolute right-0 top-full mt-1.5 w-48 sq-md bg-white border border-black/[0.08] shadow-xl p-1.5 z-30 animate-apple-popover space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setOpenMenuWidgetId(null);
                setConfiguringWidget({ ...widget });
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 sq-sm text-[14px] font-medium text-[#1C1917] hover:bg-black/[0.04] transition-colors text-left"
            >
              <Settings2 className="w-4 h-4 text-[#78716C] shrink-0" />
              <span>Edit Widget</span>
            </button>
            <button
              type="button"
              onClick={() => removeWidget(widget.id)}
              className="w-full flex items-center gap-2.5 px-3 py-2 sq-sm text-[14px] font-medium text-[#800020] hover:bg-[#D45060]/10 transition-colors text-left"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>Hide / Remove</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderSection = (sectionId: DashboardSectionId, sectionIdx: number) => {
    const isSectionDragging = sectionSortable.draggingId === sectionId;

    if (sectionId === 'metrics') {
      return (
        <section
          key="metrics"
          ref={sectionSortable.registerItem('metrics')}
          className={`group/section space-y-3 transition-shadow ${
            isSectionDragging
              ? 'opacity-80 scale-[0.99] z-20 relative'
              : ''
          }`}
        >
          {/* Quiet Section Grip Row (Hover-only grip with zero layout shift) */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Drag to reorder Metric Cards section"
              title="Drag to reorder section"
              onPointerDown={(e) => sectionSortable.startDrag('metrics', e)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  const next = nudgeInList(visibleSections, sectionIdx, -1);
                  if (next) commitSectionOrder(next);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  const next = nudgeInList(visibleSections, sectionIdx, 1);
                  if (next) commitSectionOrder(next);
                }
              }}
              className={`p-1 -ml-1 sq-xs cursor-grab active:cursor-grabbing shrink-0 transition-opacity duration-150 ${
                isSectionDragging
                  ? 'opacity-100 pointer-events-auto text-[#800020]'
                  : 'opacity-0 pointer-events-none group-hover/section:opacity-100 group-hover/section:pointer-events-auto group-focus-within/section:opacity-100 group-focus-within/section:pointer-events-auto text-[#A8A29E] hover:text-[#1C1917] hover:bg-black/[0.04]'
              }`}
            >
              <GripVertical className="w-4 h-4" />
            </button>
            <span className="text-[14px] font-medium text-[#78716C] select-none">
              Library Metrics
            </span>
          </div>

          <div
            ref={metricSortable.containerRef}
            className="relative grid grid-cols-1 lg:grid-cols-12 gap-5"
          >
            {metricSortable.displayedOrder.map((wId, idx) => {
              const widget = widgetById.get(wId);
              if (!widget) return null;
              const isDraggingCard = metricSortable.draggingId === widget.id;
              const spanClass =
                widget.size === 'lg'
                  ? 'lg:col-span-12'
                  : widget.size === 'md'
                    ? 'lg:col-span-6'
                    : 'lg:col-span-4';

              const scopeLabel =
                widget.spaceId === 'all'
                  ? 'All Spaces'
                  : spaceMap.get(widget.spaceId)?.name || 'Space';

              return (
                <div
                  key={widget.id}
                  ref={metricSortable.registerItem(widget.id)}
                  className={`group/card apple-card sq-lg p-5 flex flex-col transition-shadow ${spanClass} ${
                    isDraggingCard
                      ? 'opacity-80 scale-[0.985] shadow-xl ring-2 ring-[#800020]/30 z-20 relative'
                      : ''
                  }`}
                >
                  <div className="mb-1">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <button
                          type="button"
                          aria-label={`Reorder ${widget.title}`}
                          title="Drag to reorder card"
                          onPointerDown={(e) => metricSortable.startDrag(widget.id, e)}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                              e.preventDefault();
                              const next = nudgeInList(metricSortable.displayedOrder, idx, -1);
                              if (next) commitMetricOrder(next);
                            } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                              e.preventDefault();
                              const next = nudgeInList(metricSortable.displayedOrder, idx, 1);
                              if (next) commitMetricOrder(next);
                            }
                          }}
                          className={`p-1 -ml-1 sq-xs cursor-grab active:cursor-grabbing shrink-0 transition-opacity duration-150 ${
                            isDraggingCard
                              ? 'opacity-100 pointer-events-auto text-[#800020]'
                              : 'opacity-0 pointer-events-none group-hover/card:opacity-100 group-hover/card:pointer-events-auto group-focus-within/card:opacity-100 group-focus-within/card:pointer-events-auto text-[#A8A29E] hover:text-[#1C1917] hover:bg-black/[0.04]'
                          }`}
                        >
                          <GripVertical className="w-4 h-4" />
                        </button>

                        {widgetIcon(widget.kind)}

                        <h2 className="text-[16.5px] font-semibold text-[#1C1917] leading-snug whitespace-normal break-words min-w-0 flex-1">
                          {widget.title}
                        </h2>
                      </div>

                      {renderWidgetOptionsMenu(widget, isDraggingCard)}
                    </div>

                    <div className="mt-1 pl-[28px] text-[14px] text-[#78716C]">{scopeLabel}</div>
                  </div>

                  <div className="flex-1 flex flex-col">{renderWidgetBody(widget)}</div>
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    if (sectionId === 'recent') {
      return (
        <section
          key="recent"
          ref={sectionSortable.registerItem('recent')}
          className={`space-y-4 transition-shadow ${
            isSectionDragging ? 'opacity-80 scale-[0.99] z-20 relative' : ''
          }`}
        >
          {recentWidgets.map((widget) => {
            const recentViewMode =
              widget.recentViewMode === 'thumbnail' ? 'thumbnail' : 'poster';
            const scopeLabel =
              widget.spaceId === 'all'
                ? 'All Spaces'
                : spaceMap.get(widget.spaceId)?.name || 'Space';

            return (
              <div
                key={widget.id}
                className={`group/card apple-card sq-lg p-5 flex flex-col ${
                  isSectionDragging ? 'ring-2 ring-[#800020]/30 shadow-xl' : ''
                }`}
              >
                <div className="mb-1">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <button
                        type="button"
                        aria-label={`Reorder ${widget.title} section`}
                        title="Drag to reorder section"
                        onPointerDown={(e) => sectionSortable.startDrag('recent', e)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            const next = nudgeInList(visibleSections, sectionIdx, -1);
                            if (next) commitSectionOrder(next);
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            const next = nudgeInList(visibleSections, sectionIdx, 1);
                            if (next) commitSectionOrder(next);
                          }
                        }}
                        className={`p-1 -ml-1 sq-xs cursor-grab active:cursor-grabbing shrink-0 transition-opacity duration-150 ${
                          isSectionDragging
                            ? 'opacity-100 pointer-events-auto text-[#800020]'
                            : 'opacity-0 pointer-events-none group-hover/card:opacity-100 group-hover/card:pointer-events-auto group-focus-within/card:opacity-100 group-focus-within/card:pointer-events-auto text-[#A8A29E] hover:text-[#1C1917] hover:bg-black/[0.04]'
                        }`}
                      >
                        <GripVertical className="w-4 h-4" />
                      </button>

                      {widgetIcon(widget.kind)}

                      <h2 className="text-[17px] font-semibold text-[#1C1917] leading-snug whitespace-normal break-words min-w-0">
                        {widget.title}
                      </h2>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div
                        role="group"
                        aria-label="Recent scripts grid layout"
                        className="inline-flex items-center gap-0.5 p-0.5 sq-sm bg-[#F3ECE2] border border-black/[0.05]"
                      >
                        <button
                          type="button"
                          onClick={() => setRecentViewMode(widget.id, 'poster')}
                          aria-pressed={recentViewMode === 'poster'}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[14px] font-medium transition-colors ${
                            recentViewMode === 'poster'
                              ? 'bg-white text-[#800020] shadow-2xs'
                              : 'text-[#78716C] hover:text-[#1C1917]'
                          }`}
                        >
                          <Film className="w-3.5 h-3.5" />
                          <span>Poster</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setRecentViewMode(widget.id, 'thumbnail')}
                          aria-pressed={recentViewMode === 'thumbnail'}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[14px] font-medium transition-colors ${
                            recentViewMode === 'thumbnail'
                              ? 'bg-white text-[#800020] shadow-2xs'
                              : 'text-[#78716C] hover:text-[#1C1917]'
                          }`}
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>Thumbnail</span>
                        </button>
                      </div>

                      {renderWidgetOptionsMenu(widget, isSectionDragging)}
                    </div>
                  </div>

                  <div className="mt-1 pl-[28px] text-[14px] text-[#78716C]">{scopeLabel}</div>
                </div>

                <div className="flex-1 flex flex-col">{renderWidgetBody(widget)}</div>
              </div>
            );
          })}
        </section>
      );
    }

    // 'templates' — Saved Templates Hub Section (Reorderable vertically)
    return (
      <section
        key="templates"
        ref={sectionSortable.registerItem('templates')}
        className={`group/section space-y-4 pb-6 transition-shadow ${
          isSectionDragging
            ? 'opacity-80 scale-[0.99] z-20 relative sq-lg ring-2 ring-[#800020]/25 bg-[#FFF9F2]/90 p-2 -mx-2'
            : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-1.5">
            <button
              type="button"
              aria-label="Drag to reorder Saved Templates section"
              title="Drag to reorder section"
              onPointerDown={(e) => sectionSortable.startDrag('templates', e)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  const next = nudgeInList(visibleSections, sectionIdx, -1);
                  if (next) commitSectionOrder(next);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  const next = nudgeInList(visibleSections, sectionIdx, 1);
                  if (next) commitSectionOrder(next);
                }
              }}
              className={`mt-1 p-1 -ml-1 sq-xs cursor-grab active:cursor-grabbing shrink-0 transition-opacity duration-150 ${
                isSectionDragging
                  ? 'opacity-100 pointer-events-auto text-[#800020]'
                  : 'opacity-0 pointer-events-none group-hover/section:opacity-100 group-hover/section:pointer-events-auto group-focus-within/section:opacity-100 group-focus-within/section:pointer-events-auto text-[#A8A29E] hover:text-[#1C1917] hover:bg-black/[0.04]'
              }`}
            >
              <GripVertical className="w-4 h-4" />
            </button>

            <div>
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-5 h-5 text-[#78716C] shrink-0" strokeWidth={1.75} />
                <h2 className="text-[22px] font-bold tracking-tight text-[#1C1917]">
                  Saved Templates
                </h2>
                <span className="px-2.5 py-0.5 sq-xs bg-[#EFEAE2] text-[#57534E] text-[14px] font-semibold tabular-nums">
                  {templates.length}
                </span>
              </div>
              <p className="text-[14px] text-[#78716C] mt-0.5">
                Start new scripts from reusable structures or edit any saved template directly.
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Templates view layout"
            className="inline-flex items-center gap-1 p-1 sq-md bg-[#F3ECE2] border border-black/[0.05]"
          >
            <button
              type="button"
              onClick={() => setTemplateViewMode('grid')}
              aria-pressed={templateViewMode === 'grid'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm text-[14px] font-medium transition-colors ${
                templateViewMode === 'grid'
                  ? 'bg-white text-[#800020] shadow-2xs'
                  : 'text-[#78716C] hover:text-[#1C1917]'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              onClick={() => setTemplateViewMode('list')}
              aria-pressed={templateViewMode === 'list'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm text-[14px] font-medium transition-colors ${
                templateViewMode === 'list'
                  ? 'bg-white text-[#800020] shadow-2xs'
                  : 'text-[#78716C] hover:text-[#1C1917]'
              }`}
            >
              <List className="w-4 h-4" />
              <span>List</span>
            </button>
          </div>
        </div>

        {templates.length === 0 ? (
          <div className="apple-card sq-lg p-12 text-center">
            <Sparkles className="w-8 h-8 text-[#A8A29E] mx-auto mb-2.5" strokeWidth={1.6} />
            <p className="text-[17px] font-semibold text-[#1C1917]">No saved templates yet</p>
            <p className="text-[14px] text-[#78716C] mt-1">
              Open any script, click the top-right menu, and choose Make it a Template.
            </p>
          </div>
        ) : templateViewMode === 'grid' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
            {templates.map((tpl) => {
              const previewId =
                tpl.thumbnailMediaId || tpl.previewMediaId || tpl.posterMediaId;
              const presetInfo = resolveBodyTypographyPreset(tpl.paragraphFontSize);
              const previewLines = getTemplatePreviewLines(tpl);

              return (
                <div
                  key={tpl.id}
                  className="apple-card sq-lg overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    {previewId ? (
                      <div className="w-full h-40 bg-black/[0.03] border-b border-black/[0.06] overflow-hidden">
                        <MediaImage
                          mediaId={previewId}
                          alt={tpl.name}
                          variant="thumbnail"
                          fit="cover"
                          className="w-full h-full"
                        />
                      </div>
                    ) : (
                      <div className="px-4 py-3.5 bg-[#FFF9F2] border-b border-[#E8DFD3]/80 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center px-2.5 py-0.5 sq-xs bg-[#EFEAE2] text-[#57534E] text-[14px] font-medium">
                            #{tpl.keyword}
                          </span>
                          <span className="text-[14px] text-[#78716C]">{presetInfo.label}</span>
                        </div>
                        {previewLines.length > 0 && (
                          <div className="space-y-0.5 pt-0.5">
                            {previewLines.map((line, i) => (
                              <div
                                key={`${tpl.id}_line_${i}`}
                                className={`truncate ${
                                  i === 0
                                    ? 'text-[14.5px] font-semibold text-[#292524]'
                                    : 'text-[14px] text-[#78716C]'
                                }`}
                              >
                                {line}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="p-4 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-[17px] font-semibold text-[#1C1917] leading-snug line-clamp-2">
                          {tpl.name}
                        </h3>
                        {previewId && (
                          <span className="px-2 py-0.5 sq-xs bg-[#EFEAE2] text-[#57534E] text-[14px] font-medium shrink-0">
                            #{tpl.keyword}
                          </span>
                        )}
                      </div>
                      <div className="text-[14px] text-[#78716C]">
                        {summarizeTemplateBlocks(tpl)}
                      </div>
                      <div className="text-[14px] text-[#A8A29E] tabular-nums">
                        Updated {formatDateBadge(tpl.updatedAt)}
                      </div>
                    </div>
                  </div>

                  <div className="px-4 pb-4 pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.05]">
                    <button
                      type="button"
                      onClick={() => openNewScriptFlow(tpl.id)}
                      className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 sq-sm bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-semibold whitespace-nowrap transition-colors"
                    >
                      <FilePlus2 className="w-4 h-4 shrink-0" />
                      <span>Use Template</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEditTemplate(tpl.id)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 sq-sm bg-[#FFF9F2] hover:bg-black/[0.04] border border-black/[0.08] text-[#1C1917] text-[14px] font-medium whitespace-nowrap transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[#78716C]" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setRenamingTemplate({
                            id: tpl.id,
                            name: tpl.name,
                            keyword: tpl.keyword,
                          })
                        }
                        title="Rename template"
                        aria-label={`Rename ${tpl.name}`}
                        className="h-9 px-2.5 sq-sm text-[#78716C] hover:text-[#1C1917] hover:bg-black/[0.04] text-[14px] font-medium transition-colors"
                      >
                        Rename
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeletingTemplate(tpl)}
                        title="Delete template"
                        aria-label={`Delete ${tpl.name}`}
                        className="h-9 w-9 inline-flex items-center justify-center sq-sm text-[#A8A29E] hover:text-[#800020] hover:bg-[#D45060]/10 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            {templates.map((tpl) => {
              const previewId =
                tpl.thumbnailMediaId || tpl.previewMediaId || tpl.posterMediaId;
              return (
                <div
                  key={tpl.id}
                  className="apple-card sq-lg p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    {previewId ? (
                      <div className="w-24 aspect-video shrink-0 sq-sm overflow-hidden bg-black/[0.03]">
                        <MediaImage
                          mediaId={previewId}
                          alt={tpl.name}
                          variant="thumbnail"
                          fit="cover"
                          className="w-full h-full"
                        />
                      </div>
                    ) : (
                      <Sparkles className="w-5 h-5 text-[#78716C] shrink-0" strokeWidth={1.75} />
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[16px] font-semibold text-[#1C1917] truncate">
                          {tpl.name}
                        </h3>
                        <span className="px-2 py-0.5 sq-xs bg-[#EFEAE2] text-[#57534E] text-[14px] font-medium">
                          #{tpl.keyword}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] text-[#78716C] tabular-nums">
                        <span>{summarizeTemplateBlocks(tpl)}</span>
                        <span>·</span>
                        <span className="text-[#A8A29E]">
                          Updated {formatDateBadge(tpl.updatedAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openNewScriptFlow(tpl.id)}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 sq-sm bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-semibold whitespace-nowrap transition-colors"
                    >
                      <FilePlus2 className="w-4 h-4" />
                      <span>Use Template</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditTemplate(tpl.id)}
                      className="inline-flex items-center gap-1.5 h-9 px-3 sq-sm bg-[#FFF9F2] hover:bg-black/[0.04] border border-black/[0.08] text-[#1C1917] text-[14px] font-medium whitespace-nowrap transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5 text-[#78716C]" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRenamingTemplate({
                          id: tpl.id,
                          name: tpl.name,
                          keyword: tpl.keyword,
                        })
                      }
                      className="h-9 px-3 sq-sm text-[#78716C] hover:text-[#1C1917] hover:bg-black/[0.04] text-[14px] font-medium whitespace-nowrap transition-colors"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingTemplate(tpl)}
                      aria-label={`Delete ${tpl.name}`}
                      className="h-9 w-9 inline-flex items-center justify-center sq-sm text-[#A8A29E] hover:text-[#800020] hover:bg-[#D45060]/10 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-7 max-w-7xl mx-auto space-y-8">
      {/* Clean Header (No Duplicate Logo) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight text-[#1C1917] leading-tight">
            Dashboard
          </h1>
          <p className="text-[15px] text-[#78716C] mt-0.5">
            Permanent library counts, recent scripts, and reusable templates.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={openAddWidget}
            className="inline-flex items-center gap-2 px-4 py-2.5 sq-sm bg-white border border-black/[0.09] hover:border-black/[0.2] text-[#1C1917] text-[14px] font-semibold shadow-2xs transition-all"
          >
            <Plus className="w-4 h-4 text-[#78716C]" />
            <span>Add Widget</span>
          </button>

          <button
            type="button"
            onClick={() => openNewScriptFlow('')}
            className="inline-flex items-center gap-2 px-5 py-2.5 sq-sm bg-[#800020] text-white text-[14px] font-semibold shadow-sm hover:bg-[#D45060] transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>New Script</span>
          </button>
        </div>
      </div>

      {/* Reorderable Top-Level Dashboard Sections */}
      <div ref={sectionSortable.containerRef} className="relative space-y-8">
        {widgets.length === 0 && (
          <div className="apple-card sq-lg p-10 text-center space-y-3">
            <p className="text-[17px] font-semibold text-[#1C1917]">No widgets pinned</p>
            <p className="text-[14px] text-[#78716C]">
              Add permanent widgets or restore the default Dashboard layout.
            </p>
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={openAddWidget}
                className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-white border border-black/[0.09] text-[14px] font-semibold text-[#1C1917] hover:border-black/[0.2]"
              >
                <Plus className="w-4 h-4 text-[#78716C]" />
                <span>Add Widget</span>
              </button>
              <button
                type="button"
                onClick={onRestoreDefaultWidgets}
                className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[#800020] text-white text-[14px] font-semibold hover:bg-[#D45060]"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restore Defaults</span>
              </button>
            </div>
          </div>
        )}

        {sectionSortable.displayedOrder.map((secId, idx) => renderSection(secId, idx))}
      </div>

      {/* Configure / Add Permanent Widget Modal */}
      {configuringWidget && (
        <div
          className="fixed inset-0 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setConfiguringWidget(null);
          }}
        >
          <div className="w-full max-w-lg sq-lg bg-white p-6 shadow-2xl border border-black/[0.08] animate-apple-popover">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <Settings2 className="w-5 h-5 text-[#78716C]" />
                <h3 className="text-[20px] font-bold text-[#1C1917]">
                  Configure Dashboard Widget
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfiguringWidget(null)}
                className="p-1.5 sq-xs hover:bg-black/[0.06] text-[#78716C]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-[14px]">
              <div>
                <label className="block text-[14px] font-semibold text-[#5A4D41] mb-1">
                  Widget Title
                </label>
                <input
                  value={configuringWidget.title}
                  onChange={(e) =>
                    setConfiguringWidget({ ...configuringWidget, title: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 sq-sm bg-[#F3E6D5]/55 border border-black/[0.06] text-[14px] outline-none focus:bg-white focus:ring-2 focus:ring-[#D45060]/30"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[14px] font-semibold text-[#5A4D41] mb-1">
                    Widget Type
                  </label>
                  <AppleSelect
                    ariaLabel="Widget Type"
                    value={configuringWidget.kind}
                    onChange={(val) => {
                      const nextKind = val as WidgetKind;
                      const prevDefault = PERMANENT_WIDGET_META[configuringWidget.kind].defaultTitle;
                      const nextMeta = PERMANENT_WIDGET_META[nextKind];
                      const shouldSyncTitle =
                        !configuringWidget.title.trim() ||
                        configuringWidget.title === prevDefault;
                      setConfiguringWidget({
                        ...configuringWidget,
                        kind: nextKind,
                        size: nextMeta.defaultSize,
                        title: shouldSyncTitle ? nextMeta.defaultTitle : configuringWidget.title,
                      });
                    }}
                    options={(Object.keys(PERMANENT_WIDGET_META) as WidgetKind[]).map((k) => ({
                      value: k,
                      label: PERMANENT_WIDGET_META[k].label,
                    }))}
                  />
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-[#5A4D41] mb-1">
                    Width Size
                  </label>
                  <AppleSelect
                    ariaLabel="Width Size"
                    value={configuringWidget.size}
                    onChange={(val) =>
                      setConfiguringWidget({
                        ...configuringWidget,
                        size: val as DashboardWidget['size'],
                      })
                    }
                    options={[
                      { value: 'sm', label: 'Compact (1/3)' },
                      { value: 'md', label: 'Half Width (1/2)' },
                      { value: 'lg', label: 'Full Width' },
                    ]}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[14px] font-semibold text-[#5A4D41] mb-1">
                  Space Scope
                </label>
                <AppleSelect
                  ariaLabel="Space Scope"
                  value={configuringWidget.spaceId}
                  onChange={(val) =>
                    setConfiguringWidget({
                      ...configuringWidget,
                      spaceId: val,
                    })
                  }
                  options={[
                    { value: 'all', label: 'All Spaces' },
                    ...spaces.map((sp) => ({
                      value: sp.id,
                      label: sp.name,
                      swatchColor: sp.color,
                    })),
                  ]}
                />
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  onRestoreDefaultWidgets();
                  setConfiguringWidget(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 sq-sm text-[14px] font-medium text-[#78716C] hover:text-[#1C1917] hover:bg-black/[0.04]"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restore Defaults</span>
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfiguringWidget(null)}
                  className="px-4 py-2 sq-sm text-[14px] font-medium text-[#78716C] hover:bg-[#F3E6D5]/70"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveConfiguredWidget}
                  className="px-5 py-2 sq-sm bg-[#800020] text-white text-[14px] font-semibold hover:bg-[#D45060] transition-colors"
                >
                  Save Widget
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New Script / Use Template Modal */}
      {newScriptModal && (
        <div
          className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setNewScriptModal(null);
          }}
        >
          <div className="w-full max-w-md sq-lg bg-white p-6 shadow-2xl border border-black/[0.08] animate-apple-popover space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[20px] font-bold text-[#1C1917]">
                {newScriptModal.templateId ? 'New Script from Template' : 'Create New Script'}
              </h3>
              <button
                type="button"
                onClick={() => setNewScriptModal(null)}
                className="p-1.5 sq-xs text-[#78716C] hover:bg-black/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-[14px] font-semibold text-[#5A4D41] mb-1">
                  Target Space
                </label>
                <AppleSelect
                  ariaLabel="Target Space"
                  value={newScriptModal.spaceId}
                  onChange={(val) =>
                    setNewScriptModal({ ...newScriptModal, spaceId: val })
                  }
                  options={spaces.map((sp) => ({
                    value: sp.id,
                    label: sp.name,
                    swatchColor: sp.color,
                  }))}
                />
              </div>

              <div>
                <label className="block text-[14px] font-semibold text-[#5A4D41] mb-1">
                  Starting Structure
                </label>
                <AppleSelect
                  ariaLabel="Starting Template"
                  value={newScriptModal.templateId}
                  onChange={(val) =>
                    setNewScriptModal({ ...newScriptModal, templateId: val })
                  }
                  options={[
                    { value: '', label: 'Blank Script' },
                    ...templates.map((tpl) => ({
                      value: tpl.id,
                      label: tpl.name,
                      hint: `#${tpl.keyword}`,
                    })),
                  ]}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setNewScriptModal(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[#78716C] hover:bg-[#F3E6D5]/70"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const { spaceId, templateId } = newScriptModal;
                  setNewScriptModal(null);
                  onCreateScript(spaceId, undefined, templateId || undefined);
                }}
                className="inline-flex items-center gap-2 px-5 py-2 sq-sm bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-semibold transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Create Script</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Template Modal */}
      {renamingTemplate && (
        <div
          className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setRenamingTemplate(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanName = renamingTemplate.name.trim();
              if (!cleanName) return;
              const cleanKw =
                normalizeTemplateKeyword(renamingTemplate.keyword || cleanName) ||
                renamingTemplate.id;
              onRenameTemplate(renamingTemplate.id, cleanName, cleanKw);
              setRenamingTemplate(null);
            }}
            className="w-full max-w-md sq-lg bg-white p-6 shadow-2xl border border-black/[0.08] animate-apple-popover space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[20px] font-bold text-[#1C1917]">Rename Template</h3>
              <button
                type="button"
                onClick={() => setRenamingTemplate(null)}
                className="p-1.5 sq-xs text-[#78716C] hover:bg-black/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-[#5A4D41] mb-1">
                Template Name
              </label>
              <input
                autoFocus
                value={renamingTemplate.name}
                onChange={(e) =>
                  setRenamingTemplate({ ...renamingTemplate, name: e.target.value })
                }
                className="w-full px-3.5 py-2.5 sq-sm bg-[#F3E6D5]/55 border border-black/[0.06] text-[14px] outline-none focus:bg-white focus:ring-2 focus:ring-[#D45060]/30"
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-[#5A4D41] mb-1">
                Shortcut Keyword
              </label>
              <div className="flex items-center sq-sm bg-[#F3E6D5]/55 border border-black/[0.06] px-3.5 py-2.5 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#D45060]/30">
                <span className="text-[15px] font-bold text-[#57534E] mr-1">#</span>
                <input
                  value={renamingTemplate.keyword}
                  onChange={(e) =>
                    setRenamingTemplate({
                      ...renamingTemplate,
                      keyword: normalizeTemplateKeyword(e.target.value),
                    })
                  }
                  className="flex-1 bg-transparent text-[14px] outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRenamingTemplate(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[#78716C] hover:bg-[#F3E6D5]/70"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 sq-sm bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-semibold transition-colors"
              >
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Template Confirmation Modal */}
      {deletingTemplate && (
        <div
          className="fixed inset-0 bg-black/35 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDeletingTemplate(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-[480px] sq-lg bg-white p-6 shadow-2xl border border-black/[0.08] animate-apple-popover space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[19px] font-bold text-[#1C1917]">Delete Saved Template?</h3>
                <p className="text-[14px] text-[#78716C] mt-1">
                  Scripts already created from{' '}
                  <strong className="text-[#1C1917]">{deletingTemplate.name}</strong> will stay
                  untouched.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeletingTemplate(null)}
                className="p-1.5 sq-xs text-[#78716C] hover:bg-[#F3E6D5]/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                autoFocus
                onClick={() => setDeletingTemplate(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[#5A4D41] hover:bg-[#F3E6D5]/70 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = deletingTemplate.id;
                  setDeletingTemplate(null);
                  onDeleteTemplate(id);
                }}
                className="inline-flex items-center gap-2 px-5 py-2 sq-sm bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-semibold transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Template</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
