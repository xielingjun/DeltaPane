use deltapane_core::{
    directory::{compare_cached, Entry},
    folder_ops::{run, Management, Request, Response, Selection},
};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};

struct Pair {
    _dir: tempfile::TempDir,
    left: PathBuf,
    right: PathBuf,
}
impl Pair {
    fn new(names: &[&str]) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let left = dir.path().join("left");
        let right = dir.path().join("right");
        for (p, value) in [(&left, "new"), (&right, "old")] {
            fs::create_dir(p).unwrap();
            for n in names {
                fs::write(p.join(n), value).unwrap();
            }
        }
        Self {
            _dir: dir,
            left,
            right,
        }
    }
    fn scan(&self, incremental: bool) -> Vec<Entry> {
        compare_cached(
            &self.left,
            &self.right,
            &[],
            incremental,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap()
    }
    fn run(&self, r: Request) -> Result<Response, String> {
        run(&self.left, &self.right, r)
    }
    fn sync(&self, modes: bool, proof: Option<String>) -> Result<Response, String> {
        let files = self
            .scan(false)
            .into_iter()
            .map(|r| Selection {
                path: r.path,
                left_hash: r.left_hash,
                right_hash: r.right_hash,
                right_path: r.right_path,
            })
            .collect();
        let confirmed = proof.is_some();
        self.run(if modes {
            Request::SyncModes {
                to_right: true,
                files,
                confirmed,
                proof,
            }
        } else {
            Request::Sync {
                to_right: true,
                files,
                confirmed,
                proof,
            }
        })
    }
    fn create(&self, modes: bool) -> String {
        let plan = self.sync(modes, None).unwrap();
        self.sync(modes, Some(plan.proof)).unwrap().backup.unwrap()
    }
    fn inspect(&self, backup: &str) -> Response {
        self.run(Request::Inspect {
            to_right: true,
            backup: backup.into(),
        })
        .unwrap()
    }
    fn recover(
        &self,
        backup: &str,
        names: &[&str],
        proof: Option<String>,
    ) -> Result<Response, String> {
        self.run(Request::Recover {
            to_right: true,
            backup: backup.into(),
            selected: names.iter().map(|s| s.to_string()).collect(),
            confirmed: proof.is_some(),
            proof,
        })
    }
    fn manage(
        &self,
        backup: &str,
        operation: Management,
        proof: Option<String>,
    ) -> Result<Response, String> {
        self.run(Request::Manage {
            to_right: true,
            backup: backup.into(),
            operation,
            confirmed: proof.is_some(),
            proof,
        })
    }
    fn commit(&self, backup: &str, operation: Management) -> String {
        let plan = self.manage(backup, operation, None).unwrap();
        self.manage(backup, operation, Some(plan.proof))
            .unwrap()
            .target
    }
}

#[test]
fn interrupted_batch_classifies_evidence_and_recovers_only_selected_files() {
    let p = Pair::new(&["a", "b", "c", "d", "e", "f", "g"]);
    let backup = p.create(false);
    let dir = Path::new(&backup);
    fs::remove_file(dir.join("1.applied")).unwrap();
    fs::remove_file(dir.join("2.applied")).unwrap();
    fs::write(p.right.join("c"), "old").unwrap();
    fs::write(p.right.join("d"), "local").unwrap();
    fs::write(dir.join("4.orig"), "broken").unwrap();
    fs::write(p.right.join("f"), "old").unwrap();
    let states = |p: &Pair| {
        p.inspect(&backup)
            .inspection
            .into_iter()
            .map(|i| i.state)
            .collect::<Vec<_>>()
    };
    assert_eq!(
        states(&p),
        ["ready", "missing", "planned", "conflict", "damaged", "original", "ready"]
    );
    for name in ["b", "c", "d", "e", "f"] {
        assert!(p.recover(&backup, &[name], None).is_err());
    }
    let preview = p.recover(&backup, &["a"], None).unwrap();
    assert!(p
        .recover(&backup, &["g"], Some(preview.proof.clone()))
        .is_err());
    assert!(p
        .recover(&backup, &["a", "g"], Some(preview.proof.clone()))
        .is_err());
    p.recover(&backup, &["a"], Some(preview.proof)).unwrap();
    assert_eq!(states(&p)[0], "restored");
    assert_eq!(fs::read(p.right.join("a")).unwrap(), b"old");
    assert_eq!(fs::read(p.right.join("b")).unwrap(), b"new");
    assert_eq!(fs::read(p.right.join("d")).unwrap(), b"local");
    assert_eq!(fs::read(p.right.join("g")).unwrap(), b"new");
    fs::write(p.right.join("a"), "new").unwrap();
    assert_eq!(states(&p)[0], "conflict");
    assert!(p.recover(&backup, &["a"], None).is_err());
    let plan = p.recover(&backup, &["g"], None).unwrap();
    fs::remove_file(dir.join("6.applied")).unwrap();
    assert!(p.recover(&backup, &["g"], Some(plan.proof)).is_err());
    assert_eq!(fs::read(p.right.join("g")).unwrap(), b"new");
}

