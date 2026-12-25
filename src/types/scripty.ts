export type CardDisplayMode = 'thumbnail' | 'poster' | 'both' | 'hidden';
export type SpaceViewMode = 'gallery' | 'calendar' | 'table';
export type NavView = 'dashboard' | 'space' | 'editor' | 'archive' | 'settings';

export type BlockType =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'heading4'
  | 'heading5'
  | 'heading6'
  | 'bullet-list'
  | 'numbered-list'
  | 'todo'
  | 'toggle'
  | 'callout'
  | 'quote'
  | 'code'
  | 'table'
  | 'infotable'
  | 'image'
  | 'audio'
  | 'video'
  | 'divider';

export type InfoColumnType =
  | 'normal'
  | 'number'
  | 'dropdown'
  | 'multi-select'
  | 'checkbox'
  | 'progress'
  | 'rating';

export interface ProgressPropertyValue {
  value: number;
  max: number;
}

export interface InfoColumnDef {
  id: string;
  name: string;
  type: InfoColumnType;
  iconName?: string;
  options?: string[];
  optionColors?: Record<string, string>;
  accentColor?: string;
  chipColor?: string;
  ringColor?: string;
  starColor?: string;
  width?: number;
}

export type InfoCellValue = string | string[] | boolean | ProgressPropertyValue;

export interface InfoTableData {
  title?: string;
  columns: InfoColumnDef[];
  values: Record<string, InfoCellValue>;
  systemIcons?: {
    created?: string;
    updated?: string;
  };
}

export type BlockTextAlign = 'left' | 'center' | 'right' | 'justify';

export interface ScriptListItem {
  id: string;
  content: string;
  htmlContent?: string;
  checked?: boolean;
}

export interface ScriptBlock {
  id: string;
  type: BlockType;
  content: string;
  htmlContent?: string;
  textAlign?: BlockTextAlign;
  label?: string;
  checked?: boolean;
  listItems?: ScriptListItem[];
  calloutIcon?: string;
  codeLanguage?: string;
  textColor?: string;
  highlightColor?: string;
  collapsed?: boolean;
  badges?: string[];
  tableData?: string[][];
  infoTable?: InfoTableData;
  imageId?: string;
  imageCaption?: string;
  audioId?: string;
  audioTitle?: string;
  videoUrl?: string;
  videoCaption?: string;
}

export interface Space {
  id: string;
  name: string;
  icon: string;
  iconType?: 'lucide' | 'image';
  iconName?: string;
  imageDataUrl?: string;
  color: string;
  coverMediaId?: string;
  coverPositionY?: number; // 0..100 vertical object-position percentage
  dpMediaId?: string;
  viewMode: SpaceViewMode;
  displayMode: CardDisplayMode;
  sortBy: string; // 'date-desc' | 'date-asc' | 'updated-desc' | 'title-asc' | 'col:<columnName>'
  createdAt: string;
}

export interface CreateSpacePayload {
  name: string;
  iconType: 'lucide' | 'image';
  iconName: string;
  color: string;
  imageBlob?: Blob;
  imageDataUrl?: string;
}

export type BodyFontSizePreset = 'default' | 'medium' | 'comfortable' | 'large';
export type SpotlightIntensity = 'subtle' | 'focused' | 'wide';
export type WriterMode = 'off' | 'day' | 'night';

export interface WriterModePrefs {
  spotlightIntensity: SpotlightIntensity;
  lineFocusDimming: boolean;
  carriageRail: boolean;
  dayCarriageSlider?: boolean;
  typewriterSliderEnabled?: boolean;
  lampEnabled?: boolean;
}

export interface ScriptTypography {
  primaryFont?: string | null;
  secondaryFont?: string | null;
}

export interface ScriptMetadata {
  id: string;
  spaceId: string;
  title: string;
  date: string; // YYYY-MM-DD
  thumbnailMediaId?: string;
  posterMediaId?: string;
  firstInlineImageId?: string; // Smart fallback when neither thumbnail nor poster is set
  displayModeOverride?: CardDisplayMode;
  appliedTemplateId?: string;
  templateBodyFontSizePreset?: BodyFontSizePreset;
  bodyFontSizePreset?: BodyFontSizePreset;
  typography?: ScriptTypography;
  infoTable?: InfoTableData;
  wordCount: number;
  pageCount: number;
  durationMinutes: number;
  createdAt: string;
  updatedAt: string;
  docxFileName?: string;
  mediaRefs?: string[];
  archivedAt?: string;
  purgeAt?: string;
  retentionDays?: number;
  retentionMode?: 'default' | 'custom';
}

export interface ScriptDocument {
  metadata: ScriptMetadata;
  blocks: ScriptBlock[];
}

export interface TemplateBlockDraft {
  type: BlockType;
  content: string;
  htmlContent?: string;
  textAlign?: BlockTextAlign;
  label?: string;
  checked?: boolean;
  calloutIcon?: string;
  codeLanguage?: string;
  textColor?: string;
  highlightColor?: string;
  collapsed?: boolean;
  badges?: string[];
  tableData?: string[][];
  infoTable?: InfoTableData;
}

