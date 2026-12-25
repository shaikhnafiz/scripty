const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const CURRENT_SCHEMA_VERSION = 3;
const MAX_SNAPSHOTS = 5;
const SCRIPT_CHUNK_SIZE = 150;
const SHUTDOWN_BACKUP_BUDGET_MS = 2500;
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

function createWorkspaceStorage({
  userDataDir,
  appVersion,
  restrictedInstallDirs = [],
  driveProbeRoots = null,
}) {
  const configPath = path.join(userDataDir, 'workspace-config.json');
  const backupStatePath = path.join(userDataDir, 'backup-state.json');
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
    workspaceId: null,
    backupId: null,
    backupRelPath: null,
    idbImported: false,
    lastKnownAppVersion: appVersion,
    lastResolvedDark: false,
  };

  let backupState = {
    workspaceId: null,
    needsCatchUp: false,
    pendingSince: null,
    lastAttemptedAt: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    pendingMassDelete: null,
    pendingMissingManifest: false,
  };

  let mainFolderUnavailable = false;
  let missingMainFolderPath = null;
  let lockConflict = false;
  let downgradeLock = null;
  let downgradeUnlockedByUser = false;
  let recoveryNotices = [];
  let writeQueue = Promise.resolve();
  let dirtyForBackup = false;
  let activeBackupPromise = null;
  let backupRerunRequested = false;
  let backupStateSaveTimer = null;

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

  function computeWindowsDriveRelPath(targetPath) {
    if (typeof targetPath !== 'string' || !targetPath.trim()) return null;
    const resolved = path.resolve(targetPath);
    const match = /^([A-Za-z]):\\(.+)$/.exec(resolved);
    return match ? match[2] : null;
  }

  function classifyBackupError(err) {
    const code = err && typeof err === 'object' ? String(err.code || '') : '';
    const msg = err instanceof Error ? err.message : String(err || '');
    if (code === 'ENOENT' || code === 'ENODEV') {
      return {
        errorCode: 'DISCONNECTED',
        errorMessage: 'Backup drive was disconnected before backup finished.',
      };
    }
    if (code === 'EPERM' || code === 'EACCES' || code === 'EROFS') {
      return {
        errorCode: 'EPERM',
        errorMessage: 'Backup folder is read-only or permission was denied.',
      };
    }
    if (code === 'EBUSY' || code === 'EAGAIN') {
      return {
        errorCode: 'EBUSY',
        errorMessage: 'Backup folder is busy in another program. Retrying later.',
      };
    }
    if (code === 'ENOSPC' || code === 'EDQUOT') {
      return {
        errorCode: 'ENOSPC',
        errorMessage: 'Backup drive does not have enough free space.',
      };
    }
    if (/aborted|timeout|deferred/i.test(msg)) {
      return {
        errorCode: 'ABORTED',
        errorMessage: 'Backup deferred — will sync automatically when connected.',
      };
    }
    return {
      errorCode: 'UNKNOWN',
      errorMessage: msg || 'Backup could not be completed right now.',
    };
  }

  async function loadBackupState() {
    try {
      const raw = await fsp.readFile(backupStatePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        backupState = {
          workspaceId:
            typeof parsed.workspaceId === 'string' && parsed.workspaceId.trim()
              ? parsed.workspaceId
              : null,
          needsCatchUp: Boolean(parsed.needsCatchUp),
          pendingSince: typeof parsed.pendingSince === 'string' ? parsed.pendingSince : null,
          lastAttemptedAt:
            typeof parsed.lastAttemptedAt === 'string' ? parsed.lastAttemptedAt : null,
          lastErrorCode: typeof parsed.lastErrorCode === 'string' ? parsed.lastErrorCode : null,
          lastErrorMessage:
            typeof parsed.lastErrorMessage === 'string' ? parsed.lastErrorMessage : null,
          pendingMassDelete:
            parsed.pendingMassDelete && typeof parsed.pendingMassDelete === 'object'
              ? parsed.pendingMassDelete
              : null,
          pendingMissingManifest: Boolean(parsed.pendingMissingManifest),
        };
      }
    } catch {
      // Fresh backup state
    }
  }

  async function saveBackupState() {
    if (backupStateSaveTimer) {
      clearTimeout(backupStateSaveTimer);
      backupStateSaveTimer = null;
    }
    await writeBinaryAtomic(backupStatePath, JSON.stringify(backupState, null, 2));
  }

  function scheduleBackupStatePersist() {
    if (backupStateSaveTimer) return;
    backupStateSaveTimer = setTimeout(() => {
      backupStateSaveTimer = null;
      void saveBackupState().catch(() => {});
    }, 350);
  }

  function markBackupDirty() {
    dirtyForBackup = true;
    const backupConnectedSync = Boolean(
      config.backupFolderPath && fs.existsSync(config.backupFolderPath)
    );
    if (!backupConnectedSync && config.backupFolderPath && !backupState.needsCatchUp) {
      backupState = {
        ...backupState,
        workspaceId: config.workspaceId,
        needsCatchUp: true,
        pendingSince: backupState.pendingSince || new Date().toISOString(),
        lastErrorCode: 'DISCONNECTED',
        lastErrorMessage: 'Backup folder disconnected while changes were saved.',
      };
      scheduleBackupStatePersist();
    }
  }

  async function loadConfig() {
    try {
      const raw = await fsp.readFile(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const bp =
          typeof parsed.backupFolderPath === 'string' && parsed.backupFolderPath.trim()
            ? parsed.backupFolderPath
            : null;
        config = {
          mainFolderPath:
            typeof parsed.mainFolderPath === 'string' && parsed.mainFolderPath.trim()
              ? parsed.mainFolderPath
              : defaultMainFolder,
          backupFolderPath: bp,
          lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
          workspaceId:
            typeof parsed.workspaceId === 'string' && parsed.workspaceId.trim()
              ? parsed.workspaceId
              : null,
          backupId:
            typeof parsed.backupId === 'string' && parsed.backupId.trim()
              ? parsed.backupId
              : null,
          backupRelPath:
            typeof parsed.backupRelPath === 'string' && parsed.backupRelPath.trim()
              ? parsed.backupRelPath
              : bp
                ? computeWindowsDriveRelPath(bp)
                : null,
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

  async function ensureWorkspaceIdentity() {
    if (mainFolderUnavailable) return null;
    const idMarkerPath = path.join(getMainDir(), '.scripty-workspace-id');
    try {
      const existing = (await fsp.readFile(idMarkerPath, 'utf8')).trim();
      if (existing) {
        config.workspaceId = existing;
        return existing;
      }
    } catch {
      // Generate or adopt below
    }

    const candidateId =
      typeof config.workspaceId === 'string' && config.workspaceId.trim()
        ? config.workspaceId.trim()
        : `ws_${crypto.randomUUID()}`;
    config.workspaceId = candidateId;

    if (!downgradeLock || downgradeUnlockedByUser) {
      try {
        await writeBinaryAtomic(idMarkerPath, candidateId);
      } catch {
        // Non-fatal on read-only media
      }
    }
    return candidateId;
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
      candidates.push(
        {
          label: `backup/current/${backupRelativePath}`,
          path: path.join(config.backupFolderPath, 'slots', 'current', backupRelativePath),
        },
        {
          label: `backup/previous/${backupRelativePath}`,
          path: path.join(config.backupFolderPath, 'slots', 'previous', backupRelativePath),
        },
        {
          label: `backup/${backupRelativePath}`,
          path: path.join(config.backupFolderPath, 'latest', backupRelativePath),
        }
      );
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

  function getProbeRoots() {
    if (Array.isArray(driveProbeRoots) && driveProbeRoots.length > 0) {
      return driveProbeRoots.filter((r) => typeof r === 'string' && r.trim());
    }
    if (process.platform === 'win32') {
      const roots = [];
      for (let code = 67; code <= 90; code += 1) {
        roots.push(`${String.fromCharCode(code)}:\\`);
      }
      return roots;
    }
    return [];
  }

  async function tryAutoRebindBackupDrive() {
    if (!config.backupFolderPath || !config.backupId || !config.backupRelPath) return false;
    if (await exists(config.backupFolderPath)) return false;

    const isWindowsDrivePath = /^[A-Za-z]:\\/.test(config.backupFolderPath);
    if (!isWindowsDrivePath && !Array.isArray(driveProbeRoots)) return false;

    const candidateRoots = getProbeRoots();
    const matches = [];
    for (const root of candidateRoots) {
      try {
        if (!fs.existsSync(root)) continue;
        const candidateDir = path.join(root, config.backupRelPath);
        if (normalizePathKey(candidateDir) === normalizePathKey(config.backupFolderPath)) continue;
        const manifest = await readManifestObject(path.join(candidateDir, 'backup-manifest.json'));
        if (manifest && manifest.backupId === config.backupId) {
          if (
            config.workspaceId &&
            typeof manifest.workspaceId === 'string' &&
            manifest.workspaceId.trim() &&
            manifest.workspaceId.trim() !== config.workspaceId
          ) {
            continue;
          }
          matches.push(candidateDir);
        }
      } catch {
        // Ignore inaccessible drive root
      }
    }

    if (matches.length === 1) {
      config.backupFolderPath = matches[0];
      config.backupRelPath = computeWindowsDriveRelPath(matches[0]) || config.backupRelPath;
      await saveConfig();
      if (backupState.lastErrorCode === 'DISCONNECTED') {
        backupState = {
          ...backupState,
          workspaceId: config.workspaceId,
          lastErrorCode: null,
          lastErrorMessage: null,
        };
        await saveBackupState().catch(() => {});
      }
      pushNotice(`Reconnected Backup Folder at "${matches[0]}".`);
      return true;
    }

    if (matches.length > 1) {
      pushNotice(
        'Multiple drives matched your Backup Folder. Open Settings to select the drive you want to use.'
      );
    }
    return false;
  }

  async function syncBackupStalenessOnInit() {
    await loadBackupState();
    if (backupState.workspaceId && config.workspaceId && backupState.workspaceId !== config.workspaceId) {
      backupState = {
        workspaceId: config.workspaceId,
        needsCatchUp: false,
        pendingSince: null,
        lastAttemptedAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        pendingMassDelete: null,
        pendingMissingManifest: false,
      };
    } else {
      backupState.workspaceId = config.workspaceId;
    }

    if (!config.backupFolderPath) {
      backupState = {
        workspaceId: config.workspaceId,
        needsCatchUp: false,
        pendingSince: null,
        lastAttemptedAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        pendingMassDelete: null,
        pendingMissingManifest: false,
      };
      await saveBackupState().catch(() => {});
      return;
    }

    const connected = await checkBackupConnected();
    if (connected && !config.backupId) {
      const existingManifest = await readManifestObject(
        path.join(config.backupFolderPath, 'backup-manifest.json')
      );
      if (typeof existingManifest.backupId === 'string' && existingManifest.backupId.trim()) {
        config.backupId = existingManifest.backupId.trim();
      }
    }

    const idxRes = await tryReadValidatedJsonFile(
      path.join(getMainDir(), 'scripty-index.json'),
      validateWorkspaceIndex
    );
    const indexUpdatedAt = idxRes.status === 'valid' && idxRes.data?.updatedAt ? String(idxRes.data.updatedAt) : '';
    const lastBackupTs = config.lastBackupAt ? String(config.lastBackupAt) : '';
    const indexNewerThanBackup = Boolean(
      indexUpdatedAt && (!lastBackupTs || indexUpdatedAt > lastBackupTs)
    );

    if (connected) {
      if (backupState.lastErrorCode === 'DISCONNECTED') {
        backupState = {
          ...backupState,
          lastErrorCode: null,
          lastErrorMessage: null,
        };
      }
      if (backupState.needsCatchUp || indexNewerThanBackup) {
        backupState.needsCatchUp = true;
        backupState.pendingSince = backupState.pendingSince || new Date().toISOString();
        dirtyForBackup = true;
      }
    } else if (backupState.needsCatchUp || indexNewerThanBackup) {
      backupState = {
        ...backupState,
        needsCatchUp: true,
        pendingSince: backupState.pendingSince || new Date().toISOString(),
        lastErrorCode: 'DISCONNECTED',
        lastErrorMessage:
          'Backup folder is disconnected. Edits are saved locally and will sync when reconnected.',
      };
      dirtyForBackup = true;
    }

    await saveBackupState().catch(() => {});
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
        await loadBackupState();
        return getStatus();
      }
    } else {
      await fsp.mkdir(config.mainFolderPath, { recursive: true });
    }

    await ensureWorkspaceIdentity();
    await acquireLock();
    await migrateWorkspaceIfNeeded();
    await tryAutoRebindBackupDrive();
    await syncBackupStalenessOnInit();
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
      workspaceId: config.workspaceId,
      backupId: config.backupId,
      backupState: { ...backupState },
      pendingMassDelete: backupState.pendingMassDelete,
      pendingMissingManifest: backupState.pendingMissingManifest,
    };
  }

  async function refreshStatus() {
    if (!mainFolderUnavailable && config.backupFolderPath && !(await checkBackupConnected())) {
      await tryAutoRebindBackupDrive();
    }
    const connected = await checkBackupConnected();
    if (connected && backupState.lastErrorCode === 'DISCONNECTED') {
      backupState = {
        ...backupState,
        lastErrorCode: null,
        lastErrorMessage: null,
      };
      await saveBackupState().catch(() => {});
    }
    return getStatus();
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
      markBackupDirty();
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
    markBackupDirty();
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
      markBackupDirty();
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
      markBackupDirty();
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
      markBackupDirty();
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
      markBackupDirty();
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
      markBackupDirty();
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
      markBackupDirty();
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
      markBackupDirty();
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
      markBackupDirty();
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
      markBackupDirty();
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
      markBackupDirty();
    });
  }

  async function collectMirrorFiles(rootDir) {
    const collected = new Map();
    const walk = async (dir, relBase) => {
      if (!(await exists(dir))) return;
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (
          entry.name.endsWith('.tmp') ||
          entry.name.endsWith('.bak') ||
          entry.name === 'oplog.ndjson'
        ) {
          continue;
        }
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

  function getScriptIdsFromFileKeys(keys) {
    const ids = new Set();
    for (const rawKey of keys) {
      const key = String(rawKey || '').replace(/\\/g, '/');
      const segMatch = /^scripts\/([^/]+)\/manifest\.json$/.exec(key);
      if (segMatch && segMatch[1]) {
        ids.add(segMatch[1]);
        continue;
      }
      const legMatch = /^scripts\/([^/]+)\.json$/.exec(key);
      if (legMatch && legMatch[1]) {
        ids.add(legMatch[1]);
      }
    }
    return ids;
  }

  async function resolveNonConflictingHistoryPath(targetPath) {
    if (!(await exists(targetPath))) return targetPath;
    const dir = path.dirname(targetPath);
    const ext = path.extname(targetPath);
    const base = path.basename(targetPath, ext);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let candidate = path.join(dir, `${base}-${stamp}${ext}`);
    let seq = 1;
    while (await exists(candidate)) {
      candidate = path.join(dir, `${base}-${stamp}-${seq}${ext}`);
      seq += 1;
    }
    return candidate;
  }

  async function tryHardlinkOnly(srcPath, destPath) {
    await fsp.mkdir(path.dirname(destPath), { recursive: true });
    try {
      await fsp.unlink(destPath);
    } catch {
      // Ignore if absent
    }
    try {
      await fsp.link(srcPath, destPath);
      return true;
    } catch {
      return false;
    }
  }

  async function tryHardlinkOrCopy(srcPath, destPath) {
    if (await tryHardlinkOnly(srcPath, destPath)) return;
    await fsp.mkdir(path.dirname(destPath), { recursive: true });
    await fsp.copyFile(srcPath, destPath);
  }

  function isSharedPoolRel(rel) {
    return (
      (rel.startsWith('media/') && rel !== 'media/media-manifest.json') ||
      (rel.startsWith('fonts/') && rel !== 'fonts/font-manifest.json')
    );
  }

  function manifestMatchesCurrentWorkspace(manifestObj, mainDir) {
    const filesCount =
      manifestObj?.files && typeof manifestObj.files === 'object'
        ? Object.keys(manifestObj.files).length
        : 0;
    if (filesCount === 0) return true;
    const mWorkspaceId =
      typeof manifestObj.workspaceId === 'string' && manifestObj.workspaceId.trim()
        ? manifestObj.workspaceId.trim()
        : null;
    if (mWorkspaceId && config.workspaceId) {
      return mWorkspaceId === config.workspaceId;
    }
    const prevOwner =
      typeof manifestObj.mainFolderPath === 'string' && manifestObj.mainFolderPath.trim()
        ? manifestObj.mainFolderPath
        : null;
    if (!prevOwner) return true;
    return normalizePathKey(prevOwner) === normalizePathKey(mainDir);
  }

  let activeBackupRunOptions = {};

  async function executeSingleBackupPass(options = {}) {
    const abortSignal = options?.abortSignal || null;
    const checkAborted = () => {
      if (abortSignal && abortSignal.aborted) {
        throw Object.assign(new Error('Backup aborted on shutdown'), { code: 'ABORTED' });
      }
    };

    if (mainFolderUnavailable) return null;
    await ensureWorkspaceIdentity();
    if (!config.backupFolderPath) return null;

    if (!(await checkBackupConnected())) {
      await tryAutoRebindBackupDrive();
    }

    if (!(await checkBackupConnected())) {
      if (dirtyForBackup || backupState.needsCatchUp) {
        const nowIso = new Date().toISOString();
        backupState = {
          ...backupState,
          workspaceId: config.workspaceId,
          needsCatchUp: true,
          pendingSince: backupState.pendingSince || nowIso,
          lastAttemptedAt: nowIso,
          lastErrorCode: 'DISCONNECTED',
          lastErrorMessage: 'Backup folder is disconnected. Connect it in Settings to sync.',
        };
        await saveBackupState().catch(() => {});
      }
      return null;
    }

    await drainWrites();
    checkAborted();

    const mainDir = getMainDir();
    const backupDir = config.backupFolderPath;
    const slotsRoot = path.join(backupDir, 'slots');
    const currentSlotDir = path.join(slotsRoot, 'current');
    const previousSlotDir = path.join(slotsRoot, 'previous');
    const stagingSlotDir = path.join(slotsRoot, 'staging');
    const sharedRoot = path.join(backupDir, 'shared');
    const legacyLatestDir = path.join(backupDir, 'latest');
    const manifestPath = path.join(backupDir, 'backup-manifest.json');
    const prevSlotManifestPath = path.join(previousSlotDir, '.slot-files.json');

    const manifestExists = await exists(manifestPath);
    const hasCurrentOrLegacy = (await exists(currentSlotDir)) || (await exists(legacyLatestDir));

    if (
      config.backupId &&
      !manifestExists &&
      !hasCurrentOrLegacy &&
      !options.confirmFreshBackup
    ) {
      const nowIso = new Date().toISOString();
      backupState = {
        ...backupState,
        workspaceId: config.workspaceId,
        needsCatchUp: true,
        pendingSince: backupState.pendingSince || nowIso,
        lastAttemptedAt: nowIso,
        lastErrorCode: 'MISSING_MANIFEST',
        lastErrorMessage:
          'This backup folder is empty or formatted and is missing its previous backup record. Confirm in Settings to create a fresh backup.',
        pendingMissingManifest: true,
        pendingMassDelete: null,
      };
      await saveBackupState().catch(() => {});
      return null;
    }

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

    if (!manifestMatchesCurrentWorkspace(prevManifest, mainDir)) {
      const prevLabel =
        typeof prevManifest.mainFolderPath === 'string' && prevManifest.mainFolderPath.trim()
          ? path.basename(prevManifest.mainFolderPath)
          : 'another workspace';
      const nowIso = new Date().toISOString();
      const msg = `Skipped backup to "${path.basename(backupDir)}" because it belongs to a different workspace (${prevLabel}). Select a dedicated Backup Folder in Settings.`;
      pushNotice(msg);
      backupState = {
        ...backupState,
        workspaceId: config.workspaceId,
        needsCatchUp: true,
        pendingSince: backupState.pendingSince || nowIso,
        lastAttemptedAt: nowIso,
        lastErrorCode: 'EPERM',
        lastErrorMessage: msg,
      };
      await saveBackupState().catch(() => {});
      return null;
    }

    const liveFiles = await collectMirrorFiles(mainDir);
    const prevFileKeys = Object.keys(prevManifest.files || {});
    const prevScriptIds = getScriptIdsFromFileKeys(prevFileKeys);
    const liveScriptIds = getScriptIdsFromFileKeys(Array.from(liveFiles.keys()));
    const missingScripts = [];
    for (const sid of prevScriptIds) {
      if (!liveScriptIds.has(sid)) missingScripts.push(sid);
    }

    if (
      prevScriptIds.size >= 5 &&
      missingScripts.length >= 3 &&
      missingScripts.length / prevScriptIds.size >= 0.4 &&
      !options.confirmMassDelete
    ) {
      const nowIso = new Date().toISOString();
      backupState = {
        ...backupState,
        workspaceId: config.workspaceId,
        needsCatchUp: true,
        pendingSince: backupState.pendingSince || nowIso,
        lastAttemptedAt: nowIso,
        lastErrorCode: 'MASS_DELETE_HOLD',
        lastErrorMessage: `Backup paused: ${missingScripts.length} of ${prevScriptIds.size} backed-up scripts are missing from your Main Folder. Confirm in Settings to sync deletions.`,
        pendingMassDelete: {
          previousScriptCount: prevScriptIds.size,
          currentScriptCount: liveScriptIds.size,
          missingCount: missingScripts.length,
          missingScriptIds: missingScripts.slice(0, 25),
        },
        pendingMissingManifest: false,
      };
      await saveBackupState().catch(() => {});
      return null;
    }

    const seedSourceDir = (await exists(currentSlotDir))
      ? currentSlotDir
      : (await exists(legacyLatestDir))
        ? legacyLatestDir
        : null;

    try {
      await fsp.rm(stagingSlotDir, { recursive: true, force: true });
      await fsp.mkdir(stagingSlotDir, { recursive: true });
      await fsp.mkdir(sharedRoot, { recursive: true });

      const nextFilesManifest = {};

      for (const [rel, meta] of liveFiles.entries()) {
        checkAborted();
        const prevEntry = prevManifest.files?.[rel];
        const relParts = rel.split('/');
        const stagingDest = path.join(stagingSlotDir, ...relParts);

        if (isSharedPoolRel(rel)) {
          const sharedDest = path.join(sharedRoot, ...relParts);
          const sharedPresent = await exists(sharedDest);
          const seedCandidate = seedSourceDir ? path.join(seedSourceDir, ...relParts) : null;

          if (
            sharedPresent &&
            prevEntry &&
            prevEntry.size === meta.size &&
            Math.abs((prevEntry.mtimeMs || 0) - meta.mtimeMs) < 2
          ) {
            await tryHardlinkOnly(sharedDest, stagingDest);
            nextFilesManifest[rel] = prevEntry;
            continue;
          }

          if (
            !sharedPresent &&
            seedCandidate &&
            (await exists(seedCandidate)) &&
            prevEntry &&
            prevEntry.size === meta.size &&
            Math.abs((prevEntry.mtimeMs || 0) - meta.mtimeMs) < 2
          ) {
            await tryHardlinkOrCopy(seedCandidate, sharedDest);
            await tryHardlinkOnly(sharedDest, stagingDest);
            nextFilesManifest[rel] = prevEntry;
            continue;
          }

          const buf = await fsp.readFile(meta.full);
          checkAborted();
          const hash = sha256Buffer(buf);
          if (!sharedPresent || !prevEntry || prevEntry.sha256 !== hash) {
            await writeBinaryAtomic(sharedDest, buf);
          }
          await tryHardlinkOnly(sharedDest, stagingDest);
          nextFilesManifest[rel] = {
            size: meta.size,
            mtimeMs: meta.mtimeMs,
            sha256: hash,
          };
          continue;
        }

        const seedCandidate = seedSourceDir ? path.join(seedSourceDir, ...relParts) : null;
        if (
          seedCandidate &&
          (await exists(seedCandidate)) &&
          prevEntry &&
          prevEntry.size === meta.size &&
          Math.abs((prevEntry.mtimeMs || 0) - meta.mtimeMs) < 2
        ) {
          await tryHardlinkOrCopy(seedCandidate, stagingDest);
          nextFilesManifest[rel] = prevEntry;
          continue;
        }

        const buf = await fsp.readFile(meta.full);
        checkAborted();
        const hash = sha256Buffer(buf);
        if (
          seedCandidate &&
          (await exists(seedCandidate)) &&
          prevEntry &&
          prevEntry.sha256 === hash
        ) {
          await tryHardlinkOrCopy(seedCandidate, stagingDest);
        } else {
          await writeBinaryAtomic(stagingDest, buf);
        }
        nextFilesManifest[rel] = {
          size: meta.size,
          mtimeMs: meta.mtimeMs,
          sha256: hash,
        };
      }

      checkAborted();

      // Atomic slot rotation: current -> previous, staging -> current
      await writeBinaryAtomic(
        path.join(stagingSlotDir, '.slot-files.json'),
        JSON.stringify(Object.keys(nextFilesManifest))
      );

      if (await exists(previousSlotDir)) {
        await fsp.rm(previousSlotDir, { recursive: true, force: true });
      }
      if (await exists(currentSlotDir)) {
        await fsp.rename(currentSlotDir, previousSlotDir);
      } else if (await exists(legacyLatestDir)) {
        await fsp.rename(legacyLatestDir, previousSlotDir);
      }
      await fsp.rename(stagingSlotDir, currentSlotDir);

      // Keep shared/ pool tidy: keep files referenced by slots/current OR slots/previous
      const prevSlotKeep = new Set();
      try {
        if (await exists(prevSlotManifestPath)) {
          const arr = JSON.parse(await fsp.readFile(prevSlotManifestPath, 'utf8'));
          if (Array.isArray(arr)) {
            for (const item of arr) prevSlotKeep.add(String(item));
          }
        } else {
          for (const k of prevFileKeys) prevSlotKeep.add(k);
        }
      } catch {
        for (const k of prevFileKeys) prevSlotKeep.add(k);
      }

      const sweepOrphanShared = async (dir, relBase) => {
        if (!(await exists(dir))) return;
        const entries = await fsp.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            await sweepOrphanShared(full, rel);
          } else if (entry.isFile()) {
            if (!nextFilesManifest[rel] && !prevSlotKeep.has(rel)) {
              try {
                await fsp.unlink(full);
              } catch {
                // Non-fatal
              }
            }
          }
        }
      };
      await sweepOrphanShared(path.join(sharedRoot, 'media'), 'media');
      await sweepOrphanShared(path.join(sharedRoot, 'fonts'), 'fonts');

      const nowIso = new Date().toISOString();
      const backupIdToUse =
        config.backupId ||
        (typeof prevManifest.backupId === 'string' && prevManifest.backupId.trim()
          ? prevManifest.backupId.trim()
          : `bak_${crypto.randomUUID()}`);
      const backupRelPath = computeWindowsDriveRelPath(backupDir) || config.backupRelPath || null;

      await writeBinaryAtomic(
        manifestPath,
        JSON.stringify(
          {
            appVersion,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            workspaceId: config.workspaceId,
            backupId: backupIdToUse,
            mainFolderPath: path.resolve(mainDir),
            lastBackupAt: nowIso,
            activeSlot: 'current',
            files: nextFilesManifest,
          },
          null,
          2
        )
      );

      config.backupId = backupIdToUse;
      config.backupRelPath = backupRelPath;
      config.lastBackupAt = nowIso;
      await saveConfig();

      backupState = {
        workspaceId: config.workspaceId,
        needsCatchUp: false,
        pendingSince: null,
        lastAttemptedAt: nowIso,
        lastErrorCode: null,
        lastErrorMessage: null,
        pendingMassDelete: null,
        pendingMissingManifest: false,
      };
      await saveBackupState().catch(() => {});

      dirtyForBackup = false;
      return nowIso;
    } catch (err) {
      try {
        await fsp.rm(stagingSlotDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup failure
      }
      const nowIso = new Date().toISOString();
      const classified = classifyBackupError(err);
      backupState = {
        ...backupState,
        workspaceId: config.workspaceId,
        needsCatchUp: true,
        pendingSince: backupState.pendingSince || nowIso,
        lastAttemptedAt: nowIso,
        lastErrorCode: classified.errorCode,
        lastErrorMessage: classified.errorMessage,
      };
      await saveBackupState().catch(() => {});
      return null;
    }
  }

  async function runBackupNow(options = {}) {
    if (activeBackupPromise) {
      backupRerunRequested = true;
      activeBackupRunOptions = { ...activeBackupRunOptions, ...options };
      return activeBackupPromise;
    }
    activeBackupRunOptions = { ...options };
    const runLoop = (async () => {
      let lastResult = null;
      do {
        backupRerunRequested = false;
        const passOpts = { ...activeBackupRunOptions };
        activeBackupRunOptions = {};
        lastResult = await executeSingleBackupPass(passOpts);
      } while (backupRerunRequested);
      return lastResult;
    })();
    activeBackupPromise = runLoop;
    try {
      return await runLoop;
    } finally {
      activeBackupPromise = null;
    }
  }

  async function resolveEffectiveBackupDir(resolvedBackupTarget) {
    const manifestPath = path.join(resolvedBackupTarget, 'backup-manifest.json');
    const existingManifest = await readManifestObject(manifestPath);
    const existingFilesCount =
      existingManifest.files && typeof existingManifest.files === 'object'
        ? Object.keys(existingManifest.files).length
        : 0;

    if (existingFilesCount > 0 && !manifestMatchesCurrentWorkspace(existingManifest, getMainDir())) {
      const existingOwner =
        typeof existingManifest.mainFolderPath === 'string' && existingManifest.mainFolderPath.trim()
          ? existingManifest.mainFolderPath
          : null;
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

    const targetManifestExists = await exists(
      path.join(effectiveBackupDir, 'backup-manifest.json')
    );
    const targetHasBaseline =
      (await exists(path.join(effectiveBackupDir, 'slots', 'current', 'scripty-index.json'))) ||
      (await exists(path.join(effectiveBackupDir, 'latest', 'scripty-index.json')));
    const wasPreviousConfiguredAndDisconnected = Boolean(
      previousBackupPath && !(await checkBackupConnected()) && (config.backupId || config.lastBackupAt)
    );
    const missingPreviousBackup = Boolean(
      (wasPreviousConfiguredAndDisconnected || (sameFolder && config.backupId)) &&
        !targetManifestExists &&
        !targetHasBaseline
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
      missingPreviousBackup,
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
    const resetBackupId = Boolean(options && options.resetBackupId);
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
    const previousBackupId = config.backupId;
    const previousBackupRelPath = config.backupRelPath;
    const previousLastBackupAt = config.lastBackupAt;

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
    const existingTargetManifest = await readManifestObject(
      path.join(effectiveBackupDir, 'backup-manifest.json')
    );
    config.backupId =
      !resetBackupId &&
      typeof existingTargetManifest.backupId === 'string' &&
      existingTargetManifest.backupId.trim()
        ? existingTargetManifest.backupId.trim()
        : null;
    config.backupRelPath = computeWindowsDriveRelPath(effectiveBackupDir);
    let backupTs = null;
    try {
      await saveConfig();
      backupTs = await runBackupNow({ confirmFreshBackup: true });
    } catch (err) {
      config.backupFolderPath = previousBackupDir;
      config.backupId = previousBackupId;
      config.backupRelPath = previousBackupRelPath;
      config.lastBackupAt = previousLastBackupAt;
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
      const failMessage =
        backupState.lastErrorMessage ||
        'Backup could not be completed in the selected folder. Previous Backup Folder was restored.';
      config.backupFolderPath = previousBackupDir;
      config.backupId = previousBackupId;
      config.backupRelPath = previousBackupRelPath;
      config.lastBackupAt = previousLastBackupAt;
      try {
        await saveConfig();
      } catch {
        // Ignore rollback save failure
      }
      return {
        ok: false,
        error: failMessage,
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

  async function detachBackupFolder() {
    config.backupFolderPath = null;
    config.backupId = null;
    config.backupRelPath = null;
    config.lastBackupAt = null;
    dirtyForBackup = false;
    backupState = {
      workspaceId: config.workspaceId,
      needsCatchUp: false,
      pendingSince: null,
      lastAttemptedAt: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      pendingMassDelete: null,
      pendingMissingManifest: false,
    };
    await saveConfig();
    await saveBackupState().catch(() => {});
    return getStatus();
  }

  async function pruneBackupHistory(retentionDays = 90) {
    const days = Number(retentionDays);
    if (!Number.isFinite(days) || days < 1) {
      return { ok: false, deletedFolders: 0, freedBytes: 0, error: 'Retention must be at least 1 day.' };
    }
    if (!config.backupFolderPath || !(await checkBackupConnected())) {
      return {
        ok: false,
        deletedFolders: 0,
        freedBytes: 0,
        error: 'Backup folder must be connected to clean up old history.',
      };
    }

    const historyDir = path.join(config.backupFolderPath, 'history');
    if (!(await exists(historyDir))) {
      return { ok: true, deletedFolders: 0, freedBytes: 0 };
    }

    const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
    const entries = await fsp.readdir(historyDir, { withFileTypes: true });
    let deletedFolders = 0;
    let freedBytes = 0;

    const getFolderStats = async (dir) => {
      let latestMtime = 0;
      let totalBytes = 0;
      const walkStats = async (d) => {
        const items = await fsp.readdir(d, { withFileTypes: true });
        for (const item of items) {
          const full = path.join(d, item.name);
          if (item.isDirectory()) {
            await walkStats(full);
          } else if (item.isFile()) {
            const st = await fsp.stat(full);
            totalBytes += st.size;
            if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
          }
        }
      };
      await walkStats(dir);
      return { latestMtime, totalBytes };
    };

    for (const entry of entries) {
      // Strictly limit legacy cleanup to deleted-<YYYY-MM> buckets; never touch slots, shared, or pre-* safety snapshots
      if (!entry.isDirectory() || !entry.name.startsWith('deleted-')) continue;
      const fullPath = path.join(historyDir, entry.name);
      const { latestMtime, totalBytes } = await getFolderStats(fullPath);
      const monthMatch = /^deleted-(\d{4})-(\d{2})$/.exec(entry.name);
      let monthEndMs = latestMtime;
      if (monthMatch) {
        const yr = Number(monthMatch[1]);
        const mo = Number(monthMatch[2]);
        monthEndMs = new Date(yr, mo, 0, 23, 59, 59, 999).getTime();
      }
      const effectiveAgeMs = Math.max(latestMtime || 0, monthEndMs || 0);
      if (effectiveAgeMs > 0 && effectiveAgeMs < cutoffMs) {
        await fsp.rm(fullPath, { recursive: true, force: true });
        deletedFolders += 1;
        freedBytes += totalBytes;
      }
    }

    return { ok: true, deletedFolders, freedBytes };
  }

  async function inspectRestoreSources() {
    if (!config.backupFolderPath || !(await checkBackupConnected())) {
      return {
        connected: false,
        backupFolderPath: config.backupFolderPath,
        slots: [
          { id: 'current', label: 'Latest', available: false, timestamp: null, scriptCount: 0 },
          { id: 'previous', label: 'Previous', available: false, timestamp: null, scriptCount: 0 },
        ],
      };
    }

    const backupDir = config.backupFolderPath;
    const manifestObj = await readManifestObject(path.join(backupDir, 'backup-manifest.json'));
    const currentSlotDir = path.join(backupDir, 'slots', 'current');
    const legacyLatestDir = path.join(backupDir, 'latest');
    const previousSlotDir = path.join(backupDir, 'slots', 'previous');

    const inspectSlot = async (slotId, dirCandidates) => {
      for (const cand of dirCandidates) {
        const idxPath = path.join(cand.dir, 'scripty-index.json');
        const idxRes = await tryReadValidatedJsonFile(idxPath, validateWorkspaceIndex);
        if (idxRes.status === 'valid' && idxRes.data) {
          let fallbackTs = null;
          try {
            const st = await fsp.stat(idxPath);
            fallbackTs = st.mtime.toISOString();
          } catch {
            // Ignore stat fallback error
          }
          const manifestMatch =
            slotId === 'current' &&
            typeof manifestObj.lastBackupAt === 'string' &&
            manifestObj.lastBackupAt.trim()
              ? manifestObj.lastBackupAt.trim()
              : null;
          const ts =
            manifestMatch ||
            (typeof idxRes.data.writtenAt === 'string' && idxRes.data.writtenAt.trim()
              ? idxRes.data.writtenAt.trim()
              : typeof idxRes.data.updatedAt === 'string' && idxRes.data.updatedAt.trim()
                ? idxRes.data.updatedAt.trim()
                : fallbackTs);

          return {
            id: slotId,
            label: slotId === 'current' ? 'Latest' : 'Previous',
            available: true,
            timestamp: ts,
            scriptCount: Array.isArray(idxRes.data.scripts) ? idxRes.data.scripts.length : 0,
            isLegacy: Boolean(cand.isLegacy),
          };
        }
      }
      return {
        id: slotId,
        label: slotId === 'current' ? 'Latest' : 'Previous',
        available: false,
        timestamp: null,
        scriptCount: 0,
      };
    };

    const currentInfo = await inspectSlot('current', [
      { dir: currentSlotDir, isLegacy: false },
      { dir: legacyLatestDir, isLegacy: true },
    ]);
    const previousInfo = await inspectSlot('previous', [{ dir: previousSlotDir, isLegacy: false }]);

    return {
      connected: true,
      backupFolderPath: backupDir,
      slots: [currentInfo, previousInfo],
    };
  }

  async function restoreMainFolderFromBackup(slotId = 'current') {
    if (mainFolderUnavailable) {
      return {
        ok: false,
        error: 'Main folder is currently unavailable.',
        status: getStatus(),
      };
    }
    if (downgradeLock && !downgradeUnlockedByUser) {
      return {
        ok: false,
        error: 'Workspace is in read-only downgrade protection mode. Unlock editing first before restoring.',
        status: getStatus(),
      };
    }
    if (!config.backupFolderPath || !(await checkBackupConnected())) {
      return {
        ok: false,
        error: 'Backup folder is disconnected. Connect it before restoring.',
        status: getStatus(),
      };
    }

    await drainWrites();

    const mainDir = getMainDir();
    const backupDir = config.backupFolderPath;
    const currentSlotDir = path.join(backupDir, 'slots', 'current');
    const legacyLatestDir = path.join(backupDir, 'latest');
    const previousSlotDir = path.join(backupDir, 'slots', 'previous');
    const sharedRoot = path.join(backupDir, 'shared');
    const rootManifest = await readManifestObject(path.join(backupDir, 'backup-manifest.json'));

    let sourceSlotDir = null;
    if (slotId === 'previous') {
      if (await exists(path.join(previousSlotDir, 'scripty-index.json'))) {
        sourceSlotDir = previousSlotDir;
      }
    } else if (await exists(path.join(currentSlotDir, 'scripty-index.json'))) {
      sourceSlotDir = currentSlotDir;
    } else if (await exists(path.join(legacyLatestDir, 'scripty-index.json'))) {
      sourceSlotDir = legacyLatestDir;
    }

    if (!sourceSlotDir) {
      return {
        ok: false,
        error:
          slotId === 'previous'
            ? 'Previous backup slot is not available in this Backup Folder.'
            : 'No valid Latest backup copy was found in this Backup Folder.',
        status: getStatus(),
      };
    }

    const slotIdxRes = await tryReadValidatedJsonFile(
      path.join(sourceSlotDir, 'scripty-index.json'),
      validateWorkspaceIndex
    );
    if (slotIdxRes.status !== 'valid' || !slotIdxRes.data) {
      return {
        ok: false,
        error: 'The selected backup copy has a damaged or unreadable workspace index.',
        status: getStatus(),
      };
    }

    const restoreStagingDir = path.join(
      mainDir,
      `.restore-staging-${process.pid}-${Date.now()}`
    );

    try {
      await fsp.mkdir(restoreStagingDir, { recursive: true });
      await copyDirFiltered(
        sourceSlotDir,
        restoreStagingDir,
        new Set(['.slot-files.json', 'snapshots', 'quarantine', '.scripty.lock'])
      );

      // Resolve any media/font assets living in backup's deduplicated shared/ pool
      const sharedRelCandidates = new Set();
      try {
        const slotFilesRaw = await fsp.readFile(
          path.join(sourceSlotDir, '.slot-files.json'),
          'utf8'
        );
        const parsedKeys = JSON.parse(slotFilesRaw);
        if (Array.isArray(parsedKeys)) {
          for (const k of parsedKeys) {
            if (typeof k === 'string' && isSharedPoolRel(k)) sharedRelCandidates.add(k);
          }
        }
      } catch {
        // Fallback to manifest keys or shared directory walk
      }

      if (slotId !== 'previous' && rootManifest.files && typeof rootManifest.files === 'object') {
        for (const k of Object.keys(rootManifest.files)) {
          if (isSharedPoolRel(k)) sharedRelCandidates.add(k);
        }
      }

      // Legacy / partial fallback: ensure indexed media & custom fonts are hydrated from shared/ if missing
      if (sharedRelCandidates.size === 0 && (await exists(sharedRoot))) {
        const walkSharedFallback = async (dir, relBase) => {
          if (!(await exists(dir))) return;
          const entries = await fsp.readdir(dir, { withFileTypes: true });
          for (const entry of entries) {
            const full = path.join(dir, entry.name);
            const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
            if (entry.isDirectory()) {
              await walkSharedFallback(full, rel);
            } else if (entry.isFile()) {
              sharedRelCandidates.add(rel);
            }
          }
        };
        await walkSharedFallback(path.join(sharedRoot, 'media'), 'media');
        await walkSharedFallback(path.join(sharedRoot, 'fonts'), 'fonts');
      }

      for (const rel of sharedRelCandidates) {
        const relParts = rel.split('/');
        const stagedTarget = path.join(restoreStagingDir, ...relParts);
        if (await exists(stagedTarget)) continue;
        const sharedSrc = path.join(sharedRoot, ...relParts);
        if (await exists(sharedSrc)) {
          const buf = await fsp.readFile(sharedSrc);
          await writeBinaryAtomic(stagedTarget, buf);
        }
      }

      // Re-validate staged workspace index before mutating the active Main Folder
      const stagedIdxCheck = await tryReadValidatedJsonFile(
        path.join(restoreStagingDir, 'scripty-index.json'),
        validateWorkspaceIndex
      );
      if (stagedIdxCheck.status !== 'valid' || !stagedIdxCheck.data) {
        throw new Error('Staged restore verification failed.');
      }

      // Guardrail: create an automatic pre-restore safety snapshot before overwriting live data
      const snapshotPath = await createSnapshot('pre-restore');

      await releaseLock();

      for (const sub of ['scripts', 'templates', 'media', 'fonts']) {
        await fsp.rm(path.join(mainDir, sub), { recursive: true, force: true });
        const stagedSub = path.join(restoreStagingDir, sub);
        if (await exists(stagedSub)) {
          await copyDirFiltered(stagedSub, path.join(mainDir, sub));
        }
      }

      for (const oldFile of ['scripty-index.json', 'scripty-index.json.bak']) {
        try {
          await fsp.unlink(path.join(mainDir, oldFile));
        } catch {
          // Ignore absent
        }
      }

      const stagedIndexText = await fsp.readFile(
        path.join(restoreStagingDir, 'scripty-index.json'),
        'utf8'
      );
      await writeBinaryAtomic(path.join(mainDir, 'scripty-index.json'), stagedIndexText);

      const idMarkerPath = path.join(mainDir, '.scripty-workspace-id');
      if (!config.workspaceId && typeof rootManifest.workspaceId === 'string' && rootManifest.workspaceId.trim()) {
        config.workspaceId = rootManifest.workspaceId.trim();
      }
      await ensureWorkspaceIdentity();
      if (config.workspaceId) {
        await writeBinaryAtomic(idMarkerPath, config.workspaceId).catch(() => {});
      }

      await acquireLock();
      downgradeLock = null;
      downgradeUnlockedByUser = false;
      await migrateWorkspaceIfNeeded();
      await updateBackupManifestOwner(mainDir, config.workspaceId).catch(() => {});
      await syncBackupStalenessOnInit();
      await saveConfig();

      pushNotice(
        `Restored Main Folder from your ${slotId === 'previous' ? 'Previous' : 'Latest'} backup. A safety snapshot was saved in Main Folder snapshots.`
      );
      return {
        ok: true,
        restoredFrom: slotId,
        snapshotPath,
        status: getStatus(),
      };
    } catch (err) {
      await acquireLock().catch(() => {});
      return {
        ok: false,
        error: `Restore failed safely without replacing your Main Folder: ${
          err instanceof Error ? err.message : String(err)
        }`,
        status: getStatus(),
      };
    } finally {
      await fsp.rm(restoreStagingDir, { recursive: true, force: true }).catch(() => {});
    }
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

  async function updateBackupManifestOwner(newMainDir, workspaceIdOverride = null) {
    if (!config.backupFolderPath) return;
    const manifestPath = path.join(config.backupFolderPath, 'backup-manifest.json');
    if (!(await exists(manifestPath))) return;
    const parsed = await readManifestObject(manifestPath);
    if (!parsed || !parsed.files || typeof parsed.files !== 'object') return;
    parsed.mainFolderPath = path.resolve(newMainDir);
    if (workspaceIdOverride || config.workspaceId) {
      parsed.workspaceId = workspaceIdOverride || config.workspaceId;
    }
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
    try {
      await fsp.mkdir(resolvedTarget, { recursive: true });
    } catch (err) {
      pushNotice(
        `Could not open selected Main Folder: ${err instanceof Error ? err.message : String(err)}`
      );
      return getStatus();
    }

    const targetIndexPath = path.join(resolvedTarget, 'scripty-index.json');
    const targetIdxRes = await tryReadValidatedJsonFile(targetIndexPath, validateWorkspaceIndex);
    const curIdxRes = !mainFolderUnavailable
      ? await loadIndex()
      : { status: 'missing', data: null };

    try {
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
          await updateBackupManifestOwner(resolvedTarget, config.workspaceId);
          markBackupDirty();
        }
      } else if (strategy === 'use-target') {
        if (!mainFolderUnavailable && curIdxRes.data) {
          await createSnapshot('pre-folder-switch');
        }
        if (config.backupFolderPath) {
          const prevBackupDir = config.backupFolderPath;
          const prevBackupName = path.basename(prevBackupDir);
          const manifestObj = await readManifestObject(path.join(prevBackupDir, 'backup-manifest.json'));
          const sameAsPrevious = manifestMatchesCurrentWorkspace(manifestObj, resolvedCurrent);
          if (
            (dirtyForBackup || backupState.needsCatchUp) &&
            !mainFolderUnavailable &&
            (await checkBackupConnected()) &&
            sameAsPrevious
          ) {
            try {
              await runBackupNow();
            } catch {
              // Non-fatal final backup flush before switching workspaces
            }
          }
          const targetIdMarker = (await exists(path.join(resolvedTarget, '.scripty-workspace-id')))
            ? (await fsp.readFile(path.join(resolvedTarget, '.scripty-workspace-id'), 'utf8')).trim()
            : null;
          const backupBelongsToTarget =
            (targetIdMarker &&
              typeof manifestObj.workspaceId === 'string' &&
              manifestObj.workspaceId.trim() === targetIdMarker) ||
            (typeof manifestObj.mainFolderPath === 'string' &&
              normalizePathKey(manifestObj.mainFolderPath) === normalizePathKey(resolvedTarget));

          if (!backupBelongsToTarget) {
            config.backupFolderPath = null;
            config.backupId = null;
            config.backupRelPath = null;
            config.lastBackupAt = null;
            dirtyForBackup = false;
            backupState = {
              workspaceId: targetIdMarker || null,
              needsCatchUp: false,
              pendingSince: null,
              lastAttemptedAt: null,
              lastErrorCode: null,
              lastErrorMessage: null,
              pendingMassDelete: null,
              pendingMissingManifest: false,
            };
            await saveBackupState().catch(() => {});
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
        for (const sc of targetIdx.scripts) {
          scriptMetaMap.set(sc.id, sc);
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
          const destSegmentedDir = path.join(resolvedTarget, 'scripts', sid);
          const srcDoc = path.join(resolvedCurrent, 'scripts', `${sid}.json`);
          if (await exists(path.join(srcSegmentedDir, 'manifest.json'))) {
            await copyDirFiltered(srcSegmentedDir, destSegmentedDir);
            // Prune stale trailing chunks from a previously longer target script
            const srcManRes = await tryReadValidatedJsonFile(
              path.join(srcSegmentedDir, 'manifest.json'),
              validateScriptManifest
            );
            if (srcManRes.status === 'valid' && srcManRes.data) {
              const keepChunkFiles = new Set(
                srcManRes.data.chunkIds.map((cid) => `${path.basename(cid)}.json`)
              );
              const destChunksDir = path.join(destSegmentedDir, 'chunks');
              if (await exists(destChunksDir)) {
                const entries = await fsp.readdir(destChunksDir, { withFileTypes: true });
                for (const entry of entries) {
                  if (entry.isFile() && !keepChunkFiles.has(entry.name)) {
                    await fsp.unlink(path.join(destChunksDir, entry.name)).catch(() => {});
                  }
                }
              }
            }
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
          media: { ...(curIdx.media || {}), ...(targetIdx.media || {}) },
          settings: {
            ...targetIdx.settings,
            ...curIdx.settings,
            mainFolderName: path.basename(resolvedTarget),
          },
          updatedAt: new Date().toISOString(),
        };
        await writeJsonAtomic(targetIndexPath, mergedIndex, validateWorkspaceIndex);
        await updateBackupManifestOwner(resolvedTarget, config.workspaceId);
        markBackupDirty();
      }
    } catch (err) {
      pushNotice(
        `Could not finish switching Main Folder (${err instanceof Error ? err.message : String(err)}). Kept your active Main Folder unchanged.`
      );
      return getStatus();
    }

    await releaseLock();
    config.mainFolderPath = resolvedTarget;
    if (strategy === 'use-target') {
      config.workspaceId = null;
    }
    mainFolderUnavailable = false;
    missingMainFolderPath = null;
    downgradeLock = null;
    downgradeUnlockedByUser = false;
    await ensureWorkspaceIdentity();
    await acquireLock();
    await migrateWorkspaceIfNeeded();
    await syncBackupStalenessOnInit();
    await saveConfig();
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
      markBackupDirty();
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

  async function shutdown(onProgress) {
    const notify = typeof onProgress === 'function' ? onProgress : () => {};
    await drainWrites();

    let result = { flushed: false, deferred: false, errorCode: null };
    const needsFlush = Boolean(dirtyForBackup || backupState.needsCatchUp);

    if (needsFlush && !mainFolderUnavailable && config.backupFolderPath) {
      if (!(await checkBackupConnected())) {
        await tryAutoRebindBackupDrive();
      }
      const connected = await checkBackupConnected();
      if (!connected) {
        const nowIso = new Date().toISOString();
        backupState = {
          ...backupState,
          workspaceId: config.workspaceId,
          needsCatchUp: true,
          pendingSince: backupState.pendingSince || nowIso,
          lastAttemptedAt: nowIso,
          lastErrorCode: 'DISCONNECTED',
          lastErrorMessage:
            'Backup folder is disconnected. Edits are saved locally and will sync when reconnected.',
        };
        await saveBackupState().catch(() => {});
        notify({ phase: 'deferred', reason: 'disconnected' });
        result = { flushed: false, deferred: true, errorCode: 'DISCONNECTED' };
      } else {
        notify({ phase: 'backing-up' });
        const controller = new AbortController();
        const budgetTimer = setTimeout(() => {
          controller.abort();
        }, SHUTDOWN_BACKUP_BUDGET_MS);

        let hardTimer = null;
        try {
          const backupAttempt = runBackupNow({ abortSignal: controller.signal });
          const ceilingPromise = new Promise((resolve) => {
            hardTimer = setTimeout(() => {
              controller.abort();
              resolve(null);
            }, SHUTDOWN_BACKUP_BUDGET_MS + 350);
          });

          const ts = await Promise.race([backupAttempt, ceilingPromise]);
          if (ts) {
            notify({ phase: 'done', lastBackupAt: ts });
            result = { flushed: true, deferred: false, errorCode: null };
          } else {
            const nowIso = new Date().toISOString();
            backupState = {
              ...backupState,
              workspaceId: config.workspaceId,
              needsCatchUp: true,
              pendingSince: backupState.pendingSince || nowIso,
              lastAttemptedAt: nowIso,
              lastErrorCode:
                backupState.lastErrorCode && backupState.lastErrorCode !== 'DISCONNECTED'
                  ? backupState.lastErrorCode
                  : 'ABORTED',
              lastErrorMessage:
                backupState.lastErrorMessage ||
                'Backup timed out while closing and will resume automatically next launch.',
            };
            await saveBackupState().catch(() => {});
            notify({ phase: 'deferred', reason: backupState.lastErrorCode || 'timeout' });
            result = { flushed: false, deferred: true, errorCode: backupState.lastErrorCode };
          }
        } catch {
          const nowIso = new Date().toISOString();
          backupState = {
            ...backupState,
            workspaceId: config.workspaceId,
            needsCatchUp: true,
            pendingSince: backupState.pendingSince || nowIso,
            lastAttemptedAt: nowIso,
            lastErrorCode: 'ABORTED',
            lastErrorMessage:
              'Backup timed out while closing and will resume automatically next launch.',
          };
          await saveBackupState().catch(() => {});
          notify({ phase: 'deferred', reason: 'timeout' });
          result = { flushed: false, deferred: true, errorCode: 'ABORTED' };
        } finally {
          clearTimeout(budgetTimer);
          if (hardTimer) clearTimeout(hardTimer);
        }
      }
    } else if (backupStateSaveTimer) {
      await saveBackupState().catch(() => {});
    }

    await releaseLock();
    return result;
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
    refreshStatus,
    getBackupState: () => ({ ...backupState }),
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
    detachBackupFolder,
    pruneBackupHistory,
    inspectRestoreSources,
    restoreMainFolderFromBackup,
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
