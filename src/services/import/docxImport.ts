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
  extractFirstInlineImageId,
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

const SUPPORTED_IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

export interface DocxImportReport {
  imagesImported: number;
  imagesDeduplicated: number;
  tablesImported: number;
  unsupportedImagesSkipped: number;
  externalImagesSkipped: number;
  nestedTablesExtracted: number;
}

export interface DocxImportResult {
  document: ScriptDocument;
  report: DocxImportReport;
}

export interface DocxImportOptions {
  persistMedia?: (
    bytes: Uint8Array,
    mimeType: string,
    ext: string,
    fileName: string
  ) => Promise<string>;
}

interface RelationshipEntry {
  id: string;
  type: string;
  target: string;
  isExternal: boolean;
}

interface ResolvedRunStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string | null;
  highlight?: string | null;
  code?: boolean;
  fontHint?: string;
}

interface StyleDef {
  id: string;
  type: string;
  name: string;
  basedOn?: string;
  outlineLvl?: number;
  align?: BlockTextAlign;
  numId?: string;
  ilvl?: number;
  pHighlightColor?: string;
  hasBottomBorder?: boolean;
  hasLeftBorder?: boolean;
  runStyle: ResolvedRunStyle;
}

interface StylesCatalog {
  docDefaultRun: ResolvedRunStyle;
  docDefaultAlign?: BlockTextAlign;
  styles: Map<string, StyleDef>;
}

type NumberingMap = Map<string, Map<number, 'bullet-list' | 'numbered-list'>>;

type InlineSegment =
  | { kind: 'html'; html: string }
  | { kind: 'image'; relId: string; caption?: string };

interface PendingBodyImage {
  relId: string;
  caption?: string;
}

interface MutableImportCounters {
  imagesImported: number;
  imagesDeduplicated: number;
  tablesImported: number;
  unsupportedImagesSkipped: number;
  externalImagesSkipped: number;
  nestedTablesExtracted: number;
  hashToMediaId: Map<string, string>;
  seenUnsupportedRels: Set<string>;
}

function findZipEntryKey(
  entries: Record<string, Uint8Array>,
  targetPath: string
): string | null {
  const normalized = targetPath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  return (
    Object.keys(entries).find(
      (k) => k.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase() === normalized
    ) ?? null
  );
}

function getZipEntryBytes(
  entries: Record<string, Uint8Array>,
  targetPath: string
): Uint8Array | null {
  const key = findZipEntryKey(entries, targetPath);
  return key ? entries[key] : null;
}

function getZipEntryText(
  entries: Record<string, Uint8Array>,
  targetPath: string
): string | null {
  const bytes = getZipEntryBytes(entries, targetPath);
  if (!bytes) return null;
  return new TextDecoder('utf-8').decode(bytes);
}

function getLocalName(el: Element | null | undefined): string {
  if (!el) return '';
  return (el.localName || el.tagName.split(':').pop() || '').toLowerCase();
}

function getAttr(el: Element | null | undefined, localName: string): string | null {
  if (!el) return null;
  const target = localName.toLowerCase();
  for (const attr of Array.from(el.attributes)) {
    const cleanLocal = attr.localName || attr.name.split(':').pop() || attr.name;
    if (cleanLocal.toLowerCase() === target) {
      return attr.value;
    }
  }
  return null;
}

function directChildrenByLocalName(parent: Element, localName: string): Element[] {
  const target = localName.toLowerCase();
  return Array.from(parent.children).filter((child) => getLocalName(child) === target);
}

function firstChildByLocalName(
  parent: Element | null | undefined,
  localName: string
): Element | null {
  if (!parent) return null;
  return directChildrenByLocalName(parent, localName)[0] ?? null;
}

function readToggleState(el: Element | null): boolean | undefined {
  if (!el) return undefined;
  const val = getAttr(el, 'val');
  if (val === null) return true;
  const normalized = val.trim().toLowerCase();
  if (['0', 'false', 'off', 'none'].includes(normalized)) return false;
  return true;
}

function normalizeHex6(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return `#${clean.toUpperCase()}`;
}

