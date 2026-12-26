const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  Notification,
  protocol,
  session,
  shell,
} = require('electron');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { autoUpdater } = require('electron-updater');
const { createWorkspaceStorage } = require('./workspaceStorage.cjs');

let cachedAppVersion = null;
function resolveScriptyAppVersion() {
  if (app.isPackaged) {
    return app.getVersion();
  }
  if (cachedAppVersion) {
    return cachedAppVersion;
  }
  try {
    const pkgPath = path.join(__dirname, '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (typeof pkg.version === 'string' && pkg.version.trim()) {
      cachedAppVersion = pkg.version.trim();
      return cachedAppVersion;
    }
  } catch {
    // Fall back to Electron app.getVersion() if package.json is unreadable
  }
  return app.getVersion();
}

app.setName('Scripty');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'scripty-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

const DEV_SERVER_URL = process.env.SCRIPTY_DEV_SERVER_URL || 'http://localhost:5173';
const GITHUB_OWNER = 'shaikhnafiz';
const GITHUB_REPO = 'scripty';
const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

let mainWindow = null;
let cachedSystemFonts = null;
let updaterInitialized = false;
let autoUpdateEnabled = false;
let checkInFlightPromise = null;
let lastNotifiedVersion = null;
let workspaceStorage = null;
let allowWindowClose = false;
let pendingFlushPromise = null;
const pendingPrintHtmlJobs = new Map();
let lastUpdateStatus = {
  state: 'idle',
  currentVersion: resolveScriptyAppVersion(),
  canAutoDownload: app.isPackaged,
};

function getRestrictedInstallDirs() {
  const dirs = [process.resourcesPath, path.join(__dirname), path.resolve(__dirname, '..', 'dist')];
  if (app.isPackaged) {
    dirs.push(path.dirname(app.getPath('exe')), app.getAppPath());
  }
  return Array.from(new Set(dirs.filter(Boolean).map((d) => path.resolve(d))));
}

function getWorkspaceStorage() {
  if (!workspaceStorage) {
    workspaceStorage = createWorkspaceStorage({
      userDataDir: app.getPath('userData'),
      appVersion: resolveScriptyAppVersion(),
      restrictedInstallDirs: getRestrictedInstallDirs(),
    });
  }
  return workspaceStorage;
}

function requestRendererFinalFlush() {
  if (!mainWindow || mainWindow.isDestroyed()) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ipcMain.removeListener('scripty:final-flush-done', onDone);
      resolve();
    };
    const onDone = () => finish();
    const timer = setTimeout(finish, 4000);
    ipcMain.once('scripty:final-flush-done', onDone);
    try {
      mainWindow.webContents.send('scripty:request-final-flush');
    } catch {
      finish();
    }
  });
}

function sendQuitProgress(payload) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('scripty:quit-backup-progress', payload);
    }
  } catch {
    // Ignore progress send errors during shutdown
  }
}

function runQuitFlushBarrier() {
  if (pendingFlushPromise) return pendingFlushPromise;
  pendingFlushPromise = (async () => {
    let ceilingTimer = null;
    try {
      const work = (async () => {
        await requestRendererFinalFlush();
        await getWorkspaceStorage().shutdown((progress) => sendQuitProgress(progress));
      })();
      const ceiling = new Promise((resolve) => {
        ceilingTimer = setTimeout(() => {
          sendQuitProgress({ phase: 'deferred', reason: 'timeout' });
          resolve();
        }, 6500);
      });
      await Promise.race([work, ceiling]);
    } finally {
      if (ceilingTimer) clearTimeout(ceilingTimer);
      pendingFlushPromise = null;
    }
  })();
  return pendingFlushPromise;
}

function resolveAppIcon() {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.ico'),
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(__dirname, '..', 'public', 'icon.png'),
    path.join(__dirname, '..', 'public', 'favicon.png'),
  ];
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const img = nativeImage.createFromPath(candidate);
      if (!img.isEmpty()) return img;
    } catch {
      // Ignore invalid or missing icon candidate and fall back gracefully.
    }
  }
  return undefined;
}

