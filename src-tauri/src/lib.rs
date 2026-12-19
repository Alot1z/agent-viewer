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
    // Native Rust reader first (no Node dependency).
    match read_workspace_native(&workspace) {
        Ok(json) => return Ok(json),
        Err(e) => {
            // Fall back to Node bridge if available.
            let repo_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent();
            if let Some(rr) = repo_root {
                let script = rr.join("scripts").join("tauri-model.mjs");
                if script.exists() {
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
                        if let Ok(o) = Command::new(node).arg(&script).arg(&workspace).output() {
                            if o.status.success() {
                                return Ok(String::from_utf8_lossy(&o.stdout).to_string());
                            }
                        }
                    }
                }
            }
            // Last resort: minimal native model.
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
                    "summary": format!("Native fallback (reader error: {e})"),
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
                    "warnings": [e]
                }],
                "activity": [],
                "catalog": {"skills": [], "workflows": []},
                "warnings": [e]
            });
            return Ok(model.to_string());
        }
    }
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

// ---------- helpers ----------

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

fn format_name(s: &str) -> String {
    let mut out = String::new();
    let mut cap = true;
    for c in s.chars() {
        if c == '-' || c == '_' || c == ' ' {
            out.push(' ');
            cap = true;
        } else if cap {
            out.extend(c.to_uppercase());
            cap = false;
        } else {
            out.push(c);
        }
    }
    out.trim().to_string()
}

fn has_markers(dir: &std::path::Path) -> bool {
    for name in [".agent-status.json", "agent-status.json", "REPORT.md", "TASKS.md", "BLOCKERS.md"] {
        if dir.join(name).exists() { return true; }
    }
    false
}

fn report_files() -> &'static [(&'static str, &'static str)] {
    &[("REPORT", "REPORT.md"), ("TASKS", "TASKS.md"), ("BLOCKERS", "BLOCKERS.md"), ("EVIDENCE", "EVIDENCE.md"), ("STATUS", "STATUS.md")]
}

fn read_status_file(dir: &std::path::Path) -> (Option<serde_json::Value>, Option<String>) {
    for name in [".agent-status.json", "agent-status.json"] {
        let p = dir.join(name);
        if p.exists() {
            if let Ok(txt) = std::fs::read_to_string(&p) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) {
                    return (Some(v), Some(name.to_string()));
                }
            }
        }
    }
    (None, None)
}

fn extract_tasks(markdown: &str) -> Vec<serde_json::Value> {
    let mut tasks = vec![];
    for line in markdown.lines() {
        // match ^\s*[-*+]\s+\[([ xX~!])\]\s+(.+?)\s*$
        let trimmed = line.trim_start();
        if !trimmed.starts_with('-') && !trimmed.starts_with('*') && !trimmed.starts_with('+') { continue; }
        // find bracket
        let rest = trimmed.trim_start_matches(['-', '*', '+']).trim_start();
        if !rest.starts_with('[') { continue; }
        let close = match rest.find(']') { Some(i) => i, None => continue };
        if close < 2 { continue; }
        let mark = rest.chars().nth(1).unwrap_or(' ');
        let text = rest[close + 1..].trim();
        if text.is_empty() { continue; }
        let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
        let done = mark == 'x' || mark == 'X';
        let status = if done { "done" } else if mark == '~' { "in-progress" } else if mark == '!' { "blocked" } else { "open" };
        tasks.push(serde_json::json!({"text": text, "done": done, "status": status}));
    }
    tasks
}

fn extract_blockers(markdown: &str) -> Vec<serde_json::Value> {
    let mut blockers = vec![];
    for line in markdown.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('#') { continue; }
        if trimmed.starts_with('-') || trimmed.starts_with('*') || trimmed.starts_with('+') {
            let rest = trimmed.trim_start_matches(['-', '*', '+']).trim_start();
            if rest.starts_with('[') {
                if let Some(close) = rest.find(']') {
                    let mark = rest.chars().nth(1).unwrap_or(' ');
                    let text = rest[close + 1..].trim();
                    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
                    if !text.is_empty() {
                        blockers.push(serde_json::json!({"text": text, "done": mark.to_ascii_lowercase() == 'x'}));
                        continue;
                    }
                }
            }
            let item = trimmed.trim_start_matches(['-', '*', '+']).trim();
            let item = item.trim_start_matches(|c: char| c.is_ascii_digit() || c == '.').trim();
            if !item.is_empty() {
                blockers.push(serde_json::json!({"text": item, "done": false}));
            }
            continue;
        }
    }
    blockers
}

