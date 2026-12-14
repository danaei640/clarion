import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { DEFAULT_MODE_PROMPTS, getModeMetadata } from './defaultModes';
import { DEFAULT_SETTINGS } from './promptUtils';
import type {
  ConnectionTestResult,
  ModeFileRecord,
  ModeId,
  ProviderKind,
  ProviderModelOption,
  ProviderSettings,
  ServerKeyStatus,
  StreamEventPayload,
} from './types';

/**
 * Returns true when running inside the compiled Tauri v2 desktop runtime.
 */
export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ !==
      'undefined'
  );
}

/**
 * Returns true when Clarion should render as the pure frameless floating dialog
 * with transparent backdrop (automatically active in Tauri builds, or previewable
 * in a browser with `?native=1`).
 */
export function isNativeFloatingMode(): boolean {
  if (isTauriRuntime()) return true;
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('native') === '1';
  } catch {
    return false;
  }
}

function toTauriProviderKind(provider: ProviderKind): 'gemini' | 'openai-compatible' | 'anthropic' {
  if (provider === 'gemini-managed' || provider === 'gemini') return 'gemini';
  return provider;
}

function fromTauriProviderKind(provider: string): ProviderKind {
  if (provider === 'openai-compatible') return 'openai-compatible';
  if (provider === 'anthropic') return 'anthropic';
  return 'gemini';
}

export async function startNativeWindowDrag(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().startDragging();
  } catch {
    // Ignore drag errors outside native window contexts
  }
}

/**
 * Initiates native OS window dragging when pressing the primary mouse button
 * anywhere on a header bar except interactive controls (buttons, inputs, links).
 */
export function handleHeaderDragMouseDown(e: {
  button: number;
  detail?: number;
  target: EventTarget | null;
}): void {
  if (!isTauriRuntime() || e.button !== 0 || e.detail === 2) return;
  const el = e.target as HTMLElement | null;
  if (el?.closest('button, a, input, textarea, select, [role="button"], [role="combobox"]')) {
    return;
  }
  void startNativeWindowDrag();
}

export async function hideNativeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('hide_overlay');
  } catch {
    // Ignore
  }
}

export async function copyAndHideNative(text: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    await invoke('copy_and_hide', { text });
    return true;
  } catch {
    return false;
  }
}

export async function subscribeNativeWindowEvents(handlers: {
  onFocused: () => void;
  onOpenSettings: () => void;
  onVisibilityChange: (visible: boolean) => void;
}): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  const unlisteners: UnlistenFn[] = [];
  try {
    unlisteners.push(await listen('overlay-focused', () => handlers.onFocused()));
    unlisteners.push(await listen('open-settings', () => handlers.onOpenSettings()));
    unlisteners.push(
      await listen<boolean>('overlay-visibility', (event) => {
        handlers.onVisibilityChange(Boolean(event.payload));
      })
    );
  } catch {
    // Ignore if event bridge unavailable
  }
  return () => {
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}

export interface InitialRuntimeConfig {
  settings: ProviderSettings;
  hasServerKeys: ServerKeyStatus;
}

export async function loadInitialConfig(): Promise<InitialRuntimeConfig | null> {
  if (isTauriRuntime()) {
    try {
      const [publicConfig, creds] = await Promise.all([
        invoke<{
          provider: string;
          model: string;
          base_url: string;
          hotkey: string;
        } | null>('get_public_config'),
        invoke<{
          gemini: boolean;
          openai: boolean;
          anthropic: boolean;
        }>('get_credentials_status'),
      ]);

      const settings: ProviderSettings = publicConfig
        ? {
            provider: fromTauriProviderKind(publicConfig.provider),
            model: publicConfig.model || DEFAULT_SETTINGS.model,
            baseUrl: publicConfig.base_url || '',
            hotkey: publicConfig.hotkey || DEFAULT_SETTINGS.hotkey,
          }
        : {
            ...DEFAULT_SETTINGS,
            provider: 'gemini',
          };

      return {
        settings,
        hasServerKeys: {
          gemini: Boolean(creds.gemini),
          openai: Boolean(creds.openai),
          anthropic: Boolean(creds.anthropic),
        },
      };
    } catch {
      return null;
    }
  }

  try {
    const res = await fetch('/api/settings');
    if (!res.ok) return null;
    const data = (await res.json()) as {
      settings?: ProviderSettings;
      hasServerKeys?: ServerKeyStatus;
    };
    if (!data.settings) return null;
    return {
      settings: data.settings,
      hasServerKeys: data.hasServerKeys ?? { gemini: true, openai: false, anthropic: false },
    };
  } catch {
    return null;
  }
}

