import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_SETTINGS,
  getDefaultBaseUrlForProvider,
  getDefaultModelForProvider,
  validateCustomBaseUrl,
} from '../src/lib/promptUtils';
import type { ProviderKind, ProviderSettings } from '../src/lib/types';
import { CONFIG_ROOT_DIR } from './modesStore';

const VAULT_FILE = path.resolve(CONFIG_ROOT_DIR, 'settings.vault.json');
const SALT_FILE = path.resolve(CONFIG_ROOT_DIR, 'vault.salt');

interface EncryptedEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
}

const VALID_PROVIDERS: readonly ProviderKind[] = [
  'gemini-managed',
  'openai-compatible',
  'anthropic',
  'gemini',
] as const;

function isValidProvider(value: unknown): value is ProviderKind {
  return typeof value === 'string' && VALID_PROVIDERS.includes(value as ProviderKind);
}

async function getOrCreateSalt(): Promise<Buffer> {
  await fs.mkdir(CONFIG_ROOT_DIR, { recursive: true, mode: 0o700 });
  try {
    const existing = await fs.readFile(SALT_FILE, 'utf8');
    const buf = Buffer.from(existing.trim(), 'hex');
    if (buf.length === 32) return buf;
  } catch {
    // Generate fresh machine salt on first boot
  }
  const salt = crypto.randomBytes(32);
  await fs.writeFile(SALT_FILE, salt.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  return salt;
}

async function deriveVaultKey(): Promise<Buffer> {
  const salt = await getOrCreateSalt();
  const machineFingerprint = [
    os.hostname(),
    os.platform(),
    os.arch(),
    os.userInfo().username,
    'clarion-local-vault-v1',
  ].join(':');
  return crypto.scryptSync(machineFingerprint, salt, 32);
}

function encryptJson(payload: unknown, key: Buffer): EncryptedEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

function decryptJson<T>(envelope: EncryptedEnvelope, key: Buffer): T {
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8')) as T;
}

export function sanitizeSettings(input: Partial<ProviderSettings>): ProviderSettings {
  const provider: ProviderKind = isValidProvider(input.provider)
    ? input.provider
    : DEFAULT_SETTINGS.provider;

  const rawModel = typeof input.model === 'string' ? input.model.trim() : '';
  const model =
    rawModel && rawModel.length <= 120 && /^[A-Za-z0-9._:/-]+$/.test(rawModel)
      ? rawModel
      : getDefaultModelForProvider(provider);

  let baseUrl = '';
  if (provider === 'openai-compatible') {
    const candidate =
      typeof input.baseUrl === 'string' && input.baseUrl.trim()
        ? input.baseUrl.trim()
        : getDefaultBaseUrlForProvider(provider);
    const check = validateCustomBaseUrl(candidate);
    if (!check.valid) {
      throw new Error(check.reason || 'Invalid custom base URL.');
    }
    baseUrl = candidate;
  }

  const rawHotkey = typeof input.hotkey === 'string' ? input.hotkey.trim() : '';
  const hotkey =
    rawHotkey && rawHotkey.length <= 40 && /^[A-Za-z0-9+]+$/.test(rawHotkey)
      ? rawHotkey
      : DEFAULT_SETTINGS.hotkey;

  return { provider, model, baseUrl, hotkey };
}

export async function loadSettings(): Promise<ProviderSettings> {
  try {
    const raw = await fs.readFile(VAULT_FILE, 'utf8');
    const envelope = JSON.parse(raw) as EncryptedEnvelope;
    if (envelope.v !== 1 || envelope.alg !== 'aes-256-gcm') {
      return { ...DEFAULT_SETTINGS };
    }
    const key = await deriveVaultKey();
    const parsed = decryptJson<Partial<ProviderSettings>>(envelope, key);
    return sanitizeSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(input: Partial<ProviderSettings>): Promise<ProviderSettings> {
  const sanitized = sanitizeSettings(input);
  const key = await deriveVaultKey();
  const envelope = encryptJson(sanitized, key);
  await fs.mkdir(CONFIG_ROOT_DIR, { recursive: true, mode: 0o700 });
  await fs.writeFile(VAULT_FILE, JSON.stringify(envelope, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return sanitized;
}
