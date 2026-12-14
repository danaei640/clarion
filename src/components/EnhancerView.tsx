import React, { useEffect, useRef, useState } from 'react';
import { MODE_CATALOG } from '../lib/defaultModes';
import { estimateTokens } from '../lib/promptUtils';
import type { ModeId } from '../lib/types';
import { Kbd, KeyGlyph } from './Kbd';
import { MarkdownOutput } from './MarkdownOutput';

interface EnhancerViewProps {
  input: string;
  modeId: ModeId;
  output: string;
  isStreaming: boolean;
  error: string | null;
  isMac: boolean;
  focusSignal: number;
  onInputChange: (value: string) => void;
  onModeChange: (mode: ModeId) => void;
  onEnhance: (overrideInput?: string) => void;
  onStop: () => void;
  onStartOver: () => void;
  onCopyAndHide: () => void;
}

export const EnhancerView: React.FC<EnhancerViewProps> = ({
  input,
  modeId,
  output,
  isStreaming,
  error,
  isMac,
  focusSignal,
  onInputChange,
  onModeChange,
  onEnhance,
  onStop,
  onStartOver,
  onCopyAndHide,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);
  const copyAndHideBtnRef = useRef<HTMLButtonElement>(null);
  const wasStreamingRef = useRef(false);

  const [isEditingSummary, setIsEditingSummary] = useState(false);
  const [editDraft, setEditDraft] = useState(input);
  const [copyFeedbackActive, setCopyFeedbackActive] = useState(false);

  const modGlyph = isMac ? '⌘' : '^';
  const modFullName = isMac ? 'Cmd+' : 'Ctrl+';
  const hasOutput = output.trim().length > 0;
  const isOutputState = hasOutput || isStreaming;

  const charCount = output.trim().length;
  const tokenCount = estimateTokens(output);

  useEffect(() => {
    if (!isOutputState) {
      setIsEditingSummary(false);
      textareaRef.current?.focus();
    }
  }, [focusSignal, isOutputState]);

  useEffect(() => {
    if (isEditingSummary) {
      editTextareaRef.current?.focus();
    }
  }, [isEditingSummary]);

  // Once streaming finishes with output, focus Copy & Hide so bare Enter copies & hides
  useEffect(() => {
    if (wasStreamingRef.current && !isStreaming && output.trim().length > 0 && !isEditingSummary) {
      copyAndHideBtnRef.current?.focus();
    }
    wasStreamingRef.current = isStreaming;
  }, [isStreaming, output, isEditingSummary]);

  // Shortcut: Cmd/Ctrl+E opens inline prompt editing in the output view
  useEffect(() => {
    if (!isOutputState || isEditingSummary) return;
    const handleEditShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setEditDraft(input);
        setIsEditingSummary(true);
      }
    };
    window.addEventListener('keydown', handleEditShortcut);
    return () => window.removeEventListener('keydown', handleEditShortcut);
  }, [isOutputState, isEditingSummary, input]);

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!isStreaming) {
        onEnhance();
      }
      return;
    }

    if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const idx = MODE_CATALOG.findIndex((m) => m.id === modeId);
      const delta = e.shiftKey ? -1 : 1;
      const nextIdx = (idx + delta + MODE_CATALOG.length) % MODE_CATALOG.length;
      onModeChange(MODE_CATALOG[nextIdx].id);
    }
  };

  const openInlineEdit = () => {
    setEditDraft(input);
    setIsEditingSummary(true);
  };

  const cancelInlineEdit = () => {
    setIsEditingSummary(false);
    setEditDraft(input);
  };

  const applyInlineEdit = () => {
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    onInputChange(trimmed);
    setIsEditingSummary(false);
    onEnhance(trimmed);
  };

  const handleInlineEditKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      applyInlineEdit();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelInlineEdit();
    }
  };

  const handleCopyClick = () => {
    if (!hasOutput || isStreaming) return;
    setCopyFeedbackActive(true);
    onCopyAndHide();
    window.setTimeout(() => setCopyFeedbackActive(false), 1200);
  };

  // Screen 2: Enhanced Output State (Compact Single-Line Input Summary + Output Pane + Zero-Shift Edit Overlay)
  if (isOutputState) {
    return (
      <div className="flex flex-col">
        <div className="relative flex flex-col">
          {/* Compact Single-Line Input Summary (Truncated with Ellipsis, Hover/Focus to Edit) */}
          <section
            id="input-summary-section"
            aria-label="Original input"
            className="group relative px-6 py-4 bg-light-surface-container-low dark:bg-dark-surface-container-low/50 border-b border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-low transition-colors duration-100 ease-out"
          >
            <div id="prompt-display-row" className="w-full min-w-0">
              <p
                id="prompt-summary-text"
                dir="auto"
                title={input}
                className="w-full truncate font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                {input}
              </p>

              <button
                id="edit-prompt-btn"
                type="button"
                onClick={openInlineEdit}
                title={`Edit prompt (${modFullName}E)`}
                className="absolute top-1/2 -translate-y-1/2 right-4 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto inline-flex items-center gap-1.5 px-2 py-1 rounded-[6px] bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-opacity duration-100 cursor-pointer shadow-xs"
              >
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                  edit
                </span>
                <span className="font-label text-label-sm">Edit</span>
                <Kbd variant="surface">{modGlyph}E</Kbd>
              </button>
            </div>
          </section>

          {/* Inline Error Alert if regeneration fails */}
          {error && (
            <div
              role="alert"
              className="px-6 py-2.5 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-error-container dark:bg-dark-error-container/50 flex items-center justify-between gap-3 font-body text-body-md text-light-on-error-container dark:text-dark-on-error-container"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
                  error
                </span>
                <span className="truncate sm:whitespace-normal">{error}</span>
              </div>
              <button
                type="button"
                onClick={() => onEnhance()}
                className="px-2.5 py-1 rounded-[6px] font-label text-label-md bg-light-surface/60 dark:bg-dark-surface/50 hover:bg-light-surface dark:hover:bg-dark-surface transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Enhanced English Output Pane */}
          <section
            aria-label="Enhanced English prompt"
            aria-hidden={isEditingSummary}
            className="px-6 py-5 bg-light-surface dark:bg-dark-surface flex flex-col gap-3 max-h-96 overflow-y-auto clarion-scroll"
          >
            <MarkdownOutput content={output} isStreaming={isStreaming} />
          </section>

          {/* Zero-Shift Edit Overlay covering the Input Summary + Enhanced Prompt Space */}
          {isEditingSummary && (
            <div
              id="prompt-edit-row"
              role="region"
              aria-label="Edit original prompt"
              className="absolute inset-0 z-20 flex flex-col gap-3 px-6 py-4 bg-light-surface/95 dark:bg-dark-surface/95 backdrop-blur-xs"
            >
              <label htmlFor="edit-prompt-textarea" className="sr-only">
                Edit prompt
              </label>
              <textarea
                ref={editTextareaRef}
                id="edit-prompt-textarea"
                dir="auto"
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                onKeyDown={handleInlineEditKeyDown}
                className="flex-1 min-h-0 w-full resize-none bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-accent rounded-[8px] px-3 py-2.5 font-body text-body-lg text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:ring-1 focus:ring-accent clarion-scroll"
              />
            </div>
          )}
        </div>

        {/* Single-Row Footer (Zero Layout Shift from Input State) */}
        <footer className="flex items-center justify-between gap-2 px-3 py-3 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
          {isEditingSummary ? (
            <>
              <button
                id="cancel-edit-btn"
                type="button"
                onClick={cancelInlineEdit}
                className="h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 cursor-pointer"
              >
                <span className="font-label text-label-md">Cancel</span>
                <Kbd variant="surface">Esc</Kbd>
              </button>

              <button
                id="apply-edit-btn"
                type="button"
                onClick={applyInlineEdit}
                disabled={!editDraft.trim()}
                className="h-8 inline-flex items-center justify-center gap-2 px-3 rounded-[8px] bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container hover:opacity-95 disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-opacity duration-100 cursor-pointer"
              >
                <span className="font-label text-label-md">Apply</span>
                <Kbd variant="primary">
                  <span>{modGlyph}</span>
                  <KeyGlyph kind="enter" />
                </Kbd>
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0">
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={onStop}
                    className="h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      stop
                    </span>
                    <span className="font-label text-label-md">Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onEnhance()}
                    className="h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      refresh
                    </span>
                    <span className="font-label text-label-md">Regenerate</span>
                    <Kbd variant="surface">{modGlyph}R</Kbd>
                  </button>
                )}

                <button
                  id="start-over-btn"
                  type="button"
                  onClick={onStartOver}
                  title="Clear and start a new prompt"
                  className="h-8 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    restart_alt
                  </span>
                  <span className="font-label text-label-md">Start Over</span>
                </button>

                <span className="hidden sm:inline font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums truncate ml-1">
                  {tokenCount} tokens · {charCount} chars
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  ref={copyAndHideBtnRef}
                  id="copy-hide-btn"
                  type="button"
                  disabled={!hasOutput || isStreaming}
                  onClick={handleCopyClick}
                  className="h-8 inline-flex items-center justify-center gap-2 px-3 rounded-[8px] bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container hover:opacity-95 disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-opacity duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span id="copy-hide-label" className="font-label text-label-md">
                    {copyFeedbackActive ? 'Copied!' : 'Copy & Hide'}
                  </span>
                  <Kbd id="copy-hide-kbd" variant="primary">
                    <KeyGlyph kind={copyFeedbackActive ? 'check' : 'enter'} />
                  </Kbd>
                </button>
              </div>
            </>
          )}
        </footer>
      </div>
    );
  }

  // Screen 1: Main Input Overlay (Single-Row Footer Variant)
  return (
    <div className="flex flex-col">
      {/* Main Input Area */}
      <section className="p-6 bg-light-surface dark:bg-dark-surface">
        <label htmlFor="rough-prompt-input" className="sr-only">
          Rough prompt input
        </label>
        <textarea
          ref={textareaRef}
          id="rough-prompt-input"
          dir="auto"
          rows={7}
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={handleTextareaKeyDown}
          placeholder="Write your rough idea in any language..."
          className="w-full resize-none bg-transparent border-0 p-0 font-body text-body-lg text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:outline-none focus:ring-0 clarion-scroll min-h-[180px]"
        />
      </section>

      {/* Inline Error Alert */}
      {error && (
        <div
          role="alert"
          className="px-4 py-2.5 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-error-container dark:bg-dark-error-container/50 flex items-center justify-between gap-3 font-body text-body-md text-light-on-error-container dark:text-dark-on-error-container"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
              error
            </span>
            <span className="truncate sm:whitespace-normal">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => onEnhance()}
            className="px-2.5 py-1 rounded-[6px] font-label text-label-md bg-light-surface/60 dark:bg-dark-surface/50 hover:bg-light-surface dark:hover:bg-dark-surface transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Single-Row Footer */}
      <footer className="flex items-center justify-between gap-2 px-3 py-3 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
        <div className="overflow-x-auto min-w-0">
          <div
            role="tablist"
            aria-label="Prompt enhancement mode"
            className="h-8 inline-flex items-center gap-1 p-0.5 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant"
          >
            {MODE_CATALOG.map((mode) => {
              const active = mode.id === modeId;
              return (
                <button
                  key={mode.id}
                  id={`tab-${mode.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  title={`${mode.summary} (${modFullName}${mode.shortcutIndex})`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onModeChange(mode.id);
                    textareaRef.current?.focus();
                  }}
                  className={`h-full inline-flex items-center justify-center gap-1 px-1.5 rounded-[5px] border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border-light-outline-variant dark:border-dark-outline-variant'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant border-transparent hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  {active && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span className="font-label text-label-md">{mode.label}</span>
                  <Kbd
                    variant="inline"
                    className={
                      active
                        ? 'text-light-on-surface dark:text-dark-on-surface'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface/75'
                    }
                  >
                    {modGlyph}
                    {mode.shortcutIndex}
                  </Kbd>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            id="enhance-btn"
            type="button"
            onClick={() => onEnhance()}
            className="h-8 inline-flex items-center justify-center gap-2 px-3 rounded-[8px] bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-opacity duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="font-label text-label-md">Enhance</span>
            <Kbd variant="primary">
              <span>{modGlyph}</span>
              <KeyGlyph kind="enter" />
            </Kbd>
          </button>
        </div>
      </footer>
    </div>
  );
};
