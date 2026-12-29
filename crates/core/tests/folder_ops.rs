use deltapane_core::{
    directory::compare,
    folder_ops::{run, Request, Response, Selection},
};
use std::{fs, path::PathBuf, sync::atomic::AtomicBool};

struct Pair {
    _tmp: tempfile::TempDir,
    a: PathBuf,
    b: PathBuf,
}
impl Pair {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("left");
        let b = dir.path().join("right");
        for path in [&a, &b] {
            fs::create_dir(path).unwrap();
        }
        Self { _tmp: dir, a, b }
    }
    fn files(&self) -> Vec<Selection> {
        compare(&self.a, &self.b, &[], &AtomicBool::new(false), |_| {})
            .unwrap()
            .into_iter()
            .filter(|r| {
                r.kind == "file"
                    && matches!(
                        r.status.as_str(),
                        "leftOnly" | "rightOnly" | "modified" | "renamed"
                    )
            })
            .map(|r| Selection {
                path: r.path,
                right_path: r.right_path,
                left_hash: r.left_hash,
                right_hash: r.right_hash,
            })
            .collect()
    }
    fn sync(&self, files: &[Selection], proof: Option<String>) -> Result<Response, String> {
        run(
            &self.a,
            &self.b,
            Request::Sync {
                to_right: true,
                files: files.to_vec(),
                confirmed: proof.is_some(),
                proof,
            },
        )
    }
    fn restore(&self, backup: &str, proof: Option<String>) -> Result<Response, String> {
        run(
            &self.a,
            &self.b,
            Request::Restore {
                to_right: true,
                backup: backup.into(),
                confirmed: proof.is_some(),
                proof,
            },
        )
    }
}

#[test]
fn sync_preview_is_read_only_proof_binds_plan_and_binary_restore_survives_rescan() {
    let p = Pair::new();
    fs::create_dir_all(p.a.join("深/多层")).unwrap();
    fs::write(p.a.join("深/多层/新文件"), [0, 255, 13, 10]).unwrap();
    fs::write(p.a.join("改.bin"), [0, 22, 33]).unwrap();
    fs::write(p.b.join("改.bin"), [0, 99, 88]).unwrap();
    fs::write(p.b.join("keep"), "original").unwrap();
    let files = p.files();
    let preview = p.sync(&files, None).unwrap();
    assert_eq!(preview.rows.len(), 2);
    assert!(!p.b.join("深").exists());
    assert_eq!(fs::read_dir(&p.b).unwrap().count(), 2);
    assert_eq!(
        p.sync(&files, Some("bogus".into())).unwrap_err(),
        "FOLDER_PREVIEW"
    );
    assert_eq!(fs::read(p.b.join("改.bin")).unwrap(), [0, 99, 88]);
    let receipt = p.sync(&files, Some(preview.proof)).unwrap();
    let backup = receipt.backup.as_deref().unwrap();
    assert_eq!(
        fs::read(p.b.join("深/多层/新文件")).unwrap(),
        [0, 255, 13, 10]
    );
    assert_eq!(fs::read(p.b.join("改.bin")).unwrap(), [0, 22, 33]);
    assert_eq!(fs::read(p.b.join("keep")).unwrap(), b"original");
    assert_eq!(p.files().len(), 1);
    let backups = run(&p.a, &p.b, Request::Backups).unwrap().backups;
    assert_eq!(backups.len(), 1);
    assert_eq!(backups[0].path, backup);
    assert!(backups[0].to_right);
    let restore = p.restore(backup, None).unwrap();
    assert_eq!(restore.rows.len(), 2);
    assert_eq!(fs::read(p.b.join("改.bin")).unwrap(), [0, 22, 33]);
    p.restore(backup, Some(restore.proof)).unwrap();
    assert_eq!(fs::read(p.b.join("改.bin")).unwrap(), [0, 99, 88]);
    assert!(!p.b.join("深/多层/新文件").exists());
    assert_eq!(p.restore(backup, None).unwrap_err(), "FOLDER_RESTORED");
    assert!(fs::read_dir(backup)
        .unwrap()
        .flatten()
        .any(|v| v.path().extension().is_some_and(|s| s == "reverted")));
}