function resolveZipRelativePath(baseDir: string, target: string): string {
  const clean = target.replace(/\\/g, '/').trim();
  if (clean.startsWith('/')) {
    return clean.replace(/^\/+/, '');
  }
  const parts = [...baseDir.split('/').filter(Boolean), ...clean.split('/')];
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

function parseRelationships(
  xmlText: string | null,
  baseDir = 'word'
): Map<string, RelationshipEntry> {
  const map = new Map<string, RelationshipEntry>();
  if (!xmlText) return map;
  const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
  const rels = Array.from(xml.getElementsByTagName('*')).filter(
    (el) => getLocalName(el) === 'relationship'
  );
  for (const rel of rels) {
    const id = getAttr(rel, 'Id');
    const rawTarget = getAttr(rel, 'Target');
    if (!id || !rawTarget) continue;
    const type = getAttr(rel, 'Type') || '';
    const isExternal = (getAttr(rel, 'TargetMode') || '').trim().toLowerCase() === 'external';
    map.set(id, {
      id,
      type,
      target: isExternal ? rawTarget.trim() : resolveZipRelativePath(baseDir, rawTarget),
      isExternal,
    });
  }
  return map;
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

function extractRunStyle(rPr: Element | null | undefined): ResolvedRunStyle {
  if (!rPr) return {};
  const style: ResolvedRunStyle = {};

  const bold = readToggleState(firstChildByLocalName(rPr, 'b'));
  if (bold !== undefined) style.bold = bold;

  const italic = readToggleState(firstChildByLocalName(rPr, 'i'));
  if (italic !== undefined) style.italic = italic;

  const uEl = firstChildByLocalName(rPr, 'u');
  if (uEl) {
    const uVal = (getAttr(uEl, 'val') || '').trim().toLowerCase();
    style.underline = uVal !== 'none' && uVal !== '0' && uVal !== 'false';
  }

  const strike =
    readToggleState(firstChildByLocalName(rPr, 'strike')) ??
    readToggleState(firstChildByLocalName(rPr, 'dstrike'));
  if (strike !== undefined) style.strike = strike;

  const hlEl = firstChildByLocalName(rPr, 'highlight');
  const hlVal = (getAttr(hlEl, 'val') || '').trim().toLowerCase();
  const shdFill = getAttr(firstChildByLocalName(rPr, 'shd'), 'fill');
  if (hlVal === 'none') {
    style.highlight = null;
  } else if (WORD_HIGHLIGHT_MAP[hlVal]) {
    style.highlight = WORD_HIGHLIGHT_MAP[hlVal];
  } else if (shdFill) {
    const sLow = shdFill.trim().toLowerCase();
    if (sLow === 'auto' || sLow === 'ffffff') {
      style.highlight = null;
    } else {
      const hex = normalizeHex6(shdFill);
      if (hex) style.highlight = hex;
    }
  }

  const colorVal = getAttr(firstChildByLocalName(rPr, 'color'), 'val');
  if (colorVal) {
    const cLow = colorVal.trim().toLowerCase();
    if (cLow === 'auto' || cLow === '000000') {
      style.color = null;
    } else {
      const hex = normalizeHex6(colorVal);
      if (hex) style.color = hex;
    }
  }

  const rFontsEl = firstChildByLocalName(rPr, 'rFonts');
  const fontHint = (
    getAttr(rFontsEl, 'ascii') ||
    getAttr(rFontsEl, 'hAnsi') ||
    getAttr(rFontsEl, 'cs') ||
    ''
  )
    .trim()
    .toLowerCase();
  if (fontHint) {
    style.fontHint = fontHint;
    if (
      fontHint.includes('consolas') ||
      fontHint.includes('courier') ||
      fontHint.includes('jetbrains') ||
      fontHint.includes('fira code') ||
      fontHint.includes('source code') ||
      fontHint.includes('menlo') ||
      fontHint.includes('monaco') ||
      fontHint.includes('mono')
    ) {
      style.code = true;
    }
  }

  return style;
}

function mergeRunStyles(...layers: (ResolvedRunStyle | undefined)[]): ResolvedRunStyle {
  const out: ResolvedRunStyle = {};
  for (const layer of layers) {
    if (!layer) continue;
    if (layer.bold !== undefined) out.bold = layer.bold;
    if (layer.italic !== undefined) out.italic = layer.italic;
    if (layer.underline !== undefined) out.underline = layer.underline;
    if (layer.strike !== undefined) out.strike = layer.strike;
    if (layer.color !== undefined) out.color = layer.color;
    if (layer.highlight !== undefined) out.highlight = layer.highlight;
    if (layer.code !== undefined) out.code = layer.code;
    if (layer.fontHint !== undefined) out.fontHint = layer.fontHint;
  }
  return out;
}

function parseStyles(xmlText: string | null): StylesCatalog {
  const catalog: StylesCatalog = {
    docDefaultRun: {},
    styles: new Map(),
  };
  if (!xmlText) return catalog;

  const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
  const docDefaults = Array.from(xml.getElementsByTagName('*')).find(
    (el) => getLocalName(el) === 'docdefaults'
  );
  if (docDefaults) {
    const rPrDef = firstChildByLocalName(firstChildByLocalName(docDefaults, 'rPrDefault'), 'rPr');
    catalog.docDefaultRun = extractRunStyle(rPrDef);
    const pPrDef = firstChildByLocalName(firstChildByLocalName(docDefaults, 'pPrDefault'), 'pPr');
    catalog.docDefaultAlign = mapDocxAlignment(getAttr(firstChildByLocalName(pPrDef, 'jc'), 'val'));
  }

  const styleNodes = Array.from(xml.getElementsByTagName('*')).filter(
    (el) => getLocalName(el) === 'style'
  );
  for (const st of styleNodes) {
    const id = getAttr(st, 'styleId');
    if (!id) continue;
    const type = (getAttr(st, 'type') || 'paragraph').toLowerCase();
    const nameEl = firstChildByLocalName(st, 'name');
    const basedEl = firstChildByLocalName(st, 'basedOn');
    const pPr = firstChildByLocalName(st, 'pPr');
    const rPr = firstChildByLocalName(st, 'rPr');

    const outlineRaw = getAttr(firstChildByLocalName(pPr, 'outlineLvl'), 'val');
    const outlineParsed = outlineRaw !== null ? Number.parseInt(outlineRaw, 10) : NaN;
    const outlineLvl = Number.isFinite(outlineParsed) ? outlineParsed : undefined;

    const numPr = firstChildByLocalName(pPr, 'numPr');
    const numId = getAttr(firstChildByLocalName(numPr, 'numId'), 'val') || undefined;
    const ilvlRaw = getAttr(firstChildByLocalName(numPr, 'ilvl'), 'val');
    const ilvlParsed = ilvlRaw !== null ? Number.parseInt(ilvlRaw, 10) : NaN;

    const pBdr = firstChildByLocalName(pPr, 'pBdr');
    const pShdFill = getAttr(firstChildByLocalName(pPr, 'shd'), 'fill');
    const pHighlightColor =
      pShdFill && !['auto', 'ffffff', 'f2f2f7'].includes(pShdFill.trim().toLowerCase())
        ? normalizeHex6(pShdFill) || undefined
        : undefined;

    const name = getAttr(nameEl, 'val') || id;
    const runStyle = extractRunStyle(rPr);
    const normName = name.trim().toLowerCase();
    const normId = id.trim().toLowerCase();
    if (
      normName === 'code' ||
      normName === 'html code' ||
      normName === 'verbatim' ||
      normId === 'code' ||
      normId === 'verbatimchar'
    ) {
      runStyle.code = true;
    }

    catalog.styles.set(id, {
      id,
      type,
      name,
      basedOn: getAttr(basedEl, 'val') || undefined,
      outlineLvl,
      align: mapDocxAlignment(getAttr(firstChildByLocalName(pPr, 'jc'), 'val')),
      numId,
      ilvl: Number.isFinite(ilvlParsed) ? ilvlParsed : undefined,
      pHighlightColor,
      hasBottomBorder: Boolean(firstChildByLocalName(pBdr, 'bottom')),
      hasLeftBorder: Boolean(firstChildByLocalName(pBdr, 'left')),
      runStyle,
    });
  }

  return catalog;
}

function resolveStyleChain(styleId: string | null | undefined, catalog: StylesCatalog): StyleDef[] {
  if (!styleId) return [];
  const chain: StyleDef[] = [];
  const visited = new Set<string>();
  let cur: string | undefined = styleId;
  while (cur && !visited.has(cur)) {
    visited.add(cur);
    const def = catalog.styles.get(cur);
    if (!def) break;
    chain.unshift(def); // Root ancestor first, most-derived last
    cur = def.basedOn;
  }
  return chain;
}

function parseNumbering(xmlText: string | null): NumberingMap {
  const result: NumberingMap = new Map();
  if (!xmlText) return result;
  const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
  const abstractFormats = new Map<string, Map<number, 'bullet-list' | 'numbered-list'>>();

  const abstractNodes = Array.from(xml.getElementsByTagName('*')).filter(
    (el) => getLocalName(el) === 'abstractnum'
  );
  for (const abs of abstractNodes) {
    const absId = getAttr(abs, 'abstractNumId');
    if (!absId) continue;
    const lvlMap = new Map<number, 'bullet-list' | 'numbered-list'>();
    const lvls = directChildrenByLocalName(abs, 'lvl');
    for (const lvl of lvls) {
      const ilvlRaw = getAttr(lvl, 'ilvl') || '0';
      const ilvl = Number.parseInt(ilvlRaw, 10) || 0;
      const fmt = (getAttr(firstChildByLocalName(lvl, 'numFmt'), 'val') || '').toLowerCase();
      lvlMap.set(ilvl, fmt === 'bullet' ? 'bullet-list' : 'numbered-list');
    }
    abstractFormats.set(absId, lvlMap);
  }

  const numNodes = Array.from(xml.getElementsByTagName('*')).filter(
    (el) => getLocalName(el) === 'num'
  );
  for (const num of numNodes) {
    const numId = getAttr(num, 'numId');
    if (!numId) continue;
    const absId = getAttr(firstChildByLocalName(num, 'abstractNumId'), 'val');
    const merged = new Map<number, 'bullet-list' | 'numbered-list'>(
      absId ? abstractFormats.get(absId) || [] : []
    );

    for (const ov of directChildrenByLocalName(num, 'lvlOverride')) {
      const ilvl = Number.parseInt(getAttr(ov, 'ilvl') || '0', 10) || 0;
      const lvlEl = firstChildByLocalName(ov, 'lvl');
      if (lvlEl) {
        const fmt = (getAttr(firstChildByLocalName(lvlEl, 'numFmt'), 'val') || '').toLowerCase();
        merged.set(ilvl, fmt === 'bullet' ? 'bullet-list' : 'numbered-list');
      }
    }

    result.set(numId, merged);
  }
  return result;
}

function resolveNumberingListType(
  numberingMap: NumberingMap,
  numId: string | undefined,
  ilvl = 0
): 'bullet-list' | 'numbered-list' | undefined {
  if (!numId || numId === '0') return undefined;
  const levels = numberingMap.get(numId);
  if (!levels || levels.size === 0) return 'bullet-list';
  return levels.get(ilvl) ?? levels.get(0) ?? 'bullet-list';
}

function resolveParagraphStyleMeta(
  styleId: string | null,
  inlineOutlineLvl: number | undefined,
  catalog: StylesCatalog
): {
  role: 'title' | BlockType;
  align?: BlockTextAlign;
  numId?: string;
  ilvl?: number;
  pHighlightColor?: string;
  hasBottomBorder?: boolean;
  hasLeftBorder?: boolean;
  paraRunDefaults: ResolvedRunStyle;
} {
  const chain = resolveStyleChain(styleId, catalog);
  let outlineLvl = inlineOutlineLvl;
  let align = catalog.docDefaultAlign;
  let numId: string | undefined;
  let ilvl: number | undefined;
  let pHighlightColor: string | undefined;
  let hasBottomBorder: boolean | undefined;
  let hasLeftBorder: boolean | undefined;
  let paraRunDefaults = { ...catalog.docDefaultRun };

  for (const def of chain) {
    if (def.outlineLvl !== undefined) outlineLvl = def.outlineLvl;
    if (def.align !== undefined) align = def.align;
    if (def.numId !== undefined) numId = def.numId;
    if (def.ilvl !== undefined) ilvl = def.ilvl;
    if (def.pHighlightColor !== undefined) pHighlightColor = def.pHighlightColor;
    if (def.hasBottomBorder !== undefined) hasBottomBorder = def.hasBottomBorder;
    if (def.hasLeftBorder !== undefined) hasLeftBorder = def.hasLeftBorder;
    paraRunDefaults = mergeRunStyles(paraRunDefaults, def.runStyle);
  }

  let role: 'title' | BlockType = 'paragraph';

  // Walk most-specific style first for semantic role names
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const def = chain[i];
    const styleName = def.name.trim().toLowerCase();
    const idNorm = def.id.trim().toLowerCase();
    let matched = false;

    for (const candidate of [styleName, idNorm]) {
      if (candidate === 'title') {
        role = 'title';
        matched = true;
        break;
      }
      const hMatch = /^(?:heading|h)\s*([1-6])$/.exec(candidate);
      if (hMatch) {
        role = `heading${hMatch[1]}` as BlockType;
        matched = true;
        break;
      }
      if (candidate.includes('quote') || candidate.includes('blockquote')) {
        role = 'quote';
        matched = true;
        break;
      }
      if (candidate === 'code' || candidate === 'source code' || candidate === 'code block') {
        role = 'code';
        matched = true;
        break;
      }
      if (candidate.includes('list number')) {
        role = 'numbered-list';
        matched = true;
        break;
      }
      if (
        candidate === 'listparagraph' ||
        candidate === 'list paragraph' ||
        candidate.includes('list bullet')
      ) {
        role = 'bullet-list';
        matched = true;
        break;
      }
    }
    if (matched) break;
  }

  if (role === 'paragraph' && outlineLvl !== undefined && outlineLvl >= 0 && outlineLvl <= 5) {
    role = `heading${outlineLvl + 1}` as BlockType;
  }

  return {
    role,
    align,
    numId,
    ilvl,
    pHighlightColor,
    hasBottomBorder,
    hasLeftBorder,
    paraRunDefaults,
  };
}

function detectImageTypeFromBytes(
  bytes: Uint8Array,
  targetPath: string
): { mimeType: string; ext: string } | null {
  if (bytes.length >= 12) {
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return { mimeType: 'image/webp', ext: 'webp' };
    }
  }
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { mimeType: 'image/png', ext: 'png' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return { mimeType: 'image/gif', ext: 'gif' };
  }

  const ext = targetPath.split('.').pop()?.toLowerCase() || '';
  if (ext === 'svg') {
    const snippet = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 512));
    if (/<svg[\s>]/i.test(snippet)) {
      return { mimeType: 'image/svg+xml', ext: 'svg' };
    }
  }
  if (SUPPORTED_IMAGE_MIME_BY_EXT[ext]) {
    // Only trust extension fallback for raster types if not EMF/WMF/TIFF magic bytes
    if (
      !(bytes.length >= 4 && bytes[0] === 0x01 && bytes[1] === 0x00 && bytes[2] === 0x00 && bytes[3] === 0x00) &&
      !(bytes.length >= 4 && bytes[0] === 0xd7 && bytes[1] === 0xcd && bytes[2] === 0xc6 && bytes[3] === 0x9a)
    ) {
      return { mimeType: SUPPORTED_IMAGE_MIME_BY_EXT[ext], ext };
    }
  }
  return null;
}