export async function saveProviderSettings(next: ProviderSettings): Promise<ProviderSettings> {
  if (isTauriRuntime()) {
    const saved = await invoke<{
      provider: string;
      model: string;
      base_url: string;
      hotkey: string;
    }>('save_vault_config', {
      secrets: {
        provider: toTauriProviderKind(next.provider),
        model: next.model,
        base_url: next.baseUrl,
        api_key: '',
        hotkey: next.hotkey,
      },
    });
    // Re-register global OS shortcut when hotkey changes
    try {
      await invoke('update_global_hotkey', { hotkey: next.hotkey });
    } catch {
      // Non-fatal if OS rejects conflicting shortcut
    }
    return {
      provider: fromTauriProviderKind(saved.provider),
      model: saved.model,
      baseUrl: saved.base_url,
      hotkey: saved.hotkey,
    };
  }

  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(next),
  });
  const payload = (await res.json()) as { settings?: ProviderSettings; error?: string };
  if (!res.ok || !payload.settings) {
    throw new Error(payload.error || 'Failed to save settings.');
  }
  return payload.settings;
}

export async function testProviderConnection(
  candidate: ProviderSettings
): Promise<ConnectionTestResult> {
  if (isTauriRuntime()) {
    const started = performance.now();
    try {
      const message = await invoke<string>('test_provider_connection', {
        secrets: {
          provider: toTauriProviderKind(candidate.provider),
          model: candidate.model,
          base_url: candidate.baseUrl,
          api_key: '',
          hotkey: candidate.hotkey,
        },
      });
      return {
        ok: true,
        provider: candidate.provider,
        model: candidate.model,
        latencyMs: Math.round(performance.now() - started),
        message,
      };
    } catch (err) {
      return {
        ok: false,
        provider: candidate.provider,
        model: candidate.model,
        latencyMs: Math.round(performance.now() - started),
        message:
          typeof err === 'string'
            ? err
            : err instanceof Error
              ? err.message
              : 'Connection failed.',
      };
    }
  }

  const res = await fetch('/api/test-connection', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(candidate),
  });
  return (await res.json()) as ConnectionTestResult;
}

export async function listProviderModels(
  provider: ProviderKind,
  baseUrl: string
): Promise<{ models: ProviderModelOption[]; source?: string; error?: string }> {
  if (isTauriRuntime()) {
    try {
      const models = await invoke<Array<{ id: string; display_name?: string | null }>>(
        'list_provider_models',
        {
          provider: toTauriProviderKind(provider),
          baseUrl,
        }
      );
      return {
        models: models.map((m) => ({
          id: m.id,
          displayName: m.display_name ?? undefined,
        })),
        source: 'native-api',
      };
    } catch (err) {
      return {
        models: [],
        error: typeof err === 'string' ? err : err instanceof Error ? err.message : 'Failed to load models.',
      };
    }
  }

  const res = await fetch('/api/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, baseUrl }),
  });
  const data = (await res.json()) as {
    models?: ProviderModelOption[];
    source?: string;
    error?: string;
  };
  if (!res.ok) {
    return { models: [], error: data.error || `Failed to load models (${res.status}).` };
  }
  return {
    models: Array.isArray(data.models) ? data.models : [],
    source: data.source,
    error: data.error,
  };
}

export async function reloadCredentialStatus(): Promise<ServerKeyStatus | null> {
  if (isTauriRuntime()) {
    try {
      const status = await invoke<{
        gemini: boolean;
        openai: boolean;
        anthropic: boolean;
      }>('get_credentials_status');
      return {
        gemini: Boolean(status.gemini),
        openai: Boolean(status.openai),
        anthropic: Boolean(status.anthropic),
      };
    } catch {
      return null;
    }
  }

  const res = await fetch('/api/credentials/reload', { method: 'POST' });
  if (!res.ok) return null;
  const data = (await res.json()) as { hasServerKeys?: ServerKeyStatus };
  return data.hasServerKeys ?? null;
}

export async function openCredentialsFile(): Promise<{ openedNatively: boolean; path?: string }> {
  if (isTauriRuntime()) {
    try {
      const envPath = await invoke<string>('open_credentials_file');
      return { openedNatively: true, path: envPath };
    } catch {
      return { openedNatively: false };
    }
  }
  return { openedNatively: false };
}

function hydrateNativeModeRecord(
  raw: { id: ModeId; filename: string; content: string },
  modesDir: string
): ModeFileRecord {
  const meta = getModeMetadata(raw.id);
  const defaultContent = DEFAULT_MODE_PROMPTS[raw.id] ?? '';
  const separator = modesDir.includes('\\') ? '\\' : '/';
  return {
    ...meta,
    filename: raw.filename || meta.filename,
    content: raw.content,
    isCustomized: raw.content.trim() !== defaultContent.trim(),
    filePath: modesDir ? `${modesDir}${separator}${raw.filename || meta.filename}` : raw.filename,
    updatedAt: new Date().toISOString(),
  };
}

