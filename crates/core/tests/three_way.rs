use deltapane_core::text::three::{plan, Kind, Plan};

fn replay(plan: &Plan, side: usize) -> String {
    let mut out = String::new();
    for b in &plan.blocks {
        out.push_str(&b.prefix);
        out.push_str(match side {
            0 => &b.base,
            1 => &b.left,
            2 => &b.right,
            _ => match b.kind {
                Kind::Conflict => panic!("unresolved"),
                Kind::Right => &b.right,
                _ => &b.left,
            },
        });
    }
    out.push_str(&plan.tail);
    out
}

#[test]
fn independent_and_identical_edits() {
    let p = plan(
        "top\nA\nB\nC\nD\n",
        "top\n左\nB\nC\n新\n",
        "top\nA\n右\nC\n新\n",
    )
    .unwrap();
    assert_eq!(
        p.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
        [Kind::Left, Kind::Right, Kind::Both]
    );
    assert_eq!(replay(&p, 3), "top\n左\n右\nC\n新\n");
}

#[test]
fn insert_conflicts_and_shifted_lines() {
    let p = plan("x\ny\nz\n", "a\nx\ny\n1\nz\n", "x\ny\n2\nz\n").unwrap();
    assert_eq!(p.blocks.len(), 2);
    assert_eq!(p.blocks[1].kind, Kind::Conflict);
    assert_eq!(p.blocks[1].lines, [3, 4, 3]);
    assert_eq!(p.blocks[1].base, "");
    assert_eq!(plan("", "a", "b").unwrap().blocks[0].kind, Kind::Conflict);
}
#[test]
fn changes_spanning_multiple_edits_are_one_conflict() {
    let p = plan("0\na\nb\nc\n4", "0\nA\nb\nC\n4", "0\n4").unwrap();
    assert_eq!(p.blocks.len(), 1);
    assert_eq!(p.blocks[0].kind, Kind::Conflict);
    assert_eq!(p.blocks[0].left, "A\nb\nC\n");
    assert_eq!(p.blocks[0].right, "");
}
#[test]
fn eof_boundaries_do_not_glue_rows() {
    let p = plan("a\n", "a", "a\nb").unwrap();
    assert_eq!(p.blocks.len(), 1);
    assert_eq!(p.blocks[0].kind, Kind::Conflict);
    let p = plan("a\nb\n", "X\na\nb\n", "A\nb\n").unwrap();
    assert_eq!(replay(&p, 3), "X\nA\nb\n");
}
#[test]
fn exhaustive_reconstruction_with_mixed_terminators() {
    let samples = [
        "",
        "a",
        "b",
        "a\n",
        "x\r\n",
        "a\nb\n",
        "x\ra",
        "a\r\n\nb\n",
        "🍎\na\r",
        "\n\n",
        "b\na\nb\na\n",
    ];
    for base in samples {
        for left in samples {
            for right in samples {
                let p = plan(base, left, right).unwrap();
                for (side, src) in [base, left, right].into_iter().enumerate() {
                    assert_eq!(replay(&p, side), src);
                }
                if base == left || base == right || left == right {
                    assert_eq!(replay(&p, 3), if base == left { right } else { left });
                }
            }
        }
    }
}
