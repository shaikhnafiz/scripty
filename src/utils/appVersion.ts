import { useEffect, useState } from 'react';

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
 * reads `app.getVersion()` from Electron main via preload IPC when running on desktop,
 * falling back to `__APP_VERSION__` (injected from `package.json`) on web/initial paint.
 */
export function useAppVersion(): string {
  const [version, setVersion] = useState<string>(getConfiguredAppVersion);

  useEffect(() => {
    let mounted = true;
    const getVersion = window.scriptyDesktop?.getAppVersion;
    if (typeof getVersion === 'function') {
      void getVersion()
        .then((res) => {
          if (mounted && typeof res === 'string' && res.trim()) {
            setVersion(res.trim());
          }
        })
        .catch(() => {
          // Keep package.json version fallback
        });
    }

    return () => {
      mounted = false;
    };
  }, []);

  return version;
}
