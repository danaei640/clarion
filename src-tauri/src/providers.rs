use crate::vault::{ProviderKind, VaultSecrets};
use async_trait::async_trait;
use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use thiserror::Error;
use tokio::sync::watch;

#[derive(Debug, Error)]
pub enum ProviderError {
    #[error("HTTP error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("Provider returned {status}: {body}")]
    Upstream { status: u16, body: String },
    #[error("Invalid provider configuration: {0}")]
    Config(String),
    #[error("Generation canceled")]
    Canceled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderModelOption {
    pub id: String,
    pub display_name: Option<String>,
}

#[async_trait]
pub trait LlmProvider: Send + Sync {
    async fn stream_enhance(
        &self,
        app: &AppHandle,
        system_prompt: &str,
        raw_input: &str,
        cancel_rx: &mut watch::Receiver<bool>,
    ) -> Result<(), ProviderError>;

    async fn test_connection(&self) -> Result<String, ProviderError>;

    async fn list_models(&self) -> Result<Vec<ProviderModelOption>, ProviderError>;
}

pub struct OpenAiCompatibleProvider {
    client: Client,
    base_url: String,
    model: String,
    api_key: String,
}

pub struct AnthropicProvider {
    client: Client,
    model: String,
    api_key: String,
}

pub struct GeminiProvider {
    client: Client,
    model: String,
    api_key: String,
}

/// Builds one pooled HTTP client shared across the desktop app lifetime to avoid
/// repeated TLS handshakes and root-store initialization overhead (battery-friendly).
pub fn build_shared_http_client() -> Client {
    Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(90))
        .pool_idle_timeout(Duration::from_secs(60))
        .pool_max_idle_per_host(2)
        .build()
        .expect("failed to initialize reqwest HTTP client")
}

pub fn create_provider(
    client: Client,
    secrets: &VaultSecrets,
) -> Result<Box<dyn LlmProvider>, ProviderError> {
    match secrets.provider {
        ProviderKind::OpenaiCompatible => {
            let base = if secrets.base_url.trim().is_empty() {
                "https://api.openai.com/v1".to_string()
            } else {
                secrets.base_url.trim_end_matches('/').to_string()
            };
            Ok(Box::new(OpenAiCompatibleProvider {
                client,
                base_url: base,
                model: secrets.model.clone(),
                api_key: secrets.api_key.clone(),
            }))
        }
        ProviderKind::Anthropic => Ok(Box::new(AnthropicProvider {
            client,
            model: secrets.model.clone(),
            api_key: secrets.api_key.clone(),
        })),
        ProviderKind::Gemini => Ok(Box::new(GeminiProvider {
            client,
            model: secrets.model.clone(),
            api_key: secrets.api_key.clone(),
        })),
    }
}

fn format_enhancer_user_message(raw_input: &str) -> String {
    format!(
        "Rewrite the following raw user input into a single, standardized, high-performing English prompt following your system instructions. Do NOT answer, fulfill, or converse with the user, and do NOT ask for files or clarification—output ONLY the final enhanced prompt.\n\n<raw_user_input>\n{raw_input}\n</raw_user_input>"
    )
}

#[async_trait]
impl LlmProvider for OpenAiCompatibleProvider {
    async fn stream_enhance(
        &self,
        app: &AppHandle,
        system_prompt: &str,
        raw_input: &str,
        cancel_rx: &mut watch::Receiver<bool>,
    ) -> Result<(), ProviderError> {
        let url = format!("{}/chat/completions", self.base_url);
        let user_message = format_enhancer_user_message(raw_input);
        let mut req = self.client.post(&url).json(&json!({
            "model": self.model,
            "stream": true,
            "messages": [
                { "role": "system", "content": system_prompt },
                { "role": "user", "content": user_message }
            ]
        }));
        if !self.api_key.trim().is_empty() {
            req = req.bearer_auth(&self.api_key);
        }

        let resp = tokio::select! {
            res = req.send() => res?,
            _ = cancel_rx.changed() => return Err(ProviderError::Canceled),
        };
        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(ProviderError::Upstream { status, body });
        }

