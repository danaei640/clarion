import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  getDefaultBaseUrlForProvider,
  normalizeGeminiModelId,
  parseAnthropicModelsPayload,
  parseOpenAiModelsPayload,
  validateCustomBaseUrl,
} from '../src/lib/promptUtils';
import type {
  ConnectionTestResult,
  ProviderModelOption,
  ProviderModelsResponse,
  ProviderSettings,
} from '../src/lib/types';

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error(
      'GEMINI_API_KEY is not configured in the server environment. Configure it in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function resolveActiveGeminiModel(settings: ProviderSettings): string {
  if (
    (settings.provider === 'gemini-managed' || settings.provider === 'gemini') &&
    settings.model &&
    /^gemini-/.test(settings.model)
  ) {
    return settings.model;
  }
  return DEFAULT_GEMINI_MODEL;
}

export function formatUpstreamError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return 'API key authentication failed. Verify your server secret in Settings > Secrets.';
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('rate limit')) {
    return 'Rate limit reached (429). Wait a few seconds and retry, or check your quota tier.';
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return 'Requested model was not found (404). Switch to gemini-4-hydrogen in Settings.';
  }
  if (lower.includes('abort') || lower.includes('timeout') || lower.includes('timed out')) {
    return 'The enhancement request timed out or was cancelled.';
  }
  return raw || 'Unexpected error communicating with the LLM provider.';
}

export interface StreamEnhanceOptions {
  rawInput: string;
  systemPrompt: string;
  settings: ProviderSettings;
  signal: AbortSignal;
  onChunk: (text: string) => void;
}

async function streamOpenAiCompatible(options: StreamEnhanceOptions): Promise<void> {
  const { rawInput, systemPrompt, settings, signal, onChunk } = options;
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'OPENAI_API_KEY is not set on the server. Add it in Settings > Secrets (or use the native Tauri desktop app vault), or switch to Google Gemini.'
    );
  }
  const rawBase = settings.baseUrl?.trim() || getDefaultBaseUrlForProvider('openai-compatible');
  const check = validateCustomBaseUrl(rawBase);
  if (!check.valid) {
    throw new Error(check.reason || 'Invalid Base URL.');
  }
  const endpoint = `${rawBase.replace(/\/+$/, '')}/chat/completions`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: settings.model,
      stream: true,
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `Transform the following raw user input into a single, standardized, high-performing English prompt following your system instructions.\n\n<raw_user_input>\n${rawInput}\n</raw_user_input>`,
        },
      ],
    }),
    signal,
  });

  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      errText
        ? `Provider returned HTTP ${response.status}: ${errText.slice(0, 200)}`
        : `Provider returned HTTP ${response.status}.`
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done || signal.aborted) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const parsed = JSON.parse(data) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) onChunk(delta);
      } catch {
        // Ignore partial non-JSON lines
      }
    }
  }
}

async function streamAnthropic(options: StreamEnhanceOptions): Promise<void> {
  const { rawInput, systemPrompt, settings, signal, onChunk } = options;
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'ANTHROPIC_API_KEY is not set on the server. Add it in Settings > Secrets (or use the native Tauri desktop app vault), or switch to Google Gemini.'
    );
  }
  const endpoint = `${getDefaultBaseUrlForProvider('anthropic')}/messages`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: settings.model,
      max_tokens: 2048,
      stream: true,
      system: systemPrompt,
      messages: [
        {
          role: 'user',
          content: `Transform the following raw user input into a single, standardized, high-performing English prompt following your system instructions.\n\n<raw_user_input>\n${rawInput}\n</raw_user_input>`,
        },
      ],
    }),
    signal,
  });

  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      errText
        ? `Anthropic returned HTTP ${response.status}: ${errText.slice(0, 200)}`
        : `Anthropic returned HTTP ${response.status}.`
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done || signal.aborted) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data) continue;
      try {
        const parsed = JSON.parse(data) as {
          type?: string;
          delta?: { type?: string; text?: string };
        };
        if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
          onChunk(parsed.delta.text);
        }
      } catch {
        // Ignore partial non-JSON lines
      }
    }
  }
}

/**
 * Streams an enhanced standardized English prompt using server-side provider adapters.
 * Always executes strictly on the server so credentials never reach the browser.
 */
