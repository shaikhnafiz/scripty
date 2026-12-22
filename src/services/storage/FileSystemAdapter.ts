import type { ScriptDocument, ScriptTemplate, WorkspaceIndex } from '../../types/scripty';
import type { FolderConnectionStatus, StorageAdapter } from './StorageAdapter';
import {
  isValidScriptDocument,
  isValidTemplatesList,
  isValidWorkspaceIndex,
} from './jsonValidation';

async function getSubDir(
  root: FileSystemDirectoryHandle,
  segments: string[],
  create = true
): Promise<FileSystemDirectoryHandle> {
  let current = root;
  for (const seg of segments) {
    if (!seg) continue;
    current = await current.getDirectoryHandle(seg, { create });
  }
  return current;
}

async function writeFileToDir(
  dir: FileSystemDirectoryHandle,
  fileName: string,
  data: string | Blob | ArrayBuffer
): Promise<void> {
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(data);
  await writable.close();
}

async function readFileFromDir(
  dir: FileSystemDirectoryHandle,
  fileName: string
): Promise<File | null> {
  try {
    const fileHandle = await dir.getFileHandle(fileName, { create: false });
    return await fileHandle.getFile();
  } catch {
    return null;
  }
}

async function tryReadValidatedJson<T>(
  dir: FileSystemDirectoryHandle,
  fileName: string,
  validator: (v: unknown) => v is T
): Promise<{ status: 'valid'; data: T; rawText: string } | { status: 'missing' } | { status: 'corrupt' }> {
  const file = await readFileFromDir(dir, fileName);
  if (!file) return { status: 'missing' };
  try {
    const rawText = await file.text();
    if (!rawText.trim()) return { status: 'corrupt' };
    const parsed: unknown = JSON.parse(rawText);
    if (!validator(parsed)) return { status: 'corrupt' };
    return { status: 'valid', data: parsed, rawText };
  } catch {
    return { status: 'corrupt' };
  }
}

/**
 * Crash-safe JSON write:
 * 1. Stages serialized JSON into `<file>.tmp`
 * 2. Preserves previous valid `<file>` into `<file>.bak` before replacing primary
 * 3. Commits `<file>` cleanly and removes `<file>.tmp`
 */
async function writeJsonSafely<T>(
  dir: FileSystemDirectoryHandle,
  fileName: string,
  payload: T,
  validator: (v: unknown) => v is T
): Promise<void> {
  const serialized = JSON.stringify(payload, null, 2);
  const parsed: unknown = JSON.parse(serialized);
  if (!validator(parsed)) {
    throw new Error(`Invalid JSON schema for ${fileName}`);
  }

  // Stage payload to temp file first to confirm write health before touching primary
  await writeFileToDir(dir, `${fileName}.tmp`, serialized);

  // Back up existing valid primary JSON before overwriting it
  const prev = await tryReadValidatedJson(dir, fileName, validator);
  if (prev.status === 'valid') {
    await writeFileToDir(dir, `${fileName}.bak`, prev.rawText);
  }

  await writeFileToDir(dir, fileName, serialized);

  try {
    await dir.removeEntry(`${fileName}.tmp`);
  } catch {
    // Best-effort temp cleanup
  }
}

async function readJsonWithRecovery<T>(
  dir: FileSystemDirectoryHandle,
  fileName: string,
  validator: (v: unknown) => v is T,
  onRecovered?: (fromFile: string) => void
): Promise<T | null> {
  const primary = await tryReadValidatedJson(dir, fileName, validator);
  if (primary.status === 'valid') return primary.data;

  // Recover from last-known-good .bak first, then staged .tmp
  for (const fallbackName of [`${fileName}.bak`, `${fileName}.tmp`]) {
    const candidate = await tryReadValidatedJson(dir, fallbackName, validator);
    if (candidate.status === 'valid') {
      try {
        await writeFileToDir(dir, fileName, candidate.rawText);
      } catch {
        // Non-fatal if primary repair fails
      }
      if (primary.status === 'corrupt') {
        onRecovered?.(fallbackName);
      }
      return candidate.data;
    }
  }
  return null;
}

export class FileSystemAdapter implements StorageAdapter {
  readonly mode = 'fs-access' as const;
  private mainHandle: FileSystemDirectoryHandle | null = null;
  private backupHandle: FileSystemDirectoryHandle | null = null;
  private lastBackupAt?: string;
  private recoveredNotice: string | null = null;

  consumeRecoveryNotice(): string | null {
    const note = this.recoveredNotice;
    this.recoveredNotice = null;
    return note;
  }

  async init(): Promise<void> {
    // Directory handles require user gesture on first session or permission re-grant.
  }

  get hasMainFolder(): boolean {
    return this.mainHandle !== null;
  }

  get hasBackupFolder(): boolean {
    return this.backupHandle !== null;
  }