function normalizeSemver(version) {
  return String(version || '')
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0]
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
}

function compareSemver(a, b) {
  const pa = normalizeSemver(a);
  const pb = normalizeSemver(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function formatReleaseNotes(notes) {
  if (!notes) return '';
  const raw = Array.isArray(notes)
    ? notes
        .map((entry) => {
          const header = entry?.version ? `v${entry.version}` : '';
          const body = entry?.note ? String(entry.note) : '';
          return [header, body].filter(Boolean).join('\n');
        })
        .join('\n\n')
    : String(notes);

  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatUpdaterError(err) {
  const raw = err instanceof Error ? err.message : String(err || '');
  const stripped = raw
    .replace(/Headers\s*:[\s\S]*/i, '')
    .replace(/Body\s*:[\s\S]*/i, '')
    .replace(/<[^>]+>/g, ' ')
    .trim();

  if (
    /net::|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ECONNRESET|fetch failed/i.test(raw)
  ) {
    return 'Could not reach GitHub Releases. Check your internet connection and try again.';
  }
  if (/429|rate limit|Too Many Requests/i.test(raw)) {
    return 'GitHub update check rate limit reached. Please try again in a few minutes.';
  }
  if (
    /404|Cannot find latest\.yml|latest\.yml|releases\.atom|HttpError:\s*404|ENOENT/i.test(
      stripped || raw
    )
  ) {
    return 'Update metadata could not be loaded automatically from GitHub Releases right now. Check your connection or view releases on GitHub.';
  }
  if (/CERT_|ERR_SSL|SSL|SELF_SIGNED/i.test(raw)) {
    return 'Could not verify a secure connection to GitHub Releases. Check your network settings or system clock.';
  }
  if (/sha512|checksum|signature|integrity/i.test(raw)) {
    return 'Update file verification failed. Please retry or download manually from GitHub Releases.';
  }
  if (/403|401|500|502|503|504|HttpError/i.test(raw)) {
    return 'GitHub Releases is temporarily unavailable. Please try again later.';
  }
  return 'Unable to check for updates right now. Please try again later or open GitHub Releases.';
}

function showDesktopUpdateNotification(title, body) {
  try {
    if (typeof Notification?.isSupported !== 'function' || !Notification.isSupported()) return;
    const notif = new Notification({
      title,
      body,
      silent: true,
    });
    notif.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      }
    });
    notif.show();
  } catch {
    // Non-fatal notification failure
  }
}

function broadcastUpdateStatus(nextStatus) {
  lastUpdateStatus = {
    ...nextStatus,
    currentVersion: resolveScriptyAppVersion(),
    canAutoDownload: app.isPackaged,
    autoUpdate: autoUpdateEnabled,
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('scripty:update-status', lastUpdateStatus);
  }
  return lastUpdateStatus;
}

function setAutoUpdatePreference(enabled) {
  autoUpdateEnabled = Boolean(enabled);
  autoUpdater.autoDownload = autoUpdateEnabled;
  autoUpdater.autoInstallOnAppQuit = true;
  if (lastUpdateStatus) {
    broadcastUpdateStatus(lastUpdateStatus);
  }
  return autoUpdateEnabled;
}

