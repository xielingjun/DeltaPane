//! AppKit Services run before the WebView may be ready. Keep both the pending
//! left path and the normal open queue in this process, never in preferences.
use super::{AppHandle, Emitter, FinderQueue, Manager};
use serde::Deserialize;
use std::{
    ffi::{c_char, CStr},
    os::unix::fs::MetadataExt,
    path::Path,
    sync::{Mutex, OnceLock},
};

static APP: OnceLock<AppHandle> = OnceLock::new();
static LEFT: Mutex<Option<String>> = Mutex::new(None);

extern "C" {
    fn df_install_service();
}
pub fn install(app: &AppHandle) {
    if APP.set(app.clone()).is_ok() {
        // SAFETY: Tauri setup runs on the main thread, the service is retained.
        unsafe { df_install_service() }
    }
}

#[tauri::command]
pub fn finder_left() -> Result<Option<String>, &'static str> {
    LEFT.lock()
        .map(|left| left.clone())
        .map_err(|_| "FINDER_LOCK")
}

#[tauri::command]
pub fn clear_finder_left(app: AppHandle, path: String) -> Result<Option<String>, &'static str> {
    let mut left = LEFT.lock().map_err(|_| "FINDER_LOCK")?;
    // A stale button in another window must not clear a new selection.
    if left.as_ref() != Some(&path) {
        return Ok(left.clone());
    }
    *left = None;
    drop(left);
    let _ = app.emit("finder-left", Option::<String>::None);
    Ok(None)
}

#[derive(Deserialize, PartialEq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
enum Action {
    CompareFiles,
    SetLeft,
    CompareWithLeft,
}

#[derive(Deserialize)]
struct Request {
    action: Action,
    paths: Vec<String>,
}

#[derive(Debug, PartialEq)]
enum Issue {
    Count,
    Single,
    MissingLeft,
    UnavailableLeft,
    Path,
    Mixed,
    Duplicate,
    Busy,
}

impl Issue {
    fn message(self, zh: bool) -> &'static CStr {
        let (cn, en) = match self {
            Self::Count => (
                c"请选择一至三个文件或一至两个文件夹。",
                c"Select one to three files or one to two folders.",
            ),
            Self::Single => (
                c"请只选择一个文件或文件夹。",
                c"Select exactly one file or folder.",
            ),
            Self::MissingLeft => (
                c"请先在访达中选择“DeltaPane：设为左侧”。",
                c"Choose “DeltaPane: Set as Left” in Finder first.",
            ),
            Self::UnavailableLeft => (
                c"左侧项目已不可用，请重新设为左侧。",
                c"The left item is unavailable. Set a new left item in Finder.",
            ),
            Self::Path => (
                c"请选择能访问的普通文件或文件夹，不支持符号链接。",
                c"Choose accessible files or folders. Symbolic links are unsupported.",
            ),
            Self::Mixed => (
                c"文件和文件夹需分别比较。",
                c"Compare files and folders separately.",
            ),
            Self::Duplicate => (
                c"请为每一侧选择不同的项目。",
                c"Select a different item for each side.",
            ),
            Self::Busy => (
                c"无法接收更多比较，请稍后重试。",
                c"DeltaPane cannot receive more comparisons. Try again shortly.",
            ),
        };
        if zh {
            cn
        } else {
            en
        }
    }
}

fn validate(paths: &[String], pairing: bool) -> Result<(), Issue> {
    let mut seen = Vec::new();
    let mut directory = None;
    for (i, path) in paths.iter().enumerate() {
        let unavailable = if pairing && i == 0 {
            Issue::UnavailableLeft
        } else {
            Issue::Path
        };
        let meta = Path::new(path)
            .is_absolute()
            .then(|| std::fs::symlink_metadata(path).ok())
            .flatten()
            .filter(|m| m.is_dir() || m.is_file())
            .ok_or(unavailable)?;
        if directory.is_some_and(|previous| previous != meta.is_dir()) {
            return Err(Issue::Mixed);
        }
        directory = Some(meta.is_dir());
        // Identity, not content: identical bytes at two paths are valid inputs.
        let key = (meta.dev(), meta.ino());
        if seen.contains(&key) {
            return Err(Issue::Duplicate);
        }
        seen.push(key);
    }
    if directory == Some(true) && paths.len() > 2 {
        return Err(Issue::Count);
    }
    Ok(())
}

