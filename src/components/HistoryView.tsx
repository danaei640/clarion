import React, { useEffect, useRef, useState } from 'react';
import { getModeMetadata } from '../lib/defaultModes';
import { filterHistoryEntries, formatRelativeTime } from '../lib/promptUtils';
import { handleHeaderDragMouseDown } from '../lib/runtime';
import type { HistoryEntry } from '../lib/types';
import { Kbd, KeyGlyph } from './Kbd';

interface HistoryViewProps {
  entries: HistoryEntry[];
  onBack: () => void;
  onCopyEntry: (entry: HistoryEntry) => void;
  onLoadEntry: (entry: HistoryEntry) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  entries,
  onBack,
  onCopyEntry,
  onLoadEntry,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLElement | null>(null);

  const filtered = filterHistoryEntries(entries, query, 'all');

  // Auto-focus search bar on open
  useEffect(() => {
    const id = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(id);
  }, []);

  // Keep activeIndex in bounds whenever filtered results change
  useEffect(() => {
    setActiveIndex(0);
  }, [query, entries.length]);

  // Keep active row scrolled into view on arrow navigation
  useEffect(() => {
    if (!listRef.current || filtered.length === 0) return;
    const row = listRef.current.querySelector<HTMLElement>(`[data-history-index="${activeIndex}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, filtered.length]);

  const triggerCopy = (entry: HistoryEntry) => {
    onCopyEntry(entry);
    setCopiedId(entry.id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === entry.id ? null : prev));
    }, 1500);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown') {
      if (filtered.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      if (filtered.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? filtered.length - 1 : prev - 1));
      return;
    }

    if (e.key === 'Enter') {
      const target = filtered[activeIndex];
      if (!target) return;
      e.preventDefault();
      if (e.metaKey || e.ctrlKey) {
        onLoadEntry(target);
      } else {
        triggerCopy(target);
      }
      return;
    }

    if (e.key === 'Escape' && query.trim().length > 0) {
      e.preventDefault();
      e.stopPropagation();
      setQuery('');
    }
  };

  return (
    <div className="flex flex-col" onKeyDown={handleKeyDown}>
      {/* Top Auto-Focused Search Bar — Stitch Screen 4 (draggable header region in Tauri) */}
      <header
        data-tauri-drag-region
        onMouseDown={handleHeaderDragMouseDown}
        className="flex items-center justify-between gap-3 px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low"
      >
        <div data-tauri-drag-region className="flex items-center gap-2 flex-1 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to prompt input"
            className="inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 ease-out shrink-0 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_back
            </span>
          </button>

          <label className="relative flex items-center flex-1 min-w-0">
            <span className="sr-only">Search history</span>
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant mr-2 shrink-0"
            >
              search
            </span>
            <input
              ref={searchInputRef}
              id="history-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search history..."
              className="w-full bg-transparent border-0 p-0 font-body text-body-lg text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:outline-none focus:ring-0"
            />
          </label>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
            {entries.length} saved
          </span>
          <button
            type="button"
            onClick={onBack}
            aria-label="Close history"
            className="inline-flex items-center gap-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-100 ease-out shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-[4px]"
          >
            <Kbd>Esc</Kbd>
            <span className="font-label text-label-md">Close</span>
          </button>
        </div>
      </header>

      {/* Vertical List of Last 30 Enhanced Prompts */}
      <section
        ref={listRef}
        aria-label="Recent enhanced prompts"
        className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant max-h-96 overflow-y-auto clarion-scroll bg-light-surface dark:bg-dark-surface"
      >
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              {entries.length === 0 ? 'No saved prompts yet' : 'No matching prompts'}
            </p>
            <p className="mt-1 font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {entries.length === 0
                ? 'Your last 30 enhanced English prompts will appear here for instant search and copy.'
                : 'Try a different keyword or press Esc to clear search.'}
            </p>
          </div>
        ) : (
          filtered.map((entry, idx) => {
            const meta = getModeMetadata(entry.modeId);
            const isActive = idx === activeIndex;
            const isCopied = copiedId === entry.id;
            const previewText = entry.enhancedOutput.replace(/\s+/g, ' ').trim();

            return (
              <div
                key={entry.id}
                role="button"
                tabIndex={0}
                data-history-index={idx}
                aria-current={isActive ? 'true' : undefined}
                onMouseEnter={() => setActiveIndex(idx)}
                onFocus={() => setActiveIndex(idx)}
                onClick={() => triggerCopy(entry)}
                onDoubleClick={() => onLoadEntry(entry)}
                className={`group flex items-center justify-between gap-3 px-4 py-3 cursor-pointer transition-colors duration-100 ease-out focus-visible:outline-none ${
                  isActive
                    ? 'bg-light-surface-container-low dark:bg-dark-surface-container-high'
                    : 'hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span
                    className={`h-6 inline-flex items-center justify-center px-2 rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant shrink-0 ${
                      isActive
                        ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface'
                        : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    <span className="font-label text-label-sm">{meta.label}</span>
                  </span>
                  <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface truncate">
                    {previewText}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {isActive ? (
                    <span className="h-7 inline-flex items-center justify-center gap-1.5 pl-2.5 pr-1.5 rounded-[6px] bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container">
                      <span className="font-label text-label-sm">
                        {isCopied ? 'Copied' : 'Copy'}
                      </span>
                      <Kbd variant="primary">
                        <KeyGlyph kind={isCopied ? 'check' : 'enter'} />
                      </Kbd>
                    </span>
                  ) : (
                    <>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums group-hover:hidden">
                        {formatRelativeTime(entry.createdAt)}
                      </span>
                      <span className="hidden group-hover:inline-flex h-7 items-center justify-center gap-1.5 pl-2.5 pr-1.5 rounded-[6px] bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface">
                        <span className="font-label text-label-sm">
                          {isCopied ? 'Copied' : 'Copy'}
                        </span>
                        <Kbd variant="surface">
                          <KeyGlyph kind={isCopied ? 'check' : 'enter'} />
                        </Kbd>
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Subtle Keyboard Navigation Footer */}
      <footer className="flex items-center justify-between gap-4 px-4 py-2 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
        <div className="flex items-center gap-4 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <span className="inline-flex items-center gap-1.5">
            <Kbd>
              <KeyGlyph kind="updown" />
            </Kbd>
            <span className="font-label text-label-sm">Navigate</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Kbd>
              <KeyGlyph kind="enter" />
            </Kbd>
            <span className="font-label text-label-sm">Copy to clipboard</span>
          </span>
        </div>
        <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
          Showing {filtered.length} of {entries.length}
        </span>
      </footer>
    </div>
  );
};