function initAutoUpdater() {
  if (updaterInitialized) return;
  updaterInitialized = true;

  autoUpdater.autoDownload = autoUpdateEnabled;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.requestHeaders = {
    'User-Agent': `Scripty/${resolveScriptyAppVersion()}`,
  };

  if (!app.isPackaged) return;

  try {
    autoUpdater.setFeedURL({
      provider: 'github',
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
    });
  } catch {
    // Package build may already embed app-update.yml.
  }

  autoUpdater.on('checking-for-update', () => {
    broadcastUpdateStatus({ state: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    const version = String(info?.version || '').replace(/^v/i, '');
    broadcastUpdateStatus({
      state: 'available',
      latestVersion: version,
      releaseName: info?.releaseName || (version ? `v${version}` : 'New Release'),
      releaseNotes: formatReleaseNotes(info?.releaseNotes),
      releaseUrl: version ? `${GITHUB_RELEASES_URL}/tag/v${version}` : GITHUB_RELEASES_URL,
      publishedAt: info?.releaseDate || undefined,
    });
    if (!autoUpdateEnabled && version && lastNotifiedVersion !== version) {
      lastNotifiedVersion = version;
      showDesktopUpdateNotification(
        `Scripty v${version} available`,
        'Open Settings → Updates to download and install.'
      );
    }
  });

  autoUpdater.on('update-not-available', (info) => {
    const version = String(info?.version || resolveScriptyAppVersion()).replace(/^v/i, '');
    broadcastUpdateStatus({
      state: 'up-to-date',
      latestVersion: version,
      releaseUrl: GITHUB_RELEASES_URL,
      message: 'You are on the latest version.',
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    broadcastUpdateStatus({
      ...lastUpdateStatus,
      state: 'downloading',
      progressPercent: Math.max(0, Math.min(100, Math.round(progress?.percent || 0))),
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    const version = String(info?.version || lastUpdateStatus.latestVersion || '').replace(
      /^v/i,
      ''
    );
    const resolvedVer = version || lastUpdateStatus.latestVersion || '';
    broadcastUpdateStatus({
      ...lastUpdateStatus,
      state: 'downloaded',
      latestVersion: resolvedVer,
      releaseName: lastUpdateStatus.releaseName || (resolvedVer ? `v${resolvedVer}` : undefined),
      releaseNotes: formatReleaseNotes(info?.releaseNotes) || lastUpdateStatus.releaseNotes,
      releaseUrl: resolvedVer ? `${GITHUB_RELEASES_URL}/tag/v${resolvedVer}` : GITHUB_RELEASES_URL,
      progressPercent: 100,
    });
    void getWorkspaceStorage()
      .createSnapshot(`pre-update-v${resolveScriptyAppVersion()}`)
      .catch(() => {});
    if (resolvedVer && lastNotifiedVersion !== `downloaded:${resolvedVer}`) {
      lastNotifiedVersion = `downloaded:${resolvedVer}`;
      showDesktopUpdateNotification(
        `Scripty v${resolvedVer} ready`,
        autoUpdateEnabled
          ? 'Downloaded in background and will install automatically when you close Scripty.'
          : 'Downloaded and ready to install from Settings → Updates.'
      );
    }
  });

  autoUpdater.on('error', (err) => {
    broadcastUpdateStatus({
      state: 'error',
      releaseUrl: GITHUB_RELEASES_URL,
      message: formatUpdaterError(err),
    });
  });
}

async function checkGitHubRestFallback(currentVersion) {
  const response = await fetch(GITHUB_LATEST_RELEASE_API, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `Scripty/${currentVersion}`,
    },
  });

  if (response.status === 404) {
    return broadcastUpdateStatus({
      state: 'up-to-date',
      latestVersion: currentVersion,
      releaseUrl: GITHUB_RELEASES_URL,
      message: 'You are up to date (no GitHub releases published yet).',
    });
  }

  if (!response.ok) {
    throw new Error(`GitHub API HTTP ${response.status}`);
  }

  const data = await response.json();
  const rawTag = String(data?.tag_name || '').trim();
  const latestVersion = rawTag.replace(/^v/i, '') || currentVersion;
  const releaseUrl =
    typeof data?.html_url === 'string' && data.html_url ? data.html_url : GITHUB_RELEASES_URL;

  if (compareSemver(latestVersion, currentVersion) > 0) {
    const status = {
      state: 'available',
      latestVersion,
      releaseName: data?.name || rawTag || `v${latestVersion}`,
      releaseNotes: formatReleaseNotes(data?.body),
      releaseUrl,
      publishedAt: data?.published_at || undefined,
      canAutoDownload: false,
      autoUpdate: autoUpdateEnabled,
      currentVersion,
    };
    lastUpdateStatus = status;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('scripty:update-status', status);
    }
    if (latestVersion && lastNotifiedVersion !== latestVersion) {
      lastNotifiedVersion = latestVersion;
      showDesktopUpdateNotification(
        `Scripty v${latestVersion} available`,
        'Open Settings → Updates to download from GitHub Releases.'
      );
    }
    return status;
  }

  return broadcastUpdateStatus({
    state: 'up-to-date',
    latestVersion,
    releaseUrl,
    message: 'You are on the latest version.',
  });
}

async function checkForGitHubUpdates(options = {}) {
  initAutoUpdater();
  if (typeof options?.autoUpdate === 'boolean') {
    autoUpdateEnabled = options.autoUpdate;
    autoUpdater.autoDownload = autoUpdateEnabled;
  }
  if (checkInFlightPromise) {
    return checkInFlightPromise;
  }

  if (options?.silent) {
    // Keep startup auto-update check completely silent if offline/rate-limited;
    // still surface detected 'available' / 'downloaded' releases normally.
  }

  checkInFlightPromise = (async () => {
    const currentVersion = resolveScriptyAppVersion();
    if (!options?.silent) {
      broadcastUpdateStatus({ state: 'checking' });
    }

    if (app.isPackaged) {
      try {
        await autoUpdater.checkForUpdates();
        if (lastUpdateStatus.state !== 'error') {
          return lastUpdateStatus;
        }
      } catch {
        // Fall through to safe GitHub REST fallback below
      }
      try {
        return await checkGitHubRestFallback(currentVersion);
      } catch (fallbackErr) {
        if (options?.silent && lastUpdateStatus.state === 'idle') {
          return lastUpdateStatus;
        }
        return broadcastUpdateStatus({
          state: 'error',
          releaseUrl: GITHUB_RELEASES_URL,
          message: formatUpdaterError(fallbackErr),
        });
      }
    }

    // Unpackaged dev check against public GitHub Releases API (safe without app-update.yml).
    try {
      return await checkGitHubRestFallback(currentVersion);
    } catch (err) {
      if (options?.silent && lastUpdateStatus.state === 'idle') {
        return lastUpdateStatus;
      }
      return broadcastUpdateStatus({
        state: 'error',
        releaseUrl: GITHUB_RELEASES_URL,
        message: formatUpdaterError(err),
      });
    }
  })().finally(() => {
    checkInFlightPromise = null;
  });

  return checkInFlightPromise;
}

function execFileAsync(command, args) {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          resolve('');
          return;
        }
        resolve(stdout || '');
      }
    );
  });
}

