//! Native live file-watch for `.bcad` documents edited by external AI coding agents.
//!
//! Two failure modes of naive per-file watching are handled here:
//!
//! 1. **Atomic save-via-rename** (`write temp → rename over target`, used by `barocss-cad mcp`,
//!    editors, and our own `write_local_cad_file`). Watching the file inode directly loses the watch
//!    handle the moment the original inode is replaced. We therefore watch the **parent directory**
//!    (non-recursive) and filter events by file name, so the watch survives any number of renames.
//! 2. **Rebuild storms**. An agent that writes back-to-back (or an editor that emits create + modify +
//!    rename for one save) must produce *one* Studio reload, not N. Events are coalesced with a
//!    trailing quiet window bounded by a max-wait, then de-duplicated by an `mtime:size` stamp so
//!    metadata-only churn and our own saves never trigger a reload.
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashMap;
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, UNIX_EPOCH};

/// Trailing quiet window: a burst of writes is flushed once nothing has happened for this long.
pub const DEFAULT_QUIET: Duration = Duration::from_millis(120);
/// Upper bound on how long a continuous stream of writes may postpone a flush (keeps live feedback).
pub const DEFAULT_MAX_WAIT: Duration = Duration::from_millis(600);
/// Idle poll interval of the coalescing thread when no burst is pending.
const IDLE_TICK: Duration = Duration::from_secs(3600);

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CadFileChange {
    pub path: String,
    pub file_name: String,
    /// `false` when the file was removed (and not re-created) at flush time.
    pub exists: bool,
    /// `"<mtime_ms>:<size>"`, matching the Studio web bridge stamp format.
    pub stamp: Option<String>,
    pub size_bytes: u64,
    pub mtime_ms: u64,
    /// How many raw filesystem events were folded into this single notification.
    pub coalesced_events: u32,
}

/// Pure trailing-debounce + max-wait window (no clocks or threads, so it is unit-testable).
#[derive(Debug, Clone)]
pub struct Coalescer {
    quiet: Duration,
    max_wait: Duration,
    first: Option<Instant>,
    last: Option<Instant>,
    count: u32,
}

impl Coalescer {
    pub fn new(quiet: Duration, max_wait: Duration) -> Self {
        Self { quiet, max_wait: max_wait.max(quiet), first: None, last: None, count: 0 }
    }

    pub fn note(&mut self, now: Instant) {
        if self.first.is_none() {
            self.first = Some(now);
        }
        self.last = Some(now);
        self.count = self.count.saturating_add(1);
    }

    pub fn is_pending(&self) -> bool {
        self.first.is_some()
    }

    /// When the pending burst should flush: `min(last + quiet, first + max_wait)`.
    pub fn deadline(&self) -> Option<Instant> {
        match (self.first, self.last) {
            (Some(first), Some(last)) => Some((last + self.quiet).min(first + self.max_wait)),
            _ => None,
        }
    }

    /// Returns the number of folded events and resets the window when the deadline has passed.
    pub fn take_if_due(&mut self, now: Instant) -> Option<u32> {
        let due = self.deadline()?;
        if now < due {
            return None;
        }
        let count = self.count;
        self.first = None;
        self.last = None;
        self.count = 0;
        Some(count)
    }
}

/// True when a raw `notify` event touches the watched file name inside the watched directory.
/// Access-only events (reads, opens) are ignored; temp files like `part.bcad.123.tmp` never match.
pub fn is_target_event(target_name: &OsString, event: &Event) -> bool {
    if matches!(event.kind, EventKind::Access(_)) {
        return false;
    }
    event
        .paths
        .iter()
        .any(|p| p.file_name().map(|n| n == target_name.as_os_str()).unwrap_or(false))
}

/// `(exists, stamp, size, mtime_ms)` for a path; a missing file yields `(false, None, 0, 0)`.
pub fn file_stamp(path: &Path) -> (bool, Option<String>, u64, u64) {
    match fs::metadata(path) {
        Ok(meta) => {
            let mtime_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            let size = meta.len();
            (true, Some(format!("{mtime_ms}:{size}")), size, mtime_ms)
        }
        Err(_) => (false, None, 0, 0),
    }
}

/// Stamps written by the app itself (e.g. `write_local_cad_file`), so the watcher does not echo
/// Studio's own saves back as "external" changes.
#[derive(Default, Clone)]
pub struct SelfWriteLedger {
    stamps: Arc<Mutex<HashMap<PathBuf, String>>>,
}

impl SelfWriteLedger {
    pub fn record(&self, path: &Path, stamp: String) {
        if let Ok(mut map) = self.stamps.lock() {
            map.insert(normalize(path), stamp);
        }
    }

