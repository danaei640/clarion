import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addHistoryEntry,
  countWords,
  CREDENTIALS_ENV_TEMPLATE,
  detectTextDirection,
  estimateTokens,
  filterHistoryEntries,
  filterModelOptions,
  formatHotkeyForDisplay,
  getEnvVarNameForProvider,
  matchesHotkey,
  normalizeGeminiModelId,
  parseAnthropicModelsPayload,
  parseInlineTokens,
  parseOpenAiModelsPayload,
  parseSimpleMarkdown,
  serializeHotkey,
  splitHotkeyTokens,
  validateCustomBaseUrl,
} from './promptUtils';
import { DEFAULT_MODE_PROMPTS, isValidModeId, MODE_CATALOG } from './defaultModes';
import type { HistoryEntry, ProviderModelOption } from './types';

test('detectTextDirection recognizes Persian, Arabic, Hebrew as RTL and Latin as LTR', () => {
  assert.equal(detectTextDirection('یه تابع پایتون بنویس فایل csv بخونه'), 'rtl');
  assert.equal(detectTextDirection('اكتب ملخصا علميا عن الذكاء الاصطناعي'), 'rtl');
  assert.equal(detectTextDirection('Write a Rust function to parse SSE streams'), 'ltr');
  assert.equal(detectTextDirection('12345 !!!'), 'ltr');
  assert.equal(detectTextDirection(''), 'ltr');
});

test('addHistoryEntry caps history strictly at 30 items and keeps newest first', () => {
  let history: HistoryEntry[] = [];
  for (let i = 1; i <= 35; i++) {
    history = addHistoryEntry(history, {
      id: `item-${i}`,
      modeId: 'general',
      rawInput: `raw ${i}`,
      enhancedOutput: `enhanced ${i}`,
      inputDir: 'ltr',
      createdAt: i * 1000,
      wordCount: 2,
    });
  }
  assert.equal(history.length, 30);
  assert.equal(history[0].id, 'item-35');
  assert.equal(history[29].id, 'item-6');
});

test('filterHistoryEntries filters by mode and case-insensitive search query', () => {
  const items: HistoryEntry[] = [
    {
      id: '1',
      modeId: 'developer',
      rawInput: 'rust sse parser',
      enhancedOutput: 'Build a streaming SSE parser in Rust.',
      inputDir: 'ltr',
      createdAt: 1000,
      wordCount: 7,
    },
    {
      id: '2',
      modeId: 'image',
      rawInput: 'غروب کویر',
      enhancedOutput: 'Golden hour desert dunes with crisp shadow geometry.',
      inputDir: 'rtl',
      createdAt: 2000,
      wordCount: 8,
    },
  ];
  assert.equal(filterHistoryEntries(items, '', 'developer').length, 1);
  assert.equal(filterHistoryEntries(items, 'desert', 'all').length, 1);
  assert.equal(filterHistoryEntries(items, 'کویر', 'image').length, 1);
  assert.equal(filterHistoryEntries(items, 'desert', 'developer').length, 0);
});

test('hotkey serialization, matching, and platform formatting work reliably', () => {
  const serialized = serializeHotkey({
    key: 'p',
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    shiftKey: true,
  });
  assert.equal(serialized, 'Mod+Shift+P');
  assert.equal(
    matchesHotkey(
      { key: 'P', metaKey: false, ctrlKey: true, altKey: false, shiftKey: true },
      'Mod+Shift+P'
    ),
    true
  );
  assert.equal(
    matchesHotkey(
      { key: 'P', metaKey: false, ctrlKey: false, altKey: false, shiftKey: true },
      'Mod+Shift+P'
    ),
    false
  );
  assert.equal(formatHotkeyForDisplay('Mod+Shift+P', true), '⌘⇧P');
  assert.equal(formatHotkeyForDisplay('Mod+Shift+P', false), 'Ctrl+Shift+P');
  assert.deepEqual(splitHotkeyTokens('Mod+Shift+P', true), ['⌘', '⇧', 'P']);
  assert.deepEqual(splitHotkeyTokens('Mod+Shift+P', false), ['Ctrl', 'Shift', 'P']);
});

