import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { ScriptMetadata, Space } from '../types/scripty';
import {
  ARCHIVE_RETENTION_PRESETS,
  clampRetentionDays,
  formatRemainingRetention,
  MAX_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
} from '../utils/archive';
import { formatFullDuration } from '../utils/metrics';
import { AppleSelect } from './AppleDropdown';
import { MediaImage } from './MediaImage';

interface ArchiveViewProps {
  archivedScripts: ScriptMetadata[];
  spaces: Space[];
  defaultRetentionDays: number;
  onUpdateDefaultRetention: (days: number) => void;
  onRestoreScript: (scriptId: string) => void;
  onUpdateRetention: (scriptId: string, retentionDays: number) => void;
  onPermanentlyDeleteScript: (scriptId: string) => void;
}

export const ArchiveView: React.FC<ArchiveViewProps> = ({
  archivedScripts,
  spaces,
  defaultRetentionDays,
  onUpdateDefaultRetention,
  onRestoreScript,
  onUpdateRetention,
  onPermanentlyDeleteScript,
}) => {
  const [purgeCandidate, setPurgeCandidate] = useState<ScriptMetadata | null>(null);

  const [customModalTarget, setCustomModalTarget] = useState<{
    mode: 'default' | 'script';
    scriptId?: string;
    days: string;
  } | null>(null);

  useEffect(() => {
    if (!purgeCandidate && !customModalTarget) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPurgeCandidate(null);
        setCustomModalTarget(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [purgeCandidate, customModalTarget]);

  const spaceMap = useMemo(() => {
    const map = new Map<string, Space>();
    for (const sp of spaces) map.set(sp.id, sp);
    return map;
  }, [spaces]);

  const sortedArchived = useMemo(() => {
    return [...archivedScripts].sort((a, b) =>
      (b.archivedAt || b.updatedAt).localeCompare(a.archivedAt || a.updatedAt)
    );
  }, [archivedScripts]);

  const normalizedDefault = clampRetentionDays(defaultRetentionDays);

  const openPermanentPurgeDialog = (sc: ScriptMetadata) => {
    setPurgeCandidate(sc);
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8 max-w-5xl mx-auto space-y-6">
      {/* Header + Default Retention Control */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <span className="w-12 h-12 sq-md bg-white border border-black/[0.08] shadow-2xs flex items-center justify-center shrink-0">
            <Archive className="w-6 h-6 text-[#800020]" />
          </span>
          <div>
            <h1 className="text-[32px] font-bold tracking-tight text-[#1D1D1F] leading-tight">
              Archive
            </h1>
            <p className="text-[14.5px] text-[#6E6E73] mt-0.5">
              Archived scripts stay here until their timer ends, then they are deleted
              automatically.
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-2 bg-[#F3E6D5]/75 sq-md border border-[#800020]/[0.1] px-3.5 py-2 text-[14px] font-medium text-[#1D1D1F] shadow-2xs whitespace-nowrap">
          <CalendarClock className="w-4 h-4 text-[#800020] shrink-0" />
          <span>
            Auto-delete: <strong className="text-[#800020]">{normalizedDefault} days</strong>{' '}
            <span className="text-[#6E6E73]">(Settings)</span>
          </span>
        </div>
      </div>

      {/* Archived Scripts List */}
      {sortedArchived.length === 0 ? (
        <div className="apple-card sq-lg p-14 text-center">
          <Archive className="w-10 h-10 text-[#AEAEB2] mx-auto mb-3" />
          <p className="text-[17px] font-semibold text-[#1D1D1F]">Archive is empty</p>
          <p className="text-[14px] text-[#6E6E73] mt-1">
            Deleted scripts move here first and stay until their timer ends.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {sortedArchived.map((sc) => {
            const originSpace = spaceMap.get(sc.spaceId);
            const previewId = sc.thumbnailMediaId || sc.posterMediaId || sc.firstInlineImageId;
            const daysVal = clampRetentionDays(sc.retentionDays ?? normalizedDefault);
            const isPreset = (ARCHIVE_RETENTION_PRESETS as readonly number[]).includes(daysVal);
            const purgeDateFormatted = sc.purgeAt
              ? new Date(sc.purgeAt).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })
              : 'Scheduled';

            return (
              <div
                key={sc.id}
                className="apple-card sq-lg p-0 overflow-hidden flex flex-col sm:flex-row items-stretch"
              >
                {/* Full-Height Left Thumbnail Column */}
                <div className="w-full h-44 sm:w-52 md:w-60 sm:h-auto shrink-0 bg-black/[0.03] border-b sm:border-b-0 sm:border-r border-black/[0.07] flex items-center justify-center overflow-hidden">
                  <MediaImage
                    mediaId={previewId}
                    alt={sc.title || 'Preview'}
                    variant="thumbnail"
                    fit={previewId ? 'cover' : 'contain'}
                    fadedPlaceholder={!previewId}
                    className="w-full h-full"
                  />
                </div>

                {/* Organized Middle Content Column */}
                <div className="flex-1 min-w-0 p-5 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[17px] font-semibold text-[#1D1D1F] leading-snug line-clamp-2">
                        {sc.title || 'Untitled Script'}
                      </h3>
                      {originSpace && (
                        <span className="inline-flex items-center gap-1.5 h-6 px-2.5 sq-xs bg-[#F3E6D5]/85 text-[13px] font-medium text-[#3A3A3C] shrink-0">
                          <span
                            className="w-2 h-2 rounded-[3px]"
                            style={{ backgroundColor: originSpace.color }}
                          />
                          {originSpace.name}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] text-[#6E6E73] tabular-nums">
                      <span>{sc.wordCount} words</span>
                      <span>·</span>
                      <span>{formatFullDuration(sc.durationMinutes)}</span>
                    </div>
                  </div>

                  <div className="text-[13.5px] text-[#D45060] font-medium tabular-nums">
                    {formatRemainingRetention(sc.purgeAt)} · Deletes on {purgeDateFormatted}
                  </div>
                </div>

                {/* Clean Vertical Stacked Action Column */}
                <div className="sm:w-[220px] sm:min-w-[216px] shrink-0 p-4 sm:border-l border-t sm:border-t-0 border-black/[0.06] bg-[#FFF9F2]/65 flex flex-col justify-center gap-2">
                  <AppleSelect
                    ariaLabel="Auto-delete timer"
                    align="right"
                    menuMinWidth={192}
                    triggerClassName="w-full h-[38px] !py-0 !px-3.5 bg-white border border-black/[0.08] whitespace-nowrap"
                    value={isPreset ? String(daysVal) : 'custom'}
                    onChange={(val) => {
                      if (val === 'custom') {
                        setCustomModalTarget({
                          mode: 'script',
                          scriptId: sc.id,
                          days: String(daysVal),
                        });
                      } else {
                        onUpdateRetention(sc.id, clampRetentionDays(Number(val)));
                      }
                    }}
                    options={[
                      { value: '3', label: 'Keep 3 days' },
                      { value: '5', label: 'Keep 5 days' },
                      { value: '30', label: 'Keep 30 days' },
                      {
                        value: 'custom',
                        label: isPreset ? 'Custom days...' : `Custom (${daysVal}d)`,
                      },
                    ]}
                  />

                  <button
                    type="button"
                    onClick={() => onRestoreScript(sc.id)}
                    className="w-full inline-flex items-center justify-center gap-2 h-[38px] px-3.5 sq-sm whitespace-nowrap bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-semibold shadow-2xs transition-colors"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Restore</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openPermanentPurgeDialog(sc)}
                    className="w-full inline-flex items-center justify-center gap-2 h-[38px] px-3.5 sq-sm whitespace-nowrap bg-white border border-[#D45060]/35 text-[#800020] hover:bg-[#D45060]/10 text-[14px] font-semibold transition-colors"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>Delete Permanently</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Custom Retention Days Modal */}
      {customModalTarget && (
        <div
          className="fixed inset-0 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCustomModalTarget(null);
          }}
        >
          <div className="w-full max-w-sm sq-lg bg-white p-6 shadow-2xl border border-black/[0.08] animate-apple-popover">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[18px] font-bold text-[#1D1D1F]">Custom Auto-Delete Timer</h3>
              <button
                type="button"
                onClick={() => setCustomModalTarget(null)}
                className="p-1.5 sq-xs text-[#6E6E73] hover:bg-black/[0.05]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[14px] text-[#6E6E73]">
              Choose how many days ({MIN_RETENTION_DAYS}–{MAX_RETENTION_DAYS}) before automatic
              deletion runs.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = clampRetentionDays(Number.parseInt(customModalTarget.days, 10) || 30);
                if (customModalTarget.mode === 'default') {
                  onUpdateDefaultRetention(parsed);
                } else if (customModalTarget.scriptId) {
                  onUpdateRetention(customModalTarget.scriptId, parsed);
                }
                setCustomModalTarget(null);
              }}
              className="mt-4 space-y-4"
            >
              <div className="flex items-center gap-2.5">
                <input
                  type="number"
                  autoFocus
                  min={MIN_RETENTION_DAYS}
                  max={MAX_RETENTION_DAYS}
                  value={customModalTarget.days}
                  onChange={(e) =>
                    setCustomModalTarget({ ...customModalTarget, days: e.target.value })
                  }
                  className="w-28 px-3.5 py-2 sq-sm bg-[#F3E6D5]/60 border border-black/[0.08] text-[15px] font-semibold tabular-nums outline-none focus:bg-white focus:ring-2 focus:ring-[#D45060]/30"
                />
                <span className="text-[14px] text-[#6E6E73]">days</span>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCustomModalTarget(null)}
                  className="px-4 py-2 sq-sm text-[14px] font-medium text-[#6E6E73] hover:bg-[#F3E6D5]/70"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 sq-sm bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-semibold transition-colors"
                >
                  Apply
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Clean, Scannable Delete Permanently Confirmation Modal */}
      {purgeCandidate && (
        <div
          className="fixed inset-0 bg-black/35 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPurgeCandidate(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="purge-modal-title"
            className="w-full max-w-[500px] sq-lg bg-white p-6 sm:p-7 shadow-2xl border border-black/[0.08] animate-apple-popover space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <span className="w-10 h-10 sq-sm bg-[#D45060]/12 text-[#800020] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </span>
                <div>
                  <h3 id="purge-modal-title" className="text-[19px] font-bold text-[#1D1D1F]">
                    Delete Permanently?
                  </h3>
                  <p className="text-[14px] text-[#6E6E73] mt-0.5">
                    This script will be permanently deleted and cannot be recovered.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPurgeCandidate(null)}
                aria-label="Close confirmation dialog"
                className="p-1.5 sq-xs text-[#6E6E73] hover:bg-[#F3E6D5]/70 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="sq-md bg-[#FFF9F2] border border-[#E8DFD3] px-4 py-3.5 space-y-2.5 text-[14px]">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-[#86868B] shrink-0">Script</span>
                <span className="font-semibold text-[#1D1D1F] text-right truncate min-w-0">
                  {purgeCandidate.title || 'Untitled Script'}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-[#86868B] shrink-0">Space</span>
                <span className="font-medium text-[#3A3A3C] text-right truncate min-w-0">
                  {spaceMap.get(purgeCandidate.spaceId)?.name || 'Deleted Space'}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-[#86868B] shrink-0">Summary</span>
                <span className="font-medium text-[#3A3A3C] tabular-nums text-right whitespace-nowrap">
                  {purgeCandidate.wordCount} words · {formatFullDuration(purgeCandidate.durationMinutes)}
                </span>
              </div>
              <div className="pt-2 border-t border-[#E8DFD3]/75 text-[13.5px] leading-relaxed text-[#800020]">
                Thumbnails, posters, and images used only in this script will also be deleted.
              </div>
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                autoFocus
                onClick={() => setPurgeCandidate(null)}
                className="inline-flex items-center justify-center h-[38px] px-4 sq-sm whitespace-nowrap text-[14px] font-medium text-[#5A4D41] hover:bg-[#F3E6D5]/70 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = purgeCandidate.id;
                  setPurgeCandidate(null);
                  onPermanentlyDeleteScript(id);
                }}
                className="inline-flex items-center justify-center gap-2 h-[38px] px-5 sq-sm whitespace-nowrap bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-semibold shadow-sm transition-colors"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Delete Permanently</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
