import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SpotlightIntensity, WriterMode } from '../../types/scripty';
import { useIsDarkTheme } from '../../utils/theme';

interface WriterSpotlightOverlayProps {
  mode: WriterMode;
  paperRef: React.RefObject<HTMLDivElement | null>;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  focusedBlockId: string | null;
  intensity: SpotlightIntensity;
  carriageRail: boolean;
  lampEnabled?: boolean;
  hasTextSelection?: boolean;
  suppressShadow?: boolean;
}

const NIGHT_INTENSITY_CONFIG: Record<
  SpotlightIntensity,
  {
    lampRadiusX: number;
    lampRadiusY: number;
    coreHalfDeg: number;
    featherDeg: number;
    rearTail: number;
    veilAlpha: number;
    fanWidth: number;
    fanHeight: number;
    ambientWidth: number;
    ambientHeight: number;
    fanAlpha: number;
    ambientAlpha: number;
  }
> = {
  subtle: {
    lampRadiusX: 340,
    lampRadiusY: 220,
    coreHalfDeg: 22, // Narrowest arc & shortest reach inside 20deg..160deg envelope
    featherDeg: 42,
    rearTail: 0.9,
    veilAlpha: 0.6, // Slightly deeper shadow veil while keeping intensity balanced across presets
    fanWidth: 500,
    fanHeight: 260,
    ambientWidth: 420,
    ambientHeight: 150,
    fanAlpha: 0.15,
    ambientAlpha: 0.09,
  },
  focused: {
    lampRadiusX: 540,
    lampRadiusY: 340,
    coreHalfDeg: 38, // Balanced medium angular sweep & reach along active line + neighbors
    featherDeg: 54,
    rearTail: 0.9,
    veilAlpha: 0.59,
    fanWidth: 740,
    fanHeight: 360,
    ambientWidth: 640,
    ambientHeight: 205,
    fanAlpha: 0.16,
    ambientAlpha: 0.1,
  },
  wide: {
    lampRadiusX: 800,
    lampRadiusY: 480,
    coreHalfDeg: 54, // Broadest 20deg..160deg sweep & reach with same peak brightness (no blowout)
    featherDeg: 56,
    rearTail: 0.88,
    veilAlpha: 0.58,
    fanWidth: 1020,
    fanHeight: 480,
    ambientWidth: 920,
    ambientHeight: 265,
    fanAlpha: 0.16,
    ambientAlpha: 0.1,
  },
};

function isEditableInPaper(el: Element | null, paper: HTMLElement | null): boolean {
  if (!el || !paper || !paper.contains(el)) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    return (
      !el.readOnly &&
      !el.disabled &&
      el.type !== 'checkbox' &&
      el.type !== 'file' &&
      el.type !== 'color'
    );
  }
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  return Boolean(el.closest('[contenteditable="true"]'));
}

/**
 * Builds an edge-less 20deg-to-160deg upward torch-beam shadow mask centered on the
 * straight-up axis (180deg in `from 180deg` conic coordinates = 90deg protractor axis).
 * Cosine S-curve easing feathers smoothly before and just beyond 20deg/160deg with zero banding.
 */
function buildTorchAngularMask(
  coreHalfDeg: number,
  featherDeg: number,
  rearTail: number
): string {
  const center = 180; // Straight UP in `from 180deg` space (left=90deg, up=180deg, right=270deg)
  const coreEdgeAlpha = 0.05;
  const rearDownAlpha = Math.min(0.95, rearTail + 0.04);
  const leftCore = center - coreHalfDeg;
  const rightCore = center + coreHalfDeg;
  const leftOuter = Math.max(24, leftCore - featherDeg);
  const rightOuter = Math.min(336, rightCore + featherDeg);

  const featherFractions = [0.14, 0.28, 0.42, 0.56, 0.7, 0.85];
  const stops: [number, number][] = [[0, rearDownAlpha], [leftOuter, rearTail]];

  // Left outer -> left core (decreasing shadow alpha from rearTail down to coreEdgeAlpha)
  for (let i = featherFractions.length - 1; i >= 0; i -= 1) {
    const u = featherFractions[i];
    const ease = 0.5 - 0.5 * Math.cos(Math.PI * u);
    const angle = leftCore - u * (leftCore - leftOuter);
    const alpha = coreEdgeAlpha + (rearTail - coreEdgeAlpha) * ease;
    stops.push([angle, alpha]);
  }

  // Soft center peak (prevents cone seam at core edges)
  stops.push([leftCore, coreEdgeAlpha]);
  stops.push([center - coreHalfDeg * 0.48, 0.012]);
  stops.push([center, 0]);
  stops.push([center + coreHalfDeg * 0.48, 0.012]);
  stops.push([rightCore, coreEdgeAlpha]);

  // Right core -> right outer (increasing shadow alpha from coreEdgeAlpha up to rearTail)
  for (let i = 0; i < featherFractions.length; i += 1) {
    const u = featherFractions[i];
    const ease = 0.5 - 0.5 * Math.cos(Math.PI * u);
    const angle = rightCore + u * (rightOuter - rightCore);
    const alpha = coreEdgeAlpha + (rearTail - coreEdgeAlpha) * ease;
    stops.push([angle, alpha]);
  }

  stops.push([rightOuter, rearTail]);
  stops.push([360, rearDownAlpha]);

  const stopStrings = stops.map(
    ([deg, alpha]) => `rgba(0,0,0,${alpha.toFixed(3)}) ${deg.toFixed(1)}deg`
  );
  return `conic-gradient(from 180deg at var(--lamp-x, 50%) var(--lamp-y, 45%), ${stopStrings.join(', ')})`;
}

