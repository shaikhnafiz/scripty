import type { ScriptDocument, ScriptTemplate, WorkspaceIndex } from '../../types/scripty';
import { FileSystemAdapter } from './FileSystemAdapter';
import { IndexedDbAdapter } from './IndexedDbAdapter';
import type { FolderConnectionStatus } from './StorageAdapter';

/**
 * Unified StorageService that persists immediately to IndexedDB (zero-lag local store),
 * syncs to the selected Main Folder via File System Access API when connected,
 * and runs debounced auto-mirroring to the Backup Folder.
 */
class StorageService {
  private idb = new IndexedDbAdapter();
  private fs = new FileSystemAdapter();
  private backupTimer: ReturnType<typeof setTimeout> | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private mediaUrlCache = new Map<string, string>();
  private docxCache = new Map<string, Blob>();
  private onBackupComplete?: (timestamp: string) => void;
  private onRecoveryNotice?: (message: string) => void;

  setOnRecoveryNotice(cb: (message: string) => void): void {
    this.onRecoveryNotice = cb;
  }

  private emitRecoveryIfAny(): void {
    const note = this.fs.consumeRecoveryNotice() || this.idb.consumeRecoveryNotice();
    if (note && this.onRecoveryNotice) {
      this.onRecoveryNotice(note);
    }
  }

  private enqueueWrite(task: () => Promise<void>): Promise<void> {
    const run = this.writeChain.then(task, task);
    this.writeChain = run.catch(() => {});
    return run;
  }

  async init(): Promise<void> {
    await this.idb.init();
  }

  setOnBackupComplete(cb: (timestamp: string) => void): void {
    this.onBackupComplete = cb;
  }

  getStatus(): FolderConnectionStatus {
    const fsStatus = this.fs.getStatus();
    return fsStatus;
  }

  async pickMainFolder(): Promise<string | null> {
    const name = await this.fs.pickMainFolder();
    if (name) {
      // Sync current workspace data into newly selected Main Folder
      const index = await this.loadIndex();
      const templates = await this.loadTemplates();
      if (index) await this.fs.saveIndex(index);
      if (templates) await this.fs.saveTemplates(templates);
      if (index) {
        for (const meta of index.scripts) {
          const doc = await this.idb.loadScript(meta.id);
          if (doc) await this.fs.saveScript(doc, this.docxCache.get(meta.id));
        }
        for (const font of index.settings.customFonts || []) {
          if (font.faces && font.faces.length > 0) {
            for (const part of font.faces) {
              const buf = await this.idb.loadFontBuffer(part.mediaId);
              if (buf) {
                await this.fs.saveFontFile(
                  part.mediaId,
                  new Blob([buf]),
                  part.fileName
                );
              }
            }
          } else {
            const buf = await this.idb.loadFontBuffer(font.mediaId);
            if (buf) {
              await this.fs.saveFontFile(
                font.mediaId,
                new Blob([buf]),
                font.fileName
              );
            }
          }
        }
      }
    }
    return name;
  }

  async pickBackupFolder(): Promise<string | null> {
    const name = await this.fs.pickBackupFolder();
    if (name) {
      await this.runBackupNow();
    }
    return name;
  }

  async loadIndex(): Promise<WorkspaceIndex | null> {
    if (this.fs.hasMainFolder) {
      const fromFs = await this.fs.loadIndex();
      this.emitRecoveryIfAny();
      if (fromFs) {
        await this.idb.saveIndex(fromFs);
        return fromFs;
      }
    }
    const fromIdb = await this.idb.loadIndex();
    this.emitRecoveryIfAny();
    return fromIdb;
  }

  async saveIndex(index: WorkspaceIndex, debounceMs = 1200): Promise<void> {
    await this.enqueueWrite(async () => {
      await this.idb.saveIndex(index);
      if (this.fs.hasMainFolder) {
        await this.fs.saveIndex(index);
      }
    });
    this.scheduleBackup(debounceMs);
  }

  async loadScript(scriptId: string): Promise<ScriptDocument | null> {
    if (this.fs.hasMainFolder) {
      const fromFs = await this.fs.loadScript(scriptId);
      this.emitRecoveryIfAny();
      if (fromFs) {
        await this.idb.saveScript(fromFs);
        return fromFs;
      }
    }
    const fromIdb = await this.idb.loadScript(scriptId);
    this.emitRecoveryIfAny();
    return fromIdb;
  }

  async saveScript(doc: ScriptDocument, docxBlob?: Blob, debounceMs = 1200): Promise<void> {
    if (docxBlob) {
      this.docxCache.set(doc.metadata.id, docxBlob);
    }
    await this.enqueueWrite(async () => {
      await this.idb.saveScript(doc, docxBlob);
      if (this.fs.hasMainFolder) {
        await this.fs.saveScript(doc, docxBlob);
      }
    });
    this.scheduleBackup(debounceMs);
  }

  async deleteScript(scriptId: string, docxFileName?: string): Promise<void> {
    this.docxCache.delete(scriptId);
    await this.enqueueWrite(async () => {
      await this.idb.deleteScript(scriptId, docxFileName);
      if (this.fs.hasMainFolder) {
        await this.fs.deleteScript(scriptId, docxFileName);
      }
      if (this.fs.hasBackupFolder) {
        await this.fs.purgeFromBackup(scriptId, docxFileName);
      }
    });
    this.scheduleBackup(400);
  }