async function computeBytesSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback hash when Web Crypto is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193);
    h2 = Math.imul(h2 ^ (bytes[i] + (i & 255)), 0x85ebca6b);
  }
  return `${bytes.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

function parseFieldHyperlinkTarget(instr: string): string | null {
  const trimmed = instr.trim();
  if (!/^HYPERLINK\b/i.test(trimmed)) return null;
  const quoted = /HYPERLINK\s+(?:\\[lmno]\s+)?["']([^"']+)["']/i.exec(trimmed);
  if (quoted?.[1]) return quoted[1];
  const bare = /HYPERLINK\s+(?:\\[lmno]\s+)?([^\s"']+)/i.exec(trimmed);
  if (bare?.[1]) return bare[1];
  return null;
}

function extractDrawingImage(drawingEl: Element): PendingBodyImage | null {
  const containers = [
    ...directChildrenByLocalName(drawingEl, 'inline'),
    ...directChildrenByLocalName(drawingEl, 'anchor'),
  ];
  const searchRoots = containers.length > 0 ? containers : [drawingEl];

  for (const root of searchRoots) {
    const docPr = firstChildByLocalName(root, 'docPr');
    const rawCaption =
      getAttr(docPr, 'descr') || getAttr(docPr, 'title') || getAttr(docPr, 'name') || '';
    const blips = Array.from(root.getElementsByTagName('*')).filter(
      (el) => getLocalName(el) === 'blip'
    );
    for (const blip of blips) {
      const relId = getAttr(blip, 'embed') || getAttr(blip, 'link');
      if (relId) {
        const cleanCaption = rawCaption.trim();
        return {
          relId,
          caption:
            cleanCaption && !/^Picture\s+\d+$/i.test(cleanCaption) ? cleanCaption : undefined,
        };
      }
    }
  }
  return null;
}

function extractAlternateContentSegments(
  acEl: Element,
  entries: Record<string, Uint8Array>,
  relsMap: Map<string, RelationshipEntry>,
  stylesCatalog: StylesCatalog,
  paraRunDefaults: ResolvedRunStyle,
  state: { fieldHref: string | null }
): InlineSegment[] {
  const choiceEl = firstChildByLocalName(acEl, 'Choice');
  const fallbackEl = firstChildByLocalName(acEl, 'Fallback');

  const tryBranch = (branch: Element | null): InlineSegment[] | null => {
    if (!branch) return null;
    const segs = collectInlineSegments(
      branch,
      entries,
      relsMap,
      stylesCatalog,
      paraRunDefaults,
      state
    );
    // Validate any image candidate so unsupported Choice images cleanly fall back to Fallback
    const hasImage = segs.some((s) => s.kind === 'image');
    if (hasImage) {
      const decodable = segs.some((s) => {
        if (s.kind !== 'image') return false;
        const rel = relsMap.get(s.relId);
        if (!rel || rel.isExternal) return false;
        const bytes = getZipEntryBytes(entries, rel.target);
        return Boolean(bytes && detectImageTypeFromBytes(bytes, rel.target));
      });
      if (decodable) return segs;
      return null;
    }
    return segs.length > 0 ? segs : null;
  };

  return tryBranch(choiceEl) ?? tryBranch(fallbackEl) ?? [];
}

function extractPictImage(pictEl: Element): PendingBodyImage | null {
  const imageDataNodes = Array.from(pictEl.getElementsByTagName('*')).filter(
    (el) => getLocalName(el) === 'imagedata'
  );
  for (const imgEl of imageDataNodes) {
    const relId = getAttr(imgEl, 'id') || getAttr(imgEl, 'relid');
    if (relId) {
      const title = (getAttr(imgEl, 'title') || '').trim();
      return { relId, caption: title || undefined };
    }
  }
  return null;
}

function wrapHtmlWithRunStyle(html: string, style: ResolvedRunStyle): string {
  if (!html) return '';
  if (style.code) {
    return `<code>${html}</code>`;
  }
  let out = html;
  if (style.bold) out = `<b>${out}</b>`;
  if (style.italic) out = `<i>${out}</i>`;
  if (style.underline) out = `<u>${out}</u>`;
  if (style.strike) out = `<s>${out}</s>`;
  if (style.color) {
    out = `<span style="color:${style.color}">${out}</span>`;
  }
  if (style.highlight) {
    out = `<mark style="background-color:${style.highlight}">${out}</mark>`;
  }
  return out;
}

function runElementToSegments(
  runEl: Element,
  entries: Record<string, Uint8Array>,
  relsMap: Map<string, RelationshipEntry>,
  stylesCatalog: StylesCatalog,
  paraRunDefaults: ResolvedRunStyle
): InlineSegment[] {
  const rPr = firstChildByLocalName(runEl, 'rPr');
  const rStyleId = getAttr(firstChildByLocalName(rPr, 'rStyle'), 'val');
  const charChain = resolveStyleChain(rStyleId, stylesCatalog);
  const charStyle = mergeRunStyles(...charChain.map((s) => s.runStyle));
  const effectiveStyle = mergeRunStyles(paraRunDefaults, charStyle, extractRunStyle(rPr));

  const segments: InlineSegment[] = [];
  let textBuf = '';

  const flushText = () => {
    if (!textBuf) return;
    segments.push({ kind: 'html', html: wrapHtmlWithRunStyle(textBuf, effectiveStyle) });
    textBuf = '';
  };

  for (const child of Array.from(runEl.children)) {
    const tag = getLocalName(child);
    if (tag === 't' || tag === 'deltext') {
      textBuf += escapeHtml(child.textContent || '');
    } else if (tag === 'br' || tag === 'cr') {
      textBuf += '<br>';
    } else if (tag === 'tab') {
      textBuf += '\u00A0\u00A0\u00A0\u00A0';
    } else if (tag === 'nobreakhyphen') {
      textBuf += '-';
    } else if (tag === 'sym') {
      const charHex = getAttr(child, 'char');
      const codePoint = charHex ? Number.parseInt(charHex, 16) : NaN;
      if (Number.isFinite(codePoint) && codePoint > 0) {
        try {
          textBuf += escapeHtml(String.fromCodePoint(codePoint));
        } catch {
          // Ignore malformed symbol codepoint
        }
      }
    } else if (tag === 'drawing') {
      const img = extractDrawingImage(child);
      if (img) {
        flushText();
        segments.push({ kind: 'image', relId: img.relId, caption: img.caption });
      }
    } else if (tag === 'pict') {
      const img = extractPictImage(child);
      if (img) {
        flushText();
        segments.push({ kind: 'image', relId: img.relId, caption: img.caption });
      }
    } else if (tag === 'alternatecontent') {
      flushText();
      const acSegs = extractAlternateContentSegments(
        child,
        entries,
        relsMap,
        stylesCatalog,
        effectiveStyle,
        { fieldHref: null }
      );
      segments.push(...acSegs);
    }
  }

  flushText();
  return segments;
}

function collectInlineSegments(
  parentEl: Element,
  entries: Record<string, Uint8Array>,
  relsMap: Map<string, RelationshipEntry>,
  stylesCatalog: StylesCatalog,
  paraRunDefaults: ResolvedRunStyle,
  fieldState?: {
    inFieldInstr?: boolean;
    instrBuf?: string;
    fieldDepth?: number;
    fieldHref: string | null;
  }
): InlineSegment[] {
  const state = fieldState || {
    inFieldInstr: false,
    instrBuf: '',
    fieldDepth: 0,
    fieldHref: null,
  };
  const segments: InlineSegment[] = [];

  const pushWrappedHtml = (seg: InlineSegment) => {
    if (seg.kind === 'html' && state.fieldHref) {
      const safe = isSafeUrl(state.fieldHref);
      if (safe) {
        segments.push({
          kind: 'html',
          html: `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${seg.html}</a>`,
        });
        return;
      }
    }
    segments.push(seg);
  };

  for (const child of Array.from(parentEl.children)) {
    const tag = getLocalName(child);
    if (
      tag === 'ppr' ||
      tag === 'rpr' ||
      tag === 'bookmarkstart' ||
      tag === 'bookmarkend' ||
      tag === 'del' ||
      tag === 'proofErr'.toLowerCase()
    ) {
      continue;
    }

    if (tag === 'r') {
      const fldCharEl = firstChildByLocalName(child, 'fldChar');
      if (fldCharEl) {
        const fldType = (getAttr(fldCharEl, 'fldCharType') || '').toLowerCase();
        if (fldType === 'begin') {
          state.fieldDepth = (state.fieldDepth || 0) + 1;
          state.inFieldInstr = true;
          state.instrBuf = '';
        } else if (fldType === 'separate') {
          state.inFieldInstr = false;
          const target = parseFieldHyperlinkTarget(state.instrBuf || '');
          if (target) state.fieldHref = target;
        } else if (fldType === 'end') {
          state.inFieldInstr = false;
          state.instrBuf = '';
          state.fieldHref = null;
          state.fieldDepth = Math.max(0, (state.fieldDepth || 1) - 1);
        }
        continue;
      }

      if (state.inFieldInstr) {
        const instrEls = directChildrenByLocalName(child, 'instrText');
        for (const el of instrEls) {
          state.instrBuf = (state.instrBuf || '') + (el.textContent || '');
        }
        continue;
      }

      const runSegs = runElementToSegments(
        child,
        entries,
        relsMap,
        stylesCatalog,
        paraRunDefaults
      );
      for (const s of runSegs) pushWrappedHtml(s);
    } else if (tag === 'hyperlink') {
      const rId = getAttr(child, 'id');
      const anchor = getAttr(child, 'anchor');
      const rel = rId ? relsMap.get(rId) : undefined;
      const rawTarget = rel?.target || (anchor ? `#${anchor}` : null);
      const safeHref = isSafeUrl(rawTarget);
      const innerSegs = collectInlineSegments(
        child,
        entries,
        relsMap,
        stylesCatalog,
        paraRunDefaults,
        { fieldHref: null }
      );
      for (const seg of innerSegs) {
        if (seg.kind === 'html' && safeHref) {
          segments.push({
            kind: 'html',
            html: `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${seg.html}</a>`,
          });
        } else {
          segments.push(seg);
        }
      }
    } else if (tag === 'fldsimple') {
      const instr = getAttr(child, 'instr') || '';
      const target = parseFieldHyperlinkTarget(instr);
      const innerSegs = collectInlineSegments(
        child,
        entries,
        relsMap,
        stylesCatalog,
        paraRunDefaults,
        { fieldHref: target }
      );
      for (const s of innerSegs) segments.push(s);
    } else if (tag === 'alternatecontent') {
      const acSegs = extractAlternateContentSegments(
        child,
        entries,
        relsMap,
        stylesCatalog,
        paraRunDefaults,
        state
      );
      for (const s of acSegs) pushWrappedHtml(s);
    } else if (tag === 'drawing') {
      const img = extractDrawingImage(child);
      if (img) segments.push({ kind: 'image', relId: img.relId, caption: img.caption });
    } else if (tag === 'pict') {
      const img = extractPictImage(child);
      if (img) segments.push({ kind: 'image', relId: img.relId, caption: img.caption });
    } else if (tag === 'omathpara' || tag === 'omath') {
      const mathText = (child.textContent || '').trim();
      if (mathText) {
        pushWrappedHtml({ kind: 'html', html: `<code>${escapeHtml(mathText)}</code>` });
      }
    } else if (
      tag === 'ins' ||
      tag === 'moveto' ||
      tag === 'smarttag' ||
      tag === 'sdt' ||
      tag === 'sdtcontent' ||
      tag === 'ruby' ||
      tag === 'bdo' ||
      tag === 'dir'
    ) {
      const innerSegs = collectInlineSegments(
        child,
        entries,
        relsMap,
        stylesCatalog,
        paraRunDefaults,
        state
      );
      for (const s of innerSegs) pushWrappedHtml(s);
    }
  }

  return segments;
}

