import React, { useEffect, useId, useRef, useState } from 'react';
import type { SpotlightIntensity } from '../../types/scripty';

interface WriterSpotlightOverlayProps {
  active: boolean;
  paperRef: React.RefObject<HTMLDivElement | null>;
  focusedBlockId: string | null;
  intensity: SpotlightIntensity;
  carriageRail: boolean;
}

const INTENSITY_CONFIG: Record<
  SpotlightIntensity,
  {
    coreWidth: number;
    coreHeight: number;
    coneWidth: number;
    coneHeight: number;
    coreAlpha: number;
    coneAlpha: number;
    grainOpacity: number;
    vignetteStrength: number;
  }
> = {
  subtle: {
    coreWidth: 520,
    coreHeight: 190,
    coneWidth: 740,
    coneHeight: 420,
    coreAlpha: 0.56,
    coneAlpha: 0.34,
    grainOpacity: 0.068,
    vignetteStrength: 0.28,
  },
  focused: {
    coreWidth: 680,
    coreHeight: 230,
    coneWidth: 940,
    coneHeight: 520,
    coreAlpha: 0.72,
    coneAlpha: 0.44,
    grainOpacity: 0.08,
    vignetteStrength: 0.34,
  },
  wide: {
    coreWidth: 880,
    coreHeight: 300,
    coneWidth: 1180,
    coneHeight: 640,
    coreAlpha: 0.82,
    coneAlpha: 0.52,
    grainOpacity: 0.09,
    vignetteStrength: 0.22,
  },
};

const RAIL_HORIZONTAL_INSET = 34;
const PUCK_WIDTH = 68;
const PUCK_HALF_WIDTH = PUCK_WIDTH / 2;

/**
 * Fallback 2: Measure caret using an offscreen mirror element matching the active block's
 * computed typography when collapsed Range.getBoundingClientRect() returns empty (e.g. Bangla
 * conjuncts/ligatures, zero-width joiners, or empty trailing paragraphs).
 */
function measureViaHiddenMirror(
  hostEl: HTMLElement,
  offsetText: string
): { x: number; baselineY: number } | null {
  const hostRect = hostEl.getBoundingClientRect();
  if (hostRect.width === 0 || hostRect.height === 0) return null;

  const cs = window.getComputedStyle(hostEl);
  const mirror = document.createElement('div');
  mirror.style.position = 'fixed';
  mirror.style.left = '-9999px';
  mirror.style.top = '0';
  mirror.style.visibility = 'hidden';
  mirror.style.pointerEvents = 'none';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.wordBreak = cs.wordBreak;
  mirror.style.overflowWrap = cs.overflowWrap;
  mirror.style.boxSizing = cs.boxSizing;
  mirror.style.width = `${hostRect.width}px`;
  mirror.style.padding = cs.padding;
  mirror.style.fontFamily = cs.fontFamily;
  mirror.style.fontSize = cs.fontSize;
  mirror.style.fontWeight = cs.fontWeight;
  mirror.style.fontStyle = cs.fontStyle;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.letterSpacing = cs.letterSpacing;

  mirror.textContent = offsetText;
  const probe = document.createElement('span');
  probe.textContent = '\u200b';
  mirror.appendChild(probe);
  document.body.appendChild(mirror);

  try {
    const mirrorRect = mirror.getBoundingClientRect();
    const probeRect = probe.getBoundingClientRect();
    const relX = probeRect.left - mirrorRect.left;
    const relBaselineY = probeRect.top - mirrorRect.top + probeRect.height * 0.85;
    return {
      x: hostRect.left + relX,
      baselineY: hostRect.top + relBaselineY,
    };
  } finally {
    document.body.removeChild(mirror);
  }
}

