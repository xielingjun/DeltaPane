use deltapane_core::{directory, files, json, text};
use std::{fs, sync::atomic::AtomicBool};
#[test]
fn inspect_preview_commit_rescan() {
    let root = tempfile::tempdir().unwrap();
    let left = root.path().join("本地");
    let right = root.path().join("远端");
    for dir in [&left, &right] {
        fs::create_dir(dir).unwrap();
    }
    let a = left.join("应用.json");
    let b = right.join("应用.json");
    fs::write(&a, "{\r\n  \"文本\":\"配置\",\r\n  \"port\":80\r\n}\r\n").unwrap();
    fs::write(&b, "{\r\n  \"文本\":\"配置\",\r\n  \"port\":81\r\n}\r\n").unwrap();
    let scan = || directory::compare(&left, &right, &[], &AtomicBool::new(false), |_| {}).unwrap();
    assert_eq!(scan()[0].status, "modified");
    let (l, r) = (files::read(&a).unwrap(), files::read(&b).unwrap());
    assert_eq!(json::compare(&l.text, &r.text).unwrap()[0].path, "/port");
    let d = text::compare(&l.text, &r.text, Default::default());
    assert_eq!(d.hunks.len(), 1);
    let preview = text::merge(&l.text, &r.text, Default::default(), 0, true).unwrap();
    assert_eq!(preview, l.text);
    assert_eq!(fs::read_to_string(&b).unwrap(), r.text);
    let result = files::save(&b, &preview, &r.encoding, Some(&r.hash)).unwrap();
    assert_eq!(result.hash, l.hash);
    assert_eq!(scan()[0].status, "same");
    assert!(files::save(&b, &r.text, &r.encoding, Some(&r.hash)).is_err());
    assert_eq!(fs::read(&a).unwrap(), fs::read(&b).unwrap());
}
