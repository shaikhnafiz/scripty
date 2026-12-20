import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { InfoCellValue, ScriptBlock, ScriptDocument } from '../../types/scripty';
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

function cleanColorHex(color?: string): string | undefined {
  if (!color) return undefined;
  return color.replace('#', '').toUpperCase();
}

function formatInfoValue(val: InfoCellValue | undefined): string {
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (Array.isArray(val)) return val.join(', ');
  return val ?? '';
}

export async function generateDocxBlob(
  doc: ScriptDocument,
  primaryFontName = 'Inter'
): Promise<Blob> {
  const { metadata, blocks } = doc;
  const children: (Paragraph | Table)[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [
        new TextRun({
          text: metadata.title || 'Untitled Script',
          bold: true,
          font: primaryFontName,
          size: 48,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 220 },
      children: [
        new TextRun({
          text: `Date: ${metadata.date}  |  Words: ${metadata.wordCount}  |  Pages: ${metadata.pageCount}  |  Est. ${metadata.durationMinutes}m`,
          color: '6E6E73',
          size: 20,
          font: primaryFontName,
        }),
      ],
    }),
  ];

  for (const block of blocks) {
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
      const cols = block.infoTable.columns;
      const values = block.infoTable.values;
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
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
                            font: primaryFontName,
                            size: 20,
                          }),
                        ],
                      }),
                    ],
                  })
              ),
            }),
            new TableRow({
              children: cols.map(
                (col) =>
                  new TableCell({
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: formatInfoValue(values[col.id]),
                            font: primaryFontName,
                            size: 20,
                          }),
                        ],
                      }),
                    ],
                  })
              ),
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
              new TextRun({ text: block.label, bold: true, font: primaryFontName, size: 22 }),
            ],
          })
        );
      }
      const rows = block.tableData.map(
        (row, rIdx) =>
          new TableRow({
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
                          font: primaryFontName,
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
          spacing: { before: 200, after: 100 },
          children: [
            new TextRun({
              text: block.content,
              font: primaryFontName,
              color: cleanColorHex(block.textColor),
            }),
          ],
        })
      );
      continue;
    }

    if (block.type === 'toggle') {
      if (block.label) {
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_3,
            spacing: { before: 160, after: 60 },
            children: [
              new TextRun({
                text: block.label,
                bold: true,
                color: '007AFF',
                font: primaryFontName,
                size: 24,
              }),
            ],
          })
        );
      }
      children.push(
        new Paragraph({
          spacing: { after: 140 },
          shading: block.highlightColor
            ? { type: ShadingType.CLEAR, fill: cleanColorHex(block.highlightColor) || 'F5F5F7' }
            : undefined,
          children: [
            new TextRun({
              text: block.content,
              font: primaryFontName,
              size: 22,
              color: cleanColorHex(block.textColor),
            }),
          ],
        })
      );
      continue;
    }

    if (block.type === 'quote') {
      children.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          indent: { left: 420 },
          border: {
            left: { style: BorderStyle.SINGLE, size: 16, color: '007AFF' },
          },
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({
              text: block.content,
              italics: true,
              font: primaryFontName,
              size: 22,
              color: cleanColorHex(block.textColor) || '3A3A3C',
            }),
          ],
        })
      );
      continue;
    }

    if (block.type === 'image') {
      let imageAdded = false;
      if (block.imageId) {
        try {
          const blob = await storageService.getMediaBlob(block.imageId);
          if (blob) {
            const buffer = await blob.arrayBuffer();
            const mime = blob.type.toLowerCase();
            const imgType = mime.includes('png')
              ? 'png'
              : mime.includes('gif')
                ? 'gif'
                : 'jpg';
            children.push(
              new Paragraph({
                spacing: { before: 140, after: 60 },
                children: [
                  new ImageRun({
                    data: buffer,
                    transformation: { width: 460, height: 260 },
                    type: imgType,
                  }),
                ],
              })
            );
            imageAdded = true;
          }
        } catch {
          // Fallback to caption text if unsupported format
        }
      }
      if (!imageAdded || block.imageCaption) {
        children.push(
          new Paragraph({
            spacing: { before: 40, after: 120 },
            children: [
              new TextRun({
                text: block.imageCaption || `[Image: ${block.imageId || 'Asset'}]`,
                italics: true,
                color: '6E6E73',
                font: primaryFontName,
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
        spacing: { after: 120 },
        shading: block.highlightColor
          ? { type: ShadingType.CLEAR, fill: cleanColorHex(block.highlightColor) }
          : undefined,
        children: [
          new TextRun({
            text: block.content,
            font: primaryFontName,
            size: 22,
            color: cleanColorHex(block.textColor),
          }),
        ],
      })
    );
  }

  const wordDoc = new Document({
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
