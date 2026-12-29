use deltapane_core::directory::{compare, Entry};
use std::{
    fs,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

fn scan(a: &Path, b: &Path, excludes: &[&str]) -> Vec<Entry> {
    let rules = excludes.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    compare(a, b, &rules, &AtomicBool::new(false), |_| {}).unwrap()
}

fn find<'a>(entries: &'a [Entry], name: &str) -> &'a Entry {
    entries.iter().find(|entry| entry.path == name).unwrap()
}

#[test]
fn compares_nested_trees_including_empty_directories_and_files() {
    let temp = tempfile::tempdir().unwrap();
    let a = temp.path().join("a");
    let b = temp.path().join("b");
    for root in [&a, &b] {
        fs::create_dir_all(root.join("项目/配置/第三层")).unwrap();
        fs::write(root.join("项目/配置/第三层/空.txt"), []).unwrap();
        fs::write(root.join("相同"), "中文\r\n").unwrap();
    }
    fs::create_dir(a.join("empty")).unwrap();
    fs::write(a.join("old"), "removed").unwrap();
    fs::write(b.join("new"), "added").unwrap();
    fs::write(a.join("changed"), "1").unwrap();
    fs::write(b.join("changed"), "12").unwrap();
    fs::write(a.join("replaced"), "was a file").unwrap();
    fs::create_dir_all(b.join("replaced/subdir")).unwrap();
    let mut progress = Vec::new();
    let entries = compare(&a, &b, &[], &AtomicBool::new(false), |n| progress.push(n)).unwrap();
    assert_eq!(progress, (1..=18).collect::<Vec<_>>());
    assert_eq!(entries.len(), 11);
    assert_eq!(find(&entries, "项目/配置/第三层/空.txt").status, "same");
    assert_eq!(find(&entries, "相同").status, "same");
    assert_eq!(find(&entries, "empty").kind, "directory");
    assert_eq!(find(&entries, "empty").status, "leftOnly");
    assert_eq!(find(&entries, "old").status, "leftOnly");
    assert_eq!(find(&entries, "new").status, "rightOnly");
    assert_eq!(find(&entries, "changed").status, "modified");
    assert_eq!(find(&entries, "replaced").status, "typeChanged");
    assert_eq!(find(&entries, "replaced/subdir").status, "rightOnly");

    let json = serde_json::to_value(find(&entries, "changed")).unwrap();
    assert_eq!(json["leftSize"], 1);
    assert_eq!(json["rightSize"], 2);
    assert_eq!(json["error"], serde_json::Value::Null);
}

#[test]
fn detects_equal_length_binary_changes_past_several_hash_chunks() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    let mut bytes = vec![0u8; 1024 * 1024 + 7];
    for root in [&a, &b] {
        fs::write(root.path().join("same.bin"), &bytes).unwrap();
    }
    fs::write(a.path().join("delta.bin"), &bytes).unwrap();
    *bytes.last_mut().unwrap() = 255;
    fs::write(b.path().join("delta.bin"), &bytes).unwrap();
    let entries = scan(a.path(), b.path(), &[]);
    assert_eq!(entries[0].path, "delta.bin");
    assert_eq!(entries[0].status, "modified");
    assert_eq!(entries[1].status, "same");
}

#[test]
fn prune_basename_subtree_and_anchored_patterns() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    for name in [
        ".git/objects/id",
        "deep/.git/objects/id",
        "deep/node_modules/library/src/test.ts",
        "deep/build/debug/output",
        "deep/keep",
        "keep",
        "root.tmp",
        "deep/inner.tmp",
        "deep/folder/tmp.txt",
        "other/folder/tmp.txt",
        "named-like-folder",
    ] {
        let path = a.path().join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "x").unwrap();
    }
    let entries = scan(
        a.path(),
        b.path(),
        &[
            ".git",
            "node_modules/",
            "**/build/**",
            "/keep",
            "*.tmp",
            "deep/*/tmp.txt",
            "named-like-folder/",
            " ",
        ],
    );
    let actual = entries.iter().map(|e| e.path.as_str()).collect::<Vec<_>>();
    assert_eq!(
        actual,
        [
            "deep",
            "deep/folder",
            "deep/keep",
            "named-like-folder",
            "other",
            "other/folder",
            "other/folder/tmp.txt"
        ]
    );
}

