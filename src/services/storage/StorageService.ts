import type { ScriptDocument, ScriptTemplate, WorkspaceIndex } from '../../types/scripty';
import type { DesktopReadResult, MainFolderInspection, WorkspaceSnapshotEntry } from '../../vite-env';
import { collectScriptMediaRefs } from '../../utils/metrics';
import { FileSystemAdapter } from './FileSystemAdapter';
import { IndexedDbAdapter } from './IndexedDbAdapter';
import {
  isValidScriptDocument,
  isValidTemplatesList,
  isValidWorkspaceIndex,
} from './jsonValidation';
import type { FolderConnectionStatus } from './StorageAdapter';

const MAX_OBJECT_URL_CACHE = 60;

async function buildPosterThumbnailBytes(blob: Blob): Promise<Uint8Array | null> {
  if (!blob.type.startsWith('image/') || blob.type === 'image/svg+xml') return null;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  try {
    const bitmap = await createImageBitmap(blob);
    const maxW = 600;
    const maxH = 900;
    const scale = Math.min(1, maxW / bitmap.width, maxH / bitmap.height);
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((res) => resolve(res), 'image/webp', 0.84)
    );
    if (!webpBlob) return null;
    return new Uint8Array(await webpBlob.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Unified StorageService:
 * - In Electron desktop: delegates directly to Electron main's atomic native FS storage,
 *   including persistent Main/Backup folders, lockfiles, schema migrations, and snapshots.
 * - In plain browser sessions: uses IndexedDB + File System Access API cleanly.
 */
class StorageService {
  private idb = new IndexedDbAdapter();
  private fs = new FileSystemAdapter();
  private backupTimer: ReturnType<typeof setTimeout> | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private mediaUrlCache = new Map<string, string>();
  private docxCache = new Map<string, Blob>();
  private desktopStatusCache: FolderConnectionStatus | null = null;
  private onBackupComplete?: (timestamp: string) => void;
  private onRecoveryNotice?: (message: string) => void;

  private get desktopStorage() {
    return typeof window !== 'undefined' ? window.scriptyDesktop?.storage : undefined;
  }

  get isDesktopStorage(): boolean {
    return Boolean(this.desktopStorage);
  }

  setOnRecoveryNotice(cb: (message: string) => void): void {
    this.onRecoveryNotice = cb;
  }

  setOnBackupComplete(cb: (timestamp: string) => void): void {
    this.onBackupComplete = cb;
  }

  private emitRecoveryIfAny(): void {
    const note = this.fs.consumeRecoveryNotice() || this.idb.consumeRecoveryNotice();
    if (note && this.onRecoveryNotice) {
      this.onRecoveryNotice(note);
    }
  }

  private async syncDesktopNotices(): Promise<void> {
    if (!this.desktopStorage) return;
    try {
      const notices = await this.desktopStorage.consumeNotices();
      if (Array.isArray(notices) && this.onRecoveryNotice) {
        for (const msg of notices) {
          this.onRecoveryNotice(msg);
        }
      }
    } catch {
      // Ignore notice check errors
    }
  }

  private enqueueWrite(task: () => Promise<void>): Promise<void> {
    const run = this.writeChain.then(task, task);
    this.writeChain = run.catch(() => {});
    return run;
  }

  private setBoundedMediaUrl(cacheKey: string, url: string): void {
    if (this.mediaUrlCache.has(cacheKey)) {
      const old = this.mediaUrlCache.get(cacheKey)!;
      this.mediaUrlCache.delete(cacheKey);
      if (old !== url && old.startsWith('blob:')) {
        URL.revokeObjectURL(old);
      }
    }
    this.mediaUrlCache.set(cacheKey, url);
    while (this.mediaUrlCache.size > MAX_OBJECT_URL_CACHE) {
      const oldestKey = this.mediaUrlCache.keys().next().value;
      if (!oldestKey) break;
      const oldestUrl = this.mediaUrlCache.get(oldestKey);
      this.mediaUrlCache.delete(oldestKey);
      if (oldestUrl && oldestUrl.startsWith('blob:')) {
        URL.revokeObjectURL(oldestUrl);
      }
    }
  }

  async init(): Promise<void> {
    await this.idb.init();
    if (!this.desktopStorage) return;

    const status = await this.desktopStorage.init();
    this.desktopStatusCache = status as FolderConnectionStatus;

    // One-time seamless migration of legacy IndexedDB workspace into native Electron workspace
    if (!status.idbImported && !status.mainFolderUnavailable) {
      try {
        const legacyBundle = await this.idb.exportLegacyBundle();
        await this.desktopStorage.importLegacyIdb(legacyBundle);
        this.desktopStatusCache = (await this.desktopStorage.getStatus()) as FolderConnectionStatus;
      } catch (err) {
        console.warn('Legacy IndexedDB import warning:', err);
      }
    }
    await this.syncDesktopNotices();
  }

  async refreshDesktopStatus(): Promise<FolderConnectionStatus> {
    if (this.desktopStorage) {
      this.desktopStatusCache = (await this.desktopStorage.getStatus()) as FolderConnectionStatus;
      await this.syncDesktopNotices();
      return this.desktopStatusCache;
    }
    return this.getStatus();
  }

  getStatus(): FolderConnectionStatus {
    if (this.desktopStatusCache) {
      return this.desktopStatusCache;
    }
    return this.fs.getStatus();
  }

  async inspectMainFolderPick(): Promise<MainFolderInspection | null> {
    if (!this.desktopStorage) return null;
    const picked = await this.desktopStorage.pickFolderDialog('Choose Scripty Main Folder');
    if (!picked) return null;
    return this.desktopStorage.inspectMainFolder(picked);
  }

  async switchMainFolder(
    folderPath: string,
    strategy: 'merge-newer' | 'use-target' | 'replace-target' | 'copy-if-empty'
  ): Promise<FolderConnectionStatus> {
    if (!this.desktopStorage) return this.getStatus();
    const next = (await this.desktopStorage.switchMainFolder(
      folderPath,
      strategy
    )) as FolderConnectionStatus;
    this.desktopStatusCache = next;
    await this.syncDesktopNotices();
    return next;
  }

  async useDefaultMainFolderFallback(): Promise<FolderConnectionStatus> {
    if (!this.desktopStorage) return this.getStatus();
    const next = (await this.desktopStorage.useDefaultFallback()) as FolderConnectionStatus;
    this.desktopStatusCache = next;
    await this.syncDesktopNotices();
    return next;
  }

  async unlockDowngradeMode(): Promise<FolderConnectionStatus> {
    if (!this.desktopStorage) return this.getStatus();
    const next = (await this.desktopStorage.unlockDowngrade()) as FolderConnectionStatus;
    this.desktopStatusCache = next;
    return next;
  }

  async pickMainFolder(): Promise<string | null> {
    if (this.desktopStorage) {
      const picked = await this.desktopStorage.pickFolderDialog('Choose Scripty Main Folder');
      if (!picked) return null;
      const next = (await this.desktopStorage.switchMainFolder(
        picked,
        'copy-if-empty'
      )) as FolderConnectionStatus;
      this.desktopStatusCache = next;
      return next.mainFolderName || null;
    }

    const name = await this.fs.pickMainFolder();
    if (name) {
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
                await this.fs.saveFontFile(part.mediaId, new Blob([buf]), part.fileName);
              }
            }
          } else {
            const buf = await this.idb.loadFontBuffer(font.mediaId);
            if (buf) {
              await this.fs.saveFontFile(font.mediaId, new Blob([buf]), font.fileName);
            }
          }
        }
      }
    }
    return name;
  }

  async pickBackupFolder(): Promise<string | null> {
    if (this.desktopStorage) {
      const next = (await this.desktopStorage.pickBackupFolder()) as FolderConnectionStatus | null;
      if (!next) return null;
      this.desktopStatusCache = next;
      if (next.lastBackupAt && this.onBackupComplete) {
        this.onBackupComplete(next.lastBackupAt);
      }
      return next.backupFolderName || null;
    }

    const name = await this.fs.pickBackupFolder();
    if (name) {
      await this.runBackupNow();
    }
    return name;
  }

  async loadIndex(): Promise<WorkspaceIndex | null> {
    if (this.desktopStorage) {
      const res = (await this.desktopStorage.loadIndex()) as DesktopReadResult<WorkspaceIndex>;
      await this.syncDesktopNotices();
      if (res.data && isValidWorkspaceIndex(res.data)) {
        return res.data;
      }
      return null;
    }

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
    if (this.desktopStorage) {
      await this.enqueueWrite(async () => {
        await this.desktopStorage!.saveIndex(index);
      });
      this.scheduleBackup(debounceMs);
      return;
    }

    await this.enqueueWrite(async () => {
      await this.idb.saveIndex(index);
      if (this.fs.hasMainFolder) {
        await this.fs.saveIndex(index);
      }
    });
    this.scheduleBackup(debounceMs);
  }

  async loadScriptStatus(scriptId: string): Promise<DesktopReadResult<ScriptDocument>> {
    if (this.desktopStorage) {
      const res = (await this.desktopStorage.loadScript(
        scriptId
      )) as DesktopReadResult<ScriptDocument>;
      await this.syncDesktopNotices();
      if (res.data && !isValidScriptDocument(res.data)) {
        return {
          status: 'corrupt',
          data: null,
          error: 'Script failed schema validation.',
        };
      }
      return res;
    }

    const data = await this.loadScript(scriptId);
    return {
      status: data ? 'ok' : 'missing',
      data,
    };
  }

  async loadScript(scriptId: string): Promise<ScriptDocument | null> {
    if (this.desktopStorage) {
      const res = await this.loadScriptStatus(scriptId);
      return res.data;
    }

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
    const mediaRefs = collectScriptMediaRefs(doc.metadata, doc.blocks);
    const enrichedDoc: ScriptDocument = {
      ...doc,
      metadata: {
        ...doc.metadata,
        mediaRefs,
      },
    };

    if (this.desktopStorage) {
      const docxBytes = docxBlob ? new Uint8Array(await docxBlob.arrayBuffer()) : null;
      await this.enqueueWrite(async () => {
        await this.desktopStorage!.saveScript(
          enrichedDoc,
          docxBytes,
          enrichedDoc.metadata.docxFileName
        );
      });
      this.scheduleBackup(debounceMs);
      return;
    }

    if (docxBlob) {
      this.docxCache.set(enrichedDoc.metadata.id, docxBlob);
    }
    await this.enqueueWrite(async () => {
      await this.idb.saveScript(enrichedDoc, docxBlob);
      if (this.fs.hasMainFolder) {
        await this.fs.saveScript(enrichedDoc, docxBlob);
      }
    });
    this.scheduleBackup(debounceMs);
  }

  async deleteScript(scriptId: string, docxFileName?: string): Promise<void> {
    if (this.desktopStorage) {
      await this.enqueueWrite(async () => {
        await this.desktopStorage!.deleteScript(scriptId, docxFileName);
      });
      this.scheduleBackup(400);
      return;
    }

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
    for (const key of [mediaId, `thumb:${mediaId}`]) {
      const existing = this.mediaUrlCache.get(key);
      if (existing) {
        if (existing.startsWith('blob:')) URL.revokeObjectURL(existing);
        this.mediaUrlCache.delete(key);
      }
    }

    if (this.desktopStorage) {
      await this.enqueueWrite(async () => {
        await this.desktopStorage!.deleteMedia(mediaId);
      });
      return;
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
    if (this.desktopStorage) {
      const res = (await this.desktopStorage.loadTemplates()) as DesktopReadResult<
        ScriptTemplate[]
      >;
      await this.syncDesktopNotices();
      if (res.data && isValidTemplatesList(res.data)) {
        return res.data;
      }
      return null;
    }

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
    if (this.desktopStorage) {
      await this.enqueueWrite(async () => {
        await this.desktopStorage!.saveTemplates(templates);
      });
      this.scheduleBackup(debounceMs);
      return;
    }

    await this.enqueueWrite(async () => {
      await this.idb.saveTemplates(templates);
      if (this.fs.hasMainFolder) {
        await this.fs.saveTemplates(templates);
      }
    });
    this.scheduleBackup(debounceMs);
  }

  async saveMedia(mediaId: string, blob: Blob, relativePath: string): Promise<string> {
    if (this.desktopStorage) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await this.desktopStorage.saveMedia(mediaId, bytes, relativePath);
      const thumbBytes = await buildPosterThumbnailBytes(blob);
      if (thumbBytes) {
        void this.desktopStorage.saveThumb(mediaId, thumbBytes);
      }
      return `scripty-media://media/${encodeURIComponent(mediaId)}`;
    }

    await this.idb.saveMedia(mediaId, blob, relativePath);
    if (this.fs.hasMainFolder) {
      await this.fs.saveMedia(mediaId, blob, relativePath);
    }
    const url = URL.createObjectURL(blob);
    this.setBoundedMediaUrl(mediaId, url);
    return url;
  }

  async getMediaBlob(mediaId?: string): Promise<Blob | null> {
    if (!mediaId) return null;
    if (this.desktopStorage) {
      const bytes = await this.desktopStorage.loadMedia(mediaId);
      if (!bytes) return null;
      return new Blob([Uint8Array.from(bytes)]);
    }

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

  async getMediaUrl(mediaId?: string, opts?: { thumbnail?: boolean }): Promise<string | null> {
    if (!mediaId) return null;
    if (this.desktopStorage) {
      const host = opts?.thumbnail ? 'thumb' : 'media';
      return `scripty-media://${host}/${encodeURIComponent(mediaId)}`;
    }

    const cached = this.mediaUrlCache.get(mediaId);
    if (cached) {
      // Refresh LRU recency
      this.mediaUrlCache.delete(mediaId);
      this.mediaUrlCache.set(mediaId, cached);
      return cached;
    }
    const blob = await this.getMediaBlob(mediaId);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    this.setBoundedMediaUrl(mediaId, url);
    return url;
  }

  async saveFontFile(fontId: string, blob: Blob, fileName: string): Promise<ArrayBuffer> {
    const buffer = await blob.arrayBuffer();
    if (this.desktopStorage) {
      await this.desktopStorage.saveFont(fontId, new Uint8Array(buffer), fileName);
      return buffer;
    }

    await this.idb.saveFontFile(fontId, blob, fileName);
    if (this.fs.hasMainFolder) {
      await this.fs.saveFontFile(fontId, blob, fileName);
    }
    return buffer;
  }

  async loadFontBuffer(fontId: string, fileName?: string): Promise<ArrayBuffer | null> {
    if (this.desktopStorage) {
      const bytes = await this.desktopStorage.loadFont(fontId, fileName);
      if (!bytes) return null;
      return Uint8Array.from(bytes).buffer;
    }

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
    if (this.desktopStorage) {
      await this.desktopStorage.deleteFont(fontId, fileName);
      return;
    }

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
    if (this.desktopStorage) {
      const ts = await this.desktopStorage.runBackupNow();
      this.desktopStatusCache = (await this.desktopStorage.getStatus()) as FolderConnectionStatus;
      if (ts && this.onBackupComplete) {
        this.onBackupComplete(ts);
      }
      return ts;
    }

    const index = await this.idb.loadIndex();
    const templates = (await this.idb.loadTemplates()) ?? [];
    if (!index) return null;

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

  async listSnapshots(): Promise<WorkspaceSnapshotEntry[]> {
    if (!this.desktopStorage) return [];
    return this.desktopStorage.listSnapshots();
  }

  async restoreScriptFromSnapshot(
    scriptId: string,
    snapshotName: string
  ): Promise<ScriptDocument | null> {
    if (!this.desktopStorage) return null;
    const restored = await this.desktopStorage.restoreScriptFromSnapshot(scriptId, snapshotName);
    return isValidScriptDocument(restored) ? restored : null;
  }

  async drainPendingWrites(): Promise<void> {
    await this.writeChain;
    if (this.desktopStorage) {
      await this.desktopStorage.drain();
    }
  }
}

export const storageService = new StorageService();
