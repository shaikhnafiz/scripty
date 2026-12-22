const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('scriptyDesktop', {
  isDesktop: true,
  getSystemFonts: () => ipcRenderer.invoke('scripty:get-system-fonts'),
});
