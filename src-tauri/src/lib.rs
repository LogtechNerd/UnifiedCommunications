use serde::Serialize;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Webview, WebviewUrl, WindowEvent};
use url::Url;

const RAIL_WIDTH: f64 = 68.0;
const TOPBAR_HEIGHT: f64 = 42.0;
const MAX_LOG_ENTRIES: usize = 200;
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const DEFAULT_MACOS_SAFARI_VERSION: &str = "27.3";
const MIN_SUPPORTED_SAFARI_MAJOR: u32 = 26;

/// Strict allowlist of official messaging & webmail hosts that Relay is permitted to load.
const ALLOWED_SERVICE_HOSTS: &[&str] = &[
    "web.whatsapp.com",
    "web.telegram.org",
    "teams.microsoft.com",
    "www.linkedin.com",
    "mail.google.com",
    "outlook.office.com",
    "outlook.live.com",
];

struct ShellState {
    active_service: Mutex<Option<String>>,
    overlay_open: Mutex<bool>,
    loaded_services: Mutex<HashSet<String>>,
    service_urls: Mutex<HashMap<String, String>>,
    webview_create_lock: Mutex<()>,
    logs: Mutex<VecDeque<String>>,
    log_path: Mutex<Option<PathBuf>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UnreadEvent {
    service: String,
    count: u32,
    has_indicator: bool,
    title: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ServiceStatusEvent {
    service: String,
    status: String,
    host: String,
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

fn require_main_webview(webview: &Webview) -> Result<(), String> {
    if webview.label() != "main" {
        return Err("Unauthorized caller webview".to_string());
    }
    Ok(())
}

fn validate_service_url(raw_url: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw_url).map_err(|e| format!("Invalid URL: {e}"))?;
    if parsed.scheme() != "https" {
        return Err(format!("Only https:// URLs are supported (got {})", parsed.scheme()));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URLs with embedded credentials are not allowed".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL must include a valid host".to_string())?;
    if !ALLOWED_SERVICE_HOSTS.contains(&host) {
        return Err(format!("Host '{host}' is not in Relay's allowed service list"));
    }
    Ok(parsed)
}

fn resolve_service_url(
    app: &AppHandle,
    service_id: &str,
    url_override: Option<&str>,
) -> Result<Url, String> {
    if let Some(raw) = url_override {
        let parsed = validate_service_url(raw)?;
        let state = app.state::<ShellState>();
        if let Ok(mut urls) = state.service_urls.lock() {
            urls.insert(service_id.to_string(), parsed.as_str().to_string());
        };
        return Ok(parsed);
    }

    let state = app.state::<ShellState>();
    if let Ok(urls) = state.service_urls.lock() {
        if let Some(saved) = urls.get(service_id) {
            return validate_service_url(saved);
        }
    }

    if let Some(builtin) = builtin_service_url(service_id) {
        return validate_service_url(builtin);
    }

    Err(format!("Unknown service: {service_id}"))
}

/// Only allow http://, https://, and mailto: URLs to be handed off to the OS default browser/handler.
/// Blocks dangerous schemes like file://, javascript:, data:, or custom OS handlers.
fn is_safe_external_url(url: &Url) -> bool {
    match url.scheme() {
        "http" | "https" => url.host_str().is_some(),
        "mailto" => true,
        _ => false,
    }
}

/// Block direct `file://` navigations inside service webviews so dropping a file outside
/// an active chat/email drop zone never replaces the app with a local file preview.
/// Standard HTML5 file drag-and-drop uses `DataTransfer.files` and never navigates to `file://`.
fn is_blocked_service_navigation(url: &Url) -> bool {
    url.scheme() == "file"
}

/// Detect OAuth / SSO sign-in popups that need `window.opener` to communicate back
/// to the parent service webview instead of opening in an external browser.
fn is_auth_popup_url(url: &Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    if matches!(
        host,
        "login.microsoftonline.com"
            | "login.live.com"
            | "login.microsoft.com"
            | "sts.windows.net"
    ) {
        return true;
    }
    if host == "accounts.google.com" {
        let path = url.path();
        return path.starts_with("/o/oauth2")
            || path.starts_with("/signin")
            || path.starts_with("/v3/signin")
            || path.starts_with("/ServiceLogin")
            || path.starts_with("/AccountChooser")
            || path.starts_with("/InteractiveLogin");
    }
    false
}

/// Detect when a service webview has landed on a login, SSO, or checkpoint page
/// so the Chat Hub can prompt the user to sign in instead of reporting 0 unread.
fn is_auth_required_url(url: &Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    if matches!(
        host,
        "login.microsoftonline.com"
            | "login.live.com"
            | "login.microsoft.com"
            | "sts.windows.net"
            | "accounts.google.com"
    ) {
        return true;
    }
    if matches!(host, "www.linkedin.com" | "linkedin.com") {
        let path = url.path();
        return path.starts_with("/login")
            || path.starts_with("/uas/login")
            || path.starts_with("/checkpoint")
            || path.starts_with("/authwall")
            || path.starts_with("/signup");
    }
    false
}

/// Open a safe external URL in the user's default desktop browser on a background thread
/// so the webview UI thread is never blocked.
fn open_external_url(app: &AppHandle, url: Url) {
    if !is_safe_external_url(&url) {
        write_log(
            app,
            "WARN",
            &format!("Blocked external URL with unsupported scheme: {}", url.scheme()),
        );
        return;
    }
    let target = url.to_string();
    let log_host = url.host_str().unwrap_or(url.scheme()).to_string();
    let handle = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = open::that_detached(&target) {
            write_log(
                &handle,
                "ERROR",
                &format!("Failed to open external link ({log_host}): {e}"),
            );
        } else {
            write_log(
                &handle,
                "INFO",
                &format!("Opened external link in default browser ({log_host})"),
            );
        }
    });
}

