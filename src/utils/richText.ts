export interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  color?: string;
  highlight?: string;
  href?: string;
  newLine?: boolean;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isSafeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (
    /^https?:\/\//i.test(trimmed) ||
    /^mailto:/i.test(trimmed) ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return null;
}

export function plainTextToHtml(text: string): string {
  if (!text) return '';
  return escapeHtml(text).replace(/\r?\n/g, '<br>');
}

export function htmlToPlainText(
  html: string,
  options?: { includeBadges?: boolean }
): string {
  const includeBadges = Boolean(options?.includeBadges);
  if (!html) return '';
  if (typeof document === 'undefined') {
    const badgePass = includeBadges
      ? html.replace(
          /<span[^>]*data-scripty-badge="[^"]*"[^>]*data-badge-label="([^"]*)"[^>]*>[\s\S]*?<\/span>/gi,
          '[$1]'
        )
      : html.replace(/<span[^>]*data-scripty-badge="[^"]*"[^>]*>[\s\S]*?<\/span>/gi, ' ');
    return badgePass
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"');
  }
  const el = document.createElement('div');
  el.innerHTML = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li)>/gi, '\n');

  const badgeSpans = Array.from(el.querySelectorAll<HTMLElement>('[data-scripty-badge]'));
  for (const span of badgeSpans) {
    if (includeBadges) {
      const label = (span.getAttribute('data-badge-label') || span.textContent || '').trim();
      span.replaceWith(document.createTextNode(label ? `[${label}]` : ''));
    } else {
      // Leave a single separator space so flanking words never merge when pills sit mid-sentence
      span.replaceWith(document.createTextNode(' '));
    }
  }

  return (el.textContent || '')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^ +| +$/gm, '')
    .replace(/\n+$/g, '');
}

export function htmlToMarkdownText(html: string): string {
  if (!html) return '';
  if (typeof document === 'undefined') {
    return htmlToPlainText(html, { includeBadges: true });
  }
  const root = document.createElement('div');
  root.innerHTML = sanitizeInlineHtml(html);

  const serialize = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent || '').replace(/\u00A0/g, ' ');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') return '\n';
    if (el.hasAttribute('data-scripty-badge')) {
      const label = (el.getAttribute('data-badge-label') || el.textContent || '').trim();
      return label ? `[${label}]` : '';
    }
    const inner = Array.from(el.childNodes).map(serialize).join('');
    if (!inner) return '';
    if (tag === 'B' || tag === 'STRONG') return `**${inner}**`;
    if (tag === 'I' || tag === 'EM') return `*${inner}*`;
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') return `~~${inner}~~`;
    if (tag === 'CODE') return `\`${inner}\``;
    if (tag === 'A') {
      const href = el.getAttribute('href');
      return href ? `[${inner}](${href})` : inner;
    }
    return inner;
  };

  return Array.from(root.childNodes)
    .map(serialize)
    .join('')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n+$/g, '');
}

const ALLOWED_INLINE_TAGS = new Set([
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'S',
  'STRIKE',
  'DEL',
  'CODE',
  'A',
  'SPAN',
  'MARK',
  'BR',
]);

function sanitizeStyleColor(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const val = raw.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(val)) {
    return val;
  }
  const rgbaMatch =
    /^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(val);
  if (rgbaMatch) {
    if (rgbaMatch[1] !== undefined && Number.parseFloat(rgbaMatch[1]) <= 0.001) {
      return undefined;
    }
    return val;
  }
  return undefined;
}

