import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArchiveConfirmModal } from './components/ArchiveConfirmModal';
import { ArchiveView } from './components/ArchiveView';
import { DashboardView } from './components/DashboardView';
import { ScriptEditor } from './components/ScriptEditor';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { SpaceView } from './components/SpaceView';
import {
  createDefaultInfoTable,
  createSeedIndex,
  DEFAULT_DASHBOARD_SECTION_ORDER,
  DEFAULT_DASHBOARD_WIDGETS,
  DEFAULT_SETTINGS,
  SEED_SCRIPTS,
  SEED_TEMPLATES,
} from './data/seedData';
import { generateDocxBlob } from './services/export/docxExport';
import {
  applyDualFontCSS,
  getSystemFontFamilies,
  resolveEffectiveScriptFonts,
  restoreCustomFonts,
} from './services/fonts/fontLoader';
import { parseDocxFileToScript } from './services/import/docxImport';
import type { FolderConnectionStatus } from './services/storage/StorageAdapter';
import { storageService } from './services/storage/StorageService';
import type {
  AppSettings,
  BodyFontSizePreset,
  CreateSpacePayload,
  CustomFont,
  DashboardSectionId,
  DashboardWidget,
  NavView,
  ScriptBlock,
  ScriptDocument,
  ScriptMetadata,
  ScriptTemplate,
  ScriptTypography,
  Space,
  TemplateBlockDraft,
  WidgetKind,
  WorkspaceIndex,
  WriterMode,
  WriterModePrefs,
} from './types/scripty';
import {
  clampRetentionDays,
  computePurgeTimestamp,
  findOrphanedMediaIdsForPurgedScripts,
  isScriptArchived,
  isScriptExpired,
} from './utils/archive';
import { resolveBodyTypographyPreset } from './utils/bodyTypography';
import {
  computeScriptMetrics,
  createId,
  ensureTrailingParagraph,
  extractFirstInlineImageId,
  extractInfoTable,
  normalizeTemplateKeyword,
} from './utils/metrics';

const PERMANENT_WIDGET_KINDS = new Set<WidgetKind>([
  'week-scripts',
  'month-scripts',
  'total-scripts',
  'total-words',
  'total-pages',
  'total-runtime',
  'recent-scripts',
]);

function cloneBlockDraftsFromDoc(
  blocks: ScriptBlock[],
  infoTable?: ScriptDocument['metadata']['infoTable']
): TemplateBlockDraft[] {
  const bodyBlocks = blocks.filter((b) => b.type !== 'infotable');
  // Drop a single trailing empty spacer paragraph so templates stay compact
  let trimmed = bodyBlocks;
  if (
    trimmed.length > 1 &&
    trimmed[trimmed.length - 1].type === 'paragraph' &&
    trimmed[trimmed.length - 1].content.trim() === ''
  ) {
    trimmed = trimmed.slice(0, -1);
  }
  const drafts: TemplateBlockDraft[] = trimmed.map(
    ({ id: _id, imageId: _img, imageCaption: _cap, ...rest }) => ({
      ...rest,
      tableData: rest.tableData ? rest.tableData.map((r) => [...r]) : undefined,
    })
  );
  if (infoTable) {
    drafts.unshift({
      type: 'infotable',
      content: '',
      infoTable: {
        ...infoTable,
        columns: infoTable.columns.map((c) => ({
          ...c,
          options: c.options ? [...c.options] : undefined,
          optionColors: c.optionColors ? { ...c.optionColors } : undefined,
        })),
        values: { ...infoTable.values },
      },
    });
  }
  return drafts;
}

function templateToEditableDocument(tpl: ScriptTemplate, defaultSpaceId: string): ScriptDocument {
  const instantiated: ScriptBlock[] = tpl.blocks.map((b) => ({
    ...b,
    id: createId('blk'),
    tableData: b.tableData ? b.tableData.map((r) => [...r]) : undefined,
    infoTable: b.infoTable
      ? {
          ...b.infoTable,
          columns: b.infoTable.columns.map((c) => ({
            ...c,
            options: c.options ? [...c.options] : undefined,
            optionColors: c.optionColors ? { ...c.optionColors } : undefined,
          })),
          values: { ...b.infoTable.values },
        }
      : undefined,
  }));

  const extractedInfo = extractInfoTable(instantiated);
  const bodyOnly = ensureTrailingParagraph(
    instantiated.filter((b) => b.type !== 'infotable')
  );
  const metrics = computeScriptMetrics(bodyOnly);

  return {
    metadata: {
      id: tpl.id,
      spaceId: defaultSpaceId,
      title: tpl.name,
      date: tpl.updatedAt.slice(0, 10),
      thumbnailMediaId: tpl.thumbnailMediaId || tpl.previewMediaId,
      posterMediaId: tpl.posterMediaId,
      firstInlineImageId: extractFirstInlineImageId(bodyOnly),
      appliedTemplateId: tpl.id,
      bodyFontSizePreset: tpl.paragraphFontSize || 'default',
      templateBodyFontSizePreset: tpl.paragraphFontSize || 'default',
      typography: tpl.typography ? { ...tpl.typography } : undefined,
      infoTable: extractedInfo,
      ...metrics,
      createdAt: tpl.createdAt,
      updatedAt: tpl.updatedAt,
    },
    blocks: bodyOnly,
  };
}

