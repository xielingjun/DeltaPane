//! Three-way text review. The plan carries immutable source fragments, never paths.
//! Only identical changes and independent edits are selected automatically.
use super::{line_edits, Lines, Options};
use serde::Serialize;
use std::ops::Range;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Left,
    Right,
    Both,
    Conflict,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Block {
    /// Unchanged base text between this block and the preceding one.
    pub prefix: String,
    /// 1-based physical line numbers, including insertion points.
    pub lines: [usize; 3],
    pub base: String,
    pub left: String,
    pub right: String,
    pub kind: Kind,
}

#[derive(Debug, Serialize)]
pub struct Plan {
    pub blocks: Vec<Block>,
    pub tail: String,
}

struct Change<'a> {
    range: Range<usize>,
    side: usize,
    content: &'a str,
    length: usize,
}

fn fragment<'a>(lines: &Lines<'a>, start: usize, end: usize) -> &'a str {
    &lines.source[lines.offsets[start]..lines.offsets[end]]
}

// Treat competing insertions at the same position as one conflict. Normally an
// insertion right before/after a replacement is independent. If its neighbour
// lost the last line terminator, concatenation could silently fuse two lines.
fn touches(next: &Change<'_>, begin: usize, end: usize, unsafe_boundary: bool) -> bool {
    next.range.start < end
        || (next.range.start == end && (begin == end && next.range.is_empty() || unsafe_boundary))
}

pub fn plan(base: &str, left: &str, right: &str) -> Result<Plan, String> {
    // Bound the aggregate IPC response independently of the two-way editor.
    if base.len() + left.len() + right.len() > 48 * 1024 * 1024
        || [base, left, right]
            .iter()
            .any(|s| super::line_count(s) > 500_000)
    {
        return Err("THREE_LARGE".into());
    }
    let base = Lines::new(base);
    let mut edits = Vec::new();
    for (side, input) in [left, right].into_iter().enumerate() {
        let source = Lines::new(input);
        for (range, changed) in line_edits(&base, &source, Options::default()) {
            edits.push(Change {
                range,
                side,
                content: fragment(&source, changed.start, changed.end),
                length: changed.len(),
            });
        }
    }
    // Insertions precede replacements at the same position.
    edits.sort_by_key(|x| (x.range.start, x.range.end, x.side));
    let mut changes = edits.as_slice();
    let mut blocks = Vec::new();
    let mut prev = 0;
    let mut positions = [1usize; 2];
    while let Some(first) = changes.first() {
        if blocks.len() >= 25_000 {
            return Err("THREE_MANY".into());
        }
        let start = first.range.start;
        let mut end = first.range.end;
        let mut n = 1;
        let unterminated = |s: &str| !s.is_empty() && !s.ends_with(['\r', '\n']);
        let mut unsafe_boundary = unterminated(first.content);
        for next in &changes[1..] {
            if !touches(next, start, end, unsafe_boundary) {
                break;
            }
            if next.range.end > end {
                end = next.range.end;
                unsafe_boundary = false;
            }
            if next.range.end == end {
                unsafe_boundary |= unterminated(next.content);
            }
            n += 1;
        }
        let mut contents = [String::new(), String::new()];
        let mut lines = [start + 1, 0, 0];
        for side in 0..2 {
            let mut at = start;
            positions[side] += start - prev;
            lines[side + 1] = positions[side];
            for edit in changes[..n].iter().filter(|edit| edit.side == side) {
                contents[side].push_str(fragment(&base, at, edit.range.start));
                contents[side].push_str(edit.content);
                positions[side] += edit.range.start - at + edit.length;
                at = edit.range.end;
            }
            contents[side].push_str(fragment(&base, at, end));
            positions[side] += end - at;
        }
        let original = fragment(&base, start, end);
        let [left, right] = contents;
        let kind = if left == right {
            Kind::Both
        } else if original == left {
            Kind::Right
        } else if original == right {
            Kind::Left
        } else {
            Kind::Conflict
        };
        blocks.push(Block {
            prefix: fragment(&base, prev, start).to_owned(),
            lines,
            base: original.to_owned(),
            left,
            right,
            kind,
        });
        prev = end;
        changes = &changes[n..];
    }
    Ok(Plan {
        blocks,
        tail: fragment(&base, prev, base.len()).to_owned(),
    })
}