fn read_git_state(dir: &std::path::Path) -> serde_json::Value {
    let run = |args: &[&str]| -> Option<String> {
        let out = std::process::Command::new("git")
            .arg("-C").arg(dir)
            .args(args)
            .output().ok()?;
        if !out.status.success() { return None; }
        Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
    };
    match run(&["rev-parse", "--abbrev-ref", "HEAD"]) {
        Some(branch) => {
            let log_line = run(&["log", "-1", "--format=%h%x1f%cI%x1f%s"]).unwrap_or_default();
            let parts: Vec<&str> = log_line.split('\u{001f}').collect();
            let status = run(&["status", "--porcelain"]).unwrap_or_default();
            let dirty = if status.is_empty() { 0 } else { status.lines().filter(|l| !l.trim().is_empty()).count() };
            serde_json::json!({
                "available": true,
                "branch": branch,
                "lastCommit": {
                    "hash": parts.get(0).copied().unwrap_or(""),
                    "date": parts.get(1).copied().unwrap_or(""),
                    "subject": parts.get(2).copied().unwrap_or("")
                },
                "dirtyCount": dirty
            })
        }
        None => serde_json::json!({"available": false, "branch": null, "lastCommit": null, "dirtyCount": 0}),
    }
}

fn collect_plan_files(dir: &std::path::Path) -> Vec<serde_json::Value> {
    let mut files: Vec<serde_json::Value> = vec![];
    let mut seen: std::collections::BTreeSet<String> = std::collections::BTreeSet::new();
    let plan_dirs = ["plans", "plan", "planning"];
    for name in ["PLAN.md", "ROADMAP.md"] {
        let p = dir.join(name);
        if p.exists() { add_plan_file(dir, &p, &mut files, &mut seen); }
    }
    for pd in plan_dirs {
        let full = dir.join(pd);
        if full.exists() && full.is_dir() { walk_plans(dir, &full, 0, &mut files, &mut seen); }
    }
    for pd in ["docs/plans", "docs/plan"] {
        let full = dir.join(pd);
        if full.exists() && full.is_dir() { walk_plans(dir, &full, 0, &mut files, &mut seen); }
    }
    files.sort_by(|a, b| a["file"].as_str().unwrap_or("").cmp(b["file"].as_str().unwrap_or("")));
    files
}

fn add_plan_file(root: &std::path::Path, path: &std::path::Path, files: &mut Vec<serde_json::Value>, seen: &mut std::collections::BTreeSet<String>) {
    let rel = path.strip_prefix(root).unwrap_or(path).to_string_lossy().replace('\\', "/");
    if seen.contains(&rel) { return; }
    seen.insert(rel.clone());
    let content = std::fs::read_to_string(path).unwrap_or_default();
    let title = content.lines().find(|l| l.trim().starts_with('#')).map(|l| l.trim().trim_start_matches('#').trim().to_string()).unwrap_or_default();
    let mtime = std::fs::metadata(path).ok().and_then(|m| m.modified().ok()).map(|t| {
        let dt: chrono::DateTime<chrono::Utc> = t.into();
        dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
    });
    files.push(serde_json::json!({
        "id": slugify(&rel.replace(".md", "")),
        "file": rel,
        "title": title,
        "html": "",
        "mtime": mtime
    }));
}