const DEFAULT_RAIL_INSET = 30;
const PUCK_WIDTH = 72;
const PUCK_HALF_WIDTH = PUCK_WIDTH / 2;
const PUCK_HEIGHT = 32;
const PUCK_HALF_HEIGHT = PUCK_HEIGHT / 2;
const BAR_HEIGHT = 5; // Crisp cylindrical mechanical rod
const MIN_PIN_HEIGHT = 18;
const MAX_PIN_HEIGHT = 96;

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
          if (!el.hasAttribute('data-caret-sentinel')) {
            out += '\n';
          }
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

let sharedMirrorDiv: HTMLDivElement | null = null;
let sharedMirrorProbe: HTMLSpanElement | null = null;
let sharedMirrorTextNode: Text | null = null;
let lastMirrorHost: HTMLElement | null = null;
let lastMirrorStyleSig = '';

function getReusableMirror(): {
  mirror: HTMLDivElement;
  textNode: Text;
  probe: HTMLSpanElement;
} {
  if (!sharedMirrorDiv) {
    sharedMirrorDiv = document.createElement('div');
    sharedMirrorDiv.setAttribute('data-writer-mirror', 'true');
    sharedMirrorDiv.style.position = 'fixed';
    sharedMirrorDiv.style.left = '-9999px';
    sharedMirrorDiv.style.top = '0';
    sharedMirrorDiv.style.visibility = 'hidden';
    sharedMirrorDiv.style.pointerEvents = 'none';
    sharedMirrorTextNode = document.createTextNode('');
    sharedMirrorProbe = document.createElement('span');
    sharedMirrorProbe.textContent = '\u200b';
    sharedMirrorDiv.appendChild(sharedMirrorTextNode);
    sharedMirrorDiv.appendChild(sharedMirrorProbe);
    document.body.appendChild(sharedMirrorDiv);
  }
  return {
    mirror: sharedMirrorDiv,
    textNode: sharedMirrorTextNode!,
    probe: sharedMirrorProbe!,
  };
}

function cleanupReusableMirror(): void {
  if (sharedMirrorDiv && sharedMirrorDiv.parentNode) {
    sharedMirrorDiv.parentNode.removeChild(sharedMirrorDiv);
  }
  sharedMirrorDiv = null;
  sharedMirrorProbe = null;
  sharedMirrorTextNode = null;
  lastMirrorHost = null;
  lastMirrorStyleSig = '';
}

/**
 * Measures caret coordinates inside contentEditable, textarea, or single-line <input>
 * strictly in viewport coordinates using a persistent reusable offscreen mirror node.
 */
