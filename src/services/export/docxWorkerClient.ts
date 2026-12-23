import type { CardDisplayMode, ScriptDocument } from '../../types/scripty';
import { storageService } from '../storage/StorageService';
import { generateDocxBlob, type PreloadedDocxMediaItem } from './docxExport';
import type { DocxWorkerResponse } from './docxWorker';

let workerInstance: Worker | null = null;
let nextRequestId = 1;
const pendingRequests = new Map<
  number,
  { resolve: (blob: Blob) => void; reject: (err: Error) => void }
>();

function getDocxWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('./docxWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (event: MessageEvent<DocxWorkerResponse>) => {
        const { id, bytes, error } = event.data;
        const entry = pendingRequests.get(id);
        if (!entry) return;
        pendingRequests.delete(id);
        if (bytes) {
          entry.resolve(
            new Blob([bytes], {
              type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            })
          );
        } else {
          entry.reject(new Error(error || 'DOCX worker failed'));
        }
      };
      workerInstance.onerror = (err) => {
        for (const entry of pendingRequests.values()) {
          entry.reject(new Error(err.message || 'DOCX worker error'));
        }
        pendingRequests.clear();
        workerInstance?.terminate();
        workerInstance = null;
      };
    } catch {
      return null;
    }
  }
  return workerInstance;
}

async function preloadDocxMedia(
  doc: ScriptDocument
): Promise<{ media: Record<string, PreloadedDocxMediaItem>; transfers: Transferable[] }> {
  const ids = new Set<string>();
  if (doc.metadata.thumbnailMediaId) ids.add(doc.metadata.thumbnailMediaId);
  if (doc.metadata.posterMediaId) ids.add(doc.metadata.posterMediaId);
  for (const blk of doc.blocks) {
    if (blk.type === 'image' && blk.imageId) ids.add(blk.imageId);
  }

  const media: Record<string, PreloadedDocxMediaItem> = {};
  const transfers: Transferable[] = [];
  for (const mediaId of ids) {
    try {
      const blob = await storageService.getMediaBlob(mediaId);
      if (!blob) continue;
      let width = 800;
      let height = 450;
      try {
        if (typeof createImageBitmap === 'function') {
          const bmp = await createImageBitmap(blob);
          width = bmp.width || 800;
          height = bmp.height || 450;
          bmp.close();
        }
      } catch {
        // Keep default aspect
      }
      const buffer = await blob.arrayBuffer();
      media[mediaId] = {
        buffer,
        mimeType: blob.type || 'image/jpeg',
        width,
        height,
      };
      transfers.push(buffer);
    } catch {
      // Skip unavailable media safely
    }
  }

  return { media, transfers };
}

/**
 * Generates a .docx Blob off the main UI thread via Web Worker when supported,
 * falling back cleanly to generateDocxBlob on main thread if workers are unavailable.
 */
export async function generateDocxBlobInBackground(
  doc: ScriptDocument,
  primaryFontName = 'Inter',
  defaultDisplayMode: CardDisplayMode = 'both',
  banglaFontName = 'Noto Sans Bengali'
): Promise<Blob> {
  const worker = getDocxWorker();
  if (!worker) {
    return generateDocxBlob(doc, primaryFontName, defaultDisplayMode, banglaFontName);
  }

  try {
    // In Electron desktop, fetch scripty-media:// sequentially inside worker instead of preloading all images into RAM
    if (storageService.isDesktopStorage) {
      return await new Promise<Blob>((resolve, reject) => {
        const id = nextRequestId++;
        pendingRequests.set(id, { resolve, reject });
        worker.postMessage({
          id,
          doc,
          primaryFontName,
          defaultDisplayMode,
          banglaFontName,
          desktopMediaDirect: true,
        });
      });
    }

    const { media, transfers } = await preloadDocxMedia(doc);
    return await new Promise<Blob>((resolve, reject) => {
      const id = nextRequestId++;
      pendingRequests.set(id, { resolve, reject });
      worker.postMessage(
        {
          id,
          doc,
          primaryFontName,
          defaultDisplayMode,
          banglaFontName,
          preloadedMedia: media,
        },
        transfers
      );
    });
  } catch {
    return generateDocxBlob(doc, primaryFontName, defaultDisplayMode, banglaFontName);
  }
}
