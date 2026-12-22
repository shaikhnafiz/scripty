import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  CloudOff,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type { AppUpdateStatus } from '../vite-env';
import {
  buildDualFontStack,
  ensureGoogleFontCached,
  getSystemFontFamilies,
  GoogleFontLoadError,
  loadLocalFontFile,
  removeCustomFontAssets,
} from '../services/fonts/fontLoader';
import {
  type GoogleFontCatalogEntry,
  loadGoogleFontsCatalog,
} from '../services/fonts/googleFontsCatalog';
import type { FolderConnectionStatus } from '../services/storage/StorageAdapter';
import type { AppSettings, CustomFont } from '../types/scripty';
import {
  ARCHIVE_RETENTION_PRESETS,
  clampRetentionDays,
  MAX_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
} from '../utils/archive';
import { useAppVersion } from '../utils/appVersion';
import { FontPickerDropdown } from './FontPickerDropdown';
import { Tooltip } from './Tooltip';

interface SettingsViewProps {
  settings: AppSettings;
  folderStatus: FolderConnectionStatus;
  onUpdateSettings: (next: AppSettings) => void;
  onPickMainFolder: () => Promise<void>;
  onPickBackupFolder: () => Promise<void>;
  onRunBackupNow: () => Promise<void>;
}

const GITHUB_RELEASES_URL = 'https://github.com/shaikhnafiz/scripty/releases';
const GITHUB_LATEST_RELEASE_API = 'https://api.github.com/repos/shaikhnafiz/scripty/releases/latest';

