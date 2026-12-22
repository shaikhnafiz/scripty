/// <reference types="vite/client" />

declare global {
  const __APP_VERSION__: string;

  interface Window {
    scriptyDesktop?: {
      isDesktop?: boolean;
      getSystemFonts?: () => Promise<string[]>;
    };
    queryLocalFonts?: () => Promise<Array<{ family: string; fullName?: string; style?: string }>>;
  }
}

export {};