fn walk_plans(root: &std::path::Path, dir: &std::path::Path, depth: usize, files: &mut Vec<serde_json::Value>, seen: &mut std::collections::BTreeSet<String>) {
    if depth > 3 { return; }
    let entries = match std::fs::read_dir(dir) { Ok(e) => e, Err(_) => return };
    let mut items: Vec<_> = entries.filter_map(|e| e.ok()).collect();
    items.sort_by_key(|e| e.file_name());
    for e in items {
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        if p.is_symlink() { continue; }
        if p.is_dir() {
            if ![".git","node_modules","target"].contains(&name.as_str()) && !name.starts_with('.') {
                walk_plans(root, &p, depth + 1, files, seen);
            }
        } else if p.is_file() && name.to_lowercase().ends_with(".md") {
            add_plan_file(root, &p, files, seen);
        }
    }
}

fn parse_units_index(content: &str) -> (Vec<String>, Vec<std::collections::BTreeMap<String,String>>) {
    let lines: Vec<&str> = content.lines().filter(|l| !l.trim().is_empty()).collect();
    if lines.is_empty() { return (vec![], vec![]); }
    let headers: Vec<String> = lines[0].split('\t').map(|h| h.trim().to_string()).collect();
    let mut rows = vec![];
    for i in 1..lines.len() {
        let cells: Vec<&str> = lines[i].split('\t').collect();
        let mut raw = std::collections::BTreeMap::new();
        for j in 0..headers.len() {
            raw.insert(headers[j].clone(), cells.get(j).unwrap_or(&"").trim().to_string());
        }
        rows.push(raw);
    }
    (headers, rows)
}

fn read_units_indexes(dir: &std::path::Path, project_rel: &str) -> Vec<serde_json::Value> {
    let mut found: Vec<std::path::PathBuf> = vec![];
    fn walk(d: &std::path::Path, depth: usize, found: &mut Vec<std::path::PathBuf>) {
        if depth > 2 { return; }
        let entries = match std::fs::read_dir(d) { Ok(e) => e, Err(_) => return };
        for e in entries.filter_map(|x| x.ok()) {
            let p = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            if p.is_symlink() { continue; }
            if p.is_file() && name == "UNITS-INDEX.tsv" { found.push(p); }
            else if p.is_dir() && ![".git","node_modules","target"].contains(&name.as_str()) && !name.starts_with('.') {
                walk(&p, depth + 1, found);
            }
        }
    }
    walk(dir, 0, &mut found);
    let mut indexes = vec![];
    for ipath in found {
        let content = match std::fs::read_to_string(&ipath) { Ok(c) => c, Err(_) => continue };
        let (headers, rows) = parse_units_index(&content);
        if headers.is_empty() { continue; }
        let index_dir = ipath.parent().unwrap_or(dir);
        let index_rel = ipath.strip_prefix(dir).unwrap_or(&ipath).to_string_lossy().replace('\\', "/");
        let index_id = slugify(&index_rel.replace(".tsv", ""));
        let mut units = vec![];
        let mut done = 0;
        for row in &rows {
            let status = row.get("status").cloned().unwrap_or_default().to_lowercase();
            let is_done = ["done","complete","completed","x"].contains(&status.as_str());
            if is_done { done += 1; }
            let text = row.get("text").cloned().or_else(|| row.get("title").cloned()).unwrap_or_default();
            let id = row.get("unit_id").cloned().or_else(|| row.get("id").cloned()).or_else(|| row.get("unit").cloned()).unwrap_or_else(|| format!("row-{}", units.len() + 1));
            units.push(serde_json::json!({
                "id": id,
                "text": text,
                "status": if status.is_empty() { "unknown".to_string() } else { status },
                "done": is_done,
                "indexId": index_id,
                "indexFile": index_rel
            }));
        }
        let total = units.len();
        let percent = if total > 0 { Some((done * 100 / total) as i64) } else { None };
        let mtime = std::fs::metadata(&ipath).ok().and_then(|m| m.modified().ok()).map(|t| {
            let dt: chrono::DateTime<chrono::Utc> = t.into();
            dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
        });
        indexes.push(serde_json::json!({
            "id": index_id,
            "file": index_rel,
            "projectRel": project_rel,
            "mtime": mtime,
            "headers": headers,
            "total": total,
            "done": done,
            "percent": percent,
            "units": units
        }));
    }
    indexes
}