#[test]
fn invalid_pattern_or_wrong_root_is_an_explicit_error() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path();
    let bad = path.join("not-a-directory");
    fs::write(&bad, "x").unwrap();
    let cancel = AtomicBool::new(false);
    assert!(compare(path, path, &["[".into()], &cancel, |_| {}).is_err());
    assert!(compare(path, &bad, &[], &cancel, |_| {}).is_err());
    assert!(compare(&path.join("missing"), path, &[], &cancel, |_| {}).is_err());
}

#[test]
fn cancel_before_or_during_scan_never_returns_partial_results() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(true);
    assert_eq!(
        compare(a.path(), b.path(), &[], &cancel, |_| {}).unwrap_err(),
        "cancelled"
    );
    cancel.store(false, Ordering::Relaxed);
    for i in 0..32 {
        fs::write(a.path().join(i.to_string()), []).unwrap();
    }
    let mut visited = 0;
    let result = compare(a.path(), b.path(), &[], &cancel, |n| {
        visited = n;
        if n == 8 {
            cancel.store(true, Ordering::Relaxed);
        }
    });
    assert_eq!(result.unwrap_err(), "cancelled");
    assert_eq!(visited, 8);
}

#[test]
fn deleted_file_during_hash_phase_is_reported_as_an_error() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    for root in [&a, &b] {
        fs::write(root.path().join("vanishing"), b"abc").unwrap();
    }
    let entries = compare(a.path(), b.path(), &[], &AtomicBool::new(false), |n| {
        if n == 2 {
            fs::remove_file(a.path().join("vanishing")).unwrap();
        }
    })
    .unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].status, "error");
    assert!(entries[0].error.as_ref().unwrap().contains("vanishing"));
}

#[cfg(unix)]
#[test]
fn symlinks_compare_target_text_without_following_loops_or_leaving_root() {
    use std::os::unix::fs::symlink;
    let temp = tempfile::tempdir().unwrap();
    let a = temp.path().join("a");
    let b = temp.path().join("b");
    fs::create_dir(temp.path().join("external")).unwrap();
    fs::write(temp.path().join("external/secret"), "outside").unwrap();
    for root in [&a, &b] {
        fs::create_dir(root).unwrap();
        symlink(".", root.join("loop")).unwrap();
        symlink("../external", root.join("outside")).unwrap();
        symlink("missing", root.join("broken")).unwrap();
    }
    symlink("../external", a.join("different")).unwrap();
    symlink("missing", b.join("different")).unwrap();
    let entries = scan(&a, &b, &[]);
    assert_eq!(entries.len(), 4);
    assert!(entries.iter().all(|entry| entry.kind == "symlink"));
    assert_eq!(find(&entries, "loop").status, "same");
    assert_eq!(find(&entries, "broken").status, "same");
    assert_eq!(find(&entries, "outside").status, "same");
    assert_eq!(find(&entries, "different").status, "modified");
    assert!(compare(&a.join("outside"), &b, &[], &AtomicBool::new(false), |_| {}).is_err());
}

#[cfg(unix)]
#[test]
fn a_symlink_swapped_in_after_scan_is_never_hashed_as_a_regular_file() {
    use std::os::unix::fs::symlink;
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    let first = a.path().join("data");
    let other = b.path().join("data");
    fs::write(&first, "same").unwrap();
    fs::write(&other, "same").unwrap();
    let entries = compare(a.path(), b.path(), &[], &AtomicBool::new(false), |n| {
        if n == 2 {
            fs::remove_file(&first).unwrap();
            symlink(&other, &first).unwrap();
        }
    })
    .unwrap();
    assert_eq!(entries[0].status, "error");
}

#[test]
fn cancel_can_interrupt_the_hash_of_a_single_large_pair() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    for root in [&a, &b] {
        fs::File::create(root.path().join("large"))
            .unwrap()
            .set_len(128 * 1024 * 1024)
            .unwrap();
    }
    let cancel = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let result = compare(a.path(), b.path(), &[], &cancel, |visited| {
            if visited == 2 {
                scope.spawn(|| {
                    std::thread::sleep(std::time::Duration::from_millis(2));
                    cancel.store(true, Ordering::Relaxed);
                });
            }
        });
        assert_eq!(result.unwrap_err(), "cancelled");
    });
}
