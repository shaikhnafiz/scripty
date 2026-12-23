import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Cloud,
  HardDrive,
  Loader2,
  Monitor,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  formatFontSubsetsHint,
  type GoogleFontCatalogEntry,
} from '../services/fonts/googleFontsCatalog';
import type { CustomFont } from '../types/scripty';
import { computeApplePopoverPosition, type PopoverLayout } from '../utils/popoverPosition';
import { Tooltip } from './Tooltip';

type SourceFilter = 'all' | 'loaded' | 'system' | 'google';

interface FontPickerDropdownProps {
  ariaLabel: string;
  target: 'primary' | 'secondary';
  /** Active font family name, or empty/undefined/null when inheriting app UI font. */
  value?: string | null;
  customFonts: CustomFont[];
  systemFonts: string[];
  googleFonts: GoogleFontCatalogEntry[];
  loadingGoogleFamily?: string | null;
  allowInherit?: boolean;
  inheritLabel?: string;
  inheritFontFamily?: string;
  missingFont?: boolean;
  compact?: boolean;
  onSelectFont: (family: string) => void;
  onSelectGoogleFont: (entry: GoogleFontCatalogEntry) => Promise<void>;
  onSelectInherit?: () => void;
  onRemoveCustomFont?: (font: CustomFont) => void;
}

const FEATURED_PRIMARY_GOOGLE = new Set([
  'Inter',
  'Roboto',
  'Open Sans',
  'DM Sans',
  'Plus Jakarta Sans',
  'Work Sans',
  'Source Serif 4',
  'Merriweather',
  'Lora',
  'Playfair Display',
  'JetBrains Mono',
  'IBM Plex Sans',
]);

