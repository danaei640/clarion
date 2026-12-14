import React, { useEffect, useState } from 'react';
import {
  getDefaultBaseUrlForProvider,
  getDefaultModelForProvider,
  serializeHotkey,
  splitHotkeyTokens,
} from '../lib/promptUtils';
import type {
  ConnectionTestResult,
  ModeFileRecord,
  ProviderKind,
  ProviderSettings,
  ServerKeyStatus,
} from '../lib/types';
import { HotkeyTokenCap } from './Kbd';
import { ModelCombobox } from './ModelCombobox';

interface SettingsViewProps {
  settings: ProviderSettings;
  serverKeys: ServerKeyStatus;
  isMac: boolean;
  modes: ModeFileRecord[];
  onSaveSettings: (next: ProviderSettings) => Promise<void>;
  onTestConnection: (candidate: ProviderSettings) => Promise<ConnectionTestResult>;
  onTestingChange: (testing: boolean) => void;
  onOpenCredentialsFile: () => void;
  onOpenPromptsFolder: () => void;
  onResetDefaultPrompts: () => Promise<void>;
}

const PROVIDER_SEGMENTS: ReadonlyArray<{ id: ProviderKind; label: string }> = [
  { id: 'openai-compatible', label: 'OpenAI-Compatible' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'gemini-managed', label: 'Google Gemini' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  serverKeys,
  isMac,
  modes,
  onSaveSettings,
  onTestConnection,
  onTestingChange,
  onOpenCredentialsFile,
  onOpenPromptsFolder,
  onResetDefaultPrompts,
}) => {
  const [draft, setDraft] = useState<ProviderSettings>(() => ({
    ...settings,
    baseUrl: settings.baseUrl || getDefaultBaseUrlForProvider(settings.provider),
  }));
  const [saveError, setSaveError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [recordingHotkey, setRecordingHotkey] = useState(false);
  const [resettingModes, setResettingModes] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);

  // Sync if settings arrive from server after initial mount
  useEffect(() => {
    setDraft({
      ...settings,
      baseUrl: settings.baseUrl || getDefaultBaseUrlForProvider(settings.provider),
    });
  }, [settings]);

  const activeSegmentId: ProviderKind =
    draft.provider === 'gemini' ? 'gemini-managed' : draft.provider;
  const customizedCount = modes.filter((m) => m.isCustomized).length;
  const hotkeyTokens = splitHotkeyTokens(draft.hotkey, isMac);

  const persistSettings = async (next: ProviderSettings) => {
    setSaveError(null);
    try {
      await onSaveSettings(next);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save settings.');
    }
  };

  const handleProviderSelect = async (provider: ProviderKind) => {
    const next: ProviderSettings = {
      ...draft,
      provider,
      model: getDefaultModelForProvider(provider),
      baseUrl: getDefaultBaseUrlForProvider(provider),
    };
    setDraft(next);
    setTestResult(null);
    await persistSettings(next);
  };

  const handleTest = async () => {
    setTesting(true);
    onTestingChange(true);
    setSaveError(null);
    try {
      await persistSettings(draft);
      const result = await onTestConnection(draft);
      setTestResult(result);
    } catch (err) {
      setTestResult({
        ok: false,
        provider: draft.provider,
        model: draft.model,
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTesting(false);
      onTestingChange(false);
    }
  };

  const handleHotkeyKeyDown = async (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!recordingHotkey) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      setRecordingHotkey(false);
      return;
    }
    const serialized = serializeHotkey(e);
    if (serialized) {
      const next = { ...draft, hotkey: serialized };
      setDraft(next);
      setRecordingHotkey(false);
      await persistSettings(next);
    }
  };

  const handleResetPrompts = async () => {
    setResettingModes(true);
    setResetSuccess(false);
    try {
      await onResetDefaultPrompts();
      setResetSuccess(true);
      window.setTimeout(() => setResetSuccess(false), 2400);
    } finally {
      setResettingModes(false);
    }
  };

  const isBaseUrlEditable = activeSegmentId === 'openai-compatible';
  const activeSecretMeta =
    activeSegmentId === 'openai-compatible'
      ? { envName: 'OPENAI_API_KEY', configured: serverKeys.openai }
      : activeSegmentId === 'anthropic'
        ? { envName: 'ANTHROPIC_API_KEY', configured: serverKeys.anthropic }
        : { envName: 'GEMINI_API_KEY', configured: serverKeys.gemini };

  return (
    <div className="flex flex-col">
      {/* Section 1: Provider & API — Unified h-9 (36px) & rounded-[8px] control scale */}
      <section className="px-6 py-5 flex flex-col gap-4 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface">
        <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
          Provider &amp; API
        </h2>

        {/* Provider Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-4 items-center gap-2 sm:gap-4">
          <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Provider
          </span>
          <div
            role="radiogroup"
            aria-label="LLM Provider"
            className="sm:col-span-3 h-9 inline-flex items-center gap-1 p-1 rounded-[8px] bg-light-surface-container-low dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant"
          >
            {PROVIDER_SEGMENTS.map((seg) => {
              const active = activeSegmentId === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleProviderSelect(seg.id)}
                  className={`flex-1 h-full inline-flex items-center justify-center px-2 rounded-[5px] border transition-colors duration-100 ease-out whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    active
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border-light-outline-variant dark:border-dark-outline-variant'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant border-transparent hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <span className="font-label text-label-md">{seg.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Base URL */}
        <div className="grid grid-cols-1 sm:grid-cols-4 items-center gap-2 sm:gap-4">
          <label
            htmlFor="base-url-input"
            className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
          >
            Base URL
          </label>
          <input
            id="base-url-input"
            type="url"
            value={draft.baseUrl}
            readOnly={!isBaseUrlEditable}
            onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))}
            onBlur={() => {
              if (isBaseUrlEditable) persistSettings(draft);
            }}
            placeholder="https://api.openai.com/v1"
            className={`sm:col-span-3 w-full h-9 px-3 rounded-[8px] bg-light-surface-container-low dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent ${
              !isBaseUrlEditable ? 'opacity-80 cursor-default' : ''
            }`}
          />
        </div>

        {/* Model ID Combobox */}
        <div className="grid grid-cols-1 sm:grid-cols-4 items-center gap-2 sm:gap-4">
          <label
            htmlFor="model-id-input"
            className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
          >
            Model ID
          </label>
          <ModelCombobox
            id="model-id-input"
            value={draft.model}
            provider={draft.provider}
            baseUrl={draft.baseUrl}
            placeholder="e.g. gemini-4-hydrogen, gpt-4o-mini"
            onChange={(nextModel) => setDraft((prev) => ({ ...prev, model: nextModel }))}
            onCommit={(nextModel) => {
              const trimmed = nextModel.trim();
              if (!trimmed || trimmed === settings.model) return;
              const nextSettings = { ...draft, model: trimmed };
              setDraft(nextSettings);
              void persistSettings(nextSettings);
            }}
          />
        </div>

        {/* Server Secret Credentials Status + Open .env + Inline Test Connection */}
        <div className="grid grid-cols-1 sm:grid-cols-4 items-center gap-2 sm:gap-4">
          <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Credentials
          </span>
          <div className="sm:col-span-3 flex items-center gap-2">
            <div
              title={`Configure ${activeSecretMeta.envName} in ~/.config/clarion/.env (desktop) or Settings → Secrets (web).`}
              className="flex-1 min-w-0 h-9 px-3 rounded-[8px] bg-light-surface-container-low dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    activeSecretMeta.configured
                      ? 'bg-light-success dark:bg-dark-success'
                      : 'bg-light-outline dark:bg-dark-outline'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface truncate">
                  {activeSecretMeta.envName}
                </span>
              </div>
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap shrink-0">
                {activeSecretMeta.configured ? 'Configured' : 'Not set'}
              </span>
            </div>

            <button
              id="open-env-btn"
              type="button"
              onClick={onOpenCredentialsFile}
              className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 ease-out shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                description
              </span>
              <span className="font-label text-label-md">Open .env</span>
            </button>

            <button
              id="test-connection-btn"
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 ease-out shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span className="font-label text-label-md">
                {testing ? 'Testing...' : 'Test Connection'}
              </span>
            </button>
          </div>
        </div>

        {/* Connection Status Pill */}
        <div className="grid grid-cols-1 sm:grid-cols-4 items-center gap-2 sm:gap-4">
          <span className="hidden sm:block" />
          <div className="sm:col-span-3 flex flex-wrap items-center gap-2">
            {testing ? (
              <span
                id="connection-status"
                role="status"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" aria-hidden="true" />
                <span className="font-label text-label-sm">Testing connection...</span>
              </span>
            ) : testResult ? (
              <span
                id="connection-status"
                role="status"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${
                  testResult.ok
                    ? 'bg-light-success-container dark:bg-dark-success-container text-light-on-success-container dark:text-dark-on-success-container'
                    : 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    testResult.ok
                      ? 'bg-light-success dark:bg-dark-success'
                      : 'bg-light-error dark:bg-dark-error'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-label text-label-sm tabular-nums">
                  {testResult.ok
                    ? `Connected · ${testResult.latencyMs}ms`
                    : testResult.message}
                </span>
              </span>
            ) : saveError ? (
              <span
                id="connection-status"
                role="alert"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-light-error dark:bg-dark-error" aria-hidden="true" />
                <span className="font-label text-label-sm">{saveError}</span>
              </span>
            ) : (
              <span
                id="connection-status"
                role="status"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${
                  activeSecretMeta.configured
                    ? 'bg-light-success-container dark:bg-dark-success-container text-light-on-success-container dark:text-dark-on-success-container'
                    : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    activeSecretMeta.configured
                      ? 'bg-light-success dark:bg-dark-success'
                      : 'bg-light-outline dark:bg-dark-outline'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-label text-label-sm">
                  {activeSecretMeta.configured
                    ? 'Ready · Server Secret Active'
                    : `Add ${activeSecretMeta.envName} in Settings → Secrets`}
                </span>
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Global Hotkey */}
      <section className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
            Global Hotkey
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Toggle the floating overlay from any application.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRecordingHotkey((prev) => !prev)}
          onKeyDown={handleHotkeyKeyDown}
          onBlur={() => setRecordingHotkey(false)}
          aria-label="Record global hotkey"
          className={`h-9 inline-flex items-center justify-center gap-1 px-2.5 rounded-[8px] border transition-colors duration-100 ease-out shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            recordingHotkey
              ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high border-accent text-accent'
              : 'bg-light-surface-container dark:bg-dark-surface-container-lowest border-light-outline-variant dark:border-dark-outline-variant hover:border-accent'
          }`}
        >
          {recordingHotkey ? (
            <span className="font-mono text-mono-md px-1">Press shortcut...</span>
          ) : (
            hotkeyTokens.map((token, idx) => (
              <HotkeyTokenCap key={`${token}-${idx}`} token={token} />
            ))
          )}
        </button>
      </section>

      {/* Section 3: System Prompts (Zero-Bloat IA) */}
      <section className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-light-surface-container-low dark:bg-dark-surface-container-low/40">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
            System Prompts
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance">
            {resetSuccess
              ? 'All 5 Markdown mode templates restored to defaults.'
              : customizedCount > 0
                ? `Customize the 5 mode templates as local Markdown files (${customizedCount} edited)`
                : 'Customize the 5 mode templates as local Markdown files'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenPromptsFolder}
            className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              folder_open
            </span>
            <span className="font-label text-label-md">Open Prompts Folder</span>
          </button>

          <button
            type="button"
            onClick={handleResetPrompts}
            disabled={resettingModes}
            className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="font-label text-label-md">
              {resettingModes ? 'Resetting...' : 'Reset Defaults'}
            </span>
          </button>
        </div>
      </section>
    </div>
  );
};
