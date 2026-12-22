const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const CURRENT_SCHEMA_VERSION = 2;
const MAX_SNAPSHOTS = 5;

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function validateWorkspaceIndex(value) {
  if (!value || typeof value !== 'object') return false;
  if (!Array.isArray(value.spaces) || !Array.isArray(value.scripts)) return false;
  if (!value.settings || typeof value.settings !== 'object') return false;
  for (const sp of value.spaces) {
    if (!sp || typeof sp !== 'object' || typeof sp.id !== 'string' || typeof sp.name !== 'string') {
      return false;
    }
  }
  for (const sc of value.scripts) {
    if (!sc || typeof sc !== 'object' || typeof sc.id !== 'string' || typeof sc.spaceId !== 'string') {
      return false;
    }
  }
  return true;
}

function validateScriptDocument(value) {
  if (!value || typeof value !== 'object') return false;
  if (!value.metadata || typeof value.metadata !== 'object' || typeof value.metadata.id !== 'string') {
    return false;
  }
  if (!Array.isArray(value.blocks)) return false;
  for (const blk of value.blocks) {
    if (!blk || typeof blk !== 'object' || typeof blk.id !== 'string' || !blk.id || typeof blk.type !== 'string' || !blk.type) {
      return false;
    }
  }
  return true;
}

function validateTemplatesList(value) {
  if (!Array.isArray(value)) return false;
  for (const tpl of value) {
    if (
      !tpl ||
      typeof tpl !== 'object' ||
      typeof tpl.id !== 'string' ||
      typeof tpl.name !== 'string' ||
      typeof tpl.keyword !== 'string' ||
      !Array.isArray(tpl.blocks)
    ) {
      return false;
    }
  }
  return true;
}

