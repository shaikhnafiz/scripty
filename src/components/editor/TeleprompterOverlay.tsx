import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ScrollText,
  SquareStack,
  X,
} from 'lucide-react';
import type { ScriptBadge, ScriptBlock } from '../../types/scripty';
import { getBadgeVisualStyle } from '../../utils/badges';
import { getBlockListItems, isListBlockType } from '../../utils/listBlocks';
import { getBlockHtml } from '../../utils/richText';

interface TeleprompterOverlayProps {
  title: string;
  blocks: ScriptBlock[];
  initialBlockId: string | null;
  allBadges: ScriptBadge[];
  wpm: number;
  isDark: boolean;
  fontStack: string;
  onExit: (lastBlockId: string | null) => void;
}

type TeleprompterSegment =
  | { kind: 'text'; text: string }
  | { kind: 'badge'; badgeId: string; label: string }
  | { kind: 'break' };

function isTeleprompterReadableBlock(block: ScriptBlock): boolean {
  if (block.type === 'infotable' || block.type === 'divider') return false;
  if (block.type === 'image' && !block.imageCaption?.trim()) return false;
  const text =
    (block.label || '') +
    (block.content || '') +
    (block.videoCaption || '') +
    (block.audioTitle || '');
  return (
    text.trim().length > 0 ||
    (block.tableData && block.tableData.length > 0) ||
    Boolean(block.badges?.length) ||
    Boolean(block.htmlContent?.includes('data-scripty-badge'))
  );
}

function parseBlockSegments(block: ScriptBlock): TeleprompterSegment[] {
  if (block.type === 'toggle') {
    const head = block.label?.trim();
    const bodySegments = parseInlineSegments(block.content, block.htmlContent);
    if (head && bodySegments.length > 0) {
      return [{ kind: 'text', text: head }, { kind: 'break' }, ...bodySegments];
    }
    return head ? [{ kind: 'text', text: head }] : bodySegments;
  }
  if (block.type === 'table' && block.tableData) {
    const txt = block.tableData
      .map((r) => r.filter(Boolean).join(' · '))
      .filter(Boolean)
      .join('\n');
    return txt ? [{ kind: 'text', text: txt }] : [];
  }
  if (block.type === 'image') {
    const c = block.imageCaption?.trim() || '';
    return c ? [{ kind: 'text', text: c }] : [];
  }
  if (block.type === 'audio') {
    const t = block.audioTitle?.trim() || '';
    return t ? [{ kind: 'text', text: t }] : [];
  }
  if (block.type === 'video') {
    const v = block.videoCaption?.trim() || block.videoUrl || '';
    return v ? [{ kind: 'text', text: v }] : [];
  }
  if (isListBlockType(block.type)) {
    const items = getBlockListItems(block);
    const out: TeleprompterSegment[] = [];
    items.forEach((item, idx) => {
      if (idx > 0) out.push({ kind: 'break' });
      const prefix =
        block.type === 'numbered-list'
          ? `${idx + 1}. `
          : block.type === 'todo'
            ? item.checked
              ? '[x] '
              : '[ ] '
            : '• ';
      out.push({ kind: 'text', text: prefix });
      out.push(...parseInlineSegments(item.content, item.htmlContent));
    });
    return out;
  }
  return parseInlineSegments(block.content, block.htmlContent);
}

function parseInlineSegments(content: string, htmlContent?: string): TeleprompterSegment[] {
  if (!htmlContent || typeof document === 'undefined') {
    return content ? [{ kind: 'text', text: content }] : [];
  }
  const container = document.createElement('div');
  container.innerHTML = getBlockHtml(content, htmlContent);
  const out: TeleprompterSegment[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent || '').replace(/\u00A0/g, ' ');
      if (txt) out.push({ kind: 'text', text: txt });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.tagName.toUpperCase() === 'BR') {
      if (!el.hasAttribute('data-caret-sentinel')) out.push({ kind: 'break' });
      return;
    }
    if (el.hasAttribute('data-scripty-badge')) {
      const badgeId = el.getAttribute('data-scripty-badge') || '';
      const label = (el.getAttribute('data-badge-label') || el.textContent || '').trim();
      if (label) out.push({ kind: 'badge', badgeId, label });
      return;
    }
    for (const child of Array.from(el.childNodes)) walk(child);
  };

  for (const child of Array.from(container.childNodes)) walk(child);
  return out;
}

