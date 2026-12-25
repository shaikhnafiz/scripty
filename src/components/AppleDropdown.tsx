import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import {
  computeApplePopoverPosition,
  type PopoverLayout,
} from '../utils/popoverPosition';

export interface AppleSelectOption {
  value: string;
  label: string;
  hint?: string;
  swatchColor?: string;
  fontFamily?: string;
  disabled?: boolean;
}

interface AppleSelectProps {
  value: string;
  options: AppleSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  leadingIcon?: React.ReactNode;
  triggerClassName?: string;
  menuMinWidth?: number;
  align?: 'left' | 'right';
  ariaLabel?: string;
  darkMode?: boolean;
}

export const AppleSelect: React.FC<AppleSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  leadingIcon,
  triggerClassName = '',
  menuMinWidth,
  align = 'left',
  ariaLabel,
  darkMode = false,
}) => {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [layout, setLayout] = useState<PopoverLayout | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((o) => o.value === value) || null;

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.max(menuMinWidth ?? rect.width, rect.width, 190);
    const estHeight = Math.min(300, Math.max(88, options.length * 38 + 16));
    const computed = computeApplePopoverPosition(rect, width, estHeight, { align });
    setLayout({ ...computed, minWidth: width });
  }, [align, menuMinWidth, options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onResizeOrScroll = () => updatePosition();
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const openMenu = () => {
    const currentIdx = options.findIndex((o) => o.value === value && !o.disabled);
    setActiveIndex(currentIdx >= 0 ? currentIdx : options.findIndex((o) => !o.disabled));
    setOpen(true);
  };

  const commitOption = (opt: AppleSelectOption | undefined) => {
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const findNextEnabled = (start: number, delta: 1 | -1): number => {
    if (options.length === 0) return -1;
    let idx = start;
    for (let i = 0; i < options.length; i++) {
      idx = (idx + delta + options.length) % options.length;
      if (!options[idx].disabled) return idx;
    }
    return -1;
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((cur) => findNextEnabled(cur < 0 ? -1 : cur, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((cur) => findNextEnabled(cur < 0 ? 0 : cur, -1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(options.findIndex((o) => !o.disabled));
    } else if (e.key === 'End') {
      e.preventDefault();
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i].disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (activeIndex >= 0) commitOption(options[activeIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  useEffect(() => {
    if (!open || activeIndex < 0 || !menuRef.current) return;
    const activeEl = menuRef.current.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 sq-sm bg-[var(--sc-surface)] border transition-all text-left outline-none ${
          open
            ? 'border-[var(--sc-accent-soft)] ring-2 ring-[#D45060]/25'
            : 'border-[var(--sc-border-neutral)] hover:border-[var(--sc-accent-soft)]'
        } ${triggerClassName}`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {leadingIcon && <span className="shrink-0 text-[var(--sc-muted)]">{leadingIcon}</span>}
          {selectedOption?.swatchColor && (
            <span
              className="w-2.5 h-2.5 sq-xs shrink-0 ring-1 ring-black/10"
              style={{ backgroundColor: selectedOption.swatchColor }}
            />
          )}
          <span
            className={`truncate text-[14px] font-medium ${
              selectedOption ? 'text-[var(--sc-text)]' : 'text-[var(--sc-muted-soft)]'
            }`}
            style={selectedOption?.fontFamily ? { fontFamily: selectedOption.fontFamily } : undefined}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[var(--sc-muted-soft)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[var(--sc-accent)]' : ''
          }`}
        />
      </button>

      {open &&
        layout &&
        createPortal(
          <div
            ref={menuRef}
            data-apple-dropdown-portal="true"
            data-panel-dark={darkMode ? 'true' : undefined}
            role="listbox"
            tabIndex={-1}
            onKeyDown={handleKeyDown}
            style={{
              position: 'fixed',
              top: layout.top,
              left: layout.left,
              minWidth: layout.minWidth,
              maxHeight: Math.min(300, layout.maxHeight),
              zIndex: 9999,
              transformOrigin: layout.placement === 'bottom' ? 'top center' : 'bottom center',
            }}
            className="apple-popover p-1.5 overflow-y-auto animate-apple-popover outline-none"
          >
            {options.length === 0 ? (
              <div className="px-3 py-2.5 text-[14px] text-[#86868B] text-center">No options</div>
            ) : (
              <div className="space-y-0.5">
                {options.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      data-option-index={idx}
                      onMouseEnter={() => {
                        if (!opt.disabled) setActiveIndex(idx);
                      }}
                      onClick={() => commitOption(opt)}
                      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 sq-xs text-left text-[14px] transition-colors ${
                        opt.disabled
                          ? 'opacity-40 cursor-not-allowed'
                          : isActive
                            ? 'bg-[var(--sc-accent-cta)] text-white'
                            : isSelected
                              ? 'bg-[var(--sc-inset)] text-[var(--sc-text)]'
                              : 'text-[var(--sc-text)] hover:bg-[var(--sc-inset)]/75'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        {opt.swatchColor && (
                          <span
                            className={`w-2.5 h-2.5 sq-xs shrink-0 ${
                              isActive ? 'ring-1 ring-white/50' : 'ring-1 ring-black/15'
                            }`}
                            style={{ backgroundColor: opt.swatchColor }}
                          />
                        )}
                        <span
                          className="truncate font-medium"
                          style={opt.fontFamily ? { fontFamily: opt.fontFamily } : undefined}
                        >
                          {opt.label}
                        </span>
                        {opt.hint && (
                          <span
                            className={`text-[13px] truncate ${
                              isActive ? 'text-white/80' : 'text-[var(--sc-muted-soft)]'
                            }`}
                          >
                            {opt.hint}
                          </span>
                        )}
                      </span>
                      {isSelected && (
                        <Check
                          className={`w-4 h-4 shrink-0 ${
                            isActive ? 'text-white' : 'text-[var(--sc-accent)]'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