  async deleteMedia(mediaId: string): Promise<void> {
    const existing = this.mediaUrlCache.get(mediaId);
    if (existing) {
      URL.revokeObjectURL(existing);
      this.mediaUrlCache.delete(mediaId);
    }
    await this.idb.deleteMedia(mediaId);
    if (this.fs.hasMainFolder) {
      await this.fs.deleteMedia(mediaId);
    }
    if (this.fs.hasBackupFolder) {
      await this.fs.purgeFromBackup('', undefined, [mediaId]);
    }
  }

  async loadTemplates(): Promise<ScriptTemplate[] | null> {
    if (this.fs.hasMainFolder) {
      const fromFs = await this.fs.loadTemplates();
      this.emitRecoveryIfAny();
      if (fromFs) {
        await this.idb.saveTemplates(fromFs);
        return fromFs;
      }
    }
    const fromIdb = await this.idb.loadTemplates();
    this.emitRecoveryIfAny();
    return fromIdb;
  }

  async saveTemplates(templates: ScriptTemplate[], debounceMs = 1200): Promise<void> {
    await this.enqueueWrite(async () => {
      await this.idb.saveTemplates(templates);
      if (this.fs.hasMainFolder) {
        await this.fs.saveTemplates(templates);
      }
    });
    this.scheduleBackup(debounceMs);
  }

  async saveMedia(mediaId: string, blob: Blob, relativePath: string): Promise<string> {
    await this.idb.saveMedia(mediaId, blob, relativePath);
    if (this.fs.hasMainFolder) {
      await this.fs.saveMedia(mediaId, blob, relativePath);
    }
    const existing = this.mediaUrlCache.get(mediaId);
    if (existing) URL.revokeObjectURL(existing);
    const url = URL.createObjectURL(blob);
    this.mediaUrlCache.set(mediaId, url);
    return url;
  }

  async getMediaBlob(mediaId?: string): Promise<Blob | null> {
    if (!mediaId) return null;
    const fromIdb = await this.idb.loadMediaBlob(mediaId);
    if (fromIdb) return fromIdb;
    if (this.fs.hasMainFolder) {
      const fromFs = await this.fs.loadMediaBlob(mediaId);
      if (fromFs) {
        await this.idb.saveMedia(mediaId, fromFs, `media/${mediaId}`);
        return fromFs;
      }
    }
    return null;
  }

  async getMediaUrl(mediaId?: string): Promise<string | null> {
    if (!mediaId) return null;
    const cached = this.mediaUrlCache.get(mediaId);
    if (cached) return cached;
    const blob = await this.getMediaBlob(mediaId);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    this.mediaUrlCache.set(mediaId, url);
    return url;
  }

  async saveFontFile(fontId: string, blob: Blob, fileName: string): Promise<ArrayBuffer> {
    await this.idb.saveFontFile(fontId, blob, fileName);
    if (this.fs.hasMainFolder) {
      await this.fs.saveFontFile(fontId, blob, fileName);
    }
    return blob.arrayBuffer();
  }

  async loadFontBuffer(fontId: string, fileName?: string): Promise<ArrayBuffer | null> {
    const fromIdb = await this.idb.loadFontBuffer(fontId);
    if (fromIdb) return fromIdb;
    if (this.fs.hasMainFolder) {
      const fromFs = await this.fs.loadFontBuffer(fontId, fileName);
      if (fromFs) {
        await this.idb.saveFontFile(fontId, new Blob([fromFs]), fileName || fontId);
        return fromFs;
      }
    }
    return null;
  }

  async deleteFontFile(fontId: string, fileName?: string): Promise<void> {
    await this.idb.deleteFontFile(fontId, fileName);
    if (this.fs.hasMainFolder) {
      await this.fs.deleteFontFile(fontId, fileName);
    }
  }

  scheduleBackup(debounceMs = 1200): void {
    if (this.backupTimer) clearTimeout(this.backupTimer);
    this.backupTimer = setTimeout(() => {
      void this.runBackupNow();
    }, debounceMs);
  }

  async runBackupNow(): Promise<string | null> {
    const index = await this.idb.loadIndex();
    const templates = (await this.idb.loadTemplates()) ?? [];
    if (!index) return null;

    // Keep internal IndexedDB snapshot refreshed silently, without claiming an external folder backup.
    await this.idb.runBackupNow();

    if (!this.fs.hasBackupFolder) {
      return null;
    }

    const scripts: ScriptDocument[] = [];
    for (const meta of index.scripts) {
      const doc = await this.idb.loadScript(meta.id);
      if (doc) scripts.push(doc);
    }
    const timestamp = await this.fs.mirrorFilesToBackup(
      index,
      templates,
      scripts,
      this.docxCache
    );

    if (timestamp && this.onBackupComplete) {
      this.onBackupComplete(timestamp);
    }
    return timestamp;
  }
}

export const storageService = new StorageService();
