import React, { useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import type { BlockTextAlign, ScriptBadge } from '../../types/scripty';
import { getBadgeVisualStyle } from '../../utils/badges';
import {
  extractTextAlignFromHtml,
  findAncestorTag,
  getBlockHtml,
  htmlToPlainText,
  isSafeUrl,
  plainTextToHtml,
  sanitizeInlineHtml,
} from '../../utils/richText';
import {
  isDarkInkColor,
  resolveDarkHighlightColor,
} from '../../utils/theme';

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
  insertInlineBadge: (badge: ScriptBadge, replaceSlashTrigger?: boolean) => void;
  removeInlineBadgeElement: (badgeEl: HTMLElement) => void;
  isSelectionAtStart: () => boolean;
  getCaretOffset: () => number;
  getElement: () => HTMLDivElement | null;
  syncNow: (immediate?: boolean) => void;
  inspectSelection: () => void;
}

interface RichInlineFieldProps {
  blockId: string;
  content: string;
  htmlContent?: string;
  textAlign?: BlockTextAlign;
  singleLine?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  placeholderClassName?: string;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  badgeLookup?: Map<string, ScriptBadge>;
  isDarkPaper?: boolean;
  onAutoFocusHandled?: () => void;
  onChangeRich: (nextContent: string, nextHtml: string, immediateHistory?: boolean) => void;
  onDetectPasteAlign?: (align: BlockTextAlign) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onFocus?: () => void;
  onSelectionActive?: (info: RichSelectionInfo | null) => void;
  onClickInlineBadge?: (blockId: string, badgeEl: HTMLElement, badgeId: string) => void;
  onRequestLink?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

function createInlineWalker(root: Node): TreeWalker {
  return document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.parentElement?.closest('[data-scripty-badge]')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.hasAttribute('data-scripty-badge')) return NodeFilter.FILTER_ACCEPT;
        if (el.tagName === 'BR' && !el.hasAttribute('data-caret-sentinel')) {
          return NodeFilter.FILTER_ACCEPT;
        }
      }
      return NodeFilter.FILTER_SKIP;
    },
  });
}

function getTextLengthInNode(root: Node): number {
  let len = 0;
  const walker = createInlineWalker(root);
  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    if (cur.nodeType === Node.TEXT_NODE) {
      len += (cur.nodeValue || '').length;
    } else if (cur.nodeType === Node.ELEMENT_NODE) {
      len += 1;
    }
  }
  return len;
}

function setAttrIfChanged(el: HTMLElement, name: string, value: string): void {
  if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

function removeAttrIfPresent(el: HTMLElement, name: string): void {
  if (el.hasAttribute(name)) {
    el.removeAttribute(name);
  }
}

/**
 * Annotates inline highlights and dark default ink on the live DOM using ephemeral
 * data attributes and CSS custom properties so Warm Espresso Dark Mode maps light
 * highlights to dark-friendly shades without mutating stored canonical HTML.
 */
function syncInlineHighlightPresentation(root: HTMLElement): void {
  const nodes = root.querySelectorAll<HTMLElement>('mark, span, font');
  for (const node of nodes) {
    const isMark = node.tagName.toUpperCase() === 'MARK';
    const rawBg = node.style.backgroundColor?.trim() || '';
    const bgLower = rawBg.toLowerCase();
    const isTransparentBg =
      bgLower === '' ||
      bgLower === 'transparent' ||
      bgLower === 'initial' ||
      bgLower === 'inherit' ||
      bgLower === 'unset' ||
      /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\)$/.test(bgLower);
    const hasBg = isMark || !isTransparentBg;

    if (hasBg) {
      const mapped = resolveDarkHighlightColor(rawBg || '#FFF2CC');
      if (mapped) {
        setAttrIfChanged(node, 'data-sc-hl', 'dark-mapped');
        if (node.style.getPropertyValue('--sc-hl-dark-bg') !== mapped) {
          node.style.setProperty('--sc-hl-dark-bg', mapped);
        }
      } else {
        setAttrIfChanged(node, 'data-sc-hl', 'dark-fallback-ink');
        if (node.style.getPropertyValue('--sc-hl-dark-bg')) {
          node.style.removeProperty('--sc-hl-dark-bg');
        }
      }
    } else {
      removeAttrIfPresent(node, 'data-sc-hl');
      if (node.style.getPropertyValue('--sc-hl-dark-bg')) {
        node.style.removeProperty('--sc-hl-dark-bg');
      }
    }

    const rawFg = node.style.color?.trim() || '';
    if (rawFg && isDarkInkColor(rawFg)) {
      setAttrIfChanged(node, 'data-sc-dark-ink', '1');
    } else {
      removeAttrIfPresent(node, 'data-sc-dark-ink');
    }
  }
}

