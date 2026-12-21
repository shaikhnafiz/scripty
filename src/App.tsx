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
  DEFAULT_SETTINGS,
  SEED_SCRIPTS,
  SEED_TEMPLATES,
} from './data/seedData';
import { generateDocxBlob } from './services/export/docxExport';
import { applyDualFontCSS, restoreCustomFonts } from './services/fonts/fontLoader';
import type { FolderConnectionStatus } from './services/storage/StorageAdapter';
import { storageService } from './services/storage/StorageService';
import type {
  AppSettings,
  BodyFontSizePreset,
  DashboardWidget,
  NavView,
  ScriptBlock,
  ScriptDocument,
  ScriptMetadata,
  ScriptTemplate,
  Space,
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
  extractInfoTable,
  normalizeTemplateKeyword,
} from './utils/metrics';

export function App() {
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState<WorkspaceIndex | null>(null);
  const [templates, setTemplates] = useState<ScriptTemplate[]>([]);
  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(null);
  const [activeScript, setActiveScript] = useState<ScriptDocument | null>(null);
  const [writerMode, setWriterMode] = useState<WriterMode>('off');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [archivePendingScript, setArchivePendingScript] = useState<ScriptMetadata | null>(null);
  const [folderStatus, setFolderStatus] = useState<FolderConnectionStatus>(
    storageService.getStatus()
  );

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const indexRef = useRef<WorkspaceIndex | null>(null);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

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
        currentIndex.spaces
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

      // Ensure settings defaults exist
      const mergedSettings: AppSettings = {
        ...DEFAULT_SETTINGS,
        ...loadedIndex.settings,
      };
      loadedIndex = { ...loadedIndex, settings: mergedSettings };

      // Permanently purge any expired archived scripts at startup
      const cleanedIndex = await cleanupExpiredArchives(loadedIndex);
      if (cleanedIndex) {
        loadedIndex = cleanedIndex;
      }

      await restoreCustomFonts(mergedSettings.customFonts);
      applyDualFontCSS(mergedSettings.englishFont, mergedSettings.banglaFont);

      storageService.setOnBackupComplete((timestamp) => {
        setIndex((prev) =>
          prev
            ? { ...prev, settings: { ...prev.settings, lastBackupAt: timestamp } }
            : prev
        );
        setFolderStatus(storageService.getStatus());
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

  const handleCreateSpace = (name: string, icon: string, color: string) => {
    if (!index) return;
    const newSpace: Space = {
      id: createId('space'),
      name,
      icon,
      color,
      viewMode: 'gallery',
      displayMode: index.settings.defaultDisplayMode,
      sortBy: 'date-desc',
      createdAt: new Date().toISOString(),
    };
    const nextIndex: WorkspaceIndex = {
      ...index,
      spaces: [...index.spaces, newSpace],
      updatedAt: new Date().toISOString(),
    };
    persistIndex(nextIndex);
    setActiveSpaceId(newSpace.id);
    setActiveView('space');
  };

  const handleUpdateSpace = (updatedSpace: Space) => {
    if (!index) return;
    const nextIndex: WorkspaceIndex = {
      ...index,
      spaces: index.spaces.map((sp) => (sp.id === updatedSpace.id ? updatedSpace : sp)),
      updatedAt: new Date().toISOString(),
    };
    persistIndex(nextIndex);
  };

  const handleOpenScript = async (scriptId: string) => {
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

  const handleCreateScript = async (targetSpaceId?: string, dateOverride?: string) => {
    if (!index) return;
    const spaceId = targetSpaceId || activeSpaceId || index.spaces[0]?.id;
    if (!spaceId) return;

    const now = new Date().toISOString();
    const initialBlocks: ScriptBlock[] = [
      { id: createId('blk'), type: 'paragraph', content: '' },
    ];
    const metrics = computeScriptMetrics(initialBlocks);
    const newDoc: ScriptDocument = {
      metadata: {
        id: createId('scr'),
        spaceId,
        title: '',
        date: dateOverride || now.slice(0, 10),
        infoTable: createDefaultInfoTable({
          genre: '',
          year: String(new Date().getFullYear()),
          status: 'Idea',
          uploaded: false,
          platforms: [],
        }),
        firstInlineImageId: undefined,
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
    setActiveScript(newDoc);
    setSaveStatus('saved');
    setActiveSpaceId(spaceId);
    setActiveView('editor');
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

  const handleEditorChange = (updatedDoc: ScriptDocument) => {
    const normalizedBlocks = ensureTrailingParagraph(updatedDoc.blocks);
    const docToSave: ScriptDocument =
      normalizedBlocks === updatedDoc.blocks
        ? updatedDoc
        : { ...updatedDoc, blocks: normalizedBlocks };

    setActiveScript(docToSave);
    setSaveStatus('saving');
    if (!index) return;

    const nextIndex: WorkspaceIndex = {
      ...index,
      scripts: index.scripts.map((s) =>
        s.id === docToSave.metadata.id ? docToSave.metadata : s
      ),
      updatedAt: new Date().toISOString(),
    };
    setIndex(nextIndex);

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      const spaceMode =
        nextIndex.spaces.find((sp) => sp.id === docToSave.metadata.spaceId)?.displayMode ||
        nextIndex.settings.defaultDisplayMode;
      const docxBlob = await generateDocxBlob(
        docToSave,
        index.settings.englishFont,
        spaceMode
      );
      await storageService.saveIndex(nextIndex, nextIndex.settings.backupDebounceMs);
      await storageService.saveScript(
        docToSave,
        docxBlob,
        nextIndex.settings.backupDebounceMs
      );
      setSaveStatus('saved');
    }, 450);
  };

  const handleSaveTemplate = (
    name: string,
    keyword: string,
    blocks: ScriptBlock[],
    paragraphFontSize: BodyFontSizePreset = 'default'
  ) => {
    const now = new Date().toISOString();
    const cleanKw = normalizeTemplateKeyword(keyword || name) || `tpl-${Date.now().toString().slice(-4)}`;
    const existing = templates.find((t) => t.keyword === cleanKw);
    const presetCfg = resolveBodyTypographyPreset(paragraphFontSize);
    const newTpl: ScriptTemplate = {
      id: existing?.id ?? createId('tpl'),
      name,
      keyword: cleanKw,
      blocks: blocks.map(({ id: _id, imageId: _img, imageCaption: _cap, ...rest }) => rest),
      paragraphFontSize: presetCfg.id,
      paragraphLineHeight: presetCfg.lineHeight,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const next = [newTpl, ...templates.filter((t) => t.keyword !== cleanKw)];
    setTemplates(next);
    void storageService.saveTemplates(next, index?.settings.backupDebounceMs);
  };

  const handleDeleteTemplate = (templateId: string) => {
    const next = templates.filter((t) => t.id !== templateId);
    setTemplates(next);
    void storageService.saveTemplates(next, index?.settings.backupDebounceMs);
  };

  const handleUpdateSettings = (nextSettings: AppSettings) => {
    if (!index) return;
    const prevDays = clampRetentionDays(index.settings.defaultArchiveRetentionDays ?? 30);
    const nextDays = clampRetentionDays(nextSettings.defaultArchiveRetentionDays ?? 30);
    const nowIso = new Date().toISOString();

    const updatedScripts =
      prevDays !== nextDays
        ? index.scripts.map((s) =>
            s.archivedAt
              ? {
                  ...s,
                  retentionDays: nextDays,
                  purgeAt: computePurgeTimestamp(s.archivedAt, nextDays),
                }
              : s
          )
        : index.scripts;

    persistIndex({
      ...index,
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

  if (loading || !index) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#FFF9F2] text-[#6E6E73] text-[15px]">
        Loading Scripty workspace...
      </div>
    );
  }

  const activeSpace =
    index.spaces.find((sp) => sp.id === activeSpaceId) || index.spaces[0] || null;

  const activeWriterMode: WriterMode =
    activeView === 'editor' && activeScript ? writerMode : 'off';
  const isNightWriterShell = activeWriterMode === 'night';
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
          setWriterMode('off');
          setActiveView('dashboard');
        }}
        onSelectSpace={(spaceId) => {
          setWriterMode('off');
          setActiveSpaceId(spaceId);
          setActiveView('space');
        }}
        onCreateSpace={handleCreateSpace}
        onSelectArchive={() => {
          setWriterMode('off');
          setActiveView('archive');
        }}
        onSelectSettings={() => {
          setWriterMode('off');
          setActiveView('settings');
        }}
      />

      <main className="flex-1 h-full overflow-hidden">
        {activeView === 'dashboard' && (
          <DashboardView
            scripts={activeScripts}
            spaces={index.spaces}
            widgets={index.settings.dashboardWidgets}
            onUpdateWidgets={handleUpdateWidgets}
            onOpenScript={handleOpenScript}
            onNewScript={() => void handleCreateScript()}
          />
        )}

        {activeView === 'space' && activeSpace && (
          <SpaceView
            space={activeSpace}
            scripts={activeScripts.filter((s) => s.spaceId === activeSpace.id)}
            onUpdateSpace={handleUpdateSpace}
            onOpenScript={handleOpenScript}
            onCreateScript={(spId, dateOverride) => void handleCreateScript(spId, dateOverride)}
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

        {activeView === 'editor' && activeScript && (
          <ScriptEditor
            document={activeScript}
            templates={templates}
            defaultDisplayMode={activeSpace?.displayMode || index.settings.defaultDisplayMode}
            banglaFont={index.settings.banglaFont}
            englishFont={index.settings.englishFont}
            writingEffectsEnabled={index.settings.writingEffectsEnabled}
            inspectorPinned={Boolean(index.settings.inspectorPinned)}
            writerMode={activeWriterMode}
            writerModePrefs={defaultWriterPrefs}
            saveStatus={saveStatus}
            onToggleWritingEffects={() =>
              handleUpdateSettings({
                ...index.settings,
                writingEffectsEnabled: !index.settings.writingEffectsEnabled,
              })
            }
            onToggleInspectorPin={() =>
              handleUpdateSettings({
                ...index.settings,
                inspectorPinned: !index.settings.inspectorPinned,
              })
            }
            onChangeWriterMode={setWriterMode}
            onUpdateWriterModePrefs={(nextPrefs) =>
              handleUpdateSettings({
                ...index.settings,
                writerModePrefs: nextPrefs,
              })
            }
            onChange={handleEditorChange}
            onBack={() => {
              setWriterMode('off');
              setActiveView('space');
            }}
            onSaveTemplate={handleSaveTemplate}
            onDeleteTemplate={handleDeleteTemplate}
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
                handleUpdateSettings({ ...index.settings, backupFolderName: name });
                setFolderStatus(storageService.getStatus());
              }
            }}
            onRunBackupNow={async () => {
              await storageService.runBackupNow();
              setFolderStatus(storageService.getStatus());
            }}
          />
        )}
      </main>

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
