import React, { useEffect, useState } from 'react';
import type { ModeFileRecord, ModeId } from '../lib/types';

interface PromptsFolderModalProps {
  isOpen: boolean;
  modesDir: string;
  modes: ModeFileRecord[];
  onClose: () => void;
  onSaveMode: (modeId: ModeId, content: string) => Promise<void>;
}

export const PromptsFolderModal: React.FC<PromptsFolderModalProps> = ({
  isOpen,
  modesDir,
  modes,
  onClose,
  onSaveMode,
}) => {
  const [selectedId, setSelectedId] = useState<ModeId>('general');
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedFile = modes.find((m) => m.id === selectedId) ?? modes[0];

  useEffect(() => {
    if (isOpen && selectedFile) {
      setDraft(selectedFile.content);
      setError(null);
      setSavedNotice(null);
    }
  }, [isOpen, selectedFile]);

  if (!isOpen) return null;

  const isDirty = selectedFile ? draft !== selectedFile.content : false;

  const handleSave = async () => {
    if (!selectedFile || !draft.trim()) {
      setError('Prompt file cannot be empty.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSaveMode(selectedFile.id, draft);
      setSavedNotice(`Saved ${selectedFile.filename} — active immediately on next run.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save prompt file.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="prompts-folder-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
    >
      <div className="w-[680px] max-w-[calc(100vw-32px)] rounded-window bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant shadow-[0_24px_64px_-12px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col max-h-[82vh]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="prompts-folder-title"
              className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px] text-accent shrink-0" aria-hidden="true">
                folder_open
              </span>
              <span>Prompts Folder (.md)</span>
            </h2>
            <p className="mt-0.5 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              {modesDir || '~/.config/clarion/modes/'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close prompts folder inspector"
            className="inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-100 cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* File Tabs + Editor */}
        <div className="flex flex-col sm:flex-row flex-1 min-h-0">
          <div
            role="tablist"
            aria-label="Mode markdown files"
            className="sm:w-44 border-b sm:border-b-0 sm:border-r border-light-outline-variant dark:border-dark-outline-variant p-2 flex sm:flex-col gap-1 overflow-x-auto bg-light-surface-container-low dark:bg-dark-surface-container-low shrink-0"
          >
            {modes.map((mode) => {
              const active = mode.id === selectedFile?.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSelectedId(mode.id);
                    setSavedNotice(null);
                    setError(null);
                  }}
                  className={`px-2.5 py-2 rounded-[6px] text-left font-mono text-mono-md border transition-colors duration-100 flex items-center justify-between gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border-light-outline-variant dark:border-dark-outline-variant'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant border-transparent hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <span>{mode.filename}</span>
                  {mode.isCustomized && (
                    <span className="font-label text-label-sm text-accent">Edited</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex-1 flex flex-col min-w-0 bg-light-surface dark:bg-dark-surface">
            <textarea
              aria-label={`Edit ${selectedFile?.filename ?? 'mode file'}`}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setSavedNotice(null);
              }}
              spellCheck={false}
              className="flex-1 min-h-[260px] p-4 bg-transparent font-mono text-mono-md leading-relaxed text-light-on-surface dark:text-dark-on-surface focus:outline-none resize-none clarion-scroll"
            />

            {error && (
              <div className="px-4 py-2 font-label text-label-md bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container border-t border-light-outline-variant dark:border-dark-outline-variant">
                {error}
              </div>
            )}

            {savedNotice && (
              <div className="px-4 py-2 font-label text-label-md bg-light-success-container dark:bg-dark-success-container text-light-on-success-container dark:text-dark-on-success-container border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  check
                </span>
                <span>{savedNotice}</span>
              </div>
            )}

            <div className="px-4 py-3 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low flex items-center justify-between gap-3">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Read dynamically from disk on every run.
              </span>
              <button
                type="button"
                disabled={!isDirty || saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] font-label text-label-md bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container hover:opacity-95 disabled:opacity-45 transition-opacity duration-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  save
                </span>
                <span>{saving ? 'Saving...' : 'Save File'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
