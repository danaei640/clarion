import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';

dotenv.config();
import { createServer as createViteServer } from 'vite';
import { isValidModeId } from './src/lib/defaultModes';
import {
  ensureDefaultModeFiles,
  listModeFiles,
  readModePrompt,
  resetDefaultModeFiles,
  saveModeFile,
} from './server/modesStore';
import { loadSettings, sanitizeSettings, saveSettings } from './server/vault';
import {
  formatUpstreamError,
  listProviderModels,
  streamEnhancedPrompt,
  testProviderConnection,
} from './server/llmAdapter';

const PORT = Number(process.env.PORT) || 3000;
const MAX_INPUT_CHARS = 12_000;

async function startServer() {
  await ensureDefaultModeFiles();

  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const getServerKeys = () => ({
    gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
    openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
  });

  app.get('/api/health', (_req, res) => {
    const hasServerKeys = getServerKeys();
    res.json({
      ok: true,
      hasServerGeminiKey: hasServerKeys.gemini,
      hasServerKeys,
    });
  });

  app.get('/api/modes', async (_req, res) => {
    try {
      const data = await listModeFiles();
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err) });
    }
  });

  app.put('/api/modes/:id', async (req, res) => {
    const modeId = req.params.id;
    if (!isValidModeId(modeId)) {
      res.status(400).json({ error: 'Invalid mode identifier.' });
      return;
    }
    const content = req.body?.content;
    if (typeof content !== 'string' || !content.trim()) {
      res.status(400).json({ error: 'Prompt content must be a non-empty string.' });
      return;
    }
    try {
      const updated = await saveModeFile(modeId, content);
      res.json({ mode: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save mode file.' });
    }
  });

  app.post('/api/modes/reset', async (_req, res) => {
    try {
      const data = await resetDefaultModeFiles();
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err) });
    }
  });

  app.get('/api/settings', async (_req, res) => {
    try {
      const settings = await loadSettings();
      const hasServerKeys = getServerKeys();
      res.json({
        settings,
        hasServerGeminiKey: hasServerKeys.gemini,
        hasServerKeys,
      });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err) });
    }
  });

  app.put('/api/settings', async (req, res) => {
    try {
      const saved = await saveSettings(req.body ?? {});
      res.json({ settings: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid settings payload.' });
    }
  });

  app.post('/api/credentials/reload', (_req, res) => {
    dotenv.config({ override: false });
    res.json({ hasServerKeys: getServerKeys() });
  });

  app.post('/api/test-connection', async (req, res) => {
    try {
      const candidate = req.body && Object.keys(req.body).length > 0
        ? sanitizeSettings(req.body)
        : await loadSettings();
      const result = await testProviderConnection(candidate);
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'Invalid connection settings.',
      });
    }
  });

  app.post('/api/models', async (req, res) => {
    try {
      const candidate = req.body && Object.keys(req.body).length > 0
        ? sanitizeSettings(req.body)
        : await loadSettings();
      const result = await listProviderModels(candidate);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        provider: 'gemini-managed',
        endpoint: '',
        models: [],
        message: err instanceof Error ? err.message : 'Invalid provider configuration.',
      });
    }
  });

  app.post('/api/enhance', async (req, res) => {
    const rawInput = req.body?.input;
    const modeId = req.body?.modeId;

    if (typeof rawInput !== 'string' || !rawInput.trim()) {
      res.status(400).json({ error: 'Please enter a prompt to enhance.' });
      return;
    }
    if (rawInput.length > MAX_INPUT_CHARS) {
      res.status(400).json({ error: `Input exceeds maximum length of ${MAX_INPUT_CHARS} characters.` });
      return;
    }
    if (typeof modeId !== 'string' || !isValidModeId(modeId)) {
      res.status(400).json({ error: 'Invalid enhancement mode selected.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
      clearTimeout(timeout);
    });

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const [systemPrompt, settings] = await Promise.all([
        readModePrompt(modeId),
        loadSettings(),
      ]);

      await streamEnhancedPrompt({
        rawInput: rawInput.trim(),
        systemPrompt,
        settings,
        signal: controller.signal,
        onChunk: (text) => writeEvent({ type: 'chunk', text }),
      });

      writeEvent({ type: 'done' });
    } catch (err) {
      writeEvent({ type: 'error', message: formatUpstreamError(err) });
    } finally {
      clearTimeout(timeout);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Clarion server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Clarion server:', err);
  process.exit(1);
});