fn push(queue: &FinderQueue, paths: Vec<String>) -> Result<(), Issue> {
    let mut items = queue.0.lock().map_err(|_| Issue::Busy)?;
    if items.last() != Some(&paths) {
        if items.len() >= 32 {
            return Err(Issue::Busy);
        }
        items.push(paths);
    }
    Ok(())
}

fn apply(left: &mut Option<String>, queue: &FinderQueue, request: Request) -> Result<(), Issue> {
    let Request { action, mut paths } = request;
    match action {
        Action::CompareFiles if !(1..=3).contains(&paths.len()) => return Err(Issue::Count),
        Action::SetLeft | Action::CompareWithLeft if paths.len() != 1 => return Err(Issue::Single),
        Action::CompareWithLeft => paths.insert(0, left.clone().ok_or(Issue::MissingLeft)?),
        _ => {}
    }
    validate(&paths, action == Action::CompareWithLeft)?;
    if action == Action::SetLeft {
        *left = paths.pop();
    } else {
        push(queue, paths)?;
        if action == Action::CompareWithLeft {
            *left = None;
        }
    }
    Ok(())
}

fn receive(json: &[u8]) -> Result<(), Issue> {
    let request: Request = serde_json::from_slice(json).map_err(|_| Issue::Path)?;
    submit(APP.get().ok_or(Issue::Busy)?, request, None)
}

#[tauri::command]
pub fn compare_finder_right(
    app: AppHandle,
    path: String,
    right: String,
    zh: bool,
) -> Result<(), String> {
    let request = Request {
        action: Action::CompareWithLeft,
        paths: vec![right],
    };
    submit(&app, request, Some(&path))
        .map_err(|issue| issue.message(zh).to_string_lossy().into_owned())
}

fn submit(app: &AppHandle, request: Request, expected: Option<&str>) -> Result<(), Issue> {
    let action = request.action;
    let mut left = LEFT.lock().map_err(|_| Issue::Busy)?;
    if expected.is_some() && expected != left.as_deref() {
        return Err(Issue::UnavailableLeft);
    }
    apply(&mut left, &app.state::<FinderQueue>(), request)?;
    let pending = left.clone();
    drop(left);
    if action != Action::CompareFiles {
        let _ = app.emit("finder-left", pending);
    }
    if action != Action::SetLeft {
        announce(app);
    }
    Ok(())
}

#[no_mangle]
extern "C" fn df_receive_paths(json: *const c_char, chinese: bool) -> *const c_char {
    if json.is_null() {
        return Issue::Path.message(chinese).as_ptr();
    }
    // SAFETY: AppKit owns this NUL-terminated string throughout the call.
    // The response points to a static string and never crosses heaps.
    let bytes = unsafe { CStr::from_ptr(json) }.to_bytes();
    match std::panic::catch_unwind(|| receive(bytes)).unwrap_or(Err(Issue::Busy)) {
        Ok(()) => std::ptr::null(),
        Err(issue) => issue.message(chinese).as_ptr(),
    }
}

// Retain the fourth-path overflow sentinel used by macOS Open With.
pub fn enqueue(app: &AppHandle, paths: Vec<String>) {
    if (1..=4).contains(&paths.len())
        && paths.iter().all(|p| Path::new(p).is_absolute())
        && push(&app.state::<FinderQueue>(), paths).is_ok()
    {
        announce(app);
    }
}

