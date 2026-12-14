import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CredentialsEnvModal } from './components/CredentialsEnvModal';
import { EnhancerView } from './components/EnhancerView';
import { HistoryView } from './components/HistoryView';
import { HotkeyTokenCap, Kbd } from './components/Kbd';
import { MenuBar, type OverlayTab } from './components/MenuBar';
import { PromptsFolderModal } from './components/PromptsFolderModal';
import { SettingsView } from './components/SettingsView';
import { MODE_CATALOG } from './lib/defaultModes';
import {
  addHistoryEntry,
  countWords,
  CREDENTIALS_ENV_TEMPLATE,
  DEFAULT_SETTINGS,
  detectTextDirection,
  matchesHotkey,
  splitHotkeyTokens,
} from './lib/promptUtils';
import {
  copyAndHideNative,
  handleHeaderDragMouseDown,
  hideNativeWindow,
  isNativeFloatingMode,
  isTauriRuntime,
  loadInitialConfig,
  loadModesFromRuntime,
  openCredentialsFile,
  openPromptsFolderNatively,
  reloadCredentialStatus,
  resetDefaultModesInRuntime,
  saveModeFileInRuntime,
  saveProviderSettings,
  startEnhanceStream,
  subscribeNativeWindowEvents,
  testProviderConnection,
  type StreamEnhanceHandle,
} from './lib/runtime';
import { StreamCoalescer } from './lib/streamCoalescer';
import type {
  ConnectionTestResult,
  HistoryEntry,
  ModeFileRecord,
  ModeId,
  ProviderSettings,
  ServerKeyStatus,
} from './lib/types';

const HISTORY_STORAGE_KEY = 'clarion.history.v1';

