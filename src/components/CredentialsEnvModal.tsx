import React, { useState } from 'react';
import { CREDENTIALS_ENV_TEMPLATE } from '../lib/promptUtils';
import type { ServerKeyStatus } from '../lib/types';

interface CredentialsEnvModalProps {
  isOpen: boolean;
  serverKeys: ServerKeyStatus;
  onClose: () => void;
  onCopyTemplate: () => Promise<void>;
  onReloadStatus: () => Promise<void>;
}

const KEY_ROWS: ReadonlyArray<{
  id: keyof ServerKeyStatus;
  envName: string;
  providerLabel: string;
}> = [
  { id: 'gemini', envName: 'GEMINI_API_KEY', providerLabel: 'Google Gemini' },
  { id: 'openai', envName: 'OPENAI_API_KEY', providerLabel: 'OpenAI-Compatible' },
  { id: 'anthropic', envName: 'ANTHROPIC_API_KEY', providerLabel: 'Anthropic' },
];

export const CredentialsEnvModal: React.FC<CredentialsEnvModalProps> = ({
  isOpen,
  serverKeys,
  onClose,
  onCopyTemplate,
  onReloadStatus,
}) => {
  const [reloading, setReloading] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCopy = async () => {
    await onCopyTemplate();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleReload = async () => {
    setReloading(true);
    try {
      await onReloadStatus();
    } finally {
      setReloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Provider Credentials (.env)"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[540px] rounded-window bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant shadow-[0_24px_64px_-12px_rgba(0,0,0,0.45)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
          <div className="min-w-0">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface flex items-center gap-2">
              <span
                className="material-symbols-outlined text-[18px] text-accent shrink-0"
                aria-hidden="true"
              >
                description
              </span>
              <span>Credentials File (.env)</span>
            </h2>
            <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate mt-0.5">
              ~/.config/clarion/.env (0600) · Server Environment Secrets
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close credentials file dialog"
            className="w-8 h-8 inline-flex items-center justify-center rounded-[8px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-100 ease-out cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 flex flex-col gap-4">
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            In the built Tauri desktop app, <strong className="font-medium text-light-on-surface dark:text-dark-on-surface">Open .env</strong> opens your local <code className="font-mono text-mono-sm px-1 py-0.5 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container">~/.config/clarion/.env</code> file directly in your text editor with <code className="font-mono text-mono-sm">0600</code> permissions. In this web preview, add keys via <strong className="font-medium text-light-on-surface dark:text-dark-on-surface">Settings → Secrets</strong> or your server <code className="font-mono text-mono-sm">.env</code> file.
          </p>

          {/* Live Status Table */}
          <div className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant divide-y divide-light-outline-variant dark:divide-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-lowest">
            {KEY_ROWS.map((row) => {
              const configured = serverKeys[row.id];
              return (
                <div
                  key={row.id}
                  className="px-3 py-2 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        configured
                          ? 'bg-light-success dark:bg-dark-success'
                          : 'bg-light-outline dark:bg-dark-outline'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface truncate">
                      {row.envName}
                    </span>
                    <span className="font-body text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      {row.providerLabel}
                    </span>
                  </div>
                  <span
                    className={`font-label text-label-sm whitespace-nowrap shrink-0 ${
                      configured
                        ? 'text-light-success dark:text-dark-success'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    {configured ? 'Configured' : 'Not set'}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Read-only .env Template Preview */}
          <div className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest overflow-hidden">
            <div className="px-3 py-1.5 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low flex items-center justify-between">
              <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                .env template
              </span>
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                0600 local permissions
              </span>
            </div>
            <pre className="p-3 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface overflow-x-auto leading-[1.6]">
              {CREDENTIALS_ENV_TEMPLATE}
            </pre>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleReload}
            disabled={reloading}
            className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high disabled:opacity-50 transition-colors duration-100 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span
              className={`material-symbols-outlined text-[15px] ${reloading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            >
              refresh
            </span>
            <span className="font-label text-label-md">
              {reloading ? 'Checking...' : 'Reload Status'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-[8px] bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container hover:opacity-95 transition-opacity duration-100 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              {copied ? 'check' : 'content_copy'}
            </span>
            <span className="font-label text-label-md">
              {copied ? 'Template Copied' : 'Copy .env Template'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
