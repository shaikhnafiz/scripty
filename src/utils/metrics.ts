import type { InfoTableData, ScriptBlock } from '../types/scripty';

export function countWordsInText(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function computeScriptMetrics(blocks: ScriptBlock[]): {
  wordCount: number;
  pageCount: number;
  durationMinutes: number;
} {
  let words = 0;

  for (const block of blocks) {
    if (block.label) {
      words += countWordsInText(block.label);
    }
    if (block.content) {
      words += countWordsInText(block.content);
    }
    if (block.tableData) {
      for (const row of block.tableData) {
        for (const cell of row) {
          words += countWordsInText(cell);
        }
      }
    }
    if (block.imageCaption) {
      words += countWordsInText(block.imageCaption);
    }
    if (block.audioTitle) {
      words += countWordsInText(block.audioTitle);
    }
    if (block.videoCaption) {
      words += countWordsInText(block.videoCaption);
    }
  }

  const pageCount = words === 0 ? 0 : Math.max(1, Math.round((words / 250) * 10) / 10);
  const durationMinutes =
    words === 0 ? 0 : Math.max(0.2, Math.round((words / 135) * 10) / 10);

  return {
    wordCount: words,
    pageCount,
    durationMinutes,
  };
}

export function extractInfoTable(blocks: ScriptBlock[]): InfoTableData | undefined {
  const found = blocks.find((b) => b.type === 'infotable' && b.infoTable);
  return found?.infoTable;
}

export function extractFirstInlineImageId(blocks: ScriptBlock[]): string | undefined {
  const found = blocks.find((b) => b.type === 'image' && b.imageId);
  return found?.imageId;
}

export function ensureTrailingParagraph(blocks: ScriptBlock[]): ScriptBlock[] {
  const last = blocks[blocks.length - 1];
  if (!last || last.type !== 'paragraph' || last.content.trim() !== '') {
    return [...blocks, { id: createId('blk'), type: 'paragraph', content: '' }];
  }

  let trimEnd = blocks.length;
  while (
    trimEnd > 1 &&
    blocks[trimEnd - 1].type === 'paragraph' &&
    blocks[trimEnd - 1].content === '' &&
    blocks[trimEnd - 2].type === 'paragraph' &&
    blocks[trimEnd - 2].content === ''
  ) {
    trimEnd--;
  }
  return trimEnd === blocks.length ? blocks : blocks.slice(0, trimEnd);
}

export function formatDuration(minutes: number): string {
  if (minutes <= 0) return '0m';
  const totalSeconds = Math.round(minutes * 60);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0) return `${mins}m`;
  return `${mins}m ${secs}s`;
}

export function formatFullDuration(minutes: number): string {
  if (minutes <= 0) return '0 sec';
  const totalSeconds = Math.round(minutes * 60);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins === 0) return `${secs} sec`;
  if (secs === 0) return `${mins} min`;
  return `${mins} min ${secs} sec`;
}

export function normalizeTemplateKeyword(input: string): string {
  return input
    .replace(/^#+/, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\u0980-\u09ff\s_-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatDateHeading(dateStr: string): string {
  const today = new Date().toISOString().slice(0, 10);
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);

  if (dateStr === today) return 'Today';
  if (dateStr === yesterday) return 'Yesterday';

  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function getInfoValueByColumnName(
  infoTable: InfoTableData | undefined,
  columnName: string
): string | string[] | boolean | undefined {
  if (!infoTable) return undefined;
  const col = infoTable.columns.find(
    (c) => c.name.trim().toLowerCase() === columnName.trim().toLowerCase()
  );
  if (!col) return undefined;
  return infoTable.values[col.id];
}
