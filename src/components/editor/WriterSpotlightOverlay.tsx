import React, { useEffect, useRef } from 'react';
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
  { radius: number; haloAlpha: number; bandAlpha: number; beamHeight: number }
> = {
  subtle: {
    radius: 300,
    haloAlpha: 0.065,
    bandAlpha: 0.04,
    beamHeight: 42,
  },
  focused: {
    radius: 440,
    haloAlpha: 0.11,
    bandAlpha: 0.065,
    beamHeight: 48,
  },
  wide: {
    radius: 620,
    haloAlpha: 0.135,
    bandAlpha: 0.075,
    beamHeight: 58,
  },
};

export const WriterSpotlightOverlay: React.FC<WriterSpotlightOverlayProps> = ({
  active,
  paperRef,
  focusedBlockId,
  intensity,
  carriageRail,
}) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const currentPosRef = useRef<{ x: number; y: number; initialized: boolean }>({
    x: 240,
    y: 220,
    initialized: false,
  });
  const targetPosRef = useRef<{ x: number; y: number }>({ x: 240, y: 220 });
  const rafRef = useRef<number | null>(null);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    if (!active) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      currentPosRef.current.initialized = false;
      return;
    }

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mq.matches;
    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener('change', handleMotionChange);

    const applyVars = (x: number, y: number) => {
      const overlay = overlayRef.current;
      if (!overlay) return;
      overlay.style.setProperty('--lamp-x', `${Math.round(x * 10) / 10}px`);
      overlay.style.setProperty('--lamp-y', `${Math.round(y * 10) / 10}px`);
    };

    const runLoop = () => {
      rafRef.current = null;
      const cur = currentPosRef.current;
      const tgt = targetPosRef.current;

      if (!cur.initialized || reducedMotionRef.current) {
        cur.x = tgt.x;
        cur.y = tgt.y;
        cur.initialized = true;
        applyVars(cur.x, cur.y);
        return;
      }

      const dx = tgt.x - cur.x;
      const dy = tgt.y - cur.y;
      if (Math.hypot(dx, dy) < 0.4) {
        cur.x = tgt.x;
        cur.y = tgt.y;
        applyVars(cur.x, cur.y);
        return;
      }

      cur.x += dx * 0.24;
      cur.y += dy * 0.24;
      applyVars(cur.x, cur.y);
      rafRef.current = requestAnimationFrame(runLoop);
    };

    const scheduleUpdate = () => {
      const paper = paperRef.current;
      if (!paper) return;
      const paperRect = paper.getBoundingClientRect();
      if (paperRect.width === 0 || paperRect.height === 0) return;

      let nextX = targetPosRef.current.x;
      let nextY = targetPosRef.current.y;
      let resolved = false;

      // 1. Primary: Caret / selection range rect inside paper (supports RichInlineField)
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        if (paper.contains(range.startContainer)) {
          const collapsed = range.cloneRange();
          collapsed.collapse(true);
          let caretRect = collapsed.getBoundingClientRect();

          // Fallback to first client rect (handles some Bangla conjuncts/line wraps)
          if (caretRect.height === 0 || (caretRect.left === 0 && caretRect.top === 0)) {
            const clientRects = collapsed.getClientRects();
            if (clientRects.length > 0 && clientRects[0].height > 0) {
              caretRect = clientRects[0];
            }
          }

          if (caretRect.height > 0 && (caretRect.left !== 0 || caretRect.top !== 0)) {
            nextX = caretRect.left - paperRect.left;
            nextY = caretRect.top + caretRect.height / 2 - paperRect.top;
            resolved = true;
          } else {
            // Caret at empty block / conjunct boundary without direct rect: inspect element container
            const anchorNode = range.startContainer;
            const hostEl =
              anchorNode.nodeType === Node.ELEMENT_NODE
                ? (anchorNode as HTMLElement)
                : anchorNode.parentElement;
            const blockEl = hostEl?.closest('.script-block-row') as HTMLElement | null;
            if (blockEl) {
              const bRect = blockEl.getBoundingClientRect();
              nextX = bRect.left + 20 - paperRect.left;
              nextY = bRect.top + Math.min(22, bRect.height / 2) - paperRect.top;
              resolved = true;
            }
          }
        }
      }

      // 2. Fallback: active element inside paper (e.g. code textarea or toggle title)
      if (!resolved) {
        const activeEl = document.activeElement as HTMLElement | null;
        if (activeEl && paper.contains(activeEl)) {
          const aRect = activeEl.getBoundingClientRect();
          if (aRect.height > 0) {
            nextX = aRect.left + Math.min(48, aRect.width * 0.2) - paperRect.left;
            nextY = aRect.top + Math.min(24, aRect.height / 2) - paperRect.top;
            resolved = true;
          }
        }
      }

      // 3. Final fallback: focusedBlockId row rect
      if (!resolved && focusedBlockId) {
        const rowEl = paper.querySelector<HTMLElement>(
          `[data-block-id="${CSS.escape(focusedBlockId)}"]`
        );
        if (rowEl) {
          const rRect = rowEl.getBoundingClientRect();
          nextX = rRect.left + 24 - paperRect.left;
          nextY = rRect.top + Math.min(22, rRect.height / 2) - paperRect.top;
          resolved = true;
        }
      }

      if (!resolved) return;

      targetPosRef.current = {
        x: Math.max(24, Math.min(paperRect.width - 24, nextX)),
        y: Math.max(24, Math.min(paperRect.height - 24, nextY)),
      };

      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(runLoop);
      }
    };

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
  }, [active, focusedBlockId, paperRef]);

  if (!active) return null;

  const cfg = INTENSITY_CONFIG[intensity];

  return (
    <div
      ref={overlayRef}
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden sq-lg"
      style={
        {
          '--lamp-x': '180px',
          '--lamp-y': '220px',
        } as React.CSSProperties
      }
    >
      {/* Night Desk Lamp Radial Spotlight Cone */}
      <div
        className="absolute inset-0 transition-opacity duration-300"
        style={{
          background: `radial-gradient(${cfg.radius}px circle at var(--lamp-x) var(--lamp-y), rgba(255, 249, 242, ${cfg.haloAlpha}) 0%, rgba(243, 230, 213, ${
            cfg.haloAlpha * 0.55
          }) 38%, rgba(212, 80, 96, ${cfg.haloAlpha * 0.22}) 64%, rgba(16, 13, 13, 0) 100%)`,
        }}
      />

      {/* Horizontal Illuminated Reading Line Ribbon */}
      <div
        className="absolute left-0 right-0"
        style={{
          top: 'var(--lamp-y)',
          height: `${cfg.beamHeight}px`,
          transform: 'translateY(-50%)',
          background: `linear-gradient(90deg, rgba(243, 230, 213, 0) 0%, rgba(255, 249, 242, ${cfg.bandAlpha}) 15%, rgba(243, 230, 213, ${
            cfg.bandAlpha * 1.15
          }) 50%, rgba(255, 249, 242, ${cfg.bandAlpha}) 85%, rgba(243, 230, 213, 0) 100%)`,
          borderTop: '1px solid rgba(243, 230, 213, 0.06)',
          borderBottom: '1px solid rgba(212, 80, 96, 0.08)',
        }}
      />

      {/* Typewriter Carriage Rail + Sliding Light Cursor */}
      {carriageRail && (
        <>
          <div
            className="absolute left-8 right-8 h-px"
            style={{
              top: `calc(var(--lamp-y) + ${Math.round(cfg.beamHeight / 2)}px)`,
              background:
                'linear-gradient(90deg, rgba(243,230,213,0) 0%, rgba(243,230,213,0.16) 12%, rgba(243,230,213,0.16) 88%, rgba(243,230,213,0) 100%)',
            }}
          />
          <div
            className="absolute flex flex-col items-center"
            style={{
              left: 'var(--lamp-x)',
              top: `calc(var(--lamp-y) + ${Math.round(cfg.beamHeight / 2)}px)`,
              transform: 'translate(-50%, -50%)',
            }}
          >
            <span className="w-7 h-[3px] rounded-full bg-gradient-to-r from-[#800020] via-[#D45060] to-[#FFF9F2] shadow-[0_0_12px_rgba(212,80,96,0.75)]" />
          </div>
        </>
      )}
    </div>
  );
};