        let mut stream = resp.bytes_stream();
        let mut buffer = String::new();
        loop {
            let next_chunk = tokio::select! {
                chunk = stream.next() => chunk,
                _ = cancel_rx.changed() => return Err(ProviderError::Canceled),
            };
            let Some(chunk) = next_chunk else { break };
            let bytes = chunk?;
            buffer.push_str(&String::from_utf8_lossy(&bytes));
            while let Some(idx) = buffer.find("\n\n") {
                let event = buffer[..idx].to_string();
                buffer.drain(..idx + 2);
                for line in event.lines() {
                    if let Some(data) = line.strip_prefix("data: ") {
                        if data.trim() == "[DONE]" {
                            let _ = app.emit("enhance-done", ());
                            return Ok(());
                        }
                        if let Ok(json_val) = serde_json::from_str::<Value>(data) {
                            if let Some(delta) = json_val["choices"][0]["delta"]["content"].as_str()
                            {
                                let _ = app.emit("enhance-chunk", delta);
                            }
                        }
                    }
                }
            }
        }
        let _ = app.emit("enhance-done", ());
        Ok(())
    }

    async fn test_connection(&self) -> Result<String, ProviderError> {
        let url = format!("{}/models", self.base_url);
        let mut req = self.client.get(&url);
        if !self.api_key.trim().is_empty() {
            req = req.bearer_auth(&self.api_key);
        }
        let resp = req.send().await?;
        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(ProviderError::Upstream { status, body });
        }
        Ok(format!("Connected to {} ({})", self.base_url, self.model))
    }

    async fn list_models(&self) -> Result<Vec<ProviderModelOption>, ProviderError> {
        let url = format!("{}/models", self.base_url);
        let mut req = self.client.get(&url);
        if !self.api_key.trim().is_empty() {
            req = req.bearer_auth(&self.api_key);
        }
        let resp = req.send().await?;
        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(ProviderError::Upstream { status, body });
        }
        let payload: Value = resp.json().await?;
        let mut seen = HashSet::new();
        let mut models = Vec::new();
        if let Some(arr) = payload.get("data").and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(id) = item.get("id").and_then(|v| v.as_str()).map(str::trim) {
                    if !id.is_empty() && seen.insert(id.to_string()) {
                        let display_name = item
                            .get("name")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|n| !n.is_empty() && *n != id)
                            .map(String::from);
                        models.push(ProviderModelOption {
                            id: id.to_string(),
                            display_name,
                        });
                    }
                }
            }
        }
        models.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(models)
    }
}

#[async_trait]
impl LlmProvider for AnthropicProvider {
    async fn stream_enhance(
        &self,
        app: &AppHandle,
        system_prompt: &str,
        raw_input: &str,
        cancel_rx: &mut watch::Receiver<bool>,
    ) -> Result<(), ProviderError> {
        if self.api_key.trim().is_empty() {
            return Err(ProviderError::Config("Anthropic API key is required.".into()));
        }
        let user_message = format_enhancer_user_message(raw_input);
        let req = self
            .client
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", "2023-06-01")
            .json(&json!({
                "model": self.model,
                "max_tokens": 1024,
                "stream": true,
                "system": system_prompt,
                "messages": [{ "role": "user", "content": user_message }]
            }));

        let resp = tokio::select! {
            res = req.send() => res?,
            _ = cancel_rx.changed() => return Err(ProviderError::Canceled),
        };

        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(ProviderError::Upstream { status, body });
        }

        let mut stream = resp.bytes_stream();
        let mut buffer = String::new();
        loop {
            let next_chunk = tokio::select! {
                chunk = stream.next() => chunk,
                _ = cancel_rx.changed() => return Err(ProviderError::Canceled),
            };
            let Some(chunk) = next_chunk else { break };
            let bytes = chunk?;
            buffer.push_str(&String::from_utf8_lossy(&bytes));
            while let Some(idx) = buffer.find("\n\n") {
                let event = buffer[..idx].to_string();
                buffer.drain(..idx + 2);
                for line in event.lines() {
                    if let Some(data) = line.strip_prefix("data: ") {
                        if let Ok(json_val) = serde_json::from_str::<Value>(data) {
                            if json_val["type"] == "content_block_delta" {
                                if let Some(text) = json_val["delta"]["text"].as_str() {
                                    let _ = app.emit("enhance-chunk", text);
                                }
                            }
                        }
                    }
                }
            }
        }
        let _ = app.emit("enhance-done", ());
        Ok(())
    }

    async fn test_connection(&self) -> Result<String, ProviderError> {
        if self.api_key.trim().is_empty() {
            return Err(ProviderError::Config("Anthropic API key is required.".into()));
        }
        let resp = self
            .client
            .get("https://api.anthropic.com/v1/models")
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", "2023-06-01")
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(ProviderError::Upstream { status, body });
        }
        Ok(format!("Connected to Anthropic ({})", self.model))
    }

    async fn list_models(&self) -> Result<Vec<ProviderModelOption>, ProviderError> {
        if self.api_key.trim().is_empty() {
            return Err(ProviderError::Config("Anthropic API key is required.".into()));
        }
        let resp = self
            .client
            .get("https://api.anthropic.com/v1/models")
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", "2023-06-01")
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(ProviderError::Upstream { status, body });
        }
        let payload: Value = resp.json().await?;
        let mut seen = HashSet::new();
        let mut models = Vec::new();
        if let Some(arr) = payload.get("data").and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(id) = item.get("id").and_then(|v| v.as_str()).map(str::trim) {
                    if !id.is_empty() && seen.insert(id.to_string()) {
                        let display_name = item
                            .get("display_name")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|n| !n.is_empty() && *n != id)
                            .map(String::from);
                        models.push(ProviderModelOption {
                            id: id.to_string(),
                            display_name,
                        });
                    }
                }
            }
        }
        Ok(models)
    }
}

