import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Database,
  EyeOff,
  Film,
  Hash,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Image as ImageIcon,
  ListCollapse,
  Minus,
  MoreVertical,
  Palette,
  Plus,
  Quote,
  RectangleVertical,
  RotateCcw,
  Sparkles,
  Table as TableIcon,
  Trash2,
} from 'lucide-react';
import { createDefaultInfoTable } from '../data/seedData';
import { generateDocxBlob, triggerBlobDownload } from '../services/export/docxExport';
import { generateAndDownloadPdf } from '../services/export/pdfExport';
import { buildDualFontStack } from '../services/fonts/fontLoader';
import { storageService } from '../services/storage/StorageService';
import type {
  BlockType,
  CardDisplayMode,
  ScriptBlock,
  ScriptDocument,
  ScriptTemplate,
} from '../types/scripty';
import {
  computeScriptMetrics,
  createId,
  extractFirstInlineImageId,
  extractInfoTable,
  formatDuration,
  normalizeTemplateKeyword,
} from '../utils/metrics';
import { InfoTableBlock } from './InfoTableBlock';
import { MediaImage } from './MediaImage';

interface ScriptEditorProps {
  document: ScriptDocument;
  templates: ScriptTemplate[];
  defaultDisplayMode: CardDisplayMode;
  banglaFont: string;
  englishFont: string;
  writingEffectsEnabled: boolean;
  onToggleWritingEffects: () => void;
  onChange: (doc: ScriptDocument) => void;
  onBack: () => void;
  onSaveTemplate: (name: string, keyword: string, blocks: ScriptBlock[]) => void;
  onDeleteTemplate: (templateId: string) => void;
}

interface SlashItem {
  id: string;
  label: string;
  category: 'Database' | 'Headings' | 'Blocks' | 'Media';
  icon: React.ReactNode;
  keywords: string;
  action: (blockId: string) => void;
}

const TEXT_COLORS = ['#1D1D1F', '#007AFF', '#5856D6', '#FF2D55', '#FF9500', '#248A3D'];
const HIGHLIGHT_COLORS = ['', '#FEF3C7', '#DBEAFE', '#FCE7F3', '#DCFCE7', '#F3E8FF'];

function normalizeDisplayMode(mode?: string): CardDisplayMode {
  const m = (mode || '').toLowerCase().trim();
  if (m === 'poster' || m === 'poster-only') return 'poster';
  if (m === 'thumbnail' || m === 'thumb' || m === 'thumbnail-only') return 'thumbnail';
  if (m === 'hidden' || m === 'hide') return 'hidden';
  return 'both';
}

interface AutoResizeTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> {
  value: string;
  onChangeValue: (val: string) => void;
  resizeKey?: string;
}

const AutoResizeTextarea: React.FC<AutoResizeTextareaProps> = ({
  value,
  onChangeValue,
  resizeKey,
  className = '',
  style,
  ...rest
}) => {
  const ref = useRef<HTMLTextAreaElement>(null);

  const syncHeight = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    syncHeight();
  }, [value, resizeKey, syncHeight]);

  useEffect(() => {
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [syncHeight]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChangeValue(e.target.value)}
      style={{ ...style }}
      className={`w-full resize-none break-words whitespace-normal overflow-visible bg-transparent outline-none pb-0.5 ${className}`}
      {...rest}
    />
  );
};

function DocxFileIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="none">
      <path
        d="M6 2.5h8.2L19.5 7.8V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5Z"
        fill="#2B579A"
      />
      <path d="M14.2 2.5V7.8H19.5L14.2 2.5Z" fill="#7BA0D6" />
      <text
        x="12"
        y="16.8"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="8.5"
        fontWeight="700"
        fontFamily="Inter, sans-serif"
      >
        W
      </text>
    </svg>
  );
}

function PdfFileIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="none">
      <path
        d="M6 2.5h8.2L19.5 7.8V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5Z"
        fill="#D93829"
      />
      <path d="M14.2 2.5V7.8H19.5L14.2 2.5Z" fill="#F29B92" />
      <text
        x="12"
        y="16.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="6.4"
        fontWeight="800"
        fontFamily="Inter, sans-serif"
      >
        PDF
      </text>
    </svg>
  );
}

