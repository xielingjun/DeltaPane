//! Filesystem acceptance checks. Run this on the target OS and volume.
use deltapane_core::{directory, files};
use std::{fs, sync::atomic::AtomicBool};

#[test]
fn deep_unicode_path_roundtrip_and_scan() {
    let root = tempfile::tempdir().unwrap();
    let left = root.path().join("left");
    let right = root.path().join("right");
    let mut relative = std::path::PathBuf::new();
    for i in 0..15 {
        relative.push(format!("路径-{i}-configuration-zone"));
    }
    let path = left.join(&relative).join("线路🚦.json");
    assert!(path.to_string_lossy().chars().count() > 300);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::create_dir(&right).unwrap();
    let original = files::save(&path, "初始值", "UTF-8", None).unwrap();
    files::save(&path, "确认值", "UTF-8", Some(&original.hash)).unwrap();
    assert_eq!(files::read(&path).unwrap().text, "确认值");
    let entries = directory::compare(&left, &right, &[], &AtomicBool::new(false), |_| {}).unwrap();
    assert!(entries
        .iter()
        .any(|e| e.path.ends_with("线路🚦.json") && e.status == "leftOnly"));
    assert!(entries.iter().all(|e| e.error.is_none()));
}

#[test]
fn matching_uses_real_entry_case_even_on_case_insensitive_volumes() {
    let root = tempfile::tempdir().unwrap();
    let left = root.path().join("left");
    let right = root.path().join("right");
    fs::create_dir(&left).unwrap();
    fs::create_dir(&right).unwrap();
    fs::write(left.join("Server.toml"), "port=90").unwrap();
    fs::write(right.join("server.toml"), "port=91").unwrap();
    let files = directory::compare(&left, &right, &[], &AtomicBool::new(false), |_| {}).unwrap();
    assert_eq!(files.len(), 2);
    assert!(files
        .iter()
        .any(|e| e.path == "Server.toml" && e.status == "leftOnly"));
    assert!(files
        .iter()
        .any(|e| e.path == "server.toml" && e.status == "rightOnly"));
}

#[cfg(windows)]
#[test]
fn windows_junction_is_not_traversed() {
    let root = tempfile::tempdir().unwrap();
    let left = root.path().join("left");
    let right = root.path().join("right");
    let external = root.path().join("private");
    for path in [&left, &right, &external] {
        fs::create_dir(path).unwrap();
    }
    fs::write(external.join("do-not-enter"), "private").unwrap();
    let link = left.join("junction");
    let result = std::process::Command::new("cmd.exe")
        .args(["/d", "/c", "mklink", "/J"])
        .arg(&link)
        .arg(&external)
        .status()
        .unwrap();
    assert!(result.success());
    let files = directory::compare(&left, &right, &[], &AtomicBool::new(false), |_| {}).unwrap();
    assert!(!files.iter().any(|e| e.path.contains("do-not-enter")));
    fs::remove_dir(link).unwrap();
    assert_eq!(
        fs::read_to_string(external.join("do-not-enter")).unwrap(),
        "private"
    );
}
