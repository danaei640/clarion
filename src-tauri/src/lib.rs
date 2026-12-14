mod modes;
mod providers;
mod vault;

use reqwest::Client;
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Mutex,
};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::watch;

struct AppState {
    http_client: Client,
    active_cancel: Mutex<Option<watch::Sender<bool>>>,
    has_been_positioned: AtomicBool,
    last_shown_ms: AtomicU64,
}

impl AppState {
    fn new() -> Self {
        Self {
            http_client: providers::build_shared_http_client(),
            active_cancel: Mutex::new(None),
            has_been_positioned: AtomicBool::new(false),
            last_shown_ms: AtomicU64::new(0),
        }
    }
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn show_overlay(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if let Some(state) = app.try_state::<AppState>() {
            if !state.has_been_positioned.swap(true, Ordering::SeqCst) {
                let _ = window.center();
            }
            state.last_shown_ms.store(now_millis(), Ordering::SeqCst);
        }
        let _ = window.show();
        let _ = window.set_focus();
        let _ = app.emit("overlay-visibility", true);
        let _ = app.emit("overlay-focused", ());
    }
}

fn hide_overlay_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
        let _ = app.emit("overlay-visibility", false);
    }
}

fn toggle_overlay(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let visible = window.is_visible().unwrap_or(false);
        if visible {
            hide_overlay_window(app);
        } else {
            show_overlay(app);
        }
    }
}

fn parse_shortcut_binding(binding: &str) -> Option<Shortcut> {
    let parts: Vec<&str> = binding
        .split('+')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    if parts.is_empty() {
        return None;
    }

    let mut modifiers = Modifiers::empty();
    for part in &parts[..parts.len() - 1] {
        match part.to_ascii_lowercase().as_str() {
            "mod" | "cmdorctrl" => {
                #[cfg(target_os = "macos")]
                {
                    modifiers |= Modifiers::SUPER;
                }
                #[cfg(not(target_os = "macos"))]
                {
                    modifiers |= Modifiers::CONTROL;
                }
            }
            "cmd" | "super" | "meta" => modifiers |= Modifiers::SUPER,
            "ctrl" | "control" => modifiers |= Modifiers::CONTROL,
            "shift" => modifiers |= Modifiers::SHIFT,
            "alt" | "option" => modifiers |= Modifiers::ALT,
            _ => {}
        }
    }

    let key = parts.last()?.to_ascii_uppercase();
    let code = match key.as_str() {
        "A" => Code::KeyA,
        "B" => Code::KeyB,
        "C" => Code::KeyC,
        "D" => Code::KeyD,
        "E" => Code::KeyE,
        "F" => Code::KeyF,
        "G" => Code::KeyG,
        "H" => Code::KeyH,
        "I" => Code::KeyI,
        "J" => Code::KeyJ,
        "K" => Code::KeyK,
        "L" => Code::KeyL,
        "M" => Code::KeyM,
        "N" => Code::KeyN,
        "O" => Code::KeyO,
        "P" => Code::KeyP,
        "Q" => Code::KeyQ,
        "R" => Code::KeyR,
        "S" => Code::KeyS,
        "T" => Code::KeyT,
        "U" => Code::KeyU,
        "V" => Code::KeyV,
        "W" => Code::KeyW,
        "X" => Code::KeyX,
        "Y" => Code::KeyY,
        "Z" => Code::KeyZ,
        "SPACE" | " " => Code::Space,
        _ => return None,
    };

    let mods = if modifiers.is_empty() {
        None
    } else {
        Some(modifiers)
    };
    Some(Shortcut::new(mods, code))
}

