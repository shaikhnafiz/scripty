<p align="center">
  <img src="src/assets/product_images/app_banner.png" alt="Scripty — Solo, local-first scriptwriting studio for Windows" width="100%" />
</p>

<p align="center">
  <strong>A calm, local-first scriptwriting studio for Windows—combining Notion-style organization with tactile Typewriter &amp; Night Writer focus modes.</strong>
</p>

<p align="center">
  <a href="https://github.com/shaikhnafiz/scripty/releases/latest">
    <img src="https://img.shields.io/badge/Version-v1.0.1-800020?style=flat-square" alt="Version v1.0.1" />
  </a>
  <img src="https://img.shields.io/badge/Platform-Windows%20x64-1D1D1F?style=flat-square" alt="Platform: Windows x64" />
  <img src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45" />
  <img src="https://img.shields.io/badge/React-19%20%2B%20TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="React 19 + TypeScript" />
  <img src="https://img.shields.io/badge/Storage-Local--First%20(Offline)-D45060?style=flat-square" alt="Storage: Local-First" />
</p>

<p align="center">
  <a href="#overview">Overview</a> •
  <a href="#feature-showcase">Showcase</a> •
  <a href="#key-features">Features</a> •
  <a href="#getting-started">Getting Started</a> •
  <a href="#tech-stack--architecture">Architecture</a> •
  <a href="#contributing--license">Contributing</a>
</p>

---

## Overview

**Scripty** is an offline-first desktop studio built for solo video creators, story writers, and poets who want structured project organization without cloud lock-in, account sign-ins, or bloated interfaces.

Every script, poster, template, font, and backup lives natively on your local drive in crash-safe segmented storage—paired with **Warm Espresso Studio** dark mode, a physical-inspired **Typewriter Carriage Slider**, and **Night Writer** torch lighting.

---

## Feature Showcase

### 1. Spaces & Visual Library
Organize scripts into custom **Spaces** with personalized icons, accent colors, cover avatars, and multiple layouts (`2:3` Poster cards, Thumbnails, Calendar, and Table views).

<table>
  <tr>
    <td width="50%" align="center">
      <img src="src/assets/product_images/Light_Theme_space_view_page_sequence_1.png" alt="Scripty Space View — Light Mode" width="100%" />
      <br />
      <sub><strong>Light Mode</strong> — Warm editorial paper palette</sub>
    </td>
    <td width="50%" align="center">
      <img src="src/assets/product_images/Dark_Theme_space_view_page_sequence_1.png" alt="Scripty Space View — Dark Mode" width="100%" />
      <br />
      <sub><strong>Dark Mode</strong> — Warm Espresso Studio palette</sub>
    </td>
  </tr>
</table>

---

### 2. Typewriter & Night Writer Modes
Write with a tactile **Typewriter Carriage Slider** anchored directly beneath your active line and a soft, viewport-bounded **Night Writer** torch beam (`20°–160°`) that tracks your live caret.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="src/assets/product_images/light_theme_Type_write_mode_script_write_page_sequence_2.png" alt="Scripty Typewriter Mode — Light Mode" width="100%" />
      <br />
      <sub><strong>Light Mode (Day Writer)</strong> — Aged paper grain &amp; 3D carriage knob</sub>
    </td>
    <td width="50%" align="center">
      <img src="src/assets/product_images/Dark_theme_Type_write_mode_script_write_page_sequence_2.png" alt="Scripty Night Writer Mode — Dark Mode" width="100%" />
      <br />
      <sub><strong>Dark Mode (Night Writer)</strong> — Knob-projected torch beam &amp; LED indicators</sub>
    </td>
  </tr>
</table>

---

### 3. Standard Editorial Script Editor
A distraction-free block editor supporting headings, checklists, callouts, quotes, collapsible sections, tables, inline images, and voiceover notes—with overlay properties and Find &amp; Replace that stay out of your way while typing.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="src/assets/product_images/light_theme_Standard_mode_script_write_page_sequence_3.png" alt="Scripty Standard Editor — Light Mode" width="100%" />
      <br />
      <sub><strong>Light Mode</strong> — Clean paper sheet &amp; slide-over properties</sub>
    </td>
    <td width="50%" align="center">
      <img src="src/assets/product_images/Dark_theme_Standard_mode_script_write_page_sequence_3.png" alt="Scripty Standard Editor — Dark Mode" width="100%" />
      <br />
      <sub><strong>Dark Mode</strong> — Low-glare espresso sheet &amp; crisp ink contrast</sub>
    </td>
  </tr>