function loadLocalHistory(): HistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]).slice(0, 30) : [];
  } catch {
    return [];
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for restricted iframe clipboard contexts
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const isMac = useMemo(
    () =>
      typeof navigator !== 'undefined' &&
      /Mac|iPod|iPhone|iPad/i.test(navigator.platform || navigator.userAgent),
    []
  );

  const isTauri = useMemo(() => isTauriRuntime(), []);
  const isNativeFloating = useMemo(() => isNativeFloatingMode(), []);

  const [isOverlayOpen, setIsOverlayOpen] = useState(true);
  const [isWindowVisible, setIsWindowVisible] = useState(() =>
    typeof document !== 'undefined' ? !document.hidden : true
  );
  const [activeTab, setActiveTab] = useState<OverlayTab>('enhancer');
  const [focusSignal, setFocusSignal] = useState(0);

  const [input, setInput] = useState('');
  const [modeId, setModeId] = useState<ModeId>('general');
  const [output, setOutput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [history, setHistory] = useState<HistoryEntry[]>(loadLocalHistory);
  const [settings, setSettings] = useState<ProviderSettings>(DEFAULT_SETTINGS);
  const [serverKeys, setServerKeys] = useState<ServerKeyStatus>({
    gemini: true,
    openai: false,
    anthropic: false,
  });
  const [modesDir, setModesDir] = useState('');
  const [modes, setModes] = useState<ModeFileRecord[]>([]);
  const [promptsModalOpen, setPromptsModalOpen] = useState(false);
  const [credentialsModalOpen, setCredentialsModalOpen] = useState(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [lastCopiedText, setLastCopiedText] = useState<string>('');
  const [pasteTargetText, setPasteTargetText] = useState<string>('');

  const streamHandleRef = useRef<StreamEnhanceHandle | null>(null);
  const streamSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const coalescerRef = useRef<StreamCoalescer | null>(null);

  if (!coalescerRef.current) {
    coalescerRef.current = new StreamCoalescer({
      onFlush: (text) => setOutput(text),
    });
  }

  const isEffectivelyVisible = isOverlayOpen && isWindowVisible;

  // Strictly follow OS system color-scheme preference (no manual theme toggle)
  useEffect(() => {
    const root = document.documentElement;
    if (isNativeFloating) {
      root.classList.add('clarion-native-transparent');
    } else {
      root.classList.remove('clarion-native-transparent');
    }

    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const syncTheme = (matchesDark: boolean) => {
      root.classList.toggle('dark', matchesDark);
    };
    syncTheme(media.matches);

    const onChange = (event: MediaQueryListEvent) => syncTheme(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [isNativeFloating]);

  // Battery-efficient idle state: pause CSS animations & stream UI flushes when hidden
  useEffect(() => {
    document.documentElement.classList.toggle('clarion-hidden', !isEffectivelyVisible);
    coalescerRef.current?.setVisible(isEffectivelyVisible);
  }, [isEffectivelyVisible]);

  // Track browser/WebView document visibility for zero-work background buffering
  useEffect(() => {
    const onVisibility = () => {
      setIsWindowVisible(!document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Subscribe to native Tauri window focus, visibility, and tray settings events
  useEffect(() => {
    if (!isTauri) return;
    let cleanup: (() => void) | undefined;
    void subscribeNativeWindowEvents({
      onFocused: () => {
        setIsWindowVisible(true);
        setIsOverlayOpen(true);
        setFocusSignal((n) => n + 1);
      },
      onOpenSettings: () => {
        setIsWindowVisible(true);
        setIsOverlayOpen(true);
        setActiveTab('settings');
      },
      onVisibilityChange: (visible) => {
        setIsWindowVisible(visible);
        if (visible) {
          setIsOverlayOpen(true);
        }
      },
    }).then((fn) => {
      cleanup = fn;
    });

    return () => {
      cleanup?.();
    };
  }, [isTauri]);

  // Dispose any queued animation frame on unmount
  useEffect(() => {
    return () => {
      coalescerRef.current?.dispose();
    };
  }, []);

  // Persist last-30 local history
  useEffect(() => {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // Ignore storage errors
    }
  }, [history]);

  // Fetch initial settings and disk-backed `.md` modes
  const fetchModes = useCallback(async () => {
    const data = await loadModesFromRuntime();
    if (!data) return;
    setModesDir(data.modesDir);
    setModes(data.modes);
  }, []);

  useEffect(() => {
    void fetchModes();
    void loadInitialConfig().then((data) => {
      if (!data) return;
      setSettings(data.settings);
      setServerKeys(data.hasServerKeys);
    });
  }, [fetchModes]);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2200);
  }, []);

  /**
   * Hides the floating dialog while preserving ALL state and letting any active
   * generation continue silently in the background with zero UI redraws.
   */
  const handleHideOverlay = useCallback(() => {
    if (isTauri) {
      setIsWindowVisible(false);
      void hideNativeWindow();
      return;
    }
    setIsOverlayOpen(false);
  }, [isTauri]);

  /**
   * Explicitly stops an in-flight generation (only triggered by the Stop button).
   */
  const handleStop = useCallback(() => {
    streamSeqRef.current += 1;
    streamHandleRef.current?.cancel();
    streamHandleRef.current = null;
    coalescerRef.current?.finish();
    setIsStreaming(false);
  }, []);

  const handleEnhance = useCallback(
    async (overrideInput?: string) => {
      const trimmed = (overrideInput ?? input).trim();
      if (!trimmed) {
        setError('Enter a prompt in any language before enhancing.');
        return;
      }

      // Cancel any superseded previous stream cleanly
      streamHandleRef.current?.cancel();
      const seq = ++streamSeqRef.current;

      const coalescer = coalescerRef.current!;
      coalescer.reset(isEffectivelyVisible);

      setError(null);
      setOutput('');
      setIsStreaming(true);

      let failed = false;
      const handle = startEnhanceStream({
        input: trimmed,
        modeId,
        onChunk: (delta) => {
          if (seq !== streamSeqRef.current) return;
          coalescer.push(delta);
        },
        onError: (message) => {
          if (seq !== streamSeqRef.current) return;
          failed = true;
          setError(message);
        },
      });
      streamHandleRef.current = handle;

      try {
        await handle.finished;
        if (seq !== streamSeqRef.current || failed) return;

        const finalOutput = coalescer.finish().trim();
        if (finalOutput) {
          const entry: HistoryEntry = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            modeId,
            rawInput: trimmed,
            enhancedOutput: finalOutput,
            inputDir: detectTextDirection(trimmed),
            createdAt: Date.now(),
            wordCount: countWords(finalOutput),
          };
          setHistory((prev) => addHistoryEntry(prev, entry));
        }
      } finally {
        if (seq === streamSeqRef.current) {
          streamHandleRef.current = null;
          setIsStreaming(false);
        }
      }
    },
    [input, modeId, isEffectivelyVisible]
  );

  const resetEnhancerState = useCallback(() => {
    streamSeqRef.current += 1;
    streamHandleRef.current?.cancel();
    streamHandleRef.current = null;
    coalescerRef.current?.reset(isEffectivelyVisible);
    setIsStreaming(false);
    setInput('');
    setOutput('');
    setError(null);
  }, [isEffectivelyVisible]);

  const handleStartOver = useCallback(() => {
    resetEnhancerState();
    setFocusSignal((n) => n + 1);
  }, [resetEnhancerState]);

  const handleCopyAndHide = useCallback(async () => {
    if (!output.trim() || isStreaming) return;
    setLastCopiedText(output);
    if (isTauri) {
      setIsWindowVisible(false);
      const ok = await copyAndHideNative(output);
      if (ok) {
        resetEnhancerState();
        return;
      }
    }
    await copyTextToClipboard(output);
    handleHideOverlay();
    resetEnhancerState();
    showToast('Copied to clipboard — ready to paste');
  }, [output, isStreaming, isTauri, handleHideOverlay, resetEnhancerState, showToast]);

  const openEnhancer = useCallback(() => {
    setActiveTab('enhancer');
    setIsOverlayOpen(true);
    setIsWindowVisible(true);
    setFocusSignal((n) => n + 1);
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (promptsModalOpen || credentialsModalOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPromptsModalOpen(false);
          setCredentialsModalOpen(false);
        }
        return;
      }

      if (!isTauri && matchesHotkey(e, settings.hotkey)) {
        e.preventDefault();
        setIsOverlayOpen((prev) => {
          const next = !prev;
          if (next) {
            setFocusSignal((n) => n + 1);
          }
          return next;
        });
        return;
      }

      if (!isOverlayOpen) return;

      // Escape returns from sub-views to Enhancer, or hides the overlay WITHOUT
      // canceling any active background generation (memory & stream stay alive).
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        if (activeTab !== 'enhancer') {
          setActiveTab('enhancer');
          setFocusSignal((n) => n + 1);
        } else {
          handleHideOverlay();
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        const idx = Number(e.key) - 1;
        const targetMode = MODE_CATALOG[idx];
        if (targetMode) {
          setModeId(targetMode.id);
          if (activeTab !== 'enhancer') {
            setActiveTab('enhancer');
          }
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setActiveTab((prev) => (prev === 'settings' ? 'enhancer' : 'settings'));
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'h' && !e.shiftKey) {
        e.preventDefault();
        setActiveTab((prev) => (prev === 'history' ? 'enhancer' : 'history'));
        return;
      }

      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'r' &&
        !e.shiftKey &&
        activeTab === 'enhancer' &&
        output.trim().length > 0 &&
        !isStreaming
      ) {
        e.preventDefault();
        void handleEnhance();
        return;
      }

      const activeTag = (document.activeElement?.tagName ?? '').toLowerCase();
      const isEditingField =
        activeTag === 'textarea' || activeTag === 'input' || activeTag === 'select';
      if (
        e.key === 'Enter' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey &&
        !isEditingField &&
        activeTab === 'enhancer' &&
        output.trim().length > 0 &&
        !isStreaming
      ) {
        e.preventDefault();
        void handleCopyAndHide();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeTab,
    credentialsModalOpen,
    handleCopyAndHide,
    handleEnhance,
    handleHideOverlay,
    isOverlayOpen,
    isStreaming,
    isTauri,
    output,
    promptsModalOpen,
    settings.hotkey,
  ]);

  const handleSaveSettings = async (next: ProviderSettings) => {
    const saved = await saveProviderSettings(next);
    setSettings(saved);
  };

  const handleTestConnection = async (
    candidate: ProviderSettings
  ): Promise<ConnectionTestResult> => {
    return testProviderConnection(candidate);
  };

  const handleSaveModeFile = async (targetModeId: ModeId, content: string) => {
    const updated = await saveModeFileInRuntime(targetModeId, content);
    setModes((prev) => prev.map((item) => (item.id === targetModeId ? updated : item)));
  };

  const handleResetDefaultPrompts = async () => {
    const data = await resetDefaultModesInRuntime();
    if (!data) return;
    setModesDir(data.modesDir);
    setModes(data.modes);
    showToast('Default .md mode prompts restored');
  };

  const handleOpenPromptsFolder = useCallback(async () => {
    const openedNatively = await openPromptsFolderNatively();
    if (openedNatively) {
      showToast('Opened prompts folder');
      return;
    }
    void fetchModes();
    setPromptsModalOpen(true);
  }, [fetchModes, showToast]);

  const handleReloadCredentialStatus = useCallback(async () => {
    const next = await reloadCredentialStatus();
    if (next) {
      setServerKeys(next);
    }
    showToast('Credential status refreshed');
  }, [showToast]);

  const handleOpenCredentialsFile = useCallback(async () => {
    const result = await openCredentialsFile();
    if (result.openedNatively) {
      showToast('Opened ~/.config/clarion/.env');
      return;
    }
    setCredentialsModalOpen(true);
  }, [showToast]);

  const hotkeyTokens = useMemo(
    () => splitHotkeyTokens(settings.hotkey, isMac),
    [settings.hotkey, isMac]
  );

  const requestStatus: 'ready' | 'generating' | 'error' =
    isStreaming || isTestingConnection ? 'generating' : error ? 'error' : 'ready';

  const statusDotClass =
    requestStatus === 'generating'
      ? 'bg-accent animate-pulse'
      : requestStatus === 'error'
        ? 'bg-light-error dark:bg-dark-error'
        : 'bg-light-success dark:bg-dark-success';

  const statusAriaLabel =
    requestStatus === 'generating'
      ? 'Generating request'
      : requestStatus === 'error'
        ? 'Request error'
        : 'Request ready';

  const floatingDialogCard = (
    <motion.main
      key="spotlight-overlay"
      role="dialog"
      aria-label={
        activeTab === 'history'
          ? 'Prompt History'
          : activeTab === 'settings'
            ? 'Settings'
            : 'Prompt Enhancer'
      }
      initial={{ opacity: 0, y: 14, scale: 0.985 }}
      animate={
        isEffectivelyVisible
          ? { opacity: 1, y: 0, scale: 1 }
          : { opacity: 0, y: 10, scale: 0.985 }
      }
      exit={{ opacity: 0, y: 8, scale: 0.985 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className={`w-[680px] ${
        isNativeFloating ? 'max-w-[calc(100vw-96px)]' : 'max-w-[calc(100vw-24px)]'
      } rounded-window bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden flex flex-col shadow-[0_18px_40px_-10px_rgba(0,0,0,0.22)] dark:shadow-[0_20px_48px_-10px_rgba(0,0,0,0.68)]`}
    >
      {/* Header: Draggable in native Tauri desktop windows (HistoryView renders its own draggable search header) */}
      {activeTab !== 'history' && (
        <header
          data-tauri-drag-region
          onMouseDown={handleHeaderDragMouseDown}
          className="flex items-center justify-between gap-3 px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low"
        >
          {activeTab === 'settings' ? (
            <>
              <div data-tauri-drag-region className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('enhancer');
                    setFocusSignal((n) => n + 1);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-[8px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 ease-out cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    arrow_back
                  </span>
                  <span className="font-label text-label-md">Back</span>
                </button>
                <span
                  data-tauri-drag-region
                  className="text-light-outline-variant dark:text-dark-outline-variant"
                  aria-hidden="true"
                >
                  /
                </span>
                <h1
                  data-tauri-drag-region
                  className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface capitalize shrink-0"
                >
                  {activeTab}
                </h1>

                <div data-tauri-drag-region className="inline-flex items-center gap-2 ml-2 min-w-0">
                  <span
                    role="status"
                    data-request-status={requestStatus}
                    aria-label={statusAriaLabel}
                    className={`w-2 h-2 rounded-full inline-block shrink-0 ${statusDotClass}`}
                  />
                  <span
                    data-tauri-drag-region
                    className="font-mono text-mono-md text-light-on-surface-variant dark:text-dark-on-surface-variant truncate"
                  >
                    {settings.model}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('enhancer');
                  setFocusSignal((n) => n + 1);
                }}
                aria-label="Close view"
                className="inline-flex items-center gap-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-100 ease-out shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-[4px]"
              >
                <Kbd>Esc</Kbd>
                <span className="font-label text-label-md">Close</span>
              </button>
            </>
          ) : (
            <>
              <div data-tauri-drag-region className="flex items-center gap-3 min-w-0">
                <h1
                  data-tauri-drag-region
                  className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface shrink-0"
                >
                  Prompt Enhancer
                </h1>

                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  title={`Active model: ${settings.model} · Click to configure`}
                  className="inline-flex items-center gap-2 min-w-0 rounded-[6px] px-1 py-0.5 hover:bg-light-surface-container-high/60 dark:hover:bg-dark-surface-container-high/60 transition-colors duration-100 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span
                    role="status"
                    data-request-status={requestStatus}
                    aria-label={statusAriaLabel}
                    className={`w-2 h-2 rounded-full inline-block shrink-0 ${statusDotClass}`}
                  />
                  <span className="font-mono text-mono-md text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {settings.model}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  aria-label="Open history"
                  title={`History (${isMac ? '⌘H' : 'Ctrl+H'})`}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-100 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    history
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  aria-label="Open settings"
                  title={`Settings (${isMac ? '⌘,' : 'Ctrl+,'})`}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-100 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    settings
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleHideOverlay}
                  aria-label="Close overlay"
                  className="inline-flex items-center gap-1.5 h-8 px-2 ml-1 rounded-[8px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Kbd>Esc</Kbd>
                  <span className="font-label text-label-md hidden sm:inline">Close</span>
                </button>
              </div>
            </>
          )}
        </header>
      )}

      {/* Active Overlay View */}
      {activeTab === 'enhancer' && (
        <EnhancerView
          input={input}
          modeId={modeId}
          output={output}
          isStreaming={isStreaming}
          error={error}
          isMac={isMac}
          focusSignal={focusSignal}
          onInputChange={setInput}
          onModeChange={setModeId}
          onEnhance={handleEnhance}
          onStop={handleStop}
          onStartOver={handleStartOver}
          onCopyAndHide={handleCopyAndHide}
        />
      )}

      {activeTab === 'history' && (
        <HistoryView
          entries={history}
          onBack={() => {
            setActiveTab('enhancer');
            setFocusSignal((n) => n + 1);
          }}
          onCopyEntry={async (entry) => {
            setLastCopiedText(entry.enhancedOutput);
            if (isTauri) {
              setIsWindowVisible(false);
              const ok = await copyAndHideNative(entry.enhancedOutput);
              if (ok) return;
            }
            await copyTextToClipboard(entry.enhancedOutput);
            showToast('Copied prompt to clipboard');
          }}
          onLoadEntry={(entry) => {
            setInput(entry.rawInput);
            setModeId(entry.modeId);
            setOutput(entry.enhancedOutput);
            setError(null);
            setActiveTab('enhancer');
          }}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsView
          settings={settings}
          serverKeys={serverKeys}
          isMac={isMac}
          modes={modes}
          onSaveSettings={handleSaveSettings}
          onTestConnection={handleTestConnection}
          onTestingChange={setIsTestingConnection}
          onOpenCredentialsFile={() => void handleOpenCredentialsFile()}
          onOpenPromptsFolder={() => void handleOpenPromptsFolder()}
          onResetDefaultPrompts={handleResetDefaultPrompts}
        />
      )}
    </motion.main>
  );

  // Native Tauri frameless transparent floating dialog — zero outer chrome or wasted frame
  if (isNativeFloating) {
    return (
      <div
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            handleHideOverlay();
          }
        }}
        className="min-h-screen w-full flex items-center justify-center p-12 bg-transparent text-light-on-surface dark:text-dark-on-surface"
      >
        {floatingDialogCard}

        <PromptsFolderModal
          isOpen={promptsModalOpen}
          modesDir={modesDir}
          modes={modes}
          onClose={() => setPromptsModalOpen(false)}
          onSaveMode={handleSaveModeFile}
        />

        <CredentialsEnvModal
          isOpen={credentialsModalOpen}
          serverKeys={serverKeys}
          onClose={() => setCredentialsModalOpen(false)}
          onCopyTemplate={async () => {
            await copyTextToClipboard(CREDENTIALS_ENV_TEMPLATE);
            showToast('Copied .env template to clipboard');
          }}
          onReloadStatus={handleReloadCredentialStatus}
        />

        <AnimatePresence>
          {toastMessage && (
            <motion.div
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.14, ease: [0.2, 0, 0, 1] }}
              className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-[8px] bg-light-on-surface dark:bg-dark-surface-container-high border border-transparent dark:border-dark-outline-variant text-light-surface dark:text-dark-on-surface font-label text-label-md shadow-xl inline-flex items-center gap-2 whitespace-nowrap"
            >
              <span
                className="material-symbols-outlined text-[16px] text-dark-success"
                aria-hidden="true"
              >
                check_circle
              </span>
              <span>{toastMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-light-surface-container-low dark:bg-dark-surface-container-lowest text-light-on-surface dark:text-dark-on-surface transition-colors duration-100 ease-out">
      {/* Web Preview Simulated Menu Bar / System Tray */}
      <MenuBar
        isOverlayOpen={isOverlayOpen}
        activeTab={activeTab}
        hotkey={settings.hotkey}
        isMac={isMac}
        isGeneratingInBackground={!isOverlayOpen && isStreaming}
        onToggleOverlay={() => {
          setIsOverlayOpen((prev) => {
            const next = !prev;
            if (next) setFocusSignal((n) => n + 1);
            return next;
          });
        }}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setIsOverlayOpen(true);
          if (tab === 'enhancer') {
            setFocusSignal((n) => n + 1);
          }
        }}
        onHideOverlay={handleHideOverlay}
      />

      {/* Centered Desktop Stage */}
      <div
        onMouseDown={(e) => {
          if (isOverlayOpen && e.target === e.currentTarget) {
            handleHideOverlay();
          }
        }}
        className="flex-1 w-full flex items-center justify-center p-6"
      >
        <AnimatePresence mode="wait">
          {isOverlayOpen ? (
            floatingDialogCard
          ) : (
            /* Hidden-to-Tray Desktop Standby State */
            <motion.section
              key="tray-hidden-state"
              aria-label="Desktop tray standby"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
              className="w-full max-w-[560px] text-center space-y-6"
            >
              <div className="space-y-2">
                <h1 className="font-headline text-[20px] leading-[28px] font-semibold tracking-[-0.2px] text-light-on-surface dark:text-dark-on-surface">
                  {isStreaming
                    ? 'Generating prompt in the background…'
                    : 'Clarion is ready in the menu bar'}
                </h1>
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant inline-flex flex-wrap items-center justify-center gap-1.5">
                  <span>Press</span>
                  <span className="inline-flex items-center gap-1">
                    {hotkeyTokens.map((token, idx) => (
                      <HotkeyTokenCap key={`${token}-${idx}`} token={token} />
                    ))}
                  </span>
                  <span>
                    {isStreaming
                      ? 'or click below to reopen without losing progress.'
                      : 'or click the tray button to summon the overlay.'}
                  </span>
                </p>
              </div>

              <div className="flex items-center justify-center">
                <button
                  type="button"
                  onClick={openEnhancer}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] font-label text-label-md bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container hover:opacity-95 transition-opacity duration-100 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span>{isStreaming ? 'Resume View' : 'Summon Clarion'}</span>
                </button>
              </div>

              {lastCopiedText && (
                <div className="text-left rounded-window bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant p-4 space-y-2">
                  <div className="flex items-center justify-between font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <label
                      htmlFor="clarion-paste-test"
                      className="text-light-on-surface dark:text-dark-on-surface"
                    >
                      Target AI app scratchpad
                    </label>
                    <button
                      type="button"
                      onClick={() => setPasteTargetText(lastCopiedText)}
                      className="text-accent hover:underline cursor-pointer"
                    >
                      Simulate paste
                    </button>
                  </div>
                  <textarea
                    id="clarion-paste-test"
                    rows={4}
                    value={pasteTargetText}
                    onChange={(e) => setPasteTargetText(e.target.value)}
                    placeholder={`Press ${isMac ? '⌘V' : 'Ctrl+V'} here to paste your enhanced English prompt...`}
                    className="w-full resize-none rounded-[8px] p-3 font-body text-body-md bg-light-surface-container-low dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </div>

      {/* File-Based Prompts Folder Inspector Modal */}
      <PromptsFolderModal
        isOpen={promptsModalOpen}
        modesDir={modesDir}
        modes={modes}
        onClose={() => setPromptsModalOpen(false)}
        onSaveMode={handleSaveModeFile}
      />

      {/* Credentials .env File Inspector / Setup Modal */}
      <CredentialsEnvModal
        isOpen={credentialsModalOpen}
        serverKeys={serverKeys}
        onClose={() => setCredentialsModalOpen(false)}
        onCopyTemplate={async () => {
          await copyTextToClipboard(CREDENTIALS_ENV_TEMPLATE);
          showToast('Copied .env template to clipboard');
        }}
        onReloadStatus={handleReloadCredentialStatus}
      />

      {/* Subtle Clipboard / Action Toast */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-[8px] bg-light-on-surface dark:bg-dark-surface-container-high border border-transparent dark:border-dark-outline-variant text-light-surface dark:text-dark-on-surface font-label text-label-md shadow-xl inline-flex items-center gap-2 whitespace-nowrap"
          >
            <span
              className="material-symbols-outlined text-[16px] text-dark-success"
              aria-hidden="true"
            >
              check_circle
            </span>
            <span>{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
