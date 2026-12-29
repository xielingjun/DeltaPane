use deltapane_core::files::{fingerprint, read, save};
use std::fs;
use tempfile::tempdir;

#[test]
fn preserves_each_encoding_including_mixed_newlines() {
    let dir = tempdir().unwrap();
    let text = "合并配置\r\n文件 α\r明天\n𠮷";
    let gb18030 = encoding_rs::GB18030.encode(text);
    assert!(!gb18030.2);
    let examples = [
        (text.as_bytes().to_vec(), "UTF-8"),
        (
            [b"\xef\xbb\xbf".as_slice(), text.as_bytes()].concat(),
            "UTF-8 BOM",
        ),
        (
            format!("\u{feff}{text}")
                .encode_utf16()
                .flat_map(u16::to_le_bytes)
                .collect(),
            "UTF-16LE",
        ),
        (
            format!("\u{feff}{text}")
                .encode_utf16()
                .flat_map(u16::to_be_bytes)
                .collect(),
            "UTF-16BE",
        ),
        (gb18030.0.into_owned(), "GB18030"),
    ];
    for (index, (bytes, name)) in examples.iter().enumerate() {
        let path = dir.path().join(format!("源文件 {index}.txt"));
        fs::write(&path, bytes).unwrap();
        let doc = read(&path).unwrap();
        assert_eq!(doc.path, path.to_str().unwrap());
        assert_eq!(doc.encoding, *name);
        assert_eq!(doc.text, text);
        assert_eq!(doc.hash, fingerprint(&path).unwrap());
        assert_eq!(doc.size, bytes.len() as u64);
        assert!(!doc.binary);
        let saved = save(&path, text, name, Some(&doc.hash)).unwrap();
        assert_eq!(saved.hash, doc.hash);
        assert_eq!(fs::read(&path).unwrap(), *bytes);
    }
}

#[test]
fn reads_known_gbk_and_resaves_after_edit() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("gbk");
    fs::write(&path, b"\xd6\xd0\xce\xc4").unwrap();
    let doc = read(&path).unwrap();
    assert_eq!(doc.text, "中文");
    let updated = save(&path, "中文\n", &doc.encoding, Some(&doc.hash)).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"\xd6\xd0\xce\xc4\n");
    assert_eq!(updated.hash, fingerprint(&path).unwrap());
}

#[test]
fn zero_bytes_and_bom_only_are_empty_documents() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("empty");
    for bytes in [b"".as_slice(), b"\xff\xfe", b"\xfe\xff", b"\xef\xbb\xbf"] {
        fs::write(&path, bytes).unwrap();
        let doc = read(&path).unwrap();
        assert_eq!(doc.text, "");
        assert!(!doc.binary);
        save(&path, "", &doc.encoding, Some(&doc.hash)).unwrap();
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }
}

#[test]
fn malformed_input_and_binary_have_an_exact_hash_without_lossy_text() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("image");
    for bytes in [
        b"\xff\xfe\x61".as_slice(),
        b"\xef\xbb\xbf\xff",
        b"\xfe\xff\xd8\x00",
        b"hello\x00world",
        b"\xff\xfe\x00\x00",
        b"\x89PNG\r\n\x1a\n",
        b"\x81",
    ] {
        fs::write(&path, bytes).unwrap();
        let doc = read(&path).unwrap();
        assert!(doc.binary);
        assert_eq!(doc.encoding, "binary");
        assert!(doc.text.is_empty());
        assert_eq!(doc.hash, blake3::hash(bytes).to_hex().as_str());
        assert_eq!(doc.size, bytes.len() as u64);
    }
    let mut bytes = vec![b'A'; 3 * 65536 + 7];
    bytes[65536 * 2 + 2] = 0;
    fs::write(&path, &bytes).unwrap();
    let doc = read(&path).unwrap();
    assert!(doc.binary);
    assert_eq!(doc.hash, blake3::hash(&bytes).to_hex().as_str());
}

#[test]
fn guarded_create_and_replace_leave_only_target() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("result.txt");
    assert_eq!(fingerprint(&path).unwrap_err(), "FILE_MISSING");
    let doc = save(&path, "before", "UTF-8", None).unwrap();
    assert_eq!(
        save(&path, "unsafe", "UTF-8", None).unwrap_err(),
        "FILE_EXISTS"
    );
    assert_eq!(fs::read_to_string(&path).unwrap(), "before");
    fs::write(&path, "after!").unwrap(); // Same size, different content.
    assert_eq!(
        save(&path, "unsafe", "UTF-8", Some(&doc.hash)).unwrap_err(),
        "FILE_CHANGED"
    );
    assert_eq!(fs::read_to_string(&path).unwrap(), "after!");
    let current = fingerprint(&path).unwrap();
    assert_eq!(
        save(&path, "unsafe", "binary", Some(&current)).unwrap_err(),
        "FILE_ENCODING"
    );
    assert_eq!(
        save(&path, "un\0safe", "UTF-8", Some(&current)).unwrap_err(),
        "FILE_BINARY"
    );
    assert_eq!(fs::read_to_string(&path).unwrap(), "after!");
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    fs::remove_file(&path).unwrap();
    assert_eq!(
        save(&path, "unsafe", "UTF-8", Some(&current)).unwrap_err(),
        "FILE_CHANGED"
    );
    assert!(fs::read_dir(dir.path()).unwrap().next().is_none());
}

