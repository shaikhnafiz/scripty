import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const require = createRequire(import.meta.url);
const electronExe = require('electron');

const svgPath = path.join(rootDir, 'src', 'assets', 'Scripty_logo.svg');
const buildDir = path.join(rootDir, 'build');
const publicDir = path.join(rootDir, 'public');

if (!fs.existsSync(svgPath)) {
  throw new Error(`Brand SVG not found at ${svgPath}`);
}

const svgContent = fs.readFileSync(svgPath, 'utf8');
const svgDataUri = `data:image/svg+xml;base64,${Buffer.from(svgContent, 'utf8').toString('base64')}`;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-icons-'));
const helperMain = path.join(tmpDir, 'render-icons.cjs');

/**
 * Encodes a square RGBA Uint8Array (top-down) into a 32-bit BGRA BMP DIB entry
 * suitable for Windows .ico files (BITMAPINFOHEADER + bottom-up BGRA + 1bpp AND mask).
 */
function encodeBmpDibEntry(size, rgbaBase64) {
  const rgba = Buffer.from(rgbaBase64, 'base64');
  const headerSize = 40;
  const pixelBytes = size * size * 4;
  const maskRowStride = Math.ceil(size / 32) * 4;
  const maskBytes = maskRowStride * size;
  const buf = Buffer.alloc(headerSize + pixelBytes + maskBytes);

  buf.writeUInt32LE(headerSize, 0); // biSize
  buf.writeInt32LE(size, 4); // biWidth
  buf.writeInt32LE(size * 2, 8); // biHeight (color + AND mask)
  buf.writeUInt16LE(1, 12); // biPlanes
  buf.writeUInt16LE(32, 14); // biBitCount (BGRA)
  buf.writeUInt32LE(0, 16); // biCompression (BI_RGB)
  buf.writeUInt32LE(pixelBytes + maskBytes, 20); // biSizeImage

  // Write bottom-up BGRA pixels
  for (let y = 0; y < size; y += 1) {
    const srcRow = size - 1 - y;
    for (let x = 0; x < size; x += 1) {
      const si = (srcRow * size + x) * 4;
      const di = headerSize + (y * size + x) * 4;
      buf[di] = rgba[si + 2]; // B
      buf[di + 1] = rgba[si + 1]; // G
      buf[di + 2] = rgba[si]; // R
      buf[di + 3] = rgba[si + 3]; // A
    }
  }

  return buf;
}

function buildWindowsIco(entries) {
  const count = entries.length;
  const dirOffset = 6;
  const dirEntrySize = 16;
  let dataOffset = dirOffset + count * dirEntrySize;

  const header = Buffer.alloc(dirOffset);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = ICO
  header.writeUInt16LE(count, 4);

  const dirBuffers = [];
  const payloadBuffers = [];

  for (const entry of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    const widthByte = entry.size >= 256 ? 0 : entry.size;
    const heightByte = entry.size >= 256 ? 0 : entry.size;
    dir[0] = widthByte;
    dir[1] = heightByte;
    dir[2] = 0; // color count
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(entry.payload.length, 8);
    dir.writeUInt32LE(dataOffset, 12);
    dataOffset += entry.payload.length;
    dirBuffers.push(dir);
    payloadBuffers.push(entry.payload);
  }

  return Buffer.concat([header, ...dirBuffers, ...payloadBuffers]);
}

const workerCode = `
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const SIZES = [16, 32, 48, 64, 128, 256, 512];
const SVG_URI = ${JSON.stringify(svgDataUri)};
const OUT_JSON = ${JSON.stringify(path.join(tmpDir, 'rendered.json'))};

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 600,
    height: 600,
    show: false,
    webPreferences: {
      contextIsolation: false,
      nodeIntegration: false,
    },
  });

  const html = \`<!DOCTYPE html><html><body style="margin:0;background:transparent"></body></html>\`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));

  const rendered = await win.webContents.executeJavaScript(\`
    (async () => {
      const img = new Image();
      img.src = \${JSON.stringify(SVG_URI)};
      await img.decode();
      const results = {};
      for (const size of \${JSON.stringify(SIZES)}) {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, size, size);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        const pad = size >= 32 ? size * 0.03 : 0;
        const box = size - pad * 2;
        const scale = Math.min(box / img.width, box / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = (size - drawW) / 2;
        const dy = (size - drawH) / 2;
        ctx.drawImage(img, dx, dy, drawW, drawH);
        const pngDataUrl = canvas.toDataURL('image/png');
        const rgba = ctx.getImageData(0, 0, size, size).data;
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < rgba.length; i += chunk) {
          binary += String.fromCharCode.apply(null, rgba.subarray(i, i + chunk));
        }
        results[size] = {
          pngBase64: pngDataUrl.split(',')[1],
          rgbaBase64: btoa(binary),
        };
      }
      return results;
    })()
  \`);

  fs.writeFileSync(OUT_JSON, JSON.stringify(rendered), 'utf8');
  app.quit();
});
`;

fs.writeFileSync(helperMain, workerCode, 'utf8');

try {
  const spawnEnv = { ...process.env };
  delete spawnEnv.ELECTRON_RUN_AS_NODE;
  const res = spawnSync(electronExe, [helperMain], {
    cwd: rootDir,
    env: spawnEnv,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    throw new Error(`Electron icon renderer exited with code ${res.status}`);
  }

  const rendered = JSON.parse(fs.readFileSync(path.join(tmpDir, 'rendered.json'), 'utf8'));
  const icoSizes = [16, 32, 48, 64, 128, 256];
  const icoEntries = icoSizes.map((size) => {
    const item = rendered[String(size)];
    if (!item) throw new Error(`Missing rendered size ${size}`);
    // Windows standard: BMP DIB for 16..128px, PNG for 256px
    const payload =
      size === 256
        ? Buffer.from(item.pngBase64, 'base64')
        : encodeBmpDibEntry(size, item.rgbaBase64);
    return { size, payload };
  });

  const icoBuffer = buildWindowsIco(icoEntries);
  const png512 = Buffer.from(rendered['512'].pngBase64, 'base64');
  const png256 = Buffer.from(rendered['256'].pngBase64, 'base64');

  fs.mkdirSync(buildDir, { recursive: true });
  fs.mkdirSync(publicDir, { recursive: true });

  fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuffer);
  fs.writeFileSync(path.join(buildDir, 'icon.png'), png512);
  fs.writeFileSync(path.join(publicDir, 'icon.png'), png256);

  console.log(
    `[icons] Generated build/icon.ico (${icoBuffer.length} bytes, sizes: ${icoSizes.join(', ')}px), build/icon.png (${png512.length} bytes), public/icon.png (${png256.length} bytes)`
  );
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
