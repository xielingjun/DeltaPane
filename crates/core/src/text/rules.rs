//! Filter only the comparison keys. Never replace source bytes with normalized text.
use super::{apply, describe, edits, line_edits, split_eol, Diff, Edit, Lines, Options};
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use std::borrow::Cow;

mod moves;
pub use moves::MovedBlock;

#[derive(Default, Clone, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Rules {
    pub ignore_whitespace: bool,
    pub ignore_eol: bool,
    pub ignore_case: bool,
    pub ignore_blank: bool,
    pub ignore_comments: bool,
    pub comment_style: String,
    pub ignore_pattern: String,
    /// Strictly increasing pairs of 1-based physical line numbers.
    pub anchors: Vec<[usize; 2]>,
}

#[derive(Serialize)]
pub struct Compared {
    #[serde(flatten)]
    pub diff: Diff,
    /// [side requiring padding, insert before physical row, missing lines].
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub spaces: Vec<[usize; 3]>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub moves: Vec<MovedBlock>,
}

fn uncomment(line: &str, style: &str, block: &mut bool) -> String {
    let (single, open, end) = match style {
        "hash" => ("#", "", ""),
        "sql" => ("--", "/*", "*/"),
        "xml" => ("", "<!--", "-->"),
        _ => ("//", "/*", "*/"),
    };
    let mut rest = line;
    let mut out = String::new();
    let mut quote = None;
    while !rest.is_empty() {
        if *block {
            if let Some(i) = rest.find(end) {
                rest = &rest[i + end.len()..];
                *block = false;
                continue;
            }
            break;
        }
        if quote.is_none() {
            if !single.is_empty() && rest.starts_with(single) {
                break;
            }
            if !open.is_empty() && rest.starts_with(open) {
                rest = &rest[open.len()..];
                *block = true;
                continue;
            }
        }
        let c = rest.chars().next().unwrap();
        rest = &rest[c.len_utf8()..];
        out.push(c);
        if quote == Some(c) {
            quote = None
        } else if quote.is_none() && matches!(c, '\'' | '"' | '\x60') {
            quote = Some(c)
        } else if quote.is_some() && c == '\\' {
            if let Some(next) = rest.chars().next() {
                out.push(next);
                rest = &rest[next.len_utf8()..]
            }
        }
    }
    if out.len() != line.len() {
        out.truncate(out.trim_end().len())
    }
    out
}

