import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, History, Loader2, ShieldCheck, X } from 'lucide-react';
import { ArchiveConfirmModal } from './components/ArchiveConfirmModal';
import { ArchiveView } from './components/ArchiveView';
import { DashboardView } from './components/DashboardView';
import { ScriptEditor } from './components/ScriptEditor';
import { SettingsView, type SettingsBackupNotice } from './components/SettingsView';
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
import {
  applyDualFontCSS,
  getSystemFontFamilies,
  restoreCustomFonts,
} from './services/fonts/fontLoader';
import { type AppThemeMode } from './types/scripty';
import { importDocxFileToScript } from './services/import/docxImport';
import type { FolderConnectionStatus } from './services/storage/StorageAdapter';
import { storageService } from './services/storage/StorageService';
import type {
  BackupFolderInspection,
  MainFolderInspection,
  WorkspaceSnapshotEntry,
} from './vite-env';
import type {
  AppSettings,
  BodyFontSizePreset,
  CreateSpacePayload,
  CustomFont,
  DashboardSectionId,
  DashboardWidget,
  InfoTableData,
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
  findOrphanedSpaceMediaIds,
  isScriptArchived,
  isScriptExpired,
} from './utils/archive';
import { normalizeCustomBadges } from './utils/badges';
import { resolveBodyTypographyPreset } from './utils/bodyTypography';
import {
  collectScriptMediaRefs,
  computeScriptMetrics,
  createId,
  ensureTrailingParagraph,
  extractFirstInlineImageId,
  extractInfoTable,
  normalizeTemplateKeyword,
  normalizeTimingPacingPrefs,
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
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );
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
  const [corruptRecovery, setCorruptRecovery] = useState<{
    scriptId: string;
    title: string;
    status: 'corrupt' | 'missing';
    error?: string;
    quarantinePath?: string | null;
    snapshots: WorkspaceSnapshotEntry[];
  } | null>(null);
  const [pendingFolderConflict, setPendingFolderConflict] = useState<MainFolderInspection | null>(
    null
  );
  const [switchingFolder, setSwitchingFolder] = useState(false);
  const [pendingBackupSwitch, setPendingBackupSwitch] = useState<BackupFolderInspection | null>(
    null
  );
  const [switchingBackupFolder, setSwitchingBackupFolder] = useState(false);
  const [backupSwitchPhase, setBackupSwitchPhase] = useState<string | null>(null);
  const [pendingFreshBackupConfirm, setPendingFreshBackupConfirm] =
    useState<BackupFolderInspection | null>(null);
  const [backupCardNotice, setBackupCardNotice] = useState<SettingsBackupNotice | null>(null);
  const [backupDisconnectPopupOpen, setBackupDisconnectPopupOpen] = useState(false);
  const [scrollToBackupNonce, setScrollToBackupNonce] = useState(0);
  const [updateAvailableInfo, setUpdateAvailableInfo] = useState<{
    available: boolean;
    version?: string;
    downloaded?: boolean;
  }>({ available: false });
  const [backupToast, setBackupToast] = useState<{
    kind: 'success' | 'error';
    title: string;
    detail?: string;
  } | null>(null);
  const [quitBackupProgress, setQuitBackupProgress] = useState<{
    phase: 'backing-up' | 'done' | 'deferred';
    reason?: string;
    lastBackupAt?: string;
  } | null>(null);

  const saveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveMaxWaitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const indexPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const indexFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backupToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hydratingRef = useRef<{ scriptId: string; cancelled: boolean; promise: Promise<void> } | null>(
    null
  );
  const pendingDocRef = useRef<ScriptDocument | null>(null);
  const pendingIndexRef = useRef<WorkspaceIndex | null>(null);
  const saveInFlightRef = useRef<Promise<void> | null>(null);
  const saveEpochRef = useRef(0);
  const indexRef = useRef<WorkspaceIndex | null>(null);
  const templatesRef = useRef<ScriptTemplate[]>([]);
  const startupUpdateRanRef = useRef(false);
  const notifiedUpdateKeyRef = useRef<string | null>(null);
  const sessionDisconnectPromptShownRef = useRef(false);

  const showBackupToast = useCallback(
    (kind: 'success' | 'error', title: string, detail?: string) => {
      if (backupToastTimerRef.current) {
        clearTimeout(backupToastTimerRef.current);
      }
      setBackupToast({ kind, title, detail });
      backupToastTimerRef.current = setTimeout(() => {
        backupToastTimerRef.current = null;
        setBackupToast(null);
      }, 4000);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (backupToastTimerRef.current) {
        clearTimeout(backupToastTimerRef.current);
      }
    };
  }, []);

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
      const legacyRemainingDocs = (
        await Promise.all(
          remainingScripts
            .filter((s) => !Array.isArray(s.mediaRefs))
            .map((s) => storageService.loadScript(s.id))
        )
      ).filter((d): d is ScriptDocument => d !== null);
      const orphanedMediaIds = findOrphanedMediaIdsForPurgedScripts(
        purgedDocs,
        remainingScripts,
        currentIndex.spaces,
        templatesRef.current,
        legacyRemainingDocs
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
      const initialFolderStatus = storageService.getStatus();

      if (initialFolderStatus.mainFolderUnavailable) {
        storageService.setOnRecoveryNotice((message) => setRecoveryNotice(message));
        if (mounted) {
          setFolderStatus(initialFolderStatus);
          setLoading(false);
        }
        return;
      }

      // Seed fresh workspace only when genuinely absent (never overwrite corrupt/downgrade-locked workspaces)
      if (!loadedIndex && !initialFolderStatus.downgradeLock) {
        loadedIndex = createSeedIndex();
        await storageService.saveIndex(loadedIndex);
        for (const seedDoc of SEED_SCRIPTS) {
          await storageService.saveScript(seedDoc);
        }
        loadedTemplates = SEED_TEMPLATES;
        await storageService.saveTemplates(loadedTemplates);
      } else if (loadedIndex && (loadedIndex.version ?? 1) < 2) {
        loadedIndex = { ...loadedIndex, version: 2 };
      }

      if (!loadedIndex) {
        loadedIndex = createSeedIndex();
      }

      if (!loadedTemplates) {
        loadedTemplates = SEED_TEMPLATES;
        if (!initialFolderStatus.downgradeLock) {
          await storageService.saveTemplates(loadedTemplates);
        }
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
        customBadges: normalizeCustomBadges(loadedIndex.settings?.customBadges),
        timingPacing: normalizeTimingPacingPrefs(loadedIndex.settings?.timingPacing),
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
        setBackupCardNotice(null);
      });

      storageService.setOnBackupError((errorCode, errorMessage, nextStatus) => {
        setFolderStatus(nextStatus);
        if (errorCode && errorMessage && errorCode !== 'DISCONNECTED') {
          setBackupCardNotice({ type: 'error', message: errorMessage });
        }
      });

      storageService.setOnRecoveryNotice((message) => {
        setRecoveryNotice(message);
      });

      const finalStatus = storageService.getStatus();
      if (mounted) {
        setIndex(loadedIndex);
        setTemplates(loadedTemplates);
        setActiveSpaceId(loadedIndex.spaces[0]?.id ?? null);
        setFolderStatus(finalStatus);
        setLoading(false);
      }

      if (
        mounted &&
        finalStatus.backupFolderConnected &&
        finalStatus.backupState?.needsCatchUp &&
        !finalStatus.pendingMassDelete &&
        !finalStatus.pendingMissingManifest &&
        !finalStatus.downgradeLock
      ) {
        setTimeout(() => {
          if (!mounted) return;
          void storageService.runBackupNow().then(() => {
            if (mounted) setFolderStatus(storageService.getStatus());
          });
        }, 1500);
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
    const handleFocusReconnectProbe = () => {
      runCleanup();
      if (!storageService.isDesktopStorage) return;
      void storageService.refreshDesktopStatus(true).then((nextStatus) => {
        setFolderStatus(nextStatus);
        if (
          nextStatus.backupFolderConnected &&
          nextStatus.backupState?.needsCatchUp &&
          !nextStatus.pendingMassDelete &&
          !nextStatus.pendingMissingManifest &&
          !nextStatus.downgradeLock
        ) {
          void storageService.runBackupNow().then(() => {
            setFolderStatus(storageService.getStatus());
          });
        }
      });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleFocusReconnectProbe();
      }
    };
    window.addEventListener('focus', handleFocusReconnectProbe);
    document.addEventListener('visibilitychange', handleVisibility);
    const interval = setInterval(runCleanup, 60_000);
    return () => {
      window.removeEventListener('focus', handleFocusReconnectProbe);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(interval);
    };
  }, [cleanupExpiredArchives]);

  useEffect(() => {
    if (index?.settings) {
      applyDualFontCSS(index.settings.englishFont, index.settings.banglaFont);
    }
  }, [index?.settings.englishFont, index?.settings.banglaFont]);

  useEffect(() => {
    if (!index || startupUpdateRanRef.current) return;
    const desktop = window.scriptyDesktop;
    if (!desktop?.isDesktop) return;
    startupUpdateRanRef.current = true;

    const autoEnabled = Boolean(index.settings.autoUpdate);
    void desktop.setAutoUpdateEnabled?.(autoEnabled);

    const syncUpdateIndicator = (status?: { state?: string; latestVersion?: string }) => {
      if (!status) return;
      if (status.state === 'available' || status.state === 'downloaded') {
        setUpdateAvailableInfo({
          available: true,
          version: status.latestVersion || undefined,
          downloaded: status.state === 'downloaded',
        });
      } else if (status.state === 'up-to-date') {
        setUpdateAvailableInfo({ available: false });
      }
    };

    void desktop.getUpdateStatus?.().then((status) => {
      syncUpdateIndicator(status);
    });

    const unsubscribe = desktop.onUpdateStatus?.((status) => {
      syncUpdateIndicator(status);
      const ver = status.latestVersion || '';
      if (!ver) return;
      if (status.state === 'downloaded') {
        const key = `downloaded:${ver}`;
        if (notifiedUpdateKeyRef.current !== key) {
          notifiedUpdateKeyRef.current = key;
          setRecoveryNotice(
            indexRef.current?.settings.autoUpdate
              ? `Scripty v${ver} downloaded — will apply automatically when you close Scripty.`
              : `Scripty v${ver} is downloaded and ready in Settings → Updates.`
          );
        }
      } else if (status.state === 'available' && !indexRef.current?.settings.autoUpdate) {
        const key = `available:${ver}`;
        if (notifiedUpdateKeyRef.current !== key) {
          notifiedUpdateKeyRef.current = key;
          setRecoveryNotice(
            `Scripty v${ver} is available. Open Settings → Updates to download.`
          );
        }
      }
    });

    const timer = setTimeout(() => {
      void desktop.checkForUpdates?.({ autoUpdate: autoEnabled, silent: true });
    }, 2500);

    return () => {
      clearTimeout(timer);
      unsubscribe?.();
    };
  }, [index]);

  useEffect(() => {
    if (loading || !index) return;
    if (sessionDisconnectPromptShownRef.current) return;
    if (
      folderStatus.mode === 'electron-fs' &&
      Boolean(folderStatus.backupFolderPath) &&
      folderStatus.backupFolderConnected === false &&
      !folderStatus.mainFolderUnavailable
    ) {
      sessionDisconnectPromptShownRef.current = true;
      const t = setTimeout(() => {
        setBackupDisconnectPopupOpen(true);
      }, 0);
      return () => clearTimeout(t);
    }
  }, [
    loading,
    index,
    folderStatus.mode,
    folderStatus.backupFolderPath,
    folderStatus.backupFolderConnected,
    folderStatus.mainFolderUnavailable,
  ]);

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

  const rawCustomBadges = index?.settings?.customBadges;
  const normalizedCustomBadges = useMemo(
    () => normalizeCustomBadges(rawCustomBadges),
    [rawCustomBadges]
  );

  const tpEnabled = index?.settings?.timingPacing?.enabled;
  const tpWpm = index?.settings?.timingPacing?.wpm;
  const normalizedTimingPacing = useMemo(
    () => normalizeTimingPacingPrefs({ enabled: tpEnabled, wpm: tpWpm }),
    [tpEnabled, tpWpm]
  );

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
    const initialIndex = indexRef.current;
    if (!initialIndex) return;
    const existing = initialIndex.spaces.find((sp) => sp.id === spaceId);
    if (!existing) return;

    let nextDpMediaId = existing.dpMediaId;
    let nextImageDataUrl = existing.imageDataUrl;
    let retiredDpMediaId: string | undefined;

    if (payload.iconType === 'image') {
      if (payload.imageBlob) {
        const newMediaId = createId('spc');
        const ext = payload.imageBlob.type.includes('png') ? 'png' : 'jpg';
        await storageService.saveMedia(
          newMediaId,
          payload.imageBlob,
          `media/${newMediaId}.${ext}`
        );
        retiredDpMediaId = existing.dpMediaId;
        nextDpMediaId = newMediaId;
        nextImageDataUrl = payload.imageDataUrl;
      } else {
        nextImageDataUrl = payload.imageDataUrl ?? existing.imageDataUrl;
      }
    } else {
      retiredDpMediaId = existing.dpMediaId;
      nextDpMediaId = undefined;
      nextImageDataUrl = undefined;
    }

    const latestIndex = indexRef.current ?? initialIndex;
    const latestExisting = latestIndex.spaces.find((sp) => sp.id === spaceId) || existing;
    const updatedSpace: Space = {
      ...latestExisting,
      name: payload.name,
      icon: payload.iconName,
      iconType: payload.iconType,
      iconName: payload.iconName,
      color: payload.color,
      dpMediaId: nextDpMediaId,
      imageDataUrl: nextImageDataUrl,
    };

    handleUpdateSpace(updatedSpace);

    if (retiredDpMediaId && retiredDpMediaId !== nextDpMediaId) {
      const remainingSpaces = latestIndex.spaces.filter((sp) => sp.id !== spaceId);
      const retiredDummySpace: Space = { ...latestExisting, coverMediaId: undefined, dpMediaId: retiredDpMediaId };
      const orphaned = findOrphanedSpaceMediaIds(
        retiredDummySpace,
        [...remainingSpaces, updatedSpace],
        latestIndex.scripts,
        templatesRef.current
      );
      for (const mediaId of orphaned) {
        void storageService.deleteMedia(mediaId);
      }
    }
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

    // Clean up deleted space branding assets only if not referenced elsewhere
    const orphanedSpaceMedia = findOrphanedSpaceMediaIds(
      targetSpace,
      remainingSpaces,
      nextScripts,
      templatesRef.current
    );
    for (const mediaId of orphanedSpaceMedia) {
      void storageService.deleteMedia(mediaId);
    }

    const latestAfterSaves = indexRef.current ?? currentIndex;
    const nextMedia = { ...latestAfterSaves.media };
    for (const mediaId of orphanedSpaceMedia) {
      delete nextMedia[mediaId];
    }

    const nextIndex: WorkspaceIndex = {
      ...latestAfterSaves,
      spaces: remainingSpaces,
      scripts: nextScripts,
      media: nextMedia,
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

  const reloadWorkspaceFromStorage = useCallback(async () => {
    const nextStatus = await storageService.refreshDesktopStatus();
    setFolderStatus(nextStatus);
    if (nextStatus.mainFolderUnavailable) return;

    const loadedIndex = await storageService.loadIndex();
    const loadedTemplates = (await storageService.loadTemplates()) || SEED_TEMPLATES;
    if (loadedIndex) {
      const mergedSettings: AppSettings = {
        ...DEFAULT_SETTINGS,
        ...loadedIndex.settings,
        ...(nextStatus.mode === 'electron-fs'
          ? {
              mainFolderName: nextStatus.mainFolderName || loadedIndex.settings.mainFolderName,
              backupFolderName: nextStatus.backupFolderName,
            }
          : {}),
      };
      const normalized = { ...loadedIndex, settings: mergedSettings };
      indexRef.current = normalized;
      setIndex(normalized);
      templatesRef.current = loadedTemplates;
      setTemplates(loadedTemplates);
      setActiveScript(null);
      setActiveSpaceId(normalized.spaces[0]?.id ?? null);
      await restoreCustomFonts(mergedSettings.customFonts);
      applyDualFontCSS(mergedSettings.englishFont, mergedSettings.banglaFont);
    }
  }, []);

  const handleOpenScript = async (scriptId: string) => {
    await flushPendingSave();
    if (hydratingRef.current) {
      hydratingRef.current.cancelled = true;
      hydratingRef.current = null;
    }

    const res = await storageService.loadScriptHeadStatus(scriptId, 2);
    if (!res.data) {
      const meta = indexRef.current?.scripts.find((s) => s.id === scriptId);
      const snapshots = await storageService.listSnapshots();
      setCorruptRecovery({
        scriptId,
        title: meta?.title || 'Untitled Script',
        status: res.status === 'corrupt' ? 'corrupt' : 'missing',
        error: res.error,
        quarantinePath: res.quarantinePath,
        snapshots,
      });
      return;
    }

    const head = res.data;
    const rawMeta = head.metadata as ScriptMetadata;
    const headBlocks = (head.blocks || []) as ScriptBlock[];
    const hasMoreChunks =
      head.isSegmented && head.chunkIds.length > head.loadedChunkIds.length;

    const hadInlineInfo = headBlocks.some((b) => b.type === 'infotable');
    const migratedInfo = rawMeta.infoTable ?? extractInfoTable(headBlocks);
    const strippedBlocks = hadInlineInfo
      ? headBlocks.filter((b) => b.type !== 'infotable')
      : headBlocks;
    // Defer trailing empty paragraph check until all chunks finish loading for segmented scripts
    const initialBlocks = hasMoreChunks
      ? strippedBlocks
      : ensureTrailingParagraph(strippedBlocks);
    const initialDoc: ScriptDocument = {
      metadata: {
        ...rawMeta,
        infoTable: migratedInfo,
      },
      blocks: initialBlocks,
    };

    if (
      !hasMoreChunks &&
      (hadInlineInfo || initialBlocks !== headBlocks) &&
      !folderStatus.downgradeLock
    ) {
      void storageService.saveScriptDelta(
        initialDoc,
        indexRef.current?.settings.backupDebounceMs
      );
    }

    setActiveScript(initialDoc);
    setSaveStatus('saved');
    setActiveSpaceId(initialDoc.metadata.spaceId);
    setActiveView('editor');

    if (hasMoreChunks) {
      const remainingChunkIds = head.chunkIds.slice(head.loadedChunkIds.length);
      const tracker = {
        scriptId,
        cancelled: false,
        promise: Promise.resolve(),
      };
      tracker.promise = (async () => {
        const BATCH_SIZE = 4;
        for (let i = 0; i < remainingChunkIds.length; i += BATCH_SIZE) {
          if (tracker.cancelled) return;
          const batchIds = remainingChunkIds.slice(i, i + BATCH_SIZE);
          const loadedMap = await storageService.loadScriptChunks(scriptId, batchIds);
          if (tracker.cancelled) return;

          const appendedBlocks: ScriptBlock[] = [];
          for (const cid of batchIds) {
            const chunkBlocks = loadedMap[cid];
            if (Array.isArray(chunkBlocks)) {
              appendedBlocks.push(...chunkBlocks);
            }
          }
          const isFinalBatch = i + BATCH_SIZE >= remainingChunkIds.length;
          if (appendedBlocks.length > 0 || isFinalBatch) {
            setActiveScript((prev) => {
              if (!prev || prev.metadata.id !== scriptId) return prev;
              const combined = [...prev.blocks, ...appendedBlocks];
              return {
                ...prev,
                blocks: isFinalBatch ? ensureTrailingParagraph(combined) : combined,
              };
            });
            if (pendingDocRef.current?.metadata.id === scriptId) {
              const combined = [...pendingDocRef.current.blocks, ...appendedBlocks];
              pendingDocRef.current = {
                ...pendingDocRef.current,
                blocks: isFinalBatch ? ensureTrailingParagraph(combined) : combined,
              };
            }
          }
        }
      })();
      hydratingRef.current = tracker;
    }
  };

  const handleCreateScript = async (
    targetSpaceId?: string,
    dateOverride?: string,
    templateId?: string
  ) => {
    const currentIndex = indexRef.current;
    if (!currentIndex) return;
    const spaceId = targetSpaceId || activeSpaceId || currentIndex.spaces[0]?.id;
    if (!spaceId) return;

    const now = new Date().toISOString();
    const chosenTemplate = templateId
      ? templatesRef.current.find((t) => t.id === templateId)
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

    const firstInlineImageId = extractFirstInlineImageId(initialBlocks);
    const baseMeta: ScriptMetadata = {
      id: createId('scr'),
      spaceId,
      title: '',
      date: dateOverride || now.slice(0, 10),
      infoTable,
      firstInlineImageId,
      appliedTemplateId: chosenTemplate?.id,
      templateBodyFontSizePreset: presetId,
      bodyFontSizePreset: presetId,
      typography: chosenTemplate?.typography ? { ...chosenTemplate.typography } : undefined,
      ...metrics,
      createdAt: now,
      updatedAt: now,
      docxFileName: `untitled-script-${Date.now().toString().slice(-4)}.docx`,
    };
    baseMeta.mediaRefs = collectScriptMediaRefs(baseMeta, initialBlocks);

    const newDoc: ScriptDocument = {
      metadata: baseMeta,
      blocks: initialBlocks,
    };

    const latestIndex = indexRef.current ?? currentIndex;
    const nextIndex: WorkspaceIndex = {
      ...latestIndex,
      scripts: [newDoc.metadata, ...latestIndex.scripts],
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
    const initialIndex = indexRef.current;
    if (!initialIndex) return;
    const spaceId = targetSpaceId || activeSpaceId || initialIndex.spaces[0]?.id;
    if (!spaceId) return;

    await flushPendingSave();
    const createdMediaIds: string[] = [];
    try {
      const { document: importedDoc, report } = await importDocxFileToScript(file, spaceId, {
        persistMedia: async (bytes, mimeType, ext) => {
          const mediaId = createId('med');
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          const blob = new Blob([copy.buffer], { type: mimeType });
          await storageService.saveMedia(mediaId, blob, `media/${mediaId}.${ext}`);
          createdMediaIds.push(mediaId);
          return mediaId;
        },
      });

      const firstInline = extractFirstInlineImageId(importedDoc.blocks);
      importedDoc.metadata.firstInlineImageId = firstInline;
      importedDoc.metadata.mediaRefs = collectScriptMediaRefs(
        importedDoc.metadata,
        importedDoc.blocks
      );

      // Persist script before updating index so partial failure rolls back cleanly without orphan metadata
      await storageService.saveScript(importedDoc);

      const latestIndex = indexRef.current ?? initialIndex;
      const nextIndex: WorkspaceIndex = {
        ...latestIndex,
        scripts: [importedDoc.metadata, ...latestIndex.scripts],
        updatedAt: new Date().toISOString(),
      };
      persistIndex(nextIndex);

      setEditingTemplate(null);
      setEditingTemplateDraft(null);
      setTemplateEditDirty(false);
      setActiveScript(importedDoc);
      setSaveStatus('saved');
      setActiveSpaceId(spaceId);
      setActiveView('editor');

      const warnings: string[] = [];
      if (report.unsupportedImagesSkipped > 0) {
        warnings.push(
          `${report.unsupportedImagesSkipped} unsupported image${
            report.unsupportedImagesSkipped === 1 ? '' : 's'
          } (e.g., EMF/WMF/TIFF) skipped`
        );
      }
      if (report.externalImagesSkipped > 0) {
        warnings.push(
          `${report.externalImagesSkipped} external linked image${
            report.externalImagesSkipped === 1 ? '' : 's'
          } skipped`
        );
      }
      if (report.nestedTablesExtracted > 0) {
        warnings.push(
          `${report.nestedTablesExtracted} nested table${
            report.nestedTablesExtracted === 1 ? '' : 's'
          } placed below parent table`
        );
      }
      if (warnings.length > 0) {
        const prefix =
          report.imagesImported > 0 || report.tablesImported > 0
            ? `Imported ${report.imagesImported} image${
                report.imagesImported === 1 ? '' : 's'
              } & ${report.tablesImported} table${
                report.tablesImported === 1 ? '' : 's'
              } · `
            : 'Import notice: ';
        setRecoveryNotice(`${prefix}${warnings.join('; ')}.`);
      }
    } catch (err) {
      for (const mediaId of createdMediaIds) {
        try {
          await storageService.deleteMedia(mediaId);
        } catch {
          // Best-effort cleanup of partially saved import media
        }
      }
      setRecoveryNotice(
        err instanceof Error ? err.message : 'Failed to import .docx file.'
      );
    }
  };

  const handleArchiveScript = async (scriptId: string, retentionDays: number) => {
    const currentIndex = indexRef.current;
    if (!currentIndex) return;
    const nowIso = new Date().toISOString();
    const defaultGlobalDays = clampRetentionDays(
      currentIndex.settings.defaultArchiveRetentionDays ?? 30
    );
    const days = clampRetentionDays(retentionDays);
    const purgeAt = computePurgeTimestamp(nowIso, days);
    const retentionMode: 'default' | 'custom' = days === defaultGlobalDays ? 'default' : 'custom';

    const nextIndex: WorkspaceIndex = {
      ...currentIndex,
      scripts: currentIndex.scripts.map((s) =>
        s.id === scriptId
          ? { ...s, archivedAt: nowIso, purgeAt, retentionDays: days, retentionMode }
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
          retentionMode,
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
    const currentIndex = indexRef.current;
    if (!currentIndex) return;
    const nowIso = new Date().toISOString();
    const fallbackSpaceId = currentIndex.spaces[0]?.id;

    const nextIndex: WorkspaceIndex = {
      ...currentIndex,
      scripts: currentIndex.scripts.map((s) => {
        if (s.id !== scriptId) return s;
        const { archivedAt: _a, purgeAt: _p, retentionDays: _r, retentionMode: _rm, ...rest } = s;
        const hasSpace = currentIndex.spaces.some((sp) => sp.id === rest.spaceId);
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
      const {
        archivedAt: _a,
        purgeAt: _p,
        retentionDays: _r,
        retentionMode: _rm,
        ...restMeta
      } = doc.metadata;
      const latestSpaces = indexRef.current?.spaces ?? currentIndex.spaces;
      const hasSpace = latestSpaces.some((sp) => sp.id === restMeta.spaceId);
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
    const currentIndex = indexRef.current;
    if (!currentIndex) return;
    const nowIso = new Date().toISOString();
    const days = clampRetentionDays(retentionDays);
    const purgeAt = computePurgeTimestamp(nowIso, days);

    const nextIndex: WorkspaceIndex = {
      ...currentIndex,
      scripts: currentIndex.scripts.map((s) =>
        s.id === scriptId
          ? { ...s, retentionDays: days, purgeAt, retentionMode: 'custom' }
          : s
      ),
      updatedAt: nowIso,
    };
    persistIndex(nextIndex);

    const doc = await storageService.loadScript(scriptId);
    if (doc) {
      await storageService.saveScript(
        {
          ...doc,
          metadata: { ...doc.metadata, retentionDays: days, purgeAt, retentionMode: 'custom' },
        },
        undefined,
        nextIndex.settings.backupDebounceMs
      );
    }
  };

  const flushPendingSave = useCallback(async (options?: { flushIndex?: boolean }) => {
    const flushIndex = options?.flushIndex !== false;
    if (saveDebounceRef.current) {
      clearTimeout(saveDebounceRef.current);
      saveDebounceRef.current = null;
    }
    if (saveMaxWaitRef.current) {
      clearTimeout(saveMaxWaitRef.current);
      saveMaxWaitRef.current = null;
    }
    if (flushIndex && indexFlushTimerRef.current) {
      clearTimeout(indexFlushTimerRef.current);
      indexFlushTimerRef.current = null;
    }
    if (indexPushTimerRef.current) {
      clearTimeout(indexPushTimerRef.current);
      indexPushTimerRef.current = null;
      if (indexRef.current) {
        setIndex(indexRef.current);
      }
    }

    if (saveInFlightRef.current) {
      await saveInFlightRef.current;
    }

    if (!pendingDocRef.current && !(flushIndex && pendingIndexRef.current)) return;

    const drain = (async () => {
      let failed = false;
      while (pendingDocRef.current || (flushIndex && pendingIndexRef.current)) {
        const docSnapshot = pendingDocRef.current;
        const idxSnapshot = flushIndex ? pendingIndexRef.current : null;
        const batchEpoch = saveEpochRef.current;
        pendingDocRef.current = null;
        if (flushIndex) {
          pendingIndexRef.current = null;
        }

        try {
          if (docSnapshot) {
            if (hydratingRef.current?.scriptId === docSnapshot.metadata.id) {
              await hydratingRef.current.promise;
            }
            const queuedWhileHydrating = pendingDocRef.current as ScriptDocument | null;
            const latestDoc =
              queuedWhileHydrating?.metadata.id === docSnapshot.metadata.id
                ? queuedWhileHydrating
                : docSnapshot;
            if (latestDoc !== docSnapshot) {
              pendingDocRef.current = null;
            }
            await storageService.saveScriptDelta(
              latestDoc,
              (idxSnapshot ?? indexRef.current)?.settings.backupDebounceMs
            );
          }
          if (idxSnapshot) {
            await storageService.saveIndex(
              idxSnapshot,
              idxSnapshot.settings.backupDebounceMs
            );
          }
          if (
            saveEpochRef.current === batchEpoch &&
            !pendingDocRef.current &&
            (!flushIndex || !pendingIndexRef.current)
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
      if (!failed && !pendingDocRef.current) {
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
  }, []);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingSave({ flushIndex: true });
      }
    };
    const handlePageHide = () => {
      void flushPendingSave({ flushIndex: true });
    };
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pendingDocRef.current || pendingIndexRef.current || saveInFlightRef.current) {
        void flushPendingSave({ flushIndex: true });
        e.preventDefault();
        e.returnValue = '';
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);
    const unsubQuitProgress = window.scriptyDesktop?.onQuitBackupProgress?.((payload) => {
      setQuitBackupProgress(payload);
    });
    const unsubFinalFlush = window.scriptyDesktop?.onRequestFinalFlush?.(() => {
      void (async () => {
        try {
          if (pendingDocRef.current) {
            // Fast <5ms crash-safe oplog safety net before compacting chunks on quit
            await storageService.appendOpLog(pendingDocRef.current).catch(() => {});
          }
          await flushPendingSave({ flushIndex: true });
          await storageService.drainPendingWrites();
        } finally {
          window.scriptyDesktop?.notifyFinalFlushDone?.();
        }
      })();
    });
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      unsubQuitProgress?.();
      unsubFinalFlush?.();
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

    const mediaRefs = collectScriptMediaRefs(docToSave.metadata, docToSave.blocks);
    const clonedMetadata: ScriptMetadata = {
      ...docToSave.metadata,
      mediaRefs,
      infoTable: docToSave.metadata.infoTable,
    };

    const nextIndex: WorkspaceIndex = {
      ...currentIndex,
      scripts: currentIndex.scripts.map((s) =>
        s.id === clonedMetadata.id ? clonedMetadata : s
      ),
      updatedAt: new Date().toISOString(),
    };
    indexRef.current = nextIndex;

    // Push index updates to root React state only after brief idle (450ms) so character typing doesn't re-render App/Sidebar
    if (indexPushTimerRef.current) clearTimeout(indexPushTimerRef.current);
    indexPushTimerRef.current = setTimeout(() => {
      indexPushTimerRef.current = null;
      if (indexRef.current) {
        setIndex(indexRef.current);
      }
    }, 450);

    saveEpochRef.current += 1;
    pendingDocRef.current = { ...docToSave, metadata: clonedMetadata };
    pendingIndexRef.current = nextIndex;

    if (saveDebounceRef.current) clearTimeout(saveDebounceRef.current);
    saveDebounceRef.current = setTimeout(() => {
      saveDebounceRef.current = null;
      void flushPendingSave({ flushIndex: false });
    }, 250);

    if (!saveMaxWaitRef.current) {
      saveMaxWaitRef.current = setTimeout(() => {
        saveMaxWaitRef.current = null;
        void flushPendingSave({ flushIndex: false });
      }, 1500);
    }

    // Throttle full scripty-index.json disk writes to 4000ms idle (flushed immediately on quit/blur/nav)
    if (indexFlushTimerRef.current) clearTimeout(indexFlushTimerRef.current);
    indexFlushTimerRef.current = setTimeout(() => {
      indexFlushTimerRef.current = null;
      if (pendingIndexRef.current) {
        void flushPendingSave({ flushIndex: true });
      }
    }, 4000);
  };

  const patchScriptById = useCallback(
    (scriptId: string, updater: (latestDoc: ScriptDocument) => ScriptDocument) => {
      void (async () => {
        const pending = pendingDocRef.current;
        if (pending && pending.metadata.id === scriptId) {
          const updated = updater(pending);
          handleEditorChange(updated);
          return;
        }
        const loaded = await storageService.loadScript(scriptId);
        if (!loaded) return;
        const updated = updater(loaded);
        const currentIndex = indexRef.current;
        if (currentIndex) {
          const nextMeta: ScriptMetadata = {
            ...updated.metadata,
            mediaRefs: collectScriptMediaRefs(updated.metadata, updated.blocks),
          };
          const nextIndex: WorkspaceIndex = {
            ...currentIndex,
            scripts: currentIndex.scripts.map((s) => (s.id === scriptId ? nextMeta : s)),
            updatedAt: new Date().toISOString(),
          };
          persistIndex(nextIndex);
          await storageService.saveScript(
            { ...updated, metadata: nextMeta },
            undefined,
            nextIndex.settings.backupDebounceMs
          );
        }
      })();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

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
    typography?: ScriptTypography,
    infoTable?: InfoTableData
  ) => {
    const currentTemplates = templatesRef.current;
    const now = new Date().toISOString();
    const cleanKw =
      normalizeTemplateKeyword(keyword || name) || `tpl-${Date.now().toString().slice(-4)}`;
    const existing = overwriteTemplateId
      ? currentTemplates.find((t) => t.id === overwriteTemplateId)
      : currentTemplates.find((t) => t.keyword === cleanKw);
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
      blocks: cloneBlockDraftsFromDoc(blocks, infoTable),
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
      ? currentTemplates.map((t) => (t.id === overwriteTemplateId ? newTpl : t))
      : [newTpl, ...currentTemplates.filter((t) => t.keyword !== cleanKw)];
    templatesRef.current = next;
    setTemplates(next);
    void storageService.saveTemplates(next, indexRef.current?.settings.backupDebounceMs);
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
    const currentTemplates = templatesRef.current;
    const next = currentTemplates.map((t) => (t.id === updatedTpl.id ? updatedTpl : t));
    templatesRef.current = next;
    setTemplates(next);
    setEditingTemplate(updatedTpl);
    setTemplateEditDirty(false);
    void storageService.saveTemplates(next, indexRef.current?.settings.backupDebounceMs);
  };

  const handleSaveTemplateAsCopy = (
    name: string,
    keyword: string,
    draftDoc: ScriptDocument
  ) => {
    const currentTemplates = templatesRef.current;
    const baseKw =
      normalizeTemplateKeyword(keyword || name) || `tpl-${Date.now().toString().slice(-4)}`;
    let uniqueKw = baseKw;
    let suffix = 2;
    while (currentTemplates.some((t) => t.keyword === uniqueKw)) {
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
    const next = [copyTpl, ...currentTemplates];
    templatesRef.current = next;
    setTemplates(next);
    setEditingTemplate(copyTpl);
    setEditingTemplateDraft(
      templateToEditableDocument(copyTpl, draftDoc.metadata.spaceId)
    );
    setTemplateEditDirty(false);
    void storageService.saveTemplates(next, indexRef.current?.settings.backupDebounceMs);
  };

  const handleRenameTemplate = (templateId: string, name: string, keyword: string) => {
    const currentTemplates = templatesRef.current;
    const now = new Date().toISOString();
    const cleanName = name.trim();
    if (!cleanName) return;
    const cleanKw =
      normalizeTemplateKeyword(keyword || cleanName) || `tpl-${Date.now().toString().slice(-4)}`;
    const next = currentTemplates.map((t) =>
      t.id === templateId ? { ...t, name: cleanName, keyword: cleanKw, updatedAt: now } : t
    );
    templatesRef.current = next;
    setTemplates(next);
    if (editingTemplate?.id === templateId) {
      setEditingTemplate((prev) =>
        prev ? { ...prev, name: cleanName, keyword: cleanKw, updatedAt: now } : prev
      );
      setEditingTemplateDraft((prev) =>
        prev ? { ...prev, metadata: { ...prev.metadata, title: cleanName } } : prev
      );
    }
    void storageService.saveTemplates(next, indexRef.current?.settings.backupDebounceMs);
  };

  const handleDeleteTemplate = (templateId: string) => {
    const currentTemplates = templatesRef.current;
    const next = currentTemplates.filter((t) => t.id !== templateId);
    templatesRef.current = next;
    setTemplates(next);
    if (editingTemplate?.id === templateId) {
      setEditingTemplate(null);
      setEditingTemplateDraft(null);
      setTemplateEditDirty(false);
      setWriterMode('off');
      setActiveView('dashboard');
    }
    void storageService.saveTemplates(next, indexRef.current?.settings.backupDebounceMs);
  };

  const handleUpdateSettings = (nextSettings: AppSettings) => {
    const currentIndex = indexRef.current;
    if (!currentIndex) return;
    persistIndex({
      ...currentIndex,
      settings: nextSettings,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleApplyRetentionToExisting = async (
    retentionDays: number,
    basis: 'from-today' | 'from-archived'
  ) => {
    const currentIndex = indexRef.current;
    if (!currentIndex) return;
    const days = clampRetentionDays(retentionDays);
    const nowIso = new Date().toISOString();
    const affectedIds: string[] = [];

    const updatedScripts = currentIndex.scripts.map((s) => {
      if (!s.archivedAt || s.retentionMode === 'custom') return s;
      affectedIds.push(s.id);
      const baseIso = basis === 'from-today' ? nowIso : s.archivedAt;
      return {
        ...s,
        retentionDays: days,
        purgeAt: computePurgeTimestamp(baseIso, days),
      };
    });

    const nextIndex: WorkspaceIndex = {
      ...currentIndex,
      scripts: updatedScripts,
      updatedAt: nowIso,
    };
    persistIndex(nextIndex);

    for (const sid of affectedIds) {
      const meta = updatedScripts.find((s) => s.id === sid);
      const doc = await storageService.loadScript(sid);
      if (doc && meta) {
        await storageService.saveScript(
          {
            ...doc,
            metadata: {
              ...doc.metadata,
              retentionDays: meta.retentionDays,
              purgeAt: meta.purgeAt,
            },
          },
          undefined,
          nextIndex.settings.backupDebounceMs
        );
      }
    }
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

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const themePreference: AppThemeMode = index?.settings?.theme ?? 'light';
  const isAppDark =
    themePreference === 'dark' || (themePreference === 'system' && systemPrefersDark);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = isAppDark ? 'dark' : 'light';
    }
  }, [isAppDark]);

  const editorDocForTheme = editingTemplate ? editingTemplateDraft : activeScript;
  const isNightWriterShell =
    !loading &&
    Boolean(index) &&
    activeView === 'editor' &&
    Boolean(editorDocForTheme) &&
    writerMode === 'night';

  useEffect(() => {
    const titleBarMode = isNightWriterShell
      ? 'dark-night'
      : isAppDark
        ? 'dark-app'
        : 'light';
    void window.scriptyDesktop?.setTitleBarTheme?.(titleBarMode, isAppDark);
  }, [isNightWriterShell, isAppDark]);

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--sc-bg)] text-[var(--sc-muted)] text-[15px]">
        Loading Scripty workspace...
      </div>
    );
  }

  if (folderStatus.mainFolderUnavailable) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--sc-bg)] text-[var(--sc-text)] p-6">
        <div className="w-full max-w-lg bg-[var(--sc-card)] border border-[var(--sc-border-strong)] sq-lg p-7 space-y-4 shadow-lg">
          <h1 className="text-[24px] font-bold text-[var(--sc-text)]">Main Folder Unavailable</h1>
          <p className="text-[14.5px] text-[var(--sc-text-secondary)] leading-relaxed">
            Scripty could not find your configured workspace folder:
          </p>
          <div className="px-3.5 py-2.5 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] text-[14px] font-medium text-[var(--sc-accent)] break-all">
            {folderStatus.missingMainFolderPath}
          </div>
          <p className="text-[14px] text-[var(--sc-muted)]">
            Reconnect the drive or choose another folder. Scripty will not overwrite anything
            until you decide.
          </p>
          <div className="flex flex-wrap justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  await storageService.useDefaultMainFolderFallback();
                  await reloadWorkspaceFromStorage();
                })();
              }}
              className="px-4 py-2 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-surface-hover)] text-[14px] font-medium text-[var(--sc-text)]"
            >
              Use Default App Storage
            </button>
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  const inspection = await storageService.inspectMainFolderPick();
                  if (!inspection || !inspection.targetPath) return;
                  await storageService.switchMainFolder(inspection.targetPath, 'use-target');
                  await reloadWorkspaceFromStorage();
                })();
              }}
              className="px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold"
            >
              Locate / Choose Folder
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!index) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--sc-bg)] text-[var(--sc-muted)] text-[15px]">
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

  const formatByteSize = (bytes: number): string => {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
    return `${(kb / 1024).toFixed(1)} MB`;
  };

  const applyBackupSwitch = async (
    inspection: BackupFolderInspection,
    copyHistory: boolean,
    options: { resetBackupId?: boolean } = {}
  ) => {
    if (!inspection.targetPath || !indexRef.current) return;
    setSwitchingBackupFolder(true);
    setBackupSwitchPhase(
      copyHistory
        ? 'Copying history archives and running initial backup…'
        : 'Switching Backup Folder and running initial backup…'
    );
    try {
      const res = await storageService.switchBackupFolder(inspection.targetPath, {
        copyHistory,
        resetBackupId: options.resetBackupId,
      });
      if (!res.ok) {
        setPendingBackupSwitch(null);
        setBackupCardNotice({
          type: 'error',
          message:
            res.error ||
            'Could not switch the Backup Folder. Your previous Backup Folder remains active.',
        });
        setFolderStatus(res.status);
        return;
      }

      const currentSettings = indexRef.current.settings;
      handleUpdateSettings({
        ...currentSettings,
        backupFolderName:
          res.status.backupFolderName || inspection.effectiveTargetName || inspection.targetName,
        lastBackupAt: res.lastBackupAt ?? currentSettings.lastBackupAt,
      });
      setFolderStatus(res.status);
      setPendingBackupSwitch(null);

      if (!copyHistory && inspection.oldHistory?.hasHistory && inspection.oldBackupName) {
        setBackupCardNotice({
          type: 'info',
          message: `Switched to "${res.status.backupFolderName || inspection.targetName}". Your previous history archives remain untouched in "${inspection.oldBackupName}".`,
        });
      } else {
        setBackupCardNotice(null);
        if (copyHistory && res.historyCopyResult) {
          const copiedTotal =
            res.historyCopyResult.copiedFiles + res.historyCopyResult.suffixedFiles;
          if (copiedTotal > 0) {
            setRecoveryNotice(
              `Copied ${copiedTotal} history archive ${copiedTotal === 1 ? 'file' : 'files'} into "${res.status.backupFolderName || inspection.effectiveTargetName || inspection.targetName}". Old folder kept intact.`
            );
          }
        }
      }
    } catch (err) {
      setPendingBackupSwitch(null);
      setBackupCardNotice({
        type: 'error',
        message:
          err instanceof Error
            ? `Backup switch failed: ${err.message}. Previous Backup Folder stays active.`
            : 'Backup switch failed. Previous Backup Folder stays active.',
      });
    } finally {
      setSwitchingBackupFolder(false);
      setBackupSwitchPhase(null);
    }
  };

  const hasBackupAttention = Boolean(
    folderStatus.backupFolderPath &&
      (!folderStatus.backupFolderConnected ||
        folderStatus.pendingMissingManifest ||
        folderStatus.pendingMassDelete ||
        (folderStatus.backupState?.lastErrorCode &&
          folderStatus.backupState.lastErrorCode !== 'DISCONNECTED'))
  );

  const backupAttentionLabel = folderStatus.pendingMassDelete
    ? 'Backup paused · Review deletions'
    : folderStatus.pendingMissingManifest
      ? 'Backup paused · Confirm folder'
      : 'Backup paused · Reconnect';

  return (
    <div
      className={`h-screen w-screen flex overflow-hidden scripty-font transition-colors duration-300 ${
        isNightWriterShell
          ? 'bg-[#0E0C0C] text-[#F5EFE6]'
          : 'bg-[var(--sc-bg)] text-[var(--sc-text)]'
      }`}
    >
      <Sidebar
        activeView={activeView}
        activeSpaceId={activeSpaceId}
        spaces={index.spaces}
        scriptCounts={scriptCountsBySpace}
        archivedCount={archivedScripts.length}
        writerDimmed={isNightWriterShell}
        backupAttention={hasBackupAttention}
        updateAvailable={updateAvailableInfo.available}
        updateVersion={updateAvailableInfo.version}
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
              isNightWriterShell ? 'bg-[#0E0C0C]' : 'bg-[var(--sc-bg)]'
            }`}
          />
        )}

        {folderStatus.downgradeLock && (
          <div className="px-6 py-2.5 bg-[var(--sc-card)] border-b border-[var(--sc-border-strong)] flex flex-wrap items-center justify-between gap-3 text-[14px] text-[var(--sc-text)]">
            <span>
              <strong className="text-[var(--sc-accent)]">Read-Only Downgrade Protection:</strong> This
              workspace was saved by a newer schema (v
              {folderStatus.downgradeLock.detectedSchemaVersion},{' '}
              {folderStatus.downgradeLock.writtenByAppVersion}). Edits are paused to prevent
              overwriting newer data.
            </span>
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  const next = await storageService.unlockDowngradeMode();
                  setFolderStatus(next);
                })();
              }}
              className="px-3.5 py-1.5 sq-xs bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-medium shrink-0"
            >
              Create Snapshot &amp; Unlock Editing
            </button>
          </div>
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
            backupAttention={hasBackupAttention}
            backupAttentionLabel={backupAttentionLabel}
            onOpenBackupSettings={() => {
              void flushPendingSave();
              setWriterMode('off');
              setActiveView('settings');
            }}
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
            customBadges={normalizedCustomBadges}
            timingPacingPrefs={normalizedTimingPacing}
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
            onUpdateCustomBadges={(nextBadges) => {
              const current = indexRef.current?.settings || index.settings;
              handleUpdateSettings({
                ...current,
                customBadges: normalizeCustomBadges(nextBadges),
              });
            }}
            onUpdateTimingPacingPrefs={(nextTiming) => {
              const current = indexRef.current?.settings || index.settings;
              handleUpdateSettings({
                ...current,
                timingPacing: normalizeTimingPacingPrefs(nextTiming),
              });
            }}
            onChange={editingTemplate ? handleTemplateDraftChange : handleEditorChange}
            onPatchScriptById={editingTemplate ? undefined : patchScriptById}
            readOnlyReason={
              folderStatus.downgradeLock
                ? `Read-Only Mode — saved by newer schema v${folderStatus.downgradeLock.detectedSchemaVersion}. Click "Create Snapshot & Unlock Editing" above to edit.`
                : null
            }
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
            archivedScripts={archivedScripts}
            backupNotice={backupCardNotice}
            onDismissBackupNotice={() => setBackupCardNotice(null)}
            onUpdateSettings={handleUpdateSettings}
            onApplyRetentionToExisting={(days, basis) =>
              void handleApplyRetentionToExisting(days, basis)
            }
            onPickMainFolder={async () => {
              await flushPendingSave();
              if (storageService.isDesktopStorage) {
                const inspection = await storageService.inspectMainFolderPick();
                if (
                  !inspection ||
                  inspection.sameFolder ||
                  inspection.invalidReason ||
                  !inspection.targetPath
                ) {
                  return;
                }
                if (inspection.hasExistingWorkspace) {
                  setPendingFolderConflict(inspection);
                  return;
                }
                const nextStatus = await storageService.switchMainFolder(
                  inspection.targetPath,
                  'copy-if-empty'
                );
                handleUpdateSettings({
                  ...index.settings,
                  mainFolderName: nextStatus.mainFolderName || inspection.targetName,
                  backupFolderName: nextStatus.backupFolderName,
                });
                setFolderStatus(nextStatus);
                return;
              }
              const name = await storageService.pickMainFolder();
              if (name) {
                handleUpdateSettings({ ...index.settings, mainFolderName: name });
                setFolderStatus(storageService.getStatus());
              }
            }}
            onPickBackupFolder={async () => {
              if (storageService.isDesktopStorage) {
                const inspection = await storageService.inspectBackupFolderPick();
                if (!inspection || inspection.invalidReason || !inspection.targetPath) {
                  return;
                }
                if (inspection.missingPreviousBackup) {
                  setPendingFreshBackupConfirm(inspection);
                  return;
                }
                if (inspection.oldHistory?.hasHistory && !inspection.sameFolder) {
                  setPendingBackupSwitch(inspection);
                  return;
                }
                await applyBackupSwitch(inspection, false);
                return;
              }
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
            onRunBackupNow={async (options) => {
              const ts = await storageService.runBackupNow(options);
              const nextStatus = storageService.getStatus();
              setFolderStatus(nextStatus);
              if (ts) {
                showBackupToast('success', 'Backup done');
              } else {
                showBackupToast(
                  'error',
                  'Backup could not complete',
                  nextStatus.backupState?.lastErrorMessage ||
                    'Check your Backup Folder connection in Settings.'
                );
              }
            }}
            onDetachBackupFolder={async () => {
              const nextStatus = await storageService.detachBackupFolder();
              setFolderStatus(nextStatus);
              setBackupCardNotice(null);
              if (indexRef.current) {
                handleUpdateSettings({
                  ...indexRef.current.settings,
                  backupFolderName: undefined,
                  lastBackupAt: undefined,
                });
              }
            }}
            onInspectRestoreSources={() => storageService.inspectRestoreSources()}
            onRestoreMainFolder={async (slotId) => {
              await flushPendingSave();
              const res = await storageService.restoreMainFolderFromBackup(slotId);
              if (res.ok) {
                await reloadWorkspaceFromStorage();
              } else {
                setFolderStatus(storageService.getStatus());
              }
              return res;
            }}
            scrollToBackupNonce={scrollToBackupNonce}
          />
        )}
        </main>
      </div>

      {quitBackupProgress && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] apple-popover border border-[var(--sc-border-strong)] bg-[var(--sc-bg)] px-4 py-2.5 shadow-lg flex items-center gap-3 text-[14px] text-[var(--sc-text)]"
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              quitBackupProgress.phase === 'backing-up'
                ? 'bg-[var(--sc-accent)] animate-pulse'
                : 'bg-[var(--sc-accent)]'
            }`}
          />
          <span>
            {quitBackupProgress.phase === 'backing-up'
              ? 'Backing up recent changes before closing…'
              : quitBackupProgress.phase === 'done'
                ? 'Backup done'
                : 'Backup deferred — will sync automatically next time'}
          </span>
        </div>
      )}

      {backupToast && (
        <div
          role={backupToast.kind === 'error' ? 'alert' : 'status'}
          className="fixed bottom-4 right-4 z-[65] max-w-sm rounded-[14px] border border-[var(--sc-border-strong)] bg-[var(--sc-surface)] px-4 py-2.5 shadow-xl flex items-center justify-between gap-3 animate-apple-popover"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {backupToast.kind === 'success' ? (
              <ShieldCheck className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
            )}
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-[var(--sc-text)] leading-snug">
                {backupToast.title}
              </div>
              {backupToast.detail && (
                <p className="text-[14px] text-[var(--sc-muted)] mt-0.5 leading-snug">
                  {backupToast.detail}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss backup status"
            onClick={() => {
              if (backupToastTimerRef.current) {
                clearTimeout(backupToastTimerRef.current);
                backupToastTimerRef.current = null;
              }
              setBackupToast(null);
            }}
            className="p-1 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)] shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {recoveryNotice && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 max-w-sm apple-popover border border-[var(--sc-border-strong)] bg-[var(--sc-bg)] px-4 py-3 shadow-lg flex items-start justify-between gap-3"
        >
          <div className="text-[14px] text-[var(--sc-text)]">{recoveryNotice}</div>
          <button
            type="button"
            onClick={() => setRecoveryNotice(null)}
            className="text-[14px] font-semibold text-[var(--sc-accent)] hover:opacity-80 shrink-0"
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

      {/* Safe Corrupt / Missing Script Recovery Modal (Never Auto-Overwrites) */}
      {corruptRecovery && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => setCorruptRecovery(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-lg bg-[var(--sc-bg)] border border-[var(--sc-border-strong)] sq-lg shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-[20px] font-bold text-[var(--sc-text)]">
                {corruptRecovery.status === 'corrupt'
                  ? 'Script Recovery Needed'
                  : 'Script File Missing'}
              </h3>
              <p className="text-[14px] text-[var(--sc-muted)] mt-1">
                <strong>{corruptRecovery.title}</strong> could not be loaded safely (
                {corruptRecovery.error || 'primary file and .bak copy unavailable'}). Scripty kept
                your disk files untouched so nothing gets overwritten.
              </p>
              {corruptRecovery.quarantinePath && (
                <p className="text-[14px] text-[var(--sc-accent)] mt-2 break-all">
                  Raw file preserved in quarantine: {corruptRecovery.quarantinePath}
                </p>
              )}
            </div>

            {corruptRecovery.snapshots.length > 0 && (
              <div className="space-y-2">
                <div className="text-[14px] font-semibold text-[var(--sc-text)]">
                  Restore From Snapshot:
                </div>
                <div className="max-h-44 overflow-y-auto space-y-1.5">
                  {corruptRecovery.snapshots.map((snap) => (
                    <button
                      key={snap.name}
                      type="button"
                      onClick={() => {
                        void (async () => {
                          const restored = await storageService.restoreScriptFromSnapshot(
                            corruptRecovery.scriptId,
                            snap.name
                          );
                          if (restored) {
                            setCorruptRecovery(null);
                            setActiveScript(restored);
                            setSaveStatus('saved');
                            setActiveView('editor');
                            setRecoveryNotice(`Restored "${corruptRecovery.title}" from snapshot.`);
                          } else {
                            setRecoveryNotice('Selected snapshot does not contain a valid copy of this script.');
                          }
                        })();
                      }}
                      className="w-full px-3.5 py-2 sq-sm bg-[var(--sc-card)] hover:bg-[var(--sc-card-hover)] border border-[var(--sc-border)] flex items-center justify-between text-left text-[14px]"
                    >
                      <span className="font-medium text-[var(--sc-text)] truncate">{snap.name}</span>
                      <span className="text-[var(--sc-accent)] font-semibold shrink-0 ml-2">Restore</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setCorruptRecovery(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-hover-neutral)]"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const spaceId = activeSpace?.id || index.spaces[0]?.id;
                  setCorruptRecovery(null);
                  if (spaceId) void handleCreateScript(spaceId);
                }}
                className="px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold"
              >
                Create Blank Copy (New ID)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Folder Conflict Modal (Never Silently Overwrites Newer Data) */}
      {pendingFolderConflict && pendingFolderConflict.targetPath && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => !switchingFolder && setPendingFolderConflict(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-lg bg-[var(--sc-bg)] border border-[var(--sc-border-strong)] sq-lg shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-[20px] font-bold text-[var(--sc-text)]">
                Existing Workspace Found in Folder
              </h3>
              <p className="text-[14px] text-[var(--sc-muted)] mt-1">
                <strong>{pendingFolderConflict.targetName}</strong> already contains a Scripty
                workspace ({pendingFolderConflict.targetScriptCount ?? 0} scripts). Current
                workspace has {pendingFolderConflict.currentScriptCount ?? 0} scripts.
              </p>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={switchingFolder}
                onClick={() => {
                  void (async () => {
                    setSwitchingFolder(true);
                    try {
                      await storageService.switchMainFolder(
                        pendingFolderConflict.targetPath!,
                        'merge-newer'
                      );
                      await reloadWorkspaceFromStorage();
                      setPendingFolderConflict(null);
                    } finally {
                      setSwitchingFolder(false);
                    }
                  })();
                }}
                className="w-full px-4 py-2.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-left"
              >
                <div className="text-[14.5px] font-semibold">Merge Newer Scripts (Recommended)</div>
                <div className="text-[13.5px] opacity-90">
                  Keeps scripts from both folders and picks the newer edit for shared IDs.
                </div>
              </button>

              <button
                type="button"
                disabled={switchingFolder}
                onClick={() => {
                  void (async () => {
                    setSwitchingFolder(true);
                    try {
                      await storageService.switchMainFolder(
                        pendingFolderConflict.targetPath!,
                        'use-target'
                      );
                      await reloadWorkspaceFromStorage();
                      setPendingFolderConflict(null);
                    } finally {
                      setSwitchingFolder(false);
                    }
                  })();
                }}
                className="w-full px-4 py-2.5 sq-sm bg-[var(--sc-card)] hover:bg-[var(--sc-card-hover)] border border-[var(--sc-border)] text-left"
              >
                <div className="text-[14.5px] font-semibold text-[var(--sc-text)]">
                  Switch &amp; Load Target Folder
                </div>
                <div className="text-[13.5px] text-[var(--sc-muted)]">
                  {pendingFolderConflict.hasActiveBackup
                    ? `Snapshots your current workspace first, detaches Backup Folder "${pendingFolderConflict.activeBackupFolderName}" so prior backups stay safe, and opens the target.`
                    : 'Creates a safety snapshot of your current workspace first, then opens the target.'}
                </div>
              </button>

              <button
                type="button"
                disabled={switchingFolder}
                onClick={() => {
                  void (async () => {
                    setSwitchingFolder(true);
                    try {
                      await storageService.switchMainFolder(
                        pendingFolderConflict.targetPath!,
                        'replace-target'
                      );
                      await reloadWorkspaceFromStorage();
                      setPendingFolderConflict(null);
                    } finally {
                      setSwitchingFolder(false);
                    }
                  })();
                }}
                className="w-full px-4 py-2.5 sq-sm bg-[var(--sc-surface)] hover:bg-[var(--sc-card)] border border-[var(--sc-border-neutral)] text-left"
              >
                <div className="text-[14.5px] font-semibold text-[var(--sc-text)]">
                  Replace Target With Current Workspace
                </div>
                <div className="text-[13.5px] text-[var(--sc-muted)]">
                  Snapshots the target folder first, then writes your current scripts there.
                </div>
              </button>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={switchingFolder}
                onClick={() => setPendingFolderConflict(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-hover-neutral)]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingBackupSwitch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => !switchingBackupFolder && setPendingBackupSwitch(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="scripty-backup-history-modal-title"
        >
          <div
            className="w-full max-w-lg bg-[var(--sc-bg)] border border-[var(--sc-border-strong)] sq-lg shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-[var(--sc-accent)] shrink-0" />
                <h3
                  id="scripty-backup-history-modal-title"
                  className="text-[20px] font-bold text-[var(--sc-text)]"
                >
                  Previous Backup History Found
                </h3>
              </div>
              <p className="text-[14px] text-[var(--sc-muted)] mt-1.5 leading-relaxed">
                Switching to{' '}
                <strong className="text-[var(--sc-text)]">
                  {pendingBackupSwitch.effectiveTargetName || pendingBackupSwitch.targetName}
                </strong>{' '}
                will create a fresh <span className="font-medium">latest/</span> backup copy there,
                while older deleted and snapshot archives in{' '}
                <strong className="text-[var(--sc-text)]">
                  {pendingBackupSwitch.oldBackupName || 'your previous backup folder'}
                </strong>{' '}
                stay untouched unless you copy them over.
              </p>
            </div>

            {pendingBackupSwitch.oldHistory && (
              <div className="px-4 py-3 sq-sm bg-[var(--sc-card)] border border-[var(--sc-border)] text-[14px] text-[var(--sc-text-secondary)] flex flex-wrap items-center justify-between gap-2">
                <span>
                  Found{' '}
                  <strong className="text-[var(--sc-text)]">
                    {pendingBackupSwitch.oldHistory.deletedArchiveCount > 0
                      ? `${pendingBackupSwitch.oldHistory.deletedArchiveCount} deleted ${
                          pendingBackupSwitch.oldHistory.deletedArchiveCount === 1
                            ? 'archive'
                            : 'archives'
                        }`
                      : `${pendingBackupSwitch.oldHistory.totalArchiveCount} history ${
                          pendingBackupSwitch.oldHistory.totalArchiveCount === 1
                            ? 'archive'
                            : 'archives'
                        }`}
                  </strong>{' '}
                  ({pendingBackupSwitch.oldHistory.fileCount}{' '}
                  {pendingBackupSwitch.oldHistory.fileCount === 1 ? 'file' : 'files'})
                </span>
                <span className="text-[14px] font-medium text-[var(--sc-muted)] tabular-nums">
                  ~{formatByteSize(pendingBackupSwitch.oldHistory.totalBytes)}
                </span>
              </div>
            )}

            {switchingBackupFolder && backupSwitchPhase && (
              <div
                role="status"
                className="px-4 py-2.5 sq-sm bg-[var(--sc-inset-soft)] border border-[var(--sc-border)] flex items-center gap-2.5 text-[14px] text-[var(--sc-accent)] font-medium"
              >
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{backupSwitchPhase}</span>
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                disabled={switchingBackupFolder}
                onClick={() => void applyBackupSwitch(pendingBackupSwitch, true)}
                className="w-full px-4 py-2.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] disabled:opacity-55 text-white text-left transition-colors"
              >
                <div className="text-[14.5px] font-semibold">Copy History &amp; Switch</div>
                <div className="text-[14px] opacity-90">
                  Safely copies old history archives to the new folder, updates latest/, and leaves the old folder intact.
                </div>
              </button>

              <button
                type="button"
                disabled={switchingBackupFolder}
                onClick={() => void applyBackupSwitch(pendingBackupSwitch, false)}
                className="w-full px-4 py-2.5 sq-sm bg-[var(--sc-card)] hover:bg-[var(--sc-card-hover)] disabled:opacity-55 border border-[var(--sc-border)] text-left transition-colors"
              >
                <div className="text-[14.5px] font-semibold text-[var(--sc-text)]">
                  Switch Only (Keep Old History)
                </div>
                <div className="text-[14px] text-[var(--sc-muted)]">
                  Switches Backup Folder and runs a fresh latest/ backup while keeping old archives in the previous folder.
                </div>
              </button>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={switchingBackupFolder}
                onClick={() => setPendingBackupSwitch(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-hover-neutral)] disabled:opacity-45"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingFreshBackupConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => !switchingBackupFolder && setPendingFreshBackupConfirm(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="scripty-fresh-backup-modal-title"
        >
          <div
            className="w-full max-w-md bg-[var(--sc-bg)] border border-[var(--sc-border-strong)] sq-lg shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3
                id="scripty-fresh-backup-modal-title"
                className="text-[20px] font-bold text-[var(--sc-text)]"
              >
                No Previous Backup Found in This Folder
              </h3>
              <p className="text-[14px] text-[var(--sc-muted)] mt-1.5 leading-relaxed">
                This folder does not contain your previous backup history. Would you like to start a fresh backup here?
              </p>
            </div>

            {switchingBackupFolder && backupSwitchPhase && (
              <div
                role="status"
                className="px-4 py-2.5 sq-sm bg-[var(--sc-inset-soft)] border border-[var(--sc-border)] flex items-center gap-2.5 text-[14px] text-[var(--sc-accent)] font-medium"
              >
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{backupSwitchPhase}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={switchingBackupFolder}
                onClick={() => setPendingFreshBackupConfirm(null)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)] disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={switchingBackupFolder}
                onClick={() => {
                  const target = pendingFreshBackupConfirm;
                  setPendingFreshBackupConfirm(null);
                  void applyBackupSwitch(target, false, { resetBackupId: true });
                }}
                className="px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] disabled:opacity-55 text-white text-[14px] font-semibold transition-colors"
              >
                Start Fresh Backup
              </button>
            </div>
          </div>
        </div>
      )}

      {backupDisconnectPopupOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => setBackupDisconnectPopupOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="scripty-backup-disconnected-modal-title"
        >
          <div
            className="w-full max-w-md bg-[var(--sc-bg)] border border-[var(--sc-border-strong)] sq-lg shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3
                id="scripty-backup-disconnected-modal-title"
                className="text-[20px] font-bold text-[var(--sc-text)]"
              >
                Backup Folder Disconnected
              </h3>
              <p className="text-[14px] text-[var(--sc-muted)] mt-1.5 leading-relaxed">
                Your configured Backup Folder (
                <strong className="text-[var(--sc-text)]">
                  {folderStatus.backupFolderName || folderStatus.backupFolderPath}
                </strong>
                ) is not currently reachable. Your edits stay safe locally and will sync once reconnected.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setBackupDisconnectPopupOpen(false)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)]"
              >
                OK
              </button>
              <button
                type="button"
                onClick={() => {
                  setBackupDisconnectPopupOpen(false);
                  void flushPendingSave();
                  setWriterMode('off');
                  setActiveView('settings');
                  setScrollToBackupNonce((n) => n + 1);
                }}
                className="px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors"
              >
                Reconnect
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
