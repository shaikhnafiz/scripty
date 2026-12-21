import React, { useEffect } from 'react';
import { Archive, X } from 'lucide-react';
import type { ScriptMetadata } from '../types/scripty';
import { clampRetentionDays } from '../utils/archive';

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
  const effectiveDays = clampRetentionDays(defaultRetentionDays);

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
            <span className="w-10 h-10 sq-sm bg-[#D45060]/12 text-[#800020] flex items-center justify-center shrink-0">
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
            className="p-1.5 sq-xs text-[#6E6E73] hover:text-[#800020] hover:bg-[#F3E6D5]/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-4 text-[14px] text-[#6E6E73] leading-relaxed">
          This script will be moved to Archive and can be restored anytime before it is
          automatically deleted after your configured{' '}
          <strong className="text-[#1D1D1F]">
            {effectiveDays}-{effectiveDays === 1 ? 'day' : 'days'}
          </strong>{' '}
          retention period (adjustable in Settings).
        </p>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 sq-sm text-[14px] font-medium text-[#6E6E73] hover:bg-[#F3E6D5]/70 hover:text-[#1D1D1F] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirmArchive(script.id, effectiveDays)}
            className="px-5 py-2.5 sq-sm bg-[#D45060] hover:bg-[#800020] text-white text-[14px] font-semibold shadow-sm transition-colors"
          >
            Move to Archive
          </button>
        </div>
      </div>
    </div>
  );
};
