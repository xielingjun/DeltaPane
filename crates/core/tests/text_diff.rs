use deltapane_core::text::{compare, line_count, merge, Options};

const RAW: Options = Options {
    ignore_whitespace: false,
    ignore_eol: false,
};
const NO_EOL: Options = Options {
    ignore_eol: true,
    ..RAW
};
const NO_SPACE: Options = Options {
    ignore_whitespace: true,
    ..RAW
};

#[test]
fn no_phantom_lines_for_empty_or_terminated_inputs() {
    let d = compare("", "", RAW);
    assert_eq!(line_count(""), 0);
    assert_eq!((d.left_lines, d.right_lines, d.hunks.len()), (0, 0, 0));
    for (s, count) in [
        ("a", 1),
        ("\n", 1),
        ("\r\n", 1),
        ("\r", 1),
        ("a\r\nb\rc\n", 3),
        ("\n\n", 2),
    ] {
        let diff = compare(s, "", RAW);
        assert_eq!(line_count(s), count);
        assert_eq!(diff.left_lines, count);
        let h = &diff.hunks[0];
        assert_eq!(
            (h.left_start, h.right_start, h.left_len, h.right_len),
            (0, 0, count, 0)
        );
        assert_eq!(merge(s, "", RAW, 0, true).unwrap(), s);
        assert_eq!(merge(s, "", RAW, 0, false).unwrap(), "");
    }
    assert!(merge("x", "x", RAW, 0, true).is_err());
    assert!(merge("x", "y", RAW, 1, false).is_err());
}

#[test]
fn options_are_orthogonal_and_do_not_drop_blank_rows() {
    let (a, b) = ("中文\u{3000}字\t符\r\n", "中文字符\n");
    assert!(!compare(a, b, NO_SPACE).hunks.is_empty());
    assert!(!compare(a, b, NO_EOL).hunks.is_empty());
    let both = Options {
        ignore_eol: true,
        ..NO_SPACE
    };
    assert!(compare(a, b, both).hunks.is_empty());
    assert!(compare("A\r\nB\rC", "A\nB\r\nC\n", NO_EOL).hunks.is_empty());
    assert!(!compare("A\r\n \t\r\nB", "A\nB", both).hunks.is_empty());
    assert!(!compare("A\r\nB", "AB", both).hunks.is_empty());
    let d = compare("字\r\nb", "字\nb\n", RAW);
    let details = &d.hunks[0].inline;
    assert!(details[0].left.is_empty() && details[0].right.is_empty());
    assert_eq!(
        (details[0].left_eol, details[0].right_eol),
        (Some("\r\n"), Some("\n"))
    );
    assert_eq!(
        (details[1].left_eol, details[1].right_eol),
        (Some(""), Some("\n"))
    );
}

#[test]
fn utf16_grapheme_ranges_include_combining_marks_and_emoji_clusters() {
    let d = compare("中😀e\u{301}🇨🇳x", "中😀ê🇺🇸x", RAW);
    let row = &d.hunks[0].inline[0];
    assert_eq!(row.left, vec![[3, 9]]);
    assert_eq!(row.right, vec![[3, 8]]);
    let d = compare("a👩‍💻b", "a👩‍🔬b", RAW);
    assert_eq!(d.hunks[0].inline[0].left, vec![[1, 6]]);
    let d = compare("  a b c", "a x c", NO_SPACE);
    assert_eq!(d.hunks[0].inline[0].left, vec![[4, 5]]);
    assert_eq!(d.hunks[0].inline[0].right, vec![[2, 3]]);
    let d = compare("abc", "a😀bc", RAW);
    assert_eq!(d.hunks[0].inline[0].right, vec![[1, 3]]);
    assert!(d.hunks[0].inline[0].left.is_empty());
}

#[test]
fn merge_single_block_preserves_unrelated_destination_bytes_both_directions() {
    let a = "序\r\none\nsame\nA\nB\nend\n";
    let b = "序\r\ntwo\nsame\nend\n";
    let d = compare(a, b, RAW);
    assert_eq!(d.hunks.len(), 2);
    let h = &d.hunks[1];
    assert_eq!(
        (h.left_start, h.left_len, h.right_start, h.right_len),
        (3, 2, 3, 0)
    );
    assert_eq!(
        merge(a, b, RAW, 1, true).unwrap(),
        "序\r\ntwo\nsame\nA\nB\nend\n"
    );
    assert_eq!(
        merge(a, b, RAW, 1, false).unwrap(),
        "序\r\none\nsame\nend\n"
    );
    assert_eq!(merge("a\r\nb", "a", NO_EOL, 0, true).unwrap(), "a\r\nb");
    assert_eq!(merge("a", "a\r\nb", NO_EOL, 0, false).unwrap(), "a\r\nb");
    assert_eq!(
        merge("a\nb\nc\n", "a\r\nx\r\nc\r\n", NO_EOL, 0, true).unwrap(),
        "a\r\nb\nc\r\n"
    );
    for (src, dst) in [("a\n\n", "a\r"), ("x\r\r", "y\n\n"), ("a\n\n", "a\rB\n\n")] {
        let merged = merge(src, dst, NO_EOL, 0, true).unwrap();
        assert!(
            compare(src, &merged, NO_EOL).hunks.is_empty(),
            "{src:?} {dst:?} {merged:?}"
        );
    }
}