    pub fn is_self_write(&self, path: &Path, stamp: &str) -> bool {
        self.stamps
            .lock()
            .map(|map| map.get(&normalize(path)).map(|s| s == stamp).unwrap_or(false))
            .unwrap_or(false)
    }
}

fn normalize(path: &Path) -> PathBuf {
    match (path.parent().and_then(|p| fs::canonicalize(p).ok()), path.file_name()) {
        (Some(dir), Some(name)) => dir.join(name),
        _ => path.to_path_buf(),
    }
}

/// A running parent-directory watch. Dropping it stops the OS watcher and the coalescing thread.
pub struct CadFileWatch {
    _watcher: RecommendedWatcher,
}

/// Starts watching `path` through its parent directory and invokes `on_change` once per coalesced
/// burst whose resulting stamp differs from the last reported (or self-written) one.
pub fn spawn_cad_file_watch<F>(
    path: PathBuf,
    quiet: Duration,
    max_wait: Duration,
    ledger: SelfWriteLedger,
    on_change: F,
) -> Result<CadFileWatch, String>
where
    F: Fn(CadFileChange) + Send + 'static,
{
    let file_name = path
        .file_name()
        .map(|n| n.to_os_string())
        .ok_or_else(|| format!("'{}' has no file name to watch.", path.display()))?;
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));
    let dir = fs::canonicalize(&parent)
        .map_err(|e| format!("Cannot watch folder '{}': {}", parent.display(), e))?;
    let target = dir.join(&file_name);

    let (tx, rx) = mpsc::channel::<()>();
    let filter_name = file_name.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
        if let Ok(event) = res {
            if is_target_event(&filter_name, &event) {
                let _ = tx.send(());
            }
        }
    })
    .map_err(|e| format!("Failed to create file watcher: {}", e))?;
    watcher
        .watch(&dir, RecursiveMode::NonRecursive)
        .map_err(|e| format!("Failed to watch '{}': {}", dir.display(), e))?;

    let display_name = file_name.to_string_lossy().to_string();
    thread::Builder::new()
        .name(format!("bcad-watch-{display_name}"))
        .spawn(move || {
            let mut window = Coalescer::new(quiet, max_wait);
            let mut last_stamp = file_stamp(&target).1;
            loop {
                let timeout = window
                    .deadline()
                    .map(|d| d.saturating_duration_since(Instant::now()))
                    .unwrap_or(IDLE_TICK);
                match rx.recv_timeout(timeout) {
                    Ok(()) => {
                        window.note(Instant::now());
                        continue;
                    }
                    Err(RecvTimeoutError::Timeout) => {}
                    // The watcher (and its sender) was dropped: the watch was stopped.
                    Err(RecvTimeoutError::Disconnected) => break,
                }
                let Some(count) = window.take_if_due(Instant::now()) else { continue };
                let (exists, stamp, size_bytes, mtime_ms) = file_stamp(&target);
                if stamp == last_stamp {
                    continue;
                }
                last_stamp = stamp.clone();
                if let Some(s) = stamp.as_deref() {
                    if ledger.is_self_write(&target, s) {
                        continue;
                    }
                }
                on_change(CadFileChange {
                    path: target.to_string_lossy().to_string(),
                    file_name: display_name.clone(),
                    exists,
                    stamp,
                    size_bytes,
                    mtime_ms,
                    coalesced_events: count,
                });
            }
        })
        .map_err(|e| format!("Failed to start watch thread: {}", e))?;

    Ok(CadFileWatch { _watcher: watcher })
}

#[cfg(test)]
mod tests {
    use super::*;
    use notify::event::{AccessKind, CreateKind, ModifyKind};

    #[test]
    fn coalescer_trails_quiet_window_and_caps_at_max_wait() {
        let t0 = Instant::now();
        let mut c = Coalescer::new(Duration::from_millis(100), Duration::from_millis(300));
        assert!(c.take_if_due(t0).is_none());
        c.note(t0);
        assert_eq!(c.deadline(), Some(t0 + Duration::from_millis(100)));
        // Each new event pushes the trailing deadline out…
        c.note(t0 + Duration::from_millis(80));
        c.note(t0 + Duration::from_millis(160));
        assert!(c.take_if_due(t0 + Duration::from_millis(200)).is_none());
        // …but never beyond first + max_wait.
        c.note(t0 + Duration::from_millis(250));
        assert_eq!(c.deadline(), Some(t0 + Duration::from_millis(300)));
        assert_eq!(c.take_if_due(t0 + Duration::from_millis(300)), Some(4));
        assert!(!c.is_pending());
    }

