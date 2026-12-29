//! Streaming physical-line alignment. Indexing a long line never retains
//! its text. Only relative gaps survive after both lookahead windows drain.
use super::{Codec, Source};
use std::{
    collections::{hash_map::DefaultHasher, HashMap, VecDeque},
    hash::Hasher,
};

const LOOKAHEAD: usize = 4096;
const MAX_PENDING: usize = 65536;
#[derive(Default)]
pub(super) struct Pending {
    queue: VecDeque<Line>,
    hasher: DefaultHasher,
    segments: u64,
}

#[derive(Clone, Copy)]
struct Line {
    key: u64,
    segments: u64,
}

impl Pending {
    pub fn full(&self) -> bool {
        self.queue.len() >= MAX_PENDING
    }

    pub fn push(&mut self, codec: Codec, body: &[u8], wrap: bool) {
        // Hashing only proposes alignment anchors. Visible differences and
        // navigation always compare the original slices, including line endings.
        match codec {
            Codec::Utf8(_) => self.hasher.write(body),
            _ => match codec.text(body) {
                Ok(decoded) => self.hasher.write(decoded.as_bytes()),
                Err(_) => self.hasher.write(body),
            },
        }
        self.segments += 1;
        if !wrap {
            self.queue.push_back(Line {
                key: self.hasher.finish(),
                segments: self.segments,
            });
            self.hasher = DefaultHasher::new();
            self.segments = 0;
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub(super) struct Run {
    pub row: u64,
    pub height: u64,
    first: [u64; 2],
    pub present: [bool; 2],
}

impl Run {
    pub fn project(self, visual: u64, side: usize) -> u64 {
        self.first[side]
            + if self.present[side] {
                visual - self.row
            } else {
                0
            }
    }
}

#[derive(Default)]
pub(super) struct Alignment {
    runs: Vec<Run>,
    consumed: [u64; 2],
    pub rows: u64,
    // Rows ahead of the last committed anchor. An unmatched region can span
    // arbitrarily many windows without retaining its text or every line key.
    deferred: [u64; 2],
}

impl Alignment {
    fn append(&mut self, present: [bool; 2], height: u64) {
        if height == 0 {
            return;
        }
        if let Some(last) = self.runs.last_mut().filter(|r| r.present == present) {
            last.height += height;
        } else {
            self.runs.push(Run {
                row: self.rows,
                first: self.consumed,
                height,
                present,
            });
        }
        for (advance, total) in present.into_iter().zip(&mut self.consumed) {
            if advance {
                *total += height;
            }
        }
        self.rows += height;
    }

    fn pair(&mut self, left: u64, right: u64) {
        self.append([true, true], left.min(right));
        self.append([true, false], left.saturating_sub(right));
        self.append([false, true], right.saturating_sub(left));
    }

    pub fn bytes(&self) -> usize {
        self.runs.capacity() * std::mem::size_of::<Run>()
    }

    pub fn run(&self, row: u64) -> Option<Run> {
        self.runs
            .get(self.runs.partition_point(|r| r.row + r.height <= row))
            .copied()
    }

    pub fn before(&self, visual: u64, side: usize) -> u64 {
        self.run(visual)
            .map_or(self.consumed[side], |r| r.project(visual, side))
    }

    pub fn visual(&self, row: u64, side: usize) -> u64 {
        let i = self
            .runs
            .partition_point(|r| r.project(r.row + r.height, side) <= row);
        self.runs
            .get(i)
            .map_or(0, |r| r.row + (row - r.first[side]))
    }

    fn flush_unmatched(&mut self, l: u64, r: u64) {
        let [a, b] = std::mem::take(&mut self.deferred);
        self.pair(a + l, b + r);
    }

    pub fn advance(&mut self, sources: &mut [Option<Source>; 2]) {
        let [Some(left), Some(right)] = sources else {
            for source in sources.iter_mut().flatten() {
                source.pending = Pending::default();
            }
            return;
        };
        if left.codec == Codec::Binary || right.codec == Codec::Binary {
            left.pending = Pending::default();
            right.pending = Pending::default();
            return;
        }
        let (le, re) = (left.ready(), right.ready());
        let remaining = [
            left.meta.len() - left.end.byte,
            right.meta.len() - right.end.byte,
        ];
        let (l, r) = (&mut left.pending.queue, &mut right.pending.queue);
        loop {
            if l.is_empty() || r.is_empty() {
                if (l.is_empty() && le) || (r.is_empty() && re) {
                    self.flush_unmatched(drain(l, l.len()), drain(r, r.len()));
                }
                break;
            }
            if l[0].key == r[0].key {
                if self.deferred != [0, 0] {
                    self.flush_unmatched(0, 0);
                }
                self.pair(
                    l.pop_front().unwrap().segments,
                    r.pop_front().unwrap().segments,
                );
                continue;
            }
            if (!le && l.len() < LOOKAHEAD) || (!re && r.len() < LOOKAHEAD) {
                break;
            }
            let full = (le || l.len() == MAX_PENDING) && (re || r.len() == MAX_PENDING);
            // An incomplete read is not a real boundary. Start with the local
            // window, then wait for both queues before searching the wider one.
            if let Some((a, b)) = anchor(l, r, if full { MAX_PENDING } else { LOOKAHEAD }, le && re)
            {
                if self.deferred != [0, 0] {
                    self.flush_unmatched(drain(l, a), drain(r, b));
                    continue;
                }
                for _ in 0..a.min(b) {
                    self.pair(
                        l.pop_front().unwrap().segments,
                        r.pop_front().unwrap().segments,
                    );
                }
                if a > b {
                    self.pair(drain(l, a - b), 0);
                }
                if b > a {
                    self.pair(0, drain(r, b - a));
                }
                continue;
            }
            if !full {
                break;
            }
            if le && re {
                self.flush_unmatched(drain(l, l.len()), drain(r, r.len()));
                break;
            }
            // During a long one-sided insert retain the other side's original
            // anchor window. Size is only a scheduling hint. We do not commit
            // a guessed gap until a common context or EOF has been observed.
            let advance = match (le, re) {
                (true, false) => [false, true],
                (false, true) => [true, false],
                _ => {
                    let longer = usize::from(remaining[1] > remaining[0]);
                    let delta = remaining[0].abs_diff(remaining[1]);
                    if delta > FIRST_HINT {
                        [longer == 0, longer == 1]
                    } else {
                        [true, true]
                    }
                }
            };
            if advance[0] {
                self.deferred[0] += drain(l, MAX_PENDING / 2);
            }
            if advance[1] {
                self.deferred[1] += drain(r, MAX_PENDING / 2);
            }
            break;
        }
        if le && re {
            debug_assert!(l.is_empty() && r.is_empty());
            debug_assert_eq!(self.consumed, [left.end.row, right.end.row]);
            left.pending = Pending::default();
            right.pending = Pending::default();
        }
    }
}

const FIRST_HINT: u64 = 64 * 1024;
fn drain(queue: &mut VecDeque<Line>, n: usize) -> u64 {
    queue.drain(..n).map(|v| v.segments).sum()
}

fn streak(l: &VecDeque<Line>, r: &VecDeque<Line>, a: usize, b: usize) -> usize {
    (0..12)
        .take_while(|i| a + i < l.len() && b + i < r.len() && l[a + i].key == r[b + i].key)
        .count()
}

// A shared separator or heartbeat is a weak anchor. Prefer contiguous context
// over individual keys, even when the first possible match is very close.
// Each expansion builds a single index, keeping disjoint inputs subquadratic.
fn anchor(
    l: &VecDeque<Line>,
    r: &VecDeque<Line>,
    window: usize,
    eof: bool,
) -> Option<(usize, usize)> {
    let mut weak = None;
    for i in 1..=6 {
        for (a, b) in [(0, i), (i, 0), (i, i)] {
            let n = streak(l, r, a, b);
            if n >= 6 || (eof && n > 0 && a + n == l.len() && b + n == r.len()) {
                return Some((a, b));
            }
            if n > 0 && weak.is_none() {
                weak = Some((a, b));
            }
        }
    }
    let max = l.len().max(r.len()).min(window);
    let mut limit = 64.min(max);
    loop {
        let mut positions = HashMap::with_capacity(limit.min(r.len()));
        let triple = |q: &VecDeque<Line>, at: usize| [q[at].key, q[at + 1].key, q[at + 2].key];
        for j in 0..limit.min(r.len().saturating_sub(2)) {
            positions.entry(triple(r, j)).or_insert(j);
        }
        let winner = (0..limit.min(l.len().saturating_sub(2)))
            .filter_map(|i| {
                let &j = positions.get(&triple(l, i))?;
                let n = streak(l, r, i, j);
                Some((i + j + 2 * (12 - n), i.abs_diff(j), i, j))
            })
            .min();
        if let Some((_, _, i, j)) = winner {
            return Some((i, j));
        }
        if limit == max {
            break;
        }
        limit = (limit * 8).min(max);
    }
    // A lone equal row in a dense stream is frequently a periodic heartbeat.
    // Trust such anchors only for small terminal edits, where a later full
    // window cannot reveal a stronger alignment.
    if !eof {
        return None;
    }
    if max <= 64 && weak.is_some() {
        return weak;
    }
    // Also recover a short common suffix at EOF.
    let mut suffix = 0;
    while suffix < l.len().min(r.len()).min(2)
        && l[l.len() - 1 - suffix].key == r[r.len() - 1 - suffix].key
    {
        suffix += 1;
    }
    if suffix > 0 {
        return Some((l.len() - suffix, r.len() - suffix));
    }
    None
}
