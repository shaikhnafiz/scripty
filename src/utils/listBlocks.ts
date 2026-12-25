import type { ScriptBlock, ScriptListItem } from '../types/scripty';
import { createId } from './metrics';
import {
  getBlockHtml,
  htmlToPlainText,
  plainTextToHtml,
  sanitizeInlineHtml,
} from './richText';

export const LIST_BLOCK_TYPES = new Set<ScriptBlock['type']>([
  'bullet-list',
  'numbered-list',
  'todo',
]);

export function isListBlockType(type: ScriptBlock['type']): boolean {
  return LIST_BLOCK_TYPES.has(type);
}

const RICH_FIELD_SEP = '::';

export function makeRichFieldKey(blockId: string, itemId?: string): string {
  return itemId ? `${blockId}${RICH_FIELD_SEP}${itemId}` : blockId;
}

export function parseRichFieldKey(fieldKey: string): {
  blockId: string;
  itemId?: string;
} {
  const sepIdx = fieldKey.indexOf(RICH_FIELD_SEP);
  if (sepIdx === -1) return { blockId: fieldKey };
  return {
    blockId: fieldKey.slice(0, sepIdx),
    itemId: fieldKey.slice(sepIdx + RICH_FIELD_SEP.length),
  };
}

/** Returns items for any list block, synthesizing a 1-item list for legacy blocks without `listItems`. */
export function getBlockListItems(block: ScriptBlock): ScriptListItem[] {
  if (Array.isArray(block.listItems) && block.listItems.length > 0) {
    return block.listItems;
  }
  return [
    {
      id: `${block.id}_item0`,
      content: block.content || '',
      htmlContent: block.htmlContent,
      checked: block.checked,
    },
  ];
}

/** Syncs canonical `content`, `htmlContent`, and `checked` fields on a block from its `listItems`. */
export function syncBlockFromListItems(
  block: ScriptBlock,
  items: ScriptListItem[]
): ScriptBlock {
  const safeItems: ScriptListItem[] =
    items.length > 0
      ? items
      : [{ id: createId('li'), content: '', checked: block.type === 'todo' ? false : undefined }];
  const joinedPlain = safeItems.map((it) => it.content).join('\n');
  const hasRich = safeItems.some((it) => Boolean(it.htmlContent));
  const joinedHtml = hasRich
    ? sanitizeInlineHtml(
        safeItems.map((it) => getBlockHtml(it.content, it.htmlContent)).join('<br>')
      )
    : undefined;

  return {
    ...block,
    listItems: safeItems,
    content: joinedPlain,
    htmlContent: joinedHtml,
    checked: block.type === 'todo' ? Boolean(safeItems[0]?.checked) : undefined,
  };
}

export function mergeInlineHtml(
  leftContent: string,
  leftHtml: string | undefined,
  rightContent: string,
  rightHtml: string | undefined
): { content: string; htmlContent?: string } {
  const content = leftContent + rightContent;
  if (!leftHtml && !rightHtml) {
    return { content };
  }
  const htmlContent = sanitizeInlineHtml(
    `${getBlockHtml(leftContent, leftHtml)}${getBlockHtml(rightContent, rightHtml)}`
  );
  return { content, htmlContent };
}