export const WriterSpotlightOverlay: React.FC<WriterSpotlightOverlayProps> = ({
  active,
  paperRef,
  focusedBlockId,
  intensity,
  carriageRail,
}) => {
  const baseId = useId().replace(/:/g, '_');
  const grainFilterId = `${baseId}_grain`;
  const fiberFilterId = `${baseId}_fiber`;
  const coreSpotRef = useRef<HTMLDivElement>(null);
  const coneSpotRef = useRef<HTMLDivElement>(null);
  const contactGlowRef = useRef<HTMLDivElement>(null);
  const contactShadowRef = useRef<HTMLDivElement>(null);
  const railBarRef = useRef<HTMLDivElement>(null);
  const carriagePuckRef = useRef<HTMLDivElement>(null);

  const [hasFocus, setHasFocus] = useState(true);

  const springRef = useRef<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    tx: number;
    ty: number;
    initialized: boolean;
    lastTime: number;
  }>({
    x: 180,
    y: 220,
    vx: 0,
    vy: 0,
    tx: 180,
    ty: 220,
    initialized: false,
    lastTime: 0,
  });

  const rafRef = useRef<number | null>(null);
  const reducedMotionRef = useRef(false);

  const cfg = INTENSITY_CONFIG[intensity];
  const halfCoreW = cfg.coreWidth / 2;
  const halfCoreH = cfg.coreHeight / 2;
  const halfConeW = cfg.coneWidth / 2;
  const halfConeH = cfg.coneHeight / 2;

  useEffect(() => {
    if (!active) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      springRef.current.initialized = false;
      springRef.current.vx = 0;
      springRef.current.vy = 0;
      return;
    }

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mq.matches;
    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener('change', handleMotionChange);

    const applyTransforms = (x: number, baselineY: number) => {
      const core = coreSpotRef.current;
      const cone = coneSpotRef.current;
      const contact = contactGlowRef.current;
      const contactShadow = contactShadowRef.current;
      const rail = railBarRef.current;
      const puck = carriagePuckRef.current;

      const railY = baselineY + 18;
      if (core) {
        core.style.transform = `translate3d(${x - halfCoreW}px, ${baselineY - halfCoreH * 0.56}px, 0)`;
      }
      if (cone) {
        // Anchored slightly above the active line to simulate an overhead desk lamp
        cone.style.transform = `translate3d(${x - halfConeW}px, ${baselineY - halfConeH * 0.62}px, 0)`;
      }
      if (contact) {
        contact.style.transform = `translate3d(${x - 42}px, ${baselineY - 12}px, 0)`;
      }
      if (contactShadow) {
        contactShadow.style.transform = `translate3d(${x - 46}px, ${railY + 14}px, 0)`;
      }
      if (rail) {
        rail.style.transform = `translate3d(0px, ${railY}px, 0)`;
      }
      if (puck) {
        puck.style.transform = `translate3d(${x - PUCK_HALF_WIDTH}px, ${railY}px, 0)`;
      }
    };

    const tick = (now: number) => {
      rafRef.current = null;
      const s = springRef.current;

      if (!s.initialized || reducedMotionRef.current) {
        s.x = s.tx;
        s.y = s.ty;
        s.vx = 0;
        s.vy = 0;
        s.initialized = true;
        s.lastTime = now;
        applyTransforms(s.x, s.y);
        return;
      }

      const dt = s.lastTime
        ? Math.min(0.032, Math.max(0.004, (now - s.lastTime) / 1000))
        : 0.016;
      s.lastTime = now;

      // Damped spring physics for smooth mechanical typewriter carriage glide
      const stiffness = 240;
      const damping = 26;

      const ax = (s.tx - s.x) * stiffness - s.vx * damping;
      const ay = (s.ty - s.y) * stiffness - s.vy * damping;
      s.vx += ax * dt;
      s.vy += ay * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;

      const dist = Math.hypot(s.tx - s.x, s.ty - s.y);
      const speed = Math.hypot(s.vx, s.vy);

      if (dist < 0.35 && speed < 1.2) {
        s.x = s.tx;
        s.y = s.ty;
        s.vx = 0;
        s.vy = 0;
        applyTransforms(s.x, s.y);
        return;
      }

      applyTransforms(s.x, s.y);
      rafRef.current = requestAnimationFrame(tick);
    };

    const scheduleUpdate = () => {
      const paper = paperRef.current;
      if (!paper) return;
      const paperRect = paper.getBoundingClientRect();
      if (paperRect.width === 0 || paperRect.height === 0) return;

      let clientX = 0;
      let clientBaselineY = 0;
      let resolved = false;

      // 1. Primary: Live DOM Selection Range inside paper
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        if (paper.contains(range.startContainer)) {
          const collapsed = range.cloneRange();
          collapsed.collapse(true);
          let caretRect = collapsed.getBoundingClientRect();

          if (caretRect.height === 0 || (caretRect.left === 0 && caretRect.top === 0)) {
            const clientRects = collapsed.getClientRects();
            if (clientRects.length > 0 && clientRects[0].height > 0) {
              caretRect = clientRects[0];
            }
          }

          if (caretRect.height > 0 && (caretRect.left !== 0 || caretRect.top !== 0)) {
            clientX = caretRect.left;
            clientBaselineY = caretRect.top + caretRect.height * 0.88;
            resolved = true;
          } else {
            // 2. Fallback: Hidden mirror span measurement (handles Bangla conjuncts/matras & empty edges)
            const startNode = range.startContainer;
            const anchorEl =
              startNode.nodeType === Node.ELEMENT_NODE
                ? (startNode as Element)
                : startNode.parentElement;
            const hostEl = anchorEl?.closest('[data-rich-block-id]') as HTMLElement | null;

            if (hostEl) {
              try {
                const preRange = document.createRange();
                preRange.selectNodeContents(hostEl);
                preRange.setEnd(range.startContainer, range.startOffset);
                const mirrored = measureViaHiddenMirror(hostEl, preRange.toString());
                if (mirrored) {
                  clientX = mirrored.x;
                  clientBaselineY = mirrored.baselineY;
                  resolved = true;
                }
              } catch {
                // fall through to line-box fallback
              }
            }
          }
        }
      }

      // 2b. Native <textarea> (Title or Code Block) hidden mirror measurement
      if (!resolved) {
        const activeEl = document.activeElement;
        if (activeEl instanceof HTMLTextAreaElement && paper.contains(activeEl)) {
          const caretOffset = activeEl.selectionStart ?? activeEl.value.length;
          const mirrored = measureViaHiddenMirror(
            activeEl,
            activeEl.value.slice(0, caretOffset)
          );
          if (mirrored) {
            clientX = mirrored.x;
            clientBaselineY = mirrored.baselineY;
            resolved = true;
          }
        }
      }

      // 3. Final fallback: focused block bounding rect
      if (!resolved && focusedBlockId) {
        const rowEl = paper.querySelector<HTMLElement>(
          `[data-block-id="${CSS.escape(focusedBlockId)}"]`
        );
        if (rowEl) {
          const rRect = rowEl.getBoundingClientRect();
          clientX = rRect.left + 16;
          clientBaselineY = rRect.top + Math.min(28, rRect.height * 0.72);
          resolved = true;
        }
      }

      if (!resolved) return;

      const relX = clientX - paperRect.left;
      const relBaselineY = clientBaselineY - paperRect.top;

      const minX = RAIL_HORIZONTAL_INSET + PUCK_HALF_WIDTH;
      const maxX = Math.max(minX, paperRect.width - RAIL_HORIZONTAL_INSET - PUCK_HALF_WIDTH);

      springRef.current.tx = Math.max(minX, Math.min(maxX, relX));
      springRef.current.ty = Math.max(32, Math.min(paperRect.height - 52, relBaselineY));

      if (rafRef.current === null) {
        springRef.current.lastTime = performance.now();
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    const handlePaperFocusIn = () => {
      setHasFocus(true);
      scheduleUpdate();
    };

    const handlePaperFocusOut = (e: FocusEvent) => {
      const nextTarget = e.relatedTarget as Node | null;
      if (nextTarget && paperRef.current?.contains(nextTarget)) return;
      setHasFocus(false);
    };

    const handleWindowBlur = () => setHasFocus(false);
    const handleWindowFocus = () => {
      const activeEl = document.activeElement;
      if (activeEl && paperRef.current?.contains(activeEl)) {
        setHasFocus(true);
        scheduleUpdate();
      }
    };

    const paperEl = paperRef.current;
    paperEl?.addEventListener('focusin', handlePaperFocusIn);
    paperEl?.addEventListener('focusout', handlePaperFocusOut);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    scheduleUpdate();

    document.addEventListener('selectionchange', scheduleUpdate);
    window.addEventListener('keyup', scheduleUpdate, true);
    window.addEventListener('mouseup', scheduleUpdate, true);
    window.addEventListener('input', scheduleUpdate, true);
    window.addEventListener('compositionend', scheduleUpdate, true);
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('scroll', scheduleUpdate, true);

    return () => {
      mq.removeEventListener('change', handleMotionChange);
      paperEl?.removeEventListener('focusin', handlePaperFocusIn);
      paperEl?.removeEventListener('focusout', handlePaperFocusOut);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('selectionchange', scheduleUpdate);
      window.removeEventListener('keyup', scheduleUpdate, true);
      window.removeEventListener('mouseup', scheduleUpdate, true);
      window.removeEventListener('input', scheduleUpdate, true);
      window.removeEventListener('compositionend', scheduleUpdate, true);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate, true);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [active, focusedBlockId, halfConeH, halfConeW, halfCoreH, halfCoreW, paperRef]);

  if (!active) return null;

  return (
    <>
      {/* 1. Multi-Layered Vintage Parchment Texture + Overhead Desk-Lamp Key Light (z-0, pointer-events: none) */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden sq-lg"
      >
        {/* Subtle Tea-Stained / Aged Cotton Parchment Tonal Variation */}
        <div
          className="absolute inset-0 mix-blend-multiply"
          style={{
            background: [
              'radial-gradient(ellipse 64% 48% at 18% 22%, rgba(176, 138, 86, 0.14) 0%, rgba(176, 138, 86, 0) 70%)',
              'radial-gradient(ellipse 58% 52% at 82% 76%, rgba(154, 114, 66, 0.15) 0%, rgba(154, 114, 66, 0) 72%)',
              'radial-gradient(ellipse 72% 44% at 68% 18%, rgba(196, 162, 114, 0.1) 0%, rgba(196, 162, 114, 0) 68%)',
              'radial-gradient(ellipse 46% 36% at 32% 84%, rgba(162, 124, 74, 0.11) 0%, rgba(162, 124, 74, 0) 70%)',
            ].join(', '),
          }}
        />

        {/* Directional Overhead Desk-Lamp Falloff Cone (Warm Tungsten / Ivory) */}
        <div
          ref={coneSpotRef}
          className="absolute top-0 left-0 will-change-transform transition-opacity duration-300"
          style={{
            width: `${cfg.coneWidth}px`,
            height: `${cfg.coneHeight}px`,
            opacity: hasFocus ? 1 : 0.4,
            background: `radial-gradient(ellipse 52% 46% at 50% 42%, rgba(255, 253, 247, ${cfg.coneAlpha}) 0%, rgba(247, 232, 204, ${
              cfg.coneAlpha * 0.68
            }) 36%, rgba(240, 219, 184, ${cfg.coneAlpha * 0.24}) 62%, rgba(232, 218, 195, 0) 82%)`,
          }}
        />

        {/* Active-Sentence Tungsten Key-Light Pool */}
        <div
          ref={coreSpotRef}
          className="absolute top-0 left-0 will-change-transform transition-opacity duration-300"
          style={{
            width: `${cfg.coreWidth}px`,
            height: `${cfg.coreHeight}px`,
            opacity: hasFocus ? 1 : 0.35,
            background: `radial-gradient(ellipse 50% 48% at 50% 50%, rgba(255, 253, 247, ${cfg.coreAlpha}) 0%, rgba(247, 232, 204, ${
              cfg.coreAlpha * 0.56
            }) 42%, rgba(242, 224, 192, ${cfg.coreAlpha * 0.16}) 70%, rgba(232, 218, 195, 0) 86%)`,
          }}
        />

        {/* Subtle Specular Paper Illumination Right Behind Caret / Strike-Pin */}
        <div
          ref={contactGlowRef}
          className="absolute top-0 left-0 will-change-transform mix-blend-soft-light transition-opacity duration-200"
          style={{
            width: '84px',
            height: '28px',
            opacity: hasFocus ? 0.55 : 0,
            background:
              'radial-gradient(ellipse at center, rgba(255, 253, 247, 0.72) 0%, rgba(247, 232, 204, 0.28) 54%, rgba(255, 253, 247, 0) 100%)',
          }}
        />

        {/* Fine Rag Paper Grain (SVG Fractal Noise) */}
        <svg
          className="absolute inset-0 w-full h-full mix-blend-multiply transition-opacity duration-300"
          style={{ opacity: cfg.grainOpacity }}
        >
          <filter id={grainFilterId}>
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.88"
              numOctaves="3"
              stitchTiles="stitch"
            />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <rect width="100%" height="100%" filter={`url(#${grainFilterId})`} />
        </svg>

        {/* Organic Laid / Cotton Fiber Texture */}
        <svg
          className="absolute inset-0 w-full h-full mix-blend-soft-light"
          style={{ opacity: 0.065 }}
        >
          <filter id={fiberFilterId}>
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.08 0.62"
              numOctaves="2"
              stitchTiles="stitch"
            />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <rect width="100%" height="100%" filter={`url(#${fiberFilterId})`} />
        </svg>

        {/* Soft Edge Vignette & Deckle Depth Around Parchment Perimeter */}
        <div
          className="absolute inset-0 mix-blend-multiply"
          style={{
            background: `radial-gradient(ellipse 88% 84% at 50% 48%, rgba(232, 218, 195, 0) 52%, rgba(168, 136, 96, ${
              cfg.vignetteStrength * 0.55
            }) 82%, rgba(114, 84, 48, ${cfg.vignetteStrength}) 100%)`,
          }}
        />
      </div>

      {/* 2. Tactile Mechanical Typewriter Carriage Rail, Contact Shadow, Puck & Strike-Pin (z-20, pointer-events: none) */}
      {carriageRail && (
        <div
          aria-hidden="true"
          className={`pointer-events-none select-none absolute inset-0 z-20 overflow-hidden sq-lg transition-opacity duration-200 ${
            hasFocus ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {/* Subtle Contact Shadow Cast Beneath Puck & Pin on the Parchment */}
          <div
            ref={contactShadowRef}
            className="absolute top-0 left-0 will-change-transform mix-blend-multiply"
            style={{
              width: '92px',
              height: '22px',
              background:
                'radial-gradient(ellipse at center, rgba(44, 30, 18, 0.34) 0%, rgba(58, 42, 26, 0.14) 55%, rgba(0, 0, 0, 0) 100%)',
            }}
          />

          {/* Full-Column Dark Mechanical Rail Directly Below Active Line */}
          <div
            ref={railBarRef}
            className="absolute top-0 will-change-transform flex items-center"
            style={{
              left: `${RAIL_HORIZONTAL_INSET}px`,
              right: `${RAIL_HORIZONTAL_INSET}px`,
              height: '4px',
              marginTop: '-2px',
            }}
          >
            {/* Left Rail End-Mount */}
            <span className="w-2 h-2.5 rounded-[3px] bg-[#2B221D] border border-[#5B493B]/45 shadow-xs -ml-1 shrink-0" />
            {/* Dark Cylindrical Carriage Rod with Warm Lamp Specular Rim */}
            <span
              className="flex-1 h-[4px] rounded-full border-t border-[#FFFDF7]/25 shadow-[0_3px_7px_rgba(36,24,14,0.42)]"
              style={{
                background:
                  'linear-gradient(180deg, #433730 0%, #241D19 60%, #120E0C 100%)',
              }}
            />
            {/* Right Rail End-Mount */}
            <span className="w-2 h-2.5 rounded-[3px] bg-[#2B221D] border border-[#5B493B]/45 shadow-xs -mr-1 shrink-0" />
          </div>

          {/* Sliding Squircle Tactile Carriage Puck + Vertical I-Beam Strike-Pin */}
          <div
            ref={carriagePuckRef}
            className="absolute top-0 left-0 will-change-transform flex flex-col items-center"
            style={{
              width: `${PUCK_WIDTH}px`,
              marginTop: '-13px',
            }}
          >
            {/* Thin Vertical Steel / Sepia-Charcoal Strike-Pin Connecting Puck Upward to Baseline */}
            <div className="relative flex flex-col items-center -mb-[1px]">
              {/* Top Serif / Hammer Bar Touching Caret Baseline */}
              <span className="w-[10px] h-[2.5px] rounded-full bg-[#241B16] shadow-[0_1px_2px_rgba(44,30,18,0.35)]" />
              {/* Vertical Strike-Pin Stem */}
              <span className="w-[2px] h-[13px] bg-gradient-to-b from-[#241B16] via-[#4A3B31] to-[#241B16] shadow-[1px_1px_3px_rgba(44,30,18,0.28)]" />
              {/* Collar Socket Where Pin Meets Puck */}
              <span className="w-[7px] h-[3px] rounded-t-[2px] bg-[#2B221D] border-t border-[#8C765C]/45" />
            </div>

            {/* Tactile Warm-Ivory Squircle Carriage Puck with 3 Micro Status Dots */}
            <div
              className="w-full h-[26px] rounded-[14px] px-3 flex items-center justify-start gap-[5px]"
              style={{
                background:
                  'linear-gradient(180deg, #FFFDF7 0%, #F7EFE2 58%, #E4D4BE 100%)',
                border: '1px solid rgba(114, 84, 48, 0.34)',
                boxShadow:
                  '0 7px 14px rgba(38, 25, 14, 0.34), 0 2px 4px rgba(38, 25, 14, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.92)',
              }}
            >
              <span className="w-[5px] h-[5px] rounded-full bg-[#800020] shadow-[0_0_5px_rgba(212,80,96,0.55)] ring-1 ring-[#D45060]/30" />
              <span className="w-[5px] h-[5px] rounded-full bg-[#6E6052]" />
              <span className="w-[5px] h-[5px] rounded-full bg-[#8C7D6D]/75" />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