function compareSemverStrings(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split(/[-+]/)[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  folderStatus,
  onUpdateSettings,
  onPickMainFolder,
  onPickBackupFolder,
  onRunBackupNow,
}) => {
  const appVersion = useAppVersion();
  const [backingUp, setBackingUp] = useState(false);
  const defaultRetention = clampRetentionDays(settings.defaultArchiveRetentionDays ?? 30);
  const [retentionMode, setRetentionMode] = useState<'preset' | 'custom'>(
    (ARCHIVE_RETENTION_PRESETS as readonly number[]).includes(defaultRetention)
      ? 'preset'
      : 'custom'
  );
  const [customRetentionInput, setCustomRetentionInput] = useState(String(defaultRetention));

  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const [googleFonts, setGoogleFonts] = useState<GoogleFontCatalogEntry[]>([]);
  const [loadingFont, setLoadingFont] = useState<{
    target: 'primary' | 'secondary';
    family: string;
  } | null>(null);
  const [fontNotice, setFontNotice] = useState<string | null>(null);

  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus>({
    state: 'idle',
    currentVersion: appVersion,
    releaseUrl: GITHUB_RELEASES_URL,
  });
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);

  const primaryFontInputRef = useRef<HTMLInputElement>(null);
  const secondaryFontInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void getSystemFontFamilies().then((list) => {
      if (active) setSystemFonts(list);
    });
    void loadGoogleFontsCatalog().then((catalog) => {
      if (active) setGoogleFonts(catalog);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const desktop = window.scriptyDesktop;
    if (!desktop) return;
    let mounted = true;
    void desktop.getUpdateStatus?.().then((status) => {
      if (mounted && status) {
        setUpdateStatus(status);
      }
    });
    const unsubscribe = desktop.onUpdateStatus?.((status) => {
      setUpdateStatus(status);
    });
    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (!releaseNotesOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setReleaseNotesOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [releaseNotesOpen]);

  const handleCheckForUpdates = async () => {
    const desktop = window.scriptyDesktop;
    if (desktop?.checkForUpdates) {
      setUpdateStatus((prev) => ({ ...prev, state: 'checking', message: undefined }));
      const next = await desktop.checkForUpdates();
      setUpdateStatus(next);
      if (next.state === 'available') {
        setReleaseNotesOpen(true);
      }
      return;
    }

    // Fallback when running outside Electron preload
    setUpdateStatus({
      state: 'checking',
      currentVersion: appVersion,
      releaseUrl: GITHUB_RELEASES_URL,
    });
    try {
      const response = await fetch(GITHUB_LATEST_RELEASE_API, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (response.status === 404) {
        setUpdateStatus({
          state: 'up-to-date',
          currentVersion: appVersion,
          latestVersion: appVersion,
          releaseUrl: GITHUB_RELEASES_URL,
          message: 'You are up to date (no GitHub releases published yet).',
        });
        return;
      }
      if (!response.ok) {
        throw new Error(`GitHub returned status ${response.status}.`);
      }
      const data = (await response.json()) as {
        tag_name?: string;
        name?: string;
        body?: string;
        html_url?: string;
        published_at?: string;
      };
      const latestVersion = (data.tag_name || '').replace(/^v/i, '') || appVersion;
      const releaseUrl = data.html_url || GITHUB_RELEASES_URL;
      if (compareSemverStrings(latestVersion, appVersion) > 0) {
        setUpdateStatus({
          state: 'available',
          currentVersion: appVersion,
          latestVersion,
          releaseName: data.name || data.tag_name || `v${latestVersion}`,
          releaseNotes: (data.body || '').trim(),
          releaseUrl,
          publishedAt: data.published_at,
          canAutoDownload: false,
        });
        setReleaseNotesOpen(true);
      } else {
        setUpdateStatus({
          state: 'up-to-date',
          currentVersion: appVersion,
          latestVersion,
          releaseUrl,
          message: 'You are on the latest version.',
        });
      }
    } catch {
      setUpdateStatus({
        state: 'error',
        currentVersion: appVersion,
        releaseUrl: GITHUB_RELEASES_URL,
        message: 'Could not reach GitHub Releases. Check your connection and try again.',
      });
    }
  };

  const handleOpenReleaseUrl = async (url?: string) => {
    const target = url || updateStatus.releaseUrl || GITHUB_RELEASES_URL;
    if (window.scriptyDesktop?.openExternal) {
      await window.scriptyDesktop.openExternal(target);
    } else {
      window.open(target, '_blank', 'noopener,noreferrer');
    }
  };

  const handleDownloadOrInstallUpdate = async () => {
    const desktop = window.scriptyDesktop;
    if (updateStatus.state === 'downloaded' && desktop?.installUpdate) {
      await desktop.installUpdate();
      return;
    }
    if (desktop?.downloadUpdate && updateStatus.canAutoDownload) {
      await desktop.downloadUpdate();
      return;
    }
    await handleOpenReleaseUrl(updateStatus.releaseUrl);
  };

  const handleLoadFontFile = async (file: File, target: 'primary' | 'secondary') => {
    setFontNotice(null);
    const loaded = await loadLocalFontFile(file, target);
    if (!loaded) {
      setFontNotice('Please select a valid .ttf, .otf, or .woff2 font file.');
      return;
    }

    const filtered = settings.customFonts.filter(
      (f) => f.family.toLowerCase() !== loaded.family.toLowerCase()
    );
    onUpdateSettings({
      ...settings,
      customFonts: [...filtered, loaded],
      englishFont: target === 'primary' ? loaded.family : settings.englishFont,
      banglaFont: target === 'secondary' ? loaded.family : settings.banglaFont,
    });
  };

  const handleSelectGoogleFont = async (
    entry: GoogleFontCatalogEntry,
    target: 'primary' | 'secondary'
  ) => {
    setFontNotice(null);
    setLoadingFont({ target, family: entry.family });
    try {
      const { font, alreadyCached } = await ensureGoogleFontCached(
        entry,
        target,
        settings.customFonts
      );

      const nextCustomFonts = alreadyCached
        ? settings.customFonts
        : [
            ...settings.customFonts.filter(
              (f) => f.family.toLowerCase() !== font.family.toLowerCase()
            ),
            font,
          ];

      onUpdateSettings({
        ...settings,
        customFonts: nextCustomFonts,
        englishFont: target === 'primary' ? font.family : settings.englishFont,
        banglaFont: target === 'secondary' ? font.family : settings.banglaFont,
      });
    } catch (err) {
      if (err instanceof GoogleFontLoadError) {
        setFontNotice(err.message);
      } else {
        setFontNotice(
          `Could not download "${entry.family}". Your current font was kept active.`
        );
      }
    } finally {
      setLoadingFont(null);
    }
  };

  const handleRemoveCustomFont = async (font: CustomFont) => {
    await removeCustomFontAssets(font);
    const remaining = settings.customFonts.filter((f) => f.id !== font.id);
    onUpdateSettings({
      ...settings,
      customFonts: remaining,
      englishFont:
        settings.englishFont.toLowerCase() === font.family.toLowerCase()
          ? 'Inter'
          : settings.englishFont,
      banglaFont:
        settings.banglaFont.toLowerCase() === font.family.toLowerCase()
          ? 'Noto Sans Bengali'
          : settings.banglaFont,
    });
  };

  const primaryCustom = settings.customFonts.filter(
    (f) => f.scriptTarget === 'primary' || f.scriptTarget === 'english'
  );
  const secondaryCustom = settings.customFonts.filter(
    (f) => f.scriptTarget === 'secondary' || f.scriptTarget === 'bangla'
  );
  const previewStack = buildDualFontStack(settings.englishFont, settings.banglaFont);

  return (
    <div className="h-full overflow-y-auto px-8 py-9 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 pb-7 border-b border-[#800020]/[0.1]">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight text-[#1D1D1F]">Settings</h1>
          <p className="text-[15px] text-[#6E6E73] mt-1">
            Workspace folders, backups, app typography, archive retention, and desktop updates.
          </p>
        </div>
        <span className="inline-flex items-center px-3 py-1 sq-xs bg-[#F3E6D5]/80 border border-[#800020]/[0.12] text-[14px] font-semibold text-[#800020] tabular-nums">
          Scripty v{appVersion}
        </span>
      </div>

      {/* Folders & Backup */}
      <section className="py-8 border-b border-[#800020]/[0.1] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-5 h-5 text-[#800020] shrink-0" />
            <div>
              <h2 className="text-[19px] font-semibold text-[#1D1D1F]">Folders & Backup</h2>
              <p className="text-[14px] text-[#6E6E73]">
                Choose where Scripty saves your work and keeps a mirror copy.
              </p>
            </div>
          </div>

          <button
            onClick={async () => {
              setBackingUp(true);
              await onRunBackupNow();
              setBackingUp(false);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[#FFF9F2] border border-[#800020]/[0.14] hover:bg-[#F3E6D5]/80 text-[14px] font-medium text-[#1D1D1F] transition-colors"
          >
            <RefreshCw className={`w-4 h-4 text-[#800020] ${backingUp ? 'animate-spin' : ''}`} />
            <span>Backup Now</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] font-semibold uppercase tracking-wider text-[#86868B]">
                Main Folder
              </div>
              <div className="text-[16px] font-semibold text-[#1D1D1F] truncate mt-1">
                {folderStatus.mainFolderName || settings.mainFolderName || 'App Storage (Default)'}
              </div>
              <p className="text-[14px] text-[#6E6E73] mt-0.5 leading-snug">
                Stores your active scripts, spaces, posters, and media.
              </p>
            </div>
            <button
              onClick={onPickMainFolder}
              disabled={!folderStatus.fsSupported}
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[#800020] disabled:opacity-40 text-white text-[14px] font-medium hover:bg-[#D45060] transition-colors"
            >
              <FolderOpen className="w-4 h-4" />
              <span>Select</span>
            </button>
          </div>

          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] font-semibold uppercase tracking-wider text-[#86868B]">
                Backup Folder
              </div>
              <div className="text-[16px] font-semibold text-[#1D1D1F] truncate mt-1">
                {folderStatus.backupFolderName || settings.backupFolderName || 'Not selected'}
              </div>
              <p className="text-[14px] text-[#6E6E73] mt-0.5 leading-snug">
                {settings.lastBackupAt
                  ? `Last mirrored: ${new Date(settings.lastBackupAt).toLocaleTimeString()}`
                  : 'Keeps an automatic mirror copy for safety.'}
              </p>
            </div>
            <button
              onClick={onPickBackupFolder}
              disabled={!folderStatus.fsSupported}
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[#FFF9F2] border border-black/[0.1] disabled:opacity-40 text-[#1D1D1F] text-[14px] font-medium hover:bg-[#F3E6D5]/70 transition-colors"
            >
              <ShieldCheck className="w-4 h-4 text-[#800020]" />
              <span>Select</span>
            </button>
          </div>
        </div>

        <div className="pt-1 flex flex-wrap items-center justify-between gap-3 text-[14px] text-[#6E6E73]">
          <div className="flex items-center gap-2.5">
            <CloudOff className="w-4 h-4 text-[#86868B] shrink-0" />
            <span>
              <strong className="text-[#3A3A3C]">Google Drive Sync:</strong> Coming soon — local
              storage only for now.
            </span>
          </div>
          <span className="px-2.5 py-0.5 sq-xs bg-[#F3E6D5]/90 text-[#800020] text-[14px] font-medium shrink-0">
            Coming Soon
          </span>
        </div>
      </section>

      {/* Primary & Secondary Fonts */}
      <section className="py-8 border-b border-[#800020]/[0.1] space-y-6">
        <div className="flex items-center gap-2.5">
          <Type className="w-5 h-5 text-[#D45060] shrink-0" />
          <div>
            <h2 className="text-[19px] font-semibold text-[#1D1D1F]">
              App UI Fonts (Primary & Secondary)
            </h2>
            <p className="text-[14px] text-[#6E6E73]">
              Applies to Scripty&apos;s interface chrome. Individual scripts keep their own writing
              fonts.
            </p>
          </div>
        </div>

        <input
          ref={primaryFontInputRef}
          type="file"
          accept=".ttf,.otf,.woff2"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleLoadFontFile(f, 'primary');
            e.target.value = '';
          }}
        />
        <input
          ref={secondaryFontInputRef}
          type="file"
          accept=".ttf,.otf,.woff2"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleLoadFontFile(f, 'secondary');
            e.target.value = '';
          }}
        />

        {fontNotice && (
          <div className="px-4 py-3 sq-md bg-[#FFF9F2] border border-[#D45060]/30 flex items-center justify-between gap-3 text-[14px] text-[#800020]">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{fontNotice}</span>
            </div>
            <Tooltip content="Dismiss notice" side="top">
              <button
                type="button"
                onClick={() => setFontNotice(null)}
                aria-label="Dismiss font notice"
                className="p-1 sq-xs text-[#800020]/70 hover:text-[#800020] hover:bg-[#F3E6D5]/70 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </Tooltip>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Primary Font Column */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <label className="text-[14px] font-semibold uppercase tracking-wider text-[#800020] block">
                  Primary Font
                </label>
                <span className="text-[14px] text-[#6E6E73]">English / Default</span>
              </div>
              <Tooltip content="Load font file (.ttf, .otf, .woff2)" side="top">
                <button
                  type="button"
                  onClick={() => primaryFontInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm bg-[#FFF9F2] border border-black/[0.09] hover:border-[#D45060]/50 text-[14px] font-medium text-[#1D1D1F] transition-colors shrink-0"
                >
                  <Upload className="w-4 h-4 text-[#800020]" />
                  <span>Load Font</span>
                </button>
              </Tooltip>
            </div>

            <FontPickerDropdown
              ariaLabel="Primary Font"
              target="primary"
              value={settings.englishFont}
              customFonts={settings.customFonts}
              systemFonts={systemFonts}
              googleFonts={googleFonts}
              loadingGoogleFamily={
                loadingFont?.target === 'primary' ? loadingFont.family : null
              }
              onSelectFont={(family) =>
                onUpdateSettings({ ...settings, englishFont: family })
              }
              onSelectGoogleFont={(entry) => handleSelectGoogleFont(entry, 'primary')}
            />

            {primaryCustom.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {primaryCustom.map((f) => (
                  <span
                    key={f.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs bg-[#FFF9F2] border border-black/[0.08] text-[14px]"
                  >
                    <span>{f.family}</span>
                    <span className="text-[14px] text-[#86868B]">
                      {f.source === 'google' ? 'Cached' : `.${f.format}`}
                    </span>
                    <Tooltip content="Remove saved font" side="top">
                      <button
                        type="button"
                        onClick={() => void handleRemoveCustomFont(f)}
                        aria-label={`Remove ${f.family}`}
                        className="text-[#86868B] hover:text-[#D45060]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </Tooltip>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Secondary Font Column */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <label className="text-[14px] font-semibold uppercase tracking-wider text-[#800020] block">
                  Secondary Font
                </label>
                <span className="text-[14px] text-[#6E6E73]">
                  Bangla / Secondary script
                </span>
              </div>
              <Tooltip content="Load font file (.ttf, .otf, .woff2)" side="top">
                <button
                  type="button"
                  onClick={() => secondaryFontInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm bg-[#FFF9F2] border border-black/[0.09] hover:border-[#D45060]/50 text-[14px] font-medium text-[#1D1D1F] transition-colors shrink-0"
                >
                  <Upload className="w-4 h-4 text-[#800020]" />
                  <span>Load Font</span>
                </button>
              </Tooltip>
            </div>

            <FontPickerDropdown
              ariaLabel="Secondary Font"
              target="secondary"
              value={settings.banglaFont}
              customFonts={settings.customFonts}
              systemFonts={systemFonts}
              googleFonts={googleFonts}
              loadingGoogleFamily={
                loadingFont?.target === 'secondary' ? loadingFont.family : null
              }
              onSelectFont={(family) =>
                onUpdateSettings({ ...settings, banglaFont: family })
              }
              onSelectGoogleFont={(entry) => handleSelectGoogleFont(entry, 'secondary')}
            />

            {secondaryCustom.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {secondaryCustom.map((f) => (
                  <span
                    key={f.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs bg-[#FFF9F2] border border-black/[0.08] text-[14px]"
                  >
                    <span>{f.family}</span>
                    <span className="text-[14px] text-[#86868B]">
                      {f.source === 'google' ? 'Cached' : `.${f.format}`}
                    </span>
                    <Tooltip content="Remove saved font" side="top">
                      <button
                        type="button"
                        onClick={() => void handleRemoveCustomFont(f)}
                        aria-label={`Remove ${f.family}`}
                        className="text-[#86868B] hover:text-[#D45060]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </Tooltip>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Clean Live Preview Strip */}
        <div
          className="px-5 py-4 sq-md bg-[#FFF9F2]/90 border border-[#800020]/[0.1] space-y-1.5"
          style={{ fontFamily: previewStack }}
        >
          <div className="text-[14px] font-semibold uppercase tracking-wider text-[#86868B]">
            Live App UI Font Preview
          </div>
          <div className="text-[18px] font-semibold text-[#1D1D1F]">
            Shutter Island (2010) — রহস্যময় টাইম লুপ এবং সম্পূর্ণ গল্প ব্যাখ্যা
          </div>
          <div className="text-[15px] text-[#3A3A3C]">
            Primary interface text uses <strong>{settings.englishFont}</strong>, while secondary
            script text appears in <strong>{settings.banglaFont}</strong> (এবং বাংলা লেখা
            স্বয়ংক্রিয়ভাবে এই ফন্টে দেখাবে).
          </div>
        </div>
      </section>

      {/* Archive Retention */}
      <section className="py-8 border-b border-[#800020]/[0.1]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-[19px] font-semibold text-[#1D1D1F]">Archive Retention</h2>
            <p className="text-[14px] text-[#6E6E73] mt-0.5">
              Archived scripts are permanently removed after{' '}
              <strong className="text-[#800020]">{defaultRetention}</strong>{' '}
              {defaultRetention === 1 ? 'day' : 'days'} (default: 30 days).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="grid grid-cols-4 gap-1 p-1 sq-sm bg-[#F3E6D5]">
              {ARCHIVE_RETENTION_PRESETS.map((days) => {
                const active = retentionMode === 'preset' && defaultRetention === days;
                return (
                  <button
                    key={days}
                    type="button"
                    onClick={() => {
                      setRetentionMode('preset');
                      setCustomRetentionInput(String(days));
                      onUpdateSettings({ ...settings, defaultArchiveRetentionDays: days });
                    }}
                    className={`px-3 py-1.5 sq-xs text-[14px] font-semibold transition-all ${
                      active
                        ? 'bg-white text-[#800020] shadow-xs'
                        : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {days} days
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setRetentionMode('custom')}
                className={`px-3 py-1.5 sq-xs text-[14px] font-semibold transition-all ${
                  retentionMode === 'custom'
                    ? 'bg-white text-[#800020] shadow-xs'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                Custom
              </button>
            </div>

            {retentionMode === 'custom' && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={MIN_RETENTION_DAYS}
                  max={MAX_RETENTION_DAYS}
                  value={customRetentionInput}
                  onChange={(e) => {
                    setCustomRetentionInput(e.target.value);
                    const parsed = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(parsed) && parsed >= MIN_RETENTION_DAYS) {
                      onUpdateSettings({
                        ...settings,
                        defaultArchiveRetentionDays: clampRetentionDays(parsed),
                      });
                    }
                  }}
                  onBlur={() => setCustomRetentionInput(String(defaultRetention))}
                  aria-label="Custom default retention days"
                  className="w-20 px-2.5 py-1.5 sq-sm bg-[#FFF9F2] border border-black/[0.09] text-[14px] font-semibold tabular-nums outline-none focus:ring-2 focus:ring-[#D45060]/25"
                />
                <span className="text-[14px] text-[#6E6E73]">days</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Desktop Updates (GitHub Releases) */}
      <section className="py-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2.5">
              <ArrowUpCircle className="w-5 h-5 text-[#800020] shrink-0" />
              <h2 className="text-[19px] font-semibold text-[#1D1D1F]">Updates</h2>
              <span className="px-2.5 py-0.5 sq-xs bg-[#F3E6D5]/80 text-[#800020] text-[14px] font-semibold tabular-nums">
                v{appVersion}
              </span>
            </div>
            <p className="text-[14px] text-[#6E6E73]">
              Check GitHub Releases (<span className="font-medium text-[#3A3A3C]">shaikhnafiz/scripty</span>) for new desktop versions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {(updateStatus.state === 'available' || updateStatus.state === 'downloaded') && (
              <>
                <button
                  type="button"
                  onClick={() => setReleaseNotesOpen(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 sq-sm bg-[#FFF9F2] border border-[#800020]/[0.16] hover:bg-[#F3E6D5]/70 text-[14px] font-medium text-[#800020] transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Release Notes</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadOrInstallUpdate()}
                  className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-medium transition-colors"
                >
                  {updateStatus.state === 'downloaded' ? (
                    <>
                      <RotateCw className="w-4 h-4" />
                      <span>Restart to Update</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      <span>
                        {updateStatus.canAutoDownload ? 'Download & Install' : 'Download on GitHub'}
                      </span>
                    </>
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void handleCheckForUpdates()}
              disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
              className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[#FFF9F2] border border-[#800020]/[0.14] hover:bg-[#F3E6D5]/80 disabled:opacity-50 text-[14px] font-medium text-[#1D1D1F] transition-colors"
            >
              <RefreshCw
                className={`w-4 h-4 text-[#800020] ${
                  updateStatus.state === 'checking' ? 'animate-spin' : ''
                }`}
              />
              <span>
                {updateStatus.state === 'checking' ? 'Checking…' : 'Check for Updates'}
              </span>
            </button>
          </div>
        </div>

        {/* Live Update Status Row */}
        {updateStatus.state !== 'idle' && (
          <div className="px-4 py-3 sq-md bg-[#FFF9F2] border border-[#800020]/[0.12] flex flex-wrap items-center justify-between gap-3 text-[14px]">
            <div className="flex items-center gap-2.5 min-w-0">
              {updateStatus.state === 'checking' && (
                <>
                  <RefreshCw className="w-4 h-4 text-[#800020] animate-spin shrink-0" />
                  <span className="text-[#3A3A3C]">Checking GitHub Releases for updates…</span>
                </>
              )}
              {updateStatus.state === 'up-to-date' && (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="text-[#1D1D1F]">
                    {updateStatus.message || `Scripty v${appVersion} is up to date.`}
                  </span>
                </>
              )}
              {updateStatus.state === 'available' && (
                <>
                  <Sparkles className="w-4 h-4 text-[#800020] shrink-0" />
                  <span className="text-[#1D1D1F]">
                    <strong className="text-[#800020]">
                      v{updateStatus.latestVersion || 'New version'}
                    </strong>{' '}
                    is available to download.
                  </span>
                </>
              )}
              {updateStatus.state === 'downloading' && (
                <div className="flex items-center gap-3 w-full sm:w-auto">
                  <Download className="w-4 h-4 text-[#800020] shrink-0" />
                  <span className="text-[#1D1D1F] tabular-nums">
                    Downloading update… {updateStatus.progressPercent ?? 0}%
                  </span>
                  <div className="w-36 h-2 rounded-full bg-[#F3E6D5] overflow-hidden">
                    <div
                      className="h-full bg-[#800020] transition-all duration-200"
                      style={{ width: `${updateStatus.progressPercent ?? 0}%` }}
                    />
                  </div>
                </div>
              )}
              {updateStatus.state === 'downloaded' && (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#800020] shrink-0" />
                  <span className="text-[#1D1D1F]">
                    Update <strong>v{updateStatus.latestVersion}</strong> is ready. Restart Scripty
                    to finish installing.
                  </span>
                </>
              )}
              {updateStatus.state === 'error' && (
                <>
                  <AlertCircle className="w-4 h-4 text-[#D45060] shrink-0" />
                  <span className="text-[#800020]">
                    {updateStatus.message || 'Unable to check for updates right now.'}
                  </span>
                </>
              )}
            </div>

            {updateStatus.releaseUrl && (
              <button
                type="button"
                onClick={() => void handleOpenReleaseUrl(updateStatus.releaseUrl)}
                className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#800020] hover:text-[#D45060] transition-colors shrink-0"
              >
                <span>Open on GitHub</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </section>

      {/* Release Notes Modal */}
      {releaseNotesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
          onClick={() => setReleaseNotesOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="scripty-release-notes-title"
        >
          <div
            className="w-full max-w-lg bg-[#FFF9F2] border border-[#800020]/[0.14] sq-lg shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-[#800020]/[0.1] flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#800020]" />
                  <span className="text-[14px] font-semibold uppercase tracking-wider text-[#800020]">
                    Update Available
                  </span>
                </div>
                <h3
                  id="scripty-release-notes-title"
                  className="text-[22px] font-bold text-[#1D1D1F] mt-1"
                >
                  {updateStatus.releaseName || `Scripty v${updateStatus.latestVersion}`}
                </h3>
                {updateStatus.publishedAt && (
                  <p className="text-[14px] text-[#6E6E73] mt-0.5">
                    Published {new Date(updateStatus.publishedAt).toLocaleDateString()}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setReleaseNotesOpen(false)}
                aria-label="Close release notes"
                className="p-1.5 sq-xs text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F3E6D5]/70 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 py-5 max-h-[55vh] overflow-y-auto space-y-3">
              <div className="text-[14px] font-semibold text-[#6E6E73] uppercase tracking-wider">
                Release Notes
              </div>
              <div className="text-[14.5px] leading-relaxed text-[#2C2420] whitespace-pre-wrap">
                {updateStatus.releaseNotes ||
                  'A new version of Scripty is available on GitHub Releases.'}
              </div>

              {updateStatus.state === 'downloading' && (
                <div className="pt-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[14px] text-[#800020] font-medium tabular-nums">
                    <span>Downloading installer…</span>
                    <span>{updateStatus.progressPercent ?? 0}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#F3E6D5] overflow-hidden">
                    <div
                      className="h-full bg-[#800020] transition-all duration-200"
                      style={{ width: `${updateStatus.progressPercent ?? 0}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 bg-[#F5EEDB]/70 border-t border-[#800020]/[0.1] flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => void handleOpenReleaseUrl(updateStatus.releaseUrl)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 sq-sm bg-[#FFF9F2] border border-black/[0.08] hover:bg-[#F3E6D5]/80 text-[14px] font-medium text-[#1D1D1F] transition-colors"
              >
                <ExternalLink className="w-4 h-4 text-[#800020]" />
                <span>Open on GitHub</span>
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setReleaseNotesOpen(false)}
                  className="px-4 py-2 sq-sm text-[14px] font-medium text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.04] transition-colors"
                >
                  Later
                </button>
                <button
                  type="button"
                  disabled={updateStatus.state === 'downloading'}
                  onClick={() => void handleDownloadOrInstallUpdate()}
                  className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[#800020] hover:bg-[#D45060] disabled:opacity-50 text-white text-[14px] font-medium transition-colors"
                >
                  {updateStatus.state === 'downloaded' ? (
                    <>
                      <RotateCw className="w-4 h-4" />
                      <span>Restart to Update</span>
                    </>
                  ) : updateStatus.state === 'downloading' ? (
                    <span>Downloading…</span>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      <span>
                        {updateStatus.canAutoDownload ? 'Download & Install' : 'Download on GitHub'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
