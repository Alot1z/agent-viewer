use std::process::Command;
use tauri::{AppHandle, Emitter};

#[tauri::command]
fn default_workspace() -> String {
    if let Ok(v) = std::env::var("AGENT_VIEWER_WORKSPACE") {
        if !v.trim().is_empty() { return v; }
    }
    let repo_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let example = repo_root.join("example-data");
    if example.exists() { return example.to_string_lossy().to_string(); }
    String::new()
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

    // Try node from PATH first, then common Windows locations.
    let mut node_candidates: Vec<String> = vec!["node".to_string()];
    #[cfg(target_os = "windows")]
    {
        for p in [
            "C:\\\\Program Files\\\\nodejs\\\\node.exe",
            "C:\\\\Program Files (x86)\\\\nodejs\\\\node.exe",
        ] {
            node_candidates.push(p.to_string());
        }
    }

    for node in &node_candidates {
        let output = Command::new(node)
            .arg(&script)
            .arg(&workspace)
            .output();
        match output {
            Ok(o) if o.status.success() => {
                return Ok(String::from_utf8_lossy(&o.stdout).to_string());
            }
            Ok(o) => {
                // Node ran but script failed; try next candidate only if NotFound-like.
                let stderr = String::from_utf8_lossy(&o.stderr).to_string();
                if !stderr.contains("not recognized") && !stderr.contains("not found") {
                    return Err(stderr);
                }
            }
            Err(_) => continue,
        }
    }

    // Fallback: minimal native model so the app starts without Node.
    let name = std::path::Path::new(&workspace)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "Workspace".to_string());
    let model = serde_json::json!({
        "name": name,
        "generatedAt": chrono_lite_now(),
        "projects": [{
            "id": slugify(&name),
            "name": name,
            "path": workspace,
            "summary": "Native fallback model (Node not available).",
            "status": "unknown",
            "statusFile": null,
            "statusData": null,
            "reports": {},
            "tasks": [],
            "blockers": [],
            "planFiles": [],
            "unitsIndexes": [],
            "git": {"available": false, "branch": null, "lastCommit": null, "dirtyCount": 0},
            "percent": null,
            "percentSource": null,
            "lastActivity": {"at": null, "source": null},
            "agents": [],
            "hasData": false,
            "warnings": []
        }],
        "activity": [],
        "catalog": [],
        "warnings": ["Node.js was not found; using native fallback model."]
    });
    Ok(model.to_string())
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
                while rx.try_recv().is_ok() {}
            }
        }
    });
    Ok(())
}

fn slugify(value: &str) -> String {
    value
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .trim_matches('-')
        .to_string()
}

fn chrono_lite_now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn slugify_works() {
        assert_eq!(slugify("E Github Repos"), "e-github-repos");
    }
    #[test]
    fn load_model_returns_json() {
        let r = load_model("E:/E-github-repos/agent-viewer/example-data".to_string());
        assert!(r.is_ok());
        let v: serde_json::Value = serde_json::from_str(&r.unwrap()).unwrap();
        assert!(v["projects"].is_array());
        assert!(v["name"].is_string());
    }
    #[test]
    fn empty_workspace_rejected() {
        let r = load_model("   ".to_string());
        assert!(r.is_err());
    }
    #[test]
    fn chrono_lite_now_is_rfc3339() {
        let ts = chrono_lite_now();
        assert!(ts.ends_with('Z'));
        assert!(ts.contains('T'));
        assert!(ts.len() >= 20);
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
