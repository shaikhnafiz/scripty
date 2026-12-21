import React, { useRef, useState } from 'react';
import {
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
import { BUILTIN_BANGLA_FONTS, BUILTIN_ENGLISH_FONTS } from '../data/seedData';
import { buildDualFontStack, registerFontBuffer } from '../services/fonts/fontLoader';
import type { FolderConnectionStatus } from '../services/storage/StorageAdapter';
import { storageService } from '../services/storage/StorageService';
import type { AppSettings, CustomFont } from '../types/scripty';
import {
  ARCHIVE_RETENTION_PRESETS,
  clampRetentionDays,
  MAX_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
} from '../utils/archive';
import { useAppVersion } from '../utils/appVersion';
import { createId } from '../utils/metrics';
import { AppleSelect } from './AppleDropdown';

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
  const banglaFontInputRef = useRef<HTMLInputElement>(null);
  const englishFontInputRef = useRef<HTMLInputElement>(null);

  const handleFontUpload = async (file: File, scriptTarget: 'bangla' | 'english') => {
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext !== 'ttf' && ext !== 'otf' && ext !== 'woff2') return;

    const fontId = createId('font');
    const family = file.name.replace(/\.(ttf|otf|woff2)$/i, '').replace(/[_-]+/g, ' ');
    const buffer = await storageService.saveFontFile(fontId, file, file.name);
    await registerFontBuffer(family, buffer, scriptTarget);

    const newFont: CustomFont = {
      id: fontId,
      family,
      fileName: file.name,
      mediaId: fontId,
      format: ext,
      scriptTarget,
      addedAt: new Date().toISOString(),
    };

    onUpdateSettings({
      ...settings,
      customFonts: [...settings.customFonts, newFont],
      banglaFont: scriptTarget === 'bangla' ? family : settings.banglaFont,
      englishFont: scriptTarget === 'english' ? family : settings.englishFont,
    });
  };

  const removeCustomFont = (fontId: string) => {
    onUpdateSettings({
      ...settings,
      customFonts: settings.customFonts.filter((f) => f.id !== fontId),
    });
  };

  const banglaCustom = settings.customFonts.filter((f) => f.scriptTarget === 'bangla');
  const englishCustom = settings.customFonts.filter((f) => f.scriptTarget === 'english');
  const previewStack = buildDualFontStack(settings.englishFont, settings.banglaFont);

  return (
    <div className="h-full overflow-y-auto px-8 py-8 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight text-[#1D1D1F]">Settings</h1>
          <p className="text-[15px] text-[#6E6E73] mt-0.5">
            Manage local workspace folders, debounced auto-backup, and separate Bangla & English typography.
          </p>
        </div>
        <span className="inline-flex items-center px-3 py-1 sq-xs bg-[#F3E6D5] border border-[#800020]/[0.1] shadow-2xs text-[12.5px] font-semibold text-[#800020] tabular-nums">
          Scripty v{appVersion}
        </span>
      </div>

      {/* Local-First Storage & Backup Folders */}
      <section className="apple-card sq-lg p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <HardDrive className="w-6 h-6 text-[#800020] shrink-0" />
            <div>
              <h2 className="text-[18px] font-semibold text-[#1D1D1F]">
                Local Folders & Debounced Backup
              </h2>
              <p className="text-[13.5px] text-[#6E6E73]">
                Browser File System Access API with IndexedDB fallback (Tauri v2 migration-ready).
              </p>
            </div>
          </div>

          <button
            onClick={async () => {
              setBackingUp(true);
              await onRunBackupNow();
              setBackingUp(false);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[#F3E6D5]/75 hover:bg-[#F3E6D5] text-[13.5px] font-medium text-[#1D1D1F] transition-colors"
          >
            <RefreshCw className={`w-4 h-4 text-[#800020] ${backingUp ? 'animate-spin' : ''}`} />
            <span>Mirror Backup Now</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 sq-md bg-[#F3E6D5]/45 border border-black/[0.06] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[12px] font-semibold uppercase tracking-wider text-[#86868B]">
                Main Folder
              </div>
              <div className="text-[15px] font-semibold text-[#1D1D1F] truncate mt-0.5">
                {folderStatus.mainFolderName || settings.mainFolderName || 'Browser IndexedDB (Default)'}
              </div>
              <div className="text-[12px] text-[#6E6E73] mt-0.5">
                Stores spaces, covers, DPs, scripts (.json + .docx), templates, media & fonts
              </div>
            </div>
            <button
              onClick={onPickMainFolder}
              disabled={!folderStatus.fsSupported}
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2 sq-sm bg-[#800020] disabled:opacity-40 text-white text-[13.5px] font-medium hover:bg-[#D45060] transition-colors"
            >
              <FolderOpen className="w-4 h-4" />
              <span>Select</span>
            </button>
          </div>

          <div className="p-4 sq-md bg-[#F3E6D5]/45 border border-black/[0.06] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[12px] font-semibold uppercase tracking-wider text-[#86868B]">
                Backup Folder (Auto-Mirror)
              </div>
              <div className="text-[15px] font-semibold text-[#1D1D1F] truncate mt-0.5">
                {folderStatus.backupFolderName || settings.backupFolderName || 'Not connected'}
              </div>
              <div className="text-[12px] text-[#6E6E73] mt-0.5">
                {settings.lastBackupAt
                  ? `Last mirrored: ${new Date(settings.lastBackupAt).toLocaleTimeString()}`
                  : `Debounced (${settings.backupDebounceMs}ms) auto-mirror on save`}
              </div>
            </div>
            <button
              onClick={onPickBackupFolder}
              disabled={!folderStatus.fsSupported}
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2 sq-sm bg-white border border-black/[0.1] disabled:opacity-40 text-[#1D1D1F] text-[13.5px] font-medium hover:bg-[#F3E6D5]/60 transition-colors"
            >
              <ShieldCheck className="w-4 h-4 text-[#800020]" />
              <span>Select</span>
            </button>
          </div>
        </div>

        {/* Clean Disabled Future Google Drive Hook */}
        <div className="p-4 sq-md bg-[#F3E6D5]/30 border border-dashed border-[#800020]/[0.15] flex items-center justify-between gap-3 text-[13.5px] text-[#6E6E73]">
          <div className="flex items-center gap-2.5">
            <CloudOff className="w-4 h-4 text-[#86868B]" />
            <span>
              <strong className="text-[#3A3A3C]">Google Drive Sync:</strong> Disabled in local-first prototype (reserved future hook).
            </span>
          </div>
          <span className="px-2.5 py-0.5 sq-xs bg-[#F3E6D5] text-[#800020] text-[11.5px] font-medium">
            Future Hook
          </span>
        </div>
      </section>

      {/* Dual Font Settings: Separate Bangla & English */}
      <section className="apple-card sq-lg p-6 space-y-6">
        <div className="flex items-center gap-3">
          <Type className="w-6 h-6 text-[#D45060] shrink-0" />
          <div>
            <h2 className="text-[18px] font-semibold text-[#1D1D1F]">
              Dual Typography (Separate Bangla & English Fonts)
            </h2>
            <p className="text-[13.5px] text-[#6E6E73]">
              Bengali characters automatically use your Bangla font while Latin text uses your English font.
            </p>
          </div>
        </div>

        <input
          ref={banglaFontInputRef}
          type="file"
          accept=".ttf,.otf,.woff2"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFontUpload(f, 'bangla');
            e.target.value = '';
          }}
        />
        <input
          ref={englishFontInputRef}
          type="file"
          accept=".ttf,.otf,.woff2"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFontUpload(f, 'english');
            e.target.value = '';
          }}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Bangla Font Column */}
          <div className="p-4 sq-md bg-[#F3E6D5]/45 border border-black/[0.06] space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-[13px] font-semibold uppercase tracking-wider text-[#800020]">
                Bangla Font (বাংলা)
              </label>
              <button
                onClick={() => banglaFontInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm bg-white border border-black/[0.08] hover:border-[#D45060]/50 text-[12.5px] font-medium text-[#1D1D1F] transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-[#800020]" />
                <span>Load .ttf/.otf/.woff2</span>
              </button>
            </div>

            <AppleSelect
              ariaLabel="Bangla Font"
              value={settings.banglaFont}
              onChange={(val) => onUpdateSettings({ ...settings, banglaFont: val })}
              options={[
                ...BUILTIN_BANGLA_FONTS.map((f) => ({
                  value: f.id,
                  label: f.label,
                  fontFamily: f.id,
                })),
                ...banglaCustom.map((f) => ({
                  value: f.family,
                  label: f.family,
                  hint: `Local .${f.format}`,
                  fontFamily: f.family,
                })),
              ]}
            />

            {banglaCustom.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {banglaCustom.map((f) => (
                  <span
                    key={f.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs bg-white border border-black/[0.08] text-[12px]"
                  >
                    {f.family}
                    <button
                      onClick={() => removeCustomFont(f.id)}
                      className="text-[#86868B] hover:text-[#D45060]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* English Font Column */}
          <div className="p-4 sq-md bg-[#F3E6D5]/45 border border-black/[0.06] space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-[13px] font-semibold uppercase tracking-wider text-[#800020]">
                English Font (Latin)
              </label>
              <button
                onClick={() => englishFontInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 sq-sm bg-white border border-black/[0.08] hover:border-[#D45060]/50 text-[12.5px] font-medium text-[#1D1D1F] transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-[#800020]" />
                <span>Load .ttf/.otf/.woff2</span>
              </button>
            </div>

            <AppleSelect
              ariaLabel="English Font"
              value={settings.englishFont}
              onChange={(val) => onUpdateSettings({ ...settings, englishFont: val })}
              options={[
                ...BUILTIN_ENGLISH_FONTS.map((f) => ({
                  value: f.id,
                  label: f.label,
                  fontFamily: f.id,
                })),
                ...englishCustom.map((f) => ({
                  value: f.family,
                  label: f.family,
                  hint: `Local .${f.format}`,
                  fontFamily: f.family,
                })),
              ]}
            />

            {englishCustom.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {englishCustom.map((f) => (
                  <span
                    key={f.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs bg-white border border-black/[0.08] text-[12px]"
                  >
                    {f.family}
                    <button
                      onClick={() => removeCustomFont(f.id)}
                      className="text-[#86868B] hover:text-[#D45060]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Live Bilingual Preview */}
        <div
          className="p-5 sq-md bg-white border border-black/[0.08] space-y-1.5"
          style={{ fontFamily: previewStack }}
        >
          <div className="text-[11.5px] font-semibold uppercase tracking-wider text-[#86868B]">
            Live Dual-Font Preview
          </div>
          <div className="text-[18px] font-semibold text-[#1D1D1F]">
            Shutter Island (2010) — রহস্যময় টাইম লুপ এবং সম্পূর্ণ গল্প ব্যাখ্যা
          </div>
          <div className="text-[15px] text-[#3A3A3C]">
            Every English word uses <strong>{settings.englishFont}</strong>, এবং প্রতিটি বাংলা শব্দ স্বয়ংক্রিয়ভাবে <strong>{settings.banglaFont}</strong> ফন্টে দেখাবে।
          </div>
        </div>
      </section>

      {/* Archive & Auto-Purge Retention Policy */}
      <section className="apple-card sq-lg p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Archive className="w-6 h-6 text-[#800020] shrink-0" />
            <div>
              <h2 className="text-[18px] font-semibold text-[#1D1D1F]">
                Archive / Auto-Purge Retention
              </h2>
              <p className="text-[13.5px] text-[#6E6E73]">
                Archived scripts are retained globally for this duration (default: 30 days) before
                permanent deletion.
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 sq-md bg-[#F3E6D5]/45 border border-black/[0.06] flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-[14px] font-semibold text-[#1D1D1F]">
              Global Retention Schedule
            </div>
            <div className="text-[12.5px] text-[#6E6E73] mt-0.5">
              Currently set to auto-purge archived scripts after{' '}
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
                    className={`px-3 py-1.5 sq-xs text-[12.5px] font-semibold transition-all ${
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
                className={`px-3 py-1.5 sq-xs text-[12.5px] font-semibold transition-all ${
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
                  className="w-20 px-2.5 py-1.5 sq-sm bg-white border border-black/[0.09] text-[13.5px] font-semibold tabular-nums outline-none focus:ring-2 focus:ring-[#D45060]/25"
                />
                <span className="text-[12.5px] text-[#6E6E73]">days</span>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
