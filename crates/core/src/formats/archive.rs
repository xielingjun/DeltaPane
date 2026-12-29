//! A bounded reader for classic single-disk ZIP archives. Check the central and
//! local headers together and verify the stream length and CRC before use.
use super::{decode, Result, MIB};
use flate2::{Decompress, FlushDecompress, Status};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};

const BAD: &str = "FORMAT_ZIP";
const LIMIT: &str = "FORMAT_LIMIT";
const UNSUPPORTED: &str = "FORMAT_ZIP_TYPE";

fn u16_at(raw: &[u8], offset: usize) -> Result<u16> {
    Ok(u16::from_le_bytes(
        raw.get(offset..offset + 2).ok_or(BAD)?.try_into().unwrap(),
    ))
}
fn u32_at(raw: &[u8], offset: usize) -> Result<u32> {
    Ok(u32::from_le_bytes(
        raw.get(offset..offset + 4).ok_or(BAD)?.try_into().unwrap(),
    ))
}

struct Entry<'a> {
    name: String,
    method: u16,
    compressed: &'a [u8],
    size: usize,
    crc: u32,
}
impl Entry<'_> {
    fn bytes(&self) -> Result<Vec<u8>> {
        let data = match self.method {
            0 => self.compressed.to_vec(),
            8 => {
                // A one-byte sentinel also bounds streams lying about their size.
                let mut dst = vec![0; self.size + 1];
                let mut decoder = Decompress::new(false);
                let state = decoder
                    .decompress(self.compressed, &mut dst, FlushDecompress::Finish)
                    .map_err(|_| BAD)?;
                if state != Status::StreamEnd
                    || decoder.total_in() != self.compressed.len() as u64
                    || decoder.total_out() != self.size as u64
                {
                    return Err(BAD.into());
                }
                dst.truncate(self.size);
                dst
            }
            _ => return Err(UNSUPPORTED.into()),
        };
        if data.len() != self.size || crc32fast::hash(&data) != self.crc {
            return Err(BAD.into());
        }
        Ok(data)
    }
}

