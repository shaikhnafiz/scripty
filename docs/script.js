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

  // 2. Live GitHub Star Counter (12-min localStorage cache + rate-limit safe fallback)
  const starLinks = Array.from(document.querySelectorAll('[data-github-stars]'));
  if (!starLinks.length) return;

  const CACHE_KEY = 'scripty_github_stars_v1';
  const CACHE_TTL_MS = 12 * 60 * 1000;
  const API_URL = 'https://api.github.com/repos/shaikhnafiz/scripty';

  const formatStars = (count) => {
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) return null;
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
      if (formatted !== null) {
        badge.textContent = formatted;
        badge.hidden = false;
        link.setAttribute('aria-label', `Star Scripty on GitHub (${formatted} stars)`);
      } else {
        badge.textContent = '';
        badge.hidden = true;
        link.setAttribute('aria-label', 'Star Scripty on GitHub');
      }
    });
  };

  let cachedEntry = null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.count === 'number' &&
        Number.isFinite(parsed.count) &&
        parsed.count >= 0 &&
        typeof parsed.fetchedAt === 'number'
      ) {
        cachedEntry = parsed;
      }
    }
  } catch {
    cachedEntry = null;
  }

  if (cachedEntry) {
    applyStarCount(cachedEntry.count);
  }

  const isFresh =
    cachedEntry && Date.now() - cachedEntry.fetchedAt < CACHE_TTL_MS;
  if (isFresh) return;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timerId = controller
    ? window.setTimeout(() => controller.abort(), 5000)
    : null;

  fetch(API_URL, {
    headers: { Accept: 'application/vnd.github+json' },
    signal: controller ? controller.signal : undefined,
  })
    .then((res) => {
      if ((res.status === 403 || res.status === 429) && cachedEntry) {
        try {
          window.localStorage.setItem(
            CACHE_KEY,
            JSON.stringify({ count: cachedEntry.count, fetchedAt: Date.now() })
          );
        } catch {
          // Ignore storage quota errors
        }
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return res.json();
    })
    .then((data) => {
      const count = data && data.stargazers_count;
      if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
        applyStarCount(count);
        try {
          window.localStorage.setItem(
            CACHE_KEY,
            JSON.stringify({ count, fetchedAt: Date.now() })
          );
        } catch {
          // Ignore storage quota errors
        }
      }
    })
    .catch(() => {
      // On rate-limit/offline: keep cached value if present, otherwise clean Star button without empty badge
      if (cachedEntry) {
        applyStarCount(cachedEntry.count);
      } else {
        applyStarCount(null);
      }
    })
    .finally(() => {
      if (timerId !== null) window.clearTimeout(timerId);
    });
})();
