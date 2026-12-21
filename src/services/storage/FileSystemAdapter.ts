import type { ScriptDocument, ScriptTemplate, WorkspaceIndex } from '../../types/scripty';
import type { FolderConnectionStatus, StorageAdapter } from './StorageAdapter';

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

export class FileSystemAdapter implements StorageAdapter {
  readonly mode = 'fs-access' as const;
  private mainHandle: FileSystemDirectoryHandle | null = null;
  private backupHandle: FileSystemDirectoryHandle | null = null;
  private lastBackupAt?: string;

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
    const file = await readFileFromDir(this.mainHandle, 'scripty-index.json');
    if (!file) return null;
    return JSON.parse(await file.text()) as WorkspaceIndex;
  }

  async saveIndex(index: WorkspaceIndex): Promise<void> {
    if (!this.mainHandle) return;
    await writeFileToDir(this.mainHandle, 'scripty-index.json', JSON.stringify(index, null, 2));
  }

  async loadScript(scriptId: string): Promise<ScriptDocument | null> {
    if (!this.mainHandle) return null;
    try {
      const scriptsDir = await getSubDir(this.mainHandle, ['scripts'], false);
      const file = await readFileFromDir(scriptsDir, `${scriptId}.json`);
      if (!file) return null;
      return JSON.parse(await file.text()) as ScriptDocument;
    } catch {
      return null;
    }
  }

  async saveScript(doc: ScriptDocument, docxBlob?: Blob): Promise<void> {
    if (!this.mainHandle) return;
    const scriptsDir = await getSubDir(this.mainHandle, ['scripts'], true);
    await writeFileToDir(scriptsDir, `${doc.metadata.id}.json`, JSON.stringify(doc, null, 2));
    if (docxBlob) {
      const docxName = doc.metadata.docxFileName || `${doc.metadata.id}.docx`;
      await writeFileToDir(scriptsDir, docxName, docxBlob);
    }
  }

  async deleteScript(scriptId: string, docxFileName?: string): Promise<void> {
    if (!this.mainHandle) return;
    try {
      const scriptsDir = await getSubDir(this.mainHandle, ['scripts'], false);
      try {
        await scriptsDir.removeEntry(`${scriptId}.json`);
      } catch {
        // Ignore if absent
      }
      if (docxFileName) {
        try {
          await scriptsDir.removeEntry(docxFileName);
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
      const file = await readFileFromDir(tplDir, 'templates.json');
      if (!file) return null;
      return JSON.parse(await file.text()) as ScriptTemplate[];
    } catch {
      return null;
    }
  }

  async saveTemplates(templates: ScriptTemplate[]): Promise<void> {
    if (!this.mainHandle) return;
    const tplDir = await getSubDir(this.mainHandle, ['templates'], true);
    await writeFileToDir(tplDir, 'templates.json', JSON.stringify(templates, null, 2));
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
    await writeFileToDir(fontsDir, fileName, blob);
  }

  async loadFontBuffer(_fontId: string): Promise<ArrayBuffer | null> {
    return null;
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
    this.lastBackupAt = new Date().toISOString();
    return this.lastBackupAt;
  }
}