/// Telegram Web A (`web.telegram.org/a/`, built from `telegram-tt`) detects Tauri's injected
/// `window.isTauri === true` flag and runs `setupTauriListeners()`, which monkey-patches
/// `window.open` and intercepts `<a target="_blank">` clicks to call `@tauri-apps/plugin-shell`
/// over Tauri IPC. Because Relay intentionally isolates child service webviews from IPC and does
/// not expose `plugin-shell`, those link clicks silently fail and never reach `on_new_window`.
///
/// This initialization script runs before Telegram's bundle loads and:
/// 1. Locks `window.open` to the native browser implementation (with a no-op setter so strict-mode
///    reassignment in `setupTauriListeners()` does not throw), ensuring `window.open(...)` calls
///    continue to trigger Tauri's `on_new_window` handler.
/// 2. Registers bubble-phase `click`/`auxclick` handlers on `window` ahead of Telegram's Tauri
///    listeners so non-`SafeLink` external `<a target="_blank">` (or Ctrl/Cmd/middle-click) links
///    also route through native `window.open` -> `on_new_window`.
const TELEGRAM_EXTERNAL_LINK_INIT_SCRIPT: &str = r#"(function () {
  if (window.__relayTelegramLinkFixInstalled) return;
  window.__relayTelegramLinkFixInstalled = true;

  const nativeOpen = window.open.bind(window);
  try {
    Object.defineProperty(window, 'open', {
      configurable: false,
      enumerable: true,
      get() {
        return nativeOpen;
      },
      set() {},
    });
  } catch (_) {}

  function handleExternalAnchorClick(event) {
    if (event.defaultPrevented) return;
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    const anchor = target.closest('a[href]');
    if (!anchor) return;

    const isNewTabIntent =
      anchor.target === '_blank' ||
      event.ctrlKey ||
      event.metaKey ||
      event.button === 1;
    if (!isNewTabIntent) return;

    const rawHref = anchor.getAttribute('href');
    if (!rawHref) return;

    let parsed;
    try {
      parsed = new URL(rawHref, window.location.href);
    } catch (_) {
      return;
    }

    if (
      parsed.protocol !== 'http:' &&
      parsed.protocol !== 'https:' &&
      parsed.protocol !== 'mailto:'
    ) {
      return;
    }

    if (
      parsed.origin === window.location.origin &&
      parsed.pathname === window.location.pathname
    ) {
      return;
    }

    event.preventDefault();
    nativeOpen(parsed.href, '_blank', 'noopener,noreferrer');
  }

  window.addEventListener('click', handleExternalAnchorClick);
  window.addEventListener('auxclick', handleExternalAnchorClick);
})();"#;

fn needs_telegram_link_bridge(url: &Url) -> bool {
    url.host_str() == Some("web.telegram.org")
}

fn webview_label(service_id: &str) -> String {
    format!("service-{service_id}")
}

/// Validate and normalize a Safari `CFBundleShortVersionString` (e.g. "27.3" or "26.5.2").
/// Rejects malformed strings or obsolete major versions (< 26) that Gmail / Google Workspace
/// flag as unsupported.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn normalize_safari_version(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 24 {
        return None;
    }
    let parts: Vec<&str> = trimmed.split('.').collect();
    if parts.is_empty() || parts.len() > 3 {
        return None;
    }
    if parts
        .iter()
        .any(|p| p.is_empty() || !p.chars().all(|c| c.is_ascii_digit()))
    {
        return None;
    }
    let major: u32 = parts[0].parse().ok()?;
    if major < MIN_SUPPORTED_SAFARI_MAJOR {
        return None;
    }
    Some(trimmed.to_string())
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn build_macos_safari_user_agent(version: &str) -> String {
    format!(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/{version} Safari/605.1.15"
    )
}

#[cfg(target_os = "macos")]
fn detect_installed_safari_version() -> Option<String> {
    const PLIST_PATHS: &[&str] = &[
        "/Applications/Safari.app/Contents/Info.plist",
        "/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app/Contents/Info.plist",
    ];
    for plist_path in PLIST_PATHS {
        if let Ok(output) = std::process::Command::new("/usr/libexec/PlistBuddy")
            .args(["-c", "Print :CFBundleShortVersionString", plist_path])
            .output()
        {
            if output.status.success() {
                if let Ok(raw) = String::from_utf8(output.stdout) {
                    if let Some(valid) = normalize_safari_version(&raw) {
                        return Some(valid);
                    }
                }
            }
        }
    }
    None
}