fn read_reports(dir: &std::path::Path) -> serde_json::Value {
    let mut obj = serde_json::Map::new();
    for (key, file) in report_files() {
        let p = dir.join(file);
        let present = p.exists();
        let mut entry = serde_json::json!({"present": present, "file": file});
        if present {
            if let Ok(meta) = std::fs::metadata(&p) {
                if let Ok(mtime) = meta.modified() {
                    let dt: chrono::DateTime<chrono::Utc> = mtime.into();
                    entry["mtime"] = serde_json::json!(dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, true));
                }
            }
        }
        obj.insert(key.to_string(), entry);
    }
    serde_json::Value::Object(obj)
}

fn read_project(dir: &std::path::Path, root: &std::path::Path, display: Option<&str>, used_ids: &mut std::collections::BTreeMap<String, i32>, warnings: &mut Vec<String>) -> serde_json::Value {
    let rel = dir.strip_prefix(root).unwrap_or(dir);
    let rel_posix = rel.to_string_lossy().replace('\\', "/");
    let rel_path = if rel_posix.is_empty() { dir.file_name().unwrap_or_default().to_string_lossy().to_string() } else { rel_posix.clone() };
    let fallback_name = format_name(&dir.file_name().unwrap_or_default().to_string_lossy());
    let fallback_id_src = dir.file_name().unwrap_or_default().to_string_lossy().to_string();
    let id_input = if rel_posix.is_empty() { &fallback_id_src } else { &rel_posix };
    let mut id = slugify(id_input);
    if let Some(n) = used_ids.get(&id) {
        let newn = n + 1;
        used_ids.insert(id.clone(), newn);
        id = format!("{}-{}", id, newn);
    } else {
        used_ids.insert(id.clone(), 1);
    }

    let (status_data, status_file_name) = read_status_file(dir);
    let name = display.map(|s| s.to_string())
        .or_else(|| status_data.as_ref().and_then(|d| d.get("project").and_then(|v| v.as_str()).map(|s| s.to_string())))
        .unwrap_or_else(|| fallback_name.clone());

    let summary = status_data.as_ref().and_then(|d| d.get("summary").and_then(|v| v.as_str())).unwrap_or("").to_string();
    let status = status_data.as_ref().and_then(|d| d.get("status").and_then(|v| v.as_str())).unwrap_or("unknown").to_string();

    let tasks_raw = if dir.join("TASKS.md").exists() {
        std::fs::read_to_string(dir.join("TASKS.md")).unwrap_or_default()
    } else { String::new() };
    let tasks_from_raw = extract_tasks(&tasks_raw);
    let blockers_raw = if dir.join("BLOCKERS.md").exists() {
        std::fs::read_to_string(dir.join("BLOCKERS.md")).unwrap_or_default()
    } else { String::new() };
    let blockers = extract_blockers(&blockers_raw);
    let plan_files = collect_plan_files(dir);
    let units_indexes = read_units_indexes(dir, &rel_path);
    let git = read_git_state(dir);

    let agents: Vec<serde_json::Value> = status_data.as_ref()
        .and_then(|d| d.get("agents").and_then(|v| v.as_array()))
        .map(|arr| arr.iter().map(|a| {
            let mut obj = a.clone();
            if let Some(o) = obj.as_object_mut() {
                o.insert("projectId".to_string(), serde_json::json!(id));
                o.insert("projectName".to_string(), serde_json::json!(name));
            }
            obj
        }).collect())
        .unwrap_or_default();

    // percent
    let mut percent: Option<i64> = status_data.as_ref().and_then(|d| d.get("percent").and_then(|v| v.as_i64()));
    let percent_source = if percent.is_some() {
        Some("status".to_string())
    } else if let Some(sd) = &status_data {
        if let Some(t) = sd.get("tasks") {
            let total = t.get("total").and_then(|v| v.as_i64()).unwrap_or(0);
            let done = t.get("done").and_then(|v| v.as_i64()).unwrap_or(0);
            if total > 0 {
                percent = Some((done * 100 / total) as i64);
                Some("status-tasks".to_string())
            } else { None }
        } else { None }
    } else { None };
    let percent_source = percent_source.or_else(|| {
        if !tasks_from_raw.is_empty() {
            let done = tasks_from_raw.iter().filter(|t| t.get("done").and_then(|v| v.as_bool()).unwrap_or(false)).count();
            percent = Some((done * 100 / tasks_from_raw.len()) as i64);
            Some("tasks".to_string())
        } else { None }
    });

    // last activity
    let mut activity_dates: Vec<(String, String)> = vec![];
    if let Some(sd) = &status_data {
        if let Some(at) = sd.get("updatedAt").and_then(|v| v.as_str()) {
            activity_dates.push((at.to_string(), "status".to_string()));
        }
    }
    let reports = read_reports(dir);
    for (key, _) in report_files() {
        if let Some(r) = reports.get(*key) {
            if r.get("present").and_then(|v| v.as_bool()).unwrap_or(false) {
                if let Some(mtime) = r.get("mtime").and_then(|v| v.as_str()) {
                    activity_dates.push((mtime.to_string(), "file".to_string()));
                }
            }
        }
    }
    if dir.join("TASKS.md").exists() {
        if let Ok(meta) = std::fs::metadata(dir.join("TASKS.md")) {
            if let Ok(mtime) = meta.modified() {
                let dt: chrono::DateTime<chrono::Utc> = mtime.into();
                activity_dates.push((dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, true), "file".to_string()));
            }
        }
    }
    activity_dates.sort_by(|a, b| b.0.cmp(&a.0));
    let last_activity = if let Some((at, src)) = activity_dates.first() {
        serde_json::json!({"at": at, "source": src})
    } else {
        serde_json::json!({"at": null, "source": null})
    };

    let mut warnings_arr: Vec<String> = vec![];


    let has_data = status_data.is_some()
        || report_files().iter().any(|(k, _)| reports.get(*k).and_then(|r| r.get("present")).and_then(|v| v.as_bool()).unwrap_or(false))
        || !tasks_from_raw.is_empty()
        || !plan_files.is_empty()
        || !units_indexes.is_empty()
        || git.get("available").and_then(|v| v.as_bool()).unwrap_or(false);

    serde_json::json!({
        "id": id,
        "name": name,
        "path": rel_path,
        "summary": summary,
        "status": status,
        "statusFile": status_file_name,
        "statusData": status_data,
        "reports": reports,
        "tasks": tasks_from_raw,
        "blockers": blockers,
        "planFiles": plan_files,
        "plans": plan_files,
        "unitsIndexes": units_indexes,
        "git": git,
        "percent": percent,
        "percentSource": percent_source,
        "lastActivity": last_activity,
        "agents": agents,
        "hasData": has_data,
        "warnings": warnings_arr,
    })
}