  getStatus(): FolderConnectionStatus {
    return {
      mode: this.mainHandle ? 'fs-access' : 'indexeddb',
      fsSupported: typeof window !== 'undefined' && 'showDirectoryPicker' in window,
      mainFolderConnected: this.mainHandle !== null,
      mainFolderName: this.mainHandle?.name,
      backupFolderConnected: this.backupHandle !== null,
      backupFolderName: this.backupHandle?.name,
      lastBackupAt: this.lastBackupAt,
    };
  }

  async pickMainFolder(): Promise<string | null> {
    if (!('showDirectoryPicker' in window)) return null;
    const handle = await (window as unknown as {
      showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
    }).showDirectoryPicker({ mode: 'readwrite' });
    this.mainHandle = handle;
    return handle.name;
  }

  async pickBackupFolder(): Promise<string | null> {
    if (!('showDirectoryPicker' in window)) return null;
    const handle = await (window as unknown as {
      showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
    }).showDirectoryPicker({ mode: 'readwrite' });
    this.backupHandle = handle;
    return handle.name;
  }

  async loadIndex(): Promise<WorkspaceIndex | null> {
    if (!this.mainHandle) return null;
    return readJsonWithRecovery(
      this.mainHandle,
      'scripty-index.json',
      isValidWorkspaceIndex,
      () => {
        this.recoveredNotice = 'Recovered corrupted scripty-index.json from local backup.';
      }
    );
  }

  async saveIndex(index: WorkspaceIndex): Promise<void> {
    if (!this.mainHandle) return;
    await writeJsonSafely(this.mainHandle, 'scripty-index.json', index, isValidWorkspaceIndex);
  }

  async loadScript(scriptId: string): Promise<ScriptDocument | null> {
    if (!this.mainHandle) return null;
    try {
      const scriptsDir = await getSubDir(this.mainHandle, ['scripts'], false);
      return await readJsonWithRecovery(
        scriptsDir,
        `${scriptId}.json`,
        isValidScriptDocument,
        () => {
          this.recoveredNotice = `Recovered corrupted script (${scriptId}) from .bak backup.`;
        }
      );
    } catch {
      return null;
    }
  }

  async saveScript(doc: ScriptDocument, docxBlob?: Blob): Promise<void> {
    if (!this.mainHandle) return;
    const scriptsDir = await getSubDir(this.mainHandle, ['scripts'], true);
    await writeJsonSafely(
      scriptsDir,
      `${doc.metadata.id}.json`,
      doc,
      isValidScriptDocument
    );
    if (docxBlob) {
      const docxName = doc.metadata.docxFileName || `${doc.metadata.id}.docx`;
      await writeFileToDir(scriptsDir, docxName, docxBlob);
    }
  }

  async deleteScript(scriptId: string, docxFileName?: string): Promise<void> {
    if (!this.mainHandle) return;
    try {
      const scriptsDir = await getSubDir(this.mainHandle, ['scripts'], false);
      for (const target of [
        `${scriptId}.json`,
        `${scriptId}.json.bak`,
        `${scriptId}.json.tmp`,
        docxFileName,
      ].filter(Boolean) as string[]) {
        try {
          await scriptsDir.removeEntry(target);
        } catch {
          // Ignore if absent
        }
      }
    } catch {
      // Ignore if absent
    }
  }

  async loadTemplates(): Promise<ScriptTemplate[] | null> {
    if (!this.mainHandle) return null;
    try {
      const tplDir = await getSubDir(this.mainHandle, ['templates'], false);
      return await readJsonWithRecovery(
        tplDir,
        'templates.json',
        isValidTemplatesList,
        () => {
          this.recoveredNotice = 'Recovered corrupted templates.json from .bak backup.';
        }
      );
    } catch {
      return null;
    }
  }

  async saveTemplates(templates: ScriptTemplate[]): Promise<void> {
    if (!this.mainHandle) return;
    const tplDir = await getSubDir(this.mainHandle, ['templates'], true);
    await writeJsonSafely(tplDir, 'templates.json', templates, isValidTemplatesList);
  }

