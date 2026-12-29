use super::{check_length, run, Reply, Writes};
use deltapane_core::{
    files,
    session::{self, Pool, Request},
};
use std::path::Path;
use tauri::State;
#[derive(Default)]
pub struct Pools(std::sync::Mutex<std::collections::HashMap<String, Pool>>);
impl Pools {
    pub fn remove(&self, label: &str) {
        if let Ok(mut map) = self.0.lock() {
            map.remove(label);
        }
    }
}

#[tauri::command]
pub async fn session_action(
    window: tauri::WebviewWindow,
    state: State<'_, Pools>,
    writes: State<'_, Writes>,
    request: Request,
) -> Reply<serde_json::Value> {
    let pool = state
        .0
        .lock()
        .map_err(|_| "SESSION_LOCK")?
        .entry(window.label().to_owned())
        .or_default()
        .clone();
    let guard = matches!(request, Request::Export { .. }).then(|| writes.enter());
    run(move || {
        let _guard = guard;
        pool.execute(request, |path| Ok(path.to_owned()))
    })
    .await
}

#[tauri::command]
pub async fn probe_document(path: String) -> Reply<session::Probe> {
    run(move || session::probe(Path::new(&path))).await
}

#[tauri::command]
pub async fn read_with_encoding(path: String, encoding: String) -> Reply<files::Document> {
    run(move || {
        let doc = files::read_with_encoding(Path::new(&path), &encoding)?;
        check_length(&doc.text)?;
        Ok(doc)
    })
    .await
}
