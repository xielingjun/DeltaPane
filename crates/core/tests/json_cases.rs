use deltapane_core::json::compare;

#[test]
fn large_array_with_reordered_fields_and_one_value_change() {
    let mut left = Vec::new();
    let mut right = Vec::new();
    for row in 0..20_000 {
        let v = format!("记录 / {row}");
        left.push(format!(r#"{{"k":{row},"label":"{v}"}}"#));
        right.push(format!(
            r#"{{"label":"{v}","k":{}}}"#,
            if row == 16_789 { 0 } else { row }
        ));
    }
    let changes = compare(
        &format!("[{}]", left.join(",")),
        &format!("[{}]", right.join(",")),
    )
    .unwrap();
    assert_eq!(changes.len(), 1);
    assert_eq!(&changes[0].path, "/16789/k");
    assert_eq!(changes[0].left.as_deref(), Some("16789"));
}
#[test]
fn distinguish_empty_key_from_root_and_missing_from_null() {
    let changes = compare(r#"{"":null}"#, r#"{}"#).unwrap();
    assert_eq!(changes[0].path, "/");
    assert_eq!(changes[0].left.as_deref(), Some("null"));
    assert_eq!(changes[0].right, None);
    let changes = compare(r#"{}"#, r#"[]"#).unwrap();
    assert_eq!(changes[0].path, "");
}
#[test]
fn errors_do_not_rewrite_either_input() {
    for invalid in [
        "[0,]",
        r#""\uD800""#,
        r#"{"a":1,"\u0061":2}"#,
        "nul",
        "1e",
        "1.",
    ] {
        let text = invalid.to_string();
        assert!(compare(&text, "null").is_err(), "{text}");
        assert_eq!(invalid, text);
    }
    let deep = format!("{}0{}", "[".repeat(130), "]".repeat(130));
    assert!(compare(&deep, "0").unwrap_err().contains("128"));
}