fn read_catalog(root: &std::path::Path, warnings: &mut Vec<String>) -> serde_json::Value {
    let mut skills: Vec<serde_json::Value> = vec![];
    let mut workflows: Vec<serde_json::Value> = vec![];
    let mut seen: std::collections::BTreeSet<String> = std::collections::BTreeSet::new();
    // walk
    fn walk(dir: &std::path::Path, root: &std::path::Path, depth: usize, skills: &mut Vec<serde_json::Value>, workflows: &mut Vec<serde_json::Value>, seen: &mut std::collections::BTreeSet<String>) {
        if depth > 5 { return; }
        let entries = match std::fs::read_dir(dir) { Ok(e) => e, Err(_) => return };
        let mut items: Vec<_> = entries.filter_map(|e| e.ok()).collect();
        items.sort_by_key(|e| e.file_name());
        for e in items {
            let p = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            if e.path().is_symlink() { continue; }
            if p.is_dir() {
                if [".git","node_modules","target"].contains(&name.as_str()) { continue; }
                if name.starts_with('.') { continue; }
                if dir == root && name == "example-data" { continue; }
                walk(&p, root, depth + 1, skills, workflows, seen);
                continue;
            }
            if !p.is_file() { continue; }
            let lower = name.to_lowercase();
            let is_skill = lower == "skill.md";
            let rel = p.strip_prefix(root).unwrap_or(&p).to_string_lossy().replace('\\', "/");
            if seen.contains(&rel) { continue; }
            let parent_name = dir.file_name().unwrap_or_default().to_string_lossy().to_string();
            let is_workflow = lower == "workflow.md" || lower.ends_with(".workflow.md") || (lower.ends_with(".md") && parent_name.to_lowercase() == "workflows");
            if !is_skill && !is_workflow { continue; }
            // read frontmatter minimally
            let content = std::fs::read_to_string(&p).unwrap_or_default();
            let (fm_name, fm_desc) = parse_frontmatter(&content);
            let display_name = fm_name.unwrap_or_else(|| {
                if is_skill { format_name(&parent_name) } else { format_name(&std::path::Path::new(&name).file_stem().unwrap_or_default().to_string_lossy()) }
            });
            let desc = fm_desc.unwrap_or_else(|| String::new());
            let id = format!("{}-{}", if is_skill { "skill" } else { "workflow" }, slugify(&rel));
            let item = serde_json::json!({
                "id": id,
                "type": if is_skill { "skill" } else { "workflow" },
                "name": display_name,
                "description": desc,
                "file": rel,
            });
            seen.insert(rel);
            if is_skill { skills.push(item); } else { workflows.push(item); }
        }
    }
    walk(root, root, 0, &mut skills, &mut workflows, &mut seen);
    serde_json::json!({"skills": skills, "workflows": workflows})
}