#[cfg(target_os = "macos")]
fn resolve_macos_user_agent() -> &'static str {
    static UA: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    UA.get_or_init(|| {
        let version = detect_installed_safari_version()
            .unwrap_or_else(|| DEFAULT_MACOS_SAFARI_VERSION.to_string());
        build_macos_safari_user_agent(&version)
    })
}

/// Derive a stable, deterministic RFC 4122 UUID (16 bytes) for a service ID so macOS
/// `WKWebView` (macOS 14+) gives every messaging platform and email account its own isolated,
/// persistent `WKWebsiteDataStore` via `WebviewBuilder::profile_identifier`.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn service_profile_uuid(service_id: &str) -> [u8; 16] {
    const FNV_OFFSET_BASIS: u64 = 0xcbf29ce484222325;
    const FNV_PRIME: u64 = 0x100000001b3;

    fn fnv1a_64(seed: &[u8], input: &[u8]) -> u64 {
        let mut hash = FNV_OFFSET_BASIS;
        for &b in seed.iter().chain(input.iter()) {
            hash ^= u64::from(b);
            hash = hash.wrapping_mul(FNV_PRIME);
        }
        hash
    }

    let hi = fnv1a_64(b"com.personal.relay:profile:v1:hi:", service_id.as_bytes());
    let lo = fnv1a_64(b"com.personal.relay:profile:v1:lo:", service_id.as_bytes());
    let mut bytes = [0u8; 16];
    bytes[..8].copy_from_slice(&hi.to_be_bytes());
    bytes[8..].copy_from_slice(&lo.to_be_bytes());
    // Set RFC 4122 version 5 (name-based) and variant 10xx bits
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    bytes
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

/// Restrict directory permissions to owner-only (`0700`) on Unix (macOS/Linux).
#[cfg(unix)]
fn restrict_dir_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o700));
}

#[cfg(not(unix))]
fn restrict_dir_permissions(_path: &Path) {}

