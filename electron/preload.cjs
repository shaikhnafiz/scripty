const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('scriptyDesktop', {
  isDesktop: true,
  getSystemFonts: () => ipcRenderer.invoke('scripty:get-system-fonts'),
  getUpdateStatus: () => ipcRenderer.invoke('scripty:get-update-status'),
  checkForUpdates: () => ipcRenderer.invoke('scripty:check-updates'),
  downloadUpdate: () => ipcRenderer.invoke('scripty:download-update'),
  installUpdate: () => ipcRenderer.invoke('scripty:install-update'),
  openExternal: (url) => ipcRenderer.invoke('scripty:open-external', url),
  setTitleBarTheme: (isDark) => ipcRenderer.invoke('scripty:set-titlebar-theme', Boolean(isDark)),
  onUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('scripty:update-status', handler);
    return () => {
      ipcRenderer.removeListener('scripty:update-status', handler);
    };
  },
});