function mergeAdjacentHtmlSegments(segments: InlineSegment[]): InlineSegment[] {
  const merged: InlineSegment[] = [];
  for (const seg of segments) {
    const prev = merged[merged.length - 1];
    if (seg.kind === 'html' && prev?.kind === 'html') {
      prev.html += seg.html;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

async function resolveAndPersistImageBlock(
  img: PendingBodyImage,
  entries: Record<string, Uint8Array>,
  relsMap: Map<string, RelationshipEntry>,
  counters: MutableImportCounters,
  persistMedia?: DocxImportOptions['persistMedia']
): Promise<ScriptBlock | null> {
  if (!persistMedia) return null;
  const rel = relsMap.get(img.relId);
  if (!rel) return null;

  if (rel.isExternal) {
    if (!counters.seenUnsupportedRels.has(`ext:${rel.target}`)) {
      counters.seenUnsupportedRels.add(`ext:${rel.target}`);
      counters.externalImagesSkipped += 1;
    }
    return null;
  }

  const bytes = getZipEntryBytes(entries, rel.target);
  if (!bytes || bytes.length === 0) return null;

  const detected = detectImageTypeFromBytes(bytes, rel.target);
  if (!detected) {
    if (!counters.seenUnsupportedRels.has(`unsup:${rel.target}`)) {
      counters.seenUnsupportedRels.add(`unsup:${rel.target}`);
      counters.unsupportedImagesSkipped += 1;
    }
    return null;
  }

  const sha = await computeBytesSha256Hex(bytes);
  let mediaId = counters.hashToMediaId.get(sha);
  if (mediaId) {
    counters.imagesDeduplicated += 1;
  } else {
    const fileName = rel.target.split('/').pop() || `image.${detected.ext}`;
    mediaId = await persistMedia(bytes, detected.mimeType, detected.ext, fileName);
    counters.hashToMediaId.set(sha, mediaId);
    counters.imagesImported += 1;
  }

  return {
    id: createId('blk'),
    type: 'image',
    content: '',
    imageId: mediaId,
    imageCaption: img.caption || undefined,
  };
}

async function parseParagraphBlocks(
  pEl: Element,
  entries: Record<string, Uint8Array>,
  relsMap: Map<string, RelationshipEntry>,
  stylesCatalog: StylesCatalog,
  numberingMap: NumberingMap,
  counters: MutableImportCounters,
  persistMedia?: DocxImportOptions['persistMedia'],
  opts?: { allowTitleExtraction?: boolean; hasDocTitleAlready?: boolean }
): Promise<{ extractedTitle?: string; blocks: ScriptBlock[] }> {
  const pPr = firstChildByLocalName(pEl, 'pPr');
  const styleId = getAttr(firstChildByLocalName(pPr, 'pStyle'), 'val');
  const inlineJc = mapDocxAlignment(getAttr(firstChildByLocalName(pPr, 'jc'), 'val'));
  const inlineOutlineRaw = getAttr(firstChildByLocalName(pPr, 'outlineLvl'), 'val');
  const inlineOutlineParsed =
    inlineOutlineRaw !== null ? Number.parseInt(inlineOutlineRaw, 10) : NaN;
  const inlineOutlineLvl = Number.isFinite(inlineOutlineParsed) ? inlineOutlineParsed : undefined;

  const resolvedStyle = resolveParagraphStyleMeta(styleId, inlineOutlineLvl, stylesCatalog);
  const textAlign = inlineJc ?? resolvedStyle.align;

  const numPr = firstChildByLocalName(pPr, 'numPr');
  const inlineNumId = getAttr(firstChildByLocalName(numPr, 'numId'), 'val') || undefined;
  const inlineIlvlRaw = getAttr(firstChildByLocalName(numPr, 'ilvl'), 'val');
  const inlineIlvlParsed = inlineIlvlRaw !== null ? Number.parseInt(inlineIlvlRaw, 10) : NaN;
  const effectiveNumId = inlineNumId ?? resolvedStyle.numId;
  const effectiveIlvl = Number.isFinite(inlineIlvlParsed)
    ? inlineIlvlParsed
    : (resolvedStyle.ilvl ?? 0);

  const pBdr = firstChildByLocalName(pPr, 'pBdr');
  const hasBottomBorder = Boolean(firstChildByLocalName(pBdr, 'bottom')) || resolvedStyle.hasBottomBorder;
  const hasLeftBorder = Boolean(firstChildByLocalName(pBdr, 'left')) || resolvedStyle.hasLeftBorder;

  const pShdFill = getAttr(firstChildByLocalName(pPr, 'shd'), 'fill');
  const pHighlightColor =
    (pShdFill && !['auto', 'ffffff', 'f2f2f7'].includes(pShdFill.trim().toLowerCase())
      ? normalizeHex6(pShdFill) || undefined
      : undefined) ?? resolvedStyle.pHighlightColor;

  const rawSegments = collectInlineSegments(
    pEl,
    entries,
    relsMap,
    stylesCatalog,
    resolvedStyle.paraRunDefaults
  );
  const segments = mergeAdjacentHtmlSegments(rawSegments);

  // Extract standalone horizontal rule paragraphs
  const hasAnyImage = segments.some((s) => s.kind === 'image');
  const allHtmlPlain = htmlToPlainText(
    sanitizeInlineHtml(
      segments
        .filter((s): s is { kind: 'html'; html: string } => s.kind === 'html')
        .map((s) => s.html)
        .join('')
    )
  ).trim();

  if (!hasAnyImage && !allHtmlPlain && hasBottomBorder) {
    return { blocks: [{ id: createId('blk'), type: 'divider', content: '' }] };
  }

  // Handle Title style cleanly even when mixed with an image
  if (
    opts?.allowTitleExtraction &&
    !opts?.hasDocTitleAlready &&
    resolvedStyle.role === 'title' &&
    allHtmlPlain
  ) {
    const outBlocks: ScriptBlock[] = [];
    for (const seg of segments) {
      if (seg.kind === 'image') {
        const imgBlk = await resolveAndPersistImageBlock(
          seg,
          entries,
          relsMap,
          counters,
          persistMedia
        );
        if (imgBlk) outBlocks.push(imgBlk);
      }
    }
    return { extractedTitle: allHtmlPlain, blocks: outBlocks };
  }

  let blockType: BlockType = resolvedStyle.role === 'title' ? 'heading1' : resolvedStyle.role;
  const listType = resolveNumberingListType(numberingMap, effectiveNumId, effectiveIlvl);
  if (listType) {
    blockType = listType;
  } else if (blockType === 'paragraph' && hasLeftBorder && allHtmlPlain) {
    blockType = 'quote';
  }

  const outBlocks: ScriptBlock[] = [];
  for (const seg of segments) {
    if (seg.kind === 'image') {
      const imgBlock = await resolveAndPersistImageBlock(
        seg,
        entries,
        relsMap,
        counters,
        persistMedia
      );
      if (imgBlock) outBlocks.push(imgBlock);
      continue;
    }

    const cleanHtml = sanitizeInlineHtml(seg.html);
    const plainText = htmlToPlainText(cleanHtml);
    const hasFormattingTags = /<(b|i|u|s|mark|a|span|code|br)\b/i.test(cleanHtml);

    if (!plainText.trim() && (blockType === 'paragraph' || outBlocks.length > 0)) {
      continue;
    }
    if (!plainText.trim() && hasAnyImage) {
      continue;
    }

    outBlocks.push({
      id: createId('blk'),
      type: outBlocks.length === 0 ? blockType : 'paragraph',
      content: plainText,
      htmlContent: hasFormattingTags ? cleanHtml : undefined,
      textAlign,
      highlightColor: pHighlightColor,
    });
  }

  return { blocks: outBlocks };
}

function collectOrderedElementsInContainer(
  container: Element,
  allowedTags: Set<string>
): Element[] {
  const result: Element[] = [];
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const tag = getLocalName(child);
      if (allowedTags.has(tag)) {
        result.push(child);
      } else if (
        tag === 'sdt' ||
        tag === 'sdtcontent' ||
        tag === 'ins' ||
        tag === 'moveto' ||
        tag === 'smarttag' ||
        tag === 'customxml'
      ) {
        walk(child);
      }
    }
  };
  walk(container);
  return result;
}

async function parseTableBlocks(
  tblEl: Element,
  entries: Record<string, Uint8Array>,
  relsMap: Map<string, RelationshipEntry>,
  stylesCatalog: StylesCatalog,
  numberingMap: NumberingMap,
  counters: MutableImportCounters,
  persistMedia?: DocxImportOptions['persistMedia']
): Promise<ScriptBlock[]> {
  const rowEls = collectOrderedElementsInContainer(tblEl, new Set(['tr']));
  if (rowEls.length === 0) return [];

  const gridRows: string[][] = [];
  const occupied = new Map<number, Set<number>>();
  let maxCols = 0;
  const trailingExtractedBlocks: ScriptBlock[] = [];

  for (let rIdx = 0; rIdx < rowEls.length; rIdx += 1) {
    const rowEl = rowEls[rIdx];
    const cellEls = collectOrderedElementsInContainer(rowEl, new Set(['tc']));
    const rowArr: string[] = [];
    const rowOcc = occupied.get(rIdx) ?? new Set<number>();
    let colIdx = 0;

    const advanceToFreeCol = () => {
      while (rowOcc.has(colIdx)) {
        if (rowArr[colIdx] === undefined) rowArr[colIdx] = '';
        colIdx += 1;
      }
    };

    for (const cellEl of cellEls) {
      advanceToFreeCol();

      const tcPr = firstChildByLocalName(cellEl, 'tcPr');
      const gridSpanRaw = getAttr(firstChildByLocalName(tcPr, 'gridSpan'), 'val');
      const colSpan = Math.max(1, Number.parseInt(gridSpanRaw || '1', 10) || 1);

      const vMergeEl = firstChildByLocalName(tcPr, 'vMerge');
      const vMergeVal = vMergeEl ? (getAttr(vMergeEl, 'val') || '').toLowerCase() : null;
      const isVMergeContinue = vMergeEl !== null && vMergeVal !== 'restart';

      const cellParagraphLines: string[] = [];
      const cellChildren = collectOrderedElementsInContainer(cellEl, new Set(['p', 'tbl']));

      for (const node of cellChildren) {
        const nodeTag = getLocalName(node);
        if (nodeTag === 'p') {
          const { blocks } = await parseParagraphBlocks(
            node,
            entries,
            relsMap,
            stylesCatalog,
            numberingMap,
            counters,
            persistMedia
          );
          for (const blk of blocks) {
            if (blk.type === 'image') {
              trailingExtractedBlocks.push(blk);
            } else if (blk.content.trim()) {
              const prefix =
                blk.type === 'bullet-list'
                  ? '• '
                  : blk.type === 'numbered-list'
                    ? '- '
                    : '';
              cellParagraphLines.push(`${prefix}${blk.content.trim()}`);
            }
          }
        } else if (nodeTag === 'tbl') {
          const nestedBlocks = await parseTableBlocks(
            node,
            entries,
            relsMap,
            stylesCatalog,
            numberingMap,
            counters,
            persistMedia
          );
          if (nestedBlocks.length > 0) {
            counters.nestedTablesExtracted += 1;
            trailingExtractedBlocks.push(...nestedBlocks);
          }
        }
      }

      const cellText = isVMergeContinue ? '' : cellParagraphLines.join('\n').trim();
      rowArr[colIdx] = cellText;
      for (let spanOffset = 1; spanOffset < colSpan; spanOffset += 1) {
        rowArr[colIdx + spanOffset] = '';
      }

      // If this cell starts a vertical merge, note continuation in future rows only if XML uses vMerge;
      // XML already emits <w:tc><w:tcPr><w:vMerge/></w:tcPr></w:tc> on continuation rows, so gridSpan
      // occupancy handles column offsets accurately without eating following explicit cells.
      for (let spanOffset = 0; spanOffset < colSpan; spanOffset += 1) {
        rowOcc.add(colIdx + spanOffset);
      }
      colIdx += colSpan;
    }

    if (rowArr.length > maxCols) maxCols = rowArr.length;
    gridRows.push(rowArr);
  }

  if (maxCols === 0 || gridRows.length === 0) {
    return trailingExtractedBlocks;
  }

  const normalizedRows = gridRows.map((row) => {
    const padded: string[] = [];
    for (let c = 0; c < maxCols; c += 1) {
      padded.push(row[c] ?? '');
    }
    return padded;
  });

  counters.tablesImported += 1;

  const parentTableBlock: ScriptBlock = {
    id: createId('blk'),
    type: 'table',
    content: '',
    tableData: normalizedRows,
  };

  return [parentTableBlock, ...trailingExtractedBlocks];
}

/**
 * Parses a Word (.docx) archive into a new ScriptDocument preserving body paragraphs,
 * headings, lists, quotes, inline formatting, links, body images (in exact reading order),
 * and tables (with gridSpan/vMerge, nested tables, and multi-line cells).
 */
export async function importDocxFileToScript(
  file: File,
  spaceId: string,
  options?: DocxImportOptions
): Promise<DocxImportResult> {
  let entries: Record<string, Uint8Array>;
  try {
    const buffer = await file.arrayBuffer();
    entries = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new Error('Could not read this .docx file. Make sure it is a valid Word (.docx) file.');
  }

  let docPath = 'word/document.xml';
  let documentXmlText = getZipEntryText(entries, docPath);
  if (!documentXmlText) {
    const rootRels = parseRelationships(getZipEntryText(entries, '_rels/.rels'), '');
    for (const rel of rootRels.values()) {
      if (rel.type.toLowerCase().includes('/officedocument') && !rel.isExternal) {
        const candidate = getZipEntryText(entries, rel.target);
        if (candidate) {
          docPath = rel.target;
          documentXmlText = candidate;
          break;
        }
      }
    }
  }
  if (!documentXmlText) {
    throw new Error('Invalid .docx archive: missing word/document.xml.');
  }

  const docXml = new DOMParser().parseFromString(documentXmlText, 'application/xml');
  const parserError = docXml.querySelector('parsererror');
  if (parserError) {
    throw new Error('Could not parse the Word document XML content.');
  }

  const lastSlash = docPath.lastIndexOf('/');
  const docDir = lastSlash >= 0 ? docPath.slice(0, lastSlash) : '';
  const docFileName = lastSlash >= 0 ? docPath.slice(lastSlash + 1) : docPath;
  const relsPath = docDir ? `${docDir}/_rels/${docFileName}.rels` : `_rels/${docFileName}.rels`;
  const relsMap = parseRelationships(getZipEntryText(entries, relsPath), docDir);
  const stylesCatalog = parseStyles(getZipEntryText(entries, 'word/styles.xml'));
  const numberingMap = parseNumbering(getZipEntryText(entries, 'word/numbering.xml'));

  const bodyEl = Array.from(docXml.getElementsByTagName('*')).find(
    (el) => getLocalName(el) === 'body'
  );
  if (!bodyEl) {
    throw new Error('Word document contains no body section.');
  }

  const counters: MutableImportCounters = {
    imagesImported: 0,
    imagesDeduplicated: 0,
    tablesImported: 0,
    unsupportedImagesSkipped: 0,
    externalImagesSkipped: 0,
    nestedTablesExtracted: 0,
    hashToMediaId: new Map(),
    seenUnsupportedRels: new Set(),
  };

  let docTitle = '';
  const blocks: ScriptBlock[] = [];
  const bodyElements = collectOrderedElementsInContainer(bodyEl, new Set(['p', 'tbl']));

  for (const el of bodyElements) {
    const tag = getLocalName(el);
    if (tag === 'p') {
      const { extractedTitle, blocks: parsedBlocks } = await parseParagraphBlocks(
        el,
        entries,
        relsMap,
        stylesCatalog,
        numberingMap,
        counters,
        options?.persistMedia,
        { allowTitleExtraction: true, hasDocTitleAlready: Boolean(docTitle) }
      );
      if (extractedTitle && !docTitle) {
        docTitle = extractedTitle;
      }
      if (parsedBlocks.length > 0) {
        blocks.push(...parsedBlocks);
      }
    } else if (tag === 'tbl') {
      const tblBlocks = await parseTableBlocks(
        el,
        entries,
        relsMap,
        stylesCatalog,
        numberingMap,
        counters,
        options?.persistMedia
      );
      if (tblBlocks.length > 0) {
        blocks.push(...tblBlocks);
      }
    }
  }

  const fallbackTitle = file.name.replace(/\.docx$/i, '').trim() || 'Imported Script';
  const finalTitle = docTitle || fallbackTitle;
  const normalizedBlocks = ensureTrailingParagraph(
    blocks.length > 0 ? blocks : [{ id: createId('blk'), type: 'paragraph', content: '' }]
  );
  const metrics = computeScriptMetrics(normalizedBlocks);
  const firstInlineImageId = extractFirstInlineImageId(normalizedBlocks);
  const nowIso = new Date().toISOString();

  const document: ScriptDocument = {
    metadata: {
      id: createId('scr'),
      spaceId,
      title: finalTitle,
      date: nowIso.slice(0, 10),
      ...(firstInlineImageId ? { firstInlineImageId } : {}),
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

  return {
    document,
    report: {
      imagesImported: counters.imagesImported,
      imagesDeduplicated: counters.imagesDeduplicated,
      tablesImported: counters.tablesImported,
      unsupportedImagesSkipped: counters.unsupportedImagesSkipped,
      externalImagesSkipped: counters.externalImagesSkipped,
      nestedTablesExtracted: counters.nestedTablesExtracted,
    },
  };
}

/** Backwards-compatible wrapper returning only the parsed ScriptDocument. */
export async function parseDocxFileToScript(
  file: File,
  spaceId: string,
  options?: DocxImportOptions
): Promise<ScriptDocument> {
  const { document } = await importDocxFileToScript(file, spaceId, options);
  return document;
}