/// Restrict file permissions to owner-only (`0600`) on Unix (macOS/Linux).
#[cfg(unix)]
fn restrict_file_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn restrict_file_permissions(_path: &Path) {}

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
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&path) {
            restrict_file_permissions(&path);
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

    // 2. Folder/section count before separator: " (N) - ", " (N) – ", " (N) — ", or " (N) | "
    //    (Gmail / Workspace / Outlook / Microsoft Teams)
    for sep in [") - ", ") – ", ") — ", ") | "] {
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

/// Detect non-numeric unread activity indicators in web app document titles
/// (for example "(*) Microsoft Teams", "(•) Chat | Microsoft Teams", or "• Microsoft Teams").
fn has_non_numeric_unread_indicator(title: &str) -> bool {
    let trimmed = title.trim();
    trimmed.starts_with("(*)")
        || trimmed.starts_with("(•)")
        || trimmed.starts_with("• ")
        || trimmed.starts_with("* ")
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

#[cfg(target_os = "windows")]
fn bring_webview_to_front(wv: &Webview) {
    #[link(name = "user32")]
    extern "system" {
        fn SetWindowPos(
            hwnd: *mut std::ffi::c_void,
            hwnd_insert_after: *mut std::ffi::c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
    }
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_SHOWWINDOW: u32 = 0x0040;

    let _ = wv.with_webview(|platform_wv| {
        let controller = platform_wv.controller();
        unsafe {
            let mut hwnd = std::mem::zeroed();
            if controller.ParentWindow(&mut hwnd).is_ok() && !hwnd.0.is_null() {
                SetWindowPos(
                    hwnd.0,
                    std::ptr::null_mut(), // HWND_TOP
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
                );
            }
            let _ = controller.SetIsVisible(true);
            let _ = controller.NotifyParentWindowPositionChanged();
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn bring_webview_to_front(_wv: &Webview) {}

fn sync_visibility(app: &AppHandle) {
    let state = app.state::<ShellState>();
    let overlay_open = state.overlay_open.lock().map(|g| *g).unwrap_or(false);
    let active = state.active_service.lock().map(|g| g.clone()).unwrap_or(None);
    let loaded: Vec<String> = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();

    // 1. Hide all non-active services first so hiding a previously focused child
    //    cannot disturb focus or Win32 Z-order of the newly active service.
    for service_id in &loaded {
        let should_show = !overlay_open && active.as_deref() == Some(service_id.as_str());
        if !should_show {
            if let Some(wv) = app.get_webview(&webview_label(service_id)) {
                if let Err(e) = wv.hide() {
                    write_log(app, "WARN", &format!("hide failed for {service_id}: {e}"));
                }
            }
        }
    }

    // 2. Position, show, raise to top of Z-order (Windows HWND_TOP), and focus the active service.
    if !overlay_open {
        if let Some(active_id) = active.as_deref() {
            if let Some(wv) = app.get_webview(&webview_label(active_id)) {
                if let Ok((pos, size)) = compute_content_bounds(app) {
                    if let Err(e) = wv.set_position(pos) {
                        write_log(app, "WARN", &format!("set_position failed for {active_id}: {e}"));
                    }
                    if let Err(e) = wv.set_size(size) {
                        write_log(app, "WARN", &format!("set_size failed for {active_id}: {e}"));
                    }
                }
                if let Err(e) = wv.show() {
                    write_log(app, "WARN", &format!("show failed for {active_id}: {e}"));
                }
                bring_webview_to_front(&wv);
                let _ = wv.set_focus();
            }
        }
    }
}

fn ensure_service_webview(
    app: &AppHandle,
    service_id: &str,
    url_override: Option<&str>,
    start_hidden: bool,
) -> Result<(), String> {
    if !is_valid_service_id(service_id) {
        return Err(format!("Invalid service id: {service_id}"));
    }

    let state = app.state::<ShellState>();
    let _create_guard = state
        .webview_create_lock
        .lock()
        .map_err(|_| "Webview lock poisoned".to_string())?;

    let label = webview_label(service_id);
    if app.get_webview(&label).is_some() {
        // Still validate and record url_override if provided so reset_service_home always has it
        if let Some(raw) = url_override {
            let _ = resolve_service_url(app, service_id, Some(raw))?;
        }
        return Ok(());
    }

    let parsed_url = resolve_service_url(app, service_id, url_override)?;
    let raw_url_display = parsed_url.as_str().to_string();
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let (pos, size) = compute_content_bounds(app)?;

    let profiles_root = app
        .path()
        .app_data_dir()
        .map(clean_path)
        .map(|d| d.join("profiles"))
        .map_err(|e| format!("Failed to resolve profile directory: {e}"))?;
    let data_dir = profiles_root.join(service_id);
    let _ = fs::create_dir_all(&data_dir);
    restrict_dir_permissions(&profiles_root);
    restrict_dir_permissions(&data_dir);

    write_log(
        app,
        "INFO",
        &format!(
            "Creating child webview '{label}' -> {raw_url_display} at ({:.0},{:.0}) {:.0}x{:.0} (hidden={start_hidden})",
            pos.x,
            pos.y,
            size.width,
            size.height,
        ),
    );

    let app_handle = app.clone();
    let new_window_app_handle = app.clone();
    let nav_app_handle = app.clone();
    let load_app_handle = app.clone();
    let svc_name = service_id.to_string();
    let load_svc_name = service_id.to_string();

    let use_telegram_link_bridge = needs_telegram_link_bridge(&parsed_url);

    let mut builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed_url))
        .data_directory(data_dir)
        // Prevent macOS WKWebView (macOS 14+) from throttling or suspending hidden child
        // webviews when switching tabs, keeping WhatsApp Web live for Signal E2EE retry
        // receipts, WebSockets, IndexedDB writes, and unread badge updates.
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        // Disable Tauri's internal drag-drop interception so native OS file drag-and-drop
        // (from Desktop / File Explorer / Finder) reaches HTML5 drop zones in WhatsApp,
        // Telegram, Teams, LinkedIn, Gmail, and Outlook across Windows, macOS, and Linux.
        .disable_drag_drop_handler()
        .on_new_window(move |url, _features| {
            if is_auth_popup_url(&url) {
                return NewWindowResponse::Allow;
            }
            if is_safe_external_url(&url) {
                open_external_url(&new_window_app_handle, url);
            }
            NewWindowResponse::Deny
        })
        .on_navigation(move |url| {
            if url.scheme() == "mailto" {
                open_external_url(&nav_app_handle, url.clone());
                return false;
            }
            if is_blocked_service_navigation(&url) {
                write_log(
                    &nav_app_handle,
                    "WARN",
                    &format!("Blocked {}:// navigation in service webview", url.scheme()),
                );
                return false;
            }
            true
        })
        .on_page_load(move |_webview, payload| {
            let host = payload
                .url()
                .host_str()
                .unwrap_or(payload.url().scheme())
                .to_string();
            match payload.event() {
                PageLoadEvent::Started => {
                    let _ = load_app_handle.emit_to(
                        "main",
                        "service:status",
                        ServiceStatusEvent {
                            service: load_svc_name.clone(),
                            status: "loading".to_string(),
                            host,
                        },
                    );
                }
                PageLoadEvent::Finished => {
                    let status = if is_auth_required_url(payload.url()) {
                        "auth_required"
                    } else {
                        "ready"
                    };
                    write_log(
                        &load_app_handle,
                        "INFO",
                        &format!("Page loaded for '{load_svc_name}' ({host}) [{status}]"),
                    );
                    let _ = load_app_handle.emit_to(
                        "main",
                        "service:status",
                        ServiceStatusEvent {
                            service: load_svc_name.clone(),
                            status: status.to_string(),
                            host,
                        },
                    );
                }
            }
        })
        .on_document_title_changed(move |_webview, title| {
            let count = parse_unread_from_title(&title);
            let has_indicator = has_non_numeric_unread_indicator(&title);
            // Deliver title/unread updates strictly to the trusted "main" shell webview
            let _ = app_handle.emit_to(
                "main",
                "service:unread",
                UnreadEvent {
                    service: svc_name.clone(),
                    count,
                    has_indicator,
                    title,
                },
            );
        });

    if start_hidden {
        builder = builder.focused(false);
    }

    if use_telegram_link_bridge {
        builder = builder.initialization_script(TELEGRAM_EXTERNAL_LINK_INIT_SCRIPT);
    }

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .profile_identifier(service_profile_uuid(service_id))
            .user_agent(resolve_macos_user_agent());
    }

    let wv = window.add_child(builder, pos, size).map_err(|e| {
        let err = format!("Failed to attach {service_id} webview: {e}");
        write_log(app, "ERROR", &err);
        err
    })?;

    let overlay_open = state.overlay_open.lock().map(|g| *g).unwrap_or(false);
    let active = state.active_service.lock().map(|g| g.clone()).unwrap_or(None);
    if overlay_open || active.as_deref() != Some(service_id) {
        if let Err(e) = wv.hide() {
            write_log(app, "WARN", &format!("initial hide failed for {service_id}: {e}"));
        }
    }

    write_log(app, "INFO", &format!("Child webview '{label}' attached successfully"));

    if let Ok(mut loaded) = state.loaded_services.lock() {
        loaded.insert(service_id.to_string());
    };

    Ok(())
}

// IMPORTANT: All webview commands MUST be `async` on Windows!
// Calling WebView2's `add_child` / `show` / `hide` synchronously inside a non-async command
// deadlocks the Windows STA main UI thread.

#[tauri::command]
async fn show_hub(app: AppHandle, webview: Webview) -> Result<(), String> {
    require_main_webview(&webview)?;
    write_log(&app, "INFO", "show_hub");
    let state = app.state::<ShellState>();
    if let Ok(mut active) = state.active_service.lock() {
        *active = None;
    };
    sync_visibility(&app);
    let _ = webview.set_focus();
    Ok(())
}

#[tauri::command]
async fn preload_service(
    app: AppHandle,
    webview: Webview,
    service_id: String,
    url: Option<String>,
) -> Result<Vec<String>, String> {
    require_main_webview(&webview)?;
    write_log(&app, "INFO", &format!("preload_service -> {service_id}"));
    ensure_service_webview(&app, &service_id, url.as_deref(), true)?;
    let state = app.state::<ShellState>();
    let loaded = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();
    Ok(loaded)
}

#[tauri::command]
async fn switch_service(
    app: AppHandle,
    webview: Webview,
    service_id: String,
    url: Option<String>,
) -> Result<Vec<String>, String> {
    require_main_webview(&webview)?;
    write_log(&app, "INFO", &format!("switch_service -> {service_id}"));

    // Record the user's latest target service BEFORE creating/attaching so rapid tab switches
    // never let an earlier slow webview creation overwrite a newer active selection.
    let state = app.state::<ShellState>();
    if let Ok(mut active) = state.active_service.lock() {
        *active = Some(service_id.clone());
    };

    ensure_service_webview(&app, &service_id, url.as_deref(), false)?;
    sync_visibility(&app);

    let loaded = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();
    Ok(loaded)
}

#[tauri::command]
async fn set_overlay_open(app: AppHandle, webview: Webview, open: bool) -> Result<(), String> {
    require_main_webview(&webview)?;
    write_log(&app, "INFO", &format!("set_overlay_open -> {open}"));
    let state = app.state::<ShellState>();
    if let Ok(mut flag) = state.overlay_open.lock() {
        *flag = open;
    };
    sync_visibility(&app);
    Ok(())
}

#[tauri::command]
async fn reload_service(
    app: AppHandle,
    webview: Webview,
    service_id: String,
) -> Result<(), String> {
    require_main_webview(&webview)?;
    write_log(&app, "INFO", &format!("reload_service -> {service_id}"));
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        wv.reload().map_err(|e| {
            let err = format!("Reload failed for {service_id}: {e}");
            write_log(&app, "ERROR", &err);
            err
        })?;
    }
    sync_visibility(&app);
    Ok(())
}

#[tauri::command]
async fn navigate_service(
    app: AppHandle,
    webview: Webview,
    service_id: String,
    direction: String,
) -> Result<(), String> {
    require_main_webview(&webview)?;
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
    webview: Webview,
    service_id: String,
    url: Option<String>,
) -> Result<(), String> {
    require_main_webview(&webview)?;
    write_log(&app, "INFO", &format!("reset_service_home -> {service_id}"));
    let parsed_url = resolve_service_url(&app, &service_id, url.as_deref())?;
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        wv.navigate(parsed_url).map_err(|e| {
            let err = format!("Navigate home failed for {service_id}: {e}");
            write_log(&app, "ERROR", &err);
            err
        })?;
    }
    sync_visibility(&app);
    Ok(())
}

#[tauri::command]
async fn hibernate_service(
    app: AppHandle,
    webview: Webview,
    service_id: String,
) -> Result<Vec<String>, String> {
    require_main_webview(&webview)?;
    write_log(&app, "INFO", &format!("hibernate_service -> {service_id}"));
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        let _ = wv.close();
    }
    let state = app.state::<ShellState>();
    if let Ok(mut loaded) = state.loaded_services.lock() {
        loaded.remove(&service_id);
    };
    let mut was_active = false;
    if let Ok(mut active) = state.active_service.lock() {
        if active.as_deref() == Some(service_id.as_str()) {
            *active = None;
            was_active = true;
        }
    };
    if was_active {
        sync_visibility(&app);
        let _ = webview.set_focus();
    }
    let loaded = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();
    Ok(loaded)
}

async fn pause_briefly(ms: u64) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(Duration::from_millis(ms));
    })
    .await;
}