fn index(raw: &[u8]) -> Result<Vec<Entry<'_>>> {
    let last = raw.len().checked_sub(22).ok_or(BAD)?;
    let end = (last.saturating_sub(65535)..=last)
        .rev()
        .find(|&i| {
            raw[i..].starts_with(b"PK\x05\x06")
                && u16_at(raw, i + 20).is_ok_and(|n| i + n as usize == last)
        })
        .ok_or(BAD)?;
    let count = u16_at(raw, end + 10)? as usize;
    if u32_at(raw, end + 4)? != 0 || u16_at(raw, end + 8)? as usize != count || count == 65535 {
        return Err(UNSUPPORTED.into());
    }
    if count > 4096 {
        return Err(LIMIT.into());
    }
    let start = u32_at(raw, end + 16)? as usize;
    if start.checked_add(u32_at(raw, end + 12)? as usize) != Some(end) {
        return Err(BAD.into());
    }
    let mut pos = start;
    let mut names = HashSet::new();
    let mut entries = Vec::new();
    let mut declared = 0;
    let mut spans = Vec::new();
    for _ in 0..count {
        if pos + 46 > end || !raw[pos..].starts_with(b"PK\x01\x02") {
            return Err(BAD.into());
        }
        let flags = u16_at(raw, pos + 8)?;
        let method = u16_at(raw, pos + 10)?;
        if !matches!(method, 0 | 8) || flags & !0x080e != 0 || u16_at(raw, pos + 34)? != 0 {
            return Err(UNSUPPORTED.into());
        }
        let crc = u32_at(raw, pos + 16)?;
        let packed = u32_at(raw, pos + 20)? as usize;
        let size = u32_at(raw, pos + 24)? as usize;
        let name_len = u16_at(raw, pos + 28)? as usize;
        let offset = u32_at(raw, pos + 42)? as usize;
        if size > 32 * MIB || packed > 64 * MIB || declared + size > 128 * MIB || name_len > 1024 {
            return Err(LIMIT.into());
        }
        declared += size;
        if (method == 0 && size != packed)
            || offset.checked_add(30).is_none_or(|n| n > start)
            || !raw[offset..].starts_with(b"PK\x03\x04")
        {
            return Err(BAD.into());
        }
        let name_bytes = raw.get(pos + 46..pos + 46 + name_len).ok_or(BAD)?;
        let name = match std::str::from_utf8(name_bytes) {
            Ok(s) => s.to_string(),
            Err(_) if flags & 0x800 == 0 => {
                decode(name_bytes.to_vec())
                    .filter(|(_, enc)| *enc == "GB18030")
                    .ok_or(UNSUPPORTED)?
                    .0
            }
            _ => return Err(UNSUPPORTED.into()),
        };
        if name.is_empty() || name.chars().any(char::is_control) || !names.insert(name.clone()) {
            return Err(BAD.into());
        }
        if u16_at(raw, offset + 6)? != flags
            || u16_at(raw, offset + 8)? != method
            || u16_at(raw, offset + 26)? as usize != name_len
            || raw.get(offset + 30..offset + 30 + name_len) != Some(name_bytes)
        {
            return Err(BAD.into());
        }
        if flags & 8 == 0
            && (u32_at(raw, offset + 14)? != crc
                || u32_at(raw, offset + 18)? as usize != packed
                || u32_at(raw, offset + 22)? as usize != size)
        {
            return Err(BAD.into());
        }
        let begin = offset + 30 + name_len + u16_at(raw, offset + 28)? as usize;
        if begin + packed > start || (name.ends_with('/') && size != 0) {
            return Err(BAD.into());
        }
        spans.push((offset, begin + packed));
        entries.push(Entry {
            name,
            method,
            compressed: &raw[begin..begin + packed],
            size,
            crc,
        });
        pos += 46 + name_len + u16_at(raw, pos + 30)? as usize + u16_at(raw, pos + 32)? as usize;
    }
    spans.sort_unstable();
    if pos != end || spans.windows(2).any(|pair| pair[0].1 > pair[1].0) {
        return Err(BAD.into());
    }
    Ok(entries)
}
pub(super) fn entries(raw: &[u8]) -> Result<Vec<Value>> {
    let mut out = Vec::new();
    for item in index(raw)? {
        let data = item.bytes()?;
        out.push(json!({"name":item.name, "size":item.size, "hash":blake3::hash(&data).to_hex().as_str()}));
    }
    Ok(out)
}
pub(super) fn text_entry(raw: &[u8], name: &str) -> Result<Value> {
    let item = index(raw)?
        .into_iter()
        .find(|e| e.name == name)
        .ok_or(BAD)?;
    if item.size > MIB || item.name.ends_with('/') {
        return Err("FORMAT_PREVIEW".into());
    }
    let (text, encoding) = decode(item.bytes()?).ok_or("FORMAT_TEXT")?;
    if crate::text::line_count(&text) > 50_000 {
        return Err("FORMAT_PREVIEW".into());
    }
    Ok(json!({"text":text,"encoding":encoding}))
}
pub(super) fn workbook(raw: &[u8]) -> Result<Value> {
    let mut xml = BTreeMap::new();
    let mut total = 0usize;
    for item in index(raw)? {
        if matches!(
            item.name.as_str(),
            "xl/sharedStrings.xml" | "xl/workbook.xml" | "xl/_rels/workbook.xml.rels"
        ) || item.name.starts_with("xl/worksheets/") && item.name.ends_with(".xml")
        {
            total += item.size;
            if total > 12 * MIB || xml.len() >= 131 {
                return Err(LIMIT.into());
            }
            let (s, _) = decode(item.bytes()?).ok_or("FORMAT_XLSX")?;
            if s.contains("<!DOCTYPE") || s.contains("<!ENTITY") {
                return Err("FORMAT_XLSX".into());
            }
            xml.insert(item.name, s);
        }
    }
    if !xml.contains_key("xl/workbook.xml") {
        return Err("FORMAT_XLSX".into());
    }
    Ok(json!({"xml":xml}))
}
