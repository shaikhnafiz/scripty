import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, MoreVertical, Pencil, Pipette, Plus, Tag, Trash2, X } from 'lucide-react';
import type { ScriptBadge } from '../../types/scripty';
import {
  BADGE_COLOR_CHOICES,
  BUILTIN_SCRIPT_BADGES,
  getBadgeVisualStyle,
  normalizeBadgeColorId,
  normalizeHexBadgeColor,
  resolveBadgeColorHex,
} from '../../utils/badges';
import { createId } from '../../utils/metrics';
import { type AnchorRect, computeApplePopoverPosition } from '../../utils/popoverPosition';
import { AppleColorPickerPanel } from '../AppleColorPickerPopover';

interface CustomBadgesModalProps {
  customBadges: ScriptBadge[];
  isDark: boolean;
  onChangeCustomBadges: (next: ScriptBadge[]) => void;
  onClose: () => void;
}

const BADGE_CURATED_HEXES = [
  '#B57B2E',
  '#800020',
  '#D45060',
  '#7C4B6E',
  '#4B647A',
  '#4D7358',
  '#12A89D',
  '#248A3D',
];

export const CustomBadgesModal: React.FC<CustomBadgesModalProps> = ({
  customBadges,
  isDark,
  onChangeCustomBadges,
  onClose,
}) => {
  const [newLabel, setNewLabel] = useState('');
  const [newColor, setNewColor] = useState<string>('rose');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editColor, setEditColor] = useState<string>('rose');
  const [pickerMode, setPickerMode] = useState<'new' | 'edit' | null>(null);
  const [chipMenu, setChipMenu] = useState<{
    badgeId: string;
    anchor: AnchorRect;
  } | null>(null);
  const chipMenuRef = useRef<HTMLDivElement | null>(null);

  const pickerOpen = pickerMode !== null;

  useEffect(() => {
    if (!chipMenu) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (chipMenuRef.current?.contains(target)) return;
      setChipMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [chipMenu]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (chipMenu !== null) {
        setChipMenu(null);
      } else if (pickerMode !== null) {
        setPickerMode(null);
      } else if (editingId !== null) {
        setEditingId(null);
      } else {
        onClose();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [chipMenu, pickerMode, editingId, onClose]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newLabel.trim().slice(0, 28);
    if (!cleaned) return;
    const created: ScriptBadge = {
      id: createId('bdg'),
      label: cleaned,
      color: normalizeBadgeColorId(newColor),
      builtIn: false,
    };
    onChangeCustomBadges([...customBadges, created]);
    setNewLabel('');
    setPickerMode(null);
  };

  const handleSaveEdit = (id: string) => {
    const cleaned = editLabel.trim().slice(0, 28);
    if (!cleaned) return;
    onChangeCustomBadges(
      customBadges.map((b) =>
        b.id === id ? { ...b, label: cleaned, color: normalizeBadgeColorId(editColor) } : b
      )
    );
    setEditingId(null);
    setPickerMode(null);
  };

  const handleDelete = (id: string) => {
    onChangeCustomBadges(customBadges.filter((b) => b.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setPickerMode(null);
    }
  };

  const renderColorRow = (
    mode: 'new' | 'edit',
    activeColor: string,
    onSelect: (color: string) => void,
    inputAriaLabel: string
  ) => {
    const customHex = normalizeHexBadgeColor(activeColor);
    const pickerValue = resolveBadgeColorHex(activeColor);
    const pickerOpenForRow = pickerMode === mode;
    return (
      <div className="flex flex-wrap items-center gap-2">
        {BADGE_COLOR_CHOICES.map((c) => (
          <button
            key={c.id}
            type="button"
            title={c.label}
            aria-label={`${inputAriaLabel} preset ${c.label}`}
            onClick={() => {
              onSelect(c.id);
              if (pickerOpenForRow) setPickerMode(null);
            }}
            className={`w-5 h-5 rounded-full transition-transform ${
              activeColor === c.id
                ? 'ring-2 ring-[var(--sc-accent)] ring-offset-2 ring-offset-[var(--sc-surface)]'
                : 'opacity-85 hover:opacity-100 hover:scale-105'
            }`}
            style={{ backgroundColor: c.swatch }}
          />
        ))}

        {/* Opens the coordinated side-by-side Custom Badge Color drawer */}
        <button
          type="button"
          title="Open Scripty Custom Color Picker"
          aria-label={inputAriaLabel}
          aria-expanded={pickerOpenForRow}
          onClick={(e) => {
            e.stopPropagation();
            setPickerMode((cur) => (cur === mode ? null : mode));
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[12px] font-medium border cursor-pointer transition-all ${
            customHex || pickerOpenForRow
              ? 'border-[var(--sc-accent)] bg-[var(--sc-accent-tint)] text-[var(--sc-accent)]'
              : 'border-[var(--sc-border-neutral)] bg-[var(--sc-surface)] text-[var(--sc-text-secondary)] hover:border-[var(--sc-accent-soft)] hover:text-[var(--sc-accent)]'
          }`}
        >
          <span
            className="w-3 h-3 rounded-full border border-black/15 shrink-0"
            style={{ backgroundColor: pickerValue }}
          />
          <Pipette className="w-3.5 h-3.5 shrink-0" />
          <span>{customHex || 'Custom Color'}</span>
        </button>
      </div>
    );
  };

  const newPreviewStyle = getBadgeVisualStyle(newColor, isDark);
  const activeHex = resolveBadgeColorHex(pickerMode === 'edit' ? editColor : newColor);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manage Cue Badges"
      data-panel-dark={isDark ? 'true' : undefined}
      className="app-ui-font window-no-drag fixed inset-0 overflow-y-auto bg-black/35 backdrop-blur-sm flex items-start min-[780px]:items-center justify-center p-4 z-[95]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setPickerMode(null);
          onClose();
        }
      }}
    >
      <div className="my-auto flex flex-col min-[780px]:flex-row items-center min-[780px]:items-start justify-center max-w-[calc(100vw-2rem)] animate-apple-popover">
        {/* Main Visual & Audio Cue Badges Modal Card */}
        <div className="w-[min(448px,calc(100vw-2rem))] shrink-0 min-[780px]:max-h-[calc(100vh-2rem)] min-[780px]:overflow-y-auto sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-[18px] font-bold text-[var(--sc-text)] flex items-center gap-2">
                <Tag className="w-4 h-4 text-[var(--sc-accent)]" />
                <span>Badges</span>
              </h3>
              <p className="text-[13.5px] text-[var(--sc-muted)] mt-0.5">
                Insert inline production cues into script lines without affecting word counts.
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

          {/* Custom Badges Compact Chips */}
          <div className="space-y-2">
            <div className="text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
              Custom Badges
            </div>
            {customBadges.length === 0 ? (
              <div className="px-3.5 py-3 sq-sm bg-[var(--sc-inset)]/45 text-[13.5px] text-[var(--sc-muted)]">
                No custom badges yet. Create one below with any color.
              </div>
            ) : (
              <div className="max-h-40 overflow-y-auto scrollbar-hidden flex flex-wrap items-center gap-2 py-0.5 pr-0.5">
                {customBadges.map((badge) => {
                  const isEditing = editingId === badge.id;
                  const style = getBadgeVisualStyle(isEditing ? editColor : badge.color, isDark);
                  if (isEditing) {
                    return (
                      <div
                        key={badge.id}
                        className="w-full basis-full p-2.5 sq-sm bg-[var(--sc-inset)]/60 border border-[var(--sc-border-neutral)] space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: style.dot }}
                          />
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
                                setPickerMode(null);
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
                            onClick={() => {
                              setEditingId(null);
                              setPickerMode(null);
                            }}
                            aria-label="Cancel badge edit"
                            className="p-1.5 sq-xs text-[var(--sc-muted)] hover:bg-[var(--sc-surface)]"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        {renderColorRow(
                          'edit',
                          editColor,
                          setEditColor,
                          `Edit color for ${badge.label}`
                        )}
                      </div>
                    );
                  }
                  return (
                    <div
                      key={badge.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[13px] font-medium border max-w-full"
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
                      <span className="truncate max-w-[150px]">{badge.label}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          setChipMenu((cur) =>
                            cur?.badgeId === badge.id
                              ? null
                              : {
                                  badgeId: badge.id,
                                  anchor: {
                                    top: rect.top,
                                    left: rect.left,
                                    bottom: rect.bottom,
                                    right: rect.right,
                                  },
                                }
                          );
                        }}
                        aria-label={`Actions for badge ${badge.label}`}
                        aria-expanded={chipMenu?.badgeId === badge.id}
                        className="ml-0.5 p-0.5 rounded-[5px] opacity-65 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 transition-all shrink-0"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Create New Badge */}
          <form
            onSubmit={handleCreate}
            className="pt-2 border-t border-[var(--sc-border-neutral)] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--sc-muted)]">
                New Custom Badge
              </span>
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sq-xs text-[12px] font-medium border max-w-[160px] truncate transition-colors"
                style={{
                  backgroundColor: newPreviewStyle.bg,
                  borderColor: newPreviewStyle.border,
                  color: newPreviewStyle.text,
                }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: newPreviewStyle.dot }}
                />
                <span className="truncate">{newLabel.trim() || 'Preview'}</span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                value={newLabel}
                maxLength={28}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="e.g., VO Retake, Pause, Zoom"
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
            <div className="space-y-1.5">
              <span className="block text-[12.5px] text-[var(--sc-muted)]">
                Badge Color (Presets or Custom Picker):
              </span>
              {renderColorRow('new', newColor, setNewColor, 'New badge custom color picker')}
            </div>
          </form>
        </div>

        {/* Coordinated Side-by-Side Slide Panel for Custom Badge Color */}
        <div
          aria-hidden={!pickerOpen}
          className={`shrink-0 overflow-hidden transition-[width,max-height,margin,opacity,transform,visibility] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            pickerOpen
              ? 'visible opacity-100 mt-3 max-h-[460px] w-[min(296px,calc(100vw-2rem))] min-[780px]:mt-0 min-[780px]:ml-3 min-[780px]:w-[296px] min-[780px]:max-h-[calc(100vh-2rem)] translate-y-0 min-[780px]:translate-x-0 pointer-events-auto'
              : 'invisible opacity-0 mt-0 max-h-0 w-[min(296px,calc(100vw-2rem))] min-[780px]:ml-0 min-[780px]:w-0 min-[780px]:max-h-[calc(100vh-2rem)] -translate-y-2 min-[780px]:translate-y-0 min-[780px]:-translate-x-3 pointer-events-none'
          }`}
        >
          <div className="w-[min(296px,calc(100vw-2rem))] min-[780px]:w-[296px] sq-lg bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] shadow-2xl p-4">
            <AppleColorPickerPanel
              target="text"
              title={pickerMode === 'edit' ? 'Edit Badge Color' : 'Custom Badge Color'}
              value={activeHex}
              curatedColors={BADGE_CURATED_HEXES}
              hideReset
              darkMode={isDark}
              listenEscape={false}
              onChangeColor={(hex) => {
                if (!hex) return;
                if (pickerMode === 'edit') {
                  setEditColor(hex);
                } else {
                  setNewColor(hex);
                }
              }}
              onClose={() => setPickerMode(null)}
            />
          </div>
        </div>
      </div>

      {chipMenu &&
        (() => {
          const targetBadge = customBadges.find((b) => b.id === chipMenu.badgeId);
          if (!targetBadge) return null;
          const pos = computeApplePopoverPosition(chipMenu.anchor, 136, 84, {
            align: 'right',
            offset: 4,
          });
          return createPortal(
            <div
              ref={chipMenuRef}
              role="menu"
              aria-label={`Badge actions for ${targetBadge.label}`}
              data-panel-dark={isDark ? 'true' : undefined}
              onMouseDown={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                zIndex: 10020,
              }}
              className="app-ui-font w-[136px] apple-popover p-1.5 animate-apple-popover space-y-0.5"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setEditingId(targetBadge.id);
                  setEditLabel(targetBadge.label);
                  setEditColor(normalizeBadgeColorId(targetBadge.color));
                  setChipMenu(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 sq-xs text-[13px] font-medium text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75 transition-colors text-left"
              >
                <Pencil className="w-3.5 h-3.5 text-[var(--sc-muted)]" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setChipMenu(null);
                  handleDelete(targetBadge.id);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 sq-xs text-[13px] font-medium text-[var(--sc-accent)] hover:bg-[var(--sc-accent-tint)] transition-colors text-left"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>,
            document.body
          );
        })()}
    </div>,
    document.body
  );
};
