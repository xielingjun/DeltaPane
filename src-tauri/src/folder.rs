use super::{run, Reply};
use deltapane_core::folder_ops;
use std::path::Path;

#[tauri::command]
pub async fn folder_tools(
    writes: tauri::State<'_, super::Writes>,
    left: String,
    right: String,
    request: folder_ops::Request,
) -> Reply<folder_ops::Response> {
    let writing = matches!(
        &request,
        folder_ops::Request::Sync {
            confirmed: true,
            ..
        } | folder_ops::Request::SyncModes {
            confirmed: true,
            ..
        } | folder_ops::Request::Manage {
            confirmed: true,
            ..
        } | folder_ops::Request::Recover {
            confirmed: true,
            ..
        } | folder_ops::Request::Restore {
            confirmed: true,
            ..
        }
    )
    .then(|| writes.enter());
    run(move || {
        let _guard = writing;
        folder_ops::run(Path::new(&left), Path::new(&right), request)
    })
    .await
}
