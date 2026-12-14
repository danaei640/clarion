import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_MODE_PROMPTS,
  getModeMetadata,
  isValidModeId,
  MODE_CATALOG,
} from '../src/lib/defaultModes';
import type { ModeFileRecord, ModeId } from '../src/lib/types';

export const CONFIG_ROOT_DIR = path.resolve(process.cwd(), '.clarion-config');
export const MODES_DIR = path.resolve(CONFIG_ROOT_DIR, 'modes');

const MAX_PROMPT_BYTES = 32 * 1024;

function resolveConfinedModePath(modeId: ModeId): string {
  if (!isValidModeId(modeId)) {
    throw new Error(`Invalid mode identifier: ${String(modeId)}`);
  }
  const meta = getModeMetadata(modeId);
  const resolved = path.resolve(MODES_DIR, meta.filename);
  if (!resolved.startsWith(MODES_DIR + path.sep)) {
    throw new Error('Path traversal attempt blocked.');
  }
  return resolved;
}

/**
 * Ensures the config modes directory and all 5 default `.md` prompt files exist on first run.
 */
export async function ensureDefaultModeFiles(): Promise<void> {
  await fs.mkdir(MODES_DIR, { recursive: true, mode: 0o700 });

  for (const mode of MODE_CATALOG) {
    const filePath = resolveConfinedModePath(mode.id);
    try {
      await fs.access(filePath);
    } catch {
      await fs.writeFile(filePath, DEFAULT_MODE_PROMPTS[mode.id], {
        encoding: 'utf8',
        mode: 0o600,
      });
    }
  }
}

/**
 * Dynamically reads a mode prompt from disk on every run so file edits take effect immediately.
 */
export async function readModePrompt(modeId: ModeId): Promise<string> {
  await ensureDefaultModeFiles();
  const filePath = resolveConfinedModePath(modeId);
  const content = await fs.readFile(filePath, 'utf8');
  return content.trim() ? content : DEFAULT_MODE_PROMPTS[modeId];
}

export async function listModeFiles(): Promise<{
  modesDir: string;
  modes: ModeFileRecord[];
}> {
  await ensureDefaultModeFiles();
  const modes: ModeFileRecord[] = [];

  for (const meta of MODE_CATALOG) {
    const filePath = resolveConfinedModePath(meta.id);
    const [content, stat] = await Promise.all([
      fs.readFile(filePath, 'utf8'),
      fs.stat(filePath),
    ]);
    modes.push({
      ...meta,
      content,
      isCustomized: content.trim() !== DEFAULT_MODE_PROMPTS[meta.id].trim(),
      filePath,
      updatedAt: stat.mtime.toISOString(),
    });
  }

  return { modesDir: MODES_DIR, modes };
}

export async function saveModeFile(modeId: ModeId, content: string): Promise<ModeFileRecord> {
  if (!isValidModeId(modeId)) {
    throw new Error('Unsupported mode id.');
  }
  const trimmed = content.trim();
  if (!trimmed) {
    throw new Error('Mode prompt cannot be empty.');
  }
  if (Buffer.byteLength(content, 'utf8') > MAX_PROMPT_BYTES) {
    throw new Error('Mode prompt exceeds 32 KB limit.');
  }

  await ensureDefaultModeFiles();
  const filePath = resolveConfinedModePath(modeId);
  await fs.writeFile(filePath, content, { encoding: 'utf8', mode: 0o600 });
  const stat = await fs.stat(filePath);
  const meta = getModeMetadata(modeId);

  return {
    ...meta,
    content,
    isCustomized: trimmed !== DEFAULT_MODE_PROMPTS[modeId].trim(),
    filePath,
    updatedAt: stat.mtime.toISOString(),
  };
}

export async function resetDefaultModeFiles(): Promise<{
  modesDir: string;
  modes: ModeFileRecord[];
}> {
  await fs.mkdir(MODES_DIR, { recursive: true, mode: 0o700 });
  for (const meta of MODE_CATALOG) {
    const filePath = resolveConfinedModePath(meta.id);
    await fs.writeFile(filePath, DEFAULT_MODE_PROMPTS[meta.id], {
      encoding: 'utf8',
      mode: 0o600,
    });
  }
  return listModeFiles();
}
