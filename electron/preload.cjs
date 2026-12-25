const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('scriptyDesktop', {
  isDesktop: true,
  getAppVersion: () => ipcRenderer.invoke('scripty:get-app-version'),
  getSystemFonts: () => ipcRenderer.invoke('scripty:get-system-fonts'),
  getUpdateStatus: () => ipcRenderer.invoke('scripty:get-update-status'),
  setAutoUpdateEnabled: (enabled) => ipcRenderer.invoke('scripty:set-auto-update-enabled', enabled),
  checkForUpdates: (options) => ipcRenderer.invoke('scripty:check-updates', options),
  downloadUpdate: () => ipcRenderer.invoke('scripty:download-update'),
  installUpdate: () => ipcRenderer.invoke('scripty:install-update'),
  openExternal: (url) => ipcRenderer.invoke('scripty:open-external', url),
  openExternalUrl: (url) => ipcRenderer.invoke('scripty:open-external-url', url),
  setTitleBarTheme: (mode, persistAppDark) =>
    ipcRenderer.invoke('scripty:set-titlebar-theme', mode, persistAppDark),
  exportPdfFromHtml: (htmlContent) => ipcRenderer.invoke('scripty:export:print-pdf', htmlContent),
  onUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('scripty:update-status', handler);
    return () => {
      ipcRenderer.removeListener('scripty:update-status', handler);
    };
  },
  onRequestFinalFlush: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('scripty:request-final-flush', handler);
    return () => {
      ipcRenderer.removeListener('scripty:request-final-flush', handler);
    };
  },
  onQuitBackupProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('scripty:quit-backup-progress', handler);
    return () => {
      ipcRenderer.removeListener('scripty:quit-backup-progress', handler);
    };
  },
  notifyFinalFlushDone: () => {
    ipcRenderer.send('scripty:final-flush-done');
  },
  storage: {
    init: () => ipcRenderer.invoke('scripty:storage:init'),
    getStatus: () => ipcRenderer.invoke('scripty:storage:status'),
    refreshStatus: () => ipcRenderer.invoke('scripty:storage:refresh-status'),
    loadIndex: () => ipcRenderer.invoke('scripty:storage:load-index'),
    saveIndex: (index) => ipcRenderer.invoke('scripty:storage:save-index', index),
    loadScript: (scriptId) => ipcRenderer.invoke('scripty:storage:load-script', scriptId),
    loadScriptHead: (scriptId, initialChunkCount) =>
      ipcRenderer.invoke('scripty:storage:load-script-head', scriptId, initialChunkCount),
    loadScriptChunks: (scriptId, chunkIds) =>
      ipcRenderer.invoke('scripty:storage:load-script-chunks', scriptId, chunkIds),
    saveScript: (doc, docxBytes, docxFileName) =>
      ipcRenderer.invoke('scripty:storage:save-script', doc, docxBytes, docxFileName),
    saveScriptDelta: (delta) => ipcRenderer.invoke('scripty:storage:save-script-delta', delta),
    appendOpLog: (scriptId, entry) =>
      ipcRenderer.invoke('scripty:storage:append-oplog', scriptId, entry),
    deleteScript: (scriptId, docxFileName) =>
      ipcRenderer.invoke('scripty:storage:delete-script', scriptId, docxFileName),
    loadTemplates: () => ipcRenderer.invoke('scripty:storage:load-templates'),
    saveTemplates: (templates) => ipcRenderer.invoke('scripty:storage:save-templates', templates),
    saveMedia: (mediaId, bytes, relativePath) =>
      ipcRenderer.invoke('scripty:storage:save-media', mediaId, bytes, relativePath),
    loadMedia: (mediaId) => ipcRenderer.invoke('scripty:storage:load-media', mediaId),
    deleteMedia: (mediaId) => ipcRenderer.invoke('scripty:storage:delete-media', mediaId),
    saveThumb: (mediaId, bytes) => ipcRenderer.invoke('scripty:storage:save-thumb', mediaId, bytes),
    saveDisplay: (mediaId, bytes) => ipcRenderer.invoke('scripty:storage:save-display', mediaId, bytes),
    saveFont: (fontId, bytes, fileName) =>
      ipcRenderer.invoke('scripty:storage:save-font', fontId, bytes, fileName),
    loadFont: (fontId, fileName) => ipcRenderer.invoke('scripty:storage:load-font', fontId, fileName),
    deleteFont: (fontId, fileName) =>
      ipcRenderer.invoke('scripty:storage:delete-font', fontId, fileName),
    runBackupNow: (options) => ipcRenderer.invoke('scripty:storage:run-backup', options),
    detachBackupFolder: () => ipcRenderer.invoke('scripty:storage:detach-backup'),
    inspectRestoreSources: () => ipcRenderer.invoke('scripty:storage:inspect-restore-sources'),
    restoreMainFromBackup: (slotId) =>
      ipcRenderer.invoke('scripty:storage:restore-main-from-backup', slotId),
    pickBackupFolder: () => ipcRenderer.invoke('scripty:storage:pick-backup-folder'),
    pickBackupFolderInspect: () => ipcRenderer.invoke('scripty:storage:pick-backup-folder-inspect'),
    switchBackupFolder: (folderPath, options) =>
      ipcRenderer.invoke('scripty:storage:switch-backup-folder', folderPath, options),
    inspectBackupHistory: (backupPath) =>
      ipcRenderer.invoke('scripty:storage:inspect-backup-history', backupPath),
    copyBackupHistory: (oldPath, newPath) =>
      ipcRenderer.invoke('scripty:storage:copy-backup-history', oldPath, newPath),
    pickFolderDialog: (titleText) => ipcRenderer.invoke('scripty:storage:pick-folder-dialog', titleText),
    inspectMainFolder: (folderPath) =>
      ipcRenderer.invoke('scripty:storage:inspect-main-folder', folderPath),
    switchMainFolder: (folderPath, strategy) =>
      ipcRenderer.invoke('scripty:storage:switch-main-folder', folderPath, strategy),
    useDefaultFallback: () => ipcRenderer.invoke('scripty:storage:use-default-fallback'),
    importLegacyIdb: (bundle) => ipcRenderer.invoke('scripty:storage:import-idb', bundle),
    createSnapshot: (label) => ipcRenderer.invoke('scripty:storage:create-snapshot', label),
    listSnapshots: () => ipcRenderer.invoke('scripty:storage:list-snapshots'),
    restoreScriptFromSnapshot: (scriptId, snapName) =>
      ipcRenderer.invoke('scripty:storage:restore-script-snapshot', scriptId, snapName),
    unlockDowngrade: () => ipcRenderer.invoke('scripty:storage:unlock-downgrade'),
    consumeNotices: () => ipcRenderer.invoke('scripty:storage:consume-notices'),
    drain: () => ipcRenderer.invoke('scripty:storage:drain'),
  },
});
