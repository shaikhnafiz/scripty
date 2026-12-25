<p align="center">
  <img src="src/assets/product_images/app_banner.png" alt="Scripty — Free Offline Scriptwriting Studio for Windows" width="100%" />
</p>

<p align="center">
  <strong>A free, open-source, local-first offline scriptwriting studio for Windows  crafted for solo YouTubers, video essayists, and storytellers.</strong>
</p>

<p align="center">
  <a href="https://github.com/shaikhnafiz/scripty"><img src="https://img.shields.io/github/stars/shaikhnafiz/scripty?style=plastic&logo=github&color=yellow" alt="GitHub Stars" /></a>
  <a href="https://github.com/shaikhnafiz/scripty/releases/latest"><img src="https://img.shields.io/github/v/release/shaikhnafiz/scripty?style=plastic&logo=github&color=blue" alt="Latest Release" /></a>
  <a href="https://github.com/shaikhnafiz/scripty/releases"><img src="https://img.shields.io/github/downloads/shaikhnafiz/scripty/total?style=plastic&logo=github&color=brightgreen" alt="Total Downloads" /></a>
  <a href="https://github.com/shaikhnafiz/scripty/blob/main/LICENSE"><img src="https://img.shields.io/github/license/shaikhnafiz/scripty?style=plastic&logo=github" alt="License" /></a>
  <img src="https://img.shields.io/badge/Open%20Source-%E2%9D%A4-red?style=plastic" alt="Open Source" />
  <a href="https://github.com/shaikhnafiz/scripty"><img src="https://img.shields.io/github/watchers/shaikhnafiz/scripty?style=plastic&logo=github&color=blue" alt="GitHub Watchers" /></a>
  <a href="https://shaikhnafiz.github.io/scripty/"><img src="https://img.shields.io/badge/Scripty-visit_live_website-brightgreen?style=plastic&logo=web&logoColor=white" alt="Scripty Live Website" /></a>
</p>

<p align="center">
  <a href="#overview">Overview</a> •
  <a href="#feature-showcase">Showcase</a> •
  <a href="#key-features">Key Features</a> •
  <a href="#built-for-solo-creators">Built for Solo Creators</a> •
  <a href="#download--updates">Download &amp; Updates</a> •
  <a href="#privacy--offline-first">Privacy</a> •
  <a href="#tech-stack--architecture">Architecture</a> •
  <a href="#license">License</a>
</p>

---

## Overview

**Scripty** is a **free**, **open-source**, **local-first** **offline scriptwriting studio for Windows** designed as dedicated **YouTube scriptwriting software** and a **video essay &amp; documentary script organizer**. Built with **Electron**, **React**, and **TypeScript**, it serves as a calm, **distraction-free writing app for solo creators** who want visual project organization without subscriptions, sign-ins, or cloud lock-in.