fn keys<'a>(lines: &Lines<'a>, r: &Rules, re: Option<&Regex>) -> (Vec<Cow<'a, str>>, Vec<usize>) {
    let (mut values, mut rows) = (Vec::new(), Vec::new());
    let mut block = false;
    for i in 0..lines.len() {
        let raw = lines.row(i);
        let (body, eol) = split_eol(raw);
        let in_block = block;
        let mut k = if r.ignore_comments {
            Cow::Owned(uncomment(body, &r.comment_style, &mut block))
        } else {
            Cow::Borrowed(body)
        };
        if (r.ignore_comments && (in_block || k.len() != body.len()) && k.trim().is_empty())
            || (r.ignore_blank && body.trim().is_empty())
            || re.is_some_and(|re| re.is_match(body))
        {
            continue;
        }
        if r.ignore_whitespace && k.contains(char::is_whitespace) {
            k.to_mut().retain(|c| !c.is_whitespace())
        }
        if r.ignore_case {
            k = Cow::Owned(k.to_lowercase())
        }
        if !r.ignore_eol && !eol.is_empty() {
            k = if matches!(k, Cow::Borrowed(_)) {
                Cow::Borrowed(raw)
            } else {
                k.to_mut().push_str(eol);
                k
            }
        }
        values.push(k);
        rows.push(i);
    }
    rows.push(lines.len());
    (values, rows)
}
// Partition already-filtered keys, *not* the source strings. Multiline
// comments retain their lexical context, and both preview and comparison use
// the same deterministic budget and mapping back to physical lines.
fn aligned_edits(
    left: &[Cow<'_, str>],
    right: &[Cow<'_, str>],
    left_rows: &[usize],
    right_rows: &[usize],
    anchors: &[[usize; 2]],
) -> Result<Vec<Edit>, String> {
    let mut budget = 12_000_000;
    if anchors.is_empty() {
        return Ok(edits(left, right, &mut budget));
    }
    let mut delta = Vec::new();
    let mut previous = [0, 0];
    let (mut x, mut y) = (0, 0);
    for anchor in anchors.iter().copied().map(Some).chain([None]) {
        let (i, j) = if let Some([l, r]) = anchor {
            if l <= previous[0]
                || r <= previous[1]
                || l > left_rows[left.len()]
                || r > right_rows[right.len()]
            {
                return Err("ANCHOR_INVALID".into());
            }
            previous = [l, r];
            (
                left_rows
                    .binary_search(&(l - 1))
                    .map_err(|_| "ANCHOR_FILTERED")?,
                right_rows
                    .binary_search(&(r - 1))
                    .map_err(|_| "ANCHOR_FILTERED")?,
            )
        } else {
            (left.len(), right.len())
        };
        for (a, b) in edits(&left[x..i], &right[y..j], &mut budget) {
            delta.push((x + a.start..x + a.end, y + b.start..y + b.end));
        }
        if anchor.is_some() {
            // A differing anchor stays independently mergeable, even when
            // both neighbouring regions are also replacements.
            if left[i] != right[j] {
                delta.push((i..i + 1, j..j + 1));
            }
            x = i + 1;
            y = j + 1;
        }
    }
    Ok(delta)
}

fn changes(
    left: &Lines<'_>,
    right: &Lines<'_>,
    r: &Rules,
) -> Result<(Vec<Edit>, Vec<[usize; 3]>), String> {
    let options = r.base();
    if r.anchors.is_empty()
        && !r.ignore_case
        && !r.ignore_comments
        && !r.ignore_blank
        && r.ignore_pattern.is_empty()
    {
        return Ok((line_edits(left, right, options), vec![]));
    }
    if r.ignore_pattern.len() > 4096 {
        return Err("RULE_PATTERN".into());
    }
    let regex = if r.ignore_pattern.is_empty() {
        None
    } else {
        Some(
            RegexBuilder::new(&r.ignore_pattern)
                .case_insensitive(r.ignore_case)
                .size_limit(1024 * 1024)
                .dfa_size_limit(1024 * 1024)
                .build()
                .map_err(|_| "RULE_PATTERN".to_string())?,
        )
    };
    let (a, la) = keys(left, r, regex.as_ref());
    let (b, lb) = keys(right, r, regex.as_ref());
    let mut delta = aligned_edits(&a, &b, &la, &lb, &r.anchors)?;
    delta.push((a.len()..a.len(), b.len()..b.len()));
    let (mut result, mut pads) = (Vec::new(), Vec::new());
    let (mut i, mut j, mut x, mut y) = (0, 0, 0, 0);
    // Walk matching and changed rows. An ignored physical line always separates
    // editable spans, so applying one hunk cannot erase a filtered target row.
    for (l, h) in delta {
        loop {
            let (dl, dr) = (la[i] - x, lb[j] - y);
            if dl > dr {
                pads.push([1, lb[j], dl - dr])
            } else if dr > dl {
                pads.push([0, la[i], dr - dl])
            }
            if result.len() + pads.len() > 200_000 {
                return Err("RULE_LIMIT".into());
            }
            x = la[i];
            y = lb[j];
            if i < l.start {
                i += 1;
                j += 1;
                x += 1;
                y += 1;
                continue;
            }
            if i == l.end && j == h.end {
                break;
            }
            let (sx, sy) = (x, y);
            loop {
                if i < l.end {
                    i += 1;
                    x += 1
                }
                if j < h.end {
                    j += 1;
                    y += 1
                }
                if (i == l.end && j == h.end) || la[i] != x || lb[j] != y {
                    break;
                }
            }
            result.push((sx..x, sy..y));
            if result.len() + pads.len() > 200_000 {
                return Err("RULE_LIMIT".into());
            }
        }
    }
    Ok((result, pads))
}

impl Rules {
    fn base(&self) -> Options {
        Options {
            ignore_whitespace: self.ignore_whitespace,
            ignore_eol: self.ignore_eol,
        }
    }
}
pub fn compare(left: &str, right: &str, r: &Rules) -> Result<Compared, String> {
    let (l, h) = (Lines::new(left), Lines::new(right));
    let (delta, spaces) = changes(&l, &h, r)?;
    Ok(Compared {
        moves: moves::detect(&l, &h, &delta),
        diff: describe(&l, &h, r.base(), delta),
        spaces,
    })
}
pub fn merge(
    left: &str,
    right: &str,
    r: &Rules,
    index: usize,
    to_right: bool,
) -> Result<String, String> {
    let (l, h) = (Lines::new(left), Lines::new(right));
    let (delta, _) = changes(&l, &h, r)?;
    apply(&l, &h, &delta, index, to_right)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn comments_inside_quotes_and_blocks() {
        let r = Rules {
            ignore_comments: true,
            ignore_case: true,
            ..Rules::default()
        };
        assert!(compare(
            "/* header\nend */\nconst url='http://a'; // x\n",
            "CONST URL='http://a';\n",
            &r
        )
        .unwrap()
        .diff
        .hunks
        .is_empty());
        assert_eq!(
            compare("'https://a'", "'https://b'", &r)
                .unwrap()
                .diff
                .hunks
                .len(),
            1
        );
    }
    #[test]
    fn excluded_rows_survive_replacements() {
        let r = Rules {
            ignore_blank: true,
            ignore_pattern: "^time=".into(),
            ..Rules::default()
        };
        let a = "x\n\ntime=1\ny\n";
        let b = "X\ntime=2\nY\n";
        let out = compare(a, b, &r).unwrap();
        assert_eq!(out.diff.hunks.len(), 2);
        assert_eq!(out.spaces, vec![[1, 2, 1]]);
        assert_eq!(merge(a, b, &r, 1, true).unwrap(), "X\ntime=2\ny\n");
        assert_eq!(merge(a, b, &r, 0, false).unwrap(), "X\n\ntime=1\ny\n");
    }
    #[test]
    fn empty_side_and_invalid_rules() {
        let mut r = Rules {
            ignore_blank: true,
            ..Rules::default()
        };
        assert_eq!(merge("a\n", "\n", &r, 0, true).unwrap(), "\na\n");
        r.ignore_pattern = "[".into();
        assert!(compare("a", "b", &r).is_err());
    }
    #[test]
    fn varied_syntax() {
        for (style, source) in [
            ("hash", "x #ok\n"),
            ("sql", "x --ok\n"),
            ("xml", "x <!-- ok -->\n"),
        ] {
            let r = Rules {
                ignore_comments: true,
                comment_style: style.into(),
                ..Rules::default()
            };
            assert!(compare(source, "x\n", &r).unwrap().diff.hunks.is_empty())
        }
    }
}