function sanitizeNode(node: Node, outDoc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return outDoc.createTextNode(node.textContent || '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const src = node as HTMLElement;
  const tag = src.tagName.toUpperCase();

  if (tag === 'BR') {
    if (src.hasAttribute('data-caret-sentinel')) {
      return null;
    }
    return outDoc.createElement('br');
  }

  if (tag === 'FONT') {
    const span = outDoc.createElement('span');
    const color = sanitizeStyleColor(src.getAttribute('color') || src.style.color);
    if (color) span.style.color = color;
    const bg = sanitizeStyleColor(src.style.backgroundColor);
    if (bg) span.style.backgroundColor = bg;
    for (const child of Array.from(src.childNodes)) {
      const cleanChild = sanitizeNode(child, outDoc);
      if (cleanChild) span.appendChild(cleanChild);
    }
    return span;
  }

  if (!ALLOWED_INLINE_TAGS.has(tag)) {
    const frag = outDoc.createDocumentFragment();
    for (const child of Array.from(src.childNodes)) {
      const cleanChild = sanitizeNode(child, outDoc);
      if (cleanChild) frag.appendChild(cleanChild);
    }
    if ((tag === 'DIV' || tag === 'P') && frag.childNodes.length > 0 && src.nextSibling) {
      frag.appendChild(outDoc.createElement('br'));
    }
    return frag;
  }

  let normalizedTag = tag.toLowerCase();
  if (normalizedTag === 'strong') normalizedTag = 'b';
  if (normalizedTag === 'em') normalizedTag = 'i';
  if (normalizedTag === 'strike' || normalizedTag === 'del') normalizedTag = 's';

  // Preserve atomic inline cue badge pills without inline theme colors baked in
  if (normalizedTag === 'span' && src.hasAttribute('data-scripty-badge')) {
    const badgeId = (src.getAttribute('data-scripty-badge') || '').trim();
    const badgeLabel = (src.getAttribute('data-badge-label') || src.textContent || '').trim();
    if (!badgeId || !badgeLabel) return null;
    const badgeEl = outDoc.createElement('span');
    badgeEl.setAttribute('data-scripty-badge', badgeId);
    badgeEl.setAttribute('data-badge-label', badgeLabel);
    badgeEl.setAttribute('contenteditable', 'false');
    badgeEl.textContent = badgeLabel;
    return badgeEl;
  }

  const el = outDoc.createElement(normalizedTag);

  if (normalizedTag === 'a') {
    const safe = isSafeUrl(src.getAttribute('href'));
    if (safe) {
      el.setAttribute('href', safe);
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  }

  const color = sanitizeStyleColor(src.style.color);
  const bg = sanitizeStyleColor(src.style.backgroundColor);
  if (color) el.style.color = color;
  if (bg) el.style.backgroundColor = bg;

  if (normalizedTag === 'span') {
    const dec = src.style.textDecorationLine || src.style.textDecoration;
    if (dec.includes('underline')) el.style.textDecorationLine = 'underline';
    if (dec.includes('line-through')) {
      el.style.textDecorationLine = el.style.textDecorationLine
        ? `${el.style.textDecorationLine} line-through`
        : 'line-through';
    }
  }

  for (const child of Array.from(src.childNodes)) {
    const cleanChild = sanitizeNode(child, outDoc);
    if (cleanChild) el.appendChild(cleanChild);
  }
  return el;
}

export function sanitizeInlineHtml(html: string): string {
  if (!html) return '';
  if (typeof document === 'undefined') return html;

  const wrapper = document.createElement('div');
  wrapper.innerHTML = html;

  const out = document.createElement('div');
  for (const child of Array.from(wrapper.childNodes)) {
    const clean = sanitizeNode(child, document);
    if (clean) out.appendChild(clean);
  }

  // Strip a bare trailing phantom <br> ONLY when the entire block has no text/content (empty block)
  if (
    out.childNodes.length === 1 &&
    out.firstChild?.nodeType === Node.ELEMENT_NODE &&
    (out.firstChild as HTMLElement).tagName === 'BR'
  ) {
    out.removeChild(out.firstChild);
  }

  return out.innerHTML;
}

export function extractTextAlignFromHtml(
  html: string
): 'left' | 'center' | 'right' | 'justify' | undefined {
  if (!html || typeof document === 'undefined') return undefined;
  const wrapper = document.createElement('div');
  wrapper.innerHTML = html;
  const valid = new Set(['left', 'center', 'right', 'justify']);

  const explicit = wrapper.querySelector<HTMLElement>('[data-scripty-align]');
  const explicitVal = explicit?.getAttribute('data-scripty-align')?.toLowerCase();
  if (explicitVal && valid.has(explicitVal)) {
    return explicitVal as 'left' | 'center' | 'right' | 'justify';
  }

  const styled = wrapper.querySelector<HTMLElement>('[style*="text-align"], [align]');
  if (styled) {
    const styleVal = (styled.style.textAlign || styled.getAttribute('align') || '').toLowerCase();
    if (valid.has(styleVal)) {
      return styleVal as 'left' | 'center' | 'right' | 'justify';
    }
  }
  return undefined;
}

export function getBlockHtml(content: string, htmlContent?: string): string {
  if (htmlContent !== undefined) return sanitizeInlineHtml(htmlContent);
  return plainTextToHtml(content);
}

/**
 * Converts a color string (hex or rgb(...)) into an uppercase 6-char hex string for DOCX.
 */
export function cssColorToHex6(color?: string): string | undefined {
  if (!color) return undefined;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.slice(1).toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const rgbMatch = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    const toHex = (n: string) =>
      Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
    return `${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`.toUpperCase();
  }
  return undefined;
}

function walkInlineRuns(
  node: Node,
  inherited: Omit<InlineRun, 'text'>,
  runs: InlineRun[]
): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent || '').replace(/\u00A0/g, ' ');
    if (text.length > 0) {
      runs.push({ ...inherited, text });
    }
    return;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();

  if (tag === 'BR') {
    runs.push({ ...inherited, text: '', newLine: true });
    return;
  }

  if (el.hasAttribute('data-scripty-badge')) {
    const label = (el.getAttribute('data-badge-label') || el.textContent || '').trim();
    if (label) {
      runs.push({ ...inherited, bold: true, color: '#800020', text: `[${label}]` });
    }
    return;
  }

  const nextStyle: Omit<InlineRun, 'text'> = { ...inherited };
  if (tag === 'B' || tag === 'STRONG') nextStyle.bold = true;
  if (tag === 'I' || tag === 'EM') nextStyle.italic = true;
  if (tag === 'U') nextStyle.underline = true;
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') nextStyle.strike = true;
  if (tag === 'CODE') nextStyle.code = true;
  if (tag === 'MARK') {
    nextStyle.highlight = el.style.backgroundColor || '#F3E6D5';
  }
  if (tag === 'A') {
    const safe = isSafeUrl(el.getAttribute('href'));
    if (safe) {
      nextStyle.href = safe;
      nextStyle.underline = true;
      nextStyle.color = nextStyle.color || '#800020';
    }
  }
  if (el.style.color) {
    nextStyle.color = el.style.color;
  }
  if (el.style.backgroundColor) {
    nextStyle.highlight = el.style.backgroundColor;
  }
  const fw = el.style.fontWeight;
  if (fw === 'bold' || Number(fw) >= 600) nextStyle.bold = true;
  if (el.style.fontStyle === 'italic') nextStyle.italic = true;
  const dec = el.style.textDecorationLine || el.style.textDecoration;
  if (dec.includes('underline')) nextStyle.underline = true;
  if (dec.includes('line-through')) nextStyle.strike = true;

  for (const child of Array.from(el.childNodes)) {
    walkInlineRuns(child, nextStyle, runs);
  }
}

