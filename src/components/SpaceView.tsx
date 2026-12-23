import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  BookOpen,
  Calendar as CalendarIcon,
  Camera,
  Clock,
  Columns2,
  EyeOff,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  MoveVertical,
  Plus,
  RectangleVertical,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { storageService } from '../services/storage/StorageService';
import { Tooltip } from './Tooltip';
import type {
  CardDisplayMode,
  InfoCellValue,
  InfoColumnDef,
  ScriptMetadata,
  Space,
  SpaceViewMode,
} from '../types/scripty';
import {
  createId,
  formatDateHeading,
  formatFullDuration,
  formatPropertyValueText,
  getInfoValueByColumnName,
  hasVisiblePropertyValue,
  normalizeProgressRatingValue,
  normalizeRatingValue,
  resolveColumnValue,
} from '../utils/metrics';
import { resolveOptionColor } from '../utils/optionColors';
import { renderSpaceIcon } from '../utils/spaceIcons';
import { AppleSelect } from './AppleDropdown';
import { MediaImage } from './MediaImage';
import { ProgressRing, YellowStarIcon } from './PropertyValueVisuals';

interface SpaceViewProps {
  space: Space;
  scripts: ScriptMetadata[];
  onUpdateSpace: (updated: Space) => void;
  onOpenScript: (scriptId: string) => void;
  onCreateScript: (spaceId: string, dateOverride?: string) => void;
  onImportDocx: (file: File, spaceId: string) => Promise<void> | void;
  onRequestArchiveScript: (script: ScriptMetadata) => void;
}

type TimelineGroupBy = 'date' | 'week' | 'month';

function getWeekBounds(dateStr: string): { key: string; label: string } {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return { key: dateStr, label: dateStr };
  const day = d.getDay();
  const start = new Date(d);
  start.setDate(d.getDate() - day);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const key = start.toISOString().slice(0, 10);
  const fmt = (dt: Date) =>
    dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return {
    key,
    label: `Week of ${fmt(start)} – ${fmt(end)}, ${end.getFullYear()}`,
  };
}

function getMonthGroup(dateStr: string): { key: string; label: string } {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return { key: dateStr, label: dateStr };
  const key = dateStr.slice(0, 7);
  const label = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return { key, label };
}

