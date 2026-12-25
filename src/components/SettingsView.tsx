import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowUpCircle,
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Info,
  MessageSquare,
  Monitor,
  MoonStar,
  Palette,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Send,
  ShieldCheck,
  Star,
  Sun,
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
import type {
  AppSettings,
  AppThemeMode,
  BackupRunOptions,
  CustomFont,
  RestoreMainResult,
  RestoreSourcesInspection,
  ScriptMetadata,
} from '../types/scripty';
import {
  ARCHIVE_RETENTION_PRESETS,
  clampRetentionDays,
  isScriptExpired,
  MAX_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
} from '../utils/archive';
import { useAppVersion } from '../utils/appVersion';
import {
  buildFeedbackCopyText,
  buildGitHubIssueUrl,
  buildWhatsAppFeedbackUrl,
  DEVELOPER_FACEBOOK_URL,
  FEEDBACK_CATEGORIES,
  type FeedbackCategory,
  detectSafePlatformLabel,
  sanitizeAllowedExternalUrl,
  SCRIPTY_REPO_URL,
} from '../utils/feedback';
import { useIsDarkTheme } from '../utils/theme';
import { FontPickerDropdown } from './FontPickerDropdown';
import { Tooltip } from './Tooltip';

export interface SettingsBackupNotice {
  type: 'info' | 'error';
  message: string;
}

interface SettingsViewProps {
  settings: AppSettings;
  folderStatus: FolderConnectionStatus;
  archivedScripts?: ScriptMetadata[];
  backupNotice?: SettingsBackupNotice | null;
  onDismissBackupNotice?: () => void;
  onUpdateSettings: (next: AppSettings) => void;
  onApplyRetentionToExisting?: (days: number, basis: 'from-today' | 'from-archived') => void;
  onPickMainFolder: () => Promise<void>;
  onPickBackupFolder: () => Promise<void>;
  onRunBackupNow: (options?: BackupRunOptions) => Promise<void>;
  onDetachBackupFolder?: () => Promise<void>;
  onInspectRestoreSources?: () => Promise<RestoreSourcesInspection>;
  onRestoreMainFolder?: (slotId: 'current' | 'previous') => Promise<RestoreMainResult>;
  scrollToBackupNonce?: number;
}

const GITHUB_RELEASES_URL = 'https://github.com/shaikhnafiz/scripty/releases';
const GITHUB_LATEST_RELEASE_API = 'https://api.github.com/repos/shaikhnafiz/scripty/releases/latest';

const GitHubGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
  >
    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
  </svg>
);

const FacebookGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
  >
    <path d="M13.5 21v-7.5h2.5l.375-3H13.5V8.625c0-.868.24-1.46 1.486-1.46h1.589V4.482A21.3 21.3 0 0 0 14.26 4.35c-2.29 0-3.858 1.398-3.858 3.965V10.5H7.8v3h2.602V21h3.098Z" />
  </svg>
);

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
  archivedScripts = [],
  backupNotice,
  onDismissBackupNotice,
  onUpdateSettings,
  onApplyRetentionToExisting,
  onPickMainFolder,
  onPickBackupFolder,
  onRunBackupNow,
  onDetachBackupFolder,
  onInspectRestoreSources,
  onRestoreMainFolder,
  scrollToBackupNonce = 0,
}) => {
  const appVersion = useAppVersion();
  const [backingUp, setBackingUp] = useState(false);
  const [applyRetentionModalOpen, setApplyRetentionModalOpen] = useState(false);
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
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackCategory, setFeedbackCategory] = useState<FeedbackCategory>('Bug Report');
  const [feedbackRating, setFeedbackRating] = useState<number>(0);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [includeAppInfo, setIncludeAppInfo] = useState(true);
  const [feedbackCopied, setFeedbackCopied] = useState(false);

  const isDarkTheme = useIsDarkTheme();

  const primaryFontInputRef = useRef<HTMLInputElement>(null);
  const secondaryFontInputRef = useRef<HTMLInputElement>(null);
  const foldersSectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (scrollToBackupNonce > 0) {
      foldersSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollToBackupNonce]);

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

  const autoUpdateEnabled = Boolean(settings.autoUpdate);

  const handleToggleAutoUpdate = async (enabled: boolean) => {
    onUpdateSettings({
      ...settings,
      autoUpdate: enabled,
    });
    if (window.scriptyDesktop?.setAutoUpdateEnabled) {
      await window.scriptyDesktop.setAutoUpdateEnabled(enabled);
    }
  };

  const handleCheckForUpdates = async () => {
    const desktop = window.scriptyDesktop;
    if (desktop?.checkForUpdates) {
      setUpdateStatus((prev) => ({ ...prev, state: 'checking', message: undefined }));
      const next = await desktop.checkForUpdates({ autoUpdate: autoUpdateEnabled });
      setUpdateStatus(next);
      if (next.state === 'available' && !autoUpdateEnabled) {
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
        if (!autoUpdateEnabled) {
          setReleaseNotesOpen(true);
        }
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

  const handleOpenExternalLink = async (rawUrl: string) => {
    const safeUrl = sanitizeAllowedExternalUrl(rawUrl);
    if (!safeUrl) return;
    const desktop = window.scriptyDesktop;
    if (desktop?.openExternal) {
      await desktop.openExternal(safeUrl);
      return;
    }
    if (desktop?.openExternalUrl && new URL(safeUrl).hostname === 'github.com') {
      await desktop.openExternalUrl(safeUrl);
      return;
    }
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
  };

  const handleOpenReleaseUrl = async (url?: string) => {
    const target = url || updateStatus.releaseUrl || GITHUB_RELEASES_URL;
    await handleOpenExternalLink(target);
  };

  const handleAnchorExternalClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    rawUrl: string
  ) => {
    if (window.scriptyDesktop?.isDesktop) {
      e.preventDefault();
      void handleOpenExternalLink(rawUrl);
    }
  };

  useEffect(() => {
    if (!feedbackOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFeedbackOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [feedbackOpen]);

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

  const previewStack = buildDualFontStack(settings.englishFont, settings.banglaFont);
  const defaultManagedArchivedCount = archivedScripts.filter(
    (s) => s.retentionMode !== 'custom'
  ).length;
  const immediateExpireCount = archivedScripts.filter((s) => {
    if (!s.archivedAt || s.retentionMode === 'custom') return false;
    const baseMs = new Date(s.archivedAt).getTime();
    if (Number.isNaN(baseMs)) return false;
    const hypotheticalPurge = new Date(
      baseMs + defaultRetention * 24 * 60 * 60 * 1000
    ).toISOString();
    return isScriptExpired({ ...s, purgeAt: hypotheticalPurge });
  }).length;
  const isDesktopFs = folderStatus.mode === 'electron-fs';
  const backupFolderDisplay = isDesktopFs
    ? folderStatus.backupFolderName || ''
    : folderStatus.backupFolderName || settings.backupFolderName || '';
  const hasBackupTarget = Boolean(folderStatus.backupFolderConnected || backupFolderDisplay);
  const effectiveLastBackupAt = hasBackupTarget
    ? isDesktopFs
      ? folderStatus.lastBackupAt
      : folderStatus.lastBackupAt || settings.lastBackupAt
    : undefined;
  const canRunBackup = folderStatus.fsSupported && folderStatus.backupFolderConnected;
  const [restoreSources, setRestoreSources] = useState<RestoreSourcesInspection | null>(null);
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [selectedRestoreSlot, setSelectedRestoreSlot] = useState<'current' | 'previous'>('current');
  const [restoringMain, setRestoringMain] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    if (!isDesktopFs || !onInspectRestoreSources || !folderStatus.backupFolderConnected) {
      return;
    }
    let active = true;
    void onInspectRestoreSources().then((res) => {
      if (active) setRestoreSources(res);
    });
    return () => {
      active = false;
    };
  }, [
    isDesktopFs,
    onInspectRestoreSources,
    folderStatus.backupFolderConnected,
    folderStatus.backupFolderPath,
    folderStatus.lastBackupAt,
  ]);

  const effectiveRestoreSources = canRunBackup ? restoreSources : null;
  const hasAvailableRestoreSlot = Boolean(
    canRunBackup && effectiveRestoreSources?.slots?.some((s) => s.available)
  );

  const activeTheme: AppThemeMode = settings.theme ?? 'light';

  return (
    <div className="h-full overflow-y-auto px-8 pt-6 pb-9 max-w-4xl mx-auto space-y-9">
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight text-[var(--sc-text)]">Settings</h1>
          <p className="text-[15px] text-[var(--sc-muted)] mt-1">
            Appearance, workspace folders, backups, app typography, archive retention, and desktop updates.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="inline-flex items-center px-3 py-1 sq-xs bg-[var(--sc-inset)] border border-[var(--sc-border)] text-[14px] font-semibold text-[var(--sc-accent)] tabular-nums">
            v{appVersion}
          </span>
        </div>
      </div>

      {/* Appearance (Light / Dark / System) */}
      <section className="space-y-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Palette className="w-[18px] h-[18px] text-[var(--sc-accent)] shrink-0" strokeWidth={1.75} />
            <h2 className="text-[19px] font-semibold text-[var(--sc-text)] leading-snug">
              Appearance
            </h2>
          </div>
          <p className="text-[14px] text-[var(--sc-muted)] mt-1">
            Switch between warm paper light, espresso dark, or follow your system preference.
          </p>
        </div>

        <div className="px-4 py-3.5 sq-md bg-[var(--sc-card)] border border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-[var(--sc-text)]">App Theme</div>
            <p className="text-[14px] text-[var(--sc-muted)] mt-0.5 leading-snug">
              Warm Espresso Dark keeps Night Writer &amp; Typewriter spotlight modes intact.
            </p>
          </div>

          <div
            role="radiogroup"
            aria-label="App Theme"
            className="grid grid-cols-3 gap-1 p-1 sq-sm bg-[var(--sc-inset-deep)] border border-[var(--sc-border)] shrink-0"
          >
            {(
              [
                { id: 'light', label: 'Light', icon: 'sun' },
                { id: 'dark', label: 'Dark', icon: 'moon' },
                { id: 'system', label: 'System', icon: 'system' },
              ] as const
            ).map((opt) => {
              const active = activeTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onUpdateSettings({ ...settings, theme: opt.id })}
                  className={`inline-flex items-center justify-center gap-2 px-3.5 py-1.5 sq-xs text-[14px] font-semibold transition-all ${
                    active
                      ? 'bg-[var(--sc-bg)] text-[var(--sc-accent)] shadow-xs border border-[var(--sc-border)]'
                      : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                  }`}
                >
                  {opt.icon === 'sun' ? (
                    <Sun className="w-[17px] h-[17px] shrink-0" />
                  ) : opt.icon === 'moon' ? (
                    <MoonStar className="w-4 h-4 shrink-0" />
                  ) : (
                    <Monitor className="w-4 h-4 shrink-0" />
                  )}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Folders & Backup */}
      <section ref={foldersSectionRef} className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-[18px] h-[18px] text-[var(--sc-accent)] shrink-0" strokeWidth={1.75} />
              <h2 className="text-[19px] font-semibold text-[var(--sc-text)] leading-snug">
                Folders & Backup
              </h2>
            </div>
            <p className="text-[14px] text-[var(--sc-muted)] mt-1">
              Choose where Scripty saves your work and keeps an automatic backup copy.
            </p>
          </div>

          <Tooltip
            content={
              !folderStatus.fsSupported
                ? 'Folder selection is unavailable in this environment'
                : !folderStatus.backupFolderConnected
                  ? 'Select a Backup Folder first to enable backups'
                  : 'Copy all scripts, templates, and media to your Backup Folder'
            }
            side="top"
          >
            <button
              type="button"
              disabled={!canRunBackup || backingUp}
              onClick={async () => {
                if (!canRunBackup) return;
                setBackingUp(true);
                try {
                  await onRunBackupNow();
                } finally {
                  setBackingUp(false);
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[var(--sc-card)] border border-[var(--sc-border)] hover:bg-[var(--sc-card-hover)] disabled:opacity-45 disabled:hover:bg-[var(--sc-card)] text-[14px] font-medium text-[var(--sc-text)] transition-colors shrink-0"
            >
              <RefreshCw className={`w-4 h-4 text-[var(--sc-accent)] ${backingUp ? 'animate-spin' : ''}`} />
              <span>{backingUp ? 'Backing up…' : 'Backup Now'}</span>
            </button>
          </Tooltip>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
          <div className="p-4 sq-md bg-[var(--sc-card)] border border-[var(--sc-border)] flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-[var(--sc-muted)]">Main Folder</div>
              <div className="text-[16px] font-semibold text-[var(--sc-text)] truncate mt-0.5">
                {folderStatus.mainFolderName || settings.mainFolderName || 'App Storage (Default)'}
              </div>
              {folderStatus.mainFolderPath ? (
                <Tooltip content={folderStatus.mainFolderPath} side="top">
                  <p className="text-[14px] text-[var(--sc-muted)] mt-0.5 truncate">
                    {folderStatus.mainFolderPath}
                  </p>
                </Tooltip>
              ) : (
                <p className="text-[14px] text-[var(--sc-muted)] mt-0.5 leading-snug">
                  Active scripts, spaces, and media.
                </p>
              )}
              {folderStatus.mainFolderPath && (
                <p className="text-[14px] text-[var(--sc-muted)] mt-0.5 leading-snug">
                  Active scripts, spaces, and media.
                </p>
              )}
            </div>
            <div className="self-center my-auto flex flex-col items-stretch gap-2 shrink-0 min-w-[118px]">
              <button
                type="button"
                onClick={onPickMainFolder}
                disabled={!folderStatus.fsSupported}
                className="h-9 px-3.5 sq-sm w-full inline-flex items-center justify-center gap-2 bg-[var(--sc-accent-cta)] disabled:opacity-40 text-white text-[14px] font-medium hover:bg-[var(--sc-accent-cta-hover)] transition-colors"
              >
                <FolderOpen className="w-4 h-4 shrink-0" />
                <span>Select</span>
              </button>
              <Tooltip
                content={
                  !isDesktopFs
                    ? 'Desktop backup restore is available in the Scripty desktop app'
                    : !canRunBackup
                      ? 'Connect your Backup Folder first to restore'
                      : !hasAvailableRestoreSlot
                        ? 'No backup copy available yet to restore from'
                        : 'Restore Main Folder from a Latest or Previous backup'
                }
                side="top"
              >
                <button
                  type="button"
                  disabled={!isDesktopFs || !hasAvailableRestoreSlot || restoringMain}
                  onClick={async () => {
                    if (!onInspectRestoreSources) return;
                    setRestoreError(null);
                    const fresh = await onInspectRestoreSources();
                    setRestoreSources(fresh);
                    const preferred =
                      fresh.slots.find((s) => s.id === 'current' && s.available)?.id ||
                      fresh.slots.find((s) => s.available)?.id ||
                      'current';
                    setSelectedRestoreSlot(preferred);
                    setRestoreModalOpen(true);
                  }}
                  className="h-9 px-3.5 sq-sm w-full inline-flex items-center justify-center gap-2 bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-surface-hover)] disabled:opacity-45 disabled:hover:bg-[var(--sc-bg)] text-[14px] font-medium text-[var(--sc-text)] transition-colors"
                >
                  <RotateCcw className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
                  <span>Restore</span>
                </button>
              </Tooltip>
            </div>
          </div>

          <div className="p-4 sq-md bg-[var(--sc-card)] border border-[var(--sc-border)] flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-[var(--sc-muted)]">Backup Folder</div>
              <div className="text-[16px] font-semibold text-[var(--sc-text)] truncate mt-0.5">
                {backupFolderDisplay || 'Not selected'}
              </div>
              {folderStatus.backupFolderPath && (
                <Tooltip content={folderStatus.backupFolderPath} side="top">
                  <p className="text-[14px] text-[var(--sc-muted)] mt-0.5 truncate">
                    {folderStatus.backupFolderPath}
                  </p>
                </Tooltip>
              )}
              <p className="text-[14px] text-[var(--sc-muted)] mt-0.5 leading-snug">
                {!hasBackupTarget
                  ? 'Select a folder for automatic copies.'
                  : !folderStatus.backupFolderConnected
                    ? 'Drive or folder disconnected — reconnect to resume.'
                    : effectiveLastBackupAt
                      ? `Last backed up: ${new Date(effectiveLastBackupAt).toLocaleTimeString()}${
                          folderStatus.backupState?.needsCatchUp ? ' · pending sync' : ''
                        }`
                      : 'Not backed up yet.'}
              </p>
            </div>
            <div className="self-center my-auto flex flex-col items-stretch gap-2 shrink-0 min-w-[118px]">
              <button
                type="button"
                onClick={onPickBackupFolder}
                disabled={!folderStatus.fsSupported}
                className="h-9 px-3.5 sq-sm w-full inline-flex items-center justify-center gap-2 bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] disabled:opacity-40 text-[var(--sc-text)] text-[14px] font-medium hover:bg-[var(--sc-surface-hover)] transition-colors"
              >
                <ShieldCheck className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
                <span>{hasBackupTarget && !folderStatus.backupFolderConnected ? 'Reconnect' : 'Select'}</span>
              </button>
              {hasBackupTarget && onDetachBackupFolder && (
                <button
                  type="button"
                  onClick={() => void onDetachBackupFolder()}
                  className="h-9 px-3.5 sq-sm w-full inline-flex items-center justify-center bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] text-[var(--sc-text-secondary)] hover:text-[var(--sc-accent)] hover:border-[var(--sc-border-strong)] hover:bg-[var(--sc-accent-tint)] text-[14px] font-medium transition-colors"
                >
                  Detach
                </button>
              )}
            </div>
          </div>
        </div>

        {folderStatus.pendingMissingManifest && (
          <div
            role="alert"
            className="px-4 py-3.5 sq-md border border-[var(--sc-border-strong)] bg-[var(--sc-accent-tint)] flex flex-wrap items-center justify-between gap-3 text-[14px]"
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 text-[var(--sc-accent)] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold text-[var(--sc-text)]">
                  Backup folder is missing its previous backup record
                </div>
                <p className="text-[var(--sc-text-secondary)] leading-snug">
                  This folder may have been emptied or formatted. Confirm creating a fresh backup or pick another folder.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!canRunBackup || backingUp}
                onClick={async () => {
                  setBackingUp(true);
                  try {
                    await onRunBackupNow({ confirmFreshBackup: true });
                  } finally {
                    setBackingUp(false);
                  }
                }}
                className="px-3.5 py-1.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] disabled:opacity-50 text-white text-[14px] font-medium transition-colors"
              >
                Confirm Fresh Backup
              </button>
            </div>
          </div>
        )}

        {folderStatus.pendingMassDelete && (
          <div
            role="alert"
            className="px-4 py-3.5 sq-md border border-[var(--sc-border-strong)] bg-[var(--sc-accent-tint)] flex flex-wrap items-center justify-between gap-3 text-[14px]"
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 text-[var(--sc-accent)] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold text-[var(--sc-text)]">
                  Large Deletion Hold ({folderStatus.pendingMassDelete.missingCount} of{' '}
                  {folderStatus.pendingMassDelete.previousScriptCount} scripts missing)
                </div>
                <p className="text-[var(--sc-text-secondary)] leading-snug">
                  Automatic backup paused so your backup copies are not replaced accidentally. Confirm only if you intended to delete these scripts.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!canRunBackup || backingUp}
                onClick={async () => {
                  setBackingUp(true);
                  try {
                    await onRunBackupNow({ confirmMassDelete: true });
                  } finally {
                    setBackingUp(false);
                  }
                }}
                className="px-3.5 py-1.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] disabled:opacity-50 text-white text-[14px] font-medium transition-colors"
              >
                Confirm Sync Deletions
              </button>
            </div>
          </div>
        )}

        {!folderStatus.pendingMissingManifest &&
          !folderStatus.pendingMassDelete &&
          folderStatus.backupState?.lastErrorMessage && (
            <div
              role="status"
              className="px-4 py-3 sq-sm border border-[var(--sc-border-strong)] bg-[var(--sc-accent-tint)] flex flex-wrap items-center justify-between gap-3 text-[14px] text-[var(--sc-text)]"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="w-4 h-4 text-[var(--sc-accent)] shrink-0 mt-0.5" />
                <span className="leading-snug">{folderStatus.backupState.lastErrorMessage}</span>
              </div>
              {canRunBackup && (
                <button
                  type="button"
                  disabled={backingUp}
                  onClick={async () => {
                    setBackingUp(true);
                    try {
                      await onRunBackupNow();
                    } finally {
                      setBackingUp(false);
                    }
                  }}
                  className="px-3 py-1 sq-xs bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-surface-hover)] text-[14px] font-medium text-[var(--sc-text)] shrink-0 transition-colors"
                >
                  Retry Sync
                </button>
              )}
            </div>
          )}

        {backupNotice && (
          <div
            role={backupNotice.type === 'error' ? 'alert' : 'status'}
            className={`px-4 py-3 sq-sm border flex items-start justify-between gap-3 text-[14px] ${
              backupNotice.type === 'error'
                ? 'bg-[var(--sc-accent-tint)] border-[var(--sc-border-strong)] text-[var(--sc-text)]'
                : 'bg-[var(--sc-inset-soft)] border-[var(--sc-border)] text-[var(--sc-text-secondary)]'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {backupNotice.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-[var(--sc-accent)] shrink-0 mt-0.5" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[var(--sc-accent)] shrink-0 mt-0.5" />
              )}
              <span className="leading-snug">{backupNotice.message}</span>
            </div>
            {onDismissBackupNotice && (
              <button
                type="button"
                onClick={onDismissBackupNotice}
                aria-label="Dismiss backup notice"
                className="p-1 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)] shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        <div className="px-4 py-2.5 sq-sm bg-[var(--sc-inset-soft)] border border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-3 text-[14px] text-[var(--sc-muted)]">
          <div className="flex items-center gap-2.5">
            <CloudOff className="w-4 h-4 text-[var(--sc-muted-soft)] shrink-0" />
            <span>
              <strong className="font-medium text-[var(--sc-text-secondary)]">Google Drive Sync:</strong> Local
              storage only for now.
            </span>
          </div>
          <span className="px-2.5 py-0.5 sq-xs bg-[var(--sc-inset)] text-[var(--sc-accent)] text-[14px] font-medium shrink-0">
            Coming Soon
          </span>
        </div>
      </section>

      {/* Primary & Secondary Fonts */}
      <section className="space-y-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Type className="w-[18px] h-[18px] text-[var(--sc-accent)] shrink-0" strokeWidth={1.75} />
            <h2 className="text-[19px] font-semibold text-[var(--sc-text)] leading-snug">
              App UI Fonts (Primary & Secondary)
            </h2>
          </div>
          <p className="text-[14px] text-[var(--sc-muted)] mt-1">
            Applies to Scripty&apos;s interface chrome. Individual scripts keep their own writing
            fonts.
          </p>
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
          <div className="px-3.5 py-2.5 sq-sm bg-[var(--sc-card)] border border-[var(--sc-border-strong)] flex items-center justify-between gap-3 text-[14px] text-[var(--sc-accent)]">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{fontNotice}</span>
            </div>
            <Tooltip content="Dismiss notice" side="top">
              <button
                type="button"
                onClick={() => setFontNotice(null)}
                aria-label="Dismiss font notice"
                className="p-1 sq-xs text-[var(--sc-accent)] opacity-75 hover:opacity-100 hover:bg-[var(--sc-inset)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </Tooltip>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Primary Font Card */}
          <div className="p-4 sq-md bg-[var(--sc-card)] border border-[var(--sc-border)] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <label className="text-[14px] font-semibold text-[var(--sc-text)] block">
                  Primary Font
                </label>
                <span className="text-[14px] text-[var(--sc-muted)]">English / Default UI</span>
              </div>
              <Tooltip content="Load font file (.ttf, .otf, .woff2)" side="top">
                <button
                  type="button"
                  onClick={() => primaryFontInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-surface-hover)] hover:border-[var(--sc-accent-soft)] text-[14px] font-medium text-[var(--sc-text)] transition-colors shrink-0"
                >
                  <Upload className="w-4 h-4 text-[var(--sc-accent)]" />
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
              onRemoveCustomFont={(font) => void handleRemoveCustomFont(font)}
            />
          </div>

          {/* Secondary Font Card */}
          <div className="p-4 sq-md bg-[var(--sc-card)] border border-[var(--sc-border)] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <label className="text-[14px] font-semibold text-[var(--sc-text)] block">
                  Secondary Font
                </label>
                <span className="text-[14px] text-[var(--sc-muted)]">Bangla / Secondary script</span>
              </div>
              <Tooltip content="Load font file (.ttf, .otf, .woff2)" side="top">
                <button
                  type="button"
                  onClick={() => secondaryFontInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-surface-hover)] hover:border-[var(--sc-accent-soft)] text-[14px] font-medium text-[var(--sc-text)] transition-colors shrink-0"
                >
                  <Upload className="w-4 h-4 text-[var(--sc-accent)]" />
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
              onRemoveCustomFont={(font) => void handleRemoveCustomFont(font)}
            />
          </div>
        </div>

        {/* Clean Harmonious Live Preview */}
        <div
          className="px-5 py-4 sq-md bg-[var(--sc-surface-warm)] border border-[var(--sc-border)] space-y-1"
          style={{ fontFamily: previewStack }}
        >
          <div className="text-[14px] font-semibold text-[var(--sc-muted)]">
            Live App UI Font Preview
          </div>
          <div className="text-[17px] font-semibold text-[var(--sc-text)]">
            Shutter Island (2010) — রহস্যময় টাইম লুপ এবং সম্পূর্ণ গল্প ব্যাখ্যা
          </div>
          <div className="text-[14.5px] text-[var(--sc-text-secondary)]">
            Primary interface text uses <strong>{settings.englishFont}</strong>, while secondary
            script text appears in <strong>{settings.banglaFont}</strong> (এবং বাংলা লেখা
            স্বয়ংক্রিয়ভাবে এই ফন্টে দেখাবে).
          </div>
        </div>
      </section>

      {/* Archive Retention */}
      <section className="space-y-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Archive className="w-[18px] h-[18px] text-[var(--sc-accent)] shrink-0" strokeWidth={1.75} />
            <h2 className="text-[19px] font-semibold text-[var(--sc-text)] leading-snug">
              Archive Retention
            </h2>
          </div>
          <p className="text-[14px] text-[var(--sc-muted)] mt-1">
            Control how long archived scripts are kept before permanent removal.
          </p>
        </div>

        <div className="px-4 py-3.5 sq-md bg-[var(--sc-card)] border border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-4">
          <div className="text-[14px] text-[var(--sc-text-secondary)]">
            Auto-delete after{' '}
            <strong className="text-[var(--sc-accent)]">{defaultRetention}</strong>{' '}
            {defaultRetention === 1 ? 'day' : 'days'}{' '}
            <span className="text-[var(--sc-muted)]">(default: 30 days)</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="grid grid-cols-4 gap-1 p-1 sq-sm bg-[var(--sc-inset-deep)] border border-[var(--sc-border)]">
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
                        ? 'bg-[var(--sc-bg)] text-[var(--sc-accent)] shadow-xs'
                        : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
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
                    ? 'bg-[var(--sc-bg)] text-[var(--sc-accent)] shadow-xs'
                    : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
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
                  className="w-20 px-2.5 py-1.5 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] text-[var(--sc-text)] text-[14px] font-semibold tabular-nums outline-none focus:ring-2 focus:ring-[var(--sc-accent-soft)]/35"
                />
                <span className="text-[14px] text-[var(--sc-muted)]">days</span>
              </div>
            )}
          </div>
        </div>

        {archivedScripts.length > 0 && onApplyRetentionToExisting && (
          <div className="px-4 py-2.5 sq-sm bg-[var(--sc-inset-soft)] border border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-3 text-[14px] text-[var(--sc-muted)]">
            <span>
              Applies automatically to new archives. Existing{' '}
              <strong className="font-medium text-[var(--sc-text-secondary)]">{archivedScripts.length}</strong>{' '}
              archived {archivedScripts.length === 1 ? 'script keeps' : 'scripts keep'} their
              current timers unless you update them.
            </span>
            <button
              type="button"
              onClick={() => setApplyRetentionModalOpen(true)}
              className="px-3 py-1 sq-xs bg-[var(--sc-bg)] border border-[var(--sc-border-strong)] hover:bg-[var(--sc-inset)] text-[14px] font-medium text-[var(--sc-accent)] transition-colors shrink-0"
            >
              Apply {defaultRetention}d to existing…
            </button>
          </div>
        )}
      </section>

      {/* Desktop Updates (GitHub Releases) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <ArrowUpCircle className="w-[18px] h-[18px] text-[var(--sc-accent)] shrink-0" strokeWidth={1.75} />
              <h2 className="text-[19px] font-semibold text-[var(--sc-text)] leading-snug">Updates</h2>
            </div>
            <p className="text-[14px] text-[var(--sc-muted)] mt-1">
              Check GitHub Releases (<span className="font-medium text-[var(--sc-text-secondary)]">shaikhnafiz/scripty</span>) for new desktop versions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {(updateStatus.state === 'available' || updateStatus.state === 'downloaded') && (
              <>
                <button
                  type="button"
                  onClick={() => setReleaseNotesOpen(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 sq-sm bg-[var(--sc-card)] border border-[var(--sc-border)] hover:bg-[var(--sc-card-hover)] text-[14px] font-medium text-[var(--sc-accent)] transition-colors"
                >
                  <ArrowUpCircle className="w-4 h-4" />
                  <span>Release Notes</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadOrInstallUpdate()}
                  className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-medium transition-colors"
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
              className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[var(--sc-card)] border border-[var(--sc-border)] hover:bg-[var(--sc-card-hover)] disabled:opacity-50 text-[14px] font-medium text-[var(--sc-text)] transition-colors"
            >
              <RefreshCw
                className={`w-4 h-4 text-[var(--sc-accent)] ${
                  updateStatus.state === 'checking' ? 'animate-spin' : ''
                }`}
              />
              <span>
                {updateStatus.state === 'checking' ? 'Checking…' : 'Check for Updates'}
              </span>
            </button>
          </div>
        </div>

        <label className="px-4 py-3.5 sq-md bg-[var(--sc-card)] border border-[var(--sc-border)] flex items-center justify-between gap-4 cursor-pointer select-none hover:bg-[var(--sc-card-hover)] transition-colors">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-[var(--sc-text)]">Auto-update</div>
            <p className="text-[14px] text-[var(--sc-muted)] mt-0.5 leading-snug">
              {autoUpdateEnabled
                ? 'Automatically downloads new updates in the background and applies them smoothly when you close Scripty—no repeated permission prompts.'
                : 'Notifies you when a new version is available while keeping downloads and installation manual.'}
            </p>
          </div>
          <span className="relative inline-flex items-center shrink-0">
            <input
              type="checkbox"
              checked={autoUpdateEnabled}
              onChange={(e) => void handleToggleAutoUpdate(e.target.checked)}
              className="peer sr-only"
              aria-label="Auto-update"
            />
            <span
              className={`w-5 h-5 sq-xs border flex items-center justify-center transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--sc-accent-soft)]/35 ${
                autoUpdateEnabled
                  ? 'bg-[var(--sc-accent-cta)] border-[var(--sc-accent-cta)] text-white'
                  : 'bg-[var(--sc-bg)] border-[var(--sc-border-neutral)] text-transparent'
              }`}
            >
              <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
            </span>
          </span>
        </label>

        {/* Understated Inline Update Status Strip */}
        {updateStatus.state !== 'idle' && (
          <div className="px-4 py-3 sq-md bg-[var(--sc-card)] border border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-3 text-[14px] overflow-hidden">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              {updateStatus.state === 'checking' && (
                <>
                  <RefreshCw className="w-4 h-4 text-[var(--sc-accent)] animate-spin shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1 text-[var(--sc-text-secondary)] break-words [overflow-wrap:anywhere]">
                    Checking GitHub Releases for updates…
                  </span>
                </>
              )}
              {updateStatus.state === 'up-to-date' && (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[var(--sc-accent)] shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1 text-[var(--sc-text-secondary)] break-words [overflow-wrap:anywhere]">
                    {updateStatus.message || `Scripty v${appVersion} is up to date.`}
                  </span>
                </>
              )}
              {updateStatus.state === 'available' && (
                <>
                  <ArrowUpCircle className="w-4 h-4 text-[var(--sc-accent)] shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1 text-[var(--sc-text)] break-words [overflow-wrap:anywhere]">
                    <strong className="text-[var(--sc-accent)]">
                      v{updateStatus.latestVersion || 'New version'}
                    </strong>{' '}
                    {autoUpdateEnabled && updateStatus.canAutoDownload
                      ? 'found — downloading automatically in the background…'
                      : 'is available to download.'}
                  </span>
                </>
              )}
              {updateStatus.state === 'downloading' && (
                <div className="flex flex-wrap items-center gap-3 w-full">
                  <Download className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
                  <span className="text-[var(--sc-text)] tabular-nums">
                    Downloading update… {updateStatus.progressPercent ?? 0}%
                  </span>
                  <div className="w-36 h-2 rounded-full bg-[var(--sc-inset)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--sc-accent-cta)] transition-all duration-200"
                      style={{ width: `${updateStatus.progressPercent ?? 0}%` }}
                    />
                  </div>
                </div>
              )}
              {updateStatus.state === 'downloaded' && (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[var(--sc-accent)] shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1 text-[var(--sc-text)] break-words [overflow-wrap:anywhere]">
                    {autoUpdateEnabled
                      ? `Update v${updateStatus.latestVersion} downloaded — it will install automatically when you close Scripty.`
                      : `Update v${updateStatus.latestVersion} is ready. Restart Scripty to finish installing.`}
                  </span>
                </>
              )}
              {updateStatus.state === 'error' && (
                <>
                  <AlertCircle className="w-4 h-4 text-[var(--sc-accent)] shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1 text-[var(--sc-text-secondary)] break-words [overflow-wrap:anywhere]">
                    {updateStatus.message || 'Unable to check for updates right now.'}
                  </span>
                </>
              )}
            </div>

            {updateStatus.releaseUrl && (
              <button
                type="button"
                onClick={() => void handleOpenReleaseUrl(updateStatus.releaseUrl)}
                className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--sc-accent)] hover:underline transition-colors shrink-0"
              >
                <span>Open on GitHub</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </section>

      {/* Developer Info & Feedback */}
      <section className="space-y-4 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Info className="w-[18px] h-[18px] text-[var(--sc-accent)] shrink-0" strokeWidth={1.75} />
            <h2 className="text-[19px] font-semibold text-[var(--sc-text)] leading-snug">
              Developer Info
            </h2>
          </div>
          <p className="text-[14px] text-[var(--sc-muted)] mt-1">
            Built for solo writers and creators. Follow updates, share feedback, or support Scripty.
          </p>
        </div>

        <div className="p-4 sq-md bg-[var(--sc-card)] border border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-4 min-w-0">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-[var(--sc-text)]">
              Nafiz Barakah
            </div>
            <p className="text-[14px] text-[var(--sc-muted)] mt-0.5 leading-snug">
              Creator of Scripty · Open-source local-first studio
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <a
              href={SCRIPTY_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => handleAnchorExternalClick(e, SCRIPTY_REPO_URL)}
              className="inline-flex items-center gap-2 px-3.5 py-2 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-surface-hover)] hover:border-[var(--sc-accent-soft)] text-[var(--sc-text)] text-[14px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]/45"
            >
              <GitHubGlyph className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
              <span>GitHub</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
            </a>

            <a
              href={DEVELOPER_FACEBOOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => handleAnchorExternalClick(e, DEVELOPER_FACEBOOK_URL)}
              className="inline-flex items-center gap-2 px-3.5 py-2 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-surface-hover)] hover:border-[var(--sc-accent-soft)] text-[var(--sc-text)] text-[14px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]/45"
            >
              <FacebookGlyph className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
              <span>Facebook</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
            </a>

            <a
              href={SCRIPTY_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => handleAnchorExternalClick(e, SCRIPTY_REPO_URL)}
              className="inline-flex items-center gap-2 px-3.5 py-2 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-surface-hover)] hover:border-[var(--sc-accent-soft)] text-[var(--sc-text)] text-[14px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]/45"
            >
              <Star className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
              <span>Give it a star</span>
            </a>

            <button
              type="button"
              onClick={() => {
                setFeedbackCopied(false);
                setFeedbackOpen(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] border border-transparent text-white text-[14px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]/45"
            >
              <MessageSquare className="w-4 h-4 shrink-0" />
              <span>Feedback</span>
            </button>
          </div>
        </div>
      </section>

      {/* Feedback Modal */}
      {feedbackOpen && (() => {
        const themeLabel = isDarkTheme ? 'Warm Espresso Dark' : 'Warm Paper Light';
        const platformLabel = detectSafePlatformLabel();
        const feedbackPayload = {
          category: feedbackCategory,
          rating: feedbackRating,
          message: feedbackMessage,
          includeAppInfo,
          appVersion,
          platform: platformLabel,
          themeLabel,
        };
        const isAppreciation = feedbackCategory === 'Appreciation';
        const githubIssueUrl = !isAppreciation ? buildGitHubIssueUrl(feedbackPayload) : null;
        const whatsappUrl = buildWhatsAppFeedbackUrl(feedbackPayload);
        const copyPayload = buildFeedbackCopyText(feedbackPayload);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
            onClick={() => setFeedbackOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="scripty-feedback-modal-title"
          >
            <div
              className="w-full max-w-lg bg-[var(--sc-bg)] border border-[var(--sc-border-strong)] sq-lg shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-5 border-b border-[var(--sc-border)] flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3
                    id="scripty-feedback-modal-title"
                    className="text-[21px] font-bold text-[var(--sc-text)] leading-snug"
                  >
                    Send Feedback
                  </h3>
                  <p className="text-[14px] text-[var(--sc-muted)] mt-1">
                    Share a bug or UI/contrast issue under Bug Report, a feature idea, or a quick appreciation note.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setFeedbackOpen(false)}
                  aria-label="Close feedback modal"
                  className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-inset)] transition-colors shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="px-6 py-5 space-y-5 max-h-[65vh] overflow-y-auto">
                {/* Category Selector */}
                <div className="space-y-2">
                  <label className="text-[14px] font-semibold text-[var(--sc-text)] block">
                    Category
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {FEEDBACK_CATEGORIES.map((category) => {
                      const active = feedbackCategory === category;
                      return (
                        <button
                          key={category}
                          type="button"
                          onClick={() => setFeedbackCategory(category)}
                          aria-pressed={active}
                          className={`px-4 py-2 sq-sm border text-[14px] font-medium transition-colors text-center whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]/45 ${
                            active
                              ? 'bg-[var(--sc-accent-cta)] border-[var(--sc-accent-cta)] text-white'
                              : 'bg-[var(--sc-card)] border-[var(--sc-border)] text-[var(--sc-text-secondary)] hover:bg-[var(--sc-card-hover)] hover:text-[var(--sc-text)]'
                          }`}
                        >
                          {category}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Optional 1-5 Star Rating */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-[var(--sc-text)]">
                      Rating <span className="font-normal text-[var(--sc-muted)]">(Optional)</span>
                    </span>
                    {feedbackRating > 0 && (
                      <button
                        type="button"
                        onClick={() => setFeedbackRating(0)}
                        className="text-[14px] font-medium text-[var(--sc-muted)] hover:text-[var(--sc-accent)] transition-colors"
                      >
                        Clear ({feedbackRating}/5)
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5" role="group" aria-label="Optional rating">
                    {[1, 2, 3, 4, 5].map((starValue) => {
                      const filled = starValue <= feedbackRating;
                      return (
                        <button
                          key={starValue}
                          type="button"
                          aria-label={`Rate ${starValue} out of 5 stars`}
                          aria-pressed={filled}
                          onClick={() =>
                            setFeedbackRating((cur) => (cur === starValue ? 0 : starValue))
                          }
                          className={`p-1.5 sq-xs border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]/45 ${
                            filled
                              ? 'bg-[var(--sc-card)] border-[var(--sc-border-strong)] text-amber-500'
                              : 'bg-[var(--sc-card)] border-[var(--sc-border)] text-[var(--sc-muted-soft)] hover:text-amber-500 hover:bg-[var(--sc-card-hover)]'
                          }`}
                        >
                          <Star
                            className="w-5 h-5"
                            fill={filled ? 'currentColor' : 'none'}
                            strokeWidth={1.75}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Message Textarea */}
                <div className="space-y-2">
                  <label
                    htmlFor="scripty-feedback-message"
                    className="text-[14px] font-semibold text-[var(--sc-text)] block"
                  >
                    Message
                  </label>
                  <textarea
                    id="scripty-feedback-message"
                    rows={4}
                    maxLength={1000}
                    value={feedbackMessage}
                    onChange={(e) => setFeedbackMessage(e.target.value)}
                    placeholder={
                      isAppreciation
                        ? 'Tell us how Scripty helped your writing or what you enjoy most...'
                        : 'Describe what happened, steps to reproduce, or the feature you would like...'
                    }
                    className="w-full px-3.5 py-2.5 sq-sm bg-[var(--sc-card)] border border-[var(--sc-border-neutral)] text-[14.5px] leading-relaxed text-[var(--sc-text)] placeholder:text-[var(--sc-muted-soft)] outline-none focus:ring-2 focus:ring-[var(--sc-accent-soft)]/40 resize-y"
                  />
                </div>

                {/* Optional Include App Info Checkbox */}
                <label className="px-3.5 py-2.5 sq-sm bg-[var(--sc-card)] border border-[var(--sc-border)] flex items-center justify-between gap-3 cursor-pointer select-none hover:bg-[var(--sc-card-hover)] transition-colors">
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-[var(--sc-text)]">
                      Include app info
                    </div>
                    <div className="text-[14px] text-[var(--sc-muted)] truncate">
                      v{appVersion} · {platformLabel} · {themeLabel}
                    </div>
                  </div>
                  <span className="relative inline-flex items-center shrink-0">
                    <input
                      type="checkbox"
                      checked={includeAppInfo}
                      onChange={(e) => setIncludeAppInfo(e.target.checked)}
                      className="peer sr-only"
                      aria-label="Include app info"
                    />
                    <span
                      className={`w-5 h-5 sq-xs border flex items-center justify-center transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--sc-accent-soft)]/35 ${
                        includeAppInfo
                          ? 'bg-[var(--sc-accent-cta)] border-[var(--sc-accent-cta)] text-white'
                          : 'bg-[var(--sc-bg)] border-[var(--sc-border-neutral)] text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                    </span>
                  </span>
                </label>
              </div>

              <div className="px-6 py-4 bg-[var(--sc-card)] border-t border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(copyPayload).then(() => {
                      setFeedbackCopied(true);
                      window.setTimeout(() => setFeedbackCopied(false), 1800);
                    });
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-surface-hover)] hover:border-[var(--sc-accent-soft)] text-[var(--sc-text)] text-[14px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]/45"
                >
                  {feedbackCopied ? (
                    <>
                      <Check className="w-4 h-4 text-[var(--sc-success-text)] shrink-0" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
                      <span>Copy</span>
                    </>
                  )}
                </button>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleOpenExternalLink(whatsappUrl)}
                    className={`inline-flex items-center gap-2 px-4 py-2 sq-sm text-[14px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]/45 ${
                      isAppreciation
                        ? 'bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white'
                        : 'bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-surface-hover)] hover:border-[var(--sc-accent-soft)] text-[var(--sc-text)]'
                    }`}
                  >
                    <Send
                      className={`w-4 h-4 shrink-0 ${isAppreciation ? '' : 'text-[var(--sc-accent)]'}`}
                    />
                    <span>Send via WhatsApp</span>
                  </button>

                  {!isAppreciation && githubIssueUrl && (
                    <button
                      type="button"
                      onClick={() => void handleOpenExternalLink(githubIssueUrl)}
                      className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent-soft)]/45"
                    >
                      <GitHubGlyph className="w-4 h-4 shrink-0" />
                      <span>Send Feedback (GitHub)</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Apply Retention to Existing Archived Scripts Confirmation */}
      {applyRetentionModalOpen && onApplyRetentionToExisting && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => setApplyRetentionModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="scripty-apply-retention-title"
        >
          <div
            className="w-full max-w-md bg-[var(--sc-bg)] border border-[var(--sc-border-strong)] sq-lg shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3
                id="scripty-apply-retention-title"
                className="text-[20px] font-bold text-[var(--sc-text)]"
              >
                Update Archived Script Timers?
              </h3>
              <p className="text-[14px] text-[var(--sc-muted)] mt-1">
                {defaultManagedArchivedCount > 0
                  ? `${defaultManagedArchivedCount} archived ${
                      defaultManagedArchivedCount === 1 ? 'script uses' : 'scripts use'
                    } the default timer. Custom per-script timers stay untouched.`
                  : 'All archived scripts currently have custom per-script timers.'}
              </p>
              {immediateExpireCount > 0 && (
                <div className="mt-3 px-3.5 py-2.5 sq-sm bg-[var(--sc-card)] border border-[var(--sc-border-strong)] text-[14px] text-[var(--sc-accent)]">
                  <strong>{immediateExpireCount}</strong>{' '}
                  {immediateExpireCount === 1 ? 'script was' : 'scripts were'} archived over{' '}
                  {defaultRetention} days ago. Choose <strong>Restart from Today</strong> to keep{' '}
                  {immediateExpireCount === 1 ? 'it' : 'them'} safely for {defaultRetention} more
                  days.
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setApplyRetentionModalOpen(false)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-hover-neutral)]"
              >
                Keep Existing
              </button>
              {defaultManagedArchivedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onApplyRetentionToExisting(defaultRetention, 'from-today');
                    setApplyRetentionModalOpen(false);
                  }}
                  className="px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors"
                >
                  Restart {defaultRetention}d from Today
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Release Notes Modal */}
      {releaseNotesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => setReleaseNotesOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="scripty-release-notes-title"
        >
          <div
            className="w-full max-w-lg bg-[var(--sc-bg)] border border-[var(--sc-border-strong)] sq-lg shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-[var(--sc-border)] flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <ArrowUpCircle className="w-4 h-4 text-[var(--sc-accent)]" />
                  <span className="text-[14px] font-semibold uppercase tracking-wider text-[var(--sc-accent)]">
                    Update Available
                  </span>
                </div>
                <h3
                  id="scripty-release-notes-title"
                  className="text-[22px] font-bold text-[var(--sc-text)] mt-1"
                >
                  {updateStatus.releaseName || `Scripty v${updateStatus.latestVersion}`}
                </h3>
                {updateStatus.publishedAt && (
                  <p className="text-[14px] text-[var(--sc-muted)] mt-0.5">
                    Published {new Date(updateStatus.publishedAt).toLocaleDateString()}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setReleaseNotesOpen(false)}
                aria-label="Close release notes"
                className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-inset)] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 py-5 max-h-[55vh] overflow-y-auto space-y-3">
              <div className="text-[14px] font-semibold text-[var(--sc-muted)] uppercase tracking-wider">
                Release Notes
              </div>
              <div className="text-[14.5px] leading-relaxed text-[var(--sc-text-secondary)] whitespace-pre-wrap">
                {updateStatus.releaseNotes ||
                  'A new version of Scripty is available on GitHub Releases.'}
              </div>

              {updateStatus.state === 'downloading' && (
                <div className="pt-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[14px] text-[var(--sc-accent)] font-medium tabular-nums">
                    <span>Downloading installer…</span>
                    <span>{updateStatus.progressPercent ?? 0}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[var(--sc-inset)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--sc-accent-cta)] transition-all duration-200"
                      style={{ width: `${updateStatus.progressPercent ?? 0}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 bg-[var(--sc-card)] border-t border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => void handleOpenReleaseUrl(updateStatus.releaseUrl)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 sq-sm bg-[var(--sc-bg)] border border-[var(--sc-border-neutral)] hover:bg-[var(--sc-inset)] text-[14px] font-medium text-[var(--sc-text)] transition-colors"
              >
                <ExternalLink className="w-4 h-4 text-[var(--sc-accent)]" />
                <span>Open on GitHub</span>
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setReleaseNotesOpen(false)}
                  className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)] transition-colors"
                >
                  Later
                </button>
                <button
                  type="button"
                  disabled={updateStatus.state === 'downloading'}
                  onClick={() => void handleDownloadOrInstallUpdate()}
                  className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] disabled:opacity-50 text-white text-[14px] font-medium transition-colors"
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

      {restoreModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => !restoringMain && setRestoreModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="scripty-restore-main-modal-title"
        >
          <div
            className="w-full max-w-lg bg-[var(--sc-bg)] border border-[var(--sc-border-strong)] sq-lg shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="scripty-restore-main-modal-title"
                  className="text-[20px] font-bold text-[var(--sc-text)]"
                >
                  Restore Main Folder from Backup
                </h3>
                <p className="text-[14px] text-[var(--sc-muted)] mt-1 leading-snug">
                  Pick a backup copy to restore. Scripty saves an automatic safety snapshot of your current Main Folder before restoring.
                </p>
              </div>
              <button
                type="button"
                disabled={restoringMain}
                onClick={() => setRestoreModalOpen(false)}
                aria-label="Close restore picker"
                className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)] transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {(effectiveRestoreSources?.slots || []).map((slot) => {
                const selected = selectedRestoreSlot === slot.id && slot.available;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    disabled={!slot.available || restoringMain}
                    onClick={() => {
                      setSelectedRestoreSlot(slot.id);
                      setRestoreError(null);
                    }}
                    className={`w-full px-4 py-3 sq-md border text-left transition-all ${
                      selected
                        ? 'bg-[var(--sc-accent-tint)] border-[var(--sc-accent)]'
                        : 'bg-[var(--sc-card)] border-[var(--sc-border)] hover:bg-[var(--sc-card-hover)]'
                    } disabled:opacity-50 disabled:hover:bg-[var(--sc-card)]`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[15px] font-semibold text-[var(--sc-text)]">
                        {slot.label} Backup
                      </span>
                      <span
                        className={`text-[14px] font-medium ${
                          slot.available ? 'text-[var(--sc-accent)]' : 'text-[var(--sc-muted)]'
                        }`}
                      >
                        {slot.available
                          ? `${slot.scriptCount} ${slot.scriptCount === 1 ? 'script' : 'scripts'}`
                          : 'Unavailable'}
                      </span>
                    </div>
                    <p className="text-[14px] text-[var(--sc-muted)] mt-0.5 tabular-nums">
                      {slot.available
                        ? slot.timestamp
                          ? `Saved ${new Date(slot.timestamp).toLocaleString()}`
                          : 'Verified backup copy ready'
                        : slot.id === 'previous'
                          ? 'No rotated previous backup copy exists yet.'
                          : 'No verified latest backup copy found.'}
                    </p>
                  </button>
                );
              })}
            </div>

            {restoreError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 sq-sm bg-[var(--sc-accent-tint)] border border-[var(--sc-border-strong)] text-[14px] text-[var(--sc-text)]"
              >
                {restoreError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={restoringMain}
                onClick={() => setRestoreModalOpen(false)}
                className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:text-[var(--sc-text)] hover:bg-[var(--sc-hover-neutral)] disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  restoringMain ||
                  !effectiveRestoreSources?.slots?.find(
                    (s) => s.id === selectedRestoreSlot && s.available
                  )
                }
                onClick={async () => {
                  if (!onRestoreMainFolder) return;
                  setRestoringMain(true);
                  setRestoreError(null);
                  try {
                    const res = await onRestoreMainFolder(selectedRestoreSlot);
                    if (res.ok) {
                      setRestoreModalOpen(false);
                    } else {
                      setRestoreError(res.error || 'Could not restore Main Folder.');
                    }
                  } finally {
                    setRestoringMain(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] disabled:opacity-45 text-white text-[14px] font-semibold transition-colors"
              >
                <RotateCcw className={`w-4 h-4 ${restoringMain ? 'animate-spin' : ''}`} />
                <span>{restoringMain ? 'Restoring…' : 'Restore Selected Copy'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
