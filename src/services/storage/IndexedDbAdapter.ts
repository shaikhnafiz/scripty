import type { ScriptDocument, ScriptTemplate, WorkspaceIndex } from '../../types/scripty';
import type { FolderConnectionStatus, StorageAdapter } from './StorageAdapter';

const DB_NAME = 'scripty_local_db';
const DB_VERSION = 1;

const STORES = {
  KV: 'kv',
  SCRIPTS: 'scripts',
  DOCX: 'docx',
  MEDIA: 'media',
  FONTS: 'fonts',
} as const;

export class IndexedDbAdapter implements StorageAdapter {
  readonly mode = 'indexeddb' as const;
  private db: IDBDatabase | null = null;

  async init(): Promise<void> {
    if (this.db) return;
    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        Object.values(STORES).forEach((storeName) => {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName);
          }
        });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  getStatus(): FolderConnectionStatus {
    return {
      mode: 'indexeddb',
      fsSupported: typeof window !== 'undefined' && 'showDirectoryPicker' in window,
      mainFolderConnected: false,
      backupFolderConnected: false,
    };
  }

  async pickMainFolder(): Promise<string | null> {
    return null;
  }

  async pickBackupFolder(): Promise<string | null> {
    return null;
  }

  private async get<T>(storeName: string, key: string): Promise<T | null> {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  private async put<T>(storeName: string, key: string, value: T): Promise<void> {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  private async del(storeName: string, key: string): Promise<void> {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async loadIndex(): Promise<WorkspaceIndex | null> {
    return this.get<WorkspaceIndex>(STORES.KV, 'workspace_index');
  }

  async saveIndex(index: WorkspaceIndex): Promise<void> {
    await this.put(STORES.KV, 'workspace_index', index);
  }

  async loadScript(scriptId: string): Promise<ScriptDocument | null> {
    return this.get<ScriptDocument>(STORES.SCRIPTS, scriptId);
  }

  async saveScript(doc: ScriptDocument, docxBlob?: Blob): Promise<void> {
    await this.put(STORES.SCRIPTS, doc.metadata.id, doc);
    if (docxBlob) {
      await this.put(STORES.DOCX, doc.metadata.id, docxBlob);
    }
  }

  async deleteScript(scriptId: string, _docxFileName?: string): Promise<void> {
    await this.del(STORES.SCRIPTS, scriptId);
    await this.del(STORES.DOCX, scriptId);
  }

  async loadTemplates(): Promise<ScriptTemplate[] | null> {
    return this.get<ScriptTemplate[]>(STORES.KV, 'templates');
  }

  async saveTemplates(templates: ScriptTemplate[]): Promise<void> {
    await this.put(STORES.KV, 'templates', templates);
  }

  async saveMedia(mediaId: string, blob: Blob, _relativePath: string): Promise<void> {
    await this.put(STORES.MEDIA, mediaId, blob);
  }

  async loadMediaBlob(mediaId: string): Promise<Blob | null> {
    return this.get<Blob>(STORES.MEDIA, mediaId);
  }

  async deleteMedia(mediaId: string): Promise<void> {
    await this.del(STORES.MEDIA, mediaId);
  }

  async saveFontFile(fontId: string, blob: Blob, _fileName: string): Promise<void> {
    await this.put(STORES.FONTS, fontId, blob);
  }

  async loadFontBuffer(fontId: string): Promise<ArrayBuffer | null> {
    const blob = await this.get<Blob>(STORES.FONTS, fontId);
    if (!blob) return null;
    return blob.arrayBuffer();
  }

  async runBackupNow(): Promise<string | null> {
    const index = await this.loadIndex();
    const templates = await this.loadTemplates();
    if (!index) return null;
    const now = new Date().toISOString();
    await this.put(STORES.KV, 'backup_snapshot', {
      index,
      templates,
      backedUpAt: now,
    });
    return now;
  }
}
