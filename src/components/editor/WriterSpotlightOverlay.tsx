import React, { useEffect, useId, useRef, useState } from 'react';
import type { SpotlightIntensity, WriterMode } from '../../types/scripty';

interface WriterSpotlightOverlayProps {
  mode: WriterMode;
  paperRef: React.RefObject<HTMLDivElement | null>;
  focusedBlockId: string | null;
  intensity: SpotlightIntensity;
  carriageRail: boolean;
}

const NIGHT_INTENSITY_CONFIG: Record<
  SpotlightIntensity,
  {
    fanWidth: number;
    fanHeight: number;
    ambientWidth: number;
    ambientHeight: number;
    fanAlpha: number;
    ambientAlpha: number;
    grainOpacity: number;
  }
> = {
  subtle: {
    fanWidth: 580,
    fanHeight: 270,
    ambientWidth: 420,
    ambientHeight: 145,
    fanAlpha: 0.2,
    ambientAlpha: 0.09,
    grainOpacity: 0.036,
  },
  focused: {
    fanWidth: 780,
    fanHeight: 340,
    ambientWidth: 560,
    ambientHeight: 185,
    fanAlpha: 0.27,
    ambientAlpha: 0.13,
    grainOpacity: 0.045,
  },
  wide: {
    fanWidth: 1020,
    fanHeight: 430,
    ambientWidth: 740,
    ambientHeight: 240,
    fanAlpha: 0.34,
    ambientAlpha: 0.17,
    grainOpacity: 0.055,
  },
};