export async function loadModesFromRuntime(): Promise<{
  modesDir: string;
  modes: ModeFileRecord[];
} | null> {
  if (isTauriRuntime()) {
    try {
      const data = await invoke<{
        modes_dir: string;
        modes: Array<{ id: ModeId; filename: string; content: string }>;
      }>('list_modes');
      return {
        modesDir: data.modes_dir,
        modes: data.modes.map((m) => hydrateNativeModeRecord(m, data.modes_dir)),
      };
    } catch {
      return null;
    }
  }

  try {
    const res = await fetch('/api/modes');
    if (!res.ok) return null;
    return (await res.json()) as { modesDir: string; modes: ModeFileRecord[] };
  } catch {
    return null;
  }
}

export async function openPromptsFolderNatively(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    await invoke('open_prompts_folder');
    return true;
  } catch {
    return false;
  }
}

export async function saveModeFileInRuntime(
  modeId: ModeId,
  content: string
): Promise<ModeFileRecord> {
  if (isTauriRuntime()) {
    const saved = await invoke<{ id: ModeId; filename: string; content: string }>('save_mode_file', {
      modeId,
      content,
    });
    return hydrateNativeModeRecord(saved, '');
  }

  const res = await fetch(`/api/modes/${modeId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  const payload = (await res.json()) as { mode?: ModeFileRecord; error?: string };
  if (!res.ok || !payload.mode) {
    throw new Error(payload.error || 'Failed to update mode file.');
  }
  return payload.mode;
}

export async function resetDefaultModesInRuntime(): Promise<{
  modesDir: string;
  modes: ModeFileRecord[];
} | null> {
  if (isTauriRuntime()) {
    await invoke('reset_default_prompts');
    return loadModesFromRuntime();
  }

  const res = await fetch('/api/modes/reset', { method: 'POST' });
  if (!res.ok) return null;
  return (await res.json()) as { modesDir: string; modes: ModeFileRecord[] };
}

export interface StreamEnhanceHandle {
  cancel: () => void;
  finished: Promise<void>;
}

/**
 * Starts a prompt enhancement stream using Tauri native reqwest SSE in desktop builds
 * or Express SSE in web preview. Canceling is explicit-only so hiding the overlay
 * lets generation finish silently in the background.
 */
export function startEnhanceStream(params: {
  input: string;
  modeId: ModeId;
  onChunk: (delta: string) => void;
  onError: (message: string) => void;
}): StreamEnhanceHandle {
  if (isTauriRuntime()) {
    let canceled = false;
    const unlisteners: UnlistenFn[] = [];
    const cleanup = () => {
      while (unlisteners.length > 0) {
        const fn = unlisteners.pop();
        fn?.();
      }
    };

    const finished = (async () => {
      try {
        unlisteners.push(
          await listen<string>('enhance-chunk', (event) => {
            if (!canceled && typeof event.payload === 'string') {
              params.onChunk(event.payload);
            }
          })
        );
        await invoke('enhance_prompt', {
          modeId: params.modeId,
          rawInput: params.input,
        });
      } catch (err) {
        if (!canceled) {
          const msg =
            typeof err === 'string'
              ? err
              : err instanceof Error
                ? err.message
                : 'Failed to enhance prompt.';
          if (!msg.toLowerCase().includes('canceled') && !msg.toLowerCase().includes('cancelled')) {
            params.onError(msg);
          }
        }
      } finally {
        cleanup();
      }
    })();

    return {
      cancel: () => {
        canceled = true;
        cleanup();
        void invoke('cancel_enhance').catch(() => {});
      },
      finished,
    };
  }

  const controller = new AbortController();
  const finished = (async () => {
    try {
      const response = await fetch('/api/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: params.input, modeId: params.modeId }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let message = `Request failed (${response.status})`;
        try {
          const payload = (await response.json()) as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          // keep default
        }
        throw new Error(message);
      }

      if (!response.body) {
        throw new Error('Streaming response body unavailable.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const rawEvent of events) {
          const dataLines = rawEvent
            .split('\n')
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5).trim());
          if (dataLines.length === 0) continue;

          const parsed = JSON.parse(dataLines.join('\n')) as StreamEventPayload;
          if (parsed.type === 'chunk' && parsed.text) {
            params.onChunk(parsed.text);
          } else if (parsed.type === 'error') {
            throw new Error(parsed.message || 'Streaming error from provider.');
          }
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return;
      }
      params.onError(err instanceof Error ? err.message : 'Failed to enhance prompt.');
    }
  })();

  return {
    cancel: () => controller.abort(),
    finished,
  };
}