#[async_trait]
impl LlmProvider for GeminiProvider {
    async fn stream_enhance(
        &self,
        app: &AppHandle,
        system_prompt: &str,
        raw_input: &str,
        cancel_rx: &mut watch::Receiver<bool>,
    ) -> Result<(), ProviderError> {
        if self.api_key.trim().is_empty() {
            return Err(ProviderError::Config("Gemini API key is required.".into()));
        }
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{}:streamGenerateContent?alt=sse",
            self.model
        );
        let user_message = format_enhancer_user_message(raw_input);
        let req = self
            .client
            .post(&url)
            .header("x-goog-api-key", &self.api_key)
            .json(&json!({
                "system_instruction": { "parts": [{ "text": system_prompt }] },
                "contents": [{ "role": "user", "parts": [{ "text": user_message }] }]
            }));

        let resp = tokio::select! {
            res = req.send() => res?,
            _ = cancel_rx.changed() => return Err(ProviderError::Canceled),
        };

        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(ProviderError::Upstream { status, body });
        }

        let mut stream = resp.bytes_stream();
        let mut buffer = String::new();
        loop {
            let next_chunk = tokio::select! {
                chunk = stream.next() => chunk,
                _ = cancel_rx.changed() => return Err(ProviderError::Canceled),
            };
            let Some(chunk) = next_chunk else { break };
            let bytes = chunk?;
            buffer.push_str(&String::from_utf8_lossy(&bytes));
            while let Some(idx) = buffer.find("\n\n") {
                let event = buffer[..idx].to_string();
                buffer.drain(..idx + 2);
                for line in event.lines() {
                    if let Some(data) = line.strip_prefix("data: ") {
                        if let Ok(json_val) = serde_json::from_str::<Value>(data) {
                            if let Some(text) =
                                json_val["candidates"][0]["content"]["parts"][0]["text"].as_str()
                            {
                                let _ = app.emit("enhance-chunk", text);
                            }
                        }
                    }
                }
            }
        }
        let _ = app.emit("enhance-done", ());
        Ok(())
    }

    async fn test_connection(&self) -> Result<String, ProviderError> {
        if self.api_key.trim().is_empty() {
            return Err(ProviderError::Config("Gemini API key is required.".into()));
        }
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{}",
            self.model
        );
        let resp = self
            .client
            .get(&url)
            .header("x-goog-api-key", &self.api_key)
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(ProviderError::Upstream { status, body });
        }
        Ok(format!("Connected to Google Gemini ({})", self.model))
    }

    async fn list_models(&self) -> Result<Vec<ProviderModelOption>, ProviderError> {
        if self.api_key.trim().is_empty() {
            return Err(ProviderError::Config("Gemini API key is required.".into()));
        }
        let resp = self
            .client
            .get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100")
            .header("x-goog-api-key", &self.api_key)
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(ProviderError::Upstream { status, body });
        }
        let payload: Value = resp.json().await?;
        let mut seen = HashSet::new();
        let mut models = Vec::new();
        if let Some(arr) = payload.get("models").and_then(|v| v.as_array()) {
            for item in arr {
                let supports_generate = item
                    .get("supportedGenerationMethods")
                    .and_then(|v| v.as_array())
                    .map(|methods| {
                        methods
                            .iter()
                            .any(|m| m.as_str() == Some("generateContent"))
                    })
                    .unwrap_or(true);
                if !supports_generate {
                    continue;
                }
                if let Some(raw_name) = item.get("name").and_then(|v| v.as_str()) {
                    let id = raw_name.trim().trim_start_matches("models/");
                    if !id.is_empty() && seen.insert(id.to_string()) {
                        let display_name = item
                            .get("displayName")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|n| !n.is_empty() && *n != id)
                            .map(String::from);
                        models.push(ProviderModelOption {
                            id: id.to_string(),
                            display_name,
                        });
                    }
                }
            }
        }
        Ok(models)
    }
}