function syncInlineBadgePresentation(
  root: HTMLElement,
  badgeLookup?: Map<string, ScriptBadge>,
  isDarkPaper = false
): void {
  const pills = root.querySelectorAll<HTMLElement>('[data-scripty-badge]');
  for (const pill of pills) {
    const id = pill.getAttribute('data-scripty-badge') || '';
    const resolved = badgeLookup?.get(id);
    const label = resolved?.label || pill.getAttribute('data-badge-label') || pill.textContent || '';
    if (label && pill.textContent !== label) {
      pill.textContent = label;
    }
    if (label && pill.getAttribute('data-badge-label') !== label) {
      pill.setAttribute('data-badge-label', label);
    }
    if (pill.getAttribute('contenteditable') !== 'false') {
      pill.setAttribute('contenteditable', 'false');
    }
    const style = getBadgeVisualStyle(resolved?.color || 'rose', isDarkPaper);
    pill.style.setProperty('--sc-bdg-bg', style.bg);
    pill.style.setProperty('--sc-bdg-border', style.border);
    pill.style.setProperty('--sc-bdg-text', style.text);
    pill.style.setProperty('--sc-bdg-dot', style.dot);
  }
}

function hydrateElementHtml(
  el: HTMLElement,
  targetHtml: string,
  badgeLookup?: Map<string, ScriptBadge>,
  isDarkPaper = false
): void {
  el.innerHTML = targetHtml;
  syncInlineHighlightPresentation(el);
  syncInlineBadgePresentation(el, badgeLookup, isDarkPaper);
  // Ensure trailing <br> at block end has a caret-sentinel <br> so empty last line is focusable/measurable
  if (targetHtml.endsWith('<br>')) {
    const sentinel = document.createElement('br');
    sentinel.setAttribute('data-caret-sentinel', 'true');
    el.appendChild(sentinel);
  }
}

