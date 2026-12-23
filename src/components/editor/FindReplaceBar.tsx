import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Replace, Search, X } from 'lucide-react';
import { Tooltip } from '../Tooltip';

interface FindReplaceBarProps {
  query: string;
  replaceText: string;
  matchCount: number;
  activeMatchIndex: number;
  darkMode?: boolean;
  onChangeQuery: (val: string) => void;
  onChangeReplaceText: (val: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onReplaceOne: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export const FindReplaceBar: React.FC<FindReplaceBarProps> = ({
  query,
  replaceText,
  matchCount,
  activeMatchIndex,
  darkMode = false,
  onChangeQuery,
  onChangeReplaceText,
  onPrev,
  onNext,
  onReplaceOne,
  onReplaceAll,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const hrClass = darkMode ? 'border-[rgba(243,230,213,0.1)]' : 'border-[#E8DFD3]/80';
  const sectionLabelClass = `px-1 text-[11.5px] font-semibold uppercase tracking-[0.07em] ${
    darkMode ? 'text-[#968B7F]' : 'text-[#8C8278]'
  }`;
  const inputWrapClass = darkMode
    ? 'bg-[#2B221F] border-[rgba(243,230,213,0.12)] focus-within:bg-[#2E2522] focus-within:border-[#E87A88]/60'
    : 'bg-white/85 border-[#E8DFD3] focus-within:bg-white focus-within:border-[#800020]/35 focus-within:ring-2 focus-within:ring-[#D45060]/20';

  return (
    <div
      role="dialog"
      aria-label="Find and Replace"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      className={`app-ui-font w-full space-y-4 ${darkMode ? 'text-[#F2EAE0]' : 'text-[#241B16]'}`}
    >
      {/* Unified Header Matching 3-Dot Drawer */}
      <div className="flex items-center justify-between gap-2 px-1">
        <span className={`text-[11.5px] font-semibold uppercase tracking-[0.07em] ${darkMode ? 'text-[#968B7F]' : 'text-[#8C8278]'}`}>
          Find & Replace
        </span>
        <Tooltip content="Close Find & Replace (Esc)" side="bottom">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Find & Replace"
            className={`p-1 sq-xs transition-colors shrink-0 ${
              darkMode
                ? 'text-[#968B7F] hover:text-[#F2EAE0] hover:bg-[rgba(243,230,213,0.08)]'
                : 'text-[#8C8278] hover:text-[#241B16] hover:bg-[#F4EEE4]/80'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </Tooltip>
      </div>

      <hr className={hrClass} />

      {/* Search Input + Match Navigation */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className={sectionLabelClass}>Find</span>
          <span
            className={`px-1 text-[13px] tabular-nums ${
              darkMode ? 'text-[#968B7F]' : 'text-[#8C8278]'
            }`}
          >
            {query
              ? matchCount > 0
                ? `${activeMatchIndex + 1} / ${matchCount}`
                : 'No matches'
              : ''}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className={`flex-1 min-w-0 flex items-center gap-2 px-3 py-2 sq-sm border transition-all ${inputWrapClass}`}>
            <Search className={`w-4 h-4 shrink-0 ${darkMode ? 'text-[#E87A88]' : 'text-[#800020]'}`} />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => onChangeQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.shiftKey) onPrev();
                  else onNext();
                }
              }}
              placeholder="Find in script..."
              className={`w-full bg-transparent text-[14px] outline-none ${
                darkMode ? 'text-[#F2EAE0] placeholder:text-[#857A6F]' : 'text-[#241B16] placeholder:text-[#A8A29A]'
              }`}
            />
          </div>

          <Tooltip content="Previous match (Shift+Enter)" side="top" disabled={matchCount === 0}>
            <button
              type="button"
              onClick={onPrev}
              disabled={matchCount === 0}
              aria-label="Previous match"
              className={`h-9 w-9 inline-flex items-center justify-center sq-sm border transition-colors disabled:opacity-35 shrink-0 ${
                darkMode
                  ? 'bg-[#2B221F] border-[rgba(243,230,213,0.12)] text-[#C4B9AC] hover:bg-[#352A26] hover:text-[#F2EAE0]'
                  : 'bg-[#F4EEE4]/80 border-[#E8DFD3] text-[#3A322C] hover:bg-[#EAE0D2]'
              }`}
            >
              <ChevronUp className="w-4 h-4" />
            </button>
          </Tooltip>
          <Tooltip content="Next match (Enter)" side="top" disabled={matchCount === 0}>
            <button
              type="button"
              onClick={onNext}
              disabled={matchCount === 0}
              aria-label="Next match"
              className={`h-9 w-9 inline-flex items-center justify-center sq-sm border transition-colors disabled:opacity-35 shrink-0 ${
                darkMode
                  ? 'bg-[#2B221F] border-[rgba(243,230,213,0.12)] text-[#C4B9AC] hover:bg-[#352A26] hover:text-[#F2EAE0]'
                  : 'bg-[#F4EEE4]/80 border-[#E8DFD3] text-[#3A322C] hover:bg-[#EAE0D2]'
              }`}
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Replace Input */}
      <div className="space-y-2">
        <div className={sectionLabelClass}>Replace</div>
        <div className={`flex items-center gap-2 px-3 py-2 sq-sm border transition-all ${inputWrapClass}`}>
          <Replace className={`w-4 h-4 shrink-0 ${darkMode ? 'text-[#968B7F]' : 'text-[#78716C]'}`} />
          <input
            value={replaceText}
            onChange={(e) => onChangeReplaceText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onReplaceOne();
              }
            }}
            placeholder="Replace with..."
            className={`w-full bg-transparent text-[14px] outline-none ${
              darkMode ? 'text-[#F2EAE0] placeholder:text-[#857A6F]' : 'text-[#241B16] placeholder:text-[#A8A29A]'
            }`}
          />
        </div>
      </div>

      <hr className={hrClass} />

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onReplaceOne}
          className={`h-9 px-3 sq-sm border text-[14px] font-medium disabled:opacity-35 transition-colors whitespace-nowrap ${
            darkMode
              ? 'bg-[#2B221F] border-[rgba(243,230,213,0.12)] text-[#F2EAE0] hover:bg-[#352A26]'
              : 'bg-[#F4EEE4]/85 border-[#E8DFD3] text-[#241B16] hover:bg-[#EAE0D2]'
          }`}
        >
          Replace
        </button>
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onReplaceAll}
          className={`h-9 px-3 sq-sm text-white text-[14px] font-semibold disabled:opacity-35 transition-colors whitespace-nowrap ${
            darkMode
              ? 'bg-[#9E1B3B] hover:bg-[#C43D56]'
              : 'bg-[#800020] hover:bg-[#D45060]'
          }`}
        >
          Replace All
        </button>
      </div>
    </div>
  );
};
