import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  ExternalLink,
  Highlighter,
  Italic,
  Link2,
  Palette,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Unlink,
  X,
} from 'lucide-react';
import type { BlockTextAlign } from '../../types/scripty';
import { findAncestorTag, isSafeUrl, toggleTagAroundSelection } from '../../utils/richText';
import { resolveThemeHighlight } from '../../utils/theme';
import { type RichSelectionInfo } from './RichInlineField';
import { Tooltip } from '../Tooltip';

interface InlineBubbleMenuProps {
  selection: RichSelectionInfo;
  blockElement: HTMLElement | null;
  textAlign?: BlockTextAlign;
  isDarkPaper?: boolean;
  initialSubPanel?: 'none' | 'link';
  portalRef?: React.RefObject<HTMLDivElement | null>;
  onChangeTextAlign?: (align: BlockTextAlign) => void;
  onCommitHtml: () => void;
  onRefreshSelection: () => void;
  onClose: () => void;
}

const INLINE_TEXT_COLORS = [
  { label: 'Default', color: '#1D1D1F' },
  { label: 'Burgundy', color: '#800020' },
  { label: 'Rose Crimson', color: '#D45060' },
  { label: 'Cobalt', color: '#007AFF' },
  { label: 'Forest', color: '#248A3D' },
  { label: 'Muted Slate', color: '#6E6E73' },
];

const INLINE_HIGHLIGHTS = [
  { label: 'None', color: '' },
  { label: 'Warm Cream', color: '#F3E6D5' },
  { label: 'Soft Rose', color: '#FCE7F3' },
  { label: 'Butter', color: '#FFF2CC' },
  { label: 'Sky Tint', color: '#DBEAFE' },
  { label: 'Mint', color: '#DCFCE7' },
];

