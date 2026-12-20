import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import type { InfoCellValue, ScriptDocument } from '../../types/scripty';
import { storageService } from '../storage/StorageService';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatCellValue(val: InfoCellValue | undefined): string {
  if (typeof val === 'boolean') return val ? '✓ Yes' : '— No';
  if (Array.isArray(val)) return val.join(', ');
  return val || '—';
}

/**
 * Programmatic real PDF generator using html2canvas-pro + jsPDF.
 * Renders shaped Bangla + English dual fonts, tables, colors, and embedded images
 * into a multi-page downloadable .pdf file without calling window.print().
 */
export async function generateAndDownloadPdf(
  doc: ScriptDocument,
  fontStack: string
): Promise<string> {
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-10000px';
  container.style.top = '0';
  container.style.width = '794px'; // A4 at 96dpi
  container.style.padding = '56px 60px';
  container.style.backgroundColor = '#ffffff';
  container.style.color = '#1d1d1f';
  container.style.fontFamily = fontStack;
  container.style.boxSizing = 'border-box';
  container.style.lineHeight = '1.65';

  const parts: string[] = [];

  parts.push(
    `<div style="margin-bottom: 10px; font-size: 28px; font-weight: 700; letter-spacing: -0.02em; color: #1d1d1f;">${escapeHtml(
      doc.metadata.title || 'Untitled Script'
    )}</div>`
  );
  parts.push(
    `<div style="margin-bottom: 24px; padding-bottom: 14px; border-bottom: 1px solid #e5e5ea; font-size: 12px; color: #6e6e73;">
      Date: ${escapeHtml(doc.metadata.date)} &nbsp;•&nbsp; ${doc.metadata.wordCount} words &nbsp;•&nbsp; ${doc.metadata.pageCount} pages &nbsp;•&nbsp; Est. ${doc.metadata.durationMinutes}m
    </div>`
  );

  for (const block of doc.blocks) {
    const bgStyle = block.highlightColor
      ? `background-color: ${block.highlightColor}; padding: 10px 14px; border-radius: 10px;`
      : '';
    const colorStyle = block.textColor ? `color: ${block.textColor};` : 'color: #1d1d1f;';

    if (block.type === 'divider') {
      parts.push(`<hr style="border: none; border-top: 1px solid #d1d1d6; margin: 18px 0;" />`);
      continue;
    }

    if (block.type === 'infotable' && block.infoTable) {
      const cols = block.infoTable.columns;
      const vals = block.infoTable.values;
      parts.push(
        `<table style="width: 100%; border-collapse: collapse; margin: 14px 0 20px; font-size: 12px; border: 1px solid #e5e5ea;">
          <thead>
            <tr style="background: #f5f5f7;">
              ${cols
                .map(
                  (c) =>
                    `<th style="text-align: left; padding: 8px 10px; border: 1px solid #e5e5ea; font-weight: 600; color: #3a3a3c;">${escapeHtml(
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
                    `<td style="padding: 8px 10px; border: 1px solid #e5e5ea; color: #1d1d1f;">${escapeHtml(
                      formatCellValue(vals[c.id])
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
          `<div style="font-size: 13px; font-weight: 600; margin-top: 14px; margin-bottom: 6px;">${escapeHtml(
            block.label
          )}</div>`
        );
      }
      parts.push(
        `<table style="width: 100%; border-collapse: collapse; margin: 6px 0 16px; font-size: 12px; border: 1px solid #e5e5ea;">
          <tbody>
            ${block.tableData
              .map(
                (row, rIdx) =>
                  `<tr style="background: ${rIdx === 0 ? '#f5f5f7' : '#ffffff'}; font-weight: ${
                    rIdx === 0 ? '600' : '400'
                  };">${row
                    .map(
                      (cell) =>
                        `<td style="padding: 7px 10px; border: 1px solid #e5e5ea;">${escapeHtml(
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
        `<div style="font-size: ${
          sizeMap[block.type] || '16px'
        }; font-weight: 700; margin: 16px 0 8px; ${colorStyle} ${bgStyle}">${escapeHtml(
          block.content
        )}</div>`
      );
      continue;
    }

    if (block.type === 'toggle') {
      parts.push(
        `<div style="margin: 12px 0; padding: 12px 14px; border: 1px solid #e5e5ea; border-radius: 10px; background: ${
          block.highlightColor || '#f9f9fb'
        };">
          <div style="font-size: 13.5px; font-weight: 700; color: #007aff; margin-bottom: 4px;">${escapeHtml(
            block.label || 'Section'
          )}</div>
          <div style="font-size: 14px; white-space: pre-wrap; ${colorStyle}">${escapeHtml(
            block.content
          )}</div>
        </div>`
      );
      continue;
    }

    if (block.type === 'quote') {
      parts.push(
        `<blockquote style="margin: 12px 0; padding: 6px 0 6px 14px; border-left: 3px solid #007aff; font-style: italic; font-size: 14.5px; color: #3a3a3c; ${bgStyle}">${escapeHtml(
          block.content
        )}</blockquote>`
      );
      continue;
    }

    if (block.type === 'image') {
      const imgUrl = await storageService.getMediaUrl(block.imageId);
      if (imgUrl) {
        parts.push(
          `<div style="margin: 14px 0; text-align: center;">
            <img src="${imgUrl}" style="max-width: 100%; max-height: 280px; border-radius: 10px; border: 1px solid #e5e5ea;" />
            ${
              block.imageCaption
                ? `<div style="font-size: 11px; color: #6e6e73; margin-top: 4px;">${escapeHtml(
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
      `<p style="margin: 8px 0; font-size: 14px; white-space: pre-wrap; ${colorStyle} ${bgStyle}">${escapeHtml(
        block.content
      )}</p>`
    );
  }

  container.innerHTML = parts.join('');
  document.body.appendChild(container);

  try {
    await document.fonts.ready;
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