Write in classic paper Light mode or the **Warm Espresso Studio dark theme**, step into **Typewriter Mode** or the **Night Writer focus mode** with subtle torch lighting, and keep every script, poster, template, font, and backup safely stored on your own Windows drive. Explore the [official Scripty website](https://shaikhnafiz.github.io/scripty/) or grab the latest release directly from [GitHub Releases](https://github.com/shaikhnafiz/scripty/releases/latest).

---

## Feature Showcase

### 1. Spaces & Visual Library
Organize scripts into custom **Spaces** with personalized icons, accent colors, cover avatars, and multiple layouts (Poster cards, Thumbnails, Calendar, and Table views).

<p align="center">
  <img src="src/assets/product_images/Light_Theme_space_view_page_sequence_1.png" alt="Scripty Space View — Light Mode" width="100%" />
  <br />
  <sub><strong>Light Mode</strong> — Warm editorial paper palette</sub>
</p>

<p align="center">
  <img src="src/assets/product_images/Dark_Theme_space_view_page_sequence_1.png" alt="Scripty Space View — Dark Mode" width="100%" />
  <br />
  <sub><strong>Dark Mode</strong> — Warm Espresso Studio palette</sub>
</p>

---

### 2. Typewriter & Night Writer Modes
Write with a tactile **Typewriter Carriage Slider** anchored directly beneath your active line and a soft, viewport-bounded **Night Writer** torch beam that tracks your live caret.

<p align="center">
  <img src="src/assets/product_images/light_theme_Type_write_mode_script_write_page_sequence_2.png" alt="Scripty Typewriter Mode — Light Mode" width="100%" />
  <br />
  <sub><strong>Light Mode (Day Writer)</strong> — Aged paper grain &amp; 3D carriage knob</sub>
</p>

<p align="center">
  <img src="src/assets/product_images/Dark_theme_Type_write_mode_script_write_page_sequence_2.png" alt="Scripty Night Writer Mode — Dark Mode" width="100%" />
  <br />
  <sub><strong>Dark Mode (Night Writer)</strong> — Knob-projected torch beam &amp; LED indicators</sub>
</p>

---

### 3. Standard Editorial Script Editor
A distraction-free block editor supporting headings, checklists, callouts, quotes, collapsible sections, tables, inline images, audio cues, and theme-aware highlights with overlay properties that tuck out of the way as you write.

<p align="center">
  <img src="src/assets/product_images/light_theme_Standard_mode_script_write_page_sequence_3.png" alt="Scripty Standard Editor — Light Mode" width="100%" />
  <br />
  <sub><strong>Light Mode</strong> — Clean paper sheet &amp; slide-over properties</sub>
</p>

<p align="center">
  <img src="src/assets/product_images/Dark_theme_Standard_mode_script_write_page_sequence_3.png" alt="Scripty Standard Editor — Dark Mode" width="100%" />
  <br />
  <sub><strong>Dark Mode</strong> — Low-glare Warm Espresso Studio sheet &amp; crisp ink contrast</sub>
</p>

---

### 4. Dual Font Harmony
Pair independent **Primary** and **Secondary** fonts (such as English + Bangla) across the app interface and per-script/template typography with automatic system font discovery, persistent local `.ttf`/`.otf`/`.woff2` loading, and 1,500+ cached Google Fonts.

<p align="center">
  <img src="src/assets/product_images/Dual_font_hermony_feature_Secuence_4.png" alt="Scripty Dual Font Harmony — Primary and Secondary Typography" width="100%" />
  <br />
  <sub><strong>Dual Font Harmony</strong> — Independent Primary &amp; Secondary font stacks for multi-script workflows</sub>
</p>

---

## Key Features

- **Typewriter Mode & Night Writer Focus Mode:** Anchor your eyes with a live caret spotlight, physical carriage dial, and paper-grain lighting without changing how your finished script reads.
- **Warm Espresso Studio Dark Theme & Theme-Aware Highlights:** Seamlessly switch between Light, Dark, and System themes while keeping highlighted text and blocks readable in both palettes.
- **Block Editor & Writing Shortcuts:** Press `/` for slash blocks, `#` for reusable script templates, `Shift + Enter` for soft poetry/dialogue line breaks, and `Alt + Enter` to insert a new section below.
- **Word (`.docx`) & PDF Workflows:** Import `.docx` documents (with embedded body images, tables, and formatting) and export polished `.docx` files or printable PDFs.
- **Dual Font Harmony:** Pair custom local, system, or cached Google Fonts independently for UI chrome and individual scripts.

---

## Built for Solo Creators

- **Visual Space Organization:** Separate YouTube channels, documentaries, Shorts, Reels, or story drafts into dedicated Spaces with custom covers, star ratings, and progress rings.
- **Reusable Templates & Custom Properties:** Turn any script into a template and track status, genre, year, or custom progress/rating metadata cleanly across Space cards.
- **Safe Media & Soft Archive:** Imported thumbnails, posters, and inline images live inside your workspace folder so moving or clearing Downloads never breaks them, and archived scripts stay recoverable before retention cleanup.
- **In-App Feedback:** Share bug reports, feature requests, optional ratings, or appreciation directly from **Settings → Developer Info → Feedback** via GitHub or WhatsApp.

---

## Download & Updates

### Option 1: Windows Installer (End Users)
1. Download **`Scripty-Setup-1.0.3.exe`** (and **`SHA256SUMS.txt`**) from the [Latest Release (`v1.0.3`)](https://github.com/shaikhnafiz/scripty/releases/latest) or via the [Scripty Landing Page](https://shaikhnafiz.github.io/scripty/).
2. *(Optional)* Verify the installer checksum in PowerShell:
   ```powershell
   Get-FileHash .\Scripty-Setup-1.0.3.exe -Algorithm SHA256
   ```
3. Run the installer, launch **Scripty**, and optionally enable **Auto-update** in **Settings → Updates** for quiet background updates.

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

Available npm scripts:
- `npm run lint` — Run `oxlint` across the workspace
- `npm run build` — Type-check (`tsc -b`) and build production frontend (`vite build`)
- `npm run verify:version` — Verify single-source `package.json` version wiring
- `npm run release:win` — Build Windows NSIS installer, `.blockmap`, `latest.yml`, and `SHA256SUMS.txt` into `Release Ready/`

---

## Privacy & Offline-First

Scripty requires **zero accounts**, **zero subscriptions**, and **zero internet connection** to write, organize, or export scripts:

- **100% Local Data Ownership:** All scripts (`schemaVersion: 3` segmented JSON), Spaces, media assets, custom fonts, and mirror backups stay strictly in the folders you choose on your computer.
- **Zero Telemetry or Tracking:** Scripty collects no personal data, usage analytics, or script contents.
- Read the full [Privacy Policy](https://shaikhnafiz.github.io/scripty/privacy.html) for details on optional user-initiated actions (update checks, Google Fonts downloads, and Feedback links).

---

## Tech Stack & Architecture

| Layer | Technology / Module |
| :--- | :--- |
| **Desktop Shell & IPC** | Electron 45 ([`electron/main.cjs`](electron/main.cjs), [`electron/preload.cjs`](electron/preload.cjs)) |
| **Local Storage Engine** | Atomic segmented JSON (`schemaVersion: 3`) + `downgradeLock` + `scripty-media://` protocol ([`electron/workspaceStorage.cjs`](electron/workspaceStorage.cjs)) |
| **Frontend UI** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons |
| **Import / Export** | `docx` (Web Worker export), `fflate` (`.docx` import), `jspdf` + `html2canvas-pro` (PDF) |
| **Auto-Updates** | `electron-updater` (GitHub Releases + REST fallback) |

---

## License

Scripty is free and open-source software licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see the repository [LICENSE](LICENSE) file or the [Web License Summary](https://shaikhnafiz.github.io/scripty/license.html).  
Created by **Nafiz Barakah** · Bug reports &amp; contributions welcome on [GitHub Issues](https://github.com/shaikhnafiz/scripty/issues).
