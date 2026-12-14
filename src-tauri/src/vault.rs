use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use argon2::Argon2;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum VaultError {
    #[error("Failed to locate OS configuration directory")]
    MissingConfigDir,
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("Key derivation error")]
    Kdf,
    #[error("Authenticated encryption failed")]
    Crypto,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProviderKind {
    OpenaiCompatible,
    Anthropic,
    Gemini,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultSecrets {
    pub provider: ProviderKind,
    pub model: String,
    pub base_url: String,
    pub api_key: String,
    pub hotkey: String,
}

/// Public projection returned to the WebView — never exposes the raw API key.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PublicConfig {
    pub provider: ProviderKind,
    pub model: String,
    pub base_url: String,
    pub hotkey: String,
    pub has_api_key: bool,
}

impl From<&VaultSecrets> for PublicConfig {
    fn from(secret: &VaultSecrets) -> Self {
        Self {
            provider: secret.provider.clone(),
            model: secret.model.clone(),
            base_url: secret.base_url.clone(),
            hotkey: secret.hotkey.clone(),
            has_api_key: !secret.api_key.trim().is_empty(),
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct EncryptedVaultFile {
    version: u8,
    salt_b64: String,
    nonce_b64: String,
    ciphertext_b64: String,
}

pub fn config_root() -> Result<PathBuf, VaultError> {
    let base = dirs::config_dir().ok_or(VaultError::MissingConfigDir)?;
    let dir = base.join("clarion");
    fs::create_dir_all(&dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))?;
    }
    Ok(dir)
}

fn vault_path() -> Result<PathBuf, VaultError> {
    Ok(config_root()?.join("vault.enc.json"))
}

fn machine_material() -> String {
    let host = hostname::get()
        .ok()
        .and_then(|s| s.into_string().ok())
        .unwrap_or_else(|| "clarion-host".into());
    let user = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_else(|_| "local-user".into());
    format!("clarion-v1:{host}:{user}:{}", std::env::consts::OS)
}

fn derive_key(salt: &[u8]) -> Result<[u8; 32], VaultError> {
    let mut key = [0u8; 32];
    let material = machine_material();
    Argon2::default()
        .hash_password_into(material.as_bytes(), salt, &mut key)
        .map_err(|_| VaultError::Kdf)?;
    Ok(key)
}

pub fn save_secrets(secrets: &VaultSecrets) -> Result<(), VaultError> {
    let mut salt = [0u8; 32];
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce_bytes);

    let key = derive_key(&salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| VaultError::Crypto)?;
    let plaintext = serde_json::to_vec(secrets)?;
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce_bytes), plaintext.as_ref())
        .map_err(|_| VaultError::Crypto)?;

    let envelope = EncryptedVaultFile {
        version: 1,
        salt_b64: B64.encode(salt),
        nonce_b64: B64.encode(nonce_bytes),
        ciphertext_b64: B64.encode(ciphertext),
    };

    let path = vault_path()?;
    let serialized = serde_json::to_vec_pretty(&envelope)?;
    fs::write(&path, serialized)?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
    }

    Ok(())
}

pub fn load_secrets() -> Result<Option<VaultSecrets>, VaultError> {
    let path = vault_path()?;
    if !path.exists() {
        return Ok(None);
    }

    let raw = fs::read(&path)?;
    let envelope: EncryptedVaultFile = serde_json::from_slice(&raw)?;
    let salt = B64.decode(envelope.salt_b64).map_err(|_| VaultError::Crypto)?;
    let nonce_bytes = B64.decode(envelope.nonce_b64).map_err(|_| VaultError::Crypto)?;
    let ciphertext = B64.decode(envelope.ciphertext_b64).map_err(|_| VaultError::Crypto)?;

    let key = derive_key(&salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| VaultError::Crypto)?;
    let plaintext = cipher
        .decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_ref())
        .map_err(|_| VaultError::Crypto)?;

    let secrets: VaultSecrets = serde_json::from_slice(&plaintext)?;
    Ok(Some(secrets))
}

const DEFAULT_ENV_TEMPLATE: &str = "\
# Clarion Provider Credentials (local file, 0600 permissions)
# Paste your API key(s) below and save this file. Clarion reads changes automatically.

GEMINI_API_KEY=
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CredentialsStatus {
    pub gemini: bool,
    pub openai: bool,
    pub anthropic: bool,
    pub env_path: String,
}

pub fn credentials_env_path() -> Result<PathBuf, VaultError> {
    Ok(config_root()?.join(".env"))
}

pub fn ensure_credentials_env_file() -> Result<PathBuf, VaultError> {
    let path = credentials_env_path()?;
    if !path.exists() {
        fs::write(&path, DEFAULT_ENV_TEMPLATE)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
        }
    }
    Ok(path)
}

pub fn parse_env_map(raw: &str) -> std::collections::HashMap<String, String> {
    let mut map = std::collections::HashMap::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let cleaned = trimmed.strip_prefix("export ").unwrap_or(trimmed).trim();
        if let Some((k, v)) = cleaned.split_once('=') {
            let key = k.trim();
            if key.is_empty() {
                continue;
            }
            let mut val = v.trim();
            if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
                || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
            {
                val = &val[1..val.len() - 1];
            }
            if !val.trim().is_empty() {
                map.insert(key.to_string(), val.trim().to_string());
            }
        }
    }
    map
}

pub fn read_env_key(var_name: &str) -> Option<String> {
    if let Ok(path) = credentials_env_path() {
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Some(val) = parse_env_map(&raw).get(var_name) {
                if !val.trim().is_empty() {
                    return Some(val.trim().to_string());
                }
            }
        }
    }
    std::env::var(var_name)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn env_var_for_provider(provider: &ProviderKind) -> &'static str {
    match provider {
        ProviderKind::OpenaiCompatible => "OPENAI_API_KEY",
        ProviderKind::Anthropic => "ANTHROPIC_API_KEY",
        ProviderKind::Gemini => "GEMINI_API_KEY",
    }
}

pub fn resolve_secrets_with_env(mut secrets: VaultSecrets) -> VaultSecrets {
    if secrets.api_key.trim().is_empty() {
        if let Some(key) = read_env_key(env_var_for_provider(&secrets.provider)) {
            secrets.api_key = key;
        }
    }
    secrets
}

pub fn get_credentials_status() -> Result<CredentialsStatus, VaultError> {
    let path = ensure_credentials_env_file()?;
    Ok(CredentialsStatus {
        gemini: read_env_key("GEMINI_API_KEY").is_some(),
        openai: read_env_key("OPENAI_API_KEY").is_some(),
        anthropic: read_env_key("ANTHROPIC_API_KEY").is_some(),
        env_path: path.to_string_lossy().to_string(),
    })
}