function cleanWindowsRegistryFontName(rawName) {
  let name = rawName
    .replace(/\s*\((TrueType|OpenType|All res|WOFF2?|TTC|Type 1)\)\s*$/i, '')
    .trim();
  // Strip common weight/style suffixes while keeping base family names intact (including Arial Black).
  name = name
    .replace(
      /(?:\s+(?:Regular|Bold|Italic|Oblique|Light|SemiLight|Semilight|SemiBold|Semibold|Medium|Thin|ExtraLight|ExtraBold|UltraLight|Heavy|Condensed|SemiCondensed))+$/i,
      ''
    )
    .trim();
  return name;
}

async function discoverSystemFonts() {
  if (cachedSystemFonts) return cachedSystemFonts;
  const families = new Set();

  if (process.platform === 'win32') {
    const keys = [
      'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
      'HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
    ];
    for (const key of keys) {
      const out = await execFileAsync('reg', ['query', key]);
      for (const line of out.split(/\r?\n/)) {
        const match = line.match(/^\s*(.+?)\s+REG_(?:SZ|EXPAND_SZ)\s+/i);
        if (!match) continue;
        const raw = match[1].trim();
        for (const segment of raw.split(/\s+&\s+/)) {
          const cleaned = cleanWindowsRegistryFontName(segment);
          if (cleaned && !cleaned.startsWith('@')) {
            families.add(cleaned);
          }
        }
      }
    }
  } else {
    const out = await execFileAsync('fc-list', [':', 'family']);
    for (const line of out.split(/\r?\n/)) {
      for (const part of line.split(',')) {
        const cleaned = part.trim();
        if (cleaned && !cleaned.startsWith('.')) {
          families.add(cleaned);
        }
      }
    }
  }

  cachedSystemFonts = Array.from(families).sort((a, b) => a.localeCompare(b));
  return cachedSystemFonts;
}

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

