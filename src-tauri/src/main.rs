#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "macos")]
mod finder;
mod folder;
#[cfg(target_os = "macos")]
mod menu;
mod session;
mod windows;
use windows::Windows;

use deltapane_core::{directory, files, json, review, text};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State};

type Reply<T> = Result<T, String>;

async fn run<T: Send + 'static>(job: impl FnOnce() -> Reply<T> + Send + 'static) -> Reply<T> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|e| e.to_string())?
}

fn check_length(text: &str) -> Reply<()> {
    if text::line_count(text) > 2_000_000 || text.len() > files::MAX_TEXT_BYTES {
        Err("FILE_LARGE".into())
    } else {
        Ok(())
    }
}

#[tauri::command]
async fn read_document(path: String) -> Reply<files::Document> {
    run(move || {
        let doc = files::read(Path::new(&path))?;
        check_length(&doc.text)?;
        Ok(doc)
    })
    .await
}

#[tauri::command]
async fn fingerprint(path: String) -> Reply<Option<String>> {
    run(move || match files::fingerprint(Path::new(&path)) {
        Err(e) if e == "FILE_MISSING" => Ok(None),
        result => result.map(Some),
    })
    .await
}

#[tauri::command]
async fn save_document(
    writes: State<'_, Writes>,
    path: String,
    text: String,
    encoding: String,
    expected_hash: Option<String>,
    confirmed: bool,
) -> Reply<files::Document> {
    if !confirmed {
        return Err("UNCONFIRMED".into());
    }
    let writing = writes.enter();
    run(move || {
        let _guard = writing;
        check_length(&text)?;
        files::save(Path::new(&path), &text, &encoding, expected_hash.as_deref())
    })
    .await
}

#[tauri::command]
async fn compare_text(
    left: String,
    right: String,
    options: text::rules::Rules,
) -> Reply<text::rules::Compared> {
    run(move || {
        check_length(&left)?;
        check_length(&right)?;
        text::rules::compare(&left, &right, &options)
    })
    .await
}

#[tauri::command]
async fn compare_json(
    left: String,
    right: String,
    array_key: Option<String>,
) -> Reply<Vec<json::Change>> {
    run(move || json::compare_keyed(&left, &right, array_key.as_deref())).await
}

#[tauri::command]
async fn preview_json_merge(
    left: String,
    right: String,
    array_key: Option<String>,
    index: usize,
    to_right: bool,
) -> Reply<String> {
    run(move || {
        let result = json::preview_merge(&left, &right, array_key.as_deref(), index, to_right)?;
        check_length(&result)?;
        Ok(result)
    })
    .await
}

#[tauri::command]
async fn save_review(
    writes: State<'_, Writes>,
    path: String,
    raw: String,
    confirmed: bool,
) -> Reply<()> {
    let writing = writes.enter();
    run(move || {
        let _guard = writing;
        review::create(Path::new(&path), &raw, confirmed)
    })
    .await
}

#[tauri::command]
async fn read_review(path: String) -> Reply<String> {
    run(move || review::read(Path::new(&path))).await
}

#[tauri::command]
async fn compare_three(base: String, left: String, right: String) -> Reply<text::three::Plan> {
    run(move || text::three::plan(&base, &left, &right)).await
}

// Pure preview. The command cannot touch either path.
#[tauri::command]
async fn preview_merge(
    left: String,
    right: String,
    options: text::rules::Rules,
    index: usize,
    to_right: bool,
) -> Reply<String> {
    run(move || text::rules::merge(&left, &right, &options, index, to_right)).await
}

#[derive(Default)]
struct Scan(Mutex<std::collections::HashMap<u32, Arc<AtomicBool>>>);
impl Scan {
    fn begin(&self, id: u32) -> Reply<Arc<AtomicBool>> {
        let mut slot = self.0.lock().map_err(|_| "SCAN_LOCK")?;
        let cancel = Arc::new(AtomicBool::new(false));
        if let Some(previous) = slot.insert(id, cancel.clone()) {
            previous.store(true, Ordering::Release);
        }
        Ok(cancel)
    }
    fn cancel(&self, id: u32) {
        if let Ok(mut slot) = self.0.lock() {
            if let Some(flag) = slot.remove(&id) {
                flag.store(true, Ordering::Release);
            }
        }
    }
}

#[tauri::command]
fn cancel_scan(id: u32, state: State<'_, Scan>) {
    state.cancel(id);
}

#[tauri::command]
async fn compare_directories(
    app: AppHandle,
    state: State<'_, Scan>,
    id: u32,
    left: String,
    right: String,
    exclude: Vec<String>,
    incremental: Option<bool>,
) -> Reply<Vec<directory::Entry>> {
    let cancel = state.begin(id)?;
    let result = run(move || {
        let mut last = Instant::now();
        directory::compare_cached(
            Path::new(&left),
            Path::new(&right),
            &exclude,
            incremental.unwrap_or(false),
            &cancel,
            |count| {
                if last.elapsed() >= Duration::from_millis(75) {
                    let _ = app.emit("scan-progress", (id, count));
                    last = Instant::now();
                }
            },
        )
    })
    .await;
    state.cancel(id);
    result
}

#[tauri::command]
async fn git_project(path: String, request: serde_json::Value) -> Reply<serde_json::Value> {
    run(move || deltapane_core::history::project(Path::new(&path), request)).await
}

