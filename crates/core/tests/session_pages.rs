use deltapane_core::{
    files,
    session::{probe, Pool, Request},
};
use serde_json::{json, Value};
use std::{fs, path::Path};

fn run(pool: &Pool, req: Value) -> Result<Value, String> {
    let request: Request = serde_json::from_value(req).unwrap();
    pool.execute(request, |p| Ok(p.to_owned()))
}

fn open(pool: &Pool, a: &Path, b: &Path) -> Value {
    run(
        pool,
        json!({"op":"open","paths":[a,b],"encodings":["auto","auto"]}),
    )
    .unwrap()
}

fn page(pool: &Pool, id: u64, start: u64, count: u64, hex: bool) -> Value {
    run(
        pool,
        json!({"op":"page","id":id,"start":start,"count":count,"hex":hex}),
    )
    .unwrap()
}

fn find(pool: &Pool, id: u64, mut start: u64, reverse: bool, hex: bool) -> Option<u64> {
    loop {
        let result = run(
            pool,
            json!({"op":"find","id":id,"start":start,"reverse":reverse,"hex":hex}),
        )
        .unwrap();
        if let Some(next) = result["next"].as_u64() {
            assert_ne!(start, next);
            start = next;
        } else {
            return result["row"].as_u64();
        }
    }
}

#[test]
fn reload_manual_codecs_refuse_lossy_edits_and_keep_bom() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("文字");
    let text = "服务🌳\r\n123";
    for (label, le) in [("UTF-16LE", true), ("UTF-16BE", false)] {
        for bom in [false, true] {
            let bytes: Vec<u8> = bom
                .then_some(0xfeff)
                .into_iter()
                .chain(text.encode_utf16())
                .flat_map(|u| if le { u.to_le_bytes() } else { u.to_be_bytes() })
                .collect();
            fs::write(&path, &bytes).unwrap();
            let doc = files::read_with_encoding(&path, label).unwrap();
            assert_eq!(doc.text, text);
            assert_eq!(doc.encoding.contains("no BOM"), !bom);
            files::save(&path, text, &doc.encoding, Some(&doc.hash)).unwrap();
            assert_eq!(fs::read(&path).unwrap(), bytes);
        }
    }
    fs::write(&path, b"\xd6\xd0\xce\xc4").unwrap();
    assert_eq!(
        files::read_with_encoding(&path, "GB18030").unwrap().text,
        "中文"
    );
    assert_eq!(
        files::read_with_encoding(&path, "UTF-8").unwrap_err(),
        "FILE_DECODE"
    );
    assert_eq!(
        files::read_with_encoding(&path, "other").unwrap_err(),
        "FILE_DECODE"
    );
    fs::write(&path, b"\xef\xbb\xbfAB").unwrap();
    assert_eq!(
        files::read_with_encoding(&path, "UTF-8").unwrap().encoding,
        "UTF-8 BOM"
    );
    fs::write(&path, b"A\0B").unwrap();
    assert!(files::read_with_encoding(&path, "UTF-8").is_err());
}

#[test]
fn seek_and_compare_mixed_lines_empty_and_trailing_newlines() {
    let dir = tempfile::tempdir().unwrap();
    let (a, b) = (dir.path().join("A"), dir.path().join("B"));
    fs::write(&a, "1\r\n中\r\n\r3\n4\r").unwrap();
    fs::write(&b, "1\r\n中\n\r3\n4\r6").unwrap();
    let p = Pool::default();
    let s = open(&p, &a, &b);
    assert_eq!(s["files"][0]["lines"], 5);
    let rows = page(&p, 1, 0, 12, false);
    assert_eq!(rows.as_array().unwrap().len(), 6);
    assert_eq!(rows[1]["changed"], true);
    assert_eq!(rows[2]["left"]["text"], "");
    assert_eq!(rows[2]["left"]["eol"], "CR");
    assert_eq!(rows[5]["left"], Value::Null);
    assert_eq!(find(&p, 1, 0, false, false), Some(1));
    assert_eq!(find(&p, 1, 5, true, false), Some(5));
    assert_eq!(find(&p, 1, 4, true, false), Some(1));
    fs::write(&a, "").unwrap();
    fs::write(&b, "").unwrap();
    let s = open(&p, &a, &b);
    assert_eq!(s["files"][0]["lines"], 0);
    assert_eq!(page(&p, 2, 0, 1, false), json!([]));
    assert_eq!(find(&p, 2, 0, false, true), None);
}

