//! Every request scans a bounded interval of candidate byte offsets. The
//! additional needle-length lookahead preserves matches across IPC boundaries.
use super::{read_at, Codec, Comparison, Result, Source, FIND_STEP, HEX, MAX_PAGE};
use encoding_rs::GB18030;
use serde_json::{json, Value};

fn needle(codec: Codec, query: &str, hex: bool) -> Result<Vec<u8>> {
    if query.len() > 16384 {
        return Err("SEARCH_LIMIT".into());
    }
    let bytes = if hex {
        let q = query.trim();
        let text: String = q
            .strip_prefix("0x")
            .or_else(|| q.strip_prefix("0X"))
            .unwrap_or(q)
            .chars()
            .filter(|c| !c.is_ascii_whitespace())
            .collect();
        if !text.bytes().all(|b| b.is_ascii_hexdigit()) || !text.len().is_multiple_of(2) {
            return Err("SEARCH_HEX".into());
        }
        (0..text.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&text[i..i + 2], 16).map_err(|_| "SEARCH_HEX".to_owned()))
            .collect::<Result<Vec<_>>>()?
    } else {
        match codec {
            Codec::Utf8(_) => query.as_bytes().to_vec(),
            Codec::Utf16 { le, .. } => query
                .encode_utf16()
                .flat_map(|u| if le { u.to_le_bytes() } else { u.to_be_bytes() })
                .collect(),
            Codec::Gb => {
                let (data, _, bad) = GB18030.encode(query);
                if bad || codec.text(&data)?.as_ref() != query {
                    return Err("FILE_DECODE".into());
                }
                data.into_owned()
            }
            Codec::Binary => return Err("FILE_BINARY".into()),
        }
    };
    if bytes.is_empty() || bytes.len() > 4096 {
        return Err("SEARCH_LIMIT".into());
    }
    Ok(bytes)
}

// KMP bounds the worst case for repetitive logs and long repeated byte strings.
fn find_bytes(
    bytes: &[u8],
    needle: &[u8],
    reverse: bool,
    valid: impl Fn(usize) -> bool,
) -> Option<usize> {
    let mut prefix = vec![0; needle.len()];
    let mut matched = 0;
    for i in 1..needle.len() {
        while matched > 0 && needle[matched] != needle[i] {
            matched = prefix[matched - 1];
        }
        if needle[matched] == needle[i] {
            matched += 1;
        }
        prefix[i] = matched;
    }
    matched = 0;
    let mut found = None;
    for (i, &current) in bytes.iter().enumerate() {
        while matched > 0 && needle[matched] != current {
            matched = prefix[matched - 1];
        }
        if needle[matched] == current {
            matched += 1;
        }
        if matched == needle.len() {
            let at = i + 1 - matched;
            if valid(at) {
                if !reverse {
                    return Some(at);
                }
                found = Some(at);
            }
            matched = prefix[matched - 1];
        }
    }
    found
}

impl Source {
    fn scan(
        &mut self,
        pattern: &[u8],
        lo: u64,
        hi: u64,
        hex: bool,
        reverse: bool,
    ) -> Result<Option<u64>> {
        // GB18030 permits ASCII-range trail bytes. Decode from a known segment
        // boundary so an ASCII query never matches the middle of a character.
        let gb = !hex && self.codec == Codec::Gb;
        let anchor = if gb {
            let row = self.locate(lo, false)?;
            self.block(row, 1, false)?.marks[0].byte
        } else {
            lo
        };
        let bytes = read_at(
            &mut self.file,
            anchor,
            self.meta.len(),
            (hi - anchor) as usize + pattern.len(),
        )?;
        let mut starts = Vec::new();
        if gb {
            starts.resize(bytes.len(), false);
            let mut pos = 0;
            while pos < bytes.len() {
                starts[pos] = true;
                pos += if !(0x81..=0xfe).contains(&bytes[pos]) {
                    1
                } else if bytes.get(pos + 1).is_some_and(u8::is_ascii_digit) {
                    4
                } else {
                    2
                };
            }
        }
        let valid = |i: usize| {
            let pos = anchor + i as u64;
            pos >= lo
                && (hex
                    || match self.codec {
                        Codec::Utf16 { .. } => pos.is_multiple_of(2),
                        Codec::Gb => starts[i],
                        _ => true,
                    })
        };
        Ok(find_bytes(&bytes, pattern, reverse, valid).map(|i| anchor + i as u64))
    }
}

impl Comparison {
    pub(super) fn search(
        &mut self,
        side: usize,
        query: &str,
        hex: bool,
        reverse: bool,
        from: Option<u64>,
    ) -> Result<Value> {
        if !hex && !self.sources.iter().flatten().all(Source::ready) {
            return Err("SESSION_INDEX".into());
        }
        let src = self
            .sources
            .get_mut(side)
            .and_then(Option::as_mut)
            .ok_or("SESSION_PAIR")?;
        let pattern = needle(src.codec, query, hex)?;
        let n = pattern.len() as u64;
        let min = if hex { 0 } else { src.codec.skip() };
        let empty = json!({"hit":null,"next":null});
        let Some(max) = src.meta.len().checked_sub(n) else {
            return Ok(empty);
        };
        if max < min {
            return Ok(empty);
        }
        let (lo, hi) = if reverse {
            let end = from.unwrap_or(max).min(max);
            (end.saturating_sub(FIND_STEP - 1).max(min), end)
        } else {
            let start = from.unwrap_or(min).max(min);
            (start, start.saturating_add(FIND_STEP - 1).min(max))
        };
        if hi < lo {
            return Ok(empty);
        }
        if let Some(byte) = src.scan(&pattern, lo, hi, hex, reverse)? {
            if hex {
                return Ok(json!({"hit":byte,"length":n,"row":byte/HEX,"marks":[]}));
            }
            let row = src.locate(byte, false)?;
            let end_row = src.locate(byte + n - 1, false)?;
            let block = src.block(row, (end_row - row + 1).min(MAX_PAGE), false)?;
            let mut marks = Vec::new();
            for (i, pair) in block.marks.windows(2).enumerate() {
                let raw = block.raw(i).ok_or("FILE_CHANGED")?;
                let start = byte.saturating_sub(pair[0].byte) as usize;
                let end = (byte + n - pair[0].byte).min(raw.len() as u64) as usize;
                if start > end {
                    return Err("FILE_CHANGED".into());
                }
                let column = |n: usize| {
                    block
                        .codec
                        .text(&raw[..n])
                        .map(|v| v.encode_utf16().count())
                };
                marks.push(json!([
                    self.visual(side, row + i as u64),
                    column(start)?,
                    column(end)?
                ]));
            }
            return Ok(json!({"hit":byte,"length":n,"row":self.visual(side,row),"marks":marks}));
        }
        let next = if reverse {
            lo.checked_sub(1).filter(|&n| n >= min)
        } else {
            (hi < max).then_some(hi + 1)
        };
        Ok(json!({"hit":null,"next":next}))
    }
}
