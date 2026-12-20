import { useEffect, useMemo, useRef, useState } from 'react';
import { DashboardView } from './components/DashboardView';
import { ScriptEditor } from './components/ScriptEditor';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { SpaceView } from './components/SpaceView';
import {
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
  DashboardWidget,
  NavView,
  ScriptBlock,
  ScriptDocument,
  ScriptTemplate,
  Space,
  WorkspaceIndex,
} from './types/scripty';
import {
  computeScriptMetrics,
  createId,
  normalizeTemplateKeyword,
} from './utils/metrics';

export function App() {
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState<WorkspaceIndex | null>(null);
  const [templates, setTemplates] = useState<ScriptTemplate[]>([]);
  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(null);
  const [activeScript, setActiveScript] = useState<ScriptDocument | null>(null);
  const [folderStatus, setFolderStatus] = useState<FolderConnectionStatus>(
    storageService.getStatus()
  );

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
  }, []);

  useEffect(() => {
    if (index?.settings) {
      applyDualFontCSS(index.settings.englishFont, index.settings.banglaFont);
    }
  }, [index?.settings.englishFont, index?.settings.banglaFont]);

  const persistIndex = (nextIndex: WorkspaceIndex) => {
    setIndex(nextIndex);
    void storageService.saveIndex(nextIndex, nextIndex.settings.backupDebounceMs);
  };

  const scriptCountsBySpace = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!index) return counts;
    for (const s of index.scripts) {
      counts[s.spaceId] = (counts[s.spaceId] || 0) + 1;
    }
    return counts;
  }, [index]);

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
      setActiveScript(doc);
      setActiveSpaceId(doc.metadata.spaceId);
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
        infoTable: undefined,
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
    setActiveSpaceId(spaceId);
    setActiveView('editor');
  };

  const handleDeleteScript = async (scriptId: string) => {
    if (!index) return;
    const nextIndex: WorkspaceIndex = {
      ...index,
      scripts: index.scripts.filter((s) => s.id !== scriptId),
      updatedAt: new Date().toISOString(),
    };
    persistIndex(nextIndex);
    await storageService.deleteScript(scriptId);
  };

  const handleEditorChange = (updatedDoc: ScriptDocument) => {
    setActiveScript(updatedDoc);
    if (!index) return;

    const nextIndex: WorkspaceIndex = {
      ...index,
      scripts: index.scripts.map((s) =>
        s.id === updatedDoc.metadata.id ? updatedDoc.metadata : s
      ),
      updatedAt: new Date().toISOString(),
    };
    setIndex(nextIndex);

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      const spaceMode =
        nextIndex.spaces.find((sp) => sp.id === updatedDoc.metadata.spaceId)?.displayMode ||
        nextIndex.settings.defaultDisplayMode;
      const docxBlob = await generateDocxBlob(
        updatedDoc,
        index.settings.englishFont,
        spaceMode
      );
      await storageService.saveIndex(nextIndex, nextIndex.settings.backupDebounceMs);
      await storageService.saveScript(
        updatedDoc,
        docxBlob,
        nextIndex.settings.backupDebounceMs
      );
    }, 450);
  };

  const handleSaveTemplate = (name: string, keyword: string, blocks: ScriptBlock[]) => {
    const now = new Date().toISOString();
    const cleanKw = normalizeTemplateKeyword(keyword || name) || `tpl-${Date.now().toString().slice(-4)}`;
    const newTpl: ScriptTemplate = {
      id: createId('tpl'),
      name,
      keyword: cleanKw,
      blocks: blocks.map(({ id: _id, imageId: _img, imageCaption: _cap, ...rest }) => rest),
      createdAt: now,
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
    persistIndex({
      ...index,
      settings: nextSettings,
      updatedAt: new Date().toISOString(),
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
      <div className="h-screen w-screen flex items-center justify-center bg-[#F5F5F7] text-[#6E6E73] text-[15px]">
        Loading Scripty workspace...
      </div>
    );
  }

  const activeSpace =
    index.spaces.find((sp) => sp.id === activeSpaceId) || index.spaces[0] || null;

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-[#F5F5F7] text-[#1D1D1F] scripty-font">
      <Sidebar
        activeView={activeView}
        activeSpaceId={activeSpaceId}
        spaces={index.spaces}
        scriptCounts={scriptCountsBySpace}
        mainFolderName={folderStatus.mainFolderName || index.settings.mainFolderName}
        backupFolderName={folderStatus.backupFolderName || index.settings.backupFolderName}
        onSelectDashboard={() => setActiveView('dashboard')}
        onSelectSpace={(spaceId) => {
          setActiveSpaceId(spaceId);
          setActiveView('space');
        }}
        onCreateSpace={handleCreateSpace}
        onSelectSettings={() => setActiveView('settings')}
      />

      <main className="flex-1 h-full overflow-hidden">
        {activeView === 'dashboard' && (
          <DashboardView
            scripts={index.scripts}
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
            scripts={index.scripts.filter((s) => s.spaceId === activeSpace.id)}
            onUpdateSpace={handleUpdateSpace}
            onOpenScript={handleOpenScript}
            onCreateScript={(spId, dateOverride) => void handleCreateScript(spId, dateOverride)}
            onDeleteScript={(id) => void handleDeleteScript(id)}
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
            onToggleWritingEffects={() =>
              handleUpdateSettings({
                ...index.settings,
                writingEffectsEnabled: !index.settings.writingEffectsEnabled,
              })
            }
            onChange={handleEditorChange}
            onBack={() => setActiveView('space')}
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
    </div>
  );
}

export default App;
