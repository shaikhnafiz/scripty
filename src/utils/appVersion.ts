import { useEffect, useState } from 'react';

interface TauriInternalsWindow extends Window {
  __TAURI_INTERNALS__?: {
    invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  };
}

/**
 * Fallback version injected at build time from package.json via Vite `define`.
 */
export function getConfiguredAppVersion(): string {
  return typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__
    ? __APP_VERSION__
    : '0.0.0';
}

/**
 * Resolves the live application version dynamically:
 * uses Tauri v2's `plugin:app|version` IPC when running inside Tauri,
 * and falls back to `__APP_VERSION__` (injected from `package.json`) on web.
 */
export function useAppVersion(): string {
  const [version, setVersion] = useState<string>(getConfiguredAppVersion);

  useEffect(() => {
    let mounted = true;
    const tauriWindow = window as TauriInternalsWindow;
    const invoke = tauriWindow.__TAURI_INTERNALS__?.invoke;

    if (typeof invoke === 'function') {
      invoke('plugin:app|version')
        .then((res) => {
          if (mounted && typeof res === 'string' && res.trim()) {
            setVersion(res.trim());
          }
        })
        .catch(() => {
          // Keep package.json version fallback when not running under Tauri app plugin
        });
    }

    return () => {
      mounted = false;
    };
  }, []);

  return version;
}