function measureViaHiddenMirror(
  hostEl: HTMLElement,
  offsetText: string
): { x: number; caretTop: number; caretBottom: number; lineHeight: number } | null {
  const hostRect = hostEl.getBoundingClientRect();
  if (hostRect.width === 0 || hostRect.height === 0) return null;

  const isSingleLineInput = hostEl instanceof HTMLInputElement;
  const { mirror, textNode, probe } = getReusableMirror();
  const widthKey = isSingleLineInput ? 'auto' : String(Math.round(hostRect.width));
  const styleSig = `${widthKey}|${hostEl.className}|${hostEl.getAttribute('style') || ''}`;

  let lineH = 22;
  if (lastMirrorHost !== hostEl || lastMirrorStyleSig !== styleSig) {
    const cs = window.getComputedStyle(hostEl);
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
    mirror.style.textAlign = cs.textAlign;
    lastMirrorHost = hostEl;
    lastMirrorStyleSig = styleSig;
    lineH = parseFloat(cs.lineHeight) || 22;
  } else {
    lineH = parseFloat(mirror.style.lineHeight) || 22;
  }

  textNode.nodeValue = offsetText;

  const mirrorRect = mirror.getBoundingClientRect();
  const probeRect = probe.getBoundingClientRect();
  const scrollX = hostEl.scrollLeft || 0;
  const scrollY = hostEl.scrollTop || 0;
  const relX = probeRect.left - mirrorRect.left - scrollX;
  const resolvedLineH = probeRect.height || lineH;
  const vCenterOffset = isSingleLineInput
    ? Math.max(0, (hostRect.height - mirrorRect.height) / 2)
    : 0;
  const relTop = vCenterOffset + (probeRect.top - mirrorRect.top - scrollY);
  const caretTop = Math.max(hostRect.top, Math.min(hostRect.bottom - 6, hostRect.top + relTop));
  const caretBottom = Math.max(
    caretTop + 12,
    Math.min(hostRect.bottom + 2, caretTop + resolvedLineH)
  );

  return {
    x: Math.max(hostRect.left, Math.min(hostRect.right, hostRect.left + relX)),
    caretTop,
    caretBottom,
    lineHeight: resolvedLineH,
  };
}

