import React, { useEffect, useRef, useState } from 'react';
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
    tileOpacity: number;
  }
> = {
  subtle: {
    fanWidth: 620,
    fanHeight: 290,
    ambientWidth: 440,
    ambientHeight: 155,
    fanAlpha: 0.22,
    ambientAlpha: 0.1,
    tileOpacity: 0.42,
  },
  focused: {
    fanWidth: 820,
    fanHeight: 360,
    ambientWidth: 580,
    ambientHeight: 195,
    fanAlpha: 0.3,
    ambientAlpha: 0.14,
    tileOpacity: 0.52,
  },
  wide: {
    fanWidth: 1060,
    fanHeight: 450,
    ambientWidth: 760,
    ambientHeight: 250,
    fanAlpha: 0.36,
    ambientAlpha: 0.18,
    tileOpacity: 0.6,
  },
};

const DEFAULT_RAIL_INSET = 30;
const PUCK_WIDTH = 72;
const PUCK_HALF_WIDTH = PUCK_WIDTH / 2;
const PUCK_HEIGHT = 32;
const PUCK_HALF_HEIGHT = PUCK_HEIGHT / 2;
const BAR_HEIGHT = 5; // Crisp cylindrical mechanical rod
const MIN_PIN_HEIGHT = 18;
const MAX_PIN_HEIGHT = 96;

const cachedPaperTiles = new Map<'day' | 'night', string>();

/**
 * Generates and caches a seamless 256x256 rough cotton-rag paper texture PNG once per mode
 * so typing & carriage tracking run at 60fps with zero per-frame SVG filter recomputation.
 */
function getRoughPaperTileUrl(variant: 'day' | 'night'): string {
  const existing = cachedPaperTiles.get(variant);
  if (existing) return existing;
  if (typeof document === 'undefined') return '';

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  let seed = variant === 'night' ? 49157 : 28411;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Subtle aged organic mottling blobs (wrapped across borders for seamless tiling)
  for (let i = 0; i < 18; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 24 + rand() * 44;
    const tone =
      variant === 'night'
        ? rand() > 0.5
          ? 'rgba(255, 244, 224, 0.022)'
          : 'rgba(10, 8, 6, 0.032)'
        : rand() > 0.5
          ? 'rgba(164, 126, 78, 0.032)'
          : 'rgba(255, 252, 245, 0.038)';

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const g = ctx.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
        g.addColorStop(0, tone);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
      }
    }
  }

  // Fine rag micro-grain specks
  for (let i = 0; i < 2400; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const light = rand() > 0.52;
    const alpha =
      variant === 'night' ? 0.025 + rand() * 0.032 : 0.028 + rand() * 0.035;
    ctx.fillStyle = light
      ? `rgba(255, 250, 240, ${alpha})`
      : variant === 'night'
        ? `rgba(8, 6, 5, ${alpha})`
        : `rgba(116, 86, 52, ${alpha})`;
    ctx.fillRect(x, y, rand() > 0.75 ? 2 : 1, 1);
  }

  // Delicate cotton/rag paper fibers (wrapped seamlessly)
  ctx.lineWidth = 0.65;
  for (let i = 0; i < 140; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const angle = rand() * Math.PI * 2;
    const len = 5 + rand() * 14;
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;
    const alpha = variant === 'night' ? 0.03 + rand() * 0.028 : 0.035 + rand() * 0.03;
    ctx.strokeStyle =
      rand() > 0.5
        ? `rgba(255, 252, 244, ${alpha})`
        : variant === 'night'
          ? `rgba(12, 9, 7, ${alpha})`
          : `rgba(130, 98, 60, ${alpha})`;

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(
          x + ox + dx * 0.5 + (rand() - 0.5) * 3,
          y + oy + dy * 0.5 + (rand() - 0.5) * 3,
          x + ox + dx,
          y + oy + dy
        );
        ctx.stroke();
      }
    }
  }

  const url = canvas.toDataURL('image/png');
  cachedPaperTiles.set(variant, url);
  return url;
}

/**
 * Extracts text from hostEl up to (container, offset) preserving <br> and child block breaks
 * so multi-line RichInlineField mirrors match actual wrapped layout.
 */
