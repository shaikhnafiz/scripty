import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Clock,
  FilePlus2,
  FileText,
  FolderKanban,
  History,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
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
import { SpaceAvatar } from './SpaceAvatar';

interface DashboardViewProps {
  scripts: ScriptMetadata[];
  spaces: Space[];
  archivedCount: number;
  widgets: DashboardWidget[];
  templates: ScriptTemplate[];
  onUpdateWidgets: (widgets: DashboardWidget[]) => void;
  onRestoreDefaultWidgets: () => void;
  onOpenScript: (scriptId: string) => void;
  onOpenSpace: (spaceId: string) => void;
  onOpenArchive: () => void;
  onCreateScript: (targetSpaceId?: string, dateOverride?: string, templateId?: string) => void;
  onEditTemplate: (templateId: string) => void;
  onRenameTemplate: (templateId: string, name: string, keyword: string) => void;
  onDeleteTemplate: (templateId: string) => void;
}

const PERMANENT_WIDGET_META: Record<
  WidgetKind,
  { defaultTitle: string; label: string; defaultSize: DashboardWidget['size']; supportsSpaceScope: boolean }
> = {
  'week-scripts': {
    defaultTitle: "This Week's Scripts",
    label: "This Week's Scripts",
    defaultSize: 'sm',
    supportsSpaceScope: true,
  },
  'month-scripts': {
    defaultTitle: "This Month's Scripts",
    label: "This Month's Scripts",
    defaultSize: 'sm',
    supportsSpaceScope: true,
  },
  'total-scripts': {
    defaultTitle: 'Total Scripts',
    label: 'Total Scripts Counter',
    defaultSize: 'sm',
    supportsSpaceScope: true,
  },
  'total-words': {
    defaultTitle: 'Total Words',
    label: 'Total Words Counter',
    defaultSize: 'sm',
    supportsSpaceScope: true,
  },
  'total-pages': {
    defaultTitle: 'Total Pages',
    label: 'Total Pages Counter',
    defaultSize: 'sm',
    supportsSpaceScope: true,
  },
  'total-runtime': {
    defaultTitle: 'Total Runtime',
    label: 'Total Runtime / Screen Time',
    defaultSize: 'sm',
    supportsSpaceScope: true,
  },
  'recent-scripts': {
    defaultTitle: 'Recent & Active Scripts',
    label: 'Recent & Active Scripts',
    defaultSize: 'lg',
    supportsSpaceScope: true,
  },
  'last-week-scripts': {
    defaultTitle: "Last Week's Scripts",
    label: "Last Week's Scripts",
    defaultSize: 'sm',
    supportsSpaceScope: true,
  },
  'spaces-overview': {
    defaultTitle: 'Spaces Overview',
    label: 'Spaces Overview',
    defaultSize: 'sm',
    supportsSpaceScope: false,
  },
  'archived-count': {
    defaultTitle: 'Archived Scripts',
    label: 'Archived Count',
    defaultSize: 'sm',
    supportsSpaceScope: false,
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

  const startOfLastWeek = new Date(startOfWeek);
  startOfLastWeek.setDate(startOfLastWeek.getDate() - 7);

  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);

  return {
    startOfWeekMs: startOfWeek.getTime(),
    startOfLastWeekMs: startOfLastWeek.getTime(),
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
  archivedCount,
  widgets,
  templates,
  onUpdateWidgets,
  onRestoreDefaultWidgets,
  onOpenScript,
  onOpenSpace,
  onOpenArchive,
  onCreateScript,
  onEditTemplate,
  onRenameTemplate,
  onDeleteTemplate,
}) => {
  const [configuringWidget, setConfiguringWidget] = useState<DashboardWidget | null>(null);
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
  const { startOfWeekMs, startOfLastWeekMs, startOfMonthMs } = useMemo(
    () => getTimeBoundaries(nowTs),
    [nowTs]
  );

  const moveWidget = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= widgets.length) return;
    const next = [...widgets];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onUpdateWidgets(next);
  };

  const removeWidget = (id: string) => {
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
      spaceId: meta.supportsSpaceScope ? configuringWidget.spaceId : 'all',
    };
    const exists = widgets.some((w) => w.id === normalized.id);
    if (exists) {
      onUpdateWidgets(widgets.map((w) => (w.id === normalized.id ? normalized : w)));
    } else {
      onUpdateWidgets([...widgets, normalized]);
    }
    setConfiguringWidget(null);
  };

  const openNewScriptFlow = (preselectedTemplateId = '') => {
    if (spaces.length === 0) return;
    setNewScriptModal({
      spaceId: spaces[0].id,
      templateId: preselectedTemplateId,
    });
  };

  const renderWidgetBody = (widget: DashboardWidget) => {
    const scopedScripts =
      widget.spaceId === 'all' ? scripts : scripts.filter((s) => s.spaceId === widget.spaceId);

    if (widget.kind === 'week-scripts') {
      const weekList = scopedScripts.filter((s) => getActivityTimestamp(s) >= startOfWeekMs);
      const weekWords = weekList.reduce((acc, s) => acc + s.wordCount, 0);
      const weekRuntime = weekList.reduce((acc, s) => acc + s.durationMinutes, 0);

      return (
        <div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[36px] font-bold tracking-tight text-[#800020] tabular-nums">
              {weekList.length}
            </span>
            <span className="text-[14px] text-[#6E6E73]">
              {weekList.length === 1 ? 'script' : 'scripts'} this week
            </span>
          </div>
          <div className="mt-2 text-[14px] text-[#86868B] tabular-nums">
            {weekWords.toLocaleString()} words · {formatFullDuration(weekRuntime)}
          </div>
        </div>
      );
    }

    if (widget.kind === 'month-scripts') {
      const monthList = scopedScripts.filter((s) => getActivityTimestamp(s) >= startOfMonthMs);
      const monthWords = monthList.reduce((acc, s) => acc + s.wordCount, 0);

      return (
        <div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[36px] font-bold tracking-tight text-[#1D1D1F] tabular-nums">
              {monthList.length}
            </span>
            <span className="text-[14px] text-[#6E6E73]">
              {monthList.length === 1 ? 'script' : 'scripts'} this month
            </span>
          </div>
          <div className="mt-2 text-[14px] text-[#86868B] tabular-nums">
            {monthWords.toLocaleString()} words written
          </div>
        </div>
      );
    }

    if (widget.kind === 'total-scripts') {
      return (
        <div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[36px] font-bold tracking-tight text-[#1D1D1F] tabular-nums">
              {scopedScripts.length}
            </span>
            <span className="text-[14px] text-[#6E6E73]">
              active {scopedScripts.length === 1 ? 'script' : 'scripts'}
            </span>
          </div>
          <div className="mt-2 text-[14px] text-[#86868B]">
            {widget.spaceId === 'all'
              ? `Across ${spaces.length} ${spaces.length === 1 ? 'space' : 'spaces'}`
              : `In ${spaceMap.get(widget.spaceId)?.name || 'Space'}`}
          </div>
        </div>
      );
    }

    if (widget.kind === 'total-words') {
      const totalWords = scopedScripts.reduce((acc, s) => acc + s.wordCount, 0);
      const avgWords =
        scopedScripts.length > 0 ? Math.round(totalWords / scopedScripts.length) : 0;

      return (
        <div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[36px] font-bold tracking-tight text-[#800020] tabular-nums">
              {totalWords.toLocaleString()}
            </span>
            <span className="text-[14px] text-[#6E6E73]">words</span>
          </div>
          <div className="mt-2 text-[14px] text-[#86868B] tabular-nums">
            ~{avgWords.toLocaleString()} words per script
          </div>
        </div>
      );
    }

    if (widget.kind === 'total-pages') {
      const rawPages = scopedScripts.reduce((acc, s) => acc + s.pageCount, 0);
      const roundedPages = Math.round(rawPages * 10) / 10;

      return (
        <div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[36px] font-bold tracking-tight text-[#1D1D1F] tabular-nums">
              {roundedPages.toLocaleString()}
            </span>
            <span className="text-[14px] text-[#6E6E73]">
              {roundedPages === 1 ? 'page' : 'pages'}
            </span>
          </div>
          <div className="mt-2 text-[14px] text-[#86868B]">Estimated at 250 words per page</div>
        </div>
      );
    }

    if (widget.kind === 'total-runtime') {
      const totalMinutes = scopedScripts.reduce((acc, s) => acc + s.durationMinutes, 0);

      return (
        <div>
          <div className="text-[30px] font-bold tracking-tight text-[#1D1D1F] tabular-nums leading-tight">
            {formatFullDuration(totalMinutes)}
          </div>
          <div className="mt-2 text-[14px] text-[#86868B]">
            Estimated spoken screen time
          </div>
        </div>
      );
    }

    if (widget.kind === 'last-week-scripts') {
      const lastWeekList = scopedScripts
        .filter((s) => {
          const ts = getActivityTimestamp(s);
          return ts >= startOfLastWeekMs && ts < startOfWeekMs;
        })
        .sort((a, b) => getActivityTimestamp(b) - getActivityTimestamp(a))
        .slice(0, 5);

      if (lastWeekList.length === 0) {
        return (
          <div className="py-6 text-center text-[14px] text-[#86868B]">
            No scripts updated during last week.
          </div>
        );
      }

      return (
        <div className="space-y-2">
          {lastWeekList.map((sc) => {
            const sp = spaceMap.get(sc.spaceId);
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => onOpenScript(sc.id)}
                className="w-full flex items-center justify-between gap-3 px-3 py-2.5 sq-sm bg-[#FFF9F2] hover:bg-[#F3E6D5]/75 border border-[#E8DFD3]/75 text-left transition-colors group"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[14.5px] font-semibold text-[#1D1D1F] truncate group-hover:text-[#800020] transition-colors">
                    {sc.title || 'Untitled Script'}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[14px] text-[#86868B] tabular-nums">
                    {sp && <span className="truncate max-w-[120px]">{sp.name}</span>}
                    {sp && <span>·</span>}
                    <span className="shrink-0">
                      {formatDateBadge(sc.updatedAt || sc.createdAt)}
                    </span>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#86868B] group-hover:text-[#800020] shrink-0 transition-colors" />
              </button>
            );
          })}
        </div>
      );
    }

    if (widget.kind === 'spaces-overview') {
      if (spaces.length === 0) {
        return (
          <div className="py-6 text-center text-[14px] text-[#86868B]">
            No Spaces created yet.
          </div>
        );
      }

      return (
        <div className="space-y-2 max-h-[260px] overflow-y-auto pr-0.5">
          {spaces.map((sp) => {
            const spScripts = scripts.filter((s) => s.spaceId === sp.id);
            const spWords = spScripts.reduce((acc, s) => acc + s.wordCount, 0);
            const spMinutes = spScripts.reduce((acc, s) => acc + s.durationMinutes, 0);

            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => onOpenSpace(sp.id)}
                className="w-full flex items-center justify-between gap-3 px-3 py-2 sq-sm bg-[#FFF9F2] hover:bg-[#F3E6D5]/75 border border-[#E8DFD3]/75 text-left transition-colors group"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <SpaceAvatar space={sp} sizeClassName="w-9 h-9" iconClassName="w-4 h-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[14.5px] font-semibold text-[#1D1D1F] truncate group-hover:text-[#800020] transition-colors">
                      {sp.name}
                    </div>
                    <div className="text-[14px] text-[#86868B] tabular-nums truncate">
                      {spWords.toLocaleString()} words · {formatFullDuration(spMinutes)}
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-0.5 sq-xs bg-white border border-black/[0.06] text-[14px] font-semibold text-[#800020] tabular-nums shrink-0">
                  {spScripts.length}
                </span>
              </button>
            );
          })}
        </div>
      );
    }

    if (widget.kind === 'archived-count') {
      return (
        <div className="flex flex-col justify-between h-full gap-4">
          <div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-[36px] font-bold tracking-tight text-[#1D1D1F] tabular-nums">
                {archivedCount}
              </span>
              <span className="text-[14px] text-[#6E6E73]">
                {archivedCount === 1 ? 'script in Archive' : 'scripts in Archive'}
              </span>
            </div>
            <div className="mt-2 text-[14px] text-[#86868B]">
              Recoverable until their auto-delete timer ends.
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenArchive}
            className="w-full inline-flex items-center justify-center gap-2 h-9 px-3.5 sq-sm bg-[#F3E6D5]/80 hover:bg-[#F3E6D5] text-[#800020] text-[14px] font-semibold transition-colors"
          >
            <Archive className="w-4 h-4 shrink-0" />
            <span>Open Archive</span>
          </button>
        </div>
      );
    }

    // 'recent-scripts' — Recent & Active Scripts
    const recentList = [...scopedScripts]
      .sort((a, b) => getActivityTimestamp(b) - getActivityTimestamp(a))
      .slice(0, 6);

    if (recentList.length === 0) {
      return (
        <div className="text-[14px] text-[#86868B] py-8 text-center">
          No scripts created yet. Click New Script to get started.
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {recentList.map((sc) => {
          const sp = spaceMap.get(sc.spaceId);
          const mediaId =
            sc.thumbnailMediaId || sc.firstInlineImageId || sc.posterMediaId;
          const variant =
            !sc.thumbnailMediaId && !sc.firstInlineImageId && sc.posterMediaId
              ? 'poster'
              : 'thumbnail';

          return (
            <button
              key={sc.id}
              type="button"
              onClick={() => onOpenScript(sc.id)}
              className="group flex items-stretch gap-3 p-2.5 sq-md bg-[#FFF9F2] hover:bg-[#F3E6D5]/65 border border-[#E8DFD3]/85 text-left transition-all cursor-pointer min-w-0"
            >
              <div className="w-24 aspect-video shrink-0 sq-sm overflow-hidden bg-black/[0.04] border border-black/[0.06] flex items-center justify-center">
                <MediaImage
                  mediaId={mediaId}
                  alt={sc.title || 'Script preview'}
                  variant={variant}
                  fit="cover"
                  fadedPlaceholder={!mediaId}
                  className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </div>

              <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                <div className="text-[15px] font-semibold text-[#1D1D1F] leading-snug line-clamp-2 group-hover:text-[#800020] transition-colors">
                  {sc.title || 'Untitled Script'}
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-[#6E6E73]">
                  {sp && (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 sq-xs bg-white border border-black/[0.06] text-[13.5px] font-medium text-[#3A3A3C] max-w-[130px] truncate">
                      <span
                        className="w-2 h-2 rounded-[3px] shrink-0"
                        style={{ backgroundColor: sp.color }}
                      />
                      <span className="truncate">{sp.name}</span>
                    </span>
                  )}
                  <span className="text-[#86868B] tabular-nums truncate">
                    Updated {formatRelativeUpdated(sc.updatedAt || sc.createdAt, nowTs)}
                  </span>
                </div>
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
      case 'last-week-scripts':
        return <History className="w-5 h-5 text-[#D45060] shrink-0" />;
      case 'spaces-overview':
        return <FolderKanban className="w-5 h-5 text-[#800020] shrink-0" />;
      case 'archived-count':
        return <Archive className="w-5 h-5 text-[#6E6E73] shrink-0" />;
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
              Writing continuity, permanent library counts, and saved templates.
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

            const meta = PERMANENT_WIDGET_META[widget.kind];
            const scopeLabel = meta.supportsSpaceScope
              ? widget.spaceId === 'all'
                ? 'All Spaces'
                : spaceMap.get(widget.spaceId)?.name || 'Space'
              : 'Workspace';

            return (
              <div key={widget.id} className={`apple-card sq-lg p-5 flex flex-col ${spanClass}`}>
                <div className="flex items-start justify-between gap-2.5 mb-3.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 sq-sm bg-[#F3E6D5]/75 flex items-center justify-center shrink-0">
                      {widgetIcon(widget.kind)}
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-[17px] font-semibold text-[#1D1D1F] truncate leading-snug">
                        {widget.title}
                      </h2>
                      <div className="text-[14px] text-[#86868B] truncate">{scopeLabel}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveWidget(idx, -1)}
                      disabled={idx === 0}
                      title="Move earlier"
                      className="p-1.5 sq-xs text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] disabled:opacity-30"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveWidget(idx, 1)}
                      disabled={idx === widgets.length - 1}
                      title="Move later"
                      className="p-1.5 sq-xs text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] disabled:opacity-30"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfiguringWidget({ ...widget })}
                      title="Configure widget"
                      className="p-1.5 sq-xs text-[#86868B] hover:text-[#800020] hover:bg-[#F3E6D5]/60"
                    >
                      <Settings2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeWidget(widget.id)}
                      title="Hide widget"
                      className="p-1.5 sq-xs text-[#86868B] hover:text-[#D45060] hover:bg-[#D45060]/12"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex-1">{renderWidgetBody(widget)}</div>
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
                    {/* Visual / Editorial Preview Header */}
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

                    {/* Template Info */}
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

                  {/* Card Actions */}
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

              {PERMANENT_WIDGET_META[configuringWidget.kind].supportsSpaceScope && (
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
              )}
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
