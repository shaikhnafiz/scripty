import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import type {
  CardDisplayMode,
  InfoCellValue,
  InfoColumnDef,
  ScriptDocument,
} from '../../types/scripty';
import { formatPropertyValueText } from '../../utils/metrics';
import { getBlockListItems, resolveCalloutExportPrefix } from '../../utils/listBlocks';
import { resolveOptionColor } from '../../utils/optionColors';
import { getBlockHtml } from '../../utils/richText';
import { storageService } from '../storage/StorageService';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPdfInfoCell(col: InfoColumnDef, val: InfoCellValue | undefined): string {
  if (typeof val === 'boolean') {
    return val
      ? `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#dcfce7;color:#1f7a34;font-weight:600;">✓ Yes</span>`
      : `<span style="color:#6e6e73;">No</span>`;
  }
  if (col.type === 'dropdown' && typeof val === 'string' && val) {
    const preset = resolveOptionColor(col.optionColors?.[val], 'blue');
    return `<span style="display:inline-block;padding:2px 8px;border-radius:6px;background:${preset.bg};color:${preset.text};font-weight:600;">${escapeHtml(
      val
    )}</span>`;
  }
  if (col.type === 'multi-select' && Array.isArray(val) && val.length > 0) {
    return val
      .map((item) => {
        const preset = resolveOptionColor(col.optionColors?.[item], 'indigo');
        return `<span style="display:inline-block;margin:1px 3px 1px 0;padding:2px 7px;border-radius:6px;background:${preset.bg};color:${preset.text};font-weight:600;">${escapeHtml(
          item
        )}</span>`;
      })
      .join('');
  }
  if (Array.isArray(val)) return escapeHtml(val.join(', ')) || '—';
  const text = formatPropertyValueText(val, col);
  return escapeHtml(text || '—');
}

async function waitForImages(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          img.onload = () => resolve();
          img.onerror = () => resolve();
        })
    )
  );
}

function insertSpacerBefore(target: HTMLElement, heightPx: number): void {
  if (heightPx <= 0 || !target.parentElement) return;
  const spacer = document.createElement('div');
  spacer.setAttribute('data-pdf-spacer', 'true');
  spacer.style.height = `${Math.ceil(heightPx)}px`;
  spacer.style.width = '100%';
  target.parentElement.insertBefore(spacer, target);
}

/**
 * Inserts explicit page-break spacers and splits multi-page tables at <tr> boundaries
 * (cloning <thead> headers) so neither tables, rows, headings, nor compact cards get sliced.
 */
