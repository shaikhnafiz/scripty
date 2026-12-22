import { unzipSync } from 'fflate';
import { createDefaultInfoTable } from '../../data/seedData';
import type {
  BlockTextAlign,
  BlockType,
  ScriptBlock,
  ScriptDocument,
} from '../../types/scripty';
import {
  computeScriptMetrics,
  createId,
  ensureTrailingParagraph,
} from '../../utils/metrics';
import {
  escapeHtml,
  htmlToPlainText,
  isSafeUrl,
  sanitizeInlineHtml,
} from '../../utils/richText';

const WORD_HIGHLIGHT_MAP: Record<string, string> = {
  yellow: '#FEF08A',
  green: '#BBF7D0',
  cyan: '#BAE6FD',
  magenta: '#FBCFE8',
  pink: '#FCE7F3',
  blue: '#DBEAFE',
  red: '#FECACA',
  darkyellow: '#FDE68A',
  darkgreen: '#D1FAE5',
  darkcyan: '#CFFAFE',
  darkmagenta: '#F5D0FE',
  darkblue: '#E0E7FF',
  darkred: '#FEE2E2',
  lightgray: '#E5E7EB',
  darkgray: '#D1D5DB',
};

function getZipEntryText(
  entries: Record<string, Uint8Array>,
  targetPath: string
): string | null {
  const lower = targetPath.toLowerCase();
  const key = Object.keys(entries).find(
    (k) => k.replace(/\\/g, '/').toLowerCase() === lower
  );
  if (!key) return null;
  return new TextDecoder('utf-8').decode(entries[key]);
}

function getAttr(el: Element | null | undefined, localName: string): string | null {
  if (!el) return null;
  for (const attr of Array.from(el.attributes)) {
    const cleanLocal = attr.localName || attr.name.split(':').pop() || attr.name;
    if (cleanLocal.toLowerCase() === localName.toLowerCase()) {
      return attr.value;
    }
  }
  return null;
}

function directChildrenByLocalName(parent: Element, localName: string): Element[] {
  const target = localName.toLowerCase();
  return Array.from(parent.children).filter(
    (child) => (child.localName || child.tagName.split(':').pop() || '').toLowerCase() === target
  );
}

function firstChildByLocalName(parent: Element | null | undefined, localName: string): Element | null {
  if (!parent) return null;
  return directChildrenByLocalName(parent, localName)[0] ?? null;
}

function isEnabledToggleProp(el: Element | null): boolean {
  if (!el) return false;
  const val = getAttr(el, 'val');
  if (val === null) return true;
  const normalized = val.trim().toLowerCase();
  return normalized !== '0' && normalized !== 'false' && normalized !== 'off' && normalized !== 'none';
}

function normalizeHex6(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return `#${clean.toUpperCase()}`;
}

function parseRelationships(xmlText: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!xmlText) return map;
  const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
  const rels = Array.from(xml.getElementsByTagName('*')).filter(
    (el) => (el.localName || '').toLowerCase() === 'relationship'
  );
  for (const rel of rels) {
    const id = getAttr(rel, 'Id');
    const target = getAttr(rel, 'Target');
    if (id && target) {
      map.set(id, target);
    }
  }
  return map;
}

interface StyleMeta {
  name: string;
  basedOn?: string;
}

function parseStyles(xmlText: string | null): Map<string, StyleMeta> {
  const map = new Map<string, StyleMeta>();
  if (!xmlText) return map;
  const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
  const styleNodes = Array.from(xml.getElementsByTagName('*')).filter(
    (el) => (el.localName || '').toLowerCase() === 'style'
  );
  for (const st of styleNodes) {
    const id = getAttr(st, 'styleId');
    if (!id) continue;
    const nameEl = firstChildByLocalName(st, 'name');
    const basedEl = firstChildByLocalName(st, 'basedOn');
    map.set(id, {
      name: getAttr(nameEl, 'val') || id,
      basedOn: getAttr(basedEl, 'val') || undefined,
    });
  }
  return map;
}

