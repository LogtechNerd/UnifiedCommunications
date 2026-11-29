use serde::Serialize;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WindowEvent};
use url::Url;

const RAIL_WIDTH: f64 = 68.0;
const TOPBAR_HEIGHT: f64 = 42.0;
const MAX_LOG_ENTRIES: usize = 200;

struct ShellState {
    active_service: Mutex<Option<String>>,
    overlay_open: Mutex<bool>,
    loaded_services: Mutex<HashSet<String>>,
    service_urls: Mutex<HashMap<String, String>>,
    logs: Mutex<VecDeque<String>>,
    log_path: Mutex<Option<PathBuf>>,
}

#[derive(Clone, Serialize)]
struct UnreadEvent {
    service: String,
    count: u32,
    title: String,
}

#[derive(Clone, Serialize)]
struct LogsPayload {
    log_path: String,
    entries: Vec<String>,
}

fn builtin_service_url(service_id: &str) -> Option<&'static str> {
    match service_id {
        "whatsapp" => Some("https://web.whatsapp.com"),
        "telegram" => Some("https://web.telegram.org/a/"),
        "teams" => Some("https://teams.microsoft.com"),
        "linkedin" => Some("https://www.linkedin.com/messaging/"),
        _ => None,
    }
}

fn is_valid_service_id(service_id: &str) -> bool {
    !service_id.is_empty()
        && service_id.len() <= 64
        && service_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn validate_https_url(raw_url: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw_url).map_err(|e| format!("Invalid URL: {e}"))?;
    if parsed.scheme() != "https" {
        return Err(format!("Only https:// URLs are supported (got {})", parsed.scheme()));
    }
    Ok(parsed)
}

fn resolve_service_url(
    app: &AppHandle,
    service_id: &str,
    url_override: Option<&str>,
) -> Result<Url, String> {
    if let Some(raw) = url_override {
        let parsed = validate_https_url(raw)?;
        let state = app.state::<ShellState>();
        if let Ok(mut urls) = state.service_urls.lock() {
            urls.insert(service_id.to_string(), parsed.as_str().to_string());
        };
        return Ok(parsed);
    }

    let state = app.state::<ShellState>();
    if let Ok(urls) = state.service_urls.lock() {
        if let Some(saved) = urls.get(service_id) {
            return validate_https_url(saved);
        }
    }

    if let Some(builtin) = builtin_service_url(service_id) {
        return validate_https_url(builtin);
    }

    Err(format!("Unknown service: {service_id}"))
}

fn webview_label(service_id: &str) -> String {
    format!("service-{service_id}")
}

/// Strip Windows verbatim prefix (`\\?\`) for clean paths.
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

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn write_log(app: &AppHandle, level: &str, msg: &str) {
    let line = format!("[{}] [{}] {}", now_secs(), level, msg);
    let state = app.state::<ShellState>();

    if let Ok(mut logs) = state.logs.lock() {
        if logs.len() >= MAX_LOG_ENTRIES {
            logs.pop_front();
        }
        logs.push_back(line.clone());
    };

    let path_opt = state.log_path.lock().ok().and_then(|g| g.clone());
    if let Some(path) = path_opt {
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{line}");
        }
    }
}

fn parse_unread_token(raw: &str) -> Option<u32> {
    let cleaned: String = raw
        .trim()
        .trim_end_matches('+')
        .chars()
        .filter(|c| *c != ',' && *c != ' ' && *c != '\u{a0}')
        .collect();
    if cleaned.is_empty() || !cleaned.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    cleaned.parse::<u32>().ok()
}

/// Parse unread count from web app titles:
/// - Leading count: "(3) WhatsApp", "(12) Telegram", "(1) LinkedIn", "(5) Mail - Outlook"
/// - Folder count (Gmail, Google Workspace, Outlook): "Inbox (14) - user@gmail.com - Gmail", "Inbox (1,234) - ..."
fn parse_unread_from_title(title: &str) -> u32 {
    let trimmed = title.trim();

    // 1. Leading "(N)" or "(N+)"
    if let Some(rest) = trimmed.strip_prefix('(') {
        if let Some(end) = rest.find(')') {
            if let Some(n) = parse_unread_token(&rest[..end]) {
                return n;
            }
        }
    }

    // 2. Folder count before separator: " (N) - " or " (N) – " (Gmail / Workspace / Outlook)
    for sep in [") - ", ") – ", ") — "] {
        if let Some(sep_idx) = trimmed.find(sep) {
            if let Some(open_idx) = trimmed[..sep_idx].rfind('(') {
                if let Some(n) = parse_unread_token(&trimmed[open_idx + 1..sep_idx]) {
                    return n;
                }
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
            if let Err(e) = wv.set_position(pos) {
                write_log(app, "WARN", &format!("set_position failed for {service_id}: {e}"));
            }
            if let Err(e) = wv.set_size(size) {
                write_log(app, "WARN", &format!("set_size failed for {service_id}: {e}"));
            }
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
                if let Err(e) = wv.show() {
                    write_log(app, "WARN", &format!("show failed for {service_id}: {e}"));
                }
                let _ = wv.set_focus();
            } else if let Err(e) = wv.hide() {
                write_log(app, "WARN", &format!("hide failed for {service_id}: {e}"));
            }
        }
    }
}

