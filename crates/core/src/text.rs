//! Physical lines include their original terminator. A final newline belongs to the
//! preceding line, so neither an empty buffer nor an editor's virtual EOF row adds
//! a phantom difference.
use serde::{Deserialize, Serialize};
use similar::{capture_diff_slices, Algorithm, DiffTag};
use std::{borrow::Cow, collections::HashMap, hash::Hash, ops::Range};
use unicode_segmentation::UnicodeSegmentation;

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Options {
    pub ignore_whitespace: bool,
    pub ignore_eol: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Diff {
    pub left_lines: usize,
    pub right_lines: usize,
    pub hunks: Vec<Hunk>,
    pub inline_truncated: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Hunk {
    pub left_start: usize,
    pub left_len: usize,
    pub right_start: usize,
    pub right_len: usize,
    pub inline: Vec<Inline>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Inline {
    /// Offset within the two replacement ranges.
    pub row: usize,
    /// Half-open offsets measured in UTF-16 code units, usable directly by JS.
    pub left: Vec<[usize; 2]>,
    pub right: Vec<[usize; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left_eol: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub right_eol: Option<&'static str>,
}

struct Lines<'a> {
    source: &'a str,
    offsets: Vec<usize>,
}

fn line_ends(source: &str) -> impl Iterator<Item = usize> + '_ {
    let bytes = source.as_bytes();
    bytes.iter().enumerate().filter_map(|(i, &b)| {
        (b == b'\n' || (b == b'\r' && bytes.get(i + 1) != Some(&b'\n')) || i + 1 == bytes.len())
            .then_some(i + 1)
    })
}

/// Count physical rows without building an index. A UI can use this to enforce
/// a row limit before materializing documents dominated by empty lines.
pub fn line_count(source: &str) -> usize {
    line_ends(source).count()
}

impl<'a> Lines<'a> {
    fn new(source: &'a str) -> Self {
        let mut offsets = vec![0];
        offsets.extend(line_ends(source));
        Self { source, offsets }
    }

    fn len(&self) -> usize {
        self.offsets.len() - 1
    }

    fn row(&self, i: usize) -> &'a str {
        &self.source[self.offsets[i]..self.offsets[i + 1]]
    }

    fn keys(&self, options: Options) -> Vec<Cow<'a, str>> {
        (0..self.len())
            .map(|i| {
                let raw = self.row(i);
                let (body, _) = split_eol(raw);
                let key = if options.ignore_eol { body } else { raw };
                if options.ignore_whitespace && body.contains(char::is_whitespace) {
                    let mut s: String = body.chars().filter(|c| !c.is_whitespace()).collect();
                    s.push_str(&key[body.len()..]);
                    Cow::Owned(s)
                } else {
                    Cow::Borrowed(key)
                }
            })
            .collect()
    }
}

fn split_eol(line: &str) -> (&str, &'static str) {
    for eol in ["\r\n", "\r", "\n"] {
        if let Some(body) = line.strip_suffix(eol) {
            return (body, eol);
        }
    }
    (line, "")
}

type Edit = (Range<usize>, Range<usize>);

// Match the nth occurrence of a line on either side, then take a longest
// increasing subsequence of those pairs. This avoids enumerating the quadratic
// cross-product of matches in files containing many repeated braces/blank lines.
fn anchors<T: Eq + Hash>(left: &[T], right: &[T]) -> Vec<(usize, usize)> {
    // A few substitutions in an otherwise uniform log should keep the same row
    // numbers. Pairing every repeated line by occurrence could drift for miles.
    if left.len() == right.len() {
        let aligned = left
            .iter()
            .zip(right)
            .enumerate()
            .filter_map(|(i, (a, b))| (a == b).then_some((i, i)));
        if aligned.clone().count() >= left.len().div_ceil(10) * 9 {
            return aligned.collect();
        }
    }
    let mut first = HashMap::new();
    let mut next = vec![usize::MAX; right.len()];
    for (i, key) in right.iter().enumerate().rev() {
        if let Some(old) = first.insert(key, i) {
            next[i] = old;
        }
    }
    let mut candidates = Vec::<(usize, usize, usize)>::new();
    let mut tails = Vec::<usize>::new();
    for (a, key) in left.iter().enumerate() {
        let Some(head) = first.get_mut(key) else {
            continue;
        };
        let b = *head;
        if b == usize::MAX {
            continue;
        }
        *head = next[b];
        let level = tails.partition_point(|&id| candidates[id].1 < b);
        let prev = if level > 0 {
            tails[level - 1]
        } else {
            usize::MAX
        };
        let id = candidates.len();
        candidates.push((a, b, prev));
        if level == tails.len() {
            tails.push(id);
        } else {
            tails[level] = id;
        }
    }
    let mut matches = Vec::with_capacity(tails.len());
    let mut id = tails.last().copied().unwrap_or(usize::MAX);
    while id != usize::MAX {
        let (a, b, prev) = candidates[id];
        matches.push((a, b));
        id = prev;
    }
    matches.reverse();
    matches
}

