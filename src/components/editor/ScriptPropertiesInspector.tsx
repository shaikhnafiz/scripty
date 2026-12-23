import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  GripVertical,
  MoreHorizontal,
  MoreVertical,
  Palette,
  Pencil,
  Pipette,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  InfoCellValue,
  InfoColumnDef,
  InfoColumnType,
  InfoTableData,
} from '../../types/scripty';
import { useFlipSortable } from '../../utils/dragSort';
import {
  clampProgressRating,
  createId,
  normalizeProgressRatingValue,
  normalizeRatingValue,
  resolveColumnValue,
} from '../../utils/metrics';
import { ProgressRing, YellowStarIcon } from '../PropertyValueVisuals';
import { Tooltip } from '../Tooltip';
import {
  CURATED_TAG_COLOR_PRESETS,
  OPTION_COLOR_PRESETS,
  resolveOptionColor,
} from '../../utils/optionColors';
import { type AnchorRect, computeApplePopoverPosition } from '../../utils/popoverPosition';
import {
  PROPERTY_ICON_CATALOG,
  renderPropertyIcon,
} from '../../utils/propertyIcons';
import { AppleColorPickerPopover } from '../AppleColorPickerPopover';

interface ScriptPropertiesInspectorProps {
  createdAt: string;
  updatedAt: string;
  fallbackDate: string;
  infoTable?: InfoTableData;
  darkMode?: boolean;
  onClose: () => void;
  onChangeInfoTable: (next: InfoTableData) => void;
  onInitializeDefaults: () => void;
}

const PROPERTY_TYPE_OPTIONS: { id: InfoColumnType; label: string; shortLabel: string }[] = [
  { id: 'normal', label: 'Text', shortLabel: 'Text' },
  { id: 'number', label: 'Number', shortLabel: 'Number' },
  { id: 'dropdown', label: 'Select (Single)', shortLabel: 'Select' },
  { id: 'multi-select', label: 'Tags (Multi-select)', shortLabel: 'Tags' },
  { id: 'checkbox', label: 'Toggle (Yes/No)', shortLabel: 'Toggle' },
  { id: 'progress', label: 'Progress (Value / Max)', shortLabel: 'Progress' },
  { id: 'rating', label: 'Rating (Star Score)', shortLabel: 'Rating' },
];

interface DraftDecimalInputProps {
  value: number | null;
  placeholder?: string;
  ariaLabel: string;
  allowEmpty?: boolean;
  min?: number;
  max?: number;
  align?: 'left' | 'center' | 'right';
  className?: string;
  onCommit: (next: number | null) => void;
}

const DraftDecimalInput: React.FC<DraftDecimalInputProps> = ({
  value,
  placeholder = '',
  ariaLabel,
  allowEmpty = false,
  min = 0,
  max,
  align = 'left',
  className = '',
  onCommit,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(value !== null ? String(value) : '');

  const displayed = focused ? draft : value !== null ? String(value) : '';

  const tryCommit = (raw: string, commitOnEmpty: boolean) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (allowEmpty && commitOnEmpty) {
        onCommit(null);
      }
      return;
    }
    if (trimmed === '.' || trimmed === '-.') return;
    const parsed = Number.parseFloat(trimmed);
    if (!Number.isFinite(parsed)) return;
    let clamped = Math.max(min, parsed);
    if (max !== undefined) clamped = Math.min(clamped, max);
    onCommit(Math.round(clamped * 100) / 100);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={displayed}
      onFocus={(e) => {
        setFocused(true);
        setDraft(value !== null ? String(value) : '');
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        if (!/^-?\d*\.?\d*$/.test(nextRaw)) return;
        setDraft(nextRaw);
        tryCommit(nextRaw, true);
      }}
      onBlur={() => {
        tryCommit(draft, true);
        setFocused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          tryCommit(draft, true);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value !== null ? String(value) : '');
          setFocused(false);
          e.currentTarget.blur();
        }
      }}
      className={`tabular-nums ${
        align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
      } ${className}`}
    />
  );
};

interface ColorSwatchStripProps {
  label: string;
  value?: string;
  defaultSwatchColor: string;
  defaultTooltip?: string;
  darkMode?: boolean;
  onChange: (next: string | undefined) => void;
  onOpenCustom: (anchor: AnchorRect, currentHex: string) => void;
}

