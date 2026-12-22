/// <reference types="vite/client" />

export type AppUpdateState =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface AppUpdateStatus {
  state: AppUpdateState;
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  progressPercent?: number;
  message?: string;
  canAutoDownload?: boolean;
}

declare global {
  const __APP_VERSION__: string;

  interface Window {
    scriptyDesktop?: {
      isDesktop?: boolean;
      getSystemFonts?: () => Promise<string[]>;
      getUpdateStatus?: () => Promise<AppUpdateStatus>;
      checkForUpdates?: () => Promise<AppUpdateStatus>;
      downloadUpdate?: () => Promise<AppUpdateStatus>;
      installUpdate?: () => Promise<boolean>;
      openExternal?: (url: string) => Promise<boolean>;
      setTitleBarTheme?: (isDark: boolean) => Promise<boolean>;
      onUpdateStatus?: (callback: (status: AppUpdateStatus) => void) => () => void;
    };
    queryLocalFonts?: () => Promise<Array<{ family: string; fullName?: string; style?: string }>>;
  }
}

export {};
