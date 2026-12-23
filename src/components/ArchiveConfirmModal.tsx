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
      className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 z-50"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="archive-modal-title"
        className="w-full max-w-md sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 sq-sm bg-[var(--sc-accent-tint)] text-[var(--sc-accent)] flex items-center justify-center shrink-0">
              <Archive className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3
                id="archive-modal-title"
                className="text-[20px] font-bold text-[var(--sc-text)] leading-tight"
              >
                Move to Archive?
              </h3>
              <p className="text-[15px] font-medium text-[var(--sc-muted)] mt-0.5 truncate">
                {script.title || 'Untitled Script'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close modal"
            className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-4 text-[14px] text-[var(--sc-muted)]">
          Auto-deletes after {effectiveDays} {effectiveDays === 1 ? 'day' : 'days'}.
        </p>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)] hover:text-[var(--sc-text)] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirmArchive(script.id, effectiveDays)}
            className="px-5 py-2.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold shadow-sm transition-colors"
          >
            Move to Archive
          </button>
        </div>
      </div>
    </div>
  );
};
