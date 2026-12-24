(() => {
  const isDevEnv = () =>
    window.location.protocol === 'file:' ||
    /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname || '');

  const logDevWarning = (message, detail) => {
    if (isDevEnv() && typeof console !== 'undefined' && console.warn) {
      console.warn(`[Scripty] ${message}`, detail || '');
    }
  };

  // 1. Auto-blending Light/Dark screenshot showcase
  const frames = Array.from(document.querySelectorAll('[data-blend-pair]'));
  const prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (frames.length && !prefersReducedMotion) {
    const CYCLE_MS = 4200;
    frames.forEach((frame, index) => {
      let showDark = false;
      const toggle = () => {
        showDark = !showDark;
        frame.classList.toggle('is-dark-visible', showDark);
      };

      const initialDelay = 2400 + index * 700;
      window.setTimeout(() => {
        toggle();
        window.setInterval(toggle, CYCLE_MS);
      }, initialDelay);
    });
  }

  // 2. Static GitHub Star Counter (reads docs/stars.json updated 4x daily by GitHub Actions)
  const starLinks = Array.from(document.querySelectorAll('[data-github-stars]'));
  if (starLinks.length) {
    const formatStars = (count) => {
      if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) return '0';
      const whole = Math.floor(count);
      if (whole < 1000) return String(whole);
      const k = whole / 1000;
      const formatted = k >= 10 ? Math.round(k).toString() : k.toFixed(1).replace(/\.0$/, '');
      return `${formatted}k`;
    };

    const applyStarCount = (count) => {
      const formatted = formatStars(count);
      starLinks.forEach((link) => {
        const badge = link.querySelector('[data-star-count]');
        if (!badge) return;
        badge.textContent = formatted;
        link.setAttribute(
          'aria-label',
          `Star Scripty on GitHub (${formatted} ${formatted === '1' ? 'star' : 'stars'})`
        );
      });
    };

    const starsController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const starsTimer = starsController
      ? window.setTimeout(() => starsController.abort(), 5000)
      : null;

    fetch('./stars.json', {
      cache: 'no-cache',
      signal: starsController ? starsController.signal : undefined,
    })
      .then((res) => {
        if (!res.ok) throw new Error(`stars.json HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        const count = data && data.stars;
        if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
          applyStarCount(count);
        } else {
          throw new Error('Invalid stars.json payload');
        }
      })
      .catch((err) => {
        logDevWarning('Unable to load stars.json:', err);
      })
      .finally(() => {
        if (starsTimer !== null) window.clearTimeout(starsTimer);
      });
  }

  // 3. Static Latest Installer Download Resolver (reads docs/release.json, safe fallback on errors)
  const downloadLinks = Array.from(document.querySelectorAll('[data-release-download]'));
  if (downloadLinks.length) {
    const validateInstallerDownloadUrl = (rawUrl, assetName) => {
      if (typeof rawUrl !== 'string' || typeof assetName !== 'string') return null;
      const cleanName = assetName.trim();
      if (
        !/\.exe$/i.test(cleanName) ||
        /(uninstaller|elevate|helper|__uninstaller)/i.test(cleanName)
      ) {
        return null;
      }
      try {
        const parsed = new URL(rawUrl.trim());
        if (parsed.protocol !== 'https:') return null;
        if (parsed.hostname.toLowerCase() !== 'github.com') return null;
        const lowerPath = parsed.pathname.toLowerCase();
        if (
          !lowerPath.startsWith('/shaikhnafiz/scripty/releases/download/') ||
          !lowerPath.endsWith('.exe')
        ) {
          return null;
        }
        return parsed.toString();
      } catch {
        return null;
      }
    };

    const relController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const relTimer = relController
      ? window.setTimeout(() => relController.abort(), 5000)
      : null;

    fetch('./release.json', {
      cache: 'no-cache',
      signal: relController ? relController.signal : undefined,
    })
      .then((res) => {
        if (!res.ok) throw new Error(`release.json HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        const verifiedUrl = validateInstallerDownloadUrl(
          data && data.downloadUrl,
          data && data.assetName
        );
        if (!verifiedUrl) {
          throw new Error('Invalid release.json payload');
        }
        downloadLinks.forEach((link) => {
          link.href = verifiedUrl;
          if (data && typeof data.version === 'string' && data.version.trim()) {
            link.setAttribute('data-release-version', data.version.trim());
          }
        });
      })
      .catch((err) => {
        // Keep default https://github.com/shaikhnafiz/scripty/releases/latest fallback untouched
        logDevWarning('Unable to load release.json; keeping Releases fallback:', err);
      })
      .finally(() => {
        if (relTimer !== null) window.clearTimeout(relTimer);
      });
  }
})();