async fn cleanup_service_profile(app: &AppHandle, service_id: &str) {
    #[cfg(target_os = "macos")]
    {
        if let Err(e) = app.remove_profile(service_profile_uuid(service_id)).await {
            write_log(
                app,
                "WARN",
                &format!("Could not remove macOS data store for {service_id}: {e}"),
            );
        }
    }

    if let Ok(data_dir) = app
        .path()
        .app_data_dir()
        .map(clean_path)
        .map(|d| d.join("profiles").join(service_id))
    {
        if data_dir.exists() {
            if let Err(e) = fs::remove_dir_all(&data_dir) {
                write_log(
                    app,
                    "WARN",
                    &format!("Could not immediately remove profile dir for {service_id}: {e}"),
                );
            }
        }
    }
}

#[tauri::command]
async fn reset_service_data(
    app: AppHandle,
    webview: Webview,
    service_id: String,
) -> Result<Vec<String>, String> {
    require_main_webview(&webview)?;
    if !is_valid_service_id(&service_id) {
        return Err(format!("Invalid service id: {service_id}"));
    }

    write_log(&app, "INFO", &format!("reset_service_data -> {service_id}"));
    let mut was_open = false;
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        was_open = true;
        if let Err(e) = wv.clear_all_browsing_data() {
            write_log(
                &app,
                "WARN",
                &format!("clear_all_browsing_data failed for {service_id}: {e}"),
            );
        }
        pause_briefly(150).await;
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

    if was_open {
        pause_briefly(200).await;
    }
    cleanup_service_profile(&app, &service_id).await;

    let loaded = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();
    Ok(loaded)
}