fn ensure_service_webview(
    app: &AppHandle,
    service_id: &str,
    url_override: Option<&str>,
) -> Result<(), String> {
    if !is_valid_service_id(service_id) {
        return Err(format!("Invalid service id: {service_id}"));
    }

    let label = webview_label(service_id);
    if app.get_webview(&label).is_some() {
        // Still record url_override if provided so reset_service_home always has it
        if let Some(raw) = url_override {
            let _ = resolve_service_url(app, service_id, Some(raw));
        }
        return Ok(());
    }

    let parsed_url = resolve_service_url(app, service_id, url_override)?;
    let raw_url_display = parsed_url.as_str().to_string();
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let (pos, size) = compute_content_bounds(app)?;

    let data_dir = app
        .path()
        .app_data_dir()
        .map(clean_path)
        .map(|d| d.join("profiles").join(service_id))
        .map_err(|e| format!("Failed to resolve profile directory: {e}"))?;
    let _ = fs::create_dir_all(&data_dir);

    write_log(
        app,
        "INFO",
        &format!(
            "Creating child webview '{label}' -> {raw_url_display} at ({:.0},{:.0}) {:.0}x{:.0}, profile={}",
            pos.x,
            pos.y,
            size.width,
            size.height,
            data_dir.display()
        ),
    );

    let app_handle = app.clone();
    let svc_name = service_id.to_string();

    let mut builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed_url))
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

    #[cfg(target_os = "macos")]
    {
        builder = builder.user_agent(
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15",
        );
    }

    window.add_child(builder, pos, size).map_err(|e| {
        let err = format!("Failed to attach {service_id} webview: {e}");
        write_log(app, "ERROR", &err);
        err
    })?;

    write_log(app, "INFO", &format!("Child webview '{label}' attached successfully"));

    let state = app.state::<ShellState>();
    if let Ok(mut loaded) = state.loaded_services.lock() {
        loaded.insert(service_id.to_string());
    };

    Ok(())
}

// IMPORTANT: All webview commands MUST be `async` on Windows!
// Calling WebView2's `add_child` / `show` / `hide` synchronously inside a non-async command
// deadlocks the Windows STA main UI thread.

#[tauri::command]
async fn switch_service(
    app: AppHandle,
    service_id: String,
    url: Option<String>,
) -> Result<Vec<String>, String> {
    write_log(&app, "INFO", &format!("switch_service -> {service_id}"));
    ensure_service_webview(&app, &service_id, url.as_deref())?;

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
async fn set_overlay_open(app: AppHandle, open: bool) {
    write_log(&app, "INFO", &format!("set_overlay_open -> {open}"));
    let state = app.state::<ShellState>();
    if let Ok(mut flag) = state.overlay_open.lock() {
        *flag = open;
    };
    sync_visibility(&app);
}

#[tauri::command]
async fn reload_service(app: AppHandle, service_id: String) -> Result<(), String> {
    write_log(&app, "INFO", &format!("reload_service -> {service_id}"));
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        wv.reload().map_err(|e| {
            let err = format!("Reload failed for {service_id}: {e}");
            write_log(&app, "ERROR", &err);
            err
        })?;
    }
    Ok(())
}

#[tauri::command]
async fn navigate_service(app: AppHandle, service_id: String, direction: String) -> Result<(), String> {
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        let js = match direction.as_str() {
            "back" => "window.history.back()",
            "forward" => "window.history.forward()",
            _ => return Ok(()),
        };
        wv.eval(js).map_err(|e| {
            let err = format!("Navigation ({direction}) failed for {service_id}: {e}");
            write_log(&app, "ERROR", &err);
            err
        })?;
    }
    Ok(())
}

#[tauri::command]
async fn reset_service_home(
    app: AppHandle,
    service_id: String,
    url: Option<String>,
) -> Result<(), String> {
    write_log(&app, "INFO", &format!("reset_service_home -> {service_id}"));
    let parsed_url = resolve_service_url(&app, &service_id, url.as_deref())?;
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        wv.navigate(parsed_url).map_err(|e| {
            let err = format!("Navigate home failed for {service_id}: {e}");
            write_log(&app, "ERROR", &err);
            err
        })?;
    }
    Ok(())
}

