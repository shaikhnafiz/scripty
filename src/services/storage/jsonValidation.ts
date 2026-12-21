import type { ScriptDocument, ScriptTemplate, WorkspaceIndex } from '../../types/scripty';

/** Validates parsed workspace index JSON before accepting primary or backup storage state. */
export function isValidWorkspaceIndex(value: unknown): value is WorkspaceIndex {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Partial<WorkspaceIndex>;
  return (
    Array.isArray(obj.spaces) &&
    Array.isArray(obj.scripts) &&
    Boolean(obj.settings && typeof obj.settings === 'object')
  );
}

/** Validates parsed script document JSON before hydrating editor or overwriting backups. */
export function isValidScriptDocument(value: unknown): value is ScriptDocument {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Partial<ScriptDocument>;
  return (
    Boolean(obj.metadata && typeof obj.metadata === 'object' && typeof obj.metadata.id === 'string') &&
    Array.isArray(obj.blocks)
  );
}

/** Validates parsed templates JSON payload. */
export function isValidTemplatesList(value: unknown): value is ScriptTemplate[] {
  return Array.isArray(value);
}
