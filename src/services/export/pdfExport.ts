import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import type {
  CardDisplayMode,
  InfoCellValue,
  InfoColumnDef,
  ScriptDocument,
} from '../../types/scripty';
import { resolveOptionColor } from '../../utils/optionColors';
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
  return escapeHtml(String(val || '—'));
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

/**
 * True-fidelity programmatic PDF generator using html2canvas-pro + jsPDF.
 * Embeds assigned Thumbnail/Poster visuals, inline images, styled /infotable badges,
 * headings, colors, tables, and Bangla/English dual fonts.
 */
export async function generateAndDownloadPdf(
  doc: ScriptDocument,
  fontStack: string,
  defaultDisplayMode: CardDisplayMode = 'both'
): Promise<string> {
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-10000px';
  container.style.top = '0';
  container.style.width = '794px';
  container.style.padding = '52px 56px';
  container.style.backgroundColor = '#ffffff';
  container.style.color = '#1d1d1f';
  container.style.fontFamily = fontStack;
  container.style.boxSizing = 'border-box';
  container.style.lineHeight = '1.65';

  const parts: string[] = [];
  const displayMode = doc.metadata.displayModeOverride || defaultDisplayMode;

  // Embedded Top Visuals (Thumbnail / Poster / Both)
  if (displayMode !== 'hidden') {
    const thumbUrl = await storageService.getMediaUrl(doc.metadata.thumbnailMediaId);
    const posterUrl = await storageService.getMediaUrl(doc.metadata.posterMediaId);

    if (displayMode === 'both' && (thumbUrl || posterUrl)) {
      parts.push(`<div style="display:flex;align-items:stretch;gap:12px;margin-bottom:22px;">`);
      if (thumbUrl) {
        parts.push(
          `<div style="flex:1.7778;aspect-ratio:16/9;overflow:hidden;border-radius:12px;border:1px solid #e5e5ea;">
            <img src="${thumbUrl}" style="width:100%;height:100%;object-fit:contain;display:block;" />
          </div>`
        );
      }
      if (posterUrl) {
        parts.push(
          `<div style="flex:0.5625;aspect-ratio:9/16;overflow:hidden;border-radius:12px;border:1px solid #e5e5ea;">
            <img src="${posterUrl}" style="width:100%;height:100%;object-fit:contain;display:block;" />
          </div>`
        );
      }
      parts.push(`</div>`);
    } else if (displayMode === 'thumbnail' && thumbUrl) {
      parts.push(
        `<div style="margin-bottom:22px;border-radius:12px;overflow:hidden;border:1px solid #e5e5ea;">
          <img src="${thumbUrl}" style="width:100%;height:auto;display:block;" />
        </div>`
      );
    } else if (displayMode === 'poster' && posterUrl) {
      parts.push(
        `<div style="margin-bottom:22px;text-align:center;">
          <img src="${posterUrl}" style="width:240px;height:auto;border-radius:12px;border:1px solid #e5e5ea;display:inline-block;" />
        </div>`
      );
    }
  }

  // Title + Subtle Stats beneath title
  parts.push(
    `<div style="margin-bottom:6px;font-size:28px;font-weight:700;letter-spacing:-0.02em;color:#1d1d1f;">${escapeHtml(
      doc.metadata.title || 'Untitled Script'
    )}</div>`
  );
  parts.push(
    `<div style="margin-bottom:22px;padding-bottom:14px;border-bottom:1px solid #e5e5ea;font-size:12px;color:#8e8e93;">
      ${doc.metadata.wordCount} words &nbsp;·&nbsp; ${doc.metadata.pageCount} pages &nbsp;·&nbsp; ${doc.metadata.durationMinutes}m &nbsp;·&nbsp; ${escapeHtml(doc.metadata.date)}
    </div>`
  );

  for (const block of doc.blocks) {
    const bgStyle = block.highlightColor
      ? `background-color:${block.highlightColor};padding:10px 14px;border-radius:10px;`
      : '';
    const colorStyle = block.textColor ? `color:${block.textColor};` : 'color:#1d1d1f;';

    if (block.type === 'divider') {
      parts.push(`<hr style="border:none;border-top:1px solid #d1d1d6;margin:18px 0;" />`);
      continue;
    }

    if (block.type === 'infotable' && block.infoTable) {
      const cols = block.infoTable.columns;
      const vals = block.infoTable.values;
      if (block.infoTable.title && block.infoTable.title !== 'Script Properties') {
        parts.push(
          `<div style="font-size:13px;font-weight:700;margin:14px 0 6px;color:#1d1d1f;">${escapeHtml(
            block.infoTable.title
          )}</div>`
        );
      }
      parts.push(
        `<table style="width:100%;border-collapse:collapse;margin:14px 0 20px;font-size:12px;border:1px solid #e5e5ea;">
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

    if (block.type === 'table' && block.tableData) {
      if (block.label) {
        parts.push(
          `<div style="font-size:13px;font-weight:600;margin-top:14px;margin-bottom:6px;">${escapeHtml(
            block.label
          )}</div>`
        );
      }
      parts.push(
        `<table style="width:100%;border-collapse:collapse;margin:6px 0 16px;font-size:12px;border:1px solid #e5e5ea;">
          <tbody>
            ${block.tableData
              .map(
                (row, rIdx) =>
                  `<tr style="background:${rIdx === 0 ? '#f5f5f7' : '#ffffff'};font-weight:${
                    rIdx === 0 ? '600' : '400'
                  };">${row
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
        heading1: '22px',
        heading2: '19px',
        heading3: '16px',
        heading4: '15px',
        heading5: '14px',
        heading6: '13px',
      };
      parts.push(
        `<div style="font-size:${
          sizeMap[block.type] || '16px'
        };font-weight:700;margin:16px 0 8px;${colorStyle}${bgStyle}">${escapeHtml(
          block.content
        )}</div>`
      );
      continue;
    }

    if (block.type === 'toggle') {
      parts.push(
        `<div style="margin:12px 0;padding:12px 14px;border:1px solid #e5e5ea;border-radius:10px;background:${
          block.highlightColor || '#f9f9fb'
        };">
          <div style="font-size:13.5px;font-weight:700;color:#007aff;margin-bottom:4px;">${escapeHtml(
            block.label || 'Section'
          )}</div>
          <div style="font-size:14px;white-space:pre-wrap;${colorStyle}">${escapeHtml(
            block.content
          )}</div>
        </div>`
      );
      continue;
    }

    if (block.type === 'quote') {
      parts.push(
        `<blockquote style="margin:12px 0;padding:6px 0 6px 14px;border-left:3px solid #007aff;font-style:italic;font-size:14.5px;color:#3a3a3c;${bgStyle}">${escapeHtml(
          block.content
        )}</blockquote>`
      );
      continue;
    }

    if (block.type === 'bullet-list') {
      parts.push(
        `<div style="margin:6px 0;padding-left:18px;display:flex;gap:8px;font-size:14px;${colorStyle}${bgStyle}"><span>•</span><span style="white-space:pre-wrap;">${escapeHtml(
          block.content
        )}</span></div>`
      );
      continue;
    }

    if (block.type === 'numbered-list') {
      let itemOrder = 1;
      const curIdx = doc.blocks.indexOf(block);
      for (let p = curIdx - 1; p >= 0; p--) {
        if (doc.blocks[p].type === 'numbered-list') itemOrder++;
        else break;
      }
      parts.push(
        `<div style="margin:6px 0;padding-left:18px;display:flex;gap:8px;font-size:14px;${colorStyle}${bgStyle}"><strong>${itemOrder}.</strong><span style="white-space:pre-wrap;">${escapeHtml(
          block.content
        )}</span></div>`
      );
      continue;
    }

    if (block.type === 'image') {
      const imgUrl = await storageService.getMediaUrl(block.imageId);
      if (imgUrl) {
        parts.push(
          `<div style="margin:14px 0;text-align:center;">
            <img src="${imgUrl}" style="width:100%;height:auto;border-radius:10px;border:1px solid #e5e5ea;display:block;" />
            ${
              block.imageCaption
                ? `<div style="font-size:11px;color:#6e6e73;margin-top:4px;">${escapeHtml(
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
      `<p style="margin:8px 0;font-size:14px;white-space:pre-wrap;${colorStyle}${bgStyle}">${escapeHtml(
        block.content
      )}</p>`
    );
  }

  container.innerHTML = parts.join('');
  document.body.appendChild(container);

  try {
    await document.fonts.ready;
    await waitForImages(container);
    const canvas = await html2canvas(container, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
    });

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'pt',
      format: 'a4',
    });

    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const imgWidth = pageWidth;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;
    const imgData = canvas.toDataURL('image/png');

    let heightLeft = imgHeight;
    let position = 0;

    pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
    heightLeft -= pageHeight;

    while (heightLeft > 0) {
      position -= pageHeight;
      pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
    }

    const fileName = `${
      (doc.metadata.title || 'script').toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, '-') ||
      'script'
    }.pdf`;
    pdf.save(fileName);
    return fileName;
  } finally {
    document.body.removeChild(container);
  }
}
