import type {
  InfoCellValue,
  InfoColumnDef,
  InfoTableData,
  ProgressPropertyValue,
  ScriptBlock,
  TimingPacingPrefs,
} from '../types/scripty';

const WORD_CHAR_RE = /[\p{L}\p{N}]/u;

export const DEFAULT_SPEAKING_WPM = 145;
export const MIN_SPEAKING_WPM = 90;
export const MAX_SPEAKING_WPM = 240;

export function clampSpeakingWpm(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SPEAKING_WPM;
  return Math.min(MAX_SPEAKING_WPM, Math.max(MIN_SPEAKING_WPM, Math.round(num)));
}

export function normalizeTimingPacingPrefs(
  prefs?: Partial<TimingPacingPrefs> | null
): TimingPacingPrefs {
  return {
    enabled: Boolean(prefs?.enabled),
    wpm: clampSpeakingWpm(prefs?.wpm),
  };
}

export function estimateSpeakingSeconds(words: number, wpm: number): number {
  if (!Number.isFinite(words) || words <= 0) return 0;
  const safeWpm = clampSpeakingWpm(wpm);
  return Math.max(1, Math.round((words / safeWpm) * 60));
}

export function formatCompactSpeakingTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0s';
  const secs = Math.round(totalSeconds);
  if (secs < 60) return `~${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return rem === 0 ? `~${mins}m` : `~${mins}m ${rem}s`;
}

export function countWordsInText(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  let count = 0;
  const tokens = cleaned.split(/\s+/);
  for (const token of tokens) {
    if (token && WORD_CHAR_RE.test(token)) {
      count += 1;
    }
  }
  return count;
}

const blockWordCountCache = new WeakMap<ScriptBlock, number>();

export function countBlockWords(block: ScriptBlock): number {
  const cached = blockWordCountCache.get(block);
  if (cached !== undefined) return cached;
  let words = 0;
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
  blockWordCountCache.set(block, words);
  return words;
}

export function metricsFromWordCount(words: number): {
  wordCount: number;
  pageCount: number;
  durationMinutes: number;
} {
  const safeWords = Math.max(0, words);
  const pageCount =
    safeWords === 0 ? 0 : Math.max(1, Math.round((safeWords / 250) * 10) / 10);
  const durationMinutes =
    safeWords === 0 ? 0 : Math.max(0.2, Math.round((safeWords / 135) * 10) / 10);

  return {
    wordCount: safeWords,
    pageCount,
    durationMinutes,
  };
}

export function countBlocksWords(blocks: ScriptBlock[]): number {
  let words = 0;
  for (const block of blocks) {
    words += countBlockWords(block);
  }
  return words;
}

export function computeIncrementalScriptMetrics(
  prevWordCount: number,
  removed: ScriptBlock[],
  inserted: ScriptBlock[]
): {
  wordCount: number;
  pageCount: number;
  durationMinutes: number;
} {
  let delta = 0;
  for (const block of inserted) {
    delta += countBlockWords(block);
  }
  for (const block of removed) {
    delta -= countBlockWords(block);
  }
  return metricsFromWordCount(prevWordCount + delta);
}

export function computeScriptMetrics(blocks: ScriptBlock[]): {
  wordCount: number;
  pageCount: number;
  durationMinutes: number;
} {
  return metricsFromWordCount(countBlocksWords(blocks));
}

export function extractInfoTable(blocks: ScriptBlock[]): InfoTableData | undefined {
  const found = blocks.find((b) => b.type === 'infotable' && b.infoTable);
  return found?.infoTable;
}

export function extractFirstInlineImageId(blocks: ScriptBlock[]): string | undefined {
  const found = blocks.find((b) => b.type === 'image' && b.imageId);
  return found?.imageId;
}

export function extractMediaRefsFromBlocks(blocks: ScriptBlock[]): string[] {
  const refs = new Set<string>();
  for (const blk of blocks) {
    if (blk.imageId) refs.add(blk.imageId);
    if (blk.audioId) refs.add(blk.audioId);
  }
  return Array.from(refs);
}

export function collectScriptMediaRefs(
  meta: {
    thumbnailMediaId?: string;
    posterMediaId?: string;
    firstInlineImageId?: string;
  },
  blocks: ScriptBlock[]
): string[] {
  const refs = new Set<string>(extractMediaRefsFromBlocks(blocks));
  if (meta.thumbnailMediaId) refs.add(meta.thumbnailMediaId);
  if (meta.posterMediaId) refs.add(meta.posterMediaId);
  if (meta.firstInlineImageId) refs.add(meta.firstInlineImageId);
  return Array.from(refs);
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

function roundMetricDecimal(n: number): number {
  return Math.round(n * 100) / 100;
}

export function clampProgressRating(
  value: number,
  max: number
): ProgressPropertyValue {
  const safeMax = Number.isFinite(max) && max > 0 ? roundMetricDecimal(max) : 10;
  const rawVal = Number.isFinite(value) ? value : 0;
  const clamped = Math.min(Math.max(0, rawVal), safeMax);
  return {
    value: roundMetricDecimal(clamped),
    max: safeMax,
  };
}

export function normalizeRatingValue(
  raw: InfoCellValue | number | null | undefined
): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Partial<ProgressPropertyValue>;
    if (typeof obj.value === 'number' && Number.isFinite(obj.value)) {
      return roundMetricDecimal(Math.max(0, obj.value));
    }
    return null;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return roundMetricDecimal(Math.max(0, raw));
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const slashMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/);
    const num = slashMatch ? Number.parseFloat(slashMatch[1]) : Number.parseFloat(trimmed);
    if (Number.isFinite(num)) {
      return roundMetricDecimal(Math.max(0, num));
    }
  }
  return null;
}

export function normalizeProgressRatingValue(
  raw: InfoCellValue | number | null | undefined,
  defaultMax = 10
): ProgressPropertyValue | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Partial<ProgressPropertyValue>;
    const maxNum = typeof obj.max === 'number' && Number.isFinite(obj.max) && obj.max > 0
      ? obj.max
      : defaultMax;
    const valNum = typeof obj.value === 'number' && Number.isFinite(obj.value)
      ? obj.value
      : 0;
    return clampProgressRating(valNum, maxNum);
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return clampProgressRating(raw, defaultMax);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const slashMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/);
    if (slashMatch) {
      const valNum = Number.parseFloat(slashMatch[1]);
      const maxNum = Number.parseFloat(slashMatch[2]);
      if (Number.isFinite(valNum) && Number.isFinite(maxNum) && maxNum > 0) {
        return clampProgressRating(valNum, maxNum);
      }
    }
    const singleNum = Number.parseFloat(trimmed);
    if (Number.isFinite(singleNum)) {
      return clampProgressRating(singleNum, defaultMax);
    }
  }
  return null;
}

export function resolveColumnValue(
  infoTable: InfoTableData | undefined,
  col: InfoColumnDef
): InfoCellValue | undefined {
  if (!infoTable || !infoTable.values) return undefined;
  if (Object.prototype.hasOwnProperty.call(infoTable.values, col.id)) {
    return infoTable.values[col.id];
  }
  if (Object.prototype.hasOwnProperty.call(infoTable.values, col.name)) {
    return infoTable.values[col.name];
  }
  const targetName = col.name.trim().toLowerCase();
  for (const [key, value] of Object.entries(infoTable.values)) {
    if (key.trim().toLowerCase() === targetName) {
      return value;
    }
  }
  return undefined;
}

export function hasVisiblePropertyValue(
  val: InfoCellValue | undefined,
  col: InfoColumnDef
): boolean {
  if (val === undefined || val === null) return false;
  if (col.type === 'progress') {
    return normalizeProgressRatingValue(val, 10) !== null;
  }
  if (col.type === 'rating') {
    return normalizeRatingValue(val) !== null;
  }
  if (typeof val === 'boolean') {
    return true;
  }
  if (typeof val === 'number') {
    return !Number.isNaN(val);
  }
  if (Array.isArray(val)) {
    return val.length > 0;
  }
  if (typeof val === 'string') {
    return val.trim().length > 0;
  }
  return false;
}

export function formatPropertyValueText(
  val: InfoCellValue | undefined,
  col?: InfoColumnDef
): string {
  if (val === undefined || val === null) return '';
  if (col?.type === 'rating') {
    const rat = normalizeRatingValue(val);
    return rat !== null ? String(rat) : '';
  }
  if (col?.type === 'progress') {
    const norm = normalizeProgressRatingValue(val, 10);
    return norm ? `${norm.value}/${norm.max}` : '';
  }
  if (typeof val === 'object' && !Array.isArray(val)) {
    const norm = normalizeProgressRatingValue(val, 10);
    return norm ? `${norm.value}/${norm.max}` : '';
  }
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (Array.isArray(val)) return val.join(', ');
  return String(val);
}

export function getInfoValueByColumnName(
  infoTable: InfoTableData | undefined,
  columnName: string
): InfoCellValue | undefined {
  if (!infoTable) return undefined;
  const col = infoTable.columns.find(
    (c) => c.name.trim().toLowerCase() === columnName.trim().toLowerCase()
  );
  if (!col) return undefined;
  return resolveColumnValue(infoTable, col);
}
