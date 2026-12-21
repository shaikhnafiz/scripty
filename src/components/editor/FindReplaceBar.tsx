import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Replace, Search, X } from 'lucide-react';

interface FindReplaceBarProps {
  query: string;
  replaceText: string;
  matchCount: number;
  activeMatchIndex: number;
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

  return (
    <div
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      className="fixed top-16 right-6 z-40 w-[370px] max-w-[calc(100vw-32px)] apple-popover p-3.5 animate-apple-popover space-y-2.5"
    >
      <div className="flex items-center gap-2">
        <div className="flex-1 flex items-center gap-2 px-3 py-1.5 sq-sm bg-[#F3E6D5]/60 border border-black/[0.06] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#D45060]/30">
          <Search className="w-4 h-4 text-[#800020] shrink-0" />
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
            className="w-full bg-transparent text-[14px] text-[#1D1D1F] outline-none"
          />
          <span className="text-[14px] text-[#6E6E73] tabular-nums whitespace-nowrap">
            {query ? (matchCount > 0 ? `${activeMatchIndex + 1}/${matchCount}` : '0') : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={onPrev}
          disabled={matchCount === 0}
          title="Previous match (Shift+Enter)"
          className="p-2 sq-xs hover:bg-[#F3E6D5]/75 text-[#1D1D1F] disabled:opacity-35"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={matchCount === 0}
          title="Next match (Enter)"
          className="p-2 sq-xs hover:bg-[#F3E6D5]/75 text-[#1D1D1F] disabled:opacity-35"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close (Esc)"
          className="p-2 sq-xs hover:bg-[#F3E6D5]/75 text-[#6E6E73] hover:text-[#800020]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex-1 flex items-center gap-2 px-3 py-1.5 sq-sm bg-[#F3E6D5]/60 border border-black/[0.06] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#D45060]/30">
          <Replace className="w-4 h-4 text-[#6E6E73] shrink-0" />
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
            className="w-full bg-transparent text-[14px] text-[#1D1D1F] outline-none"
          />
        </div>

        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onReplaceOne}
          className="px-3 py-1.5 sq-xs bg-[#F3E6D5] hover:bg-[#800020] hover:text-white text-[14px] font-medium text-[#1D1D1F] disabled:opacity-35 transition-colors whitespace-nowrap"
        >
          Replace
        </button>
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onReplaceAll}
          className="px-3 py-1.5 sq-xs bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-medium disabled:opacity-35 transition-colors whitespace-nowrap"
        >
          All
        </button>
      </div>
    </div>
  );
};