fn announce(app: &AppHandle) {
    if let Some(window) = app
        .get_webview_window("main")
        .or_else(|| app.webview_windows().into_values().next())
    {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    let _ = app.emit("finder-open", ());
}

#[cfg(test)]
mod tests {
    use super::*;
    use Action::*;

    fn request(action: Action, paths: &[&str]) -> Request {
        Request {
            action,
            paths: paths
                .iter()
                .map(|s| format!("{}/{s}", env!("CARGO_MANIFEST_DIR")))
                .collect(),
        }
    }

    #[test]
    fn direct_keeps_order_and_an_unrelated_pending_left() {
        let mut left = Some("pending".to_owned());
        let queue = FinderQueue::default();
        for paths in [
            vec!["Info.plist"],
            vec!["src", "icons"],
            vec!["Cargo.toml", "Info.plist", "build.rs"],
        ] {
            let expected = request(CompareFiles, &paths).paths;
            let n = queue.0.lock().unwrap().len();
            for _ in 0..2 {
                apply(&mut left, &queue, request(CompareFiles, &paths)).unwrap();
            }
            let q = queue.0.lock().unwrap();
            assert_eq!(q.len(), n + 1);
            assert_eq!(q[n], expected);
        }
        assert_eq!(left.as_deref(), Some("pending"));
    }

    #[test]
    fn left_replaces_the_previous_selection_and_is_consumed_only_on_success() {
        let mut left = None;
        let queue = FinderQueue::default();
        assert_eq!(
            apply(&mut left, &queue, request(CompareWithLeft, &["src"])),
            Err(Issue::MissingLeft)
        );
        for (a, b) in [("src", "icons"), ("Cargo.toml", "Info.plist")] {
            apply(&mut left, &queue, request(SetLeft, &["build.rs"])).unwrap();
            apply(&mut left, &queue, request(SetLeft, &[a])).unwrap();
            let expected = request(SetLeft, &[a]).paths.pop();
            for (action, paths, error) in [
                (SetLeft, vec![a, b], Issue::Single),
                (CompareWithLeft, vec![], Issue::Single),
                (CompareWithLeft, vec![a, b], Issue::Single),
                (CompareWithLeft, vec![a], Issue::Duplicate),
                (CompareWithLeft, vec![".missing-file"], Issue::Path),
                (
                    CompareWithLeft,
                    vec![if a == "src" { "Info.plist" } else { "src" }],
                    Issue::Mixed,
                ),
            ] {
                assert_eq!(
                    apply(&mut left, &queue, request(action, &paths)),
                    Err(error)
                );
                assert_eq!(left, expected);
            }
            apply(&mut left, &queue, request(CompareWithLeft, &[b])).unwrap();
            assert_eq!(left, None);
            assert_eq!(
                queue.0.lock().unwrap().pop(),
                Some(request(CompareFiles, &[a, b]).paths)
            );
        }
    }

    #[test]
    fn invalid_sets_and_full_queue_do_not_lose_the_left_item() {
        let queue = FinderQueue::default();
        let mut left = request(SetLeft, &[".no-longer-there"]).paths.pop();
        assert_eq!(
            apply(&mut left, &queue, request(CompareWithLeft, &["Info.plist"])),
            Err(Issue::UnavailableLeft)
        );
        for paths in [vec![], vec!["src", "icons", "."], vec!["src"; 4]] {
            assert_eq!(
                apply(&mut left, &queue, request(CompareFiles, &paths)),
                Err(Issue::Count)
            );
        }
        assert!(queue.0.lock().unwrap().is_empty());
        apply(&mut left, &queue, request(SetLeft, &["Cargo.toml"])).unwrap();
        queue.0.lock().unwrap().resize(32, vec![]);
        assert_eq!(
            apply(&mut left, &queue, request(CompareWithLeft, &["Info.plist"])),
            Err(Issue::Busy)
        );
        assert!(left.is_some());
    }

    #[test]
    fn file_identity_is_not_a_content_comparison() {
        let root = std::env::temp_dir().join(format!("dp-finder-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let file = |s: &str| root.join(s).to_str().unwrap().to_owned();
        let orig = file("左侧 A.txt");
        std::fs::write(&orig, "same").unwrap();
        std::fs::write(file("B.txt"), "same").unwrap();
        std::fs::hard_link(&orig, file("hard link")).unwrap();
        std::os::unix::fs::symlink(&orig, file("symlink")).unwrap();
        assert_eq!(validate(&[orig.clone(), file("B.txt")], false), Ok(()));
        assert_eq!(
            validate(&[orig, file("hard link")], false),
            Err(Issue::Duplicate)
        );
        assert_eq!(validate(&[file("symlink")], false), Err(Issue::Path));
        std::fs::remove_dir_all(root).unwrap();
    }
}