#[test]
fn camel_case_contract_includes_optional_terminators() {
    let d = serde_json::to_value(compare("空\r\n", "空", RAW)).unwrap();
    assert_eq!(d["leftLines"], 1);
    assert_eq!(d["hunks"][0]["leftStart"], 0);
    assert_eq!(d["hunks"][0]["inline"][0]["leftEol"], "\r\n");
    assert_eq!(d["hunks"][0]["inline"][0]["rightEol"], "");
    let opt: Options = serde_json::from_str(r#"{"ignoreWhitespace":true}"#).unwrap();
    assert!(opt.ignore_whitespace && !opt.ignore_eol);
}

#[test]
fn sparse_repeated_large_inputs_and_long_lines_stay_lossless() {
    let mut a = "同\n".repeat(100_000);
    let mut b = a.clone();
    for i in [99_999, 50_000, 10] {
        b.replace_range(i * 4..i * 4 + 3, "异");
    }
    let d = compare(&a, &b, RAW);
    assert_eq!(d.left_lines, 100_000);
    assert_eq!(d, compare(&a, &b, RAW));
    assert_eq!(
        d.hunks.iter().map(|h| h.left_start).collect::<Vec<_>>(),
        [10, 50_000, 99_999]
    );
    for _ in 0..d.hunks.len() + 1 {
        if a == b {
            break;
        }
        a = merge(&a, &b, RAW, 0, false).unwrap();
    }
    assert_eq!(a, b);
    let long = "中".repeat(1_000_000);
    let d = compare(&long, "new", RAW);
    assert!(d.inline_truncated);
    assert_eq!(d.hunks[0].left_len, 1);
    assert_eq!(merge(&long, "new", RAW, 0, true).unwrap(), long);
}

#[test]
fn many_replacements_cap_inline_work_but_preserve_all_rows() {
    let a = "a\n".repeat(20_000);
    let b = "b\n".repeat(20_000);
    let d = compare(&a, &b, RAW);
    assert!(d.inline_truncated);
    let h = &d.hunks[0];
    assert_eq!(
        (h.left_len, h.right_len, h.inline.len()),
        (20_000, 20_000, 16_384)
    );
    assert_eq!(merge(&a, &b, RAW, 0, true).unwrap(), a);
    let a = "a中".repeat(4000);
    let b = "b中".repeat(4000);
    let d = compare(&a, &b, RAW);
    assert!(d.inline_truncated);
    assert!(d.hunks[0].inline.is_empty());
    assert_eq!(merge(&a, &b, RAW, 0, false).unwrap(), b);
}

#[test]
fn deterministic_generated_inputs_round_trip_via_confirmed_blocks() {
    let mut state = 42_u64;
    let mut random = |n: usize| {
        state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
        (state >> 32) as usize % n
    };
    let mut document = || {
        let mut s = String::new();
        for _ in 0..random(15) {
            s.push_str(["", "👩‍💻", "a", "b", "中文", "🔵", " "][random(7)]);
            s.push_str(["\r", "\r\n", "\n"][random(3)]);
        }
        if random(2) > 0 {
            s.push('末');
        }
        s
    };
    for _ in 0..300 {
        let a = document();
        let b = document();
        for options in [
            RAW,
            NO_EOL,
            NO_SPACE,
            Options {
                ignore_eol: true,
                ..NO_SPACE
            },
        ] {
            for to_right in [true, false] {
                let (mut l, mut r) = (a.clone(), b.clone());
                for _ in 0..35 {
                    if l == r || compare(&l, &r, options).hunks.is_empty() {
                        break;
                    }
                    let out = merge(&l, &r, options, 0, to_right).unwrap();
                    if to_right {
                        r = out;
                    } else {
                        l = out;
                    }
                }
                if !options.ignore_whitespace && !options.ignore_eol {
                    assert_eq!(l, r, "{a:?} {b:?}");
                }
                assert!(
                    compare(&l, &r, options).hunks.is_empty(),
                    "{a:?} {b:?} {l:?} {r:?} {options:?}"
                );
            }
        }
    }
}
