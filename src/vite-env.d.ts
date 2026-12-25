/// <reference types="vite/client" />
import type {
  BackupRunOptions,
  PendingMassDeleteInfo,
  PersistedBackupState,
  QuitBackupProgressPayload,
  RestoreMainResult,
  RestoreSourcesInspection,
} from './types/scripty';

export type AppUpdateState =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface AppUpdateStatus {
  state: AppUpdateState;
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  progressPercent?: number;
  message?: string;
  canAutoDownload?: boolean;
  autoUpdate?: boolean;
}

export interface DesktopFolderStatus {
  mode: 'electron-fs' | 'indexeddb' | 'fs-access' | 'tauri';
  fsSupported: boolean;
  mainFolderConnected: boolean;
  mainFolderPath?: string;
  mainFolderName?: string;
  mainFolderUnavailable?: boolean;
  missingMainFolderPath?: string | null;
  backupFolderConnected: boolean;
  backupFolderPath?: string | null;
  backupFolderName?: string;
  lastBackupAt?: string | null;
  idbImported?: boolean;
  lockConflict?: boolean;
  downgradeLock?: {
    detectedSchemaVersion: number;
    writtenByAppVersion: string;
    currentSchemaVersion: number;
  } | null;
  workspaceId?: string | null;
  backupId?: string | null;
  backupState?: PersistedBackupState;
  pendingMassDelete?: PendingMassDeleteInfo | null;
  pendingMissingManifest?: boolean;
}

export interface DesktopReadResult<T> {
  status: 'ok' | 'recovered' | 'corrupt' | 'missing' | 'unavailable';
  data: T | null;
  recoveredFrom?: string;
  quarantinePath?: string | null;
  error?: string;
}

export interface BackupHistorySummary {
  exists: boolean;
  hasHistory: boolean;
  deletedArchiveCount: number;
  totalArchiveCount: number;
  fileCount: number;
  totalBytes: number;
}

export interface BackupFolderInspection {
  sameFolder: boolean;
  missingPreviousBackup?: boolean;
  invalidReason?: string;
  targetPath?: string;
  targetName?: string;
  effectiveTargetPath?: string;
  effectiveTargetName?: string;
  willIsolate?: boolean;
  existingWorkspaceOwner?: string;
  oldBackupPath?: string | null;
  oldBackupName?: string;
  oldHistory?: BackupHistorySummary;
}

export interface BackupSwitchResult {
  ok: boolean;
  error?: string;
  status: DesktopFolderStatus;
  lastBackupAt?: string | null;
  historyCopyResult?: {
    copiedFiles: number;
    skippedFiles: number;
    suffixedFiles: number;
  } | null;
}

export interface MainFolderInspection {
  sameFolder: boolean;
  hasExistingWorkspace: boolean;
  invalidReason?: string;
  targetPath?: string;
  targetName?: string;
  currentScriptCount?: number;
  currentUpdatedAt?: string | null;
  targetScriptCount?: number;
  targetUpdatedAt?: string | null;
  targetSchemaVersion?: number;
  hasActiveBackup?: boolean;
  activeBackupFolderName?: string;
}

export interface ScriptChunkLoadHead {
  isSegmented: boolean;
  metadata: unknown;
  blocks: unknown[];
  chunkIds: string[];
  loadedChunkIds: string[];
  chunkSize: number;
  blockCount: number;
  toc: Array<{
    id: string;
    type: string;
    text: string;
    chunkId: string;
    blockIndex: number;
  }>;
}

export interface ScriptDeltaPayload {
  scriptId: string;
  metadata: unknown;
  chunkIds: string[];
  dirtyChunks: Array<{ chunkId: string; blocks: unknown[] }>;
  blockCount: number;
  toc: Array<{
    id: string;
    type: string;
    text: string;
    chunkId: string;
    blockIndex: number;
  }>;
}
export interface WorkspaceSnapshotEntry {
  name: string;
  path: string;
  label?: string;
  createdAt?: string;
  appVersion?: string;
  schemaVersion?: number;
}

