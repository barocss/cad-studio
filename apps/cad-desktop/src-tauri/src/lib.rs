mod cad_watch;
mod native_menu;

use cad_watch::{CadFileChange, CadFileWatch, SelfWriteLedger};
use native_menu::{
    build_native_menu, is_handled_menu_action, DesktopMenuActionEvent, DESKTOP_MENU_ACTION_EVENT,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// Tauri event emitted once per coalesced external change of a watched `.bcad` file.
pub const CAD_FILE_CHANGED_EVENT: &str = "cad-file-changed";
/// Tauri event emitted when the OS requests opening one or more CAD files (Finder double-click, Open With, argv).
pub const CAD_FILE_OPEN_REQUESTED_EVENT: &str = "cad-file-open-requested";

const DEFAULT_DAEMON_PORT: u16 = 52023;
const ALLOWED_CAD_EXTENSIONS: &[&str] = &[
    "bcad", "step", "stp", "igs", "iges", "stl", "3mf", "obj", "glb", "dxf", "svg", "pdf",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopRuntimeInfo {
    pub app_name: String,
    pub version: String,
    pub os: String,
    pub arch: String,
    pub daemon_url: String,
    pub mcp_discovery_path: String,
    pub supported_extensions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalCadFilePayload {
    pub path: String,
    pub file_name: String,
    pub bytes: Vec<u8>,
}

#[derive(Default)]
struct SecretVaultState {
    /// Process-scoped fallback vault; production macOS/Windows builds bind to OS Keychain.
    entries: Mutex<HashMap<String, String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CadFileChangedEvent {
    pub watch_id: String,
    #[serde(flatten)]
    pub change: CadFileChange,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CadFileOpenRequestedEvent {
    pub paths: Vec<String>,
}

#[derive(Default)]
struct PendingOpenFilesState {
    paths: Mutex<Vec<String>>,
    frontend_ready: AtomicBool,
}

impl PendingOpenFilesState {
    fn enqueue(&self, incoming: Vec<String>) {
        if incoming.is_empty() {
            return;
        }
        if let Ok(mut guard) = self.paths.lock() {
            for path in incoming {
                if !guard.iter().any(|existing| existing == &path) {
                    guard.push(path);
                }
            }
        }
    }

    fn drain_and_mark_ready(&self) -> Vec<String> {
        self.frontend_ready.store(true, Ordering::SeqCst);
        if let Ok(mut guard) = self.paths.lock() {
            std::mem::take(&mut *guard)
        } else {
            Vec::new()
        }
    }

    fn is_frontend_ready(&self) -> bool {
        self.frontend_ready.load(Ordering::SeqCst)
    }
}

#[derive(Debug, Clone)]
struct DirtyDocumentSnapshot {
    dirty: bool,
    file_name: String,
}

impl Default for DirtyDocumentSnapshot {
    fn default() -> Self {
        Self {
            dirty: false,
            file_name: "Untitled".to_string(),
        }
    }
}

#[derive(Default)]
struct DirtyDocumentState {
    inner: Mutex<DirtyDocumentSnapshot>,
}

impl DirtyDocumentState {
    fn set(&self, dirty: bool, file_name: Option<&str>) -> DirtyDocumentSnapshot {
        let next_name = file_name
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .map(str::to_string);
        if let Ok(mut guard) = self.inner.lock() {
            guard.dirty = dirty;
            if let Some(name) = next_name {
                guard.file_name = name;
            }
            guard.clone()
        } else {
            DirtyDocumentSnapshot {
                dirty,
                file_name: next_name.unwrap_or_else(|| "Untitled".to_string()),
            }
        }
    }

    fn snapshot(&self) -> DirtyDocumentSnapshot {
        self.inner
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_default()
    }
}

pub fn format_desktop_window_title(file_name: &str, dirty: bool) -> String {
    let trimmed = file_name.trim();
    let name = if trimmed.is_empty() { "Untitled" } else { trimmed };
    if dirty {
        format!("● {} — BaroCSS CAD", name)
    } else {
        format!("{} — BaroCSS CAD", name)
    }
}

pub fn unsaved_close_prompt(file_name: &str) -> String {
    let trimmed = file_name.trim();
    let name = if trimmed.is_empty() { "Untitled" } else { trimmed };
    format!(
        "\"{}\" has unsaved changes. Close without saving?",
        name
    )
}

#[tauri::command]
fn set_document_dirty(
    dirty: bool,
    file_name: Option<String>,
    state: tauri::State<'_, DirtyDocumentState>,
    app_handle: tauri::AppHandle,
) -> Result<(), String> {
    let snapshot = state.set(dirty, file_name.as_deref());
    let title = format_desktop_window_title(&snapshot.file_name, snapshot.dirty);
    if let Some(win) = app_handle.get_webview_window("main") {
        let _ = win.set_title(&title);
    }
    Ok(())
}

#[derive(Default)]
struct CadWatchState {
    next_id: AtomicU64,
    watches: Mutex<HashMap<String, CadFileWatch>>,
    ledger: SelfWriteLedger,
}

#[derive(Default)]
struct SidecarState {
    child: Mutex<Option<Child>>,
}

impl SidecarState {
    fn stop(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                // Close piped stdin first so shim-launched Node processes (e.g. Volta/fnm) receive EOF immediately.
                drop(child.stdin.take());
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

fn daemon_port() -> u16 {
    std::env::var("BAROCSS_DESKTOP_DAEMON_PORT")
        .ok()
        .and_then(|v| v.parse::<u16>().ok())
        .unwrap_or(DEFAULT_DAEMON_PORT)
}

/// Augment PATH on Unix so GUI-launched apps (Finder / Dock / AppImage) still find Node.js
/// installed via Homebrew, Volta, fnm, asdf, or /usr/local/bin.
fn augmented_node_path() -> String {
    let existing = std::env::var("PATH").unwrap_or_default();
    if cfg!(windows) {
        return existing;
    }
    let home = std::env::var("HOME").unwrap_or_default();
    let mut parts: Vec<String> = Vec::new();
    if !home.is_empty() {
        parts.push(format!("{home}/.volta/bin"));
        parts.push(format!("{home}/.fnm/current/bin"));
        parts.push(format!("{home}/.asdf/shims"));
        parts.push(format!("{home}/.local/bin"));
    }
    parts.push("/opt/homebrew/bin".to_string());
    parts.push("/usr/local/bin".to_string());
    parts.push("/opt/local/bin".to_string());
    if !existing.is_empty() {
        parts.push(existing);
    }
    parts.join(":")
}

fn resolve_sidecar_executable() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let name = if cfg!(windows) {
        "barocss-cad-daemon.exe"
    } else {
        "barocss-cad-daemon"
    };
    let candidate = dir.join(name);
    if candidate.is_file() {
        Some(candidate)
    } else {
        None
    }
}

fn spawn_bundled_sidecar() -> Option<Child> {
    let sidecar_path = resolve_sidecar_executable()?;
    let mut cmd = Command::new(&sidecar_path);
    cmd.env("BAROCSS_DESKTOP_DAEMON_PORT", daemon_port().to_string())
        .env("BAROCSS_DESKTOP_WATCH_STDIN", "1")
        .env("PATH", augmented_node_path())
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd.spawn().ok()
}

fn is_allowed_cad_path(path: &Path) -> bool {
    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
        if name.to_ascii_lowercase().ends_with(".bcad-pkg.zip") {
            return true;
        }
    }
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| {
            let lower = ext.to_ascii_lowercase();
            ALLOWED_CAD_EXTENSIONS.iter().any(|allowed| *allowed == lower)
        })
        .unwrap_or(false)
}

fn decode_percent_encoded_path(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = &raw[i + 1..i + 3];
            if let Ok(val) = u8::from_str_radix(hex, 16) {
                out.push(val);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| raw.to_string())
}

fn parse_cli_cad_arg(arg: &str) -> Option<String> {
    let trimmed = arg.trim();
    if trimmed.is_empty() || trimmed.starts_with('-') {
        return None;
    }
    let normalized = if let Some(rest) = trimmed.strip_prefix("file://localhost") {
        decode_percent_encoded_path(rest)
    } else if let Some(rest) = trimmed.strip_prefix("file://") {
        let decoded = decode_percent_encoded_path(rest);
        #[cfg(windows)]
        let decoded = decoded
            .strip_prefix('/')
            .filter(|s| s.as_bytes().get(1) == Some(&b':'))
            .map(|s| s.to_string())
            .unwrap_or(decoded);
        decoded
    } else {
        trimmed.to_string()
    };
    let pb = PathBuf::from(&normalized);
    if is_allowed_cad_path(&pb) {
        Some(normalized)
    } else {
        None
    }
}

fn collect_cli_open_paths<I, S>(args: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut result = Vec::new();
    for arg in args {
        if let Some(path) = parse_cli_cad_arg(arg.as_ref()) {
            if !result.iter().any(|existing| existing == &path) {
                result.push(path);
            }
        }
    }
    result
}

fn dispatch_open_paths(app: &tauri::AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    let pending = app.state::<PendingOpenFilesState>();
    if pending.is_frontend_ready() {
        let _ = app.emit(
            CAD_FILE_OPEN_REQUESTED_EVENT,
            CadFileOpenRequestedEvent { paths },
        );
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    } else {
        pending.enqueue(paths);
    }
}

fn discovery_file_path() -> PathBuf {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join(".barocss").join("mcp-bridge.json")
}

#[tauri::command]
fn get_desktop_runtime_info() -> DesktopRuntimeInfo {
    let port = daemon_port();
    DesktopRuntimeInfo {
        app_name: "BaroCSS CAD".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        daemon_url: format!("http://127.0.0.1:{port}"),
        mcp_discovery_path: discovery_file_path().to_string_lossy().to_string(),
        supported_extensions: ALLOWED_CAD_EXTENSIONS
            .iter()
            .map(|ext| (*ext).to_string())
            .collect(),
    }
}

/// Drains any CAD file paths queued before the WebView finished initializing (cold-start Open With / argv)
/// and marks the frontend ready to receive live `cad-file-open-requested` events.
#[tauri::command]
fn take_pending_open_files(state: tauri::State<'_, PendingOpenFilesState>) -> Vec<String> {
    state.drain_and_mark_ready()
}

#[tauri::command]
fn read_local_cad_file(path: String) -> Result<LocalCadFilePayload, String> {
    let pb = PathBuf::from(&path);
    if !is_allowed_cad_path(&pb) {
        return Err(format!(
            "Unsupported CAD file extension for '{}'. Allowed: {}",
            path,
            ALLOWED_CAD_EXTENSIONS.join(", ")
        ));
    }
    let bytes = fs::read(&pb).map_err(|e| format!("Failed to read '{}': {}", path, e))?;
    let file_name = pb
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("model.bcad")
        .to_string();
    Ok(LocalCadFilePayload {
        path,
        file_name,
        bytes,
    })
}

#[tauri::command]
fn write_local_cad_file(
    state: tauri::State<'_, CadWatchState>,
    path: String,
    bytes: Vec<u8>,
) -> Result<usize, String> {
    let written = write_cad_file_atomic(&path, &bytes)?;
    // Remember our own save so the live watcher does not echo it back as an external edit.
    if let Some(stamp) = cad_watch::file_stamp(Path::new(&path)).1 {
        state.ledger.record(Path::new(&path), stamp);
    }
    Ok(written)
}

/// Starts a coalesced parent-directory watch on a local CAD file and returns its watch id.
/// Changes arrive as `cad-file-changed` events carrying `{ watchId, path, stamp, exists, ... }`.
#[tauri::command]
fn watch_local_cad_file(
    app: tauri::AppHandle,
    state: tauri::State<'_, CadWatchState>,
    path: String,
) -> Result<String, String> {
    let pb = PathBuf::from(&path);
    if !is_allowed_cad_path(&pb) {
        return Err(format!("Refusing to watch unsupported file extension for '{}'.", path));
    }
    let watch_id = format!("bcad-watch-{}", state.next_id.fetch_add(1, Ordering::Relaxed) + 1);
    let emit_id = watch_id.clone();
    let watch = cad_watch::spawn_cad_file_watch(
        pb,
        cad_watch::DEFAULT_QUIET,
        cad_watch::DEFAULT_MAX_WAIT,
        state.ledger.clone(),
        move |change| {
            let _ = app.emit(
                CAD_FILE_CHANGED_EVENT,
                CadFileChangedEvent { watch_id: emit_id.clone(), change },
            );
        },
    )?;
    state
        .watches
        .lock()
        .map_err(|_| "Watch registry lock poisoned".to_string())?
        .insert(watch_id.clone(), watch);
    Ok(watch_id)
}

/// Stops a watch started by `watch_local_cad_file`. Returns `false` for an unknown id.
#[tauri::command]
fn unwatch_local_cad_file(state: tauri::State<'_, CadWatchState>, watch_id: String) -> Result<bool, String> {
    let removed = state
        .watches
        .lock()
        .map_err(|_| "Watch registry lock poisoned".to_string())?
        .remove(&watch_id);
    Ok(removed.is_some())
}

fn is_valid_cad_payload(path: &Path, bytes: &[u8]) -> bool {
    if bytes.is_empty() {
        return false;
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if ext == "bcad" {
        if bytes.starts_with(b"BCADPACK") || bytes.starts_with(b"PK\x03\x04") {
            return true;
        }
        if let Ok(text) = std::str::from_utf8(bytes) {
            let trimmed = text.trim();
            return trimmed.starts_with('{')
                && trimmed.ends_with('}')
                && trimmed.contains("\"barocss-cad-model\"");
        }
        return false;
    }
    true
}

fn backup_path_for(pb: &Path) -> PathBuf {
    let mut name = pb.as_os_str().to_os_string();
    name.push(".bak");
    PathBuf::from(name)
}

fn write_cad_file_atomic(path: &str, bytes: &[u8]) -> Result<usize, String> {
    let pb = PathBuf::from(path);
    if !is_allowed_cad_path(&pb) {
        return Err(format!(
            "Refusing to write unsupported file extension for '{}'.",
            path
        ));
    }
    if !is_valid_cad_payload(&pb, bytes) {
        return Err(format!(
            "Refusing to write empty or malformed CAD payload to '{}'; existing file and .bak preserved.",
            path
        ));
    }
    if let Some(parent) = pb.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }
    let ext = pb.extension().and_then(|e| e.to_str()).unwrap_or("bcad");
    let pid = std::process::id();
    let tmp = pb.with_extension(format!("{}.{}.tmp", ext, pid));
    fs::write(&tmp, bytes).map_err(|e| format!("Failed to write temp file: {}", e))?;

    // Validate temp file read-back length & content before touching target or `.bak` (#2383).
    let verified_ok = fs::read(&tmp)
        .map(|read_back| read_back.len() == bytes.len() && read_back == bytes)
        .unwrap_or(false);
    if !verified_ok {
        let _ = fs::remove_file(&tmp);
        return Err(format!(
            "Temp file validation failed for '{}'; existing file and .bak preserved.",
            path
        ));
    }

    // Rotate previous healthy target file into `<file>.bak` atomically; never overwrite a healthy
    // `.bak` when the existing primary file is empty or corrupted (#2383).
    if let Ok(existing_bytes) = fs::read(&pb) {
        if is_valid_cad_payload(&pb, &existing_bytes) {
            let bak = backup_path_for(&pb);
            let bak_tmp = pb.with_extension(format!("{}.bak.{}.tmp", ext, pid));
            if fs::write(&bak_tmp, &existing_bytes).is_ok() {
                if fs::rename(&bak_tmp, &bak).is_err() {
                    let _ = fs::remove_file(&bak_tmp);
                }
            }
        }
    }

    if let Err(e) = fs::rename(&tmp, &pb) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Failed to commit atomic save: {}", e));
    }
    Ok(bytes.len())
}

#[tauri::command]
fn store_provider_secret(
    state: tauri::State<'_, SecretVaultState>,
    provider: String,
    api_key: String,
) -> Result<bool, String> {
    let mut map = state.entries.lock().map_err(|_| "Vault lock poisoned".to_string())?;
    let key = provider.trim().to_ascii_lowercase();
    if key.is_empty() {
        return Err("Provider name must not be empty.".to_string());
    }
    if api_key.trim().is_empty() {
        map.remove(&key);
    } else {
        map.insert(key, api_key.trim().to_string());
    }
    Ok(true)
}

#[tauri::command]
fn load_provider_secret(
    state: tauri::State<'_, SecretVaultState>,
    provider: String,
) -> Result<Option<String>, String> {
    let map = state.entries.lock().map_err(|_| "Vault lock poisoned".to_string())?;
    Ok(map.get(&provider.trim().to_ascii_lowercase()).cloned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(SecretVaultState::default())
        .manage(SidecarState::default())
        .manage(CadWatchState::default())
        .manage(PendingOpenFilesState::default())
        .manage(DirtyDocumentState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let menu = build_native_menu(app.handle())?;
            app.set_menu(menu)?;

            let cli_paths = collect_cli_open_paths(std::env::args().skip(1));
            if !cli_paths.is_empty() {
                app.state::<PendingOpenFilesState>().enqueue(cli_paths);
            }

            if let Some(child) = spawn_bundled_sidecar() {
                if let Ok(mut guard) = app.state::<SidecarState>().child.lock() {
                    *guard = Some(child);
                }
            }
            Ok(())
        })
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if is_handled_menu_action(id) {
                let _ = app.emit(
                    DESKTOP_MENU_ACTION_EVENT,
                    DesktopMenuActionEvent {
                        action: id.to_string(),
                    },
                );
            }
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let snapshot = window.app_handle().state::<DirtyDocumentState>().snapshot();
                if snapshot.dirty {
                    api.prevent_close();
                    let prompt = unsaved_close_prompt(&snapshot.file_name);
                    let window_clone = window.clone();
                    window
                        .app_handle()
                        .dialog()
                        .message(prompt)
                        .title("Unsaved Changes")
                        .kind(MessageDialogKind::Warning)
                        .buttons(MessageDialogButtons::OkCancelCustom(
                            "Discard & Close".to_string(),
                            "Keep Editing".to_string(),
                        ))
                        .show(move |confirmed| {
                            if confirmed {
                                window_clone
                                    .app_handle()
                                    .state::<DirtyDocumentState>()
                                    .set(false, None);
                                let _ = window_clone.destroy();
                            }
                        });
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_runtime_info,
            take_pending_open_files,
            set_document_dirty,
            read_local_cad_file,
            write_local_cad_file,
            watch_local_cad_file,
            unwatch_local_cad_file,
            store_provider_secret,
            load_provider_secret,
        ])
        .build(tauri::generate_context!())
        .expect("error while building BaroCSS CAD desktop application");

    app.run(|app_handle, event| {
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let RunEvent::Opened { urls } = &event {
            let paths: Vec<String> = urls
                .iter()
                .filter_map(|url| {
                    url.to_file_path()
                        .ok()
                        .or_else(|| parse_cli_cad_arg(url.as_str()).map(PathBuf::from))
                })
                .filter(|pb| is_allowed_cad_path(pb))
                .map(|pb| pb.to_string_lossy().to_string())
                .collect();
            dispatch_open_paths(app_handle, paths);
        }

        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            app_handle.state::<SidecarState>().stop();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowed_extensions_accept_cad_and_reject_executables() {
        assert!(is_allowed_cad_path(Path::new("/tmp/part.bcad")));
        assert!(is_allowed_cad_path(Path::new("/tmp/assembly.bcad-pkg.zip")));
        assert!(is_allowed_cad_path(Path::new("/tmp/bracket.STEP")));
        assert!(is_allowed_cad_path(Path::new("/tmp/surface.iges")));
        assert!(is_allowed_cad_path(Path::new("/tmp/profile.dxf")));
        assert!(is_allowed_cad_path(Path::new("/tmp/drawing.pdf")));
        assert!(!is_allowed_cad_path(Path::new("/tmp/random.zip")));
        assert!(!is_allowed_cad_path(Path::new("/tmp/evil.sh")));
        assert!(!is_allowed_cad_path(Path::new("/tmp/no_extension")));
    }

    #[test]
    fn atomic_write_and_read_local_cad_file_roundtrip() {
        let dir = std::env::temp_dir().join(format!("barocss-desktop-test-{}", std::process::id()));
        let file = dir.join("mount.bcad");
        let path_str = file.to_string_lossy().to_string();
        let payload = br#"{"format":"barocss-cad-model","schema":4}"#.to_vec();

        let written = write_cad_file_atomic(&path_str, &payload).expect("write");
        assert_eq!(written, payload.len());

        let read = read_local_cad_file(path_str).expect("read");
        assert_eq!(read.file_name, "mount.bcad");
        assert_eq!(read.bytes, payload);

        let rejected = write_cad_file_atomic(&dir.join("bad.exe").to_string_lossy(), &[1, 2]);
        assert!(rejected.is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn runtime_info_reports_default_daemon_and_extensions() {
        let info = get_desktop_runtime_info();
        assert_eq!(info.app_name, "BaroCSS CAD");
        assert!(info.daemon_url.starts_with("http://127.0.0.1:"));
        assert!(info.supported_extensions.iter().any(|ext| ext == "bcad"));
        assert!(info.supported_extensions.iter().any(|ext| ext == "iges"));
        assert!(info.supported_extensions.iter().any(|ext| ext == "pdf"));
    }

    #[test]
    fn augmented_path_preserves_homebrew_and_existing_entries() {
        let path = augmented_node_path();
        if !cfg!(windows) {
            assert!(path.contains("/opt/homebrew/bin"));
            assert!(path.contains("/usr/local/bin"));
        }
    }

    #[test]
    fn cli_open_paths_filters_flags_decodes_file_urls_and_deduplicates() {
        let collected = collect_cli_open_paths([
            "--devtools",
            "/tmp/bracket.bcad",
            "file:///tmp/My%20Assembly.step",
            "/tmp/bracket.bcad",
            "/tmp/readme.txt",
            "file://localhost/tmp/plate.stl",
        ]);
        assert_eq!(
            collected,
            vec![
                "/tmp/bracket.bcad".to_string(),
                "/tmp/My Assembly.step".to_string(),
                "/tmp/plate.stl".to_string(),
            ]
        );
    }

    #[test]
    fn pending_open_files_queues_before_ready_and_drains_once() {
        let state = PendingOpenFilesState::default();
        assert!(!state.is_frontend_ready());
        state.enqueue(vec![
            "/tmp/a.bcad".to_string(),
            "/tmp/a.bcad".to_string(),
            "/tmp/b.step".to_string(),
        ]);
        let drained = state.drain_and_mark_ready();
        assert!(state.is_frontend_ready());
        assert_eq!(
            drained,
            vec!["/tmp/a.bcad".to_string(), "/tmp/b.step".to_string()]
        );
        assert!(state.drain_and_mark_ready().is_empty());
    }

    #[test]
    fn atomic_save_validates_payload_and_protects_healthy_bak() {
        let dir = std::env::temp_dir().join(format!("barocss-atomic-save-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let target = dir.join("part.bcad");
        let bak = backup_path_for(&target);
        let valid_v1 = br#"{"format":"barocss-cad-model","schema":3,"units":"mm","nodes":[]}"#;
        let valid_v2 = br#"{"format":"barocss-cad-model","schema":3,"units":"mm","nodes":[{"kind":"box"}]}"#;

        // First valid save succeeds.
        assert_eq!(write_cad_file_atomic(target.to_str().unwrap(), valid_v1).unwrap(), valid_v1.len());
        assert_eq!(fs::read(&target).unwrap(), valid_v1);
        assert!(!bak.exists());

        // Second valid save rotates v1 into healthy `.bak`.
        assert_eq!(write_cad_file_atomic(target.to_str().unwrap(), valid_v2).unwrap(), valid_v2.len());
        assert_eq!(fs::read(&target).unwrap(), valid_v2);
        assert_eq!(fs::read(&bak).unwrap(), valid_v1);

        // Empty or corrupt write is refused before touching target or `.bak`.
        assert!(write_cad_file_atomic(target.to_str().unwrap(), b"").is_err());
        assert!(write_cad_file_atomic(target.to_str().unwrap(), b"{corrupt").is_err());
        assert_eq!(fs::read(&target).unwrap(), valid_v2);
        assert_eq!(fs::read(&bak).unwrap(), valid_v1);

        // Even if the primary file gets corrupted externally, saving a new valid file NEVER
        // overwrites the healthy `.bak` with the corrupted primary bytes.
        fs::write(&target, b"truncated-garbage").unwrap();
        assert_eq!(write_cad_file_atomic(target.to_str().unwrap(), valid_v2).unwrap(), valid_v2.len());
        assert_eq!(fs::read(&bak).unwrap(), valid_v1);

        let _ = fs::remove_dir_all(&dir);
    }
}
