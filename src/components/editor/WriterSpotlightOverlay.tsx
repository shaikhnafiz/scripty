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
    innerWidth: number;
    innerHeight: number;
    fanAlpha: number;
    innerAlpha: number;
    grainOpacity: number;
  }
> = {
  subtle: {
    fanWidth: 440,
    fanHeight: 230,
    innerWidth: 220,
    innerHeight: 165,
    fanAlpha: 0.24,
    innerAlpha: 0.22,
    grainOpacity: 0.036,
  },
  focused: {
    fanWidth: 600,
    fanHeight: 300,
    innerWidth: 290,
    innerHeight: 215,
    fanAlpha: 0.34,
    innerAlpha: 0.3,
    grainOpacity: 0.046,
  },
  wide: {
    fanWidth: 820,
    fanHeight: 390,
    innerWidth: 380,
    innerHeight: 275,
    fanAlpha: 0.42,
    innerAlpha: 0.34,
    grainOpacity: 0.056,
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
  const innerBeamRef = useRef<HTMLDivElement>(null);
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

  const cfg = NIGHT_INTENSITY_CONFIG[intensity];
  const halfFanW = cfg.fanWidth / 2;
  const halfInnerW = cfg.innerWidth / 2;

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
      const inner = innerBeamRef.current;
      const contact = contactGlowRef.current;
      const contactShadow = contactShadowRef.current;
      const rail = railBarRef.current;
      const puck = carriagePuckRef.current;

      const railY = baselineY + 18;
      // Fan cone apex originates directly from the carriage puck collar (railY + 2) and flares upward over the strike-pin & caret
      if (fan) {
        fan.style.transform = `translate3d(${x - halfFanW}px, ${railY - cfg.fanHeight + 10}px, 0)`;
      }
      if (inner) {
        inner.style.transform = `translate3d(${x - halfInnerW}px, ${railY - cfg.innerHeight + 6}px, 0)`;
      }
      if (contact) {
        contact.style.transform = `translate3d(${x - 32}px, ${baselineY - 10}px, 0)`;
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
  }, [active, cfg.fanHeight, cfg.innerHeight, focusedBlockId, halfFanW, halfInnerW, paperRef]);

  if (!active) return null;

  return (
    <>
      {/* 1. Paper Texture + Mode-Tuned Lighting (z-0, pointer-events: none) */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden sq-lg"
      >
        {/* Day Mode: Aged Cotton-Rag Tonal Warmth */}
        {isDay && (
          <div
            className="absolute inset-0 mix-blend-multiply"
            style={{
              background: [
                'radial-gradient(ellipse 64% 48% at 18% 22%, rgba(178, 144, 96, 0.085) 0%, rgba(178, 144, 96, 0) 70%)',
                'radial-gradient(ellipse 58% 52% at 82% 76%, rgba(162, 126, 78, 0.095) 0%, rgba(162, 126, 78, 0) 72%)',
                'radial-gradient(ellipse 72% 44% at 68% 18%, rgba(196, 166, 122, 0.065) 0%, rgba(196, 166, 122, 0) 68%)',
              ].join(', '),
            }}
          />
        )}

        {/* Night Mode: Reference-Matched Directional Fan Beam Originating From Carriage Puck Upward */}
        {isNight && (
          <>
            {/* Outer Feathered Conic Fan Beam */}
            <div
              ref={fanBeamRef}
              className="absolute top-0 left-0 will-change-transform mix-blend-screen transition-opacity duration-300"
              style={{
                width: `${cfg.fanWidth}px`,
                height: `${cfg.fanHeight}px`,
                opacity: hasFocus ? 1 : 0.3,
                background: `conic-gradient(from 316deg at 50% 96%, rgba(255, 249, 242, 0) 0deg, rgba(243, 230, 213, ${
                  cfg.fanAlpha * 0.25
                }) 18deg, rgba(255, 249, 242, ${cfg.fanAlpha * 0.72}) 38deg, rgba(255, 253, 247, ${
                  cfg.fanAlpha
                }) 44deg, rgba(255, 249, 242, ${cfg.fanAlpha * 0.72}) 50deg, rgba(243, 230, 213, ${
                  cfg.fanAlpha * 0.25
                }) 70deg, rgba(255, 249, 242, 0) 88deg, rgba(255, 249, 242, 0) 360deg)`,
                WebkitMaskImage:
                  'radial-gradient(ellipse 64% 92% at 50% 96%, rgba(0,0,0,1) 6%, rgba(0,0,0,0.82) 34%, rgba(0,0,0,0.34) 64%, rgba(0,0,0,0) 94%)',
                maskImage:
                  'radial-gradient(ellipse 64% 92% at 50% 96%, rgba(0,0,0,1) 6%, rgba(0,0,0,0.82) 34%, rgba(0,0,0,0.34) 64%, rgba(0,0,0,0) 94%)',
              }}
            />

            {/* Focused Warm Inner Cone Along Strike-Pin & Active Sentence */}
            <div
              ref={innerBeamRef}
              className="absolute top-0 left-0 will-change-transform mix-blend-screen blur-[9px] transition-opacity duration-300"
              style={{
                width: `${cfg.innerWidth}px`,
                height: `${cfg.innerHeight}px`,
                opacity: hasFocus ? 1 : 0.25,
                background: `conic-gradient(from 333deg at 50% 96%, rgba(255, 249, 242, 0) 0deg, rgba(255, 249, 242, ${
                  cfg.innerAlpha * 0.52
                }) 14deg, rgba(255, 253, 247, ${cfg.innerAlpha}) 27deg, rgba(255, 249, 242, ${
                  cfg.innerAlpha * 0.52
                }) 40deg, rgba(255, 249, 242, 0) 54deg, rgba(255, 249, 242, 0) 360deg)`,
                WebkitMaskImage:
                  'radial-gradient(ellipse 62% 90% at 50% 96%, rgba(0,0,0,1) 10%, rgba(0,0,0,0.75) 45%, rgba(0,0,0,0) 92%)',
                maskImage:
                  'radial-gradient(ellipse 62% 90% at 50% 96%, rgba(0,0,0,1) 10%, rgba(0,0,0,0.75) 45%, rgba(0,0,0,0) 92%)',
              }}
            />

            {/* Pin-to-Caret Baseline Contact Highlight */}
            <div
              ref={contactGlowRef}
              className="absolute top-0 left-0 will-change-transform mix-blend-screen transition-opacity duration-200"
              style={{
                width: '64px',
                height: '22px',
                opacity: hasFocus ? 0.92 : 0,
                background:
                  'radial-gradient(ellipse at center, rgba(255, 253, 247, 0.45) 0%, rgba(212, 80, 96, 0.16) 54%, rgba(0, 0, 0, 0) 100%)',
              }}
            />
          </>
        )}

        {/* Lightweight Procedural Paper Grain (3%-6% opacity) */}
        <svg
          className={`absolute inset-0 w-full h-full transition-opacity duration-300 ${
            isNight ? 'mix-blend-overlay' : 'mix-blend-multiply'
          }`}
          style={{ opacity: isNight ? cfg.grainOpacity : 0.048 }}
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
          style={{ opacity: isNight ? 0.036 : 0.045 }}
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
              ? 'radial-gradient(ellipse 88% 84% at 50% 48%, rgba(23, 21, 22, 0) 56%, rgba(8, 7, 8, 0.42) 100%)'
              : 'radial-gradient(ellipse 90% 86% at 50% 48%, rgba(239, 229, 212, 0) 58%, rgba(176, 146, 108, 0.14) 85%, rgba(132, 102, 66, 0.22) 100%)',
          }}
        />
      </div>

      {/* 2. Tactile Mechanical Typewriter Carriage Rail, Puck & Strike-Pin (z-20, pointer-events: none) */}
      {carriageRail && (
        <div
          aria-hidden="true"
          className={`pointer-events-none select-none absolute inset-0 z-20 overflow-hidden sq-lg transition-opacity duration-200 ${
            hasFocus ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {/* Contact Shadow Beneath Carriage Puck */}
          <div
            ref={contactShadowRef}
            className="absolute top-0 left-0 will-change-transform mix-blend-multiply"
            style={{
              width: '92px',
              height: '22px',
              background: isNight
                ? 'radial-gradient(ellipse at center, rgba(0, 0, 0, 0.52) 0%, rgba(0, 0, 0, 0.22) 55%, rgba(0, 0, 0, 0) 100%)'
                : 'radial-gradient(ellipse at center, rgba(44, 30, 18, 0.28) 0%, rgba(58, 42, 26, 0.12) 55%, rgba(0, 0, 0, 0) 100%)',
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
            <span className="w-2 h-2.5 rounded-[3px] bg-[#2D2623] border border-white/[0.08] shadow-xs -ml-1 shrink-0" />
            <span
              className="flex-1 h-[4px] rounded-full border-t border-white/[0.16] shadow-[0_3px_8px_rgba(0,0,0,0.48)]"
              style={{
                background:
                  'linear-gradient(180deg, #433730 0%, #241D19 60%, #120E0C 100%)',
              }}
            />
            <span className="w-2 h-2.5 rounded-[3px] bg-[#2D2623] border border-white/[0.08] shadow-xs -mr-1 shrink-0" />
          </div>

          {/* Sliding Squircle Tactile Carriage Puck + Vertical I-Beam Strike-Pin Aligned to Caret Baseline */}
          <div
            ref={carriagePuckRef}
            className="absolute top-0 left-0 will-change-transform flex flex-col items-center"
            style={{
              width: `${PUCK_WIDTH}px`,
              marginTop: '-18px',
            }}
          >
            {/* Vertical I-Beam Strike-Pin: top serif bar sits right at caret baseline */}
            <div className="relative flex flex-col items-center -mb-[1px]">
              <span
                className={`w-[10px] h-[2.5px] rounded-full ${
                  isNight
                    ? 'bg-gradient-to-r from-[#D45060] via-[#FFF9F2] to-[#D45060] shadow-[0_0_8px_rgba(255,249,242,0.5)]'
                    : 'bg-[#241B16] shadow-[0_1px_2px_rgba(44,30,18,0.35)]'
                }`}
              />
              <span
                className={`w-[2px] h-[13px] ${
                  isNight
                    ? 'bg-gradient-to-b from-[#FFF9F2] via-[#D45060] to-[#3A322E] shadow-[0_0_6px_rgba(212,80,96,0.35)]'
                    : 'bg-gradient-to-b from-[#241B16] via-[#4A3B31] to-[#241B16] shadow-[1px_1px_3px_rgba(44,30,18,0.28)]'
                }`}
              />
              <span className="w-[7px] h-[3px] rounded-t-[2px] bg-[#2B221D] border-t border-white/20" />
            </div>

            {/* Tactile Cream Squircle Carriage Puck with 3 Micro Status Dots */}
            <div
              className="w-full h-[26px] rounded-[14px] px-3 flex items-center justify-start gap-[5px]"
              style={{
                background:
                  'linear-gradient(180deg, #FFFDF9 0%, #F7EFE2 58%, #E4D4BE 100%)',
                border: isNight
                  ? '1px solid rgba(255, 249, 242, 0.35)'
                  : '1px solid rgba(114, 84, 48, 0.32)',
                boxShadow: isNight
                  ? '0 8px 18px rgba(0, 0, 0, 0.55), 0 2px 5px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.95)'
                  : '0 6px 14px rgba(38, 25, 14, 0.28), 0 2px 4px rgba(38, 25, 14, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.92)',
              }}
            >
              <span className="w-[5px] h-[5px] rounded-full bg-[#D45060] shadow-[0_0_6px_rgba(212,80,96,0.75)] ring-1 ring-[#800020]/30" />
              <span className="w-[5px] h-[5px] rounded-full bg-[#7A6E62]" />
              <span className="w-[5px] h-[5px] rounded-full bg-[#9E9183]/75" />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