#[test]
fn staged_plan_refuses_source_or_target_changes_before_touching_any_file() {
    let p = Pair::new();
    for name in ["a", "z"] {
        fs::write(p.a.join(name), "new").unwrap();
        fs::write(p.b.join(name), "old").unwrap();
    }
    let files = p.files();
    let preview = p.sync(&files, None).unwrap();
    fs::write(p.a.join("z"), "edit").unwrap();
    assert!(p
        .sync(&files, Some(preview.proof.clone()))
        .unwrap_err()
        .contains("FOLDER_CHANGED"));
    fs::write(p.a.join("z"), "new").unwrap();
    fs::write(p.b.join("z"), "edit").unwrap();
    assert!(p
        .sync(&files, Some(preview.proof))
        .unwrap_err()
        .contains("FOLDER_CHANGED"));
    assert_eq!(fs::read(p.b.join("a")).unwrap(), b"old");
    assert_eq!(fs::read_dir(&p.b).unwrap().count(), 2);
}

#[test]
fn recovery_never_overwrites_external_edits_or_accepts_corrupt_backups() {
    let p = Pair::new();
    fs::write(p.a.join("a"), "incoming").unwrap();
    fs::write(p.b.join("a"), "old").unwrap();
    let files = p.files();
    let backup = p
        .sync(&files, Some(p.sync(&files, None).unwrap().proof))
        .unwrap()
        .backup
        .unwrap();
    let undo = p.restore(&backup, None).unwrap();
    fs::write(p.b.join("a"), "later").unwrap();
    assert!(p
        .restore(&backup, Some(undo.proof))
        .unwrap_err()
        .contains("FOLDER_CHANGED"));
    assert_eq!(fs::read(p.b.join("a")).unwrap(), b"later");
    fs::write(p.b.join("a"), "incoming").unwrap();
    fs::write(PathBuf::from(&backup).join("0.orig"), "tampered").unwrap();
    assert!(p
        .restore(&backup, None)
        .unwrap_err()
        .contains("FOLDER_CHANGED"));
    assert_eq!(fs::read(p.b.join("a")).unwrap(), b"incoming");
}

#[test]
fn only_unique_nonempty_hashes_become_renames_and_overlay_keeps_the_old_name() {
    let p = Pair::new();
    for (base, names) in [
        (&p.a, vec!["duplicate1", "duplicate2"]),
        (&p.b, vec!["duplicate3"]),
    ] {
        for name in names {
            fs::write(base.join(name), "dup").unwrap();
        }
    }
    fs::write(p.a.join("empty-a"), "").unwrap();
    fs::write(p.b.join("empty-b"), "").unwrap();
    fs::write(p.a.join("old-name"), "rename").unwrap();
    fs::write(p.b.join("new-name"), "rename").unwrap();
    let rows = p.files();
    let renames: Vec<_> = rows
        .into_iter()
        .filter(|r| r.right_path.is_some())
        .collect();
    assert_eq!(renames.len(), 1);
    assert_eq!(renames[0].path, "old-name");
    assert_eq!(renames[0].right_path.as_deref(), Some("new-name"));
    let plan = |proof: Option<String>| Request::Sync {
        to_right: false,
        files: renames.clone(),
        confirmed: proof.is_some(),
        proof,
    };
    let preview = run(&p.a, &p.b, plan(None)).unwrap();
    assert_eq!(preview.rows[0].path, "new-name");
    run(&p.a, &p.b, plan(Some(preview.proof))).unwrap();
    assert_eq!(fs::read(p.a.join("old-name")).unwrap(), b"rename");
    assert_eq!(fs::read(p.a.join("new-name")).unwrap(), b"rename");
}

#[test]
fn patch_reports_skipped_files_and_preserves_unicode_add_delete_and_missing_newlines() {
    let p = Pair::new();
    fs::write(p.a.join("a.txt"), "first\r\nsecond").unwrap();
    fs::write(p.b.join("a.txt"), "first\r\n第三行\r\n").unwrap();
    fs::write(p.a.join("gone.txt"), "old\n").unwrap();
    fs::write(p.b.join("new.txt"), "新增\n").unwrap();
    fs::write(p.a.join("oldname"), "moved").unwrap();
    fs::write(p.b.join("newname"), "moved").unwrap();
    fs::write(p.b.join("binary"), [0, 1, 2]).unwrap();
    fs::write(p.b.join("gbk"), [0xd6, 0xd0]).unwrap();
    let out = run(&p.a, &p.b, Request::Patch { files: p.files() }).unwrap();
    assert!(out.patch.contains("+第三行\r\n"));
    assert!(out.patch.contains("No newline at end of file"));
    assert!(out.patch.contains("--- /dev/null\n+++ b/new.txt"));
    assert!(out.patch.contains("--- a/gone.txt\n+++ /dev/null"));
    assert!(out.patch.contains("rename from oldname\nrename to newname"));
    assert_eq!(out.skipped, ["binary", "gbk"]);
}