function paginateFlowElements(flowRoot: HTMLElement, usablePageHeightCss: number): void {
  let pageStart = 0;

  let i = 0;
  while (i < flowRoot.children.length) {
    const el = flowRoot.children[i] as HTMLElement;
    if (el.tagName === 'STYLE' || el.hasAttribute('data-pdf-spacer')) {
      i++;
      continue;
    }

    const flowTop = flowRoot.getBoundingClientRect().top;
    const rect = el.getBoundingClientRect();
    const top = rect.top - flowTop;
    const height = rect.height;
    const bottom = top + height;

    while (pageStart + usablePageHeightCss <= top + 0.5) {
      pageStart += usablePageHeightCss;
    }
    const limit = pageStart + usablePageHeightCss;

    if (el.tagName === 'TABLE') {
      if (height <= usablePageHeightCss) {
        if (bottom > limit) {
          insertSpacerBefore(el, limit - top);
          pageStart = limit;
          continue;
        }
        i++;
        continue;
      }

      // Tall multi-page table: split cleanly at <tr> boundaries and repeat <thead>
      const tbody = el.querySelector('tbody');
      const rows = tbody ? Array.from(tbody.querySelectorAll('tr')) : [];
      let splitAtIdx = -1;

      for (let r = 0; r < rows.length; r++) {
        const rRect = rows[r].getBoundingClientRect();
        const rTop = rRect.top - flowTop;
        const rBottom = rTop + rRect.height;
        if (rTop >= limit || rBottom > limit) {
          if (r > 0) {
            splitAtIdx = r;
          }
          break;
        }
      }

      if (splitAtIdx > 0 && tbody) {
        const continuation = el.cloneNode(false) as HTMLTableElement;
        const thead = el.querySelector('thead');
        if (thead) {
          continuation.appendChild(thead.cloneNode(true));
        }
        const nextTbody = document.createElement('tbody');
        for (const movedRow of rows.slice(splitAtIdx)) {
          nextTbody.appendChild(movedRow);
        }
        continuation.appendChild(nextTbody);

        const firstMovedRowRect = rows[splitAtIdx - 1].getBoundingClientRect();
        const prevRowBottom = firstMovedRowRect.bottom - flowTop;
        const spacerHeight = Math.max(0, Math.ceil(limit - prevRowBottom));

        const spacer = document.createElement('div');
        spacer.setAttribute('data-pdf-spacer', 'true');
        spacer.style.height = `${spacerHeight}px`;
        spacer.style.width = '100%';

        el.parentElement?.insertBefore(continuation, el.nextSibling);
        el.parentElement?.insertBefore(spacer, continuation);

        pageStart = limit;
        i++;
        continue;
      }
    }

    // Prevent orphan headings at the bottom of a page
    if (el.classList.contains('pdf-heading')) {
      const nextSibling = flowRoot.children[i + 1] as HTMLElement | undefined;
      const nextNeeded = nextSibling
        ? Math.min(nextSibling.getBoundingClientRect().height, 56)
        : 0;
      if (bottom + nextNeeded > limit && top > pageStart + 10) {
        insertSpacerBefore(el, limit - top);
        pageStart = limit;
        continue;
      }
    }

    // Keep compact blocks, cards, callouts, and media intact on one page
    if (
      (el.classList.contains('pdf-keep-together') || el.tagName === 'P' || el.tagName === 'HR') &&
      height <= usablePageHeightCss * 0.94 &&
      top < limit &&
      bottom > limit
    ) {
      insertSpacerBefore(el, limit - top);
      pageStart = limit;
      continue;
    }

    i++;
  }
}

/**
 * True-fidelity programmatic PDF generator using html2canvas-pro + jsPDF.
 * Enforces safe page breaks across headings, tables (with repeated <thead>), and cards.
 */
