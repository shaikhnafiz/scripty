const { app, BrowserWindow, dialog, session, shell } = require('electron');

const DEV_SERVER_URL = process.env.SCRIPTY_DEV_SERVER_URL || 'http://localhost:5173';

let mainWindow = null;

function isLocalAppUrl(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: 'Scripty',
    backgroundColor: '#FFF9F2',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      devTools: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.show();
    if (process.env.SCRIPTY_OPEN_DEVTOOLS === '1') {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  });

  if (process.env.SCRIPTY_SMOKE_CLOSE_AFTER_LOAD === '1') {
    mainWindow.webContents.once('did-finish-load', async () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      try {
        const info = await mainWindow.webContents.executeJavaScript(
          '({ title: document.title, rootChildren: document.getElementById("root")?.children.length || 0, hasIDB: !!window.indexedDB, hasDirPicker: "showDirectoryPicker" in window })'
        );
        console.log('[scripty:smoke]', JSON.stringify(info));
      } finally {
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
        }, 400);
      }
    });
  }

  // Allow toggling DevTools with F12 or Ctrl+Shift+I / Cmd+Opt+I for UI & JSON inspection.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const isToggleShortcut =
      input.key === 'F12' ||
      ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i');
    if (isToggleShortcut) {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.toggleDevTools();
      }
    }
  });

  // Keep right-click Inspect available in dev mode for quick DOM/JSON debugging.
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const { Menu, MenuItem } = require('electron');
    const menu = new Menu();
    if (params.editFlags.canCut) menu.append(new MenuItem({ role: 'cut' }));
    if (params.editFlags.canCopy) menu.append(new MenuItem({ role: 'copy' }));
    if (params.editFlags.canPaste) menu.append(new MenuItem({ role: 'paste' }));
    if (menu.items.length > 0) menu.append(new MenuItem({ type: 'separator' }));
    menu.append(
      new MenuItem({
        label: 'Inspect Element',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.inspectElement(params.x, params.y);
          }
        },
      })
    );
    menu.popup({ window: mainWindow });
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isLocalAppUrl(url)) {
      return { action: 'allow' };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isLocalAppUrl(url) && (url.startsWith('http://') || url.startsWith('https://'))) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(DEV_SERVER_URL);
}

app.setName('Scripty');

app.whenReady().then(() => {
  // Preserve Chromium File System Access API (showDirectoryPicker) when users pick folders.
  session.defaultSession.on('file-system-access-restricted', async (_event, details, callback) => {
    const { response } = await dialog.showMessageBox({
      type: 'question',
      buttons: ['Allow Folder', 'Choose Different Folder', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      title: 'Folder Access',
      message: 'Allow Scripty to read and write JSON files in this folder?',
      detail: details.path || 'Selected folder',
    });
    if (response === 0) callback('allow');
    else if (response === 1) callback('tryAgain');
    else callback('deny');
  });

  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
