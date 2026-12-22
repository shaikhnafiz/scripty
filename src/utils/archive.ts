import type {
  ScriptDocument,
  ScriptMetadata,
  ScriptTemplate,
  Space,
} from '../types/scripty';

export const ARCHIVE_RETENTION_PRESETS = [3, 5, 30] as const;

export const MIN_RETENTION_DAYS = 1;
export const MAX_RETENTION_DAYS = 365;

/**
 * Clamps retention days to a valid integer in [1, 365].
 */
export function clampRetentionDays(days: number): number {
  if (!Number.isFinite(days)) return 30;
  return Math.max(MIN_RETENTION_DAYS, Math.min(MAX_RETENTION_DAYS, Math.round(days)));
}

/**
 * Computes an ISO expiration timestamp retentionDays after baseIso.
 */
export function computePurgeTimestamp(baseIso: string, retentionDays: number): string {
  const days = clampRetentionDays(retentionDays);
  const baseDate = new Date(baseIso);
  const ts = Number.isNaN(baseDate.getTime()) ? Date.now() : baseDate.getTime();
  return new Date(ts + days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Returns true if the script is currently in Archive.
 */
export function isScriptArchived(script: Pick<ScriptMetadata, 'archivedAt'>): boolean {
  return Boolean(script.archivedAt);
}

/**
 * Returns true if an archived script has reached or passed its purgeAt timestamp.
 */
export function isScriptExpired(script: ScriptMetadata, nowMs = Date.now()): boolean {
  if (!script.archivedAt || !script.purgeAt) return false;
  const purgeTime = new Date(script.purgeAt).getTime();
  if (Number.isNaN(purgeTime)) return false;
  return purgeTime <= nowMs;
}

/**
 * Formats remaining retention time in human-readable form.
 */
export function formatRemainingRetention(purgeAt?: string, nowMs = Date.now()): string {
  if (!purgeAt) return 'Scheduled for deletion';
  const purgeMs = new Date(purgeAt).getTime();
  if (Number.isNaN(purgeMs)) return 'Scheduled for deletion';
  const diffMs = purgeMs - nowMs;
  if (diffMs <= 0) return 'Timer ended — deleting soon';
  const totalHours = Math.ceil(diffMs / (1000 * 60 * 60));
  if (totalHours < 24) {
    return `${totalHours} ${totalHours === 1 ? 'hour' : 'hours'} left`;
  }
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return `${days} ${days === 1 ? 'day' : 'days'} left`;
}

/**
 * Collects unique media IDs referenced directly inside a script's metadata and blocks,
 * excluding any media still referenced by remaining scripts (including all block images/audio),
 * templates, or space branding.
 */
export function findOrphanedMediaIdsForPurgedScripts(
  purgedDocs: Array<{ meta: ScriptMetadata; doc: ScriptDocument | null }>,
  remainingScripts: ScriptMetadata[],
  spaces: Space[],
  templates: ScriptTemplate[] = [],
  remainingDocs: ScriptDocument[] = []
): string[] {
  const candidateIds = new Set<string>();
  for (const { meta, doc } of purgedDocs) {
    if (meta.thumbnailMediaId) candidateIds.add(meta.thumbnailMediaId);
    if (meta.posterMediaId) candidateIds.add(meta.posterMediaId);
    if (meta.firstInlineImageId) candidateIds.add(meta.firstInlineImageId);
    if (Array.isArray(meta.mediaRefs)) {
      for (const id of meta.mediaRefs) {
        if (id) candidateIds.add(id);
      }
    }
    if (doc) {
      for (const blk of doc.blocks) {
        if (blk.imageId) candidateIds.add(blk.imageId);
        if (blk.audioId) candidateIds.add(blk.audioId);
      }
    }
  }

  if (candidateIds.size === 0) return [];

  const stillReferenced = new Set<string>();
  for (const sp of spaces) {
    if (sp.coverMediaId) stillReferenced.add(sp.coverMediaId);
    if (sp.dpMediaId) stillReferenced.add(sp.dpMediaId);
  }
  for (const sc of remainingScripts) {
    if (sc.thumbnailMediaId) stillReferenced.add(sc.thumbnailMediaId);
    if (sc.posterMediaId) stillReferenced.add(sc.posterMediaId);
    if (sc.firstInlineImageId) stillReferenced.add(sc.firstInlineImageId);
    if (Array.isArray(sc.mediaRefs)) {
      for (const id of sc.mediaRefs) {
        if (id) stillReferenced.add(id);
      }
    }
  }
  for (const rDoc of remainingDocs) {
    for (const blk of rDoc.blocks) {
      if (blk.imageId) stillReferenced.add(blk.imageId);
      if (blk.audioId) stillReferenced.add(blk.audioId);
    }
  }
  for (const tpl of templates) {
    if (tpl.previewMediaId) stillReferenced.add(tpl.previewMediaId);
    if (tpl.thumbnailMediaId) stillReferenced.add(tpl.thumbnailMediaId);
    if (tpl.posterMediaId) stillReferenced.add(tpl.posterMediaId);
  }

  return Array.from(candidateIds).filter((id) => !stillReferenced.has(id));
}

/**
 * Returns only branding media IDs from deletedSpace that are not referenced by any
 * remaining space, script, or template.
 */
export function findOrphanedSpaceMediaIds(
  deletedSpace: Space,
  remainingSpaces: Space[],
  allScripts: ScriptMetadata[],
  templates: ScriptTemplate[] = []
): string[] {
  const candidates = [deletedSpace.coverMediaId, deletedSpace.dpMediaId].filter(
    (id): id is string => Boolean(id)
  );
  if (candidates.length === 0) return [];

  const stillReferenced = new Set<string>();
  for (const sp of remainingSpaces) {
    if (sp.coverMediaId) stillReferenced.add(sp.coverMediaId);
    if (sp.dpMediaId) stillReferenced.add(sp.dpMediaId);
  }
  for (const sc of allScripts) {
    if (sc.thumbnailMediaId) stillReferenced.add(sc.thumbnailMediaId);
    if (sc.posterMediaId) stillReferenced.add(sc.posterMediaId);
    if (sc.firstInlineImageId) stillReferenced.add(sc.firstInlineImageId);
    if (Array.isArray(sc.mediaRefs)) {
      for (const id of sc.mediaRefs) {
        if (id) stillReferenced.add(id);
      }
    }
  }
  for (const tpl of templates) {
    if (tpl.previewMediaId) stillReferenced.add(tpl.previewMediaId);
    if (tpl.thumbnailMediaId) stillReferenced.add(tpl.thumbnailMediaId);
    if (tpl.posterMediaId) stillReferenced.add(tpl.posterMediaId);
  }

  return candidates.filter((id) => !stillReferenced.has(id));
}