export const ScriptEditor: React.FC<ScriptEditorProps> = ({
  document: doc,
  templates,
  defaultDisplayMode,
  banglaFont,
  englishFont,
  writingEffectsEnabled,
  onToggleWritingEffects,
  onChange,
  onBack,
  onSaveTemplate,
  onDeleteTemplate,
}) => {
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(
    doc.blocks[0]?.id ?? null
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [showColorMenuFor, setShowColorMenuFor] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const [slashState, setSlashState] = useState<{
    blockId: string;
    query: string;
    selectedIndex: number;
  } | null>(null);

  const [hashState, setHashState] = useState<{
    blockId: string;
    query: string;
    selectedIndex: number;
  } | null>(null);

  const [undoBlocksSnapshot, setUndoBlocksSnapshot] = useState<ScriptBlock[] | null>(null);
  const [pendingTemplatePrompt, setPendingTemplatePrompt] = useState<{
    template: ScriptTemplate;
    blockId: string;
  } | null>(null);

  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplKeyword, setTplKeyword] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const thumbInputRef = useRef<HTMLInputElement>(null);
  const posterInputRef = useRef<HTMLInputElement>(null);
  const blockImageInputRef = useRef<HTMLInputElement>(null);
  const pendingImageBlockId = useRef<string | null>(null);

  const fontStack = useMemo(
    () => buildDualFontStack(englishFont, banglaFont),
    [englishFont, banglaFont]
  );

  const hasInfoTable = useMemo(
    () => doc.blocks.some((b) => b.type === 'infotable'),
    [doc.blocks]
  );

  const isBodyCompletelyBlank = useMemo(
    () =>
      doc.blocks.length === 1 &&
      doc.blocks[0].type === 'paragraph' &&
      doc.blocks[0].content === '',
    [doc.blocks]
  );

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2600);
  }, []);

  const updateDoc = useCallback(
    (nextBlocks: ScriptBlock[], metaPatch?: Partial<ScriptDocument['metadata']>) => {
      const metrics = computeScriptMetrics(nextBlocks);
      onChange({
        metadata: {
          ...doc.metadata,
          ...metaPatch,
          ...metrics,
          infoTable: extractInfoTable(nextBlocks),
          firstInlineImageId: extractFirstInlineImageId(nextBlocks),
          updatedAt: new Date().toISOString(),
        },
        blocks: nextBlocks,
      });
    },
    [doc.metadata, onChange]
  );

  const updateMetadata = (patch: Partial<ScriptDocument['metadata']>) => {
    onChange({
      ...doc,
      metadata: {
        ...doc.metadata,
        ...patch,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const applyTemplateBlocks = (
    template: ScriptTemplate,
    mode: 'replace' | 'insert',
    targetBlockId?: string
  ) => {
    setUndoBlocksSnapshot(doc.blocks);
    const instantiated: ScriptBlock[] = template.blocks.map((b) => ({
      ...b,
      id: createId('blk'),
      tableData: b.tableData ? b.tableData.map((r) => [...r]) : undefined,
      infoTable: b.infoTable
        ? {
            columns: b.infoTable.columns.map((c) => ({
              ...c,
              options: c.options ? [...c.options] : undefined,
              optionColors: c.optionColors ? { ...c.optionColors } : undefined,
            })),
            values: { ...b.infoTable.values },
          }
        : undefined,
    }));

    if (mode === 'replace') {
      updateDoc(instantiated);
      setFocusedBlockId(instantiated[0]?.id ?? null);
    } else {
      const filtered = hasInfoTable
        ? instantiated.filter((b) => b.type !== 'infotable')
        : instantiated;
      const idx = targetBlockId
        ? doc.blocks.findIndex((b) => b.id === targetBlockId)
        : doc.blocks.length - 1;
      const next = [...doc.blocks];
      next.splice(idx + 1, 0, ...filtered);
      updateDoc(next);
      setFocusedBlockId(filtered[0]?.id ?? null);
    }
    showToast(`Applied #${template.keyword}`);
  };

  const stripTrigger = useCallback(
    (blockId: string, prefixChar: '/' | '#'): ScriptBlock[] => {
      return doc.blocks.map((b) => {
        if (b.id !== blockId) return b;
        const idx = b.content.lastIndexOf(prefixChar);
        if (idx === -1) return b;
        return { ...b, content: b.content.slice(0, idx).trimEnd() };
      });
    },
    [doc.blocks]
  );

  const convertBlockType = useCallback(
    (blockId: string, newType: BlockType, extra?: Partial<ScriptBlock>) => {
      const next = doc.blocks.map((b) => {
        if (b.id !== blockId) return b;
        const idx = b.content.lastIndexOf('/');
        const cleaned = idx !== -1 ? b.content.slice(0, idx).trimEnd() : b.content;
        return {
          ...b,
          type: newType,
          content: cleaned,
          ...extra,
        };
      });
      updateDoc(next);
      setSlashState(null);
    },
    [doc.blocks, updateDoc]
  );

  const slashItems: SlashItem[] = useMemo(() => {
    const headingIcons = [
      Heading1,
      Heading2,
      Heading3,
      Heading4,
      Heading5,
      Heading6,
    ] as const;

    return [
      {
        id: 'infotable',
        label: hasInfoTable ? 'InfoTable (Added)' : 'InfoTable',
        category: 'Database',
        icon: <Database className="w-5 h-5" />,
        keywords: 'infotable metadata database properties',
        action: (blockId) => {
          const cleaned = stripTrigger(blockId, '/');
          setSlashState(null);
          if (hasInfoTable) {
            updateDoc(cleaned);
            showToast('Only 1 /infotable allowed per script');
            return;
          }
          const idx = cleaned.findIndex((b) => b.id === blockId);
          const next = [...cleaned];
          next.splice(idx === -1 ? 0 : idx, 0, {
            id: createId('blk'),
            type: 'infotable',
            content: '',
            infoTable: createDefaultInfoTable(),
          });
          updateDoc(next);
        },
      },
      ...headingIcons.map((IconComp, i) => {
        const lvl = i + 1;
        return {
          id: `h${lvl}`,
          label: `Heading ${lvl}`,
          category: 'Headings' as const,
          icon: <IconComp className="w-5 h-5" />,
          keywords: `h${lvl} heading title`,
          action: (blockId: string) =>
            convertBlockType(blockId, `heading${lvl}` as BlockType),
        };
      }),
      {
        id: 'toggle',
        label: 'Toggle Section',
        category: 'Blocks',
        icon: <ListCollapse className="w-5 h-5" />,
        keywords: 'toggle collapsible section fold',
        action: (blockId) =>
          convertBlockType(blockId, 'toggle', {
            label: 'Section Heading',
            collapsed: false,
          }),
      },
      {
        id: 'table',
        label: 'Table',
        category: 'Blocks',
        icon: <TableIcon className="w-5 h-5" />,
        keywords: 'table grid rows columns',
        action: (blockId) =>
          convertBlockType(blockId, 'table', {
            label: 'Table',
            tableData: [
              ['Column 1', 'Column 2', 'Column 3'],
              ['', '', ''],
            ],
          }),
      },
      {
        id: 'quote',
        label: 'Quote',
        category: 'Blocks',
        icon: <Quote className="w-5 h-5" />,
        keywords: 'quote blockquote dialogue',
        action: (blockId) => convertBlockType(blockId, 'quote'),
      },
      {
        id: 'divider',
        label: 'Divider',
        category: 'Blocks',
        icon: <Minus className="w-5 h-5" />,
        keywords: 'divider hr line break',
        action: (blockId) => convertBlockType(blockId, 'divider'),
      },
      {
        id: 'image',
        label: 'Image',
        category: 'Media',
        icon: <ImageIcon className="w-5 h-5" />,
        keywords: 'image photo picture inline',
        action: (blockId) => {
          updateDoc(stripTrigger(blockId, '/'));
          setSlashState(null);
          pendingImageBlockId.current = blockId;
          blockImageInputRef.current?.click();
        },
      },
    ];
  }, [hasInfoTable, stripTrigger, updateDoc, showToast, convertBlockType]);

  const filteredSlashItems = useMemo(() => {
    if (!slashState) return [];
    const q = slashState.query.trim().toLowerCase();
    if (!q) return slashItems;
    return slashItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [slashState, slashItems]);

  const groupedSlashItems = useMemo(() => {
    const groups: { category: string; items: { item: SlashItem; flatIndex: number }[] }[] = [];
    const map = new Map<string, { item: SlashItem; flatIndex: number }[]>();

    filteredSlashItems.forEach((item, flatIndex) => {
      const list = map.get(item.category) || [];
      list.push({ item, flatIndex });
      map.set(item.category, list);
    });

    for (const [category, items] of map.entries()) {
      groups.push({ category, items });
    }
    return groups;
  }, [filteredSlashItems]);

  const filteredHashTemplates = useMemo(() => {
    if (!hashState) return [];
    const q = hashState.query.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) => t.keyword.toLowerCase().includes(q) || t.name.toLowerCase().includes(q)
    );
  }, [hashState, templates]);

  const handleBlockTextChange = (blockId: string, value: string) => {
    const next = doc.blocks.map((b) => (b.id === blockId ? { ...b, content: value } : b));
    updateDoc(next);

    const slashMatch = value.match(/(?:^|\s)\/([^\s/]*)$/);
    if (slashMatch) {
      setSlashState({ blockId, query: slashMatch[1], selectedIndex: 0 });
      setHashState(null);
      return;
    }
    setSlashState(null);

    const hashMatch = value.match(/(?:^|\s)#([a-zA-Z0-9\u0980-\u09ff_-]*)$/);
    if (hashMatch) {
      setHashState({ blockId, query: hashMatch[1], selectedIndex: 0 });
      return;
    }
    setHashState(null);
  };

  const triggerHashTemplate = (tpl: ScriptTemplate, blockId: string) => {
    const cleanedBlocks = stripTrigger(blockId, '#');
    const hasContent = cleanedBlocks.some(
      (b) =>
        (b.type !== 'infotable' && b.content.trim().length > 0) ||
        (b.tableData && b.tableData.length > 0)
    );

    setHashState(null);

    if (hasContent) {
      updateDoc(cleanedBlocks);
      setPendingTemplatePrompt({ template: tpl, blockId });
    } else {
      onChange({ ...doc, blocks: cleanedBlocks });
      applyTemplateBlocks(tpl, 'replace');
    }
  };

  const addBlockAfter = (index: number, type: BlockType = 'paragraph') => {
    const newBlk: ScriptBlock = {
      id: createId('blk'),
      type,
      content: '',
    };
    const next = [...doc.blocks];
    next.splice(index + 1, 0, newBlk);
    updateDoc(next);
    setFocusedBlockId(newBlk.id);
  };

  const removeBlock = (blockId: string) => {
    if (doc.blocks.length <= 1) {
      updateDoc([{ id: createId('blk'), type: 'paragraph', content: '' }]);
      return;
    }
    const idx = doc.blocks.findIndex((b) => b.id === blockId);
    const filtered = doc.blocks.filter((b) => b.id !== blockId);
    updateDoc(filtered);
    const prev = filtered[Math.max(0, idx - 1)];
    if (prev) setFocusedBlockId(prev.id);
  };

  const handleBlockKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>,
    block: ScriptBlock,
    index: number
  ) => {
    if (slashState && slashState.blockId === block.id && filteredSlashItems.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashState((s) =>
          s ? { ...s, selectedIndex: (s.selectedIndex + 1) % filteredSlashItems.length } : null
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashState((s) =>
          s
            ? {
                ...s,
                selectedIndex:
                  (s.selectedIndex - 1 + filteredSlashItems.length) %
                  filteredSlashItems.length,
              }
            : null
        );
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = filteredSlashItems[slashState.selectedIndex];
        if (chosen) chosen.action(block.id);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashState(null);
        return;
      }
    }

    if (hashState && hashState.blockId === block.id && filteredHashTemplates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHashState((s) =>
          s
            ? { ...s, selectedIndex: (s.selectedIndex + 1) % filteredHashTemplates.length }
            : null
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHashState((s) =>
          s
            ? {
                ...s,
                selectedIndex:
                  (s.selectedIndex - 1 + filteredHashTemplates.length) %
                  filteredHashTemplates.length,
              }
            : null
        );
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = filteredHashTemplates[hashState.selectedIndex];
        if (chosen) triggerHashTemplate(chosen, block.id);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setHashState(null);
        return;
      }
    }

    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      (block.type.startsWith('heading') || block.type === 'paragraph')
    ) {
      e.preventDefault();
      addBlockAfter(index, 'paragraph');
      return;
    }

    if (
      e.key === 'Backspace' &&
      block.content === '' &&
      doc.blocks.length > 1 &&
      (block.type === 'paragraph' || block.type.startsWith('heading'))
    ) {
      e.preventDefault();
      removeBlock(block.id);
    }
  };

  const handleUploadMedia = async (
    file: File,
    kind: 'thumbnail' | 'poster' | 'inline',
    inlineBlockId?: string | null
  ) => {
    const mediaId = createId('med');
    const ext = file.name.split('.').pop() || 'png';
    await storageService.saveMedia(mediaId, file, `media/${mediaId}.${ext}`);

    if (kind === 'thumbnail') {
      updateMetadata({ thumbnailMediaId: mediaId });
      showToast('Thumbnail added');
    } else if (kind === 'poster') {
      updateMetadata({ posterMediaId: mediaId });
      showToast('Poster added');
    } else if (kind === 'inline' && inlineBlockId) {
      const next = doc.blocks.map((b) =>
        b.id === inlineBlockId
          ? { ...b, type: 'image' as const, imageId: mediaId, imageCaption: file.name }
          : b
      );
      updateDoc(next);
      showToast('Image inserted');
    }
  };

  const handleExportDocx = async () => {
    const blob = await generateDocxBlob(doc, englishFont, defaultDisplayMode);
    const filename =
      doc.metadata.docxFileName ||
      `${(doc.metadata.title || 'script').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.docx`;
    triggerBlobDownload(blob, filename);
    showToast(`Exported ${filename}`);
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const filename = await generateAndDownloadPdf(doc, fontStack, defaultDisplayMode);
      showToast(`Exported ${filename}`);
    } finally {
      setExportingPdf(false);
    }
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      setMenuOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      setSlashState(null);
      setHashState(null);
      setMenuOpen(false);
    };
  }, [doc.metadata.id]);

  const effectiveDisplayMode = normalizeDisplayMode(
    doc.metadata.displayModeOverride || defaultDisplayMode
  );
  const hasAssignedVisuals = Boolean(doc.metadata.thumbnailMediaId || doc.metadata.posterMediaId);

  return (
    <div
      className={`h-full flex flex-col bg-[#FFF9F2] ${
        writingEffectsEnabled ? 'writing-effects-on' : ''
      }`}
    >
      <input
        ref={thumbInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadMedia(f, 'thumbnail');
          e.target.value = '';
        }}
      />
      <input
        ref={posterInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadMedia(f, 'poster');
          e.target.value = '';
        }}
      />
      <input
        ref={blockImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadMedia(f, 'inline', pendingImageBlockId.current);
          e.target.value = '';
        }}
      />

      {/* Minimal Top Glass Header */}
      <header className="apple-glass border-b border-black/[0.07] px-6 py-3 flex items-center justify-between gap-3 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3.5 py-2 sq-sm bg-[#F3E6D5]/75 hover:bg-[#F3E6D5] text-[14px] font-medium text-[#1D1D1F] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <input
            type="date"
            value={doc.metadata.date}
            onChange={(e) => updateMetadata({ date: e.target.value })}
            className="px-3 py-1.5 sq-sm bg-white/90 border border-black/[0.08] text-[13.5px] text-[#3A3A3C] outline-none"
          />
        </div>

        <div ref={menuRef} className="relative">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Script actions menu"
            aria-expanded={menuOpen}
            className="p-2 sq-sm hover:bg-black/[0.06] text-[#1D1D1F] transition-colors"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full mt-2 w-[340px] apple-popover p-4 z-50 animate-apple-popover space-y-3.5">
              {/* Visuals */}
              <div>
                <div className="px-1 pb-2 text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">
                  Visuals
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      thumbInputRef.current?.click();
                    }}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 sq-sm bg-[#F3E6D5]/65 hover:bg-[#F3E6D5] text-[13px] font-medium text-[#1D1D1F] whitespace-nowrap transition-colors"
                  >
                    <ImageIcon className="w-4 h-4 text-[#800020] shrink-0" />
                    <span>{doc.metadata.thumbnailMediaId ? 'Change Thumb' : 'Add Thumbnail'}</span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      posterInputRef.current?.click();
                    }}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 sq-sm bg-[#F3E6D5]/65 hover:bg-[#F3E6D5] text-[13px] font-medium text-[#1D1D1F] whitespace-nowrap transition-colors"
                  >
                    <Film className="w-4 h-4 text-[#D45060] shrink-0" />
                    <span>{doc.metadata.posterMediaId ? 'Change Poster' : 'Add Poster'}</span>
                  </button>
                </div>

                <div className="mt-2.5 grid grid-cols-4 gap-1 p-1 sq-sm bg-[#F3E6D5]/80">
                  {(
                    [
                      { id: 'thumbnail', label: 'Thumb', Icon: ImageIcon },
                      { id: 'poster', label: 'Poster', Icon: RectangleVertical },
                      { id: 'both', label: 'Both', Icon: Columns2 },
                      { id: 'hidden', label: 'Hide', Icon: EyeOff },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      onClick={() => updateMetadata({ displayModeOverride: id })}
                      className={`flex flex-col items-center gap-0.5 py-1.5 sq-xs text-[11px] font-medium transition-all ${
                        effectiveDisplayMode === id
                          ? 'bg-white text-[#800020] shadow-xs'
                          : 'text-[#6E6E73]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <hr className="border-black/[0.06]" />

              {/* Squircle Focus Mode Toggle */}
              <button
                type="button"
                onClick={onToggleWritingEffects}
                className="w-full flex items-center justify-between px-2 py-1.5 sq-sm hover:bg-[#F3E6D5]/45 transition-colors"
              >
                <span className="flex items-center gap-2.5 text-[14px] font-semibold text-[#1D1D1F]">
                  <Sparkles className="w-4 h-4 text-[#800020]" />
                  <span>Focus Mode</span>
                </span>
                <span
                  className={`w-12 h-7 sq-toggle-track p-1 transition-colors flex items-center ${
                    writingEffectsEnabled ? 'bg-[#800020] justify-end' : 'bg-[#F3E6D5] justify-start'
                  }`}
                >
                  <span className="w-5 h-5 sq-toggle-thumb bg-white shadow-sm block" />
                </span>
              </button>

              <hr className="border-black/[0.06]" />

              {/* Make it a Template + Saved Templates */}
              <div>
                <div className="px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">
                  Templates
                </div>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    setTplName(doc.metadata.title || 'Custom Template');
                    setTplKeyword(
                      normalizeTemplateKeyword(doc.metadata.title || 'custom-template')
                    );
                    setTplModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 sq-sm hover:bg-[#D45060]/12 text-[13.5px] font-semibold text-[#800020] whitespace-nowrap transition-colors"
                >
                  <BookmarkPlus className="w-4 h-4 shrink-0" />
                  <span>Make it a Template</span>
                </button>

                {templates.length > 0 && (
                  <div className="mt-1.5 max-h-40 overflow-y-auto space-y-1">
                    {templates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="flex items-center justify-between px-2.5 py-1.5 sq-sm hover:bg-[#F3E6D5]/55"
                      >
                        <button
                          onClick={() => {
                            setMenuOpen(false);
                            applyTemplateBlocks(tpl, 'insert');
                          }}
                          className="flex-1 text-left min-w-0"
                        >
                          <div className="text-[13px] font-medium text-[#1D1D1F] truncate">
                            {tpl.name}
                          </div>
                          <div className="text-[11px] font-mono text-[#D45060]">
                            #{tpl.keyword}
                          </div>
                        </button>
                        <button
                          onClick={() => onDeleteTemplate(tpl.id)}
                          title="Delete saved template"
                          className="p-1 sq-xs text-[#86868B] hover:text-[#D45060]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <hr className="border-black/[0.06]" />

              {/* Export: Clean DOCX & PDF buttons with authentic file icons */}
              <div>
                <div className="px-1 pb-2 text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">
                  Export
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      void handleExportDocx();
                    }}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 sq-sm bg-[#F3E6D5]/65 hover:bg-[#F3E6D5] text-[#1D1D1F] text-[13.5px] font-semibold whitespace-nowrap transition-colors"
                  >
                    <DocxFileIcon />
                    <span>DOCX</span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      void handleExportPdf();
                    }}
                    disabled={exportingPdf}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 sq-sm bg-[#F3E6D5]/65 hover:bg-[#F3E6D5] text-[#1D1D1F] text-[13.5px] font-semibold whitespace-nowrap disabled:opacity-50 transition-colors"
                  >
                    <PdfFileIcon />
                    <span>{exportingPdf ? 'Exporting...' : 'PDF'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Confirm Replace/Insert Prompt for #keyword */}
      {pendingTemplatePrompt && (
        <div className="bg-[#F3E6D5]/80 border-b border-[#800020]/15 px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[14px] text-[#1D1D1F]">
            Apply template <strong className="text-[#800020]">#{pendingTemplatePrompt.template.keyword}</strong> ({pendingTemplatePrompt.template.name})?
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                applyTemplateBlocks(
                  pendingTemplatePrompt.template,
                  'insert',
                  pendingTemplatePrompt.blockId
                );
                setPendingTemplatePrompt(null);
              }}
              className="px-3.5 py-1.5 sq-sm bg-white text-[13px] font-medium text-[#1D1D1F] shadow-xs"
            >
              Insert Below
            </button>
            <button
              onClick={() => {
                applyTemplateBlocks(pendingTemplatePrompt.template, 'replace');
                setPendingTemplatePrompt(null);
              }}
              className="px-3.5 py-1.5 sq-sm bg-[#800020] hover:bg-[#D45060] text-[13px] font-medium text-white transition-colors"
            >
              Replace Content
            </button>
            <button
              onClick={() => setPendingTemplatePrompt(null)}
              className="px-3 py-1.5 text-[13px] text-[#6E6E73]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Undo Banner */}
      {undoBlocksSnapshot && !pendingTemplatePrompt && (
        <div className="bg-white/90 border-b border-black/[0.06] px-6 py-2 flex items-center justify-between text-[13px] text-[#6E6E73]">
          <span>Template inserted. You can undo this change.</span>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                updateDoc(undoBlocksSnapshot);
                setUndoBlocksSnapshot(null);
                showToast('Restored previous content');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-black/[0.06] hover:bg-black/[0.1] text-[#1D1D1F] font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Undo
            </button>
            <button
              onClick={() => setUndoBlocksSnapshot(null)}
              className="text-[#86868B] hover:text-[#1D1D1F]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Writing Canvas + Optional Left Docked 9:16 Poster Panel */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-8">
        <div
          className={`mx-auto flex flex-col lg:flex-row items-start justify-center gap-7 ${
            effectiveDisplayMode === 'poster' ? 'max-w-7xl' : 'max-w-4xl'
          }`}
        >
          {/* Left Docked 9:16 Poster Column (Outside White Paper, explicit non-collapsing size) */}
          {effectiveDisplayMode === 'poster' && (
            <div className="relative group shrink-0 w-[260px] md:w-[300px] min-h-[420px] aspect-[9/16] lg:sticky lg:top-0 sq-lg overflow-hidden shadow-md border border-black/[0.08] bg-black/[0.02] flex items-center justify-center mx-auto lg:mx-0">
              <MediaImage
                mediaId={doc.metadata.posterMediaId}
                alt="Script poster"
                variant="poster"
                fit="contain"
                fadedPlaceholder={!doc.metadata.posterMediaId}
                className="w-full h-full"
              />
              <button
                type="button"
                onClick={() => posterInputRef.current?.click()}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3.5 py-1.5 sq-sm bg-black/60 backdrop-blur-md text-white text-[12px] font-medium whitespace-nowrap opacity-75 group-hover:opacity-100 hover:bg-black/80 transition-all shadow-sm"
              >
                <Film className="w-3.5 h-3.5" />
                <span>{doc.metadata.posterMediaId ? 'Change Poster' : 'Add Poster'}</span>
              </button>
            </div>
          )}

          {/* Right Editor Column: Full White Script Paper */}
          <div
            className="flex-1 min-w-0 w-full max-w-4xl bg-white sq-lg shadow-[0_2px_8px_rgba(29,29,31,0.03),0_12px_32px_rgba(29,29,31,0.055)] border border-black/[0.08] px-8 sm:px-14 py-10 min-h-[78vh]"
            style={{ fontFamily: fontStack }}
          >
            {/* Top Visuals for Thumbnail-Only & Both Modes */}
            {effectiveDisplayMode === 'thumbnail' && hasAssignedVisuals && doc.metadata.thumbnailMediaId && (
              <div className="mb-7 w-full">
                <div className="w-full sq-md overflow-hidden border border-black/[0.08]">
                  <MediaImage
                    mediaId={doc.metadata.thumbnailMediaId}
                    alt="Script thumbnail"
                    variant="thumbnail"
                    fit="contain"
                    className="w-full h-auto block"
                  />
                </div>
              </div>
            )}

            {effectiveDisplayMode === 'both' && hasAssignedVisuals && (
              <div className="mb-7 w-full flex items-stretch gap-3.5">
                <div
                  className="min-w-0 aspect-video sq-md overflow-hidden border border-black/[0.08] bg-black/[0.02] flex items-center justify-center"
                  style={{ flex: '1.7778 1 0%' }}
                >
                  <MediaImage
                    mediaId={doc.metadata.thumbnailMediaId}
                    alt="Script thumbnail"
                    variant="thumbnail"
                    fit="contain"
                    fadedPlaceholder={!doc.metadata.thumbnailMediaId}
                    className="w-full h-full"
                  />
                </div>
                <div
                  className="min-w-0 aspect-[9/16] sq-md overflow-hidden border border-black/[0.08] bg-black/[0.02] flex items-center justify-center"
                  style={{ flex: '0.5625 1 0%' }}
                >
                  <MediaImage
                    mediaId={doc.metadata.posterMediaId}
                    alt="Script poster"
                    variant="poster"
                    fit="contain"
                    fadedPlaceholder={!doc.metadata.posterMediaId}
                    className="w-full h-full"
                  />
                </div>
              </div>
            )}

            {/* Script Title + Subtle Faded Stats */}
            <AutoResizeTextarea
              value={doc.metadata.title}
              onChangeValue={(val) => updateMetadata({ title: val.replace(/\r?\n/g, ' ') })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (doc.blocks[0]) setFocusedBlockId(doc.blocks[0].id);
                }
              }}
              resizeKey={`${effectiveDisplayMode}:${doc.metadata.id}`}
              placeholder="Untitled Script"
              className="text-[32px] sm:text-[34px] font-bold leading-tight tracking-tight text-[#1D1D1F] placeholder:text-[#C7C7CC]"
            />

            <div className="mt-1.5 mb-6 pb-4 border-b border-black/[0.06] text-[13px] text-[#AEAEB2] tabular-nums">
              {doc.metadata.wordCount} words · {doc.metadata.pageCount} pages ·{' '}
              {formatDuration(doc.metadata.durationMinutes)}
            </div>

            {/* Blocks List */}
            <div className="space-y-3.5">
              {doc.blocks.map((block, index) => {
                const isFocused = focusedBlockId === block.id;
                const isDimmed = writingEffectsEnabled && focusedBlockId !== null && !isFocused;

                return (
                  <div
                    key={block.id}
                    className={`script-block-row relative group rounded-2xl px-2.5 py-1 ${
                      isFocused ? 'is-focused' : isDimmed ? 'is-dimmed' : ''
                    }`}
                    style={{
                      backgroundColor: block.highlightColor || undefined,
                    }}
                    onFocus={() => setFocusedBlockId(block.id)}
                  >
                  {block.type !== 'infotable' && (
                    <>
                      <div className="absolute -left-11 top-2 opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity">
                        <button
                          type="button"
                          onClick={() => addBlockAfter(index, 'paragraph')}
                          title="Add block below"
                          className="p-1.5 sq-xs text-[#86868B] hover:text-[#800020] hover:bg-[#F3E6D5]/70"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setShowColorMenuFor((cur) => (cur === block.id ? null : block.id))
                          }
                          title="Text & Highlight Color"
                          className="p-1.5 sq-xs text-[#86868B] hover:text-[#800020] hover:bg-[#F3E6D5]/70"
                        >
                          <Palette className="w-4 h-4" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeBlock(block.id)}
                        title="Delete block"
                        className="absolute -right-8 top-2 opacity-0 group-hover:opacity-100 p-1.5 sq-xs text-[#86868B] hover:text-[#D45060] transition-opacity"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}

                  {showColorMenuFor === block.id && (
                    <div className="mb-2 p-3 rounded-2xl bg-white shadow-xl border border-black/[0.08] flex flex-wrap items-center gap-4 z-30 animate-fade-up">
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-medium text-[#6E6E73]">Text:</span>
                        {TEXT_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() =>
                              updateDoc(
                                doc.blocks.map((b) =>
                                  b.id === block.id ? { ...b, textColor: c } : b
                                )
                              )
                            }
                            className="w-5 h-5 rounded-full border border-black/15"
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-medium text-[#6E6E73]">Highlight:</span>
                        {HIGHLIGHT_COLORS.map((c, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() =>
                              updateDoc(
                                doc.blocks.map((b) =>
                                  b.id === block.id ? { ...b, highlightColor: c || undefined } : b
                                )
                              )
                            }
                            className="w-5 h-5 rounded-full border border-black/15 flex items-center justify-center text-[10px]"
                            style={{ backgroundColor: c || '#ffffff' }}
                          >
                            {!c && '×'}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowColorMenuFor(null)}
                        className="ml-auto text-[12.5px] text-[#800020] font-semibold"
                      >
                        Done
                      </button>
                    </div>
                  )}

                  {block.type === 'infotable' && block.infoTable && (
                    <InfoTableBlock
                      data={block.infoTable}
                      onChange={(nextInfo) =>
                        updateDoc(
                          doc.blocks.map((b) =>
                            b.id === block.id ? { ...b, infoTable: nextInfo } : b
                          )
                        )
                      }
                      onRemoveTable={() => removeBlock(block.id)}
                    />
                  )}

                  {block.type === 'divider' && (
                    <div className="py-3 flex items-center gap-2">
                      <Minus className="w-4 h-4 text-[#C7C7CC]" />
                      <hr className="flex-1 border-black/[0.1]" />
                    </div>
                  )}

                  {block.type.startsWith('heading') && (
                    <AutoResizeTextarea
                      autoFocus={isFocused}
                      value={block.content}
                      onChangeValue={(val) =>
                        handleBlockTextChange(block.id, val.replace(/\r?\n/g, ' '))
                      }
                      onKeyDown={(e) => handleBlockKeyDown(e, block, index)}
                      resizeKey={`${effectiveDisplayMode}:${doc.metadata.id}:${block.type}`}
                      placeholder={`Heading ${block.type.replace('heading', '')}...`}
                      style={{ color: block.textColor || '#1D1D1F' }}
                      className={`font-bold leading-snug tracking-tight ${
                        block.type === 'heading1'
                          ? 'text-[28px]'
                          : block.type === 'heading2'
                            ? 'text-[23px]'
                            : block.type === 'heading3'
                              ? 'text-[19px]'
                              : block.type === 'heading4'
                                ? 'text-[17px]'
                                : 'text-[16px]'
                      }`}
                    />
                  )}

                  {block.type === 'toggle' && (
                    <div className="sq-md border border-black/[0.08] bg-[#F3E6D5]/45 p-4">
                      <div className="flex items-center gap-2 mb-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateDoc(
                              doc.blocks.map((b) =>
                                b.id === block.id ? { ...b, collapsed: !b.collapsed } : b
                              )
                            )
                          }
                          className="text-[#6E6E73] hover:text-[#800020]"
                        >
                          {block.collapsed ? (
                            <ChevronRight className="w-5 h-5" />
                          ) : (
                            <ChevronDown className="w-5 h-5" />
                          )}
                        </button>
                        <input
                          value={block.label || ''}
                          onChange={(e) =>
                            updateDoc(
                              doc.blocks.map((b) =>
                                b.id === block.id ? { ...b, label: e.target.value } : b
                              )
                            )
                          }
                          placeholder="Section heading..."
                          className="flex-1 text-[16px] font-semibold text-[#800020] bg-transparent outline-none"
                        />
                      </div>
                      {!block.collapsed && (
                        <textarea
                          rows={3}
                          value={block.content}
                          onChange={(e) => handleBlockTextChange(block.id, e.target.value)}
                          onKeyDown={(e) => handleBlockKeyDown(e, block, index)}
                          placeholder="Write inside this collapsible section..."
                          style={{ color: block.textColor || '#1D1D1F' }}
                          className="w-full pl-7 bg-transparent outline-none resize-y text-[16px] leading-relaxed"
                        />
                      )}
                    </div>
                  )}

                  {block.type === 'quote' && (
                    <div className="border-l-4 border-[#800020] pl-4 py-1.5 flex items-start gap-2.5">
                      <Quote className="w-5 h-5 text-[#800020] shrink-0 mt-1 opacity-65" />
                      <textarea
                        rows={2}
                        value={block.content}
                        onChange={(e) => handleBlockTextChange(block.id, e.target.value)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, index)}
                        placeholder="Quotation or memorable line..."
                        style={{ color: block.textColor || '#3A3A3C' }}
                        className="w-full bg-transparent outline-none resize-none italic text-[16.5px] leading-relaxed"
                      />
                    </div>
                  )}

                  {block.type === 'table' && block.tableData && (
                    <div className="sq-md border border-black/[0.08] overflow-hidden bg-white">
                      <div className="px-4 py-2.5 bg-[#F3E6D5]/75 border-b border-black/[0.06] flex items-center justify-between">
                        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#3A3A3C]">
                          <TableIcon className="w-4 h-4 text-[#800020]" />
                          <input
                            value={block.label || 'Table'}
                            onChange={(e) =>
                              updateDoc(
                                doc.blocks.map((b) =>
                                  b.id === block.id ? { ...b, label: e.target.value } : b
                                )
                              )
                            }
                            className="bg-transparent outline-none"
                          />
                        </div>
                        <div className="flex items-center gap-2 text-[12px]">
                          <button
                            type="button"
                            onClick={() => {
                              const cols = block.tableData![0]?.length || 3;
                              const nextData = [...block.tableData!, Array(cols).fill('')];
                              updateDoc(
                                doc.blocks.map((b) =>
                                  b.id === block.id ? { ...b, tableData: nextData } : b
                                )
                              );
                            }}
                            className="px-2.5 py-1 sq-xs bg-white border border-black/[0.08] hover:border-[#D45060]/50"
                          >
                            + Row
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const nextData = block.tableData!.map((row, rIdx) => [
                                ...row,
                                rIdx === 0 ? 'Column' : '',
                              ]);
                              updateDoc(
                                doc.blocks.map((b) =>
                                  b.id === block.id ? { ...b, tableData: nextData } : b
                                )
                              );
                            }}
                            className="px-2.5 py-1 sq-xs bg-white border border-black/[0.08] hover:border-[#D45060]/50"
                          >
                            + Col
                          </button>
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-[14px]">
                          <tbody>
                            {block.tableData.map((row, rIdx) => (
                              <tr
                                key={rIdx}
                                className={rIdx === 0 ? 'bg-[#FFF9F2] font-semibold' : ''}
                              >
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="border-t border-r last:border-r-0 border-black/[0.06] p-2.5"
                                  >
                                    <input
                                      value={cell}
                                      onChange={(e) => {
                                        const nextData = block.tableData!.map((r, ri) =>
                                          ri === rIdx
                                            ? r.map((c, ci) =>
                                                ci === cIdx ? e.target.value : c
                                              )
                                            : r
                                        );
                                        updateDoc(
                                          doc.blocks.map((b) =>
                                            b.id === block.id
                                              ? { ...b, tableData: nextData }
                                              : b
                                          )
                                        );
                                      }}
                                      className="w-full bg-transparent outline-none"
                                    />
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {block.type === 'image' && (
                    <div className="sq-md border border-black/[0.08] p-3.5 bg-[#F3E6D5]/45">
                      <div className="w-full sq-sm overflow-hidden flex items-center justify-center">
                        <MediaImage
                          mediaId={block.imageId}
                          alt={block.imageCaption || 'Script image'}
                          variant="thumbnail"
                          fit="contain"
                          className="w-full h-auto block"
                        />
                      </div>
                      <input
                        value={block.imageCaption || ''}
                        onChange={(e) =>
                          updateDoc(
                            doc.blocks.map((b) =>
                              b.id === block.id ? { ...b, imageCaption: e.target.value } : b
                            )
                          )
                        }
                        placeholder="Image caption..."
                        className="mt-2.5 w-full text-center text-[13px] text-[#6E6E73] bg-transparent outline-none"
                      />
                    </div>
                  )}

                  {block.type === 'paragraph' && (
                    <textarea
                      autoFocus={isFocused && index > 0}
                      rows={Math.max(1, Math.min(10, Math.ceil((block.content.length || 1) / 76)))}
                      value={block.content}
                      onChange={(e) => handleBlockTextChange(block.id, e.target.value)}
                      onKeyDown={(e) => handleBlockKeyDown(e, block, index)}
                      placeholder={
                        isBodyCompletelyBlank && index === 0
                          ? 'Type / for headings, toggle sections, tables, colors, images & /infotable · Type #keyword for templates'
                          : ''
                      }
                      style={{ color: block.textColor || '#1D1D1F' }}
                      className="w-full bg-transparent outline-none resize-none text-[16.5px] leading-relaxed placeholder:text-[#AEAEB2]"
                    />
                  )}

                  {/* Clean Slash (/) Command Palette */}
                  {slashState && slashState.blockId === block.id && (
                    <div className="mt-2 w-72 max-h-84 overflow-y-auto apple-popover p-2 z-40 animate-apple-popover">
                      {groupedSlashItems.length === 0 ? (
                        <div className="px-3 py-4 text-[13.5px] text-[#86868B] text-center">
                          No matching blocks
                        </div>
                      ) : (
                        groupedSlashItems.map((group) => (
                          <div key={group.category} className="mb-2 last:mb-0">
                            <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">
                              {group.category}
                            </div>
                            <div className="space-y-0.5">
                              {group.items.map(({ item, flatIndex }) => {
                                const active = flatIndex === slashState.selectedIndex;
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      item.action(block.id);
                                    }}
                                    className={`w-full text-left px-3 py-2 sq-sm flex items-center gap-3 transition-colors ${
                                      active
                                        ? 'bg-[#800020] text-white'
                                        : 'hover:bg-[#F3E6D5]/60 text-[#1D1D1F]'
                                    }`}
                                  >
                                    <span
                                      className={`shrink-0 ${
                                        active ? 'text-white' : 'text-[#6E6E73]'
                                      }`}
                                    >
                                      {item.icon}
                                    </span>
                                    <span className="text-[14.5px] font-medium truncate">
                                      {item.label}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* Hash (#) Quick-Template Autocomplete */}
                  {hashState && hashState.blockId === block.id && (
                    <div className="mt-2 w-80 max-h-64 overflow-y-auto apple-popover border-[#800020]/20 p-2 z-40 animate-apple-popover">
                      <div className="px-2.5 py-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#800020]">
                        <Hash className="w-3.5 h-3.5" />
                        <span>Templates</span>
                      </div>
                      {filteredHashTemplates.length === 0 ? (
                        <div className="px-3 py-3 text-[13px] text-[#86868B] text-center">
                          No matching template
                        </div>
                      ) : (
                        filteredHashTemplates.map((tpl, idx) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              triggerHashTemplate(tpl, block.id);
                            }}
                            className={`w-full text-left px-3 py-2 sq-sm transition-colors flex items-center justify-between ${
                              idx === hashState.selectedIndex
                                ? 'bg-[#800020] text-white'
                                : 'hover:bg-[#F3E6D5]/60 text-[#1D1D1F]'
                            }`}
                          >
                            <span className="text-[14.5px] font-medium truncate">{tpl.name}</span>
                            <span
                              className={`text-[12px] font-mono ${
                                idx === hashState.selectedIndex
                                  ? 'text-white/85'
                                  : 'text-[#86868B]'
                              }`}
                            >
                              #{tpl.keyword}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          </div>
        </div>
      </div>

      {/* Make it a Template Modal */}
      {tplModalOpen && (
        <div className="fixed inset-0 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-md sq-lg bg-white p-6 shadow-2xl border border-black/[0.08] animate-fade-up">
            <h3 className="text-[20px] font-bold text-[#1D1D1F]">Make it a Template</h3>
            <p className="text-[13.5px] text-[#6E6E73] mt-1">
              Set a quick keyword to trigger this script layout via{' '}
              <code className="px-1.5 py-0.5 sq-xs bg-[#F3E6D5] text-[#800020]">#keyword</code>.
            </p>
            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-[12px] font-semibold uppercase text-[#86868B] mb-1">
                  Template Title
                </label>
                <input
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="w-full px-3.5 py-2.5 sq-sm bg-[#F3E6D5]/55 border border-black/[0.06] text-[14px] outline-none focus:bg-white focus:ring-2 focus:ring-[#D45060]/30"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold uppercase text-[#86868B] mb-1">
                  Shortcut Keyword
                </label>
                <div className="flex items-center sq-sm bg-[#F3E6D5]/55 border border-black/[0.06] px-3.5 py-2.5 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#D45060]/30">
                  <span className="text-[16px] font-bold text-[#800020] mr-1">#</span>
                  <input
                    autoFocus
                    value={tplKeyword}
                    onChange={(e) => setTplKeyword(normalizeTemplateKeyword(e.target.value))}
                    placeholder="movie-recap"
                    className="flex-1 bg-transparent font-mono text-[14.5px] outline-none"
                  />
                </div>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setTplModalOpen(false)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[#6E6E73] hover:bg-[#F3E6D5]/70"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const kw = normalizeTemplateKeyword(tplKeyword || tplName);
                  if (!kw) return;
                  onSaveTemplate(tplName.trim() || kw, kw, doc.blocks);
                  setTplModalOpen(false);
                  showToast(`Saved template #${kw}`);
                }}
                className="px-5 py-2 sq-sm bg-[#800020] text-white text-[14px] font-semibold hover:bg-[#D45060] transition-colors"
              >
                Save Template
              </button>
            </div>
          </div>
        </div>
      )}

      {toastMsg && (
        <div className="fixed bottom-6 right-6 px-4 py-3 sq-sm bg-[#1D1D1F] text-white text-[13.5px] font-medium shadow-xl flex items-center gap-2 z-50 animate-fade-up">
          <Check className="w-4 h-4 text-[#D45060]" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
};
