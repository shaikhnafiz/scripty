import type { ScriptDocument, ScriptTemplate, WorkspaceIndex } from '../../types/scripty';
import type { FolderConnectionStatus, StorageAdapter } from './StorageAdapter';
import {
  isValidScriptDocument,
  isValidTemplatesList,
  isValidWorkspaceIndex,
} from './jsonValidation';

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

  private recoveredNotice: string | null = null;

  consumeRecoveryNotice(): string | null {
    const note = this.recoveredNotice;
    this.recoveredNotice = null;
    return note;
  }

  private async putMany(
    entries: { storeName: string; key: string; value: unknown }[]
  ): Promise<void> {
    await this.init();
    const storeNames = Array.from(new Set(entries.map((e) => e.storeName)));
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(storeNames, 'readwrite');
      for (const entry of entries) {
        tx.objectStore(entry.storeName).put(entry.value, entry.key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async loadIndex(): Promise<WorkspaceIndex | null> {
    const primary = await this.get<unknown>(STORES.KV, 'workspace_index');
    if (isValidWorkspaceIndex(primary)) return primary;

    const bak = await this.get<unknown>(STORES.KV, 'workspace_index_bak');
    if (isValidWorkspaceIndex(bak)) {
      if (primary !== null) {
        this.recoveredNotice = 'Recovered workspace index from last-known-good backup.';
      }
      await this.put(STORES.KV, 'workspace_index', bak);
      return bak;
    }
    return null;
  }

  async saveIndex(index: WorkspaceIndex): Promise<void> {
    if (!isValidWorkspaceIndex(index)) {
      throw new Error('Refusing to persist invalid workspace index');
    }
    const existing = await this.get<unknown>(STORES.KV, 'workspace_index');
    const ops: { storeName: string; key: string; value: unknown }[] = [
      { storeName: STORES.KV, key: 'workspace_index', value: index },
    ];
    if (isValidWorkspaceIndex(existing)) {
      ops.push({ storeName: STORES.KV, key: 'workspace_index_bak', value: existing });
    }
    await this.putMany(ops);
  }

  async loadScript(scriptId: string): Promise<ScriptDocument | null> {
    const primary = await this.get<unknown>(STORES.SCRIPTS, scriptId);
    if (isValidScriptDocument(primary)) return primary;

    const bak = await this.get<unknown>(STORES.KV, `script_bak:${scriptId}`);
    if (isValidScriptDocument(bak)) {
      if (primary !== null) {
        this.recoveredNotice = `Recovered "${bak.metadata.title || 'Untitled Script'}" from local backup.`;
      }
      await this.put(STORES.SCRIPTS, scriptId, bak);
      return bak;
    }
    return null;
  }

  async saveScript(doc: ScriptDocument, docxBlob?: Blob): Promise<void> {
    if (!isValidScriptDocument(doc)) {
      throw new Error('Refusing to persist invalid script document');
    }
    const existing = await this.get<unknown>(STORES.SCRIPTS, doc.metadata.id);
    const ops: { storeName: string; key: string; value: unknown }[] = [
      { storeName: STORES.SCRIPTS, key: doc.metadata.id, value: doc },
    ];
    if (isValidScriptDocument(existing)) {
      ops.push({ storeName: STORES.KV, key: `script_bak:${doc.metadata.id}`, value: existing });
    }
    if (docxBlob) {
      ops.push({ storeName: STORES.DOCX, key: doc.metadata.id, value: docxBlob });
    }
    await this.putMany(ops);
  }

  async deleteScript(scriptId: string, _docxFileName?: string): Promise<void> {
    await this.del(STORES.SCRIPTS, scriptId);
    await this.del(STORES.KV, `script_bak:${scriptId}`);
    await this.del(STORES.DOCX, scriptId);
  }

  async loadTemplates(): Promise<ScriptTemplate[] | null> {
    const primary = await this.get<unknown>(STORES.KV, 'templates');
    if (isValidTemplatesList(primary)) return primary;

    const bak = await this.get<unknown>(STORES.KV, 'templates_bak');
    if (isValidTemplatesList(bak)) {
      if (primary !== null) {
        this.recoveredNotice = 'Recovered templates from last-known-good backup.';
      }
      await this.put(STORES.KV, 'templates', bak);
      return bak;
    }
    return null;
  }

  async saveTemplates(templates: ScriptTemplate[]): Promise<void> {
    if (!isValidTemplatesList(templates)) {
      throw new Error('Refusing to persist invalid templates list');
    }
    const existing = await this.get<unknown>(STORES.KV, 'templates');
    const ops: { storeName: string; key: string; value: unknown }[] = [
      { storeName: STORES.KV, key: 'templates', value: templates },
    ];
    if (isValidTemplatesList(existing)) {
      ops.push({ storeName: STORES.KV, key: 'templates_bak', value: existing });
    }
    await this.putMany(ops);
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

  async loadFontBuffer(fontId: string, _fileName?: string): Promise<ArrayBuffer | null> {
    const blob = await this.get<Blob>(STORES.FONTS, fontId);
    if (!blob) return null;
    return blob.arrayBuffer();
  }

  async deleteFontFile(fontId: string, _fileName?: string): Promise<void> {
    await this.del(STORES.FONTS, fontId);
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

  private async getAllEntries<T>(storeName: string): Promise<Array<{ key: string; value: T }>> {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const result: Array<{ key: string; value: T }> = [];
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          result.push({ key: String(cursor.key), value: cursor.value as T });
          cursor.continue();
        } else {
          resolve(result);
        }
      };
      req.onerror = () => reject(req.error);
    });
  }

  async exportLegacyBundle(): Promise<{
    index: WorkspaceIndex | null;
    templates: ScriptTemplate[] | null;
    scripts: ScriptDocument[];
    media: Array<{ id: string; relativePath: string; bytes: Uint8Array }>;
    fonts: Array<{ id: string; fileName: string; bytes: Uint8Array }>;
    docx: Array<{ fileName: string; bytes: Uint8Array }>;
  } | null> {
    const index = await this.loadIndex();
    if (!index) return null;
    const templates = await this.loadTemplates();
    const scriptRows = await this.getAllEntries<ScriptDocument>(STORES.SCRIPTS);
    const scripts = scriptRows.map((r) => r.value).filter(isValidScriptDocument);

    const mediaRows = await this.getAllEntries<Blob>(STORES.MEDIA);
    const media: Array<{ id: string; relativePath: string; bytes: Uint8Array }> = [];
    for (const row of mediaRows) {
      if (row.value instanceof Blob) {
        const buf = await row.value.arrayBuffer();
        const relPath = index.media?.[row.key]?.relativePath || row.key;
        media.push({ id: row.key, relativePath: relPath, bytes: new Uint8Array(buf) });
      }
    }

    const fontRows = await this.getAllEntries<Blob>(STORES.FONTS);
    const fontNameMap = new Map<string, string>();
    for (const cf of index.settings?.customFonts || []) {
      if (cf.faces && cf.faces.length > 0) {
        for (const p of cf.faces) fontNameMap.set(p.mediaId, p.fileName);
      } else {
        fontNameMap.set(cf.mediaId, cf.fileName);
      }
    }
    const fonts: Array<{ id: string; fileName: string; bytes: Uint8Array }> = [];
    for (const row of fontRows) {
      if (row.value instanceof Blob) {
        const buf = await row.value.arrayBuffer();
        fonts.push({
          id: row.key,
          fileName: fontNameMap.get(row.key) || row.key,
          bytes: new Uint8Array(buf),
        });
      }
    }

    const docxRows = await this.getAllEntries<Blob>(STORES.DOCX);
    const docx: Array<{ fileName: string; bytes: Uint8Array }> = [];
    for (const row of docxRows) {
      if (row.value instanceof Blob) {
        const buf = await row.value.arrayBuffer();
        const meta = index.scripts.find((s) => s.id === row.key);
        docx.push({
          fileName: meta?.docxFileName || `${row.key}.docx`,
          bytes: new Uint8Array(buf),
        });
      }
    }

    return { index, templates, scripts, media, fonts, docx };
  }
}