export const InlineBubbleMenu: React.FC<InlineBubbleMenuProps> = ({
  selection,
  blockElement,
  textAlign = 'left',
  isDarkPaper = false,
  initialSubPanel = 'none',
  portalRef,
  onChangeTextAlign,
  onCommitHtml,
  onRefreshSelection,
  onClose,
}) => {
  const [subPanel, setSubPanel] = useState<'none' | 'text-color' | 'highlight' | 'link'>(
    initialSubPanel
  );
  const [linkUrl, setLinkUrl] = useState(selection.href || '');
  const [customHex, setCustomHex] = useState('#800020');
  const savedRangeRef = useRef<Range>(selection.range.cloneRange());
  const localRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    savedRangeRef.current = selection.range.cloneRange();
  }, [selection]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (subPanel !== 'none') {
          setSubPanel('none');
        } else {
          onClose();
        }
      }
    };
    const handleDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (localRef.current?.contains(target)) return;
      if (blockElement?.contains(target)) return;
      onClose();
    };
    document.addEventListener('keydown', handleEsc);
    document.addEventListener('mousedown', handleDown);
    return () => {
      document.removeEventListener('keydown', handleEsc);
      document.removeEventListener('mousedown', handleDown);
    };
  }, [blockElement, onClose, subPanel]);

  const restoreRange = () => {
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(savedRangeRef.current);
  };

  const applyExecCommand = (cmd: string, value?: string) => {
    if (!blockElement) return;
    blockElement.focus();
    restoreRange();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(cmd, false, value);
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
    onCommitHtml();
    onRefreshSelection();
  };

  const applyInlineCode = () => {
    if (!blockElement) return;
    blockElement.focus();
    restoreRange();
    toggleTagAroundSelection(blockElement, 'CODE');
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
    onCommitHtml();
    onRefreshSelection();
  };

  const applyInlineHighlight = (color: string) => {
    if (!blockElement) return;
    blockElement.focus();
    restoreRange();
    if (!color) {
      const selNow = window.getSelection();
      if (selNow && selNow.rangeCount > 0) {
        const range = selNow.getRangeAt(0);
        const markAncestor = findAncestorTag(
          range.commonAncestorContainer,
          'MARK',
          blockElement
        );
        if (
          markAncestor &&
          markAncestor.parentNode &&
          range.toString().trim() === (markAncestor.textContent || '').trim()
        ) {
          const parent = markAncestor.parentNode;
          const frag = document.createDocumentFragment();
          while (markAncestor.firstChild) {
            frag.appendChild(markAncestor.firstChild);
          }
          parent.replaceChild(frag, markAncestor);
          parent.normalize();
        }
      }
      document.execCommand('styleWithCSS', false, 'true');
      document.execCommand('hiliteColor', false, 'transparent');
      document.execCommand('removeFormat');
    } else {
      document.execCommand('styleWithCSS', false, 'true');
      const ok = document.execCommand('hiliteColor', false, color);
      if (!ok) {
        document.execCommand('backColor', false, color);
      }
    }
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
    onCommitHtml();
    onRefreshSelection();
    setSubPanel('none');
  };

  const applyLink = () => {
    if (!blockElement) return;
    const safe = isSafeUrl(linkUrl);
    if (!safe) return;
    blockElement.focus();
    restoreRange();
    document.execCommand('createLink', false, safe);
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
    onCommitHtml();
    onRefreshSelection();
    setSubPanel('none');
  };

  const removeLink = () => {
    if (!blockElement) return;
    blockElement.focus();
    restoreRange();
    document.execCommand('unlink');
    onCommitHtml();
    onRefreshSelection();
    setSubPanel('none');
  };

  const clearInlineFormatting = () => {
    if (!blockElement) return;
    blockElement.focus();
    restoreRange();
    document.execCommand('removeFormat');
    document.execCommand('unlink');
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const codeAncestor = sel.getRangeAt(0).commonAncestorContainer;
      let cur: Node | null = codeAncestor;
      while (cur && cur !== blockElement) {
        if (cur.nodeType === Node.ELEMENT_NODE && (cur as HTMLElement).tagName === 'CODE') {
          toggleTagAroundSelection(blockElement, 'CODE');
          break;
        }
        cur = cur.parentNode;
      }
    }
    onCommitHtml();
    onRefreshSelection();
    setSubPanel('none');
  };

  // Compute auto-flipping viewport coordinates
  const estWidth = onChangeTextAlign ? 635 : 490;
  const estHeight = subPanel === 'none' ? 54 : 124;
  const pad = 12;
  let left = selection.rect.left + selection.rect.width / 2 - estWidth / 2;
  left = Math.max(pad, Math.min(window.innerWidth - estWidth - pad, left));

  const placeBelow = selection.rect.top - estHeight - 10 < pad;
  const top = placeBelow
    ? Math.min(window.innerHeight - estHeight - pad, selection.rect.bottom + 10)
    : Math.max(pad, selection.rect.top - estHeight - 10);

  return createPortal(
    <div
      ref={(node) => {
        localRef.current = node;
        if (portalRef) {
          portalRef.current = node;
        }
      }}
      style={{ position: 'fixed', top, left, zIndex: 9998 }}
      className="max-w-[calc(100vw-24px)] animate-apple-popover space-y-2"
    >
      <div className="rounded-[16px] bg-[var(--sc-surface)]/95 backdrop-blur-xl border border-[var(--sc-border-strong)] shadow-[0_14px_38px_rgba(0,0,0,0.22)] px-2.5 py-2 flex flex-wrap items-center gap-1">
        {/* Bold */}
        <Tooltip content="Bold (Cmd/Ctrl+B)" side="top">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyExecCommand('bold')}
            aria-label="Bold"
            className={`w-8 h-8 sq-xs flex items-center justify-center transition-colors ${
              selection.bold
                ? 'bg-[var(--sc-accent-cta)] text-white'
                : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75'
            }`}
          >
            <Bold className="w-4 h-4" />
          </button>
        </Tooltip>

        {/* Italic */}
        <Tooltip content="Italic (Cmd/Ctrl+I)" side="top">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyExecCommand('italic')}
            aria-label="Italic"
            className={`w-8 h-8 sq-xs flex items-center justify-center transition-colors ${
              selection.italic
                ? 'bg-[var(--sc-accent-cta)] text-white'
                : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75'
            }`}
          >
            <Italic className="w-4 h-4" />
          </button>
        </Tooltip>

        {/* Underline */}
        <Tooltip content="Underline (Cmd/Ctrl+U)" side="top">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyExecCommand('underline')}
            aria-label="Underline"
            className={`w-8 h-8 sq-xs flex items-center justify-center transition-colors ${
              selection.underline
                ? 'bg-[var(--sc-accent-cta)] text-white'
                : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75'
            }`}
          >
            <Underline className="w-4 h-4" />
          </button>
        </Tooltip>

        {/* Strikethrough */}
        <Tooltip content="Strikethrough" side="top">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyExecCommand('strikeThrough')}
            aria-label="Strikethrough"
            className={`w-8 h-8 sq-xs flex items-center justify-center transition-colors ${
              selection.strike
                ? 'bg-[var(--sc-accent-cta)] text-white'
                : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75'
            }`}
          >
            <Strikethrough className="w-4 h-4" />
          </button>
        </Tooltip>

        {/* Inline Code */}
        <Tooltip content="Inline Code (`)" side="top">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={applyInlineCode}
            aria-label="Inline Code"
            className={`w-8 h-8 sq-xs flex items-center justify-center transition-colors ${
              selection.code
                ? 'bg-[var(--sc-accent-cta)] text-white'
                : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75'
            }`}
          >
            <Code className="w-4 h-4" />
          </button>
        </Tooltip>

        <span className="w-px h-5 bg-[var(--sc-border-strong)] mx-0.5" />

        {/* Inline Text Color */}
        <Tooltip content="Text Color" side="top">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              setSubPanel((cur) => (cur === 'text-color' ? 'none' : 'text-color'))
            }
            aria-label="Inline Text Color"
            className={`w-8 h-8 sq-xs flex items-center justify-center transition-colors ${
              subPanel === 'text-color'
                ? 'bg-[var(--sc-inset)] text-[var(--sc-accent)]'
                : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75'
            }`}
          >
            <Palette className="w-4 h-4" />
          </button>
        </Tooltip>

        {/* Inline Highlighter */}
        <Tooltip content="Highlight Selection" side="top">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              setSubPanel((cur) => (cur === 'highlight' ? 'none' : 'highlight'))
            }
            aria-label="Highlight Selection"
            className={`w-8 h-8 sq-xs flex items-center justify-center transition-colors ${
              subPanel === 'highlight'
                ? 'bg-[var(--sc-inset)] text-[var(--sc-accent)]'
                : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75'
            }`}
          >
            <Highlighter className="w-4 h-4" />
          </button>
        </Tooltip>

        {/* Hyperlink */}
        <Tooltip content="Link (Cmd/Ctrl+K)" side="top">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setLinkUrl(selection.href || '');
              setSubPanel((cur) => (cur === 'link' ? 'none' : 'link'));
            }}
            aria-label="Hyperlink"
            className={`w-8 h-8 sq-xs flex items-center justify-center transition-colors ${
              selection.href || subPanel === 'link'
                ? 'bg-[var(--sc-accent-cta)] text-white'
                : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75'
            }`}
          >
            <Link2 className="w-4 h-4" />
          </button>
        </Tooltip>

        {/* Clear Formatting */}
        <Tooltip content="Clear Formatting" side="top">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={clearInlineFormatting}
            aria-label="Clear Formatting"
            className="w-8 h-8 sq-xs flex items-center justify-center text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)]/75 transition-colors"
          >
            <RemoveFormatting className="w-4 h-4" />
          </button>
        </Tooltip>

        {onChangeTextAlign && (
          <>
            <span className="w-px h-5 bg-[var(--sc-border-strong)] mx-0.5" />
            {(
              [
                { id: 'left', label: 'Align Left', Icon: AlignLeft },
                { id: 'center', label: 'Align Center', Icon: AlignCenter },
                { id: 'right', label: 'Align Right', Icon: AlignRight },
                { id: 'justify', label: 'Justify', Icon: AlignJustify },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = (textAlign || 'left') === id;
              return (
                <Tooltip key={id} content={label} side="top">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onChangeTextAlign(id)}
                    aria-label={label}
                    aria-pressed={active}
                    className={`w-8 h-8 sq-xs flex items-center justify-center transition-colors ${
                      active
                        ? 'bg-[var(--sc-accent-cta)] text-white'
                        : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                </Tooltip>
              );
            })}
          </>
        )}

        <span className="w-px h-5 bg-[var(--sc-border-strong)] mx-0.5" />

        {/* Live Selection Metrics */}
        <span className="px-2 text-[14px] font-medium text-[var(--sc-muted)] tabular-nums whitespace-nowrap select-none">
          {selection.words} {selection.words === 1 ? 'word' : 'words'} · {selection.chars} chars
        </span>
      </div>

      {/* Sub-panel: Inline Text Color */}
      {subPanel === 'text-color' && (
        <div className="rounded-[14px] bg-[var(--sc-surface)]/95 backdrop-blur-xl border border-[var(--sc-border-neutral)] shadow-xl p-3 flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-[var(--sc-muted)] mr-1">Text</span>
          {INLINE_TEXT_COLORS.map((item) => (
            <Tooltip key={item.color} content={item.label} side="top">
              <button
                type="button"
                aria-label={item.label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  applyExecCommand('foreColor', item.color);
                  setSubPanel('none');
                }}
                className="w-6 h-6 rounded-[8px] border border-black/15 hover:scale-110 transition-transform"
                style={{ backgroundColor: item.color }}
              />
            </Tooltip>
          ))}
          <label className="inline-flex items-center gap-1.5 ml-1 px-2 py-1 sq-xs bg-[var(--sc-inset)] border border-[var(--sc-border-neutral)] cursor-pointer text-[14px] text-[var(--sc-accent)] font-medium">
            <input
              type="color"
              value={customHex}
              onChange={(e) => {
                setCustomHex(e.target.value);
                applyExecCommand('foreColor', e.target.value);
              }}
              className="w-5 h-5 border-0 bg-transparent p-0 cursor-pointer"
            />
            <span>Custom</span>
          </label>
        </div>
      )}

      {/* Sub-panel: Inline Highlight */}
      {subPanel === 'highlight' && (
        <div className="rounded-[14px] bg-[var(--sc-surface)]/95 backdrop-blur-xl border border-[var(--sc-border-neutral)] shadow-xl p-3 flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-[var(--sc-muted)] mr-1">Highlight</span>
          {INLINE_HIGHLIGHTS.map((item) => (
            <Tooltip key={item.label} content={item.label} side="top">
              <button
                type="button"
                aria-label={item.label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyInlineHighlight(item.color)}
                className="w-6 h-6 rounded-[8px] border border-[var(--sc-border-neutral)] hover:scale-110 transition-transform flex items-center justify-center text-[14px]"
                style={{
                  backgroundColor: item.color
                    ? resolveThemeHighlight(item.color, isDarkPaper).backgroundColor ||
                      item.color
                    : isDarkPaper
                      ? '#2B221F'
                      : '#FFFFFF',
                }}
              >
                {!item.color && <span className="text-[var(--sc-muted)] -mt-0.5">×</span>}
              </button>
            </Tooltip>
          ))}
          <label className="inline-flex items-center gap-1.5 ml-1 px-2 py-1 sq-xs bg-[var(--sc-inset)] border border-[var(--sc-border-neutral)] cursor-pointer text-[14px] text-[var(--sc-accent-soft)] font-medium">
            <input
              type="color"
              value={customHex}
              onChange={(e) => {
                setCustomHex(e.target.value);
                applyInlineHighlight(e.target.value);
              }}
              className="w-5 h-5 border-0 bg-transparent p-0 cursor-pointer"
            />
            <span>Custom</span>
          </label>
        </div>
      )}

      {/* Sub-panel: Hyperlink Editor */}
      {subPanel === 'link' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
          className="rounded-[14px] bg-[var(--sc-surface)]/95 backdrop-blur-xl border border-[var(--sc-border-neutral)] shadow-xl p-3 flex flex-wrap items-center gap-2"
        >
          <input
            autoFocus
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://example.com"
            className="min-w-[210px] flex-1 px-3 py-1.5 sq-xs bg-[var(--sc-inset-soft)] border border-[var(--sc-border-neutral)] text-[14px] text-[var(--sc-text)] outline-none focus:ring-2 focus:ring-[var(--sc-accent-soft)]/30"
          />
          <button
            type="submit"
            className="px-3.5 py-1.5 sq-xs bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-medium transition-colors"
          >
            Apply
          </button>
          {selection.href && (
            <>
              <Tooltip content="Open link in new tab" side="top">
                <a
                  href={isSafeUrl(selection.href) || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open link in new tab"
                  className="p-2 sq-xs bg-[var(--sc-inset)] border border-[var(--sc-border-neutral)] text-[var(--sc-accent)] hover:bg-[var(--sc-inset-deep)]"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              </Tooltip>
              <Tooltip content="Remove link" side="top">
                <button
                  type="button"
                  onClick={removeLink}
                  aria-label="Remove link"
                  className="p-2 sq-xs bg-[var(--sc-inset)] border border-[var(--sc-border-neutral)] text-[var(--sc-accent-soft)] hover:bg-[var(--sc-accent-tint)]"
                >
                  <Unlink className="w-4 h-4" />
                </button>
              </Tooltip>
            </>
          )}
          <button
            type="button"
            onClick={() => setSubPanel('none')}
            aria-label="Close link editor"
            className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-accent)]"
          >
            <X className="w-4 h-4" />
          </button>
        </form>
      )}
    </div>,
    document.body
  );
};
