import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const PREFERRED_PORT = Number.parseInt(process.env.SCRIPTY_DEV_PORT || '5173', 10) || 5173;

const require = createRequire(import.meta.url);
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

let viteChild = null;
let electronChild = null;
let shuttingDown = false;

function killChildTree(child) {
  if (!child || !child.pid || child.killed || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
      return;
    } catch {
      // Fall back to Node's kill if process already exited
    }
  }
  try {
    child.kill('SIGTERM');
  } catch {
    // Ignore already-dead process
  }
}

function cleanupChildren() {
  killChildTree(electronChild);
  killChildTree(viteChild);
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  cleanupChildren();
  process.exit(exitCode);
}

async function isPortFree(port) {
  const probe = (host) =>
    new Promise((resolve) => {
      const socket = net.createConnection({ port, host });
      socket.once('connect', () => {
        socket.destroy();
        resolve(false);
      });
      socket.once('error', () => {
        socket.destroy();
        resolve(true);
      });
    });

  const [v4Free, v6Free] = await Promise.all([probe('127.0.0.1'), probe('::1')]);
  return v4Free && v6Free;
}

async function resolveAvailablePort(startPort) {
  for (let candidate = startPort; candidate < startPort + 20; candidate += 1) {
    if (await isPortFree(candidate)) {
      return candidate;
    }
  }
  throw new Error(`No free dev server port found in range ${startPort}-${startPort + 19}.`);
}

async function isServerReady(probeUrls) {
  for (const url of probeUrls) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 500);
      const res = await fetch(url, { method: 'GET', signal: controller.signal });
      clearTimeout(timeout);
      if (res.ok || res.status === 304) return true;
    } catch {
      // Keep polling until Vite binds the port
    }
  }
  return false;
}

async function waitForDevServer(devUrl, probeUrls, timeoutMs = 30000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (shuttingDown) return false;
    if (viteChild && viteChild.exitCode !== null) {
      throw new Error(`Vite dev server exited early with code ${viteChild.exitCode}`);
    }
    if (await isServerReady(probeUrls)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for Vite dev server at ${devUrl}`);
}

async function run() {
  if (!existsSync(viteBin)) {
    throw new Error('Vite binary not found in node_modules. Run npm install first.');
  }

  let electronBin;
  try {
    electronBin = require('electron');
  } catch (err) {
    throw new Error(
      `Electron binary could not be resolved (${err instanceof Error ? err.message : String(err)}). Run "npm rebuild electron" or install Electron.`
    );
  }

  if (typeof electronBin !== 'string' || !existsSync(electronBin)) {
    throw new Error(
      `Electron executable missing at "${String(electronBin)}". Run "node node_modules/electron/install.js".`
    );
  }

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGHUP', () => shutdown(0));
  process.on('exit', cleanupChildren);

  const devPort = await resolveAvailablePort(PREFERRED_PORT);
  if (devPort !== PREFERRED_PORT) {
    console.log(`[scripty] Port ${PREFERRED_PORT} is busy; starting Vite on port ${devPort}.`);
  }

  const devUrl = `http://localhost:${devPort}`;
  const probeUrls = [`http://localhost:${devPort}/`, `http://127.0.0.1:${devPort}/`];

  const viteArgs = [viteBin, '--host', 'localhost', '--port', String(devPort), '--strictPort'];
  if (devPort !== PREFERRED_PORT) {
    viteArgs.push('--bypass-lock');
  }

  viteChild = spawn(
    process.execPath,
    viteArgs,
    {
      cwd: rootDir,
      stdio: 'inherit',
      env: { ...process.env },
    }
  );

  viteChild.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[scripty] Vite dev server stopped unexpectedly (code ${code ?? 1}).`);
      shutdown(code ?? 1);
    }
  });

  await waitForDevServer(devUrl, probeUrls);
  if (shuttingDown) return;

  // Strip ELECTRON_RUN_AS_NODE so launching from Electron-based IDEs/terminals
  // opens Chromium Electron rather than falling back to plain Node.js.
  const electronEnv = {
    ...process.env,
    SCRIPTY_DEV_SERVER_URL: devUrl,
  };
  delete electronEnv.ELECTRON_RUN_AS_NODE;

  // Launch rootDir (which resolves "main": "electron/main.cjs" + package.json version cleanly)
  electronChild = spawn(electronBin, [rootDir], {
    cwd: rootDir,
    stdio: 'inherit',
    env: electronEnv,
  });

  electronChild.on('exit', (code) => {
    shutdown(code ?? 0);
  });
}

run().catch((err) => {
  console.error(`[scripty] Failed to start desktop dev shell: ${err instanceof Error ? err.message : err}`);
  shutdown(1);
});
