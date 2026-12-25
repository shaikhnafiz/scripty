import type {
  BackupErrorCode,
  BackupRunOptions,
  RestoreMainResult,
  RestoreSourcesInspection,
  ScriptBlock,
  ScriptDocument,
  ScriptMetadata,
  ScriptTemplate,
  WorkspaceIndex,
} from '../../types/scripty';
import type {
  BackupFolderInspection,
  BackupSwitchResult,
  DesktopReadResult,
  MainFolderInspection,
  ScriptChunkLoadHead,
  WorkspaceSnapshotEntry,
} from '../../vite-env';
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
const SCRIPT_CHUNK_SIZE = 150;

async function buildDisplayDerivativeBytes(blob: Blob): Promise<Uint8Array | null> {
  if (!blob.type.startsWith('image/') || blob.type === 'image/svg+xml' || blob.type === 'image/gif') {
    return null;
  }
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  try {
    const bitmap = await createImageBitmap(blob);
    const maxDim = 1800;
    if (bitmap.width <= maxDim && bitmap.height <= maxDim && blob.size <= 1_500_000) {
      bitmap.close();
      return null;
    }
    const scale = Math.min(1, maxDim / bitmap.width, maxDim / bitmap.height);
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
      canvas.toBlob((res) => resolve(res), 'image/webp', 0.86)
    );
    if (!webpBlob) return null;
    return new Uint8Array(await webpBlob.arrayBuffer());
  } catch {
    return null;
  }
}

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
  private lastSavedChunksCache = new Map<string, ScriptBlock[][]>();
  private desktopStatusCache: FolderConnectionStatus | null = null;
  private onBackupComplete?: (timestamp: string) => void;
  private onBackupError?: (
    errorCode: BackupErrorCode | null,
    errorMessage: string | null | undefined,
    status: FolderConnectionStatus
  ) => void;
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

  setOnBackupError(
    cb: (
      errorCode: BackupErrorCode | null,
      errorMessage: string | null | undefined,
      status: FolderConnectionStatus
    ) => void
  ): void {
    this.onBackupError = cb;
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

  async refreshDesktopStatus(probeReconnect = false): Promise<FolderConnectionStatus> {
    if (this.desktopStorage) {
      if (probeReconnect && this.desktopStorage.refreshStatus) {
        this.desktopStatusCache = (await this.desktopStorage.refreshStatus()) as FolderConnectionStatus;
      } else {
        this.desktopStatusCache = (await this.desktopStorage.getStatus()) as FolderConnectionStatus;
      }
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
    const res = await this.desktopStorage.inspectMainFolder(picked);
    await this.syncDesktopNotices();
    return res;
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

  async inspectBackupFolderPick(): Promise<BackupFolderInspection | null> {
    if (!this.desktopStorage?.pickBackupFolderInspect) return null;
    const res = await this.desktopStorage.pickBackupFolderInspect();
    await this.syncDesktopNotices();
    return res;
  }

  async switchBackupFolder(
    folderPath: string,
    options: { copyHistory?: boolean; resetBackupId?: boolean } = {}
  ): Promise<BackupSwitchResult> {
    if (!this.desktopStorage?.switchBackupFolder) {
      return {
        ok: false,
        error: 'Desktop backup switching is unavailable.',
        status: this.getStatus() as BackupSwitchResult['status'],
      };
    }
    const res = await this.desktopStorage.switchBackupFolder(folderPath, options);
    this.desktopStatusCache = res.status as FolderConnectionStatus;
    await this.syncDesktopNotices();
    if (res.ok && res.lastBackupAt && this.onBackupComplete) {
      this.onBackupComplete(res.lastBackupAt);
    }
    return res;
  }

  async pickBackupFolder(): Promise<string | null> {
    if (this.desktopStorage) {
      const next = (await this.desktopStorage.pickBackupFolder()) as FolderConnectionStatus | null;
      await this.syncDesktopNotices();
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

  private splitIntoChunks(blocks: ScriptBlock[]): { chunkIds: string[]; chunks: ScriptBlock[][] } {
    const totalChunks = Math.max(1, Math.ceil(blocks.length / SCRIPT_CHUNK_SIZE));
    const chunkIds: string[] = [];
    const chunks: ScriptBlock[][] = [];
    for (let i = 0; i < totalChunks; i += 1) {
      chunkIds.push(`chk_${String(i).padStart(4, '0')}`);
      chunks.push(blocks.slice(i * SCRIPT_CHUNK_SIZE, (i + 1) * SCRIPT_CHUNK_SIZE));
    }
    return { chunkIds, chunks };
  }

  private buildToc(blocks: ScriptBlock[]) {
    const toc: Array<{
      id: string;
      type: string;
      text: string;
      chunkId: string;
      blockIndex: number;
    }> = [];
    for (let i = 0; i < blocks.length; i += 1) {
      const b = blocks[i];
      if (b.type.startsWith('heading') || b.type === 'toggle') {
        const text = (b.type === 'toggle' ? b.label || b.content : b.content || '').trim();
        if (!text) continue;
        const cIdx = Math.floor(i / SCRIPT_CHUNK_SIZE);
        toc.push({
          id: b.id,
          type: b.type,
          text: text.slice(0, 120),
          chunkId: `chk_${String(cIdx).padStart(4, '0')}`,
          blockIndex: i,
        });
      }
    }
    return toc;
  }

  private chunksEqual(a: ScriptBlock[] | undefined, b: ScriptBlock[]): boolean {
    if (!a || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  async loadScriptHeadStatus(
    scriptId: string,
    initialChunkCount = 2
  ): Promise<DesktopReadResult<ScriptChunkLoadHead>> {
    if (this.desktopStorage?.loadScriptHead) {
      const res = await this.desktopStorage.loadScriptHead(scriptId, initialChunkCount);
      await this.syncDesktopNotices();
      if (res.data) {
        const headBlocks = (res.data.blocks || []) as ScriptBlock[];
        if (res.data.isSegmented) {
          const loadedCount = res.data.loadedChunkIds?.length ?? 0;
          const slices: ScriptBlock[][] = [];
          for (let i = 0; i < loadedCount; i += 1) {
            slices.push(headBlocks.slice(i * SCRIPT_CHUNK_SIZE, (i + 1) * SCRIPT_CHUNK_SIZE));
          }
          this.lastSavedChunksCache.set(scriptId, slices);
        }
      }
      return res;
    }

    const res = await this.loadScriptStatus(scriptId);
    if (!res.data) {
      return {
        status: res.status,
        data: null,
        recoveredFrom: res.recoveredFrom,
        quarantinePath: res.quarantinePath,
        error: res.error,
      };
    }
    return {
      status: res.status,
      recoveredFrom: res.recoveredFrom,
      quarantinePath: res.quarantinePath,
      data: {
        isSegmented: false,
        metadata: res.data.metadata,
        blocks: res.data.blocks,
        chunkIds: [],
        loadedChunkIds: [],
        chunkSize: SCRIPT_CHUNK_SIZE,
        blockCount: res.data.blocks.length,
        toc: [],
      },
    };
  }

  async loadScriptChunks(
    scriptId: string,
    chunkIds: string[]
  ): Promise<Record<string, ScriptBlock[]>> {
    if (!this.desktopStorage?.loadScriptChunks || chunkIds.length === 0) return {};
    const result = (await this.desktopStorage.loadScriptChunks(
      scriptId,
      chunkIds
    )) as Record<string, ScriptBlock[]>;
    const existing = this.lastSavedChunksCache.get(scriptId) || [];
    for (const cid of chunkIds) {
      const match = /^chk_(\d+)$/.exec(cid);
      if (match && Array.isArray(result[cid])) {
        existing[Number.parseInt(match[1], 10)] = result[cid];
      }
    }
    this.lastSavedChunksCache.set(scriptId, existing);
    return result;
  }

  async saveScriptDelta(doc: ScriptDocument, debounceMs = 1200): Promise<void> {
    const mediaRefs = collectScriptMediaRefs(doc.metadata, doc.blocks);
    const enrichedDoc: ScriptDocument = {
      ...doc,
      metadata: {
        ...doc.metadata,
        mediaRefs,
      },
    };

    if (this.desktopStorage?.saveScriptDelta) {
      const prevChunks = this.lastSavedChunksCache.get(enrichedDoc.metadata.id);
      if (prevChunks) {
        const { chunkIds, chunks } = this.splitIntoChunks(enrichedDoc.blocks);
        const dirtyChunks: Array<{ chunkId: string; blocks: ScriptBlock[] }> = [];
        for (let i = 0; i < chunkIds.length; i += 1) {
          if (!this.chunksEqual(prevChunks[i], chunks[i])) {
            dirtyChunks.push({ chunkId: chunkIds[i], blocks: chunks[i] });
          }
        }
        if (dirtyChunks.length < chunks.length) {
          let fallback = false;
          await this.enqueueWrite(async () => {
            const res = await this.desktopStorage!.saveScriptDelta({
              scriptId: enrichedDoc.metadata.id,
              metadata: enrichedDoc.metadata as ScriptMetadata,
              chunkIds,
              dirtyChunks,
              blockCount: enrichedDoc.blocks.length,
              toc: this.buildToc(enrichedDoc.blocks),
            });
            fallback = Boolean(res?.fallbackRequired);
          });
          if (!fallback) {
            this.lastSavedChunksCache.set(enrichedDoc.metadata.id, chunks);
            this.scheduleBackup(debounceMs);
            return;
          }
        }
      }
    }

    await this.saveScript(enrichedDoc, undefined, debounceMs);
  }

  async appendOpLog(doc: ScriptDocument): Promise<void> {
    if (!this.desktopStorage?.appendOpLog) return;
    const { chunkIds, chunks } = this.splitIntoChunks(doc.blocks);
    const prevChunks = this.lastSavedChunksCache.get(doc.metadata.id);
    const dirtyChunks: Array<{ chunkId: string; blocks: ScriptBlock[] }> = [];
    for (let i = 0; i < chunkIds.length; i += 1) {
      if (!prevChunks || !this.chunksEqual(prevChunks[i], chunks[i])) {
        dirtyChunks.push({ chunkId: chunkIds[i], blocks: chunks[i] });
      }
    }
    if (dirtyChunks.length > 0) {
      await this.desktopStorage.appendOpLog(doc.metadata.id, {
        metadata: doc.metadata,
        chunkIds,
        dirtyChunks: dirtyChunks.slice(0, 6),
      });
    }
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
      this.lastSavedChunksCache.set(
        enrichedDoc.metadata.id,
        this.splitIntoChunks(enrichedDoc.blocks).chunks
      );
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
      const displayBytes = await buildDisplayDerivativeBytes(blob);
      if (displayBytes && this.desktopStorage.saveDisplay) {
        void this.desktopStorage.saveDisplay(mediaId, displayBytes);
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

  async getMediaUrl(
    mediaId?: string,
    opts?: { thumbnail?: boolean; display?: boolean }
  ): Promise<string | null> {
    if (!mediaId) return null;
    if (this.desktopStorage) {
      const host = opts?.thumbnail ? 'thumb' : opts?.display ? 'display' : 'media';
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
      void this.runBackupNow().catch(() => {
        // Surfacing handled via backupState / onBackupError
      });
    }, debounceMs);
  }

  async detachBackupFolder(): Promise<FolderConnectionStatus> {
    if (this.desktopStorage?.detachBackupFolder) {
      const next = (await this.desktopStorage.detachBackupFolder()) as FolderConnectionStatus;
      this.desktopStatusCache = next;
      await this.syncDesktopNotices();
      return next;
    }
    return this.getStatus();
  }

  async inspectRestoreSources(): Promise<RestoreSourcesInspection> {
    if (this.desktopStorage?.inspectRestoreSources) {
      return this.desktopStorage.inspectRestoreSources();
    }
    return {
      connected: false,
      slots: [],
    };
  }

  async restoreMainFolderFromBackup(
    slotId: 'current' | 'previous'
  ): Promise<RestoreMainResult> {
    if (this.desktopStorage?.restoreMainFromBackup) {
      const res = await this.desktopStorage.restoreMainFromBackup(slotId);
      if (res.status) {
        this.desktopStatusCache = res.status as FolderConnectionStatus;
      }
      await this.syncDesktopNotices();
      return res;
    }
    return {
      ok: false,
      error: 'Main folder restore is available in the desktop app.',
      status: this.getStatus(),
    };
  }

  async runBackupNow(options?: BackupRunOptions): Promise<string | null> {
    if (this.desktopStorage) {
      const ts = await this.desktopStorage.runBackupNow(options);
      const nextStatus = (await this.desktopStorage.getStatus()) as FolderConnectionStatus;
      this.desktopStatusCache = nextStatus;
      await this.syncDesktopNotices();
      if (ts) {
        if (this.onBackupComplete) {
          this.onBackupComplete(ts);
        }
      } else if (nextStatus.backupState?.lastErrorCode && this.onBackupError) {
        this.onBackupError(
          nextStatus.backupState.lastErrorCode,
          nextStatus.backupState.lastErrorMessage,
          nextStatus
        );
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