function getCaretCharacterOffsetWithin(element: HTMLElement): number {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return 0;
  const range = sel.getRangeAt(0);
  if (!element.contains(range.startContainer)) return 0;
  const preRange = range.cloneRange();
  preRange.selectNodeContents(element);
  preRange.setEnd(range.startContainer, range.startOffset);
  return getTextLengthInNode(preRange.cloneContents());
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
  const walker = createInlineWalker(element);
  let node: Node | null;
  let lastLeaf: Node | null = null;

  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node as Text;
      lastLeaf = t;
      const len = (t.nodeValue || '').length;
      if (remaining <= len) {
        range.setStart(t, remaining);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      }
      remaining -= len;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      lastLeaf = node;
      if (remaining <= 1) {
        range.setStartAfter(node);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      }
      remaining -= 1;
    }
  }

  if (lastLeaf) {
    if (lastLeaf.nodeType === Node.TEXT_NODE) {
      range.setStart(lastLeaf, (lastLeaf.nodeValue || '').length);
    } else {
      range.setStartAfter(lastLeaf);
    }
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
      textAlign,
      singleLine = false,
      autoFocus = false,
      placeholder = '',
      placeholderClassName = '',
      className = '',
      style,
      ariaLabel,
      badgeLookup,
      isDarkPaper = false,
      onAutoFocusHandled,
      onChangeRich,
      onDetectPasteAlign,
      onKeyDown,
      onFocus,
      onSelectionActive,
      onClickInlineBadge,
      onRequestLink,
      onUndo,
      onRedo,
    },
    ref
  ) => {
    const elRef = useRef<HTMLDivElement>(null);
    const composingRef = useRef(false);
    const lastHtmlRef = useRef<string>(getBlockHtml(content, htmlContent));
    const inspectSelectionRef = useRef<() => void>(() => {});

    const emitNormalizedChange = useCallback(
      (immediateHistory = false) => {
        const el = elRef.current;
        if (!el) return;
        const rawHtml = el.innerHTML;
        const sanitized = sanitizeInlineHtml(rawHtml);
        syncInlineHighlightPresentation(el);
        syncInlineBadgePresentation(el, badgeLookup, isDarkPaper);
        if (sanitized === lastHtmlRef.current) return;
        const plain = htmlToPlainText(sanitized);
        lastHtmlRef.current = sanitized;
        onChangeRich(plain, sanitized, immediateHistory);
      },
      [badgeLookup, isDarkPaper, onChangeRich]
    );

    useImperativeHandle(
      ref,
      () => ({
        focusAt: (offset?: number) => {
          const el = elRef.current;
          if (!el) return;
          el.focus({ preventScroll: true });
          if (offset === undefined || offset === Infinity) {
            setCaretCharacterOffsetWithin(el, getTextLengthInNode(el));
          } else {
            setCaretCharacterOffsetWithin(el, offset);
          }
        },
        insertInlineBadge: (badge: ScriptBadge, replaceSlashTrigger = false) => {
          const el = elRef.current;
          if (!el) return;
          el.focus({ preventScroll: true });
          const sel = window.getSelection();

          const createBadgeSpan = () => {
            const span = document.createElement('span');
            span.setAttribute('data-scripty-badge', badge.id);
            span.setAttribute('data-badge-label', badge.label);
            span.setAttribute('contenteditable', 'false');
            span.textContent = badge.label;
            return span;
          };

          if (replaceSlashTrigger) {
            // Strip trailing /query directly before the active caret (or fallback backwards)
            const badgeEl = createBadgeSpan();
            const spaceNode = document.createTextNode('\u00A0');
            if (
              sel &&
              sel.rangeCount > 0 &&
              el.contains(sel.getRangeAt(0).startContainer) &&
              sel.getRangeAt(0).startContainer.nodeType === Node.TEXT_NODE
            ) {
              const curText = sel.getRangeAt(0).startContainer as Text;
              const off = sel.getRangeAt(0).startOffset;
              const beforeText = (curText.nodeValue || '').slice(0, off);
              const slashIdx = beforeText.lastIndexOf('/');
              if (slashIdx !== -1) {
                const afterCaret = (curText.nodeValue || '').slice(off);
                curText.nodeValue = beforeText.slice(0, slashIdx);
                const parent = curText.parentNode || el;
                parent.insertBefore(badgeEl, curText.nextSibling);
                parent.insertBefore(spaceNode, badgeEl.nextSibling);
                if (afterCaret) {
                  parent.insertBefore(
                    document.createTextNode(afterCaret),
                    spaceNode.nextSibling
                  );
                }
                const r = document.createRange();
                r.setStart(spaceNode, 1);
                r.collapse(true);
                sel.removeAllRanges();
                sel.addRange(r);
                emitNormalizedChange(true);
                return;
              }
            }

            const walker = createInlineWalker(el);
            const textNodes: Text[] = [];
            let cur: Node | null;
            while ((cur = walker.nextNode())) {
              if (cur.nodeType === Node.TEXT_NODE) textNodes.push(cur as Text);
            }
            for (let i = textNodes.length - 1; i >= 0; i--) {
              const t = textNodes[i];
              const val = t.nodeValue || '';
              const slashIdx = val.lastIndexOf('/');
              if (slashIdx !== -1) {
                t.nodeValue = val.slice(0, slashIdx);
                const parent = t.parentNode || el;
                parent.insertBefore(badgeEl, t.nextSibling);
                parent.insertBefore(spaceNode, badgeEl.nextSibling);
                if (sel) {
                  const r = document.createRange();
                  r.setStart(spaceNode, 1);
                  r.collapse(true);
                  sel.removeAllRanges();
                  sel.addRange(r);
                }
                emitNormalizedChange(true);
                return;
              }
            }
          }

          let range: Range | null = null;
          if (sel && sel.rangeCount > 0) {
            const curRange = sel.getRangeAt(0);
            if (el.contains(curRange.commonAncestorContainer)) {
              range = curRange.cloneRange();
            }
          }

          const badgeEl = createBadgeSpan();
          const spaceNode = document.createTextNode('\u00A0');

          const needsLeadingSpaceBefore = (prevNode: Node | null, textBefore?: string): boolean => {
            if (typeof textBefore === 'string') {
              if (textBefore.length === 0) return false;
              return !/\s$/.test(textBefore);
            }
            if (!prevNode) return false;
            if (prevNode.nodeType === Node.TEXT_NODE) {
              const t = prevNode.nodeValue || '';
              return t.length > 0 && !/\s$/.test(t);
            }
            if (prevNode.nodeType === Node.ELEMENT_NODE) {
              const elNode = prevNode as HTMLElement;
              if (elNode.tagName === 'BR') return false;
              return (elNode.textContent || '').length > 0;
            }
            return false;
          };

          if (range) {
            range.deleteContents();
            const c = range.startContainer;
            const o = range.startOffset;
            let addLeadSpace = false;
            if (c.nodeType === Node.TEXT_NODE) {
              const txtBefore = (c.nodeValue || '').slice(0, o);
              addLeadSpace =
                txtBefore.length > 0
                  ? needsLeadingSpaceBefore(null, txtBefore)
                  : needsLeadingSpaceBefore(c.previousSibling);
            } else if (c.nodeType === Node.ELEMENT_NODE && o > 0) {
              addLeadSpace = needsLeadingSpaceBefore(c.childNodes[o - 1] || null);
            }
            range.insertNode(spaceNode);
            range.insertNode(badgeEl);
            if (addLeadSpace) {
              range.insertNode(document.createTextNode(' '));
            }
            if (sel) {
              while (
                badgeEl.nextSibling?.nodeType === Node.TEXT_NODE &&
                badgeEl.nextSibling.nodeValue === ''
              ) {
                badgeEl.parentNode?.removeChild(badgeEl.nextSibling);
              }
              const after = document.createRange();
              after.setStart(spaceNode, spaceNode.length);
              after.collapse(true);
              sel.removeAllRanges();
              sel.addRange(after);
            }
          } else {
            const sentinel = el.querySelector('br[data-caret-sentinel="true"]');
            const prevNode = sentinel ? sentinel.previousSibling : el.lastChild;
            const addLeadSpace = needsLeadingSpaceBefore(prevNode);
            if (sentinel) {
              if (addLeadSpace) el.insertBefore(document.createTextNode(' '), sentinel);
              el.insertBefore(badgeEl, sentinel);
              el.insertBefore(spaceNode, sentinel);
            } else {
              if (addLeadSpace) el.appendChild(document.createTextNode(' '));
              el.appendChild(badgeEl);
              el.appendChild(spaceNode);
            }
            if (sel) {
              while (
                badgeEl.nextSibling?.nodeType === Node.TEXT_NODE &&
                badgeEl.nextSibling.nodeValue === ''
              ) {
                badgeEl.parentNode?.removeChild(badgeEl.nextSibling);
              }
              const after = document.createRange();
              after.setStart(spaceNode, spaceNode.length);
              after.collapse(true);
              sel.removeAllRanges();
              sel.addRange(after);
            }
          }
          emitNormalizedChange(true);
          requestAnimationFrame(() => document.dispatchEvent(new Event('selectionchange')));
        },
        removeInlineBadgeElement: (badgeEl: HTMLElement) => {
          const el = elRef.current;
          if (!el || !el.contains(badgeEl)) return;
          const prevSib = badgeEl.previousSibling;
          const nextSib = badgeEl.nextSibling;
          badgeEl.parentNode?.removeChild(badgeEl);
          // Clean up duplicate adjacent whitespace left behind
          if (
            nextSib &&
            nextSib.nodeType === Node.TEXT_NODE &&
            /^\s/.test(nextSib.nodeValue || '') &&
            (!prevSib ||
              (prevSib.nodeType === Node.TEXT_NODE && /\s$/.test(prevSib.nodeValue || '')))
          ) {
            nextSib.nodeValue = (nextSib.nodeValue || '').replace(/^\s+/, '');
          }
          el.focus({ preventScroll: true });
          emitNormalizedChange(true);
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
        syncNow: (immediate = false) => emitNormalizedChange(immediate),
        inspectSelection: () => inspectSelectionRef.current(),
      }),
      [emitNormalizedChange]
    );

    useEffect(() => {
      const el = elRef.current;
      if (!el) return;
      const targetHtml = getBlockHtml(content, htmlContent);
      if (composingRef.current) return;
      // Never overwrite live DOM of the focused block when state matches lastHtmlRef (e.g. Shift+Enter)
      if (document.activeElement === el && targetHtml === lastHtmlRef.current) return;
      if (sanitizeInlineHtml(el.innerHTML) !== targetHtml) {
        const hadFocus = document.activeElement === el;
        const savedOffset = hadFocus ? getCaretCharacterOffsetWithin(el) : 0;
        hydrateElementHtml(el, targetHtml, badgeLookup, isDarkPaper);
        lastHtmlRef.current = targetHtml;
        if (hadFocus) {
          setCaretCharacterOffsetWithin(el, Math.min(savedOffset, getTextLengthInNode(el)));
        }
      }
    }, [content, htmlContent, badgeLookup, isDarkPaper]);

    useEffect(() => {
      const el = elRef.current;
      if (!el) return;
      syncInlineBadgePresentation(el, badgeLookup, isDarkPaper);
    }, [badgeLookup, isDarkPaper]);

    useEffect(() => {
      const el = elRef.current;
      if (!el) return;
      const targetHtml = getBlockHtml(content, htmlContent);
      hydrateElementHtml(el, targetHtml, badgeLookup, isDarkPaper);
      lastHtmlRef.current = targetHtml;
      if (autoFocus) {
        onAutoFocusHandled?.();
        requestAnimationFrame(() => {
          el.focus({ preventScroll: true });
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
      inspectSelectionRef.current = inspectSelection;
    }, [inspectSelection]);

    const handleKeyDownInternal = (e: React.KeyboardEvent<HTMLDivElement>) => {
      const mod = e.metaKey || e.ctrlKey;

      if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        onUndo?.();
        return;
      }
      if ((mod && e.shiftKey && e.key.toLowerCase() === 'z') || (mod && e.key.toLowerCase() === 'y')) {
        e.preventDefault();
        e.stopPropagation();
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

      // Shift + Enter inserts a soft inline line break (<br>) at exact Range and keeps caret on the new line below
      if (e.key === 'Enter' && e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        if (singleLine) return;

        const el = elRef.current;
        const sel = window.getSelection();
        if (el && sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          if (el.contains(range.startContainer)) {
            range.deleteContents();
            const br = document.createElement('br');
            range.insertNode(br);

            // Check whether any real visible node remains after `br` in this block
            const afterRange = document.createRange();
            afterRange.setStartAfter(br);
            afterRange.setEnd(el, el.childNodes.length);
            const trailingFrag = afterRange.cloneContents();
            let hasVisibleAfter = false;
            const checkWalker = document.createTreeWalker(
              trailingFrag,
              NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
            );
            let n: Node | null;
            while ((n = checkWalker.nextNode())) {
              if (n.nodeType === Node.TEXT_NODE && (n.nodeValue || '').length > 0) {
                hasVisibleAfter = true;
                break;
              }
              if (n.nodeType === Node.ELEMENT_NODE) {
                const tagEl = n as HTMLElement;
                if (tagEl.tagName === 'BR' && !tagEl.hasAttribute('data-caret-sentinel')) {
                  hasVisibleAfter = true;
                  break;
                }
              }
            }

            if (!hasVisibleAfter && !el.querySelector('br[data-caret-sentinel="true"]')) {
              const sentinel = document.createElement('br');
              sentinel.setAttribute('data-caret-sentinel', 'true');
              br.parentNode?.insertBefore(sentinel, br.nextSibling);
            }

            const nextRange = document.createRange();
            nextRange.setStartAfter(br);
            nextRange.collapse(true);
            sel.removeAllRanges();
            sel.addRange(nextRange);
          }
        }
        emitNormalizedChange(true);
        onSelectionActive?.(null);
        requestAnimationFrame(() => document.dispatchEvent(new Event('selectionchange')));
        return;
      }

      if (singleLine && e.key === 'Enter' && !e.shiftKey && !e.altKey) {
        // Parent block handler manages block creation on Enter
      }

      onKeyDown?.(e);
    };

    const handleCopy = (e: React.ClipboardEvent<HTMLDivElement>) => {
      const el = elRef.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      if (!el.contains(range.commonAncestorContainer)) return;

      const wrapper = document.createElement('div');
      wrapper.appendChild(range.cloneContents());
      const cleanedHtml = sanitizeInlineHtml(wrapper.innerHTML);
      const plainText = htmlToPlainText(cleanedHtml, { includeBadges: true }) || sel.toString();
      const effectiveAlign = textAlign || 'left';
      const alignedHtml =
        effectiveAlign !== 'left'
          ? `<div data-scripty-align="${effectiveAlign}" style="text-align:${effectiveAlign}">${cleanedHtml}</div>`
          : cleanedHtml;

      e.preventDefault();
      e.clipboardData.setData('text/html', alignedHtml);
      e.clipboardData.setData('text/plain', plainText);
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      const htmlData = e.clipboardData.getData('text/html');
      const textData = e.clipboardData.getData('text/plain');
      if (htmlData && htmlData.trim()) {
        e.preventDefault();
        const pastedAlign = extractTextAlignFromHtml(htmlData);
        const cleaned = singleLine
          ? sanitizeInlineHtml(htmlData).replace(/<br\s*\/?>/gi, ' ')
          : sanitizeInlineHtml(htmlData);
        document.execCommand('insertHTML', false, cleaned);
        emitNormalizedChange(true);
        if (pastedAlign && (content.trim() === '' || pastedAlign !== 'left')) {
          onDetectPasteAlign?.(pastedAlign);
        }
      } else if (textData) {
        e.preventDefault();
        const cleaned = singleLine
          ? plainTextToHtml(textData.replace(/\r?\n/g, ' '))
          : plainTextToHtml(textData);
        document.execCommand('insertHTML', false, cleaned);
        emitNormalizedChange(true);
      }
    };

    const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      const badgeEl = target?.closest<HTMLElement>('[data-scripty-badge]');
      if (badgeEl && onClickInlineBadge) {
        e.preventDefault();
        e.stopPropagation();
        const badgeId = badgeEl.getAttribute('data-scripty-badge') || '';
        onClickInlineBadge(blockId, badgeEl, badgeId);
        return;
      }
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
      <div className="relative flex-1 min-w-0 w-full">
        {content === '' && placeholder && (
          <div
            aria-hidden="true"
            style={{
              fontFamily: 'inherit',
              fontSize: style?.fontSize,
              lineHeight: style?.lineHeight,
              textAlign: textAlign || style?.textAlign,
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
          onCopy={handleCopy}
          onPaste={handlePaste}
          style={{ fontFamily: 'inherit', ...style, textAlign: textAlign || style?.textAlign }}
          className={`rich-inline-content w-full bg-transparent outline-none pb-0.5 ${className}`}
        />
      </div>
    );
  }
);

RichInlineField.displayName = 'RichInlineField';
