import React, { useEffect, useState } from 'react';
import { Archive, CalendarClock, X } from 'lucide-react';
import type { ScriptMetadata } from '../types/scripty';
import {
  ARCHIVE_RETENTION_PRESETS,
  clampRetentionDays,
  computePurgeTimestamp,
  MAX_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
} from '../utils/archive';

interface ArchiveConfirmModalProps {
  script: ScriptMetadata;
  defaultRetentionDays: number;
  onCancel: () => void;
  onConfirmArchive: (scriptId: string, retentionDays: number) => void;
}

export const ArchiveConfirmModal: React.FC<ArchiveConfirmModalProps> = ({
  script,
  defaultRetentionDays,
  onCancel,
  onConfirmArchive,
}) => {
  const initialDays = clampRetentionDays(defaultRetentionDays);
  const isPreset = (ARCHIVE_RETENTION_PRESETS as readonly number[]).includes(initialDays);

  const [openedAtIso] = useState<string>(() => new Date().toISOString());
  const [mode, setMode] = useState<'preset' | 'custom'>(isPreset ? 'preset' : 'custom');
  const [selectedDays, setSelectedDays] = useState<number>(initialDays);
  const [customInput, setCustomInput] = useState<string>(String(initialDays));

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onCancel]);

  const effectiveDays =
    mode === 'custom'
      ? clampRetentionDays(Number.parseInt(customInput, 10) || selectedDays)
      : clampRetentionDays(selectedDays);

  const previewPurgeAt = computePurgeTimestamp(openedAtIso, effectiveDays);
  const formattedPurgeDate = new Date(previewPurgeAt).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <div
      className="fixed inset-0 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4 z-50"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="archive-modal-title"
        className="w-full max-w-md sq-lg bg-white p-6 shadow-2xl border border-black/[0.08] animate-apple-popover"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 sq-sm bg-[#FF9500]/12 text-[#FF9500] flex items-center justify-center shrink-0">
              <Archive className="w-5 h-5" />
            </span>
            <div>
              <h3
                id="archive-modal-title"
                className="text-[19px] font-bold text-[#1D1D1F] leading-tight"
              >
                Move Script to Archive?
              </h3>
              <p className="text-[13px] text-[#6E6E73] mt-0.5 line-clamp-1">
                {script.title || 'Untitled Script'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close modal"
            className="p-1.5 sq-xs text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.05]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-3.5 text-[13.5px] text-[#6E6E73] leading-relaxed">
          Scripts are archived before permanent deletion so you can restore them anytime until the
          retention period ends.
        </p>

        {/* Retention Schedule Selector */}
        <div className="mt-5">
          <label className="block text-[11.5px] font-semibold uppercase tracking-wider text-[#86868B] mb-2">
            Auto-Purge Retention
          </label>
          <div className="grid grid-cols-4 gap-1.5 p-1 sq-sm bg-[#F4F1EA]">
            {ARCHIVE_RETENTION_PRESETS.map((days) => {
              const active = mode === 'preset' && selectedDays === days;
              return (
                <button
                  key={days}
                  type="button"
                  onClick={() => {
                    setMode('preset');
                    setSelectedDays(days);
                    setCustomInput(String(days));
                  }}
                  className={`py-2 sq-xs text-[13px] font-semibold transition-all ${
                    active
                      ? 'bg-white text-[#1D1D1F] shadow-xs'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {days}d
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMode('custom')}
              className={`py-2 sq-xs text-[13px] font-semibold transition-all ${
                mode === 'custom'
                  ? 'bg-white text-[#1D1D1F] shadow-xs'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              Custom
            </button>
          </div>

          {mode === 'custom' && (
            <div className="mt-2.5 flex items-center gap-2.5">
              <input
                type="number"
                min={MIN_RETENTION_DAYS}
                max={MAX_RETENTION_DAYS}
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                onBlur={() => setCustomInput(String(effectiveDays))}
                aria-label="Custom retention days"
                className="w-28 px-3 py-2 sq-sm bg-[#F4F1EA] border border-black/[0.08] text-[14px] font-semibold text-[#1D1D1F] tabular-nums outline-none focus:bg-white focus:ring-2 focus:ring-[#007AFF]/25"
              />
              <span className="text-[13.5px] text-[#6E6E73]">
                days ({MIN_RETENTION_DAYS}–{MAX_RETENTION_DAYS})
              </span>
            </div>
          )}

          <div className="mt-3 p-3 sq-sm bg-[#F7F5F0] border border-black/[0.06] flex items-center gap-2.5 text-[12.5px] text-[#3A3A3C]">
            <CalendarClock className="w-4 h-4 text-[#FF9500] shrink-0" />
            <span>
              Permanently deletes after <strong>{effectiveDays}</strong>{' '}
              {effectiveDays === 1 ? 'day' : 'days'} ({formattedPurgeDate}).
            </span>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 sq-sm text-[14px] font-medium text-[#6E6E73] hover:bg-black/[0.05] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirmArchive(script.id, effectiveDays)}
            className="inline-flex items-center gap-2 px-5 py-2.5 sq-sm bg-[#FF9500] hover:bg-[#E08400] text-white text-[14px] font-semibold shadow-sm transition-colors"
          >
            <Archive className="w-4 h-4" />
            <span>Move to Archive</span>
          </button>
        </div>
      </div>
    </div>
  );
};