#[tauri::command]
async fn hibernate_service(app: AppHandle, service_id: String) -> Result<Vec<String>, String> {
    write_log(&app, "INFO", &format!("hibernate_service -> {service_id}"));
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

#[tauri::command]
async fn remove_service(app: AppHandle, service_id: String) -> Result<Vec<String>, String> {
    if !is_valid_service_id(&service_id) {
        return Err(format!("Invalid service id: {service_id}"));
    }

    write_log(&app, "INFO", &format!("remove_service -> {service_id}"));
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        let _ = wv.close();
    }

    let state = app.state::<ShellState>();
    if let Ok(mut loaded) = state.loaded_services.lock() {
        loaded.remove(&service_id);
    };
    if let Ok(mut urls) = state.service_urls.lock() {
        urls.remove(&service_id);
    };
    if let Ok(mut active) = state.active_service.lock() {
        if active.as_deref() == Some(service_id.as_str()) {
            *active = None;
        }
    };

    // Best-effort cleanup of isolated profile data for user-added accounts
    if builtin_service_url(&service_id).is_none() {
        if let Ok(data_dir) = app
            .path()
            .app_data_dir()
            .map(clean_path)
            .map(|d| d.join("profiles").join(&service_id))
        {
            if data_dir.exists() {
                if let Err(e) = fs::remove_dir_all(&data_dir) {
                    write_log(
                        &app,
                        "WARN",
                        &format!("Could not immediately remove profile {}: {e}", data_dir.display()),
                    );
                }
            }
        }
    }

    let loaded = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();
    Ok(loaded)
}

#[tauri::command]
async fn get_logs(app: AppHandle) -> LogsPayload {
    let state = app.state::<ShellState>();
    let log_path = state
        .log_path
        .lock()
        .ok()
        .and_then(|g| g.as_ref().map(|p| p.display().to_string()))
        .unwrap_or_else(|| "Unavailable".to_string());
    let entries = state
        .logs
        .lock()
        .map(|g| g.iter().cloned().collect())
        .unwrap_or_default();
    LogsPayload { log_path, entries }
}

#[tauri::command]
async fn clear_logs(app: AppHandle) {
    let state = app.state::<ShellState>();
    if let Ok(mut logs) = state.logs.lock() {
        logs.clear();
    };
    let path_opt = state.log_path.lock().ok().and_then(|g| g.clone());
    if let Some(path) = path_opt {
        let _ = fs::write(path, "");
    }
    write_log(&app, "INFO", "Logs cleared by user");
}

#[tauri::command]
async fn append_client_log(app: AppHandle, level: String, message: String) {
    write_log(&app, &level, &format!("[UI] {message}"));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ShellState {
            active_service: Mutex::new(None),
            overlay_open: Mutex::new(false),
            loaded_services: Mutex::new(HashSet::new()),
            service_urls: Mutex::new(HashMap::new()),
            logs: Mutex::new(VecDeque::new()),
            log_path: Mutex::new(None),
        })
        .setup(|app| {
            if let Ok(dir) = app.path().app_data_dir().map(clean_path) {
                let _ = fs::create_dir_all(&dir);
                let log_file = dir.join("relay.log");
                let state = app.state::<ShellState>();
                if let Ok(mut lp) = state.log_path.lock() {
                    *lp = Some(log_file);
                };
            }
            write_log(app.handle(), "INFO", "Relay v0.4.1 started");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            switch_service,
            set_overlay_open,
            reload_service,
            navigate_service,
            reset_service_home,
            hibernate_service,
            remove_service,
            get_logs,
            clear_logs,
            append_client_log
        ])
        .on_window_event(|window, event| {
            if window.label() == "main" {
                match event {
                    WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                        let handle = window.app_handle().clone();
                        tauri::async_runtime::spawn(async move {
                            resize_all_services(&handle);
                        });
                    }
                    WindowEvent::CloseRequested { .. } => {
                        write_log(window.app_handle(), "INFO", "Main window close requested — exiting cleanly");
                        window.app_handle().exit(0);
                    }
                    _ => {}
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Relay desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_leading_unread_counts() {
        assert_eq!(parse_unread_from_title("(3) WhatsApp"), 3);
        assert_eq!(parse_unread_from_title("(12+) Telegram"), 12);
        assert_eq!(parse_unread_from_title("(1) LinkedIn"), 1);
        assert_eq!(parse_unread_from_title("(5) Mail - Jane Doe - Outlook"), 5);
    }

    #[test]
    fn parses_gmail_and_outlook_folder_counts() {
        assert_eq!(parse_unread_from_title("Inbox (14) - user@gmail.com - Gmail"), 14);
        assert_eq!(parse_unread_from_title("Inbox (1,234) - user@acme.com - Acme Mail"), 1234);
        assert_eq!(parse_unread_from_title("Inbox (7) - Jane Doe - Outlook"), 7);
        assert_eq!(parse_unread_from_title("Boîte de réception (9) - user@gmail.com - Gmail"), 9);
        assert_eq!(parse_unread_from_title("Mail - Jane Doe - Outlook"), 0);
        assert_eq!(parse_unread_from_title("WhatsApp"), 0);
    }

    #[test]
    fn validates_service_ids() {
        assert!(is_valid_service_id("whatsapp"));
        assert!(is_valid_service_id("email-gmail-1732880000"));
        assert!(!is_valid_service_id(""));
        assert!(!is_valid_service_id("../evil"));
        assert!(!is_valid_service_id("foo/bar"));
    }
}
