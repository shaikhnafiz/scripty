<p align="center">
  <img src="src/assets/Scripty_logo.svg" alt="Scripty Logo" width="88" />
</p>

<h1 align="center">Scripty</h1>

<p align="center">
  <strong>A calm, private writing home for video scripts, stories, and creative ideas—saved right on your computer.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Windows-800020?style=flat-square" alt="Platform: Windows" />
  <img src="https://img.shields.io/badge/Mode-Local--First%20%26%20Offline-D45060?style=flat-square" alt="Mode: Local-First" />
  <a href="https://github.com/shaikhnafiz/scripty/releases/latest">
    <img src="https://img.shields.io/github/v/release/shaikhnafiz/scripty?style=flat-square&color=800020&label=Release&fallback=v1.0.0" alt="Latest Release" />
  </a>
</p>

---

## What Is Scripty?

**Scripty** is an easy, distraction-free writing studio designed to give solo creators and writers the clean organization of Notion—without the clutter, account sign-ins, or steep learning curve.

Every script, poster, note, and backup stays right on your own PC, ready to open anytime—even without an internet connection.

---

## Who It’s For

- **YouTubers & Video Creators:** Keep hooks, outlines, voiceover notes, shoot status, and video posters organized by channel or series.
- **Short-Form Creators (Reels & Shorts):** Draft punchy vertical scripts, save repeatable formats as templates, and track what is ready to record or publish.
- **Story Writers & Poets:** Write comfortably with smooth line breaks (`Shift + Enter`), soft focus lighting at night, and clean typography built for long sessions.
- **Solo Writers Who Value Privacy:** Work fast in a personal desktop library with zero subscriptions, zero sync headaches, and full ownership of your files.

---

## Key Features

### Spaces, Posters & Visual Organization
- Group your work into custom **Spaces** (such as *Movies*, *Facebook Reels*, or *Shorts*) with your own icons, colors, and cover images.
- Browse scripts as crisp **2:3 Poster Cards**, **Thumbnails**, **Calendar Timelines**, or **Tables**.

### Distraction-Free Script Editor & Writing Modes
- **Three Visual Modes:** Switch cleanly between **Standard**, **Day Writer** (warm paper canvas), and **Night Writer** (soft spotlight beam following where you type).
- **Comfortable Typography:** Pick separate primary and secondary fonts for English, Bangla, or other scripts—and save custom font styles per script or template.
- **Effortless Formatting:** Press `/` anywhere for headings, checklists, callouts, quotes, collapsible sections, tables, images, or voiceover notes. Press `Shift + Enter` for neat poem/dialogue line breaks, and `Alt + Enter` to start a new section below.

### Templates, Properties & Safe Archive
- **Saved Templates (`#`):** Turn any favorite script layout into a reusable template—complete with sections, font sizes, and custom details—and insert it anytime.
- **Custom Script Details:** Track genre, release year, status, uploaded checklists, single-star ratings, and visual progress rings in the slide-over inspector.
- **Archive First, Never Instant Loss:** Deleting a script moves it safely to **Archive** with a countdown timer (`3`, `5`, `30` days, or your own custom schedule) so you can restore mistakes anytime.

### Automatic Saving, Backups & Peace of Mind
- **Always Saved Automatically:** Changes save silently as you write and finish saving safely whenever you close the app.
- **Folder Backups & Recovery:** Pick your own **Main Folder** and optional **Backup Folder** in Settings for automatic mirror copies and one-click safety snapshots.
- **Built-In Protections:** Even if something unexpected happens during a power cut or app update, Scripty keeps automatic safety copies so your writing stays safe.

### Easy Sharing & Updates
- **Export Anytime:** Export finished scripts cleanly to **Word (`.docx`)** or **PDF** ready to share or print.
- **In-App Update Checker:** Check for new releases right inside **Settings → Updates**, view release notes, and update smoothly with an automatic backup taken beforehand.

---

## Quick Start

1. **Download the Installer:** Head to the [Releases page](https://github.com/shaikhnafiz/scripty/releases/latest) and download **`Scripty-Setup-1.0.0.exe`** (or the latest release).
2. **Install & Launch:** Run the installer, choose your install folder, and open **Scripty**.
3. **Create a Space & Write:** Pick a Space in the sidebar, click **New Script**, add a poster or custom details if you like, and start writing right away.
4. **Optional Safety Backup:** Open **Settings → Folders & Backup** to choose an extra folder (or external drive) where Scripty can keep an automatic backup copy.

---

## File Verification (Checksum Check)

Before running a downloaded installer, you can confirm it matches the official release checksum so you know the file hasn't been altered or corrupted during download:

1. Download **`SHA256SUMS.txt`** alongside **`Scripty-Setup-1.0.0.exe`** from the [Releases page](https://github.com/shaikhnafiz/scripty/releases/latest) (checksums are also listed in each release's notes).
2. Open **PowerShell** in your Downloads folder and run:
   ```powershell
   Get-FileHash .\Scripty-Setup-1.0.0.exe -Algorithm SHA256
   ```
3. Confirm the printed hash matches the `Scripty-Setup-1.0.0.exe` line inside `SHA256SUMS.txt`.
