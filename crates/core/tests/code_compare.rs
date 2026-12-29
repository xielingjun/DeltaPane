use deltapane_core::text::{
    self,
    rules::{compare, merge, Compared, MovedBlock, Rules},
};

fn aligned(pairs: &[[usize; 2]]) -> Rules {
    Rules {
        anchors: pairs.to_vec(),
        ..Rules::default()
    }
}

fn ranges(out: &Compared) -> Vec<[usize; 4]> {
    out.diff
        .hunks
        .iter()
        .map(|h| [h.left_start, h.left_len, h.right_start, h.right_len])
        .collect()
}

#[test]
fn anchors_are_physical_and_split_merge_ranges_in_either_direction() {
    let l = "aa\nbb\ncc\ndd\n";
    let r = "11\r\n22\r\n33\r\n44\r\n";
    let rules = serde_json::from_str::<Rules>(r#"{"anchors":[[2,3]]}"#).unwrap();
    let out = compare(l, r, &rules).unwrap();
    assert_eq!(ranges(&out), [[0, 1, 0, 2], [1, 1, 2, 1], [2, 2, 3, 1]]);
    assert_eq!(
        merge(l, r, &rules, 1, true).unwrap(),
        "11\r\n22\r\nbb\n44\r\n"
    );
    assert_eq!(merge(l, r, &rules, 1, false).unwrap(), "aa\n33\r\ncc\ndd\n");
    assert_eq!(merge(l, r, &rules, 0, true).unwrap(), "aa\n33\r\n44\r\n");
    assert_eq!(merge(l, r, &rules, 2, false).unwrap(), "aa\nbb\n44\r\n");
}

#[test]
fn equal_anchors_pin_the_selected_occurrence_even_in_identical_files() {
    let repeated = "x\nx\nx\n";
    let out = compare(repeated, repeated, &aligned(&[[1, 2], [2, 3]])).unwrap();
    assert_eq!(ranges(&out), [[0, 0, 0, 1], [2, 1, 3, 0]]);
    assert!(compare(repeated, repeated, &Rules::default())
        .unwrap()
        .diff
        .hunks
        .is_empty());
}

#[test]
fn filtered_rows_and_multiline_comments_keep_their_physical_offsets() {
    let l = "/* header\nignored\n*/\ncase\nbeta\n";
    let r = "// heading\nX\nCASE\ngamma\n";
    let rules = Rules {
        ignore_comments: true,
        ignore_case: true,
        ..aligned(&[[4, 3], [5, 4]])
    };
    let out = compare(l, r, &rules).unwrap();
    assert_eq!(ranges(&out), [[3, 0, 1, 1], [4, 1, 3, 1]]);
    assert_eq!(out.spaces, [[1, 1, 2]]);
    assert_eq!(
        merge(l, r, &rules, 1, false).unwrap(),
        "/* header\nignored\n*/\ncase\ngamma\n"
    );
}

#[test]
fn crossing_missing_or_filtered_anchors_cannot_address_a_different_merge() {
    for pairs in [
        vec![[0, 1]],
        vec![[1, 0]],
        vec![[4, 1]],
        vec![[1, 4]],
        vec![[1, 1], [1, 2]],
        vec![[1, 1], [2, 1]],
        vec![[1, 2], [2, 1]],
        vec![[3, 3], [2, 2]],
    ] {
        let (l, r) = ("a\nb\nc\n", "1\n2\n3\n");
        let rules = aligned(&pairs);
        assert_eq!(
            compare(l, r, &rules).err().as_deref(),
            Some("ANCHOR_INVALID")
        );
        assert_eq!(merge(l, r, &rules, 0, true).unwrap_err(), "ANCHOR_INVALID");
    }
    for ignored in ["", "/* comment */", "LOG: request"] {
        let l = format!("a\n{ignored}\nc\n");
        let r = "A\nB\nC\n";
        let rules = Rules {
            ignore_comments: true,
            ignore_blank: true,
            ignore_pattern: "^LOG".into(),
            ..aligned(&[[2, 2]])
        };
        assert_eq!(
            compare(&l, r, &rules).err().as_deref(),
            Some("ANCHOR_FILTERED")
        );
        assert_eq!(
            merge(r, &l, &rules, 1, false).unwrap_err(),
            "ANCHOR_FILTERED"
        );
    }
}

const STAY: &str = "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n";

#[test]
fn moved_code_can_be_inside_replacements_and_keep_indentation_and_eol_edits() {
    let l = format!("L\nfn greet()\n{{\n  hello();\n}}\nD\n{STAY}K\n");
    let r = format!("R\n{STAY}W\n    fn greet()\r\n    {{\r\n      hello();\r\n    }}\r\nT\n");
    let rules = Rules::default();
    let out = compare(&l, &r, &rules).unwrap();
    assert_eq!(
        out.moves,
        [MovedBlock {
            left_start: 1,
            right_start: 12,
            len: 4
        }]
    );
    assert_eq!(
        serde_json::to_value(&out).unwrap()["moves"],
        serde_json::json!([{"leftStart":1,"rightStart":12,"len":4}])
    );
    assert_eq!(out.diff, text::compare(&l, &r, text::Options::default()));
    for index in 0..out.diff.hunks.len() {
        for to_right in [false, true] {
            assert_eq!(
                merge(&l, &r, &rules, index, to_right),
                text::merge(&l, &r, text::Options::default(), index, to_right)
            );
        }
    }
}

#[test]
fn crossing_moves_in_one_delete_range_are_stable_and_disjoint() {
    let l = format!("one();\ntwo();\nthree();\nfour();\n{STAY}");
    let r = format!("{STAY}three();\nfour();\none();\ntwo();\n");
    for _ in 0..5 {
        let out = compare(&l, &r, &Rules::default()).unwrap();
        assert_eq!(
            out.moves,
            [
                MovedBlock {
                    left_start: 0,
                    right_start: 12,
                    len: 2
                },
                MovedBlock {
                    left_start: 2,
                    right_start: 10,
                    len: 2
                },
            ]
        );
    }
}

#[test]
fn ambiguous_or_punctuation_only_runs_do_not_generate_moves() {
    for (source, dest) in [
        ("{\n}\n\n", "{\n}\n\n"),
        ("return;\n}\n", "return;\n}\n"),
        ("x\n{\ny\n", "x\n}\ny\n"),
        ("x\ny\nx\ny\n", "x\ny\n"),
        ("x\ny\n", "x\ny\nx\ny\n"),
    ] {
        let l = format!("{source}{STAY}");
        let r = format!("{STAY}{dest}");
        let out = compare(&l, &r, &Rules::default()).unwrap();
        assert!(out.moves.is_empty(), "{l:?} -> {r:?}");
        assert!(serde_json::to_value(&out).unwrap().get("moves").is_none());
    }
}

#[test]
fn streamed_repetitions_do_not_create_a_quadratic_candidate_set() {
    let repeated = "call();\n".repeat(15_000);
    let l = format!("{repeated}A\nB\n");
    let r = format!("A\nB\n{repeated}");
    let out = compare(&l, &r, &aligned(&[[15_001, 1], [15_002, 2]])).unwrap();
    assert!(out.moves.is_empty());
    assert_eq!(ranges(&out), [[0, 15_000, 0, 0], [15_002, 0, 2, 15_000]]);
}

#[test]
fn compacted_repeated_rows_keep_empty_side_at_the_correct_boundary() {
    let l = "start\nabc\nB\nfoo\nA\nabc\n";
    let r = "start\nD\nabc\nabc\nabc\n";
    for rules in [
        Rules::default(),
        aligned(&[[1, 1]]),
        Rules {
            ignore_blank: true,
            ..Rules::default()
        },
    ] {
        let out = compare(l, r, &rules).unwrap();
        assert_eq!(ranges(&out), [[1, 0, 1, 2], [2, 3, 4, 0]]);
        assert_eq!(
            merge(l, r, &rules, 1, true).unwrap(),
            "start\nD\nabc\nabc\nB\nfoo\nA\nabc\n"
        );
        let reversed = compare(r, l, &rules).unwrap();
        assert_eq!(ranges(&reversed), [[1, 2, 1, 0], [4, 0, 2, 3]]);
    }
}
