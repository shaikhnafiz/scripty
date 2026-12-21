import React, { useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import {
  findAncestorTag,
  getBlockHtml,
  htmlToPlainText,
  isSafeUrl,
  plainTextToHtml,
  sanitizeInlineHtml,
} from '../../utils/richText';

export interface RichSelectionInfo {
  blockId: string;
  blockElement: HTMLElement;
  rect: DOMRect;
  text: string;
  words: number;
  chars: number;
  range: Range;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  href: string | null;
}

export interface RichEditableHandle {
  focusAt: (offset?: number) => void;
  isSelectionAtStart: () => boolean;
  getCaretOffset: () => number;
  getElement: () => HTMLDivElement | null;
  syncNow: () => void;
}

interface RichInlineFieldProps {
  blockId: string;
  content: string;
  htmlContent?: string;
  singleLine?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  placeholderClassName?: string;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  onChangeRich: (nextContent: string, nextHtml: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onFocus?: () => void;
  onSelectionActive?: (info: RichSelectionInfo | null) => void;
  onRequestLink?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

function getTextLengthInNode(root: Node): number {
  let len = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    if (cur.nodeType === Node.TEXT_NODE) {
      len += (cur.nodeValue || '').length;
    } else if ((cur as HTMLElement).tagName === 'BR') {
      len += 1;
    }
  }
  return len;
}

function getCaretCharacterOffsetWithin(element: HTMLElement): number {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return 0;
  const range = sel.getRangeAt(0);
  if (!element.contains(range.startContainer)) return 0;
  const preRange = range.cloneRange();
  preRange.selectNodeContents(element);
  preRange.setEnd(range.startContainer, range.startOffset);
  return preRange.toString().length;
}

function setCaretCharacterOffsetWithin(element: HTMLElement, targetOffset: number): void {
  const sel = window.getSelection();
  if (!sel) return;

  const range = document.createRange();
  if (targetOffset <= 0) {
    range.selectNodeContents(element);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    return;
  }

  let remaining = targetOffset;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  let lastText: Text | null = null;

  while ((node = walker.nextNode())) {
    const t = node as Text;
    lastText = t;
    const len = (t.nodeValue || '').length;
    if (remaining <= len) {
      range.setStart(t, remaining);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    remaining -= len;
  }

  if (lastText) {
    range.setStart(lastText, (lastText.nodeValue || '').length);
  } else {
    range.selectNodeContents(element);
  }
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

export const RichInlineField = React.forwardRef<RichEditableHandle, RichInlineFieldProps>(
  (
    {
      blockId,
      content,
      htmlContent,
      singleLine = false,
      autoFocus = false,
      placeholder = '',
      placeholderClassName = '',
      className = '',
      style,
      ariaLabel,
      onChangeRich,
      onKeyDown,
      onFocus,
      onSelectionActive,
      onRequestLink,
      onUndo,
      onRedo,
    },
    ref
  ) => {
    const elRef = useRef<HTMLDivElement>(null);
    const composingRef = useRef(false);
    const lastHtmlRef = useRef<string>(getBlockHtml(content, htmlContent));

    const emitNormalizedChange = useCallback(() => {
      const el = elRef.current;
      if (!el) return;
      const rawHtml = el.innerHTML;
      const sanitized = sanitizeInlineHtml(rawHtml);
      const plain = htmlToPlainText(sanitized);
      lastHtmlRef.current = sanitized;
      onChangeRich(plain, sanitized);
    }, [onChangeRich]);

    useImperativeHandle(
      ref,
      () => ({
        focusAt: (offset?: number) => {
          const el = elRef.current;
          if (!el) return;
          el.focus();
          if (offset === undefined || offset === Infinity) {
            setCaretCharacterOffsetWithin(el, getTextLengthInNode(el));
          } else {
            setCaretCharacterOffsetWithin(el, offset);
          }
        },
        isSelectionAtStart: () => {
          const el = elRef.current;
          if (!el) return false;
          const sel = window.getSelection();
          if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
          return getCaretCharacterOffsetWithin(el) === 0;
        },
        getCaretOffset: () => {
          const el = elRef.current;
          if (!el) return 0;
          return getCaretCharacterOffsetWithin(el);
        },
        getElement: () => elRef.current,
        syncNow: () => emitNormalizedChange(),
      }),
      [emitNormalizedChange]
    );

    useEffect(() => {
      const el = elRef.current;
      if (!el) return;
      const targetHtml = getBlockHtml(content, htmlContent);
      if (composingRef.current) return;
      if (el.innerHTML !== targetHtml && targetHtml !== lastHtmlRef.current) {
        el.innerHTML = targetHtml;
        lastHtmlRef.current = targetHtml;
      }
    }, [content, htmlContent]);

    useEffect(() => {
      const el = elRef.current;
      if (!el) return;
      const targetHtml = getBlockHtml(content, htmlContent);
      el.innerHTML = targetHtml;
      lastHtmlRef.current = targetHtml;
      if (autoFocus) {
        requestAnimationFrame(() => {
          el.focus();
          setCaretCharacterOffsetWithin(el, getTextLengthInNode(el));
        });
      }
      // Run on mount or block identity change
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [blockId]);

    const inspectSelection = useCallback(() => {
      if (!onSelectionActive) return;
      const el = elRef.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
        onSelectionActive(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!el.contains(range.commonAncestorContainer)) {
        return;
      }
      const text = sel.toString();
      if (!text.trim()) {
        onSelectionActive(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        onSelectionActive(null);
        return;
      }

      const words = text.trim().split(/\s+/).filter(Boolean).length;
      const chars = text.length;
      const linkEl = findAncestorTag(range.commonAncestorContainer, 'A', el);
      const codeEl = findAncestorTag(range.commonAncestorContainer, 'CODE', el);
      const strikeEl = findAncestorTag(range.commonAncestorContainer, 'S', el);

      onSelectionActive({
        blockId,
        blockElement: el,
        rect,
        text,
        words,
        chars,
        range: range.cloneRange(),
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: Boolean(strikeEl) || document.queryCommandState('strikeThrough'),
        code: Boolean(codeEl),
        href: linkEl ? linkEl.getAttribute('href') : null,
      });
    }, [blockId, onSelectionActive]);

    useEffect(() => {
      if (!onSelectionActive) return;
      const handleSelectionChange = () => {
        const el = elRef.current;
        const sel = window.getSelection();
        if (!el || !sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        if (!el.contains(range.commonAncestorContainer)) return;
        inspectSelection();
      };
      document.addEventListener('selectionchange', handleSelectionChange);
      return () => document.removeEventListener('selectionchange', handleSelectionChange);
    }, [inspectSelection, onSelectionActive]);

    const handleKeyDownInternal = (e: React.KeyboardEvent<HTMLDivElement>) => {
      const mod = e.metaKey || e.ctrlKey;

      if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        onUndo?.();
        return;
      }
      if ((mod && e.shiftKey && e.key.toLowerCase() === 'z') || (mod && e.key.toLowerCase() === 'y')) {
        e.preventDefault();
        onRedo?.();
        return;
      }

      if (mod && !e.shiftKey) {
        const k = e.key.toLowerCase();
        if (k === 'b') {
          e.preventDefault();
          document.execCommand('bold');
          emitNormalizedChange();
          inspectSelection();
          return;
        }
        if (k === 'i') {
          e.preventDefault();
          document.execCommand('italic');
          emitNormalizedChange();
          inspectSelection();
          return;
        }
        if (k === 'u') {
          e.preventDefault();
          document.execCommand('underline');
          emitNormalizedChange();
          inspectSelection();
          return;
        }
        if (k === 'k') {
          e.preventDefault();
          inspectSelection();
          onRequestLink?.();
          return;
        }
      }

      if (singleLine && e.key === 'Enter' && !e.shiftKey) {
        // Parent block handler manages block creation on Enter
      }

      onKeyDown?.(e);
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      const htmlData = e.clipboardData.getData('text/html');
      const textData = e.clipboardData.getData('text/plain');
      if (htmlData && htmlData.trim()) {
        e.preventDefault();
        const cleaned = sanitizeInlineHtml(htmlData);
        document.execCommand('insertHTML', false, cleaned);
        emitNormalizedChange();
      } else if (textData) {
        e.preventDefault();
        const cleaned = singleLine
          ? plainTextToHtml(textData.replace(/\r?\n/g, ' '))
          : plainTextToHtml(textData);
        document.execCommand('insertHTML', false, cleaned);
        emitNormalizedChange();
      }
    };

    const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      const link = target?.closest('a');
      if (link && (e.metaKey || e.ctrlKey || link.getAttribute('href'))) {
        const safe = isSafeUrl(link.getAttribute('href'));
        if (safe && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          window.open(safe, '_blank', 'noopener,noreferrer');
        }
      }
      inspectSelection();
    };

    return (
      <div className="relative w-full">
        {content === '' && placeholder && (
          <div
            aria-hidden="true"
            style={{
              fontFamily: 'inherit',
              fontSize: style?.fontSize,
              lineHeight: style?.lineHeight,
            }}
            className={`pointer-events-none select-none absolute inset-x-0 top-0 whitespace-normal ${placeholderClassName}`}
          >
            {placeholder}
          </div>
        )}
        <div
          ref={elRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline={!singleLine}
          aria-label={ariaLabel || placeholder || 'Editable script block'}
          data-rich-block-id={blockId}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
            emitNormalizedChange();
          }}
          onInput={() => {
            if (!composingRef.current) {
              emitNormalizedChange();
            }
          }}
          onMouseUp={inspectSelection}
          onKeyUp={inspectSelection}
          onClick={handleClick}
          onFocus={onFocus}
          onBlur={() => {
            if (composingRef.current) {
              composingRef.current = false;
            }
            emitNormalizedChange();
          }}
          onKeyDown={handleKeyDownInternal}
          onPaste={handlePaste}
          style={{ fontFamily: 'inherit', ...style }}
          className={`rich-inline-content w-full bg-transparent outline-none pb-0.5 ${className}`}
        />
      </div>
    );
  }
);

RichInlineField.displayName = 'RichInlineField';
