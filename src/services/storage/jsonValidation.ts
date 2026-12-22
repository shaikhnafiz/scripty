import type { ScriptDocument, ScriptTemplate, WorkspaceIndex } from '../../types/scripty';

/** Validates parsed workspace index JSON before accepting primary or backup storage state. */
export function isValidWorkspaceIndex(value: unknown): value is WorkspaceIndex {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Partial<WorkspaceIndex>;
  if (!Array.isArray(obj.spaces) || !Array.isArray(obj.scripts)) return false;
  if (!obj.settings || typeof obj.settings !== 'object') return false;
  for (const sp of obj.spaces) {
    if (!sp || typeof sp !== 'object' || typeof sp.id !== 'string' || typeof sp.name !== 'string') {
      return false;
    }
  }
  for (const sc of obj.scripts) {
    if (!sc || typeof sc !== 'object' || typeof sc.id !== 'string' || typeof sc.spaceId !== 'string') {
      return false;
    }
  }
  return true;
}

/** Validates parsed script document JSON before hydrating editor or overwriting backups. */
export function isValidScriptDocument(value: unknown): value is ScriptDocument {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Partial<ScriptDocument>;
  if (!obj.metadata || typeof obj.metadata !== 'object' || typeof obj.metadata.id !== 'string') {
    return false;
  }
  if (!Array.isArray(obj.blocks)) return false;
  for (const blk of obj.blocks) {
    if (
      !blk ||
      typeof blk !== 'object' ||
      typeof blk.id !== 'string' ||
      !blk.id ||
      typeof blk.type !== 'string' ||
      !blk.type
    ) {
      return false;
    }
  }
  return true;
}

/** Validates parsed templates JSON payload. */
export function isValidTemplatesList(value: unknown): value is ScriptTemplate[] {
  if (!Array.isArray(value)) return false;
  for (const tpl of value) {
    if (
      !tpl ||
      typeof tpl !== 'object' ||
      typeof tpl.id !== 'string' ||
      typeof tpl.name !== 'string' ||
      typeof tpl.keyword !== 'string' ||
      !Array.isArray(tpl.blocks)
    ) {
      return false;
    }
  }
  return true;
}
