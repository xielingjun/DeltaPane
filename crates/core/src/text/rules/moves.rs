//! Advisory matches between deleted and inserted runs. They never change a
//! merge range. Index neighbouring substantive lines rather than all pairs of
//! changed rows, which can be quadratic on repeated code and large logs.
use super::{Edit, Lines};
use serde::Serialize;
use std::{collections::hash_map::Entry, collections::HashMap, ops::Range};

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MovedBlock {
    pub left_start: usize,
    pub right_start: usize,
    pub len: usize,
}

#[derive(Clone, Copy)]
struct Location {
    edit: usize,
    row: usize,
}

enum Seed {
    Left(Location),
    Both(Location, Location),
    Ambiguous,
}

// Keep the distance as well as the two lines. Punctuation between the two
// (including braces on their own lines) is checked again before extending.
fn pairs<'a, 'b>(
    lines: &'b Lines<'a>,
    rows: Range<usize>,
) -> impl Iterator<Item = ((&'a str, &'a str, usize), usize)> + 'b {
    let mut prev = None;
    rows.filter_map(move |i| {
        let text = lines.row(i).trim();
        if !text.chars().any(char::is_alphanumeric) {
            return None;
        }
        let (start, first) = prev.replace((i, text))?;
        Some(((first, text, i - start), start))
    })
}

pub(super) fn detect(left: &Lines<'_>, right: &Lines<'_>, edits: &[Edit]) -> Vec<MovedBlock> {
    if edits.len() < 2
        || !edits.iter().any(|(l, _)| l.len() >= 2)
        || !edits.iter().any(|(_, r)| r.len() >= 2)
    {
        return Vec::new();
    }
    // Bound extra memory independently of document length. Beyond this many
    // distinct seeds, continue checking duplicates and expanding known runs.
    const MAX_SEEDS: usize = 200_000;
    let mut index = HashMap::new();
    for (edit, (l, _)) in edits.iter().enumerate() {
        for (key, row) in pairs(left, l.clone()) {
            let full = index.len() >= MAX_SEEDS;
            match index.entry(key) {
                Entry::Occupied(mut entry) => {
                    entry.insert(Seed::Ambiguous);
                }
                Entry::Vacant(entry) if !full => {
                    entry.insert(Seed::Left(Location { edit, row }));
                }
                _ => {}
            }
        }
    }
    if index.is_empty() {
        return Vec::new();
    }
    for (edit, (_, r)) in edits.iter().enumerate() {
        for (key, row) in pairs(right, r.clone()) {
            if let Some(seed) = index.get_mut(&key) {
                *seed = match *seed {
                    Seed::Left(l) if l.edit != edit => Seed::Both(l, Location { edit, row }),
                    _ => Seed::Ambiguous,
                };
            }
        }
    }
    let mut seeds: Vec<_> = index
        .into_iter()
        .filter_map(|((_, _, distance), seed)| match seed {
            Seed::Both(l, r) => Some((l, r, distance)),
            _ => None,
        })
        .collect();
    if seeds.is_empty() {
        return Vec::new();
    }
    // Stable pairing regardless of hash order. Each changed row participates
    // in at most one move on either side, including for crossing moves.
    seeds.sort_unstable_by_key(|(l, _, _)| l.row);
    let mut moves = Vec::new();
    let mut used = vec![false; right.len()];
    let mut floor = 0;
    for (a, b, distance) in seeds {
        let matches = |x, y: usize| !used[y] && left.row(x).trim() == right.row(y).trim();
        if a.row < floor || !(0..=distance).all(|d| matches(a.row + d, b.row + d)) {
            continue;
        }
        let (l, r) = (&edits[a.edit].0, &edits[b.edit].1);
        let (mut x, mut y) = (a.row, b.row);
        while x > floor.max(l.start) && y > r.start && matches(x - 1, y - 1) {
            x -= 1;
            y -= 1;
        }
        let mut len = a.row + distance + 1 - x;
        while x + len < l.end && y + len < r.end && matches(x + len, y + len) {
            len += 1;
        }
        while left.row(x).trim().is_empty() {
            x += 1;
            y += 1;
            len -= 1;
        }
        while left.row(x + len - 1).trim().is_empty() {
            len -= 1;
        }
        used[y..y + len].fill(true);
        floor = x + len;
        moves.push(MovedBlock {
            left_start: x,
            right_start: y,
            len,
        });
    }
    moves
}