#[tauri::command]
fn get_public_config() -> Result<Option<vault::PublicConfig>, String> {
    vault::load_secrets()
        .map(|opt| opt.as_ref().map(vault::PublicConfig::from))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_vault_config(secrets: vault::VaultSecrets) -> Result<vault::PublicConfig, String> {
    vault::save_secrets(&secrets).map_err(|e| e.to_string())?;
    Ok(vault::PublicConfig::from(&secrets))
}

#[tauri::command]
fn update_global_hotkey(app: AppHandle, hotkey: String) -> Result<(), String> {
    let shortcut = parse_shortcut_binding(&hotkey)
        .ok_or_else(|| format!("Unsupported shortcut format: {hotkey}"))?;
    let _ = app.global_shortcut().unregister_all();
    app.global_shortcut()
        .register(shortcut)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn test_provider_connection(
    state: State<'_, AppState>,
    secrets: vault::VaultSecrets,
) -> Result<String, String> {
    let resolved = vault::resolve_secrets_with_env(secrets);
    let adapter =
        providers::create_provider(state.http_client.clone(), &resolved).map_err(|e| e.to_string())?;
    adapter.test_connection().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_provider_models(
    state: State<'_, AppState>,
    provider: vault::ProviderKind,
    base_url: String,
) -> Result<Vec<providers::ProviderModelOption>, String> {
    let resolved = vault::resolve_secrets_with_env(vault::VaultSecrets {
        provider,
        model: String::new(),
        base_url,
        api_key: String::new(),
        hotkey: String::new(),
    });
    let adapter =
        providers::create_provider(state.http_client.clone(), &resolved).map_err(|e| e.to_string())?;
    adapter.list_models().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn enhance_prompt(
    app: AppHandle,
    state: State<'_, AppState>,
    mode_id: String,
    raw_input: String,
) -> Result<(), String> {
    let stored = vault::load_secrets()
        .map_err(|e| e.to_string())?
        .unwrap_or_else(|| vault::VaultSecrets {
            provider: vault::ProviderKind::Gemini,
            model: "gemini-4-hydrogen".to_string(),
            base_url: String::new(),
            api_key: String::new(),
            hotkey: "Mod+Shift+P".to_string(),
        });
    let secrets = vault::resolve_secrets_with_env(stored);
    if secrets.api_key.trim().is_empty() {
        return Err(
            "No API key configured for the selected provider. Click 'Open .env' in Settings to add your key."
                .to_string(),
        );
    }

    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    {
        let mut guard = state.active_cancel.lock().map_err(|e| e.to_string())?;
        if let Some(prev) = guard.replace(cancel_tx) {
            let _ = prev.send(true);
        }
    }

    let system_prompt = modes::read_mode_prompt(&mode_id).map_err(|e| e.to_string())?;
    let adapter =
        providers::create_provider(state.http_client.clone(), &secrets).map_err(|e| e.to_string())?;
    let result = adapter
        .stream_enhance(&app, &system_prompt, &raw_input, &mut cancel_rx)
        .await;

    if let Ok(mut guard) = state.active_cancel.lock() {
        *guard = None;
    }

    result.map_err(|e| e.to_string())
}

#[tauri::command]
fn cancel_enhance(state: State<'_, AppState>) {
    if let Ok(mut guard) = state.active_cancel.lock() {
        if let Some(tx) = guard.take() {
            let _ = tx.send(true);
        }
    }
}

#[tauri::command]
fn copy_and_hide(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard()
        .write_text(text)
        .map_err(|e| e.to_string())?;
    hide_overlay_window(&app);
    Ok(())
}

#[tauri::command]
fn hide_overlay(app: AppHandle) {
    hide_overlay_window(&app);
}

#[tauri::command]
fn list_modes() -> Result<modes::ModesListing, String> {
    modes::list_modes().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_mode_file(mode_id: String, content: String) -> Result<modes::ModeFileRecord, String> {
    modes::save_mode_file(&mode_id, &content).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_prompts_folder(app: AppHandle) -> Result<(), String> {
    let dir = modes::ensure_default_modes().map_err(|e| e.to_string())?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_credentials_file(app: AppHandle) -> Result<String, String> {
    let env_path = vault::ensure_credentials_env_file().map_err(|e| e.to_string())?;
    let path_str = env_path.to_string_lossy().to_string();
    app.opener()
        .open_path(path_str.clone(), None::<&str>)
        .map_err(|e| e.to_string())?;
    Ok(path_str)
}

#[tauri::command]
fn get_credentials_status() -> Result<vault::CredentialsStatus, String> {
    vault::get_credentials_status().map_err(|e| e.to_string())
}

#[tauri::command]
fn reset_default_prompts() -> Result<(), String> {
    modes::reset_default_modes().map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::new())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_overlay(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            // Run as a lightweight menu-bar utility on macOS (no Dock icon)
            #[cfg(target_os = "macos")]
            {
                let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }

            let _ = modes::ensure_default_modes();

            // Register saved hotkey or default Cmd+Shift+P (macOS) / Ctrl+Shift+P (Win/Linux)
            let saved_hotkey = vault::load_secrets()
                .ok()
                .flatten()
                .map(|s| s.hotkey)
                .filter(|h| !h.trim().is_empty())
                .unwrap_or_else(|| "Mod+Shift+P".to_string());
            if let Some(shortcut) = parse_shortcut_binding(&saved_hotkey) {
                let _ = app.global_shortcut().register(shortcut);
            }

            // System Tray / Menu Bar setup
            let open_item = MenuItem::with_id(app, "open", "Open Clarion", true, None::<&str>)?;
            let settings_item = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &settings_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => toggle_overlay(app),
                    "settings" => {
                        show_overlay(app);
                        let _ = app.emit("open-settings", ());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toggle_overlay(tray.app_handle());
                    }
                });

            #[cfg(target_os = "macos")]
            {
                let tray_icon = tauri::include_image!("icons/tray-icon.png");
                tray_builder = tray_builder.icon_templated(tray_icon);
            }
            #[cfg(not(target_os = "macos"))]
            {
                if let Some(icon) = app.default_window_icon() {
                    tray_builder = tray_builder.icon(icon.clone());
                }
            }
            let _tray = tray_builder.build(app)?;

            // Auto-hide without destroying the WebView or interrupting background generation
            if let Some(window) = app.get_webview_window("main") {
                let app_handle = app.handle().clone();
                window.on_window_event(move |event| match event {
                    WindowEvent::Focused(false) => {
                        // Brief grace window avoids WM focus flicker during show/drag
                        let elapsed = app_handle
                            .try_state::<AppState>()
                            .map(|s| now_millis().saturating_sub(s.last_shown_ms.load(Ordering::SeqCst)))
                            .unwrap_or(1000);
                        if elapsed > 250 {
                            hide_overlay_window(&app_handle);
                        }
                    }
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        hide_overlay_window(&app_handle);
                    }
                    _ => {}
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_public_config,
            save_vault_config,
            update_global_hotkey,
            test_provider_connection,
            list_provider_models,
            enhance_prompt,
            cancel_enhance,
            copy_and_hide,
            hide_overlay,
            list_modes,
            save_mode_file,
            open_prompts_folder,
            open_credentials_file,
            get_credentials_status,
            reset_default_prompts
        ])
        .run(tauri::generate_context!())
        .expect("error while running Clarion desktop application");
}
