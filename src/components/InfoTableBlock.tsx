import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckSquare,
  ChevronDown,
  List,
  Pencil,
  Plus,
  Tags,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import type {
  InfoCellValue,
  InfoColumnDef,
  InfoColumnType,
  InfoTableData,
} from '../types/scripty';
import {
  clampProgressRating,
  createId,
  normalizeProgressRatingValue,
  normalizeRatingValue,
} from '../utils/metrics';
import { OPTION_COLOR_PRESETS, resolveOptionColor } from '../utils/optionColors';
import { type AnchorRect, computeApplePopoverPosition } from '../utils/popoverPosition';
import { ProgressRing, YellowStarIcon } from './PropertyValueVisuals';
import { Tooltip } from './Tooltip';

interface InfoTableBlockProps {
  data: InfoTableData;
  darkMode?: boolean;
  onChange: (next: InfoTableData) => void;
  onRemoveTable: () => void;
}

const COLUMN_TYPE_OPTIONS: { id: InfoColumnType; label: string }[] = [
  { id: 'normal', label: 'Normal (Text / Number)' },
  { id: 'dropdown', label: 'Dropdown (Single Select)' },
  { id: 'multi-select', label: 'Multi-select (Tags)' },
  { id: 'checkbox', label: 'Checkbox' },
  { id: 'progress', label: 'Progress (Value / Max)' },
  { id: 'rating', label: 'Rating (Star Score)' },
];