    #[test]
    fn target_filter_ignores_access_temp_and_sibling_files() {
        let name = OsString::from("part.bcad");
        let ev = |kind: EventKind, p: &str| Event::new(kind).add_path(PathBuf::from(p));
        assert!(is_target_event(&name, &ev(EventKind::Create(CreateKind::File), "/w/part.bcad")));
        assert!(is_target_event(&name, &ev(EventKind::Modify(ModifyKind::Any), "/w/part.bcad")));
        assert!(!is_target_event(&name, &ev(EventKind::Access(AccessKind::Any), "/w/part.bcad")));
        assert!(!is_target_event(&name, &ev(EventKind::Create(CreateKind::File), "/w/part.bcad.42.tmp")));
        assert!(!is_target_event(&name, &ev(EventKind::Modify(ModifyKind::Any), "/w/other.bcad")));
    }

    fn atomic_write(path: &Path, bytes: &[u8], n: usize) {
        let tmp = path.with_extension(format!("bcad.{n}.tmp"));
        fs::write(&tmp, bytes).unwrap();
        fs::rename(&tmp, path).unwrap();
    }

    fn wait_for<T>(rx: &mpsc::Receiver<T>, timeout: Duration) -> Vec<T> {
        let deadline = Instant::now() + timeout;
        let mut out = Vec::new();
        while let Ok(v) = rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
            out.push(v);
        }
        out
    }

    #[test]
    fn parent_dir_watch_survives_atomic_renames_and_coalesces_bursts() {
        let dir = std::env::temp_dir().join(format!("bcad-watch-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("live.bcad");
        fs::write(&file, b"{\"v\":0}").unwrap();

        let (tx, rx) = mpsc::channel::<CadFileChange>();
        let tx = Mutex::new(tx);
        let _watch = spawn_cad_file_watch(
            file.clone(),
            Duration::from_millis(80),
            Duration::from_millis(400),
            SelfWriteLedger::default(),
            move |change| {
                let _ = tx.lock().unwrap().send(change);
            },
        )
        .expect("watch");
        thread::sleep(Duration::from_millis(250));

        // Burst 1: an agent rewrites the document 6× back-to-back via temp + rename.
        for n in 1..=6 {
            atomic_write(&file, format!("{{\"v\":{n},\"pad\":\"{}\"}}", "x".repeat(n)).as_bytes(), n);
            thread::sleep(Duration::from_millis(5));
        }
        let first = wait_for(&rx, Duration::from_millis(1500));
        assert!(!first.is_empty(), "burst must be reported");
        assert!(first.len() <= 2, "burst of 6 atomic saves must coalesce, got {}", first.len());
        let last = first.last().unwrap();
        assert!(last.exists);
        assert_eq!(last.file_name, "live.bcad");
        assert_eq!(last.stamp, file_stamp(&file).1, "final stamp must reflect the last save");

        // Burst 2: the watch handle must still be alive after the original inode was replaced.
        atomic_write(&file, b"{\"v\":99,\"after\":\"rename\"}", 99);
        let second = wait_for(&rx, Duration::from_millis(1500));
        assert_eq!(second.len(), 1, "post-rename save must still be observed exactly once");

        // Sibling files and temp files in the same folder never trigger a reload.
        fs::write(dir.join("other.bcad"), b"{}").unwrap();
        fs::write(dir.join("live.bcad.7.tmp"), b"{}").unwrap();
        assert!(wait_for(&rx, Duration::from_millis(600)).is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn self_written_stamps_are_not_echoed_back() {
        let dir = std::env::temp_dir().join(format!("bcad-self-write-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("own.bcad");
        fs::write(&file, b"{}").unwrap();

        let ledger = SelfWriteLedger::default();
        let (tx, rx) = mpsc::channel::<CadFileChange>();
        let tx = Mutex::new(tx);
        let _watch = spawn_cad_file_watch(
            file.clone(),
            Duration::from_millis(80),
            Duration::from_millis(400),
            ledger.clone(),
            move |change| {
                let _ = tx.lock().unwrap().send(change);
            },
        )
        .expect("watch");
        thread::sleep(Duration::from_millis(250));

        atomic_write(&file, b"{\"saved\":\"by studio\"}", 1);
        ledger.record(&file, file_stamp(&file).1.unwrap());
        assert!(wait_for(&rx, Duration::from_millis(800)).is_empty(), "own save must not echo");

        let _ = fs::remove_dir_all(&dir);
    }
}