export interface ScriptTemplate {
  id: string;
  name: string;
  keyword: string; // saved with #keyword shortcut (without leading #)
  blocks: TemplateBlockDraft[];
  previewMediaId?: string;
  thumbnailMediaId?: string;
  posterMediaId?: string;
  paragraphFontSize?: BodyFontSizePreset;
  paragraphLineHeight?: string;
  typography?: ScriptTypography;
  createdAt: string;
  updatedAt: string;
}

export interface CustomFontFacePart {
  mediaId: string;
  fileName: string;
  weight?: string;
  style?: string;
  unicodeRange?: string;
  subset?: string;
}

export interface CustomFont {
  id: string;
  family: string;
  fileName: string;
  mediaId: string;
  format: 'ttf' | 'otf' | 'woff2';
  scriptTarget: 'bangla' | 'english' | 'primary' | 'secondary';
  source?: 'local' | 'google';
  subsets?: string[];
  faces?: CustomFontFacePart[];
  addedAt: string;
}

export type DashboardSectionId = 'metrics' | 'recent' | 'templates';

export type WidgetKind =
  | 'week-scripts'
  | 'month-scripts'
  | 'total-scripts'
  | 'total-words'
  | 'total-pages'
  | 'total-runtime'
  | 'recent-scripts';

export interface DashboardWidget {
  id: string;
  title: string;
  kind: WidgetKind;
  spaceId: string; // 'all' or specific space id
  size: 'sm' | 'md' | 'lg';
  recentViewMode?: 'poster' | 'thumbnail';
}

export interface FutureCloudSyncHook {
  enabled: false;
  provider: 'google-drive' | null;
  note: string;
}

export type AppThemeMode = 'light' | 'dark' | 'system';

export type BadgeColorId = 'burgundy' | 'rose' | 'amber' | 'sage' | 'slate' | 'plum';

export interface ScriptBadge {
  id: string;
  label: string;
  color: BadgeColorId | string;
  builtIn?: boolean;
}

export interface TimingPacingPrefs {
  enabled: boolean;
  wpm: number;
}

export type BackupErrorCode =
  | 'DISCONNECTED'
  | 'MISSING_MANIFEST'
  | 'MASS_DELETE_HOLD'
  | 'EPERM'
  | 'EBUSY'
  | 'ENOSPC'
  | 'ABORTED'
  | 'UNKNOWN';

export interface PendingMassDeleteInfo {
  previousScriptCount: number;
  currentScriptCount: number;
  missingCount: number;
  missingScriptIds: string[];
}

export interface PersistedBackupState {
  workspaceId: string | null;
  needsCatchUp: boolean;
  pendingSince: string | null;
  lastAttemptedAt: string | null;
  lastErrorCode: BackupErrorCode | null;
  lastErrorMessage: string | null;
  pendingMassDelete?: PendingMassDeleteInfo | null;
  pendingMissingManifest?: boolean;
}

export interface BackupRunOptions {
  confirmMassDelete?: boolean;
  confirmFreshBackup?: boolean;
}

export interface QuitBackupProgressPayload {
  phase: 'backing-up' | 'done' | 'deferred';
  reason?: string;
  lastBackupAt?: string;
}

export interface RestoreSlotInfo {
  id: 'current' | 'previous';
  label: string;
  available: boolean;
  timestamp: string | null;
  scriptCount: number;
  isLegacy?: boolean;
}

export interface RestoreSourcesInspection {
  connected: boolean;
  backupFolderPath?: string | null;
  slots: RestoreSlotInfo[];
}

export interface RestoreMainResult {
  ok: boolean;
  restoredFrom?: 'current' | 'previous';
  snapshotPath?: string | null;
  error?: string;
  status: unknown;
}

export interface AppSettings {
  theme?: AppThemeMode;
  mainFolderName?: string;
  backupFolderName?: string;
  defaultDisplayMode: CardDisplayMode;
  writingEffectsEnabled: boolean;
  inspectorPinned?: boolean;
  writerModePrefs?: WriterModePrefs;
  banglaFont: string;
  englishFont: string;
  customFonts: CustomFont[];
  dashboardWidgets: DashboardWidget[];
  dashboardSectionOrder?: DashboardSectionId[];
  backupDebounceMs: number;
  lastBackupAt?: string;
  defaultArchiveRetentionDays?: number;
  autoUpdate?: boolean;
  customBadges?: ScriptBadge[];
  timingPacing?: TimingPacingPrefs;
  /** Reserved unused hook for future Google Drive sync; intentionally disabled. */
  futureCloudSync: FutureCloudSyncHook;
}

export interface MediaAssetRef {
  id: string;
  relativePath: string;
  mimeType: string;
  fileName: string;
  createdAt: string;
}

export interface WorkspaceIndex {
  version: number;
  spaces: Space[];
  scripts: ScriptMetadata[];
  media: Record<string, MediaAssetRef>;
  settings: AppSettings;
  updatedAt: string;
}