async function buildPrintableBodyParts(
  doc: ScriptDocument,
  defaultDisplayMode: CardDisplayMode
): Promise<string> {
  const parts: string[] = [];
  parts.push(
    `<style>
      #pdf-flow table, #pdf-flow tbody, #pdf-flow tr { break-inside: avoid; page-break-inside: avoid; }
      #pdf-flow thead { display: table-header-group; }
      #pdf-flow h1, #pdf-flow h2, #pdf-flow h3, #pdf-flow h4, #pdf-flow h5, #pdf-flow h6, #pdf-flow .pdf-heading {
        break-after: avoid;
        page-break-after: avoid;
      }
      #pdf-flow .pdf-keep-together { break-inside: avoid; page-break-inside: avoid; }
      .pdf-inline code { background: rgba(243, 230, 213, 0.85); color: #800020; border-radius: 5px; padding: 1px 5px; font-family: monospace; font-size: 0.88em; }
      .pdf-inline a { color: #800020; text-decoration: underline; }
      .pdf-inline mark { border-radius: 3px; padding: 0 2px; }
    </style>`
  );

  parts.push(`<div id="pdf-flow">`);

  const displayMode = doc.metadata.displayModeOverride || defaultDisplayMode;

  // Embedded Top Visuals (Thumbnail / Poster / Both)
  if (displayMode !== 'hidden') {
    const thumbUrl = await storageService.getMediaUrl(doc.metadata.thumbnailMediaId);
    const posterUrl = await storageService.getMediaUrl(doc.metadata.posterMediaId);

    if (displayMode === 'both' && (thumbUrl || posterUrl)) {
      parts.push(`<div class="pdf-keep-together" style="display:flex;align-items:stretch;gap:12px;margin-bottom:22px;">`);
      if (thumbUrl) {
        parts.push(
          `<div style="flex:1.7778;aspect-ratio:16/9;overflow:hidden;border-radius:12px;border:1px solid #e5e5ea;">
            <img src="${thumbUrl}" style="width:100%;height:100%;object-fit:contain;display:block;" />
          </div>`
        );
      }
      if (posterUrl) {
        parts.push(
          `<div style="flex:0.6667;aspect-ratio:2/3;overflow:hidden;border-radius:12px;border:1px solid #e5e5ea;">
            <img src="${posterUrl}" style="width:100%;height:100%;object-fit:cover;object-position:center;display:block;" />
          </div>`
        );
      }
      parts.push(`</div>`);
    } else if (displayMode === 'thumbnail' && thumbUrl) {
      parts.push(
        `<div class="pdf-keep-together" style="margin-bottom:22px;border-radius:12px;overflow:hidden;border:1px solid #e5e5ea;">
          <img src="${thumbUrl}" style="width:100%;height:auto;display:block;" />
        </div>`
      );
    } else if (displayMode === 'poster' && posterUrl) {
      parts.push(
        `<div class="pdf-keep-together" style="margin-bottom:22px;text-align:center;">
          <img src="${posterUrl}" style="width:240px;aspect-ratio:2/3;object-fit:cover;object-position:center;border-radius:12px;border:1px solid #e5e5ea;display:inline-block;" />
        </div>`
      );
    }
  }

  // Title + Subtle Stats beneath title
  parts.push(
    `<div class="pdf-heading" style="margin-bottom:6px;font-size:28px;font-weight:700;letter-spacing:-0.02em;color:#1d1d1f;">${escapeHtml(
      doc.metadata.title || 'Untitled Script'
    )}</div>`
  );
  parts.push(
    `<div class="pdf-keep-together" style="margin-bottom:22px;padding-bottom:14px;border-bottom:1px solid #e5e5ea;font-size:12px;color:#8e8e93;">
      ${doc.metadata.wordCount} words &nbsp;·&nbsp; ${doc.metadata.pageCount} pages &nbsp;·&nbsp; ${doc.metadata.durationMinutes}m &nbsp;·&nbsp; ${escapeHtml(doc.metadata.date)}
    </div>`
  );

  const hasInlineInfoBlock = doc.blocks.some((b) => b.type === 'infotable');
  const effectiveBlocks =
    !hasInlineInfoBlock &&
    doc.metadata.infoTable &&
    doc.metadata.infoTable.columns.length > 0
      ? [
          {
            id: 'meta_info_table',
            type: 'infotable' as const,
            content: '',
            infoTable: doc.metadata.infoTable,
          },
          ...doc.blocks,
        ]
      : doc.blocks;

  for (const block of effectiveBlocks) {
    const bgStyle = block.highlightColor
      ? `background-color:${block.highlightColor};padding:10px 14px;border-radius:10px;`
      : '';
    const colorStyle = block.textColor ? `color:${block.textColor};` : 'color:#1d1d1f;';
    const alignStyle = block.textAlign ? `text-align:${block.textAlign};` : '';
    const inlineHtml = getBlockHtml(block.content, block.htmlContent);

    if (block.type === 'divider') {
      parts.push(`<hr style="border:none;border-top:1px solid #d1d1d6;margin:18px 0;" />`);
      continue;
    }

    if (block.type === 'infotable' && block.infoTable) {
      const cols = block.infoTable.columns;
      const vals = block.infoTable.values;
      if (block.infoTable.title && block.infoTable.title !== 'Script Properties') {
        parts.push(
          `<div class="pdf-heading" style="font-size:13px;font-weight:700;margin:14px 0 6px;color:#1d1d1f;">${escapeHtml(
            block.infoTable.title
          )}</div>`
        );
      }
      parts.push(
        `<table style="width:100%;border-collapse:collapse;margin:14px 0 20px;font-size:14px;border:1px solid #e5e5ea;">
          <thead>
            <tr style="background:#f5f5f7;">
              ${cols
                .map(
                  (c) =>
                    `<th style="text-align:left;padding:8px 10px;border:1px solid #e5e5ea;font-weight:600;color:#3a3a3c;">${escapeHtml(
                      c.name
                    )}</th>`
                )
                .join('')}
            </tr>
          </thead>
          <tbody>
            <tr>
              ${cols
                .map(
                  (c) =>
                    `<td style="padding:8px 10px;border:1px solid #e5e5ea;color:#1d1d1f;">${renderPdfInfoCell(
                      c,
                      vals[c.id]
                    )}</td>`
                )
                .join('')}
            </tr>
          </tbody>
        </table>`
      );
      continue;
    }

    if (block.type === 'table' && block.tableData && block.tableData.length > 0) {
      if (block.label) {
        parts.push(
          `<div class="pdf-heading" style="font-size:13px;font-weight:600;margin-top:14px;margin-bottom:6px;">${escapeHtml(
            block.label
          )}</div>`
        );
      }
      const [headerRow, ...bodyRows] = block.tableData;
      parts.push(
        `<table style="width:100%;border-collapse:collapse;margin:6px 0 16px;font-size:14px;border:1px solid #e5e5ea;">
          <thead>
            <tr style="background:#f5f5f7;font-weight:600;">
              ${headerRow
                .map(
                  (cell) =>
                    `<th style="text-align:left;padding:7px 10px;border:1px solid #e5e5ea;">${escapeHtml(
                      cell
                    )}</th>`
                )
                .join('')}
            </tr>
          </thead>
          <tbody>
            ${bodyRows
              .map(
                (row) =>
                  `<tr style="background:#ffffff;">${row
                    .map(
                      (cell) =>
                        `<td style="padding:7px 10px;border:1px solid #e5e5ea;">${escapeHtml(
                          cell
                        )}</td>`
                    )
                    .join('')}</tr>`
              )
              .join('')}
          </tbody>
        </table>`
      );
      continue;
    }

    if (block.type.startsWith('heading')) {
      const sizeMap: Record<string, string> = {
        heading1: '24px',
        heading2: '20px',
        heading3: '17px',
        heading4: '16px',
        heading5: '15px',
        heading6: '14px',
      };
      parts.push(
        `<div class="pdf-inline pdf-heading" style="font-size:${
          sizeMap[block.type] || '17px'
        };font-weight:700;margin:16px 0 8px;${colorStyle}${bgStyle}${alignStyle}">${inlineHtml}</div>`
      );
      continue;
    }

    if (block.type === 'toggle') {
      parts.push(
        `<div class="pdf-keep-together" style="margin:12px 0;padding:12px 14px;border:1px solid #e5e5ea;border-radius:12px;background:${
          block.highlightColor || '#f9f5ef'
        };">
          <div style="font-size:14.5px;font-weight:700;color:#800020;margin-bottom:4px;">${escapeHtml(
            block.label || 'Section'
          )}</div>
          <div class="pdf-inline" style="font-size:15px;white-space:pre-wrap;${colorStyle}${alignStyle}">${inlineHtml}</div>
        </div>`
      );
      continue;
    }

    if (block.type === 'callout') {
      parts.push(
        `<div class="pdf-keep-together" style="margin:12px 0;padding:12px 16px;border-radius:14px;border:1px solid rgba(128,0,32,0.12);background:${
          block.highlightColor || 'rgba(243,230,213,0.65)'
        };display:flex;gap:10px;align-items:flex-start;">
          <span style="font-size:12px;font-weight:700;letter-spacing:0.02em;color:#800020;line-height:1.6;">${escapeHtml(
            resolveCalloutExportPrefix(block.calloutIcon)
          )}</span>
          <div class="pdf-inline" style="font-size:15px;flex:1;white-space:pre-wrap;${colorStyle}${alignStyle}">${inlineHtml}</div>
        </div>`
      );
      continue;
    }

    if (block.type === 'code') {
      parts.push(
        `<pre class="pdf-keep-together" style="margin:12px 0;padding:14px 16px;border-radius:14px;border:1px solid rgba(0,0,0,0.08);background:${
          block.highlightColor || '#f3e6d5'
        };font-family:monospace;font-size:13.5px;white-space:pre-wrap;${colorStyle}">${escapeHtml(
          block.content
        )}</pre>`
      );
      continue;
    }

    if (block.type === 'quote') {
      parts.push(
        `<blockquote class="pdf-inline pdf-keep-together" style="margin:12px 0;padding:6px 0 6px 14px;border-left:3px solid #800020;font-style:italic;font-size:15px;color:#3a3a3c;${bgStyle}${alignStyle}">${inlineHtml}</blockquote>`
      );
      continue;
    }

    if (block.type === 'todo') {
      const items = getBlockListItems(block);
      for (const item of items) {
        const itemHtml = getBlockHtml(item.content, item.htmlContent);
        const box = item.checked
          ? `<span style="display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:4px;background:#800020;color:#fff;font-size:11px;font-weight:700;flex-shrink:0;margin-top:3px;">✓</span>`
          : `<span style="display:inline-block;width:16px;height:16px;border-radius:4px;border:1.5px solid #8e8a84;flex-shrink:0;margin-top:3px;"></span>`;
        const doneStyle = item.checked ? 'text-decoration:line-through;opacity:0.55;' : '';
        parts.push(
          `<div class="pdf-keep-together" style="margin:6px 0;padding-left:6px;display:flex;gap:8px;align-items:flex-start;font-size:15px;${colorStyle}${bgStyle}">${box}<span class="pdf-inline" style="flex:1;white-space:pre-wrap;${doneStyle}${alignStyle}">${itemHtml}</span></div>`
        );
      }
      continue;
    }

    if (block.type === 'bullet-list') {
      const items = getBlockListItems(block);
      for (const item of items) {
        const itemHtml = getBlockHtml(item.content, item.htmlContent);
        parts.push(
          `<div class="pdf-keep-together" style="margin:6px 0;padding-left:18px;display:flex;gap:8px;font-size:15px;${colorStyle}${bgStyle}"><span>•</span><span class="pdf-inline" style="flex:1;white-space:pre-wrap;${alignStyle}">${itemHtml}</span></div>`
        );
      }
      continue;
    }

    if (block.type === 'numbered-list') {
      let baseOrder = 1;
      const curIdx = doc.blocks.indexOf(block);
      for (let p = curIdx - 1; p >= 0; p--) {
        if (doc.blocks[p].type === 'numbered-list') {
          baseOrder += getBlockListItems(doc.blocks[p]).length;
        } else {
          break;
        }
      }
      const items = getBlockListItems(block);
      items.forEach((item, offsetIdx) => {
        const itemHtml = getBlockHtml(item.content, item.htmlContent);
        parts.push(
          `<div class="pdf-keep-together" style="margin:6px 0;padding-left:18px;display:flex;gap:8px;font-size:15px;${colorStyle}${bgStyle}"><strong style="color:#800020;">${baseOrder + offsetIdx}.</strong><span class="pdf-inline" style="flex:1;white-space:pre-wrap;${alignStyle}">${itemHtml}</span></div>`
        );
      });
      continue;
    }

    if (block.type === 'audio') {
      parts.push(
        `<div class="pdf-keep-together" style="margin:12px 0;padding:10px 14px;border-radius:12px;background:#f3e6d5;font-size:14px;color:#800020;font-weight:600;">
          Audio Clip: ${escapeHtml(block.audioTitle || block.audioId || 'Voice Note')}
        </div>`
      );
      continue;
    }

    if (block.type === 'video') {
      parts.push(
        `<div class="pdf-keep-together" style="margin:12px 0;padding:10px 14px;border-radius:12px;background:#f3e6d5;font-size:14px;color:#800020;font-weight:600;">
          Video Embed: ${escapeHtml(block.videoCaption || block.videoUrl || 'Reference Video')}
        </div>`
      );
      continue;
    }

    if (block.type === 'image') {
      const imgUrl = await storageService.getMediaUrl(block.imageId);
      if (imgUrl) {
        parts.push(
          `<div class="pdf-keep-together" style="margin:14px 0;text-align:center;">
            <img src="${imgUrl}" style="width:100%;height:auto;border-radius:10px;border:1px solid #e5e5ea;display:block;" />
            ${
              block.imageCaption
                ? `<div style="font-size:12px;color:#6e6e73;margin-top:4px;">${escapeHtml(
                    block.imageCaption
                  )}</div>`
                : ''
            }
          </div>`
        );
      }
      continue;
    }

    parts.push(
      `<p class="pdf-inline" style="margin:8px 0;font-size:15px;white-space:pre-wrap;${colorStyle}${bgStyle}${alignStyle}">${inlineHtml}</p>`
    );
  }

  parts.push(`</div>`);
  return parts.join('');
}

