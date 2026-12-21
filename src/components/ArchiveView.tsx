import React, { useMemo, useState } from 'react';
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
  const [purgeConfirmedCheckbox, setPurgeConfirmedCheckbox] = useState(false);

  const [customModalTarget, setCustomModalTarget] = useState<{
    mode: 'default' | 'script';
    scriptId?: string;
    days: string;
  } | null>(null);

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
  const defaultIsPreset = (ARCHIVE_RETENTION_PRESETS as readonly number[]).includes(
    normalizedDefault
  );

  const openPermanentPurgeDialog = (sc: ScriptMetadata) => {
    setPurgeConfirmedCheckbox(false);
    setPurgeCandidate(sc);
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8 max-w-5xl mx-auto space-y-6">
      {/* Header + Default Retention Control */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <span className="w-12 h-12 sq-md bg-white border border-black/[0.08] shadow-2xs flex items-center justify-center shrink-0">
            <Archive className="w-6 h-6 text-[#FF9500]" />
          </span>
          <div>
            <h1 className="text-[32px] font-bold tracking-tight text-[#1D1D1F] leading-tight">
              Archive
            </h1>
            <p className="text-[14.5px] text-[#6E6E73] mt-0.5">
              Archived scripts stay recoverable until their retention timer expires, then purge
              permanently with their unshared media.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 bg-white sq-md border border-black/[0.08] px-3.5 py-2 shadow-2xs">
          <CalendarClock className="w-4 h-4 text-[#86868B] shrink-0" />
          <span className="text-[12.5px] font-medium text-[#6E6E73] whitespace-nowrap">
            Default purge:
          </span>
          <div className="w-36">
            <AppleSelect
              ariaLabel="Default archive retention"
              triggerClassName="py-1.5 h-8 bg-[#F4F1EA]"
              value={defaultIsPreset ? String(normalizedDefault) : 'custom'}
              onChange={(val) => {
                if (val === 'custom') {
                  setCustomModalTarget({
                    mode: 'default',
                    days: String(normalizedDefault),
                  });
                } else {
                  onUpdateDefaultRetention(clampRetentionDays(Number(val)));
                }
              }}
              options={[
                { value: '3', label: '3 days' },
                { value: '5', label: '5 days' },
                { value: '30', label: '30 days' },
                {
                  value: 'custom',
                  label: defaultIsPreset ? 'Custom...' : `Custom (${normalizedDefault}d)`,
                },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Archived Scripts List */}
      {sortedArchived.length === 0 ? (
        <div className="apple-card sq-lg p-14 text-center">
          <Archive className="w-10 h-10 text-[#AEAEB2] mx-auto mb-3" />
          <p className="text-[17px] font-semibold text-[#1D1D1F]">Archive is empty</p>
          <p className="text-[14px] text-[#6E6E73] mt-1">
            Deleted scripts are moved here first and held according to your retention window.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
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
                className="apple-card sq-lg p-4 sm:p-5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-4"
              >
                <div className="flex items-center gap-4 min-w-0 flex-1">
                  <div className="w-24 h-16 sq-sm overflow-hidden bg-black/[0.03] border border-black/[0.07] shrink-0 flex items-center justify-center">
                    <MediaImage
                      mediaId={previewId}
                      alt={sc.title || 'Preview'}
                      variant="thumbnail"
                      fit="contain"
                      fadedPlaceholder={!previewId}
                      className="w-full h-full"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[16px] font-semibold text-[#1D1D1F] truncate">
                        {sc.title || 'Untitled Script'}
                      </h3>
                      {originSpace && (
                        <span className="inline-flex items-center gap-1.5 h-6 px-2.5 sq-xs bg-[#F4F1EA] text-[12px] font-medium text-[#3A3A3C]">
                          <span
                            className="w-2 h-2 sq-xs"
                            style={{ backgroundColor: originSpace.color }}
                          />
                          {originSpace.name}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[#6E6E73] tabular-nums">
                      <span>{sc.wordCount} words</span>
                      <span>·</span>
                      <span>{formatFullDuration(sc.durationMinutes)}</span>
                      <span>·</span>
                      <span className="text-[#FF9500] font-medium">
                        {formatRemainingRetention(sc.purgeAt)} (purges {purgeDateFormatted})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <div className="w-36">
                    <AppleSelect
                      ariaLabel="Item retention schedule"
                      triggerClassName="py-1.5 h-9 bg-[#F4F1EA]"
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
                  </div>

                  <button
                    type="button"
                    onClick={() => onRestoreScript(sc.id)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 sq-sm bg-[#007AFF] hover:bg-[#0066D6] text-white text-[13px] font-semibold shadow-2xs transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openPermanentPurgeDialog(sc)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 sq-sm bg-white border border-[#FF3B30]/30 text-[#FF3B30] hover:bg-[#FF3B30]/10 text-[13px] font-semibold transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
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
              <h3 className="text-[18px] font-bold text-[#1D1D1F]">Custom Retention Days</h3>
              <button
                type="button"
                onClick={() => setCustomModalTarget(null)}
                className="p-1.5 sq-xs text-[#6E6E73] hover:bg-black/[0.05]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[13.5px] text-[#6E6E73]">
              Choose how many days ({MIN_RETENTION_DAYS}–{MAX_RETENTION_DAYS}) before permanent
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
                  className="w-28 px-3.5 py-2 sq-sm bg-[#F4F1EA] border border-black/[0.08] text-[15px] font-semibold tabular-nums outline-none focus:bg-white focus:ring-2 focus:ring-[#007AFF]/25"
                />
                <span className="text-[14px] text-[#6E6E73]">days</span>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCustomModalTarget(null)}
                  className="px-4 py-2 sq-sm text-[13.5px] font-medium text-[#6E6E73] hover:bg-black/[0.05]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 sq-sm bg-[#007AFF] hover:bg-[#0066D6] text-white text-[13.5px] font-semibold"
                >
                  Apply
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Strong Double-Confirmation Permanent Purge Modal */}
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
            className="w-full max-w-md sq-lg bg-white p-6 shadow-2xl border border-[#FF3B30]/20 animate-apple-popover"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 sq-sm bg-[#FF3B30]/12 text-[#FF3B30] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </span>
                <div>
                  <h3 id="purge-modal-title" className="text-[19px] font-bold text-[#1D1D1F]">
                    Delete Permanently Now?
                  </h3>
                  <p className="text-[13px] text-[#6E6E73] line-clamp-1">
                    {purgeCandidate.title || 'Untitled Script'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPurgeCandidate(null)}
                className="p-1.5 sq-xs text-[#6E6E73] hover:bg-black/[0.05]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 p-3.5 sq-md bg-[#FF3B30]/[0.07] border border-[#FF3B30]/20 text-[13px] text-[#B42318] leading-relaxed">
              This action is <strong>irreversible</strong>. The script file, its saved DOCX copy,
              and its unshared thumbnails/posters/images will be permanently erased from local
              storage and your backup folder and cannot be retrieved.
            </div>

            <label className="mt-4 flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={purgeConfirmedCheckbox}
                onChange={(e) => setPurgeConfirmedCheckbox(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#FF3B30] sq-xs"
              />
              <span className="text-[13.5px] text-[#1D1D1F] leading-snug">
                I understand that this script and its files will be permanently deleted forever.
              </span>
            </label>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPurgeCandidate(null)}
                className="px-4 py-2.5 sq-sm text-[14px] font-medium text-[#6E6E73] hover:bg-black/[0.05]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!purgeConfirmedCheckbox}
                onClick={() => {
                  const id = purgeCandidate.id;
                  setPurgeCandidate(null);
                  onPermanentlyDeleteScript(id);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 sq-sm bg-[#FF3B30] hover:bg-[#D92D20] disabled:opacity-40 disabled:cursor-not-allowed text-white text-[14px] font-semibold shadow-sm transition-all"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Permanently</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