#[test]
fn archived_backups_are_reversible_checked_and_non_destructive() {
    use Management::*;
    let p = Pair::new(&["文件"]);
    let backup = p.create(false);
    let before = p.run(Request::Backups).unwrap().backups.remove(0);
    assert!(before.bytes > 32 && before.valid && before.count == 1 && !before.archived);
    let original = Path::new(&backup);
    let plan = p.manage(&backup, Archive, None).unwrap();
    assert!(original.is_dir() && !Path::new(&plan.target).exists());
    p.commit(&backup, Protect);
    assert_eq!(
        p.manage(&backup, Archive, Some(plan.proof)).unwrap_err(),
        "FOLDER_PROTECTED"
    );
    assert!(p.run(Request::Backups).unwrap().backups[0].protected);
    p.commit(&backup, Unprotect);
    let plan = p.manage(&backup, Archive, None).unwrap();
    assert!(p
        .manage(&backup, Protect, Some(plan.proof.clone()))
        .is_err());
    fs::create_dir(&plan.target).unwrap();
    assert!(p
        .manage(&backup, Archive, Some(plan.proof.clone()))
        .is_err());
    fs::remove_dir(&plan.target).unwrap();
    fs::write(original.join("important"), "leave alone").unwrap();
    assert_eq!(
        p.manage(&backup, Archive, Some(plan.proof)).unwrap_err(),
        "FOLDER_EXTRA"
    );
    assert_eq!(
        fs::read(original.join("important")).unwrap(),
        b"leave alone"
    );
    fs::remove_file(original.join("important")).unwrap();
    let archived = p.commit(&backup, Archive);
    assert!(Path::new(&archived).is_dir() && !original.exists());
    assert!(p.run(Request::Backups).unwrap().backups[0].archived);
    assert_eq!(p.scan(false).len(), 1);
    assert_eq!(p.commit(&archived, Unarchive), backup);
    assert_eq!(fs::read(original.join("0.orig")).unwrap(), b"old");
    assert_eq!(fs::read(p.right.join("文件")).unwrap(), b"new");
    fs::write(original.join("0.applied"), "forged").unwrap();
    assert!(p.manage(&backup, Archive, None).is_err());
}

#[test]
fn old_receipts_remain_readable_and_recoverable_without_modes() {
    let p = Pair::new(&["a"]);
    let dir = p.right.join(".deltapane-backup-aC14Zt");
    fs::create_dir(&dir).unwrap();
    fs::write(p.right.join("a"), "new").unwrap();
    fs::write(dir.join("0.orig"), "old").unwrap();
    let row = format!(
        r#"{{"path":"a","before":"{}","after":"{}"}}"#,
        blake3::hash(b"old"),
        blake3::hash(b"new")
    );
    fs::write(dir.join("manifest.json"), format!("[{row}]")).unwrap();
    fs::write(
        dir.join("0.applied"),
        blake3::hash(row.as_bytes()).as_bytes(),
    )
    .unwrap();
    let backup = dir.canonicalize().unwrap();
    let path = backup.to_str().unwrap();
    assert_eq!(p.inspect(path).inspection[0].state, "ready");
    let plan = p.recover(path, &["a"], None).unwrap();
    p.recover(path, &["a"], Some(plan.proof)).unwrap();
    assert_eq!(fs::read(p.right.join("a")).unwrap(), b"old");
    assert_eq!(p.inspect(path).inspection[0].state, "restored");
}

