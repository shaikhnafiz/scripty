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
  DashboardWidget,
  ScriptMetadata,
  ScriptTemplate,
  Space,
  WidgetKind,
} from '../types/scripty';
import { resolveBodyTypographyPreset } from '../utils/bodyTypography';
import { createId, formatFullDuration, normalizeTemplateKeyword } from '../utils/metrics';
import { AppleSelect } from './AppleDropdown';
import { MediaImage } from './MediaImage';
import { ScriptyLogo } from './ScriptyLogo';

interface DashboardViewProps {
  scripts: ScriptMetadata[];
  spaces: Space[];
  widgets: DashboardWidget[];
  templates: ScriptTemplate[];
  onUpdateWidgets: (widgets: DashboardWidget[]) => void;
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

export const DashboardView: React.FC<DashboardViewProps> = ({
  scripts,
  spaces,
  widgets,
  templates,
  onUpdateWidgets,
  onRestoreDefaultWidgets,
  onOpenScript,
  onCreateScript,
  onEditTemplate,
  onRenameTemplate,
  onDeleteTemplate,
}) => {
  const [configuringWidget, setConfiguringWidget] = useState<DashboardWidget | null>(null);
  const [openMenuWidgetId, setOpenMenuWidgetId] = useState<string | null>(null);
  const [dragReadyId, setDragReadyId] = useState<string | null>(null);
  const [draggingWidgetId, setDraggingWidgetId] = useState<string | null>(null);
  const [dragOverWidgetId, setDragOverWidgetId] = useState<string | null>(null);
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

  const reorderWidget = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const fromIdx = widgets.findIndex((w) => w.id === fromId);
    const toIdx = widgets.findIndex((w) => w.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...widgets];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    onUpdateWidgets(next);
  };