function parseNumbering(xmlText: string | null): Map<string, 'bullet-list' | 'numbered-list'> {
  const result = new Map<string, 'bullet-list' | 'numbered-list'>();
  if (!xmlText) return result;
  const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
  const abstractFormats = new Map<string, 'bullet-list' | 'numbered-list'>();

  const abstractNodes = Array.from(xml.getElementsByTagName('*')).filter(
    (el) => (el.localName || '').toLowerCase() === 'abstractnum'
  );
  for (const abs of abstractNodes) {
    const absId = getAttr(abs, 'abstractNumId');
    if (!absId) continue;
    const lvl0 = directChildrenByLocalName(abs, 'lvl')[0];
    const numFmtEl = firstChildByLocalName(lvl0, 'numFmt');
    const fmt = (getAttr(numFmtEl, 'val') || '').toLowerCase();
    abstractFormats.set(absId, fmt === 'bullet' ? 'bullet-list' : 'numbered-list');
  }

  const numNodes = Array.from(xml.getElementsByTagName('*')).filter(
    (el) => (el.localName || '').toLowerCase() === 'num'
  );
  for (const num of numNodes) {
    const numId = getAttr(num, 'numId');
    const absRef = firstChildByLocalName(num, 'abstractNumId');
    const absId = getAttr(absRef, 'val');
    if (numId && absId) {
      result.set(numId, abstractFormats.get(absId) || 'bullet-list');
    }
  }
  return result;
}

function resolveParagraphRole(
  styleId: string | null,
  stylesMap: Map<string, StyleMeta>
): 'title' | BlockType {
  if (!styleId) return 'paragraph';
  const visited = new Set<string>();
  let cur: string | undefined = styleId;

  while (cur && !visited.has(cur)) {
    visited.add(cur);
    const styleName = (stylesMap.get(cur)?.name || cur).trim().toLowerCase();
    const idNorm = cur.trim().toLowerCase();

    for (const candidate of [styleName, idNorm]) {
      if (candidate === 'title') return 'title';
      if (candidate === 'heading 1' || candidate === 'heading1' || candidate === 'h1') {
        return 'heading1';
      }
      if (candidate === 'heading 2' || candidate === 'heading2' || candidate === 'h2') {
        return 'heading2';
      }
      if (candidate === 'heading 3' || candidate === 'heading3' || candidate === 'h3') {
        return 'heading3';
      }
      if (candidate === 'heading 4' || candidate === 'heading4' || candidate === 'h4') {
        return 'heading4';
      }
      if (candidate === 'heading 5' || candidate === 'heading5' || candidate === 'h5') {
        return 'heading5';
      }
      if (candidate === 'heading 6' || candidate === 'heading6' || candidate === 'h6') {
        return 'heading6';
      }
      if (candidate.includes('quote')) {
        return 'quote';
      }
      if (candidate === 'listparagraph' || candidate === 'list paragraph') {
        return 'bullet-list';
      }
    }

    cur = stylesMap.get(cur)?.basedOn;
  }

  return 'paragraph';
}

function mapDocxAlignment(val: string | null): BlockTextAlign | undefined {
  if (!val) return undefined;
  switch (val.trim().toLowerCase()) {
    case 'center':
      return 'center';
    case 'right':
    case 'end':
      return 'right';
    case 'both':
    case 'distribute':
      return 'justify';
    case 'left':
    case 'start':
      return 'left';
    default:
      return undefined;
  }
}

function runElementToHtml(runEl: Element): string {
  const rPr = firstChildByLocalName(runEl, 'rPr');
  const pieces: string[] = [];

  for (const child of Array.from(runEl.children)) {
    const tag = (child.localName || '').toLowerCase();
    if (tag === 't' || tag === 'deltext') {
      pieces.push(escapeHtml(child.textContent || ''));
    } else if (tag === 'br' || tag === 'cr') {
      pieces.push('<br>');
    } else if (tag === 'tab') {
      pieces.push('    ');
    }
  }

  let html = pieces.join('');
  if (!html) return '';
  if (!rPr) return html;

  const isBold = isEnabledToggleProp(firstChildByLocalName(rPr, 'b'));
  const isItalic = isEnabledToggleProp(firstChildByLocalName(rPr, 'i'));
  const uEl = firstChildByLocalName(rPr, 'u');
  const isUnderline = uEl !== null && (getAttr(uEl, 'val') || '').toLowerCase() !== 'none';
  const isStrike =
    isEnabledToggleProp(firstChildByLocalName(rPr, 'strike')) ||
    isEnabledToggleProp(firstChildByLocalName(rPr, 'dstrike'));

  const hlVal = (getAttr(firstChildByLocalName(rPr, 'highlight'), 'val') || '')
    .trim()
    .toLowerCase();
  const shdFill = getAttr(firstChildByLocalName(rPr, 'shd'), 'fill');
  const highlightHex =
    WORD_HIGHLIGHT_MAP[hlVal] ||
    (shdFill && shdFill.toLowerCase() !== 'auto' ? normalizeHex6(shdFill) : null);

  const colorVal = getAttr(firstChildByLocalName(rPr, 'color'), 'val');
  const textHex =
    colorVal &&
    colorVal.toLowerCase() !== 'auto' &&
    colorVal.toLowerCase() !== '000000'
      ? normalizeHex6(colorVal)
      : null;

  const rFontsEl = firstChildByLocalName(rPr, 'rFonts');
  const fontHint = (
    getAttr(rFontsEl, 'ascii') ||
    getAttr(rFontsEl, 'hAnsi') ||
    ''
  ).toLowerCase();
  const isCodeRun =
    (fontHint.includes('consolas') ||
      fontHint.includes('courier') ||
      fontHint.includes('mono')) &&
    highlightHex !== null;

  if (isCodeRun) {
    html = `<code>${html}</code>`;
  } else {
    if (isBold) html = `<b>${html}</b>`;
    if (isItalic) html = `<i>${html}</i>`;
    if (isUnderline) html = `<u>${html}</u>`;
    if (isStrike) html = `<s>${html}</s>`;
    if (textHex) {
      html = `<span style="color:${textHex}">${html}</span>`;
    }
    if (highlightHex) {
      html = `<mark style="background-color:${highlightHex}">${html}</mark>`;
    }
  }

  return html;
}