export const FontPickerDropdown: React.FC<FontPickerDropdownProps> = ({
  ariaLabel,
  target,
  value,
  customFonts,
  systemFonts,
  googleFonts,
  loadingGoogleFamily,
  allowInherit = false,
  inheritLabel = 'Use App Default',
  inheritFontFamily,
  missingFont = false,
  compact = false,
  onSelectFont,
  onSelectGoogleFont,
  onSelectInherit,
  onRemoveCustomFont,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [layout, setLayout] = useState<PopoverLayout | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const cleanValue = value?.trim() || '';
  const isInherited = allowInherit && !cleanValue;
  const effectivePreviewFont = cleanValue || inheritFontFamily || 'Inter';

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.max(rect.width, compact ? 304 : 320);
    const computed = computeApplePopoverPosition(rect, width, 380, {
      align: compact ? 'right' : 'left',
    });
    setLayout({ ...computed, minWidth: width });
  }, [compact]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onResizeOrScroll = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) {
        return;
      }
      updatePosition();
    };
    const handleOutside = (e: MouseEvent) => {
      const node = e.target as Node;
      if (triggerRef.current?.contains(node)) return;
      if (menuRef.current?.contains(node)) return;
      setOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape, true);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape, true);
    };
  }, [open, updatePosition]);

  const cachedFamilyMap = useMemo(() => {
    const map = new Map<string, CustomFont>();
    for (const f of customFonts) {
      map.set(f.family.toLowerCase(), f);
    }
    return map;
  }, [customFonts]);

  const systemFontSet = useMemo(
    () => new Set(systemFonts.map((f) => f.toLowerCase())),
    [systemFonts]
  );

  const normalizedQuery = useMemo(() => {
    const raw = search.trim().toLowerCase();
    if (raw === 'bangla') return 'bengali';
    return raw;
  }, [search]);

  const filteredLoaded = useMemo(() => {
    if (sourceFilter !== 'all' && sourceFilter !== 'loaded') return [];
    const list = [...customFonts].sort((a, b) => {
      const aMatchesTarget =
        (target === 'secondary' &&
          (a.scriptTarget === 'secondary' || a.scriptTarget === 'bangla')) ||
        (target === 'primary' &&
          (a.scriptTarget === 'primary' || a.scriptTarget === 'english'));
      const bMatchesTarget =
        (target === 'secondary' &&
          (b.scriptTarget === 'secondary' || b.scriptTarget === 'bangla')) ||
        (target === 'primary' &&
          (b.scriptTarget === 'primary' || b.scriptTarget === 'english'));
      if (aMatchesTarget !== bMatchesTarget) return aMatchesTarget ? -1 : 1;
      return a.family.localeCompare(b.family);
    });
    if (!normalizedQuery) return list;
    return list.filter(
      (f) =>
        f.family.toLowerCase().includes(normalizedQuery) ||
        (f.subsets || []).some((s) => s.toLowerCase().includes(normalizedQuery))
    );
  }, [customFonts, normalizedQuery, sourceFilter, target]);

  const filteredSystem = useMemo(() => {
    if (sourceFilter !== 'all' && sourceFilter !== 'system') return [];
    const deduped = systemFonts.filter((f) => !cachedFamilyMap.has(f.toLowerCase()));
    if (!normalizedQuery) return deduped;
    return deduped.filter((f) => f.toLowerCase().includes(normalizedQuery));
  }, [cachedFamilyMap, normalizedQuery, sourceFilter, systemFonts]);

  const { visibleGoogle, totalMatchingGoogle } = useMemo(() => {
    if (sourceFilter !== 'all' && sourceFilter !== 'google') {
      return { visibleGoogle: [] as GoogleFontCatalogEntry[], totalMatchingGoogle: 0 };
    }

    const available = googleFonts.filter((g) => !cachedFamilyMap.has(g.family.toLowerCase()));

    if (!normalizedQuery) {
      const prioritized: GoogleFontCatalogEntry[] = [];
      const others: GoogleFontCatalogEntry[] = [];
      for (const g of available) {
        const isPriority =
          target === 'secondary'
            ? g.subsets.includes('bengali')
            : FEATURED_PRIMARY_GOOGLE.has(g.family);
        if (isPriority) prioritized.push(g);
        else others.push(g);
      }
      const combined = [...prioritized, ...others];
      return {
        visibleGoogle: combined.slice(0, 60),
        totalMatchingGoogle: available.length,
      };
    }

    const rawQ = search.trim().toLowerCase();
    const matches = available.filter((g) => {
      if (g.family.toLowerCase().includes(rawQ)) return true;
      if (g.category.toLowerCase().includes(rawQ)) return true;
      if (g.subsets.some((s) => s.toLowerCase().includes(normalizedQuery))) return true;
      return false;
    });

    return {
      visibleGoogle: matches.slice(0, 100),
      totalMatchingGoogle: matches.length,
    };
  }, [cachedFamilyMap, googleFonts, normalizedQuery, search, sourceFilter, target]);

  const currentSourceBadge = useMemo(() => {
    if (loadingGoogleFamily) return 'Loading...';
    if (isInherited) return 'App Default';
    if (missingFont) return 'Missing · Fallback';
    const customMatch = cachedFamilyMap.get(cleanValue.toLowerCase());
    if (customMatch) {
      return customMatch.source === 'google' ? 'Cached' : `Local .${customMatch.format}`;
    }
    if (systemFontSet.has(cleanValue.toLowerCase())) return 'System';
    if (googleFonts.some((g) => g.family.toLowerCase() === cleanValue.toLowerCase())) {
      return 'Google';
    }
    return undefined;
  }, [
    cachedFamilyMap,
    cleanValue,
    googleFonts,
    isInherited,
    loadingGoogleFamily,
    missingFont,
    systemFontSet,
  ]);

  const handleOpenToggle = () => {
    if (open) {
      setOpen(false);
    } else {
      setSearch('');
      setOpen(true);
    }
  };

  const hasAnyMatches =
    filteredLoaded.length > 0 || filteredSystem.length > 0 || visibleGoogle.length > 0;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={handleOpenToggle}
        className={`w-full flex items-center justify-between gap-2 ${
          compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
        } sq-sm bg-[var(--sc-surface)] border transition-all text-left outline-none ${
          open
            ? 'border-[var(--sc-accent-soft)] ring-2 ring-[#D45060]/25'
            : missingFont
              ? 'border-[var(--sc-accent-soft)] hover:border-[var(--sc-accent)]'
              : 'border-[var(--sc-border-neutral)] hover:border-[var(--sc-accent-soft)]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {loadingGoogleFamily ? (
            <Loader2 className="w-4 h-4 text-[var(--sc-accent)] animate-spin shrink-0" />
          ) : missingFont && !isInherited ? (
            <AlertTriangle className="w-3.5 h-3.5 text-[var(--sc-accent-soft)] shrink-0" />
          ) : null}
          <span
            className={`truncate ${compact ? 'text-[14px]' : 'text-[15px]'} font-medium text-[var(--sc-text)]`}
            style={{
              fontFamily: isInherited
                ? 'var(--scripty-font-stack)'
                : effectivePreviewFont.includes(' ')
                  ? `"${effectivePreviewFont}", sans-serif`
                  : `${effectivePreviewFont}, sans-serif`,
            }}
          >
            {loadingGoogleFamily
              ? `Loading ${loadingGoogleFamily}...`
              : isInherited
                ? inheritFontFamily
                  ? `${inheritLabel} (${inheritFontFamily})`
                  : inheritLabel
                : cleanValue}
          </span>
        </span>

        <span className="flex items-center gap-1.5 shrink-0">
          {currentSourceBadge && (
            <span
              className={`px-2 py-0.5 sq-xs text-[12.5px] font-medium ${
                missingFont && !isInherited
                  ? 'bg-[var(--sc-accent-tint)] text-[var(--sc-accent)]'
                  : isInherited
                    ? 'bg-[var(--sc-inset)] text-[var(--sc-text-secondary)]'
                    : 'bg-[var(--sc-inset)] text-[var(--sc-accent)]'
              }`}
            >
              {currentSourceBadge}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-[var(--sc-muted-soft)] transition-transform duration-150 ${
              open ? 'rotate-180 text-[var(--sc-accent)]' : ''
            }`}
          />
        </span>
      </button>

      {open &&
        layout &&
        createPortal(
          <div
            ref={menuRef}
            data-apple-dropdown-portal="true"
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: layout.top,
              left: layout.left,
              width: layout.minWidth,
              maxHeight: Math.min(410, layout.maxHeight),
              zIndex: 9999,
              fontFamily: 'var(--scripty-font-stack)',
              transformOrigin: layout.placement === 'bottom' ? 'top center' : 'bottom center',
            }}
            className="apple-popover flex flex-col overflow-hidden animate-apple-popover"
          >
            {/* Search & Source Filter Header */}
            <div className="p-2.5 border-b border-[var(--sc-border)] space-y-2 bg-[var(--sc-bg)] shrink-0">
              <div className="relative flex items-center">
                <Search className="w-4 h-4 text-[var(--sc-muted-soft)] absolute left-3 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search fonts, serif, Bengali..."
                  aria-label="Search fonts"
                  className="w-full h-9 pl-9 pr-8 sq-xs bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] text-[14px] text-[var(--sc-text)] placeholder:text-[var(--sc-muted-soft)] outline-none focus:border-[var(--sc-accent-soft)] focus:ring-2 focus:ring-[#D45060]/20"
                />
                {search && (
                  <Tooltip content="Clear search" side="top">
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label="Clear font search"
                      className="absolute right-2 p-1 sq-xs text-[var(--sc-muted-soft)] hover:text-[var(--sc-accent)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                )}
              </div>

              <div className="grid grid-cols-4 gap-1 p-0.5 sq-xs bg-[var(--sc-inset-deep)]">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'loaded', label: 'Loaded' },
                    { id: 'system', label: 'System' },
                    { id: 'google', label: 'Google' },
                  ] as const
                ).map((tab) => {
                  const active = sourceFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSourceFilter(tab.id)}
                      className={`py-1 px-2 sq-xs text-[13.5px] font-medium transition-all ${
                        active
                          ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-2xs'
                          : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Grouped Results */}
            <div className="flex-1 overflow-y-auto p-1.5 space-y-2.5">
              {/* Optional Inherit App Default Row */}
              {allowInherit && onSelectInherit && !normalizedQuery && (
                <div className="pb-1 border-b border-[var(--sc-border)]">
                  <button
                    type="button"
                    role="option"
                    aria-selected={isInherited}
                    onClick={() => {
                      onSelectInherit();
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 sq-xs text-left transition-colors ${
                      isInherited
                        ? 'bg-[var(--sc-inset)] text-[var(--sc-accent)]'
                        : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/65'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <RotateCcw className="w-3.5 h-3.5 shrink-0 text-[var(--sc-accent)]" />
                      <span className="text-[14px] font-medium truncate">{inheritLabel}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      {inheritFontFamily && (
                        <span className="text-[12.5px] text-[var(--sc-muted-soft)] truncate max-w-[110px]">
                          {inheritFontFamily}
                        </span>
                      )}
                      {isInherited && <Check className="w-4 h-4 text-[var(--sc-accent)]" />}
                    </span>
                  </button>
                </div>
              )}

              {!hasAnyMatches && (
                <div className="py-8 px-4 text-center text-[14px] text-[var(--sc-muted-soft)]">
                  No fonts match "{search}"
                </div>
              )}

              {/* Group 1: Loaded / Custom Fonts */}
              {filteredLoaded.length > 0 && (
                <div className="space-y-0.5">
                  <div className="px-2.5 py-1 flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-wider text-[var(--sc-accent)]">
                    <HardDrive className="w-3.5 h-3.5" />
                    <span>Loaded / Custom Fonts</span>
                  </div>
                  {filteredLoaded.map((f) => {
                    const selected = !isInherited && f.family.toLowerCase() === cleanValue.toLowerCase();
                    return (
                      <div
                        key={f.id}
                        role="option"
                        aria-selected={selected}
                        tabIndex={0}
                        onClick={() => {
                          onSelectFont(f.family);
                          setOpen(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectFont(f.family);
                            setOpen(false);
                          }
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 sq-xs text-left cursor-pointer transition-colors ${
                          selected
                            ? 'bg-[var(--sc-inset)] text-[var(--sc-accent)]'
                            : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/65'
                        }`}
                      >
                        <span
                          className="text-[14.5px] font-medium truncate"
                          style={{
                            fontFamily: f.family.includes(' ')
                              ? `"${f.family}", sans-serif`
                              : `${f.family}, sans-serif`,
                          }}
                        >
                          {f.family}
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="text-[13px] text-[var(--sc-muted-soft)]">
                            {f.source === 'google' ? 'Cached' : `.${f.format}`}
                          </span>
                          {selected && <Check className="w-4 h-4 text-[var(--sc-accent)]" />}
                          {onRemoveCustomFont && (
                            <Tooltip content="Remove saved font" side="left">
                              <button
                                type="button"
                                aria-label={`Remove ${f.family}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemoveCustomFont(f);
                                }}
                                className="p-0.5 sq-xs text-[var(--sc-muted-soft)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-hover-neutral)] transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </Tooltip>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Group 2: System Fonts */}
              {filteredSystem.length > 0 && (
                <div className="space-y-0.5">
                  <div className="px-2.5 py-1 flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-wider text-[var(--sc-muted)]">
                    <Monitor className="w-3.5 h-3.5" />
                    <span>System Fonts</span>
                  </div>
                  {filteredSystem.map((family) => {
                    const selected = !isInherited && family.toLowerCase() === cleanValue.toLowerCase();
                    return (
                      <button
                        key={family}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          onSelectFont(family);
                          setOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 sq-xs text-left transition-colors ${
                          selected
                            ? 'bg-[var(--sc-inset)] text-[var(--sc-accent)]'
                            : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/65'
                        }`}
                      >
                        <span
                          className="text-[14.5px] font-medium truncate"
                          style={{
                            fontFamily: family.includes(' ')
                              ? `"${family}", sans-serif`
                              : `${family}, sans-serif`,
                          }}
                        >
                          {family}
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="text-[13px] text-[var(--sc-muted-soft)]">System</span>
                          {selected && <Check className="w-4 h-4 text-[var(--sc-accent)]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Group 3: Google Fonts Catalog */}
              {visibleGoogle.length > 0 && (
                <div className="space-y-0.5">
                  <div className="px-2.5 py-1 flex items-center justify-between gap-2 text-[12.5px] font-semibold uppercase tracking-wider text-[var(--sc-muted)]">
                    <span className="flex items-center gap-1.5">
                      <Cloud className="w-3.5 h-3.5 text-[var(--sc-accent-soft)]" />
                      <span>Google Fonts</span>
                    </span>
                    {totalMatchingGoogle > visibleGoogle.length && (
                      <span className="normal-case font-normal text-[12.5px] text-[var(--sc-muted-soft)]">
                        {visibleGoogle.length} of {totalMatchingGoogle}
                      </span>
                    )}
                  </div>
                  {visibleGoogle.map((entry) => {
                    const selected = !isInherited && entry.family.toLowerCase() === cleanValue.toLowerCase();
                    const isLoading =
                      loadingGoogleFamily?.toLowerCase() === entry.family.toLowerCase();
                    return (
                      <button
                        key={entry.family}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          setOpen(false);
                          void onSelectGoogleFont(entry);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 sq-xs text-left transition-colors ${
                          selected
                            ? 'bg-[var(--sc-inset)] text-[var(--sc-accent)]'
                            : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/65'
                        }`}
                      >
                        <span className="text-[14.5px] font-medium truncate">
                          {entry.family}
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="text-[13px] text-[var(--sc-muted-soft)]">
                            {formatFontSubsetsHint(entry.subsets)}
                          </span>
                          {isLoading ? (
                            <Loader2 className="w-3.5 h-3.5 text-[var(--sc-accent)] animate-spin" />
                          ) : selected ? (
                            <Check className="w-4 h-4 text-[var(--sc-accent)]" />
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                  {totalMatchingGoogle > visibleGoogle.length && !normalizedQuery && (
                    <div className="px-2.5 py-2 text-[13px] text-[var(--sc-muted-soft)] text-center">
                      Type in search to browse all {googleFonts.length.toLocaleString()} Google Fonts
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
