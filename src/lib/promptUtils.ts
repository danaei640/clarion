import type {
  HistoryEntry,
  ModeId,
  ProviderKind,
  ProviderModelOption,
  ProviderSettings,
} from './types';

// Covers Hebrew, Arabic, Persian/Farsi, Syriac, Thaana, NKo ranges
const RTL_CHAR_REGEX = /[\u0591-\u07FF\u200F\u202B\u202E\uFB1D-\uFDFD\uFE70-\uFEFC]/;
const LTR_CHAR_REGEX = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/;

export function detectTextDirection(text: string): 'rtl' | 'ltr' {
  for (const ch of text) {
    if (RTL_CHAR_REGEX.test(ch)) {
      return 'rtl';
    }
    if (LTR_CHAR_REGEX.test(ch)) {
      return 'ltr';
    }
  }
  return 'ltr';
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = countWords(trimmed);
  return Math.max(1, Math.round(words * 1.33));
}

export const MAX_HISTORY_ITEMS = 30;

export function addHistoryEntry(
  existing: readonly HistoryEntry[],
  entry: HistoryEntry,
  maxItems: number = MAX_HISTORY_ITEMS
): HistoryEntry[] {
  const filtered = existing.filter((item) => item.id !== entry.id);
  return [entry, ...filtered].slice(0, maxItems);
}

export function filterHistoryEntries(
  entries: readonly HistoryEntry[],
  query: string,
  modeFilter: ModeId | 'all'
): HistoryEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (modeFilter !== 'all' && entry.modeId !== modeFilter) {
      return false;
    }
    if (!q) return true;
    return (
      entry.rawInput.toLowerCase().includes(q) ||
      entry.enhancedOutput.toLowerCase().includes(q)
    );
  });
}