  async saveMedia(mediaId: string, blob: Blob, relativePath: string): Promise<void> {
    if (!this.mainHandle) return;
    const mediaDir = await getSubDir(this.mainHandle, ['media'], true);
    const safeName = relativePath.replace(/^media\//, '') || mediaId;
    await writeFileToDir(mediaDir, safeName, blob);
  }

  async loadMediaBlob(mediaId: string): Promise<Blob | null> {
    if (!this.mainHandle) return null;
    try {
      const mediaDir = await getSubDir(this.mainHandle, ['media'], false);
      const exact = await readFileFromDir(mediaDir, mediaId);
      if (exact) return exact;
      // Search for <mediaId>.<ext> inside media/
      const entries = (mediaDir as unknown as {
        values: () => AsyncIterable<FileSystemHandle>;
      }).values();
      for await (const entry of entries) {
        if (entry.kind === 'file' && entry.name.startsWith(mediaId)) {
          const file = await (entry as FileSystemFileHandle).getFile();
          return file;
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  async deleteMedia(mediaId: string): Promise<void> {
    if (!this.mainHandle) return;
    try {
      const mediaDir = await getSubDir(this.mainHandle, ['media'], false);
      const entries = (mediaDir as unknown as {
        values: () => AsyncIterable<FileSystemHandle>;
      }).values();
      for await (const entry of entries) {
        if (entry.kind === 'file' && (entry.name === mediaId || entry.name.startsWith(`${mediaId}.`))) {
          await mediaDir.removeEntry(entry.name);
        }
      }
    } catch {
      // Ignore if absent
    }
  }

  async saveFontFile(_fontId: string, blob: Blob, fileName: string): Promise<void> {
    if (!this.mainHandle) return;
    const fontsDir = await getSubDir(this.mainHandle, ['fonts'], true);
    const safeName = fileName.replace(/[/\\]/g, '_');
    await writeFileToDir(fontsDir, safeName, blob);
  }

  async loadFontBuffer(fontId: string, fileName?: string): Promise<ArrayBuffer | null> {
    if (!this.mainHandle) return null;
    try {
      const fontsDir = await getSubDir(this.mainHandle, ['fonts'], false);
      if (fileName) {
        const safeName = fileName.replace(/[/\\]/g, '_');
        const exact = await readFileFromDir(fontsDir, safeName);
        if (exact) return exact.arrayBuffer();
      }
      const entries = (fontsDir as unknown as {
        values: () => AsyncIterable<FileSystemHandle>;
      }).values();
      for await (const entry of entries) {
        if (entry.kind === 'file' && entry.name.startsWith(fontId)) {
          const file = await (entry as FileSystemFileHandle).getFile();
          return file.arrayBuffer();
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  async deleteFontFile(fontId: string, fileName?: string): Promise<void> {
    if (!this.mainHandle) return;
    try {
      const fontsDir = await getSubDir(this.mainHandle, ['fonts'], false);
      if (fileName) {
        const safeName = fileName.replace(/[/\\]/g, '_');
        try {
          await fontsDir.removeEntry(safeName);
        } catch {
          // Ignore if absent
        }
        return;
      }
      const entries = (fontsDir as unknown as {
        values: () => AsyncIterable<FileSystemHandle>;
      }).values();
      for await (const entry of entries) {
        if (entry.kind === 'file' && entry.name.startsWith(fontId)) {
          await fontsDir.removeEntry(entry.name);
        }
      }
    } catch {
      // Ignore if absent
    }
  }

  async mirrorFilesToBackup(
    index: WorkspaceIndex,
    templates: ScriptTemplate[],
    scripts: ScriptDocument[],
    docxMap: Map<string, Blob>
  ): Promise<string | null> {
    if (!this.backupHandle) return null;
    await writeFileToDir(this.backupHandle, 'scripty-index.json', JSON.stringify(index, null, 2));

    const tplDir = await getSubDir(this.backupHandle, ['templates'], true);
    await writeFileToDir(tplDir, 'templates.json', JSON.stringify(templates, null, 2));

    const scriptsDir = await getSubDir(this.backupHandle, ['scripts'], true);
    for (const doc of scripts) {
      await writeFileToDir(scriptsDir, `${doc.metadata.id}.json`, JSON.stringify(doc, null, 2));
      const docxBlob = docxMap.get(doc.metadata.id);
      if (docxBlob) {
        const docxName = doc.metadata.docxFileName || `${doc.metadata.id}.docx`;
        await writeFileToDir(scriptsDir, docxName, docxBlob);
      }
    }

    this.lastBackupAt = new Date().toISOString();
    return this.lastBackupAt;
  }

  async purgeFromBackup(
    scriptId: string,
    docxFileName?: string,
    mediaIds: string[] = []
  ): Promise<void> {
    if (!this.backupHandle) return;
    try {
      const scriptsDir = await getSubDir(this.backupHandle, ['scripts'], false);
      for (const candidate of [`${scriptId}.json`, docxFileName].filter(Boolean) as string[]) {
        try {
          await scriptsDir.removeEntry(candidate);
        } catch {
          // Ignore if absent
        }
      }
    } catch {
      // Ignore if absent
    }

    if (mediaIds.length > 0) {
      try {
        const mediaDir = await getSubDir(this.backupHandle, ['media'], false);
        const entries = (mediaDir as unknown as {
          values: () => AsyncIterable<FileSystemHandle>;
        }).values();
        for await (const entry of entries) {
          if (
            entry.kind === 'file' &&
            mediaIds.some((id) => entry.name === id || entry.name.startsWith(`${id}.`))
          ) {
            await mediaDir.removeEntry(entry.name);
          }
        }
      } catch {
        // Ignore if absent
      }
    }
  }

  async runBackupNow(): Promise<string | null> {
    if (!this.backupHandle) return null;
    this.lastBackupAt = new Date().toISOString();
    return this.lastBackupAt;
  }
}