const ColorSwatchStrip: React.FC<ColorSwatchStripProps> = ({
  label,
  value,
  defaultSwatchColor,
  defaultTooltip = 'Default',
  darkMode = false,
  onChange,
  onOpenCustom,
}) => {
  return (
    <div className="space-y-1">
      <div
        className={`text-[13px] font-semibold ${
          darkMode ? 'text-[#B8B0A6]' : 'text-[#6E6E73]'
        }`}
      >
        {label}
      </div>
      <div
        className={`px-2 py-1.5 sq-sm flex items-center justify-between gap-1.5 ${
          darkMode ? 'bg-[#2B221F]' : 'bg-[#F3E6D5]/60'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <Tooltip content={defaultTooltip} side="top">
            <button
              type="button"
              aria-label={`Reset ${label}`}
              onClick={() => onChange(undefined)}
              className={`w-5 h-5 sq-xs border transition-transform ${
                darkMode ? 'border-[rgba(243,230,213,0.18)]' : 'border-black/15'
              } ${
                !value
                  ? `scale-115 ring-2 ${darkMode ? 'ring-[#E87A88]' : 'ring-[#800020]'}`
                  : 'hover:scale-110'
              }`}
              style={{ backgroundColor: defaultSwatchColor }}
            />
          </Tooltip>
          {CURATED_TAG_COLOR_PRESETS.map((c) => (
            <Tooltip key={c.id} content={c.label} side="top">
              <button
                type="button"
                aria-label={`${label}: ${c.label}`}
                onClick={() => onChange(c.dot)}
                className={`w-5 h-5 sq-xs border transition-transform ${
                  darkMode ? 'border-[rgba(243,230,213,0.14)]' : 'border-black/10'
                } ${
                  value?.toLowerCase() === c.dot.toLowerCase()
                    ? `scale-115 ring-2 ${darkMode ? 'ring-[#E87A88]' : 'ring-[#800020]'}`
                    : 'hover:scale-110'
                }`}
                style={{ backgroundColor: c.dot }}
              />
            </Tooltip>
          ))}
        </div>

        <Tooltip content="Custom color picker" side="top">
          <button
            type="button"
            aria-label={`Custom ${label}`}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              onOpenCustom(
                {
                  top: rect.top,
                  left: rect.left,
                  bottom: rect.bottom,
                  right: rect.right,
                },
                value || defaultSwatchColor
              );
            }}
            className={`w-6 h-6 sq-xs border flex items-center justify-center transition-colors shrink-0 ${
              darkMode
                ? 'bg-[#211B19] border-[rgba(243,230,213,0.16)] text-[#C4B9AC] hover:text-[#E87A88] hover:border-[#E87A88]/45'
                : 'bg-white border-black/15 text-[#57534E] hover:text-[#800020] hover:border-[#800020]/40'
            }`}
          >
            <Pipette className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
      </div>
    </div>
  );
};

function formatSystemDate(isoOrDate: string, includeTime = false): string {
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate || '—';
  if (includeTime) {
    return parsed.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

type IconPickerTarget =
  | { kind: 'column'; colId: string; currentIcon?: string; anchor: AnchorRect }
  | { kind: 'system'; key: 'created' | 'updated'; currentIcon?: string; anchor: AnchorRect }
  | { kind: 'new'; currentIcon?: string; anchor: AnchorRect };

export const ScriptPropertiesInspector: React.FC<ScriptPropertiesInspectorProps> = ({
  createdAt,
  updatedAt,
  fallbackDate,
  infoTable,
  darkMode = false,
  onClose,
  onChangeInfoTable,
  onInitializeDefaults,
}) => {
  const columns = infoTable?.columns ?? [];
  const values = infoTable?.values ?? {};
  const systemIcons = infoTable?.systemIcons ?? {};

  const [openCellMenu, setOpenCellMenu] = useState<{
    colId: string;
    anchor: AnchorRect;
  } | null>(null);
  const [openPropMenu, setOpenPropMenu] = useState<{
    colId: string;
    anchor: AnchorRect;
  } | null>(null);
  const [iconPicker, setIconPicker] = useState<IconPickerTarget | null>(null);
  const [iconSearch, setIconSearch] = useState('');
  const [openOptionMenu, setOpenOptionMenu] = useState<string | null>(null);
  const [colorEditingOption, setColorEditingOption] = useState<string | null>(null);
  const [renamingOption, setRenamingOption] = useState<{
    original: string;
    draft: string;
  } | null>(null);
  const [customColorModal, setCustomColorModal] = useState<
    | {
        kind: 'option';
        colId: string;
        option: string;
        currentHex: string;
        anchor: AnchorRect;
      }
    | {
        kind: 'column-chip' | 'column-ring' | 'column-star';
        colId: string;
        currentHex: string;
        anchor: AnchorRect;
      }
    | {
        kind: 'new-prop-chip' | 'new-prop-ring' | 'new-prop-star';
        currentHex: string;
        anchor: AnchorRect;
      }
    | null
  >(null);
  const [newOptionText, setNewOptionText] = useState('');

  // Add Property form state
  const [addingProp, setAddingProp] = useState(false);
  const [newPropName, setNewPropName] = useState('');
  const [newPropType, setNewPropType] = useState<InfoColumnType>('normal');
  const [newPropIcon, setNewPropIcon] = useState<string | undefined>(undefined);
  const [newPropOptionsRaw, setNewPropOptionsRaw] = useState('');
  const [newPropMaxRaw, setNewPropMaxRaw] = useState('10');
  const [newPropChipColor, setNewPropChipColor] = useState<string | undefined>(undefined);
  const [newPropRingColor, setNewPropRingColor] = useState<string | undefined>(undefined);
  const [newPropStarColor, setNewPropStarColor] = useState<string | undefined>(undefined);
  const [editingLabel, setEditingLabel] = useState<{
    colId: string;
    draft: string;
  } | null>(null);

  const portalRef = useRef<HTMLDivElement>(null);
  const customColorPortalRef = useRef<HTMLDivElement>(null);

  const activeColForCell = openCellMenu
    ? columns.find((c) => c.id === openCellMenu.colId)
    : null;
  const activeColForProp = openPropMenu
    ? columns.find((c) => c.id === openPropMenu.colId)
    : null;

  useEffect(() => {
    if (!openCellMenu && !openPropMenu && !iconPicker && !customColorModal) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (portalRef.current?.contains(target)) return;
      if (customColorPortalRef.current?.contains(target)) return;
      if ((target as HTMLElement)?.closest?.('[data-inspector-portal="true"]')) return;
      setOpenCellMenu(null);
      setOpenPropMenu(null);
      setIconPicker(null);
      setOpenOptionMenu(null);
      setColorEditingOption(null);
      setRenamingOption(null);
      setCustomColorModal(null);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (customColorModal) {
          setCustomColorModal(null);
          return;
        }
        setOpenCellMenu(null);
        setOpenPropMenu(null);
        setIconPicker(null);
        setOpenOptionMenu(null);
        setColorEditingOption(null);
        setRenamingOption(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc, true);
    };
  }, [openCellMenu, openPropMenu, iconPicker, customColorModal]);

  const emitInfoTable = (next: Partial<InfoTableData>) => {
    onChangeInfoTable({
      title: infoTable?.title || 'Script Properties',
      columns,
      values,
      systemIcons,
      ...next,
    });
  };

  const setCellValue = (colId: string, val: InfoCellValue) => {
    emitInfoTable({
      values: { ...values, [colId]: val },
    });
  };

  const updateColumn = (colId: string, patch: Partial<InfoColumnDef>) => {
    const nextCols = columns.map((c) => (c.id === colId ? { ...c, ...patch } : c));
    const nextVals = { ...values };
    if (patch.type) {
      const prevVal = nextVals[colId];
      if (patch.type === 'checkbox') {
        nextVals[colId] = prevVal === true || prevVal === 'true' || prevVal === 'Yes';
      } else if (patch.type === 'multi-select') {
        if (Array.isArray(prevVal)) nextVals[colId] = prevVal;
        else if (typeof prevVal === 'string' && prevVal.trim()) nextVals[colId] = [prevVal.trim()];
        else nextVals[colId] = [];
      } else if (patch.type === 'progress') {
        nextVals[colId] = normalizeProgressRatingValue(prevVal, 10) ?? { value: 0, max: 10 };
      } else if (patch.type === 'rating') {
        const r = normalizeRatingValue(prevVal);
        nextVals[colId] = r !== null ? String(r) : '';
      } else {
        if (Array.isArray(prevVal)) nextVals[colId] = prevVal[0] || '';
        else if (typeof prevVal === 'boolean') nextVals[colId] = prevVal ? 'Yes' : '';
        else if (prevVal && typeof prevVal === 'object') nextVals[colId] = String(prevVal.value);
      }
    }
    emitInfoTable({
      columns: nextCols,
      values: nextVals,
    });
  };

  const deleteColumn = (colId: string) => {
    const nextVals = { ...values };
    delete nextVals[colId];
    emitInfoTable({
      columns: columns.filter((c) => c.id !== colId),
      values: nextVals,
    });
    setOpenPropMenu(null);
  };

  const setOptionColor = (colId: string, optionName: string, colorId: string) => {
    emitInfoTable({
      columns: columns.map((c) =>
        c.id === colId
          ? { ...c, optionColors: { ...(c.optionColors || {}), [optionName]: colorId } }
          : c
      ),
    });
  };

  const renameOptionInColumn = (col: InfoColumnDef, oldName: string, nextRaw: string) => {
    const newName = nextRaw.trim();
    if (!newName || newName === oldName) return;
    const existingOpts = col.options || [];
    const nextOptions = existingOpts.includes(newName)
      ? existingOpts.filter((o) => o !== oldName)
      : existingOpts.map((o) => (o === oldName ? newName : o));

    const nextColors = { ...(col.optionColors || {}) };
    if (nextColors[oldName] && !nextColors[newName]) {
      nextColors[newName] = nextColors[oldName];
    }
    delete nextColors[oldName];

    const nextCols = columns.map((c) =>
      c.id === col.id ? { ...c, options: nextOptions, optionColors: nextColors } : c
    );

    const curVal = values[col.id];
    const nextVals = { ...values };
    if (Array.isArray(curVal)) {
      const mapped = curVal.map((v) => (v === oldName ? newName : v));
      nextVals[col.id] = Array.from(new Set(mapped));
    } else if (curVal === oldName) {
      nextVals[col.id] = newName;
    }

    emitInfoTable({
      columns: nextCols,
      values: nextVals,
    });
  };

  const cellOptions = useMemo(() => activeColForCell?.options || [], [activeColForCell]);

  const optionSortable = useFlipSortable<string>({
    items: cellOptions,
    axis: 'vertical',
    onCommit: (nextOrder) => {
      if (!activeColForCell) return;
      updateColumn(activeColForCell.id, { options: nextOrder });
    },
  });

  const addOptionToColumn = (col: InfoColumnDef, opt: string, selectImmediately: boolean) => {
    const trimmed = opt.trim();
    if (!trimmed) return;
    const existing = col.options || [];
    const updatedOpts = existing.includes(trimmed) ? existing : [...existing, trimmed];
    const nextColors = { ...(col.optionColors || {}) };
    if (!nextColors[trimmed]) {
      const preset = OPTION_COLOR_PRESETS[updatedOpts.length % OPTION_COLOR_PRESETS.length];
      nextColors[trimmed] = preset.id;
    }
    const nextCols = columns.map((c) =>
      c.id === col.id ? { ...c, options: updatedOpts, optionColors: nextColors } : c
    );
    const nextVals = { ...values };
    if (selectImmediately) {
      if (col.type === 'multi-select') {
        const cur = Array.isArray(nextVals[col.id]) ? (nextVals[col.id] as string[]) : [];
        nextVals[col.id] = cur.includes(trimmed) ? cur : [...cur, trimmed];
      } else {
        nextVals[col.id] = trimmed;
      }
    }
    emitInfoTable({
      columns: nextCols,
      values: nextVals,
    });
    setNewOptionText('');
  };

  const handleCreateProperty = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newPropName.trim();
    if (!cleanName) return;

    const colId = createId('col');
    const parsedOptions =
      newPropType === 'dropdown' || newPropType === 'multi-select'
        ? newPropOptionsRaw
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean)
        : undefined;

    const optionColors: Record<string, string> = {};
    parsedOptions?.forEach((opt, i) => {
      optionColors[opt] = OPTION_COLOR_PRESETS[i % OPTION_COLOR_PRESETS.length].id;
    });

    const newCol: InfoColumnDef = {
      id: colId,
      name: cleanName,
      type: newPropType,
      iconName: newPropIcon,
      options: parsedOptions,
      optionColors,
      chipColor: newPropType === 'rating' ? newPropChipColor : undefined,
      ringColor: newPropType === 'progress' ? newPropRingColor : undefined,
      starColor: newPropType === 'rating' ? newPropStarColor : undefined,
      width: 150,
    };

    const parsedMax = Number.parseFloat(newPropMaxRaw);
    const defaultMax = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 10;

    const initialVal: InfoCellValue =
      newPropType === 'checkbox'
        ? false
        : newPropType === 'multi-select'
          ? []
          : newPropType === 'progress'
            ? { value: 0, max: defaultMax }
            : '';

    emitInfoTable({
      columns: [...columns, newCol],
      values: { ...values, [colId]: initialVal },
    });

    setNewPropName('');
    setNewPropType('normal');
    setNewPropIcon(undefined);
    setNewPropOptionsRaw('');
    setNewPropMaxRaw('10');
    setNewPropChipColor(undefined);
    setNewPropRingColor(undefined);
    setNewPropStarColor(undefined);
    setAddingProp(false);
  };

  const applyPickedIcon = (iconName: string | undefined) => {
    if (!iconPicker) return;
    if (iconPicker.kind === 'column') {
      updateColumn(iconPicker.colId, { iconName });
    } else if (iconPicker.kind === 'system') {
      emitInfoTable({
        systemIcons: {
          ...systemIcons,
          [iconPicker.key]: iconName,
        },
      });
    } else if (iconPicker.kind === 'new') {
      setNewPropIcon(iconName);
    }
    setIconPicker(null);
    setIconSearch('');
  };

  const filteredIcons = useMemo(() => {
    const q = iconSearch.trim().toLowerCase();
    if (!q) return PROPERTY_ICON_CATALOG;
    return PROPERTY_ICON_CATALOG.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [iconSearch]);

  const sectionLabelClass = `px-1 text-[11.5px] font-semibold uppercase tracking-[0.07em] ${
    darkMode ? 'text-[#968B7F]' : 'text-[#8C8278]'
  }`;
  const hrClass = darkMode ? 'border-[rgba(243,230,213,0.1)]' : 'border-[#E8DFD3]/80';
  const labelTextClass = darkMode ? 'text-[#C4B9AC]' : 'text-[#5A4D41]';
  const rowHoverClass = darkMode ? 'hover:bg-[rgba(243,230,213,0.06)]' : 'hover:bg-[#F4EEE4]/75';
  const iconColorClass = darkMode ? 'text-[#E87A88]' : 'text-[#800020]/80';

  return (
    <div
      role="dialog"
      aria-label="Script Properties"
      className={`app-ui-font w-full space-y-4 ${
        darkMode ? 'text-[#F2EAE0]' : 'text-[#241B16]'
      }`}
    >
      {/* Unified Header Matching 3-Dot Drawer */}
      <div className="flex items-center justify-between gap-2 px-1">
        <span className={`text-[11.5px] font-semibold uppercase tracking-[0.07em] ${darkMode ? 'text-[#968B7F]' : 'text-[#8C8278]'}`}>
          Script Properties
        </span>
        <Tooltip content="Close Script Properties" side="bottom">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Script Properties"
            className={`p-1 sq-xs transition-colors shrink-0 ${
              darkMode
                ? 'text-[#968B7F] hover:text-[#F2EAE0] hover:bg-[rgba(243,230,213,0.08)]'
                : 'text-[#8C8278] hover:text-[#241B16] hover:bg-[#F4EEE4]/80'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </Tooltip>
      </div>

      <hr className={hrClass} />

      {/* Timestamps Group */}
      <div className="space-y-1">
        <div className={sectionLabelClass}>Timeline</div>
        <div className="space-y-0.5">
          {/* Auto-Captured System Dates */}
          <div className={`flex items-center gap-2 px-2 py-1.5 sq-sm transition-colors ${rowHoverClass}`}>
            <div className="w-[40%] shrink-0 flex items-center gap-2 min-w-0">
              <Tooltip content="Change icon" side="top">
                <button
                  type="button"
                  aria-label="Change Created icon"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setOpenCellMenu(null);
                    setOpenPropMenu(null);
                    setIconSearch('');
                    setIconPicker({
                      kind: 'system',
                      key: 'created',
                      currentIcon: systemIcons.created,
                      anchor: {
                        top: rect.top,
                        left: rect.left,
                        bottom: rect.bottom,
                        right: rect.right,
                      },
                    });
                  }}
                  className={`w-6 h-6 sq-xs flex items-center justify-center shrink-0 transition-all ${
                    darkMode
                      ? 'hover:bg-white/[0.08] hover:ring-1 hover:ring-[#D45060]/40'
                      : 'hover:bg-[#F3E6D5]/80 hover:ring-1 hover:ring-[#800020]/25'
                  }`}
                >
                  {renderPropertyIcon(
                    systemIcons.created,
                    undefined,
                    'created',
                    `w-4 h-4 ${iconColorClass}`
                  )}
                </button>
              </Tooltip>
              <span className={`text-[14px] font-medium truncate ${labelTextClass}`}>
                Created
              </span>
            </div>
            <div className="flex-1 min-w-0 px-2 text-[14px] font-medium tabular-nums truncate">
              {formatSystemDate(createdAt || fallbackDate)}
            </div>
          </div>

          <div className={`flex items-center gap-2 px-2 py-1.5 sq-sm transition-colors ${rowHoverClass}`}>
            <div className="w-[40%] shrink-0 flex items-center gap-2 min-w-0">
              <Tooltip content="Change icon" side="top">
                <button
                  type="button"
                  aria-label="Change Updated icon"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setOpenCellMenu(null);
                    setOpenPropMenu(null);
                    setIconSearch('');
                    setIconPicker({
                      kind: 'system',
                      key: 'updated',
                      currentIcon: systemIcons.updated,
                      anchor: {
                      top: rect.top,
                      left: rect.left,
                      bottom: rect.bottom,
                      right: rect.right,
                    },
                  });
                }}
                className={`w-6 h-6 sq-xs flex items-center justify-center shrink-0 transition-all ${
                  darkMode
                    ? 'hover:bg-white/[0.08] hover:ring-1 hover:ring-[#D45060]/40'
                    : 'hover:bg-[#EFE7DB]/80 hover:ring-1 hover:ring-[#800020]/25'
                }`}
              >
                {renderPropertyIcon(
                  systemIcons.updated,
                  undefined,
                  'updated',
                  `w-4 h-4 ${iconColorClass}`
                )}
              </button>
              </Tooltip>
              <span className={`text-[14px] font-medium truncate ${labelTextClass}`}>
                Updated
              </span>
            </div>
            <div className="flex-1 min-w-0 px-2 text-[14px] font-medium tabular-nums truncate">
              {formatSystemDate(updatedAt, true)}
            </div>
          </div>
        </div>
      </div>

      <hr className={hrClass} />

      {/* Fields Group */}
      <div className="space-y-1.5">
        <div className={sectionLabelClass}>Fields</div>

        <div className={`divide-y ${darkMode ? 'divide-[rgba(243,230,213,0.08)]' : 'divide-[#E8DFD3]/70'}`}>
          {columns.length === 0 ? (
            <div className="px-2 py-3 text-center space-y-2.5">
              <p className={`text-[14px] ${labelTextClass}`}>
                No custom properties yet.
              </p>
              <button
                type="button"
                onClick={onInitializeDefaults}
                className={`w-full px-3 py-2 sq-sm text-[14px] font-semibold transition-colors ${
                  darkMode
                    ? 'bg-[#9E1B3B] hover:bg-[#C43D56] text-white'
                    : 'bg-[#F4EEE4] hover:bg-[#EAE0D2] text-[#800020]'
                }`}
              >
                Add Standard Fields (Genre, Year, Status...)
              </button>
            </div>
          ) : (
            columns.map((col) => {
              const val = resolveColumnValue(infoTable, col);
              const isRowMenuOpen = openPropMenu?.colId === col.id;

              return (
                <div
                  key={col.id}
                  className={`group/row flex items-center gap-2 px-2 py-2 sq-sm transition-colors ${rowHoverClass}`}
                >
                  {/* Left Key Column (~38% width, supports inline rename) */}
                  <div className="w-[38%] shrink-0 flex items-center gap-2 min-w-0">
                    <Tooltip content="Change icon" side="top">
                      <button
                        type="button"
                        aria-label={`Change icon for ${col.name}`}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setOpenCellMenu(null);
                          setOpenPropMenu(null);
                          setIconSearch('');
                          setIconPicker({
                            kind: 'column',
                            colId: col.id,
                            currentIcon: col.iconName,
                            anchor: {
                              top: rect.top,
                              left: rect.left,
                              bottom: rect.bottom,
                              right: rect.right,
                            },
                          });
                        }}
                        className={`w-6 h-6 sq-xs flex items-center justify-center shrink-0 transition-all ${
                          darkMode
                            ? 'hover:bg-white/[0.08] hover:ring-1 hover:ring-[#D45060]/40'
                            : 'hover:bg-[#F3E6D5]/80 hover:ring-1 hover:ring-[#800020]/25'
                        }`}
                      >
                        {renderPropertyIcon(
                          col.iconName,
                          col.type,
                          undefined,
                          `w-4 h-4 ${iconColorClass}`
                        )}
                      </button>
                    </Tooltip>
                    {editingLabel?.colId === col.id ? (
                      <input
                        autoFocus
                        value={editingLabel.draft}
                        onChange={(e) =>
                          setEditingLabel({ colId: col.id, draft: e.target.value })
                        }
                        onBlur={() => {
                          const clean = editingLabel.draft.trim();
                          if (clean && clean !== col.name) {
                            updateColumn(col.id, { name: clean });
                          }
                          setEditingLabel(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const clean = editingLabel.draft.trim();
                            if (clean && clean !== col.name) {
                              updateColumn(col.id, { name: clean });
                            }
                            setEditingLabel(null);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingLabel(null);
                          }
                        }}
                        aria-label={`Rename ${col.name}`}
                        className={`w-full min-w-0 px-1.5 py-0.5 sq-xs text-[14px] font-medium outline-none ring-1 ${
                          darkMode
                            ? 'bg-white/[0.08] text-[#F5EFE6] ring-[#D45060]/50'
                            : 'bg-white text-[#1D1D1F] ring-[#800020]/40'
                        }`}
                      />
                    ) : (
                      <Tooltip content={`${col.name} (Click to rename)`} side="top">
                        <button
                          type="button"
                          onClick={() => setEditingLabel({ colId: col.id, draft: col.name })}
                          className={`text-left text-[14px] font-medium truncate hover:underline underline-offset-2 ${
                            darkMode ? 'decoration-white/25' : 'decoration-black/20'
                          } ${labelTextClass}`}
                        >
                          {col.name}
                        </button>
                      </Tooltip>
                    )}
                  </div>

                  {/* Right Value Column (~60% width) + Hover Actions (...) */}
                  <div className="flex-1 min-w-0 flex items-center gap-1">
                    <div className="flex-1 min-w-0">
                      {(col.type === 'normal' || col.type === 'number') && (
                        <input
                          type={col.type === 'number' ? 'number' : 'text'}
                          inputMode={col.type === 'number' ? 'decimal' : undefined}
                          step={col.type === 'number' ? 'any' : undefined}
                          value={
                            typeof val === 'string' || typeof val === 'number'
                              ? String(val)
                              : ''
                          }
                          onChange={(e) => setCellValue(col.id, e.target.value)}
                          placeholder="Empty"
                          className={`w-full px-2 py-1 sq-xs bg-transparent text-[14px] outline-none transition-colors ${
                            darkMode
                              ? 'text-[#F5EFE6] placeholder:text-[#6E665F] hover:bg-white/[0.04] focus:bg-white/[0.07] focus:ring-1 focus:ring-[#D45060]/45'
                              : 'text-[#1D1D1F] placeholder:text-[#B5B0A8] hover:bg-[#FFF9F2] focus:bg-[#FFF9F2] focus:ring-1 focus:ring-[#D45060]/40'
                          }`}
                        />
                      )}

                      {col.type === 'progress' &&
                        (() => {
                          const prog = normalizeProgressRatingValue(val, 10) ?? {
                            value: 0,
                            max: 10,
                          };
                          return (
                            <div className="flex items-center gap-1.5 px-1 py-0.5 min-w-0">
                              <ProgressRing
                                value={prog.value}
                                max={prog.max}
                                size={16}
                                darkMode={darkMode}
                                color={col.ringColor || col.accentColor}
                              />
                              <DraftDecimalInput
                                ariaLabel={`${col.name} value`}
                                value={prog.value}
                                min={0}
                                max={prog.max}
                                align="center"
                                onCommit={(nextVal) => {
                                  setCellValue(
                                    col.id,
                                    clampProgressRating(nextVal ?? 0, prog.max)
                                  );
                                }}
                                className={`min-w-[46px] flex-1 px-2 py-1 sq-xs text-[14px] font-medium outline-none transition-colors ${
                                  darkMode
                                    ? 'bg-white/[0.06] text-[#F5EFE6] focus:ring-1 focus:ring-[#D45060]/45'
                                    : 'bg-[#F4EEE4]/75 text-[#1D1D1F] focus:bg-white focus:ring-1 focus:ring-[#D45060]/40'
                                }`}
                              />
                              <span className={`text-[13px] shrink-0 ${darkMode ? 'text-[#857A6F]' : 'text-[#86868B]'}`}>/</span>
                              <DraftDecimalInput
                                ariaLabel={`${col.name} max`}
                                value={prog.max}
                                min={1}
                                align="center"
                                onCommit={(nextMax) => {
                                  const validMax = nextMax !== null && nextMax > 0 ? nextMax : 1;
                                  setCellValue(
                                    col.id,
                                    clampProgressRating(prog.value, validMax)
                                  );
                                }}
                                className={`min-w-[46px] flex-1 px-2 py-1 sq-xs text-[14px] outline-none transition-colors ${
                                  darkMode
                                    ? 'bg-white/[0.04] text-[#B8B0A6] focus:ring-1 focus:ring-[#D45060]/45'
                                    : 'bg-[#F4EEE4]/55 text-[#6E6E73] focus:bg-white focus:ring-1 focus:ring-[#D45060]/40'
                                }`}
                              />
                            </div>
                          );
                        })()}

                      {col.type === 'rating' &&
                        (() => {
                          const ratingVal = normalizeRatingValue(val);
                          return (
                            <div className="flex items-center gap-2 px-2 py-0.5 min-w-0">
                              <YellowStarIcon
                                size={16}
                                filled={ratingVal !== null}
                                color={col.starColor || col.accentColor}
                              />
                              <DraftDecimalInput
                                ariaLabel={`${col.name} rating`}
                                value={ratingVal}
                                allowEmpty
                                min={0}
                                placeholder="Empty"
                                align="left"
                                onCommit={(nextNum) => {
                                  setCellValue(
                                    col.id,
                                    nextNum !== null ? String(nextNum) : ''
                                  );
                                }}
                                className={`flex-1 min-w-0 px-2 py-1 sq-xs bg-transparent text-[14px] font-medium outline-none transition-colors ${
                                  darkMode
                                    ? 'text-[#F5EFE6] placeholder:text-[#6E665F] hover:bg-white/[0.04] focus:bg-white/[0.07] focus:ring-1 focus:ring-[#D45060]/45'
                                    : 'text-[#1D1D1F] placeholder:text-[#B5B0A8] hover:bg-[#FFF9F2] focus:bg-[#FFF9F2] focus:ring-1 focus:ring-[#D45060]/40'
                                }`}
                              />
                            </div>
                          );
                        })()}

                      {col.type === 'checkbox' && (
                        <button
                          type="button"
                          onClick={() => setCellValue(col.id, !val)}
                          className={`w-full flex items-center justify-between px-2 py-1 sq-xs transition-colors ${
                            darkMode ? 'hover:bg-white/[0.04]' : 'hover:bg-[#FFF9F2]'
                          }`}
                        >
                          <span
                            className={`text-[14px] font-medium ${
                              val
                                ? darkMode
                                  ? 'text-[#5CE07E]'
                                  : 'text-[#248A3D]'
                                : darkMode
                                  ? 'text-[#8E8A84]'
                                  : 'text-[#6E6E73]'
                            }`}
                          >
                            {val ? 'Yes' : 'No'}
                          </span>
                          <span
                            className={`w-10 h-5 sq-toggle-track p-0.5 transition-colors flex items-center ${
                              val
                                ? 'bg-[#800020] justify-end'
                                : darkMode
                                  ? 'bg-white/[0.14] justify-start'
                                  : 'bg-[#F3E6D5] justify-start'
                            }`}
                          >
                            <span className="w-4 h-4 sq-toggle-thumb bg-white shadow-xs block" />
                          </span>
                        </button>
                      )}

                      {col.type === 'dropdown' && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setOpenPropMenu(null);
                            setIconPicker(null);
                            setColorEditingOption(null);
                            setOpenCellMenu((cur) =>
                              cur?.colId === col.id
                                ? null
                                : {
                                    colId: col.id,
                                    anchor: {
                                      top: rect.top,
                                      left: rect.left,
                                      bottom: rect.bottom,
                                      right: rect.right,
                                    },
                                  }
                            );
                          }}
                          className={`w-full flex items-center justify-between gap-1.5 px-2 py-1 sq-xs transition-colors ${
                            darkMode ? 'hover:bg-white/[0.04]' : 'hover:bg-[#FFF9F2]'
                          }`}
                        >
                          {val ? (
                            (() => {
                              const preset = resolveOptionColor(
                                col.optionColors?.[String(val)],
                                'blue',
                                darkMode
                              );
                              return (
                                <span
                                  className="px-2.5 py-0.5 sq-xs text-[14px] font-medium truncate"
                                  style={{ backgroundColor: preset.bg, color: preset.text }}
                                >
                                  {String(val)}
                                </span>
                              );
                            })()
                          ) : (
                            <span className={`text-[14px] ${darkMode ? 'text-[#857A6F]' : 'text-[#AEAEB2]'}`}>Select...</span>
                          )}
                          <ChevronDown className={`w-4 h-4 shrink-0 opacity-60 ${darkMode ? 'text-[#857A6F]' : 'text-[#86868B]'}`} />
                        </button>
                      )}

                      {col.type === 'multi-select' && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setOpenPropMenu(null);
                            setIconPicker(null);
                            setColorEditingOption(null);
                            setOpenCellMenu((cur) =>
                              cur?.colId === col.id
                                ? null
                                : {
                                    colId: col.id,
                                    anchor: {
                                      top: rect.top,
                                      left: rect.left,
                                      bottom: rect.bottom,
                                      right: rect.right,
                                    },
                                  }
                            );
                          }}
                          className={`w-full flex flex-wrap items-center justify-between gap-1 px-2 py-1 sq-xs transition-colors text-left ${
                            darkMode ? 'hover:bg-white/[0.04]' : 'hover:bg-[#FFF9F2]'
                          }`}
                        >
                          <span className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
                            {Array.isArray(val) && val.length > 0 ? (
                              val.map((tag) => {
                                const preset = resolveOptionColor(
                                  col.optionColors?.[tag],
                                  'indigo',
                                  darkMode
                                );
                                return (
                                  <span
                                    key={tag}
                                    className="px-2 py-0.5 sq-xs text-[14px] font-medium"
                                    style={{ backgroundColor: preset.bg, color: preset.text }}
                                  >
                                    {tag}
                                  </span>
                                );
                              })
                            ) : (
                              <span className={`text-[14px] ${darkMode ? 'text-[#857A6F]' : 'text-[#AEAEB2]'}`}>Empty</span>
                            )}
                          </span>
                          <ChevronDown className={`w-4 h-4 shrink-0 opacity-60 ${darkMode ? 'text-[#857A6F]' : 'text-[#86868B]'}`} />
                        </button>
                      )}
                    </div>

                    {/* Hover / Focus Revealed Row Options (...) */}
                    <Tooltip content="Property options" side="left">
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setOpenCellMenu(null);
                          setIconPicker(null);
                          setColorEditingOption(null);
                          setOpenPropMenu((cur) =>
                            cur?.colId === col.id
                              ? null
                              : {
                                  colId: col.id,
                                  anchor: {
                                    top: rect.top,
                                    left: rect.left,
                                    bottom: rect.bottom,
                                    right: rect.right,
                                  },
                                }
                          );
                        }}
                        aria-label={`Edit ${col.name}`}
                        className={`p-1 sq-xs shrink-0 transition-all ${
                          isRowMenuOpen
                            ? darkMode
                              ? 'opacity-100 pointer-events-auto bg-[#2B221F] text-[#E87A88]'
                              : 'opacity-100 pointer-events-auto bg-[#F3E6D5]/80 text-[#800020]'
                            : `opacity-0 pointer-events-none group-hover/row:opacity-100 group-hover/row:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto ${
                                darkMode
                                  ? 'text-[#968B7F] hover:text-[#F2EAE0] hover:bg-[rgba(243,230,213,0.08)]'
                                  : 'text-[#86868B] hover:text-[#800020] hover:bg-[#F3E6D5]/70'
                              }`
                        }`}
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              );
            })
          )}

        </div>
      </div>

      <hr className={hrClass} />

      {/* Bottom Action Row Matching 3-Dot Drawer */}
      {!addingProp ? (
        <button
          type="button"
          onClick={() => setAddingProp(true)}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 sq-sm text-[14px] font-medium transition-colors ${
            darkMode
              ? 'text-[#D45060] hover:bg-white/[0.06]'
              : 'text-[#800020] hover:bg-[#F4EEE4]/75'
          }`}
        >
          <Plus className="w-[18px] h-[18px] shrink-0" />
          <span>Add Property</span>
        </button>
      ) : (
        <form
          onSubmit={handleCreateProperty}
          className={`p-3.5 sq-md border space-y-3 animate-fade-up ${
            darkMode
              ? 'bg-white/[0.04] border-[#D45060]/30'
              : 'bg-white/80 border-[#E8DFD3]'
          }`}
        >
            <div className="flex items-center justify-between">
              <span
                className={`text-[14px] font-semibold ${
                  darkMode ? 'text-[#F3E6D5]' : 'text-[#800020]'
                }`}
              >
                New Custom Property
              </span>
              <button
                type="button"
                onClick={() => setAddingProp(false)}
                className={`p-1 sq-xs ${
                  darkMode ? 'text-[#A8A29A] hover:text-white' : 'text-[#6E6E73]'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Tooltip content="Change icon" side="top">
                <button
                  type="button"
                  aria-label="Pick icon for new property"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setIconSearch('');
                    setIconPicker({
                      kind: 'new',
                      currentIcon: newPropIcon,
                      anchor: {
                        top: rect.top,
                        left: rect.left,
                        bottom: rect.bottom,
                        right: rect.right,
                    },
                  });
                }}
                className={`w-9 h-9 sq-sm border flex items-center justify-center shrink-0 transition-colors ${
                  darkMode
                    ? 'bg-[#121010] border-white/[0.1] text-[#D45060] hover:border-[#D45060]/60'
                    : 'bg-[#FFF9F2] border-black/[0.08] text-[#800020] hover:border-[#800020]/40'
                }`}
              >
                {renderPropertyIcon(newPropIcon, newPropType, undefined, 'w-4 h-4')}
              </button>
              </Tooltip>
              <input
                autoFocus
                value={newPropName}
                onChange={(e) => setNewPropName(e.target.value)}
                placeholder="Property name..."
                className={`flex-1 min-w-0 px-3 py-2 sq-sm border text-[14px] outline-none focus:ring-2 focus:ring-[#D45060]/25 ${
                  darkMode
                    ? 'bg-[#121010] border-white/[0.1] text-[#F5EFE6]'
                    : 'bg-[#FFF9F2] border-black/[0.08] text-[#1D1D1F] focus:bg-white'
                }`}
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {PROPERTY_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setNewPropType(opt.id);
                    if (opt.id === 'rating') setNewPropMaxRaw('5');
                    else if (opt.id === 'progress') setNewPropMaxRaw('10');
                  }}
                  className={`px-2 py-1.5 sq-xs text-[14px] font-medium transition-colors ${
                    newPropType === opt.id
                      ? 'bg-[#800020] text-white'
                      : darkMode
                        ? 'bg-white/[0.06] text-[#E6DDD0] hover:bg-white/[0.1]'
                        : 'bg-[#F3E6D5]/70 text-[#1D1D1F] hover:bg-[#F3E6D5]'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>

            {newPropType === 'progress' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className={`text-[13.5px] font-medium ${labelTextClass}`}>
                    Target / Max value
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newPropMaxRaw}
                    onChange={(e) => {
                      if (/^\d*\.?\d*$/.test(e.target.value)) {
                        setNewPropMaxRaw(e.target.value);
                      }
                    }}
                    className={`w-24 px-3 py-1.5 sq-sm border text-[14px] tabular-nums outline-none focus:ring-2 focus:ring-[#D45060]/25 ${
                      darkMode
                        ? 'bg-[#121010] border-white/[0.1] text-[#F5EFE6]'
                        : 'bg-[#FFF9F2] border-black/[0.08] text-[#1D1D1F] focus:bg-white'
                    }`}
                  />
                </div>

                <ColorSwatchStrip
                  label="Ring Color"
                  value={newPropRingColor}
                  defaultSwatchColor="#800020"
                  defaultTooltip="Default burgundy"
                  darkMode={darkMode}
                  onChange={setNewPropRingColor}
                  onOpenCustom={(anchor, currentHex) =>
                    setCustomColorModal({
                      kind: 'new-prop-ring',
                      currentHex,
                      anchor,
                    })
                  }
                />
              </div>
            )}

            {newPropType === 'rating' && (
              <div className="space-y-2.5">
                <ColorSwatchStrip
                  label="Chip Body Color"
                  value={newPropChipColor}
                  defaultSwatchColor="#EFECE6"
                  defaultTooltip="Neutral chip"
                  darkMode={darkMode}
                  onChange={setNewPropChipColor}
                  onOpenCustom={(anchor, currentHex) =>
                    setCustomColorModal({
                      kind: 'new-prop-chip',
                      currentHex,
                      anchor,
                    })
                  }
                />

                <ColorSwatchStrip
                  label="Star Icon Color"
                  value={newPropStarColor}
                  defaultSwatchColor="#FACC15"
                  defaultTooltip="Default yellow"
                  darkMode={darkMode}
                  onChange={setNewPropStarColor}
                  onOpenCustom={(anchor, currentHex) =>
                    setCustomColorModal({
                      kind: 'new-prop-star',
                      currentHex,
                      anchor,
                    })
                  }
                />
              </div>
            )}

            {(newPropType === 'dropdown' || newPropType === 'multi-select') && (
              <input
                value={newPropOptionsRaw}
                onChange={(e) => setNewPropOptionsRaw(e.target.value)}
                placeholder="Initial options (comma separated)"
                className={`w-full px-3 py-2 sq-sm border text-[14px] outline-none focus:ring-2 focus:ring-[#D45060]/25 ${
                  darkMode
                    ? 'bg-[#121010] border-white/[0.1] text-[#F5EFE6]'
                    : 'bg-[#FFF9F2] border-black/[0.08] text-[#1D1D1F] focus:bg-white'
                }`}
              />
            )}

            <div className={`flex items-center justify-end gap-2 pt-2 border-t ${hrClass}`}>
              <button
                type="button"
                onClick={() => setAddingProp(false)}
                className={`px-3 py-1.5 sq-xs text-[14px] font-medium ${
                  darkMode ? 'text-[#A8A29A] hover:text-white' : 'text-[#6E6E73] hover:bg-[#F3E6D5]/60'
                }`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 sq-xs bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-semibold transition-colors"
              >
                Add
              </button>
            </div>
          </form>
        )}

      {/* PORTAL: Notion-Style Searchable Lucide Icon Picker */}
      {iconPicker &&
        (() => {
          const pos = computeApplePopoverPosition(iconPicker.anchor, 278, 320, {
            align: 'left',
          });
          return createPortal(
            <div
              ref={portalRef}
              data-inspector-portal="true"
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
                zIndex: 9999,
              }}
              className={`w-[278px] apple-popover p-3 animate-apple-popover space-y-2.5 overflow-y-auto ${
                darkMode ? 'bg-[#211B19] text-[#F2EAE0] border-[rgba(243,230,213,0.12)]' : ''
              }`}
            >
              <div
                className={`flex items-center gap-2 px-2.5 py-1.5 sq-sm border focus-within:ring-2 focus-within:ring-[#D45060]/30 ${
                  darkMode
                    ? 'bg-[#2B221F] border-[rgba(243,230,213,0.12)] focus-within:bg-[#2E2522]'
                    : 'bg-[#F3E6D5]/60 border-black/[0.06] focus-within:bg-white'
                }`}
              >
                <Search className={`w-4 h-4 shrink-0 ${darkMode ? 'text-[#E87A88]' : 'text-[#800020]'}`} />
                <input
                  autoFocus
                  value={iconSearch}
                  onChange={(e) => setIconSearch(e.target.value)}
                  placeholder="Search icons..."
                  className={`w-full bg-transparent text-[14px] outline-none ${
                    darkMode ? 'text-[#F2EAE0] placeholder:text-[#857A6F]' : 'text-[#1D1D1F]'
                  }`}
                />
              </div>

              {filteredIcons.length === 0 ? (
                <div className={`py-4 text-center text-[14px] ${darkMode ? 'text-[#968B7F]' : 'text-[#6E6E73]'}`}>
                  No matching icons
                </div>
              ) : (
                <div className="grid grid-cols-6 gap-1.5">
                  {filteredIcons.map(({ name, label, Icon }) => {
                    const active = iconPicker.currentIcon === name;
                    return (
                      <Tooltip key={name} content={label} side="top">
                        <button
                          type="button"
                          aria-label={label}
                          onClick={() => applyPickedIcon(name)}
                          className={`h-9 sq-xs flex items-center justify-center transition-colors ${
                            active
                              ? darkMode
                                ? 'bg-[#9E1B3B] text-white'
                                : 'bg-[#800020] text-white'
                              : darkMode
                                ? 'text-[#C4B9AC] hover:bg-[#2B221F] hover:text-[#E87A88]'
                                : 'text-[#3A3A3C] hover:bg-[#F3E6D5]/80 hover:text-[#800020]'
                          }`}
                        >
                          <Icon className="w-[18px] h-[18px]" />
                        </button>
                      </Tooltip>
                    );
                  })}
                </div>
              )}

              <div className={`pt-2 border-t flex items-center justify-between ${darkMode ? 'border-[rgba(243,230,213,0.1)]' : 'border-black/[0.06]'}`}>
                <button
                  type="button"
                  onClick={() => applyPickedIcon(undefined)}
                  className={`inline-flex items-center gap-1.5 text-[14px] font-medium ${
                    darkMode ? 'text-[#968B7F] hover:text-[#E87A88]' : 'text-[#6E6E73] hover:text-[#800020]'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset to default</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIconPicker(null)}
                  className={`text-[14px] font-semibold ${darkMode ? 'text-[#E87A88]' : 'text-[#800020]'}`}
                >
                  Close
                </button>
              </div>
            </div>,
            document.body
          );
        })()}

      {/* PORTAL: Property Settings Menu (Rename / Type / Delete) */}
      {openPropMenu &&
        activeColForProp &&
        (() => {
          const pos = computeApplePopoverPosition(openPropMenu.anchor, 255, 340, {
            align: 'right',
          });
          return createPortal(
            <div
              ref={portalRef}
              data-inspector-portal="true"
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
                zIndex: 9999,
              }}
              className={`w-[255px] apple-popover p-3 animate-apple-popover space-y-3 overflow-y-auto ${
                darkMode ? 'bg-[#211B19] text-[#F2EAE0] border-[rgba(243,230,213,0.12)]' : ''
              }`}
            >
              <div>
                <label className={`block text-[14px] font-semibold mb-1 ${darkMode ? 'text-[#968B7F]' : 'text-[#6E6E73]'}`}>
                  Property Name
                </label>
                <input
                  value={activeColForProp.name}
                  onChange={(e) =>
                    updateColumn(activeColForProp.id, { name: e.target.value })
                  }
                  className={`w-full px-3 py-1.5 sq-sm border text-[14px] outline-none focus:ring-2 focus:ring-[#D45060]/30 ${
                    darkMode
                      ? 'bg-[#2B221F] border-[rgba(243,230,213,0.12)] text-[#F2EAE0] focus:bg-[#2E2522]'
                      : 'bg-[#F3E6D5]/60 border-black/[0.06] text-[#1D1D1F] focus:bg-white'
                  }`}
                />
              </div>

              <div>
                <div className={`text-[14px] font-semibold mb-1 ${darkMode ? 'text-[#968B7F]' : 'text-[#6E6E73]'}`}>
                  Property Type
                </div>
                <div className="space-y-0.5">
                  {PROPERTY_TYPE_OPTIONS.map((opt) => {
                    const isSelected = activeColForProp.type === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateColumn(activeColForProp.id, { type: opt.id })}
                        className={`w-full text-left px-2.5 py-1.5 sq-xs text-[14px] flex items-center justify-between transition-colors ${
                          isSelected
                            ? darkMode
                              ? 'bg-[#9E1B3B] text-white font-medium'
                              : 'bg-[#800020] text-white font-medium'
                            : darkMode
                              ? 'hover:bg-[#2B221F] text-[#F2EAE0]'
                              : 'hover:bg-[#F3E6D5]/60 text-[#1D1D1F]'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {isSelected && <Check className="w-4 h-4" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeColForProp.type === 'progress' && (
                <ColorSwatchStrip
                  label="Ring Color"
                  value={activeColForProp.ringColor || activeColForProp.accentColor}
                  defaultSwatchColor="#800020"
                  defaultTooltip="Default burgundy"
                  darkMode={darkMode}
                  onChange={(nextColor) =>
                    updateColumn(activeColForProp.id, {
                      ringColor: nextColor,
                      accentColor: undefined,
                    })
                  }
                  onOpenCustom={(anchor, currentHex) =>
                    setCustomColorModal({
                      kind: 'column-ring',
                      colId: activeColForProp.id,
                      currentHex,
                      anchor,
                    })
                  }
                />
              )}

              {activeColForProp.type === 'rating' && (
                <div className="space-y-2.5">
                  <ColorSwatchStrip
                    label="Chip Body Color"
                    value={activeColForProp.chipColor}
                    defaultSwatchColor="#EFECE6"
                    defaultTooltip="Neutral chip"
                    darkMode={darkMode}
                    onChange={(nextColor) =>
                      updateColumn(activeColForProp.id, { chipColor: nextColor })
                    }
                    onOpenCustom={(anchor, currentHex) =>
                      setCustomColorModal({
                        kind: 'column-chip',
                        colId: activeColForProp.id,
                        currentHex,
                        anchor,
                      })
                    }
                  />

                  <ColorSwatchStrip
                    label="Star Icon Color"
                    value={activeColForProp.starColor || activeColForProp.accentColor}
                    defaultSwatchColor="#FACC15"
                    defaultTooltip="Default yellow"
                    darkMode={darkMode}
                    onChange={(nextColor) =>
                      updateColumn(activeColForProp.id, {
                        starColor: nextColor,
                        accentColor: undefined,
                      })
                    }
                    onOpenCustom={(anchor, currentHex) =>
                      setCustomColorModal({
                        kind: 'column-star',
                        colId: activeColForProp.id,
                        currentHex,
                        anchor,
                      })
                    }
                  />
                </div>
              )}

              <div className={`pt-2 border-t flex items-center justify-between ${darkMode ? 'border-[rgba(243,230,213,0.1)]' : 'border-black/[0.06]'}`}>
                <button
                  type="button"
                  onClick={() => deleteColumn(activeColForProp.id)}
                  className={`inline-flex items-center gap-1.5 text-[14px] font-medium ${
                    darkMode ? 'text-[#E06575] hover:text-[#E87A88]' : 'text-[#D45060] hover:text-[#800020]'
                  }`}
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpenPropMenu(null)}
                  className={`text-[14px] font-semibold ${darkMode ? 'text-[#E87A88]' : 'text-[#800020]'}`}
                >
                  Done
                </button>
              </div>
            </div>,
            document.body
          );
        })()}

      {/* PORTAL: Dropdown / Multi-select Value Picker + Grip Reorder + ⋮ Menu (Rename / Recolor) */}
      {openCellMenu &&
        activeColForCell &&
        (() => {
          const pos = computeApplePopoverPosition(openCellMenu.anchor, 300, 360, {
            align: 'right',
          });
          return createPortal(
            <div
              ref={portalRef}
              data-inspector-portal="true"
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
                zIndex: 9999,
              }}
              className={`w-[300px] apple-popover p-3 animate-apple-popover overflow-y-auto ${
                darkMode ? 'bg-[#211B19] text-[#F2EAE0] border-[rgba(243,230,213,0.12)]' : ''
              }`}
            >
              <div
                ref={optionSortable.containerRef}
                className="relative max-h-64 overflow-y-auto space-y-1"
              >
                {optionSortable.displayedOrder.map((opt) => {
                  const currentVal = values[activeColForCell.id];
                  const isMulti = activeColForCell.type === 'multi-select';
                  const selectedList = Array.isArray(currentVal) ? currentVal : [];
                  const isSelected = isMulti
                    ? selectedList.includes(opt)
                    : currentVal === opt;
                  const preset = resolveOptionColor(
                    activeColForCell.optionColors?.[opt],
                    isMulti ? 'indigo' : 'blue',
                    darkMode
                  );
                  const isDraggingOpt = optionSortable.draggingId === opt;
                  const isOptMenuOpen = openOptionMenu === opt;
                  const isRenamingThis = renamingOption?.original === opt;
                  const isRecoloringThis = colorEditingOption === opt;

                  return (
                    <div
                      key={opt}
                      ref={optionSortable.registerItem(opt)}
                      className={`space-y-1.5 transition-shadow ${
                        isDraggingOpt
                          ? darkMode
                            ? 'opacity-80 bg-[#2B221F] sq-xs shadow-md z-20 relative'
                            : 'opacity-80 bg-white sq-xs shadow-md z-20 relative'
                          : ''
                      }`}
                    >
                      {isRenamingThis ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            renameOptionInColumn(activeColForCell, opt, renamingOption.draft);
                            setRenamingOption(null);
                          }}
                          className="flex items-center gap-1.5 px-1 py-1"
                        >
                          <input
                            autoFocus
                            value={renamingOption.draft}
                            onChange={(e) =>
                              setRenamingOption({ ...renamingOption, draft: e.target.value })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.stopPropagation();
                                setRenamingOption(null);
                              }
                            }}
                            className={`flex-1 min-w-0 px-2.5 py-1 sq-xs border text-[14px] outline-none focus:ring-2 focus:ring-[#D45060]/25 ${
                              darkMode
                                ? 'bg-[#2B221F] border-[rgba(243,230,213,0.14)] text-[#F2EAE0] focus:bg-[#2E2522]'
                                : 'bg-[#F3E6D5]/60 border-black/[0.08] text-[#1D1D1F] focus:bg-white'
                            }`}
                          />
                          <button
                            type="submit"
                            className={`px-2.5 py-1 sq-xs text-white text-[13.5px] font-semibold ${
                              darkMode ? 'bg-[#9E1B3B]' : 'bg-[#800020]'
                            }`}
                          >
                            Save
                          </button>
                        </form>
                      ) : (
                        <div className="group/opt flex items-center gap-1">
                          {/* Left Drag-Grip Handle (Replaces Colored Square Dot) */}
                          <Tooltip content="Drag to reorder" side="left">
                            <button
                              type="button"
                              aria-label={`Reorder ${opt}`}
                              onPointerDown={(e) => optionSortable.startDrag(opt, e)}
                              className={`p-1 sq-xs cursor-grab active:cursor-grabbing shrink-0 transition-colors ${
                                darkMode
                                  ? 'text-[#857A6F] hover:text-[#F2EAE0] hover:bg-[rgba(243,230,213,0.06)]'
                                  : 'text-[#A8A29E] hover:text-[#1C1917] hover:bg-black/[0.04]'
                              }`}
                            >
                              <GripVertical className="w-4 h-4" />
                            </button>
                          </Tooltip>

                          {/* Clean Pill Row */}
                          <button
                            type="button"
                            onClick={() => {
                              if (isMulti) {
                                const nextList = isSelected
                                  ? selectedList.filter((x) => x !== opt)
                                  : [...selectedList, opt];
                                setCellValue(activeColForCell.id, nextList);
                              } else {
                                setCellValue(activeColForCell.id, opt);
                                setOpenCellMenu(null);
                              }
                            }}
                            className={`flex-1 min-w-0 text-left px-2 py-1.5 sq-xs text-[14px] flex items-center justify-between transition-colors ${
                              isSelected
                                ? darkMode
                                  ? 'bg-[#2B221F]'
                                  : 'bg-[#F3E6D5]/70'
                                : darkMode
                                  ? 'hover:bg-[#2B221F]/70'
                                  : 'hover:bg-[#F3E6D5]/45'
                            }`}
                          >
                            <span
                              className="px-2.5 py-0.5 sq-xs text-[14px] font-medium truncate"
                              style={{ backgroundColor: preset.bg, color: preset.text }}
                            >
                              {opt}
                            </span>
                            {isSelected && <Check className={`w-4 h-4 shrink-0 ${darkMode ? 'text-[#E87A88]' : 'text-[#800020]'}`} />}
                          </button>

                          {/* Right ⋮ Action Trigger (Replaces Colored Square) */}
                          <Tooltip content="Rename or recolor" side="top">
                            <button
                              type="button"
                              aria-label={`Options for ${opt}`}
                              onClick={() => {
                                setColorEditingOption(null);
                                setRenamingOption(null);
                                setOpenOptionMenu((cur) => (cur === opt ? null : opt));
                              }}
                              className={`p-1.5 sq-xs shrink-0 transition-colors ${
                                isOptMenuOpen || isRecoloringThis
                                  ? darkMode
                                    ? 'bg-[#2B221F] text-[#E87A88]'
                                    : 'bg-[#F3E6D5] text-[#800020]'
                                  : darkMode
                                    ? 'text-[#968B7F] hover:text-[#F2EAE0] hover:bg-[rgba(243,230,213,0.08)]'
                                    : 'text-[#86868B] hover:text-[#1C1917] hover:bg-black/[0.05]'
                              }`}
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                          </Tooltip>
                        </div>
                      )}

                      {/* Compact ⋮ Action Choices: Rename & Recolor */}
                      {isOptMenuOpen && !isRenamingThis && (
                        <div
                          className={`ml-6 px-1.5 py-1 sq-sm border flex items-center gap-1.5 ${
                            darkMode
                              ? 'bg-[#27201D] border-[rgba(243,230,213,0.12)]'
                              : 'bg-[#FFF9F2] border-[#E8DFD3]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenOptionMenu(null);
                              setColorEditingOption(null);
                              setRenamingOption({ original: opt, draft: opt });
                            }}
                            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1 sq-xs text-[13.5px] font-medium transition-colors ${
                              darkMode
                                ? 'text-[#F2EAE0] hover:bg-[rgba(243,230,213,0.08)]'
                                : 'text-[#1C1917] hover:bg-black/[0.04]'
                            }`}
                          >
                            <Pencil className={`w-3.5 h-3.5 ${darkMode ? 'text-[#968B7F]' : 'text-[#78716C]'}`} />
                            <span>Rename</span>
                          </button>
                          <span className={`w-px h-4 ${darkMode ? 'bg-[rgba(243,230,213,0.14)]' : 'bg-black/[0.08]'}`} />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenOptionMenu(null);
                              setColorEditingOption((cur) => (cur === opt ? null : opt));
                            }}
                            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1 sq-xs text-[13.5px] font-medium transition-colors ${
                              darkMode
                                ? 'text-[#F2EAE0] hover:bg-[rgba(243,230,213,0.08)]'
                                : 'text-[#1C1917] hover:bg-black/[0.04]'
                            }`}
                          >
                            <Palette className={`w-3.5 h-3.5 ${darkMode ? 'text-[#968B7F]' : 'text-[#78716C]'}`} />
                            <span>Recolor</span>
                          </button>
                        </div>
                      )}

                      {/* Compact 5-Swatch Strip + Custom Color Picker Trigger */}
                      {isRecoloringThis && (
                        <div
                          className={`ml-6 px-2.5 py-2 sq-sm flex items-center justify-between gap-2 ${
                            darkMode ? 'bg-[#2B221F]' : 'bg-[#F3E6D5]/60'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            {CURATED_TAG_COLOR_PRESETS.map((c) => (
                              <Tooltip key={c.id} content={c.label} side="top">
                                <button
                                  type="button"
                                  aria-label={c.label}
                                  onClick={() => {
                                    setOptionColor(activeColForCell.id, opt, c.id);
                                    setColorEditingOption(null);
                                  }}
                                  className={`w-5 h-5 sq-xs transition-transform border ${
                                    darkMode ? 'border-[rgba(243,230,213,0.16)]' : 'border-black/10'
                                  } ${
                                    preset.id === c.id
                                      ? `scale-115 ring-2 ${darkMode ? 'ring-[#E87A88]' : 'ring-[#800020]'}`
                                      : 'hover:scale-110'
                                  }`}
                                  style={{ backgroundColor: c.dot }}
                                />
                              </Tooltip>
                            ))}
                          </div>

                          <Tooltip content="Custom color picker" side="top">
                            <button
                              type="button"
                              aria-label="Open custom color picker"
                              onClick={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              setCustomColorModal({
                                kind: 'option',
                                colId: activeColForCell.id,
                                option: opt,
                                currentHex: preset.dot,
                                anchor: {
                                  top: rect.top,
                                  left: rect.left,
                                  bottom: rect.bottom,
                                  right: rect.right,
                                },
                              });
                            }}
                            className={`w-6 h-6 sq-xs border flex items-center justify-center transition-colors shrink-0 ${
                              darkMode
                                ? 'bg-[#211B19] border-[rgba(243,230,213,0.16)] text-[#C4B9AC] hover:text-[#E87A88] hover:border-[#E87A88]/45'
                                : 'bg-white border-black/15 text-[#57534E] hover:text-[#800020] hover:border-[#800020]/40'
                            }`}
                          >
                            <Pipette className="w-3.5 h-3.5" />
                          </button>
                          </Tooltip>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addOptionToColumn(activeColForCell, newOptionText, true);
                  if (activeColForCell.type === 'dropdown') {
                    setOpenCellMenu(null);
                  }
                }}
                className={`mt-2.5 pt-2 border-t flex gap-1.5 ${
                  darkMode ? 'border-[rgba(243,230,213,0.1)]' : 'border-black/[0.06]'
                }`}
              >
                <input
                  value={newOptionText}
                  onChange={(e) => setNewOptionText(e.target.value)}
                  placeholder={
                    activeColForCell.type === 'multi-select' ? 'Add tag...' : 'New option...'
                  }
                  className={`flex-1 px-2.5 py-1.5 sq-sm border text-[14px] outline-none focus:ring-2 focus:ring-[#D45060]/25 ${
                    darkMode
                      ? 'bg-[#2B221F] border-[rgba(243,230,213,0.12)] text-[#F2EAE0] placeholder:text-[#857A6F] focus:bg-[#2E2522]'
                      : 'bg-[#F3E6D5]/60 border-black/[0.06] text-[#1D1D1F] focus:bg-white'
                  }`}
                />
                <button
                  type="submit"
                  className={`px-3 py-1.5 sq-sm text-white text-[14px] font-medium transition-colors ${
                    darkMode ? 'bg-[#9E1B3B] hover:bg-[#C43D56]' : 'bg-[#800020] hover:bg-[#D45060]'
                  }`}
                >
                  Add
                </button>
              </form>

              {activeColForCell.type === 'multi-select' && (
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setOpenCellMenu(null)}
                    className={`inline-flex items-center gap-1 text-[14px] ${
                      darkMode ? 'text-[#968B7F] hover:text-[#F2EAE0]' : 'text-[#6E6E73]'
                    }`}
                  >
                    <X className="w-3.5 h-3.5" /> Close
                  </button>
                </div>
              )}
            </div>,
            document.body
          );
        })()}

      {/* PORTAL: Custom Color Picker for Tag / Option or Property Accent */}
      {customColorModal && (
        <AppleColorPickerPopover
          anchor={customColorModal.anchor}
          target="text"
          value={customColorModal.currentHex}
          portalRef={customColorPortalRef}
          onChangeColor={(hex) => {
            if (customColorModal.kind === 'option') {
              setOptionColor(
                customColorModal.colId,
                customColorModal.option,
                hex || 'blue'
              );
            } else if (customColorModal.kind === 'column-chip') {
              updateColumn(customColorModal.colId, { chipColor: hex || undefined });
            } else if (customColorModal.kind === 'column-ring') {
              updateColumn(customColorModal.colId, {
                ringColor: hex || undefined,
                accentColor: undefined,
              });
            } else if (customColorModal.kind === 'column-star') {
              updateColumn(customColorModal.colId, {
                starColor: hex || undefined,
                accentColor: undefined,
              });
            } else if (customColorModal.kind === 'new-prop-chip') {
              setNewPropChipColor(hex || undefined);
            } else if (customColorModal.kind === 'new-prop-ring') {
              setNewPropRingColor(hex || undefined);
            } else {
              setNewPropStarColor(hex || undefined);
            }
            if (hex) {
              setCustomColorModal((cur) => (cur ? { ...cur, currentHex: hex } : null));
            }
          }}
          onClose={() => {
            setCustomColorModal(null);
            setColorEditingOption(null);
          }}
        />
      )}
    </div>
  );
};
