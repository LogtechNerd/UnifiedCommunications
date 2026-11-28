use std::fs::{self, File};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, RunEvent};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

struct BackendState {
    child: Mutex<Option<Child>>,
    last_info: Mutex<String>,
}

/// Strip Windows verbatim prefix (`\\?\`) because Node.js module resolution fails on verbatim paths.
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

fn find_first_existing(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|p| p.exists()).cloned()
}

fn spawn_backend_with_handle(app: &AppHandle) -> Result<Child, String> {
    let mut base_dirs: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        base_dirs.push(clean_path(res_dir));
    }
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent() {
            base_dirs.push(clean_path(parent.to_path_buf()));
        }
    }

    let data_dir = app
        .path()
        .app_data_dir()
        .map(clean_path)
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    let _ = fs::create_dir_all(&data_dir);

    let mut script_candidates = Vec::new();
    let mut node_candidates = Vec::new();
    let node_bin_name = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };

    for dir in &base_dirs {
        script_candidates.push(dir.join("resources").join("server.cjs"));
        script_candidates.push(dir.join("server.cjs"));
        node_candidates.push(dir.join("resources").join(node_bin_name));
        node_candidates.push(dir.join(node_bin_name));
    }

    let server_script = find_first_existing(&script_candidates).ok_or_else(|| {
        format!(
            "server.cjs not found. Checked: {:?}",
            script_candidates
        )
    })?;

    let node_path =
        find_first_existing(&node_candidates).unwrap_or_else(|| PathBuf::from(node_bin_name));

    let log_path = data_dir.join("engine.log");
    let stdout_file = File::create(&log_path).ok();
    let stderr_file = stdout_file.as_ref().and_then(|f| f.try_clone().ok());

    let mut cmd = Command::new(&node_path);
    cmd.arg("--experimental-sqlite")
        .arg(&server_script)
        .current_dir(&data_dir)
        .env("RELAY_PORT", "3456")
        .env("RELAY_DATA_DIR", &data_dir);

    if let Some(out) = stdout_file {
        cmd.stdout(Stdio::from(out));
    }
    if let Some(err) = stderr_file {
        cmd.stderr(Stdio::from(err));
    }

    #[cfg(target_os = "windows")]
    {
        // CREATE_NO_WINDOW (0x08000000) prevents a console window from flashing on Windows
        cmd.creation_flags(0x08000000);
    }

    cmd.spawn().map_err(|e| {
        format!(
            "Failed to spawn {} {}: {}",
            node_path.display(),
            server_script.display(),
            e
        )
    })
}

fn start_or_restart_engine(app: &AppHandle) -> String {
    let state = app.state::<BackendState>();
    if let Ok(mut guard) = state.child.lock() {
        if let Some(mut old) = guard.take() {
            let _ = old.kill();
        }
    };

    let msg = match spawn_backend_with_handle(app) {
        Ok(child) => {
            let pid = child.id();
            if let Ok(mut guard) = state.child.lock() {
                *guard = Some(child);
            };
            format!("Engine spawned (PID {pid})")
        }
        Err(err) => err,
    };

    if let Ok(mut info) = state.last_info.lock() {
        *info = msg.clone();
    };
    msg
}

#[tauri::command]
fn get_engine_diagnostics(app: AppHandle) -> String {
    let state = app.state::<BackendState>();
    let info = state
        .last_info
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "Unknown".to_string());

    let log_tail = app
        .path()
        .app_data_dir()
        .map(clean_path)
        .ok()
        .and_then(|d| fs::read_to_string(d.join("engine.log")).ok())
        .map(|content| {
            content
                .lines()
                .rev()
                .take(8)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default();

    if log_tail.is_empty() {
        info
    } else {
        format!("{info}\n{log_tail}")
    }
}

#[tauri::command]
fn restart_engine(app: AppHandle) -> String {
    start_or_restart_engine(&app)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(BackendState {
            child: Mutex::new(None),
            last_info: Mutex::new(String::new()),
        })
        .invoke_handler(tauri::generate_handler![
            get_engine_diagnostics,
            restart_engine
        ])
        .setup(|app| {
            let _ = start_or_restart_engine(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Relay desktop application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<BackendState>();
            if let Ok(mut guard) = state.child.lock() {
                if let Some(mut child) = guard.take() {
                    let _ = child.kill();
                }
            };
        }
    });
}
