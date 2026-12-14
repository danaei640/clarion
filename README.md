# Clarion

Zero-friction native desktop prompt enhancer built with Tauri, React, Vite, and TypeScript. Clarion transforms rough multilingual input into standardized, high-performing English prompts.

---

## Prerequisites

- **Node.js** (v22+) and **npm**
- **Rust** (`cargo` and `rustc`) — install via [rustup.rs](https://rustup.rs)
- **macOS:** Xcode Command Line Tools / Xcode with license accepted (`sudo xcodebuild -license`)
- **Linux / Windows:** Standard [Tauri v2 system prerequisites](https://v2.tauri.app/start/prerequisites/)

---

## First-Time Installation (Build from Source)

1. **Clone the repository and enter the directory:**
   ```bash
   git clone <your-repo-url> clarion
   cd clarion
   ```

2. **Install frontend dependencies:**
   ```bash
   npm install
   ```

3. **(Optional) Verify type-checking, tests, and frontend build:**
   ```bash
   npm run lint && npm test && npm run build
   ```

4. **Build the native desktop app and installer:**
   ```bash
   npm run tauri:build
   ```
   On macOS (Apple Silicon), this generates:
   - App bundle: `src-tauri/target/release/bundle/macos/Clarion.app`
   - Installer DMG: `src-tauri/target/release/bundle/dmg/Clarion_<version>_aarch64.dmg` (e.g. `Clarion_0.1.1_aarch64.dmg`)

5. **Install the app (macOS):**
   - Open the generated `.dmg` in `src-tauri/target/release/bundle/dmg/` and drag **Clarion** into **Applications** (or run `Clarion.app` directly).
   - Launch Clarion. It runs as a menu-bar utility (no Dock icon on macOS).
   - Press **`Cmd+Shift+P`** (macOS) or **`Ctrl+Shift+P`** (Windows/Linux) — or click the menu-bar/tray icon — to toggle the overlay.

---

## Updating Clarion

To update to a newer version:

1. **Pull the latest changes:**
   ```bash
   git pull
   ```

2. **Reinstall dependencies, verify, and rebuild:**
   ```bash
   npm install
   npm run lint && npm test && npm run build
   npm run tauri:build
   ```

3. **Replace the installed app:**
   - Quit Clarion from the menu bar/tray (**Quit**).
   - Open the newly built `.dmg` in `src-tauri/target/release/bundle/dmg/` and replace **Clarion** in **Applications**.

Your saved settings, encrypted vault, `.env` credentials, and custom prompt modes are stored in your OS config directory and are preserved across updates.

---

## Configuring Your API Key

Clarion supports **Gemini**, **OpenAI-Compatible**, and **Anthropic** providers. You need at least one API key before enhancing prompts.

### Option 1: Desktop App (Recommended)

1. Open Clarion (`Cmd+Shift+P` on macOS, `Ctrl+Shift+P` on Windows/Linux) or click the tray icon → **Settings**.
2. Click **Open .env** in **Settings** to open your local credentials file in your default editor.
   - macOS: `~/Library/Application Support/clarion/.env`
   - Linux: `~/.config/clarion/.env`
   - Windows: `%APPDATA%\clarion\.env`
3. Paste your API key(s) and save the file:
   ```env
   GEMINI_API_KEY=your_gemini_api_key
   OPENAI_API_KEY=your_openai_api_key
   ANTHROPIC_API_KEY=your_anthropic_api_key
   ```
   Clarion reads changes to this file automatically.
4. Alternatively, you can enter your API key directly in the **Settings** UI (saved encrypted locally in `vault.enc.json`), choose your provider and model, and click **Test Connection** to verify.

### Option 2: Web / Local Dev Server Mode

If you run Clarion in the browser via `npm run dev`:

1. Copy `.env.example` to `.env` in the project root:
   ```bash
   cp .env.example .env
   ```
2. Add your key(s) to `.env`:
   ```env
   GEMINI_API_KEY="your_gemini_api_key"
   OPENAI_API_KEY=""
   ANTHROPIC_API_KEY=""
   ```
3. Start the dev server:
   ```bash
   npm run dev
   ```
   Then open `http://localhost:3000`.

---

## Useful Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server on `http://localhost:3000` |
| `npm run tauri:dev` | Run the native Tauri app in development mode |
| `npm run tauri:build` | Build the production desktop app and installer |
| `npm run lint` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run unit tests |
