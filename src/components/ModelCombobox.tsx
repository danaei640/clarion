import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { filterModelOptions } from '../lib/promptUtils';
import { listProviderModels } from '../lib/runtime';
import type { ProviderKind, ProviderModelOption } from '../lib/types';

interface ModelComboboxProps {
  id?: string;
  value: string;
  provider: ProviderKind;
  baseUrl: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onCommit: (value: string) => void;
}

interface CacheEntry {
  models: ProviderModelOption[];
  endpoint: string;
  ok: boolean;
  message?: string;
}

export const ModelCombobox: React.FC<ModelComboboxProps> = ({
  id = 'model-id-input',
  value,
  provider,
  baseUrl,
  placeholder = 'e.g. gemini-4-hydrogen, gpt-4o-mini',
  onChange,
  onCommit,
}) => {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const cacheRef = useRef<Map<string, CacheEntry>>(new Map());
  const requestSeqRef = useRef(0);

  const [isOpen, setIsOpen] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState<ProviderModelOption[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const cacheKey = `${provider}::${baseUrl.trim()}`;

  const fetchModels = useCallback(
    async (forceRefresh = false) => {
      const cached = cacheRef.current.get(cacheKey);
      if (!forceRefresh && cached) {
        setModels(cached.models);
        setStatusMessage(cached.message ?? null);
        return;
      }

      const seq = ++requestSeqRef.current;
      setLoading(true);
      setStatusMessage(null);

      try {
        const data = await listProviderModels(provider, baseUrl);
        if (seq !== requestSeqRef.current) return;

        const nextEntry: CacheEntry = {
          models: Array.isArray(data.models) ? data.models : [],
          endpoint: data.source || '',
          ok: !data.error,
          message: data.error,
        };
        cacheRef.current.set(cacheKey, nextEntry);
        setModels(nextEntry.models);
        setStatusMessage(nextEntry.message ?? null);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setModels([]);
        setStatusMessage(
          err instanceof Error
            ? err.message
            : 'Unable to fetch models from provider API. You can still type any model ID.'
        );
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [baseUrl, cacheKey, provider]
  );

  // Pre-fetch or sync cached models whenever provider or baseUrl changes
  useEffect(() => {
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setModels(cached.models);
      setStatusMessage(cached.message ?? null);
    } else {
      setModels([]);
      setStatusMessage(null);
      void fetchModels(false);
    }
    setIsFiltering(false);
    setHighlightedIndex(-1);
  }, [cacheKey, fetchModels]);

  // Close dropdown on click outside
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setIsFiltering(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen]);

  const filteredModels = useMemo(() => {
    if (!isFiltering) return models;
    return filterModelOptions(models, value);
  }, [isFiltering, models, value]);

  const trimmedValue = value.trim();
  const hasExactMatch = useMemo(
    () => models.some((m) => m.id.toLowerCase() === trimmedValue.toLowerCase()),
    [models, trimmedValue]
  );
  const showCustomOption = Boolean(trimmedValue) && isFiltering && !hasExactMatch;
  const totalSelectable = filteredModels.length + (showCustomOption ? 1 : 0);

  // Keep highlighted item scrolled into view
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, isOpen]);

  const selectModel = (modelId: string) => {
    const clean = modelId.trim();
    onChange(clean);
    onCommit(clean);
    setIsOpen(false);
    setIsFiltering(false);
    setHighlightedIndex(-1);
  };

  const handleOpen = () => {
    setIsOpen(true);
    setIsFiltering(false);
    if (!cacheRef.current.has(cacheKey) && !loading) {
      void fetchModels(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = e.target.value;
    onChange(nextVal);
    setIsOpen(true);
    setIsFiltering(nextVal.trim().length > 0);
    setHighlightedIndex(nextVal.trim().length > 0 ? 0 : -1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        handleOpen();
        setHighlightedIndex(0);
        return;
      }
      if (totalSelectable > 0) {
        setHighlightedIndex((prev) => (prev + 1) % totalSelectable);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        handleOpen();
        setHighlightedIndex(Math.max(0, totalSelectable - 1));
        return;
      }
      if (totalSelectable > 0) {
        setHighlightedIndex((prev) => (prev <= 0 ? totalSelectable - 1 : prev - 1));
      }
      return;
    }

    if (e.key === 'Enter') {
      if (isOpen && highlightedIndex >= 0) {
        e.preventDefault();
        if (highlightedIndex < filteredModels.length) {
          selectModel(filteredModels[highlightedIndex].id);
        } else if (showCustomOption) {
          selectModel(trimmedValue);
        }
        return;
      }
      e.preventDefault();
      onCommit(trimmedValue);
      setIsOpen(false);
      setIsFiltering(false);
      return;
    }

    if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      setIsFiltering(false);
      setHighlightedIndex(-1);
      return;
    }

    if (e.key === 'Tab' && isOpen) {
      setIsOpen(false);
      setIsFiltering(false);
      setHighlightedIndex(-1);
    }
  };

  const activeOptionId =
    isOpen && highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined;

  const providerApiLabel =
    provider === 'openai-compatible'
      ? 'GET /models'
      : provider === 'anthropic'
        ? 'Anthropic /v1/models'
        : 'Gemini API models';

  return (
    <div ref={containerRef} className="relative sm:col-span-3 w-full">
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onFocus={handleOpen}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          onCommit(value.trim());
        }}
        placeholder={placeholder}
        className="w-full h-9 pl-3 pr-9 rounded-[8px] bg-light-surface-container-low dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent"
      />

      <button
        type="button"
        tabIndex={-1}
        aria-label={isOpen ? 'Close model list' : 'Show provider models'}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (isOpen) {
            setIsOpen(false);
            setIsFiltering(false);
            setHighlightedIndex(-1);
          } else {
            inputRef.current?.focus();
            handleOpen();
          }
        }}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-6 h-6 rounded-[6px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors duration-100 ease-out cursor-pointer"
      >
        <span
          className={`material-symbols-outlined text-[16px] transition-transform duration-150 ease-out ${
            loading ? 'animate-spin' : isOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        >
          {loading ? 'progress_activity' : 'expand_more'}
        </span>
      </button>

      {isOpen && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-[10px] bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant shadow-[0_12px_32px_-8px_rgba(0,0,0,0.22)] dark:shadow-[0_16px_36px_-8px_rgba(0,0,0,0.65)] overflow-hidden">
          {/* Compact Dropdown Meta Header */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              {loading
                ? `Fetching ${providerApiLabel}...`
                : `${providerApiLabel} · ${filteredModels.length} ${
                    filteredModels.length === 1 ? 'model' : 'models'
                  }`}
            </span>
            <button
              type="button"
              tabIndex={-1}
              disabled={loading}
              aria-label="Refresh provider models"
              title="Refresh models from provider API"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void fetchModels(true)}
              className="inline-flex items-center justify-center w-5 h-5 rounded-[4px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high disabled:opacity-40 transition-colors duration-100 ease-out cursor-pointer shrink-0"
            >
              <span
                className={`material-symbols-outlined text-[14px] ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              >
                refresh
              </span>
            </button>
          </div>

          <ul
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label="Available models"
            className="max-h-[176px] overflow-y-auto py-1"
          >
            {loading && filteredModels.length === 0 ? (
              <li className="px-3 py-2.5 font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-2">
                <span
                  className="material-symbols-outlined text-[15px] text-accent animate-spin"
                  aria-hidden="true"
                >
                  progress_activity
                </span>
                <span>Loading models from provider API...</span>
              </li>
            ) : (
              <>
                {filteredModels.map((model, idx) => {
                  const isSelected = model.id === trimmedValue;
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <li
                      key={model.id}
                      id={`${listboxId}-opt-${idx}`}
                      role="option"
                      aria-selected={isSelected}
                      data-option-index={idx}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => selectModel(model.id)}
                      className={`px-3 py-1.5 flex items-center justify-between gap-2 cursor-pointer transition-colors duration-75 ${
                        isHighlighted
                          ? 'bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface'
                          : 'text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-baseline gap-2">
                        <span className="font-mono text-mono-md truncate">{model.id}</span>
                        {model.displayName && (
                          <span className="font-body text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                            {model.displayName}
                          </span>
                        )}
                      </div>
                      {isSelected && (
                        <span
                          className="material-symbols-outlined text-[15px] text-accent shrink-0"
                          aria-hidden="true"
                        >
                          check
                        </span>
                      )}
                    </li>
                  );
                })}

                {showCustomOption && (
                  <li
                    id={`${listboxId}-opt-${filteredModels.length}`}
                    role="option"
                    aria-selected={false}
                    data-option-index={filteredModels.length}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlightedIndex(filteredModels.length)}
                    onClick={() => selectModel(trimmedValue)}
                    className={`px-3 py-1.5 flex items-center justify-between gap-2 cursor-pointer border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 transition-colors duration-75 ${
                      highlightedIndex === filteredModels.length
                        ? 'bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high/60'
                    }`}
                  >
                    <span className="font-mono text-mono-md truncate">
                      Use &ldquo;{trimmedValue}&rdquo;
                    </span>
                    <span className="font-label text-label-sm text-accent shrink-0">Custom</span>
                  </li>
                )}

                {filteredModels.length === 0 && !showCustomOption && (
                  <li className="px-3 py-2.5 font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {statusMessage || 'No matching models returned. Type any model ID directly.'}
                  </li>
                )}

                {filteredModels.length === 0 && showCustomOption && statusMessage && (
                  <li className="px-3 py-1.5 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {statusMessage}
                  </li>
                )}
              </>
            )}
          </ul>
        </div>
      )}
    </div>
  );
};