async function exists(targetPath) {
  try {
    await fsp.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function writeBinaryAtomic(targetPath, data) {
  const dir = path.dirname(targetPath);
  await fsp.mkdir(dir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  const handle = await fsp.open(tmpPath, 'w');
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fsp.rename(tmpPath, targetPath);
}

async function moveOrCopyFile(srcPath, destPath) {
  await fsp.mkdir(path.dirname(destPath), { recursive: true });
  try {
    await fsp.rename(srcPath, destPath);
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      const buf = await fsp.readFile(srcPath);
      await writeBinaryAtomic(destPath, buf);
      await fsp.unlink(srcPath);
    } else {
      throw err;
    }
  }
}

function sanitizeRelPath(relPath) {
  const normalized = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized.split('/').filter((seg) => seg && seg !== '.' && seg !== '..');
  return parts.join('/');
}

function isPidAlive(pid) {
  if (!pid || typeof pid !== 'number') return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function createWorkspaceStorage({ userDataDir, appVersion }) {
  const configPath = path.join(userDataDir, 'workspace-config.json');
  const defaultMainFolder = path.join(userDataDir, 'ScriptyWorkspace');

  let config = {
    mainFolderPath: defaultMainFolder,
    backupFolderPath: null,
    lastBackupAt: null,
    idbImported: false,
    lastKnownAppVersion: appVersion,
  };

  let mainFolderUnavailable = false;
  let missingMainFolderPath = null;
  let lockConflict = false;
  let downgradeLock = null;
  let downgradeUnlockedByUser = false;
  let recoveryNotices = [];
  let writeQueue = Promise.resolve();
  let dirtyForBackup = false;

  function pushNotice(msg) {
    if (msg && !recoveryNotices.includes(msg)) {
      recoveryNotices.push(msg);
    }
  }

  function enqueueWrite(task) {
    const run = writeQueue.then(task, task);
    writeQueue = run.catch(() => {});
    return run;
  }

  async function drainWrites() {
    await writeQueue;
  }

  async function loadConfig() {
    try {
      const raw = await fsp.readFile(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        config = {
          mainFolderPath:
            typeof parsed.mainFolderPath === 'string' && parsed.mainFolderPath.trim()
              ? parsed.mainFolderPath
              : defaultMainFolder,
          backupFolderPath:
            typeof parsed.backupFolderPath === 'string' && parsed.backupFolderPath.trim()
              ? parsed.backupFolderPath
              : null,
          lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
          idbImported: Boolean(parsed.idbImported),
          lastKnownAppVersion:
            typeof parsed.lastKnownAppVersion === 'string'
              ? parsed.lastKnownAppVersion
              : appVersion,
        };
      }
    } catch {
      // Initial run — config will be written cleanly
    }
  }

  async function saveConfig() {
    await writeBinaryAtomic(configPath, JSON.stringify(config, null, 2));
  }

  function getMainDir() {
    return config.mainFolderPath;
  }

  function getLockPath() {
    return path.join(getMainDir(), '.scripty.lock');
  }

  async function acquireLock() {
    if (mainFolderUnavailable) return;
    const lockFile = getLockPath();
    try {
      const raw = await fsp.readFile(lockFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.pid && parsed.pid !== process.pid && isPidAlive(parsed.pid)) {
        lockConflict = true;
        pushNotice(
          `Workspace is currently open in another Scripty instance (PID ${parsed.pid}).`
        );
        return;
      }
    } catch {
      // Lock absent or unreadable
    }
    try {
      await writeBinaryAtomic(
        lockFile,
        JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }, null, 2)
      );
      lockConflict = false;
    } catch {
      // Non-fatal if drive is read-only
    }
  }

  async function releaseLock() {
    if (mainFolderUnavailable) return;
    const lockFile = getLockPath();
    try {
      const raw = await fsp.readFile(lockFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed?.pid === process.pid) {
        await fsp.unlink(lockFile);
      }
    } catch {
      // Ignore missing lock
    }
  }

  async function quarantineFile(sourcePath, rawBuffer) {
    if (mainFolderUnavailable) return null;
    try {
      const qDir = path.join(getMainDir(), 'quarantine');
      await fsp.mkdir(qDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const base = path.basename(sourcePath);
      const qPath = path.join(qDir, `${base}-${stamp}.corrupt`);
      const buf = rawBuffer ?? (await fsp.readFile(sourcePath));
      await writeBinaryAtomic(qPath, buf);
      return qPath;
    } catch {
      return null;
    }
  }

  async function tryReadValidatedJsonFile(filePath, validator) {
    try {
      const rawText = await fsp.readFile(filePath, 'utf8');
      if (!rawText.trim()) return { status: 'corrupt', rawText };
      const parsed = JSON.parse(rawText);
      if (!validator(parsed)) return { status: 'corrupt', rawText };
      return { status: 'valid', data: parsed, rawText };
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return { status: 'missing' };
      }
      let rawText = '';
      try {
        rawText = await fsp.readFile(filePath, 'utf8');
      } catch {
        // Unreadable bytes
      }
      return { status: 'corrupt', rawText, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function writeJsonAtomic(filePath, payload, validator) {
    if (downgradeLock && !downgradeUnlockedByUser) {
      throw new Error(
        'Workspace is locked in read-only downgrade protection mode. Create a snapshot to unlock.'
      );
    }
    const stamped = Array.isArray(payload)
      ? payload
      : {
          ...payload,
          schemaVersion: payload.schemaVersion ?? CURRENT_SCHEMA_VERSION,
          writtenByAppVersion: appVersion,
          writtenAt: new Date().toISOString(),
        };
    const serialized = JSON.stringify(stamped, null, 2);
    const parsed = JSON.parse(serialized);
    if (!validator(parsed)) {
      throw new Error(`Invalid JSON schema for ${path.basename(filePath)}`);
    }

    const prev = await tryReadValidatedJsonFile(filePath, validator);
    if (prev.status === 'valid') {
      await writeBinaryAtomic(`${filePath}.bak`, prev.rawText);
    }
    await writeBinaryAtomic(filePath, serialized);
  }

  async function readJsonWithRecovery(filePath, validator, options = {}) {
    const { backupRelativePath } = options;
    const primary = await tryReadValidatedJsonFile(filePath, validator);
    if (primary.status === 'valid') {
      return { status: 'ok', data: primary.data };
    }

    let quarantinePath = null;
    if (primary.status === 'corrupt') {
      quarantinePath = await quarantineFile(
        filePath,
        primary.rawText ? Buffer.from(primary.rawText, 'utf8') : undefined
      );
    }

    const candidates = [
      { label: `${path.basename(filePath)}.bak`, path: `${filePath}.bak` },
      { label: `${path.basename(filePath)}.tmp`, path: `${filePath}.tmp` },
    ];
    if (config.backupFolderPath && backupRelativePath) {
      candidates.push({
        label: `backup/${backupRelativePath}`,
        path: path.join(config.backupFolderPath, 'latest', backupRelativePath),
      });
    }

    for (const cand of candidates) {
      const res = await tryReadValidatedJsonFile(cand.path, validator);
      if (res.status === 'valid') {
        if (!downgradeLock || downgradeUnlockedByUser) {
          try {
            await writeBinaryAtomic(filePath, res.rawText);
          } catch {
            // Non-fatal repair failure
          }
        }
        if (primary.status === 'corrupt') {
          pushNotice(`Recovered ${path.basename(filePath)} from ${cand.label}.`);
        }
        return {
          status: 'recovered',
          data: res.data,
          recoveredFrom: cand.label,
          quarantinePath,
        };
      }
    }

    if (primary.status === 'corrupt') {
      return {
        status: 'corrupt',
        data: null,
        error: primary.error || 'Failed JSON schema validation',
        quarantinePath,
      };
    }

    return { status: 'missing', data: null };
  }

  async function copyDirFiltered(srcDir, destDir, skipTopNames = new Set()) {
    if (!(await exists(srcDir))) return;
    await fsp.mkdir(destDir, { recursive: true });
    const entries = await fsp.readdir(srcDir, { withFileTypes: true });
    for (const entry of entries) {
      if (skipTopNames.has(entry.name)) continue;
      if (entry.name.endsWith('.tmp')) continue;
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);
      if (entry.isDirectory()) {
        await copyDirFiltered(srcPath, destPath);
      } else if (entry.isFile()) {
        const buf = await fsp.readFile(srcPath);
        await writeBinaryAtomic(destPath, buf);
      }
    }
  }

  async function pruneOldSnapshots(snapshotsRoot) {
    try {
      const entries = await fsp.readdir(snapshotsRoot, { withFileTypes: true });
      const dirs = entries
        .filter((e) => e.isDirectory() && !e.name.startsWith('pre-downgrade-'))
        .map((e) => e.name)
        .sort();
      if (dirs.length <= MAX_SNAPSHOTS) return;
      const toRemove = dirs.slice(0, dirs.length - MAX_SNAPSHOTS);
      for (const name of toRemove) {
        await fsp.rm(path.join(snapshotsRoot, name), { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  async function createSnapshot(label) {
    if (mainFolderUnavailable) return null;
    const mainDir = getMainDir();
    if (!(await exists(mainDir))) return null;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safeLabel = String(label || 'snapshot').replace(/[^a-zA-Z0-9._-]+/g, '-');
    const snapName = `${safeLabel}-${stamp}`;
    const snapDir = path.join(mainDir, 'snapshots', snapName);

    await fsp.mkdir(snapDir, { recursive: true });
    const idxPath = path.join(mainDir, 'scripty-index.json');
    if (await exists(idxPath)) {
      await writeBinaryAtomic(path.join(snapDir, 'scripty-index.json'), await fsp.readFile(idxPath));
    }
    await copyDirFiltered(path.join(mainDir, 'scripts'), path.join(snapDir, 'scripts'));
    await copyDirFiltered(path.join(mainDir, 'templates'), path.join(snapDir, 'templates'));
    await copyDirFiltered(path.join(mainDir, 'fonts'), path.join(snapDir, 'fonts'));
    if (await exists(configPath)) {
      await writeBinaryAtomic(
        path.join(snapDir, 'workspace-config.json'),
        await fsp.readFile(configPath)
      );
    }
    await writeBinaryAtomic(
      path.join(snapDir, 'snapshot-manifest.json'),
      JSON.stringify(
        {
          label: safeLabel,
          createdAt: new Date().toISOString(),
          appVersion,
          schemaVersion: CURRENT_SCHEMA_VERSION,
        },
        null,
        2
      )
    );

    await pruneOldSnapshots(path.join(mainDir, 'snapshots'));

    if (config.backupFolderPath && (await exists(config.backupFolderPath))) {
      try {
        await copyDirFiltered(
          snapDir,
          path.join(config.backupFolderPath, 'history', snapName)
        );
      } catch {
        // Non-fatal if external backup drive is unavailable
      }
    }

    return snapDir;
  }

  async function migrateWorkspaceIfNeeded() {
    const mainDir = getMainDir();
    const indexPath = path.join(mainDir, 'scripty-index.json');
    const idxRes = await readJsonWithRecovery(indexPath, validateWorkspaceIndex, {
      backupRelativePath: 'scripty-index.json',
    });

    if (idxRes.status === 'missing') {
      return;
    }

    if (idxRes.status === 'corrupt' || !idxRes.data) {
      pushNotice(
        'Primary workspace index could not be validated. Corrupt copy was preserved in quarantine.'
      );
      return;
    }

    const idx = idxRes.data;
    const detectedSchema = Number(idx.schemaVersion ?? idx.version ?? 1);

    if (detectedSchema > CURRENT_SCHEMA_VERSION) {
      downgradeLock = {
        detectedSchemaVersion: detectedSchema,
        writtenByAppVersion: idx.writtenByAppVersion || 'newer Scripty version',
        currentSchemaVersion: CURRENT_SCHEMA_VERSION,
      };
      pushNotice(
        `Workspace was saved by a newer Scripty schema (v${detectedSchema}). Opened in read-only downgrade protection mode.`
      );
      return;
    }

    const needsMigration =
      detectedSchema < CURRENT_SCHEMA_VERSION || idx.schemaVersion === undefined;
    if (!needsMigration) {
      return;
    }

    const snapPath = await createSnapshot(`pre-migration-v${detectedSchema}-to-v${CURRENT_SCHEMA_VERSION}`);
    try {
      const migratedIndex = {
        ...idx,
        version: Math.max(2, Number(idx.version || 2)),
        schemaVersion: CURRENT_SCHEMA_VERSION,
        writtenByAppVersion: appVersion,
      };
      await writeJsonAtomic(indexPath, migratedIndex, validateWorkspaceIndex);

      const tplPath = path.join(mainDir, 'templates', 'templates.json');
      const tplRes = await readJsonWithRecovery(tplPath, validateTemplatesList, {
        backupRelativePath: 'templates/templates.json',
      });
      if (tplRes.data) {
        const cleanedTemplates = tplRes.data.map((t) => ({
          ...t,
          schemaVersion: t.schemaVersion ?? CURRENT_SCHEMA_VERSION,
        }));
        await writeJsonAtomic(tplPath, cleanedTemplates, validateTemplatesList);
      }
    } catch (err) {
      if (snapPath) {
        const snapIdx = path.join(snapPath, 'scripty-index.json');
        if (await exists(snapIdx)) {
          await writeBinaryAtomic(indexPath, await fsp.readFile(snapIdx));
        }
      }
      pushNotice(
        `Schema migration failed safely and rolled back: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  async function initWorkspace() {
    await loadConfig();
    mainFolderUnavailable = false;
    missingMainFolderPath = null;
    downgradeLock = null;
    downgradeUnlockedByUser = false;

    const isCustomMain = path.resolve(config.mainFolderPath) !== path.resolve(defaultMainFolder);
    if (isCustomMain) {
      if (!(await exists(config.mainFolderPath))) {
        mainFolderUnavailable = true;
        missingMainFolderPath = config.mainFolderPath;
        return getStatus();
      }
    } else {
      await fsp.mkdir(config.mainFolderPath, { recursive: true });
    }

    await acquireLock();
    await migrateWorkspaceIfNeeded();
    config.lastKnownAppVersion = appVersion;
    await saveConfig();
    return getStatus();
  }

  async function checkBackupConnected() {
    if (!config.backupFolderPath) return false;
    return exists(config.backupFolderPath);
  }

  function getStatus() {
    const mainExists = !mainFolderUnavailable && fs.existsSync(config.mainFolderPath);
    const backupExists = Boolean(
      config.backupFolderPath && fs.existsSync(config.backupFolderPath)
    );
    return {
      mode: 'electron-fs',
      fsSupported: true,
      mainFolderConnected: mainExists,
      mainFolderPath: config.mainFolderPath,
      mainFolderName: path.basename(config.mainFolderPath),
      mainFolderUnavailable,
      missingMainFolderPath,
      backupFolderConnected: backupExists,
      backupFolderPath: config.backupFolderPath,
      backupFolderName: config.backupFolderPath ? path.basename(config.backupFolderPath) : undefined,
      lastBackupAt: config.backupFolderPath ? config.lastBackupAt : undefined,
      idbImported: config.idbImported,
      lockConflict,
      downgradeLock: downgradeUnlockedByUser ? null : downgradeLock,
    };
  }

  async function loadIndex() {
    if (mainFolderUnavailable) return { status: 'unavailable', data: null };
    const idxPath = path.join(getMainDir(), 'scripty-index.json');
    return readJsonWithRecovery(idxPath, validateWorkspaceIndex, {
      backupRelativePath: 'scripty-index.json',
    });
  }

  async function saveIndex(indexObj) {
    if (mainFolderUnavailable) {
      throw new Error('Main folder is currently unavailable.');
    }
    return enqueueWrite(async () => {
      const idxPath = path.join(getMainDir(), 'scripty-index.json');
      await writeJsonAtomic(idxPath, indexObj, validateWorkspaceIndex);
      dirtyForBackup = true;
    });
  }

  async function loadScript(scriptId) {
    if (mainFolderUnavailable) return { status: 'unavailable', data: null };
    const safeId = path.basename(String(scriptId || ''));
    const scriptPath = path.join(getMainDir(), 'scripts', `${safeId}.json`);
    return readJsonWithRecovery(scriptPath, validateScriptDocument, {
      backupRelativePath: `scripts/${safeId}.json`,
    });
  }

  async function saveScript(doc, docxBytes, docxFileName) {
    if (mainFolderUnavailable) {
      throw new Error('Main folder is currently unavailable.');
    }
    return enqueueWrite(async () => {
      const safeId = path.basename(String(doc?.metadata?.id || ''));
      const scriptsDir = path.join(getMainDir(), 'scripts');
      const scriptPath = path.join(scriptsDir, `${safeId}.json`);
      await writeJsonAtomic(scriptPath, doc, validateScriptDocument);
      if (docxBytes) {
        const cleanDocxName = path.basename(
          docxFileName || doc.metadata.docxFileName || `${safeId}.docx`
        );
        await writeBinaryAtomic(path.join(scriptsDir, cleanDocxName), Buffer.from(docxBytes));
      }
      dirtyForBackup = true;
    });
  }

  async function deleteScript(scriptId, docxFileName) {
    if (mainFolderUnavailable) return;
    return enqueueWrite(async () => {
      if (downgradeLock && !downgradeUnlockedByUser) {
        throw new Error('Workspace is in read-only downgrade protection mode.');
      }
      const safeId = path.basename(String(scriptId || ''));
      const scriptsDir = path.join(getMainDir(), 'scripts');
      const candidates = [
        `${safeId}.json`,
        `${safeId}.json.bak`,
        `${safeId}.json.tmp`,
        docxFileName ? path.basename(docxFileName) : null,
      ].filter(Boolean);
      for (const name of candidates) {
        try {
          await fsp.unlink(path.join(scriptsDir, name));
        } catch {
          // Ignore missing
        }
      }
      dirtyForBackup = true;
    });
  }

  async function loadTemplates() {
    if (mainFolderUnavailable) return { status: 'unavailable', data: null };
    const tplPath = path.join(getMainDir(), 'templates', 'templates.json');
    return readJsonWithRecovery(tplPath, validateTemplatesList, {
      backupRelativePath: 'templates/templates.json',
    });
  }

  async function saveTemplates(templates) {
    if (mainFolderUnavailable) {
      throw new Error('Main folder is currently unavailable.');
    }
    return enqueueWrite(async () => {
      const tplPath = path.join(getMainDir(), 'templates', 'templates.json');
      await writeJsonAtomic(tplPath, templates, validateTemplatesList);
      dirtyForBackup = true;
    });
  }

  async function saveMedia(mediaId, bytes, relativePath) {
    if (mainFolderUnavailable) {
      throw new Error('Main folder is currently unavailable.');
    }
    return enqueueWrite(async () => {
      if (downgradeLock && !downgradeUnlockedByUser) {
        throw new Error('Workspace is in read-only downgrade protection mode.');
      }
      const safeRel = sanitizeRelPath(String(relativePath || '').replace(/^media\//i, '')) || path.basename(mediaId);
      const targetPath = path.join(getMainDir(), 'media', safeRel);
      await writeBinaryAtomic(targetPath, Buffer.from(bytes));
      dirtyForBackup = true;
    });
  }

  async function loadMedia(mediaId) {
    if (mainFolderUnavailable) return null;
    const safeId = path.basename(String(mediaId || ''));
    if (!safeId) return null;
    const mediaDir = path.join(getMainDir(), 'media');
    try {
      const direct = path.join(mediaDir, safeId);
      if (await exists(direct)) {
        return await fsp.readFile(direct);
      }
      const entries = await fsp.readdir(mediaDir, { withFileTypes: true });
      const match = entries.find(
        (e) => e.isFile() && (e.name === safeId || e.name.startsWith(`${safeId}.`))
      );
      if (match) {
        return await fsp.readFile(path.join(mediaDir, match.name));
      }
      return null;
    } catch {
      return null;
    }
  }

  async function deleteMedia(mediaId) {
    if (mainFolderUnavailable) return;
    const safeId = path.basename(String(mediaId || ''));
    if (!safeId) return;
    return enqueueWrite(async () => {
      if (downgradeLock && !downgradeUnlockedByUser) {
        throw new Error('Workspace is in read-only downgrade protection mode.');
      }
      const mediaDir = path.join(getMainDir(), 'media');
      try {
        const entries = await fsp.readdir(mediaDir, { withFileTypes: true });
        for (const e of entries) {
          if (e.isFile() && (e.name === safeId || e.name.startsWith(`${safeId}.`))) {
            await fsp.unlink(path.join(mediaDir, e.name));
          }
        }
        const thumbsDir = path.join(mediaDir, 'thumbs');
        if (await exists(thumbsDir)) {
          const tEntries = await fsp.readdir(thumbsDir, { withFileTypes: true });
          for (const e of tEntries) {
            if (e.isFile() && (e.name === safeId || e.name.startsWith(`${safeId}.`))) {
              await fsp.unlink(path.join(thumbsDir, e.name));
            }
          }
        }
      } catch {
        // Ignore if absent
      }
      dirtyForBackup = true;
    });
  }

  async function saveThumbMedia(mediaId, bytes) {
    if (mainFolderUnavailable) return;
    const safeId = path.basename(String(mediaId || ''));
    if (!safeId) return;
    return enqueueWrite(async () => {
      if (downgradeLock && !downgradeUnlockedByUser) return;
      const thumbPath = path.join(getMainDir(), 'media', 'thumbs', `${safeId}.webp`);
      await writeBinaryAtomic(thumbPath, Buffer.from(bytes));
      dirtyForBackup = true;
    });
  }

  async function loadThumbMedia(mediaId) {
    if (mainFolderUnavailable) return null;
    const safeId = path.basename(String(mediaId || ''));
    if (!safeId) return null;
    const thumbPath = path.join(getMainDir(), 'media', 'thumbs', `${safeId}.webp`);
    try {
      return await fsp.readFile(thumbPath);
    } catch {
      return null;
    }
  }

  async function loadFontManifest() {
    const manifestPath = path.join(getMainDir(), 'fonts', 'font-manifest.json');
    try {
      const raw = await fsp.readFile(manifestPath, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  async function saveFontManifest(manifest) {
    const manifestPath = path.join(getMainDir(), 'fonts', 'font-manifest.json');
    await writeBinaryAtomic(manifestPath, JSON.stringify(manifest, null, 2));
  }

  async function saveFontFile(fontId, bytes, fileName) {
    if (mainFolderUnavailable) {
      throw new Error('Main folder is currently unavailable.');
    }
    return enqueueWrite(async () => {
      if (downgradeLock && !downgradeUnlockedByUser) {
        throw new Error('Workspace is in read-only downgrade protection mode.');
      }
      const safeId = path.basename(String(fontId || ''));
      const safeName = path.basename(String(fileName || safeId).replace(/[/\\]/g, '_'));
      const fontsDir = path.join(getMainDir(), 'fonts');
      await writeBinaryAtomic(path.join(fontsDir, safeName), Buffer.from(bytes));
      const manifest = await loadFontManifest();
      manifest[safeId] = safeName;
      await saveFontManifest(manifest);
      dirtyForBackup = true;
    });
  }

  async function loadFontBuffer(fontId, fileName) {
    if (mainFolderUnavailable) return null;
    const fontsDir = path.join(getMainDir(), 'fonts');
    try {
      if (fileName) {
        const safeName = path.basename(String(fileName).replace(/[/\\]/g, '_'));
        const p = path.join(fontsDir, safeName);
        if (await exists(p)) return await fsp.readFile(p);
      }
      const safeId = path.basename(String(fontId || ''));
      const manifest = await loadFontManifest();
      if (manifest[safeId]) {
        const mappedPath = path.join(fontsDir, path.basename(manifest[safeId]));
        if (await exists(mappedPath)) return await fsp.readFile(mappedPath);
      }
      const entries = await fsp.readdir(fontsDir, { withFileTypes: true });
      const match = entries.find((e) => e.isFile() && e.name.startsWith(safeId));
      if (match) {
        return await fsp.readFile(path.join(fontsDir, match.name));
      }
      return null;
    } catch {
      return null;
    }
  }

  async function deleteFontFile(fontId, fileName) {
    if (mainFolderUnavailable) return;
    return enqueueWrite(async () => {
      if (downgradeLock && !downgradeUnlockedByUser) return;
      const fontsDir = path.join(getMainDir(), 'fonts');
      const safeId = path.basename(String(fontId || ''));
      const manifest = await loadFontManifest();
      const targets = new Set();
      if (fileName) targets.add(path.basename(String(fileName).replace(/[/\\]/g, '_')));
      if (manifest[safeId]) targets.add(path.basename(manifest[safeId]));

      try {
        for (const t of targets) {
          try {
            await fsp.unlink(path.join(fontsDir, t));
          } catch {
            // Ignore absent
          }
        }
        if (manifest[safeId]) {
          delete manifest[safeId];
          await saveFontManifest(manifest);
        }
      } catch {
        // Ignore
      }
      dirtyForBackup = true;
    });
  }

  async function collectMirrorFiles(rootDir) {
    const collected = new Map();
    const walk = async (dir, relBase) => {
      if (!(await exists(dir))) return;
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.endsWith('.tmp') || entry.name.endsWith('.bak')) continue;
        const full = path.join(dir, entry.name);
        const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          await walk(full, rel);
        } else if (entry.isFile()) {
          const stat = await fsp.stat(full);
          collected.set(rel, { full, size: stat.size, mtimeMs: stat.mtimeMs });
        }
      }
    };

    const idxPath = path.join(rootDir, 'scripty-index.json');
    if (await exists(idxPath)) {
      const stat = await fsp.stat(idxPath);
      collected.set('scripty-index.json', {
        full: idxPath,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    }
    await walk(path.join(rootDir, 'templates'), 'templates');
    await walk(path.join(rootDir, 'scripts'), 'scripts');
    await walk(path.join(rootDir, 'media'), 'media');
    await walk(path.join(rootDir, 'fonts'), 'fonts');
    return collected;
  }

  async function runBackupNow() {
    if (mainFolderUnavailable) return null;
    if (!(await checkBackupConnected())) return null;

    await drainWrites();

    const mainDir = getMainDir();
    const backupDir = config.backupFolderPath;
    const latestDir = path.join(backupDir, 'latest');
    const manifestPath = path.join(backupDir, 'backup-manifest.json');
    await fsp.mkdir(latestDir, { recursive: true });

    let prevManifest = { files: {} };
    try {
      const raw = await fsp.readFile(manifestPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.files && typeof parsed.files === 'object') {
        prevManifest = parsed;
      }
    } catch {
      // Fresh backup manifest
    }

    const liveFiles = await collectMirrorFiles(mainDir);
    const nextFilesManifest = {};

    for (const [rel, meta] of liveFiles.entries()) {
      const destPath = path.join(latestDir, ...rel.split('/'));
      const prevEntry = prevManifest.files[rel];
      const destPresent = await exists(destPath);
      if (
        destPresent &&
        prevEntry &&
        prevEntry.size === meta.size &&
        Math.abs((prevEntry.mtimeMs || 0) - meta.mtimeMs) < 2
      ) {
        nextFilesManifest[rel] = prevEntry;
        continue;
      }

      const buf = await fsp.readFile(meta.full);
      const hash = sha256Buffer(buf);
      if (!destPresent || !prevEntry || prevEntry.sha256 !== hash) {
        await writeBinaryAtomic(destPath, buf);
      }
      nextFilesManifest[rel] = {
        size: meta.size,
        mtimeMs: meta.mtimeMs,
        sha256: hash,
      };
    }

    // Soft-delete files removed from main workspace into history/deleted-<YYYY-MM>/
    const monthBucket = new Date().toISOString().slice(0, 7);
    const deletedDir = path.join(backupDir, 'history', `deleted-${monthBucket}`);
    for (const oldRel of Object.keys(prevManifest.files || {})) {
      if (liveFiles.has(oldRel)) continue;
      const oldDest = path.join(latestDir, ...oldRel.split('/'));
      if (await exists(oldDest)) {
        const archivePath = path.join(deletedDir, ...oldRel.split('/'));
        await moveOrCopyFile(oldDest, archivePath);
      }
    }

    const nowIso = new Date().toISOString();
    await writeBinaryAtomic(
      manifestPath,
      JSON.stringify(
        {
          appVersion,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          lastBackupAt: nowIso,
          files: nextFilesManifest,
        },
        null,
        2
      )
    );

    config.lastBackupAt = nowIso;
    await saveConfig();
    dirtyForBackup = false;
    return nowIso;
  }

  async function setBackupFolderPath(folderPath) {
    config.backupFolderPath = folderPath;
    await saveConfig();
    return runBackupNow();
  }

  async function inspectTargetMainFolder(targetFolder) {
    const resolvedTarget = path.resolve(targetFolder);
    const resolvedCurrent = path.resolve(getMainDir());
    if (resolvedTarget === resolvedCurrent) {
      return { sameFolder: true, hasExistingWorkspace: false };
    }

    const targetIndexPath = path.join(resolvedTarget, 'scripty-index.json');
    const targetRes = await tryReadValidatedJsonFile(targetIndexPath, validateWorkspaceIndex);
    const curRes = await loadIndex();

    if (targetRes.status !== 'valid') {
      return {
        sameFolder: false,
        hasExistingWorkspace: false,
        targetPath: resolvedTarget,
        targetName: path.basename(resolvedTarget),
      };
    }

    return {
      sameFolder: false,
      hasExistingWorkspace: true,
      targetPath: resolvedTarget,
      targetName: path.basename(resolvedTarget),
      currentScriptCount: curRes.data?.scripts?.length ?? 0,
      currentUpdatedAt: curRes.data?.updatedAt || null,
      targetScriptCount: targetRes.data.scripts.length,
      targetUpdatedAt: targetRes.data.updatedAt || null,
      targetSchemaVersion: Number(targetRes.data.schemaVersion ?? targetRes.data.version ?? 1),
    };
  }

  async function switchMainFolder(targetFolder, strategy = 'copy-if-empty') {
    const resolvedTarget = path.resolve(targetFolder);
    const resolvedCurrent = path.resolve(getMainDir());
    if (resolvedTarget === resolvedCurrent && !mainFolderUnavailable) {
      return getStatus();
    }

    await drainWrites();
    await fsp.mkdir(resolvedTarget, { recursive: true });

    const targetIndexPath = path.join(resolvedTarget, 'scripty-index.json');
    const targetIdxRes = await tryReadValidatedJsonFile(targetIndexPath, validateWorkspaceIndex);
    const curIdxRes = !mainFolderUnavailable
      ? await loadIndex()
      : { status: 'missing', data: null };

    if (targetIdxRes.status !== 'valid' || strategy === 'replace-target') {
      // Snapshot target folder first if it had an existing workspace
      if (targetIdxRes.status === 'valid') {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        await copyDirFiltered(
          resolvedTarget,
          path.join(resolvedTarget, 'snapshots', `pre-replace-${stamp}`),
          new Set(['snapshots', 'quarantine', '.scripty.lock'])
        );
      }
      if (!mainFolderUnavailable && (await exists(resolvedCurrent))) {
        await copyDirFiltered(
          resolvedCurrent,
          resolvedTarget,
          new Set(['snapshots', 'quarantine', '.scripty.lock'])
        );
      }
    } else if (strategy === 'use-target') {
      if (!mainFolderUnavailable && curIdxRes.data) {
        await createSnapshot('pre-folder-switch');
      }
    } else if (strategy === 'merge-newer' && curIdxRes.data) {
      await createSnapshot('pre-folder-merge');
      const targetIdx = targetIdxRes.data;
      const curIdx = curIdxRes.data;

      const spaceMap = new Map();
      for (const sp of targetIdx.spaces) spaceMap.set(sp.id, sp);
      for (const sp of curIdx.spaces) {
        if (!spaceMap.has(sp.id)) spaceMap.set(sp.id, sp);
      }

      const scriptMetaMap = new Map();
      const targetMetaIds = new Set();
      for (const sc of targetIdx.scripts) {
        scriptMetaMap.set(sc.id, sc);
        targetMetaIds.add(sc.id);
      }
      const winnerFromCurrentIds = [];
      for (const sc of curIdx.scripts) {
        const existing = scriptMetaMap.get(sc.id);
        if (!existing || String(sc.updatedAt || '') > String(existing.updatedAt || '')) {
          scriptMetaMap.set(sc.id, sc);
          winnerFromCurrentIds.push(sc.id);
        }
      }

      // Copy media & fonts cleanly (do not overwrite existing unless missing)
      await copyDirFiltered(path.join(resolvedCurrent, 'media'), path.join(resolvedTarget, 'media'));
      await copyDirFiltered(path.join(resolvedCurrent, 'fonts'), path.join(resolvedTarget, 'fonts'));

      for (const sid of winnerFromCurrentIds) {
        const srcDoc = path.join(resolvedCurrent, 'scripts', `${sid}.json`);
        if (await exists(srcDoc)) {
          await writeBinaryAtomic(
            path.join(resolvedTarget, 'scripts', `${sid}.json`),
            await fsp.readFile(srcDoc)
          );
        }
      }

      // Merge templates
      const targetTplRes = await tryReadValidatedJsonFile(
        path.join(resolvedTarget, 'templates', 'templates.json'),
        validateTemplatesList
      );
      const curTplRes = await loadTemplates();
      const tplMap = new Map();
      for (const t of targetTplRes.data || []) tplMap.set(t.id, t);
      for (const t of curTplRes.data || []) {
        const ex = tplMap.get(t.id);
        if (!ex || String(t.updatedAt || '') > String(ex.updatedAt || '')) {
          tplMap.set(t.id, t);
        }
      }
      await writeJsonAtomic(
        path.join(resolvedTarget, 'templates', 'templates.json'),
        Array.from(tplMap.values()),
        validateTemplatesList
      );

      const mergedIndex = {
        ...targetIdx,
        ...curIdx,
        spaces: Array.from(spaceMap.values()),
        scripts: Array.from(scriptMetaMap.values()),
        media: { ...(targetIdx.media || {}), ...(curIdx.media || {}) },
        settings: {
          ...targetIdx.settings,
          ...curIdx.settings,
          mainFolderName: path.basename(resolvedTarget),
        },
        updatedAt: new Date().toISOString(),
      };
      await writeJsonAtomic(targetIndexPath, mergedIndex, validateWorkspaceIndex);
    }

    await releaseLock();
    config.mainFolderPath = resolvedTarget;
    mainFolderUnavailable = false;
    missingMainFolderPath = null;
    downgradeLock = null;
    downgradeUnlockedByUser = false;
    await saveConfig();
    await acquireLock();
    await migrateWorkspaceIfNeeded();
    return getStatus();
  }

  async function useDefaultFallbackFolder() {
    return switchMainFolder(defaultMainFolder, 'use-target');
  }

  async function importLegacyIdbWorkspace(bundle) {
    if (mainFolderUnavailable) return false;
    if (config.idbImported) return false;

    const idxPath = path.join(getMainDir(), 'scripty-index.json');
    if (await exists(idxPath)) {
      config.idbImported = true;
      await saveConfig();
      return false;
    }

    if (!bundle || !bundle.index || !validateWorkspaceIndex(bundle.index)) {
      config.idbImported = true;
      await saveConfig();
      return false;
    }

    await enqueueWrite(async () => {
      if (Array.isArray(bundle.media)) {
        for (const item of bundle.media) {
          if (!item?.id || !item?.bytes) continue;
          const safeRel = sanitizeRelPath(item.relativePath || item.id) || path.basename(item.id);
          await writeBinaryAtomic(path.join(getMainDir(), 'media', safeRel), Buffer.from(item.bytes));
        }
      }
      if (Array.isArray(bundle.fonts)) {
        const manifest = await loadFontManifest();
        for (const item of bundle.fonts) {
          if (!item?.id || !item?.bytes) continue;
          const safeName = path.basename(String(item.fileName || item.id).replace(/[/\\]/g, '_'));
          await writeBinaryAtomic(path.join(getMainDir(), 'fonts', safeName), Buffer.from(item.bytes));
          manifest[path.basename(item.id)] = safeName;
        }
        await saveFontManifest(manifest);
      }
      if (Array.isArray(bundle.scripts)) {
        for (const sc of bundle.scripts) {
          if (!validateScriptDocument(sc)) continue;
          const sid = path.basename(sc.metadata.id);
          await writeJsonAtomic(
            path.join(getMainDir(), 'scripts', `${sid}.json`),
            sc,
            validateScriptDocument
          );
        }
      }
      if (Array.isArray(bundle.docx)) {
        for (const dx of bundle.docx) {
          if (!dx?.fileName || !dx?.bytes) continue;
          await writeBinaryAtomic(
            path.join(getMainDir(), 'scripts', path.basename(dx.fileName)),
            Buffer.from(dx.bytes)
          );
        }
      }
      if (Array.isArray(bundle.templates) && validateTemplatesList(bundle.templates)) {
        await writeJsonAtomic(
          path.join(getMainDir(), 'templates', 'templates.json'),
          bundle.templates,
          validateTemplatesList
        );
      }
      await writeJsonAtomic(idxPath, bundle.index, validateWorkspaceIndex);
      config.idbImported = true;
      await saveConfig();
      dirtyForBackup = true;
    });

    return true;
  }

  async function unlockDowngradeWithSnapshot() {
    if (!downgradeLock) return getStatus();
    await createSnapshot(`pre-downgrade-v${downgradeLock.detectedSchemaVersion}-on-v${appVersion}`);
    downgradeUnlockedByUser = true;
    return getStatus();
  }

  async function listBackupsAndSnapshots() {
    const snaps = [];
    const mainSnapDir = path.join(getMainDir(), 'snapshots');
    if (!mainFolderUnavailable && (await exists(mainSnapDir))) {
      const entries = await fsp.readdir(mainSnapDir, { withFileTypes: true });
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        try {
          const raw = await fsp.readFile(path.join(mainSnapDir, e.name, 'snapshot-manifest.json'), 'utf8');
          snaps.push({ name: e.name, path: path.join(mainSnapDir, e.name), ...JSON.parse(raw) });
        } catch {
          snaps.push({ name: e.name, path: path.join(mainSnapDir, e.name) });
        }
      }
    }
    return snaps.sort((a, b) => String(b.createdAt || b.name).localeCompare(String(a.createdAt || a.name)));
  }

  async function restoreScriptFromSnapshot(scriptId, snapshotName) {
    const safeId = path.basename(String(scriptId || ''));
    const snapScriptPath = path.join(
      getMainDir(),
      'snapshots',
      path.basename(String(snapshotName || '')),
      'scripts',
      `${safeId}.json`
    );
    const res = await tryReadValidatedJsonFile(snapScriptPath, validateScriptDocument);
    if (res.status !== 'valid') return null;
    await writeJsonAtomic(
      path.join(getMainDir(), 'scripts', `${safeId}.json`),
      res.data,
      validateScriptDocument
    );
    return res.data;
  }

  function consumeNotices() {
    const list = [...recoveryNotices];
    recoveryNotices = [];
    return list;
  }

  async function shutdown() {
    await drainWrites();
    if (dirtyForBackup && (await checkBackupConnected())) {
      try {
        await runBackupNow();
      } catch {
        // Non-fatal on shutdown
      }
    }
    await releaseLock();
  }

  return {
    CURRENT_SCHEMA_VERSION,
    initWorkspace,
    getStatus,
    loadIndex,
    saveIndex,
    loadScript,
    saveScript,
    deleteScript,
    loadTemplates,
    saveTemplates,
    saveMedia,
    loadMedia,
    deleteMedia,
    saveThumbMedia,
    loadThumbMedia,
    saveFontFile,
    loadFontBuffer,
    deleteFontFile,
    runBackupNow,
    setBackupFolderPath,
    inspectTargetMainFolder,
    switchMainFolder,
    useDefaultFallbackFolder,
    importLegacyIdbWorkspace,
    createSnapshot,
    unlockDowngradeWithSnapshot,
    listBackupsAndSnapshots,
    restoreScriptFromSnapshot,
    consumeNotices,
    drainWrites,
    shutdown,
    hasPendingBackup: () => dirtyForBackup,
  };
}

module.exports = {
  createWorkspaceStorage,
  CURRENT_SCHEMA_VERSION,
  validateWorkspaceIndex,
  validateScriptDocument,
  validateTemplatesList,
};
