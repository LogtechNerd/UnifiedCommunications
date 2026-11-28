use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use tauri::{Manager, RunEvent};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

struct BackendChild(Mutex<Option<Child>>);

fn find_first_existing(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|p| p.exists()).cloned()
}

fn spawn_backend(app: &tauri::App) -> Option<Child> {
    let resource_dir = app.path().resource_dir().ok()?;
    let data_dir = app.path().app_data_dir().ok()?;
    let _ = std::fs::create_dir_all(&data_dir);

    let server_script = find_first_existing(&[
        resource_dir.join("resources").join("server.cjs"),
        resource_dir.join("server.cjs"),
    ])?;

    let node_bin_name = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };

    let node_path = find_first_existing(&[
        resource_dir.join("resources").join(node_bin_name),
        resource_dir.join(node_bin_name),
    ])
    .unwrap_or_else(|| PathBuf::from(node_bin_name));

    let mut cmd = Command::new(node_path);
    cmd.arg(&server_script)
        .env("RELAY_PORT", "3456")
        .env("RELAY_DATA_DIR", &data_dir);

    #[cfg(target_os = "windows")]
    {
        // CREATE_NO_WINDOW (0x08000000) prevents a console window from flashing on Windows
        cmd.creation_flags(0x08000000);
    }

    cmd.spawn().ok()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(BackendChild(Mutex::new(None)))
        .setup(|app| {
            if let Some(child) = spawn_backend(app) {
                let state = app.state::<BackendChild>();
                if let Ok(mut guard) = state.0.lock() {
                    *guard = Some(child);
                };
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Relay desktop application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<BackendChild>();
            if let Ok(mut guard) = state.0.lock() {
                if let Some(mut child) = guard.take() {
                    let _ = child.kill();
                }
            };
        }
    });
}
