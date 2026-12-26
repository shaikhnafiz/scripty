import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { type AnchorRect, computeApplePopoverPosition } from '../utils/popoverPosition';
import { Tooltip } from './Tooltip';

export interface AppleColorPickerPanelProps {
  target: 'text' | 'highlight';
  value?: string;
  onChangeColor: (hex: string | undefined) => void;
  onClose: () => void;
  darkMode?: boolean;
  title?: string;
  curatedColors?: string[];
  hideReset?: boolean;
  className?: string;
  listenEscape?: boolean;
}

interface AppleColorPickerPopoverProps {
  anchor: AnchorRect;
  target: 'text' | 'highlight';
  value?: string;
  onChangeColor: (hex: string | undefined) => void;
  onClose: () => void;
  portalRef?: React.RefObject<HTMLDivElement | null>;
  darkMode?: boolean;
  title?: string;
  curatedColors?: string[];
  hideReset?: boolean;
  zIndex?: number;
}

const CURATED_TEXT_SWATCHES = [
  '#1D1D1F',
  '#800020',
  '#D45060',
  '#5A3E36',
  '#007AFF',
  '#5856D6',
  '#248A3D',
  '#6E6E73',
];

const CURATED_HIGHLIGHT_SWATCHES = [
  '#FCE7F3',
  '#F3E6D5',
  '#FFF2CC',
  '#FDE2E4',
  '#DBEAFE',
  '#DCFCE7',
  '#EDE9FE',
  '#FFE8D6',
];