</table>

---

### 4. Dual Font Harmony
Pair independent **Primary** and **Secondary** fonts (such as English + Bangla) across the app interface and per-script/template typography—with automatic system font discovery, persistent local `.ttf`/`.otf`/`.woff2` loading, and a cached Google Fonts catalog.

<p align="center">
  <img src="src/assets/product_images/Dual_font_hermony_feature_Secuence_4.png" alt="Scripty Dual Font Harmony — Primary and Secondary Typography" width="100%" />
  <br />
  <sub><strong>Dual Font Harmony</strong> — Independent Primary &amp; Secondary font stacks for multi-script workflows</sub>
</p>

---

## Key Features

- **Block Editor & Shortcuts:** Press `/` for slash commands, `Shift + Enter` for soft poetry/dialogue line breaks, and `Alt + Enter` to insert a new collapsible section below.
- **Templates & Custom Metadata:** Save reusable `#template` layouts and track custom fields, single-star decimal ratings, and customizable SVG progress rings.
- **Large-Document Responsiveness:** Viewport-virtualized editor rendering, 100-step structural-sharing Undo/Redo, and segmented `schemaVersion: 3` chunk storage.
- **Word (`.docx`) & PDF Workflows:** Import `.docx` documents (preserving embedded body images, multi-line tables, and inline formatting) and export clean `.docx` or paginated PDFs.
- **Crash-Safe Local Storage & Backups:** Atomic `.tmp` + `fsync` + `.bak` writes, `quarantine/` preservation, `pre-update` / `pre-switch` snapshots, safe Main/Backup folder switching with optional `history/` migration, and `downgradeLock` protection.
- **Archive Retention & Media Safety:** Soft-delete scripts to Archive (`3`, `5`, `30` days, or custom retention) with reference-checked media cleanup—uploaded images and posters survive even if original files are moved or deleted.
- **In-App Updates:** Built-in GitHub Releases checker in **Settings → Updates** with release notes viewer, optional permissionless **Auto-update**, and desktop notifications.

---

## Getting Started

### Option 1: Windows Installer (End Users)
1. Download **`Scripty-Setup-1.0.1.exe`** (and **`SHA256SUMS.txt`**) from the [Latest Release](https://github.com/shaikhnafiz/scripty/releases/latest).
2. *(Optional)* Verify the installer checksum in PowerShell:
   ```powershell
   Get-FileHash .\Scripty-Setup-1.0.1.exe -Algorithm SHA256
   ```
3. Run the installer and launch **Scripty**.

### Option 2: Run From Source (Developers)
**Prerequisites:** Node.js (v20+) and npm on Windows.

```powershell
# 1. Clone the repository
git clone https://github.com/shaikhnafiz/scripty.git
cd scripty

# 2. Install dependencies
npm install

# 3. Launch the Electron + Vite HMR desktop app in dev mode
npm run start
```

Other available scripts:
- `npm run lint` — Run `oxlint` across the workspace
- `npm run build` — Type-check (`tsc -b`) and build production frontend (`vite build`)
- `npm run verify:version` — Verify single-source `package.json` version wiring
- `npm run release:win` — Build Windows NSIS installer, `.blockmap`, `latest.yml`, and `SHA256SUMS.txt` into `Release Ready/`

---

## Tech Stack & Architecture

| Layer | Technology / Module |
| :--- | :--- |
| **Desktop Shell & IPC** | Electron 45 ([`electron/main.cjs`](electron/main.cjs), [`electron/preload.cjs`](electron/preload.cjs)) |
| **Local Storage Engine** | Segmented JSON (`schemaVersion: 3`) + `scripty-media://` protocol ([`electron/workspaceStorage.cjs`](electron/workspaceStorage.cjs)) |
| **Frontend UI** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons |
| **Import / Export** | `docx` (Web Worker export), `fflate` (`.docx` import), `jspdf` + `html2canvas-pro` (PDF) |
| **Auto-Updates** | `electron-updater` (GitHub Releases + REST fallback) |

---

## Contributing & License

Contributions, bug reports, and feature suggestions are welcome via [GitHub Issues](https://github.com/shaikhnafiz/scripty/issues) and Pull Requests.

*Note: This repository is currently marked `"private": true` in `package.json` and does not include an open-source `LICENSE` file.*