export const InfoTableBlock: React.FC<InfoTableBlockProps> = ({
  data,
  darkMode = false,
  onChange,
  onRemoveTable,
}) => {
  const [openColMenu, setOpenColMenu] = useState<{
    colId: string;
    anchor: AnchorRect;
  } | null>(null);
  const [openCellMenu, setOpenCellMenu] = useState<{
    colId: string;
    anchor: AnchorRect;
  } | null>(null);
  const [colTypeHighlightIdx, setColTypeHighlightIdx] = useState(0);
  const [cellOptionHighlightIdx, setCellOptionHighlightIdx] = useState(0);
  const [colorEditingOption, setColorEditingOption] = useState<string | null>(null);
  const [newOptionText, setNewOptionText] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(data.title || 'Script Properties');

  const portalRef = useRef<HTMLDivElement>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  const activeColForHeader = openColMenu
    ? data.columns.find((c) => c.id === openColMenu.colId)
    : null;
  const activeColForCell = openCellMenu
    ? data.columns.find((c) => c.id === openCellMenu.colId)
    : null;

  const updateColumn = (colId: string, patch: Partial<InfoColumnDef>) => {
    const nextCols = data.columns.map((c) => (c.id === colId ? { ...c, ...patch } : c));
    const nextVals = { ...data.values };

    if (patch.type) {
      const prevVal = nextVals[colId];
      if (patch.type === 'checkbox') {
        nextVals[colId] = prevVal === true || prevVal === 'true' || prevVal === 'Yes';
      } else if (patch.type === 'multi-select') {
        if (Array.isArray(prevVal)) {
          nextVals[colId] = prevVal;
        } else if (typeof prevVal === 'string' && prevVal.trim()) {
          nextVals[colId] = [prevVal.trim()];
        } else {
          nextVals[colId] = [];
        }
      } else {
        if (Array.isArray(prevVal)) {
          nextVals[colId] = prevVal[0] || '';
        } else if (typeof prevVal === 'boolean') {
          nextVals[colId] = prevVal ? 'Yes' : '';
        }
      }
    }

    onChange({ columns: nextCols, values: nextVals });
  };

  const setOptionColor = (colId: string, optionName: string, colorId: string) => {
    const nextCols = data.columns.map((c) => {
      if (c.id !== colId) return c;
      return {
        ...c,
        optionColors: {
          ...(c.optionColors || {}),
          [optionName]: colorId,
        },
      };
    });
    onChange({ ...data, columns: nextCols });
  };

  const startColumnResize = (e: React.MouseEvent, col: InfoColumnDef) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = col.width || 150;

    const onMove = (moveEvent: MouseEvent) => {
      const delta = moveEvent.clientX - startX;
      const nextWidth = Math.max(85, Math.min(480, Math.round(startWidth + delta)));
      const latest = dataRef.current;
      onChange({
        ...latest,
        columns: latest.columns.map((c) =>
          c.id === col.id ? { ...c, width: nextWidth } : c
        ),
      });
    };

    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
    };

    document.body.style.cursor = 'col-resize';
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  const addColumn = () => {
    const colId = createId('col');
    onChange({
      columns: [
        ...data.columns,
        {
          id: colId,
          name: `Field ${data.columns.length + 1}`,
          type: 'normal',
          options: [],
          optionColors: {},
          width: 145,
        },
      ],
      values: { ...data.values, [colId]: '' },
    });
  };

  const deleteColumn = (colId: string) => {
    const nextVals = { ...data.values };
    delete nextVals[colId];
    onChange({
      columns: data.columns.filter((c) => c.id !== colId),
      values: nextVals,
    });
    setOpenColMenu(null);
  };

  const setCellValue = (colId: string, val: InfoCellValue) => {
    onChange({
      ...data,
      values: { ...data.values, [colId]: val },
    });
  };

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (portalRef.current && portalRef.current.contains(e.target as Node)) return;
      setOpenColMenu(null);
      setOpenCellMenu(null);
      setColorEditingOption(null);
    };
    const handleResize = () => {
      setOpenColMenu(null);
      setOpenCellMenu(null);
      setColorEditingOption(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenColMenu(null);
        setOpenCellMenu(null);
        setColorEditingOption(null);
        return;
      }

      if (isInputFocused) return;

      if (openColMenu && activeColForHeader) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setColTypeHighlightIdx((i) => (i + 1) % COLUMN_TYPE_OPTIONS.length);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setColTypeHighlightIdx(
            (i) => (i - 1 + COLUMN_TYPE_OPTIONS.length) % COLUMN_TYPE_OPTIONS.length
          );
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const chosen = COLUMN_TYPE_OPTIONS[colTypeHighlightIdx];
          if (chosen) {
            updateColumn(activeColForHeader.id, { type: chosen.id });
          }
        }
      } else if (openCellMenu && activeColForCell) {
        const opts = activeColForCell.options || [];
        if (opts.length === 0) return;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setCellOptionHighlightIdx((i) => (i + 1) % opts.length);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setCellOptionHighlightIdx((i) => (i - 1 + opts.length) % opts.length);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const chosen = opts[cellOptionHighlightIdx];
          if (!chosen) return;
          if (activeColForCell.type === 'multi-select') {
            const currentVal = dataRef.current.values[activeColForCell.id];
            const selectedList = Array.isArray(currentVal) ? currentVal : [];
            const nextList = selectedList.includes(chosen)
              ? selectedList.filter((x) => x !== chosen)
              : [...selectedList, chosen];
            setCellValue(activeColForCell.id, nextList);
          } else {
            setCellValue(activeColForCell.id, chosen);
            setOpenCellMenu(null);
          }
        }
      }
    };

    if (openColMenu || openCellMenu) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('keydown', handleKeyDown);
      window.addEventListener('resize', handleResize);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  });

  const addOptionToColumn = (col: InfoColumnDef, opt: string, selectImmediately: boolean) => {
    const trimmed = opt.trim();
    if (!trimmed) return;
    const existing = col.options || [];
    const updatedOpts = existing.includes(trimmed) ? existing : [...existing, trimmed];
    const nextColors = { ...(col.optionColors || {}) };
    if (!nextColors[trimmed]) {
      const preset =
        OPTION_COLOR_PRESETS[updatedOpts.length % OPTION_COLOR_PRESETS.length];
      nextColors[trimmed] = preset.id;
    }

    const nextCols = data.columns.map((c) =>
      c.id === col.id ? { ...c, options: updatedOpts, optionColors: nextColors } : c
    );
    const nextVals = { ...data.values };

    if (selectImmediately) {
      if (col.type === 'multi-select') {
        const cur = Array.isArray(nextVals[col.id]) ? (nextVals[col.id] as string[]) : [];
        nextVals[col.id] = cur.includes(trimmed) ? cur : [...cur, trimmed];
      } else {
        nextVals[col.id] = trimmed;
      }
    }

    onChange({ columns: nextCols, values: nextVals });
    setNewOptionText('');
  };

  const typeIcon = (type: InfoColumnType) => {
    switch (type) {
      case 'dropdown':
        return <List className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />;
      case 'multi-select':
        return <Tags className="w-4 h-4 text-[var(--sc-accent-soft)] shrink-0" />;
      case 'checkbox':
        return <CheckSquare className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />;
      default:
        return <Type className="w-4 h-4 text-[var(--sc-muted)] shrink-0" />;
    }
  };

  const displayTitle = data.title?.trim() || 'Script Properties';

  const commitTitleEdit = () => {
    const nextTitle = draftTitle.trim() || 'Script Properties';
    setEditingTitle(false);
    setDraftTitle(nextTitle);
    if (nextTitle !== displayTitle) {
      onChange({ ...data, title: nextTitle });
    }
  };

  return (
    <div className="my-4 sq-lg border border-[var(--sc-border-neutral)] bg-[var(--sc-surface)] shadow-xs overflow-hidden">
      <div className="px-4 py-2.5 bg-[var(--sc-inset)]/75 border-b border-[var(--sc-border-neutral)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--sc-text)] min-w-0 flex-1">
          {editingTitle ? (
            <input
              autoFocus
              value={draftTitle}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitleEdit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitTitleEdit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setDraftTitle(displayTitle);
                  setEditingTitle(false);
                }
              }}
              aria-label="Table name"
              className="min-w-[180px] max-w-xs px-2.5 py-0.5 sq-xs bg-[var(--sc-surface)] border border-[var(--sc-accent-soft)]/50 text-[15px] font-semibold text-[var(--sc-text)] outline-none focus:ring-2 focus:ring-[var(--sc-accent-soft)]/25"
            />
          ) : (
            <Tooltip content="Click to rename table" side="top">
              <button
                type="button"
                onClick={() => {
                  setDraftTitle(displayTitle);
                  setEditingTitle(true);
                }}
                className="group/title inline-flex items-center gap-1.5 px-2 py-0.5 -mx-2 sq-xs text-[15px] font-semibold text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)] transition-colors truncate"
              >
                <span className="truncate">{displayTitle}</span>
                <Pencil className="w-3.5 h-3.5 text-[var(--sc-muted-soft)] opacity-0 group-hover/title:opacity-100 transition-opacity shrink-0" />
              </button>
            </Tooltip>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={addColumn}
            className="inline-flex items-center gap-1 px-3 py-1 sq-xs bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] hover:border-[var(--sc-accent-soft)]/50 text-[14px] font-medium text-[var(--sc-text)] transition-colors"
          >
            <Plus className="w-4 h-4 text-[var(--sc-accent)]" />
            <span>Column</span>
          </button>
          <Tooltip content="Remove table" side="top">
            <button
              type="button"
              onClick={onRemoveTable}
              aria-label="Remove table"
              className="p-1.5 sq-xs text-[var(--sc-muted-soft)] hover:text-[var(--sc-accent-soft)] hover:bg-[var(--sc-accent-tint)] transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="table-fixed text-left border-collapse w-max min-w-full">
          <colgroup>
            {data.columns.map((col) => (
              <col key={col.id} style={{ width: `${col.width || 150}px` }} />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b border-[var(--sc-border-neutral)] bg-[var(--sc-bg)]">
              {data.columns.map((col) => (
                <th
                  key={col.id}
                  className="relative px-3 py-2.5 border-r last:border-r-0 border-[var(--sc-border-neutral)] select-none"
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setOpenCellMenu(null);
                      setColorEditingOption(null);
                      setColTypeHighlightIdx(
                        Math.max(
                          0,
                          COLUMN_TYPE_OPTIONS.findIndex((o) => o.id === col.type)
                        )
                      );
                      setOpenColMenu((cur) =>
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
                    className="w-full flex items-center justify-between gap-1.5 text-[14px] font-semibold text-[var(--sc-text-secondary)] hover:text-[var(--sc-accent)] pr-1.5"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      {typeIcon(col.type)}
                      <span className="truncate">{col.name}</span>
                    </span>
                    <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
                  </button>

                  {/* Drag Resize Handle */}
                  <Tooltip content="Drag to resize column" side="top">
                    <div
                      onMouseDown={(e) => startColumnResize(e, col)}
                      className="absolute top-0 right-0 w-2 h-full cursor-col-resize hover:bg-[var(--sc-accent-soft)]/45 active:bg-[var(--sc-accent-cta)] transition-colors"
                    />
                  </Tooltip>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            <tr>
              {data.columns.map((col) => {
                const val = data.values[col.id];

                return (
                  <td
                    key={col.id}
                    className="px-3 py-3 border-r last:border-r-0 border-[var(--sc-border-neutral)] align-middle overflow-hidden"
                  >
                    {(col.type === 'normal' || col.type === 'number') && (
                      <input
                        value={
                          typeof val === 'string' || typeof val === 'number'
                            ? String(val)
                            : ''
                        }
                        onChange={(e) => setCellValue(col.id, e.target.value)}
                        placeholder="Enter value..."
                        style={{ fontFamily: 'inherit' }}
                        className="w-full bg-transparent text-[14px] text-[var(--sc-text)] placeholder:font-[inherit] placeholder:text-[var(--sc-muted-soft)] outline-none"
                      />
                    )}

                    {col.type === 'progress' &&
                      (() => {
                        const prog = normalizeProgressRatingValue(val, 10) ?? {
                          value: 0,
                          max: 10,
                        };
                        return (
                          <div className="flex items-center gap-1.5">
                            <ProgressRing
                              value={prog.value}
                              max={prog.max}
                              size={15}
                              color={col.ringColor || col.accentColor}
                            />
                            <input
                              type="number"
                              step="any"
                              min={0}
                              max={prog.max}
                              value={prog.value}
                              onChange={(e) => {
                                const n = Number.parseFloat(e.target.value);
                                setCellValue(
                                  col.id,
                                  clampProgressRating(Number.isFinite(n) ? n : 0, prog.max)
                                );
                              }}
                              className="w-12 bg-transparent text-[14px] text-[var(--sc-text)] tabular-nums outline-none"
                            />
                            <span className="text-[var(--sc-muted-soft)]">/</span>
                            <input
                              type="number"
                              step="any"
                              min={1}
                              value={prog.max}
                              onChange={(e) => {
                                const m = Number.parseFloat(e.target.value);
                                setCellValue(
                                  col.id,
                                  clampProgressRating(prog.value, Number.isFinite(m) && m > 0 ? m : 1)
                                );
                              }}
                              className="w-12 bg-transparent text-[14px] text-[var(--sc-muted)] tabular-nums outline-none"
                            />
                          </div>
                        );
                      })()}

                    {col.type === 'rating' &&
                      (() => {
                        const rat = normalizeRatingValue(val);
                        return (
                          <div className="flex items-center gap-1.5">
                            <YellowStarIcon
                              size={14}
                              filled={rat !== null}
                              color={col.starColor || col.accentColor}
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              placeholder="Empty"
                              value={
                                typeof val === 'string'
                                  ? val
                                  : rat !== null
                                    ? String(rat)
                                    : ''
                              }
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (!/^-?\d*\.?\d*$/.test(raw)) return;
                                setCellValue(col.id, raw);
                              }}
                              className="w-16 bg-transparent text-[14px] text-[var(--sc-text)] tabular-nums outline-none"
                            />
                          </div>
                        );
                      })()}

                    {col.type === 'checkbox' && (
                      <button
                        type="button"
                        onClick={() => setCellValue(col.id, !val)}
                        className={`inline-flex items-center gap-2 px-3 py-1 sq-xs text-[14px] font-medium transition-colors ${
                          val
                            ? 'bg-[var(--sc-success-bg)] text-[var(--sc-success-text)]'
                            : 'bg-[var(--sc-hover-neutral)] text-[var(--sc-muted)]'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            val
                              ? 'bg-[#34C759] border-[#34C759] text-white'
                              : 'border-[var(--sc-border-strong)] bg-[var(--sc-surface)]'
                          }`}
                        >
                          {val && <Check className="w-3 h-3" />}
                        </span>
                        <span>{val ? 'Yes' : 'No'}</span>
                      </button>
                    )}

                    {col.type === 'dropdown' && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setOpenColMenu(null);
                          setColorEditingOption(null);
                          setCellOptionHighlightIdx(0);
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
                        className="w-full text-left flex items-center justify-between gap-1 px-1.5 py-1 rounded-lg hover:bg-[var(--sc-hover-neutral)]"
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
                          <span className="text-[14px] text-[var(--sc-muted-soft)]">Select...</span>
                        )}
                        <ChevronDown className="w-3.5 h-3.5 text-[var(--sc-muted-soft)] shrink-0" />
                      </button>
                    )}

                    {col.type === 'multi-select' && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setOpenColMenu(null);
                          setColorEditingOption(null);
                          setCellOptionHighlightIdx(0);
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
                        className="w-full text-left flex flex-wrap items-center gap-1 px-1 py-1 rounded-lg hover:bg-[var(--sc-hover-neutral)]"
                      >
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
                          <span className="text-[14px] text-[var(--sc-muted-soft)]">Pick tags...</span>
                        )}
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      {/* PORTAL: Column Header Menu */}
      {openColMenu &&
        activeColForHeader &&
        (() => {
          const pos = computeApplePopoverPosition(openColMenu.anchor, 265, 310);
          return createPortal(
            <div
              ref={portalRef}
              style={{
                position: 'fixed',
                zIndex: 9999,
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
              }}
              className="w-[265px] apple-popover p-3 animate-apple-popover space-y-3 overflow-y-auto"
            >
              <div>
                <label className="block text-[13px] font-semibold uppercase text-[var(--sc-muted-soft)] mb-1">
                  Column Name
                </label>
                <input
                  value={activeColForHeader.name}
                  onChange={(e) =>
                    updateColumn(activeColForHeader.id, { name: e.target.value })
                  }
                  className="w-full px-3 py-1.5 sq-sm bg-[var(--sc-inset)]/60 border border-[var(--sc-border-neutral)] text-[14px] text-[var(--sc-text)] outline-none focus:bg-[var(--sc-surface)] focus:ring-2 focus:ring-[var(--sc-accent-soft)]/30"
                />
              </div>

              <div>
                <label className="block text-[13px] font-semibold uppercase text-[var(--sc-muted-soft)] mb-1">
                  Column Type
                </label>
                <div className="space-y-0.5">
                  {COLUMN_TYPE_OPTIONS.map((opt, idx) => {
                    const isSelected = activeColForHeader.type === opt.id;
                    const isHighlighted = idx === colTypeHighlightIdx;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onMouseEnter={() => setColTypeHighlightIdx(idx)}
                        onClick={() => updateColumn(activeColForHeader.id, { type: opt.id })}
                        className={`w-full text-left px-2.5 py-1.5 sq-xs text-[14px] flex items-center justify-between transition-colors ${
                          isHighlighted
                            ? 'bg-[var(--sc-accent-cta)] text-white'
                            : isSelected
                              ? 'bg-[var(--sc-inset)]/70 text-[var(--sc-text)]'
                              : 'hover:bg-[var(--sc-inset)]/50 text-[var(--sc-text)]'
                        }`}
                      >
                        <span className="font-medium">{opt.label}</span>
                        {isSelected && (
                          <Check
                            className={`w-4 h-4 ${isHighlighted ? 'text-white' : 'text-[var(--sc-accent)]'}`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--sc-border-neutral)] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => deleteColumn(activeColForHeader.id)}
                  className="text-[14px] text-[var(--sc-accent-soft)] hover:text-[var(--sc-accent)] hover:underline font-medium"
                >
                  Delete Column
                </button>
                <button
                  type="button"
                  onClick={() => setOpenColMenu(null)}
                  className="text-[14px] font-semibold text-[var(--sc-accent)]"
                >
                  Done
                </button>
              </div>
            </div>,
            document.body
          );
        })()}

      {/* PORTAL: Cell Dropdown / Multi-select Popover with Per-Option Color Picker */}
      {openCellMenu &&
        activeColForCell &&
        (() => {
          const pos = computeApplePopoverPosition(openCellMenu.anchor, 280, 300);
          return createPortal(
            <div
              ref={portalRef}
              style={{
                position: 'fixed',
                zIndex: 9999,
                top: pos.top,
                left: pos.left,
                maxHeight: pos.maxHeight,
              }}
              className="w-[280px] apple-popover p-2.5 animate-apple-popover overflow-y-auto"
            >
              <div className="max-h-52 overflow-y-auto space-y-1">
                {(activeColForCell.options || []).map((opt, idx) => {
                  const currentVal = data.values[activeColForCell.id];
                  const isMulti = activeColForCell.type === 'multi-select';
                  const selectedList = Array.isArray(currentVal) ? currentVal : [];
                  const isSelected = isMulti
                    ? selectedList.includes(opt)
                    : currentVal === opt;
                  const isHighlighted = idx === cellOptionHighlightIdx;
                  const preset = resolveOptionColor(
                    activeColForCell.optionColors?.[opt],
                    isMulti ? 'indigo' : 'blue'
                  );

                  return (
                    <div key={opt} className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onMouseEnter={() => setCellOptionHighlightIdx(idx)}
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
                            isHighlighted
                              ? 'bg-[var(--sc-inset)]/80 ring-1 ring-[var(--sc-accent-soft)]/40'
                              : isSelected
                                ? 'bg-[var(--sc-inset)]/55'
                                : 'hover:bg-[var(--sc-inset)]/40'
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
                          {isSelected && <Check className="w-3.5 h-3.5 text-[var(--sc-accent)] shrink-0" />}
                        </button>

                        {/* Option Color Dot Trigger */}
                        <Tooltip content="Change option color" side="top">
                          <button
                            type="button"
                            aria-label={`Change color for ${opt}`}
                            onClick={() =>
                              setColorEditingOption((cur) => (cur === opt ? null : opt))
                            }
                            className="p-1.5 sq-xs hover:bg-[var(--sc-hover-neutral)] shrink-0"
                          >
                            <span
                              className="block w-3.5 h-3.5 sq-xs border border-[var(--sc-border-neutral)]"
                              style={{ backgroundColor: preset.dot }}
                            />
                          </button>
                        </Tooltip>
                      </div>

                      {colorEditingOption === opt && (
                        <div className="px-2 py-1.5 sq-sm bg-[var(--sc-inset)]/60 flex items-center justify-between gap-1">
                          {OPTION_COLOR_PRESETS.map((c) => (
                            <Tooltip key={c.id} content={c.label} side="top">
                              <button
                                type="button"
                                aria-label={c.label}
                                onClick={() => {
                                  setOptionColor(activeColForCell.id, opt, c.id);
                                  setColorEditingOption(null);
                                }}
                                className={`w-4 h-4 sq-xs transition-transform ${
                                  preset.id === c.id ? 'scale-125 ring-2 ring-black/25' : ''
                                }`}
                                style={{ backgroundColor: c.dot }}
                              />
                            </Tooltip>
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
                className="mt-2.5 pt-2 border-t border-[var(--sc-border-neutral)] flex gap-1.5"
              >
                <input
                  value={newOptionText}
                  onChange={(e) => setNewOptionText(e.target.value)}
                  placeholder={
                    activeColForCell.type === 'multi-select' ? 'Add tag...' : 'New option...'
                  }
                  className="flex-1 px-2.5 py-1.5 sq-sm bg-[var(--sc-inset)]/60 border border-[var(--sc-border-neutral)] text-[14px] text-[var(--sc-text)] outline-none focus:bg-[var(--sc-surface)] focus:ring-2 focus:ring-[var(--sc-accent-soft)]/25"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-medium transition-colors"
                >
                  Add
                </button>
              </form>

              {activeColForCell.type === 'multi-select' && (
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setOpenCellMenu(null)}
                    className="inline-flex items-center gap-1 text-[14px] text-[var(--sc-muted)] hover:text-[var(--sc-text)]"
                  >
                    <X className="w-3 h-3" /> Close
                  </button>
                </div>
              )}
            </div>,
            document.body
          );
        })()}
    </div>
  );
};
