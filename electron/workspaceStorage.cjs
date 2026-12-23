const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const CURRENT_SCHEMA_VERSION = 3;
const MAX_SNAPSHOTS = 5;
const SCRIPT_CHUNK_SIZE = 150;
let atomicWriteSeq = 0;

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

function validateScriptManifest(value) {
  if (!value || typeof value !== 'object') return false;
  if (!value.metadata || typeof value.metadata !== 'object' || typeof value.metadata.id !== 'string') {
    return false;
  }
  if (!Array.isArray(value.chunkIds)) return false;
  for (const cid of value.chunkIds) {
    if (typeof cid !== 'string' || !cid) return false;
  }
  if (typeof value.blockCount !== 'number' || value.blockCount < 0) return false;
  return true;
}

function validateScriptChunk(value) {
  if (!value || typeof value !== 'object') return false;
  if (typeof value.chunkId !== 'string' || !value.chunkId) return false;
  if (!Array.isArray(value.blocks)) return false;
  for (const blk of value.blocks) {
    if (!blk || typeof blk !== 'object' || typeof blk.id !== 'string' || !blk.id || typeof blk.type !== 'string' || !blk.type) {
      return false;
    }
  }
  return true;
}

function buildScriptToc(blocks, chunkSize = SCRIPT_CHUNK_SIZE) {
  const toc = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const blk = blocks[i];
    if (!blk || typeof blk !== 'object') continue;
    if (
      (typeof blk.type === 'string' && blk.type.startsWith('heading')) ||
      blk.type === 'toggle'
    ) {
      const text = (blk.type === 'toggle' ? blk.label || blk.content : blk.content || '').trim();
      if (!text) continue;
      const chunkIdx = Math.floor(i / chunkSize);
      toc.push({
        id: blk.id,
        type: blk.type,
        text: text.slice(0, 120),
        chunkId: `chk_${String(chunkIdx).padStart(4, '0')}`,
        blockIndex: i,
      });
    }
  }
  return toc;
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
  atomicWriteSeq = (atomicWriteSeq + 1) % Number.MAX_SAFE_INTEGER;
  const rand = crypto.randomBytes(4).toString('hex');
  const tmpPath = `${targetPath}.${process.pid}.${atomicWriteSeq}.${rand}.tmp`;
  let handle;
  let moved = false;
  try {
    handle = await fsp.open(tmpPath, 'w');
    await handle.writeFile(data);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await fsp.rename(tmpPath, targetPath);
    moved = true;
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch {
        // Ignore handle close errors during cleanup
      }
    }
    if (!moved) {
      try {
        await fsp.unlink(tmpPath);
      } catch {
        // Ignore missing temp file cleanup failure
      }
    }
  }
}