function collectParagraphInlineNodes(
  parentEl: Element,
  relsMap: Map<string, string>
): string {
  const parts: string[] = [];

  for (const child of Array.from(parentEl.children)) {
    const tag = (child.localName || '').toLowerCase();
    if (tag === 'ppr' || tag === 'bookmarkstart' || tag === 'bookmarkend') {
      continue;
    }
    if (tag === 'r') {
      parts.push(runElementToHtml(child));
    } else if (tag === 'hyperlink') {
      const rId = getAttr(child, 'id');
      const anchor = getAttr(child, 'anchor');
      const rawTarget = (rId ? relsMap.get(rId) : null) || (anchor ? `#${anchor}` : null);
      const safeHref = isSafeUrl(rawTarget);
      const innerHtml = collectParagraphInlineNodes(child, relsMap);
      if (innerHtml) {
        parts.push(
          safeHref
            ? `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${innerHtml}</a>`
            : innerHtml
        );
      }
    } else if (tag === 'ins' || tag === 'smarttag' || tag === 'sdtcontent' || tag === 'sdt') {
      parts.push(collectParagraphInlineNodes(child, relsMap));
    }
  }

  return parts.join('');
}

function parseParagraphElement(
  pEl: Element,
  relsMap: Map<string, string>,
  stylesMap: Map<string, StyleMeta>,
  numberingMap: Map<string, 'bullet-list' | 'numbered-list'>
): { isTitle: boolean; block: ScriptBlock | null } {
  const pPr = firstChildByLocalName(pEl, 'pPr');
  const styleId = getAttr(firstChildByLocalName(pPr, 'pStyle'), 'val');
  const jcVal = getAttr(firstChildByLocalName(pPr, 'jc'), 'val');
  const textAlign = mapDocxAlignment(jcVal);

  const numPr = firstChildByLocalName(pPr, 'numPr');
  const numId = getAttr(firstChildByLocalName(numPr, 'numId'), 'val');

  const pBdr = firstChildByLocalName(pPr, 'pBdr');
  const hasBottomBorder = Boolean(firstChildByLocalName(pBdr, 'bottom'));
  const hasLeftBorder = Boolean(firstChildByLocalName(pBdr, 'left'));

  const pShdFill = getAttr(firstChildByLocalName(pPr, 'shd'), 'fill');
  const pHighlightColor =
    pShdFill &&
    !['auto', 'ffffff', 'f2f2f7'].includes(pShdFill.trim().toLowerCase())
      ? normalizeHex6(pShdFill) || undefined
      : undefined;

  const rawHtml = collectParagraphInlineNodes(pEl, relsMap);
  const cleanHtml = sanitizeInlineHtml(rawHtml);
  const plainText = htmlToPlainText(cleanHtml);
  const hasFormattingTags = /<(b|i|u|s|mark|a|span|code|br)\b/i.test(cleanHtml);

  if (!plainText.trim() && hasBottomBorder) {
    return {
      isTitle: false,
      block: { id: createId('blk'), type: 'divider', content: '' },
    };
  }

  const role = resolveParagraphRole(styleId, stylesMap);
  if (role === 'title') {
    return {
      isTitle: true,
      block: plainText.trim()
        ? {
            id: createId('blk'),
            type: 'heading1',
            content: plainText.trim(),
            htmlContent: hasFormattingTags ? cleanHtml : undefined,
            textAlign,
          }
        : null,
    };
  }

  let blockType: BlockType = role;
  if (numId) {
    blockType = numberingMap.get(numId) || 'bullet-list';
  } else if (blockType === 'paragraph' && hasLeftBorder && plainText.trim()) {
    blockType = 'quote';
  }

  if (!plainText.trim() && blockType === 'paragraph') {
    return { isTitle: false, block: null };
  }

  return {
    isTitle: false,
    block: {
      id: createId('blk'),
      type: blockType,
      content: plainText,
      htmlContent: hasFormattingTags ? cleanHtml : undefined,
      textAlign,
      highlightColor: pHighlightColor,
    },
  };
}

