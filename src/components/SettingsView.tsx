import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  CloudOff,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Type,
  Upload,
  X,
} from 'lucide-react';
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
    <div className="h-full overflow-y-auto px-8 py-8 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight text-[#1D1D1F]">Settings</h1>
          <p className="text-[15px] text-[#6E6E73] mt-0.5">
            Manage workspace folders, automatic backups, app interface fonts, and archive rules.
          </p>
        </div>
        <span className="inline-flex items-center px-3 py-1 sq-xs bg-[#F3E6D5] border border-[#800020]/[0.1] shadow-2xs text-[14px] font-semibold text-[#800020] tabular-nums">
          Scripty v{appVersion}
        </span>
      </div>

      {/* Folders & Backup */}
      <section className="apple-card sq-lg p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <HardDrive className="w-6 h-6 text-[#800020] shrink-0" />
            <div>
              <h2 className="text-[19px] font-semibold text-[#1D1D1F]">Folders & Backup</h2>
              <p className="text-[14px] text-[#6E6E73]">
                Choose where Scripty saves your work and keeps a backup copy.
              </p>
            </div>
          </div>

          <button
            onClick={async () => {
              setBackingUp(true);
              await onRunBackupNow();
              setBackingUp(false);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[#F3E6D5]/75 hover:bg-[#F3E6D5] text-[14px] font-medium text-[#1D1D1F] transition-colors"
          >
            <RefreshCw className={`w-4 h-4 text-[#800020] ${backingUp ? 'animate-spin' : ''}`} />
            <span>Mirror Backup Now</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 sq-md bg-[#F3E6D5]/45 border border-black/[0.06] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13px] font-semibold uppercase tracking-wider text-[#86868B]">
                Main Folder
              </div>
              <div className="text-[16px] font-semibold text-[#1D1D1F] truncate mt-0.5">
                {folderStatus.mainFolderName || settings.mainFolderName || 'App Storage (Default)'}
              </div>
              <div className="text-[14px] text-[#6E6E73] mt-0.5">
                Stores your active scripts, spaces, posters, and media.
              </div>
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

          <div className="p-4 sq-md bg-[#F3E6D5]/45 border border-black/[0.06] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13px] font-semibold uppercase tracking-wider text-[#86868B]">
                Backup Folder
              </div>
              <div className="text-[16px] font-semibold text-[#1D1D1F] truncate mt-0.5">
                {folderStatus.backupFolderName || settings.backupFolderName || 'Not selected'}
              </div>
              <div className="text-[14px] text-[#6E6E73] mt-0.5">
                {settings.lastBackupAt
                  ? `Last mirrored: ${new Date(settings.lastBackupAt).toLocaleTimeString()}`
                  : 'Keeps an automatic mirror copy for safety.'}
              </div>
            </div>
            <button
              onClick={onPickBackupFolder}
              disabled={!folderStatus.fsSupported}
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2 sq-sm bg-white border border-black/[0.1] disabled:opacity-40 text-[#1D1D1F] text-[14px] font-medium hover:bg-[#F3E6D5]/60 transition-colors"
            >
              <ShieldCheck className="w-4 h-4 text-[#800020]" />
              <span>Select</span>
            </button>
          </div>
        </div>

        <div className="p-4 sq-md bg-[#F3E6D5]/30 border border-dashed border-[#800020]/[0.15] flex items-center justify-between gap-3 text-[14px] text-[#6E6E73]">
          <div className="flex items-center gap-2.5">
            <CloudOff className="w-4 h-4 text-[#86868B] shrink-0" />
            <span>
              <strong className="text-[#3A3A3C]">Google Drive Sync:</strong> Coming soon — local
              storage only for now.
            </span>
          </div>
          <span className="px-2.5 py-0.5 sq-xs bg-[#F3E6D5] text-[#800020] text-[14px] font-medium shrink-0">
            Coming Soon
          </span>
        </div>
      </section>

      {/* Primary & Secondary Fonts */}
      <section className="apple-card sq-lg p-6 space-y-6">
        <div className="flex items-center gap-3">
          <Type className="w-6 h-6 text-[#D45060] shrink-0" />
          <div>
            <h2 className="text-[19px] font-semibold text-[#1D1D1F]">
              App UI Fonts (Primary & Secondary)
            </h2>
            <p className="text-[14px] text-[#6E6E73]">
              Applies to Scripty&apos;s interface chrome (sidebar, dashboard, menus, and toolbars).
              Individual scripts and templates keep their own writing fonts.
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

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Primary Font Column */}
          <div className="p-4 sq-md bg-[#F3E6D5]/45 border border-black/[0.06] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <label className="text-[14px] font-semibold uppercase tracking-wider text-[#800020] block">
                  Primary Font
                </label>
                <span className="text-[13.5px] text-[#6E6E73]">English / Default</span>
              </div>
              <Tooltip content="Load font file (.ttf, .otf, .woff2)" side="top">
                <button
                  type="button"
                  onClick={() => primaryFontInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm bg-white border border-black/[0.08] hover:border-[#D45060]/50 text-[14px] font-medium text-[#1D1D1F] transition-colors shrink-0"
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
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs bg-white border border-black/[0.08] text-[14px]"
                  >
                    <span>{f.family}</span>
                    <span className="text-[12.5px] text-[#86868B]">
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
          <div className="p-4 sq-md bg-[#F3E6D5]/45 border border-black/[0.06] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <label className="text-[14px] font-semibold uppercase tracking-wider text-[#800020] block">
                  Secondary Font
                </label>
                <span className="text-[13.5px] text-[#6E6E73]">
                  Bangla / Secondary script
                </span>
              </div>
              <Tooltip content="Load font file (.ttf, .otf, .woff2)" side="top">
                <button
                  type="button"
                  onClick={() => secondaryFontInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm bg-white border border-black/[0.08] hover:border-[#D45060]/50 text-[14px] font-medium text-[#1D1D1F] transition-colors shrink-0"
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
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs bg-white border border-black/[0.08] text-[14px]"
                  >
                    <span>{f.family}</span>
                    <span className="text-[12.5px] text-[#86868B]">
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

        {/* Compact Live Preview */}
        <div
          className="p-5 sq-md bg-white border border-black/[0.08] space-y-1.5"
          style={{ fontFamily: previewStack }}
        >
          <div className="text-[13px] font-semibold uppercase tracking-wider text-[#86868B]">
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
      <section className="apple-card sq-lg p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Archive className="w-6 h-6 text-[#800020] shrink-0" />
            <div>
              <h2 className="text-[19px] font-semibold text-[#1D1D1F]">Archive Retention</h2>
              <p className="text-[14px] text-[#6E6E73]">
                Keep archived scripts for this long (default: 30 days) before permanent removal.
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 sq-md bg-[#F3E6D5]/45 border border-black/[0.06] flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-[15px] font-semibold text-[#1D1D1F]">Retention Period</div>
            <div className="text-[14px] text-[#6E6E73] mt-0.5">
              Archived scripts are permanently removed after{' '}
              <strong className="text-[#800020]">{defaultRetention}</strong>{' '}
              {defaultRetention === 1 ? 'day' : 'days'}.
            </div>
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
                  className="w-20 px-2.5 py-1.5 sq-sm bg-white border border-black/[0.09] text-[14px] font-semibold tabular-nums outline-none focus:ring-2 focus:ring-[#D45060]/25"
                />
                <span className="text-[14px] text-[#6E6E73]">days</span>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