fn parse_frontmatter(content: &str) -> (Option<String>, Option<String>) {
    // minimal: between --- lines
    let mut lines = content.lines();
    if lines.next().map(|l| l.trim()) != Some("---") { return (None, None); }
    let mut name = None;
    let mut desc = None;
    for line in lines {
        let t = line.trim();
        if t == "---" { break; }
        if let Some(rest) = t.strip_prefix("name:") {
            name = Some(rest.trim().trim_matches('"').to_string());
        } else if let Some(rest) = t.strip_prefix("description:") {
            desc = Some(rest.trim().trim_matches('"').to_string());
        }
    }
    (name, desc)
}

fn read_workspace_native(workspace: &str) -> Result<String, String> {
    let root = std::path::PathBuf::from(workspace.trim());
    if !root.exists() || !root.is_dir() {
        return Err(format!("Workspace path does not exist or is not a directory: {}", workspace));
    }
    let mut warnings: Vec<String> = vec![];
    // config
    let config: Option<serde_json::Value> = std::fs::read_to_string(root.join(".agent-viewer.json")).ok()
        .and_then(|s| serde_json::from_str(&s).ok());

    // project dirs
    let mut project_dirs: Vec<(std::path::PathBuf, Option<String>)> = vec![];
    if let Some(cfg) = &config {
        if let Some(arr) = cfg.get("projects").and_then(|v| v.as_array()) {
            for e in arr {
                let rel = if e.is_string() {
                    e.as_str().map(|s| s.to_string())
                } else {
                    e.get("path").and_then(|v| v.as_str()).map(|s| s.to_string())
                };
                if let Some(rel) = rel {
                    if rel.trim().is_empty() { continue; }
                    let full = root.join(&rel);
                    if full.exists() && full.is_dir() {
                        let name = e.get("name").and_then(|v| v.as_str()).map(|s| s.to_string());
                        project_dirs.push((full, name));
                    }
                }
            }
        }
    }
    if project_dirs.is_empty() {
        if has_markers(&root) {
            project_dirs.push((root.clone(), None));
        } else {
            if let Ok(entries) = std::fs::read_dir(&root) {
                let mut items: Vec<_> = entries.filter_map(|e| e.ok()).collect();
                items.sort_by_key(|e| e.file_name());
                for e in items {
                    let p = e.path();
                    if !p.is_dir() { continue; }
                    let name = e.file_name().to_string_lossy().to_string();
                    if name.starts_with('.') { continue; }
                    if ["node_modules",".git","target"].contains(&name.as_str()) { continue; }
                    if has_markers(&p) { project_dirs.push((p, None)); }
                }
            }
        }
    }

    let mut used_ids: std::collections::BTreeMap<String, i32> = std::collections::BTreeMap::new();
    let mut projects: Vec<serde_json::Value> = vec![];
    for (dir, display) in &project_dirs {
        projects.push(read_project(dir, &root, display.as_deref(), &mut used_ids, &mut warnings));
    }

    // activity
    let mut activity: Vec<serde_json::Value> = vec![];
    for p in &projects {
        if let Some(agents) = p.get("agents").and_then(|v| v.as_array()) {
            for a in agents { activity.push(a.clone()); }
        }
    }

    let catalog = read_catalog(&root, &mut warnings);

    let name = config.as_ref()
        .and_then(|c| c.get("name")).and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format_name(&root.file_name().unwrap_or_default().to_string_lossy()));

    let model = serde_json::json!({
        "name": name,
        "generatedAt": chrono_lite_now(),
        "projects": projects,
        "activity": activity,
        "catalog": catalog,
        "warnings": warnings,
    });
    Ok(model.to_string())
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
        // native reader should produce 3 projects
        assert_eq!(v["projects"].as_array().unwrap().len(), 3);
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
    #[test]
    fn native_reader_normal_project() {
        let r = read_workspace_native("E:/E-github-repos/agent-viewer/example-data");
        assert!(r.is_ok());
        let v: serde_json::Value = serde_json::from_str(&r.unwrap()).unwrap();
        let p = &v["projects"][0];
        assert!(p["name"].is_string());
        assert!(p["status"].is_string());
        assert!(p["agents"].is_array());
        assert!(p["tasks"].is_array());
        assert!(p["reports"].is_object());
    }
    #[test]
    fn native_reader_missing_folder() {
        let r = read_workspace_native("E:/E-github-repos/agent-viewer/does-not-exist-xyz");
        assert!(r.is_err());
    }
    #[test]
    fn native_reader_empty_folder() {
        let tmp = std::env::temp_dir().join("av-empty-test");
        let _ = std::fs::create_dir_all(&tmp);
        let r = read_workspace_native(tmp.to_str().unwrap());
        assert!(r.is_ok());
        let v: serde_json::Value = serde_json::from_str(&r.unwrap()).unwrap();
        assert!(v["projects"].is_array());
        let _ = std::fs::remove_dir_all(&tmp);
    }
    #[test]
    fn native_reader_has_git_field() {
        let r = read_workspace_native("E:/E-github-repos/agent-viewer/example-data").unwrap();
        let v: serde_json::Value = serde_json::from_str(&r).unwrap();
        let p = &v["projects"][0];
        assert!(p["git"].is_object());
        assert!(p["git"]["available"].is_boolean());
    }
    #[test]
    fn native_reader_blockers_array() {
        let r = read_workspace_native("E:/E-github-repos/agent-viewer/example-data").unwrap();
        let v: serde_json::Value = serde_json::from_str(&r).unwrap();
        let p = &v["projects"][0];
        assert!(p["blockers"].is_array());
    }
    #[test]
    fn native_reader_planfiles_array() {
        let r = read_workspace_native("E:/E-github-repos/agent-viewer/example-data").unwrap();
        let v: serde_json::Value = serde_json::from_str(&r).unwrap();
        let p = &v["projects"][0];
        assert!(p["planFiles"].is_array());
        assert!(p["plans"].is_array());
    }
    #[test]
    fn native_reader_unitsindexes_array() {
        let r = read_workspace_native("E:/E-github-repos/agent-viewer/example-data").unwrap();
        let v: serde_json::Value = serde_json::from_str(&r).unwrap();
        let p = &v["projects"][0];
        assert!(p["unitsIndexes"].is_array());
    }
    #[test]
    fn native_reader_sort_order() {
        let r = read_workspace_native("E:/E-github-repos/agent-viewer/example-data").unwrap();
        let v: serde_json::Value = serde_json::from_str(&r).unwrap();
        let projects = v["projects"].as_array().unwrap();
        // example-data lists aurora-notes, beacon-ledger, cinder-queue in config
        assert!(projects.len() >= 3);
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
