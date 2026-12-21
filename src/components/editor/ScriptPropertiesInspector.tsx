import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  MoreHorizontal,
  Pin,
  PinOff,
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
import { createId } from '../../utils/metrics';
import { OPTION_COLOR_PRESETS, resolveOptionColor } from '../../utils/optionColors';
import { type AnchorRect, computeApplePopoverPosition } from '../../utils/popoverPosition';
import {
  PROPERTY_ICON_CATALOG,
  renderPropertyIcon,
} from '../../utils/propertyIcons';

interface ScriptPropertiesInspectorProps {
  createdAt: string;
  updatedAt: string;
  fallbackDate: string;
  infoTable?: InfoTableData;
  pinned: boolean;
  darkMode?: boolean;
  onTogglePin: () => void;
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
];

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
  pinned,
  darkMode = false,
  onTogglePin,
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
  const [colorEditingOption, setColorEditingOption] = useState<string | null>(null);
  const [newOptionText, setNewOptionText] = useState('');

  // Add Property form state
  const [addingProp, setAddingProp] = useState(false);
  const [newPropName, setNewPropName] = useState('');
  const [newPropType, setNewPropType] = useState<InfoColumnType>('normal');
  const [newPropIcon, setNewPropIcon] = useState<string | undefined>(undefined);
  const [newPropOptionsRaw, setNewPropOptionsRaw] = useState('');

  const portalRef = useRef<HTMLDivElement>(null);

  const activeColForCell = openCellMenu
    ? columns.find((c) => c.id === openCellMenu.colId)
    : null;
  const activeColForProp = openPropMenu
    ? columns.find((c) => c.id === openPropMenu.colId)
    : null;

  useEffect(() => {
    if (!openCellMenu && !openPropMenu && !iconPicker) return;
    const handleOutside = (e: MouseEvent) => {
      if (portalRef.current?.contains(e.target as Node)) return;
      setOpenCellMenu(null);
      setOpenPropMenu(null);
      setIconPicker(null);
      setColorEditingOption(null);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenCellMenu(null);
        setOpenPropMenu(null);
        setIconPicker(null);
        setColorEditingOption(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openCellMenu, openPropMenu, iconPicker]);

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
      } else {
        if (Array.isArray(prevVal)) nextVals[colId] = prevVal[0] || '';
        else if (typeof prevVal === 'boolean') nextVals[colId] = prevVal ? 'Yes' : '';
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
      width: 150,
    };

    const initialVal: InfoCellValue =
      newPropType === 'checkbox'
        ? false
        : newPropType === 'multi-select'
          ? []
          : '';

    emitInfoTable({
      columns: [...columns, newCol],
      values: { ...values, [colId]: initialVal },
    });

    setNewPropName('');
    setNewPropType('normal');
    setNewPropIcon(undefined);
    setNewPropOptionsRaw('');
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

  const dividerClass = darkMode ? 'border-white/[0.07]' : 'border-black/[0.06]';
  const labelTextClass = darkMode ? 'text-[#A8A29A]' : 'text-[#6E6E73]';
  const iconColorClass = darkMode ? 'text-[#D45060]' : 'text-[#800020]/75';

  return (
    <aside
      aria-label="Script Properties Inspector"
      className={`h-full flex flex-col w-full border-l transition-colors duration-300 ${
        darkMode
          ? 'bg-[#121010] border-white/[0.07] text-[#F5EFE6]'
          : 'bg-[#FFF9F2] border-[#F3E6D5] text-[#1D1D1F]'
      }`}
    >
      {/* Inspector Header */}
      <div
        className={`px-5 py-4 border-b flex items-center justify-between gap-2 ${
          darkMode ? 'border-white/[0.07]' : 'border-[#F3E6D5]'
        }`}
      >
        <div className="min-w-0">
          <h2
            className={`text-[17px] font-bold truncate ${
              darkMode ? 'text-[#F5EFE6]' : 'text-[#1D1D1F]'
            }`}
          >
            Script Properties
          </h2>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onTogglePin}
            title={pinned ? 'Unpin inspector drawer' : 'Pin inspector always visible'}
            aria-label={pinned ? 'Unpin inspector drawer' : 'Pin inspector always visible'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sq-xs text-[14px] font-medium transition-colors ${
              pinned
                ? 'bg-[#800020] text-white'
                : darkMode
                  ? 'bg-white/[0.06] text-[#B8B0A6] hover:text-white hover:bg-white/[0.1]'
                  : 'bg-[#F3E6D5]/75 text-[#6E6E73] hover:text-[#800020] hover:bg-[#F3E6D5]'
            }`}
          >
            {pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
            <span>{pinned ? 'Pinned' : 'Pin'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close inspector"
            aria-label="Close inspector"
            className={`p-1.5 sq-xs transition-colors ${
              darkMode
                ? 'text-[#B8B0A6] hover:text-white hover:bg-white/[0.08]'
                : 'text-[#6E6E73] hover:text-[#800020] hover:bg-[#F3E6D5]/70'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Unified Flat Inspector Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        <div
          className={`sq-md border overflow-hidden divide-y ${
            darkMode
              ? 'bg-[#181515] border-white/[0.08] divide-white/[0.06]'
              : 'bg-white border-black/[0.06] divide-black/[0.06] shadow-2xs'
          }`}
        >
          {/* Auto-Captured System Dates (Flat 2-Column Rows with Clickable Icon) */}
          <div className="flex items-center gap-2 px-3.5 py-2.5 min-h-[44px]">
            <div className="w-[40%] shrink-0 flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                title="Change icon"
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
              <span className={`text-[14px] font-medium truncate ${labelTextClass}`}>
                Created
              </span>
            </div>
            <div className="flex-1 min-w-0 px-2 text-[14px] font-medium tabular-nums truncate">
              {formatSystemDate(createdAt || fallbackDate)}
            </div>
          </div>

          <div className="flex items-center gap-2 px-3.5 py-2.5 min-h-[44px]">
            <div className="w-[40%] shrink-0 flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                title="Change icon"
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
                    : 'hover:bg-[#F3E6D5]/80 hover:ring-1 hover:ring-[#800020]/25'
                }`}
              >
                {renderPropertyIcon(
                  systemIcons.updated,
                  undefined,
                  'updated',
                  `w-4 h-4 ${iconColorClass}`
                )}
              </button>
              <span className={`text-[14px] font-medium truncate ${labelTextClass}`}>
                Updated
              </span>
            </div>
            <div className="flex-1 min-w-0 px-2 text-[14px] font-medium tabular-nums truncate">
              {formatSystemDate(updatedAt, true)}
            </div>
          </div>

          {/* Flat 2-Column Property Rows */}
          {columns.length === 0 ? (
            <div className="px-4 py-4 text-center space-y-2.5">
              <p className={`text-[14px] ${labelTextClass}`}>
                No custom properties yet.
              </p>
              <button
                type="button"
                onClick={onInitializeDefaults}
                className={`w-full px-3 py-2 sq-sm text-[14px] font-semibold transition-colors ${
                  darkMode
                    ? 'bg-[#800020] hover:bg-[#D45060] text-white'
                    : 'bg-[#F3E6D5]/75 hover:bg-[#F3E6D5] text-[#800020]'
                }`}
              >
                Add Standard Fields (Genre, Year, Status...)
              </button>
            </div>
          ) : (
            columns.map((col) => {
              const val = values[col.id];
              const isRowMenuOpen = openPropMenu?.colId === col.id;

              return (
                <div
                  key={col.id}
                  className="group/row flex items-center gap-2 px-3.5 py-2.5 min-h-[46px]"
                >
                  {/* Left Key Column (~40% width) */}
                  <div className="w-[40%] shrink-0 flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      title="Change icon"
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
                    <span
                      title={col.name}
                      className={`text-[14px] font-medium truncate ${labelTextClass}`}
                    >
                      {col.name}
                    </span>
                  </div>

                  {/* Right Value Column (~60% width) + Hover Actions (...) */}
                  <div className="flex-1 min-w-0 flex items-center gap-1">
                    <div className="flex-1 min-w-0">
                      {(col.type === 'normal' || col.type === 'number') && (
                        <input
                          type={col.type === 'number' ? 'number' : 'text'}
                          inputMode={col.type === 'number' ? 'decimal' : undefined}
                          value={typeof val === 'string' ? val : ''}
                          onChange={(e) => setCellValue(col.id, e.target.value)}
                          placeholder={col.type === 'number' ? 'Empty' : 'Empty'}
                          className={`w-full px-2 py-1 sq-xs bg-transparent text-[14px] outline-none transition-colors ${
                            darkMode
                              ? 'text-[#F5EFE6] placeholder:text-[#6E665F] hover:bg-white/[0.04] focus:bg-white/[0.07] focus:ring-1 focus:ring-[#D45060]/45'
                              : 'text-[#1D1D1F] placeholder:text-[#B5B0A8] hover:bg-[#FFF9F2] focus:bg-[#FFF9F2] focus:ring-1 focus:ring-[#D45060]/40'
                          }`}
                        />
                      )}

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
                                'blue'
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
                            <span className="text-[14px] text-[#AEAEB2]">Select...</span>
                          )}
                          <ChevronDown className="w-4 h-4 text-[#86868B] shrink-0 opacity-60" />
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
                                  'indigo'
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
                              <span className="text-[14px] text-[#AEAEB2]">Empty</span>
                            )}
                          </span>
                          <ChevronDown className="w-4 h-4 text-[#86868B] shrink-0 opacity-60" />
                        </button>
                      )}
                    </div>

                    {/* Hover / Focus Revealed Row Options (...) */}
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
                      title="Property options"
                      aria-label={`Edit ${col.name}`}
                      className={`p-1 sq-xs shrink-0 transition-all ${
                        isRowMenuOpen
                          ? 'opacity-100 pointer-events-auto bg-[#F3E6D5]/80 text-[#800020]'
                          : `opacity-0 pointer-events-none group-hover/row:opacity-100 group-hover/row:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto ${
                              darkMode
                                ? 'text-[#A8A29A] hover:text-white hover:bg-white/[0.08]'
                                : 'text-[#86868B] hover:text-[#800020] hover:bg-[#F3E6D5]/70'
                            }`
                      }`}
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}

          {/* Bottom Full-Width Ghost / Squircle "+ Add Property" Row */}
          {!addingProp && (
            <button
              type="button"
              onClick={() => setAddingProp(true)}
              className={`w-full flex items-center gap-2 px-3.5 py-2.5 text-[14px] font-medium transition-colors ${
                darkMode
                  ? 'text-[#D45060] hover:bg-white/[0.05]'
                  : 'text-[#800020] hover:bg-[#F3E6D5]/60'
              }`}
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Add Property</span>
            </button>
          )}
        </div>

        {/* Inline New Property Form (with Lucide Icon Picker) */}
        {addingProp && (
          <form
            onSubmit={handleCreateProperty}
            className={`p-3.5 sq-md border space-y-3 animate-fade-up ${
              darkMode
                ? 'bg-[#181515] border-[#D45060]/30'
                : 'bg-white border-[#800020]/20 shadow-sm'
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
              <button
                type="button"
                title="Change icon"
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
                  onClick={() => setNewPropType(opt.id)}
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

            <div className={`flex items-center justify-end gap-2 pt-1 border-t ${dividerClass}`}>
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
      </div>

      {/* PORTAL: Notion-Style Searchable Lucide Icon Picker */}
      {iconPicker &&
        (() => {
          const pos = computeApplePopoverPosition(iconPicker.anchor, 278, 320, {
            align: 'left',
          });
          return createPortal(
            <div
              ref={portalRef}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
                zIndex: 9999,
              }}
              className="w-[278px] apple-popover p-3 animate-apple-popover space-y-2.5 overflow-y-auto"
            >
              <div className="flex items-center gap-2 px-2.5 py-1.5 sq-sm bg-[#F3E6D5]/60 border border-black/[0.06] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#D45060]/30">
                <Search className="w-4 h-4 text-[#800020] shrink-0" />
                <input
                  autoFocus
                  value={iconSearch}
                  onChange={(e) => setIconSearch(e.target.value)}
                  placeholder="Search icons..."
                  className="w-full bg-transparent text-[14px] text-[#1D1D1F] outline-none"
                />
              </div>

              {filteredIcons.length === 0 ? (
                <div className="py-4 text-center text-[14px] text-[#6E6E73]">
                  No matching icons
                </div>
              ) : (
                <div className="grid grid-cols-6 gap-1.5">
                  {filteredIcons.map(({ name, label, Icon }) => {
                    const active = iconPicker.currentIcon === name;
                    return (
                      <button
                        key={name}
                        type="button"
                        title={label}
                        aria-label={label}
                        onClick={() => applyPickedIcon(name)}
                        className={`h-9 sq-xs flex items-center justify-center transition-colors ${
                          active
                            ? 'bg-[#800020] text-white'
                            : 'text-[#3A3A3C] hover:bg-[#F3E6D5]/80 hover:text-[#800020]'
                        }`}
                      >
                        <Icon className="w-[18px] h-[18px]" />
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="pt-2 border-t border-black/[0.06] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => applyPickedIcon(undefined)}
                  className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#6E6E73] hover:text-[#800020]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset to default</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIconPicker(null)}
                  className="text-[14px] font-semibold text-[#800020]"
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
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
                zIndex: 9999,
              }}
              className="w-[255px] apple-popover p-3 animate-apple-popover space-y-3 overflow-y-auto"
            >
              <div>
                <label className="block text-[14px] font-semibold text-[#6E6E73] mb-1">
                  Property Name
                </label>
                <input
                  value={activeColForProp.name}
                  onChange={(e) =>
                    updateColumn(activeColForProp.id, { name: e.target.value })
                  }
                  className="w-full px-3 py-1.5 sq-sm bg-[#F3E6D5]/60 border border-black/[0.06] text-[14px] outline-none focus:bg-white focus:ring-2 focus:ring-[#D45060]/30"
                />
              </div>

              <div>
                <div className="text-[14px] font-semibold text-[#6E6E73] mb-1">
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
                            ? 'bg-[#800020] text-white font-medium'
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

              <div className="pt-2 border-t border-black/[0.06] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => deleteColumn(activeColForProp.id)}
                  className="inline-flex items-center gap-1.5 text-[14px] text-[#D45060] hover:text-[#800020] font-medium"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpenPropMenu(null)}
                  className="text-[14px] font-semibold text-[#800020]"
                >
                  Done
                </button>
              </div>
            </div>,
            document.body
          );
        })()}

      {/* PORTAL: Dropdown / Multi-select Value Picker + Custom Option Color Dots */}
      {openCellMenu &&
        activeColForCell &&
        (() => {
          const pos = computeApplePopoverPosition(openCellMenu.anchor, 285, 320, {
            align: 'right',
          });
          return createPortal(
            <div
              ref={portalRef}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
                zIndex: 9999,
              }}
              className="w-[285px] apple-popover p-3 animate-apple-popover overflow-y-auto"
            >
              <div className="max-h-56 overflow-y-auto space-y-1">
                {(activeColForCell.options || []).map((opt) => {
                  const currentVal = values[activeColForCell.id];
                  const isMulti = activeColForCell.type === 'multi-select';
                  const selectedList = Array.isArray(currentVal) ? currentVal : [];
                  const isSelected = isMulti
                    ? selectedList.includes(opt)
                    : currentVal === opt;
                  const preset = resolveOptionColor(
                    activeColForCell.optionColors?.[opt],
                    isMulti ? 'indigo' : 'blue'
                  );

                  return (
                    <div key={opt} className="space-y-1">
                      <div className="flex items-center gap-1.5">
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
                          className={`flex-1 text-left px-2 py-1.5 sq-xs text-[14px] flex items-center justify-between transition-colors ${
                            isSelected ? 'bg-[#F3E6D5]/70' : 'hover:bg-[#F3E6D5]/45'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 sq-xs shrink-0"
                              style={{ backgroundColor: preset.dot }}
                            />
                            <span
                              className="px-2.5 py-0.5 sq-xs text-[14px] font-medium truncate"
                              style={{ backgroundColor: preset.bg, color: preset.text }}
                            >
                              {opt}
                            </span>
                          </span>
                          {isSelected && <Check className="w-4 h-4 text-[#800020] shrink-0" />}
                        </button>

                        <button
                          type="button"
                          title="Change option color"
                          onClick={() =>
                            setColorEditingOption((cur) => (cur === opt ? null : opt))
                          }
                          className="p-1.5 sq-xs hover:bg-black/[0.05] shrink-0"
                        >
                          <span
                            className="block w-3.5 h-3.5 sq-xs border border-black/15"
                            style={{ backgroundColor: preset.dot }}
                          />
                        </button>
                      </div>

                      {colorEditingOption === opt && (
                        <div className="px-2 py-1.5 sq-sm bg-[#F3E6D5]/60 flex items-center justify-between gap-1">
                          {OPTION_COLOR_PRESETS.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              title={c.label}
                              onClick={() => {
                                setOptionColor(activeColForCell.id, opt, c.id);
                                setColorEditingOption(null);
                              }}
                              className={`w-4 h-4 sq-xs transition-transform ${
                                preset.id === c.id ? 'scale-125 ring-2 ring-black/25' : ''
                              }`}
                              style={{ backgroundColor: c.dot }}
                            />
                          ))}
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
                className="mt-2.5 pt-2 border-t border-black/[0.06] flex gap-1.5"
              >
                <input
                  value={newOptionText}
                  onChange={(e) => setNewOptionText(e.target.value)}
                  placeholder={
                    activeColForCell.type === 'multi-select' ? 'Add tag...' : 'New option...'
                  }
                  className="flex-1 px-2.5 py-1.5 sq-sm bg-[#F3E6D5]/60 border border-black/[0.06] text-[14px] outline-none focus:bg-white focus:ring-2 focus:ring-[#D45060]/25"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 sq-sm bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-medium transition-colors"
                >
                  Add
                </button>
              </form>

              {activeColForCell.type === 'multi-select' && (
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setOpenCellMenu(null)}
                    className="inline-flex items-center gap-1 text-[14px] text-[#6E6E73]"
                  >
                    <X className="w-3.5 h-3.5" /> Close
                  </button>
                </div>
              )}
            </div>,
            document.body
          );
        })()}
    </aside>
  );
};
