export type ModeId =
  | 'general'
  | 'image'
  | 'scientific'
  | 'researcher'
  | 'developer';

export const ALLOWED_MODE_IDS: readonly ModeId[] = [
  'general',
  'image',
  'scientific',
  'researcher',
  'developer',
] as const;

export interface ModeMetadata {
  id: ModeId;
  label: string;
  filename: string;
  shortcutIndex: number;
  summary: string;
}

export interface ModeFileRecord extends ModeMetadata {
  content: string;
  isCustomized: boolean;
  filePath: string;
  updatedAt: string;
}

export type ProviderKind =
  | 'gemini-managed'
  | 'openai-compatible'
  | 'anthropic'
  | 'gemini';

export interface ProviderSettings {
  provider: ProviderKind;
  model: string;
  baseUrl: string;
  hotkey: string;
}

export interface ServerKeyStatus {
  gemini: boolean;
  openai: boolean;
  anthropic: boolean;
}

export interface ConnectionTestResult {
  ok: boolean;
  provider: ProviderKind;
  model: string;
  latencyMs: number;
  message: string;
}

export interface ProviderModelOption {
  id: string;
  displayName?: string;
  description?: string;
}

export interface ProviderModelsResponse {
  ok: boolean;
  provider: ProviderKind;
  endpoint: string;
  models: ProviderModelOption[];
  message?: string;
}

export interface HistoryEntry {
  id: string;
  modeId: ModeId;
  rawInput: string;
  enhancedOutput: string;
  inputDir: 'rtl' | 'ltr';
  createdAt: number;
  wordCount: number;
}

export interface StreamEventPayload {
  type: 'chunk' | 'done' | 'error';
  text?: string;
  message?: string;
}