export const TeleprompterOverlay: React.FC<TeleprompterOverlayProps> = ({
  title,
  blocks,
  initialBlockId,
  allBadges,
  wpm,
  isDark,
  fontStack,
  onExit,
}) => {
  const cueBlocks = useMemo(() => {
    const filtered = blocks.filter(isTeleprompterReadableBlock);
    return filtered.length > 0 ? filtered : blocks.filter((b) => b.type !== 'infotable');
  }, [blocks]);

  const badgeById = useMemo(() => {
    const map = new Map<string, ScriptBadge>();
    for (const b of allBadges) map.set(b.id, b);
    return map;
  }, [allBadges]);

  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    if (!initialBlockId) return 0;
    const found = cueBlocks.findIndex((b) => b.id === initialBlockId);
    return found >= 0 ? found : 0;
  });
  const [viewMode, setViewMode] = useState<'cue' | 'scroll'>('cue');
  // Playing only applies to Scroll mode; Cue mode is strictly a manual stepper
  const [playing, setPlaying] = useState(false);
  const [fontSizePx, setFontSizePx] = useState<number>(35);
  const [speedMult, setSpeedMult] = useState<number>(1);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollTrackRef = useRef<HTMLDivElement>(null);
  const floatScrollTopRef = useRef<number>(0);
  const touchStartYRef = useRef<number | null>(null);
  const speedMultRef = useRef<number>(speedMult);
  const wpmRef = useRef<number>(wpm);
  useEffect(() => {
    speedMultRef.current = speedMult;
  }, [speedMult]);
  useEffect(() => {
    wpmRef.current = wpm;
  }, [wpm]);

  const applyGpuScrollOffset = useCallback((rawOffset: number) => {
    const stage = scrollContainerRef.current;
    const track = scrollTrackRef.current;
    if (!stage || !track) return 0;
    const maxOffset = Math.max(0, track.scrollHeight - stage.clientHeight);
    const clamped = Math.max(0, Math.min(maxOffset, rawOffset));
    floatScrollTopRef.current = clamped;
    track.style.transform = `translate3d(0, ${(-clamped).toFixed(3)}px, 0)`;
    stage.setAttribute('data-scroll-y', clamped.toFixed(2));
    return clamped;
  }, []);

  const formatSpeedMultiplier = (val: number) => {
    const fixed = val.toFixed(2);
    if (fixed.endsWith('00')) return `${val.toFixed(1)}x`;
    if (fixed.endsWith('0')) return `${val.toFixed(1)}x`;
    return `${fixed}x`;
  };

  const isDesktopApp = Boolean(
    typeof window !== 'undefined' && window.scriptyDesktop?.isDesktop
  );

  const safeIndex = cueBlocks.length === 0 ? 0 : Math.min(currentIndex, cueBlocks.length - 1);
  const activeBlock = cueBlocks[safeIndex] ?? null;

  const goToIndex = useCallback(
    (nextIdx: number) => {
      if (cueBlocks.length === 0) return;
      const clamped = Math.max(0, Math.min(cueBlocks.length - 1, nextIdx));
      setCurrentIndex(clamped);
    },
    [cueBlocks.length]
  );

  const handleExit = useCallback(() => {
    setPlaying(false);
    onExit(cueBlocks[safeIndex]?.id ?? initialBlockId);
  }, [cueBlocks, initialBlockId, onExit, safeIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleExit();
        return;
      }
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (viewMode === 'scroll') {
          setPlaying((p) => !p);
        }
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        if (viewMode === 'cue') {
          goToIndex(safeIndex + 1);
        } else {
          applyGpuScrollOffset(floatScrollTopRef.current + 120);
        }
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (viewMode === 'cue') {
          goToIndex(safeIndex - 1);
        } else {
          applyGpuScrollOffset(floatScrollTopRef.current - 120);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [applyGpuScrollOffset, goToIndex, handleExit, safeIndex, viewMode]);

  useEffect(() => {
    if (viewMode === 'scroll') {
      applyGpuScrollOffset(floatScrollTopRef.current);
    }
  }, [applyGpuScrollOffset, fontSizePx, viewMode]);

  useEffect(() => {
    if (!playing || viewMode !== 'scroll') return;
    const stage = scrollContainerRef.current;
    const track = scrollTrackRef.current;
    if (!stage || !track) return;
    let lastTime = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const pxPerSec = (wpmRef.current / 145) * 54 * speedMultRef.current;
      const maxOffset = Math.max(0, track.scrollHeight - stage.clientHeight);
      const nextOffset = Math.min(maxOffset, floatScrollTopRef.current + pxPerSec * dt);
      applyGpuScrollOffset(nextOffset);
      if (maxOffset > 0 && nextOffset >= maxOffset - 0.5) {
        setPlaying(false);
        return;
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [applyGpuScrollOffset, playing, viewMode]);

  const renderBadgePill = (badgeId: string, label: string, key: string, subtle = false) => {
    const resolved = badgeById.get(badgeId);
    const style = getBadgeVisualStyle(resolved?.color || 'rose', isDark);
    return (
      <span
        key={key}
        className={`app-ui-font inline-flex items-center gap-1.5 px-2.5 py-0.5 mx-1 sq-xs text-[0.5em] font-semibold tracking-wide border align-middle ${
          subtle ? 'opacity-65' : ''
        }`}
        style={{
          backgroundColor: style.bg,
          borderColor: style.border,
          color: style.text,
        }}
      >
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: style.dot }}
        />
        <span>{resolved?.label || label}</span>
      </span>
    );
  };

  const renderBlockContent = (block: ScriptBlock, subtle = false) => {
    const segments = parseBlockSegments(block);
    const legacyBadges = (block.badges || [])
      .map((id) => badgeById.get(id))
      .filter((b): b is ScriptBadge => Boolean(b));

    return (
      <>
        {legacyBadges.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {legacyBadges.map((b) => renderBadgePill(b.id, b.label, `leg-${b.id}`, subtle))}
          </div>
        )}
        <span>
          {segments.map((seg, i) => {
            if (seg.kind === 'break') return <br key={`br-${i}`} />;
            if (seg.kind === 'badge') {
              return renderBadgePill(seg.badgeId, seg.label, `bdg-${i}`, subtle);
            }
            return <React.Fragment key={`txt-${i}`}>{seg.text}</React.Fragment>;
          })}
        </span>
      </>
    );
  };

  const prevBlock = safeIndex > 0 ? cueBlocks[safeIndex - 1] : null;
  const nextBlock = safeIndex < cueBlocks.length - 1 ? cueBlocks[safeIndex + 1] : null;

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Teleprompter Cue Mode"
      data-panel-dark={isDark ? 'true' : undefined}
      className={`fixed inset-0 z-[90] flex flex-col transition-colors duration-200 window-no-drag ${
        isDark ? 'bg-[#120F0E] text-[#F5EFE6]' : 'bg-[#FFF9F2] text-[#1D1D1F]'
      }`}
    >
      {/* Reserve top 36px Electron titleBarOverlay drag strip so native -/□/× controls never overlap toolbar */}
      {isDesktopApp && (
        <div
          aria-hidden="true"
          data-teleprompter-title-clearance="true"
          className={`h-[36px] w-full shrink-0 window-drag-region ${
            isDark ? 'bg-[#181312]' : 'bg-[#FFFDF9]'
          }`}
        />
      )}

      {/* Interactive Control Bar (explicit z-30 and window-no-drag) */}
      <header
        data-teleprompter-header="true"
        className={`relative z-30 window-no-drag app-ui-font px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3 transition-opacity duration-200 ${
          viewMode === 'scroll' && playing
            ? 'opacity-50 hover:opacity-100 focus-within:opacity-100'
            : 'opacity-100'
        } ${
          isDark ? 'bg-[#181312]/95 border-white/[0.08]' : 'bg-[#FFFDF9]/95 border-[#E6DDD0]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 window-no-drag">
          {viewMode === 'scroll' ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.currentTarget.blur();
                setPlaying((p) => !p);
              }}
              aria-label={playing ? 'Pause scrolling (Space)' : 'Play scrolling (Space)'}
              className="inline-flex items-center gap-2 h-9 px-3.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[13.5px] font-semibold transition-colors shrink-0 cursor-pointer"
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{playing ? 'Playing' : 'Paused'}</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                disabled={safeIndex <= 0}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.currentTarget.blur();
                  goToIndex(safeIndex - 1);
                }}
                aria-label="Previous block"
                className="inline-flex items-center gap-1 h-9 px-3 sq-sm bg-[var(--sc-inset)]/80 hover:bg-[var(--sc-inset)] disabled:opacity-35 text-[var(--sc-text)] text-[13px] font-medium transition-colors cursor-pointer disabled:cursor-default"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                disabled={safeIndex >= cueBlocks.length - 1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.currentTarget.blur();
                  goToIndex(safeIndex + 1);
                }}
                aria-label="Next block"
                className="inline-flex items-center gap-1 h-9 px-3 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] disabled:opacity-35 text-white text-[13px] font-semibold transition-colors cursor-pointer disabled:cursor-default"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <span
            data-teleprompter-counter="true"
            className="text-[13.5px] font-medium text-[var(--sc-muted)] tabular-nums shrink-0"
          >
            {cueBlocks.length === 0 ? '0 / 0' : `${safeIndex + 1} / ${cueBlocks.length}`}
          </span>

          {title && (
            <span className="hidden lg:inline text-[13.5px] text-[var(--sc-muted-soft)] truncate max-w-[240px]">
              · {title}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 window-no-drag">
          {/* Cue (Manual Stepper) vs Scroll (Classic Prompter) mode switcher */}
          <div
            role="radiogroup"
            aria-label="Teleprompter display mode"
            className="inline-flex items-center p-0.5 sq-sm bg-[var(--sc-inset)]/80 border border-[var(--sc-border-neutral)]"
          >
            <button
              type="button"
              role="radio"
              aria-checked={viewMode === 'cue'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.currentTarget.blur();
                setPlaying(false);
                setViewMode('cue');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[12.5px] font-medium transition-colors cursor-pointer ${
                viewMode === 'cue'
                  ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-2xs'
                  : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
              }`}
            >
              <SquareStack className="w-3.5 h-3.5" />
              <span>Cue</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={viewMode === 'scroll'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.currentTarget.blur();
                setPlaying(false);
                setViewMode('scroll');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[12.5px] font-medium transition-colors cursor-pointer ${
                viewMode === 'scroll'
                  ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-2xs'
                  : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
              }`}
            >
              <ScrollText className="w-3.5 h-3.5" />
              <span>Scroll</span>
            </button>
          </div>

          {/* Font size stepper */}
          <div className="inline-flex items-center gap-1 px-1.5 py-1 sq-sm bg-[var(--sc-inset)]/65 border border-[var(--sc-border-neutral)]">
            <button
              type="button"
              aria-label="Decrease teleprompter font size"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.currentTarget.blur();
                setFontSizePx((s) => Math.max(23, s - 3));
              }}
              className="p-1 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)] cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span
              data-teleprompter-fontsize="true"
              className="text-[12.5px] font-medium text-[var(--sc-text-secondary)] tabular-nums w-10 text-center"
            >
              {fontSizePx}px
            </span>
            <button
              type="button"
              aria-label="Increase teleprompter font size"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.currentTarget.blur();
                setFontSizePx((s) => Math.min(59, s + 3));
              }}
              className="p-1 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Continuous Speed Slider (0.2x–2.50x GPU sub-pixel smooth drag + quick 1.0x reset) */}
          {viewMode === 'scroll' && (
            <div className="inline-flex items-center gap-2 px-2.5 py-1 sq-sm bg-[var(--sc-inset)]/65 border border-[var(--sc-border-neutral)]">
              <span className="text-[11.5px] font-medium text-[var(--sc-muted)] select-none">
                Speed
              </span>
              <input
                type="range"
                aria-label="Teleprompter scroll speed"
                min={0.2}
                max={2.5}
                step={0.05}
                value={speedMult}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value);
                  if (Number.isFinite(val)) setSpeedMult(val);
                }}
                onMouseUp={(e) => e.currentTarget.blur()}
                className="w-28 h-1.5 accent-[var(--sc-accent)] cursor-pointer"
              />
              <span
                data-teleprompter-speed-readout="true"
                className="text-[12.5px] font-semibold text-[var(--sc-accent)] tabular-nums w-12 text-right"
              >
                {formatSpeedMultiplier(speedMult)}
              </span>
              {Math.abs(speedMult - 1) > 0.01 && (
                <button
                  type="button"
                  title="Reset speed to 1.0x"
                  aria-label="Reset teleprompter speed to 1.0x"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setSpeedMult(1);
                  }}
                  className="p-1 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-accent)] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.currentTarget.blur();
              handleExit();
            }}
            aria-label="Exit Teleprompter"
            className="inline-flex items-center gap-1.5 h-9 px-3 sq-sm bg-[var(--sc-inset)]/75 hover:bg-[var(--sc-inset)] text-[var(--sc-text)] text-[13.5px] font-medium transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Exit</span>
          </button>
        </div>
      </header>

      {/* Main Reading Stage */}
      {viewMode === 'cue' ? (
        <div className="flex-1 flex flex-col items-center justify-center px-6 sm:px-14 py-8 overflow-y-auto">
          <div className="w-full max-w-3xl space-y-8" style={{ fontFamily: fontStack }}>
            {prevBlock && (
              <div
                onClick={() => goToIndex(safeIndex - 1)}
                className="cursor-pointer opacity-25 hover:opacity-50 transition-opacity line-clamp-2 text-[17px] leading-relaxed select-none"
              >
                {renderBlockContent(prevBlock, true)}
              </div>
            )}

            {activeBlock ? (
              <div
                data-teleprompter-active="true"
                className="whitespace-pre-wrap break-words font-medium leading-[1.42] tracking-[-0.01em]"
                style={{ fontSize: `${fontSizePx}px` }}
              >
                {renderBlockContent(activeBlock)}
              </div>
            ) : (
              <div className="text-center text-[18px] text-[var(--sc-muted)]">
                No script blocks to read yet.
              </div>
            )}

            {nextBlock && (
              <div
                onClick={() => goToIndex(safeIndex + 1)}
                className="cursor-pointer opacity-25 hover:opacity-50 transition-opacity line-clamp-2 text-[18px] leading-relaxed select-none"
              >
                {renderBlockContent(nextBlock, true)}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="relative flex-1 overflow-hidden">
          {/* Top Smooth Progressive Gradient Blur (zero hard box seam; feathers smoothly into focal zone) */}
          <div
            aria-hidden="true"
            data-teleprompter-edge="top"
            style={{
              WebkitMaskImage:
                'linear-gradient(to bottom, #000 0%, rgba(0,0,0,0.65) 40%, transparent 100%)',
              maskImage:
                'linear-gradient(to bottom, #000 0%, rgba(0,0,0,0.65) 40%, transparent 100%)',
            }}
            className={`pointer-events-none absolute top-0 inset-x-0 h-36 sm:h-44 z-20 backdrop-blur-[3px] ${
              isDark
                ? 'bg-gradient-to-b from-[#120F0E]/92 via-[#120F0E]/55 to-transparent'
                : 'bg-gradient-to-b from-[#FFF9F2]/92 via-[#FFF9F2]/55 to-transparent'
            }`}
          />

          {/* Expanded Broadcast Focal Reading Band (comfortably frames 3-5 active lines) */}
          <div
            aria-hidden="true"
            data-teleprompter-focal-band="true"
            className={`pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[236px] sm:h-[264px] border-y z-10 ${
              isDark
                ? 'bg-white/[0.02] border-white/[0.065]'
                : 'bg-[#800020]/[0.024] border-[#800020]/[0.075]'
            }`}
          />

          {/* Bottom Smooth Progressive Gradient Blur (zero hard box seam; upcoming lines stay softly cued) */}
          <div
            aria-hidden="true"
            data-teleprompter-edge="bottom"
            style={{
              WebkitMaskImage:
                'linear-gradient(to top, #000 0%, rgba(0,0,0,0.65) 40%, transparent 100%)',
              maskImage:
                'linear-gradient(to top, #000 0%, rgba(0,0,0,0.65) 40%, transparent 100%)',
            }}
            className={`pointer-events-none absolute bottom-0 inset-x-0 h-36 sm:h-44 z-20 backdrop-blur-[3px] ${
              isDark
                ? 'bg-gradient-to-t from-[#120F0E]/92 via-[#120F0E]/55 to-transparent'
                : 'bg-gradient-to-t from-[#FFF9F2]/92 via-[#FFF9F2]/55 to-transparent'
            }`}
          />

          <div
            ref={scrollContainerRef}
            onWheel={(e) => {
              applyGpuScrollOffset(floatScrollTopRef.current + e.deltaY);
            }}
            onTouchStart={(e) => {
              touchStartYRef.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchMove={(e) => {
              const curY = e.touches[0]?.clientY;
              if (curY !== undefined && touchStartYRef.current !== null) {
                const dy = touchStartYRef.current - curY;
                touchStartYRef.current = curY;
                applyGpuScrollOffset(floatScrollTopRef.current + dy);
              }
            }}
            onTouchEnd={() => {
              touchStartYRef.current = null;
            }}
            data-teleprompter-scroll-container="true"
            data-scroll-y="0.00"
            className="h-full overflow-hidden px-6 sm:px-14 teleprompter-scroll-mask"
          >
            <div
              ref={scrollTrackRef}
              className="max-w-3xl mx-auto space-y-8 pt-[40vh] pb-[44vh]"
              style={{ fontFamily: fontStack, willChange: 'transform' }}
            >
              {cueBlocks.map((blk) => (
                <div
                  key={blk.id}
                  data-teleprompter-scroll-item="true"
                  className="whitespace-pre-wrap break-words leading-[1.48]"
                  style={{ fontSize: `${Math.max(20, fontSizePx - 3)}px` }}
                >
                  {renderBlockContent(blk)}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Quiet Key Hint Footer */}
      <footer
        className={`relative z-30 app-ui-font px-6 py-2.5 text-center text-[12px] text-[var(--sc-muted-soft)] transition-opacity ${
          viewMode === 'scroll' && playing ? 'opacity-25 hover:opacity-90' : 'opacity-80'
        }`}
      >
        {viewMode === 'cue'
          ? '↑ ↓ ← → or Prev / Next: Step block · Esc: Exit'
          : 'Space: Play / Pause scroll · ↑ ↓: Nudge · Esc: Exit'}
      </footer>
    </div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
};