function normalizePathKey(targetPath) {
  const resolved = path.resolve(String(targetPath || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isPathWithin(parentDir, childPath) {
  if (!parentDir || !childPath) return false;
  const parent = normalizePathKey(parentDir);
  const child = normalizePathKey(childPath);
  if (parent === child) return true;
  const sep = path.sep;
  const prefix = parent.endsWith(sep) ? parent : `${parent}${sep}`;
  return child.startsWith(prefix);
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

function createWorkspaceStorage({ userDataDir, appVersion, restrictedInstallDirs = [] }) {
  const configPath = path.join(userDataDir, 'workspace-config.json');
  const defaultMainFolder = path.join(userDataDir, 'ScriptyWorkspace');
  const resolvedRestrictedDirs = Array.from(
    new Set(
      (Array.isArray(restrictedInstallDirs) ? restrictedInstallDirs : [])
        .filter((d) => typeof d === 'string' && d.trim())
        .map((d) => path.resolve(d))
    )
  );

  let config = {
    mainFolderPath: defaultMainFolder,
    backupFolderPath: null,
    lastBackupAt: null,
    idbImported: false,
    lastKnownAppVersion: appVersion,
    lastResolvedDark: false,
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
          lastResolvedDark: Boolean(parsed.lastResolvedDark),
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

  async function writeJsonAtomic(filePath, payload, validator, options = {}) {
    if (downgradeLock && !downgradeUnlockedByUser) {
      throw new Error(
        'Workspace is locked in read-only downgrade protection mode. Create a snapshot to unlock.'
      );
    }
    const { compact = false, skipBak = false } = options;
    const stamped = Array.isArray(payload)
      ? payload
      : {
          ...payload,
          schemaVersion: payload.schemaVersion ?? CURRENT_SCHEMA_VERSION,
          writtenByAppVersion: appVersion,
          writtenAt: new Date().toISOString(),
        };
    if (validator && !validator(stamped)) {
      throw new Error(`Invalid JSON schema for ${path.basename(filePath)}`);
    }
    const serialized = compact
      ? JSON.stringify(stamped)
      : JSON.stringify(stamped, null, 2);

    if (!skipBak) {
      const prev = await tryReadValidatedJsonFile(filePath, validator || (() => true));
      if (prev.status === 'valid') {
        await writeBinaryAtomic(`${filePath}.bak`, prev.rawText);
      }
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

  async function copyDirFiltered(srcDir, destDir, skipTopNames = new Set(), options = {}) {
    if (!(await exists(srcDir))) return;
    const { overwriteExisting = true, indexLast = false } = options;
    await fsp.mkdir(destDir, { recursive: true });
    const entries = await fsp.readdir(srcDir, { withFileTypes: true });
    const orderedEntries = indexLast
      ? [
          ...entries.filter((e) => e.name !== 'scripty-index.json'),
          ...entries.filter((e) => e.name === 'scripty-index.json'),
        ]
      : entries;
    for (const entry of orderedEntries) {
      if (skipTopNames.has(entry.name)) continue;
      if (entry.name.endsWith('.tmp')) continue;
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);
      if (entry.isDirectory()) {
        await copyDirFiltered(srcPath, destPath, new Set(), { overwriteExisting, indexLast: false });
      } else if (entry.isFile()) {
        if (!overwriteExisting && (await exists(destPath))) continue;
        const buf = await fsp.readFile(srcPath);
        await writeBinaryAtomic(destPath, buf);
      }
    }
  }

  async function inspectBackupHistory(backupPath) {
    const emptyResult = {
      exists: false,
      hasHistory: false,
      deletedArchiveCount: 0,
      totalArchiveCount: 0,
      fileCount: 0,
      totalBytes: 0,
    };
    if (!backupPath || typeof backupPath !== 'string' || !backupPath.trim()) {
      return emptyResult;
    }
    const historyDir = path.join(path.resolve(backupPath), 'history');
    let rootStat;
    try {
      rootStat = await fsp.stat(historyDir);
    } catch {
      return emptyResult;
    }
    if (!rootStat.isDirectory()) {
      return emptyResult;
    }

    let deletedArchiveCount = 0;
    let totalArchiveCount = 0;
    let fileCount = 0;
    let totalBytes = 0;

    try {
      const topEntries = await fsp.readdir(historyDir, { withFileTypes: true });
      for (const entry of topEntries) {
        if (entry.isDirectory()) {
          totalArchiveCount += 1;
          if (entry.name.startsWith('deleted-')) {
            deletedArchiveCount += 1;
          }
        }
      }

      const walkCount = async (dir) => {
        const entries = await fsp.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.endsWith('.tmp')) continue;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            await walkCount(full);
          } else if (entry.isFile()) {
            const st = await fsp.stat(full);
            fileCount += 1;
            totalBytes += st.size;
          }
        }
      };
      await walkCount(historyDir);
    } catch {
      return emptyResult;
    }

    return {
      exists: true,
      hasHistory: fileCount > 0 || deletedArchiveCount > 0,
      deletedArchiveCount,
      totalArchiveCount,
      fileCount,
      totalBytes,
    };
  }

  async function resolveNonConflictingHistoryPath(destPath) {
    const dir = path.dirname(destPath);
    const ext = path.extname(destPath);
    const base = path.basename(destPath, ext);
    let idx = 1;
    while (idx < 10000) {
      const candidate = path.join(dir, `${base}-prev-${idx}${ext}`);
      if (!(await exists(candidate))) return candidate;
      idx += 1;
    }
    const fallbackRand = crypto.randomBytes(3).toString('hex');
    return path.join(dir, `${base}-prev-${fallbackRand}${ext}`);
  }

  async function copyBackupHistory(oldBackupPath, newBackupPath) {
    if (!oldBackupPath || !newBackupPath) {
      return { copiedFiles: 0, skippedFiles: 0, suffixedFiles: 0 };
    }
    const resolvedOld = path.resolve(oldBackupPath);
    const resolvedNew = path.resolve(newBackupPath);
    if (normalizePathKey(resolvedOld) === normalizePathKey(resolvedNew)) {
      return { copiedFiles: 0, skippedFiles: 0, suffixedFiles: 0 };
    }

    const srcHistoryDir = path.join(resolvedOld, 'history');
    if (!(await exists(srcHistoryDir))) {
      return { copiedFiles: 0, skippedFiles: 0, suffixedFiles: 0 };
    }
    const destHistoryDir = path.join(resolvedNew, 'history');

    let copiedFiles = 0;
    let skippedFiles = 0;
    let suffixedFiles = 0;

    const walkCopy = async (srcDir, destDir) => {
      await fsp.mkdir(destDir, { recursive: true });
      const entries = await fsp.readdir(srcDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.endsWith('.tmp')) continue;
        const srcPath = path.join(srcDir, entry.name);
        const destPath = path.join(destDir, entry.name);
        if (entry.isDirectory()) {
          await walkCopy(srcPath, destPath);
          continue;
        }
        if (!entry.isFile()) continue;

        const srcBuf = await fsp.readFile(srcPath);
        if (!(await exists(destPath))) {
          await writeBinaryAtomic(destPath, srcBuf);
          copiedFiles += 1;
          continue;
        }

        const destBuf = await fsp.readFile(destPath);
        if (sha256Buffer(srcBuf) === sha256Buffer(destBuf)) {
          skippedFiles += 1;
          continue;
        }

        // Preserve any existing/newer destination file intact by writing migrated version with a safe suffix
        const safeDest = await resolveNonConflictingHistoryPath(destPath);
        await writeBinaryAtomic(safeDest, srcBuf);
        suffixedFiles += 1;
      }
    };

    await walkCopy(srcHistoryDir, destHistoryDir);
    return { copiedFiles, skippedFiles, suffixedFiles };
  }

  async function readManifestObject(manifestPath) {
    try {
      const raw = await fsp.readFile(manifestPath, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function validateFolderChoice(targetFolder, role) {
    if (!targetFolder || typeof targetFolder !== 'string' || !targetFolder.trim()) {
      return { valid: false, reason: 'No folder path was selected.' };
    }
    const resolved = path.resolve(targetFolder);
    if (normalizePathKey(resolved) === normalizePathKey(userDataDir)) {
      return {
        valid: false,
        reason:
          'Cannot use Scripty’s internal app data root directly. Please choose a dedicated subfolder or another folder.',
      };
    }
    for (const restricted of resolvedRestrictedDirs) {
      if (isPathWithin(restricted, resolved)) {
        return {
          valid: false,
          reason:
            'Cannot store workspaces or backups inside Scripty’s application installation directory.',
        };
      }
    }
    if (role === 'backup') {
      const mainDir = getMainDir();
      if (isPathWithin(mainDir, resolved) || isPathWithin(resolved, mainDir)) {
        return {
          valid: false,
          reason:
            'Backup Folder cannot be the same as, inside, or a parent of your Main Folder.',
        };
      }
    } else if (role === 'main' && config.backupFolderPath) {
      if (
        isPathWithin(config.backupFolderPath, resolved) ||
        isPathWithin(resolved, config.backupFolderPath)
      ) {
        return {
          valid: false,
          reason:
            'Main Folder cannot be the same as, inside, or a parent of your Backup Folder.',
        };
      }
    }
    return { valid: true, resolved };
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

    const snapPath = await createSnapshot(
      `pre-migration-v${detectedSchema}-to-v${CURRENT_SCHEMA_VERSION}`
    );
    try {
      const scriptsDir = path.join(mainDir, 'scripts');
      if (await exists(scriptsDir)) {
        const entries = await fsp.readdir(scriptsDir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
          const sid = entry.name.slice(0, -'.json'.length);
          const legacyPath = path.join(scriptsDir, entry.name);
          const manifestPath = getScriptManifestPath(sid);
          if (await exists(manifestPath)) continue;

          const legacyRes = await readJsonWithRecovery(legacyPath, validateScriptDocument, {
            backupRelativePath: `scripts/${entry.name}`,
          });
          if (legacyRes.status === 'corrupt' || !legacyRes.data) {
            await quarantineFile(legacyPath);
            continue;
          }
          await writeSegmentedScript(legacyRes.data);
          const verifyManifest = await tryReadValidatedJsonFile(
            manifestPath,
            validateScriptManifest
          );
          if (verifyManifest.status !== 'valid') {
            throw new Error(`Migration verification failed for script ${sid}`);
          }
          for (const cleanupName of [entry.name, `${entry.name}.bak`, `${entry.name}.tmp`]) {
            try {
              await fsp.unlink(path.join(scriptsDir, cleanupName));
            } catch {
              // Ignore missing cleanup file
            }
          }
        }
      }

      const migratedIndex = {
        ...idx,
        version: Math.max(3, Number(idx.version || 3)),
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
          schemaVersion: CURRENT_SCHEMA_VERSION,
        }));
        await writeJsonAtomic(tplPath, cleanedTemplates, validateTemplatesList);
      }
    } catch (err) {
      if (snapPath) {
        const snapIdx = path.join(snapPath, 'scripty-index.json');
        if (await exists(snapIdx)) {
          await writeBinaryAtomic(indexPath, await fsp.readFile(snapIdx));
        }
        const snapScripts = path.join(snapPath, 'scripts');
        if (await exists(snapScripts)) {
          await copyDirFiltered(snapScripts, path.join(mainDir, 'scripts'));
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

  function getScriptDir(scriptId) {
    const safeId = path.basename(String(scriptId || ''));
    return path.join(getMainDir(), 'scripts', safeId);
  }

  function getScriptManifestPath(scriptId) {
    return path.join(getScriptDir(scriptId), 'manifest.json');
  }

  function getScriptChunkPath(scriptId, chunkId) {
    const safeChunk = path.basename(String(chunkId || ''));
    return path.join(getScriptDir(scriptId), 'chunks', `${safeChunk}.json`);
  }

  function getScriptOpLogPath(scriptId) {
    return path.join(getScriptDir(scriptId), 'oplog.ndjson');
  }

  async function readScriptOpLog(scriptId) {
    const opPath = getScriptOpLogPath(scriptId);
    try {
      const raw = await fsp.readFile(opPath, 'utf8');
      if (!raw.trim()) return [];
      const entries = [];
      for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object') entries.push(parsed);
        } catch {
          // Ignore partial trailing line from abrupt power loss
        }
      }
      return entries;
    } catch {
      return [];
    }
  }

  async function clearScriptOpLog(scriptId) {
    try {
      await fsp.unlink(getScriptOpLogPath(scriptId));
    } catch {
      // Ignore if absent
    }
  }

  async function appendScriptOpLog(scriptId, entry) {
    if (mainFolderUnavailable) return false;
    if (downgradeLock && !downgradeUnlockedByUser) return false;
    const opPath = getScriptOpLogPath(scriptId);
    await fsp.mkdir(path.dirname(opPath), { recursive: true });
    await fsp.appendFile(opPath, `${JSON.stringify({ ...entry, ts: Date.now() })}\n`, 'utf8');
    dirtyForBackup = true;
    return true;
  }

  async function writeSegmentedScript(doc, existingManifest = null) {
    const safeId = path.basename(String(doc?.metadata?.id || ''));
    const blocks = Array.isArray(doc.blocks) ? doc.blocks : [];
    const scriptDir = getScriptDir(safeId);
    const chunksDir = path.join(scriptDir, 'chunks');
    await fsp.mkdir(chunksDir, { recursive: true });

    const manifestPath = getScriptManifestPath(safeId);
    let prevManifest = existingManifest;
    if (!prevManifest) {
      const mRes = await tryReadValidatedJsonFile(manifestPath, validateScriptManifest);
      if (mRes.status === 'valid') prevManifest = mRes.data;
    }

    const totalChunks = Math.max(1, Math.ceil(blocks.length / SCRIPT_CHUNK_SIZE));
    const chunkIds = [];
    const chunkHashes = {};

    for (let cIdx = 0; cIdx < totalChunks; cIdx += 1) {
      const chunkId = `chk_${String(cIdx).padStart(4, '0')}`;
      chunkIds.push(chunkId);
      const start = cIdx * SCRIPT_CHUNK_SIZE;
      const chunkBlocks = blocks.slice(start, start + SCRIPT_CHUNK_SIZE);
      const chunkPayload = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        chunkId,
        blocks: chunkBlocks,
      };
      const serialized = JSON.stringify(chunkPayload);
      const buf = Buffer.from(serialized, 'utf8');
      const hash = sha256Buffer(buf);
      chunkHashes[chunkId] = hash;

      const chunkPath = getScriptChunkPath(safeId, chunkId);
      const unchanged =
        prevManifest?.chunkHashes?.[chunkId] === hash && (await exists(chunkPath));
      if (!unchanged) {
        await writeBinaryAtomic(chunkPath, buf);
      }
    }

    // Prune trailing chunks if document shrank
    try {
      const existingEntries = await fsp.readdir(chunksDir, { withFileTypes: true });
      const activeSet = new Set(chunkIds.map((id) => `${id}.json`));
      for (const e of existingEntries) {
        if (e.isFile() && e.name.endsWith('.json') && !activeSet.has(e.name)) {
          await fsp.unlink(path.join(chunksDir, e.name));
        }
      }
    } catch {
      // Ignore cleanup errors
    }

    const manifestPayload = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      metadata: doc.metadata,
      chunkSize: SCRIPT_CHUNK_SIZE,
      chunkIds,
      chunkHashes,
      blockCount: blocks.length,
      toc: buildScriptToc(blocks, SCRIPT_CHUNK_SIZE),
    };
    await writeJsonAtomic(manifestPath, manifestPayload, validateScriptManifest, { compact: true });
    await clearScriptOpLog(safeId);
  }

  async function saveScriptDelta(delta) {
    if (mainFolderUnavailable) {
      throw new Error('Main folder is currently unavailable.');
    }
    return enqueueWrite(async () => {
      if (downgradeLock && !downgradeUnlockedByUser) {
        throw new Error('Workspace is in read-only downgrade protection mode.');
      }
      const safeId = path.basename(String(delta?.scriptId || delta?.metadata?.id || ''));
      const manifestPath = getScriptManifestPath(safeId);
      const prevRes = await tryReadValidatedJsonFile(manifestPath, validateScriptManifest);
      if (prevRes.status !== 'valid') {
        return { fallbackRequired: true };
      }
      const prevManifest = prevRes.data;
      const chunksDir = path.join(getScriptDir(safeId), 'chunks');
      await fsp.mkdir(chunksDir, { recursive: true });

      const nextHashes = { ...(prevManifest.chunkHashes || {}) };
      for (const dirty of delta.dirtyChunks || []) {
        const chunkId = path.basename(String(dirty.chunkId || ''));
        if (!chunkId || !Array.isArray(dirty.blocks)) continue;
        const payload = {
          schemaVersion: CURRENT_SCHEMA_VERSION,
          chunkId,
          blocks: dirty.blocks,
        };
        if (!validateScriptChunk(payload)) {
          throw new Error(`Invalid script chunk payload: ${chunkId}`);
        }
        const serialized = JSON.stringify(payload);
        const buf = Buffer.from(serialized, 'utf8');
        const hash = sha256Buffer(buf);
        if (nextHashes[chunkId] !== hash || !(await exists(getScriptChunkPath(safeId, chunkId)))) {
          await writeBinaryAtomic(getScriptChunkPath(safeId, chunkId), buf);
          nextHashes[chunkId] = hash;
        }
      }

      const nextChunkIds = Array.isArray(delta.chunkIds) ? delta.chunkIds : prevManifest.chunkIds;
      const activeSet = new Set(nextChunkIds.map((id) => `${id}.json`));
      for (const oldId of Object.keys(nextHashes)) {
        if (!nextChunkIds.includes(oldId)) {
          delete nextHashes[oldId];
        }
      }
      try {
        const existingEntries = await fsp.readdir(chunksDir, { withFileTypes: true });
        for (const e of existingEntries) {
          if (e.isFile() && e.name.endsWith('.json') && !activeSet.has(e.name)) {
            await fsp.unlink(path.join(chunksDir, e.name));
          }
        }
      } catch {
        // Ignore
      }

      const nextManifest = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        metadata: delta.metadata,
        chunkSize: prevManifest.chunkSize || SCRIPT_CHUNK_SIZE,
        chunkIds: nextChunkIds,
        chunkHashes: nextHashes,
        blockCount:
          typeof delta.blockCount === 'number' ? delta.blockCount : prevManifest.blockCount,
        toc: Array.isArray(delta.toc) ? delta.toc : prevManifest.toc || [],
      };
      await writeJsonAtomic(manifestPath, nextManifest, validateScriptManifest, { compact: true });
      await clearScriptOpLog(safeId);
      dirtyForBackup = true;
      return { fallbackRequired: false };
    });
  }

  function applyOpLogToChunkMap(opEntries, chunkMap, manifestObj) {
    let updatedMeta = manifestObj?.metadata;
    let updatedChunkIds = manifestObj?.chunkIds ? [...manifestObj.chunkIds] : null;
    for (const op of opEntries) {
      if (op.metadata && typeof op.metadata === 'object') {
        updatedMeta = op.metadata;
      }
      if (Array.isArray(op.chunkIds)) {
        updatedChunkIds = op.chunkIds;
      }
      if (Array.isArray(op.dirtyChunks)) {
        for (const dc of op.dirtyChunks) {
          if (dc && typeof dc.chunkId === 'string' && Array.isArray(dc.blocks)) {
            chunkMap.set(dc.chunkId, dc.blocks);
          }
        }
      }
    }
    return { updatedMeta, updatedChunkIds };
  }

  async function loadScriptChunks(scriptId, chunkIds) {
    if (mainFolderUnavailable) return {};
    const safeId = path.basename(String(scriptId || ''));
    const opEntries = await readScriptOpLog(safeId);
    const opChunkOverride = new Map();
    if (opEntries.length > 0) {
      applyOpLogToChunkMap(opEntries, opChunkOverride, null);
    }

    const out = {};
    for (const rawCid of chunkIds || []) {
      const cid = path.basename(String(rawCid || ''));
      if (!cid) continue;
      if (opChunkOverride.has(cid)) {
        out[cid] = opChunkOverride.get(cid);
        continue;
      }
      const chunkPath = getScriptChunkPath(safeId, cid);
      const res = await readJsonWithRecovery(chunkPath, validateScriptChunk, {
        backupRelativePath: `scripts/${safeId}/chunks/${cid}.json`,
      });
      if (res.data && Array.isArray(res.data.blocks)) {
        out[cid] = res.data.blocks;
      }
    }
    return out;
  }

  async function loadScriptHead(scriptId, initialChunkCount = 2) {
    if (mainFolderUnavailable) return { status: 'unavailable', data: null };
    const safeId = path.basename(String(scriptId || ''));
    const manifestPath = getScriptManifestPath(safeId);
    if (await exists(manifestPath)) {
      const mRes = await readJsonWithRecovery(manifestPath, validateScriptManifest, {
        backupRelativePath: `scripts/${safeId}/manifest.json`,
      });
      if (mRes.status === 'corrupt' || !mRes.data) {
        return {
          status: mRes.status,
          data: null,
          error: mRes.error,
          quarantinePath: mRes.quarantinePath,
        };
      }
      const manifest = mRes.data;
      const opEntries = await readScriptOpLog(safeId);
      const chunkMap = new Map();
      const { updatedMeta, updatedChunkIds } = applyOpLogToChunkMap(opEntries, chunkMap, manifest);
      const effectiveChunkIds = updatedChunkIds || manifest.chunkIds;
      const headIds = effectiveChunkIds.slice(0, Math.max(1, initialChunkCount));
      const initialBlocks = [];

      for (const cid of headIds) {
        if (chunkMap.has(cid)) {
          initialBlocks.push(...chunkMap.get(cid));
          continue;
        }
        const cRes = await readJsonWithRecovery(
          getScriptChunkPath(safeId, cid),
          validateScriptChunk,
          { backupRelativePath: `scripts/${safeId}/chunks/${cid}.json` }
        );
        if (cRes.status === 'corrupt' || !cRes.data) {
          return {
            status: 'corrupt',
            data: null,
            error: cRes.error || `Corrupt chunk ${cid}`,
            quarantinePath: cRes.quarantinePath,
          };
        }
        initialBlocks.push(...cRes.data.blocks);
      }

      return {
        status: mRes.status,
        recoveredFrom: mRes.recoveredFrom,
        quarantinePath: mRes.quarantinePath,
        data: {
          isSegmented: true,
          metadata: updatedMeta || manifest.metadata,
          blocks: initialBlocks,
          chunkIds: effectiveChunkIds,
          loadedChunkIds: headIds,
          chunkSize: manifest.chunkSize || SCRIPT_CHUNK_SIZE,
          blockCount: manifest.blockCount,
          toc: manifest.toc || [],
        },
      };
    }

    // Dual-read fallback for legacy single-file scripts/<id>.json
    const legacyPath = path.join(getMainDir(), 'scripts', `${safeId}.json`);
    const legRes = await readJsonWithRecovery(legacyPath, validateScriptDocument, {
      backupRelativePath: `scripts/${safeId}.json`,
    });
    if (!legRes.data) return legRes;
    return {
      status: legRes.status,
      recoveredFrom: legRes.recoveredFrom,
      quarantinePath: legRes.quarantinePath,
      data: {
        isSegmented: false,
        metadata: legRes.data.metadata,
        blocks: legRes.data.blocks,
        chunkIds: [],
        loadedChunkIds: [],
        chunkSize: SCRIPT_CHUNK_SIZE,
        blockCount: legRes.data.blocks.length,
        toc: [],
      },
    };
  }

  async function loadScript(scriptId) {
    if (mainFolderUnavailable) return { status: 'unavailable', data: null };
    const safeId = path.basename(String(scriptId || ''));
    const manifestPath = getScriptManifestPath(safeId);
    if (await exists(manifestPath)) {
      const mRes = await readJsonWithRecovery(manifestPath, validateScriptManifest, {
        backupRelativePath: `scripts/${safeId}/manifest.json`,
      });
      if (mRes.status === 'corrupt' || !mRes.data) {
        return {
          status: mRes.status,
          data: null,
          error: mRes.error,
          quarantinePath: mRes.quarantinePath,
        };
      }
      const manifest = mRes.data;
      const opEntries = await readScriptOpLog(safeId);
      const chunkMap = new Map();
      const { updatedMeta, updatedChunkIds } = applyOpLogToChunkMap(opEntries, chunkMap, manifest);
      const effectiveChunkIds = updatedChunkIds || manifest.chunkIds;
      const allBlocks = [];

      for (const cid of effectiveChunkIds) {
        if (chunkMap.has(cid)) {
          allBlocks.push(...chunkMap.get(cid));
          continue;
        }
        const cRes = await readJsonWithRecovery(
          getScriptChunkPath(safeId, cid),
          validateScriptChunk,
          { backupRelativePath: `scripts/${safeId}/chunks/${cid}.json` }
        );
        if (cRes.status === 'corrupt' || !cRes.data) {
          return {
            status: 'corrupt',
            data: null,
            error: cRes.error || `Corrupt chunk ${cid}`,
            quarantinePath: cRes.quarantinePath,
          };
        }
        allBlocks.push(...cRes.data.blocks);
      }

      return {
        status: mRes.status,
        recoveredFrom: mRes.recoveredFrom,
        quarantinePath: mRes.quarantinePath,
        data: {
          metadata: updatedMeta || manifest.metadata,
          blocks: allBlocks,
        },
      };
    }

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
      await writeSegmentedScript(doc);
      // Clean up legacy single-file copy once segmented directory is durably written
      for (const legacyFile of [`${safeId}.json`, `${safeId}.json.bak`, `${safeId}.json.tmp`]) {
        try {
          await fsp.unlink(path.join(scriptsDir, legacyFile));
        } catch {
          // Ignore missing
        }
      }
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
      try {
        await fsp.rm(getScriptDir(safeId), { recursive: true, force: true });
      } catch {
        // Ignore missing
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

  async function loadMediaManifest() {
    const manifestPath = path.join(getMainDir(), 'media', 'media-manifest.json');
    try {
      const raw = await fsp.readFile(manifestPath, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  async function saveMediaManifest(manifest) {
    const manifestPath = path.join(getMainDir(), 'media', 'media-manifest.json');
    await writeBinaryAtomic(manifestPath, JSON.stringify(manifest));
  }

  async function detectMimeFromFileHeader(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.mp3') return 'audio/mpeg';
    if (ext === '.wav') return 'audio/wav';
    if (ext === '.ogg') return 'audio/ogg';
    if (ext === '.m4a') return 'audio/mp4';
    if (ext === '.flac') return 'audio/flac';
    if (ext === '.webm') return 'audio/webm';
    if (ext === '.mp4') return 'video/mp4';
    if (ext === '.svg') return 'image/svg+xml';

    let handle = null;
    try {
      handle = await fsp.open(filePath, 'r');
      const buf = Buffer.alloc(16);
      const { bytesRead } = await handle.read(buf, 0, 16, 0);
      if (
        bytesRead >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      ) {
        return 'image/webp';
      }
      if (bytesRead >= 4 && buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
      if (bytesRead >= 3 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
      if (bytesRead >= 4 && buf.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
      if (bytesRead >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS') return 'audio/ogg';
      if (bytesRead >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') return 'audio/wav';
      if (bytesRead >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3') return 'audio/mpeg';
    } catch {
      // Fallback below
    } finally {
      await handle?.close();
    }
    if (ext === '.webp') return 'image/webp';
    if (ext === '.png') return 'image/png';
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.gif') return 'image/gif';
    return 'application/octet-stream';
  }

  async function resolveOriginalMediaPath(mediaId) {
    if (mainFolderUnavailable) return null;
    const safeId = path.basename(String(mediaId || ''));
    if (!safeId) return null;
    const mediaDir = path.join(getMainDir(), 'media');

    const manifest = await loadMediaManifest();
    const mapped = manifest[safeId];
    if (mapped) {
      const candidate = path.join(mediaDir, path.basename(mapped));
      if (await exists(candidate)) return candidate;
    }

    const direct = path.join(mediaDir, safeId);
    if (await exists(direct)) {
      return direct;
    }

    try {
      const entries = await fsp.readdir(mediaDir, { withFileTypes: true });
      const match = entries.find(
        (e) =>
          e.isFile() &&
          e.name !== 'media-manifest.json' &&
          (e.name === safeId || e.name.startsWith(`${safeId}.`))
      );
      if (match) {
        manifest[safeId] = match.name;
        try {
          await saveMediaManifest(manifest);
        } catch {
          // Non-fatal cache update
        }
        return path.join(mediaDir, match.name);
      }
    } catch {
      return null;
    }
    return null;
  }

  async function resolveMediaFile(kind, mediaId) {
    if (mainFolderUnavailable) return null;
    const safeId = path.basename(String(mediaId || ''));
    if (!safeId) return null;
    const mediaDir = path.join(getMainDir(), 'media');

    let targetPath = null;
    if (kind === 'thumb') {
      const thumbPath = path.join(mediaDir, 'thumbs', `${safeId}.webp`);
      if (await exists(thumbPath)) targetPath = thumbPath;
    } else if (kind === 'display') {
      const dispPath = path.join(mediaDir, 'display', `${safeId}.webp`);
      if (await exists(dispPath)) targetPath = dispPath;
      else {
        const thumbPath = path.join(mediaDir, 'thumbs', `${safeId}.webp`);
        // Prefer original over small poster thumb for inline viewing if display derivative is absent
        targetPath = (await resolveOriginalMediaPath(safeId)) || ((await exists(thumbPath)) ? thumbPath : null);
      }
    }

    if (!targetPath) {
      targetPath = await resolveOriginalMediaPath(safeId);
    }
    if (!targetPath) return null;

    try {
      const stat = await fsp.stat(targetPath);
      if (!stat.isFile()) return null;
      const mime = await detectMimeFromFileHeader(targetPath);
      return { filePath: targetPath, size: stat.size, mime };
    } catch {
      return null;
    }
  }

  async function saveMedia(mediaId, bytes, relativePath) {
    if (mainFolderUnavailable) {
      throw new Error('Main folder is currently unavailable.');
    }
    return enqueueWrite(async () => {
      if (downgradeLock && !downgradeUnlockedByUser) {
        throw new Error('Workspace is in read-only downgrade protection mode.');
      }
      const safeId = path.basename(String(mediaId || ''));
      const safeRel = sanitizeRelPath(String(relativePath || '').replace(/^media\//i, '')) || safeId;
      const targetPath = path.join(getMainDir(), 'media', safeRel);
      await writeBinaryAtomic(targetPath, Buffer.from(bytes));
      if (safeId && path.dirname(safeRel) === '.') {
        const manifest = await loadMediaManifest();
        manifest[safeId] = path.basename(safeRel);
        await saveMediaManifest(manifest);
      }
      dirtyForBackup = true;
    });
  }

  async function loadMedia(mediaId) {
    const targetPath = await resolveOriginalMediaPath(mediaId);
    if (!targetPath) return null;
    try {
      return await fsp.readFile(targetPath);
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
        const manifest = await loadMediaManifest();
        if (manifest[safeId]) {
          try {
            await fsp.unlink(path.join(mediaDir, path.basename(manifest[safeId])));
          } catch {
            // Ignore missing
          }
          delete manifest[safeId];
          await saveMediaManifest(manifest);
        }
        const entries = await fsp.readdir(mediaDir, { withFileTypes: true });
        for (const e of entries) {
          if (e.isFile() && e.name !== 'media-manifest.json' && (e.name === safeId || e.name.startsWith(`${safeId}.`))) {
            await fsp.unlink(path.join(mediaDir, e.name));
          }
        }
        for (const subDirName of ['thumbs', 'display']) {
          const subDir = path.join(mediaDir, subDirName);
          if (await exists(subDir)) {
            const sEntries = await fsp.readdir(subDir, { withFileTypes: true });
            for (const e of sEntries) {
              if (e.isFile() && (e.name === safeId || e.name.startsWith(`${safeId}.`))) {
                await fsp.unlink(path.join(subDir, e.name));
              }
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

  async function saveDisplayMedia(mediaId, bytes) {
    if (mainFolderUnavailable) return;
    const safeId = path.basename(String(mediaId || ''));
    if (!safeId) return;
    return enqueueWrite(async () => {
      if (downgradeLock && !downgradeUnlockedByUser) return;
      const displayPath = path.join(getMainDir(), 'media', 'display', `${safeId}.webp`);
      await writeBinaryAtomic(displayPath, Buffer.from(bytes));
      dirtyForBackup = true;
    });
  }

  async function loadDisplayMedia(mediaId) {
    if (mainFolderUnavailable) return null;
    const safeId = path.basename(String(mediaId || ''));
    if (!safeId) return null;
    const displayPath = path.join(getMainDir(), 'media', 'display', `${safeId}.webp`);
    try {
      return await fsp.readFile(displayPath);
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

    const prevOwner =
      typeof prevManifest.mainFolderPath === 'string' && prevManifest.mainFolderPath.trim()
        ? prevManifest.mainFolderPath
        : null;
    if (
      prevOwner &&
      normalizePathKey(prevOwner) !== normalizePathKey(mainDir) &&
      Object.keys(prevManifest.files || {}).length > 0
    ) {
      pushNotice(
        `Skipped backup to "${path.basename(backupDir)}" because it belongs to a different workspace (${path.basename(prevOwner)}). Select a dedicated Backup Folder in Settings.`
      );
      return null;
    }

    await fsp.mkdir(latestDir, { recursive: true });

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
          mainFolderPath: path.resolve(mainDir),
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

  async function resolveEffectiveBackupDir(resolvedBackupTarget) {
    const manifestPath = path.join(resolvedBackupTarget, 'backup-manifest.json');
    const existingManifest = await readManifestObject(manifestPath);
    const existingOwner =
      typeof existingManifest.mainFolderPath === 'string' && existingManifest.mainFolderPath.trim()
        ? existingManifest.mainFolderPath
        : null;
    const existingFilesCount =
      existingManifest.files && typeof existingManifest.files === 'object'
        ? Object.keys(existingManifest.files).length
        : 0;

    if (
      existingOwner &&
      existingFilesCount > 0 &&
      normalizePathKey(existingOwner) !== normalizePathKey(getMainDir())
    ) {
      const slug =
        (path.basename(getMainDir()) || 'workspace')
          .replace(/[^a-zA-Z0-9_-]/g, '-')
          .replace(/-+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 32) || 'workspace';
      const shortHash = crypto
        .createHash('sha1')
        .update(normalizePathKey(getMainDir()))
        .digest('hex')
        .slice(0, 8);
      return {
        effectiveBackupDir: path.join(resolvedBackupTarget, `ScriptyBackup-${slug}-${shortHash}`),
        willIsolate: true,
        existingOwner,
      };
    }

    return {
      effectiveBackupDir: resolvedBackupTarget,
      willIsolate: false,
      existingOwner: null,
    };
  }

  async function inspectTargetBackupFolder(folderPath) {
    const check = validateFolderChoice(folderPath, 'backup');
    if (!check.valid) {
      pushNotice(check.reason);
      return {
        sameFolder: false,
        invalidReason: check.reason,
      };
    }

    const { effectiveBackupDir, willIsolate, existingOwner } = await resolveEffectiveBackupDir(
      check.resolved
    );
    const previousBackupPath = config.backupFolderPath ? path.resolve(config.backupFolderPath) : null;
    const sameFolder = Boolean(
      previousBackupPath && normalizePathKey(previousBackupPath) === normalizePathKey(effectiveBackupDir)
    );

    const oldHistory =
      previousBackupPath && !sameFolder
        ? await inspectBackupHistory(previousBackupPath)
        : {
            exists: false,
            hasHistory: false,
            deletedArchiveCount: 0,
            totalArchiveCount: 0,
            fileCount: 0,
            totalBytes: 0,
          };

    return {
      sameFolder,
      targetPath: check.resolved,
      targetName: path.basename(check.resolved),
      effectiveTargetPath: effectiveBackupDir,
      effectiveTargetName: path.basename(effectiveBackupDir),
      willIsolate,
      existingWorkspaceOwner: existingOwner ? path.basename(existingOwner) : undefined,
      oldBackupPath: previousBackupPath,
      oldBackupName: previousBackupPath ? path.basename(previousBackupPath) : undefined,
      oldHistory,
    };
  }

  async function switchBackupFolder(folderPath, options = {}) {
    const copyHistory = Boolean(options && options.copyHistory);
    const check = validateFolderChoice(folderPath, 'backup');
    if (!check.valid) {
      pushNotice(check.reason);
      return {
        ok: false,
        error: check.reason,
        status: getStatus(),
      };
    }
    if (mainFolderUnavailable) {
      const reason = 'Cannot set a Backup Folder while Main Folder is unavailable.';
      pushNotice(reason);
      return { ok: false, error: reason, status: getStatus() };
    }

    const { effectiveBackupDir, willIsolate, existingOwner } = await resolveEffectiveBackupDir(
      check.resolved
    );
    const previousBackupDir = config.backupFolderPath;

    try {
      await fsp.mkdir(effectiveBackupDir, { recursive: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        error: `Could not access the selected Backup Folder: ${message}`,
        status: getStatus(),
      };
    }

    let historyCopyResult = null;
    if (
      copyHistory &&
      previousBackupDir &&
      normalizePathKey(previousBackupDir) !== normalizePathKey(effectiveBackupDir)
    ) {
      try {
        historyCopyResult = await copyBackupHistory(previousBackupDir, effectiveBackupDir);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          error: `Could not copy backup history: ${message}. Your previous Backup Folder remains active and untouched.`,
          status: getStatus(),
        };
      }
    }

    if (willIsolate && existingOwner) {
      pushNotice(
        `Selected folder already held backups for "${path.basename(existingOwner)}". Created isolated backup folder "${path.basename(effectiveBackupDir)}" so prior backups stay untouched.`
      );
    }

    config.backupFolderPath = effectiveBackupDir;
    let backupTs = null;
    try {
      await saveConfig();
      backupTs = await runBackupNow();
    } catch (err) {
      config.backupFolderPath = previousBackupDir;
      try {
        await saveConfig();
      } catch {
        // Ignore rollback save failure
      }
      const message = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        error: `Failed to back up into the selected folder: ${message}. Restored your previous Backup Folder.`,
        status: getStatus(),
      };
    }

    if (!backupTs) {
      config.backupFolderPath = previousBackupDir;
      try {
        await saveConfig();
      } catch {
        // Ignore rollback save failure
      }
      return {
        ok: false,
        error: 'Backup could not be completed in the selected folder. Previous Backup Folder was restored.',
        status: getStatus(),
      };
    }

    return {
      ok: true,
      status: getStatus(),
      lastBackupAt: backupTs,
      historyCopyResult,
    };
  }

  async function setBackupFolderPath(folderPath, options = {}) {
    const res = await switchBackupFolder(folderPath, options);
    return res.ok ? res.lastBackupAt : null;
  }

  async function inspectTargetMainFolder(targetFolder) {
    const check = validateFolderChoice(targetFolder, 'main');
    if (!check.valid) {
      pushNotice(check.reason);
      return {
        sameFolder: false,
        hasExistingWorkspace: false,
        invalidReason: check.reason,
      };
    }

    const resolvedTarget = check.resolved;
    const resolvedCurrent = path.resolve(getMainDir());
    if (normalizePathKey(resolvedTarget) === normalizePathKey(resolvedCurrent)) {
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
      hasActiveBackup: Boolean(config.backupFolderPath),
      activeBackupFolderName: config.backupFolderPath
        ? path.basename(config.backupFolderPath)
        : undefined,
    };
  }

  async function updateBackupManifestOwner(newMainDir) {
    if (!config.backupFolderPath) return;
    const manifestPath = path.join(config.backupFolderPath, 'backup-manifest.json');
    if (!(await exists(manifestPath))) return;
    const parsed = await readManifestObject(manifestPath);
    if (!parsed || !parsed.files || typeof parsed.files !== 'object') return;
    parsed.mainFolderPath = path.resolve(newMainDir);
    await writeBinaryAtomic(manifestPath, JSON.stringify(parsed, null, 2));
  }

  async function switchMainFolder(targetFolder, strategy = 'copy-if-empty') {
    const check = validateFolderChoice(targetFolder, 'main');
    if (!check.valid) {
      pushNotice(check.reason);
      return getStatus();
    }

    const resolvedTarget = check.resolved;
    const resolvedCurrent = path.resolve(getMainDir());
    if (normalizePathKey(resolvedTarget) === normalizePathKey(resolvedCurrent) && !mainFolderUnavailable) {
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
          new Set(['snapshots', 'quarantine', '.scripty.lock']),
          { indexLast: true }
        );
      }
      if (!mainFolderUnavailable) {
        await updateBackupManifestOwner(resolvedTarget);
      }
    } else if (strategy === 'use-target') {
      if (!mainFolderUnavailable && curIdxRes.data) {
        await createSnapshot('pre-folder-switch');
      }
      if (config.backupFolderPath) {
        const prevBackupDir = config.backupFolderPath;
        const prevBackupName = path.basename(prevBackupDir);
        const manifestObj = await readManifestObject(path.join(prevBackupDir, 'backup-manifest.json'));
        const prevOwner =
          typeof manifestObj.mainFolderPath === 'string' && manifestObj.mainFolderPath.trim()
            ? manifestObj.mainFolderPath
            : null;
        if (
          dirtyForBackup &&
          !mainFolderUnavailable &&
          (await checkBackupConnected()) &&
          (!prevOwner || normalizePathKey(prevOwner) === normalizePathKey(resolvedCurrent))
        ) {
          try {
            await runBackupNow();
          } catch {
            // Non-fatal final backup flush before switching workspaces
          }
        }
        if (!prevOwner || normalizePathKey(prevOwner) !== normalizePathKey(resolvedTarget)) {
          config.backupFolderPath = null;
          config.lastBackupAt = null;
          dirtyForBackup = false;
          pushNotice(
            `Switched to "${path.basename(resolvedTarget)}". Detached previous Backup Folder "${prevBackupName}" so your prior workspace backups stay intact.`
          );
        }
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

      // Copy media & fonts without overwriting existing files or clobbering target manifests
      await copyDirFiltered(
        path.join(resolvedCurrent, 'media'),
        path.join(resolvedTarget, 'media'),
        new Set(['media-manifest.json']),
        { overwriteExisting: false }
      );
      await copyDirFiltered(
        path.join(resolvedCurrent, 'fonts'),
        path.join(resolvedTarget, 'fonts'),
        new Set(['font-manifest.json']),
        { overwriteExisting: false }
      );

      const mergedMediaManifest = {
        ...(await readManifestObject(path.join(resolvedCurrent, 'media', 'media-manifest.json'))),
        ...(await readManifestObject(path.join(resolvedTarget, 'media', 'media-manifest.json'))),
      };
      if (Object.keys(mergedMediaManifest).length > 0) {
        await writeBinaryAtomic(
          path.join(resolvedTarget, 'media', 'media-manifest.json'),
          JSON.stringify(mergedMediaManifest, null, 2)
        );
      }

      const mergedFontManifest = {
        ...(await readManifestObject(path.join(resolvedCurrent, 'fonts', 'font-manifest.json'))),
        ...(await readManifestObject(path.join(resolvedTarget, 'fonts', 'font-manifest.json'))),
      };
      if (Object.keys(mergedFontManifest).length > 0) {
        await writeBinaryAtomic(
          path.join(resolvedTarget, 'fonts', 'font-manifest.json'),
          JSON.stringify(mergedFontManifest, null, 2)
        );
      }

      for (const sid of winnerFromCurrentIds) {
        const srcSegmentedDir = path.join(resolvedCurrent, 'scripts', sid);
        const srcDoc = path.join(resolvedCurrent, 'scripts', `${sid}.json`);
        if (await exists(path.join(srcSegmentedDir, 'manifest.json'))) {
          await copyDirFiltered(srcSegmentedDir, path.join(resolvedTarget, 'scripts', sid));
        } else if (await exists(srcDoc)) {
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
      await updateBackupManifestOwner(resolvedTarget);
      dirtyForBackup = true;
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
          await writeSegmentedScript(sc);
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
    const snapScriptsDir = path.join(
      getMainDir(),
      'snapshots',
      path.basename(String(snapshotName || '')),
      'scripts'
    );
    const snapSegDir = path.join(snapScriptsDir, safeId);
    const snapManifestPath = path.join(snapSegDir, 'manifest.json');
    if (await exists(snapManifestPath)) {
      const mRes = await tryReadValidatedJsonFile(snapManifestPath, validateScriptManifest);
      if (mRes.status !== 'valid' || !mRes.data) return null;
      const blocks = [];
      for (const cid of mRes.data.chunkIds) {
        const cRes = await tryReadValidatedJsonFile(
          path.join(snapSegDir, 'chunks', `${path.basename(cid)}.json`),
          validateScriptChunk
        );
        if (cRes.status !== 'valid' || !cRes.data) return null;
        blocks.push(...cRes.data.blocks);
      }
      const restored = { metadata: mRes.data.metadata, blocks };
      await writeSegmentedScript(restored);
      return restored;
    }

    const snapScriptPath = path.join(snapScriptsDir, `${safeId}.json`);
    const res = await tryReadValidatedJsonFile(snapScriptPath, validateScriptDocument);
    if (res.status !== 'valid' || !res.data) return null;
    await writeSegmentedScript(res.data);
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

  async function setThemeHint(isDark) {
    const nextVal = Boolean(isDark);
    if (config.lastResolvedDark === nextVal) return nextVal;
    config.lastResolvedDark = nextVal;
    try {
      await saveConfig();
    } catch {
      // Non-fatal
    }
    return nextVal;
  }

  return {
    CURRENT_SCHEMA_VERSION,
    SCRIPT_CHUNK_SIZE,
    initWorkspace,
    setThemeHint,
    getStatus,
    loadIndex,
    saveIndex,
    loadScript,
    loadScriptHead,
    loadScriptChunks,
    saveScript,
    saveScriptDelta,
    appendScriptOpLog,
    deleteScript,
    loadTemplates,
    saveTemplates,
    saveMedia,
    loadMedia,
    resolveMediaFile,
    deleteMedia,
    saveThumbMedia,
    loadThumbMedia,
    saveDisplayMedia,
    loadDisplayMedia,
    saveFontFile,
    loadFontBuffer,
    deleteFontFile,
    runBackupNow,
    setBackupFolderPath,
    inspectTargetBackupFolder,
    inspectBackupHistory,
    copyBackupHistory,
    switchBackupFolder,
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
  SCRIPT_CHUNK_SIZE,
  validateWorkspaceIndex,
  validateScriptDocument,
  validateScriptManifest,
  validateScriptChunk,
  validateTemplatesList,
};
