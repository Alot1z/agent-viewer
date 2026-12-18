use std::process::Command;
use tauri::{AppHandle, Emitter};

#[tauri::command]
fn default_workspace() -> String {
    std::env::var("AGENT_VIEWER_WORKSPACE").unwrap_or_default()
}

#[tauri::command]
fn load_model(workspace: String) -> Result<String, String> {
    if workspace.trim().is_empty() {
        return Err("Workspace path is required".to_string());
    }
    let repo_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or("Cannot resolve repo root")?;
    let script = repo_root.join("scripts").join("tauri-model.mjs");
    if !script.exists() {
        return Err(format!("Model script not found: {}", script.display()));
    }
    let output = std::process::Command::new("node")
        .arg(&script)
        .arg(&workspace)
        .output()
        .map_err(|e| format!("Failed to run node: {e}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[tauri::command]
fn load_dashboard(workspace: String) -> Result<String, String> {
    if workspace.trim().is_empty() {
        return Err("Workspace path is required".to_string());
    }
    let repo_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or("Cannot resolve repo root")?;
    let script = repo_root.join("scripts").join("tauri-dashboard.mjs");
    if !script.exists() {
        return Err(format!("Dashboard script not found: {}", script.display()));
    }
    let output = Command::new("node")
        .arg(&script)
        .arg(&workspace)
        .output()
        .map_err(|e| format!("Failed to run node: {e}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[tauri::command]
fn start_watcher(app: AppHandle, workspace: String) -> Result<(), String> {
    if workspace.trim().is_empty() {
        return Err("Workspace path is required".to_string());
    }
    let app_handle = app.clone();
    std::thread::spawn(move || {
        use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
        let (tx, rx) = std::sync::mpsc::channel::<notify::Result<Event>>();
        let mut watcher = match RecommendedWatcher::new(tx, Config::default()) {
            Ok(w) => w,
            Err(err) => {
                let _ = app_handle.emit("workspace-error", err.to_string());
                return;
            }
        };
        if watcher.watch(std::path::Path::new(&workspace), RecursiveMode::Recursive).is_err() {
            return;
        }
        while let Ok(res) = rx.recv() {
            if res.is_ok() {
                let _ = app_handle.emit("workspace-changed", workspace.clone());
                std::thread::sleep(std::time::Duration::from_millis(300));
                // drain queued events
                while rx.try_recv().is_ok() {}
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn library_builds() {
        assert_eq!(2 + 2, 4);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            default_workspace,
            load_model,
            load_dashboard,
            start_watcher
        ])
        .setup(|_app| Ok(()))
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}