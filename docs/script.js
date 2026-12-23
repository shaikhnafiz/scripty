(() => {
  const frames = Array.from(document.querySelectorAll('[data-blend-pair]'));
  if (!frames.length) return;

  const prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReducedMotion) return;

  const CYCLE_MS = 4200;

  frames.forEach((frame, index) => {
    let showDark = false;
    const toggle = () => {
      showDark = !showDark;
      frame.classList.toggle('is-dark-visible', showDark);
    };

    // Slight stagger between sections so transitions feel organic and calm
    const initialDelay = 2400 + index * 700;
    window.setTimeout(() => {
      toggle();
      window.setInterval(toggle, CYCLE_MS);
    }, initialDelay);
  });
})();