#[test]
fn sparse_index_late_difference_and_replaced_snapshot() {
    let dir = tempfile::tempdir().unwrap();
    let (a, b) = (dir.path().join("A"), dir.path().join("B"));
    let body = "甲乙丙丁 hello\r\n".repeat(230_000);
    fs::write(&a, format!("{body}foo")).unwrap();
    fs::write(&b, format!("{body}bar")).unwrap();
    assert!(!probe(&a).unwrap().paged);
    let p = Pool::default();
    let mut s = open(&p, &a, &b);
    assert_eq!(s["ready"], false);
    assert!(s["files"][0]["rows"].as_u64().unwrap() < 4000);
    assert_eq!(page(&p, 1, 0, 3, false)[1]["right"]["line"], 2);
    while s["ready"] != true {
        s = run(&p, json!({"op":"index","id":1})).unwrap();
    }
    assert_eq!(s["files"][0]["lines"], 230001);
    assert!(s["files"][0]["anchors"].as_u64().unwrap() < 500);
    assert_eq!(find(&p, 1, 0, false, false), Some(230000));
    assert_eq!(find(&p, 1, 229999, true, false), None);
    assert_eq!(
        run(
            &p,
            json!({"op":"locate","id":1,"side":0,"pos":220000,"byLine":true})
        )
        .unwrap(),
        220000
    );
    assert_eq!(page(&p, 1, 230000, 10, false)[0]["right"]["text"], "bar");
    fs::write(&a, b"bad").unwrap();
    assert_eq!(
        run(
            &p,
            json!({"op":"page","id":1,"start":0,"count":1,"hex":true})
        )
        .unwrap_err(),
        "FILE_CHANGED"
    );
    run(&p, json!({"op":"close","id":1})).unwrap();
    assert_eq!(
        run(&p, json!({"op":"index","id":1})).unwrap_err(),
        "SESSION_CLOSED"
    );
}

#[test]
fn long_single_line_utf8_gb18030_and_utf16_segments_preserve_characters() {
    let dir = tempfile::tempdir().unwrap();
    let a = dir.path().join("长行");
    let p = Pool::default();
    let text = format!("{}{}\r\n尾", "a".repeat(1023), "🌙汉ab".repeat(75000));
    for (idx, bytes) in [
        text.as_bytes().to_vec(),
        encoding_rs::GB18030.encode(&text).0.into_owned(),
        std::iter::once(0xfeff)
            .chain(text.encode_utf16())
            .flat_map(u16::to_be_bytes)
            .collect(),
    ]
    .into_iter()
    .enumerate()
    {
        fs::write(&a, &bytes).unwrap();
        assert!(probe(&a).unwrap().paged);
        let id = idx as u64 + 1;
        let mut s = open(&p, &a, &a);
        while s["ready"] != true {
            s = run(&p, json!({"op":"index","id":id})).unwrap();
        }
        let rows = s["files"][0]["rows"].as_u64().unwrap();
        assert_eq!(s["files"][1]["lines"], 2);
        assert_eq!(
            run(
                &p,
                json!({"op":"locate","id":id,"side":0,"pos":1,"byLine":true})
            )
            .unwrap(),
            rows - 1
        );
        let pos = run(
            &p,
            json!({"op":"locate","id":id,"side":0,"pos":100000,"byLine":false}),
        )
        .unwrap()
        .as_u64()
        .unwrap();
        let target = page(&p, id, pos, 2, false);
        assert!(target[0]["left"]["offset"].as_u64().unwrap() <= 100000);
        assert!(target[1]["left"]["offset"].as_u64().unwrap() > 100000);
        assert_eq!(find(&p, id, 0, false, false), None);
        let mut output = String::new();
        for start in (0..rows).step_by(60) {
            let data = page(&p, id, start, 60, false);
            for row in data.as_array().unwrap() {
                let cell = &row["left"];
                output.push_str(cell["text"].as_str().unwrap());
                if cell["eol"] == "CRLF" {
                    output.push_str("\r\n");
                }
            }
        }
        assert_eq!(output.len(), text.len());
        assert_eq!(output, text);
    }
}

