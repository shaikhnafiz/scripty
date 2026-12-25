import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import type {
  BlockTextAlign,
  CardDisplayMode,
  InfoCellValue,
  InfoColumnDef,
  ScriptBlock,
  ScriptDocument,
} from '../../types/scripty';
import { formatPropertyValueText } from '../../utils/metrics';
import { getBlockListItems } from '../../utils/listBlocks';
import { resolveOptionColor } from '../../utils/optionColors';
import { cssColorToHex6, parseInlineRuns } from '../../utils/richText';
import { storageService } from '../storage/StorageService';

function mapHeading(type: ScriptBlock['type']) {
  switch (type) {
    case 'heading1':
      return HeadingLevel.HEADING_1;
    case 'heading2':
      return HeadingLevel.HEADING_2;
    case 'heading3':
      return HeadingLevel.HEADING_3;
    case 'heading4':
      return HeadingLevel.HEADING_4;
    case 'heading5':
      return HeadingLevel.HEADING_5;
    case 'heading6':
      return HeadingLevel.HEADING_6;
    default:
      return undefined;
  }
}

function mapDocxAlignment(align?: BlockTextAlign) {
  switch (align) {
    case 'center':
      return AlignmentType.CENTER;
    case 'right':
      return AlignmentType.RIGHT;
    case 'justify':
      return AlignmentType.JUSTIFIED;
    default:
      return AlignmentType.LEFT;
  }
}

function cleanColorHex(color?: string): string | undefined {
  return cssColorToHex6(color);
}

interface DocxFontSpec {
  ascii: string;
  hAnsi: string;
  cs: string;
  eastAsia: string;
}

