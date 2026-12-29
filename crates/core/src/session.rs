//! Bounded, read-only file comparisons. A row is a physical line or one
//! code-point-aligned segment of a very long line. Hex rows always have 16 bytes.
//! The sparse checkpoints contain offsets, never file contents.
mod align;
mod export;
mod search;
use crate::files::{check_snapshot, io_error, is_control, open_regular};
use encoding_rs::{Encoding, GB18030, UTF_16BE, UTF_16LE, UTF_8};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    fs::{File, Metadata},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
};

type Result<T> = std::result::Result<T, String>;
const SEGMENT: usize = 1024;
const FIRST: usize = 64 * 1024;
const INDEX_STEP: usize = 4 * 1024 * 1024;
const FIND_STEP: u64 = 2 * 1024 * 1024;
const MAX_PAGE: u64 = 128;
const HEX: u64 = 16;
const MAX_SESSIONS: usize = 8;

#[derive(Debug, Serialize)]
pub struct Probe {
    pub size: u64,
    pub paged: bool,
    pub binary: bool,
}

/// Keep the ordinary editor for small files. Detect giant lines even if they
/// start late, and avoid loading huge documents just to decide which view to use.
pub fn probe(path: &Path) -> Result<Probe> {
    let mut file = open_regular(path, false)?;
    let meta = file.metadata().map_err(io_error)?;
    let size = meta.len();
    let mut paged = size > 32 * 1024 * 1024;
    let mut sample = vec![0; size.min(FIRST as u64) as usize];
    file.read_exact(&mut sample).map_err(io_error)?;
    let codec = Codec::detect(&sample, "auto", size)?;
    let binary = matches!(codec, Codec::Binary);
    if !paged && !binary && size > 256 * 1024 {
        let mut offset = codec.skip();
        let mut line_len = 0;
        let mut lines = 0;
        while offset < size && !paged {
            let data = read_at(&mut file, offset, size, FIRST + SEGMENT + 4)?;
            let mut idx = 0;
            while idx < data.len().min(FIRST) {
                let part = codec.segment(&data[idx..], offset + data.len() as u64 == size);
                line_len += part.body;
                if line_len > 256 * 1024 {
                    paged = true;
                    break;
                }
                if !part.wrap {
                    lines += 1;
                    line_len = 0;
                    if lines > 2_000_000 {
                        paged = true;
                        break;
                    }
                }
                idx += part.total;
            }
            offset += idx as u64;
        }
    }
    check_snapshot(path, &meta, size)?;
    Ok(Probe {
        size,
        paged,
        binary,
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Codec {
    Utf8(bool),
    Gb,
    Utf16 { le: bool, bom: bool },
    Binary,
}

struct Part {
    body: usize,
    total: usize,
    wrap: bool,
}

impl Codec {
    fn detect(sample: &[u8], requested: &str, size: u64) -> Result<Self> {
        let le = sample.starts_with(b"\xff\xfe");
        let be = sample.starts_with(b"\xfe\xff");
        let utf8 = sample.starts_with(b"\xef\xbb\xbf");
        match requested {
            "UTF-8" => Ok(Self::Utf8(utf8)),
            "GB18030" => Ok(Self::Gb),
            "UTF-16LE" if !be => Ok(Self::Utf16 { le: true, bom: le }),
            "UTF-16BE" if !le => Ok(Self::Utf16 { le: false, bom: be }),
            "auto" if le || be => Ok(Self::Utf16 { le, bom: true }),
            "auto" if sample.iter().copied().any(is_control) => Ok(Self::Binary),
            "auto" => {
                let partial = sample.len() as u64 != size;
                let valid = match std::str::from_utf8(sample) {
                    Ok(_) => true,
                    Err(e) => partial && e.error_len().is_none(),
                };
                if valid {
                    return Ok(Self::Utf8(utf8));
                }
                // A partial trailing character at the sample boundary is fine.
                let mut decoder = GB18030.new_decoder_without_bom_handling();
                let mut out = vec![0; sample.len() * 4 + 16];
                let (result, read, _) =
                    decoder.decode_to_utf8_without_replacement(sample, &mut out, !partial);
                if matches!(result, encoding_rs::DecoderResult::InputEmpty) && read == sample.len()
                {
                    Ok(Self::Gb)
                } else {
                    Ok(Self::Binary)
                }
            }
            _ => Err("FILE_DECODE".into()),
        }
    }

    fn skip(self) -> u64 {
        match self {
            Self::Utf8(true) => 3,
            Self::Utf16 { bom: true, .. } => 2,
            _ => 0,
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Utf8(false) => "UTF-8",
            Self::Utf8(true) => "UTF-8 BOM",
            Self::Gb => "GB18030",
            Self::Utf16 { le: true, .. } => "UTF-16LE",
            Self::Utf16 { le: false, .. } => "UTF-16BE",
            Self::Binary => "binary",
        }
    }

    fn encoding(self) -> Result<&'static Encoding> {
        match self {
            Self::Utf8(_) => Ok(UTF_8),
            Self::Gb => Ok(GB18030),
            Self::Utf16 { le: true, .. } => Ok(UTF_16LE),
            Self::Utf16 { le: false, .. } => Ok(UTF_16BE),
            Self::Binary => Err("FILE_BINARY".into()),
        }
    }

    fn text(self, data: &[u8]) -> Result<std::borrow::Cow<'_, str>> {
        let s = self
            .encoding()?
            .decode_without_bom_handling_and_without_replacement(data)
            .ok_or("FILE_DECODE")?;
        if s.bytes().any(is_control) {
            return Err("FILE_DECODE".into());
        }
        Ok(s)
    }

    /// A caller supplies at least SEGMENT + 4 bytes of lookahead unless at EOF.
    /// Always consume at least one byte, even in an invalid encoding. Validation
    /// when displaying a page is strict. Hex remains available on decode errors.
    fn segment(self, buf: &[u8], eof: bool) -> Part {
        debug_assert!(!buf.is_empty());
        let mut n = buf.len().min(SEGMENT);
        match self {
            Self::Utf16 { le, .. } => {
                let unit = |pos| {
                    let b = [buf[pos], buf[pos + 1]];
                    if le {
                        u16::from_le_bytes(b)
                    } else {
                        u16::from_be_bytes(b)
                    }
                };
                let mut pos = 0;
                while pos <= SEGMENT && pos + 1 < buf.len() {
                    let x = unit(pos);
                    if x == 10 || x == 13 {
                        let pair = x == 13 && pos + 3 < buf.len() && unit(pos + 2) == 10;
                        return Part {
                            body: pos,
                            total: pos + if pair { 4 } else { 2 },
                            wrap: false,
                        };
                    }
                    pos += 2;
                }
                if buf.len() > n && (0xd800..=0xdbff).contains(&unit(n - 2)) {
                    n -= 2;
                }
            }
            _ => {
                if let Some(i) = buf[..buf.len().min(SEGMENT + 1)]
                    .iter()
                    .position(|&b| b == b'\r' || b == b'\n')
                {
                    let pair = buf[i] == b'\r' && buf.get(i + 1) == Some(&b'\n');
                    return Part {
                        body: i,
                        total: i + 1 + usize::from(pair),
                        wrap: false,
                    };
                }
                if buf.len() > n {
                    if self == Self::Gb {
                        let mut pos = 0;
                        while pos < n {
                            let width = if !(0x81..=0xfe).contains(&buf[pos]) {
                                1
                            } else if buf[pos + 1].is_ascii_digit() {
                                4
                            } else {
                                2
                            };
                            if pos + width > n {
                                break;
                            }
                            pos += width;
                        }
                        n = pos;
                    } else {
                        // An invalid run of continuation bytes must not stall.
                        while n > SEGMENT - 3 && buf[n] & 0xc0 == 0x80 {
                            n -= 1;
                        }
                    }
                }
            }
        }
        Part {
            body: n,
            total: n,
            wrap: !eof || n < buf.len(),
        }
    }
}

#[derive(Default, Clone, Copy, Debug)]
struct Mark {
    row: u64,
    line: u64,
    byte: u64,
    continued: bool,
}

impl Mark {
    fn step(&mut self, part: &Part) {
        self.byte += part.total as u64;
        self.row += 1;
        self.line += u64::from(!part.wrap);
        self.continued = part.wrap;
    }
}

fn read_at(file: &mut File, offset: u64, size: u64, amount: usize) -> Result<Vec<u8>> {
    let mut bytes = vec![0; size.saturating_sub(offset).min(amount as u64) as usize];
    file.seek(SeekFrom::Start(offset)).map_err(io_error)?;
    file.read_exact(&mut bytes).map_err(io_error)?;
    Ok(bytes)
}

struct Source {
    file: File,
    path: PathBuf,
    meta: Metadata,
    codec: Codec,
    marks: Vec<Mark>,
    end: Mark,
    pending: align::Pending,
}

impl Source {
    fn open(path: PathBuf, encoding: &str) -> Result<Self> {
        let mut file = open_regular(&path, false)?;
        let meta = file.metadata().map_err(io_error)?;
        if meta.len() > 9_007_199_254_740_991 {
            return Err("FILE_LARGE".into());
        }
        let sample = read_at(&mut file, 0, meta.len(), FIRST)?;
        let codec = Codec::detect(&sample, encoding, meta.len())?;
        let end = Mark {
            byte: codec.skip(),
            ..Mark::default()
        };
        let mut src = Self {
            file,
            path,
            meta,
            codec,
            marks: vec![end],
            pending: Default::default(),
            end,
        };
        src.extend(FIRST)?;
        src.check()?;
        Ok(src)
    }

    fn check(&self) -> Result<()> {
        check_snapshot(&self.path, &self.meta, self.meta.len())
    }

    fn ready(&self) -> bool {
        self.end.byte == self.meta.len() || self.codec == Codec::Binary
    }

    fn extend(&mut self, budget: usize) -> Result<()> {
        if self.ready() || self.pending.full() {
            return Ok(());
        }
        let origin = self.end.byte;
        let data = read_at(
            &mut self.file,
            origin,
            self.meta.len(),
            budget + SEGMENT + 4,
        )?;
        let eof = origin + data.len() as u64 == self.meta.len();
        let mut i = 0;
        while i < data.len().min(budget) && !self.pending.full() {
            let part = self.codec.segment(&data[i..], eof);
            self.pending
                .push(self.codec, &data[i..i + part.body], part.wrap);
            self.end.step(&part);
            let last = self.marks.last().unwrap();
            if self.end.row - last.row >= 512 || self.end.byte - last.byte >= FIRST as u64 {
                self.marks.push(self.end);
            }
            i += part.total;
        }
        Ok(())
    }

    fn rows(&self, hex: bool) -> u64 {
        if hex {
            self.meta.len().div_ceil(HEX)
        } else {
            self.end.row
        }
    }

    fn mark(&self, row: u64) -> Mark {
        self.marks[self.marks.partition_point(|m| m.row <= row) - 1]
    }

    fn status(&self) -> Value {
        json!({
            "size":self.meta.len(), "encoding":self.codec.label(), "indexed": self.end.byte,
            "rows":self.end.row, "lines":self.end.line + u64::from(self.end.continued),
            "anchors":self.marks.len(), "indexBytes":self.marks.capacity()*std::mem::size_of::<Mark>()
        })
    }

    // A single sparse interval is sufficient to resolve any indexed line/byte.
    fn locate(&mut self, pos: u64, by_line: bool) -> Result<u64> {
        if !self.ready() || self.codec == Codec::Binary {
            return Err("SESSION_INDEX".into());
        }
        if self.end.row == 0 {
            return Ok(0);
        }
        let predicate = |m: &Mark| {
            if by_line {
                m.line < pos || (m.line == pos && !m.continued)
            } else {
                m.byte <= pos
            }
        };
        let mut cursor = self.marks[self.marks.partition_point(predicate).saturating_sub(1)];
        let data = read_at(
            &mut self.file,
            cursor.byte,
            self.meta.len(),
            FIRST + 2 * SEGMENT + 8,
        )?;
        let eof = cursor.byte + data.len() as u64 == self.meta.len();
        let mut i = 0;
        while i < data.len() {
            if by_line && cursor.line >= pos {
                break;
            }
            let part = self.codec.segment(&data[i..], eof);
            if !by_line && cursor.byte + part.total as u64 > pos {
                break;
            }
            cursor.step(&part);
            i += part.total;
        }
        Ok(cursor.row.min(self.end.row - 1))
    }

    // Limit each search to a bounded number of rows and bytes, in both directions.
    fn budget(&self, start: u64, reverse: bool) -> u64 {
        if start >= self.end.row {
            return if reverse {
                start - self.end.row + 1
            } else {
                u64::MAX
            };
        }
        let here = self.mark(start);
        if reverse {
            let first = self
                .marks
                .partition_point(|m| m.byte + FIND_STEP < here.byte);
            start + 1 - self.marks[first].row
        } else {
            let last = self
                .marks
                .partition_point(|m| m.byte <= here.byte + FIND_STEP);
            self.marks.get(last).unwrap_or(&self.end).row - start
        }
    }

    fn block(&mut self, start: u64, count: u64, hex: bool) -> Result<Block> {
        let finish = self.rows(hex).min(start + count);
        if start >= finish {
            return Ok(Block::empty());
        }
        if hex {
            return Ok(Block {
                data: read_at(
                    &mut self.file,
                    start * HEX,
                    self.meta.len(),
                    ((finish - start) * HEX) as usize,
                )?,
                origin: start * HEX,
                marks: vec![],
                codec: self.codec,
                hex: true,
            });
        }
        if self.codec == Codec::Binary {
            return Err("FILE_BINARY".into());
        }
        let mut cursor = self.mark(start);
        let origin = cursor.byte;
        let end_idx = self.marks.partition_point(|m| m.row < finish);
        let high = self.marks.get(end_idx).unwrap_or(&self.end).byte;
        let data = read_at(
            &mut self.file,
            origin,
            self.meta.len(),
            (high - origin) as usize + SEGMENT + 4,
        )?;
        let eof = origin + data.len() as u64 == self.meta.len();
        let mut marks = Vec::with_capacity((finish - start + 1) as usize);
        while cursor.row < finish {
            if cursor.row >= start {
                marks.push(cursor);
            }
            let i = (cursor.byte - origin) as usize;
            if i >= data.len() {
                return Err("FILE_CHANGED".into());
            }
            let part = self.codec.segment(&data[i..], eof);
            cursor.step(&part);
        }
        marks.push(cursor);
        Ok(Block {
            data,
            origin,
            marks,
            codec: self.codec,
            hex: false,
        })
    }
}

struct Block {
    data: Vec<u8>,
    origin: u64,
    marks: Vec<Mark>,
    codec: Codec,
    hex: bool,
}

impl Block {
    fn empty() -> Self {
        Self {
            data: Vec::new(),
            origin: 0,
            marks: Vec::new(),
            codec: Codec::Binary,
            hex: false,
        }
    }

    fn raw(&self, i: usize) -> Option<&[u8]> {
        if self.hex {
            let start = i * HEX as usize;
            let end = (start + HEX as usize).min(self.data.len());
            self.data.get(start..end).filter(|s| !s.is_empty())
        } else {
            let a = self.marks.get(i)?.byte - self.origin;
            let b = self.marks.get(i + 1)?.byte - self.origin;
            self.data.get(a as usize..b as usize)
        }
    }

    fn changed(&self, other: &Self, i: usize, j: usize) -> Result<bool> {
        match (self.raw(i), other.raw(j)) {
            (Some(a), Some(b)) if self.hex || self.codec == other.codec => Ok(a != b),
            (Some(a), Some(b)) => Ok(self.codec.text(a)? != other.codec.text(b)?),
            (None, None) => Ok(false),
            _ => Ok(true),
        }
    }

    fn cell(&self, i: usize) -> Result<Value> {
        let Some(raw) = self.raw(i) else {
            return Ok(Value::Null);
        };
        if self.hex {
            return Ok(json!({"offset":self.origin+i as u64*HEX,"bytes":raw}));
        }
        let mark = self.marks[i];
        let value = self.codec.text(raw)?;
        let (content, eol) = if let Some(t) = value.strip_suffix("\r\n") {
            (t, "CRLF")
        } else if let Some(t) = value.strip_suffix('\r') {
            (t, "CR")
        } else if let Some(t) = value.strip_suffix('\n') {
            (t, "LF")
        } else {
            (value.as_ref(), "")
        };
        Ok(
            json!({"offset":mark.byte, "line":mark.line+1,"continued":mark.continued,
            "text":content,"eol":eol, "wrap":self.marks[i+1].continued}),
        )
    }
}

struct Comparison {
    sources: [Option<Source>; 2],
    alignment: align::Alignment,
    preview: Option<export::Preview>,
}

impl Comparison {
    fn aligned(&self) -> bool {
        self.sources.iter().all(|s| {
            s.as_ref()
                .is_some_and(|s| s.ready() && s.codec != Codec::Binary)
        })
    }
    fn visual(&self, side: usize, row: u64) -> u64 {
        if self.aligned() {
            self.alignment.visual(row, side)
        } else {
            row
        }
    }

    fn status(&self, id: u64) -> Value {
        let side = |i: usize| self.sources[i].as_ref().map(Source::status);
        json!({"id":id,"files":[side(0),side(1)],
            "ready":self.sources.iter().flatten().all(Source::ready),
            "alignedRows":self.aligned().then_some(self.alignment.rows),
            "alignmentBytes": self.alignment.bytes(),
            "binary":self.sources.iter().flatten().any(|x| x.codec == Codec::Binary)})
    }

    fn rows(&self, hex: bool) -> Result<u64> {
        if !hex && self.aligned() {
            return Ok(self.alignment.rows);
        }
        let files = self.sources.iter().flatten();
        if !hex && files.clone().any(|s| s.codec == Codec::Binary) {
            return Err("FILE_BINARY".into());
        }
        // Only expose rows for which both files have a definite answer. Never
        // mark a line as missing simply because the other index is incomplete.
        Ok(if hex || files.clone().all(Source::ready) {
            files.map(|s| s.rows(hex)).max().unwrap_or(0)
        } else {
            files
                .filter(|s| !s.ready())
                .map(|s| s.rows(hex))
                .min()
                .unwrap_or(0)
        })
    }

    fn blocks(&mut self, start: [u64; 2], count: [u64; 2], hex: bool) -> Result<[Block; 2]> {
        let mut blocks = [Block::empty(), Block::empty()];
        for (i, (slot, src)) in blocks.iter_mut().zip(self.sources.iter_mut()).enumerate() {
            if let Some(src) = src {
                *slot = src.block(start[i], count[i], hex)?;
            }
        }
        Ok(blocks)
    }

    fn page(&mut self, start: u64, count: u64, hex: bool) -> Result<Value> {
        if !(1..=MAX_PAGE).contains(&count) {
            return Err("SESSION_LIMIT".into());
        }
        let rows = self.rows(hex)?;
        let n = rows.saturating_sub(start).min(count);
        if n == 0 {
            return Ok(Value::Array(vec![]));
        }
        let aligned = !hex && self.aligned();
        let offsets = |row| {
            if aligned {
                [self.alignment.before(row, 0), self.alignment.before(row, 1)]
            } else {
                [row, row]
            }
        };
        let first = offsets(start);
        let end = offsets(start + n);
        let [left, right] = self.blocks(first, [end[0] - first[0], end[1] - first[1]], hex)?;
        let mut cells = Vec::with_capacity(n as usize);
        let compare = self.sources.iter().all(Option::is_some) && (hex || aligned);
        for i in 0..n {
            let visual = start + i;
            let run = aligned.then(|| self.alignment.run(visual)).flatten();
            let index = |side: usize| {
                run.map_or(Some(i as usize), |r| {
                    r.present[side].then(|| (r.project(visual, side) - first[side]) as usize)
                })
            };
            let (l, r) = (index(0), index(1));
            let changed = compare
                && match (l, r) {
                    (Some(a), Some(b)) => left.changed(&right, a, b)?,
                    _ => true,
                };
            cells.push(json!({
                "left":l.map(|a|left.cell(a)).transpose()?,
                "right":r.map(|b|right.cell(b)).transpose()?,
                "changed":changed
            }));
        }
        Ok(Value::Array(cells))
    }

    fn find(&mut self, start: u64, reverse: bool, hex: bool) -> Result<Value> {
        if self.sources.iter().any(Option::is_none) {
            return Err("SESSION_PAIR".into());
        }
        if !hex && !self.sources.iter().flatten().all(Source::ready) {
            return Err("SESSION_INDEX".into());
        }
        let rows = self.rows(hex)?;
        if start >= rows {
            return Ok(json!({"row":null,"next":null}));
        }
        let (budget, offsets) = if hex {
            (FIND_STEP / HEX, [start, start])
        } else {
            let run = self.alignment.run(start).ok_or("SESSION_INDEX")?;
            if run.present != [true, true] {
                return Ok(json!({"row":start,"next":null}));
            }
            let offsets = [run.project(start, 0), run.project(start, 1)];
            let room = if reverse {
                start - run.row + 1
            } else {
                run.row + run.height - start
            };
            let available = self
                .sources
                .iter()
                .flatten()
                .enumerate()
                .map(|(i, s)| s.budget(offsets[i], reverse))
                .min()
                .unwrap_or(0)
                .clamp(1, 32768);
            (available.min(room), offsets)
        };
        let n = budget.min(if reverse { start + 1 } else { rows - start });
        let base = if reverse { start + 1 - n } else { start };
        let [left, right] = self.blocks(offsets.map(|p| p - (start - base)), [n, n], hex)?;
        for i in 0..n {
            let k = if reverse { n - 1 - i } else { i };
            if left.changed(&right, k as usize, k as usize)? {
                return Ok(json!({"row":base+k,"next":null}));
            }
        }
        let next = if reverse {
            base.checked_sub(1)
        } else {
            (base + n < rows).then_some(base + n)
        };
        Ok(json!({"row":null,"next":next}))
    }

    fn check(&self) -> Result<()> {
        self.sources.iter().flatten().try_for_each(Source::check)
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Request {
    Open {
        paths: [String; 2],
        encodings: [String; 2],
    },
    Index {
        id: u64,
    },
    Page {
        id: u64,
        start: u64,
        count: u64,
        hex: bool,
    },
    Find {
        id: u64,
        start: u64,
        reverse: bool,
        hex: bool,
    },
    Locate {
        id: u64,
        side: usize,
        pos: u64,
        by_line: bool,
    },
    Search {
        id: u64,
        side: usize,
        query: String,
        hex: bool,
        reverse: bool,
        from: Option<u64>,
    },
    PreviewExport {
        id: u64,
        side: usize,
        path: PathBuf,
        start: u64,
        end: u64,
    },
    DiscardExport {
        id: u64,
        token: String,
    },
    Export {
        id: u64,
        token: String,
        #[serde(default)]
        confirmed: bool,
    },
    Close {
        id: u64,
    },
}

#[derive(Clone, Default)]
pub struct Pool {
    slots: Arc<Mutex<BTreeMap<u64, Arc<Mutex<Comparison>>>>>,
    next: Arc<AtomicU64>,
}

impl Pool {
    pub fn execute(
        &self,
        request: Request,
        resolve: impl Fn(&Path) -> Result<PathBuf>,
    ) -> Result<Value> {
        let id = match request {
            Request::Open { paths, encodings } => {
                let open = |i: usize| -> Result<Option<Source>> {
                    if paths[i].is_empty() {
                        return Ok(None);
                    }
                    let path = resolve(Path::new(&paths[i]))?;
                    Source::open(path, &encodings[i]).map(Some)
                };
                let mut session = Comparison {
                    sources: [open(0)?, open(1)?],
                    alignment: Default::default(),
                    preview: None,
                };
                if session.sources.iter().all(Option::is_none) {
                    return Err("FILE_PATH".into());
                }
                session.alignment.advance(&mut session.sources);
                let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
                let result = session.status(id);
                let mut slots = self.slots.lock().map_err(|_| "SESSION_BUSY")?;
                if slots.len() >= MAX_SESSIONS {
                    slots.pop_first();
                }
                slots.insert(id, Arc::new(Mutex::new(session)));
                return Ok(result);
            }
            Request::Index { id }
            | Request::Page { id, .. }
            | Request::Find { id, .. }
            | Request::Search { id, .. }
            | Request::PreviewExport { id, .. }
            | Request::DiscardExport { id, .. }
            | Request::Export { id, .. }
            | Request::Locate { id, .. } => id,
            Request::Close { id } => {
                self.slots.lock().map_err(|_| "SESSION_BUSY")?.remove(&id);
                return Ok(Value::Null);
            }
        };
        let slot = self
            .slots
            .lock()
            .map_err(|_| "SESSION_BUSY")?
            .get(&id)
            .cloned()
            .ok_or("SESSION_CLOSED")?;
        let mut session = slot.lock().map_err(|_| "SESSION_BUSY")?;
        session.check()?;
        let result = match request {
            Request::Index { .. } => {
                for src in session.sources.iter_mut().flatten() {
                    src.extend(INDEX_STEP)?;
                }
                let Comparison {
                    alignment, sources, ..
                } = &mut *session;
                alignment.advance(sources);
                session.status(id)
            }
            Request::Page {
                start, count, hex, ..
            } => session.page(start, count, hex)?,
            Request::Find {
                start,
                reverse,
                hex,
                ..
            } => session.find(start, reverse, hex)?,
            Request::Locate {
                side, pos, by_line, ..
            } => {
                let src = session
                    .sources
                    .get_mut(side)
                    .and_then(Option::as_mut)
                    .ok_or("SESSION_PAIR")?;
                let row = src.locate(pos, by_line)?;
                json!(session.visual(side, row))
            }
            Request::Search {
                side,
                query,
                hex,
                reverse,
                from,
                ..
            } => session.search(side, &query, hex, reverse, from)?,
            Request::PreviewExport {
                side,
                path,
                start,
                end,
                ..
            } => {
                session.preview = None;
                session.preview_export(side, resolve(&path)?, start, end)?
            }
            Request::DiscardExport { token, .. } => {
                session.preview.take_if(|p| p.token == token);
                Value::Null
            }
            Request::Export {
                token, confirmed, ..
            } => return session.commit_export(&token, confirmed, &resolve),
            _ => unreachable!(),
        };
        session.check()?;
        Ok(result)
    }
}