function readBootDarkThemeHint() {
  try {
    const cfgPath = path.join(app.getPath('userData'), 'workspace-config.json');
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw);
    return Boolean(parsed && parsed.lastResolvedDark);
  } catch {
    return false;
  }
}

function createMainWindow() {
  const windowIcon = resolveAppIcon();
  const bootDark = readBootDarkThemeHint();
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: 'Scripty',
    ...(windowIcon ? { icon: windowIcon } : {}),
    backgroundColor: bootDark ? '#161211' : '#FFF9F2',
    autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(process.platform !== 'darwin'
      ? {
          titleBarOverlay: bootDark
            ? { color: '#00000000', symbolColor: '#EDE4D8', height: 36 }
            : { color: '#00000000', symbolColor: '#1D1D1F', height: 36 },
        }
      : {}),
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      devTools: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.on('page-title-updated', (event) => {
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setTitle('Scripty');
    }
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
          '(async () => ({ title: document.title, rootChildren: document.getElementById("root")?.children.length || 0, appVersion: window.scriptyDesktop?.getAppVersion ? await window.scriptyDesktop.getAppVersion() : null, hasIDB: !!window.indexedDB, hasDirPicker: "showDirectoryPicker" in window, systemFontsCount: window.scriptyDesktop?.getSystemFonts ? (await window.scriptyDesktop.getSystemFonts()).length : 0 }))()'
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

  mainWindow.on('close', (event) => {
    if (allowWindowClose) return;
    event.preventDefault();
    void runQuitFlushBarrier().finally(() => {
      allowWindowClose = true;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.close();
      }
    });
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    allowWindowClose = false;
  });

  if (app.isPackaged && !process.env.SCRIPTY_DEV_SERVER_URL) {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  } else {
    void mainWindow.loadURL(DEV_SERVER_URL);
  }
}

app.setName('Scripty');

