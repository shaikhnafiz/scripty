import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = String(pkg.version || '').trim();

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error(`Invalid package.json version: "${version}"`);
}

const viteConfig = fs.readFileSync(path.join(rootDir, 'vite.config.ts'), 'utf8');
if (!viteConfig.includes('__APP_VERSION__') || !viteConfig.includes('pkg.version')) {
  throw new Error('vite.config.ts must inject __APP_VERSION__ from package.json.');
}

const mainCjs = fs.readFileSync(path.join(rootDir, 'electron', 'main.cjs'), 'utf8');
if (!mainCjs.includes('resolveScriptyAppVersion')) {
  throw new Error('electron/main.cjs must use resolveScriptyAppVersion() as its version source.');
}

const electronPkg = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'node_modules', 'electron', 'package.json'), 'utf8')
);
const electronVersion = String(electronPkg.version || '').trim();

if (electronVersion && electronVersion === version) {
  throw new Error(`App version (${version}) collides with Electron version (${electronVersion}).`);
}

// Ensure built bundle references package.json version when --check-dist is requested
const checkDist = process.argv.includes('--check-dist');
const distDir = path.join(rootDir, 'dist', 'assets');
if (checkDist) {
  if (!fs.existsSync(distDir)) {
    throw new Error('dist/assets does not exist; run npm run build first.');
  }
  const jsFiles = fs.readdirSync(distDir).filter((f) => f.endsWith('.js'));
  const hasAppVersion = jsFiles.some((f) =>
    fs.readFileSync(path.join(distDir, f), 'utf8').includes(version)
  );
  if (!hasAppVersion) {
    throw new Error(`Built dist/assets JS does not contain package.json version "${version}".`);
  }
}

console.log(`[verify:version] OK — Scripty v${version} (Electron ${electronVersion || 'unknown'})`);