export function parseInlineRuns(content: string, htmlContent?: string): InlineRun[] {
  if (!htmlContent) {
    if (!content) return [];
    const lines = content.split(/\r?\n/);
    const out: InlineRun[] = [];
    lines.forEach((line, i) => {
      if (i > 0) out.push({ text: '', newLine: true });
      if (line.length > 0) out.push({ text: line });
    });
    return out;
  }

  if (typeof document === 'undefined') {
    return [{ text: content }];
  }

  const div = document.createElement('div');
  div.innerHTML = sanitizeInlineHtml(htmlContent);
  const runs: InlineRun[] = [];
  for (const child of Array.from(div.childNodes)) {
    walkInlineRuns(child, {}, runs);
  }
  return runs;
}

export function replaceAllInInlineHtml(
  content: string,
  htmlContent: string | undefined,
  find: string,
  replaceWith: string
): { content: string; htmlContent: string; count: number } {
  if (!find) {
    return { content, htmlContent: htmlContent ?? plainTextToHtml(content), count: 0 };
  }

  const regex = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');

  if (!htmlContent || typeof document === 'undefined') {
    let count = 0;
    const nextText = content.replace(regex, () => {
      count++;
      return replaceWith;
    });
    return { content: nextText, htmlContent: plainTextToHtml(nextText), count };
  }

  const root = document.createElement('div');
  root.innerHTML = sanitizeInlineHtml(htmlContent);
  let count = 0;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest('[data-scripty-badge]')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  const textNodes: Text[] = [];
  let n: Node | null;
  while ((n = walker.nextNode())) {
    textNodes.push(n as Text);
  }

  for (const tNode of textNodes) {
    const val = tNode.nodeValue || '';
    if (!regex.test(val)) continue;
    regex.lastIndex = 0;
    tNode.nodeValue = val.replace(regex, () => {
      count++;
      return replaceWith;
    });
  }

  const cleanedHtml = sanitizeInlineHtml(root.innerHTML);
  return {
    content: htmlToPlainText(cleanedHtml),
    htmlContent: cleanedHtml,
    count,
  };
}