/**
 * Vector PDF export in Electron (webContents.printToPDF for flat RAM & selectable text
 * at 500-1,000+ pages), with batched html2canvas + jsPDF fallback in plain browser mode.
 */
export async function generateAndDownloadPdf(
  doc: ScriptDocument,
  fontStack: string,
  defaultDisplayMode: CardDisplayMode = 'both'
): Promise<string> {
  const fileName = `${
    (doc.metadata.title || 'script').toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, '-') ||
    'script'
  }.pdf`;
  const bodyHtml = await buildPrintableBodyParts(doc, defaultDisplayMode);

  if (typeof window !== 'undefined' && window.scriptyDesktop?.exportPdfFromHtml) {
    const fullHtml = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      @page { size: A4; margin: 12mm 13mm; }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: #1d1d1f;
        font-family: ${fontStack};
        line-height: 1.65;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      img { max-width: 100%; }
    </style>
  </head>
  <body>${bodyHtml}</body>
</html>`;
    const pdfBytes = await window.scriptyDesktop.exportPdfFromHtml(fullHtml);
    const blob = new Blob([Uint8Array.from(pdfBytes)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return fileName;
  }

  const containerWidthCss = 794;
  const pageHeightCss = Math.floor((841.89 / 595.28) * containerWidthCss);
  const topMarginCss = 48;
  const bottomMarginCss = 48;
  const usablePageHeightCss = pageHeightCss - topMarginCss - bottomMarginCss;

  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-10000px';
  container.style.top = '0';
  container.style.width = `${containerWidthCss}px`;
  container.style.padding = '0 56px';
  container.style.backgroundColor = '#ffffff';
  container.style.color = '#1d1d1f';
  container.style.fontFamily = fontStack;
  container.style.boxSizing = 'border-box';
  container.style.lineHeight = '1.65';
  container.innerHTML = bodyHtml;
  document.body.appendChild(container);

  try {
    await document.fonts.ready;
    await waitForImages(container);

    const flowRoot = container.querySelector('#pdf-flow') as HTMLElement | null;
    if (flowRoot) {
      paginateFlowElements(flowRoot, usablePageHeightCss);
    }

    const scale = 2;
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'pt',
      format: 'a4',
    });

    const pageWidthPt = pdf.internal.pageSize.getWidth();
    const pageHeightPt = pdf.internal.pageSize.getHeight();
    const sliceCssHeight = usablePageHeightCss;
    const totalCssHeight = Math.max(container.scrollHeight, container.getBoundingClientRect().height);
    const fullPageCanvasHeight = Math.round(pageHeightCss * scale);
    const topPadCanvas = Math.round(topMarginCss * scale);

    // Chunk html2canvas captures into bounded 4-page bands so large scripts never exceed Chromium's max canvas height
    const PAGES_PER_BATCH = 4;
    const batchCssHeight = sliceCssHeight * PAGES_PER_BATCH;

    let batchStartCss = 0;
    let pageIndex = 0;

    while (batchStartCss < totalCssHeight - 2) {
      const remainingCss = totalCssHeight - batchStartCss;
      const captureCssHeight = Math.min(batchCssHeight, remainingCss);
      const canvas = await html2canvas(container, {
        scale,
        useCORS: true,
        backgroundColor: '#ffffff',
        y: batchStartCss,
        height: captureCssHeight,
        windowHeight: captureCssHeight,
      });

      const sliceCanvasHeight = Math.round(sliceCssHeight * scale);
      let offsetCanvasY = 0;
      while (offsetCanvasY < canvas.height - 4) {
        const remainingCanvas = canvas.height - offsetCanvasY;
        const drawHeight = Math.min(sliceCanvasHeight, remainingCanvas);

        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvas.width;
        pageCanvas.height = fullPageCanvasHeight;
        const ctx = pageCanvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
          ctx.drawImage(
            canvas,
            0,
            offsetCanvasY,
            canvas.width,
            drawHeight,
            0,
            topPadCanvas,
            canvas.width,
            drawHeight
          );
        }

        if (pageIndex > 0) {
          pdf.addPage();
        }
        pdf.addImage(
          pageCanvas.toDataURL('image/png'),
          'PNG',
          0,
          0,
          pageWidthPt,
          pageHeightPt
        );

        offsetCanvasY += sliceCanvasHeight;
        pageIndex += 1;
      }

      batchStartCss += captureCssHeight;
    }

    pdf.save(fileName);
    return fileName;
  } finally {
    document.body.removeChild(container);
  }
}