/** Splits inline text/HTML at a character offset, preserving inline formatting & cue badges cleanly on both halves. */
export function splitInlineContentAtOffset(
  content: string,
  htmlContent: string | undefined,
  offset: number
): {
  leftContent: string;
  leftHtml?: string;
  rightContent: string;
  rightHtml?: string;
} {
  const safeOffset = Math.max(0, Math.min(content.length, offset));
  if (!htmlContent || typeof document === 'undefined') {
    return {
      leftContent: content.slice(0, safeOffset),
      rightContent: content.slice(safeOffset),
    };
  }

  const root = document.createElement('div');
  root.innerHTML = sanitizeInlineHtml(htmlContent);

  let remaining = safeOffset;
  let splitNode: Node = root;
  let splitOffset = root.childNodes.length;
  let found = false;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.parentElement?.closest('[data-scripty-badge]')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.hasAttribute('data-scripty-badge')) return NodeFilter.FILTER_ACCEPT;
        if (el.tagName === 'BR') return NodeFilter.FILTER_ACCEPT;
      }
      return NodeFilter.FILTER_SKIP;
    },
  });

  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    if (cur.nodeType === Node.TEXT_NODE) {
      const len = (cur.nodeValue || '').length;
      if (remaining <= len) {
        splitNode = cur;
        splitOffset = remaining;
        found = true;
        break;
      }
      remaining -= len;
    } else if (cur.nodeType === Node.ELEMENT_NODE) {
      const el = cur as HTMLElement;
      const stepLen = el.hasAttribute('data-scripty-badge') ? 1 : 1;
      if (remaining <= 0) {
        splitNode = el.parentNode || root;
        splitOffset = Array.from(splitNode.childNodes).indexOf(el);
        found = true;
        break;
      }
      remaining -= stepLen;
      if (remaining <= 0) {
        splitNode = el.parentNode || root;
        splitOffset = Array.from(splitNode.childNodes).indexOf(el) + 1;
        found = true;
        break;
      }
    }
  }

  if (!found) {
    splitNode = root;
    splitOffset = root.childNodes.length;
  }

  const leftRange = document.createRange();
  leftRange.selectNodeContents(root);
  leftRange.setEnd(splitNode, splitOffset);
  const leftDiv = document.createElement('div');
  leftDiv.appendChild(leftRange.cloneContents());
  const leftSanitized = sanitizeInlineHtml(leftDiv.innerHTML);

  const rightRange = document.createRange();
  rightRange.selectNodeContents(root);
  rightRange.setStart(splitNode, splitOffset);
  const rightDiv = document.createElement('div');
  rightDiv.appendChild(rightRange.cloneContents());
  const rightSanitized = sanitizeInlineHtml(rightDiv.innerHTML);

  return {
    leftContent: htmlToPlainText(leftSanitized),
    leftHtml: leftSanitized || undefined,
    rightContent: htmlToPlainText(rightSanitized),
    rightHtml: rightSanitized || undefined,
  };
}

/** Converts single or multi-line plain/HTML text into list items when converting into a list block. */
export function splitBlockIntoListItems(
  content: string,
  htmlContent?: string
): ScriptListItem[] {
  if (htmlContent) {
    const htmlParts = htmlContent.split(/<br\s*\/?>/i);
    if (htmlParts.length > 1) {
      return htmlParts.map((part) => {
        const cleanHtml = sanitizeInlineHtml(part);
        return {
          id: createId('li'),
          content: htmlToPlainText(cleanHtml),
          htmlContent: cleanHtml || undefined,
        };
      });
    }
  }
  const lines = (content || '').split(/\r?\n/);
  return (lines.length > 0 ? lines : ['']).map((line) => ({
    id: createId('li'),
    content: line,
    htmlContent: htmlContent && lines.length === 1 ? htmlContent : line ? plainTextToHtml(line) : undefined,
  }));
}

export type CalloutCueKey =
  | 'lightbulb'
  | 'mic'
  | 'volume2'
  | 'video'
  | 'clapperboard'
  | 'zap'
  | 'pin';

export const CALLOUT_CUE_MAP: Record<string, { key: CalloutCueKey; exportLabel: string }> = {
  lightbulb: { key: 'lightbulb', exportLabel: '[Note]' },
  '💡': { key: 'lightbulb', exportLabel: '[Note]' },
  mic: { key: 'mic', exportLabel: '[Voiceover]' },
  '🎙️': { key: 'mic', exportLabel: '[Voiceover]' },
  '🎙': { key: 'mic', exportLabel: '[Voiceover]' },
  volume2: { key: 'volume2', exportLabel: '[SFX]' },
  '🔊': { key: 'volume2', exportLabel: '[SFX]' },
  video: { key: 'video', exportLabel: '[B-Roll]' },
  '🎥': { key: 'video', exportLabel: '[B-Roll]' },
  clapperboard: { key: 'clapperboard', exportLabel: '[Cue]' },
  '🎬': { key: 'clapperboard', exportLabel: '[Cue]' },
  zap: { key: 'zap', exportLabel: '[Hook]' },
  '⚡': { key: 'zap', exportLabel: '[Hook]' },
  pin: { key: 'pin', exportLabel: '[Pin]' },
  '📌': { key: 'pin', exportLabel: '[Pin]' },
};

export function resolveCalloutCueKey(raw?: string): CalloutCueKey {
  if (!raw) return 'lightbulb';
  return CALLOUT_CUE_MAP[raw]?.key || 'lightbulb';
}

export function resolveCalloutExportPrefix(raw?: string): string {
  if (!raw) return '[Note]';
  return CALLOUT_CUE_MAP[raw]?.exportLabel || '[Cue]';
}