#[test]
fn binary_direct_seek_compares_tail_and_rejects_invalid_requests() {
    let dir = tempfile::tempdir().unwrap();
    let (a, b) = (dir.path().join("A"), dir.path().join("B"));
    let mut bytes = vec![0; 2 * 1024 * 1024 + 17];
    fs::write(&a, &bytes).unwrap();
    *bytes.last_mut().unwrap() = 0xfe;
    fs::write(&b, bytes).unwrap();
    let p = Pool::default();
    let s = open(&p, &a, &b);
    assert!(probe(&a).unwrap().binary);
    assert_eq!(s["binary"], true);
    assert_eq!(find(&p, 1, 0, false, true), Some(131073));
    let row = page(&p, 1, 131073, 1, true);
    assert_eq!(row[0]["left"]["bytes"], json!([0]));
    assert_eq!(row[0]["right"]["bytes"], json!([254]));
    assert_eq!(find(&p, 1, 131072, true, true), None);
    assert_eq!(
        run(
            &p,
            json!({"op":"page","start":0,"id":1,"count":129,"hex":true})
        )
        .unwrap_err(),
        "SESSION_LIMIT"
    );
    assert!(run(
        &p,
        json!({"op":"page","start":0,"id":1,"count":1,"hex":false})
    )
    .is_err());
    assert!(run(
        &p,
        json!({"op":"locate","id":1,"side":2,"pos":0,"byLine":true})
    )
    .is_err());
}

#[test]
fn page_limits_open_handles_and_keeps_raw_file_on_decode_errors() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("invalid");
    fs::write(&path, b"ok\n\xff").unwrap();
    let p = Pool::default();
    for _ in 0..9 {
        run(
            &p,
            json!({"op":"open","paths":[path,""],"encodings":["UTF-8","auto"]}),
        )
        .unwrap();
    }
    assert_eq!(
        run(&p, json!({"op":"index","id":1})).unwrap_err(),
        "SESSION_CLOSED"
    );
    assert_eq!(
        run(
            &p,
            json!({"op":"page","id":9,"start":0,"count":2,"hex":false})
        )
        .unwrap_err(),
        "FILE_DECODE"
    );
    assert_eq!(
        page(&p, 9, 0, 1, true)[0]["left"]["bytes"],
        json!([111, 107, 10, 255])
    );
}

#[cfg(unix)]
#[test]
fn never_follow_symlinks_or_accept_directories() {
    use std::os::unix::fs::symlink;
    let dir = tempfile::tempdir().unwrap();
    let original = dir.path().join("original");
    fs::write(&original, "").unwrap();
    let link = dir.path().join("link");
    symlink(&original, &link).unwrap();
    assert_eq!(probe(&link).unwrap_err(), "FILE_LINK");
    let p = Pool::default();
    assert_eq!(
        run(
            &p,
            json!({"op":"open","paths":[link,""],"encodings":["auto","auto"]})
        )
        .unwrap_err(),
        "FILE_LINK"
    );
    assert_eq!(probe(dir.path()).unwrap_err(), "FILE_TYPE");
}
