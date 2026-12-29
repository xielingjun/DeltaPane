use deltapane_core::directory::compare_cached;
use std::{
    fs,
    sync::atomic::{AtomicBool, Ordering},
};
#[test]
fn incremental_scan_reuses_only_unchanged_versions_and_cancellation_keeps_previous_index() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    for base in [&a, &b] {
        fs::write(base.path().join("unchanged"), "same").unwrap();
        fs::write(base.path().join("edit"), "before").unwrap();
    }
    let cancel = AtomicBool::new(false);
    let scan =
        |reuse: bool| compare_cached(a.path(), b.path(), &[], reuse, &cancel, |_| {}).unwrap();
    assert!(scan(false).iter().all(|row| row.reused == 0));
    let stop = compare_cached(a.path(), b.path(), &[], true, &cancel, |_| {
        cancel.store(true, Ordering::Relaxed)
    });
    assert_eq!(stop.unwrap_err(), "cancelled");
    cancel.store(false, Ordering::Relaxed);
    assert!(scan(true).iter().all(|row| row.reused == 2));
    fs::write(b.path().join("edit"), "after").unwrap();
    fs::write(a.path().join("new"), "added").unwrap();
    let changed = scan(true);
    assert_eq!(changed.len(), 3);
    assert_eq!(changed[0].status, "modified");
    assert_eq!(changed[0].reused, 1);
    assert_eq!(changed[1].status, "leftOnly");
    assert_eq!(changed[1].reused, 0);
    assert_eq!(changed[2].reused, 2);
    assert!(scan(false).iter().all(|row| row.reused == 0));
}
