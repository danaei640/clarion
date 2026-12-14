import React, { useEffect, useRef, useState } from 'react';
import { splitHotkeyTokens } from '../lib/promptUtils';
import { HotkeyTokenCap } from './Kbd';

export type OverlayTab = 'enhancer' | 'history' | 'settings';

interface MenuBarProps {
  isOverlayOpen: boolean;
  activeTab: OverlayTab;
  hotkey: string;
  isMac: boolean;
  isGeneratingInBackground?: boolean;
  onToggleOverlay: () => void;
  onSelectTab: (tab: OverlayTab) => void;
  onHideOverlay: () => void;
}

export const MenuBar: React.FC<MenuBarProps> = ({
  isOverlayOpen,
  activeTab,
  hotkey,
  isMac,
  isGeneratingInBackground = false,
  onToggleOverlay,
  onSelectTab,
  onHideOverlay,
}) => {
  const [trayMenuOpen, setTrayMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!trayMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setTrayMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [trayMenuOpen]);

  const hotkeyTokens = splitHotkeyTokens(hotkey, isMac);

  return (
    <header className="h-11 px-5 flex items-center justify-between gap-8 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low select-none relative z-30">
      {/* Zone 1: Single-element brand wordmark */}
      <a
        href="#enhancer"
        onClick={(e) => {
          e.preventDefault();
          onSelectTab('enhancer');
        }}
        className="font-headline text-title-md font-semibold tracking-[-0.1px] text-light-on-surface dark:text-dark-on-surface whitespace-nowrap shrink-0"
      >
        Clarion
      </a>

      {/* Zone 2: Concise single-line navigation links */}
      <nav
        aria-label="Primary views"
        className="hidden sm:flex items-center gap-6 font-label text-label-md"
      >
        {(
          [
            { id: 'enhancer', label: 'Enhancer' },
            { id: 'history', label: 'History' },
            { id: 'settings', label: 'Settings' },
          ] as const
        ).map((item) => {
          const isCurrent = isOverlayOpen && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`py-1 transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xs ${
                isCurrent
                  ? 'text-light-on-surface dark:text-dark-on-surface underline decoration-accent decoration-2 underline-offset-8'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: System tray toggle */}
      <div className="flex items-center gap-2 shrink-0" ref={menuRef}>
        <div className="relative">
          <button
            type="button"
            onClick={onToggleOverlay}
            onContextMenu={(e) => {
              e.preventDefault();
              setTrayMenuOpen((prev) => !prev);
            }}
            aria-label={isOverlayOpen ? 'Hide Clarion overlay' : 'Open Clarion overlay'}
            title="Left-click to toggle overlay · Right-click for tray menu"
            className="inline-flex items-center gap-2 h-8 px-2.5 rounded-[8px] font-label text-label-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-100 ease-out whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {isGeneratingInBackground && (
              <span
                className="w-2 h-2 rounded-full bg-accent shrink-0"
                title="Generating in background"
                aria-label="Generating in background"
              />
            )}
            <span>{isOverlayOpen ? 'Hide Overlay' : 'Open Overlay'}</span>
            <span className="hidden md:inline-flex items-center gap-1" aria-hidden="true">
              {hotkeyTokens.map((token, idx) => (
                <HotkeyTokenCap key={`${token}-${idx}`} token={token} />
              ))}
            </span>
          </button>

          {trayMenuOpen && (
            <div
              role="menu"
              aria-label="System tray menu"
              className="absolute right-0 mt-1.5 w-44 py-1 rounded-[10px] bg-light-surface dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant shadow-xl font-body text-body-md z-50"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onSelectTab('enhancer');
                  setTrayMenuOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer"
              >
                Open Enhancer
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onSelectTab('history');
                  setTrayMenuOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer"
              >
                History
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onSelectTab('settings');
                  setTrayMenuOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer"
              >
                Settings
              </button>
              <div className="my-1 border-t border-light-outline-variant dark:border-dark-outline-variant" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onHideOverlay();
                  setTrayMenuOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer"
              >
                Hide to Tray
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
