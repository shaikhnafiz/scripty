import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Pause,
  Play,
  Plus,
  ScrollText,
  SquareStack,
  X,
} from 'lucide-react';
import type { ScriptBadge, ScriptBlock } from '../../types/scripty';
import { getBadgeVisualStyle } from '../../utils/badges';
import { countBlockWords, estimateSpeakingSeconds } from '../../utils/metrics';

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

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5] as const;

function isTeleprompterReadableBlock(block: ScriptBlock): boolean {
  if (block.type === 'infotable' || block.type === 'divider') return false;
  if (block.type === 'image' && !block.imageCaption?.trim()) return false;
  const text = (block.label || '') + (block.content || '') + (block.videoCaption || '') + (block.audioTitle || '');
  return text.trim().length > 0 || (block.tableData && block.tableData.length > 0) || Boolean(block.badges?.length);
}

function getTeleprompterBlockText(block: ScriptBlock): string {
  if (block.type === 'toggle') {
    const head = block.label?.trim();
    const body = block.content.trim();
    return head && body ? `${head}\n${body}` : head || body;
  }
  if (block.type === 'table' && block.tableData) {
    return block.tableData.map((r) => r.filter(Boolean).join(' · ')).filter(Boolean).join('\n');
  }
  if (block.type === 'image') return block.imageCaption?.trim() || '';
  if (block.type === 'audio') return block.audioTitle?.trim() || '';
  if (block.type === 'video') return block.videoCaption?.trim() || block.videoUrl || '';
  return block.content;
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
  const [playing, setPlaying] = useState(false);
  const [fontSizePx, setFontSizePx] = useState<number>(36);
  const [speedMult, setSpeedMult] = useState<number>(1);
  const [cueProgress, setCueProgress] = useState<number>(0);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const safeIndex = cueBlocks.length === 0 ? 0 : Math.min(currentIndex, cueBlocks.length - 1);
  const activeBlock = cueBlocks[safeIndex] ?? null;

  const goToIndex = useCallback(
    (nextIdx: number) => {
      if (cueBlocks.length === 0) return;
      const clamped = Math.max(0, Math.min(cueBlocks.length - 1, nextIdx));
      setCurrentIndex(clamped);
      setCueProgress(0);
    },
    [cueBlocks.length]
  );

  const handleExit = useCallback(() => {
    setPlaying(false);
    onExit(cueBlocks[safeIndex]?.id ?? initialBlockId);
  }, [cueBlocks, initialBlockId, onExit, safeIndex]);

  // Global keyboard handler in capture phase so Space never scrolls or triggers editor shortcuts underneath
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
        setPlaying((p) => !p);
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        if (viewMode === 'cue') {
          goToIndex(safeIndex + 1);
        } else if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollBy({ top: 140, behavior: 'smooth' });
        }
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (viewMode === 'cue') {
          goToIndex(safeIndex - 1);
        } else if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollBy({ top: -140, behavior: 'smooth' });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [goToIndex, handleExit, safeIndex, viewMode]);

  // Auto-advance timer in per-block Cue mode
  useEffect(() => {
    if (!playing || viewMode !== 'cue' || !activeBlock) return;
    const words = Math.max(4, countBlockWords(activeBlock));
    const baseSec = estimateSpeakingSeconds(words, wpm);
    const dwellMs = Math.max(1800, Math.round((baseSec / speedMult) * 1000));
    const startedAt = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const pct = Math.min(1, (now - startedAt) / dwellMs);
      setCueProgress(pct);
      if (pct >= 1) {
        if (safeIndex < cueBlocks.length - 1) {
          setCurrentIndex(safeIndex + 1);
          setCueProgress(0);
        } else {
          setPlaying(false);
          setCueProgress(1);
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeBlock, cueBlocks.length, playing, safeIndex, speedMult, viewMode, wpm]);

  // Continuous scroll rAF loop in Scroll mode
  useEffect(() => {
    if (!playing || viewMode !== 'scroll') return;
    const el = scrollContainerRef.current;
    if (!el) return;
    let lastTime = performance.now();
    let rafId = 0;
    const pxPerSec = Math.max(24, (wpm / 145) * 48 * speedMult);

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      el.scrollTop += pxPerSec * dt;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
        setPlaying(false);
        return;
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, speedMult, viewMode, wpm]);

  const renderBadgeRow = (badgeIds?: string[], subtle = false) => {
    if (!badgeIds || badgeIds.length === 0) return null;
    const resolved = badgeIds
      .map((id) => badgeById.get(id))
      .filter((b): b is ScriptBadge => Boolean(b));
    if (resolved.length === 0) return null;
    return (
      <div className={`flex flex-wrap items-center gap-2 ${subtle ? 'opacity-65' : ''}`}>
        {resolved.map((badge) => {
          const style = getBadgeVisualStyle(badge.color, isDark);
          return (
            <span
              key={badge.id}
              className="app-ui-font inline-flex items-center gap-1.5 px-2.5 py-0.5 sq-xs text-[12px] font-semibold tracking-wide border"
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
              <span>{badge.label}</span>
            </span>
          );
        })}
      </div>
    );
  };

  const prevBlock = safeIndex > 0 ? cueBlocks[safeIndex - 1] : null;
  const nextBlock = safeIndex < cueBlocks.length - 1 ? cueBlocks[safeIndex + 1] : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Teleprompter Cue Mode"
      data-panel-dark={isDark ? 'true' : undefined}
      className={`fixed inset-0 z-50 flex flex-col transition-colors duration-200 ${
        isDark
          ? 'bg-[#120F0E] text-[#F5EFE6]'
          : 'bg-[#FFF9F2] text-[#1D1D1F]'
      }`}
    >
      {/* Minimal Top Control Bar */}
      <header
        className={`app-ui-font px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3 transition-opacity duration-200 ${
          playing ? 'opacity-35 hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
        } ${
          isDark
            ? 'bg-[#181312]/90 border-white/[0.08]'
            : 'bg-[#FFFDF9]/90 border-[#E6DDD0]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause teleprompter (Space)' : 'Play teleprompter (Space)'}
            className="inline-flex items-center gap-2 h-9 px-3.5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[13.5px] font-semibold transition-colors shrink-0"
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{playing ? 'Playing' : 'Paused'}</span>
          </button>

          <span className="text-[13.5px] font-medium text-[var(--sc-muted)] tabular-nums shrink-0">
            {cueBlocks.length === 0 ? '0 / 0' : `${safeIndex + 1} / ${cueBlocks.length}`}
          </span>

          {title && (
            <span className="hidden md:inline text-[13.5px] text-[var(--sc-muted-soft)] truncate max-w-[260px]">
              · {title}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Cue vs Continuous Scroll mode switcher */}
          <div
            role="radiogroup"
            aria-label="Teleprompter display mode"
            className="inline-flex items-center p-0.5 sq-sm bg-[var(--sc-inset)]/80 border border-[var(--sc-border-neutral)]"
          >
            <button
              type="button"
              role="radio"
              aria-checked={viewMode === 'cue'}
              onClick={() => {
                setPlaying(false);
                setViewMode('cue');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[12.5px] font-medium transition-colors ${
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
              onClick={() => {
                setPlaying(false);
                setViewMode('scroll');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 sq-xs text-[12.5px] font-medium transition-colors ${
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
              onClick={() => setFontSizePx((s) => Math.max(24, s - 4))}
              className="p-1 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)]"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="text-[12.5px] font-medium text-[var(--sc-text-secondary)] tabular-nums w-10 text-center">
              {fontSizePx}px
            </span>
            <button
              type="button"
              aria-label="Increase teleprompter font size"
              onClick={() => setFontSizePx((s) => Math.min(56, s + 4))}
              className="p-1 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-text)]"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Speed multiplier */}
          <div className="inline-flex items-center p-0.5 sq-sm bg-[var(--sc-inset)]/65 border border-[var(--sc-border-neutral)]">
            {SPEED_OPTIONS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeedMult(sp)}
                className={`px-2 py-1 sq-xs text-[12px] font-medium tabular-nums transition-colors ${
                  speedMult === sp
                    ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-2xs'
                    : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>

          {viewMode === 'cue' && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={safeIndex <= 0}
                onClick={() => goToIndex(safeIndex - 1)}
                aria-label="Previous block"
                className="h-9 w-9 flex items-center justify-center sq-sm bg-[var(--sc-inset)]/70 hover:bg-[var(--sc-inset)] disabled:opacity-35 text-[var(--sc-text)] transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={safeIndex >= cueBlocks.length - 1}
                onClick={() => goToIndex(safeIndex + 1)}
                aria-label="Next block"
                className="h-9 w-9 flex items-center justify-center sq-sm bg-[var(--sc-inset)]/70 hover:bg-[var(--sc-inset)] disabled:opacity-35 text-[var(--sc-text)] transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleExit}
            aria-label="Exit Teleprompter"
            className="inline-flex items-center gap-1.5 h-9 px-3 sq-sm bg-[var(--sc-inset)]/75 hover:bg-[var(--sc-inset)] text-[var(--sc-text)] text-[13.5px] font-medium transition-colors"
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
                {getTeleprompterBlockText(prevBlock)}
              </div>
            )}

            {activeBlock ? (
              <div className="space-y-4">
                {renderBadgeRow(activeBlock.badges)}
                <div
                  data-teleprompter-active="true"
                  className="whitespace-pre-wrap break-words font-medium leading-[1.42] tracking-[-0.01em]"
                  style={{ fontSize: `${fontSizePx}px` }}
                >
                  {getTeleprompterBlockText(activeBlock)}
                </div>
                <div className="w-full h-[2px] rounded-full bg-[var(--sc-border-neutral)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--sc-accent-soft)] transition-none"
                    style={{ width: `${Math.round(cueProgress * 100)}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="text-center text-[18px] text-[var(--sc-muted)]">
                No script blocks to read yet.
              </div>
            )}

            {nextBlock && (
              <div
                onClick={() => goToIndex(safeIndex + 1)}
                className="cursor-pointer opacity-30 hover:opacity-55 transition-opacity line-clamp-2 text-[18px] leading-relaxed select-none space-y-1.5"
              >
                {renderBadgeRow(nextBlock.badges, true)}
                <div>{getTeleprompterBlockText(nextBlock)}</div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto px-6 sm:px-14 py-16"
        >
          <div
            className="max-w-3xl mx-auto space-y-8 pb-[45vh]"
            style={{ fontFamily: fontStack }}
          >
            {cueBlocks.map((blk, i) => (
              <div
                key={blk.id}
                onClick={() => goToIndex(i)}
                className={`space-y-2.5 transition-opacity cursor-pointer ${
                  i === safeIndex ? 'opacity-100' : 'opacity-75 hover:opacity-100'
                }`}
              >
                {renderBadgeRow(blk.badges)}
                <div
                  className="whitespace-pre-wrap break-words leading-[1.48]"
                  style={{ fontSize: `${Math.max(22, fontSizePx - 4)}px` }}
                >
                  {getTeleprompterBlockText(blk)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quiet Key Hint Footer */}
      <footer
        className={`app-ui-font px-6 py-2.5 text-center text-[12px] text-[var(--sc-muted-soft)] transition-opacity ${
          playing ? 'opacity-25 hover:opacity-90' : 'opacity-80'
        }`}
      >
        Space: Play / Pause · ↑ ↓ ← →: Step blocks · Esc: Exit
      </footer>
    </div>
  );
};