export const WriterSpotlightOverlay: React.FC<WriterSpotlightOverlayProps> = ({
  mode,
  paperRef,
  scrollContainerRef,
  focusedBlockId,
  intensity,
  carriageRail,
  lampEnabled = true,
  hasTextSelection = false,
  suppressShadow = false,
}) => {
  // Active whenever Night/Day mode is on OR when Typewriter Slider is enabled in Standard mode
  const active = mode !== 'off' || carriageRail;
  const isDocDark = useIsDarkTheme();
  const isStandardAppDark = mode === 'off' && isDocDark;
  const isNight = mode === 'night';
  const isSliderVisible = carriageRail;
  const isLampEnabled = isNight && lampEnabled;

  const viewportUnderlayRef = useRef<HTMLDivElement>(null);
  const viewportOverlayRef = useRef<HTMLDivElement>(null);
  const fanBeamRef = useRef<HTMLDivElement>(null);
  const ambientBeamRef = useRef<HTMLDivElement>(null);
  const contactGlowRef = useRef<HTMLDivElement>(null);
  const railBarRef = useRef<HTMLDivElement>(null);
  const carriagePuckRef = useRef<HTMLDivElement>(null);
  const strikePinRef = useRef<HTMLDivElement>(null);

  const [hasActiveCaret, setHasActiveCaret] = useState(false);
  const [domHasSelection, setDomHasSelection] = useState(false);
  const selectionSuppressed = Boolean(hasTextSelection || domHasSelection);
  const hasActiveCaretRef = useRef(hasActiveCaret);
  const selectionSuppressedRef = useRef(selectionSuppressed);
  useEffect(() => {
    hasActiveCaretRef.current = hasActiveCaret;
    selectionSuppressedRef.current = selectionSuppressed;
  }, [hasActiveCaret, selectionSuppressed]);
  const isSliderActuallyVisible = isSliderVisible && hasActiveCaret && !selectionSuppressed;
  const isLampBeamActive = isLampEnabled && isSliderActuallyVisible;
  const isKnobLedActive = isLampEnabled && isSliderActuallyVisible;
  const [lampKeepMounted, setLampKeepMounted] = useState(false);
  const [lampBeamVisible, setLampBeamVisible] = useState(false);
  const shouldRenderLamp = isLampBeamActive || lampKeepMounted;
  const maskedBlockElRef = useRef<HTMLElement | null>(null);
  const activeBlockHostRef = useRef<HTMLElement | null>(null);
  const clipBoundsRef = useRef<{ top: number; height: number }>({ top: 0, height: 900 });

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
  const measureRafRef = useRef<number | null>(null);
  const reducedMotionRef = useRef(false);

  const cfg = NIGHT_INTENSITY_CONFIG[intensity];
  const halfFanW = cfg.fanWidth / 2;
  const halfAmbientW = cfg.ambientWidth / 2;
  const halfAmbientH = cfg.ambientHeight / 2;

  useEffect(() => {
    const clearBlockMaskVar = () => {
      if (maskedBlockElRef.current) {
        maskedBlockElRef.current.style.removeProperty('--writer-block-bottom-y');
        maskedBlockElRef.current = null;
      }
    };

    if (!active) {
      clearBlockMaskVar();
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

    const syncViewportBoxBounds = (paperRect: DOMRect) => {
      const scroller = scrollContainerRef?.current;
      const vpTop = scroller ? scroller.getBoundingClientRect().top : 0;
      const vpBottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
      const pad = 48;
      const rawTop = Math.max(0, Math.floor(vpTop - paperRect.top) - pad);
      const rawBottom = Math.min(
        Math.ceil(paperRect.height),
        Math.ceil(vpBottom - paperRect.top) + pad
      );
      const clipTop = Math.min(rawTop, Math.max(0, Math.ceil(paperRect.height) - 160));
      const clipHeight = Math.max(160, rawBottom - clipTop);

      clipBoundsRef.current.top = clipTop;
      clipBoundsRef.current.height = clipHeight;

      const underlay = viewportUnderlayRef.current;
      if (underlay) {
        underlay.style.transform = `translate3d(0px, ${clipTop}px, 0)`;
        underlay.style.height = `${clipHeight}px`;
      }
      const overlay = viewportOverlayRef.current;
      if (overlay) {
        overlay.style.transform = `translate3d(0px, ${clipTop}px, 0)`;
        overlay.style.height = `${clipHeight}px`;
      }
      return clipTop;
    };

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

      const paper = paperRef.current;
      const paperRect = paper?.getBoundingClientRect();
      const clipTop = paperRect ? syncViewportBoxBounds(paperRect) : clipBoundsRef.current.top;

      const snappedX = Math.round(x * 2) / 2;
      const knobTopY = railY - PUCK_HALF_HEIGHT;
      // Lamp origin sits near top edge of the 3D knob (or near caret baseline when slider is off)
      const lampOriginY = carriageRail ? knobTopY + 10 : caretBaselineY + 8;
      // Span full height of the active line from 3D knob top up to active line's top cap edge
      const deltaY = Math.max(
        MIN_PIN_HEIGHT,
        Math.min(MAX_PIN_HEIGHT, knobTopY - caretTopY)
      );

      // Coordinates inside viewport-clipped boxes are offset by clipTop so shaders stay <= viewport size
      const localCaretBaselineY = caretBaselineY - clipTop;
      const localLampOriginY = lampOriginY - clipTop;
      const localRailY = railY - clipTop;

      const overlay = viewportOverlayRef.current;
      if (overlay) {
        overlay.style.setProperty('--lamp-x', `${snappedX}px`);
        overlay.style.setProperty('--lamp-y', `${localLampOriginY}px`);
      }

      if (paper && paperRect) {
        const blockRow = activeBlockHostRef.current?.closest<HTMLElement>('[data-block-id]');
        const blockMaskTarget =
          blockRow?.querySelector<HTMLElement>('[data-writer-block-mask="true"]') || null;
        if (maskedBlockElRef.current && maskedBlockElRef.current !== blockMaskTarget) {
          maskedBlockElRef.current.style.removeProperty('--writer-block-bottom-y');
          maskedBlockElRef.current = null;
        }
        if (
          blockMaskTarget &&
          carriageRail &&
          hasActiveCaretRef.current &&
          !selectionSuppressedRef.current
        ) {
          const contentOffset = blockMaskTarget.getBoundingClientRect().top - paperRect.top;
          blockMaskTarget.style.setProperty(
            '--writer-block-bottom-y',
            `${Math.max(0, caretBaselineY - contentOffset)}px`
          );
          maskedBlockElRef.current = blockMaskTarget;
        } else {
          clearBlockMaskVar();
        }
      }

      if (fan) {
        fan.style.transform = `translate3d(${snappedX - halfFanW}px, ${localLampOriginY - cfg.fanHeight * 0.68}px, 0)`;
      }
      if (ambient) {
        ambient.style.transform = `translate3d(${snappedX - halfAmbientW}px, ${localCaretBaselineY - halfAmbientH * 0.62}px, 0)`;
      }
      if (contact) {
        contact.style.transform = `translate3d(${snappedX - 24}px, ${localCaretBaselineY - 8}px, 0)`;
      }
      if (rail) {
        rail.style.left = `${railLeft}px`;
        rail.style.right = `${railRight}px`;
        rail.style.transform = `translate3d(0px, ${localRailY}px, 0)`;
      }
      if (puck) {
        puck.style.transform = `translate3d(${snappedX - PUCK_HALF_WIDTH}px, ${localRailY}px, 0)`;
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

    const runMeasure = () => {
      measureRafRef.current = null;
      const paper = paperRef.current;
      if (!paper) return;
      const paperRect = paper.getBoundingClientRect();
      if (paperRect.width === 0 || paperRect.height === 0) return;

      syncViewportBoxBounds(paperRect);

      const activeEl = document.activeElement;
      if (!isEditableInPaper(activeEl, paper)) {
        activeBlockHostRef.current = null;
        if (hasActiveCaretRef.current) {
          hasActiveCaretRef.current = false;
          setHasActiveCaret(false);
        }
        setDomHasSelection((prev) => (prev ? false : prev));
        clearBlockMaskVar();
        return;
      }

      if (!hasActiveCaretRef.current) {
        hasActiveCaretRef.current = true;
        setHasActiveCaret(true);
      }

      const nativeSelected =
        (activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement) &&
        (activeEl.selectionStart ?? 0) !== (activeEl.selectionEnd ?? 0);
      const liveSel = window.getSelection();
      const rangeSelected = Boolean(
        liveSel &&
          liveSel.rangeCount > 0 &&
          !liveSel.isCollapsed &&
          paper.contains(liveSel.getRangeAt(0).commonAncestorContainer) &&
          liveSel.toString().length > 0
      );
      const nextDomSelection = nativeSelected || rangeSelected;
      setDomHasSelection((prev) => (prev === nextDomSelection ? prev : nextDomSelection));

      let clientX = 0;
      let clientCaretTopY = 0;
      let clientCaretBottomY = 0;
      let caretLineHeight = 24;
      let activeHostEl: HTMLElement | null = null;
      let resolved = false;

      // 1. Check focused native <input> / <textarea> FIRST (Title, Collapsible Section Heading, Code, Table)
      //    so stale DOM Selection ranges in sibling contentEditable blocks never hijack focus.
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

            // Chrome often returns degenerate/line-1 rects when collapsed inside an element right on/after a <br>;
            // force mirror-span measurement in that case so new soft-broken lines resolve accurately.
            const prevChildBeforeCaret =
              range.startContainer.nodeType === Node.ELEMENT_NODE && range.startOffset > 0
                ? range.startContainer.childNodes[range.startOffset - 1]
                : null;
            const collapsedAtLineBreakBoundary =
              prevChildBeforeCaret instanceof HTMLElement && prevChildBeforeCaret.tagName === 'BR';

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
              !collapsedAtLineBreakBoundary &&
              caretRect.height > 0 &&
              (caretRect.left !== 0 || caretRect.top !== 0) &&
              rectInsideHost
            ) {
              clientX = caretRect.left;
              clientCaretTopY = caretRect.top;
              clientCaretBottomY = caretRect.bottom;
              caretLineHeight = caretRect.height;
              if (activeHostEl) {
                const pills = activeHostEl.querySelectorAll<HTMLElement>('[data-scripty-badge]');
                for (const pill of pills) {
                  const pr = pill.getBoundingClientRect();
                  const verticalOverlap =
                    clientCaretBottomY > pr.top + 2 && clientCaretTopY < pr.bottom - 2;
                  if (verticalOverlap && clientX >= pr.left - 1 && clientX <= pr.right + 1) {
                    const prevIsPill =
                      range.startContainer.nodeType === Node.ELEMENT_NODE &&
                      range.startOffset > 0 &&
                      range.startContainer.childNodes[range.startOffset - 1] === pill;
                    clientX =
                      prevIsPill || clientX >= pr.left + pr.width / 2
                        ? pr.right + 3
                        : pr.left - 2;
                    break;
                  }
                }
              }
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

      activeBlockHostRef.current = activeHostEl;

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

    const scheduleUpdate = () => {
      if (measureRafRef.current !== null) return;
      measureRafRef.current = requestAnimationFrame(runMeasure);
    };

    const handleScrollUpdate = (e: Event) => {
      const target = e.target;
      const paper = paperRef.current;
      if (
        paper &&
        target instanceof Node &&
        target !== document &&
        !paper.contains(target) &&
        !target.contains(paper)
      ) {
        return;
      }
      scheduleUpdate();
    };

    const handlePaperFocusIn = (e: FocusEvent) => {
      const targetEl = (e.target as Element | null) || document.activeElement;
      if (!isEditableInPaper(targetEl, paperRef.current)) {
        setHasActiveCaret(false);
        return;
      }
      setHasActiveCaret(true);
      scheduleUpdate();
    };

    const handlePaperFocusOut = (e: FocusEvent) => {
      const nextTarget = e.relatedTarget as Element | null;
      if (isEditableInPaper(nextTarget, paperRef.current)) return;
      setHasActiveCaret(false);
    };

    const handleWindowBlur = () => setHasActiveCaret(false);
    const handleWindowFocus = () => {
      if (isEditableInPaper(document.activeElement, paperRef.current)) {
        setHasActiveCaret(true);
        scheduleUpdate();
      } else {
        setHasActiveCaret(false);
      }
    };

    const paperEl = paperRef.current;
    if (paperEl) {
      const pRect = paperEl.getBoundingClientRect();
      if (pRect.width > 0 && pRect.height > 0) {
        syncViewportBoxBounds(pRect);
      }
    }
    paperEl?.addEventListener('focusin', handlePaperFocusIn);
    paperEl?.addEventListener('focusout', handlePaperFocusOut);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    if (isEditableInPaper(document.activeElement, paperEl)) {
      hasActiveCaretRef.current = true;
      setHasActiveCaret(true);
      scheduleUpdate();
    } else {
      hasActiveCaretRef.current = false;
      setHasActiveCaret(false);
    }

    document.addEventListener('selectionchange', scheduleUpdate);
    window.addEventListener('keyup', scheduleUpdate, true);
    window.addEventListener('mouseup', scheduleUpdate, true);
    window.addEventListener('input', scheduleUpdate, true);
    window.addEventListener('compositionend', scheduleUpdate, true);
    window.addEventListener('resize', scheduleUpdate);
    const scrollerEl = scrollContainerRef?.current;
    if (scrollerEl) {
      scrollerEl.addEventListener('scroll', scheduleUpdate, { passive: true });
    } else {
      window.addEventListener('scroll', handleScrollUpdate, true);
    }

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
      if (scrollerEl) {
        scrollerEl.removeEventListener('scroll', scheduleUpdate);
      } else {
        window.removeEventListener('scroll', handleScrollUpdate, true);
      }
      if (measureRafRef.current !== null) {
        cancelAnimationFrame(measureRafRef.current);
        measureRafRef.current = null;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      clearBlockMaskVar();
      cleanupReusableMirror();
    };
  }, [
    active,
    carriageRail,
    cfg.fanHeight,
    focusedBlockId,
    halfAmbientH,
    halfAmbientW,
    halfFanW,
    paperRef,
    scrollContainerRef,
  ]);

  // Smoothly fade in when caret & slider are active, then fade out and unmount when idle
  useEffect(() => {
    if (isLampBeamActive) {
      const frame = requestAnimationFrame(() => {
        setLampKeepMounted(true);
        setLampBeamVisible(true);
      });
      return () => cancelAnimationFrame(frame);
    }
    const frame = requestAnimationFrame(() => setLampBeamVisible(false));
    const timer = window.setTimeout(() => {
      setLampKeepMounted(false);
    }, 220);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [isLampBeamActive]);

  useEffect(() => {
    if (!active || !carriageRail || !hasActiveCaret || selectionSuppressed) {
      if (!hasActiveCaret) {
        springRef.current.initialized = false;
      }
      if (maskedBlockElRef.current) {
        maskedBlockElRef.current.style.removeProperty('--writer-block-bottom-y');
        maskedBlockElRef.current = null;
      }
    }
  }, [active, carriageRail, hasActiveCaret, selectionSuppressed]);

  useLayoutEffect(() => {
    const applyClip = (el: HTMLDivElement | null) => {
      if (!el) return;
      el.style.transform = `translate3d(0px, ${clipBoundsRef.current.top}px, 0)`;
      el.style.height = `${clipBoundsRef.current.height}px`;
    };
    applyClip(viewportUnderlayRef.current);
    applyClip(viewportOverlayRef.current);
  }, [shouldRenderLamp, isNight, carriageRail]);

  useEffect(() => {
    if (!shouldRenderLamp) {
      viewportOverlayRef.current?.style.removeProperty('--lamp-x');
      viewportOverlayRef.current?.style.removeProperty('--lamp-y');
    }
  }, [shouldRenderLamp]);

  if (!active) return null;

  // Union of radial torch reach + feathered 20deg-to-160deg upward angular torch arc
  const nightLampCutoutMask = [
    `radial-gradient(ellipse ${cfg.lampRadiusX}px ${cfg.lampRadiusY}px at var(--lamp-x, 50%) calc(var(--lamp-y, 45%) - 24px), rgba(0,0,0,0) 0%, rgba(0,0,0,0.02) 24%, rgba(0,0,0,0.11) 44%, rgba(0,0,0,0.32) 64%, rgba(0,0,0,0.62) 82%, rgba(0,0,0,0.9) 94%, rgba(0,0,0,1) 100%)`,
    buildTorchAngularMask(cfg.coreHalfDeg, cfg.featherDeg, cfg.rearTail),
  ].join(', ');

  return (
    <>
      {/* 1. Viewport-Bounded Torch Warmth Underlay (z-0, bounded to visible scrollport height) */}
      {isNight && shouldRenderLamp && (
        <div
          ref={viewportUnderlayRef}
          aria-hidden="true"
          className={`pointer-events-none select-none absolute top-0 left-0 right-0 z-0 overflow-hidden sq-lg transition-opacity duration-200 motion-reduce:transition-none ${
            lampBeamVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div
            ref={fanBeamRef}
            className="absolute top-0 left-0 will-change-transform mix-blend-soft-light transition-opacity duration-200 motion-reduce:transition-none"
            style={{
              width: `${cfg.fanWidth}px`,
              height: `${cfg.fanHeight}px`,
              opacity: lampBeamVisible ? 0.72 : 0,
              WebkitMaskImage:
                'linear-gradient(to top, rgba(0,0,0,0.06) 0%, rgba(0,0,0,0.72) 24%, rgba(0,0,0,1) 48%)',
              maskImage:
                'linear-gradient(to top, rgba(0,0,0,0.06) 0%, rgba(0,0,0,0.72) 24%, rgba(0,0,0,1) 48%)',
              background: `radial-gradient(ellipse 56% 58% at 50% 66%, rgba(255, 253, 246, ${
                cfg.fanAlpha
              }) 0%, rgba(255, 250, 236, ${cfg.fanAlpha * 0.56}) 34%, rgba(255, 248, 228, ${
                cfg.fanAlpha * 0.18
              }) 64%, rgba(255, 248, 228, 0) 94%)`,
            }}
          />
          <div
            ref={ambientBeamRef}
            className="absolute top-0 left-0 will-change-transform mix-blend-soft-light transition-opacity duration-200"
            style={{
              width: `${cfg.ambientWidth}px`,
              height: `${cfg.ambientHeight}px`,
              opacity: lampBeamVisible ? 0.65 : 0,
              background: `radial-gradient(ellipse 56% 52% at 50% 54%, rgba(255, 252, 242, ${
                cfg.ambientAlpha
              }) 0%, rgba(255, 250, 238, ${cfg.ambientAlpha * 0.42}) 48%, rgba(255, 250, 238, 0) 90%)`,
            }}
          />
          <div
            ref={contactGlowRef}
            className="absolute top-0 left-0 will-change-transform mix-blend-soft-light transition-opacity duration-200"
            style={{
              width: '48px',
              height: '16px',
              opacity: lampBeamVisible ? 0.4 : 0,
              background:
                'radial-gradient(ellipse at center, rgba(255, 255, 250, 0.42) 0%, rgba(255, 255, 250, 0) 100%)',
            }}
          />
        </div>
      )}

      {/* 1b + 2. Viewport-Bounded Overlay Container (Shadow Veil, Corner Vignette & Typewriter Rail/Puck) */}
      {(isNight || carriageRail) && (
        <div
          ref={viewportOverlayRef}
          aria-hidden="true"
          className="pointer-events-none select-none absolute top-0 left-0 right-0 z-[18] overflow-hidden sq-lg"
        >
          {isNight && (
            <>
              <div
                className="pointer-events-none select-none absolute inset-0 transition-opacity duration-200"
                style={{
                  opacity: lampBeamVisible ? 0 : suppressShadow ? 0.16 : 1,
                  backgroundColor: `rgba(18, 15, 13, ${cfg.veilAlpha})`,
                }}
              />
              {shouldRenderLamp && (
                <div
                  className="pointer-events-none select-none absolute inset-0 transition-opacity duration-200"
                  style={{
                    opacity: lampBeamVisible ? (suppressShadow ? 0.16 : 1) : 0,
                    backgroundColor: `rgba(18, 15, 13, ${cfg.veilAlpha})`,
                    WebkitMaskImage: nightLampCutoutMask,
                    maskImage: nightLampCutoutMask,
                    WebkitMaskComposite: 'source-over',
                    maskComposite: 'add',
                  }}
                />
              )}
              <div
                className="pointer-events-none select-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(ellipse 96% 92% at 50% 48%, rgba(14, 12, 12, 0) 68%, rgba(14, 12, 12, 0.38) 89%, rgba(14, 12, 12, 0.68) 100%)',
                }}
              />
            </>
          )}

          {carriageRail && (
            <div
              className={`pointer-events-none select-none absolute inset-0 z-20 transition-opacity duration-200 motion-reduce:transition-none ${
                isSliderActuallyVisible ? 'opacity-100' : 'opacity-0'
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
                <span
                  className="w-2 h-2.5 rounded-[3px] -ml-0.5 shrink-0 border border-black/25"
                  style={{
                    background: 'linear-gradient(180deg, #4D3F37 0%, #261E19 100%)',
                  }}
                />
                <span
                  className="flex-1 h-full rounded-full"
                  style={{
                    background: isStandardAppDark
                      ? 'linear-gradient(180deg, #6E5B50 0%, #3E312B 44%, #261E1A 84%, #382C26 100%)'
                      : 'linear-gradient(180deg, #56463D 0%, #2D231E 44%, #140F0D 84%, #241C18 100%)',
                    boxShadow: isStandardAppDark
                      ? 'inset 0 1px 0 rgba(243, 230, 213, 0.34), 0 2px 6px rgba(0, 0, 0, 0.5)'
                      : 'inset 0 1px 0 rgba(255, 252, 245, 0.22), 0 2px 4px rgba(24, 18, 14, 0.2)',
                  }}
                />
                <span
                  className="w-2 h-2.5 rounded-[3px] -mr-0.5 shrink-0 border border-black/25"
                  style={{
                    background: 'linear-gradient(180deg, #4D3F37 0%, #261E19 100%)',
                  }}
                />
              </div>

              {/* Carriage Assembly Positioned on Thin Rail Centerline */}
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
                  <span
                    className={`w-[2px] flex-1 rounded-t-full ${
                      isStandardAppDark
                        ? 'bg-gradient-to-b from-[#E87A88] via-[#F2EAE0] to-[#C4B9AC]'
                        : 'bg-gradient-to-b from-[#800020] via-[#241B16] to-[#3A2D25]'
                    }`}
                  />
                  <span
                    className={`w-[6px] h-[2px] rounded-t-[1.5px] shrink-0 ${
                      isStandardAppDark ? 'bg-[#C4B9AC]' : 'bg-[#3A2D25]'
                    }`}
                  />
                  <span
                    className={`w-[10px] h-[1.5px] rounded-t-[2px] shrink-0 ${
                      isStandardAppDark ? 'bg-[#968B7F]' : 'bg-[#261E19]'
                    }`}
                  />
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
                    border: '1px solid rgba(132, 102, 66, 0.34)',
                    boxShadow:
                      '0 7px 14px rgba(24, 18, 14, 0.24), 0 2px 4px rgba(24, 18, 14, 0.16), inset 0 1.5px 0 rgba(255, 255, 255, 0.9), inset 0 -2.5px 4px rgba(138, 108, 72, 0.26), inset 2px 0 3px rgba(255, 255, 255, 0.45), inset -2px 0 3px rgba(138, 108, 72, 0.16)',
                  }}
                >
                  <span
                    className={`w-[5.5px] h-[5.5px] rounded-full bg-gradient-to-b from-[#D45060] to-[#800020] ${
                      isKnobLedActive
                        ? 'writer-knob-led-blink'
                        : 'shadow-[inset_0_1px_1px_rgba(0,0,0,0.35),0_0.5px_0_rgba(255,255,255,0.65)]'
                    }`}
                  />
                  <span className="w-[5.5px] h-[5.5px] rounded-full bg-gradient-to-b from-[#6E645C] to-[#8C8278] opacity-75 shadow-[inset_0_1px_1px_rgba(0,0,0,0.3),0_0.5px_0_rgba(255,255,255,0.55)]" />
                  <span className="w-[5.5px] h-[5.5px] rounded-full bg-gradient-to-b from-[#827870] to-[#9E948A] opacity-65 shadow-[inset_0_1px_1px_rgba(0,0,0,0.25),0_0.5px_0_rgba(255,255,255,0.55)]" />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
};