#[tauri::command]
async fn remove_service(
    app: AppHandle,
    webview: Webview,
    service_id: String,
) -> Result<Vec<String>, String> {
    require_main_webview(&webview)?;
    if !is_valid_service_id(&service_id) {
        return Err(format!("Invalid service id: {service_id}"));
    }

    write_log(&app, "INFO", &format!("remove_service -> {service_id}"));
    let mut was_open = false;
    if let Some(wv) = app.get_webview(&webview_label(&service_id)) {
        was_open = true;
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
        if was_open {
            pause_briefly(200).await;
        }
        cleanup_service_profile(&app, &service_id).await;
    }

    let loaded = state
        .loaded_services
        .lock()
        .map(|s| s.iter().cloned().collect())
        .unwrap_or_default();
    Ok(loaded)
}

#[tauri::command]
async fn get_logs(app: AppHandle, webview: Webview) -> Result<LogsPayload, String> {
    require_main_webview(&webview)?;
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
    Ok(LogsPayload { log_path, entries })
}

#[tauri::command]
async fn clear_logs(app: AppHandle, webview: Webview) -> Result<(), String> {
    require_main_webview(&webview)?;
    let state = app.state::<ShellState>();
    if let Ok(mut logs) = state.logs.lock() {
        logs.clear();
    };
    let path_opt = state.log_path.lock().ok().and_then(|g| g.clone());
    if let Some(path) = path_opt {
        let _ = fs::write(&path, "");
        restrict_file_permissions(&path);
    }
    write_log(&app, "INFO", "Logs cleared by user");
    Ok(())
}