function normalizeWordFontName(raw: string | undefined, fallback: string): string {
  const clean = (raw || '').trim().replace(/['"]/g, '');
  if (!clean) return fallback;
  const lower = clean.toLowerCase();
  if (lower === 'monospace') return 'Consolas';
  if (lower.includes('sf pro display') || lower.includes('system ui')) return 'SF Pro Display';
  return clean;
}

function buildDocxFontSpec(englishFont?: string, banglaFont?: string): DocxFontSpec {
  const eng = normalizeWordFontName(englishFont, 'Inter');
  const ban = normalizeWordFontName(banglaFont, 'Noto Sans Bengali');
  return {
    ascii: eng,
    hAnsi: eng,
    cs: ban,
    eastAsia: eng,
  };
}

function buildDocxInlineChildren(
  block: ScriptBlock,
  fontSpec: DocxFontSpec,
  baseOpts: {
    size?: number;
    bold?: boolean;
    italics?: boolean;
    color?: string;
    font?: string | DocxFontSpec;
  } = {}
): (TextRun | ExternalHyperlink)[] {
  const runs = parseInlineRuns(block.content, block.htmlContent);
  if (runs.length === 0) {
    return [new TextRun({ text: '', font: baseOpts.font || fontSpec, size: baseOpts.size })];
  }

  return runs.map((run) => {
    if (run.newLine) {
      return new TextRun({ break: 1 });
    }
    const textRun = new TextRun({
      text: run.text,
      font: run.code ? 'Consolas' : baseOpts.font || fontSpec,
      size: baseOpts.size,
      bold: run.bold || baseOpts.bold,
      italics: run.italic || baseOpts.italics,
      underline: run.underline ? { type: UnderlineType.SINGLE } : undefined,
      strike: run.strike,
      color: cleanColorHex(run.color) || (run.code ? '800020' : baseOpts.color),
      shading: run.highlight
        ? { type: ShadingType.CLEAR, fill: cleanColorHex(run.highlight) || 'F3E6D5' }
        : run.code
          ? { type: ShadingType.CLEAR, fill: 'F3E6D5' }
          : undefined,
    });

    if (run.href) {
      return new ExternalHyperlink({
        link: run.href,
        children: [textRun],
      });
    }
    return textRun;
  });
}

function formatInfoValue(val: InfoCellValue | undefined): string {
  return formatPropertyValueText(val);
}

export interface PreloadedDocxMediaItem {
  buffer: ArrayBuffer;
  mimeType: string;
  width: number;
  height: number;
}

async function loadImageRunFromMedia(
  mediaId: string | undefined,
  maxWidth: number,
  fixedHeight?: number,
  preloadedMedia?: Record<string, PreloadedDocxMediaItem>,
  desktopMediaDirect = false
): Promise<ImageRun | null> {
  if (!mediaId) return null;
  try {
    let buffer: ArrayBuffer;
    let mime = '';
    let natW = 800;
    let natH = 450;

    const preloaded = preloadedMedia?.[mediaId];
    if (preloaded) {
      buffer = preloaded.buffer;
      mime = preloaded.mimeType.toLowerCase();
      natW = preloaded.width || 800;
      natH = preloaded.height || 450;
    } else {
      let blob: Blob | null = null;
      if (desktopMediaDirect || typeof window === 'undefined') {
        const resp = await fetch(`scripty-media://media/${encodeURIComponent(mediaId)}`);
        if (resp.ok) {
          blob = await resp.blob();
        }
      } else {
        blob = await storageService.getMediaBlob(mediaId);
      }
      if (!blob) return null;
      buffer = await blob.arrayBuffer();
      mime = blob.type.toLowerCase();
      try {
        const bitmap = await createImageBitmap(blob);
        natW = bitmap.width || 800;
        natH = bitmap.height || 450;
        bitmap.close();
      } catch {
        // keep default aspect
      }
    }

    const imgType = mime.includes('png')
      ? 'png'
      : mime.includes('gif')
        ? 'gif'
        : 'jpg';

    let width = maxWidth;
    let height = Math.round((natH / natW) * width);

    if (fixedHeight) {
      height = fixedHeight;
      width = Math.round((natW / natH) * height);
      if (width > maxWidth) {
        width = maxWidth;
        height = Math.round((natH / natW) * width);
      }
    }

    return new ImageRun({
      data: buffer,
      transformation: { width, height },
      type: imgType,
    });
  } catch {
    return null;
  }
}

function buildInfoCellRuns(
  col: InfoColumnDef,
  val: InfoCellValue | undefined,
  fontSpec: DocxFontSpec
): { runs: TextRun[]; fill?: string } {
  if (col.type === 'dropdown' && typeof val === 'string' && val) {
    const preset = resolveOptionColor(col.optionColors?.[val], 'blue');
    return {
      runs: [
        new TextRun({
          text: val,
          bold: true,
          color: preset.docxText,
          font: fontSpec,
          size: 20,
        }),
      ],
      fill: preset.docxFill,
    };
  }

  if (col.type === 'multi-select' && Array.isArray(val) && val.length > 0) {
    const firstPreset = resolveOptionColor(col.optionColors?.[val[0]], 'indigo');
    return {
      runs: val.map((item, idx) => {
        const preset = resolveOptionColor(col.optionColors?.[item], 'indigo');
        return new TextRun({
          text: idx < val.length - 1 ? `${item}, ` : item,
          bold: true,
          color: preset.docxText,
          font: fontSpec,
          size: 20,
        });
      }),
      fill: firstPreset.docxFill,
    };
  }

  return {
    runs: [
      new TextRun({
        text: formatInfoValue(val),
        font: fontSpec,
        size: 20,
      }),
    ],
  };
}

export async function generateDocxBlob(
  doc: ScriptDocument,
  primaryFontName = 'Inter',
  defaultDisplayMode: CardDisplayMode = 'both',
  banglaFontName = 'Noto Sans Bengali',
  preloadedMedia?: Record<string, PreloadedDocxMediaItem>,
  desktopMediaDirect = false
): Promise<Blob> {
  const { metadata, blocks } = doc;
  const fontSpec = buildDocxFontSpec(primaryFontName, banglaFontName);
  const displayMode = metadata.displayModeOverride || defaultDisplayMode;
  const children: (Paragraph | Table)[] = [];

  // Embed Thumbnail & Poster at top of DOCX matching visual display mode
  if (displayMode !== 'hidden') {
    if (displayMode === 'both' && (metadata.thumbnailMediaId || metadata.posterMediaId)) {
      const thumbRun = await loadImageRunFromMedia(
        metadata.thumbnailMediaId,
        380,
        210,
        preloadedMedia,
        desktopMediaDirect
      );
      const posterRun = await loadImageRunFromMedia(
        metadata.posterMediaId,
        160,
        210,
        preloadedMedia,
        desktopMediaDirect
      );

      if (thumbRun && posterRun) {
        const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              top: noBorder,
              bottom: noBorder,
              left: noBorder,
              right: noBorder,
              insideHorizontal: noBorder,
              insideVertical: noBorder,
            },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    children: [new Paragraph({ children: [thumbRun] })],
                  }),
                  new TableCell({
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        children: [posterRun],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          })
        );
        children.push(new Paragraph({ spacing: { after: 160 } }));
      } else if (thumbRun || posterRun) {
        children.push(
          new Paragraph({
            spacing: { after: 160 },
            children: [thumbRun || posterRun!],
          })
        );
      }
    } else if (displayMode === 'thumbnail' && metadata.thumbnailMediaId) {
      const run = await loadImageRunFromMedia(
        metadata.thumbnailMediaId,
        560,
        undefined,
        preloadedMedia,
        desktopMediaDirect
      );
      if (run) {
        children.push(new Paragraph({ spacing: { after: 160 }, children: [run] }));
      }
    } else if (displayMode === 'poster' && metadata.posterMediaId) {
      const run = await loadImageRunFromMedia(
        metadata.posterMediaId,
        260,
        undefined,
        preloadedMedia,
        desktopMediaDirect
      );
      if (run) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 160 },
            children: [run],
          })
        );
      }
    }
  }

  // Title + Subtle Stats beneath Title
  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [
        new TextRun({
          text: metadata.title || 'Untitled Script',
          bold: true,
          font: fontSpec,
          size: 48,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 220 },
      children: [
        new TextRun({
          text: `${metadata.wordCount} words  ·  ${metadata.pageCount} pages  ·  ${metadata.durationMinutes}m  ·  ${metadata.date}`,
          color: '8E8E93',
          size: 18,
          font: fontSpec,
        }),
      ],
    })
  );

  let numberedIndex = 1;
  const hasInlineInfoBlock = blocks.some((b) => b.type === 'infotable');
  const effectiveBlocks =
    !hasInlineInfoBlock && metadata.infoTable && metadata.infoTable.columns.length > 0
      ? [
          {
            id: 'meta_info_table',
            type: 'infotable' as const,
            content: '',
            infoTable: metadata.infoTable,
          },
          ...blocks,
        ]
      : blocks;

  for (let bIdx = 0; bIdx < effectiveBlocks.length; bIdx++) {
    const block = effectiveBlocks[bIdx];
    if (bIdx > 0 && bIdx % 250 === 0) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    if (block.type !== 'numbered-list') {
      numberedIndex = 1;
    }
    if (block.type === 'divider') {
      children.push(
        new Paragraph({
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D1D1D6' },
          },
          spacing: { before: 120, after: 120 },
        })
      );
      continue;
    }

    if (block.type === 'infotable' && block.infoTable && block.infoTable.columns.length > 0) {
      if (block.infoTable.title && block.infoTable.title !== 'Script Properties') {
        children.push(
          new Paragraph({
            spacing: { before: 140, after: 60 },
            children: [
              new TextRun({
                text: block.infoTable.title,
                bold: true,
                font: fontSpec,
                size: 22,
              }),
            ],
          })
        );
      }
      const cols = block.infoTable.columns;
      const values = block.infoTable.values;
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              tableHeader: true,
              cantSplit: true,
              children: cols.map(
                (col) =>
                  new TableCell({
                    shading: { type: ShadingType.CLEAR, fill: 'F2F2F7' },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: col.name,
                            bold: true,
                            font: fontSpec,
                            size: 20,
                          }),
                        ],
                      }),
                    ],
                  })
              ),
            }),
            new TableRow({
              cantSplit: true,
              children: cols.map((col) => {
                const { runs, fill } = buildInfoCellRuns(col, values[col.id], fontSpec);
                return new TableCell({
                  shading: fill ? { type: ShadingType.CLEAR, fill } : undefined,
                  children: [new Paragraph({ children: runs })],
                });
              }),
            }),
          ],
        })
      );
      children.push(new Paragraph({ spacing: { after: 140 } }));
      continue;
    }

    if (block.type === 'table' && block.tableData && block.tableData.length > 0) {
      if (block.label) {
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 80 },
            children: [
              new TextRun({ text: block.label, bold: true, font: fontSpec, size: 22 }),
            ],
          })
        );
      }
      const rows = block.tableData.map(
        (row, rIdx) =>
          new TableRow({
            tableHeader: rIdx === 0,
            cantSplit: true,
            children: row.map(
              (cell) =>
                new TableCell({
                  shading:
                    rIdx === 0 ? { type: ShadingType.CLEAR, fill: 'F2F2F7' } : undefined,
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: cell,
                          bold: rIdx === 0,
                          font: fontSpec,
                          size: 20,
                        }),
                      ],
                    }),
                  ],
                })
            ),
          })
      );
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows,
        })
      );
      continue;
    }

    const headingLevel = mapHeading(block.type);
    if (headingLevel) {
      children.push(
        new Paragraph({
          heading: headingLevel,
          keepNext: true,
          alignment: mapDocxAlignment(block.textAlign),
          spacing: { before: 200, after: 100 },
          shading: block.highlightColor
            ? { type: ShadingType.CLEAR, fill: cleanColorHex(block.highlightColor) }
            : undefined,
          children: buildDocxInlineChildren(block, fontSpec, {
            bold: true,
            color: cleanColorHex(block.textColor),
          }),
        })
      );
      continue;
    }

    if (block.type === 'toggle') {
      if (block.label) {
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_3,
            keepNext: true,
            spacing: { before: 160, after: 60 },
            children: [
              new TextRun({
                text: block.label,
                bold: true,
                color: '800020',
                font: fontSpec,
                size: 24,
              }),
            ],
          })
        );
      }
      children.push(
        new Paragraph({
          alignment: mapDocxAlignment(block.textAlign),
          spacing: { after: 140 },
          shading: {
            type: ShadingType.CLEAR,
            fill: cleanColorHex(block.highlightColor) || 'F3E6D5',
          },
          children: buildDocxInlineChildren(block, fontSpec, {
            size: 22,
            color: cleanColorHex(block.textColor),
          }),
        })
      );
      continue;
    }

    if (block.type === 'callout') {
      const iconPrefix = block.calloutIcon ? `${block.calloutIcon}  ` : '';
      children.push(
        new Paragraph({
          alignment: mapDocxAlignment(block.textAlign),
          spacing: { before: 120, after: 140 },
          indent: { left: 180, right: 180 },
          border: {
            left: { style: BorderStyle.SINGLE, size: 18, color: '800020' },
          },
          shading: {
            type: ShadingType.CLEAR,
            fill: cleanColorHex(block.highlightColor) || 'F3E6D5',
          },
          children: [
            ...(iconPrefix
              ? [
                  new TextRun({
                    text: iconPrefix,
                    bold: true,
                    font: fontSpec,
                    size: 22,
                    color: '800020',
                  }),
                ]
              : []),
            ...buildDocxInlineChildren(block, fontSpec, {
              size: 22,
              color: cleanColorHex(block.textColor) || '1D1D1F',
            }),
          ],
        })
      );
      continue;
    }

    if (block.type === 'code') {
      const lines = (block.content || '').split(/\r?\n/);
      children.push(
        new Paragraph({
          spacing: { before: 120, after: 140 },
          indent: { left: 180, right: 180 },
          shading: {
            type: ShadingType.CLEAR,
            fill: cleanColorHex(block.highlightColor) || 'F3E6D5',
          },
          children: lines.flatMap((line, i) => [
            ...(i > 0 ? [new TextRun({ break: 1 })] : []),
            new TextRun({
              text: line,
              font: 'Consolas',
              size: 20,
              color: cleanColorHex(block.textColor) || '1D1D1F',
            }),
          ]),
        })
      );
      continue;
    }

    if (block.type === 'quote') {
      children.push(
        new Paragraph({
          alignment: mapDocxAlignment(block.textAlign),
          indent: { left: 420 },
          border: {
            left: { style: BorderStyle.SINGLE, size: 16, color: '800020' },
          },
          spacing: { before: 120, after: 120 },
          shading: block.highlightColor
            ? { type: ShadingType.CLEAR, fill: cleanColorHex(block.highlightColor) }
            : undefined,
          children: buildDocxInlineChildren(block, fontSpec, {
            italics: true,
            size: 22,
            color: cleanColorHex(block.textColor) || '3A3A3C',
          }),
        })
      );
      continue;
    }

    if (block.type === 'todo') {
      for (const item of getBlockListItems(block)) {
        const itemBlk: ScriptBlock = {
          ...block,
          content: item.content,
          htmlContent: item.htmlContent,
        };
        children.push(
          new Paragraph({
            alignment: mapDocxAlignment(block.textAlign),
            indent: { left: 260 },
            spacing: { after: 80 },
            shading: block.highlightColor
              ? { type: ShadingType.CLEAR, fill: cleanColorHex(block.highlightColor) }
              : undefined,
            children: [
              new TextRun({
                text: item.checked ? '[x]  ' : '[ ]  ',
                bold: true,
                font: fontSpec,
                size: 22,
                color: item.checked ? '800020' : '6E6E73',
              }),
              ...buildDocxInlineChildren(itemBlk, fontSpec, {
                size: 22,
                color: item.checked ? '8E8E93' : cleanColorHex(block.textColor),
              }).map((child) =>
                item.checked && child instanceof TextRun
                  ? new TextRun({
                      text: item.content,
                      strike: true,
                      font: fontSpec,
                      size: 22,
                      color: '8E8E93',
                    })
                  : child
              ),
            ],
          })
        );
      }
      continue;
    }

    if (block.type === 'bullet-list') {
      for (const item of getBlockListItems(block)) {
        const itemBlk: ScriptBlock = {
          ...block,
          content: item.content,
          htmlContent: item.htmlContent,
        };
        children.push(
          new Paragraph({
            alignment: mapDocxAlignment(block.textAlign),
            bullet: { level: 0 },
            spacing: { after: 80 },
            shading: block.highlightColor
              ? { type: ShadingType.CLEAR, fill: cleanColorHex(block.highlightColor) }
              : undefined,
            children: buildDocxInlineChildren(itemBlk, fontSpec, {
              size: 22,
              color: cleanColorHex(block.textColor),
            }),
          })
        );
      }
      continue;
    }

    if (block.type === 'numbered-list') {
      for (const item of getBlockListItems(block)) {
        const itemBlk: ScriptBlock = {
          ...block,
          content: item.content,
          htmlContent: item.htmlContent,
        };
        children.push(
          new Paragraph({
            alignment: mapDocxAlignment(block.textAlign),
            indent: { left: 360 },
            spacing: { after: 80 },
            shading: block.highlightColor
              ? { type: ShadingType.CLEAR, fill: cleanColorHex(block.highlightColor) }
              : undefined,
            children: [
              new TextRun({
                text: `${numberedIndex}. `,
                bold: true,
                font: fontSpec,
                size: 22,
                color: cleanColorHex(block.textColor) || '800020',
              }),
              ...buildDocxInlineChildren(itemBlk, fontSpec, {
                size: 22,
                color: cleanColorHex(block.textColor),
              }),
            ],
          })
        );
        numberedIndex++;
      }
      continue;
    }

    if (block.type === 'audio') {
      children.push(
        new Paragraph({
          spacing: { before: 100, after: 120 },
          shading: { type: ShadingType.CLEAR, fill: 'F3E6D5' },
          children: [
            new TextRun({
              text: `Audio Clip: ${block.audioTitle || block.audioId || 'Voice Note'}`,
              bold: true,
              font: fontSpec,
              size: 20,
              color: '800020',
            }),
          ],
        })
      );
      continue;
    }

    if (block.type === 'video') {
      children.push(
        new Paragraph({
          spacing: { before: 100, after: 120 },
          shading: { type: ShadingType.CLEAR, fill: 'F3E6D5' },
          children: [
            new TextRun({
              text: `Video Reference: ${block.videoCaption || block.videoUrl || 'Embedded Video'}`,
              bold: true,
              font: fontSpec,
              size: 20,
              color: '800020',
            }),
            ...(block.videoUrl
              ? [
                  new TextRun({
                    text: ` (${block.videoUrl})`,
                    font: fontSpec,
                    size: 18,
                    color: '6E6E73',
                  }),
                ]
              : []),
          ],
        })
      );
      continue;
    }

    if (block.type === 'image') {
      const imgRun = await loadImageRunFromMedia(
        block.imageId,
        520,
        undefined,
        preloadedMedia,
        desktopMediaDirect
      );
      if (imgRun) {
        children.push(
          new Paragraph({
            spacing: { before: 140, after: 60 },
            children: [imgRun],
          })
        );
      }
      if (!imgRun || block.imageCaption) {
        children.push(
          new Paragraph({
            spacing: { before: 40, after: 120 },
            children: [
              new TextRun({
                text: block.imageCaption || `[Image: ${block.imageId || 'Asset'}]`,
                italics: true,
                color: '6E6E73',
                font: fontSpec,
                size: 18,
              }),
            ],
          })
        );
      }
      continue;
    }

    children.push(
      new Paragraph({
        alignment: mapDocxAlignment(block.textAlign),
        spacing: { after: 120 },
        shading: block.highlightColor
          ? { type: ShadingType.CLEAR, fill: cleanColorHex(block.highlightColor) }
          : undefined,
        children: buildDocxInlineChildren(block, fontSpec, {
          size: 22,
          color: cleanColorHex(block.textColor),
        }),
      })
    );
  }

  const wordDoc = new Document({
    styles: {
      default: {
        document: {
          run: { font: fontSpec },
        },
        title: {
          run: { font: fontSpec },
        },
        heading1: {
          run: { font: fontSpec },
        },
        heading2: {
          run: { font: fontSpec },
        },
        heading3: {
          run: { font: fontSpec },
        },
        heading4: {
          run: { font: fontSpec },
        },
        heading5: {
          run: { font: fontSpec },
        },
        heading6: {
          run: { font: fontSpec },
        },
      },
    },
    sections: [{ children }],
  });

  return Packer.toBlob(wordDoc);
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
