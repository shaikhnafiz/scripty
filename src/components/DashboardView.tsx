import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  CalendarRange,
  Clock,
  FilePlus2,
  FileText,
  FileUp,
  Film,
  GripVertical,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { Tooltip } from './Tooltip';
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
  backupAttention?: boolean;
  backupAttentionLabel?: string;
  onOpenBackupSettings?: () => void;
  onUpdateWidgets: (widgets: DashboardWidget[]) => void;
  onUpdateSectionOrder: (order: DashboardSectionId[]) => void;
  onRestoreDefaultWidgets: () => void;
  onOpenScript: (scriptId: string) => void;
  onCreateScript: (targetSpaceId?: string, dateOverride?: string, templateId?: string) => void;
  onImportDocx: (file: File, targetSpaceId?: string) => Promise<void> | void;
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
    defaultTitle: 'Recent Scripts',
    label: 'Recent Scripts',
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
  backupAttention = false,
  backupAttentionLabel = 'Backup paused · Reconnect',
  onOpenBackupSettings,
  onUpdateWidgets,
  onUpdateSectionOrder,
  onRestoreDefaultWidgets,
  onOpenScript,
  onCreateScript,
  onImportDocx,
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
  const docxImportInputRef = useRef<HTMLInputElement>(null);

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
          } font-bold tracking-tight text-[var(--sc-text)] tabular-nums leading-none`}
        >
          {primaryValue}
        </span>
        {unitLabel && (
          <span className="text-[14px] font-medium text-[var(--sc-muted)]">{unitLabel}</span>
        )}
      </div>
      <div className="mt-3 text-[14px] text-[var(--sc-muted)] leading-snug">{supportingText}</div>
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
        <div className="text-[14px] text-[var(--sc-muted)] py-8 text-center">
          No scripts created yet. Click New Script to get started.
        </div>
      );
    }

    if (viewMode === 'poster') {
      const posterScripts = sortedRecent.filter((s) => Boolean(s.posterMediaId)).slice(0, 10);

      if (posterScripts.length === 0) {
        return (
          <div className="py-8 text-center space-y-2">
            <p className="text-[14px] text-[var(--sc-muted)]">
              No scripts have a poster assigned yet.
            </p>
            <button
              type="button"
              onClick={() => setRecentViewMode(widget.id, 'thumbnail')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 sq-sm bg-[var(--sc-inset)] hover:bg-[var(--sc-inset-deep)] text-[var(--sc-text)] text-[14px] font-medium transition-colors"
            >
              <ImageIcon className="w-4 h-4 text-[var(--sc-muted)]" />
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
                className="group relative aspect-[2/3] sq-md overflow-hidden cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]"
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
                className="group relative aspect-video sq-md overflow-hidden cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]"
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
              className="group aspect-video sq-md p-4 bg-[var(--sc-surface)]/90 hover:bg-[var(--sc-inset)] border border-[var(--sc-border-neutral)]/80 flex flex-col justify-between text-left transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]"
            >
              <div className="text-[16px] font-semibold text-[var(--sc-text)] leading-snug line-clamp-2 group-hover:text-[var(--sc-accent)] transition-colors">
                {sc.title || 'Untitled Script'}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[14px] text-[var(--sc-muted)] tabular-nums">
                {sp && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 sq-xs bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] text-[var(--sc-text-secondary)] font-medium">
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
    const cls = 'w-[18px] h-[18px] text-[var(--sc-muted)] shrink-0';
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
        return null;
    }
  };

  const renderWidgetOptionsMenu = (widget: DashboardWidget, revealed: boolean) => {
    const isMenuOpen = openMenuWidgetId === widget.id;
    return (
      <div
        className="relative shrink-0"
        ref={isMenuOpen ? widgetMenuRef : undefined}
      >
        <Tooltip content="Widget options" side="top">
          <button
            type="button"
            onClick={() =>
              setOpenMenuWidgetId((cur) => (cur === widget.id ? null : widget.id))
            }
            aria-label={`Widget settings for ${widget.title}`}
            aria-expanded={isMenuOpen}
            className={`p-1.5 sq-xs transition-all duration-150 ${
              isMenuOpen
                ? 'opacity-100 pointer-events-auto bg-[var(--sc-hover-neutral)] text-[var(--sc-text)]'
                : revealed
                  ? 'opacity-100 pointer-events-auto text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
                  : 'opacity-0 pointer-events-none group-hover/card:opacity-100 group-hover/card:pointer-events-auto group-focus-within/card:opacity-100 group-focus-within/card:pointer-events-auto text-[var(--sc-muted-soft)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </Tooltip>

        {isMenuOpen && (
          <div className="absolute right-0 top-full mt-1.5 w-48 sq-md bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] shadow-xl p-1.5 z-30 animate-apple-popover space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setOpenMenuWidgetId(null);
                setConfiguringWidget({ ...widget });
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 sq-sm text-[14px] font-medium text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)] transition-colors text-left"
            >
              <Settings2 className="w-4 h-4 text-[var(--sc-muted)] shrink-0" />
              <span>Edit Widget</span>
            </button>
            <button
              type="button"
              onClick={() => removeWidget(widget.id)}
              className="w-full flex items-center gap-2.5 px-3 py-2 sq-sm text-[14px] font-medium text-[var(--sc-accent)] hover:bg-[var(--sc-accent-tint)] transition-colors text-left"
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
          {/* Quiet Section Grip Row (Section grip sits cleanly in left margin on sm+) */}
          <div className="relative flex items-center">
            <Tooltip content="Drag to reorder section" side="left">
              <button
                type="button"
                aria-label="Drag to reorder Metric Cards section"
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
              className={`sm:absolute sm:-left-7 sm:top-0 p-1 mr-1.5 sm:mr-0 sq-xs cursor-grab active:cursor-grabbing shrink-0 transition-opacity duration-150 ${
                isSectionDragging
                  ? 'opacity-100 pointer-events-auto text-[var(--sc-accent)]'
                  : 'opacity-0 pointer-events-none group-hover/section:opacity-100 group-hover/section:pointer-events-auto group-focus-within/section:opacity-100 group-focus-within/section:pointer-events-auto text-[var(--sc-muted-soft)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
              }`}
            >
              <GripVertical className="w-4 h-4" />
            </button>
            </Tooltip>
            <span className="text-[14px] font-medium text-[var(--sc-muted)] select-none">
              Library Metrics
            </span>
          </div>

          <div
            ref={metricSortable.containerRef}
            className="relative grid grid-cols-1 lg:grid-cols-12 gap-5"
          >
            {metricSortable.displayedOrder.map((wId) => {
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
                <Tooltip key={widget.id} content="Drag card to reorder" side="top" delay={500}>
                  <div
                    ref={metricSortable.registerItem(widget.id)}
                    onPointerDown={(e) => {
                      const target = e.target as HTMLElement;
                      if (
                        target.closest('button, a, input, select, textarea, [role="button"], [role="menu"]')
                      ) {
                        return;
                      }
                      metricSortable.startDrag(widget.id, e, { thresholdPx: 5 });
                    }}
                    className={`group/card apple-card sq-lg p-5 flex flex-col select-none cursor-grab active:cursor-grabbing transition-shadow ${spanClass} ${
                      isDraggingCard
                        ? 'opacity-80 scale-[0.985] shadow-xl ring-2 ring-[var(--sc-accent-soft)]/30 z-20 relative'
                        : ''
                    }`}
                  >
                    <div className="mb-1">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {widgetIcon(widget.kind)}

                          <h2 className="text-[16.5px] font-semibold text-[var(--sc-text)] leading-snug whitespace-normal break-words min-w-0 flex-1">
                            {widget.title}
                          </h2>
                        </div>

                        {renderWidgetOptionsMenu(widget, isDraggingCard)}
                      </div>

                      <div className="mt-1 text-[14px] text-[var(--sc-muted)]">{scopeLabel}</div>
                    </div>

                    <div className="flex-1 flex flex-col">{renderWidgetBody(widget)}</div>
                  </div>
                </Tooltip>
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
                className={`group/card flex flex-col space-y-2 ${
                  isSectionDragging ? 'sq-lg p-3 -m-3 ring-2 ring-[var(--sc-accent-soft)]/30 bg-[var(--sc-bg)]/80' : ''
                }`}
              >
                <div className="relative mb-1">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center min-w-0 flex-1">
                      <Tooltip content="Drag to reorder section" side="left">
                        <button
                          type="button"
                          aria-label={`Reorder ${widget.title} section`}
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
                        className={`sm:absolute sm:-left-7 sm:top-0.5 p-1 mr-1.5 sm:mr-0 sq-xs cursor-grab active:cursor-grabbing shrink-0 transition-opacity duration-150 ${
                          isSectionDragging
                            ? 'opacity-100 pointer-events-auto text-[var(--sc-accent)]'
                            : 'opacity-0 pointer-events-none group-hover/card:opacity-100 group-hover/card:pointer-events-auto group-focus-within/card:opacity-100 group-focus-within/card:pointer-events-auto text-[var(--sc-muted-soft)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
                        }`}
                      >
                        <GripVertical className="w-4 h-4" />
                      </button>
                      </Tooltip>

                      <h2 className="text-[20px] font-bold tracking-tight text-[var(--sc-text)] leading-snug whitespace-normal break-words min-w-0">
                        {widget.title}
                      </h2>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div
                        role="group"
                        aria-label="Recent scripts grid layout"
                        className="inline-flex items-center gap-0.5 p-0.5 sq-sm bg-[var(--sc-inset)] border border-[var(--sc-border-neutral)]"
                      >
                        <Tooltip content="Poster layout (2:3)" side="top">
                          <button
                            type="button"
                            onClick={() => setRecentViewMode(widget.id, 'poster')}
                            aria-pressed={recentViewMode === 'poster'}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[14px] font-medium transition-colors ${
                              recentViewMode === 'poster'
                                ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-2xs'
                                : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                            }`}
                          >
                            <Film className="w-3.5 h-3.5" />
                            <span>Poster</span>
                          </button>
                        </Tooltip>
                        <Tooltip content="Thumbnail layout (16:9)" side="top">
                          <button
                            type="button"
                            onClick={() => setRecentViewMode(widget.id, 'thumbnail')}
                            aria-pressed={recentViewMode === 'thumbnail'}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[14px] font-medium transition-colors ${
                              recentViewMode === 'thumbnail'
                                ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-2xs'
                                : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                            }`}
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>Thumbnail</span>
                          </button>
                        </Tooltip>
                      </div>

                      {renderWidgetOptionsMenu(widget, isSectionDragging)}
                    </div>
                  </div>

                  <div className="mt-0.5 text-[14px] text-[var(--sc-muted)]">{scopeLabel}</div>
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
            ? 'opacity-80 scale-[0.99] z-20 relative sq-lg ring-2 ring-[var(--sc-accent-soft)]/25 bg-[var(--sc-bg)]/90 p-2 -mx-2'
            : ''
        }`}
      >
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start">
            <Tooltip content="Drag to reorder section" side="left">
              <button
                type="button"
                aria-label="Drag to reorder Saved Templates section"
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
              className={`sm:absolute sm:-left-7 sm:top-1 p-1 mr-1.5 sm:mr-0 sq-xs cursor-grab active:cursor-grabbing shrink-0 transition-opacity duration-150 ${
                isSectionDragging
                  ? 'opacity-100 pointer-events-auto text-[var(--sc-accent)]'
                  : 'opacity-0 pointer-events-none group-hover/section:opacity-100 group-hover/section:pointer-events-auto group-focus-within/section:opacity-100 group-focus-within/section:pointer-events-auto text-[var(--sc-muted-soft)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]'
              }`}
            >
              <GripVertical className="w-4 h-4" />
            </button>
            </Tooltip>

            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-[22px] font-bold tracking-tight text-[var(--sc-text)]">
                  Saved Templates
                </h2>
                <span className="px-2.5 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-text-secondary)] text-[14px] font-semibold tabular-nums">
                  {templates.length}
                </span>
              </div>
              <p className="text-[14px] text-[var(--sc-muted)] mt-0.5">
                Start new scripts from reusable structures or edit any saved template directly.
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Templates view layout"
            className="inline-flex items-center gap-1 p-1 sq-md bg-[var(--sc-inset)] border border-[var(--sc-border-neutral)]"
          >
            <button
              type="button"
              onClick={() => setTemplateViewMode('grid')}
              aria-pressed={templateViewMode === 'grid'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm text-[14px] font-medium transition-colors ${
                templateViewMode === 'grid'
                  ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-2xs'
                  : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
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
                  ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-2xs'
                  : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
              }`}
            >
              <List className="w-4 h-4" />
              <span>List</span>
            </button>
          </div>
        </div>

        {templates.length === 0 ? (
          <div className="apple-card sq-lg p-12 text-center">
            <FileText className="w-8 h-8 text-[var(--sc-muted-soft)] mx-auto mb-2.5" strokeWidth={1.6} />
            <p className="text-[17px] font-semibold text-[var(--sc-text)]">No saved templates yet</p>
            <p className="text-[14px] text-[var(--sc-muted)] mt-1">
              Open any script, click the top-right menu, and choose Make it a Template.
            </p>
          </div>
        ) : templateViewMode === 'grid' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
            {templates.map((tpl) => {
              const presetInfo = resolveBodyTypographyPreset(tpl.paragraphFontSize);

              return (
                <div
                  key={tpl.id}
                  className="apple-card sq-lg p-4 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[17px] font-semibold text-[var(--sc-text)] leading-snug line-clamp-2 min-w-0">
                        {tpl.name}
                      </h3>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="px-2 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-text-secondary)] text-[13.5px] font-medium">
                          {presetInfo.label}
                        </span>
                        <span className="px-2 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-text-secondary)] text-[13.5px] font-medium">
                          #{tpl.keyword}
                        </span>
                      </div>
                    </div>

                    <div className="text-[14px] text-[var(--sc-muted)] tabular-nums">
                      {summarizeTemplateBlocks(tpl)} · Updated {formatDateBadge(tpl.updatedAt)}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[var(--sc-border-neutral)] space-y-2">
                    <button
                      type="button"
                      onClick={() => openNewScriptFlow(tpl.id)}
                      className="w-full inline-flex items-center justify-center gap-2 h-9 px-3.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold whitespace-nowrap transition-colors"
                    >
                      <FilePlus2 className="w-4 h-4 shrink-0" />
                      <span>Use Template</span>
                    </button>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => onEditTemplate(tpl.id)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 sq-sm bg-[var(--sc-bg)] hover:bg-[var(--sc-hover-neutral)] border border-[var(--sc-border-neutral)] text-[var(--sc-text)] text-[14px] font-medium whitespace-nowrap transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5 text-[var(--sc-muted)] shrink-0" />
                          <span>Edit</span>
                        </button>

                        <Tooltip content="Rename template" side="top">
                          <button
                            type="button"
                            onClick={() =>
                              setRenamingTemplate({
                                id: tpl.id,
                                name: tpl.name,
                                keyword: tpl.keyword,
                              })
                            }
                            aria-label={`Rename ${tpl.name}`}
                            className="flex-1 h-9 px-3 sq-sm bg-[var(--sc-surface)] hover:bg-[var(--sc-hover-neutral)] border border-[var(--sc-border-neutral)] text-[var(--sc-text-secondary)] hover:text-[var(--sc-text)] text-[14px] font-medium whitespace-nowrap transition-colors"
                          >
                            Rename
                          </button>
                        </Tooltip>
                      </div>

                      <Tooltip content="Delete template" side="top">
                        <button
                          type="button"
                          onClick={() => setDeletingTemplate(tpl)}
                          aria-label={`Delete ${tpl.name}`}
                          className="h-9 w-9 inline-flex items-center justify-center sq-sm text-[var(--sc-muted-soft)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-accent-tint)] transition-colors shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </Tooltip>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            {templates.map((tpl) => {
              const presetInfo = resolveBodyTypographyPreset(tpl.paragraphFontSize);
              return (
                <div
                  key={tpl.id}
                  className="apple-card sq-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[16px] font-semibold text-[var(--sc-text)] truncate">
                        {tpl.name}
                      </h3>
                      <span className="px-2 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-text-secondary)] text-[13.5px] font-medium">
                        {presetInfo.label}
                      </span>
                      <span className="px-2 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-text-secondary)] text-[13.5px] font-medium">
                        #{tpl.keyword}
                      </span>
                    </div>
                    <div className="text-[14px] text-[var(--sc-muted)] tabular-nums">
                      {summarizeTemplateBlocks(tpl)} · Updated {formatDateBadge(tpl.updatedAt)}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openNewScriptFlow(tpl.id)}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold whitespace-nowrap transition-colors"
                    >
                      <FilePlus2 className="w-4 h-4" />
                      <span>Use Template</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditTemplate(tpl.id)}
                      className="inline-flex items-center gap-1.5 h-9 px-3 sq-sm bg-[var(--sc-bg)] hover:bg-[var(--sc-hover-neutral)] border border-[var(--sc-border-neutral)] text-[var(--sc-text)] text-[14px] font-medium whitespace-nowrap transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5 text-[var(--sc-muted)]" />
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
                      className="h-9 px-3 sq-sm text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)] text-[14px] font-medium whitespace-nowrap transition-colors"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingTemplate(tpl)}
                      aria-label={`Delete ${tpl.name}`}
                      className="h-9 w-9 inline-flex items-center justify-center sq-sm text-[var(--sc-muted-soft)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-accent-tint)] transition-colors"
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
          <h1 className="text-[32px] font-bold tracking-tight text-[var(--sc-text)] leading-tight">
            Dashboard
          </h1>
          <p className="text-[15px] text-[var(--sc-muted)] mt-0.5">
            Permanent library counts, recent scripts, and reusable templates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {backupAttention && onOpenBackupSettings && (
            <Tooltip content="Open Settings → Folders & Backup" side="bottom">
              <button
                type="button"
                onClick={onOpenBackupSettings}
                className="inline-flex items-center gap-2 px-3.5 py-2 sq-sm bg-[var(--sc-accent-tint)] border border-[var(--sc-border-strong)] text-[var(--sc-accent)] text-[14px] font-medium hover:bg-[var(--sc-card-hover)] transition-colors"
              >
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{backupAttentionLabel}</span>
              </button>
            </Tooltip>
          )}

          <Tooltip content="Pin a metric or recent scripts widget" side="bottom">
            <button
              type="button"
              onClick={openAddWidget}
              className="inline-flex items-center gap-2 px-4 py-2.5 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] hover:border-[var(--sc-border-strong)] text-[var(--sc-text)] text-[14px] font-semibold shadow-2xs transition-all"
            >
              <Plus className="w-4 h-4 text-[var(--sc-muted)]" />
              <span>Add Widget</span>
            </button>
          </Tooltip>

          <button
            type="button"
            onClick={() => openNewScriptFlow('')}
            className="inline-flex items-center gap-2 px-5 py-2.5 sq-sm bg-[var(--sc-accent-cta)] text-white text-[14px] font-semibold shadow-sm hover:bg-[var(--sc-accent-cta-hover)] transition-all"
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
            <p className="text-[17px] font-semibold text-[var(--sc-text)]">No widgets pinned</p>
            <p className="text-[14px] text-[var(--sc-muted)]">
              Add permanent widgets or restore the default Dashboard layout.
            </p>
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={openAddWidget}
                className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] text-[14px] font-semibold text-[var(--sc-text)] hover:border-[var(--sc-border-strong)]"
              >
                <Plus className="w-4 h-4 text-[var(--sc-muted)]" />
                <span>Add Widget</span>
              </button>
              <button
                type="button"
                onClick={onRestoreDefaultWidgets}
                className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] text-white text-[14px] font-semibold hover:bg-[var(--sc-accent-cta-hover)]"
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
          <div className="w-full max-w-lg sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <Settings2 className="w-5 h-5 text-[var(--sc-muted)]" />
                <h3 className="text-[20px] font-bold text-[var(--sc-text)]">
                  Configure Dashboard Widget
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfiguringWidget(null)}
                className="p-1.5 sq-xs hover:bg-[var(--sc-hover-neutral)] text-[var(--sc-muted)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-[14px]">
              <div>
                <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
                  Widget Title
                </label>
                <input
                  value={configuringWidget.title}
                  onChange={(e) =>
                    setConfiguringWidget({ ...configuringWidget, title: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] text-[14px] outline-none focus:bg-[var(--sc-surface)] focus:ring-2 focus:ring-[var(--sc-accent-soft)]/30"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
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
                  <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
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
                <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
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
                className="inline-flex items-center gap-1.5 px-3 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restore Defaults</span>
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfiguringWidget(null)}
                  className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)]/70"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveConfiguredWidget}
                  className="px-5 py-2 sq-sm bg-[var(--sc-accent-cta)] text-white text-[14px] font-semibold hover:bg-[var(--sc-accent-cta-hover)] transition-colors"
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
          <div className="w-full max-w-md sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[20px] font-bold text-[var(--sc-text)]">
                {newScriptModal.templateId ? 'New Script from Template' : 'Create New Script'}
              </h3>
              <button
                type="button"
                onClick={() => setNewScriptModal(null)}
                className="p-1.5 sq-xs text-[var(--sc-muted)] hover:bg-[var(--sc-hover-neutral)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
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
                <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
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

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => docxImportInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 sq-sm bg-[var(--sc-bg)] hover:bg-[var(--sc-hover-neutral)] border border-[var(--sc-border-neutral)] text-[var(--sc-text)] text-[14px] font-medium transition-colors"
              >
                <FileUp className="w-4 h-4 text-[var(--sc-muted)]" />
                <span>Import .docx</span>
              </button>

              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  onClick={() => setNewScriptModal(null)}
                  className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)]/70"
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
                  className="inline-flex items-center gap-2 px-5 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Script</span>
                </button>
              </div>
            </div>

            <input
              ref={docxImportInputRef}
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file || !newScriptModal) return;
                const { spaceId } = newScriptModal;
                setNewScriptModal(null);
                void onImportDocx(file, spaceId);
              }}
            />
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
            className="w-full max-w-md sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[20px] font-bold text-[var(--sc-text)]">Rename Template</h3>
              <button
                type="button"
                onClick={() => setRenamingTemplate(null)}
                className="p-1.5 sq-xs text-[var(--sc-muted)] hover:bg-[var(--sc-hover-neutral)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
                Template Name
              </label>
              <input
                autoFocus
                value={renamingTemplate.name}
                onChange={(e) =>
                  setRenamingTemplate({ ...renamingTemplate, name: e.target.value })
                }
                className="w-full px-3.5 py-2.5 sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] text-[14px] outline-none focus:bg-[var(--sc-surface)] focus:ring-2 focus:ring-[var(--sc-accent-soft)]/30"
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-[var(--sc-text-secondary)] mb-1">
                Shortcut Keyword
              </label>
              <div className="flex items-center sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] px-3.5 py-2.5 focus-within:bg-[var(--sc-surface)] focus-within:ring-2 focus-within:ring-[var(--sc-accent-soft)]/30">
                <span className="text-[15px] font-bold text-[var(--sc-text-secondary)] mr-1">#</span>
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
            className="w-full max-w-[480px] sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[19px] font-bold text-[var(--sc-text)]">Delete Saved Template?</h3>
                <p className="text-[14px] text-[var(--sc-muted)] mt-1">
                  Scripts already created from{' '}
                  <strong className="text-[var(--sc-text)]">{deletingTemplate.name}</strong> will stay
                  untouched.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeletingTemplate(null)}
                className="p-1.5 sq-xs text-[var(--sc-muted)] hover:bg-[var(--sc-inset)]/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                autoFocus
                onClick={() => setDeletingTemplate(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-text-secondary)] hover:bg-[var(--sc-inset)]/70 transition-colors"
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
                className="inline-flex items-center gap-2 px-5 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors"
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