app.whenReady().then(() => {
  initAutoUpdater();

  // Serve locally stored media (streaming + Range 206), derivatives, and sandboxed print jobs
  protocol.handle('scripty-media', async (request) => {
    try {
      const url = new URL(request.url);
      const kind = url.hostname; // 'thumb' | 'display' | 'media' | 'print'
      const rawId = decodeURIComponent(url.pathname.replace(/^\/+/, ''));

      if (kind === 'print') {
        const jobId = rawId.replace(/\.html$/i, '');
        const html = pendingPrintHtmlJobs.get(jobId);
        if (!html) return new Response('Not found', { status: 404 });
        return new Response(html, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }

      const storage = getWorkspaceStorage();
      const resolved = await storage.resolveMediaFile(kind, rawId);
      if (!resolved) {
        return new Response('Not found', { status: 404 });
      }

      const { filePath, size, mime } = resolved;
      const rangeHeader = request.headers.get('range');
      if (rangeHeader && size > 0) {
        const m = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
        if (m) {
          let start = m[1] ? Number.parseInt(m[1], 10) : 0;
          let end = m[2] ? Number.parseInt(m[2], 10) : size - 1;
          if (!m[1] && m[2]) {
            const suffixLen = Number.parseInt(m[2], 10);
            start = Math.max(0, size - suffixLen);
            end = size - 1;
          }
          start = Math.max(0, Math.min(start, size - 1));
          end = Math.max(start, Math.min(end, size - 1));
          const chunkSize = end - start + 1;
          const webStream = Readable.toWeb(fs.createReadStream(filePath, { start, end }));
          return new Response(webStream, {
            status: 206,
            headers: {
              'Content-Type': mime,
              'Content-Range': `bytes ${start}-${end}/${size}`,
              'Accept-Ranges': 'bytes',
              'Content-Length': String(chunkSize),
              'Cache-Control': 'private, max-age=3600',
            },
          });
        }
      }

      const webStream = Readable.toWeb(fs.createReadStream(filePath));
      return new Response(webStream, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(size),
          'Cache-Control': 'private, max-age=3600',
        },
      });
    } catch {
      return new Response('Error', { status: 500 });
    }
  });

  ipcMain.handle('scripty:storage:init', async () => getWorkspaceStorage().initWorkspace());
  ipcMain.handle('scripty:storage:status', () => getWorkspaceStorage().getStatus());
  ipcMain.handle('scripty:storage:refresh-status', async () =>
    getWorkspaceStorage().refreshStatus()
  );
  ipcMain.handle('scripty:storage:load-index', async () => getWorkspaceStorage().loadIndex());
  ipcMain.handle('scripty:storage:save-index', async (_e, idx) => {
    await getWorkspaceStorage().saveIndex(idx);
    return true;
  });
  ipcMain.handle('scripty:storage:load-script', async (_e, scriptId) =>
    getWorkspaceStorage().loadScript(scriptId)
  );
  ipcMain.handle('scripty:storage:load-script-head', async (_e, scriptId, initialChunkCount) =>
    getWorkspaceStorage().loadScriptHead(scriptId, initialChunkCount)
  );
  ipcMain.handle('scripty:storage:load-script-chunks', async (_e, scriptId, chunkIds) =>
    getWorkspaceStorage().loadScriptChunks(scriptId, chunkIds)
  );
  ipcMain.handle('scripty:storage:save-script', async (_e, doc, docxBytes, docxFileName) => {
    await getWorkspaceStorage().saveScript(doc, docxBytes, docxFileName);
    return true;
  });
  ipcMain.handle('scripty:storage:save-script-delta', async (_e, delta) =>
    getWorkspaceStorage().saveScriptDelta(delta)
  );
  ipcMain.handle('scripty:storage:append-oplog', async (_e, scriptId, entry) =>
    getWorkspaceStorage().appendScriptOpLog(scriptId, entry)
  );
  ipcMain.handle('scripty:storage:delete-script', async (_e, scriptId, docxFileName) => {
    await getWorkspaceStorage().deleteScript(scriptId, docxFileName);
    return true;
  });
  ipcMain.handle('scripty:storage:load-templates', async () =>
    getWorkspaceStorage().loadTemplates()
  );
  ipcMain.handle('scripty:storage:save-templates', async (_e, templates) => {
    await getWorkspaceStorage().saveTemplates(templates);
    return true;
  });
  ipcMain.handle('scripty:storage:save-media', async (_e, mediaId, bytes, relativePath) => {
    await getWorkspaceStorage().saveMedia(mediaId, bytes, relativePath);
    return true;
  });
  ipcMain.handle('scripty:storage:load-media', async (_e, mediaId) =>
    getWorkspaceStorage().loadMedia(mediaId)
  );
  ipcMain.handle('scripty:storage:delete-media', async (_e, mediaId) => {
    await getWorkspaceStorage().deleteMedia(mediaId);
    return true;
  });
  ipcMain.handle('scripty:storage:save-thumb', async (_e, mediaId, bytes) => {
    await getWorkspaceStorage().saveThumbMedia(mediaId, bytes);
    return true;
  });
  ipcMain.handle('scripty:storage:save-display', async (_e, mediaId, bytes) => {
    await getWorkspaceStorage().saveDisplayMedia(mediaId, bytes);
    return true;
  });
  ipcMain.handle('scripty:export:print-pdf', async (_e, htmlContent) => {
    const jobId = crypto.randomUUID();
    pendingPrintHtmlJobs.set(jobId, String(htmlContent || ''));
    const printWin = new BrowserWindow({
      show: false,
      width: 794,
      height: 1123,
      backgroundColor: '#ffffff',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    try {
      await printWin.loadURL(`scripty-media://print/${jobId}.html`);
      await printWin.webContents.executeJavaScript(
        '(async () => { await document.fonts.ready; await Promise.all(Array.from(document.images).map(img => img.complete ? null : new Promise(r => { img.onload = r; img.onerror = r; }))); })()'
      );
      const pdfBuf = await printWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { top: 0.48, bottom: 0.48, left: 0.5, right: 0.5 },
      });
      return new Uint8Array(pdfBuf);
    } finally {
      pendingPrintHtmlJobs.delete(jobId);
      if (!printWin.isDestroyed()) {
        printWin.destroy();
      }
    }
  });
  ipcMain.handle('scripty:storage:save-font', async (_e, fontId, bytes, fileName) => {
    await getWorkspaceStorage().saveFontFile(fontId, bytes, fileName);
    return true;
  });
  ipcMain.handle('scripty:storage:load-font', async (_e, fontId, fileName) =>
    getWorkspaceStorage().loadFontBuffer(fontId, fileName)
  );
  ipcMain.handle('scripty:storage:delete-font', async (_e, fontId, fileName) => {
    await getWorkspaceStorage().deleteFontFile(fontId, fileName);
    return true;
  });
  ipcMain.handle('scripty:storage:run-backup', async (_e, options) =>
    getWorkspaceStorage().runBackupNow(options || {})
  );
  ipcMain.handle('scripty:storage:detach-backup', async () =>
    getWorkspaceStorage().detachBackupFolder()
  );
  ipcMain.handle('scripty:storage:inspect-restore-sources', async () =>
    getWorkspaceStorage().inspectRestoreSources()
  );
  ipcMain.handle('scripty:storage:restore-main-from-backup', async (_e, slotId) =>
    getWorkspaceStorage().restoreMainFolderFromBackup(slotId)
  );
  ipcMain.handle('scripty:storage:pick-backup-folder', async () => {
    const res = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Choose Backup Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const result = await getWorkspaceStorage().setBackupFolderPath(res.filePaths[0]);
    if (result === null) return null;
    return getWorkspaceStorage().getStatus();
  });
  ipcMain.handle('scripty:storage:pick-backup-folder-inspect', async () => {
    const res = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Choose Backup Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return getWorkspaceStorage().inspectTargetBackupFolder(res.filePaths[0]);
  });
  ipcMain.handle('scripty:storage:switch-backup-folder', async (_e, folderPath, options) =>
    getWorkspaceStorage().switchBackupFolder(folderPath, options)
  );
  ipcMain.handle('scripty:storage:inspect-backup-history', async (_e, backupPath) =>
    getWorkspaceStorage().inspectBackupHistory(backupPath)
  );
  ipcMain.handle('scripty:storage:copy-backup-history', async (_e, oldPath, newPath) =>
    getWorkspaceStorage().copyBackupHistory(oldPath, newPath)
  );
  ipcMain.handle('scripty:storage:pick-folder-dialog', async (_e, titleText) => {
    const res = await dialog.showOpenDialog(mainWindow || undefined, {
      title: titleText || 'Choose Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return res.filePaths[0];
  });
  ipcMain.handle('scripty:storage:inspect-main-folder', async (_e, folderPath) =>
    getWorkspaceStorage().inspectTargetMainFolder(folderPath)
  );
  ipcMain.handle('scripty:storage:switch-main-folder', async (_e, folderPath, strategy) =>
    getWorkspaceStorage().switchMainFolder(folderPath, strategy)
  );
  ipcMain.handle('scripty:storage:use-default-fallback', async () =>
    getWorkspaceStorage().useDefaultFallbackFolder()
  );
  ipcMain.handle('scripty:storage:import-idb', async (_e, bundle) =>
    getWorkspaceStorage().importLegacyIdbWorkspace(bundle)
  );
  ipcMain.handle('scripty:storage:create-snapshot', async (_e, label) =>
    getWorkspaceStorage().createSnapshot(label)
  );
  ipcMain.handle('scripty:storage:list-snapshots', async () =>
    getWorkspaceStorage().listBackupsAndSnapshots()
  );
  ipcMain.handle('scripty:storage:restore-script-snapshot', async (_e, scriptId, snapName) =>
    getWorkspaceStorage().restoreScriptFromSnapshot(scriptId, snapName)
  );
  ipcMain.handle('scripty:storage:unlock-downgrade', async () =>
    getWorkspaceStorage().unlockDowngradeWithSnapshot()
  );
  ipcMain.handle('scripty:storage:consume-notices', () =>
    getWorkspaceStorage().consumeNotices()
  );
  ipcMain.handle('scripty:storage:drain', async () => {
    await getWorkspaceStorage().drainWrites();
    return true;
  });

  ipcMain.handle('scripty:get-app-version', () => resolveScriptyAppVersion());

  ipcMain.handle('scripty:get-system-fonts', async () => {
    try {
      return await discoverSystemFonts();
    } catch {
      return [];
    }
  });

  ipcMain.handle('scripty:get-update-status', () => lastUpdateStatus);

  ipcMain.handle('scripty:set-auto-update-enabled', (_event, enabled) =>
    setAutoUpdatePreference(enabled)
  );

  ipcMain.handle('scripty:check-updates', async (_event, options) =>
    checkForGitHubUpdates(options)
  );

  ipcMain.handle('scripty:download-update', async () => {
    if (!app.isPackaged) {
      const targetUrl = lastUpdateStatus.releaseUrl || GITHUB_RELEASES_URL;
      await shell.openExternal(targetUrl);
      return lastUpdateStatus;
    }
    try {
      broadcastUpdateStatus({
        ...lastUpdateStatus,
        state: 'downloading',
        progressPercent: 0,
      });
      await autoUpdater.downloadUpdate();
      return lastUpdateStatus;
    } catch (err) {
      return broadcastUpdateStatus({
        state: 'error',
        releaseUrl: lastUpdateStatus.releaseUrl || GITHUB_RELEASES_URL,
        message: formatUpdaterError(err),
      });
    }
  });

  ipcMain.handle('scripty:install-update', async () => {
    if (app.isPackaged && lastUpdateStatus.state === 'downloaded') {
      await runQuitFlushBarrier();
      await getWorkspaceStorage().createSnapshot(`pre-update-v${resolveScriptyAppVersion()}`);
      allowWindowClose = true;
      setImmediate(() => {
        autoUpdater.quitAndInstall();
      });
      return true;
    }
    return false;
  });

  function validateSafeExternalUrl(rawUrl, requireGitHubHost = false) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return null;
      if (requireGitHubHost && parsed.hostname !== 'github.com') return null;
      return parsed.toString();
    } catch {
      return null;
    }
  }

  ipcMain.handle('scripty:open-external', async (_event, targetUrl) => {
    const safeUrl = validateSafeExternalUrl(targetUrl, false);
    if (!safeUrl) return false;
    await shell.openExternal(safeUrl);
    return true;
  });

  ipcMain.handle('scripty:open-external-url', async (_event, targetUrl) => {
    const safeUrl = validateSafeExternalUrl(targetUrl, true);
    if (!safeUrl) return false;
    await shell.openExternal(safeUrl);
    return true;
  });

  ipcMain.handle('scripty:set-titlebar-theme', (_event, themeArg, persistAppDark) => {
    const mode =
      themeArg === 'dark-night' || themeArg === true
        ? 'dark-night'
        : themeArg === 'dark-app'
          ? 'dark-app'
          : 'light';

    if (typeof persistAppDark === 'boolean') {
      void getWorkspaceStorage().setThemeHint(persistAppDark);
    } else if (mode === 'dark-app' || mode === 'light') {
      void getWorkspaceStorage().setThemeHint(mode === 'dark-app');
    }

    if (
      mainWindow &&
      !mainWindow.isDestroyed() &&
      typeof mainWindow.setTitleBarOverlay === 'function'
    ) {
      const overlay =
        mode === 'dark-night'
          ? { color: '#00000000', symbolColor: '#D8CEC0', height: 36 }
          : mode === 'dark-app'
            ? { color: '#00000000', symbolColor: '#EDE4D8', height: 36 }
            : { color: '#00000000', symbolColor: '#1D1D1F', height: 36 };
      mainWindow.setTitleBarOverlay(overlay);
      return true;
    }
    return false;
  });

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

app.on('before-quit', (event) => {
  if (allowWindowClose) return;
  event.preventDefault();
  void runQuitFlushBarrier().finally(() => {
    allowWindowClose = true;
    app.quit();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