#[tauri::command]
async fn append_client_log(
    app: AppHandle,
    webview: Webview,
    level: String,
    message: String,
) -> Result<(), String> {
    require_main_webview(&webview)?;
    write_log(&app, &level, &format!("[UI] {message}"));
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ShellState {
            active_service: Mutex::new(None),
            overlay_open: Mutex::new(false),
            loaded_services: Mutex::new(HashSet::new()),
            service_urls: Mutex::new(HashMap::new()),
            webview_create_lock: Mutex::new(()),
            logs: Mutex::new(VecDeque::new()),
            log_path: Mutex::new(None),
        })
        .setup(|app| {
            if let Ok(dir) = app.path().app_data_dir().map(clean_path) {
                let _ = fs::create_dir_all(&dir);
                restrict_dir_permissions(&dir);
                let log_file = dir.join("relay.log");
                let state = app.state::<ShellState>();
                if let Ok(mut lp) = state.log_path.lock() {
                    *lp = Some(log_file);
                };
            }
            write_log(app.handle(), "INFO", "Relay v0.6.0 started");
            #[cfg(target_os = "macos")]
            write_log(
                app.handle(),
                "INFO",
                &format!("macOS Safari User-Agent: {}", resolve_macos_user_agent()),
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            show_hub,
            preload_service,
            switch_service,
            set_overlay_open,
            reload_service,
            navigate_service,
            reset_service_home,
            hibernate_service,
            reset_service_data,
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
                        let handle = window.app_handle().clone();
                        write_log(
                            &handle,
                            "INFO",
                            "Main window close requested — closing child webviews and exiting cleanly",
                        );
                        let loaded: Vec<String> = handle
                            .state::<ShellState>()
                            .loaded_services
                            .lock()
                            .map(|s| s.iter().cloned().collect())
                            .unwrap_or_default();
                        for service_id in loaded {
                            if let Some(wv) = handle.get_webview(&webview_label(&service_id)) {
                                let _ = wv.close();
                            }
                        }
                        handle.exit(0);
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
    fn parses_teams_and_linkedin_pipe_counts() {
        assert_eq!(parse_unread_from_title("Chat (4) | Microsoft Teams"), 4);
        assert_eq!(parse_unread_from_title("Activity (2) | Microsoft Teams"), 2);
        assert_eq!(parse_unread_from_title("(3) Chat | Microsoft Teams"), 3);
        assert_eq!(parse_unread_from_title("(2) Messaging | LinkedIn"), 2);
        assert_eq!(parse_unread_from_title("Chat | Microsoft Teams"), 0);
    }

    #[test]
    fn detects_non_numeric_unread_indicators() {
        assert!(has_non_numeric_unread_indicator("(*) Microsoft Teams"));
        assert!(has_non_numeric_unread_indicator("(•) Chat | Microsoft Teams"));
        assert!(has_non_numeric_unread_indicator("• Microsoft Teams"));
        assert!(has_non_numeric_unread_indicator("* Chat | Microsoft Teams"));

        assert!(!has_non_numeric_unread_indicator("WhatsApp"));
        assert!(!has_non_numeric_unread_indicator("(3) WhatsApp"));
        assert!(!has_non_numeric_unread_indicator("Chat | Microsoft Teams"));
    }

    #[test]
    fn detects_auth_required_redirect_urls() {
        assert!(is_auth_required_url(
            &Url::parse("https://login.microsoftonline.com/common/oauth2/authorize").unwrap()
        ));
        assert!(is_auth_required_url(
            &Url::parse("https://login.live.com/login.srf").unwrap()
        ));
        assert!(is_auth_required_url(
            &Url::parse("https://accounts.google.com/v3/signin/identifier").unwrap()
        ));
        assert!(is_auth_required_url(
            &Url::parse("https://www.linkedin.com/login").unwrap()
        ));
        assert!(is_auth_required_url(
            &Url::parse("https://www.linkedin.com/uas/login").unwrap()
        ));
        assert!(is_auth_required_url(
            &Url::parse("https://www.linkedin.com/checkpoint/challenge/AgH").unwrap()
        ));
        assert!(is_auth_required_url(
            &Url::parse("https://www.linkedin.com/authwall").unwrap()
        ));

        assert!(!is_auth_required_url(&Url::parse("https://web.whatsapp.com/").unwrap()));
        assert!(!is_auth_required_url(&Url::parse("https://web.telegram.org/a/").unwrap()));
        assert!(!is_auth_required_url(&Url::parse("https://teams.microsoft.com/v2/").unwrap()));
        assert!(!is_auth_required_url(&Url::parse("https://www.linkedin.com/messaging/").unwrap()));
        assert!(!is_auth_required_url(&Url::parse("http://login.microsoftonline.com/").unwrap()));
    }

    #[test]
    fn validates_service_ids() {
        assert!(is_valid_service_id("whatsapp"));
        assert!(is_valid_service_id("email-gmail-1732880000"));
        assert!(!is_valid_service_id(""));
        assert!(!is_valid_service_id("../evil"));
        assert!(!is_valid_service_id("foo/bar"));
    }

    #[test]
    fn enforces_strict_https_host_allowlist() {
        assert!(validate_service_url("https://mail.google.com/mail/").is_ok());
        assert!(validate_service_url("https://outlook.office.com/mail/").is_ok());
        assert!(validate_service_url("https://outlook.live.com/mail/").is_ok());
        assert!(validate_service_url("https://web.whatsapp.com").is_ok());
        assert!(validate_service_url("https://web.telegram.org/a/").is_ok());
        assert!(validate_service_url("https://teams.microsoft.com").is_ok());
        assert!(validate_service_url("https://www.linkedin.com/messaging/").is_ok());

        // Reject untrusted hosts, HTTP, and credential-embedded URLs
        assert!(validate_service_url("https://evil.example.com/mail/").is_err());
        assert!(validate_service_url("https://mail.google.com.evil.com/").is_err());
        assert!(validate_service_url("http://mail.google.com/mail/").is_err());
        assert!(validate_service_url("https://user:pass@mail.google.com/mail/").is_err());
        assert!(validate_service_url("javascript:alert(1)").is_err());
    }

    #[test]
    fn validates_safe_external_urls() {
        assert!(is_safe_external_url(&Url::parse("https://example.com/path?a=1&b=2").unwrap()));
        assert!(is_safe_external_url(&Url::parse("http://example.com").unwrap()));
        assert!(is_safe_external_url(&Url::parse("mailto:user@example.com").unwrap()));

        assert!(!is_safe_external_url(&Url::parse("file:///etc/passwd").unwrap()));
        assert!(!is_safe_external_url(&Url::parse("javascript:alert(1)").unwrap()));
        assert!(!is_safe_external_url(&Url::parse("data:text/html,hi").unwrap()));
        assert!(!is_safe_external_url(&Url::parse("about:blank").unwrap()));
    }

    #[test]
    fn detects_auth_popup_urls() {
        assert!(is_auth_popup_url(
            &Url::parse("https://login.microsoftonline.com/common/oauth2/authorize").unwrap()
        ));
        assert!(is_auth_popup_url(
            &Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap()
        ));
        assert!(is_auth_popup_url(
            &Url::parse("https://accounts.google.com/v3/signin/identifier").unwrap()
        ));

        // Regular links should open in the default browser, not as auth popups
        assert!(!is_auth_popup_url(&Url::parse("https://github.com/LogtechNerd/UnifiedCommunications").unwrap()));
        assert!(!is_auth_popup_url(&Url::parse("https://docs.google.com/document/d/123").unwrap()));
        assert!(!is_auth_popup_url(&Url::parse("http://login.microsoftonline.com/").unwrap()));
    }

    #[test]
    fn enables_telegram_link_bridge_only_for_telegram_web() {
        assert!(needs_telegram_link_bridge(&Url::parse("https://web.telegram.org/a/").unwrap()));
        assert!(needs_telegram_link_bridge(&Url::parse("https://web.telegram.org/k/").unwrap()));
        assert!(!needs_telegram_link_bridge(&Url::parse("https://web.whatsapp.com").unwrap()));
        assert!(!needs_telegram_link_bridge(&Url::parse("https://teams.microsoft.com").unwrap()));
        assert!(!needs_telegram_link_bridge(&Url::parse("https://web.telegram.org.evil.com/").unwrap()));
    }

    #[test]
    fn blocks_file_navigation_in_service_webviews() {
        assert!(is_blocked_service_navigation(&Url::parse("file:///C:/Users/me/Desktop/report.pdf").unwrap()));
        assert!(is_blocked_service_navigation(&Url::parse("file:///Users/me/Desktop/photo.png").unwrap()));
        assert!(!is_blocked_service_navigation(&Url::parse("https://web.whatsapp.com/").unwrap()));
        assert!(!is_blocked_service_navigation(&Url::parse("https://mail.google.com/mail/u/0/").unwrap()));
        assert!(!is_blocked_service_navigation(&Url::parse("blob:https://web.telegram.org/1234").unwrap()));
        assert!(!is_blocked_service_navigation(&Url::parse("about:blank").unwrap()));
    }

    #[test]
    fn normalizes_supported_macos_safari_versions() {
        assert_eq!(normalize_safari_version("27.3\n"), Some("27.3".to_string()));
        assert_eq!(normalize_safari_version(" 26.5.2 "), Some("26.5.2".to_string()));
        assert_eq!(normalize_safari_version("28"), Some("28".to_string()));

        // Reject obsolete Safari versions (< 26) and malformed values
        assert_eq!(normalize_safari_version("18.3"), None);
        assert_eq!(normalize_safari_version("17.6"), None);
        assert_eq!(normalize_safari_version(""), None);
        assert_eq!(normalize_safari_version("27.3-beta"), None);
        assert_eq!(normalize_safari_version("27.3.1.0"), None);
        assert_eq!(normalize_safari_version("27..3"), None);
    }

    #[test]
    fn formats_macos_safari_user_agent() {
        let ua = build_macos_safari_user_agent(DEFAULT_MACOS_SAFARI_VERSION);
        assert!(ua.contains("Version/27.3 Safari/605.1.15"));
        assert!(ua.starts_with("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"));
    }

    #[test]
    fn derives_stable_distinct_rfc4122_profile_uuids() {
        let wa1 = service_profile_uuid("whatsapp");
        let wa2 = service_profile_uuid("whatsapp");
        let gmail_personal = service_profile_uuid("email-gmail-abc");
        let gmail_work = service_profile_uuid("email-google-workspace-mx30r0es");

        assert_eq!(wa1, wa2);
        assert_ne!(wa1, gmail_personal);
        assert_ne!(gmail_personal, gmail_work);

        // RFC 4122 version 5 (0x50) and variant 10xx (0x80)
        for uuid in [wa1, gmail_personal, gmail_work] {
            assert_eq!(uuid[6] & 0xf0, 0x50);
            assert_eq!(uuid[8] & 0xc0, 0x80);
        }
    }
}
