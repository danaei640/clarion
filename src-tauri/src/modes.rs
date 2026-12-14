use crate::vault::{config_root, VaultError};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

pub const DEFAULT_MODES: [(&str, &str, &str); 5] = [
    (
        "general",
        "general.md",
        "# General Prompt Enhancer\n\nTransform raw user input in any language into a clear, standardized English prompt structured into Context, Objective, Constraints, and Output Format. Output ONLY the final prompt.\n",
    ),
    (
        "image",
        "image.md",
        "# Image Prompt Enhancer\n\nTransform raw ideas in any language into a vivid English visual generation prompt covering Subject, Composition, Lighting, Style/Medium, Camera/Aspect, and a concise `Avoid:` negative constraint line. Output ONLY the final prompt.\n",
    ),
    (
        "scientific",
        "scientific.md",
        "# Scientific Prompt Enhancer\n\nTransform raw input in any language into a rigorous academic English prompt enforcing precise domain terminology, methodology/evidence framing, and an objective tone. Output ONLY the final prompt.\n",
    ),
    (
        "researcher",
        "researcher.md",
        "# Researcher Prompt Enhancer\n\nTransform raw input in any language into an analytical English research prompt for deep synthesis, multi-angle analysis, source/assumption verification, and comparative output. Output ONLY the final prompt.\n",
    ),
    (
        "developer",
        "developer.md",
        "# Developer Prompt Enhancer\n\nTransform raw input in any language into a crisp English engineering prompt covering architecture context, stack/constraints, edge cases, error handling, and clean code/diff expectations. Output ONLY the final prompt.\n",
    ),
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModeFileRecord {
    pub id: String,
    pub filename: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModesListing {
    pub modes_dir: String,
    pub modes: Vec<ModeFileRecord>,
}

pub fn modes_dir() -> Result<PathBuf, VaultError> {
    let dir = config_root()?.join("modes");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn ensure_default_modes() -> Result<PathBuf, VaultError> {
    let dir = modes_dir()?;
    for (_, filename, default_content) in DEFAULT_MODES {
        let path = dir.join(filename);
        if !path.exists() {
            fs::write(&path, default_content)?;
        }
    }
    Ok(dir)
}

fn filename_for_mode(mode_id: &str) -> (&'static str, &'static str) {
    match mode_id {
        "image" => ("image", "image.md"),
        "scientific" => ("scientific", "scientific.md"),
        "researcher" => ("researcher", "researcher.md"),
        "developer" => ("developer", "developer.md"),
        _ => ("general", "general.md"),
    }
}

pub fn read_mode_prompt(mode_id: &str) -> Result<String, VaultError> {
    let (_, filename) = filename_for_mode(mode_id);
    let dir = ensure_default_modes()?;
    let content = fs::read_to_string(dir.join(filename))?;
    Ok(content)
}

pub fn list_modes() -> Result<ModesListing, VaultError> {
    let dir = ensure_default_modes()?;
    let mut records = Vec::with_capacity(DEFAULT_MODES.len());
    for (id, filename, default_content) in DEFAULT_MODES {
        let content = fs::read_to_string(dir.join(filename))
            .unwrap_or_else(|_| default_content.to_string());
        records.push(ModeFileRecord {
            id: id.to_string(),
            filename: filename.to_string(),
            content,
        });
    }
    Ok(ModesListing {
        modes_dir: dir.to_string_lossy().to_string(),
        modes: records,
    })
}

pub fn save_mode_file(mode_id: &str, content: &str) -> Result<ModeFileRecord, VaultError> {
    let (canonical_id, filename) = filename_for_mode(mode_id);
    let dir = ensure_default_modes()?;
    fs::write(dir.join(filename), content)?;
    Ok(ModeFileRecord {
        id: canonical_id.to_string(),
        filename: filename.to_string(),
        content: content.to_string(),
    })
}

pub fn reset_default_modes() -> Result<(), VaultError> {
    let dir = modes_dir()?;
    for (_, filename, default_content) in DEFAULT_MODES {
        fs::write(dir.join(filename), default_content)?;
    }
    Ok(())
}