#[test]
#[cfg(unix)]
fn permissions_are_opt_in_change_sensitive_and_rollback_preserves_identity() {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};
    let p = Pair::new(&["run"]);
    let left = p.left.join("run");
    let right = p.right.join("run");
    let chmod = |p: &Path, m| fs::set_permissions(p, fs::Permissions::from_mode(m)).unwrap();
    let mode = || fs::metadata(&right).unwrap().mode() & 0o777;
    let inode = || fs::metadata(&right).unwrap().ino();
    chmod(&left, 0o750);
    chmod(&right, 0o600);
    let backup = p.create(false);
    assert_eq!(mode(), 0o600);
    let scan = p.scan(true);
    assert_eq!(scan[0].status, "permissions");
    assert_eq!(
        (scan[0].left_mode, scan[0].right_mode),
        (Some(0o750), Some(0o600))
    );
    assert_eq!(p.sync(false, None).unwrap_err(), "FOLDER_EMPTY");
    let plan = p.sync(true, None).unwrap();
    chmod(&left, 0o700);
    assert_eq!(
        p.sync(true, Some(plan.proof)).unwrap_err(),
        "FOLDER_PREVIEW"
    );
    assert_eq!(mode(), 0o600);
    let old_inode = inode();
    let permission_only = p.create(true);
    assert_eq!((mode(), inode()), (0o700, old_inode));
    assert_eq!(p.inspect(&backup).inspection[0].state, "conflict");
    let undo = p.recover(&permission_only, &["run"], None).unwrap();
    chmod(&right, 0o740);
    assert!(p
        .recover(&permission_only, &["run"], Some(undo.proof.clone()))
        .is_err());
    assert_eq!(mode(), 0o740);
    chmod(&right, 0o700);
    p.recover(&permission_only, &["run"], Some(undo.proof))
        .unwrap();
    assert_eq!((mode(), inode()), (0o600, old_inode));
    assert_eq!(p.inspect(&backup).inspection[0].state, "ready");
    chmod(&left, 0o444);
    assert!(p.sync(true, None).unwrap_err().starts_with("FOLDER_MODE"));
}

#[test]
#[cfg(unix)]
fn archive_refuses_links_extra_nodes_and_corrupt_payloads() {
    use std::os::unix::fs::symlink;
    let p = Pair::new(&["a"]);
    let backup = p.create(false);
    let file = Path::new(&backup).join("0.orig");
    let original = p.left.join("a");
    fs::write(&original, "old").unwrap();
    let plan = p.manage(&backup, Management::Archive, None).unwrap();
    fs::remove_file(&file).unwrap();
    symlink(&original, &file).unwrap();
    assert!(p
        .manage(&backup, Management::Archive, Some(plan.proof.clone()))
        .is_err());
    fs::remove_file(&file).unwrap();
    fs::hard_link(&original, &file).unwrap();
    assert!(p
        .manage(&backup, Management::Archive, Some(plan.proof.clone()))
        .is_err());
    fs::remove_file(&file).unwrap();
    fs::write(&file, "bad").unwrap();
    assert!(p
        .manage(&backup, Management::Archive, Some(plan.proof))
        .is_err());
    assert_eq!(fs::read(original).unwrap(), b"old");
    assert_eq!(fs::read(p.right.join("a")).unwrap(), b"new");
}

#[test]
fn legacy_protected_archive_can_be_reopened() {
    let p = Pair::new(&["file"]);
    let backup = p.create(false);
    let legacy = p.right.join(".diffforge-backup-archive-old123");
    fs::rename(backup, &legacy).unwrap();
    fs::write(legacy.join("protected"), b"DiffForge protected backup v1\n").unwrap();
    let item = p.run(Request::Backups).unwrap().backups.remove(0);
    assert!(item.valid && item.archived && item.protected);
    p.commit(&item.path, Management::Unprotect);
    let active = p.commit(&item.path, Management::Unarchive);
    assert!(Path::new(&active).ends_with(".deltapane-backup-old123"));
    assert_eq!(p.inspect(&active).inspection.len(), 1);
}