const RAIL_HORIZONTAL_INSET = 34;
const PUCK_WIDTH = 66;
const PUCK_HALF_WIDTH = PUCK_WIDTH / 2;
const PUCK_HEIGHT = 24;
const PUCK_HALF_HEIGHT = PUCK_HEIGHT / 2;
const PIN_HEIGHT = 13;
// Rail centerline sits below baseline by exact pin height + half of centered knob height
const RAIL_OFFSET_BELOW_BASELINE = PIN_HEIGHT + PUCK_HALF_HEIGHT;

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
  mode,
  paperRef,
  focusedBlockId,
  intensity,
  carriageRail,
}) => {
  const active = mode !== 'off';
  const isNight = mode === 'night';
  const isDay = mode === 'day';

  const baseId = useId().replace(/:/g, '_');
  const grainFilterId = `${baseId}_grain`;
  const fiberFilterId = `${baseId}_fiber`;
  const fanBeamRef = useRef<HTMLDivElement>(null);
  const ambientBeamRef = useRef<HTMLDivElement>(null);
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

  const cfg = NIGHT_INTENSITY_CONFIG[intensity];
  const halfFanW = cfg.fanWidth / 2;
  const halfAmbientW = cfg.ambientWidth / 2;
  const halfAmbientH = cfg.ambientHeight / 2;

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
      const fan = fanBeamRef.current;
      const ambient = ambientBeamRef.current;
      const rail = railBarRef.current;
      const puck = carriagePuckRef.current;

      const railY = baselineY + RAIL_OFFSET_BELOW_BASELINE;
      const knobTopY = railY - PUCK_HALF_HEIGHT;

      // Wide softly feathered fan beam originates right from the top edge of the centered knob / pin collar
      if (fan) {
        fan.style.transform = `translate3d(${x - halfFanW}px, ${knobTopY - cfg.fanHeight + 10}px, 0)`;
      }
      // Subtle ambient line illumination centered softly across active sentence (no pinhole hotspot)
      if (ambient) {
        ambient.style.transform = `translate3d(${x - halfAmbientW}px, ${baselineY - halfAmbientH * 0.72}px, 0)`;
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
  }, [
    active,
    cfg.fanHeight,
    focusedBlockId,
    halfAmbientH,
    halfAmbientW,
    halfFanW,
    paperRef,
  ]);

  if (!active) return null;

  return (
    <>
      {/* 1. Smooth Vintage Paper Texture + Mode-Tuned Wide Fan Spotlight (z-0, pointer-events: none) */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden sq-lg"
      >
        {/* Day Mode: Smooth Aged Cotton-Rag Tonal Warmth */}
        {isDay && (
          <div
            className="absolute inset-0 mix-blend-multiply"
            style={{
              background: [
                'radial-gradient(ellipse 64% 48% at 18% 22%, rgba(178, 144, 96, 0.065) 0%, rgba(178, 144, 96, 0) 70%)',
                'radial-gradient(ellipse 58% 52% at 82% 76%, rgba(162, 126, 78, 0.075) 0%, rgba(162, 126, 78, 0) 72%)',
                'radial-gradient(ellipse 72% 44% at 68% 18%, rgba(196, 166, 122, 0.05) 0%, rgba(196, 166, 122, 0) 68%)',
              ].join(', '),
            }}
          />
        )}

        {/* Night Mode: Wide, Softly Feathered Fan/Cone Beam Matching PLATEN Reference */}
        {isNight && (
          <>
            {/* Wide 124-Degree Feathered Conic Fan Beam */}
            <div
              ref={fanBeamRef}
              className="absolute top-0 left-0 will-change-transform mix-blend-screen blur-[14px] transition-opacity duration-300"
              style={{
                width: `${cfg.fanWidth}px`,
                height: `${cfg.fanHeight}px`,
                opacity: hasFocus ? 1 : 0.3,
                background: `conic-gradient(from 298deg at 50% 98%, rgba(255, 249, 240, 0) 0deg, rgba(247, 234, 214, ${
                  cfg.fanAlpha * 0.28
                }) 24deg, rgba(255, 249, 238, ${cfg.fanAlpha * 0.72}) 46deg, rgba(255, 252, 245, ${
                  cfg.fanAlpha
                }) 62deg, rgba(255, 249, 238, ${cfg.fanAlpha * 0.72}) 78deg, rgba(247, 234, 214, ${
                  cfg.fanAlpha * 0.28
                }) 100deg, rgba(255, 249, 240, 0) 124deg, rgba(255, 249, 240, 0) 360deg)`,
                WebkitMaskImage:
                  'radial-gradient(ellipse 68% 92% at 50% 98%, rgba(0,0,0,1) 4%, rgba(0,0,0,0.85) 28%, rgba(0,0,0,0.38) 58%, rgba(0,0,0,0) 92%)',
                maskImage:
                  'radial-gradient(ellipse 68% 92% at 50% 98%, rgba(0,0,0,1) 4%, rgba(0,0,0,0.85) 28%, rgba(0,0,0,0.38) 58%, rgba(0,0,0,0) 92%)',
              }}
            />

            {/* Soft Horizontal Warm Fill Across Active Sentence (No Hotspot) */}
            <div
              ref={ambientBeamRef}
              className="absolute top-0 left-0 will-change-transform mix-blend-screen blur-[20px] transition-opacity duration-300"
              style={{
                width: `${cfg.ambientWidth}px`,
                height: `${cfg.ambientHeight}px`,
                opacity: hasFocus ? 1 : 0.25,
                background: `radial-gradient(ellipse 52% 48% at 50% 56%, rgba(255, 250, 240, ${
                  cfg.ambientAlpha
                }) 0%, rgba(243, 230, 213, ${cfg.ambientAlpha * 0.45}) 48%, rgba(27, 23, 22, 0) 84%)`,
              }}
            />
          </>
        )}

        {/* Lightweight Procedural Paper Grain */}
        <svg
          className={`absolute inset-0 w-full h-full transition-opacity duration-300 ${
            isNight ? 'mix-blend-overlay' : 'mix-blend-multiply'
          }`}
          style={{ opacity: isNight ? cfg.grainOpacity : 0.042 }}
        >
          <filter id={grainFilterId}>
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.86"
              numOctaves="3"
              stitchTiles="stitch"
            />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <rect width="100%" height="100%" filter={`url(#${grainFilterId})`} />
        </svg>

        {/* Subtle Cotton/Rag Fiber Texture */}
        <svg
          className="absolute inset-0 w-full h-full mix-blend-soft-light"
          style={{ opacity: isNight ? 0.032 : 0.04 }}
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

        {/* Soft Perimeter Vignette & Inner Edge Depth */}
        <div
          className="absolute inset-0 mix-blend-multiply"
          style={{
            background: isNight
              ? 'radial-gradient(ellipse 90% 86% at 50% 48%, rgba(35, 30, 28, 0) 60%, rgba(12, 9, 8, 0.24) 100%)'
              : 'radial-gradient(ellipse 90% 86% at 50% 48%, rgba(239, 228, 210, 0) 60%, rgba(176, 146, 108, 0.12) 86%, rgba(138, 108, 72, 0.18) 100%)',
          }}
        />
      </div>

      {/* 2. Tactile Mechanical Typewriter Rail + Centered Knob + Strike-Pin (z-20, pointer-events: none) */}
      {carriageRail && (
        <div
          aria-hidden="true"
          className={`pointer-events-none select-none absolute inset-0 z-20 overflow-hidden sq-lg transition-opacity duration-200 ${
            hasFocus ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {/* Full-Column Horizontal Rail Directly Passing Through Knob Centerline */}
          <div
            ref={railBarRef}
            className="absolute top-0 will-change-transform flex items-center"
            style={{
              left: `${RAIL_HORIZONTAL_INSET}px`,
              right: `${RAIL_HORIZONTAL_INSET}px`,
              height: '3px',
              marginTop: '-1.5px',
            }}
          >
            <span className="w-1.5 h-2 rounded-[2px] bg-[#2D2623] -ml-0.5 shrink-0" />
            <span
              className="flex-1 h-[3px] rounded-full"
              style={{
                background: isNight
                  ? 'linear-gradient(180deg, #4A403C 0%, #2B2421 60%, #161211 100%)'
                  : 'linear-gradient(180deg, #433730 0%, #241D19 60%, #14100E 100%)',
              }}
            />
            <span className="w-1.5 h-2 rounded-[2px] bg-[#2D2623] -mr-0.5 shrink-0" />
          </div>

          {/* Carriage Assembly Positioned on Rail Centerline (y = railY) */}
          <div
            ref={carriagePuckRef}
            className="absolute top-0 left-0 will-change-transform"
            style={{
              width: `${PUCK_WIDTH}px`,
              height: '0px',
            }}
          >
            {/* Vertical I-Beam Strike-Pin Extending From Top Edge of Centered Knob Up to Caret Baseline */}
            <div
              className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center"
              style={{
                bottom: `${PUCK_HALF_HEIGHT}px`,
                height: `${PIN_HEIGHT}px`,
              }}
            >
              <span
                className={`w-[9px] h-[2px] rounded-full shrink-0 ${
                  isNight ? 'bg-[#EFE6D8]' : 'bg-[#241B16]'
                }`}
              />
              <span
                className={`w-[1.75px] flex-1 ${
                  isNight
                    ? 'bg-gradient-to-b from-[#EFE6D8] via-[#B8ACA0] to-[#3A322E]'
                    : 'bg-gradient-to-b from-[#241B16] via-[#4A3B31] to-[#241B16]'
                }`}
              />
            </div>

            {/* Centered Squircle Carriage Knob Straddling the Rail (translateY(-50%)) */}
            <div
              className="absolute left-0 right-0 flex items-center justify-start px-3 gap-[5px]"
              style={{
                top: '0px',
                height: `${PUCK_HEIGHT}px`,
                transform: 'translateY(-50%)',
                borderRadius: '12px',
                background:
                  'linear-gradient(180deg, #FFFDF9 0%, #F7EFE2 58%, #E4D4BE 100%)',
                border: isNight
                  ? '1px solid rgba(255, 249, 242, 0.32)'
                  : '1px solid rgba(114, 84, 48, 0.28)',
                boxShadow:
                  '0 3px 8px rgba(24, 18, 14, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.9)',
              }}
            >
              <span className="w-[5px] h-[5px] rounded-full bg-[#D45060] ring-1 ring-[#800020]/30" />
              <span className="w-[5px] h-[5px] rounded-full bg-[#7A6E62]" />
              <span className="w-[5px] h-[5px] rounded-full bg-[#9E9183]/75" />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
