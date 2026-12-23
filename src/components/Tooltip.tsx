import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

export interface TooltipProps {
  content: React.ReactNode;
  side?: TooltipSide;
  delay?: number;
  offset?: number;
  disabled?: boolean;
  children: React.ReactElement<Record<string, unknown>>;
}

interface AnchorRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface ComputedPosition {
  left: number;
  top: number;
  resolvedSide: TooltipSide;
  ready: boolean;
}

const VIEWPORT_MARGIN = 10;

function computeTooltipPosition(
  anchor: AnchorRect,
  tipWidth: number,
  tipHeight: number,
  preferredSide: TooltipSide,
  offset: number,
): ComputedPosition {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const fitsTop = anchor.top - offset - tipHeight >= VIEWPORT_MARGIN;
  const fitsBottom = anchor.bottom + offset + tipHeight <= vh - VIEWPORT_MARGIN;
  const fitsLeft = anchor.left - offset - tipWidth >= VIEWPORT_MARGIN;
  const fitsRight = anchor.right + offset + tipWidth <= vw - VIEWPORT_MARGIN;

  let resolvedSide = preferredSide;
  if (preferredSide === 'top' && !fitsTop && fitsBottom) {
    resolvedSide = 'bottom';
  } else if (preferredSide === 'bottom' && !fitsBottom && fitsTop) {
    resolvedSide = 'top';
  } else if (preferredSide === 'left' && !fitsLeft && fitsRight) {
    resolvedSide = 'right';
  } else if (preferredSide === 'right' && !fitsRight && fitsLeft) {
    resolvedSide = 'left';
  }

  let left = 0;
  let top = 0;

  if (resolvedSide === 'top') {
    left = anchor.left + anchor.width / 2 - tipWidth / 2;
    top = anchor.top - offset - tipHeight;
  } else if (resolvedSide === 'bottom') {
    left = anchor.left + anchor.width / 2 - tipWidth / 2;
    top = anchor.bottom + offset;
  } else if (resolvedSide === 'left') {
    left = anchor.left - offset - tipWidth;
    top = anchor.top + anchor.height / 2 - tipHeight / 2;
  } else {
    left = anchor.right + offset;
    top = anchor.top + anchor.height / 2 - tipHeight / 2;
  }

  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - VIEWPORT_MARGIN - tipWidth);
  const maxTop = Math.max(VIEWPORT_MARGIN, vh - VIEWPORT_MARGIN - tipHeight);

  left = Math.min(Math.max(VIEWPORT_MARGIN, left), maxLeft);
  top = Math.min(Math.max(VIEWPORT_MARGIN, top), maxTop);

  return {
    left: Math.round(left),
    top: Math.round(top),
    resolvedSide,
    ready: true,
  };
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  side = 'top',
  delay = 380,
  offset = 8,
  disabled = false,
  children,
}) => {
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const [position, setPosition] = useState<ComputedPosition>({
    left: -9999,
    top: -9999,
    resolvedSide: side,
    ready: false,
  });

  const openTimerRef = useRef<number | null>(null);
  const tooltipElRef = useRef<HTMLDivElement | null>(null);

  const hasContent =
    content !== null &&
    content !== undefined &&
    (typeof content !== 'string' || content.trim().length > 0);

  const clearPendingTimer = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    clearPendingTimer();
    setAnchor(null);
    setPosition((prev) => (prev.ready ? { ...prev, ready: false } : prev));
  }, [clearPendingTimer]);

  const scheduleShow = useCallback(
    (target: EventTarget | null) => {
      if (disabled || !hasContent || !(target instanceof Element)) return;
      const rect = target.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      const nextAnchor: AnchorRect = {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };

      clearPendingTimer();
      openTimerRef.current = window.setTimeout(() => {
        openTimerRef.current = null;
        setAnchor(nextAnchor);
      }, delay);
    },
    [clearPendingTimer, delay, disabled, hasContent],
  );

  useEffect(() => {
    return () => {
      if (openTimerRef.current !== null) {
        window.clearTimeout(openTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!anchor) return;
    const handleDismiss = () => hide();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };

    window.addEventListener('scroll', handleDismiss, true);
    window.addEventListener('resize', handleDismiss);
    window.addEventListener('blur', handleDismiss);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('scroll', handleDismiss, true);
      window.removeEventListener('resize', handleDismiss);
      window.removeEventListener('blur', handleDismiss);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [anchor, hide]);

  useLayoutEffect(() => {
    if (!anchor || !tooltipElRef.current) return;
    const tipRect = tooltipElRef.current.getBoundingClientRect();
    setPosition(
      computeTooltipPosition(anchor, tipRect.width, tipRect.height, side, offset),
    );
  }, [anchor, content, offset, side]);

  if (!hasContent || disabled) {
    return children;
  }

  const childProps = children.props;
  const origEnter = childProps.onMouseEnter as ((e: React.MouseEvent) => void) | undefined;
  const origLeave = childProps.onMouseLeave as ((e: React.MouseEvent) => void) | undefined;
  const origFocus = childProps.onFocus as ((e: React.FocusEvent) => void) | undefined;
  const origBlur = childProps.onBlur as ((e: React.FocusEvent) => void) | undefined;
  const origPointerDown = childProps.onPointerDown as ((e: React.PointerEvent) => void) | undefined;

  const trigger = React.cloneElement(children, {
    onMouseEnter: (e: React.MouseEvent) => {
      origEnter?.(e);
      scheduleShow(e.currentTarget);
    },
    onMouseLeave: (e: React.MouseEvent) => {
      origLeave?.(e);
      hide();
    },
    onFocus: (e: React.FocusEvent) => {
      origFocus?.(e);
      if (e.currentTarget instanceof Element && e.currentTarget.matches(':focus-visible')) {
        scheduleShow(e.currentTarget);
      }
    },
    onBlur: (e: React.FocusEvent) => {
      origBlur?.(e);
      hide();
    },
    onPointerDown: (e: React.PointerEvent) => {
      origPointerDown?.(e);
      hide();
    },
  });

  const isLongText = typeof content === 'string' && content.length > 38;

  return (
    <>
      {trigger}
      {anchor &&
        createPortal(
          <div
            ref={tooltipElRef}
            role="tooltip"
            data-side={position.resolvedSide}
            style={{
              position: 'fixed',
              left: `${position.left}px`,
              top: `${position.top}px`,
              zIndex: 10050,
              pointerEvents: 'none',
              opacity: position.ready ? undefined : 0,
            }}
            className={`max-w-[260px] rounded-[9px] bg-[var(--sc-tooltip-bg)] text-[var(--sc-tooltip-text)] px-2.5 py-1.5 text-[13px] font-medium leading-[1.35] tracking-[0.005em] border border-[#FFF9F2]/14 shadow-[0_10px_24px_-6px_rgba(24,18,14,0.38),0_2px_6px_rgba(24,18,14,0.22)] ${
              isLongText ? 'whitespace-normal text-center' : 'whitespace-nowrap'
            } ${position.ready ? 'animate-scripty-tooltip' : ''}`}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
};