function parseTableElement(
  tblEl: Element,
  relsMap: Map<string, string>
): ScriptBlock | null {
  const rowEls = directChildrenByLocalName(tblEl, 'tr');
  if (rowEls.length === 0) return null;

  const parsedRows: string[][] = [];
  let maxCols = 0;

  for (const rowEl of rowEls) {
    const cellEls = directChildrenByLocalName(rowEl, 'tc');
    const rowCells: string[] = [];

    for (const cellEl of cellEls) {
      const pEls = directChildrenByLocalName(cellEl, 'p');
      const cellLines = pEls
        .map((pEl) => htmlToPlainText(sanitizeInlineHtml(collectParagraphInlineNodes(pEl, relsMap))).trim())
        .filter((line, idx, arr) => line.length > 0 || (arr.length > 1 && idx > 0 && idx < arr.length - 1));
      rowCells.push(cellLines.join('\n'));
    }

    if (rowCells.length > maxCols) maxCols = rowCells.length;
    parsedRows.push(rowCells);
  }

  if (maxCols === 0 || parsedRows.length === 0) return null;

  const normalizedRows = parsedRows.map((row) => {
    const padded = [...row];
    while (padded.length < maxCols) padded.push('');
    return padded;
  });

  return {
    id: createId('blk'),
    type: 'table',
    content: '',
    tableData: normalizedRows,
  };
}

/**
 * Parses a Word (.docx) file into a new ScriptDocument preserving headings, paragraphs,
 * tables, alignment, bold/italic/underline/strike, highlights, and clickable hyperlinks.
 */
export async function parseDocxFileToScript(
  file: File,
  spaceId: string
): Promise<ScriptDocument> {
  let entries: Record<string, Uint8Array>;
  try {
    const buffer = await file.arrayBuffer();
    entries = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new Error('Could not read this .docx file. Make sure it is a valid Word (.docx) file.');
  }

  const documentXmlText = getZipEntryText(entries, 'word/document.xml');
  if (!documentXmlText) {
    throw new Error('Invalid .docx archive: missing word/document.xml.');
  }

  const docXml = new DOMParser().parseFromString(documentXmlText, 'application/xml');
  const parserError = docXml.querySelector('parsererror');
  if (parserError) {
    throw new Error('Could not parse the Word document XML content.');
  }

  const relsMap = parseRelationships(
    getZipEntryText(entries, 'word/_rels/document.xml.rels')
  );
  const stylesMap = parseStyles(getZipEntryText(entries, 'word/styles.xml'));
  const numberingMap = parseNumbering(getZipEntryText(entries, 'word/numbering.xml'));

  const bodyEl = Array.from(docXml.getElementsByTagName('*')).find(
    (el) => (el.localName || '').toLowerCase() === 'body'
  );
  if (!bodyEl) {
    throw new Error('Word document contains no body section.');
  }

  let docTitle = '';
  const blocks: ScriptBlock[] = [];

  for (const child of Array.from(bodyEl.children)) {
    const tag = (child.localName || '').toLowerCase();
    if (tag === 'p') {
      const { isTitle, block } = parseParagraphElement(
        child,
        relsMap,
        stylesMap,
        numberingMap
      );
      if (isTitle && !docTitle && block?.content) {
        docTitle = block.content;
        continue;
      }
      if (block) {
        blocks.push(block);
      }
    } else if (tag === 'tbl') {
      const tableBlock = parseTableElement(child, relsMap);
      if (tableBlock) {
        blocks.push(tableBlock);
      }
    }
  }

  const fallbackTitle = file.name.replace(/\.docx$/i, '').trim() || 'Imported Script';
  const finalTitle = docTitle || fallbackTitle;
  const normalizedBlocks = ensureTrailingParagraph(
    blocks.length > 0 ? blocks : [{ id: createId('blk'), type: 'paragraph', content: '' }]
  );
  const metrics = computeScriptMetrics(normalizedBlocks);
  const nowIso = new Date().toISOString();

  return {
    metadata: {
      id: createId('scr'),
      spaceId,
      title: finalTitle,
      date: nowIso.slice(0, 10),
      infoTable: createDefaultInfoTable({
        genre: '',
        year: String(new Date().getFullYear()),
        status: 'Idea',
        uploaded: false,
        platforms: [],
      }),
      ...metrics,
      createdAt: nowIso,
      updatedAt: nowIso,
      docxFileName: `${finalTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'imported-script'}.docx`,
    },
    blocks: normalizedBlocks,
  };
}