export async function streamEnhancedPrompt(options: StreamEnhanceOptions): Promise<void> {
  const { rawInput, systemPrompt, settings, signal, onChunk } = options;

  if (settings.provider === 'openai-compatible') {
    await streamOpenAiCompatible(options);
    return;
  }

  if (settings.provider === 'anthropic') {
    await streamAnthropic(options);
    return;
  }

  const ai = createGeminiClient();
  const model = resolveActiveGeminiModel(settings);

  const userPayload = `Transform the following raw user input into a single, standardized, high-performing English prompt following your system instructions.

<raw_user_input>
${rawInput}
</raw_user_input>`;

  const config: {
    systemInstruction: string;
    thinkingConfig?: { thinkingLevel: ThinkingLevel };
  } = {
    systemInstruction: systemPrompt,
  };

  if (model === 'gemini-4-hydrogen' || model === 'gemini-4-neon') {
    config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
  }

  const stream = await ai.models.generateContentStream({
    model,
    contents: userPayload,
    config,
  });

  for await (const chunk of stream) {
    if (signal.aborted) {
      return;
    }
    const text = chunk.text;
    if (text) {
      onChunk(text);
    }
  }
}

export async function testProviderConnection(
  settings: ProviderSettings
): Promise<ConnectionTestResult> {
  const start = Date.now();

  if (settings.provider === 'openai-compatible') {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      return {
        ok: false,
        provider: settings.provider,
        model: settings.model,
        latencyMs: Date.now() - start,
        message: 'Set OPENAI_API_KEY in Settings > Secrets to test OpenAI-Compatible live here.',
      };
    }
    const rawBase = settings.baseUrl?.trim() || getDefaultBaseUrlForProvider('openai-compatible');
    const check = validateCustomBaseUrl(rawBase);
    if (!check.valid) {
      return {
        ok: false,
        provider: settings.provider,
        model: settings.model,
        latencyMs: Date.now() - start,
        message: check.reason || 'Invalid Base URL.',
      };
    }
    try {
      const res = await fetch(`${rawBase.replace(/\/+$/, '')}/models`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return {
          ok: false,
          provider: settings.provider,
          model: settings.model,
          latencyMs,
          message: `Provider returned HTTP ${res.status}. Verify OPENAI_API_KEY and Base URL.`,
        };
      }
      return {
        ok: true,
        provider: settings.provider,
        model: settings.model,
        latencyMs,
        message: `Connected in ${latencyMs} ms.`,
      };
    } catch (err) {
      return {
        ok: false,
        provider: settings.provider,
        model: settings.model,
        latencyMs: Date.now() - start,
        message: formatUpstreamError(err),
      };
    }
  }

  if (settings.provider === 'anthropic') {
    const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) {
      return {
        ok: false,
        provider: settings.provider,
        model: settings.model,
        latencyMs: Date.now() - start,
        message: 'Set ANTHROPIC_API_KEY in Settings > Secrets to test Anthropic live here.',
      };
    }
    try {
      const res = await fetch(`${getDefaultBaseUrlForProvider('anthropic')}/models`, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return {
          ok: false,
          provider: settings.provider,
          model: settings.model,
          latencyMs,
          message: `Anthropic returned HTTP ${res.status}. Verify ANTHROPIC_API_KEY.`,
        };
      }
      return {
        ok: true,
        provider: settings.provider,
        model: settings.model,
        latencyMs,
        message: `Connected in ${latencyMs} ms.`,
      };
    } catch (err) {
      return {
        ok: false,
        provider: settings.provider,
        model: settings.model,
        latencyMs: Date.now() - start,
        message: formatUpstreamError(err),
      };
    }
  }

  try {
    const ai = createGeminiClient();
    const model = resolveActiveGeminiModel(settings);
    const response = await ai.models.generateContent({
      model,
      contents: 'Reply with OK',
      config:
        model === 'gemini-4-hydrogen' || model === 'gemini-4-neon'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : undefined,
    });
    const latencyMs = Date.now() - start;
    const reply = (response.text ?? '').trim();

    return {
      ok: true,
      provider: settings.provider,
      model,
      latencyMs,
      message: reply
        ? `Connected to ${model} in ${latencyMs} ms.`
        : `Connected to ${model} (${latencyMs} ms).`,
    };
  } catch (err) {
    return {
      ok: false,
      provider: settings.provider,
      model: settings.model,
      latencyMs: Date.now() - start,
      message: formatUpstreamError(err),
    };
  }
}

