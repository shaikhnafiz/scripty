import type { CardDisplayMode, ScriptDocument } from '../../types/scripty';
import { generateDocxBlob, type PreloadedDocxMediaItem } from './docxExport';

export interface DocxWorkerRequest {
  id: number;
  doc: ScriptDocument;
  primaryFontName: string;
  defaultDisplayMode: CardDisplayMode;
  banglaFontName: string;
  preloadedMedia?: Record<string, PreloadedDocxMediaItem>;
  desktopMediaDirect?: boolean;
}

export interface DocxWorkerResponse {
  id: number;
  bytes?: ArrayBuffer;
  error?: string;
}

self.onmessage = async (event: MessageEvent<DocxWorkerRequest>) => {
  const {
    id,
    doc,
    primaryFontName,
    defaultDisplayMode,
    banglaFontName,
    preloadedMedia,
    desktopMediaDirect,
  } = event.data;
  try {
    const blob = await generateDocxBlob(
      doc,
      primaryFontName,
      defaultDisplayMode,
      banglaFontName,
      preloadedMedia,
      desktopMediaDirect
    );
    const bytes = await blob.arrayBuffer();
    const reply: DocxWorkerResponse = { id, bytes };
    (self as unknown as Worker).postMessage(reply, [bytes]);
  } catch (err) {
    const reply: DocxWorkerResponse = {
      id,
      error: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(reply);
  }
};
