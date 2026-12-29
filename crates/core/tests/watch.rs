use deltapane_core::files::{fingerprint, watch};
use std::fs;
use tempfile::tempdir;

#[test]
fn watch_skips_rechecks_and_tracks_replacement_deletion_and_recreation() {
    let root = tempdir().unwrap();
    let path = root.path().join("配置.json");
    fs::write(&path, "甲").unwrap();
    let expected = fingerprint(&path).unwrap();
    let poll = |stamp: Option<&str>| watch(&path, &expected, stamp).unwrap();
    let (first, changed) = poll(None).unwrap();
    assert!(!changed);
    assert_eq!(poll(Some(&first)), None);
    let new_path = root.path().join("new");
    fs::write(&new_path, "乙").unwrap();
    // Ensure a distinct timestamp even on a coarse filesystem.
    fs::OpenOptions::new()
        .write(true)
        .open(&new_path)
        .unwrap()
        .set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_200_000_000))
        .unwrap();
    fs::rename(new_path, &path).unwrap();
    let (second, changed) = poll(Some(&first)).unwrap();
    assert!(changed);
    assert_eq!(poll(Some(&second)), None);
    fs::remove_file(&path).unwrap();
    let (gone, changed) = poll(Some(&second)).unwrap();
    assert!(changed);
    assert_eq!(poll(Some(&gone)), None);
    fs::write(&path, "甲").unwrap();
    assert!(!poll(Some(&gone)).unwrap().1);
    assert_eq!(fs::read_to_string(path).unwrap(), "甲");
}

#[test]
fn watch_rejects_wrong_types_without_opening_them() {
    let root = tempdir().unwrap();
    let path = root.path().join("before");
    fs::write(&path, b"").unwrap();
    let expected = fingerprint(&path).unwrap();
    fs::remove_file(&path).unwrap();
    fs::create_dir(&path).unwrap();
    let (stamp, changed) = watch(&path, &expected, None).unwrap().unwrap();
    assert!(changed);
    assert!(watch(&path, &expected, Some(&stamp)).unwrap().is_none());
    #[cfg(unix)]
    {
        fs::remove_dir(&path).unwrap();
        let original = root.path().join("empty");
        fs::write(&original, b"").unwrap();
        std::os::unix::fs::symlink(original, &path).unwrap();
        assert!(watch(&path, &expected, Some(&stamp)).unwrap().unwrap().1);
    }
}

#[test]
fn watch_detects_additional_edits_after_a_dismissal_and_a_return_to_disk_baseline() {
    let root = tempdir().unwrap();
    let path = root.path().join("demo.bin");
    fs::write(&path, b"\0").unwrap();
    let expected = fingerprint(&path).unwrap();
    let mut previous = None;
    for (bytes, changed) in [
        (b"\0".as_slice(), false),
        (b"\0AB", true),
        (b"\0ABCDE", true),
        (b"\0", false),
    ] {
        fs::write(&path, bytes).unwrap();
        let (stamp, actual) = watch(&path, &expected, previous.as_deref())
            .unwrap()
            .unwrap();
        assert_eq!(actual, changed);
        assert!(watch(&path, &expected, Some(&stamp)).unwrap().is_none());
        previous = Some(stamp);
    }
}

#[test]
fn a_new_timestamp_without_content_changes_refreshes_only_the_stamp() {
    let root = tempdir().unwrap();
    let path = root.path().join("unchanged.txt");
    fs::write(&path, "same bytes").unwrap();
    let expected = fingerprint(&path).unwrap();
    let (first, changed) = watch(&path, &expected, None).unwrap().unwrap();
    assert!(!changed);
    let file = fs::OpenOptions::new().write(true).open(&path).unwrap();
    file.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_200_000_000))
        .unwrap();
    drop(file);
    let (next, changed) = watch(&path, &expected, Some(&first)).unwrap().unwrap();
    assert!(!changed);
    assert_ne!(first, next);
    assert!(watch(&path, &expected, Some(&next)).unwrap().is_none());
}
