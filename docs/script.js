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

  // 2. Static GitHub Star Counter (reads docs/stars.json updated 4x daily by GitHub Actions)
  const starLinks = Array.from(document.querySelectorAll('[data-github-stars]'));
  if (!starLinks.length) return;

  const STARS_JSON_URL = './stars.json';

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

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timerId = controller
    ? window.setTimeout(() => controller.abort(), 5000)
    : null;

  fetch(STARS_JSON_URL, {
    cache: 'no-cache',
    signal: controller ? controller.signal : undefined,
  })
    .then((res) => {
      if (!res.ok) {
        throw new Error(`stars.json HTTP ${res.status}`);
      }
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
      if (timerId !== null) window.clearTimeout(timerId);
    });
})();
