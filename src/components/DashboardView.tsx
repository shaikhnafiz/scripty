import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Flame,
  ListFilter,
  Plus,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DashboardWidget,
  InfoColumnDef,
  ScriptMetadata,
  Space,
  WidgetKind,
} from '../types/scripty';
import { createId, getInfoValueByColumnName } from '../utils/metrics';
import { AppleSelect } from './AppleDropdown';
import { MediaImage } from './MediaImage';
import { ScriptyLogo } from './ScriptyLogo';

interface DashboardViewProps {
  scripts: ScriptMetadata[];
  spaces: Space[];
  widgets: DashboardWidget[];
  onUpdateWidgets: (widgets: DashboardWidget[]) => void;
  onOpenScript: (scriptId: string) => void;
  onNewScript: () => void;
}

const BAR_COLORS = [
  'bg-[#800020]',
  'bg-[#D45060]',
  'bg-[#A62639]',
  'bg-[#C47C83]',
  'bg-[#5C0018]',
  'bg-[#E2858E]',
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  scripts,
  spaces,
  widgets,
  onUpdateWidgets,
  onOpenScript,
  onNewScript,
}) => {
  const [configuringWidget, setConfiguringWidget] = useState<DashboardWidget | null>(null);
  const [nowTs] = useState(() => Date.now());

  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);

  const getColumnsForSpace = (spaceId: string): InfoColumnDef[] => {
    const relevant =
      spaceId === 'all' ? scripts : scripts.filter((s) => s.spaceId === spaceId);
    const map = new Map<string, InfoColumnDef>();
    for (const s of relevant) {
      if (!s.infoTable) continue;
      for (const col of s.infoTable.columns) {
        const key = col.name.trim().toLowerCase();
        if (!map.has(key)) map.set(key, col);
      }
    }
    return Array.from(map.values());
  };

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
    const defaultSpace = spaces[0]?.id || 'all';
    const cols = getColumnsForSpace(defaultSpace);
    setConfiguringWidget({
      id: createId('wgt'),
      title: 'New Analytics Block',
      kind: 'breakdown',
      spaceId: defaultSpace,
      columnName: cols[0]?.name || 'Status',
      matchValue: '',
      size: 'md',
    });
  };

  const saveConfiguredWidget = () => {
    if (!configuringWidget) return;
    const exists = widgets.some((w) => w.id === configuringWidget.id);
    if (exists) {
      onUpdateWidgets(
        widgets.map((w) => (w.id === configuringWidget.id ? configuringWidget : w))
      );
    } else {
      onUpdateWidgets([...widgets, configuringWidget]);
    }
    setConfiguringWidget(null);
  };

  const renderWidgetBody = (widget: DashboardWidget) => {
    const scopedScripts =
      widget.spaceId === 'all'
        ? scripts
        : scripts.filter((s) => s.spaceId === widget.spaceId);

    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

    if (widget.kind === 'weekly-activity') {
      const count = scopedScripts.filter((s) => {
        const dTime = new Date(s.date + 'T00:00:00').getTime();
        const uTime = new Date(s.updatedAt).getTime();
        return nowTs - dTime <= sevenDaysMs || nowTs - uTime <= sevenDaysMs;
      }).length;
      const totalWords = scopedScripts.reduce((acc, s) => acc + s.wordCount, 0);

      return (
        <div>
          <div className="flex items-baseline gap-3">
            <span className="text-[36px] font-bold tracking-tight text-[#1D1D1F] tabular-nums">
              {count}
            </span>
            <span className="text-[14px] text-[#6E6E73]">scripts this week</span>
          </div>
          <div className="mt-2 text-[14px] text-[#86868B]">
            {totalWords.toLocaleString()} total words across {scopedScripts.length} scripts
          </div>
        </div>
      );
    }

    if (widget.kind === 'monthly-done') {
      const colName = widget.columnName || 'Status';
      const targetVal = (widget.matchValue || 'Completed').trim().toLowerCase();
      const count = scopedScripts.filter((s) => {
        const in30 =
          nowTs - new Date(s.updatedAt).getTime() <= thirtyDaysMs ||
          nowTs - new Date(s.date + 'T00:00:00').getTime() <= thirtyDaysMs;
        if (!in30) return false;
        const val = getInfoValueByColumnName(s.infoTable, colName);
        if (typeof val === 'boolean') return val === true;
        if (Array.isArray(val)) return val.some((v) => v.toLowerCase() === targetVal);
        return String(val ?? '').toLowerCase() === targetVal;
      }).length;

      return (
        <div>
          <div className="flex items-baseline gap-3">
            <span className="text-[36px] font-bold tracking-tight text-[#800020] tabular-nums">
              {count}
            </span>
            <span className="text-[14px] text-[#6E6E73]">last 30 days</span>
          </div>
          <div className="mt-2 text-[14px] text-[#86868B]">
            Matching <strong>{colName}</strong> = {widget.matchValue || 'Completed'}
          </div>
        </div>
      );
    }

    if (widget.kind === 'checkbox-progress') {
      const colName = widget.columnName || 'Uploaded';
      const checkedCount = scopedScripts.filter(
        (s) => getInfoValueByColumnName(s.infoTable, colName) === true
      ).length;
      const pct = scopedScripts.length
        ? Math.round((checkedCount / scopedScripts.length) * 100)
        : 0;

      return (
        <div>
          <div className="flex items-baseline justify-between mb-2">
            <span className="text-[32px] font-bold tracking-tight text-[#800020] tabular-nums">
              {pct}%
            </span>
            <span className="text-[14px] text-[#6E6E73] tabular-nums">
              {checkedCount} / {scopedScripts.length} checked
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-[#F3E6D5] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#800020] transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      );
    }

    if (widget.kind === 'breakdown') {
      const colName = widget.columnName || 'Genre';
      const counts = new Map<string, number>();

      for (const s of scopedScripts) {
        const val = getInfoValueByColumnName(s.infoTable, colName);
        if (val === undefined || val === '') continue;
        if (Array.isArray(val)) {
          for (const item of val) {
            counts.set(item, (counts.get(item) || 0) + 1);
          }
        } else if (typeof val === 'boolean') {
          const label = val ? 'Yes' : 'No';
          counts.set(label, (counts.get(label) || 0) + 1);
        } else {
          counts.set(String(val), (counts.get(String(val)) || 0) + 1);
        }
      }

      const entries = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
      const total = entries.reduce((acc, [, c]) => acc + c, 0);

      if (entries.length === 0) {
        return (
          <div className="text-[14px] text-[#86868B] py-6 text-center">
            No values recorded for "{colName}" yet.
          </div>
        );
      }

      return (
        <div className="space-y-3">
          {entries.map(([label, count], idx) => {
            const pct = total ? Math.round((count / total) * 100) : 0;
            return (
              <div key={label}>
                <div className="flex items-center justify-between text-[14px] mb-1">
                  <span className="font-medium text-[#1D1D1F]">{label}</span>
                  <span className="text-[#6E6E73] tabular-nums">
                    {count} ({pct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#F3E6D5] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${BAR_COLORS[idx % BAR_COLORS.length]} transition-all duration-500`}
                    style={{ width: `${Math.max(8, pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    let list = [...scopedScripts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (widget.columnName && widget.matchValue?.trim()) {
      const target = widget.matchValue.trim().toLowerCase();
      list = list.filter((s) => {
        const val = getInfoValueByColumnName(s.infoTable, widget.columnName!);
        if (Array.isArray(val)) return val.some((v) => v.toLowerCase().includes(target));
        return String(val ?? '').toLowerCase().includes(target);
      });
    }

    const bentoItems = list.slice(0, 6);

    if (bentoItems.length === 0) {
      return (
        <div className="text-[14px] text-[#86868B] py-8 text-center">
          No scripts match this filter yet.
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 auto-rows-[190px] sm:auto-rows-[220px] grid-flow-dense">
        {bentoItems.map((sc, idx) => {
          const sp = spaceMap.get(sc.spaceId);
          const hasPoster = Boolean(sc.posterMediaId);
          const hasThumb = Boolean(sc.thumbnailMediaId || sc.firstInlineImageId);
          const isVerticalTile = idx > 0 && hasPoster && !hasThumb;
          const isFeaturedHero = idx === 0 && bentoItems.length >= 3;
          const isWideSecondary = idx === 5 && bentoItems.length === 6;

          const tileSpanClass = isFeaturedHero
            ? 'sm:col-span-2 lg:col-span-2 lg:row-span-2'
            : isVerticalTile
              ? 'lg:row-span-2'
              : isWideSecondary
                ? 'sm:col-span-2 lg:col-span-2'
                : '';

          const mediaId = isVerticalTile
            ? sc.posterMediaId
            : sc.thumbnailMediaId || sc.firstInlineImageId || sc.posterMediaId;
          const variant = isVerticalTile ? 'poster' : 'thumbnail';

          return (
            <button
              key={sc.id}
              type="button"
              onClick={() => onOpenScript(sc.id)}
              aria-label={sc.title || 'Untitled Script'}
              className={`group relative sq-lg overflow-hidden border border-black/[0.08] bg-black/[0.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D45060] cursor-pointer ${tileSpanClass}`}
            >
              {/* Full-Bleed Visual Only by Default */}
              <MediaImage
                mediaId={mediaId}
                alt={sc.title || 'Script preview'}
                variant={variant}
                fit="cover"
                fadedPlaceholder={!mediaId}
                className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
              />

              {/* Hover / Focus Scrim Overlay */}
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-200 bg-gradient-to-t from-black/85 via-black/35 to-transparent flex flex-col justify-end p-4 text-left pointer-events-none">
                <div
                  className={`${
                    isFeaturedHero ? 'text-[19px]' : 'text-[16px]'
                  } font-semibold text-white leading-snug line-clamp-2 drop-shadow-xs`}
                >
                  {sc.title || 'Untitled Script'}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[14px] text-white/90 tabular-nums">
                  {sp && (
                    <span className="inline-flex items-center h-6 px-2.5 sq-xs bg-white/20 backdrop-blur-sm text-white font-medium">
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
  };

  const widgetIcon = (kind: WidgetKind) => {
    switch (kind) {
      case 'weekly-activity':
        return <Flame className="w-6 h-6 text-[#D45060] shrink-0" />;
      case 'monthly-done':
        return <CheckCircle2 className="w-6 h-6 text-[#800020] shrink-0" />;
      case 'checkbox-progress':
        return <CheckSquare className="w-6 h-6 text-[#800020] shrink-0" />;
      case 'breakdown':
        return <BarChart3 className="w-6 h-6 text-[#D45060] shrink-0" />;
      case 'script-list':
        return <Calendar className="w-6 h-6 text-[#800020] shrink-0" />;
    }
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-7 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-3.5">
          <ScriptyLogo className="w-10 h-10" />
          <div>
            <h1 className="text-[32px] font-bold tracking-tight text-[#1D1D1F] leading-tight">
              Dashboard
            </h1>
            <p className="text-[15px] text-[#6E6E73] mt-0.5">
              Modular analytics powered by each Space’s <code className="px-1.5 py-0.5 rounded bg-[#F3E6D5]/80 text-[#800020]">/infotable</code> properties.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={openAddWidget}
            className="inline-flex items-center gap-2 px-4 py-2.5 sq-sm bg-white border border-black/[0.09] hover:border-[#D45060]/50 text-[#1D1D1F] text-[14px] font-semibold shadow-xs transition-all"
          >
            <Plus className="w-4 h-4 text-[#800020]" />
            <span>Add Widget</span>
          </button>

          <button
            onClick={onNewScript}
            className="inline-flex items-center gap-2 px-5 py-2.5 sq-sm bg-[#800020] text-white text-[14px] font-semibold shadow-sm hover:bg-[#D45060] transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>New Script</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {widgets.map((widget, idx) => {
          const spanClass =
            widget.size === 'lg'
              ? 'lg:col-span-12'
              : widget.size === 'md'
                ? 'lg:col-span-6'
                : 'lg:col-span-4';

          const sourceName =
            widget.spaceId === 'all'
              ? 'All Spaces'
              : spaceMap.get(widget.spaceId)?.name || 'Space';

          return (
            <div key={widget.id} className={`apple-card sq-lg p-6 flex flex-col ${spanClass}`}>
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-center gap-3 min-w-0">
                  {widgetIcon(widget.kind)}
                  <div className="min-w-0">
                    <h2 className="text-[18px] font-semibold text-[#1D1D1F] truncate">
                      {widget.title}
                    </h2>
                    <div className="text-[14px] text-[#86868B] truncate">
                      Source: {sourceName}
                      {widget.columnName ? ` · ${widget.columnName}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => moveWidget(idx, -1)}
                    disabled={idx === 0}
                    title="Move earlier"
                    className="p-1.5 sq-xs text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] disabled:opacity-30"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => moveWidget(idx, 1)}
                    disabled={idx === widgets.length - 1}
                    title="Move later"
                    className="p-1.5 sq-xs text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] disabled:opacity-30"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setConfiguringWidget({ ...widget })}
                    title="Configure data source"
                    className="p-1.5 sq-xs text-[#86868B] hover:text-[#800020] hover:bg-[#F3E6D5]/60"
                  >
                    <Settings2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => removeWidget(widget.id)}
                    title="Remove widget"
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

      {configuringWidget && (
        <div className="fixed inset-0 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-lg sq-lg bg-white p-6 shadow-2xl border border-black/[0.08] animate-fade-up">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <ListFilter className="w-5 h-5 text-[#800020]" />
                <h3 className="text-[20px] font-bold text-[#1D1D1F]">
                  Configure Dashboard Widget
                </h3>
              </div>
              <button
                onClick={() => setConfiguringWidget(null)}
                className="p-1.5 sq-xs hover:bg-black/[0.06] text-[#6E6E73]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-[14px]">
              <div>
                <label className="block text-[13px] font-semibold uppercase tracking-wide text-[#86868B] mb-1">
                  Widget Title
                </label>
                <input
                  value={configuringWidget.title}
                  onChange={(e) =>
                    setConfiguringWidget({ ...configuringWidget, title: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 sq-sm bg-[#F3E6D5]/55 border border-black/[0.06] outline-none focus:bg-white focus:ring-2 focus:ring-[#D45060]/30"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] font-semibold uppercase tracking-wide text-[#86868B] mb-1">
                    Widget Type
                  </label>
                  <AppleSelect
                    ariaLabel="Widget Type"
                    value={configuringWidget.kind}
                    onChange={(val) =>
                      setConfiguringWidget({
                        ...configuringWidget,
                        kind: val as WidgetKind,
                      })
                    }
                    options={[
                      { value: 'breakdown', label: 'Column Breakdown Chart' },
                      { value: 'weekly-activity', label: '7-Day Activity Count' },
                      { value: 'monthly-done', label: '30-Day Completion Count' },
                      { value: 'checkbox-progress', label: 'Checkbox Progress %' },
                      { value: 'script-list', label: 'Filtered Script List' },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[13px] font-semibold uppercase tracking-wide text-[#86868B] mb-1">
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] font-semibold uppercase tracking-wide text-[#86868B] mb-1">
                    Data Source (Space)
                  </label>
                  <AppleSelect
                    ariaLabel="Data Source (Space)"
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

                {configuringWidget.kind !== 'weekly-activity' && (
                  <div>
                    <label className="block text-[13px] font-semibold uppercase tracking-wide text-[#86868B] mb-1">
                      /infotable Column
                    </label>
                    <AppleSelect
                      ariaLabel="/infotable Column"
                      value={configuringWidget.columnName || ''}
                      onChange={(val) =>
                        setConfiguringWidget({
                          ...configuringWidget,
                          columnName: val,
                        })
                      }
                      options={[
                        { value: '', label: 'Any / None' },
                        ...getColumnsForSpace(configuringWidget.spaceId).map((col) => ({
                          value: col.name,
                          label: col.name,
                          hint: col.type,
                        })),
                      ]}
                    />
                  </div>
                )}
              </div>

              {(configuringWidget.kind === 'monthly-done' ||
                configuringWidget.kind === 'script-list') && (
                <div>
                  <label className="block text-[13px] font-semibold uppercase tracking-wide text-[#86868B] mb-1">
                    Match Value (Optional filter)
                  </label>
                  <input
                    value={configuringWidget.matchValue || ''}
                    onChange={(e) =>
                      setConfiguringWidget({
                        ...configuringWidget,
                        matchValue: e.target.value,
                      })
                    }
                    placeholder="e.g. Completed, Thriller, YouTube..."
                    className="w-full px-3.5 py-2.5 sq-sm bg-[#F3E6D5]/55 border border-black/[0.06] outline-none focus:bg-white focus:ring-2 focus:ring-[#D45060]/30"
                  />
                </div>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                onClick={() => setConfiguringWidget(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[#6E6E73] hover:bg-[#F3E6D5]/70"
              >
                Cancel
              </button>
              <button
                onClick={saveConfiguredWidget}
                className="px-5 py-2 sq-sm bg-[#800020] text-white text-[14px] font-semibold hover:bg-[#D45060] transition-colors"
              >
                Save Widget
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