export function App() {
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState<WorkspaceIndex | null>(null);
  const [templates, setTemplates] = useState<ScriptTemplate[]>([]);
  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(null);
  const [activeScript, setActiveScript] = useState<ScriptDocument | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<ScriptTemplate | null>(null);
  const [editingTemplateDraft, setEditingTemplateDraft] = useState<ScriptDocument | null>(null);
  const [templateEditDirty, setTemplateEditDirty] = useState(false);
  const [writerMode, setWriterMode] = useState<WriterMode>('off');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [archivePendingScript, setArchivePendingScript] = useState<ScriptMetadata | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [folderStatus, setFolderStatus] = useState<FolderConnectionStatus>(
    storageService.getStatus()
  );

  const saveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveMaxWaitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const docxSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDocRef = useRef<ScriptDocument | null>(null);
  const pendingIndexRef = useRef<WorkspaceIndex | null>(null);
  const saveInFlightRef = useRef<Promise<void> | null>(null);
  const saveEpochRef = useRef(0);
  const indexRef = useRef<WorkspaceIndex | null>(null);
  const templatesRef = useRef<ScriptTemplate[]>([]);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  useEffect(() => {
    templatesRef.current = templates;
  }, [templates]);

  const permanentlyDeleteScripts = useCallback(
    async (scriptIds: string[], explicitIndex?: WorkspaceIndex): Promise<WorkspaceIndex | null> => {
      const currentIndex = explicitIndex ?? indexRef.current;
      if (!currentIndex || scriptIds.length === 0) return currentIndex ?? null;

      const targetSet = new Set(scriptIds);
      const purgedMetas = currentIndex.scripts.filter((s) => targetSet.has(s.id));
      if (purgedMetas.length === 0) return currentIndex;

      const purgedDocs = await Promise.all(
        purgedMetas.map(async (meta) => ({
          meta,
          doc: await storageService.loadScript(meta.id),
        }))
      );

      const remainingScripts = currentIndex.scripts.filter((s) => !targetSet.has(s.id));
      const orphanedMediaIds = findOrphanedMediaIdsForPurgedScripts(
        purgedDocs,
        remainingScripts,
        currentIndex.spaces,
        templatesRef.current
      );

      for (const mediaId of orphanedMediaIds) {
        await storageService.deleteMedia(mediaId);
      }

      for (const meta of purgedMetas) {
        await storageService.deleteScript(meta.id, meta.docxFileName);
      }

      const nextMedia = { ...currentIndex.media };
      for (const mediaId of orphanedMediaIds) {
        delete nextMedia[mediaId];
      }

      const nextIndex: WorkspaceIndex = {
        ...currentIndex,
        scripts: remainingScripts,
        media: nextMedia,
        updatedAt: new Date().toISOString(),
      };

      indexRef.current = nextIndex;
      setIndex(nextIndex);
      await storageService.saveIndex(nextIndex, nextIndex.settings.backupDebounceMs);
      await storageService.runBackupNow();
      return nextIndex;
    },
    []
  );

  const cleanupExpiredArchives = useCallback(
    async (explicitIndex?: WorkspaceIndex): Promise<WorkspaceIndex | null> => {
      const currentIndex = explicitIndex ?? indexRef.current;
      if (!currentIndex) return null;
      const nowMs = Date.now();
      const expiredIds = currentIndex.scripts
        .filter((s) => isScriptExpired(s, nowMs))
        .map((s) => s.id);
      if (expiredIds.length === 0) return currentIndex;
      return permanentlyDeleteScripts(expiredIds, currentIndex);
    },
    [permanentlyDeleteScripts]
  );

  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      await storageService.init();
      let loadedIndex = await storageService.loadIndex();
      let loadedTemplates = await storageService.loadTemplates();

      // Seed fresh workspace or upgrade v1 prototype schema cleanly
      if (!loadedIndex || (loadedIndex.version ?? 1) < 2) {
        loadedIndex = createSeedIndex();
        await storageService.saveIndex(loadedIndex);
        for (const seedDoc of SEED_SCRIPTS) {
          await storageService.saveScript(seedDoc);
        }
        loadedTemplates = SEED_TEMPLATES;
        await storageService.saveTemplates(loadedTemplates);
      }

      if (!loadedTemplates) {
        loadedTemplates = SEED_TEMPLATES;
        await storageService.saveTemplates(loadedTemplates);
      }

      // Ensure settings defaults & migrate removed/legacy dashboard widgets cleanly
      const rawWidgets = loadedIndex.settings?.dashboardWidgets;
      const filteredWidgets = Array.isArray(rawWidgets)
        ? rawWidgets
            .filter((w) => PERMANENT_WIDGET_KINDS.has(w.kind))
            .map((w) =>
              w.kind === 'recent-scripts' && w.title === 'Recent & Active Scripts'
                ? { ...w, title: 'Recent Scripts' }
                : w
            )
        : [];
      const renamedRecentTitle =
        Array.isArray(rawWidgets) &&
        rawWidgets.some((w) => w.kind === 'recent-scripts' && w.title === 'Recent & Active Scripts');
      const needsWidgetMigration =
        !Array.isArray(rawWidgets) ||
        filteredWidgets.length !== rawWidgets.length ||
        filteredWidgets.length === 0 ||
        renamedRecentTitle;
      const migratedWidgets =
        filteredWidgets.length > 0 ? filteredWidgets : DEFAULT_DASHBOARD_WIDGETS;

      const rawSectionOrder = loadedIndex.settings?.dashboardSectionOrder;
      const validSectionSet = new Set<DashboardSectionId>(DEFAULT_DASHBOARD_SECTION_ORDER);
      const seenSections = new Set<DashboardSectionId>();
      const cleanedSections: DashboardSectionId[] = [];
      if (Array.isArray(rawSectionOrder)) {
        for (const sid of rawSectionOrder) {
          if (validSectionSet.has(sid) && !seenSections.has(sid)) {
            seenSections.add(sid);
            cleanedSections.push(sid);
          }
        }
      }
      for (const sid of DEFAULT_DASHBOARD_SECTION_ORDER) {
        if (!seenSections.has(sid)) cleanedSections.push(sid);
      }

      const currentFolderStatus = storageService.getStatus();
      const hasKnownBackupTarget = Boolean(
        currentFolderStatus.backupFolderConnected || loadedIndex.settings?.backupFolderName
      );
      const mergedSettings: AppSettings = {
        ...DEFAULT_SETTINGS,
        ...loadedIndex.settings,
        lastBackupAt: hasKnownBackupTarget ? loadedIndex.settings?.lastBackupAt : undefined,
        dashboardWidgets: migratedWidgets,
        dashboardSectionOrder: cleanedSections,
      };
      const clearedStaleBackupAt =
        !hasKnownBackupTarget && Boolean(loadedIndex.settings?.lastBackupAt);
      loadedIndex = { ...loadedIndex, settings: mergedSettings };
      if (needsWidgetMigration || !Array.isArray(rawSectionOrder) || clearedStaleBackupAt) {
        await storageService.saveIndex(loadedIndex);
      }

      // Permanently purge any expired archived scripts at startup
      const cleanedIndex = await cleanupExpiredArchives(loadedIndex);
      if (cleanedIndex) {
        loadedIndex = cleanedIndex;
      }

      await restoreCustomFonts(mergedSettings.customFonts);
      applyDualFontCSS(mergedSettings.englishFont, mergedSettings.banglaFont);
      void getSystemFontFamilies();

      storageService.setOnBackupComplete((timestamp) => {
        setIndex((prev) =>
          prev
            ? { ...prev, settings: { ...prev.settings, lastBackupAt: timestamp } }
            : prev
        );
        setFolderStatus(storageService.getStatus());
      });

      storageService.setOnRecoveryNotice((message) => {
        setRecoveryNotice(message);
      });

      if (mounted) {
        setIndex(loadedIndex);
        setTemplates(loadedTemplates);
        setActiveSpaceId(loadedIndex.spaces[0]?.id ?? null);
        setFolderStatus(storageService.getStatus());
        setLoading(false);
      }
    }

    void bootstrap();
    return () => {
      mounted = false;
    };
  }, [cleanupExpiredArchives]);

  useEffect(() => {
    const runCleanup = () => {
      void cleanupExpiredArchives();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runCleanup();
      }
    };
    window.addEventListener('focus', runCleanup);
    document.addEventListener('visibilitychange', handleVisibility);
    const interval = setInterval(runCleanup, 60_000);
    return () => {
      window.removeEventListener('focus', runCleanup);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(interval);
    };
  }, [cleanupExpiredArchives]);

  useEffect(() => {
    if (index?.settings) {
      applyDualFontCSS(index.settings.englishFont, index.settings.banglaFont);
    }
  }, [index?.settings.englishFont, index?.settings.banglaFont]);

  const persistIndex = (nextIndex: WorkspaceIndex) => {
    indexRef.current = nextIndex;
    setIndex(nextIndex);
    void storageService.saveIndex(nextIndex, nextIndex.settings.backupDebounceMs);
  };

  const activeScripts = useMemo(
    () => (index ? index.scripts.filter((s) => !isScriptArchived(s)) : []),
    [index]
  );

  const archivedScripts = useMemo(
    () => (index ? index.scripts.filter((s) => isScriptArchived(s)) : []),
    [index]
  );

  const scriptCountsBySpace = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of activeScripts) {
      counts[s.spaceId] = (counts[s.spaceId] || 0) + 1;
    }
    return counts;
  }, [activeScripts]);

  const handleCreateSpace = async (payload: CreateSpacePayload) => {
    const currentIndex = indexRef.current;
    if (!currentIndex) return;
    let dpMediaId: string | undefined;
    if (payload.iconType === 'image' && payload.imageBlob) {
      dpMediaId = createId('spc');
      const ext = payload.imageBlob.type.includes('png') ? 'png' : 'jpg';
      await storageService.saveMedia(dpMediaId, payload.imageBlob, `media/${dpMediaId}.${ext}`);
    }

    const latestIndex = indexRef.current ?? currentIndex;
    const newSpace: Space = {
      id: createId('space'),
      name: payload.name,
      icon: payload.iconName,
      iconType: payload.iconType,
      iconName: payload.iconName,
      imageDataUrl: payload.iconType === 'image' ? payload.imageDataUrl : undefined,
      dpMediaId,
      color: payload.color,
      viewMode: 'gallery',
      displayMode: latestIndex.settings.defaultDisplayMode,
      sortBy: 'date-desc',
      createdAt: new Date().toISOString(),
    };
    const nextIndex: WorkspaceIndex = {
      ...latestIndex,
      spaces: [...latestIndex.spaces, newSpace],
      updatedAt: new Date().toISOString(),
    };
    persistIndex(nextIndex);
    setActiveSpaceId(newSpace.id);
    setActiveView('space');
  };

  const handleUpdateSpace = (updatedSpace: Space) => {
    const currentIndex = indexRef.current;
    if (!currentIndex) return;
    const nextIndex: WorkspaceIndex = {
      ...currentIndex,
      spaces: currentIndex.spaces.map((sp) => (sp.id === updatedSpace.id ? updatedSpace : sp)),
      updatedAt: new Date().toISOString(),
    };
    persistIndex(nextIndex);
  };

  const handleEditSpaceFromSidebar = async (spaceId: string, payload: CreateSpacePayload) => {
    if (!index) return;
    const existing = index.spaces.find((sp) => sp.id === spaceId);
    if (!existing) return;

    let nextDpMediaId = existing.dpMediaId;
    let nextImageDataUrl = existing.imageDataUrl;

    if (payload.iconType === 'image') {
      if (payload.imageBlob) {
        const newMediaId = createId('spc');
        const ext = payload.imageBlob.type.includes('png') ? 'png' : 'jpg';
        await storageService.saveMedia(
          newMediaId,
          payload.imageBlob,
          `media/${newMediaId}.${ext}`
        );
        if (existing.dpMediaId) {
          void storageService.deleteMedia(existing.dpMediaId);
        }
        nextDpMediaId = newMediaId;
        nextImageDataUrl = payload.imageDataUrl;
      } else {
        nextImageDataUrl = payload.imageDataUrl ?? existing.imageDataUrl;
      }
    } else {
      if (existing.dpMediaId) {
        void storageService.deleteMedia(existing.dpMediaId);
      }
      nextDpMediaId = undefined;
      nextImageDataUrl = undefined;
    }

    const updatedSpace: Space = {
      ...existing,
      name: payload.name,
      icon: payload.iconName,
      iconType: payload.iconType,
      iconName: payload.iconName,
      color: payload.color,
      dpMediaId: nextDpMediaId,
      imageDataUrl: nextImageDataUrl,
    };

    handleUpdateSpace(updatedSpace);
  };

  const handleDeleteSpace = async (
    spaceId: string,
    disposition: { action: 'move'; targetSpaceId: string } | { action: 'archive' }
  ) => {
    const currentIndex = indexRef.current;
    if (!currentIndex) return;
    const targetSpace = currentIndex.spaces.find((sp) => sp.id === spaceId);
    if (!targetSpace) return;

    await flushPendingSave();
    const nowIso = new Date().toISOString();
    const defaultDays = clampRetentionDays(currentIndex.settings.defaultArchiveRetentionDays ?? 30);
    const purgeAt = computePurgeTimestamp(nowIso, defaultDays);

    const remainingSpaces = currentIndex.spaces.filter((sp) => sp.id !== spaceId);
    const affectedScriptIds: string[] = [];

    const nextScripts = currentIndex.scripts.map((sc) => {
      if (sc.spaceId !== spaceId) return sc;
      affectedScriptIds.push(sc.id);
      if (disposition.action === 'move' && !isScriptArchived(sc)) {
        return { ...sc, spaceId: disposition.targetSpaceId, updatedAt: nowIso };
      }
      if (!isScriptArchived(sc)) {
        return { ...sc, archivedAt: nowIso, purgeAt, retentionDays: defaultDays };
      }
      return sc;
    });

    for (const sid of affectedScriptIds) {
      const doc = await storageService.loadScript(sid);
      if (!doc) continue;
      if (disposition.action === 'move' && !isScriptArchived(doc.metadata)) {
        await storageService.saveScript(
          {
            ...doc,
            metadata: {
              ...doc.metadata,
              spaceId: disposition.targetSpaceId,
              updatedAt: nowIso,
            },
          },
          undefined,
          currentIndex.settings.backupDebounceMs
        );
      } else if (!isScriptArchived(doc.metadata)) {
        await storageService.saveScript(
          {
            ...doc,
            metadata: {
              ...doc.metadata,
              archivedAt: nowIso,
              purgeAt,
              retentionDays: defaultDays,
            },
          },
          undefined,
          currentIndex.settings.backupDebounceMs
        );
      }
    }

    // Clean up deleted space branding assets if not referenced elsewhere
    if (targetSpace.coverMediaId) {
      void storageService.deleteMedia(targetSpace.coverMediaId);
    }
    if (targetSpace.dpMediaId) {
      void storageService.deleteMedia(targetSpace.dpMediaId);
    }

    const nextIndex: WorkspaceIndex = {
      ...currentIndex,
      spaces: remainingSpaces,
      scripts: nextScripts,
      updatedAt: nowIso,
    };
    persistIndex(nextIndex);

    if (activeScript && activeScript.metadata.spaceId === spaceId) {
      if (disposition.action === 'move') {
        setActiveScript({
          ...activeScript,
          metadata: { ...activeScript.metadata, spaceId: disposition.targetSpaceId },
        });
      } else {
        setActiveScript(null);
        setActiveView(remainingSpaces.length > 0 ? 'archive' : 'dashboard');
      }
    }

    if (activeSpaceId === spaceId) {
      setActiveSpaceId(remainingSpaces[0]?.id ?? null);
      if (activeView === 'space') {
        setActiveView(remainingSpaces.length > 0 ? 'space' : 'dashboard');
      }
    }
  };

  const handleOpenScript = async (scriptId: string) => {
    await flushPendingSave();
    let doc = await storageService.loadScript(scriptId);
    if (!doc && index) {
      const meta = index.scripts.find((s) => s.id === scriptId);
      if (meta) {
        doc = {
          metadata: meta,
          blocks: [{ id: createId('blk'), type: 'paragraph', content: '' }],
        };
      }
    }
    if (doc) {
      const hadInlineInfo = doc.blocks.some((b) => b.type === 'infotable');
      const migratedInfo = doc.metadata.infoTable ?? extractInfoTable(doc.blocks);
      const strippedBlocks = hadInlineInfo
        ? doc.blocks.filter((b) => b.type !== 'infotable')
        : doc.blocks;
      const normalizedBlocks = ensureTrailingParagraph(strippedBlocks);
      const normalizedDoc: ScriptDocument = {
        ...doc,
        metadata: {
          ...doc.metadata,
          infoTable: migratedInfo,
        },
        blocks: normalizedBlocks,
      };
      if (hadInlineInfo || normalizedBlocks !== doc.blocks) {
        void storageService.saveScript(
          normalizedDoc,
          undefined,
          index?.settings.backupDebounceMs
        );
      }
      setActiveScript(normalizedDoc);
      setSaveStatus('saved');
      setActiveSpaceId(normalizedDoc.metadata.spaceId);
      setActiveView('editor');
    }
  };

  const handleCreateScript = async (
    targetSpaceId?: string,
    dateOverride?: string,
    templateId?: string
  ) => {
    if (!index) return;
    const spaceId = targetSpaceId || activeSpaceId || index.spaces[0]?.id;
    if (!spaceId) return;

    const now = new Date().toISOString();
    const chosenTemplate = templateId
      ? templates.find((t) => t.id === templateId)
      : undefined;

    let initialBlocks: ScriptBlock[] = [
      { id: createId('blk'), type: 'paragraph', content: '' },
    ];
    let infoTable = createDefaultInfoTable({
      genre: '',
      year: String(new Date().getFullYear()),
      status: 'Idea',
      uploaded: false,
      platforms: [],
    });

    if (chosenTemplate) {
      const instantiated: ScriptBlock[] = chosenTemplate.blocks.map((b) => ({
        ...b,
        id: createId('blk'),
        tableData: b.tableData ? b.tableData.map((r) => [...r]) : undefined,
        infoTable: b.infoTable
          ? {
              ...b.infoTable,
              columns: b.infoTable.columns.map((c) => ({
                ...c,
                options: c.options ? [...c.options] : undefined,
                optionColors: c.optionColors ? { ...c.optionColors } : undefined,
              })),
              values: { ...b.infoTable.values },
            }
          : undefined,
      }));
      const tplInfo = extractInfoTable(instantiated);
      if (tplInfo) {
        infoTable = tplInfo;
      }
      initialBlocks = ensureTrailingParagraph(
        instantiated.filter((b) => b.type !== 'infotable')
      );
    }

    const metrics = computeScriptMetrics(initialBlocks);
    const presetId = chosenTemplate
      ? resolveBodyTypographyPreset(chosenTemplate.paragraphFontSize).id
      : undefined;

    const newDoc: ScriptDocument = {
      metadata: {
        id: createId('scr'),
        spaceId,
        title: '',
        date: dateOverride || now.slice(0, 10),
        infoTable,
        firstInlineImageId: extractFirstInlineImageId(initialBlocks),
        appliedTemplateId: chosenTemplate?.id,
        templateBodyFontSizePreset: presetId,
        bodyFontSizePreset: presetId,
        typography: chosenTemplate?.typography ? { ...chosenTemplate.typography } : undefined,
        ...metrics,
        createdAt: now,
        updatedAt: now,
        docxFileName: `untitled-script-${Date.now().toString().slice(-4)}.docx`,
      },
      blocks: initialBlocks,
    };

    const nextIndex: WorkspaceIndex = {
      ...index,
      scripts: [newDoc.metadata, ...index.scripts],
      updatedAt: now,
    };
    persistIndex(nextIndex);
    await storageService.saveScript(newDoc);
    setEditingTemplate(null);
    setEditingTemplateDraft(null);
    setTemplateEditDirty(false);
    setActiveScript(newDoc);
    setSaveStatus('saved');
    setActiveSpaceId(spaceId);
    setActiveView('editor');
  };

  const handleImportDocx = async (file: File, targetSpaceId?: string) => {
    if (!index) return;
    const spaceId = targetSpaceId || activeSpaceId || index.spaces[0]?.id;
    if (!spaceId) return;

    await flushPendingSave();
    try {
      const importedDoc = await parseDocxFileToScript(file, spaceId);
      const nextIndex: WorkspaceIndex = {
        ...index,
        scripts: [importedDoc.metadata, ...index.scripts],
        updatedAt: new Date().toISOString(),
      };
      persistIndex(nextIndex);
      await storageService.saveScript(importedDoc);
      setEditingTemplate(null);
      setEditingTemplateDraft(null);
      setTemplateEditDirty(false);
      setActiveScript(importedDoc);
      setSaveStatus('saved');
      setActiveSpaceId(spaceId);
      setActiveView('editor');
    } catch (err) {
      setRecoveryNotice(
        err instanceof Error ? err.message : 'Failed to import .docx file.'
      );
    }
  };

  const handleArchiveScript = async (scriptId: string, retentionDays: number) => {
    if (!index) return;
    const nowIso = new Date().toISOString();
    const days = clampRetentionDays(retentionDays);
    const purgeAt = computePurgeTimestamp(nowIso, days);

    const nextIndex: WorkspaceIndex = {
      ...index,
      scripts: index.scripts.map((s) =>
        s.id === scriptId
          ? { ...s, archivedAt: nowIso, purgeAt, retentionDays: days }
          : s
      ),
      updatedAt: nowIso,
    };
    persistIndex(nextIndex);

    const doc = await storageService.loadScript(scriptId);
    if (doc) {
      const updatedDoc: ScriptDocument = {
        ...doc,
        metadata: {
          ...doc.metadata,
          archivedAt: nowIso,
          purgeAt,
          retentionDays: days,
        },
      };
      await storageService.saveScript(
        updatedDoc,
        undefined,
        nextIndex.settings.backupDebounceMs
      );
    }

    if (activeScript?.metadata.id === scriptId) {
      setActiveScript(null);
      setActiveView('space');
    }
    setArchivePendingScript(null);
  };

  const handleRestoreScript = async (scriptId: string) => {
    if (!index) return;
    const nowIso = new Date().toISOString();
    const fallbackSpaceId = index.spaces[0]?.id;

    const nextIndex: WorkspaceIndex = {
      ...index,
      scripts: index.scripts.map((s) => {
        if (s.id !== scriptId) return s;
        const { archivedAt: _a, purgeAt: _p, retentionDays: _r, ...rest } = s;
        const hasSpace = index.spaces.some((sp) => sp.id === rest.spaceId);
        return {
          ...rest,
          spaceId: hasSpace ? rest.spaceId : fallbackSpaceId || rest.spaceId,
          updatedAt: nowIso,
        };
      }),
      updatedAt: nowIso,
    };
    persistIndex(nextIndex);

    const doc = await storageService.loadScript(scriptId);
    if (doc) {
      const { archivedAt: _a, purgeAt: _p, retentionDays: _r, ...restMeta } = doc.metadata;
      const hasSpace = index.spaces.some((sp) => sp.id === restMeta.spaceId);
      const updatedDoc: ScriptDocument = {
        ...doc,
        metadata: {
          ...restMeta,
          spaceId: hasSpace ? restMeta.spaceId : fallbackSpaceId || restMeta.spaceId,
          updatedAt: nowIso,
        },
      };
      await storageService.saveScript(
        updatedDoc,
        undefined,
        nextIndex.settings.backupDebounceMs
      );
    }
  };

  const handleUpdateArchivedRetention = async (scriptId: string, retentionDays: number) => {
    if (!index) return;
    const nowIso = new Date().toISOString();
    const days = clampRetentionDays(retentionDays);
    const purgeAt = computePurgeTimestamp(nowIso, days);

    const nextIndex: WorkspaceIndex = {
      ...index,
      scripts: index.scripts.map((s) =>
        s.id === scriptId ? { ...s, retentionDays: days, purgeAt } : s
      ),
      updatedAt: nowIso,
    };
    persistIndex(nextIndex);

    const doc = await storageService.loadScript(scriptId);
    if (doc) {
      await storageService.saveScript(
        {
          ...doc,
          metadata: { ...doc.metadata, retentionDays: days, purgeAt },
        },
        undefined,
        nextIndex.settings.backupDebounceMs
      );
    }
  };

  const scheduleDocxSync = useCallback((docSnapshot: ScriptDocument, idxSnapshot: WorkspaceIndex) => {
    if (docxSyncTimerRef.current) clearTimeout(docxSyncTimerRef.current);
    docxSyncTimerRef.current = setTimeout(() => {
      docxSyncTimerRef.current = null;
      void (async () => {
        try {
          const spaceMode =
            idxSnapshot.spaces.find((sp) => sp.id === docSnapshot.metadata.spaceId)
              ?.displayMode || idxSnapshot.settings.defaultDisplayMode;
          const resolvedFonts = resolveEffectiveScriptFonts({
            scriptTypography: docSnapshot.metadata.typography,
            appPrimaryFont: idxSnapshot.settings.englishFont,
            appSecondaryFont: idxSnapshot.settings.banglaFont,
            customFonts: idxSnapshot.settings.customFonts,
          });
          const docxBlob = await generateDocxBlob(
            docSnapshot,
            resolvedFonts.primaryFont,
            spaceMode,
            resolvedFonts.secondaryFont
          );
          await storageService.saveScript(
            docSnapshot,
            docxBlob,
            idxSnapshot.settings.backupDebounceMs
          );
        } catch (err) {
          console.error('Background DOCX sync warning:', err);
        }
      })();
    }, 1800);
  }, []);

  const flushPendingSave = useCallback(async () => {
    if (saveDebounceRef.current) {
      clearTimeout(saveDebounceRef.current);
      saveDebounceRef.current = null;
    }
    if (saveMaxWaitRef.current) {
      clearTimeout(saveMaxWaitRef.current);
      saveMaxWaitRef.current = null;
    }

    if (saveInFlightRef.current) {
      await saveInFlightRef.current;
    }

    if (!pendingDocRef.current && !pendingIndexRef.current) return;

    const drain = (async () => {
      let failed = false;
      while (pendingDocRef.current || pendingIndexRef.current) {
        const docSnapshot = pendingDocRef.current;
        const idxSnapshot = pendingIndexRef.current;
        const batchEpoch = saveEpochRef.current;
        pendingDocRef.current = null;
        pendingIndexRef.current = null;

        try {
          if (idxSnapshot) {
            await storageService.saveIndex(
              idxSnapshot,
              idxSnapshot.settings.backupDebounceMs
            );
          }
          if (docSnapshot) {
            await storageService.saveScript(
              docSnapshot,
              undefined,
              idxSnapshot?.settings.backupDebounceMs
            );
            if (idxSnapshot) {
              scheduleDocxSync(docSnapshot, idxSnapshot);
            }
          }
          if (
            saveEpochRef.current === batchEpoch &&
            !pendingDocRef.current &&
            !pendingIndexRef.current
          ) {
            setSaveStatus('saved');
          }
        } catch (err) {
          console.error('Failed to persist local script JSON:', err);
          if (docSnapshot && !pendingDocRef.current) {
            pendingDocRef.current = docSnapshot;
          }
          if (idxSnapshot && !pendingIndexRef.current) {
            pendingIndexRef.current = idxSnapshot;
          }
          failed = true;
          setSaveStatus('error');
          break;
        }
      }
      if (!failed && !pendingDocRef.current && !pendingIndexRef.current) {
        setSaveStatus('saved');
      }
    })();

    saveInFlightRef.current = drain;
    try {
      await drain;
    } finally {
      if (saveInFlightRef.current === drain) {
        saveInFlightRef.current = null;
      }
    }
  }, [scheduleDocxSync]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingSave();
      }
    };
    const handlePageHide = () => {
      void flushPendingSave();
    };
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pendingDocRef.current || pendingIndexRef.current || saveInFlightRef.current) {
        void flushPendingSave();
        e.preventDefault();
        e.returnValue = '';
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [flushPendingSave]);

  const handleEditorChange = (updatedDoc: ScriptDocument) => {
    const normalizedBlocks = ensureTrailingParagraph(updatedDoc.blocks);
    const docToSave: ScriptDocument =
      normalizedBlocks === updatedDoc.blocks
        ? updatedDoc
        : { ...updatedDoc, blocks: normalizedBlocks };

    setActiveScript(docToSave);
    setSaveStatus('saving');
    const currentIndex = indexRef.current;
    if (!currentIndex) return;

    const clonedMetadata: ScriptMetadata = {
      ...docToSave.metadata,
      infoTable: docToSave.metadata.infoTable
        ? {
            ...docToSave.metadata.infoTable,
            columns: docToSave.metadata.infoTable.columns.map((c) => ({
              ...c,
              options: c.options ? [...c.options] : undefined,
              optionColors: c.optionColors ? { ...c.optionColors } : undefined,
            })),
            values: { ...docToSave.metadata.infoTable.values },
          }
        : undefined,
    };

    const nextIndex: WorkspaceIndex = {
      ...currentIndex,
      scripts: currentIndex.scripts.map((s) =>
        s.id === clonedMetadata.id ? clonedMetadata : s
      ),
      updatedAt: new Date().toISOString(),
    };
    indexRef.current = nextIndex;
    setIndex(nextIndex);

    saveEpochRef.current += 1;
    pendingDocRef.current = docToSave;
    pendingIndexRef.current = nextIndex;

    if (saveDebounceRef.current) clearTimeout(saveDebounceRef.current);
    saveDebounceRef.current = setTimeout(() => {
      saveDebounceRef.current = null;
      void flushPendingSave();
    }, 250);

    if (!saveMaxWaitRef.current) {
      saveMaxWaitRef.current = setTimeout(() => {
        saveMaxWaitRef.current = null;
        void flushPendingSave();
      }, 1500);
    }
  };

  const handleSaveTemplate = (
    name: string,
    keyword: string,
    blocks: ScriptBlock[],
    paragraphFontSize: BodyFontSizePreset = 'default',
    previewMedia?: {
      previewMediaId?: string;
      thumbnailMediaId?: string;
      posterMediaId?: string;
    },
    overwriteTemplateId?: string,
    typography?: ScriptTypography
  ) => {
    const now = new Date().toISOString();
    const cleanKw =
      normalizeTemplateKeyword(keyword || name) || `tpl-${Date.now().toString().slice(-4)}`;
    const existing = overwriteTemplateId
      ? templates.find((t) => t.id === overwriteTemplateId)
      : templates.find((t) => t.keyword === cleanKw);
    const presetCfg = resolveBodyTypographyPreset(paragraphFontSize);
    const primaryOverride = typography?.primaryFont?.trim() || undefined;
    const secondaryOverride = typography?.secondaryFont?.trim() || undefined;
    const savedTypography =
      primaryOverride || secondaryOverride
        ? {
            ...(primaryOverride ? { primaryFont: primaryOverride } : {}),
            ...(secondaryOverride ? { secondaryFont: secondaryOverride } : {}),
          }
        : undefined;
    const newTpl: ScriptTemplate = {
      id: existing?.id ?? createId('tpl'),
      name: name.trim() || cleanKw,
      keyword: cleanKw,
      blocks: cloneBlockDraftsFromDoc(blocks),
      previewMediaId: previewMedia?.previewMediaId ?? existing?.previewMediaId,
      thumbnailMediaId: previewMedia?.thumbnailMediaId ?? existing?.thumbnailMediaId,
      posterMediaId: previewMedia?.posterMediaId ?? existing?.posterMediaId,
      paragraphFontSize: presetCfg.id,
      paragraphLineHeight: presetCfg.lineHeight,
      typography: savedTypography,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const next = overwriteTemplateId
      ? templates.map((t) => (t.id === overwriteTemplateId ? newTpl : t))
      : [newTpl, ...templates.filter((t) => t.keyword !== cleanKw)];
    setTemplates(next);
    void storageService.saveTemplates(next, index?.settings.backupDebounceMs);
    return newTpl;
  };

  const handleOpenTemplateForEdit = async (templateId: string) => {
    await flushPendingSave();
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl || !index) return;
    const defaultSpaceId = activeSpaceId || index.spaces[0]?.id || 'space_movies';
    setActiveScript(null);
    setEditingTemplate(tpl);
    setEditingTemplateDraft(templateToEditableDocument(tpl, defaultSpaceId));
    setTemplateEditDirty(false);
    setWriterMode('off');
    setActiveView('editor');
  };

  const handleTemplateDraftChange = (updatedDoc: ScriptDocument) => {
    const normalizedBlocks = ensureTrailingParagraph(updatedDoc.blocks);
    setEditingTemplateDraft(
      normalizedBlocks === updatedDoc.blocks
        ? updatedDoc
        : { ...updatedDoc, blocks: normalizedBlocks }
    );
    setTemplateEditDirty(true);
  };

  const handleOverwriteEditedTemplate = (draftDoc: ScriptDocument) => {
    if (!editingTemplate) return;
    const now = new Date().toISOString();
    const presetCfg = resolveBodyTypographyPreset(
      draftDoc.metadata.bodyFontSizePreset ||
        draftDoc.metadata.templateBodyFontSizePreset ||
        editingTemplate.paragraphFontSize ||
        'default'
    );
    const primaryOverride = draftDoc.metadata.typography?.primaryFont?.trim() || undefined;
    const secondaryOverride = draftDoc.metadata.typography?.secondaryFont?.trim() || undefined;
    const savedTypography =
      primaryOverride || secondaryOverride
        ? {
            ...(primaryOverride ? { primaryFont: primaryOverride } : {}),
            ...(secondaryOverride ? { secondaryFont: secondaryOverride } : {}),
          }
        : undefined;
    const updatedTpl: ScriptTemplate = {
      ...editingTemplate,
      name: draftDoc.metadata.title.trim() || editingTemplate.name,
      blocks: cloneBlockDraftsFromDoc(draftDoc.blocks, draftDoc.metadata.infoTable),
      previewMediaId:
        draftDoc.metadata.thumbnailMediaId ||
        draftDoc.metadata.posterMediaId ||
        draftDoc.metadata.firstInlineImageId ||
        editingTemplate.previewMediaId,
      thumbnailMediaId: draftDoc.metadata.thumbnailMediaId,
      posterMediaId: draftDoc.metadata.posterMediaId,
      paragraphFontSize: presetCfg.id,
      paragraphLineHeight: presetCfg.lineHeight,
      typography: savedTypography,
      updatedAt: now,
    };
    const next = templates.map((t) => (t.id === updatedTpl.id ? updatedTpl : t));
    setTemplates(next);
    setEditingTemplate(updatedTpl);
    setTemplateEditDirty(false);
    void storageService.saveTemplates(next, index?.settings.backupDebounceMs);
  };

  const handleSaveTemplateAsCopy = (
    name: string,
    keyword: string,
    draftDoc: ScriptDocument
  ) => {
    const baseKw =
      normalizeTemplateKeyword(keyword || name) || `tpl-${Date.now().toString().slice(-4)}`;
    let uniqueKw = baseKw;
    let suffix = 2;
    while (templates.some((t) => t.keyword === uniqueKw)) {
      uniqueKw = `${baseKw}-${suffix}`;
      suffix += 1;
    }
    const now = new Date().toISOString();
    const presetCfg = resolveBodyTypographyPreset(
      draftDoc.metadata.bodyFontSizePreset ||
        draftDoc.metadata.templateBodyFontSizePreset ||
        'default'
    );
    const primaryOverride = draftDoc.metadata.typography?.primaryFont?.trim() || undefined;
    const secondaryOverride = draftDoc.metadata.typography?.secondaryFont?.trim() || undefined;
    const savedTypography =
      primaryOverride || secondaryOverride
        ? {
            ...(primaryOverride ? { primaryFont: primaryOverride } : {}),
            ...(secondaryOverride ? { secondaryFont: secondaryOverride } : {}),
          }
        : undefined;
    const copyTpl: ScriptTemplate = {
      id: createId('tpl'),
      name: name.trim() || uniqueKw,
      keyword: uniqueKw,
      blocks: cloneBlockDraftsFromDoc(draftDoc.blocks, draftDoc.metadata.infoTable),
      previewMediaId:
        draftDoc.metadata.thumbnailMediaId ||
        draftDoc.metadata.posterMediaId ||
        draftDoc.metadata.firstInlineImageId,
      thumbnailMediaId: draftDoc.metadata.thumbnailMediaId,
      posterMediaId: draftDoc.metadata.posterMediaId,
      paragraphFontSize: presetCfg.id,
      paragraphLineHeight: presetCfg.lineHeight,
      typography: savedTypography,
      createdAt: now,
      updatedAt: now,
    };
    const next = [copyTpl, ...templates];
    setTemplates(next);
    setEditingTemplate(copyTpl);
    setEditingTemplateDraft(
      templateToEditableDocument(copyTpl, draftDoc.metadata.spaceId)
    );
    setTemplateEditDirty(false);
    void storageService.saveTemplates(next, index?.settings.backupDebounceMs);
  };

  const handleRenameTemplate = (templateId: string, name: string, keyword: string) => {
    const now = new Date().toISOString();
    const cleanName = name.trim();
    if (!cleanName) return;
    const cleanKw =
      normalizeTemplateKeyword(keyword || cleanName) || `tpl-${Date.now().toString().slice(-4)}`;
    const next = templates.map((t) =>
      t.id === templateId ? { ...t, name: cleanName, keyword: cleanKw, updatedAt: now } : t
    );
    setTemplates(next);
    if (editingTemplate?.id === templateId) {
      setEditingTemplate((prev) =>
        prev ? { ...prev, name: cleanName, keyword: cleanKw, updatedAt: now } : prev
      );
      setEditingTemplateDraft((prev) =>
        prev ? { ...prev, metadata: { ...prev.metadata, title: cleanName } } : prev
      );
    }
    void storageService.saveTemplates(next, index?.settings.backupDebounceMs);
  };

  const handleDeleteTemplate = (templateId: string) => {
    const next = templates.filter((t) => t.id !== templateId);
    setTemplates(next);
    if (editingTemplate?.id === templateId) {
      setEditingTemplate(null);
      setEditingTemplateDraft(null);
      setTemplateEditDirty(false);
      setWriterMode('off');
      setActiveView('dashboard');
    }
    void storageService.saveTemplates(next, index?.settings.backupDebounceMs);
  };

  const handleUpdateSettings = (nextSettings: AppSettings) => {
    const currentIndex = indexRef.current;
    if (!currentIndex) return;
    const prevDays = clampRetentionDays(currentIndex.settings.defaultArchiveRetentionDays ?? 30);
    const nextDays = clampRetentionDays(nextSettings.defaultArchiveRetentionDays ?? 30);
    const nowIso = new Date().toISOString();

    const updatedScripts =
      prevDays !== nextDays
        ? currentIndex.scripts.map((s) =>
            s.archivedAt
              ? {
                  ...s,
                  retentionDays: nextDays,
                  purgeAt: computePurgeTimestamp(s.archivedAt, nextDays),
                }
              : s
          )
        : currentIndex.scripts;

    persistIndex({
      ...currentIndex,
      scripts: updatedScripts,
      settings: nextSettings,
      updatedAt: nowIso,
    });
  };

  const handleUpdateWidgets = (widgets: DashboardWidget[]) => {
    if (!index) return;
    handleUpdateSettings({
      ...index.settings,
      dashboardWidgets: widgets,
    });
  };

  const handleUpdateSectionOrder = (sectionOrder: DashboardSectionId[]) => {
    if (!index) return;
    handleUpdateSettings({
      ...index.settings,
      dashboardSectionOrder: sectionOrder,
    });
  };

  const editorDocForTheme = editingTemplate ? editingTemplateDraft : activeScript;
  const isNightWriterShell =
    !loading &&
    Boolean(index) &&
    activeView === 'editor' &&
    Boolean(editorDocForTheme) &&
    writerMode === 'night';

  useEffect(() => {
    void window.scriptyDesktop?.setTitleBarTheme?.(isNightWriterShell);
  }, [isNightWriterShell]);

  if (loading || !index) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#FFF9F2] text-[#6E6E73] text-[15px]">
        Loading Scripty workspace...
      </div>
    );
  }

  const activeSpace =
    index.spaces.find((sp) => sp.id === activeSpaceId) || index.spaces[0] || null;

  const editorDoc = editingTemplate ? editingTemplateDraft : activeScript;
  const activeWriterMode: WriterMode =
    activeView === 'editor' && editorDoc ? writerMode : 'off';
  const isDesktopApp = Boolean(
    typeof window !== 'undefined' && window.scriptyDesktop?.isDesktop
  );
  const defaultWriterPrefs: WriterModePrefs = {
    spotlightIntensity: 'focused',
    lineFocusDimming: true,
    carriageRail: true,
    dayCarriageSlider: true,
    typewriterSliderEnabled:
      index.settings.writerModePrefs?.typewriterSliderEnabled ??
      index.settings.writerModePrefs?.carriageRail ??
      true,
    lampEnabled: index.settings.writerModePrefs?.lampEnabled ?? true,
    ...index.settings.writerModePrefs,
  };

  return (
    <div
      className={`h-screen w-screen flex overflow-hidden scripty-font transition-colors duration-300 ${
        isNightWriterShell
          ? 'bg-[#0E0C0C] text-[#F5EFE6]'
          : 'bg-[#FFF9F2] text-[#1D1D1F]'
      }`}
    >
      <Sidebar
        activeView={activeView}
        activeSpaceId={activeSpaceId}
        spaces={index.spaces}
        scriptCounts={scriptCountsBySpace}
        archivedCount={archivedScripts.length}
        writerDimmed={isNightWriterShell}
        onSelectDashboard={() => {
          void flushPendingSave();
          setEditingTemplate(null);
          setEditingTemplateDraft(null);
          setTemplateEditDirty(false);
          setWriterMode('off');
          setActiveView('dashboard');
        }}
        onSelectSpace={(spaceId) => {
          void flushPendingSave();
          setEditingTemplate(null);
          setEditingTemplateDraft(null);
          setTemplateEditDirty(false);
          setWriterMode('off');
          setActiveSpaceId(spaceId);
          setActiveView('space');
        }}
        onCreateSpace={(payload) => void handleCreateSpace(payload)}
        onEditSpace={(spaceId, payload) => void handleEditSpaceFromSidebar(spaceId, payload)}
        onDeleteSpace={(spaceId, disposition) => void handleDeleteSpace(spaceId, disposition)}
        onSelectArchive={() => {
          void flushPendingSave();
          setEditingTemplate(null);
          setEditingTemplateDraft(null);
          setTemplateEditDirty(false);
          setWriterMode('off');
          setActiveView('archive');
        }}
        onSelectSettings={() => {
          void flushPendingSave();
          setEditingTemplate(null);
          setEditingTemplateDraft(null);
          setTemplateEditDirty(false);
          setWriterMode('off');
          setActiveView('settings');
        }}
      />

      <div className="flex-1 h-full flex flex-col min-w-0 overflow-hidden">
        {isDesktopApp && (
          <div
            aria-hidden="true"
            className={`h-[36px] w-full shrink-0 window-drag-region transition-colors duration-300 ${
              isNightWriterShell ? 'bg-[#0E0C0C]' : 'bg-[#FFF9F2]'
            }`}
          />
        )}

        <main className="flex-1 min-h-0 overflow-hidden">
        {activeView === 'dashboard' && (
          <DashboardView
            scripts={activeScripts}
            spaces={index.spaces}
            widgets={index.settings.dashboardWidgets}
            sectionOrder={
              index.settings.dashboardSectionOrder || DEFAULT_DASHBOARD_SECTION_ORDER
            }
            templates={templates}
            onUpdateWidgets={handleUpdateWidgets}
            onUpdateSectionOrder={handleUpdateSectionOrder}
            onRestoreDefaultWidgets={() => {
              if (!index) return;
              handleUpdateSettings({
                ...index.settings,
                dashboardWidgets: DEFAULT_DASHBOARD_WIDGETS,
                dashboardSectionOrder: DEFAULT_DASHBOARD_SECTION_ORDER,
              });
            }}
            onOpenScript={handleOpenScript}
            onCreateScript={(spId, dateOverride, templateId) =>
              void handleCreateScript(spId, dateOverride, templateId)
            }
            onImportDocx={(file, spId) => handleImportDocx(file, spId)}
            onEditTemplate={(templateId) => void handleOpenTemplateForEdit(templateId)}
            onRenameTemplate={handleRenameTemplate}
            onDeleteTemplate={handleDeleteTemplate}
          />
        )}

        {activeView === 'space' && activeSpace && (
          <SpaceView
            space={activeSpace}
            scripts={activeScripts.filter((s) => s.spaceId === activeSpace.id)}
            onUpdateSpace={handleUpdateSpace}
            onOpenScript={handleOpenScript}
            onCreateScript={(spId, dateOverride) => void handleCreateScript(spId, dateOverride)}
            onImportDocx={(file, spId) => handleImportDocx(file, spId)}
            onRequestArchiveScript={(script) => setArchivePendingScript(script)}
          />
        )}

        {activeView === 'archive' && (
          <ArchiveView
            archivedScripts={archivedScripts}
            spaces={index.spaces}
            defaultRetentionDays={index.settings.defaultArchiveRetentionDays ?? 30}
            onUpdateDefaultRetention={(days) =>
              handleUpdateSettings({
                ...index.settings,
                defaultArchiveRetentionDays: clampRetentionDays(days),
              })
            }
            onRestoreScript={(id) => void handleRestoreScript(id)}
            onUpdateRetention={(id, days) => void handleUpdateArchivedRetention(id, days)}
            onPermanentlyDeleteScript={(id) => void permanentlyDeleteScripts([id])}
          />
        )}

        {activeView === 'editor' && editorDoc && (
          <ScriptEditor
            key={editingTemplate ? `tpl:${editingTemplate.id}` : editorDoc.metadata.id}
            document={editorDoc}
            templates={templates}
            defaultDisplayMode={activeSpace?.displayMode || index.settings.defaultDisplayMode}
            banglaFont={index.settings.banglaFont}
            englishFont={index.settings.englishFont}
            customFonts={index.settings.customFonts}
            onCacheCustomFont={(font: CustomFont) => {
              const current = indexRef.current?.settings || index.settings;
              handleUpdateSettings({
                ...current,
                customFonts: [
                  ...current.customFonts.filter(
                    (f) => f.family.toLowerCase() !== font.family.toLowerCase()
                  ),
                  font,
                ],
              });
            }}
            writingEffectsEnabled={index.settings.writingEffectsEnabled}
            writerMode={activeWriterMode}
            writerModePrefs={defaultWriterPrefs}
            saveStatus={saveStatus}
            onFlushSave={() => void flushPendingSave()}
            onToggleWritingEffects={() =>
              handleUpdateSettings({
                ...index.settings,
                writingEffectsEnabled: !index.settings.writingEffectsEnabled,
              })
            }
            onChangeWriterMode={setWriterMode}
            onUpdateWriterModePrefs={(nextPrefs) =>
              handleUpdateSettings({
                ...index.settings,
                writerModePrefs: nextPrefs,
              })
            }
            onChange={editingTemplate ? handleTemplateDraftChange : handleEditorChange}
            onBack={() => {
              void flushPendingSave();
              setWriterMode('off');
              if (editingTemplate) {
                setEditingTemplate(null);
                setEditingTemplateDraft(null);
                setTemplateEditDirty(false);
                setActiveView('dashboard');
              } else {
                setActiveView('space');
              }
            }}
            onSaveTemplate={handleSaveTemplate}
            onDeleteTemplate={handleDeleteTemplate}
            templateEditMode={
              editingTemplate
                ? {
                    template: editingTemplate,
                    hasUnsavedChanges: templateEditDirty,
                    onOverwriteTemplate: handleOverwriteEditedTemplate,
                    onSaveAsNewTemplate: handleSaveTemplateAsCopy,
                    onRenameTemplate: (name, keyword) =>
                      handleRenameTemplate(editingTemplate.id, name, keyword),
                    onDeleteTemplate: () => handleDeleteTemplate(editingTemplate.id),
                  }
                : undefined
            }
          />
        )}

        {activeView === 'settings' && (
          <SettingsView
            settings={index.settings}
            folderStatus={folderStatus}
            onUpdateSettings={handleUpdateSettings}
            onPickMainFolder={async () => {
              const name = await storageService.pickMainFolder();
              if (name) {
                handleUpdateSettings({ ...index.settings, mainFolderName: name });
                setFolderStatus(storageService.getStatus());
              }
            }}
            onPickBackupFolder={async () => {
              const name = await storageService.pickBackupFolder();
              if (name) {
                const nextStatus = storageService.getStatus();
                handleUpdateSettings({
                  ...index.settings,
                  backupFolderName: name,
                  lastBackupAt: nextStatus.lastBackupAt ?? index.settings.lastBackupAt,
                });
                setFolderStatus(nextStatus);
              }
            }}
            onRunBackupNow={async () => {
              await storageService.runBackupNow();
              setFolderStatus(storageService.getStatus());
            }}
          />
        )}
        </main>
      </div>

      {recoveryNotice && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 max-w-sm apple-popover border border-[#800020]/25 bg-[#FFF9F2] px-4 py-3 shadow-lg flex items-start justify-between gap-3"
        >
          <div className="text-[14px] text-[#241B16]">{recoveryNotice}</div>
          <button
            type="button"
            onClick={() => setRecoveryNotice(null)}
            className="text-[14px] font-semibold text-[#800020] hover:text-[#D45060] shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {archivePendingScript && (
        <ArchiveConfirmModal
          key={archivePendingScript.id}
          script={archivePendingScript}
          defaultRetentionDays={index.settings.defaultArchiveRetentionDays ?? 30}
          onCancel={() => setArchivePendingScript(null)}
          onConfirmArchive={(scriptId, retentionDays) =>
            void handleArchiveScript(scriptId, retentionDays)
          }
        />
      )}
    </div>
  );
}

export default App;
