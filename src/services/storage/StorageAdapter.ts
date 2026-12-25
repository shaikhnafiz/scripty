import type {
  BackupRunOptions,
  PendingMassDeleteInfo,
  PersistedBackupState,
  ScriptDocument,
  ScriptTemplate,
  WorkspaceIndex,
} from '../../types/scripty';

export type StorageBackendMode = 'indexeddb' | 'fs-access' | 'electron-fs' | 'tauri';

export interface FolderConnectionStatus {
  mode: StorageBackendMode;
  fsSupported: boolean;
  mainFolderConnected: boolean;
  mainFolderName?: string;
  mainFolderPath?: string;
  mainFolderUnavailable?: boolean;
  missingMainFolderPath?: string | null;
  backupFolderConnected: boolean;
  backupFolderName?: string;
  backupFolderPath?: string | null;
  lastBackupAt?: string | null;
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

/**
 * Platform-agnostic StorageAdapter interface.
 * Web prototype uses IndexedDB + File System Access API.
 * Future Tauri v2 desktop build can implement this interface via Rust/tauri-plugin-fs
 * with zero UI rewrite.
 */
export interface StorageAdapter {
  readonly mode: StorageBackendMode;
  init(): Promise<void>;
  getStatus(): FolderConnectionStatus;
  pickMainFolder(): Promise<string | null>;
  pickBackupFolder(): Promise<string | null>;

  loadIndex(): Promise<WorkspaceIndex | null>;
  saveIndex(index: WorkspaceIndex): Promise<void>;

  loadScript(scriptId: string): Promise<ScriptDocument | null>;
  saveScript(doc: ScriptDocument, docxBlob?: Blob): Promise<void>;
  deleteScript(scriptId: string, docxFileName?: string): Promise<void>;

  loadTemplates(): Promise<ScriptTemplate[] | null>;
  saveTemplates(templates: ScriptTemplate[]): Promise<void>;

  saveMedia(mediaId: string, blob: Blob, relativePath: string): Promise<void>;
  loadMediaBlob(mediaId: string): Promise<Blob | null>;
  deleteMedia(mediaId: string): Promise<void>;

  saveFontFile(fontId: string, blob: Blob, fileName: string): Promise<void>;
  loadFontBuffer(fontId: string, fileName?: string): Promise<ArrayBuffer | null>;
  deleteFontFile(fontId: string, fileName?: string): Promise<void>;

  runBackupNow(options?: BackupRunOptions): Promise<string | null>;
}
