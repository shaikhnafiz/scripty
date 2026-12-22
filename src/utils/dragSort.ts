import type React from 'react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

interface UseFlipSortableOptions<T extends string> {
  items: T[];
  axis: 'vertical' | 'grid';
  onCommit: (nextOrder: T[]) => void;
}

export function useFlipSortable<T extends string>({
  items,
  axis,
  onCommit,
}: UseFlipSortableOptions<T>) {
  const [draggingId, setDraggingId] = useState<T | null>(null);
  const [liveOrder, setLiveOrder] = useState<T[] | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Map<T, HTMLElement>>(new Map());
  const prevRectsRef = useRef<Map<T, DOMRect>>(new Map());
  const liveOrderRef = useRef<T[]>(items);
  const onCommitRef = useRef(onCommit);

  useLayoutEffect(() => {
    onCommitRef.current = onCommit;
  }, [onCommit]);

  const displayedOrder =
    draggingId && liveOrder && liveOrder.length === items.length ? liveOrder : items;
  const orderKey = displayedOrder.join('|');

  const captureRects = useCallback(() => {
    const map = new Map<T, DOMRect>();
    for (const [id, el] of itemRefs.current.entries()) {
      map.set(id, el.getBoundingClientRect());
    }
    prevRectsRef.current = map;
  }, []);

  useLayoutEffect(() => {
    liveOrderRef.current = displayedOrder;
  }, [displayedOrder]);

  useLayoutEffect(() => {
    const prevRects = prevRectsRef.current;
    if (prevRects.size === 0) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      prevRectsRef.current = new Map();
      return;
    }

    const animating: HTMLElement[] = [];
    for (const [id, el] of itemRefs.current.entries()) {
      const prev = prevRects.get(id);
      if (!prev) continue;
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        el.style.transition = 'none';
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        animating.push(el);
      }
    }

    prevRectsRef.current = new Map();

    if (animating.length === 0) return;

    // Force layout flush so the inverted transforms take effect before animating back to 0.
    containerRef.current?.getBoundingClientRect();

    const rafId = requestAnimationFrame(() => {
      for (const el of animating) {
        el.style.transition = 'transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)';
        el.style.transform = 'translate3d(0, 0, 0)';
      }
    });

    const cleanupTimer = setTimeout(() => {
      for (const el of animating) {
        el.style.transition = '';
        el.style.transform = '';
      }
    }, 240);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(cleanupTimer);
    };
  }, [orderKey]);

  const registerItem = useCallback(
    (id: T) => (el: HTMLElement | null) => {
      if (el) {
        itemRefs.current.set(id, el);
      } else {
        itemRefs.current.delete(id);
      }
    },
    []
  );

  const startDrag = useCallback(
    (id: T, e: React.PointerEvent, options?: { thresholdPx?: number }) => {
      if (e.button !== 0 || items.length < 2) return;
      const thresholdPx = options?.thresholdPx ?? 0;
      if (thresholdPx === 0) {
        e.preventDefault();
      }
      e.stopPropagation();

      const startClientX = e.clientX;
      const startClientY = e.clientY;
      let prevClientY = e.clientY;
      let activated = thresholdPx === 0;
      let prevCursorStyle = '';
      let prevUserSelect = '';

      const findScrollParent = (node: HTMLElement | null): HTMLElement | null => {
        let cur: HTMLElement | null = node?.parentElement || null;
        while (cur) {
          const overflowY = getComputedStyle(cur).overflowY;
          if (
            (overflowY === 'auto' || overflowY === 'scroll') &&
            cur.scrollHeight > cur.clientHeight
          ) {
            return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      };

      const activateDrag = () => {
        if (activated) return;
        activated = true;
        window.getSelection()?.removeAllRanges();
        const initialOrder = [...items];
        liveOrderRef.current = initialOrder;
        captureRects();
        setDraggingId(id);
        setLiveOrder(initialOrder);
        prevCursorStyle = document.body.style.cursor;
        prevUserSelect = document.body.style.userSelect;
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      };

      if (activated) {
        const initialOrder = [...items];
        liveOrderRef.current = initialOrder;
        captureRects();
        setDraggingId(id);
        setLiveOrder(initialOrder);
        prevCursorStyle = document.body.style.cursor;
        prevUserSelect = document.body.style.userSelect;
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }

      const scrollContainer = findScrollParent(containerRef.current);

      const handleMove = (moveEv: PointerEvent) => {
        if (!activated) {
          if (
            Math.hypot(moveEv.clientX - startClientX, moveEv.clientY - startClientY) <
            thresholdPx
          ) {
            return;
          }
          activateDrag();
        }

        if (scrollContainer) {
          const sRect = scrollContainer.getBoundingClientRect();
          const edgeThreshold = 68;
          if (moveEv.clientY < sRect.top + edgeThreshold) {
            scrollContainer.scrollTop -= 12;
          } else if (moveEv.clientY > sRect.bottom - edgeThreshold) {
            scrollContainer.scrollTop += 12;
          }
        }

        const container = containerRef.current;
        if (!container) return;

        const cRect = container.getBoundingClientRect();
        const px = moveEv.clientX - cRect.left;
        const py = moveEv.clientY - cRect.top;
        const dy = moveEv.clientY - prevClientY;
        prevClientY = moveEv.clientY;

        const current = liveOrderRef.current;
        const fromIdx = current.indexOf(id);
        if (fromIdx < 0) return;

        let targetIdx = -1;

        if (axis === 'grid') {
          for (let i = 0; i < current.length; i++) {
            const candId = current[i];
            if (candId === id) continue;
            const el = itemRefs.current.get(candId);
            if (!el) continue;
            const pad = 6;
            const left = el.offsetLeft - pad;
            const top = el.offsetTop - pad;
            const right = el.offsetLeft + el.offsetWidth + pad;
            const bottom = el.offsetTop + el.offsetHeight + pad;
            if (px >= left && px <= right && py >= top && py <= bottom) {
              targetIdx = i;
              break;
            }
          }
        } else {
          // Vertical stack: directional edge thresholds avoid unequal-height oscillation
          if (dy < 0) {
            for (let i = fromIdx - 1; i >= 0; i--) {
              const candEl = itemRefs.current.get(current[i]);
              if (!candEl) continue;
              const threshold = Math.min(candEl.offsetHeight * 0.45, 140);
              if (py < candEl.offsetTop + threshold) {
                targetIdx = i;
              }
            }
          } else if (dy > 0) {
            for (let i = fromIdx + 1; i < current.length; i++) {
              const candEl = itemRefs.current.get(current[i]);
              if (!candEl) continue;
              const candBottom = candEl.offsetTop + candEl.offsetHeight;
              const threshold = Math.min(candEl.offsetHeight * 0.45, 140);
              if (py > candBottom - threshold) {
                targetIdx = i;
              }
            }
          }
        }

        if (targetIdx >= 0 && targetIdx !== fromIdx) {
          captureRects();
          const next = [...current];
          const [moved] = next.splice(fromIdx, 1);
          next.splice(targetIdx, 0, moved);
          liveOrderRef.current = next;
          setLiveOrder(next);
        }
      };

      const finishDrag = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', finishDrag);
        window.removeEventListener('pointercancel', finishDrag);
        if (!activated) return;

        document.body.style.cursor = prevCursorStyle;
        document.body.style.userSelect = prevUserSelect;

        const finalOrder = liveOrderRef.current;
        setDraggingId(null);
        setLiveOrder(null);

        if (finalOrder.join('|') !== items.join('|')) {
          onCommitRef.current(finalOrder);
        }
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', finishDrag);
      window.addEventListener('pointercancel', finishDrag);
    },
    [axis, captureRects, items]
  );

  return {
    containerRef,
    displayedOrder,
    draggingId,
    registerItem,
    startDrag,
  };
}