function renderCellBadge(
  val: InfoCellValue | undefined,
  col?: InfoColumnDef,
  options?: { isCard?: boolean }
) {
  const isCard = Boolean(options?.isCard);

  if (col?.type === 'progress') {
    const prog = normalizeProgressRatingValue(val, 10);
    if (!prog) return <span className="text-[var(--sc-muted-soft)] text-[14px]">—</span>;
    const ringColor = col.ringColor || col.accentColor;
    if (isCard) {
      return (
        <span className="inline-flex items-center justify-center align-middle">
          <ProgressRing
            value={prog.value}
            max={prog.max}
            size={32}
            color={ringColor}
            showValue
          />
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-[13.5px] font-medium tabular-nums text-[var(--sc-text-secondary)]">
        <ProgressRing value={prog.value} max={prog.max} size={16} color={ringColor} />
        <span>
          {prog.value}/{prog.max}
        </span>
      </span>
    );
  }

  if (col?.type === 'rating') {
    const rat = normalizeRatingValue(val);
    if (rat === null) return <span className="text-[var(--sc-muted-soft)] text-[14px]">—</span>;
    const starColor = col.starColor || col.accentColor;
    const chipPreset = col.chipColor ? resolveOptionColor(col.chipColor, 'amber') : null;
    return (
      <span
        className="inline-flex items-center gap-1.5 min-h-7 px-2.5 py-0.5 sq-xs border text-[13.5px] font-medium tabular-nums"
        style={
          chipPreset
            ? {
                backgroundColor: chipPreset.bg,
                borderColor: `${chipPreset.dot}38`,
                color: chipPreset.text,
              }
            : {
                backgroundColor: 'var(--sc-hover-neutral)',
                borderColor: 'transparent',
                color: 'var(--sc-text-secondary)',
              }
        }
      >
        <YellowStarIcon size={13} color={starColor} />
        <span>{isCard ? `${col.name}: ${rat}` : rat}</span>
      </span>
    );
  }

  if (val === undefined || val === null || val === '') {
    return <span className="text-[var(--sc-muted-soft)] text-[14px]">—</span>;
  }
  if (typeof val === 'boolean') {
    return (
      <span
        className={`inline-flex items-center min-h-7 px-2.5 py-0.5 sq-xs text-[14px] font-medium ${
          val ? 'bg-[var(--sc-success-bg)] text-[var(--sc-success-text)]' : 'bg-[var(--sc-hover-neutral)] text-[var(--sc-muted)]'
        }`}
      >
        {isCard && col ? `${col.name}: ` : ''}
        {val ? 'Yes' : 'No'}
      </span>
    );
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return <span className="text-[var(--sc-muted-soft)] text-[14px]">—</span>;
    return (
      <div className="inline-flex flex-wrap gap-1.5">
        {val.map((item) => {
          const preset = resolveOptionColor(col?.optionColors?.[item], 'indigo');
          return (
            <span
              key={item}
              className="inline-flex items-center min-h-7 px-2.5 py-0.5 sq-xs text-[14px] font-medium"
              style={{ backgroundColor: preset.bg, color: preset.text }}
            >
              {item}
            </span>
          );
        })}
      </div>
    );
  }
  if (typeof val === 'object') {
    const text = formatPropertyValueText(val, col);
    return (
      <span className="inline-flex items-center min-h-7 px-2.5 py-0.5 sq-xs bg-[var(--sc-hover-neutral)] text-[var(--sc-text-secondary)] text-[14px] font-medium tabular-nums">
        {text || '—'}
      </span>
    );
  }
  if (col?.type === 'dropdown') {
    const preset = resolveOptionColor(col?.optionColors?.[String(val)], 'blue');
    return (
      <span
        className="inline-flex items-center min-h-7 px-2.5 py-0.5 sq-xs text-[14px] font-medium"
        style={{ backgroundColor: preset.bg, color: preset.text }}
      >
        {val}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center min-h-7 px-2.5 py-0.5 sq-xs bg-[var(--sc-hover-neutral)] text-[var(--sc-text-secondary)] text-[14px] font-medium">
      {isCard && col && col.type === 'number' ? `${col.name}: ${String(val)}` : String(val)}
    </span>
  );
}

export const SpaceView: React.FC<SpaceViewProps> = ({
  space,
  scripts,
  onUpdateSpace,
  onOpenScript,
  onCreateScript,
  onImportDocx,
  onRequestArchiveScript,
}) => {
  const [importingDocx, setImportingDocx] = useState(false);
  const docxImportInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [dpUrl, setDpUrl] = useState<string | null>(null);
  const [dpImgFailed, setDpImgFailed] = useState(false);
  const [timelineGroupBy, setTimelineGroupBy] = useState<TimelineGroupBy>('date');
  const [repositioningCover, setRepositioningCover] = useState(false);
  const [draftCoverY, setDraftCoverY] = useState<number>(space.coverPositionY ?? 50);
  const [viewSettingsOpen, setViewSettingsOpen] = useState(false);

  const coverInputRef = useRef<HTMLInputElement>(null);
  const dpInputRef = useRef<HTMLInputElement>(null);
  const coverContainerRef = useRef<HTMLDivElement>(null);
  const viewSettingsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!viewSettingsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (viewSettingsRef.current && viewSettingsRef.current.contains(target)) {
        return;
      }
      if (target instanceof Element && target.closest('[data-apple-dropdown-portal="true"]')) {
        return;
      }
      setViewSettingsOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setViewSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [viewSettingsOpen]);

  useEffect(() => {
    let mounted = true;
    if (space.coverMediaId) {
      storageService.getMediaUrl(space.coverMediaId).then((u) => {
        if (mounted) setCoverUrl(u);
      });
    }
    if (space.dpMediaId) {
      storageService.getMediaUrl(space.dpMediaId).then((u) => {
        if (mounted) {
          setDpImgFailed(false);
          setDpUrl(u);
        }
      });
    }
    return () => {
      mounted = false;
    };
  }, [space.coverMediaId, space.dpMediaId]);

  const resolvedCoverUrl = space.coverMediaId ? coverUrl : null;
  const resolvedDpUrl = (space.dpMediaId ? dpUrl : null) || space.imageDataUrl || null;

  const handleUploadBranding = async (file: File, kind: 'cover' | 'dp') => {
    const mediaId = createId('spc');
    const ext = file.name.split('.').pop() || 'png';
    await storageService.saveMedia(mediaId, file, `media/${mediaId}.${ext}`);
    if (kind === 'cover') {
      onUpdateSpace({ ...space, coverMediaId: mediaId });
    } else {
      setDpImgFailed(false);
      onUpdateSpace({ ...space, dpMediaId: mediaId, iconType: 'image' });
    }
  };

  const aggregatedColumns = useMemo(() => {
    const map = new Map<string, InfoColumnDef>();
    for (const s of scripts) {
      if (!s.infoTable) continue;
      for (const col of s.infoTable.columns) {
        const key = col.name.trim().toLowerCase();
        if (!map.has(key)) {
          map.set(key, col);
        }
      }
    }
    return Array.from(map.values());
  }, [scripts]);

  const filteredAndSortedScripts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = scripts.filter((s) => {
      if (!q) return true;
      if (s.title.toLowerCase().includes(q)) return true;
      if (s.infoTable) {
        for (const col of s.infoTable.columns) {
          const val = resolveColumnValue(s.infoTable, col);
          if (formatPropertyValueText(val, col).toLowerCase().includes(q)) return true;
        }
      }
      return false;
    });

    const sortBy = space.sortBy || 'date-desc';
    return [...filtered].sort((a, b) => {
      if (sortBy === 'date-desc') return b.date.localeCompare(a.date);
      if (sortBy === 'date-asc') return a.date.localeCompare(b.date);
      if (sortBy === 'updated-desc') return b.updatedAt.localeCompare(a.updatedAt);
      if (sortBy === 'title-asc') return a.title.localeCompare(b.title);
      if (sortBy.startsWith('col:')) {
        const colName = sortBy.slice(4);
        const colA = a.infoTable?.columns.find(
          (c) => c.name.trim().toLowerCase() === colName.trim().toLowerCase()
        );
        const colB = b.infoTable?.columns.find(
          (c) => c.name.trim().toLowerCase() === colName.trim().toLowerCase()
        );
        const va = formatPropertyValueText(getInfoValueByColumnName(a.infoTable, colName), colA);
        const vb = formatPropertyValueText(getInfoValueByColumnName(b.infoTable, colName), colB);
        return va.localeCompare(vb);
      }
      return 0;
    });
  }, [scripts, search, space.sortBy]);

  const timelineGroups = useMemo(() => {
    const sortedByDate = [...filteredAndSortedScripts].sort((a, b) =>
      b.date.localeCompare(a.date)
    );
    const map = new Map<string, { label: string; defaultDate: string; items: ScriptMetadata[] }>();

    for (const sc of sortedByDate) {
      let key = sc.date;
      let label = formatDateHeading(sc.date);

      if (timelineGroupBy === 'week') {
        const wk = getWeekBounds(sc.date);
        key = wk.key;
        label = wk.label;
      } else if (timelineGroupBy === 'month') {
        const mo = getMonthGroup(sc.date);
        key = mo.key;
        label = mo.label;
      }

      const existing = map.get(key);
      if (existing) {
        existing.items.push(sc);
      } else {
        map.set(key, { label, defaultDate: sc.date, items: [sc] });
      }
    }

    return Array.from(map.entries()).map(([key, group]) => ({ key, ...group }));
  }, [filteredAndSortedScripts, timelineGroupBy]);

  const setViewMode = (viewMode: SpaceViewMode) => onUpdateSpace({ ...space, viewMode });
  const setDisplayMode = (displayMode: CardDisplayMode) =>
    onUpdateSpace({ ...space, displayMode });

  const renderCardBadges = (script: ScriptMetadata) => {
    const cols = script.infoTable?.columns || [];
    const visibleItems = cols
      .map((col) => ({
        col,
        val: resolveColumnValue(script.infoTable, col),
      }))
      .filter(({ col, val }) => hasVisiblePropertyValue(val, col));
    if (visibleItems.length === 0) return null;
    return (
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {visibleItems.map(({ col, val }) => {
          const tip =
            col.type === 'progress'
              ? `${col.name}: ${formatPropertyValueText(val, col)}`
              : col.name;
          return (
            <Tooltip key={col.id} content={tip} side="top">
              <span className="max-w-full">{renderCellBadge(val, col, { isCard: true })}</span>
            </Tooltip>
          );
        })}
      </div>
    );
  };

  return (
    <div className="h-full overflow-y-auto">
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadBranding(f, 'cover');
          e.target.value = '';
        }}
      />
      <input
        ref={dpInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadBranding(f, 'dp');
          e.target.value = '';
        }}
      />

      {/* Tall Space Cover Photo Banner (with Reposition Cover support) */}
      <div
        ref={coverContainerRef}
        onMouseDown={(e) => {
          if (!repositioningCover || !resolvedCoverUrl) return;
          e.preventDefault();
          const startClientY = e.clientY;
          const startPos = draftCoverY;
          const boxHeight = coverContainerRef.current?.clientHeight || 280;

          const onMove = (moveEvent: MouseEvent) => {
            const deltaY = moveEvent.clientY - startClientY;
            const deltaPct = (deltaY / boxHeight) * 100;
            const nextPos = Math.max(0, Math.min(100, Math.round(startPos - deltaPct)));
            setDraftCoverY(nextPos);
          };
          const onUp = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
          };
          document.addEventListener('mousemove', onMove);
          document.addEventListener('mouseup', onUp);
        }}
        className={`relative h-64 sm:h-72 w-full overflow-hidden group border-b border-[var(--sc-border-neutral)] ${
          repositioningCover ? 'cursor-ns-resize select-none' : ''
        }`}
      >
        {resolvedCoverUrl ? (
          <img
            src={resolvedCoverUrl}
            alt={space.name}
            draggable={false}
            style={{
              objectPosition: `50% ${repositioningCover ? draftCoverY : (space.coverPositionY ?? 50)}%`,
            }}
            className="w-full h-full object-cover"
          />
        ) : (
          <div
            className="w-full h-full"
            style={{
              background: `linear-gradient(135deg, ${space.color}24 0%, var(--sc-inset) 100%)`,
            }}
          />
        )}

        {repositioningCover ? (
          <div className="absolute top-4 right-5 flex items-center gap-2 px-3.5 py-2 sq-md bg-black/65 backdrop-blur-md text-white text-[14px] font-medium shadow-md">
            <MoveVertical className="w-4 h-4 opacity-85" />
            <span>Drag vertically</span>
            <button
              type="button"
              onClick={() => {
                onUpdateSpace({ ...space, coverPositionY: draftCoverY });
                setRepositioningCover(false);
              }}
              className="ml-2 px-3 py-1 sq-xs bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftCoverY(space.coverPositionY ?? 50);
                setRepositioningCover(false);
              }}
              className="px-2.5 py-1 sq-xs bg-white/15 hover:bg-white/25 text-white text-[14px]"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="absolute top-4 right-5 flex items-center gap-2 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity duration-200">
            {resolvedCoverUrl && (
              <button
                type="button"
                onClick={() => {
                  setDraftCoverY(space.coverPositionY ?? 50);
                  setRepositioningCover(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 sq-sm bg-black/55 backdrop-blur-md text-white text-[14px] font-medium hover:bg-black/75 transition-all shadow-sm"
              >
                <MoveVertical className="w-4 h-4" />
                <span>Reposition Cover</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => coverInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 sq-sm bg-black/55 backdrop-blur-md text-white text-[14px] font-medium hover:bg-black/75 transition-all shadow-sm"
            >
              <Camera className="w-4 h-4" />
              <span>{resolvedCoverUrl ? 'Change Cover' : 'Add Cover Photo'}</span>
            </button>
          </div>
        )}
      </div>

      <div className="max-w-[1440px] mx-auto px-6 sm:px-8 lg:px-10 pb-10">
        {/* Space DP (130x130) + Title Header + Search + Icon-Only View Button & New Script */}
        <div className="mt-5 sm:mt-6 mb-7 flex flex-wrap items-center justify-between gap-4 relative z-20">
          <div className="flex items-center gap-5">
            <Tooltip content="Change Space DP" side="bottom">
              <button
                onClick={() => dpInputRef.current?.click()}
                aria-label="Change Space DP"
                className="relative -mt-14 sm:-mt-16 w-[130px] h-[130px] sq-avatar bg-[var(--sc-surface)] shadow-[0_12px_32px_rgba(0,0,0,0.22)] border-4 border-[var(--sc-bg)] ring-1 ring-[var(--sc-border)] overflow-hidden group shrink-0 flex items-center justify-center"
              >
              {resolvedDpUrl && !dpImgFailed ? (
                <img
                  src={resolvedDpUrl}
                  alt={`${space.name} DP`}
                  onError={() => setDpImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                renderSpaceIcon(space.iconName || space.icon, 'w-12 h-12', space.color)
              )}
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                <Camera className="w-6 h-6" />
              </div>
            </button>
            </Tooltip>

            <div>
              <h1 className="text-[32px] font-bold tracking-tight text-[var(--sc-text)] leading-tight">
                {space.name}
              </h1>
              <div className="mt-0.5 text-[14px] text-[var(--sc-muted)] font-medium tabular-nums">
                {scripts.length} {scripts.length === 1 ? 'script' : 'scripts'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Search Bar in Main Action Bar */}
            <div className="relative w-48 sm:w-56 md:w-64">
              <Search className="w-4 h-4 text-[var(--sc-muted-soft)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={`Search in ${space.name}`}
                className="peer w-full h-11 pl-10 pr-8 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] shadow-2xs text-[14px] text-[var(--sc-text)] text-ellipsis overflow-hidden whitespace-nowrap outline-none focus:border-[var(--sc-accent-soft)]/60 focus:ring-2 focus:ring-[var(--sc-accent-soft)]/20 transition-all"
              />
              {!search && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute left-10 right-3.5 top-1/2 -translate-y-1/2 truncate text-[14px] text-[var(--sc-muted-soft)] peer-focus:opacity-65 transition-opacity"
                >
                  Search in {space.name}
                </span>
              )}
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 sq-xs text-[var(--sc-muted-soft)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)]/70"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Icon-Only View & Display Options Trigger */}
            <div ref={viewSettingsRef} className="relative">
              <Tooltip content="View and display options" side="bottom">
                <button
                  type="button"
                  onClick={() => setViewSettingsOpen((v) => !v)}
                  aria-label="View and display options"
                  className={`inline-flex items-center justify-center w-11 h-11 sq-sm border transition-all ${
                  viewSettingsOpen
                    ? 'bg-[var(--sc-surface)] border-[var(--sc-accent)]/45 text-[var(--sc-accent)] shadow-sm ring-2 ring-[var(--sc-accent-soft)]/20'
                    : 'bg-[var(--sc-surface)] border-[var(--sc-border-neutral)] text-[var(--sc-text)] shadow-xs hover:border-[var(--sc-accent-soft)]/45'
                }`}
              >
                <SlidersHorizontal className="w-5 h-5" />
              </button>
              </Tooltip>

              {viewSettingsOpen && (
                <div className="absolute right-0 top-full mt-2 w-84 apple-popover p-4 z-50 animate-apple-popover space-y-4">
                  {/* View Mode */}
                  <div>
                    <div className="text-[13px] font-semibold uppercase tracking-wider text-[var(--sc-muted-soft)] mb-1.5">
                      View Mode
                    </div>
                    <div className="grid grid-cols-3 gap-1 p-1 sq-sm bg-[var(--sc-inset)]/80">
                      {(
                        [
                          { id: 'gallery', label: 'Gallery', Icon: LayoutGrid },
                          { id: 'calendar', label: 'Calendar', Icon: CalendarIcon },
                          { id: 'table', label: 'Table', Icon: Table2 },
                        ] as const
                      ).map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setViewMode(id)}
                          className={`inline-flex items-center justify-center gap-1.5 h-9 sq-xs text-[14px] font-medium transition-all ${
                            space.viewMode === id
                              ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-sm'
                              : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Sort Order or Timeline Grouping */}
                  {space.viewMode !== 'calendar' ? (
                    <div>
                      <div className="text-[13px] font-semibold uppercase tracking-wider text-[var(--sc-muted-soft)] mb-1.5">
                        Sort By
                      </div>
                      <AppleSelect
                        ariaLabel="Sort By"
                        leadingIcon={<ArrowUpDown className="w-4 h-4" />}
                        triggerClassName="py-2 h-10 bg-[var(--sc-inset)]/55"
                        value={space.sortBy || 'date-desc'}
                        onChange={(val) => onUpdateSpace({ ...space, sortBy: val })}
                        options={[
                          { value: 'date-desc', label: 'Date (Newest)' },
                          { value: 'date-asc', label: 'Date (Oldest)' },
                          { value: 'updated-desc', label: 'Recently Updated' },
                          { value: 'title-asc', label: 'Title (A–Z)' },
                          ...aggregatedColumns.map((col) => ({
                            value: `col:${col.name}`,
                            label: `InfoTable: ${col.name}`,
                          })),
                        ]}
                      />
                    </div>
                  ) : (
                    <div>
                      <div className="text-[13px] font-semibold uppercase tracking-wider text-[var(--sc-muted-soft)] mb-1.5">
                        Group Timeline By
                      </div>
                      <div className="grid grid-cols-3 gap-1 p-1 sq-sm bg-[var(--sc-inset)]/80">
                        {(
                          [
                            { id: 'date', label: 'Date' },
                            { id: 'week', label: 'Week' },
                            { id: 'month', label: 'Month' },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setTimelineGroupBy(tab.id)}
                            className={`h-9 sq-xs text-[14px] font-medium transition-all ${
                              timelineGroupBy === tab.id
                                ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-sm'
                                : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Card Visual Mode (Gallery) */}
                  {space.viewMode === 'gallery' && (
                    <div>
                      <div className="text-[13px] font-semibold uppercase tracking-wider text-[var(--sc-muted-soft)] mb-1.5">
                        Card Visuals
                      </div>
                      <div className="grid grid-cols-4 gap-1 p-1 sq-sm bg-[var(--sc-inset)]/80">
                        {(
                          [
                            { id: 'thumbnail', label: 'Thumb', Icon: ImageIcon },
                            { id: 'poster', label: 'Poster', Icon: RectangleVertical },
                            { id: 'both', label: 'Both', Icon: Columns2 },
                            { id: 'hidden', label: 'Hide', Icon: EyeOff },
                          ] as const
                        ).map(({ id, label, Icon }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setDisplayMode(id)}
                            className={`flex flex-col items-center justify-center gap-1 py-2 sq-xs text-[14px] font-medium transition-all ${
                              space.displayMode === id
                                ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-sm'
                                : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                            <span>{label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <input
              ref={docxImportInputRef}
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setImportingDocx(true);
                void Promise.resolve(onImportDocx(file, space.id)).finally(() =>
                  setImportingDocx(false)
                );
              }}
            />

            <Tooltip content="Import Word document (.docx)" side="bottom">
              <button
                type="button"
                disabled={importingDocx}
                onClick={() => docxImportInputRef.current?.click()}
                className="inline-flex items-center gap-2 h-11 px-4 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] hover:border-[var(--sc-border-strong)] text-[var(--sc-text)] text-[14px] font-semibold shadow-2xs whitespace-nowrap disabled:opacity-50 transition-all shrink-0"
              >
                <Upload className="w-[17px] h-[17px] text-[#78716C] shrink-0" strokeWidth={2} />
                <span>{importingDocx ? 'Importing...' : 'Import'}</span>
              </button>
            </Tooltip>

            <button
              onClick={() => onCreateScript(space.id)}
              className="inline-flex items-center gap-2 h-11 px-5 sq-sm bg-[var(--sc-accent-cta)] text-white text-[14px] font-semibold shadow-sm hover:bg-[var(--sc-accent-cta-hover)] transition-all shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>New Script</span>
            </button>
          </div>
        </div>

        {/* VIEW 1: LARGE THUMBNAIL GALLERY VIEW */}
        {space.viewMode === 'gallery' && (
          <>
            {filteredAndSortedScripts.length === 0 ? (
              <div className="apple-card sq-lg p-14 text-center">
                <p className="text-[17px] font-semibold text-[var(--sc-text)]">No scripts found</p>
                <p className="text-[14px] text-[var(--sc-muted)] mt-1">
                  Click New Script to start writing in {space.name}.
                </p>
              </div>
            ) : (
              <div
                className={`grid items-stretch ${
                  (space.displayMode || '').toLowerCase().trim() === 'poster' ||
                  (space.displayMode || '').toLowerCase().trim() === 'poster-only'
                    ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4'
                    : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5'
                }`}
              >
                {filteredAndSortedScripts.map((script) => {
                  const rawMode = (space.displayMode || 'both').toLowerCase().trim();
                  const gridMode: CardDisplayMode =
                    rawMode === 'poster' || rawMode === 'poster-only'
                      ? 'poster'
                      : rawMode === 'thumbnail' || rawMode === 'thumb'
                        ? 'thumbnail'
                        : rawMode === 'hidden' || rawMode === 'hide'
                          ? 'hidden'
                          : 'both';
                  const thumbSlotId =
                    script.thumbnailMediaId || script.firstInlineImageId;
                  const posterSlotId = script.posterMediaId;

                  // UNIFIED VERTICAL POSTER-FIRST CARD FOR "POSTER ONLY" MODE
                  // Tighter rounded-[10px] radius + full stats labels with icons
                  if (gridMode === 'poster') {
                    return (
                      <div
                        key={script.id}
                        onClick={() => onOpenScript(script.id)}
                        className="apple-card sq-lg flex flex-col h-auto min-h-full cursor-pointer group min-w-0"
                      >
                        {/* Large Top 2:3 Movie Poster */}
                        <div className="w-full aspect-[2/3] shrink-0 overflow-hidden rounded-t-[20px] bg-[var(--sc-inset-soft)] border-b border-[var(--sc-border-neutral)] flex items-center justify-center">
                          <MediaImage
                            mediaId={posterSlotId}
                            alt={script.title || 'Poster'}
                            variant="poster"
                            fit="cover"
                            fadedPlaceholder={!posterSlotId}
                            className="w-full h-full"
                          />
                        </div>

                        {/* Matched-Width Compact Bottom Info Card Surface */}
                        <div className="flex-1 flex flex-col justify-start p-3.5 bg-[var(--sc-surface)] rounded-b-[20px] min-w-0">
                          <h3 className="text-[15.5px] font-semibold text-[var(--sc-text)] leading-snug line-clamp-2 group-hover:text-[var(--sc-accent)] transition-colors">
                            {script.title || 'Untitled Script'}
                          </h3>

                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <span className="text-[14px] text-[var(--sc-muted-soft)] tabular-nums truncate">
                              {script.date}
                            </span>
                            <Tooltip content="Move to Archive" side="top">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRequestArchiveScript(script);
                                }}
                                aria-label={`Archive ${script.title || 'Untitled Script'}`}
                                className="p-1 -mr-1 sq-xs text-[var(--sc-muted-soft)] opacity-55 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 hover:text-[var(--sc-accent)] hover:bg-[var(--sc-accent-tint)] transition-all shrink-0"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </Tooltip>
                          </div>

                          {renderCardBadges(script)}
                        </div>
                      </div>
                    );
                  }

                  // BIG VISUALS + COMPACT INFO CARD (Thumbnail / Both / Hidden)
                  return (
                    <div
                      key={script.id}
                      onClick={() => onOpenScript(script.id)}
                      className="apple-card sq-lg cursor-pointer flex flex-col h-auto min-h-full group min-w-0"
                    >
                      {gridMode !== 'hidden' && (
                        <div className="w-full overflow-hidden rounded-t-[20px]">
                          {gridMode === 'thumbnail' && (
                            <div className="w-full aspect-video bg-[var(--sc-inset-soft)] border-b border-[var(--sc-border-neutral)] flex items-center justify-center">
                              <MediaImage
                                mediaId={thumbSlotId}
                                alt={script.title || 'Thumbnail'}
                                variant="thumbnail"
                                fit="contain"
                                fadedPlaceholder={!thumbSlotId}
                                className="w-full h-full"
                              />
                            </div>
                          )}

                          {gridMode === 'both' && (
                            <div className="flex items-stretch gap-2 p-2.5 pb-0">
                              <div
                                className="min-w-0 aspect-video sq-md overflow-hidden bg-[var(--sc-inset-soft)] border border-[var(--sc-border-neutral)] flex items-center justify-center"
                                style={{ flex: '1.7778 1 0%' }}
                              >
                                <MediaImage
                                  mediaId={thumbSlotId}
                                  alt="Thumbnail"
                                  variant="thumbnail"
                                  fit="contain"
                                  fadedPlaceholder={!thumbSlotId}
                                  className="w-full h-full"
                                />
                              </div>
                              <div
                                className="min-w-0 aspect-[9/16] sq-md overflow-hidden bg-[var(--sc-inset-soft)] border border-[var(--sc-border-neutral)] flex items-center justify-center"
                                style={{ flex: '0.5625 1 0%' }}
                              >
                                <MediaImage
                                  mediaId={posterSlotId}
                                  alt="Poster"
                                  variant="poster"
                                  fit="contain"
                                  fadedPlaceholder={!posterSlotId}
                                  className="w-full h-full"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Compact Info Area */}
                      <div className="p-4 flex-1 flex flex-col justify-between">
                        <div>
                          <h3 className="text-[16px] font-semibold text-[var(--sc-text)] leading-snug whitespace-normal break-words group-hover:text-[var(--sc-accent)] transition-colors">
                            {script.title || 'Untitled Script'}
                          </h3>

                          <div className="mt-1 text-[14px] text-[var(--sc-muted-soft)]">{script.date}</div>

                          {renderCardBadges(script)}
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-[var(--sc-border-neutral)] flex items-end justify-between gap-2 text-[14px] text-[var(--sc-muted)] tabular-nums">
                          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 min-w-0">
                            <span className="inline-flex items-center gap-1.5">
                              <FileText className="w-4 h-4 text-[var(--sc-muted-soft)]" />
                              <span>{script.wordCount} words</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <BookOpen className="w-4 h-4 text-[var(--sc-muted-soft)]" />
                              <span>
                                {script.pageCount} {script.pageCount === 1 ? 'page' : 'pages'}
                              </span>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="w-4 h-4 text-[var(--sc-muted-soft)]" />
                              <span>{formatFullDuration(script.durationMinutes)}</span>
                            </span>
                          </div>

                          <Tooltip content="Move to Archive" side="top">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRequestArchiveScript(script);
                              }}
                              aria-label={`Archive ${script.title || 'Untitled Script'}`}
                              className="p-1.5 -mr-1 -mb-1 sq-xs text-[var(--sc-muted-soft)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-accent-tint)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 transition-all shrink-0"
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
            )}
          </>
        )}

        {/* VIEW 2: VERTICAL TIMELINE CALENDAR VIEW (DATE / WEEK / MONTH) */}
        {space.viewMode === 'calendar' && (
          <div className="space-y-6">
            {timelineGroups.length === 0 ? (
              <div className="apple-card sq-lg p-14 text-center">
                <p className="text-[17px] font-semibold text-[var(--sc-text)]">No scripts in timeline</p>
              </div>
            ) : (
              timelineGroups.map((group) => (
                <div key={group.key} className="relative pl-6 border-l-2 border-[var(--sc-border-neutral)]">
                  <span
                    className="absolute -left-[7px] top-1.5 w-3 h-3 sq-xs border-2 border-[var(--sc-bg)] shadow-xs"
                    style={{ backgroundColor: space.color }}
                  />

                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-[18px] font-bold text-[var(--sc-text)]">{group.label}</h2>
                      <span className="px-2.5 py-0.5 sq-xs bg-[var(--sc-inset)] text-[14px] font-medium text-[var(--sc-muted)]">
                        {group.items.length}
                      </span>
                    </div>
                    <button
                      onClick={() => onCreateScript(space.id, group.defaultDate)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] hover:border-[var(--sc-accent-soft)]/50 text-[14px] font-medium text-[var(--sc-accent)]"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {group.items.map((sc) => {
                      const previewId =
                        sc.thumbnailMediaId || sc.posterMediaId || sc.firstInlineImageId;
                      return (
                        <div
                          key={sc.id}
                          onClick={() => onOpenScript(sc.id)}
                          className="apple-card sq-lg p-4 cursor-pointer flex flex-wrap sm:flex-nowrap items-center gap-4 group"
                        >
                          <div className="w-28 h-16 sq-sm overflow-hidden bg-[var(--sc-inset-soft)] border border-[var(--sc-border-neutral)] shrink-0 flex items-center justify-center">
                            <MediaImage
                              mediaId={previewId}
                              alt={sc.title || 'Preview'}
                              variant="thumbnail"
                              fit="contain"
                              className="w-full h-full"
                            />
                          </div>

                          <div className="flex-1 min-w-0">
                            <h3 className="text-[16px] font-semibold text-[var(--sc-text)] whitespace-normal break-words group-hover:text-[var(--sc-accent)] transition-colors">
                              {sc.title || 'Untitled Script'}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-3 text-[14px] text-[var(--sc-muted)]">
                              <span>{sc.date}</span>
                              <span className="inline-flex items-center gap-1">
                                <FileText className="w-4 h-4 text-[var(--sc-muted-soft)]" />
                                {sc.wordCount} words
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <BookOpen className="w-4 h-4 text-[var(--sc-muted-soft)]" />
                                {sc.pageCount} {sc.pageCount === 1 ? 'page' : 'pages'}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-4 h-4 text-[var(--sc-muted-soft)]" />
                                {formatFullDuration(sc.durationMinutes)}
                              </span>
                            </div>
                            {renderCardBadges(sc)}
                          </div>

                          <Tooltip content="Move to Archive" side="top">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRequestArchiveScript(sc);
                              }}
                              aria-label={`Archive ${sc.title || 'Untitled Script'}`}
                              className="p-2 sq-xs text-[var(--sc-muted-soft)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-accent-tint)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 transition-all shrink-0 self-end sm:self-center"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </Tooltip>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* VIEW 3: DATABASE TABLE VIEW */}
        {space.viewMode === 'table' && (
          <div className="apple-card sq-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--sc-inset)]/75 border-b border-[var(--sc-border-neutral)] text-[14px] font-semibold uppercase tracking-wider text-[var(--sc-muted)]">
                    <th className="py-3.5 px-4">Script</th>
                    <th className="py-3.5 px-4">Date</th>
                    {aggregatedColumns.map((col) => (
                      <th key={col.id} className="py-3.5 px-4">
                        {col.name}
                      </th>
                    ))}
                    <th className="py-3.5 px-4">Words</th>
                    <th className="py-3.5 px-4">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sc-border-neutral)] text-[14px]">
                  {filteredAndSortedScripts.map((script) => (
                    <tr
                      key={script.id}
                      onClick={() => onOpenScript(script.id)}
                      className="hover:bg-[var(--sc-accent-tint)] cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4 font-semibold text-[var(--sc-text)]">
                        <div className="flex items-center gap-3">
                          <div className="w-14 h-9 rounded-lg overflow-hidden shrink-0 bg-[var(--sc-inset-soft)] border border-[var(--sc-border-neutral)] flex items-center justify-center">
                            <MediaImage
                              mediaId={
                                script.thumbnailMediaId ||
                                script.posterMediaId ||
                                script.firstInlineImageId
                              }
                              alt={script.title || 'Script'}
                              variant="thumbnail"
                              fit="contain"
                              className="w-full h-full"
                            />
                          </div>
                          <span className="line-clamp-1">
                            {script.title || 'Untitled Script'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-[var(--sc-muted)] tabular-nums whitespace-nowrap">
                        {script.date}
                      </td>
                      {aggregatedColumns.map((col) => {
                        const val = getInfoValueByColumnName(script.infoTable, col.name);
                        const actualCol =
                          script.infoTable?.columns.find(
                            (c) => c.name.trim().toLowerCase() === col.name.trim().toLowerCase()
                          ) || col;
                        return (
                          <td key={col.id} className="py-3.5 px-4 whitespace-nowrap">
                            {renderCellBadge(val, actualCol)}
                          </td>
                        );
                      })}
                      <td className="py-3.5 px-4 text-[var(--sc-muted)] tabular-nums">
                        {script.wordCount}
                      </td>
                      <td className="py-3.5 px-4 text-[var(--sc-muted)] tabular-nums">
                        {formatFullDuration(script.durationMinutes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
