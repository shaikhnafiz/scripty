import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Calendar as CalendarIcon,
  Camera,
  Check,
  Clock,
  Columns2,
  EyeOff,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  Plus,
  RectangleVertical,
  Search,
  Table2,
  Trash2,
} from 'lucide-react';
import { storageService } from '../services/storage/StorageService';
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
  formatDuration,
  getInfoValueByColumnName,
} from '../utils/metrics';
import { resolveOptionColor } from '../utils/optionColors';
import { renderSpaceIcon } from '../utils/spaceIcons';
import { MediaImage } from './MediaImage';

interface SpaceViewProps {
  space: Space;
  scripts: ScriptMetadata[];
  onUpdateSpace: (updated: Space) => void;
  onOpenScript: (scriptId: string) => void;
  onCreateScript: (spaceId: string, dateOverride?: string) => void;
  onDeleteScript: (scriptId: string) => void;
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

function renderCellBadge(val: InfoCellValue | undefined, col?: InfoColumnDef) {
  if (val === undefined || val === '') {
    return <span className="text-[#AEAEB2]">—</span>;
  }
  if (typeof val === 'boolean') {
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-medium ${
          val ? 'bg-[#34C759]/15 text-[#248A3D]' : 'bg-black/[0.05] text-[#6E6E73]'
        }`}
      >
        {val && <Check className="w-3 h-3" />}
        {val ? 'Yes' : 'No'}
      </span>
    );
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return <span className="text-[#AEAEB2]">—</span>;
    return (
      <div className="flex flex-wrap gap-1">
        {val.map((item) => {
          const preset = resolveOptionColor(col?.optionColors?.[item], 'indigo');
          return (
            <span
              key={item}
              className="px-2 py-0.5 rounded-md text-[11.5px] font-medium"
              style={{ backgroundColor: preset.bg, color: preset.text }}
            >
              {item}
            </span>
          );
        })}
      </div>
    );
  }
  if (col?.type === 'dropdown') {
    const preset = resolveOptionColor(col?.optionColors?.[String(val)], 'blue');
    return (
      <span
        className="px-2 py-0.5 rounded-md text-[11.5px] font-medium"
        style={{ backgroundColor: preset.bg, color: preset.text }}
      >
        {val}
      </span>
    );
  }
  return <span className="text-[12.5px] text-[#3A3A3C]">{val}</span>;
}

export const SpaceView: React.FC<SpaceViewProps> = ({
  space,
  scripts,
  onUpdateSpace,
  onOpenScript,
  onCreateScript,
  onDeleteScript,
}) => {
  const [search, setSearch] = useState('');
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [dpUrl, setDpUrl] = useState<string | null>(null);
  const [timelineGroupBy, setTimelineGroupBy] = useState<TimelineGroupBy>('date');

  const coverInputRef = useRef<HTMLInputElement>(null);
  const dpInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let mounted = true;
    if (space.coverMediaId) {
      storageService.getMediaUrl(space.coverMediaId).then((u) => {
        if (mounted) setCoverUrl(u);
      });
    }
    if (space.dpMediaId) {
      storageService.getMediaUrl(space.dpMediaId).then((u) => {
        if (mounted) setDpUrl(u);
      });
    }
    return () => {
      mounted = false;
    };
  }, [space.coverMediaId, space.dpMediaId]);

  const resolvedCoverUrl = space.coverMediaId ? coverUrl : null;
  const resolvedDpUrl = space.dpMediaId ? dpUrl : null;

  const handleUploadBranding = async (file: File, kind: 'cover' | 'dp') => {
    const mediaId = createId('spc');
    const ext = file.name.split('.').pop() || 'png';
    await storageService.saveMedia(mediaId, file, `media/${mediaId}.${ext}`);
    if (kind === 'cover') {
      onUpdateSpace({ ...space, coverMediaId: mediaId });
    } else {
      onUpdateSpace({ ...space, dpMediaId: mediaId });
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
        for (const val of Object.values(s.infoTable.values)) {
          if (String(val).toLowerCase().includes(q)) return true;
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
        const va = String(getInfoValueByColumnName(a.infoTable, colName) ?? '');
        const vb = String(getInfoValueByColumnName(b.infoTable, colName) ?? '');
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
    const cols = script.infoTable?.columns.slice(0, 4) || [];
    const vals = script.infoTable?.values || {};
    const visibleBadges = cols.filter((col) => {
      const val = vals[col.id];
      if (val === undefined || val === '' || val === false) return false;
      if (Array.isArray(val) && val.length === 0) return false;
      return true;
    });
    if (visibleBadges.length === 0) return null;
    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {visibleBadges.map((col) => (
          <span key={col.id} title={col.name}>
            {renderCellBadge(vals[col.id], col)}
          </span>
        ))}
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

      {/* Tall Space Cover Photo Banner (reveals more artwork) */}
      <div className="relative h-64 sm:h-72 w-full overflow-hidden group border-b border-black/[0.06]">
        {resolvedCoverUrl ? (
          <img src={resolvedCoverUrl} alt={space.name} className="w-full h-full object-cover" />
        ) : (
          <div
            className="w-full h-full"
            style={{
              background: `linear-gradient(135deg, ${space.color}2E 0%, ${space.color}12 50%, #E5E5EA 100%)`,
            }}
          />
        )}

        <button
          onClick={() => coverInputRef.current?.click()}
          className="absolute top-4 right-5 inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-black/50 backdrop-blur-md text-white text-[13px] font-medium opacity-80 group-hover:opacity-100 hover:bg-black/70 transition-all shadow-sm"
        >
          <Camera className="w-4 h-4" />
          <span>{resolvedCoverUrl ? 'Change Cover' : 'Add Cover Photo'}</span>
        </button>
      </div>

      <div className="max-w-7xl mx-auto px-6 sm:px-10 pb-14">
        {/* Space DP + Title Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 -mt-10 mb-7 relative z-10">
          <div className="flex items-end gap-4">
            <button
              onClick={() => dpInputRef.current?.click()}
              title="Change Space DP"
              className="relative w-22 h-22 rounded-full bg-white shadow-lg border-4 border-white overflow-hidden group shrink-0 flex items-center justify-center"
            >
              {resolvedDpUrl ? (
                <img
                  src={resolvedDpUrl}
                  alt={`${space.name} DP`}
                  className="w-full h-full object-cover"
                />
              ) : (
                renderSpaceIcon(space.icon, 'w-9 h-9', space.color)
              )}
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                <Camera className="w-5 h-5" />
              </div>
            </button>

            <div className="pb-1">
              <div className="flex items-center gap-3">
                <h1 className="text-[32px] font-bold tracking-tight text-[#1D1D1F] leading-tight">
                  {space.name}
                </h1>
                <span className="px-3 py-1 rounded-full text-[13px] font-medium bg-black/[0.06] text-[#6E6E73]">
                  {scripts.length} scripts
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={() => onCreateScript(space.id)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#007AFF] text-white text-[14.5px] font-semibold shadow-sm hover:bg-[#0066D6] transition-all"
          >
            <Plus className="w-5 h-5" />
            <span>New Script</span>
          </button>
        </div>

        {/* View Switcher + Sort + Visual Mode Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-7">
          <div className="inline-flex items-center p-1 rounded-2xl bg-black/[0.05] border border-black/[0.05]">
            <button
              onClick={() => setViewMode('gallery')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[13.5px] font-medium transition-all ${
                space.viewMode === 'gallery'
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              <span>Gallery</span>
            </button>
            <button
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[13.5px] font-medium transition-all ${
                space.viewMode === 'calendar'
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <CalendarIcon className="w-4 h-4" />
              <span>Calendar</span>
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[13.5px] font-medium transition-all ${
                space.viewMode === 'table'
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <Table2 className="w-4 h-4" />
              <span>Table</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 flex-1 justify-end">
            <div className="relative min-w-[200px] max-w-xs flex-1">
              <Search className="w-4 h-4 text-[#86868B] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search in ${space.name}...`}
                className="w-full pl-10 pr-3.5 py-2 rounded-2xl bg-white/95 border border-black/[0.08] text-[14px] outline-none focus:border-[#007AFF]/50"
              />
            </div>

            {space.viewMode !== 'calendar' && (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-white/95 border border-black/[0.08]">
                <ArrowUpDown className="w-4 h-4 text-[#6E6E73]" />
                <select
                  value={space.sortBy || 'date-desc'}
                  onChange={(e) => onUpdateSpace({ ...space, sortBy: e.target.value })}
                  className="text-[13.5px] text-[#1D1D1F] bg-transparent outline-none"
                >
                  <option value="date-desc">Date (Newest)</option>
                  <option value="date-asc">Date (Oldest)</option>
                  <option value="updated-desc">Recently Updated</option>
                  <option value="title-asc">Title (A–Z)</option>
                  {aggregatedColumns.map((col) => (
                    <option key={col.id} value={`col:${col.name}`}>
                      InfoTable: {col.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {space.viewMode === 'gallery' && (
              <div className="inline-flex items-center p-1 rounded-2xl bg-black/[0.05] border border-black/[0.05]">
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
                    onClick={() => setDisplayMode(id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] font-medium transition-all ${
                      space.displayMode === id
                        ? 'bg-white text-[#1D1D1F] shadow-sm'
                        : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}
              </div>
            )}

            {space.viewMode === 'calendar' && (
              <div className="inline-flex items-center p-1 rounded-2xl bg-black/[0.05] border border-black/[0.05]">
                {(
                  [
                    { id: 'date', label: 'Date' },
                    { id: 'week', label: 'Week' },
                    { id: 'month', label: 'Month' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setTimelineGroupBy(tab.id)}
                    className={`px-3.5 py-1.5 rounded-xl text-[13px] font-medium transition-all ${
                      timelineGroupBy === tab.id
                        ? 'bg-white text-[#1D1D1F] shadow-sm'
                        : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* VIEW 1: LARGE THUMBNAIL GALLERY VIEW */}
        {space.viewMode === 'gallery' && (
          <>
            {filteredAndSortedScripts.length === 0 ? (
              <div className="apple-card rounded-3xl p-14 text-center">
                <p className="text-[17px] font-semibold text-[#1D1D1F]">No scripts found</p>
                <p className="text-[14px] text-[#6E6E73] mt-1">
                  Click New Script to start writing in {space.name}.
                </p>
              </div>
            ) : (
              <div
                className={`grid gap-6 ${
                  space.displayMode === 'poster'
                    ? 'grid-cols-1 lg:grid-cols-2'
                    : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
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

                  // HORIZONTAL SPLIT CARD FOR "POSTER ONLY" MODE
                  // Strictly 9:16 vertical Reel cover ratio with zero cropping and NO thumbnail fallback
                  if (gridMode === 'poster') {
                    return (
                      <div
                        key={script.id}
                        onClick={() => onOpenScript(script.id)}
                        className="apple-card rounded-3xl overflow-hidden cursor-pointer flex flex-row items-stretch group"
                      >
                        {/* Left: Exact 9:16 vertical poster slot with explicit non-collapsing dimensions */}
                        <div className="shrink-0 w-[160px] sm:w-[180px] min-h-[284px] aspect-[9/16] overflow-hidden bg-black/[0.03] flex items-center justify-center">
                          <MediaImage
                            mediaId={posterSlotId}
                            alt={script.title || 'Poster'}
                            variant="poster"
                            fit="contain"
                            fadedPlaceholder={!posterSlotId}
                            className="w-full h-full"
                          />
                        </div>

                        {/* Right: Details panel matching exact 9:16 poster height */}
                        <div className="flex-1 p-5 flex flex-col justify-between min-w-0">
                          <div className="min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-[18px] font-semibold text-[#1D1D1F] leading-snug whitespace-normal break-words group-hover:text-[#007AFF] transition-colors">
                                {script.title || 'Untitled Script'}
                              </h3>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteScript(script.id);
                                }}
                                title="Delete script"
                                className="p-1.5 rounded-xl text-[#86868B] hover:text-[#FF3B30] hover:bg-[#FF3B30]/10 opacity-0 group-hover:opacity-100 transition-all shrink-0"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>

                            <div className="mt-1.5 text-[12.5px] text-[#86868B]">{script.date}</div>

                            {renderCardBadges(script)}
                          </div>

                          <div className="pt-3 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[#6E6E73] tabular-nums">
                            <span className="inline-flex items-center gap-1.5">
                              <FileText className="w-3.5 h-3.5" />
                              {script.wordCount}w · {script.pageCount}p
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5" />
                              {formatDuration(script.durationMinutes)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  // BIG VISUALS + COMPACT INFO CARD (Thumbnail / Both / Hidden)
                  return (
                    <div
                      key={script.id}
                      onClick={() => onOpenScript(script.id)}
                      className="apple-card rounded-3xl overflow-hidden cursor-pointer flex flex-col group"
                    >
                      {gridMode !== 'hidden' && (
                        <div className="w-full overflow-hidden">
                          {gridMode === 'thumbnail' && (
                            <div className="w-full aspect-video bg-black/[0.03] border-b border-black/[0.05] flex items-center justify-center">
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
                                className="min-w-0 aspect-video rounded-2xl overflow-hidden bg-black/[0.03] border border-black/[0.06] flex items-center justify-center"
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
                                className="min-w-0 aspect-[9/16] rounded-2xl overflow-hidden bg-black/[0.03] border border-black/[0.06] flex items-center justify-center"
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
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-[16px] font-semibold text-[#1D1D1F] leading-snug whitespace-normal break-words group-hover:text-[#007AFF] transition-colors">
                              {script.title || 'Untitled Script'}
                            </h3>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteScript(script.id);
                              }}
                              title="Delete script"
                              className="p-1 rounded-lg text-[#86868B] hover:text-[#FF3B30] hover:bg-[#FF3B30]/10 opacity-0 group-hover:opacity-100 transition-all shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {renderCardBadges(script)}
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-black/[0.05] flex items-center justify-between text-[12px] text-[#86868B] tabular-nums">
                          <span>{script.date}</span>
                          <span>
                            {script.wordCount}w · {script.pageCount}p ·{' '}
                            {formatDuration(script.durationMinutes)}
                          </span>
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
              <div className="apple-card rounded-3xl p-14 text-center">
                <p className="text-[17px] font-semibold text-[#1D1D1F]">No scripts in timeline</p>
              </div>
            ) : (
              timelineGroups.map((group) => (
                <div key={group.key} className="relative pl-6 border-l-2 border-black/[0.08]">
                  <span
                    className="absolute -left-[7px] top-1.5 w-3 h-3 rounded-full border-2 border-white shadow-xs"
                    style={{ backgroundColor: space.color }}
                  />

                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-[17px] font-bold text-[#1D1D1F]">{group.label}</h2>
                      <span className="px-2.5 py-0.5 rounded-full bg-black/[0.05] text-[12px] font-medium text-[#6E6E73]">
                        {group.items.length}
                      </span>
                    </div>
                    <button
                      onClick={() => onCreateScript(space.id, group.defaultDate)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-black/[0.08] hover:border-[#007AFF]/40 text-[12.5px] font-medium text-[#007AFF]"
                    >
                      <Plus className="w-3.5 h-3.5" />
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
                          className="apple-card rounded-2xl p-4 cursor-pointer flex flex-wrap sm:flex-nowrap items-center gap-4 group"
                        >
                          <div className="w-28 h-16 rounded-xl overflow-hidden bg-black/[0.03] border border-black/[0.06] shrink-0 flex items-center justify-center">
                            <MediaImage
                              mediaId={previewId}
                              alt={sc.title || 'Preview'}
                              variant="thumbnail"
                              fit="contain"
                              className="w-full h-full"
                            />
                          </div>

                          <div className="flex-1 min-w-0">
                            <h3 className="text-[16px] font-semibold text-[#1D1D1F] whitespace-normal break-words group-hover:text-[#007AFF] transition-colors">
                              {sc.title || 'Untitled Script'}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] text-[#6E6E73]">
                              <span>{sc.date}</span>
                              <span>·</span>
                              <span>{sc.wordCount} words</span>
                              <span>·</span>
                              <span>{formatDuration(sc.durationMinutes)}</span>
                            </div>
                            {renderCardBadges(sc)}
                          </div>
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
          <div className="apple-card rounded-3xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F5F5F7] border-b border-black/[0.07] text-[12.5px] font-semibold uppercase tracking-wider text-[#6E6E73]">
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
                <tbody className="divide-y divide-black/[0.05] text-[14px]">
                  {filteredAndSortedScripts.map((script) => (
                    <tr
                      key={script.id}
                      onClick={() => onOpenScript(script.id)}
                      className="hover:bg-[#007AFF]/[0.03] cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4 font-semibold text-[#1D1D1F]">
                        <div className="flex items-center gap-3">
                          <div className="w-14 h-9 rounded-lg overflow-hidden shrink-0 bg-black/[0.03] border border-black/[0.07] flex items-center justify-center">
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
                      <td className="py-3.5 px-4 text-[#6E6E73] tabular-nums whitespace-nowrap">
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
                      <td className="py-3.5 px-4 text-[#6E6E73] tabular-nums">
                        {script.wordCount}
                      </td>
                      <td className="py-3.5 px-4 text-[#6E6E73] tabular-nums">
                        {formatDuration(script.durationMinutes)}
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
