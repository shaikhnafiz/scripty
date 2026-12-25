import React, { useState } from 'react';
import { Check, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import type { BadgeColorId, ScriptBadge } from '../../types/scripty';
import {
  BADGE_COLOR_CHOICES,
  BUILTIN_SCRIPT_BADGES,
  getBadgeVisualStyle,
  normalizeBadgeColorId,
} from '../../utils/badges';
import { createId } from '../../utils/metrics';

interface CustomBadgesModalProps {
  customBadges: ScriptBadge[];
  isDark: boolean;
  onChangeCustomBadges: (next: ScriptBadge[]) => void;
  onClose: () => void;
}

export const CustomBadgesModal: React.FC<CustomBadgesModalProps> = ({
  customBadges,
  isDark,
  onChangeCustomBadges,
  onClose,
}) => {
  const [newLabel, setNewLabel] = useState('');
  const [newColor, setNewColor] = useState<BadgeColorId>('rose');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editColor, setEditColor] = useState<BadgeColorId>('rose');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newLabel.trim().slice(0, 28);
    if (!cleaned) return;
    const created: ScriptBadge = {
      id: createId('bdg'),
      label: cleaned,
      color: newColor,
      builtIn: false,
    };
    onChangeCustomBadges([...customBadges, created]);
    setNewLabel('');
  };

  const handleSaveEdit = (id: string) => {
    const cleaned = editLabel.trim().slice(0, 28);
    if (!cleaned) return;
    onChangeCustomBadges(
      customBadges.map((b) =>
        b.id === id ? { ...b, label: cleaned, color: editColor } : b
      )
    );
    setEditingId(null);
  };

  const handleDelete = (id: string) => {
    onChangeCustomBadges(customBadges.filter((b) => b.id !== id));
    if (editingId === id) setEditingId(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manage Cue Badges"
      data-panel-dark={isDark ? 'true' : undefined}
      className="app-ui-font fixed inset-0 bg-black/35 backdrop-blur-sm flex items-center justify-center p-4 z-50"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[18px] font-bold text-[var(--sc-text)] flex items-center gap-2">
              <Tag className="w-4 h-4 text-[var(--sc-accent)]" />
              <span>Visual & Audio Cue Badges</span>
            </h3>
            <p className="text-[13.5px] text-[var(--sc-muted)] mt-0.5">
              Tag script blocks with production cues without affecting word counts.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Cue Badges manager"
            className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/70 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Built-in Presets */}
        <div className="space-y-2">
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
            Built-in Badges
          </div>
          <div className="flex flex-wrap gap-2">
            {BUILTIN_SCRIPT_BADGES.map((badge) => {
              const style = getBadgeVisualStyle(badge.color, isDark);
              return (
                <span
                  key={badge.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[13px] font-medium border"
                  style={{
                    backgroundColor: style.bg,
                    borderColor: style.border,
                    color: style.text,
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: style.dot }}
                  />
                  <span>{badge.label}</span>
                </span>
              );
            })}
          </div>
        </div>

        {/* Custom Badges List */}
        <div className="space-y-2">
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
            Custom Badges
          </div>
          {customBadges.length === 0 ? (
            <div className="px-3.5 py-3 sq-sm bg-[var(--sc-inset)]/45 text-[13.5px] text-[var(--sc-muted)]">
              No custom badges yet. Add one below for recurring visual notes or edits.
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
              {customBadges.map((badge) => {
                const isEditing = editingId === badge.id;
                const style = getBadgeVisualStyle(badge.color, isDark);
                if (isEditing) {
                  return (
                    <div
                      key={badge.id}
                      className="p-2.5 sq-sm bg-[var(--sc-inset)]/60 border border-[var(--sc-border-neutral)] space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          autoFocus
                          value={editLabel}
                          maxLength={28}
                          onChange={(e) => setEditLabel(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveEdit(badge.id);
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                            }
                          }}
                          className="flex-1 min-w-0 px-2.5 py-1.5 sq-xs bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] text-[13.5px] text-[var(--sc-text)] outline-none focus:ring-2 focus:ring-[var(--sc-accent-soft)]/30"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(badge.id)}
                          aria-label="Save badge edit"
                          className="p-1.5 sq-xs bg-[var(--sc-accent-cta)] text-white"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="Cancel badge edit"
                          className="p-1.5 sq-xs text-[var(--sc-muted)] hover:bg-[var(--sc-surface)]"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {BADGE_COLOR_CHOICES.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            aria-label={`Color ${c.label}`}
                            onClick={() => setEditColor(c.id)}
                            className={`w-5 h-5 rounded-full transition-transform ${
                              editColor === c.id
                                ? 'scale-110 ring-2 ring-[var(--sc-accent)] ring-offset-1 ring-offset-[var(--sc-surface)]'
                                : 'opacity-80 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: c.swatch }}
                          />
                        ))}
                      </div>
                    </div>
                  );
                }
                return (
                  <div
                    key={badge.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 sq-sm bg-[var(--sc-inset)]/45 border border-[var(--sc-border-neutral)]"
                  >
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sq-xs text-[13px] font-medium border"
                      style={{
                        backgroundColor: style.bg,
                        borderColor: style.border,
                        color: style.text,
                      }}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: style.dot }}
                      />
                      <span>{badge.label}</span>
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(badge.id);
                          setEditLabel(badge.label);
                          setEditColor(normalizeBadgeColorId(badge.color));
                        }}
                        aria-label={`Edit badge ${badge.label}`}
                        className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-surface)] transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(badge.id)}
                        aria-label={`Delete badge ${badge.label}`}
                        className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-surface)] transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Create New Badge */}
        <form onSubmit={handleCreate} className="pt-2 border-t border-[var(--sc-border-neutral)] space-y-3">
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
            New Custom Badge
          </div>
          <div className="flex items-center gap-2">
            <input
              value={newLabel}
              maxLength={28}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="e.g., VO Retake, Archival, Zoom"
              className="flex-1 min-w-0 px-3 py-2 sq-sm bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] text-[14px] text-[var(--sc-text)] outline-none focus:bg-[var(--sc-surface)] focus:ring-2 focus:ring-[var(--sc-accent-soft)]/30"
            />
            <button
              type="submit"
              disabled={!newLabel.trim()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] disabled:opacity-40 text-white text-[13.5px] font-semibold transition-colors shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add</span>
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[12.5px] text-[var(--sc-muted)] mr-1">Color:</span>
            {BADGE_COLOR_CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={`New badge color ${c.label}`}
                onClick={() => setNewColor(c.id)}
                className={`w-5 h-5 rounded-full transition-transform ${
                  newColor === c.id
                    ? 'scale-110 ring-2 ring-[var(--sc-accent)] ring-offset-1 ring-offset-[var(--sc-surface)]'
                    : 'opacity-80 hover:opacity-100'
                }`}
                style={{ backgroundColor: c.swatch }}
              />
            ))}
          </div>
        </form>
      </div>
    </div>
  );
};