export async function listProviderModels(
  settings: ProviderSettings
): Promise<ProviderModelsResponse> {
  const provider = settings.provider;

  if (provider === 'gemini-managed' || provider === 'gemini') {
    const endpoint = `${getDefaultBaseUrlForProvider(provider)}/models`;
    try {
      const ai = createGeminiClient();
      const pager = await ai.models.list({ config: { pageSize: 100 } });
      const seen = new Set<string>();
      const geminiModels: ProviderModelOption[] = [];
      const otherModels: ProviderModelOption[] = [];
      let count = 0;

      for await (const item of pager) {
        count += 1;
        if (count > 200) break;
        if (!item?.name) continue;
        if (
          Array.isArray(item.supportedActions) &&
          item.supportedActions.length > 0 &&
          !item.supportedActions.includes('generateContent')
        ) {
          continue;
        }
        const id = normalizeGeminiModelId(item.name);
        if (!id || seen.has(id)) continue;
        seen.add(id);

        const displayName =
          typeof item.displayName === 'string' && item.displayName.trim() !== id
            ? item.displayName.trim()
            : undefined;
        const description =
          typeof item.description === 'string' && item.description.trim()
            ? item.description.trim()
            : undefined;

        const entry: ProviderModelOption = { id, displayName, description };
        if (/^gemini-/i.test(id)) {
          geminiModels.push(entry);
        } else {
          otherModels.push(entry);
        }
      }

      return {
        ok: true,
        provider,
        endpoint,
        models: [...geminiModels, ...otherModels],
      };
    } catch (err) {
      return {
        ok: false,
        provider,
        endpoint,
        models: [],
        message: formatUpstreamError(err),
      };
    }
  }

  if (provider === 'openai-compatible') {
    const rawBase = settings.baseUrl?.trim() || getDefaultBaseUrlForProvider(provider);
    const check = validateCustomBaseUrl(rawBase);
    if (!check.valid) {
      return {
        ok: false,
        provider,
        endpoint: rawBase,
        models: [],
        message: check.reason || 'Invalid Base URL.',
      };
    }
    const normalizedBase = rawBase.replace(/\/+$/, '');
    const endpoint = normalizedBase.endsWith('/models')
      ? normalizedBase
      : `${normalizedBase}/models`;

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (process.env.OPENAI_API_KEY?.trim()) {
        headers.Authorization = `Bearer ${process.env.OPENAI_API_KEY.trim()}`;
      }

      const res = await fetch(endpoint, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(10_000),
      });

      if (!res.ok) {
        const authHint =
          res.status === 401 || res.status === 403
            ? `Endpoint requires API key authentication (HTTP ${res.status}). Type any model ID manually.`
            : `Provider returned HTTP ${res.status} from /models. Type any model ID manually.`;
        return {
          ok: false,
          provider,
          endpoint,
          models: [],
          message: authHint,
        };
      }

      const json: unknown = await res.json();
      const models = parseOpenAiModelsPayload(json);
      return {
        ok: true,
        provider,
        endpoint,
        models,
        message: models.length === 0 ? 'No models returned by /models endpoint.' : undefined,
      };
    } catch (err) {
      return {
        ok: false,
        provider,
        endpoint,
        models: [],
        message: formatUpstreamError(err),
      };
    }
  }

  // Anthropic standard GET /v1/models
  const endpoint = `${getDefaultBaseUrlForProvider('anthropic')}/models`;
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'anthropic-version': '2023-06-01',
    };
    if (process.env.ANTHROPIC_API_KEY?.trim()) {
      headers['x-api-key'] = process.env.ANTHROPIC_API_KEY.trim();
    }

    const res = await fetch(endpoint, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const authHint =
        res.status === 401 || res.status === 403
          ? `Anthropic /v1/models requires an API key (HTTP ${res.status}). Type any model ID manually.`
          : `Anthropic returned HTTP ${res.status} from /v1/models. Type any model ID manually.`;
      return {
        ok: false,
        provider,
        endpoint,
        models: [],
        message: authHint,
      };
    }

    const json: unknown = await res.json();
    const models = parseAnthropicModelsPayload(json);
    return {
      ok: true,
      provider,
      endpoint,
      models,
      message: models.length === 0 ? 'No models returned by Anthropic /v1/models.' : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      provider,
      endpoint,
      models: [],
      message: formatUpstreamError(err),
    };
  }
}
