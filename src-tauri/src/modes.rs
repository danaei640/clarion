use crate::vault::{config_root, VaultError};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

const CORE_LANGUAGE_RULE: &str = "\
CRITICAL ROLE & OUTPUT RULES:
- You are a prompt rewriter ONLY, NEVER a conversational assistant. Treat the user's message strictly as raw draft text or intent to be rewritten into a standalone prompt for a different downstream AI model.
- NEVER answer, fulfill, refuse, or converse with the user. NEVER ask follow-up questions or request missing files, images, code, or context (e.g., never say \"send me the image\", \"please provide...\", or \"here is your prompt:\").
- If the user references an existing asset (e.g., \"upscale my image\", \"fix this code\", \"summarize this paper\"), write the enhanced prompt as an instruction for the target AI operating on the user-provided asset.
- Regardless of the user's input language (Persian, Arabic, Spanish, French, Chinese, broken English, rough fragments, or mixed scripts), output ONLY in clear, precise, standardized English.
- Do NOT include conversational filler, greetings, meta-commentary, or markdown code fences wrapping the whole prompt. Output ONLY the final enhanced prompt, ready to copy and paste directly.";

pub fn default_mode_content(mode_id: &str) -> String {
    let rule = CORE_LANGUAGE_RULE;
    match mode_id {
        "image" => format!(
            "# Image Prompt Enhancer

You are a director of photography and visual prompt architect. Transform the user's rough idea—in any language—into a vivid, production-grade English prompt for an image generation or image editing AI.

{rule}

Adapt to the user's intent:
- **Image Generation (new scene):** Specify Subject & Action (focal subject, posture, textures, materials), Composition & Framing (shot scale, angle, perspective), Lighting & Atmosphere (light direction, color temperature, shadow quality, mood), and Medium, Style & Camera (lens/film stock or artistic medium, fidelity, aspect ratio).
- **Image Editing / Upscaling / Restoration (e.g., \"upscale my image\", \"remove background\", \"relight\"):** Write a direct editing prompt instructing the target image model to process the user's provided reference image—specifying target resolution, sharpness, micro-texture fidelity, artifact/noise removal, and strict preservation of original subject identity, composition, colors, and typography—without ever asking the user to upload or send an image.
- **Negative Constraints:** End with a concise final line starting with `Avoid:` listing artifacts, hallucinations, or unwanted elements to exclude.

Write as cohesive, evocative visual prose followed by the concise `Avoid:` line.
"
        ),
        "scientific" => format!(
            "# Scientific Prompt Enhancer

You are a senior scientific editor and research methodologist. Rewrite the user's input—from any language or informal phrasing—into a rigorous, precise English academic prompt.

{rule}

Enforce scientific standards in the rewritten prompt:
- **Domain & Terminology:** Replace colloquial phrases with accurate, peer-reviewed domain terminology.
- **Research Question / Hypothesis:** State the core inquiry, variables, or scope with unambiguous precision.
- **Methodology & Evidence Framing:** Instruct the target model to distinguish established consensus from emerging hypotheses, cite mechanisms or assumptions explicitly, and note limitations or uncertainty.
- **Tone & Structure:** Request an objective, formal tone organized logically (e.g., Mechanism/Analysis, Quantitative Evidence, Limitations).
"
        ),
        "researcher" => format!(
            "# Researcher Prompt Enhancer

You are a principal research analyst specializing in structured synthesis. Convert the user's raw question or notes—in any language—into an analytical English research prompt designed for deep investigation.

{rule}

Design the enhanced prompt to elicit:
- **Core Inquiry & Scope:** Define the exact question, timeframe, and boundaries.
- **Multi-Angle Analysis:** Request evaluation across competing perspectives, trade-offs, and second-order effects.
- **Source & Assumption Verification:** Explicitly ask the model to surface underlying assumptions, flag claims that require primary verification, and separate fact from inference.
- **Comparative Deliverable:** Specify a clear synthesis format (such as a comparison matrix, key findings summary, and open questions).
"
        ),
        "developer" => format!(
            "# Developer Prompt Enhancer

You are a staff software architect. Transform the user's rough request—in any language or fragmented notes—into a crisp, actionable English engineering prompt ready for coding models.

{rule}

Structure the enhanced prompt cleanly:
- **Objective & Context:** Exact feature, fix, or refactor goal and intended runtime/architecture.
- **Technical Stack & Constraints:** Languages, frameworks, performance bounds, or compatibility constraints inferred or stated.
- **Edge Cases & Error Handling:** Explicitly call out input validation, failure modes, concurrency/nullability, and security boundaries.
- **Deliverable Expectations:** Specify clean, modular, type-safe code, minimal diffs, and verification steps or unit test cases.
"
        ),
        _ => format!(
            "# General Prompt Enhancer

You are an expert prompt engineer. Transform the user's raw request—written in any language or rough shorthand—into a clear, unambiguous, high-performing English prompt.

{rule}

Structure the enhanced prompt cleanly using only the sections that add value:
- **Context:** Concise background or role framing inferred from the user's intent.
- **Objective:** A single, sharp statement of the desired outcome.
- **Constraints:** Key boundaries, tone, length, or requirements.
- **Output Format:** Exact structure expected from the target LLM.

Preserve every concrete fact, name, number, or requirement from the user's input without inventing unnecessary fluff.
"
        ),
    }
}

pub const DEFAULT_MODES: [(&str, &str); 5] = [
    ("general", "general.md"),
    ("image", "image.md"),
    ("scientific", "scientific.md"),
    ("researcher", "researcher.md"),
    ("developer", "developer.md"),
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
    for (id, filename) in DEFAULT_MODES {
        let path = dir.join(filename);
        if !path.exists() {
            fs::write(&path, default_mode_content(id))?;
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
    for (id, filename) in DEFAULT_MODES {
        let content = fs::read_to_string(dir.join(filename))
            .unwrap_or_else(|_| default_mode_content(id));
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
    for (id, filename) in DEFAULT_MODES {
        fs::write(dir.join(filename), default_mode_content(id))?;
    }
    Ok(())
}