#[test]
fn guarded_replace_keeps_open_readers_on_the_original_file() {
    use std::io::Read;

    let dir = tempdir().unwrap();
    let path = dir.path().join("shared.txt");
    let initial = save(&path, "before", "UTF-8", None).unwrap();
    let mut reader = fs::File::open(&path).unwrap();
    let updated = save(&path, "after!", "UTF-8", Some(&initial.hash)).unwrap();
    let mut previous = String::new();
    reader.read_to_string(&mut previous).unwrap();
    assert_eq!(previous, "before");
    assert_eq!(fs::read_to_string(&path).unwrap(), "after!");
    assert_eq!(updated.path, path.to_str().unwrap());
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_TEMPORARY: u32 = 0x100;
        let attrs = fs::metadata(&path).unwrap().file_attributes();
        assert_eq!(attrs & FILE_ATTRIBUTE_TEMPORARY, 0);
    }
}

#[test]
fn rejects_directory_and_busy_destination() {
    let dir = tempdir().unwrap();
    assert_eq!(read(dir.path()).unwrap_err(), "FILE_TYPE");
    let path = dir.path().join("locked");
    let doc = save(&path, "unchanged", "UTF-8", None).unwrap();
    let handle = fs::File::options()
        .read(true)
        .write(true)
        .open(&path)
        .unwrap();
    handle.try_lock().unwrap();
    assert_eq!(
        save(&path, "unsafe", "UTF-8", Some(&doc.hash)).unwrap_err(),
        "FILE_CHANGED"
    );
    drop(handle);
    assert_eq!(fs::read_to_string(&path).unwrap(), "unchanged");
}

#[cfg(unix)]
#[test]
fn rejects_links_and_preserves_permission_bits() {
    use std::os::unix::fs::{symlink, PermissionsExt};
    let dir = tempdir().unwrap();
    let target = dir.path().join("tool");
    let link = dir.path().join("link");
    symlink(&target, &link).unwrap();
    assert_eq!(fingerprint(&link).unwrap_err(), "FILE_LINK");
    assert!(save(&link, "unsafe", "UTF-8", None).is_err());
    assert!(!target.exists());
    let doc = save(&target, "source", "UTF-8", None).unwrap();
    assert_eq!(read(&link).unwrap_err(), "FILE_LINK");
    assert_eq!(
        save(&link, "unsafe", "UTF-8", Some(&doc.hash)).unwrap_err(),
        "FILE_LINK"
    );
    assert_eq!(fs::read_to_string(&target).unwrap(), "source");
    fs::set_permissions(&target, fs::Permissions::from_mode(0o751)).unwrap();
    let changed = save(&target, "edited", "UTF-8", Some(&doc.hash)).unwrap();
    assert_eq!(
        fs::metadata(&target).unwrap().permissions().mode() & 0o777,
        0o751
    );
    fs::set_permissions(&target, fs::Permissions::from_mode(0o444)).unwrap();
    assert_eq!(
        save(&target, "unsafe", "UTF-8", Some(&changed.hash)).unwrap_err(),
        "FILE_READ_ONLY"
    );
    assert_eq!(fs::read_to_string(&target).unwrap(), "edited");
}

#[test]
fn competing_creates_or_saves_cannot_both_win() {
    use std::sync::Barrier;
    use std::thread;

    let dir = tempdir().unwrap();
    let path = dir.path().join("shared");
    for expected in [false, true] {
        let original = expected.then(|| fingerprint(&path).unwrap());
        let first = if expected { "alpha" } else { "A" };
        let second = if expected { "beta" } else { "B" };
        let ready = Barrier::new(2);
        let compete = |value: &str| {
            ready.wait();
            save(&path, value, "UTF-8", original.as_deref())
        };
        thread::scope(|scope| {
            let one = scope.spawn(|| compete(first));
            let two = scope.spawn(|| compete(second));
            let one = one.join().unwrap();
            let two = two.join().unwrap();
            assert_ne!(one.is_ok(), two.is_ok());
            let saved = one.or(two).unwrap();
            assert_eq!(fs::read_to_string(&path).unwrap(), saved.text);
        });
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