declare global {
  const __APP_VERSION__: string;

  interface Window {
    scriptyDesktop?: {
      isDesktop?: boolean;
      getAppVersion?: () => Promise<string>;
      getSystemFonts?: () => Promise<string[]>;
      getUpdateStatus?: () => Promise<AppUpdateStatus>;
      setAutoUpdateEnabled?: (enabled: boolean) => Promise<boolean>;
      checkForUpdates?: (options?: {
        autoUpdate?: boolean;
        silent?: boolean;
      }) => Promise<AppUpdateStatus>;
      downloadUpdate?: () => Promise<AppUpdateStatus>;
      installUpdate?: () => Promise<boolean>;
      openExternal?: (url: string) => Promise<boolean>;
      openExternalUrl?: (url: string) => Promise<boolean>;
      setTitleBarTheme?: (
        mode: boolean | 'light' | 'dark-app' | 'dark-night',
        persistAppDark?: boolean
      ) => Promise<boolean>;
      exportPdfFromHtml?: (htmlContent: string) => Promise<Uint8Array>;
      onUpdateStatus?: (callback: (status: AppUpdateStatus) => void) => () => void;
      onRequestFinalFlush?: (callback: () => void) => () => void;
      onQuitBackupProgress?: (callback: (payload: QuitBackupProgressPayload) => void) => () => void;
      notifyFinalFlushDone?: () => void;
      storage?: {
        init: () => Promise<DesktopFolderStatus>;
        getStatus: () => Promise<DesktopFolderStatus>;
        refreshStatus?: () => Promise<DesktopFolderStatus>;
        loadIndex: () => Promise<DesktopReadResult<unknown>>;
        saveIndex: (index: unknown) => Promise<boolean>;
        loadScript: (scriptId: string) => Promise<DesktopReadResult<unknown>>;
        loadScriptHead: (
          scriptId: string,
          initialChunkCount?: number
        ) => Promise<DesktopReadResult<ScriptChunkLoadHead>>;
        loadScriptChunks: (
          scriptId: string,
          chunkIds: string[]
        ) => Promise<Record<string, unknown[]>>;
        saveScript: (
          doc: unknown,
          docxBytes?: Uint8Array | null,
          docxFileName?: string
        ) => Promise<boolean>;
        saveScriptDelta: (delta: ScriptDeltaPayload) => Promise<{ fallbackRequired: boolean }>;
        appendOpLog: (scriptId: string, entry: unknown) => Promise<boolean>;
        deleteScript: (scriptId: string, docxFileName?: string) => Promise<boolean>;
        loadTemplates: () => Promise<DesktopReadResult<unknown>>;
        saveTemplates: (templates: unknown) => Promise<boolean>;
        saveMedia: (
          mediaId: string,
          bytes: Uint8Array,
          relativePath: string
        ) => Promise<boolean>;
        loadMedia: (mediaId: string) => Promise<Uint8Array | null>;
        deleteMedia: (mediaId: string) => Promise<boolean>;
        saveThumb: (mediaId: string, bytes: Uint8Array) => Promise<boolean>;
        saveDisplay: (mediaId: string, bytes: Uint8Array) => Promise<boolean>;
        saveFont: (fontId: string, bytes: Uint8Array, fileName: string) => Promise<boolean>;
        loadFont: (fontId: string, fileName?: string) => Promise<Uint8Array | null>;
        deleteFont: (fontId: string, fileName?: string) => Promise<boolean>;
        runBackupNow: (options?: BackupRunOptions) => Promise<string | null>;
        detachBackupFolder?: () => Promise<DesktopFolderStatus>;
        inspectRestoreSources?: () => Promise<RestoreSourcesInspection>;
        restoreMainFromBackup?: (slotId: 'current' | 'previous') => Promise<RestoreMainResult>;
        pickBackupFolder: () => Promise<DesktopFolderStatus | null>;
        pickBackupFolderInspect: () => Promise<BackupFolderInspection | null>;
        switchBackupFolder: (
          folderPath: string,
          options?: { copyHistory?: boolean; resetBackupId?: boolean }
        ) => Promise<BackupSwitchResult>;
        inspectBackupHistory: (backupPath: string) => Promise<BackupHistorySummary>;
        copyBackupHistory: (
          oldBackupPath: string,
          newBackupPath: string
        ) => Promise<{ copiedFiles: number; skippedFiles: number; suffixedFiles: number }>;
        pickFolderDialog: (titleText?: string) => Promise<string | null>;
        inspectMainFolder: (folderPath: string) => Promise<MainFolderInspection>;
        switchMainFolder: (
          folderPath: string,
          strategy?: 'merge-newer' | 'use-target' | 'replace-target' | 'copy-if-empty'
        ) => Promise<DesktopFolderStatus>;
        useDefaultFallback: () => Promise<DesktopFolderStatus>;
        importLegacyIdb: (bundle: unknown) => Promise<boolean>;
        createSnapshot: (label: string) => Promise<string | null>;
        listSnapshots: () => Promise<WorkspaceSnapshotEntry[]>;
        restoreScriptFromSnapshot: (
          scriptId: string,
          snapshotName: string
        ) => Promise<unknown>;
        unlockDowngrade: () => Promise<DesktopFolderStatus>;
        consumeNotices: () => Promise<string[]>;
        drain: () => Promise<boolean>;
      };
    };
    queryLocalFonts?: () => Promise<Array<{ family: string; fullName?: string; style?: string }>>;
  }
}

export {};