export function formatRelativeTime(timestamp: number, now: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays}d ago`;
}

export interface KeyEventLike {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export function serializeHotkey(e: KeyEventLike): string | null {
  const rawKey = e.key;
  if (
    rawKey === 'Meta' ||
    rawKey === 'Control' ||
    rawKey === 'Shift' ||
    rawKey === 'Alt' ||
    rawKey === 'Unidentified'
  ) {
    return null;
  }
  const hasPrimaryMod = e.metaKey || e.ctrlKey || e.altKey;
  if (!hasPrimaryMod) {
    return null;
  }
  const parts: string[] = [];
  if (e.metaKey || e.ctrlKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  const normalizedKey = rawKey.length === 1 ? rawKey.toUpperCase() : rawKey;
  parts.push(normalizedKey);
  return parts.join('+');
}

export function matchesHotkey(e: KeyEventLike, binding: string): boolean {
  const parts = binding.split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return false;

  const expectedKey = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));

  const wantsMod = mods.has('Mod') || mods.has('CmdOrCtrl') || mods.has('Cmd') || mods.has('Ctrl');
  const wantsShift = mods.has('Shift');
  const wantsAlt = mods.has('Alt');

  const actualMod = e.metaKey || e.ctrlKey;
  if (actualMod !== wantsMod) return false;
  if (e.shiftKey !== wantsShift) return false;
  if (e.altKey !== wantsAlt) return false;

  const actualKey = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return actualKey.toLowerCase() === expectedKey.toLowerCase();
}

export function splitHotkeyTokens(binding: string, isMac: boolean): string[] {
  const parts = binding.split('+').map((p) => p.trim()).filter(Boolean);
  return parts.map((part) => {
    if (part === 'Mod' || part === 'CmdOrCtrl') return isMac ? '⌘' : 'Ctrl';
    if (part === 'Shift') return isMac ? '⇧' : 'Shift';
    if (part === 'Alt') return isMac ? '⌥' : 'Alt';
    return part.toUpperCase();
  });
}

export function formatHotkeyForDisplay(binding: string, isMac: boolean): string {
  const mapped = splitHotkeyTokens(binding, isMac);
  return isMac ? mapped.join('') : mapped.join('+');
}

export function getDefaultModelForProvider(provider: ProviderKind): string {
  switch (provider) {
    case 'gemini-managed':
    case 'gemini':
      return 'gemini-4-hydrogen';
    case 'openai-compatible':
      return 'gpt-4o-mini';
    case 'anthropic':
      return 'claude-3-5-sonnet-latest';
  }
}

export function getDefaultBaseUrlForProvider(provider: ProviderKind): string {
  switch (provider) {
    case 'openai-compatible':
      return 'https://api.openai.com/v1';
    case 'anthropic':
      return 'https://api.anthropic.com/v1';
    case 'gemini-managed':
    case 'gemini':
      return 'https://generativelanguage.googleapis.com/v1beta';
  }
}

export function getEnvVarNameForProvider(provider: ProviderKind): string {
  switch (provider) {
    case 'openai-compatible':
      return 'OPENAI_API_KEY';
    case 'anthropic':
      return 'ANTHROPIC_API_KEY';
    case 'gemini-managed':
    case 'gemini':
      return 'GEMINI_API_KEY';
  }
}

export const CREDENTIALS_ENV_TEMPLATE = [
  '# Clarion Provider Credentials (local .env file, 0600 permissions)',
  '# Add keys for any provider you use, then save this file.',
  '',
  'GEMINI_API_KEY=',
  'OPENAI_API_KEY=',
  'ANTHROPIC_API_KEY=',
].join('\n');

export const DEFAULT_SETTINGS: ProviderSettings = {
  provider: 'gemini-managed',
  model: 'gemini-4-hydrogen',
  baseUrl: '',
  hotkey: 'Mod+Shift+P',
};

export function normalizeGeminiModelId(rawName: string): string {
  return rawName.trim().replace(/^models\//i, '');
}

export function parseOpenAiModelsPayload(payload: unknown): ProviderModelOption[] {
  if (!payload || typeof payload !== 'object') return [];
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];

  const seen = new Set<string>();
  const models: ProviderModelOption[] = [];

  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const rawId = (item as { id?: unknown }).id;
    if (typeof rawId !== 'string') continue;
    const id = rawId.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const rawName = (item as { name?: unknown }).name;
    const displayName =
      typeof rawName === 'string' && rawName.trim() && rawName.trim() !== id
        ? rawName.trim()
        : undefined;
    models.push({ id, displayName });
  }

  return models.sort((a, b) => a.id.localeCompare(b.id));
}

export function parseAnthropicModelsPayload(payload: unknown): ProviderModelOption[] {
  if (!payload || typeof payload !== 'object') return [];
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];

  const seen = new Set<string>();
  const models: ProviderModelOption[] = [];

  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const rawId = (item as { id?: unknown }).id;
    if (typeof rawId !== 'string') continue;
    const id = rawId.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const rawDisplay = (item as { display_name?: unknown }).display_name;
    const displayName =
      typeof rawDisplay === 'string' && rawDisplay.trim() && rawDisplay.trim() !== id
        ? rawDisplay.trim()
        : undefined;
    models.push({ id, displayName });
  }

  return models;
}

export function filterModelOptions(
  models: readonly ProviderModelOption[],
  query: string
): ProviderModelOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...models];

  const exact: ProviderModelOption[] = [];
  const prefix: ProviderModelOption[] = [];
  const contains: ProviderModelOption[] = [];

  for (const model of models) {
    const idLower = model.id.toLowerCase();
    const nameLower = (model.displayName ?? '').toLowerCase();

    if (idLower === q || nameLower === q) {
      exact.push(model);
    } else if (idLower.startsWith(q) || nameLower.startsWith(q)) {
      prefix.push(model);
    } else if (idLower.includes(q) || nameLower.includes(q)) {
      contains.push(model);
    }
  }

  return [...exact, ...prefix, ...contains];
}

export interface UrlValidationResult {
  valid: boolean;
  reason?: string;
}

const PRIVATE_IPV4_PATTERNS = [
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./,
];

/**
 * Validates custom LLM endpoint URLs to block SSRF against cloud metadata,
 * loopback, and private RFC1918 networks in the server-side web preview.
 */
export function validateCustomBaseUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Base URL cannot be empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Enter a valid HTTPS URL (e.g., https://api.openai.com/v1).' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only HTTPS endpoints are permitted in the web server proxy.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return { valid: false, reason: 'Loopback and private network hosts are blocked by server policy.' };
  }

  for (const pattern of PRIVATE_IPV4_PATTERNS) {
    if (pattern.test(host)) {
      return { valid: false, reason: 'Private or link-local IP addresses are blocked by server policy.' };
    }
  }

  return { valid: true };
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'code'; language: string; code: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'paragraph'; text: string };

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'code'; value: string };

export function parseInlineTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    const segment = match[0];
    if (segment.startsWith('**') && segment.endsWith('**')) {
      tokens.push({ type: 'bold', value: segment.slice(2, -2) });
    } else if (segment.startsWith('`') && segment.endsWith('`')) {
      tokens.push({ type: 'code', value: segment.slice(1, -1) });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return tokens;
}

/**
 * Pure, XSS-safe Markdown block parser producing structured React-renderable AST nodes.
 * Never produces raw HTML strings.
 */
export function parseSimpleMarkdown(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(/^```(\w*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].startsWith('```')) {
        i++;
      }
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length as 1 | 2 | 3,
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, '').trim());
        i++;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, '').trim());
        i++;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    // Paragraph (join contiguous plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
    }
  }

  return blocks;
}
