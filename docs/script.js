(() => {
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

  // 2. Hardened Live GitHub Star Counter (Bounded TTL + SWR + Rate-limit Backoff + Deduplication)
  const starLinks = Array.from(document.querySelectorAll('[data-github-stars]'));
  if (!starLinks.length) return;

  const CACHE_KEY = 'scripty_github_stars_v1';
  const RATE_LIMIT_KEY = 'scripty_github_stars_backoff_v1';
  const INFLIGHT_KEY = 'scripty_github_stars_inflight_v1';
  const ZERO_CACHE_TTL_MS = 2 * 60 * 1000;
  const POSITIVE_CACHE_TTL_MS = 5 * 60 * 1000;
  const DEFAULT_BACKOFF_MS = 2 * 60 * 1000;
  const MAX_BACKOFF_MS = 15 * 60 * 1000;
  const INFLIGHT_WINDOW_MS = 5 * 1000;
  const API_URL = 'https://api.github.com/repos/shaikhnafiz/scripty';

  const isDevEnv = () =>
    window.location.protocol === 'file:' ||
    /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname || '');

  const logDevWarning = (message, detail) => {
    if (isDevEnv() && typeof console !== 'undefined' && console.warn) {
      console.warn(`[Scripty] ${message}`, detail || '');
    }
  };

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

  const readCache = () => {
    try {
      const raw = window.localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.count === 'number' &&
        Number.isFinite(parsed.count) &&
        parsed.count >= 0 &&
        typeof parsed.fetchedAt === 'number' &&
        Number.isFinite(parsed.fetchedAt)
      ) {
        return parsed;
      }
    } catch {
      return null;
    }
    return null;
  };

  const writeCache = (count) => {
    try {
      window.localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ count, fetchedAt: Date.now() })
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  const readRateLimitUntil = () => {
    try {
      const raw = window.localStorage.getItem(RATE_LIMIT_KEY);
      const ts = raw ? Number.parseInt(raw, 10) : 0;
      return Number.isFinite(ts) ? ts : 0;
    } catch {
      return 0;
    }
  };

  const isSessionFetchInFlight = () => {
    try {
      const raw = window.sessionStorage.getItem(INFLIGHT_KEY);
      const startedAt = raw ? Number.parseInt(raw, 10) : 0;
      return Number.isFinite(startedAt) && Date.now() - startedAt < INFLIGHT_WINDOW_MS;
    } catch {
      return false;
    }
  };

  const markSessionFetchInFlight = (active) => {
    try {
      if (active) {
        window.sessionStorage.setItem(INFLIGHT_KEY, String(Date.now()));
      } else {
        window.sessionStorage.removeItem(INFLIGHT_KEY);
      }
    } catch {
      // Ignore sessionStorage restrictions
    }
  };

  // SWR Step 1: Render cached/fallback count immediately with zero layout shift
  const cachedEntry = readCache();
  applyStarCount(cachedEntry ? cachedEntry.count : 0);

  // SWR Step 2: Check bounded TTL (2 min for 0, 5 min for >0) and backoff window
  const now = Date.now();
  const activeTtl =
    cachedEntry && cachedEntry.count > 0 ? POSITIVE_CACHE_TTL_MS : ZERO_CACHE_TTL_MS;
  const isFresh = Boolean(cachedEntry && now - cachedEntry.fetchedAt < activeTtl);
  if (isFresh) return;

  const rateLimitedUntil = readRateLimitUntil();
  if (rateLimitedUntil > now) {
    logDevWarning('Skipping GitHub star fetch during active rate-limit backoff.');
    return;
  }

  // Step 3: Deduplicate in-flight requests per tab/session
  if (window.__scriptyStarFetchPromise || isSessionFetchInFlight()) {
    if (window.__scriptyStarFetchPromise) {
      void window.__scriptyStarFetchPromise.then((count) => {
        if (typeof count === 'number') applyStarCount(count);
      });
    }
    return;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timerId = controller
    ? window.setTimeout(() => controller.abort(), 5000)
    : null;

  const onPageHide = () => {
    markSessionFetchInFlight(false);
    if (controller) controller.abort();
  };
  window.addEventListener('pagehide', onPageHide, { once: true });
  markSessionFetchInFlight(true);

  const requestPromise = fetch(API_URL, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-cache',
    signal: controller ? controller.signal : undefined,
  })
    .then((res) => {
      if (res.status === 403 || res.status === 429) {
        const resetSec = Number.parseInt(res.headers.get('x-ratelimit-reset') || '', 10);
        const nowMs = Date.now();
        const resetMs =
          Number.isFinite(resetSec) && resetSec * 1000 > nowMs
            ? Math.min(Math.max(resetSec * 1000, nowMs + 30000), nowMs + MAX_BACKOFF_MS)
            : nowMs + DEFAULT_BACKOFF_MS;
        try {
          window.localStorage.setItem(RATE_LIMIT_KEY, String(resetMs));
        } catch {
          // Ignore storage quota errors
        }
        throw new Error(`GitHub API rate limit (HTTP ${res.status})`);
      }
      if (!res.ok) {
        throw new Error(`GitHub API HTTP ${res.status}`);
      }
      return res.json();
    })
    .then((data) => {
      const count = data && data.stargazers_count;
      if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
        applyStarCount(count);
        writeCache(count);
        try {
          window.localStorage.removeItem(RATE_LIMIT_KEY);
        } catch {
          // Ignore storage errors
        }
        return count;
      }
      return null;
    })
    .catch((err) => {
      if (cachedEntry && typeof cachedEntry.count === 'number') {
        applyStarCount(cachedEntry.count);
      }
      logDevWarning('Unable to refresh GitHub star count:', err);
      return null;
    })
    .finally(() => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('pagehide', onPageHide);
      markSessionFetchInFlight(false);
      delete window.__scriptyStarFetchPromise;
    });

  window.__scriptyStarFetchPromise = requestPromise;
})();
