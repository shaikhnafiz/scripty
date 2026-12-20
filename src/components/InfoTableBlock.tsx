import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckSquare,
  ChevronDown,
  List,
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
import { createId } from '../utils/metrics';
import { OPTION_COLOR_PRESETS, resolveOptionColor } from '../utils/optionColors';

interface InfoTableBlockProps {
  data: InfoTableData;
  onChange: (next: InfoTableData) => void;
  onRemoveTable: () => void;
}

interface AnchorRect {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

function computePopoverPosition(anchor: AnchorRect, width: number, estimatedHeight: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.min(Math.max(12, anchor.left), Math.max(12, vw - width - 12));
  const openUpward = anchor.bottom + estimatedHeight > vh - 16 && anchor.top > estimatedHeight;
  const top = openUpward
    ? Math.max(12, anchor.top - estimatedHeight - 6)
    : Math.min(vh - estimatedHeight - 12, anchor.bottom + 6);
  return { top, left };
}

export const InfoTableBlock: React.FC<InfoTableBlockProps> = ({
  data,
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
  const [colorEditingOption, setColorEditingOption] = useState<string | null>(null);
  const [newOptionText, setNewOptionText] = useState('');

  const portalRef = useRef<HTMLDivElement>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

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
    if (openColMenu || openCellMenu) {
      document.addEventListener('mousedown', handleOutside);
      window.addEventListener('resize', handleResize);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', handleResize);
    };
  }, [openColMenu, openCellMenu]);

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
        return <List className="w-4 h-4 text-[#007AFF] shrink-0" />;
      case 'multi-select':
        return <Tags className="w-4 h-4 text-[#5856D6] shrink-0" />;
      case 'checkbox':
        return <CheckSquare className="w-4 h-4 text-[#34C759] shrink-0" />;
      default:
        return <Type className="w-4 h-4 text-[#6E6E73] shrink-0" />;
    }
  };

  const activeColForHeader = openColMenu
    ? data.columns.find((c) => c.id === openColMenu.colId)
    : null;
  const activeColForCell = openCellMenu
    ? data.columns.find((c) => c.id === openCellMenu.colId)
    : null;

  return (
    <div className="my-4 rounded-2xl border border-black/[0.09] bg-[#FBFBFD] shadow-xs">
      <div className="px-4 py-2.5 bg-[#F5F5F7] rounded-t-2xl border-b border-black/[0.07] flex items-center justify-between">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#1D1D1F]">
          <span className="text-[#007AFF] font-mono">/infotable</span>
          <span className="text-[#6E6E73] font-normal">Script Properties</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={addColumn}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-black/[0.08] hover:border-[#007AFF]/40 text-[12px] font-medium text-[#1D1D1F]"
          >
            <Plus className="w-3.5 h-3.5 text-[#007AFF]" />
            <span>Column</span>
          </button>
          <button
            type="button"
            onClick={onRemoveTable}
            title="Remove /infotable"
            className="p-1.5 rounded-lg text-[#86868B] hover:text-[#FF3B30] hover:bg-black/[0.05]"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-b-2xl">
        <table className="table-fixed text-left border-collapse w-max min-w-full">
          <colgroup>
            {data.columns.map((col) => (
              <col key={col.id} style={{ width: `${col.width || 150}px` }} />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b border-black/[0.06] bg-[#F9F9FB]">
              {data.columns.map((col) => (
                <th
                  key={col.id}
                  className="relative px-3 py-2.5 border-r last:border-r-0 border-black/[0.06] select-none"
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setOpenCellMenu(null);
                      setColorEditingOption(null);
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
                    className="w-full flex items-center justify-between gap-1.5 text-[13.5px] font-semibold text-[#3A3A3C] hover:text-[#007AFF] pr-1.5"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      {typeIcon(col.type)}
                      <span className="truncate">{col.name}</span>
                    </span>
                    <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
                  </button>

                  {/* Drag Resize Handle */}
                  <div
                    onMouseDown={(e) => startColumnResize(e, col)}
                    title="Drag to resize column"
                    className="absolute top-0 right-0 w-2 h-full cursor-col-resize hover:bg-[#007AFF]/40 active:bg-[#007AFF] transition-colors"
                  />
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
                    className="px-3 py-3 border-r last:border-r-0 border-black/[0.06] align-middle overflow-hidden"
                  >
                    {col.type === 'normal' && (
                      <input
                        value={typeof val === 'string' ? val : ''}
                        onChange={(e) => setCellValue(col.id, e.target.value)}
                        placeholder="Enter value..."
                        className="w-full bg-transparent text-[14px] text-[#1D1D1F] placeholder:text-[#C7C7CC] outline-none"
                      />
                    )}

                    {col.type === 'checkbox' && (
                      <button
                        type="button"
                        onClick={() => setCellValue(col.id, !val)}
                        className={`inline-flex items-center gap-2 px-3 py-1 rounded-xl text-[13px] font-medium transition-colors ${
                          val
                            ? 'bg-[#34C759]/15 text-[#248A3D]'
                            : 'bg-black/[0.05] text-[#6E6E73]'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border ${
                            val
                              ? 'bg-[#34C759] border-[#34C759] text-white'
                              : 'border-black/25 bg-white'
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
                        className="w-full text-left flex items-center justify-between gap-1 px-1.5 py-1 rounded-lg hover:bg-black/[0.04]"
                      >
                        {val ? (
                          (() => {
                            const preset = resolveOptionColor(
                              col.optionColors?.[String(val)],
                              'blue'
                            );
                            return (
                              <span
                                className="px-2.5 py-0.5 rounded-md text-[13px] font-medium truncate"
                                style={{ backgroundColor: preset.bg, color: preset.text }}
                              >
                                {String(val)}
                              </span>
                            );
                          })()
                        ) : (
                          <span className="text-[13px] text-[#AEAEB2]">Select...</span>
                        )}
                        <ChevronDown className="w-3.5 h-3.5 text-[#86868B] shrink-0" />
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
                        className="w-full text-left flex flex-wrap items-center gap-1 px-1 py-1 rounded-lg hover:bg-black/[0.04]"
                      >
                        {Array.isArray(val) && val.length > 0 ? (
                          val.map((tag) => {
                            const preset = resolveOptionColor(
                              col.optionColors?.[tag],
                              'indigo'
                            );
                            return (
                              <span
                                key={tag}
                                className="px-2 py-0.5 rounded-md text-[12px] font-medium"
                                style={{ backgroundColor: preset.bg, color: preset.text }}
                              >
                                {tag}
                              </span>
                            );
                          })
                        ) : (
                          <span className="text-[13px] text-[#AEAEB2]">Pick tags...</span>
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
        createPortal(
          <div
            ref={portalRef}
            style={{
              position: 'fixed',
              zIndex: 9999,
              ...computePopoverPosition(openColMenu.anchor, 260, 300),
            }}
            className="w-[260px] rounded-2xl bg-white shadow-2xl border border-black/[0.1] p-3 animate-fade-up space-y-3"
          >
            <div>
              <label className="block text-[11px] font-semibold uppercase text-[#86868B] mb-1">
                Column Name
              </label>
              <input
                value={activeColForHeader.name}
                onChange={(e) =>
                  updateColumn(activeColForHeader.id, { name: e.target.value })
                }
                className="w-full px-3 py-1.5 rounded-xl bg-[#F5F5F7] text-[13.5px] outline-none focus:bg-white focus:ring-2 focus:ring-[#007AFF]/25"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-[#86868B] mb-1">
                Column Type
              </label>
              <div className="space-y-1">
                {(
                  [
                    { id: 'normal', label: 'Normal (Text / Number)' },
                    { id: 'dropdown', label: 'Dropdown (Single Select)' },
                    { id: 'multi-select', label: 'Multi-select (Tags)' },
                    { id: 'checkbox', label: 'Checkbox' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateColumn(activeColForHeader.id, { type: opt.id })}
                    className={`w-full text-left px-2.5 py-1.5 rounded-xl text-[13px] flex items-center justify-between ${
                      activeColForHeader.type === opt.id
                        ? 'bg-[#007AFF] text-white'
                        : 'hover:bg-black/[0.05] text-[#1D1D1F]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {activeColForHeader.type === opt.id && <Check className="w-4 h-4" />}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-black/[0.06] flex items-center justify-between">
              <button
                type="button"
                onClick={() => deleteColumn(activeColForHeader.id)}
                className="text-[12.5px] text-[#FF3B30] hover:underline font-medium"
              >
                Delete Column
              </button>
              <button
                type="button"
                onClick={() => setOpenColMenu(null)}
                className="text-[12.5px] font-semibold text-[#007AFF]"
              >
                Done
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* PORTAL: Cell Dropdown / Multi-select Popover with Per-Option Color Picker */}
      {openCellMenu &&
        activeColForCell &&
        createPortal(
          <div
            ref={portalRef}
            style={{
              position: 'fixed',
              zIndex: 9999,
              ...computePopoverPosition(openCellMenu.anchor, 275, 290),
            }}
            className="w-[275px] rounded-2xl bg-white shadow-2xl border border-black/[0.1] p-2.5 animate-fade-up"
          >
            <div className="max-h-52 overflow-y-auto space-y-1">
              {(activeColForCell.options || []).map((opt) => {
                const currentVal = data.values[activeColForCell.id];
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
                        className={`flex-1 text-left px-2 py-1.5 rounded-xl text-[13px] flex items-center justify-between transition-colors ${
                          isSelected ? 'bg-black/[0.06]' : 'hover:bg-black/[0.04]'
                        }`}
                      >
                        <span
                          className="px-2.5 py-0.5 rounded-md text-[12.5px] font-medium"
                          style={{ backgroundColor: preset.bg, color: preset.text }}
                        >
                          {opt}
                        </span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-[#007AFF]" />}
                      </button>

                      {/* Option Color Dot Trigger */}
                      <button
                        type="button"
                        title="Change option color"
                        onClick={() =>
                          setColorEditingOption((cur) => (cur === opt ? null : opt))
                        }
                        className="p-1.5 rounded-lg hover:bg-black/[0.05] shrink-0"
                      >
                        <span
                          className="block w-3.5 h-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: preset.dot }}
                        />
                      </button>
                    </div>

                    {colorEditingOption === opt && (
                      <div className="px-2 py-1.5 rounded-xl bg-[#F5F5F7] flex items-center justify-between gap-1">
                        {OPTION_COLOR_PRESETS.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            title={c.label}
                            onClick={() => {
                              setOptionColor(activeColForCell.id, opt, c.id);
                              setColorEditingOption(null);
                            }}
                            className={`w-4 h-4 rounded-full transition-transform ${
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
                className="flex-1 px-2.5 py-1.5 rounded-xl bg-[#F5F5F7] text-[12.5px] outline-none"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-xl bg-[#007AFF] text-white text-[12px] font-medium"
              >
                Add
              </button>
            </form>

            {activeColForCell.type === 'multi-select' && (
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setOpenCellMenu(null)}
                  className="inline-flex items-center gap-1 text-[12px] text-[#6E6E73]"
                >
                  <X className="w-3 h-3" /> Close
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