#[test]
fn crafted_relative_paths_and_overlapping_roots_are_rejected() {
    let p = Pair::new();
    fs::write(p.a.join("real"), "x").unwrap();
    let files = p.files();
    for bad in [
        "../other",
        "/abs",
        "a/b/../../real",
        "..\\file",
        "real:ads",
        "foo\nbar",
        ".deltapane-backup-bad/0.orig",
        ".DELTAPANE-BACKUP-bad/0.orig",
    ] {
        let mut rows = files.clone();
        rows[0].path = bad.into();
        assert!(p.sync(&rows, None).unwrap_err().contains("FOLDER_PATH"));
    }
    fs::create_dir(p.a.join("sub")).unwrap();
    assert_eq!(
        run(&p.a, &p.a.join("sub"), Request::Patch { files }).unwrap_err(),
        "FOLDER_OVERLAP"
    );
}

#[test]
#[cfg(unix)]
fn a_link_installed_after_preview_is_rejected_for_writes_and_backups() {
    use std::os::unix::fs::symlink;
    let p = Pair::new();
    let other = p._tmp.path().join("external");
    fs::create_dir(&other).unwrap();
    fs::create_dir(p.a.join("sub")).unwrap();
    fs::write(p.a.join("sub/file"), "source").unwrap();
    let files = p.files();
    let preview = p.sync(&files, None).unwrap();
    symlink(&other, p.b.join("sub")).unwrap();
    assert!(p
        .sync(&files, Some(preview.proof))
        .unwrap_err()
        .contains("FOLDER_LINK"));
    assert!(!other.join("file").exists());
    symlink(&other, p.b.join(".deltapane-backup-fake")).unwrap();
    fs::write(other.join("manifest.json"), "[]").unwrap();
    assert!(run(&p.a, &p.b, Request::Backups)
        .unwrap()
        .backups
        .is_empty());
}

#[test]
fn explicit_confirmation_alone_is_insufficient_and_locks_prevent_writes() {
    let p = Pair::new();
    fs::write(p.a.join("target"), "in").unwrap();
    fs::write(p.b.join("target"), "out").unwrap();
    let files = p.files();
    let call = Request::Sync {
        to_right: true,
        files: files.clone(),
        confirmed: true,
        proof: None,
    };
    assert_eq!(run(&p.a, &p.b, call).unwrap_err(), "FOLDER_PREVIEW");
    let held = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(p.b.join("target"))
        .unwrap();
    held.try_lock().unwrap();
    let error = p.sync(&files, None).unwrap_err();
    assert!(error.contains("FOLDER_LOCKED") || error.contains("FOLDER_CHANGED"));
    drop(held);
    assert_eq!(fs::read(p.b.join("target")).unwrap(), b"out");
}

#[test]
fn only_journaled_installs_are_recovered_even_if_next_file_has_matching_bytes() {
    let p = Pair::new();
    fs::write(p.a.join("a"), "new version").unwrap();
    fs::write(p.b.join("a"), "old version").unwrap();
    fs::write(p.a.join("b"), "indistinguishable").unwrap();
    let files = p.files();
    let plan = p.sync(&files, None).unwrap();
    let done = p.sync(&files, Some(plan.proof)).unwrap();
    let dir = done.backup.as_deref().unwrap();
    // Reproduce the on-disk state after an interrupted two-file plan.
    let unattempted = done.rows.iter().position(|x| x.path == "b").unwrap();
    fs::remove_file(PathBuf::from(dir).join(format!("{unattempted}.applied"))).unwrap();
    fs::write(p.b.join("b"), "external").unwrap();
    let undo = p.restore(dir, None).unwrap();
    assert_eq!(undo.rows.len(), 1);
    assert_eq!(undo.rows[0].path, "a");
    fs::write(p.b.join("b"), "indistinguishable").unwrap();
    p.restore(dir, Some(undo.proof)).unwrap();
    assert_eq!(fs::read(p.b.join("a")).unwrap(), b"old version");
    assert_eq!(fs::read(p.b.join("b")).unwrap(), b"indistinguishable");
    fs::write(p.b.join("a"), "new version").unwrap();
    assert_eq!(p.restore(dir, None).unwrap_err(), "FOLDER_RESTORED");
}
