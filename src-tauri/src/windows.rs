use super::{AppHandle, Emitter, Manager, Reply, State, Writes};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    },
};
use tauri::{WebviewUrl, WebviewWindow, WebviewWindowBuilder};

#[derive(Default)]
pub struct Windows {
    dirty: Mutex<HashSet<String>>,
    seeds: Mutex<HashMap<String, Value>>,
    sequence: AtomicUsize,
}
impl Windows {
    fn mark(&self, label: &str, dirty: bool) {
        let mut active = self.dirty.lock().unwrap_or_else(|e| e.into_inner());
        if dirty {
            active.insert(label.to_owned());
        } else {
            active.remove(label);
        }
    }
    pub fn remove(&self, label: &str) {
        self.mark(label, false);
        if let Ok(mut seeds) = self.seeds.lock() {
            seeds.remove(label);
        }
    }
    pub fn dirty(&self, label: &str) -> bool {
        self.dirty.lock().is_ok_and(|active| active.contains(label))
    }
    pub fn pending(&self) -> Option<String> {
        self.dirty.lock().ok()?.iter().next().cloned()
    }
}
pub fn ask(app: &AppHandle, label: &str) {
    if let Some(target) = app.get_webview_window(label) {
        let _ = target.unminimize();
        let _ = target.set_focus();
        let _ = app.emit("request-discard", label);
    }
}
#[tauri::command]
pub fn set_dirty(window: WebviewWindow, dirty: bool, state: State<'_, Windows>) {
    state.mark(window.label(), dirty);
}
#[tauri::command]
pub fn close_confirmed(window: WebviewWindow) -> Reply<()> {
    if window.state::<Writes>().active() {
        return Err("WRITE_ACTIVE".into());
    }
    window.destroy().map_err(|e| e.to_string())
}
#[tauri::command]
pub fn take_window_seed(window: WebviewWindow, state: State<'_, Windows>) -> Reply<Option<Value>> {
    Ok(state
        .seeds
        .lock()
        .map_err(|_| "SEED_LOCK")?
        .remove(window.label()))
}
#[tauri::command]
pub async fn open_window(app: AppHandle, seed: Value) -> Reply<()> {
    // Only path descriptors. Never write contents to storage or inject them into a URL.
    if !seed.is_object()
        || seed.get("copies").is_some()
        || seed.get("ancestor").is_some()
        || seed.to_string().len() > 512 * 1024
    {
        return Err("INVALID_SEED".into());
    }
    let state = app.state::<Windows>();
    let n = state.sequence.fetch_add(1, Ordering::Relaxed) + 1;
    let label = format!("compare-{n}");
    state
        .seeds
        .lock()
        .map_err(|_| "SEED_LOCK")?
        .insert(label.clone(), seed);
    let new = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title(format!("DeltaPane · {}", n + 1))
        .inner_size(1200., 760.)
        .min_inner_size(840., 540.)
        .center()
        .build();
    match new {
        Ok(win) => {
            let _ = win.set_focus();
            Ok(())
        }
        Err(e) => {
            state.remove(&label);
            Err(e.to_string())
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn closing_one_window_preserves_other_drafts() {
        let state = Windows::default();
        state.mark("main", true);
        state.mark("compare-1", true);
        state.remove("main");
        assert_eq!(state.pending().as_deref(), Some("compare-1"));
        assert!(!state.dirty("main"));
        state.mark("compare-1", false);
        assert!(state.pending().is_none());
    }
}