test('validateCustomBaseUrl allows HTTPS public hosts and blocks SSRF targets', () => {
  assert.equal(validateCustomBaseUrl('https://api.openai.com/v1').valid, true);
  assert.equal(validateCustomBaseUrl('https://openrouter.ai/api/v1').valid, true);
  assert.equal(validateCustomBaseUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateCustomBaseUrl('https://169.254.169.254/latest').valid, false);
  assert.equal(validateCustomBaseUrl('https://127.0.0.1:8080/v1').valid, false);
  assert.equal(validateCustomBaseUrl('https://localhost:11434/v1').valid, false);
  assert.equal(validateCustomBaseUrl('https://10.0.0.5/v1').valid, false);
  assert.equal(validateCustomBaseUrl('https://192.168.1.20/v1').valid, false);
  assert.equal(validateCustomBaseUrl('javascript:alert(1)').valid, false);
});

test('parseSimpleMarkdown and parseInlineTokens parse structured Markdown safely', () => {
  const md = [
    '## Objective',
    'Write a **clean** `async` function.',
    '',
    '- Handle empty input',
    '- Preserve types',
    '',
    '```ts',
    'export const ok = true;',
    '```',
  ].join('\n');

  const blocks = parseSimpleMarkdown(md);
  assert.equal(blocks.length, 4);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'list');
  assert.equal(blocks[3].type, 'code');

  const inline = parseInlineTokens('Use **strict** `TypeScript` types.');
  assert.deepEqual(inline, [
    { type: 'text', value: 'Use ' },
    { type: 'bold', value: 'strict' },
    { type: 'text', value: ' ' },
    { type: 'code', value: 'TypeScript' },
    { type: 'text', value: ' types.' },
  ]);
});

test('all 5 default modes exist and enforce standardized English output', () => {
  assert.equal(MODE_CATALOG.length, 5);
  for (const mode of MODE_CATALOG) {
    assert.equal(isValidModeId(mode.id), true);
    assert.match(DEFAULT_MODE_PROMPTS[mode.id], /standardized English/i);
  }
  assert.equal(isValidModeId('../etc/passwd'), false);
  assert.equal(countWords('one two   three\nfour'), 4);
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens('one two three four'), 5);
});

test('provider model normalization, payload parsing, and combobox filtering work cleanly', () => {
  assert.equal(normalizeGeminiModelId('models/gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(normalizeGeminiModelId('gemini-2.5-flash'), 'gemini-2.5-flash');

  const openAiModels = parseOpenAiModelsPayload({
    data: [
      { id: 'gpt-4o-mini' },
      { id: 'gpt-4o', name: 'GPT-4o' },
      { id: 'gpt-4o-mini' },
      { id: '' },
    ],
  });
  assert.deepEqual(openAiModels, [
    { id: 'gpt-4o', displayName: 'GPT-4o' },
    { id: 'gpt-4o-mini', displayName: undefined },
  ]);

  const anthropicModels = parseAnthropicModelsPayload({
    data: [
      { id: 'claude-3-7-sonnet-20250219', display_name: 'Claude 3.7 Sonnet' },
      { id: 'claude-3-5-haiku-20241022', display_name: 'Claude 3.5 Haiku' },
    ],
  });
  assert.equal(anthropicModels.length, 2);
  assert.equal(anthropicModels[0].displayName, 'Claude 3.7 Sonnet');

  const list: ProviderModelOption[] = [
    { id: 'models-other-flash', displayName: 'Other Flash' },
    { id: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen' },
    { id: 'flash', displayName: 'Flash Exact' },
    { id: 'flash-lite', displayName: 'Flash Lite' },
  ];
  const filtered = filterModelOptions(list, 'flash');
  assert.deepEqual(
    filtered.map((m) => m.id),
    ['flash', 'flash-lite', 'models-other-flash']
  );
  assert.equal(filterModelOptions(list, '').length, 4);
  assert.equal(getEnvVarNameForProvider('gemini-managed'), 'GEMINI_API_KEY');
  assert.equal(getEnvVarNameForProvider('openai-compatible'), 'OPENAI_API_KEY');
  assert.equal(getEnvVarNameForProvider('anthropic'), 'ANTHROPIC_API_KEY');
  assert.match(CREDENTIALS_ENV_TEMPLATE, /GEMINI_API_KEY=/);
  assert.match(CREDENTIALS_ENV_TEMPLATE, /OPENAI_API_KEY=/);
  assert.match(CREDENTIALS_ENV_TEMPLATE, /ANTHROPIC_API_KEY=/);
});
