export interface AnchorRect {
  top: number;
  left: number;
  bottom: number;
  right: number;
  width?: number;
}

export interface PopoverLayout {
  top?: number;
  bottom?: number;
  left: number;
  minWidth?: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

/**
 * Computes fixed viewport coordinates positioned right beside a trigger button (e.g. block grip icon),
 * growing downward from anchor.top when space allows, flipping cleanly upward via CSS bottom anchored
 * to anchor.bottom near the viewport bottom, and clamping maxHeight within the viewport.
 */
export function computeSidePopoverPosition(
  anchor: AnchorRect,
  menuWidth: number,
  estimatedHeight = 480,
  options?: { offset?: number }
): PopoverLayout {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 12;
  const offset = options?.offset ?? 8;
  const maxViewportHeight = Math.max(160, vh - pad * 2);

  let left = anchor.right + offset;
  if (left + menuWidth > vw - pad) {
    left = anchor.left - menuWidth - offset;
  }
  if (left + menuWidth > vw - pad) {
    left = vw - menuWidth - pad;
  }
  if (left < pad) {
    left = pad;
  }

  const clampedAnchorTop = Math.max(pad, Math.min(vh - pad, anchor.top));
  const clampedAnchorBottom = Math.max(pad, Math.min(vh - pad, anchor.bottom));
  const spaceBelow = vh - clampedAnchorTop - pad;
  const spaceAbove = clampedAnchorBottom - pad;

  if (spaceBelow >= Math.min(estimatedHeight, maxViewportHeight) || spaceBelow >= spaceAbove) {
    return {
      top: clampedAnchorTop,
      left,
      maxHeight: Math.min(maxViewportHeight, spaceBelow),
      placement: 'bottom',
    };
  }

  return {
    bottom: Math.max(pad, vh - clampedAnchorBottom),
    left,
    maxHeight: Math.min(maxViewportHeight, spaceAbove),
    placement: 'top',
  };
}

/**
 * Computes fixed viewport coordinates with collision clamping and auto-flipping
 * so frosted Apple menus never clip past any viewport edge.
 */
export function computeApplePopoverPosition(
  anchor: AnchorRect,
  menuWidth: number,
  estimatedHeight = 280,
  options?: { align?: 'left' | 'right'; offset?: number }
): PopoverLayout {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 12;
  const offset = options?.offset ?? 6;

  const spaceBelow = vh - anchor.bottom - pad - offset;
  const spaceAbove = anchor.top - pad - offset;
  const shouldFlipUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

  const placement: 'bottom' | 'top' = shouldFlipUp ? 'top' : 'bottom';
  const maxViewportHeight = Math.max(140, vh - pad * 2);
  const availableHeight = Math.min(
    maxViewportHeight,
    Math.max(140, placement === 'bottom' ? spaceBelow : spaceAbove)
  );
  const clampedHeight = Math.min(estimatedHeight, availableHeight);

  let top =
    placement === 'bottom'
      ? anchor.bottom + offset
      : Math.max(pad, anchor.top - clampedHeight - offset);

  if (top + clampedHeight > vh - pad) {
    top = Math.max(pad, vh - clampedHeight - pad);
  }
  if (top < pad) {
    top = pad;
  }

  let left = options?.align === 'right' ? anchor.right - menuWidth : anchor.left;
  if (left + menuWidth > vw - pad) {
    left = vw - menuWidth - pad;
  }
  if (left < pad) {
    left = pad;
  }

  return {
    top,
    left,
    maxHeight: availableHeight,
    placement,
  };
}
