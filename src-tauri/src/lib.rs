use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WindowEvent};
use url::Url;

const RAIL_WIDTH: f64 = 68.0;
const TOPBAR_HEIGHT: f64 = 42.0;

struct ShellState {
    active_service: Mutex<Option<String>>,
    overlay_open: Mutex<bool>,
    loaded_services: Mutex<HashSet<String>>,
}

#[derive(Clone, Serialize)]
struct UnreadEvent {
    service: String,
    count: u32,
    title: String,
}

fn service_url(service_id: &str) -> Option<&'static str> {
    match service_id {
        "whatsapp" => Some("https://web.whatsapp.com"),
        "telegram" => Some("https://web.telegram.org/a/"),
        "teams" => Some("https://teams.microsoft.com"),
        "linkedin" => Some("https://www.linkedin.com/messaging/"),
        _ => None,
    }
}

fn webview_label(service_id: &str) -> String {
    format!("service-{service_id}")
}

/// Strip Windows verbatim prefix (`\\?\`) for clean data_directory paths.
fn clean_path(p: PathBuf) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let s = p.to_string_lossy();
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(stripped);
        }
    }
    p
}

/// Parse leading unread count from standard web app titles like "(3) WhatsApp", "(12) Telegram", "(1) LinkedIn".
fn parse_unread_from_title(title: &str) -> u32 {
    let trimmed = title.trim();
    if let Some(rest) = trimmed.strip_prefix('(') {
        if let Some(end) = rest.find(')') {
            let inside = rest[..end].trim().trim_end_matches('+');
            if let Ok(n) = inside.parse::<u32>() {
                return n;
            }
        }
    }
    0
}

fn compute_content_bounds(app: &AppHandle) -> Result<(LogicalPosition<f64>, LogicalSize<f64>), String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let scale = window.scale_factor().unwrap_or(1.0);
    let phys = window
        .inner_size()
        .map_err(|e| format!("Failed to read window size: {e}"))?;
    let logical_w = (phys.width as f64) / scale;
    let logical_h = (phys.height as f64) / scale;

    let pos = LogicalPosition::new(RAIL_WIDTH, TOPBAR_HEIGHT);
    let size = LogicalSize::new(
        (logical_w - RAIL_WIDTH).max(200.0),
        (logical_h - TOPBAR_HEIGHT).max(200.0),
    );
    Ok((pos, size))
}

fn resize_all_services(app: &AppHandle) {
    let Ok((pos, size)) = compute_content_bounds(app) else {
        return;
    };
    let state = app.state::<ShellState>();
    let services: Vec<String> = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();

    for service_id in services {
        if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
            let _ = wv.set_position(pos);
            let _ = wv.set_size(size);
        }
    }
}

fn sync_visibility(app: &AppHandle) {
    let state = app.state::<ShellState>();
    let overlay_open = state.overlay_open.lock().map(|g| *g).unwrap_or(false);
    let active = state.active_service.lock().map(|g| g.clone()).unwrap_or(None);
    let loaded: Vec<String> = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();

    for service_id in loaded {
        if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
            let should_show = !overlay_open && active.as_deref() == Some(service_id.as_str());
            if should_show {
                let _ = wv.show();
                let _ = wv.set_focus();
            } else {
                let _ = wv.hide();
            }
        }
    }
}

fn ensure_service_webview(app: &AppHandle, service_id: &str) -> Result<(), String> {
    let label = webview_label(service_id);
    if app.get_webview(&label).is_some() {
        return Ok(());
    }

    let raw_url = service_url(service_id).ok_or_else(|| format!("Unknown service: {service_id}"))?;
    let parsed_url = Url::parse(raw_url).map_err(|e| format!("Invalid URL: {e}"))?;
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let (pos, size) = compute_content_bounds(app)?;

    // Persistent per-service profile directory so WhatsApp, Telegram, Teams, and LinkedIn stay logged in
    let data_dir = app
        .path()
        .app_data_dir()
        .map(clean_path)
        .map(|d| d.join("profiles").join(service_id))
        .map_err(|e| format!("Failed to resolve profile directory: {e}"))?;
    let _ = fs::create_dir_all(&data_dir);

    let app_handle = app.clone();
    let svc_name = service_id.to_string();

    let builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed_url))
        .data_directory(data_dir)
        .on_document_title_changed(move |_webview, title| {
            let count = parse_unread_from_title(&title);
            let _ = app_handle.emit(
                "service:unread",
                UnreadEvent {
                    service: svc_name.clone(),
                    count,
                    title,
                },
            );
        });

    window
        .add_child(builder, pos, size)
        .map_err(|e| format!("Failed to attach {service_id} webview: {e}"))?;

    let state = app.state::<ShellState>();
    if let Ok(mut loaded) = state.loaded_services.lock() {
        loaded.insert(service_id.to_string());
    };

    Ok(())
}

#[tauri::command]
fn switch_service(app: AppHandle, service_id: String) -> Result<Vec<String>, String> {
    ensure_service_webview(&app, &service_id)?;

    let state = app.state::<ShellState>();
    if let Ok(mut active) = state.active_service.lock() {
        *active = Some(service_id);
    };

    resize_all_services(&app);
    sync_visibility(&app);

    let loaded = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();
    Ok(loaded)
}

#[tauri::command]
fn set_overlay_open(app: AppHandle, open: bool) {
    let state = app.state::<ShellState>();
    if let Ok(mut flag) = state.overlay_open.lock() {
        *flag = open;
    };
    sync_visibility(&app);
}

#[tauri::command]
fn reload_service(app: AppHandle, service_id: String) -> Result<(), String> {
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        wv.reload().map_err(|e| format!("Reload failed: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn navigate_service(app: AppHandle, service_id: String, direction: String) -> Result<(), String> {
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        let js = match direction.as_str() {
            "back" => "window.history.back()",
            "forward" => "window.history.forward()",
            _ => return Ok(()),
        };
        wv.eval(js).map_err(|e| format!("Navigation failed: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn reset_service_home(app: AppHandle, service_id: String) -> Result<(), String> {
    let raw_url = service_url(&service_id).ok_or_else(|| format!("Unknown service: {service_id}"))?;
    let parsed_url = Url::parse(raw_url).map_err(|e| format!("Invalid URL: {e}"))?;
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        wv.navigate(parsed_url)
            .map_err(|e| format!("Navigate failed: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn hibernate_service(app: AppHandle, service_id: String) -> Result<Vec<String>, String> {
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        let _ = wv.close();
    }
    let state = app.state::<ShellState>();
    if let Ok(mut loaded) = state.loaded_services.lock() {
        loaded.remove(&service_id);
    };
    if let Ok(mut active) = state.active_service.lock() {
        if active.as_deref() == Some(service_id.as_str()) {
            *active = None;
        }
    };
    let loaded = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();
    Ok(loaded)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ShellState {
            active_service: Mutex::new(None),
            overlay_open: Mutex::new(false),
            loaded_services: Mutex::new(HashSet::new()),
        })
        .invoke_handler(tauri::generate_handler![
            switch_service,
            set_overlay_open,
            reload_service,
            navigate_service,
            reset_service_home,
            hibernate_service
        ])
        .on_window_event(|window, event| {
            if window.label() == "main" {
                match event {
                    WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                        resize_all_services(window.app_handle());
                    }
                    _ => {}
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Relay desktop application");
}