  const nudgeWidget = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= widgets.length) return;
    const next = [...widgets];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onUpdateWidgets(next);
  };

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
    accent = false
  ) => (
    <div className="flex-1 flex flex-col justify-between pt-2 min-h-[88px]">
      <div className="text-[14px] text-[#6E6E73] leading-snug">{supportingText}</div>
      <div className="mt-4 flex items-baseline justify-end gap-2 text-right">
        <span
          className={`text-[36px] sm:text-[40px] font-bold tracking-tight tabular-nums leading-none ${
            accent ? 'text-[#800020]' : 'text-[#1D1D1F]'
          }`}
        >
          {primaryValue}
        </span>
        {unitLabel && (
          <span className="text-[14px] font-medium text-[#86868B]">{unitLabel}</span>
        )}
      </div>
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
        `${weekWords.toLocaleString()} words · ${formatFullDuration(weekRuntime)}`,
        true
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
        `~${avgWords.toLocaleString()} words per script`,
        true
      );
    }

    if (widget.kind === 'total-pages') {
      const rawPages = scopedScripts.reduce((acc, s) => acc + s.pageCount, 0);
      const roundedPages = Math.round(rawPages * 10) / 10;
      return renderCounterBody(
        roundedPages.toLocaleString(),
        roundedPages === 1 ? 'page' : 'pages',
        'Estimated at 250 words per page'
      );
    }

    if (widget.kind === 'total-runtime') {
      const totalMinutes = scopedScripts.reduce((acc, s) => acc + s.durationMinutes, 0);
      return (
        <div className="flex-1 flex flex-col justify-between pt-2 min-h-[88px]">
          <div className="text-[14px] text-[#6E6E73] leading-snug">
            Estimated spoken screen time
          </div>
          <div className="mt-4 flex justify-end text-right">
            <span className="text-[28px] sm:text-[32px] font-bold tracking-tight text-[#1D1D1F] tabular-nums leading-tight">
              {formatFullDuration(totalMinutes)}
            </span>
          </div>
        </div>
      );
    }

    // 'recent-scripts' — Dual Media Grids (Poster 2:3 Grid or Thumbnail 16:9 Grid)
    const viewMode = widget.recentViewMode === 'thumbnail' ? 'thumbnail' : 'poster';
    const sortedRecent = [...scopedScripts].sort(
      (a, b) => getActivityTimestamp(b) - getActivityTimestamp(a)
    );

    if (sortedRecent.length === 0) {
      return (
        <div className="text-[14px] text-[#86868B] py-8 text-center">
          No scripts created yet. Click New Script to get started.
        </div>
      );
    }

    if (viewMode === 'poster') {
      const posterScripts = sortedRecent.filter((s) => Boolean(s.posterMediaId)).slice(0, 10);

      if (posterScripts.length === 0) {
        return (
          <div className="py-8 text-center space-y-2">
            <p className="text-[14px] text-[#6E6E73]">
              No scripts have a poster assigned yet.
            </p>
            <button
              type="button"
              onClick={() => setRecentViewMode(widget.id, 'thumbnail')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 sq-sm bg-[#F3E6D5]/80 hover:bg-[#F3E6D5] text-[#800020] text-[14px] font-medium transition-colors"
            >
              <ImageIcon className="w-4 h-4" />
              <span>Switch to Thumbnail Grid</span>
            </button>
          </div>
        );
      }

      return (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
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

          // Clean borderless typographic tile when a script has no thumbnail (no heavy NO THUMBNAIL box)
          return (
            <button
              key={sc.id}
              type="button"
              onClick={() => onOpenScript(sc.id)}
              className="group aspect-video sq-md p-4 bg-[#FFF9F2] hover:bg-[#F3E6D5]/75 border border-[#E8DFD3]/80 flex flex-col justify-between text-left transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060]"
            >
              <div className="text-[16px] font-semibold text-[#1D1D1F] leading-snug line-clamp-2 group-hover:text-[#800020] transition-colors">
                {sc.title || 'Untitled Script'}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[14px] text-[#6E6E73] tabular-nums">
                {sp && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 sq-xs bg-white border border-black/[0.06] text-[#3A3A3C] font-medium">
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
    switch (kind) {
      case 'week-scripts':
        return <CalendarDays className="w-5 h-5 text-[#800020] shrink-0" />;
      case 'month-scripts':
        return <CalendarRange className="w-5 h-5 text-[#D45060] shrink-0" />;
      case 'total-scripts':
        return <FileText className="w-5 h-5 text-[#800020] shrink-0" />;
      case 'total-words':
        return <Type className="w-5 h-5 text-[#D45060] shrink-0" />;
      case 'total-pages':
        return <BookOpen className="w-5 h-5 text-[#800020] shrink-0" />;
      case 'total-runtime':
        return <Clock className="w-5 h-5 text-[#D45060] shrink-0" />;
      case 'recent-scripts':
        return <CalendarClock className="w-5 h-5 text-[#800020] shrink-0" />;
    }
  };

  const getTemplatePreviewLines = (tpl: ScriptTemplate): string[] => {
    return tpl.blocks
      .filter((b) => b.type !== 'infotable' && (b.label?.trim() || b.content?.trim()))
      .slice(0, 2)
      .map((b) => (b.label || b.content).trim());
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-7 max-w-7xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <ScriptyLogo className="w-10 h-10" />
          <div>
            <h1 className="text-[32px] font-bold tracking-tight text-[#1D1D1F] leading-tight">
              Dashboard
            </h1>
            <p className="text-[15px] text-[#6E6E73] mt-0.5">
              Permanent library counts, recent scripts, and reusable templates.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={openAddWidget}
            className="inline-flex items-center gap-2 px-4 py-2.5 sq-sm bg-white border border-black/[0.09] hover:border-[#D45060]/50 text-[#1D1D1F] text-[14px] font-semibold shadow-xs transition-all"
          >
            <Plus className="w-4 h-4 text-[#800020]" />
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

      {/* Permanent Widgets Grid */}
      {widgets.length === 0 ? (
        <div className="apple-card sq-lg p-10 text-center space-y-3">
          <p className="text-[17px] font-semibold text-[#1D1D1F]">No widgets pinned</p>
          <p className="text-[14px] text-[#6E6E73]">
            Add permanent widgets or restore the default Dashboard layout.
          </p>
          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={openAddWidget}
              className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-white border border-black/[0.09] text-[14px] font-semibold text-[#1D1D1F] hover:border-[#D45060]/50"
            >
              <Plus className="w-4 h-4 text-[#800020]" />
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
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {widgets.map((widget, idx) => {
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

            const isDragging = draggingWidgetId === widget.id;
            const isDropTarget =
              dragOverWidgetId === widget.id &&
              draggingWidgetId !== null &&
              draggingWidgetId !== widget.id;
            const recentViewMode = widget.recentViewMode === 'thumbnail' ? 'thumbnail' : 'poster';

            return (
              <div
                key={widget.id}
                draggable={dragReadyId === widget.id}
                onDragStart={(e) => {
                  setDraggingWidgetId(widget.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', widget.id);
                }}
                onDragOver={(e) => {
                  if (!draggingWidgetId || draggingWidgetId === widget.id) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverWidgetId !== widget.id) {
                    setDragOverWidgetId(widget.id);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggingWidgetId && draggingWidgetId !== widget.id) {
                    reorderWidget(draggingWidgetId, widget.id);
                  }
                  setDragReadyId(null);
                  setDraggingWidgetId(null);
                  setDragOverWidgetId(null);
                }}
                onDragEnd={() => {
                  setDragReadyId(null);
                  setDraggingWidgetId(null);
                  setDragOverWidgetId(null);
                }}
                className={`apple-card sq-lg p-5 flex flex-col transition-all ${spanClass} ${
                  isDragging ? 'opacity-55 scale-[0.99]' : ''
                } ${isDropTarget ? 'ring-2 ring-[#800020]/45 bg-[#FFF9F2]' : ''}`}
              >
                {/* Minimal Widget Header: Top-Left Drag Grip + Full Title + Right Controls */}
                <div className="mb-2">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <button
                        type="button"
                        aria-label={`Reorder ${widget.title}`}
                        title="Drag to reorder widget"
                        onPointerDown={() => setDragReadyId(widget.id)}
                        onPointerUp={() => setDragReadyId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                            e.preventDefault();
                            nudgeWidget(idx, -1);
                          } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                            e.preventDefault();
                            nudgeWidget(idx, 1);
                          }
                        }}
                        className="mt-0.5 p-1 -ml-1 sq-xs text-[#AEAEB2] hover:text-[#800020] hover:bg-[#F3E6D5]/70 cursor-grab active:cursor-grabbing shrink-0 transition-colors"
                      >
                        <GripVertical className="w-4 h-4" />
                      </button>

                      <span className="w-8 h-8 sq-sm bg-[#F3E6D5]/75 flex items-center justify-center shrink-0">
                        {widgetIcon(widget.kind)}
                      </span>

                      <div className="min-w-0 flex-1 pt-0.5">
                        <h2 className="text-[17px] font-semibold text-[#1D1D1F] leading-snug whitespace-normal break-words">
                          {widget.title}
                        </h2>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {widget.kind === 'recent-scripts' && (
                        <div
                          role="group"
                          aria-label="Recent scripts grid layout"
                          className="inline-flex items-center gap-0.5 p-0.5 sq-sm bg-[#F3E6D5]/75 border border-black/[0.06]"
                        >
                          <button
                            type="button"
                            onClick={() => setRecentViewMode(widget.id, 'poster')}
                            aria-pressed={recentViewMode === 'poster'}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[14px] font-medium transition-colors ${
                              recentViewMode === 'poster'
                                ? 'bg-white text-[#800020] shadow-2xs'
                                : 'text-[#6E6E73] hover:text-[#1D1D1F]'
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
                                : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                            }`}
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>Thumbnail</span>
                          </button>
                        </div>
                      )}

                      <div
                        className="relative"
                        ref={openMenuWidgetId === widget.id ? widgetMenuRef : undefined}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuWidgetId((cur) =>
                              cur === widget.id ? null : widget.id
                            )
                          }
                          aria-label={`Widget settings for ${widget.title}`}
                          aria-expanded={openMenuWidgetId === widget.id}
                          title="Widget options"
                          className={`p-1.5 sq-xs transition-colors ${
                            openMenuWidgetId === widget.id
                              ? 'bg-[#F3E6D5] text-[#800020]'
                              : 'text-[#86868B] hover:text-[#800020] hover:bg-[#F3E6D5]/70'
                          }`}
                        >
                          <SlidersHorizontal className="w-4 h-4" />
                        </button>

                        {openMenuWidgetId === widget.id && (
                          <div className="absolute right-0 top-full mt-1.5 w-48 sq-md bg-white border border-black/[0.08] shadow-xl p-1.5 z-30 animate-apple-popover space-y-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuWidgetId(null);
                                setConfiguringWidget({ ...widget });
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 sq-sm text-[14px] font-medium text-[#1D1D1F] hover:bg-[#F3E6D5]/70 transition-colors text-left"
                            >
                              <Settings2 className="w-4 h-4 text-[#800020] shrink-0" />
                              <span>Edit Widget</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => removeWidget(widget.id)}
                              className="w-full flex items-center gap-2.5 px-3 py-2 sq-sm text-[14px] font-medium text-[#800020] hover:bg-[#D45060]/12 transition-colors text-left"
                            >
                              <Trash2 className="w-4 h-4 shrink-0" />
                              <span>Hide / Remove</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Dedicated Sub-Row for Secondary Scope Metadata */}
                  <div className="mt-1 pl-[30px] text-[14px] text-[#86868B]">{scopeLabel}</div>
                </div>

                <div className="flex-1 flex flex-col">{renderWidgetBody(widget)}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Saved Templates Hub */}
      <section className="space-y-4 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 sq-md bg-white border border-black/[0.08] shadow-2xs flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-[#800020]" />
            </span>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-[22px] font-bold tracking-tight text-[#1D1D1F]">
                  Saved Templates
                </h2>
                <span className="px-2.5 py-0.5 sq-xs bg-[#F3E6D5] text-[#800020] text-[14px] font-semibold tabular-nums">
                  {templates.length}
                </span>
              </div>
              <p className="text-[14px] text-[#6E6E73]">
                Start new scripts from reusable structures or edit any saved template directly.
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Templates view layout"
            className="inline-flex items-center gap-1 p-1 sq-md bg-[#F3E6D5]/75 border border-black/[0.06]"
          >
            <button
              type="button"
              onClick={() => setTemplateViewMode('grid')}
              aria-pressed={templateViewMode === 'grid'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm text-[14px] font-medium transition-colors ${
                templateViewMode === 'grid'
                  ? 'bg-white text-[#800020] shadow-2xs'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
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
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <List className="w-4 h-4" />
              <span>List</span>
            </button>
          </div>
        </div>

        {templates.length === 0 ? (
          <div className="apple-card sq-lg p-12 text-center">
            <Sparkles className="w-9 h-9 text-[#AEAEB2] mx-auto mb-2.5" />
            <p className="text-[17px] font-semibold text-[#1D1D1F]">No saved templates yet</p>
            <p className="text-[14px] text-[#6E6E73] mt-1">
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
                          <span className="inline-flex items-center px-2.5 py-0.5 sq-xs bg-[#F3E6D5] text-[#800020] text-[14px] font-semibold">
                            #{tpl.keyword}
                          </span>
                          <span className="text-[14px] text-[#86868B]">{presetInfo.label}</span>
                        </div>
                        {previewLines.length > 0 && (
                          <div className="space-y-0.5 pt-0.5">
                            {previewLines.map((line, i) => (
                              <div
                                key={`${tpl.id}_line_${i}`}
                                className={`truncate ${
                                  i === 0
                                    ? 'text-[14.5px] font-semibold text-[#3A322C]'
                                    : 'text-[14px] text-[#6E6E73]'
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
                        <h3 className="text-[17px] font-semibold text-[#1D1D1F] leading-snug line-clamp-2">
                          {tpl.name}
                        </h3>
                        {previewId && (
                          <span className="px-2 py-0.5 sq-xs bg-[#F3E6D5] text-[#800020] text-[14px] font-semibold shrink-0">
                            #{tpl.keyword}
                          </span>
                        )}
                      </div>
                      <div className="text-[14px] text-[#6E6E73]">
                        {summarizeTemplateBlocks(tpl)}
                      </div>
                      <div className="text-[14px] text-[#86868B] tabular-nums">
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
                        className="inline-flex items-center gap-1.5 h-9 px-3 sq-sm bg-[#FFF9F2] hover:bg-[#F3E6D5] border border-[#E8DFD3] text-[#1D1D1F] text-[14px] font-medium whitespace-nowrap transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[#800020]" />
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
                        className="h-9 px-2.5 sq-sm text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F3E6D5]/70 text-[14px] font-medium transition-colors"
                      >
                        Rename
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeletingTemplate(tpl)}
                        title="Delete template"
                        aria-label={`Delete ${tpl.name}`}
                        className="h-9 w-9 inline-flex items-center justify-center sq-sm text-[#86868B] hover:text-[#D45060] hover:bg-[#D45060]/12 transition-colors"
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
                      <div className="w-24 aspect-video shrink-0 sq-sm overflow-hidden bg-black/[0.03] border border-black/[0.06]">
                        <MediaImage
                          mediaId={previewId}
                          alt={tpl.name}
                          variant="thumbnail"
                          fit="cover"
                          className="w-full h-full"
                        />
                      </div>
                    ) : (
                      <div className="w-12 h-12 shrink-0 sq-md bg-[#FFF9F2] border border-[#E8DFD3] flex items-center justify-center text-[#800020]">
                        <Sparkles className="w-5 h-5" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[16px] font-semibold text-[#1D1D1F] truncate">
                          {tpl.name}
                        </h3>
                        <span className="px-2 py-0.5 sq-xs bg-[#F3E6D5] text-[#800020] text-[14px] font-semibold">
                          #{tpl.keyword}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] text-[#6E6E73] tabular-nums">
                        <span>{summarizeTemplateBlocks(tpl)}</span>
                        <span>·</span>
                        <span className="text-[#86868B]">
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
                      className="inline-flex items-center gap-1.5 h-9 px-3 sq-sm bg-[#FFF9F2] hover:bg-[#F3E6D5] border border-[#E8DFD3] text-[#1D1D1F] text-[14px] font-medium whitespace-nowrap transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5 text-[#800020]" />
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
                      className="h-9 px-3 sq-sm text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F3E6D5]/70 text-[14px] font-medium whitespace-nowrap transition-colors"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingTemplate(tpl)}
                      aria-label={`Delete ${tpl.name}`}
                      className="h-9 w-9 inline-flex items-center justify-center sq-sm text-[#86868B] hover:text-[#D45060] hover:bg-[#D45060]/12 transition-colors"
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
                <Settings2 className="w-5 h-5 text-[#800020]" />
                <h3 className="text-[20px] font-bold text-[#1D1D1F]">
                  Configure Dashboard Widget
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfiguringWidget(null)}
                className="p-1.5 sq-xs hover:bg-black/[0.06] text-[#6E6E73]"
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
                className="inline-flex items-center gap-1.5 px-3 py-2 sq-sm text-[14px] font-medium text-[#800020] hover:bg-[#F3E6D5]/70"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restore Defaults</span>
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfiguringWidget(null)}
                  className="px-4 py-2 sq-sm text-[14px] font-medium text-[#6E6E73] hover:bg-[#F3E6D5]/70"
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
              <h3 className="text-[20px] font-bold text-[#1D1D1F]">
                {newScriptModal.templateId ? 'New Script from Template' : 'Create New Script'}
              </h3>
              <button
                type="button"
                onClick={() => setNewScriptModal(null)}
                className="p-1.5 sq-xs text-[#6E6E73] hover:bg-black/[0.06]"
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
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[#6E6E73] hover:bg-[#F3E6D5]/70"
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
              <h3 className="text-[20px] font-bold text-[#1D1D1F]">Rename Template</h3>
              <button
                type="button"
                onClick={() => setRenamingTemplate(null)}
                className="p-1.5 sq-xs text-[#6E6E73] hover:bg-black/[0.06]"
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
                <span className="text-[15px] font-bold text-[#800020] mr-1">#</span>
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
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[#6E6E73] hover:bg-[#F3E6D5]/70"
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
                <h3 className="text-[19px] font-bold text-[#1D1D1F]">Delete Saved Template?</h3>
                <p className="text-[14px] text-[#6E6E73] mt-1">
                  Scripts already created from{' '}
                  <strong className="text-[#1D1D1F]">{deletingTemplate.name}</strong> will stay
                  untouched.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeletingTemplate(null)}
                className="p-1.5 sq-xs text-[#6E6E73] hover:bg-[#F3E6D5]/70"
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
