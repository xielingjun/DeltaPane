//! Inspect dimensions before sending compressed bytes to a native image decoder.
//! Restrict data URLs to a closed list of raster types.
use super::{Result, MIB};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::{json, Value};

fn be(d: &[u8], n: usize) -> u32 {
    u16::from_be_bytes([d[n], d[n + 1]]) as u32
}
fn le(d: &[u8], n: usize) -> u32 {
    u16::from_le_bytes([d[n], d[n + 1]]) as u32
}
fn jpeg(d: &[u8]) -> Option<(u32, u32)> {
    let mut i = 2;
    while i + 4 <= d.len() && d[i] == 0xff {
        while d.get(i) == Some(&0xff) {
            i += 1
        }
        let marker = *d.get(i)?;
        i += 1;
        if i + 2 > d.len() {
            break;
        }
        let len = be(d, i) as usize;
        if len < 2 || i + len > d.len() {
            break;
        }
        if matches!(marker,0xc0..=0xc3|0xc5..=0xc7|0xc9..=0xcb|0xcd..=0xcf) && len >= 8 {
            return Some((be(d, i + 5), be(d, i + 3)));
        }
        if matches!(marker, 0xda | 0xd9) {
            break;
        }
        i += len;
    }
    None
}
fn identify(d: &[u8]) -> Option<(&'static str, u32, u32)> {
    if d.len() < 30 {
        return None;
    }
    if d.starts_with(b"\x89PNG\r\n\x1a\n") && &d[12..16] == b"IHDR" {
        // Animated frames would make repeated comparison time-dependent.
        let mut pos = 8usize;
        while pos + 12 <= d.len() {
            let n = u32::from_be_bytes(d[pos..pos + 4].try_into().ok()?) as usize;
            match &d[pos + 4..pos + 8] {
                b"acTL" => return None,
                b"IDAT" => break,
                _ => pos = pos.checked_add(12)?.checked_add(n)?,
            }
        }
        return Some((
            "png",
            u32::from_be_bytes(d[16..20].try_into().ok()?),
            u32::from_be_bytes(d[20..24].try_into().ok()?),
        ));
    }
    if d.starts_with(&[255, 216, 255]) {
        let (w, h) = jpeg(d)?;
        return Some(("jpeg", w, h));
    }
    if d.starts_with(b"BM") && u32::from_le_bytes(d[14..18].try_into().ok()?) >= 40 {
        return Some((
            "bmp",
            u32::from_le_bytes(d[18..22].try_into().ok()?),
            i32::from_le_bytes(d[22..26].try_into().ok()?).unsigned_abs(),
        ));
    }
    if d.starts_with(b"RIFF") && &d[8..12] == b"WEBP" {
        let (w, h) = match &d[12..16] {
            b"VP8 " if &d[23..26] == b"\x9d\x01\x2a" => (le(d, 26) & 0x3fff, le(d, 28) & 0x3fff),
            b"VP8L" if d[20] == 0x2f => {
                let bits = u32::from_le_bytes(d[21..25].try_into().ok()?);
                ((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1)
            }
            b"VP8X" if d[20] & 2 == 0 => (
                (le(d, 24) + ((d[26] as u32) << 16)) + 1,
                (le(d, 27) + ((d[29] as u32) << 16)) + 1,
            ),
            _ => return None,
        };
        return Some(("webp", w, h));
    }
    None
}
pub(super) fn load(raw: &[u8]) -> Result<Value> {
    let (kind, w, h) = identify(raw).ok_or("FORMAT_IMAGE")?;
    if w == 0 || h == 0 || w > 8192 || h > 8192 || (w * h) as usize > 8 * MIB {
        return Err("FORMAT_LIMIT".into());
    }
    Ok(json!({"data":format!("data:image/{kind};base64,{}",STANDARD.encode(raw)),"w":w,"h":h}))
}