function normalizeHex(input: string): string | null {
  const raw = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const [, r, g, b] = raw;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const norm = normalizeHex(hex) || '#800020';
  const r = Number.parseInt(norm.slice(1, 3), 16) / 255;
  const g = Number.parseInt(norm.slice(3, 5), 16) / 255;
  const b = Number.parseInt(norm.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h, s, v };
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;

  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Shared HSV + Hue + Curated Swatches + Hex color studio panel used both in
 * floating popovers and docked side-by-side drawers.
 */
export const AppleColorPickerPanel: React.FC<AppleColorPickerPanelProps> = ({
  target,
  value,
  onChangeColor,
  onClose,
  darkMode,
  title,
  curatedColors,
  hideReset = false,
  className = '',
  listenEscape = true,
}) => {
  const fallbackHex = target === 'text' ? '#800020' : '#FCE7F3';
  const initialHex = normalizeHex(value || '') || fallbackHex;

  const [hsv, setHsv] = useState<{ h: number; s: number; v: number }>(() =>
    hexToHsv(initialHex)
  );
  const [hexDraft, setHexDraft] = useState<string>(initialHex);

  const svPadRef = useRef<HTMLDivElement>(null);
  const hueBarRef = useRef<HTMLDivElement>(null);
  const hsvRef = useRef(hsv);
  const activeHex = hsvToHex(hsv.h, hsv.s, hsv.v);
  const activeHexRef = useRef(activeHex);

  useEffect(() => {
    hsvRef.current = hsv;
    activeHexRef.current = activeHex;
  }, [hsv, activeHex]);

  useEffect(() => {
    const norm = normalizeHex(value || '');
    if (norm && norm !== activeHexRef.current) {
      const next = hexToHsv(norm);
      hsvRef.current = next;
      activeHexRef.current = norm;
      setHsv(next);
      setHexDraft(norm);
    }
  }, [value]);

  useEffect(() => {
    if (!listenEscape) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [listenEscape, onClose]);

  const commitHsv = (next: { h: number; s: number; v: number }) => {
    hsvRef.current = next;
    setHsv(next);
    const hex = hsvToHex(next.h, next.s, next.v);
    activeHexRef.current = hex;
    setHexDraft(hex);
    onChangeColor(hex);
  };

  const handleSvPointer = (clientX: number, clientY: number) => {
    const el = svPadRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    commitHsv({ ...hsvRef.current, s, v });
  };

  const startSvDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    handleSvPointer(e.clientX, e.clientY);

    const onMove = (ev: PointerEvent) => handleSvPointer(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleHuePointer = (clientX: number) => {
    const el = hueBarRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    commitHsv({ ...hsvRef.current, h: Math.round(ratio * 359) });
  };

  const startHueDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    handleHuePointer(e.clientX);

    const onMove = (ev: PointerEvent) => handleHuePointer(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const curatedSwatches =
    curatedColors && curatedColors.length > 0
      ? curatedColors
      : target === 'text'
        ? CURATED_TEXT_SWATCHES
        : CURATED_HIGHLIGHT_SWATCHES;

  return (
    <div
      data-panel-dark={darkMode ? 'true' : undefined}
      className={`app-ui-font space-y-3.5 select-none ${className}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-[14px] font-semibold text-[var(--sc-text)]">
          {title || (target === 'text' ? 'Text Color' : 'Highlight Fill')}
        </span>
        <div className="flex items-center gap-2">
          {!hideReset && (
            <button
              type="button"
              onClick={() => {
                onChangeColor(undefined);
                onClose();
              }}
              className="text-[13px] font-medium text-[var(--sc-accent-soft)] hover:text-[var(--sc-accent)] transition-colors"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close color picker"
            className="p-1 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Custom 2D Saturation / Brightness Canvas */}
      <div
        ref={svPadRef}
        onPointerDown={startSvDrag}
        className="relative w-full h-36 rounded-[12px] overflow-hidden cursor-crosshair ring-1 ring-inset ring-black/15 dark:ring-white/15 touch-none"
        style={{
          backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
          backgroundImage:
            'linear-gradient(to top, #000000, transparent), linear-gradient(to right, #FFFFFF, transparent)',
        }}
      >
        <span
          className="absolute w-4 h-4 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_2px_6px_rgba(0,0,0,0.35)] -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            backgroundColor: activeHex,
          }}
        />
      </div>

      {/* Custom Hue Bar */}
      <div
        ref={hueBarRef}
        onPointerDown={startHueDrag}
        className="relative w-full h-3.5 rounded-full cursor-ew-resize ring-1 ring-inset ring-black/15 dark:ring-white/15 touch-none"
        style={{
          background:
            'linear-gradient(to right, #FF0000 0%, #FFFF00 17%, #00FF00 33%, #00FFFF 50%, #0000FF 67%, #FF00FF 83%, #FF0000 100%)',
        }}
      >
        <span
          className="absolute top-1/2 w-4 h-4 rounded-full bg-white border border-black/25 shadow-[0_1px_4px_rgba(0,0,0,0.38)] -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style={{ left: `clamp(8px, ${(hsv.h / 359) * 100}%, calc(100% - 8px))` }}
        />
      </div>

      {/* Curated Brand-Aligned Swatches */}
      <div>
        <div className="text-[13px] font-medium text-[var(--sc-muted)] mb-2">Curated</div>
        <div className="grid grid-cols-8 gap-1.5 px-0.5 py-0.5">
          {curatedSwatches.map((hex) => {
            const active = activeHex === hex;
            return (
              <Tooltip key={hex} content={hex} side="top">
                <button
                  type="button"
                  aria-label={`Color ${hex}`}
                  aria-pressed={active}
                  onClick={() => {
                    const next = hexToHsv(hex);
                    hsvRef.current = next;
                    setHsv(next);
                    activeHexRef.current = hex;
                    setHexDraft(hex);
                    onChangeColor(hex);
                  }}
                  className={`w-6 h-6 rounded-[7px] transition-transform ${
                    active
                      ? 'ring-2 ring-[var(--sc-accent)] ring-offset-2 ring-offset-[var(--sc-surface)]'
                      : 'ring-1 ring-inset ring-black/15 dark:ring-white/15 hover:scale-105'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              </Tooltip>
            );
          })}
        </div>
      </div>

      {/* Hex Input + Preview + Done */}
      <div className="flex items-center gap-2 pt-1">
        <span
          className="w-9 h-9 rounded-[10px] border border-[var(--sc-border-neutral)] shrink-0 shadow-2xs"
          style={{ backgroundColor: activeHex }}
        />
        <input
          type="text"
          value={hexDraft}
          onChange={(e) => {
            const raw = e.target.value;
            setHexDraft(raw);
            const norm = normalizeHex(raw);
            if (norm) {
              const next = hexToHsv(norm);
              hsvRef.current = next;
              setHsv(next);
              activeHexRef.current = norm;
              onChangeColor(norm);
            }
          }}
          placeholder="#800020"
          aria-label="Hex color code"
          className="flex-1 min-w-0 h-9 px-3 rounded-[10px] bg-[var(--sc-inset)]/55 border border-[var(--sc-border-neutral)] font-mono text-[14px] uppercase text-[var(--sc-text)] outline-none focus:bg-[var(--sc-surface)] focus:border-[var(--sc-accent)] focus:ring-2 focus:ring-[var(--sc-accent-soft)]/25"
        />
        <button
          type="button"
          onClick={onClose}
          className="h-9 px-3.5 rounded-[10px] bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors shrink-0"
        >
          Done
        </button>
      </div>
    </div>
  );
};

export const AppleColorPickerPopover: React.FC<AppleColorPickerPopoverProps> = ({
  anchor,
  target,
  value,
  onChangeColor,
  onClose,
  portalRef,
  darkMode,
  title,
  curatedColors,
  hideReset = false,
  zIndex = 9999,
}) => {
  const localRef = useRef<HTMLDivElement>(null);

  const setCombinedRef = (node: HTMLDivElement | null) => {
    localRef.current = node;
    if (portalRef) {
      portalRef.current = node;
    }
  };

  const pos = computeApplePopoverPosition(anchor, 288, 360, { align: 'right', offset: 8 });

  return createPortal(
    <div
      ref={setCombinedRef}
      data-inspector-portal="true"
      data-panel-dark={darkMode ? 'true' : undefined}
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        maxHeight: pos.maxHeight,
        zIndex,
      }}
      className="app-ui-font w-[288px] rounded-[16px] bg-[var(--sc-surface)] backdrop-blur-2xl border border-[var(--sc-border-strong)] shadow-[0_14px_40px_rgba(0,0,0,0.28)] p-4 animate-apple-popover overflow-y-auto"
    >
      <AppleColorPickerPanel
        target={target}
        value={value}
        onChangeColor={onChangeColor}
        onClose={onClose}
        darkMode={darkMode}
        title={title}
        curatedColors={curatedColors}
        hideReset={hideReset}
      />
    </div>,
    document.body
  );
};