// A deterministic budget matters: a time-limited re-diff could map a confirmed
// block index to a different range when the machine is under load. For large
// regions prefer ordered anchors, then use Myers on the remaining small gaps.
// Oversized gaps may be coarser than a minimal edit script, but are lossless.
fn edits<T: Eq + Hash + Ord + AsRef<str>>(
    left: &[T],
    right: &[T],
    budget: &mut usize,
) -> Vec<Edit> {
    let mut result = Vec::new();
    let mut gap = |mut a: Range<usize>, mut b: Range<usize>, allow_split: bool| {
        while !a.is_empty() && !b.is_empty() && left[a.start] == right[b.start] {
            a.start += 1;
            b.start += 1;
        }
        while !a.is_empty() && !b.is_empty() && left[a.end - 1] == right[b.end - 1] {
            a.end -= 1;
            b.end -= 1;
        }
        if a.is_empty() || b.is_empty() {
            if !a.is_empty() || !b.is_empty() {
                result.push((a, b));
            }
            return None;
        }
        let l = &left[a.clone()];
        let r = &right[b.clone()];
        let n = a.len() + b.len();
        let cost = n.saturating_mul(n);
        if n <= 1536
            && cost <= *budget
            && l.iter()
                .chain(r)
                .map(|key| key.as_ref().len())
                .sum::<usize>()
                <= 256 * 1024
        {
            *budget -= cost;
            // Compaction in similar can shift an insertion across a repeated
            // line without updating the following deletion's empty-side
            // offset (and vice versa). Walk lengths so the two cursors stay
            // monotone and every equal gap consumes the same number of rows.
            let (mut x, mut y) = (a.start, b.start);
            for op in capture_diff_slices(Algorithm::Myers, l, r) {
                let nx = x + op.old_range().len();
                let ny = y + op.new_range().len();
                if op.tag() != DiffTag::Equal {
                    result.push((x..nx, y..ny));
                } else {
                    debug_assert!(left[x..nx] == right[y..ny]);
                }
                (x, y) = (nx, ny);
            }
            debug_assert_eq!((x, y), (a.end, b.end));
        } else if allow_split {
            return Some((a, b));
        } else {
            result.push((a, b));
        }
        None
    };
    if let Some((a, b)) = gap(0..left.len(), 0..right.len(), true) {
        let (mut i, mut j) = (a.start, b.start);
        for (x, y) in anchors(&left[a.clone()], &right[b.clone()]) {
            let (x, y) = (x + a.start, y + b.start);
            if i < x || j < y {
                gap(i..x, j..y, false);
            }
            i = x + 1;
            j = y + 1;
        }
        gap(i..a.end, j..b.end, false);
    }
    result
}

fn line_edits(left: &Lines<'_>, right: &Lines<'_>, options: Options) -> Vec<Edit> {
    if left.source == right.source {
        return Vec::new();
    }
    let mut budget = 12_000_000;
    edits(&left.keys(options), &right.keys(options), &mut budget)
}

struct Tokens<'a> {
    graphemes: Vec<&'a str>,
    spans: Vec<[usize; 2]>,
}

impl<'a> Tokens<'a> {
    fn new(body: &'a str, ignore_whitespace: bool) -> Self {
        let mut graphemes = Vec::new();
        let mut spans = Vec::new();
        let mut offset = 0;
        for g in body.graphemes(true) {
            let start = offset;
            offset += g.encode_utf16().count();
            if ignore_whitespace && g.chars().all(char::is_whitespace) {
                continue;
            }
            graphemes.push(g);
            spans.push([start, offset]);
        }
        Self { graphemes, spans }
    }

    fn span(&self, range: Range<usize>) -> Option<[usize; 2]> {
        (!range.is_empty()).then(|| [self.spans[range.start][0], self.spans[range.end - 1][1]])
    }
}

