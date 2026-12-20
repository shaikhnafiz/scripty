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
  const [newOptionText, setNewOptionText] = useState('');

  const portalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (portalRef.current && portalRef.current.contains(e.target as Node)) return;
      setOpenColMenu(null);
      setOpenCellMenu(null);
    };
    const handleScrollOrResize = () => {
      setOpenColMenu(null);
      setOpenCellMenu(null);
    };
    if (openColMenu || openCellMenu) {
      document.addEventListener('mousedown', handleOutside);
      window.addEventListener('resize', handleScrollOrResize);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', handleScrollOrResize);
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

  const addColumn = () => {
    const colId = createId('col');
    onChange({
      columns: [
        ...data.columns,
        { id: colId, name: `Field ${data.columns.length + 1}`, type: 'normal', options: [] },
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

    const nextCols = data.columns.map((c) =>
      c.id === col.id ? { ...c, options: updatedOpts } : c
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
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-black/[0.06] bg-[#F9F9FB]">
              {data.columns.map((col) => (
                <th
                  key={col.id}
                  className="min-w-[140px] px-3 py-2.5 border-r last:border-r-0 border-black/[0.06]"
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setOpenCellMenu(null);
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
                    className="w-full flex items-center justify-between gap-1.5 text-[13.5px] font-semibold text-[#3A3A3C] hover:text-[#007AFF]"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      {typeIcon(col.type)}
                      <span className="truncate">{col.name}</span>
                    </span>
                    <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
                  </button>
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
                    className="px-3 py-3 border-r last:border-r-0 border-black/[0.06] align-middle"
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
                        className="w-full text-left flex items-center justify-between gap-1 px-2 py-1 rounded-lg hover:bg-black/[0.04]"
                      >
                        {val ? (
                          <span className="px-2.5 py-0.5 rounded-md bg-[#007AFF]/12 text-[#007AFF] text-[13px] font-medium">
                            {String(val)}
                          </span>
                        ) : (
                          <span className="text-[13px] text-[#AEAEB2]">Select...</span>
                        )}
                        <ChevronDown className="w-3.5 h-3.5 text-[#86868B]" />
                      </button>
                    )}

                    {col.type === 'multi-select' && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setOpenColMenu(null);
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
                        className="w-full text-left flex flex-wrap items-center gap-1 px-1.5 py-1 rounded-lg hover:bg-black/[0.04]"
                      >
                        {Array.isArray(val) && val.length > 0 ? (
                          val.map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-md bg-[#5856D6]/12 text-[#5856D6] text-[12px] font-medium"
                            >
                              {tag}
                            </span>
                          ))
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

      {/* PORTAL: Column Header Menu (never clipped by overflow!) */}
      {openColMenu &&
        activeColForHeader &&
        createPortal(
          <div
            ref={portalRef}
            style={{
              position: 'fixed',
              zIndex: 9999,
              ...computePopoverPosition(openColMenu.anchor, 250, 290),
            }}
            className="w-[250px] rounded-2xl bg-white shadow-2xl border border-black/[0.1] p-3 animate-fade-up space-y-3"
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

      {/* PORTAL: Cell Dropdown / Multi-select Popover */}
      {openCellMenu &&
        activeColForCell &&
        createPortal(
          <div
            ref={portalRef}
            style={{
              position: 'fixed',
              zIndex: 9999,
              ...computePopoverPosition(openCellMenu.anchor, 250, 260),
            }}
            className="w-[250px] rounded-2xl bg-white shadow-2xl border border-black/[0.1] p-2.5 animate-fade-up"
          >
            {activeColForCell.type === 'dropdown' && (
              <>
                <div className="max-h-44 overflow-y-auto space-y-1">
                  {(activeColForCell.options || []).map((opt) => {
                    const currentVal = data.values[activeColForCell.id];
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setCellValue(activeColForCell.id, opt);
                          setOpenCellMenu(null);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-xl text-[13px] flex items-center justify-between ${
                          currentVal === opt
                            ? 'bg-[#007AFF] text-white'
                            : 'hover:bg-black/[0.05] text-[#1D1D1F]'
                        }`}
                      >
                        <span>{opt}</span>
                        {currentVal === opt && <Check className="w-3.5 h-3.5" />}
                      </button>
                    );
                  })}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addOptionToColumn(activeColForCell, newOptionText, true);
                    setOpenCellMenu(null);
                  }}
                  className="mt-2 pt-2 border-t border-black/[0.06] flex gap-1.5"
                >
                  <input
                    value={newOptionText}
                    onChange={(e) => setNewOptionText(e.target.value)}
                    placeholder="New option..."
                    className="flex-1 px-2.5 py-1.5 rounded-xl bg-[#F5F5F7] text-[12.5px] outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1.5 rounded-xl bg-[#007AFF] text-white text-[12px] font-medium"
                  >
                    Add
                  </button>
                </form>
              </>
            )}

            {activeColForCell.type === 'multi-select' && (
              <>
                <div className="max-h-44 overflow-y-auto space-y-1">
                  {(activeColForCell.options || []).map((opt) => {
                    const rawVal = data.values[activeColForCell.id];
                    const selectedList = Array.isArray(rawVal) ? rawVal : [];
                    const isSelected = selectedList.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          const nextList = isSelected
                            ? selectedList.filter((x) => x !== opt)
                            : [...selectedList, opt];
                          setCellValue(activeColForCell.id, nextList);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-xl text-[13px] flex items-center justify-between ${
                          isSelected
                            ? 'bg-[#5856D6]/12 text-[#5856D6] font-medium'
                            : 'hover:bg-black/[0.05] text-[#1D1D1F]'
                        }`}
                      >
                        <span>{opt}</span>
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </button>
                    );
                  })}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addOptionToColumn(activeColForCell, newOptionText, true);
                  }}
                  className="mt-2 pt-2 border-t border-black/[0.06] flex gap-1.5"
                >
                  <input
                    value={newOptionText}
                    onChange={(e) => setNewOptionText(e.target.value)}
                    placeholder="Add tag..."
                    className="flex-1 px-2.5 py-1.5 rounded-xl bg-[#F5F5F7] text-[12.5px] outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1.5 rounded-xl bg-[#5856D6] text-white text-[12px] font-medium"
                  >
                    Add
                  </button>
                </form>

                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setOpenCellMenu(null)}
                    className="inline-flex items-center gap-1 text-[12px] text-[#6E6E73]"
                  >
                    <X className="w-3 h-3" /> Close
                  </button>
                </div>
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
