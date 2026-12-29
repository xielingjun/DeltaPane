use deltapane_core::json::{compare, compare_keyed, preview_merge};

#[test]
fn edit_one_leaf_preserves_other_fields_and_raw_numbers() {
    let left = r#"{"a/b~":{"金额":900719925474099312345.600001e88,"other":"\u4e2d"}}"#;
    let right = "{\r\n  \"a/b~\": { \"other\": \"右侧\", \"金额\": 0 }\r\n}\r\n";
    let rows = compare(left, right).unwrap();
    let i = rows.iter().position(|r| r.path == "/a~1b~0/金额").unwrap();
    let after = preview_merge(left, right, None, i, true).unwrap();
    assert_eq!(
        after,
        right.replace(": 0", ": 900719925474099312345.600001e88")
    );
    assert_eq!(
        preview_merge(left, right, None, i, false).unwrap(),
        left.replace("900719925474099312345.600001e88", "0")
    );
    assert_eq!(compare(left, &after).unwrap().len(), 1);
}

#[test]
fn escaped_object_member_insertion_and_deletion_are_reversible() {
    let left = r#"{"a":1,"\u4e2d\u6587" : {"k":"\u0061"},"z":3}"#;
    let right = "{\r\n  \"z\": 3,\r\n  \"a\": 1\r\n}\r\n";
    let applied = preview_merge(left, right, None, 0, true).unwrap();
    assert_eq!(
        applied,
        right.replace(
            "1\r\n}",
            "1,\r\n  \"\\u4e2d\\u6587\" : {\"k\":\"\\u0061\"}\r\n}"
        )
    );
    assert!(compare(left, &applied).unwrap().is_empty());
    assert_eq!(
        preview_merge(left, right, None, 0, false).unwrap(),
        r#"{"a":1,"z":3}"#
    );
    for (full, empty) in [
        (r#"{"a":null,"b":false}"#, r#"{"b":false}"#),
        (r#"{"b":false,"":null}"#, r#"{"b":false}"#),
        (r#"{"":null}"#, r#"{}"#),
        (r#"{"\u002f~":0}"#, "{\n}"),
        ("[0,1]", "[0]"),
        ("[false]", "[]"),
    ] {
        let plus = preview_merge(full, empty, None, 0, true).unwrap();
        let minus = preview_merge(full, empty, None, 0, false).unwrap();
        assert!(compare(full, &plus).unwrap().is_empty());
        assert!(compare(empty, &minus).unwrap().is_empty());
    }
}

#[test]
fn roots_indices_and_invalid_inputs() {
    assert_eq!(
        preview_merge("0", " \n[]\r\n", None, 0, true).unwrap(),
        " \n0\r\n"
    );
    assert_eq!(
        preview_merge("0", "\n[1]\r\n", None, 0, false).unwrap(),
        "[1]"
    );
    assert_eq!(
        preview_merge("[1,2,3]", "[]", None, 2, true).unwrap(),
        "[3]"
    );
    assert_eq!(
        compare("[1,2,3]", "[]").unwrap()[2].right_path.as_deref(),
        Some("/0")
    );
    assert!(preview_merge("1", "2", None, 1, true).is_err());
    assert!(preview_merge("[1,]", "2", None, 0, true).is_err());
    assert!(preview_merge("null", r#"{"n":1,"n":2}"#, None, 0, true).is_err());
}

#[test]
fn move_and_modify_are_independent_in_either_direction() {
    let l = r#"[{"id":"a","v":111},{"id":"b","v":2},{"id":"c","v":3}]"#;
    let r = r#"[ {"id":"b","v":2}, {"id":"c","v":3}, {"id":"a","v":999} ]"#;
    let k = Some("id");
    let rows = compare_keyed(l, r, k).unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].kind, "moved");
    assert_eq!(rows[0].identity.as_deref(), Some("id=\"a\""));
    assert_eq!(rows[0].left_path.as_deref(), Some("/0"));
    assert_eq!(rows[0].right_path.as_deref(), Some("/2"));
    assert_eq!(rows[0].move_left_to.as_deref(), Some("/2"));
    assert_eq!(rows[0].move_right_to.as_deref(), Some("/0"));
    assert_eq!(rows[1].right_path.as_deref(), Some("/2/v"));
    assert_eq!(
        preview_merge(l, r, k, 1, true).unwrap(),
        r.replace("999", "111")
    );
    assert_eq!(
        preview_merge(l, r, k, 1, false).unwrap(),
        l.replace("111", "999")
    );
    let mr = preview_merge(l, r, k, 0, true).unwrap();
    let ml = preview_merge(l, r, k, 0, false).unwrap();
    assert_eq!(
        mr,
        r#"[ {"id":"a","v":999}, {"id":"b","v":2}, {"id":"c","v":3} ]"#
    );
    assert_eq!(
        ml,
        r#"[{"id":"b","v":2},{"id":"c","v":3},{"id":"a","v":111}]"#
    );
    assert_eq!(compare_keyed(&ml, r, k).unwrap().len(), 1);
    assert_eq!(compare_keyed(l, &mr, k).unwrap().len(), 1);
}

#[test]
fn keyed_insertions_do_not_cascade_and_nested_slots_use_both_pointers() {
    let l = r#"{"items":[{"sku":9},{"sku":1,"a/b":{"x":true}},{"sku":2}]}"#;
    let r = r#"{"items":[{"sku":1.0,"a/b":{}},{"sku":2}]}"#;
    let k = Some("sku");
    let rows = compare_keyed(l, r, k).unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].kind, "leftOnly");
    assert_eq!(rows[1].left_path.as_deref(), Some("/items/1/a~1b/x"));
    assert_eq!(rows[1].right_path.as_deref(), Some("/items/0/a~1b/x"));
    assert_eq!(
        preview_merge(l, r, k, 1, true).unwrap(),
        r.replace("{}", r#"{"x":true}"#)
    );
    assert_eq!(
        preview_merge(l, r, k, 0, true).unwrap(),
        r.replace("[", r#"[{"sku":9},"#)
    );
    assert_eq!(
        preview_merge(r, l, k, 0, false).unwrap(),
        r.replace("{}", r#"{"x":true}"#)
    );
}

#[test]
fn keys_are_exact_typed_scalars_and_ambiguous_arrays_fail_closed() {
    let k = Some("id");
    let typed =
        r#"[{"id":"1"},{"id":1},{"id":true},{"id":9007199254740992},{"id":9007199254740993}]"#;
    assert!(compare_keyed(typed, typed, k).unwrap().is_empty());
    assert!(compare_keyed("[1,2]", "[2,1]", k)
        .unwrap()
        .iter()
        .all(|c| c.kind == "modified"));
    for (other, why) in [
        (r#"[{"id":1},{"id":10e-1}]"#, "KEY_DUPLICATE"),
        (r#"[{"id":"a"},{"id":"\u0061"}]"#, "KEY_DUPLICATE"),
        (r#"[{"id":2},{}]"#, "KEY_MISSING"),
        (r#"[{"id":2},3]"#, "KEY_MISSING"),
        (r#"[{"id":null}]"#, "KEY_INVALID"),
        (r#"[{"id":{}}]"#, "KEY_INVALID"),
    ] {
        assert!(compare_keyed(typed, other, k).unwrap_err().contains(why));
        assert!(preview_merge(typed, other, k, 0, false)
            .unwrap_err()
            .contains(why));
    }
    assert!(compare_keyed(typed, typed, Some("typo"))
        .unwrap_err()
        .contains("KEY_UNKNOWN"));
}

#[test]
fn any_reported_move_reduces_remaining_moves_by_one_for_all_small_permutations() {
    fn array(ids: &[i32]) -> String {
        format!(
            "[{}]",
            ids.iter()
                .map(|v| format!(r#"{{"id":{v}}}"#))
                .collect::<Vec<_>>()
                .join(",")
        )
    }
    fn check(l: &str, items: &mut [i32], offset: usize) {
        if offset == items.len() {
            let r = array(items);
            let k = Some("id");
            let rows = compare_keyed(l, &r, k).unwrap();
            for i in 0..rows.len() {
                assert_eq!(rows[i].kind, "moved");
                let right = preview_merge(l, &r, k, i, true).unwrap();
                let left = preview_merge(l, &r, k, i, false).unwrap();
                assert_eq!(compare_keyed(l, &right, k).unwrap().len() + 1, rows.len());
                assert_eq!(compare_keyed(&left, &r, k).unwrap().len() + 1, rows.len());
            }
        } else {
            for j in offset..items.len() {
                items.swap(offset, j);
                check(l, items, offset + 1);
                items.swap(offset, j);
            }
        }
    }
    let mut ids = [0, 1, 2, 3, 4];
    check(&array(&ids), &mut ids, 0);
}