fn inline(left: &str, right: &str, row: usize, options: Options, budget: &mut usize) -> Inline {
    let (a, ae) = split_eol(left);
    let (b, be) = split_eol(right);
    let eol_changed = !options.ignore_eol && ae != be;
    let mut detail = Inline {
        row,
        left: Vec::new(),
        right: Vec::new(),
        left_eol: eol_changed.then_some(ae),
        right_eol: eol_changed.then_some(be),
    };
    if a != b {
        let l = Tokens::new(a, options.ignore_whitespace);
        let r = Tokens::new(b, options.ignore_whitespace);
        for (x, y) in edits(&l.graphemes, &r.graphemes, budget) {
            detail.left.extend(l.span(x));
            detail.right.extend(r.span(y));
        }
    }
    detail
}

pub fn compare(left: &str, right: &str, options: Options) -> Diff {
    let (left, right) = (Lines::new(left), Lines::new(right));
    let changes = line_edits(&left, &right, options);
    describe(&left, &right, options, changes)
}
fn describe(left: &Lines<'_>, right: &Lines<'_>, options: Options, changes: Vec<Edit>) -> Diff {
    let mut diff = Diff {
        left_lines: left.len(),
        right_lines: right.len(),
        hunks: Vec::new(),
        inline_truncated: false,
    };
    let mut budget = 8_000_000;
    let mut rows = 16_384;
    let mut bytes = 4 * 1024 * 1024;
    let mut remaining_spans = 65_536;
    for (a, b) in changes {
        let mut details = Vec::new();
        for row in 0..a.len().min(b.len()) {
            if rows == 0 || bytes == 0 || remaining_spans == 0 {
                diff.inline_truncated = true;
                break;
            }
            let (l, r) = (left.row(a.start + row), right.row(b.start + row));
            let size = l.len() + r.len();
            if size > 32 * 1024 || size > bytes {
                diff.inline_truncated = true;
                continue;
            }
            rows -= 1;
            bytes -= size;
            let detail = inline(l, r, row, options, &mut budget);
            let spans = detail.left.len() + detail.right.len();
            // Keep highly fragmented lines from expanding to millions of
            // decoration objects across the desktop IPC boundary.
            if spans > 512 || spans > remaining_spans {
                diff.inline_truncated = true;
                continue;
            }
            remaining_spans -= spans;
            details.push(detail);
        }
        diff.hunks.push(Hunk {
            left_start: a.start,
            left_len: a.len(),
            right_start: b.start,
            right_len: b.len(),
            inline: details,
        });
    }
    diff
}

/// Calculate the new destination buffer. This function never touches the disk.
/// Callers must preview the result and invalidate it if either input changes.
pub fn merge(
    left: &str,
    right: &str,
    options: Options,
    index: usize,
    to_right: bool,
) -> Result<String, String> {
    let (left, right) = (Lines::new(left), Lines::new(right));
    let changes = line_edits(&left, &right, options);
    apply(&left, &right, &changes, index, to_right)
}
fn apply(
    left: &Lines<'_>,
    right: &Lines<'_>,
    changes: &[Edit],
    index: usize,
    to_right: bool,
) -> Result<String, String> {
    let (a, b) = changes.get(index).ok_or("Invalid or stale change index")?;
    let (src, from, dst, into) = if to_right {
        (left, a, right, b)
    } else {
        (right, b, left, a)
    };
    let replacement = &src.source[src.offsets[from.start]..src.offsets[from.end]];
    let prefix = &dst.source[..dst.offsets[into.start]];
    let suffix = &dst.source[dst.offsets[into.end]..];
    let mut merged = String::with_capacity(prefix.len() + replacement.len() + suffix.len());
    merged.push_str(prefix);
    // Ignoring EOL can align a terminated row with an unterminated EOF row.
    // Appending after the latter needs a separator to keep the two rows distinct.
    if !prefix.is_empty() && !prefix.ends_with(['\r', '\n']) && !replacement.is_empty() {
        let eol = if from.start > 0 {
            split_eol(src.row(from.start - 1)).1
        } else {
            "\n"
        };
        merged.push_str(if eol.is_empty() { "\n" } else { eol });
    }
    for part in [replacement, suffix] {
        if !part.is_empty() && !merged.is_empty() && !merged.ends_with(['\r', '\n']) {
            let separator = if into.end > 0 {
                split_eol(dst.row(into.end - 1)).1
            } else {
                "\n"
            };
            merged.push_str(if separator.is_empty() {
                "\n"
            } else {
                separator
            });
        }
        // Avoid accidentally collapsing a CR and a following empty LF line
        // into a single CRLF when mixing files in ignore-EOL mode.
        if merged.ends_with('\r') && part.starts_with('\n') {
            merged.push('\r');
        }
        merged.push_str(part);
    }
    Ok(merged)
}

pub mod rules;
pub mod three;