#[tauri::command]
async fn git_history(path: String, revision: Option<String>) -> Reply<serde_json::Value> {
    run(move || deltapane_core::history::inspect(Path::new(&path), revision.as_deref())).await
}
#[tauri::command]
async fn format_read(
    path: String,
    kind: String,
    entry: Option<String>,
    expected: Option<String>,
) -> Reply<serde_json::Value> {
    run(move || {
        deltapane_core::formats::read(
            Path::new(&path),
            &kind,
            entry.as_deref(),
            expected.as_deref(),
        )
    })
    .await
}

#[tauri::command]
async fn check_workspace_paths(paths: Vec<String>, folders: bool) -> bool {
    tauri::async_runtime::spawn_blocking(move || files::check_workspace_paths(&paths, folders))
        .await
        .unwrap_or(false)
}

#[tauri::command]
async fn path_types(paths: Vec<String>) -> Reply<Vec<bool>> {
    run(move || {
        if paths.len() > 3 {
            Err("TOO_MANY".into())
        } else {
            Ok(paths
                .iter()
                .map(|p| std::fs::symlink_metadata(p).is_ok_and(|m| m.is_dir()))
                .collect())
        }
    })
    .await
}

#[derive(Default)]
struct FinderQueue(Mutex<Vec<Vec<String>>>);

#[tauri::command]
fn finder_requests(
    window: tauri::WebviewWindow,
    queue: State<'_, FinderQueue>,
) -> Reply<Vec<Vec<String>>> {
    if window.label() != "main" && window.app_handle().get_webview_window("main").is_some() {
        return Ok(vec![]);
    }
    Ok(std::mem::take(
        &mut *queue.0.lock().map_err(|_| "QUEUE_LOCK")?,
    ))
}

#[tauri::command]
fn startup_paths() -> Vec<String> {
    std::env::args_os()
        .skip(1)
        .filter(|p| Path::new(p).exists())
        .filter_map(|p| {
            std::path::absolute(p)
                .ok()?
                .into_os_string()
                .into_string()
                .ok()
        })
        .take(4)
        .collect()
}

// Guard writes inside the host as well as tracking unsaved editor state.
#[derive(Default)]
struct Writes(Arc<AtomicUsize>);
struct WriteGuard(Arc<AtomicUsize>);

impl Writes {
    fn enter(&self) -> WriteGuard {
        self.0.fetch_add(1, Ordering::AcqRel);
        WriteGuard(self.0.clone())
    }
    fn active(&self) -> bool {
        self.0.load(Ordering::Acquire) > 0
    }
}
impl Drop for WriteGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

#[tauri::command]
async fn watch_file(
    path: String,
    expected_hash: String,
    stamp: Option<String>,
) -> Reply<Option<(String, bool)>> {
    run(move || files::watch(Path::new(&path), &expected_hash, stamp.as_deref())).await
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::build).on_menu_event(menu::dispatch);
    builder
        .plugin(tauri_plugin_dialog::init())
        .manage(Scan::default())
        .manage(FinderQueue::default())
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            finder::install(_app.handle());
            Ok(())
        })
        .manage(session::Pools::default())
        .manage(Windows::default())
        .manage(Writes::default())
        .on_window_event(|win, event| {
            #[cfg(target_os = "macos")]
            menu::window_event(win, event);
            if let tauri::WindowEvent::Destroyed = event {
                win.state::<Windows>().remove(win.label());
                win.state::<session::Pools>().remove(win.label());
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if win.state::<Writes>().active() {
                    api.prevent_close();
                } else if win.state::<Windows>().dirty(win.label()) {
                    api.prevent_close();
                    windows::ask(win.app_handle(), win.label());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            read_document,
            fingerprint,
            watch_file,
            windows::open_window,
            windows::take_window_seed,
            save_document,
            compare_text,
            compare_json,
            preview_merge,
            compare_three,
            save_review,
            read_review,
            preview_json_merge,
            folder::folder_tools,
            session::session_action,
            session::read_with_encoding,
            session::probe_document,
            compare_directories,
            cancel_scan,
            windows::set_dirty,
            windows::close_confirmed,
            git_history,
            git_project,
            format_read,
            path_types,
            check_workspace_paths,
            finder_requests,
            #[cfg(target_os = "macos")]
            finder::finder_left,
            #[cfg(target_os = "macos")]
            finder::clear_finder_left,
            #[cfg(target_os = "macos")]
            finder::compare_finder_right,
            #[cfg(target_os = "macos")]
            menu::configure_menu,
            startup_paths
        ])
        .build(tauri::generate_context!())
        .expect("Unable to start DeltaPane")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { ref urls } = event {
                let paths = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok()?.into_os_string().into_string().ok())
                    .take(4)
                    .collect();
                finder::enqueue(app, paths);
            }
            if let tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } = event
            {
                if app.state::<Writes>().active() {
                    api.prevent_exit();
                } else if let Some(label) = app.state::<Windows>().pending() {
                    api.prevent_exit();
                    windows::ask(app, &label);
                }
            }
        });
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn closing_guard_lasts_until_last_write_returns() {
        let writes = Writes::default();
        let a = writes.enter();
        let b = writes.enter();
        assert!(writes.active());
        drop(a);
        assert!(writes.active());
        drop(b);
        assert!(!writes.active());
    }
    #[test]
    fn scan_generation_isolated() {
        let s = Scan::default();
        let a = s.begin(1).unwrap();
        let b = s.begin(2).unwrap();
        assert!(!a.load(Ordering::Acquire));
        s.cancel(1);
        assert!(a.load(Ordering::Acquire));
        assert!(!b.load(Ordering::Acquire));
        s.cancel(2);
        assert!(b.load(Ordering::Acquire));
    }
}