export function stripTrailingTriggerFromBlock(
  content: string,
  htmlContent: string | undefined,
  prefixChar: '/' | '#'
): { content: string; htmlContent: string } {
  const idx = content.lastIndexOf(prefixChar);
  if (idx === -1) {
    return {
      content,
      htmlContent: htmlContent ?? plainTextToHtml(content),
    };
  }
  const nextPlain = content.slice(0, idx).trimEnd();
  if (!nextPlain) {
    return { content: '', htmlContent: '' };
  }
  if (!htmlContent || typeof document === 'undefined') {
    return { content: nextPlain, htmlContent: plainTextToHtml(nextPlain) };
  }

  const root = document.createElement('div');
  root.innerHTML = sanitizeInlineHtml(htmlContent);
  const fullText = htmlToPlainText(root.innerHTML);
  let toRemove = Math.max(0, fullText.length - nextPlain.length);

  if (toRemove > 0) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.parentElement?.closest('[data-scripty-badge]')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    });
    const textNodes: Text[] = [];
    let n: Node | null;
    while ((n = walker.nextNode())) textNodes.push(n as Text);

    for (let i = textNodes.length - 1; i >= 0 && toRemove > 0; i--) {
      const node = textNodes[i];
      const len = (node.nodeValue || '').length;
      if (len <= toRemove) {
        toRemove -= len;
        node.parentNode?.removeChild(node);
      } else {
        node.nodeValue = (node.nodeValue || '').slice(0, len - toRemove);
        toRemove = 0;
      }
    }
  }

  const cleanedHtml = sanitizeInlineHtml(root.innerHTML);
  return {
    content: htmlToPlainText(cleanedHtml),
    htmlContent: cleanedHtml,
  };
}

export function parseVideoEmbedUrl(
  rawUrl?: string
): { kind: 'youtube' | 'vimeo' | 'direct'; embedUrl: string } | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,15})/
  );
  if (ytMatch) {
    return {
      kind: 'youtube',
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytMatch[1]}`,
    };
  }

  const vimeoMatch = trimmed.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeoMatch) {
    return {
      kind: 'vimeo',
      embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}`,
    };
  }

  const safe = isSafeUrl(trimmed);
  if (safe) {
    return { kind: 'direct', embedUrl: safe };
  }
  return null;
}

export function findAncestorTag(
  node: Node | null,
  tagName: string,
  stopAt: HTMLElement
): HTMLElement | null {
  let cur: Node | null = node;
  const upper = tagName.toUpperCase();
  while (cur && cur !== stopAt) {
    if (
      cur.nodeType === Node.ELEMENT_NODE &&
      (cur as HTMLElement).tagName.toUpperCase() === upper
    ) {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

export function toggleTagAroundSelection(
  container: HTMLElement,
  tagName: 'CODE' | 'S' | 'U' | 'B' | 'I'
): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (range.collapsed || !container.contains(range.commonAncestorContainer)) return;

  const existing = findAncestorTag(range.commonAncestorContainer, tagName, container);
  if (existing) {
    const parent = existing.parentNode;
    if (parent) {
      const frag = document.createDocumentFragment();
      while (existing.firstChild) {
        frag.appendChild(existing.firstChild);
      }
      parent.replaceChild(frag, existing);
      parent.normalize();
    }
    return;
  }

  const wrapper = document.createElement(tagName.toLowerCase());
  try {
    const extracted = range.extractContents();
    wrapper.appendChild(extracted);
    range.insertNode(wrapper);
    const nextRange = document.createRange();
    nextRange.selectNodeContents(wrapper);
    sel.removeAllRanges();
    sel.addRange(nextRange);
  } catch {
    const text = range.toString();
    if (!text) return;
    wrapper.textContent = text;
    range.deleteContents();
    range.insertNode(wrapper);
  }
}
