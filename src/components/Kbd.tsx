import React from 'react';

export type KbdVariant = 'surface' | 'primary' | 'inline';

interface KbdProps {
  id?: string;
  children?: React.ReactNode;
  variant?: KbdVariant;
  className?: string;
}

/**
 * Crisp geometric key glyphs rendered as aligned SVGs so Enter/Return, Shift,
 * and Up/Down arrows remain sharp and legible across macOS, Windows, and Linux
 * regardless of monospace font symbol metrics.
 */
export const KeyGlyph: React.FC<{
  kind: 'enter' | 'shift' | 'updown' | 'check';
  className?: string;
}> = ({ kind, className = '' }) => {
  if (kind === 'enter') {
    return (
      <svg
        viewBox="0 0 14 14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`w-[12px] h-[12px] shrink-0 ${className}`}
      >
        <path d="M11.5 3.5V7.5C11.5 8.33 10.83 9 10 9H3" />
        <path d="M5.5 6.5L3 9L5.5 11.5" />
      </svg>
    );
  }

  if (kind === 'shift') {
    return (
      <svg
        viewBox="0 0 14 14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`w-[12px] h-[12px] shrink-0 ${className}`}
      >
        <path d="M7 2.25L12 7.5H9.25V11.5H4.75V7.5H2L7 2.25Z" />
      </svg>
    );
  }

  if (kind === 'updown') {
    return (
      <svg
        viewBox="0 0 18 14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`w-[16px] h-[12px] shrink-0 ${className}`}
      >
        <path d="M5 11V3" />
        <path d="M2.5 5.5L5 3L7.5 5.5" />
        <path d="M13 3V11" />
        <path d="M10.5 8.5L13 11L15.5 8.5" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`w-[11px] h-[11px] shrink-0 ${className}`}
    >
      <path d="M2.75 7.5L5.5 10.25L11.25 4.25" />
    </svg>
  );
};

const VARIANT_CLASSES: Record<KbdVariant, string> = {
  surface:
    'h-5 min-w-[20px] px-1.5 rounded-[5px] inline-flex items-center justify-center gap-0.5 bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline/45 dark:border-dark-outline/60 text-light-on-surface dark:text-dark-on-surface shadow-[0_1px_0_rgba(17,18,20,0.12)] dark:shadow-[0_1px_0_rgba(0,0,0,0.55)] font-mono text-[11px] font-semibold leading-none tabular-nums',
  primary:
    'h-5 min-w-[20px] px-1.5 rounded-[5px] inline-flex items-center justify-center gap-0.5 bg-white/20 border border-white/35 text-white shadow-[0_1px_0_rgba(0,0,0,0.2)] font-mono text-[11px] font-semibold leading-none tabular-nums',
  inline:
    'inline-flex items-center font-mono text-[11px] font-semibold leading-none tabular-nums',
};

export const Kbd: React.FC<KbdProps> = ({
  id,
  children,
  variant = 'surface',
  className = '',
}) => {
  return (
    <kbd id={id} className={`${VARIANT_CLASSES[variant]} ${className}`}>
      {children}
    </kbd>
  );
};

/**
 * Renders an individual hotkey token (e.g. "⇧", "Shift", "⌘", "Ctrl", "P")
 * inside a uniform high-contrast keycap, substituting a crisp vector glyph
 * for Shift (⇧) so it never renders faint or undersized.
 */
export const HotkeyTokenCap: React.FC<{ token: string; className?: string }> = ({
  token,
  className = '',
}) => {
  if (token === '⇧') {
    return (
      <Kbd variant="surface" className={className}>
        <KeyGlyph kind="shift" />
        <span className="sr-only">Shift</span>
      </Kbd>
    );
  }
  return (
    <Kbd variant="surface" className={className}>
      {token}
    </Kbd>
  );
};