function extractPrecedingText(hostEl: HTMLElement, range: Range): string {
  try {
    const pre = document.createRange();
    pre.selectNodeContents(hostEl);
    pre.setEnd(range.startContainer, range.startOffset);
    const frag = pre.cloneContents();
    let out = '';
    const walk = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        out += node.nodeValue || '';
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.tagName === 'BR') {
          out += '\n';
          return;
        }
        const isBlock = el.tagName === 'DIV' || el.tagName === 'P';
        if (isBlock && out.length > 0 && !out.endsWith('\n')) {
          out += '\n';
        }
        el.childNodes.forEach(walk);
      }
    };
    frag.childNodes.forEach(walk);
    return out;
  } catch {
    return '';
  }
}

/**
 * Measures caret coordinates inside contentEditable, textarea, or single-line <input>
 * strictly in viewport coordinates (later converted relative to paperRef.getBoundingClientRect()).
 */
function measureViaHiddenMirror(
  hostEl: HTMLElement,
  offsetText: string
): { x: number; caretTop: number; caretBottom: number; lineHeight: number } | null {
  const hostRect = hostEl.getBoundingClientRect();
  if (hostRect.width === 0 || hostRect.height === 0) return null;

  const isSingleLineInput = hostEl instanceof HTMLInputElement;
  const cs = window.getComputedStyle(hostEl);
  const mirror = document.createElement('div');
  mirror.style.position = 'fixed';
  mirror.style.left = '-9999px';
  mirror.style.top = '0';
  mirror.style.visibility = 'hidden';
  mirror.style.pointerEvents = 'none';
  mirror.style.whiteSpace = isSingleLineInput ? 'pre' : 'pre-wrap';
  mirror.style.wordBreak = isSingleLineInput ? 'normal' : cs.wordBreak;
  mirror.style.overflowWrap = isSingleLineInput ? 'normal' : cs.overflowWrap;
  mirror.style.boxSizing = cs.boxSizing;
  mirror.style.width = isSingleLineInput ? 'auto' : `${hostRect.width}px`;
  mirror.style.padding = cs.padding;
  mirror.style.borderWidth = cs.borderWidth;
  mirror.style.borderStyle = cs.borderStyle;
  mirror.style.borderColor = 'transparent';
  mirror.style.fontFamily = cs.fontFamily;
  mirror.style.fontSize = cs.fontSize;
  mirror.style.fontWeight = cs.fontWeight;
  mirror.style.fontStyle = cs.fontStyle;
  mirror.style.fontVariant = cs.fontVariant;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.wordSpacing = cs.wordSpacing;
  mirror.style.textTransform = cs.textTransform;

  mirror.textContent = offsetText;
  const probe = document.createElement('span');
  probe.textContent = '\u200b';
  mirror.appendChild(probe);
  document.body.appendChild(mirror);

  try {
    const mirrorRect = mirror.getBoundingClientRect();
    const probeRect = probe.getBoundingClientRect();
    const scrollX = hostEl.scrollLeft || 0;
    const scrollY = hostEl.scrollTop || 0;
    const relX = probeRect.left - mirrorRect.left - scrollX;
    const lineH = probeRect.height || parseFloat(cs.lineHeight) || 22;
    const vCenterOffset = isSingleLineInput
      ? Math.max(0, (hostRect.height - mirrorRect.height) / 2)
      : 0;
    const relTop = vCenterOffset + (probeRect.top - mirrorRect.top - scrollY);
    const caretTop = Math.max(hostRect.top, Math.min(hostRect.bottom - 6, hostRect.top + relTop));
    const caretBottom = Math.max(
      caretTop + 12,
      Math.min(hostRect.bottom + 2, caretTop + lineH)
    );

    return {
      x: Math.max(hostRect.left, Math.min(hostRect.right, hostRect.left + relX)),
      caretTop,
      caretBottom,
      lineHeight: lineH,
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

  const fanBeamRef = useRef<HTMLDivElement>(null);
  const ambientBeamRef = useRef<HTMLDivElement>(null);
  const contactGlowRef = useRef<HTMLDivElement>(null);
  const railBarRef = useRef<HTMLDivElement>(null);
  const carriagePuckRef = useRef<HTMLDivElement>(null);
  const strikePinRef = useRef<HTMLDivElement>(null);

  const [hasFocus, setHasFocus] = useState(true);
  const paperTileUrl = active ? getRoughPaperTileUrl(isNight ? 'night' : 'day') : '';

  const springRef = useRef<{
    x: number;
    caretTopY: number;
    caretY: number;
    railY: number;
    railLeft: number;
    railRight: number;
    vx: number;
    vyCaretTop: number;
    vyCaret: number;
    vyRail: number;
    tx: number;
    tCaretTopY: number;
    tCaretY: number;
    tRailY: number;
    targetRailLeft: number;
    targetRailRight: number;
    initialized: boolean;
    lastTime: number;
  }>({
    x: 180,
    caretTopY: 200,
    caretY: 220,
    railY: 250,
    railLeft: DEFAULT_RAIL_INSET,
    railRight: DEFAULT_RAIL_INSET,
    vx: 0,
    vyCaretTop: 0,
    vyCaret: 0,
    vyRail: 0,
    tx: 180,
    tCaretTopY: 200,
    tCaretY: 220,
    tRailY: 250,
    targetRailLeft: DEFAULT_RAIL_INSET,
    targetRailRight: DEFAULT_RAIL_INSET,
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
      if (paperRef.current) {
        paperRef.current.style.removeProperty('--writer-active-bottom-y');
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      springRef.current.initialized = false;
      springRef.current.vx = 0;
      springRef.current.vyCaretTop = 0;
      springRef.current.vyCaret = 0;
      springRef.current.vyRail = 0;
      return;
    }

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mq.matches;
    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener('change', handleMotionChange);

    const applyTransforms = (
      x: number,
      caretTopY: number,
      caretBaselineY: number,
      railY: number,
      railLeft: number,
      railRight: number
    ) => {
      const fan = fanBeamRef.current;
      const ambient = ambientBeamRef.current;
      const contact = contactGlowRef.current;
      const rail = railBarRef.current;
      const puck = carriagePuckRef.current;
      const pin = strikePinRef.current;

      const snappedX = Math.round(x * 2) / 2;
      const knobTopY = railY - PUCK_HALF_HEIGHT;
      // Span full height of the active line from 3D knob top up to active line's top cap edge
      const deltaY = Math.max(
        MIN_PIN_HEIGHT,
        Math.min(MAX_PIN_HEIGHT, knobTopY - caretTopY)
      );

      const paper = paperRef.current;
      if (paper) {
        if (carriageRail && hasFocus) {
          const contentEl = paper.querySelector<HTMLElement>('[data-writer-content="true"]');
          const contentOffset = contentEl
            ? contentEl.getBoundingClientRect().top - paper.getBoundingClientRect().top
            : 0;
          // Fade right below the active line bottom so any line touched/overlapped by the rail or 3D knob dims completely
          paper.style.setProperty(
            '--writer-active-bottom-y',
            `${Math.max(0, caretBaselineY - contentOffset)}px`
          );
        } else {
          paper.style.removeProperty('--writer-active-bottom-y');
        }
      }

      if (fan) {
        fan.style.transform = `translate3d(${snappedX - halfFanW}px, ${knobTopY - cfg.fanHeight + 8}px, 0)`;
      }
      if (ambient) {
        ambient.style.transform = `translate3d(${snappedX - halfAmbientW}px, ${caretBaselineY - halfAmbientH * 0.72}px, 0)`;
      }
      if (contact) {
        contact.style.transform = `translate3d(${snappedX - 24}px, ${caretBaselineY - 8}px, 0)`;
      }
      if (rail) {
        rail.style.left = `${railLeft}px`;
        rail.style.right = `${railRight}px`;
        rail.style.transform = `translate3d(0px, ${railY}px, 0)`;
      }
      if (puck) {
        puck.style.transform = `translate3d(${snappedX - PUCK_HALF_WIDTH}px, ${railY}px, 0)`;
      }
      if (pin) {
        pin.style.height = `${deltaY}px`;
      }
    };

    const tick = (now: number) => {
      rafRef.current = null;
      const s = springRef.current;

      if (!s.initialized || reducedMotionRef.current) {
        s.x = s.tx;
        s.caretTopY = s.tCaretTopY;
        s.caretY = s.tCaretY;
        s.railY = s.tRailY;
        s.railLeft = s.targetRailLeft;
        s.railRight = s.targetRailRight;
        s.vx = 0;
        s.vyCaretTop = 0;
        s.vyCaret = 0;
        s.vyRail = 0;
        s.initialized = true;
        s.lastTime = now;
        applyTransforms(s.x, s.caretTopY, s.caretY, s.railY, s.railLeft, s.railRight);
        return;
      }

      const dt = s.lastTime
        ? Math.min(0.032, Math.max(0.004, (now - s.lastTime) / 1000))
        : 0.016;
      s.lastTime = now;

      const stiffness = 340;
      const damping = 30;
      const railStiffness = 240;
      const railDamping = 26;

      const ax = (s.tx - s.x) * stiffness - s.vx * damping;
      const ayCaretTop = (s.tCaretTopY - s.caretTopY) * stiffness - s.vyCaretTop * damping;
      const ayCaret = (s.tCaretY - s.caretY) * stiffness - s.vyCaret * damping;
      const ayRail = (s.tRailY - s.railY) * railStiffness - s.vyRail * railDamping;
      s.vx += ax * dt;
      s.vyCaretTop += ayCaretTop * dt;
      s.vyCaret += ayCaret * dt;
      s.vyRail += ayRail * dt;
      s.x += s.vx * dt;
      s.caretTopY += s.vyCaretTop * dt;
      s.caretY += s.vyCaret * dt;
      s.railY += s.vyRail * dt;
      s.railLeft += (s.targetRailLeft - s.railLeft) * 0.28;
      s.railRight += (s.targetRailRight - s.railRight) * 0.28;

      const dist = Math.hypot(
        s.tx - s.x,
        Math.max(
          Math.abs(s.tCaretTopY - s.caretTopY),
          Math.abs(s.tCaretY - s.caretY),
          Math.abs(s.tRailY - s.railY)
        )
      );
      const speed = Math.hypot(
        s.vx,
        Math.max(Math.abs(s.vyCaretTop), Math.abs(s.vyCaret), Math.abs(s.vyRail))
      );
      const railDiff = Math.max(
        Math.abs(s.targetRailLeft - s.railLeft),
        Math.abs(s.targetRailRight - s.railRight)
      );

      if (dist < 0.35 && speed < 1.2 && railDiff < 0.5) {
        s.x = s.tx;
        s.caretTopY = s.tCaretTopY;
        s.caretY = s.tCaretY;
        s.railY = s.tRailY;
        s.railLeft = s.targetRailLeft;
        s.railRight = s.targetRailRight;
        s.vx = 0;
        s.vyCaretTop = 0;
        s.vyCaret = 0;
        s.vyRail = 0;
        applyTransforms(s.x, s.caretTopY, s.caretY, s.railY, s.railLeft, s.railRight);
        return;
      }

      applyTransforms(s.x, s.caretTopY, s.caretY, s.railY, s.railLeft, s.railRight);
      rafRef.current = requestAnimationFrame(tick);
    };

    const scheduleUpdate = () => {
      const paper = paperRef.current;
      if (!paper) return;
      const paperRect = paper.getBoundingClientRect();
      if (paperRect.width === 0 || paperRect.height === 0) return;

      let clientX = 0;
      let clientCaretTopY = 0;
      let clientCaretBottomY = 0;
      let caretLineHeight = 24;
      let activeHostEl: HTMLElement | null = null;
      let resolved = false;

      // 1. Check focused native <input> / <textarea> FIRST (Title, Collapsible Section Heading, Code, Table)
      //    so stale DOM Selection ranges in sibling contentEditable blocks never hijack focus.
      const activeEl = document.activeElement;
      if (
        (activeEl instanceof HTMLTextAreaElement ||
          (activeEl instanceof HTMLInputElement &&
            activeEl.type !== 'checkbox' &&
            activeEl.type !== 'file' &&
            activeEl.type !== 'color')) &&
        paper.contains(activeEl)
      ) {
        activeHostEl = activeEl;
        const caretOffset = activeEl.selectionStart ?? activeEl.value.length;
        const mirrored = measureViaHiddenMirror(
          activeEl,
          activeEl.value.slice(0, caretOffset)
        );
        if (mirrored) {
          clientX = mirrored.x;
          clientCaretTopY = mirrored.caretTop;
          clientCaretBottomY = mirrored.caretBottom;
          caretLineHeight = mirrored.lineHeight;
          resolved = true;
        }
      }

      // 2. Live DOM Selection Range inside contentEditable (Headings, Paragraphs, Lists, Quotes, Callouts)
      if (!resolved) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          if (paper.contains(range.startContainer)) {
            const startNode = range.startContainer;
            const anchorEl =
              startNode.nodeType === Node.ELEMENT_NODE
                ? (startNode as Element)
                : startNode.parentElement;
            activeHostEl = anchorEl?.closest('[data-rich-block-id]') as HTMLElement | null;

            const collapsed = range.cloneRange();
            collapsed.collapse(true);
            let caretRect = collapsed.getBoundingClientRect();

            if (caretRect.height === 0 || (caretRect.left === 0 && caretRect.top === 0)) {
              const clientRects = collapsed.getClientRects();
              if (clientRects.length > 0 && clientRects[0].height > 0) {
                caretRect = clientRects[0];
              }
            }

            const hostRect = activeHostEl?.getBoundingClientRect();
            const rectInsideHost =
              !hostRect ||
              (caretRect.left >= hostRect.left - 8 &&
                caretRect.left <= hostRect.right + 8 &&
                caretRect.top >= hostRect.top - 8 &&
                caretRect.bottom <= hostRect.bottom + 8);

            if (
              caretRect.height > 0 &&
              (caretRect.left !== 0 || caretRect.top !== 0) &&
              rectInsideHost
            ) {
              clientX = caretRect.left;
              clientCaretTopY = caretRect.top;
              clientCaretBottomY = caretRect.bottom;
              caretLineHeight = caretRect.height;
              resolved = true;
            } else if (activeHostEl) {
              // Fallback: hidden mirror span measurement for headings, empty blocks & Bangla conjuncts
              const mirrored = measureViaHiddenMirror(
                activeHostEl,
                extractPrecedingText(activeHostEl, range)
              );
              if (mirrored) {
                clientX = mirrored.x;
                clientCaretTopY = mirrored.caretTop;
                clientCaretBottomY = mirrored.caretBottom;
                caretLineHeight = mirrored.lineHeight;
                resolved = true;
              }
            }
          }
        }
      }

      // 3. Final fallback: focused block / title line rect
      if (!resolved && focusedBlockId) {
        const rowEl = paper.querySelector<HTMLElement>(
          `[data-block-id="${CSS.escape(focusedBlockId)}"]`
        );
        if (rowEl) {
          const richEl = rowEl.querySelector<HTMLElement>('[data-rich-block-id]');
          const targetEl = richEl || rowEl;
          activeHostEl = targetEl;
          const rRect = targetEl.getBoundingClientRect();
          const cs = window.getComputedStyle(targetEl);
          const padLeft = parseFloat(cs.paddingLeft) || 0;
          const lh = parseFloat(cs.lineHeight) || 26;
          clientX = rRect.left + padLeft + 2;
          clientCaretTopY = rRect.top + 2;
          clientCaretBottomY = rRect.top + Math.min(lh, rRect.height);
          caretLineHeight = lh;
          resolved = true;
        }
      }

      if (!resolved) return;

      // Compute scoped rail bounds constrained to active collapsible container or block inner width
      let railLeft = DEFAULT_RAIL_INSET;
      let railRight = DEFAULT_RAIL_INSET;
      const scopedBox = activeHostEl?.closest<HTMLElement>('[data-scoped-rail-box="true"]');
      const blockRow = activeHostEl?.closest<HTMLElement>('[data-block-id]');
      const railScopeEl = scopedBox || activeHostEl || blockRow;
      if (railScopeEl && paper.contains(railScopeEl)) {
        const sRect = railScopeEl.getBoundingClientRect();
        const hostLeft = activeHostEl ? activeHostEl.getBoundingClientRect().left : sRect.left;
        if (sRect.width > PUCK_WIDTH + 24) {
          const padAllowance = scopedBox ? 8 : 4;
          railLeft = Math.max(
            8,
            Math.min(
              sRect.left - paperRect.left + padAllowance,
              hostLeft - paperRect.left - PUCK_HALF_WIDTH + 2
            )
          );
          if (scopedBox) {
            railLeft = Math.max(
              8,
              Math.min(
                sRect.left - paperRect.left + 4,
                hostLeft - paperRect.left - PUCK_HALF_WIDTH + 2
              )
            );
          }
          railRight = Math.max(16, paperRect.right - sRect.right + padAllowance);
        }
      }

      const relX = clientX - paperRect.left;
      const relCaretTopY = clientCaretTopY - paperRect.top;
      const relActiveBottomY = clientCaretBottomY - paperRect.top;

      // Find next visible line's top edge so the carriage rail sits cleanly below the active line
      let nextLineTopRelY: number | null = null;
      const activeHostRect = activeHostEl?.getBoundingClientRect();
      if (activeHostEl && activeHostRect) {
        const hostStyle = window.getComputedStyle(activeHostEl);
        const cssLineHeight = parseFloat(hostStyle.lineHeight) || caretLineHeight * 1.38;
        const activeHostBottomRel = activeHostRect.bottom - paperRect.top;

        if (activeHostBottomRel - relActiveBottomY > cssLineHeight * 0.65) {
          nextLineTopRelY = relActiveBottomY + Math.max(4, cssLineHeight - caretLineHeight);
        } else if (scopedBox && activeHostEl.classList.contains('writer-toggle-heading')) {
          const toggleBody = scopedBox.querySelector<HTMLElement>('.writer-toggle-body');
          if (toggleBody) {
            nextLineTopRelY = toggleBody.getBoundingClientRect().top - paperRect.top;
          }
        } else if (blockRow) {
          let sib = blockRow.nextElementSibling as HTMLElement | null;
          while (sib && !sib.matches('[data-block-id]')) {
            sib = sib.nextElementSibling as HTMLElement | null;
          }
          if (sib) {
            const sibRect = sib.getBoundingClientRect();
            if (sibRect.height > 0) {
              nextLineTopRelY = sibRect.top - paperRect.top + 4;
            }
          }
        }
      }

      const clampedCaretTopY = Math.max(6, Math.min(paperRect.height - 80, relCaretTopY));
      const clampedCaretBottomY = Math.max(
        clampedCaretTopY + 14,
        Math.min(paperRect.height - 56, relActiveBottomY)
      );
      const fallbackMidpointY = clampedCaretBottomY + PUCK_HALF_HEIGHT + 7;
      const rawMidpointY =
        nextLineTopRelY !== null && nextLineTopRelY > clampedCaretBottomY
          ? (clampedCaretBottomY + nextLineTopRelY) / 2
          : fallbackMidpointY;

      // Decouple rail & knob cleanly below active line's bottom margin
      const minRailY = clampedCaretBottomY + PUCK_HALF_HEIGHT + 6;
      const maxRailY =
        nextLineTopRelY !== null && nextLineTopRelY > minRailY + PUCK_HALF_HEIGHT
          ? Math.max(minRailY, nextLineTopRelY - PUCK_HALF_HEIGHT + 6)
          : minRailY + 12;

      const targetRailY = Math.min(
        paperRect.height - PUCK_HALF_HEIGHT - 6,
        Math.max(minRailY, Math.min(maxRailY, rawMidpointY))
      );

      const minX = railLeft + PUCK_HALF_WIDTH;
      const maxX = Math.max(minX, paperRect.width - railRight - PUCK_HALF_WIDTH);

      springRef.current.targetRailLeft = railLeft;
      springRef.current.targetRailRight = railRight;
      springRef.current.tx = Math.max(minX, Math.min(maxX, relX));
      springRef.current.tCaretTopY = clampedCaretTopY;
      springRef.current.tCaretY = clampedCaretBottomY;
      springRef.current.tRailY = targetRailY;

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
    carriageRail,
    cfg.fanHeight,
    focusedBlockId,
    halfAmbientH,
    halfAmbientW,
    halfFanW,
    hasFocus,
    paperRef,
  ]);

  useEffect(() => {
    if (!active || !carriageRail || !hasFocus) {
      paperRef.current?.style.removeProperty('--writer-active-bottom-y');
    }
  }, [active, carriageRail, hasFocus, paperRef]);

  if (!active) return null;

  return (
    <>
      {/* 1. Cached Rough Vintage Paper Texture + Night Desk-Lamp Beam (z-0, pointer-events: none) */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden sq-lg"
      >
        {/* Cached Pre-Rendered Repeating Rough Cotton/Rag Paper Tile (60fps, Zero Filter Recompute) */}
        {paperTileUrl && (
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: `url(${paperTileUrl})`,
              backgroundRepeat: 'repeat',
              backgroundSize: '256px 256px',
              opacity: isNight ? cfg.tileOpacity : 0.85,
            }}
          />
        )}

        {/* Night Mode: Directional Desk-Lamp Fan Cone + Soft Edge Feathering + Caret Contact Glow */}
        {isNight && (
          <>
            {/* Wide Feathered Conic Desk-Lamp Beam */}
            <div
              ref={fanBeamRef}
              className="absolute top-0 left-0 will-change-transform mix-blend-screen blur-[16px] transition-opacity duration-300"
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

            {/* Soft Horizontal Warm Fill Across Active Sentence */}
            <div
              ref={ambientBeamRef}
              className="absolute top-0 left-0 will-change-transform mix-blend-screen blur-[22px] transition-opacity duration-300"
              style={{
                width: `${cfg.ambientWidth}px`,
                height: `${cfg.ambientHeight}px`,
                opacity: hasFocus ? 1 : 0.25,
                background: `radial-gradient(ellipse 54% 48% at 50% 56%, rgba(255, 250, 240, ${
                  cfg.ambientAlpha
                }) 0%, rgba(243, 230, 213, ${cfg.ambientAlpha * 0.45}) 48%, rgba(29, 25, 23, 0) 84%)`,
              }}
            />

            {/* Subtle Rim Contact Highlight at Strike-Pin Caret Tip */}
            <div
              ref={contactGlowRef}
              className="absolute top-0 left-0 will-change-transform mix-blend-screen blur-[4px] transition-opacity duration-200"
              style={{
                width: '48px',
                height: '16px',
                opacity: hasFocus ? 0.65 : 0,
                background:
                  'radial-gradient(ellipse at center, rgba(255, 252, 245, 0.28) 0%, rgba(243, 230, 213, 0.1) 55%, rgba(0, 0, 0, 0) 100%)',
              }}
            />
          </>
        )}

        {/* Soft Perimeter Vignette & Inner Edge Depth */}
        <div
          className="absolute inset-0 mix-blend-multiply"
          style={{
            background: isNight
              ? 'radial-gradient(ellipse 90% 86% at 50% 48%, rgba(38, 32, 29, 0) 58%, rgba(16, 12, 10, 0.28) 100%)'
              : 'radial-gradient(ellipse 90% 86% at 50% 48%, rgba(247, 239, 226, 0) 60%, rgba(176, 146, 108, 0.11) 86%, rgba(138, 108, 72, 0.17) 100%)',
          }}
        />
      </div>

      {/* 2. Thin Cylindrical Rail + Centered 3D Tactile Puck + Caret-Aligned Strike-Pin (z-20, pointer-events: none) */}
      {carriageRail && (
        <div
          aria-hidden="true"
          className={`pointer-events-none select-none absolute inset-0 z-20 overflow-hidden sq-lg transition-opacity duration-200 ${
            hasFocus ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {/* Scoped Thin Cylindrical Mechanical Rod (5px) */}
          <div
            ref={railBarRef}
            className="absolute top-0 will-change-transform flex items-center"
            style={{
              left: `${DEFAULT_RAIL_INSET}px`,
              right: `${DEFAULT_RAIL_INSET}px`,
              height: `${BAR_HEIGHT}px`,
              marginTop: `-${BAR_HEIGHT / 2}px`,
            }}
          >
            {/* Left End-Mount */}
            <span
              className="w-2 h-2.5 rounded-[3px] -ml-0.5 shrink-0 border border-black/25"
              style={{
                background: isNight
                  ? 'linear-gradient(180deg, #473D38 0%, #241E1B 100%)'
                  : 'linear-gradient(180deg, #4D3F37 0%, #261E19 100%)',
              }}
            />
            {/* Thin Espresso/Charcoal Metallic Rod with Specular Top Highlight */}
            <span
              className="flex-1 h-full rounded-full"
              style={{
                background: isNight
                  ? 'linear-gradient(180deg, #544740 0%, #2F2622 44%, #171210 84%, #261F1B 100%)'
                  : 'linear-gradient(180deg, #56463D 0%, #2D231E 44%, #140F0D 84%, #241C18 100%)',
                boxShadow:
                  'inset 0 1px 0 rgba(255, 252, 245, 0.22), 0 2px 4px rgba(24, 18, 14, 0.2)',
              }}
            />
            {/* Right End-Mount */}
            <span
              className="w-2 h-2.5 rounded-[3px] -mr-0.5 shrink-0 border border-black/25"
              style={{
                background: isNight
                  ? 'linear-gradient(180deg, #473D38 0%, #241E1B 100%)'
                  : 'linear-gradient(180deg, #4D3F37 0%, #261E19 100%)',
              }}
            />
          </div>

          {/* Carriage Assembly Positioned on Thin Rail Centerline (y = railY) */}
          <div
            ref={carriagePuckRef}
            className="absolute top-0 left-0 will-change-transform"
            style={{
              width: `${PUCK_WIDTH}px`,
              height: '0px',
            }}
          >
            {/* Continuous Between-Character Vertical Caret Stem (2px wide, caretTop -> caretBottom -> knob collar) */}
            <div
              ref={strikePinRef}
              className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center"
              style={{
                bottom: `${PUCK_HALF_HEIGHT}px`,
                height: `${MIN_PIN_HEIGHT}px`,
              }}
            >
              {/* Crisp 2px Vertical Text Caret Stem With Rounded Top Cap */}
              <span
                className={`w-[2px] flex-1 rounded-t-full ${
                  isNight
                    ? 'bg-gradient-to-b from-[#FFFDF7] via-[#EFE6D8] to-[#524640]'
                    : 'bg-gradient-to-b from-[#800020] via-[#241B16] to-[#3A2D25]'
                }`}
              />
              {/* Subtle Stepped Socket Collar Where Caret Meets 3D Knob */}
              <span className="w-[6px] h-[2px] rounded-t-[1.5px] bg-[#3A302B] shrink-0" />
              <span className="w-[10px] h-[1.5px] rounded-t-[2px] bg-[#261E19] shrink-0" />
            </div>

            {/* Thicker & Fuller 3D Hardware Carriage Knob Centered on Rail (translateY(-50%)) */}
            <div
              className="absolute left-0 right-0 flex items-center justify-start px-3.5 gap-[5.5px]"
              style={{
                top: '0px',
                height: `${PUCK_HEIGHT}px`,
                transform: 'translateY(-50%)',
                borderRadius: '15px',
                background:
                  'linear-gradient(180deg, #FFFDF9 0%, #FFF9F2 20%, #EFE4D2 66%, #DFCEB2 92%, #D0BA98 100%)',
                border: isNight
                  ? '1px solid rgba(255, 249, 242, 0.38)'
                  : '1px solid rgba(132, 102, 66, 0.32)',
                boxShadow:
                  '0 7px 14px rgba(24, 18, 14, 0.26), 0 2px 4px rgba(24, 18, 14, 0.16), inset 0 1.5px 0 rgba(255, 255, 255, 0.9), inset 0 -2.5px 4px rgba(138, 108, 72, 0.28), inset 2px 0 3px rgba(255, 255, 255, 0.45), inset -2px 0 3px rgba(138, 108, 72, 0.18)',
              }}
            >
              <span className="w-[5.5px] h-[5.5px] rounded-full bg-gradient-to-b from-[#D45060] to-[#800020] shadow-[inset_0_1px_1px_rgba(0,0,0,0.35),0_0.5px_0_rgba(255,255,255,0.65)]" />
              <span className="w-[5.5px] h-[5.5px] rounded-full bg-gradient-to-b from-[#6E645C] to-[#8C8278] shadow-[inset_0_1px_1px_rgba(0,0,0,0.3),0_0.5px_0_rgba(255,255,255,0.6)]" />
              <span className="w-[5.5px] h-[5.5px] rounded-full bg-gradient-to-b from-[#8A8076] to-[#A89E94] shadow-[inset_0_1px_1px_rgba(0,0,0,0.22),0_0.5px_0_rgba(255,255,255,0.6)]" />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
