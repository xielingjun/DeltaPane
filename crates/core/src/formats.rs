//! Read-only inputs for local format comparisons. There is no archive extraction
//! API. Member names are in-memory keys, never filesystem paths.
mod archive;
mod picture;

use crate::files::{check_snapshot, decode, io_error, open_regular};
use serde_json::{json, Value};
use std::{io::Read, path::Path};

const MIB: usize = 1024 * 1024;
type Result<T> = std::result::Result<T, String>;

fn read_bounded(path: &Path, max: usize) -> Result<Vec<u8>> {
    let file = open_regular(path, false)?;
    let meta = file.metadata().map_err(io_error)?;
    if meta.len() > max as u64 {
        return Err("FORMAT_LIMIT".into());
    }
    let mut data = Vec::with_capacity(meta.len() as usize);
    file.take((max + 1) as u64)
        .read_to_end(&mut data)
        .map_err(io_error)?;
    check_snapshot(path, &meta, data.len() as u64)?;
    Ok(data)
}

pub fn read(path: &Path, kind: &str, entry: Option<&str>, expected: Option<&str>) -> Result<Value> {
    match kind {
        "image" => picture::load(&read_bounded(path, 16 * MIB)?),
        "table" => {
            if path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("xlsx"))
            {
                archive::workbook(&read_bounded(path, 32 * MIB)?)
            } else {
                let (text, encoding) = decode(read_bounded(path, 8 * MIB)?).ok_or("FORMAT_TEXT")?;
                Ok(json!({"text":text,"encoding":encoding}))
            }
        }
        "zip" => {
            let raw = read_bounded(path, 64 * MIB)?;
            let hash = blake3::hash(&raw).to_hex();
            if let Some(name) = entry {
                if expected != Some(hash.as_str()) {
                    return Err("FILE_CHANGED".into());
                }
                archive::text_entry(&raw, name)
            } else {
                Ok(json!({"hash":hash.as_str(),"entries":archive::entries(&raw)?}))
            }
        }
        _ => Err("FORMAT_TYPE".into()),
    }
}

#[cfg(test)]
mod tests;
