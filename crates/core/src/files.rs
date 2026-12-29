//! Byte-preserving document I/O. A write is either create-only or conditional on
//! an exact byte fingerprint. Successful merges in the editor never call save.

use encoding_rs::{GB18030, UTF_16BE, UTF_16LE};
use serde::Serialize;
use std::borrow::Cow;
use std::fs::{self, File, Metadata, OpenOptions};
use std::io::{self, Read, Write};
use std::path::Path;
use tempfile::NamedTempFile;

/// Upper bound on the on-disk representation of a text buffer. Fingerprints and
/// files with an early binary marker use streaming I/O regardless of file size.
pub const MAX_TEXT_BYTES: usize = 128 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    pub path: String,
    pub text: String,
    pub encoding: String,
    pub hash: String,
    pub binary: bool,
    pub size: u64,
}

/// Check the paths of one saved tab without opening files or enumerating
/// folders. Each actual open still performs its own validation afterwards.
pub fn check_workspace_paths(paths: &[impl AsRef<Path>], folders: bool) -> bool {
    let max = if folders { 2 } else { 3 };
    (1..=max).contains(&paths.len())
        && paths.iter().all(|path| {
            let path = path.as_ref();
            // Trailing separators would make Unix follow a directory symlink.
            let path = if folders {
                path.components().as_path()
            } else {
                path
            };
            path.is_absolute()
                && fs::symlink_metadata(path).is_ok_and(|meta| {
                    !crate::directory::is_link(&meta)
                        && if folders {
                            meta.is_dir()
                        } else {
                            meta.is_file()
                        }
                })
        })
}

pub(crate) fn io_error(error: io::Error) -> String {
    match error.kind() {
        io::ErrorKind::NotFound => "FILE_MISSING".into(),
        io::ErrorKind::AlreadyExists => "FILE_EXISTS".into(),
        _ => format!("FILE_IO: {error}"),
    }
}

fn path_string(path: &Path) -> Result<String, String> {
    if path.file_name().is_none() {
        return Err("FILE_PATH".into());
    }
    path.to_str()
        .map(str::to_owned)
        .ok_or_else(|| "FILE_PATH".into())
}

fn regular(meta: &Metadata) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // FILE_ATTRIBUTE_REPARSE_POINT also covers non-symlink reparse points.
        if meta.file_attributes() & 0x400 != 0 {
            return Err("FILE_LINK".into());
        }
    }
    if meta.is_symlink() {
        return Err("FILE_LINK".into());
    }
    if !meta.is_file() {
        return Err("FILE_TYPE".into());
    }
    Ok(())
}

pub(crate) fn open_regular(path: &Path, for_replace: bool) -> Result<File, String> {
    let meta = fs::symlink_metadata(path).map_err(io_error)?;
    regular(&meta)?;
    if for_replace && meta.permissions().readonly() {
        return Err("FILE_READ_ONLY".into());
    }
    let mut options = OpenOptions::new();
    options.read(true).write(for_replace);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        // Defend against the name becoming a symlink or a FIFO after lstat.
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
    }
    let file = options.open(path).map_err(io_error)?;
    regular(&file.metadata().map_err(io_error)?)?;
    Ok(file)
}

pub(crate) fn check_snapshot(path: &Path, before: &Metadata, bytes: u64) -> Result<(), String> {
    let after = fs::symlink_metadata(path).map_err(|_| "FILE_CHANGED")?;
    regular(&after)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if before.dev() != after.dev() || before.ino() != after.ino() {
            return Err("FILE_CHANGED".into());
        }
    }
    if before.len() != bytes
        || after.len() != bytes
        || before.modified().ok() != after.modified().ok()
    {
        return Err("FILE_CHANGED".into());
    }
    Ok(())
}

fn hash_file(path: &Path, file: &mut File) -> Result<String, String> {
    let before = file.metadata().map_err(io_error)?;
    let mut hasher = blake3::Hasher::new();
    let bytes = io::copy(file, &mut hasher).map_err(io_error)?;
    check_snapshot(path, &before, bytes)?;
    Ok(hasher.finalize().to_hex().to_string())
}

/// Use immediately before asking the user to confirm an existing destination.
/// To create a new file, only FILE_MISSING may be treated as absence.
pub fn fingerprint(path: &Path) -> Result<String, String> {
    hash_file(path, &mut open_regular(path, false)?)
}

pub(crate) fn is_control(byte: u8) -> bool {
    matches!(byte, 0..=8 | 11 | 14..=26 | 28..=31 | 127)
}

pub(crate) fn decode(bytes: Vec<u8>) -> Option<(String, &'static str)> {
    let (text, encoding) = if let Some(body) = bytes.strip_prefix(b"\xff\xfe") {
        (
            UTF_16LE
                .decode_without_bom_handling_and_without_replacement(body)?
                .into_owned(),
            "UTF-16LE",
        )
    } else if let Some(body) = bytes.strip_prefix(b"\xfe\xff") {
        (
            UTF_16BE
                .decode_without_bom_handling_and_without_replacement(body)?
                .into_owned(),
            "UTF-16BE",
        )
    } else if let Some(body) = bytes.strip_prefix(b"\xef\xbb\xbf") {
        (std::str::from_utf8(body).ok()?.to_owned(), "UTF-8 BOM")
    } else {
        match String::from_utf8(bytes) {
            Ok(text) => (text, "UTF-8"),
            Err(error) => {
                // GB18030 includes GBK. Reject ambiguous aliases that would
                // silently change bytes on an otherwise unmodified save.
                let original = error.as_bytes();
                let text = GB18030.decode_without_bom_handling_and_without_replacement(original)?;
                if GB18030.encode(&text).0.as_ref() != original {
                    return None;
                }
                (text.into_owned(), "GB18030")
            }
        }
    };
    if text.bytes().any(is_control) {
        return None;
    }
    Some((text, encoding))
}

pub fn read(path: &Path) -> Result<Document, String> {
    read_with_encoding(path, "auto")
}

/// Explicit decoders must round-trip the original bytes, including the presence
/// or absence of a BOM. A mistaken selection can never replace bytes with U+FFFD.
fn decode_explicit(bytes: &[u8], requested: &str) -> Result<(String, &'static str), String> {
    use encoding_rs::UTF_8;
    let (codec, name, body) = match requested {
        "UTF-8" => match bytes.strip_prefix(b"\xef\xbb\xbf") {
            Some(body) => (UTF_8, "UTF-8 BOM", body),
            None => (UTF_8, "UTF-8", bytes),
        },
        "GB18030" => (GB18030, "GB18030", bytes),
        "UTF-16LE" if !bytes.starts_with(b"\xfe\xff") => match bytes.strip_prefix(b"\xff\xfe") {
            Some(body) => (UTF_16LE, "UTF-16LE", body),
            None => (UTF_16LE, "UTF-16LE (no BOM)", bytes),
        },
        "UTF-16BE" if !bytes.starts_with(b"\xff\xfe") => match bytes.strip_prefix(b"\xfe\xff") {
            Some(body) => (UTF_16BE, "UTF-16BE", body),
            None => (UTF_16BE, "UTF-16BE (no BOM)", bytes),
        },
        _ => return Err("FILE_DECODE".into()),
    };
    let text = codec
        .decode_without_bom_handling_and_without_replacement(body)
        .ok_or("FILE_DECODE")?
        .into_owned();
    if text.bytes().any(is_control) || encode(&text, name)?.as_ref() != bytes {
        return Err("FILE_DECODE".into());
    }
    Ok((text, name))
}

pub fn read_with_encoding(path: &Path, encoding: &str) -> Result<Document, String> {
    let mut file = open_regular(path, false)?;
    let name = path_string(path)?;
    let before = file.metadata().map_err(io_error)?;
    let mut hasher = blake3::Hasher::new();
    let mut bytes = Vec::new();
    let mut buf = [0u8; 64 * 1024];
    let mut binary = false;
    let mut size = 0;
    loop {
        let n = match file.read(&mut buf) {
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            result => result.map_err(io_error)?,
        };
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        size += n as u64;
        hasher.update(chunk);
        if binary {
            continue;
        }
        // A UTF-16 BOM changes the meaning of zero bytes throughout the stream.
        let header = if bytes.is_empty() { chunk } else { &bytes };
        if encoding == "auto"
            && !header.starts_with(b"\xff\xfe")
            && !header.starts_with(b"\xfe\xff")
            && chunk.iter().copied().any(is_control)
        {
            binary = true;
            bytes = Vec::new();
        } else {
            if size > MAX_TEXT_BYTES as u64 {
                return Err("FILE_LARGE".into());
            }
            bytes.extend_from_slice(chunk);
        }
    }
    check_snapshot(path, &before, size)?;
    let decoded = if binary {
        None
    } else if encoding == "auto" {
        decode(bytes)
    } else {
        Some(decode_explicit(&bytes, encoding)?)
    };
    let binary = decoded.is_none();
    let (text, encoding) = decoded.unwrap_or_else(|| (String::new(), "binary"));
    Ok(Document {
        path: name,
        text,
        encoding: encoding.into(),
        hash: hasher.finalize().to_hex().to_string(),
        binary,
        size,
    })
}

fn encode<'a>(text: &'a str, encoding: &str) -> Result<Cow<'a, [u8]>, String> {
    if text.bytes().any(is_control) {
        return Err("FILE_BINARY".into());
    }
    let result = match encoding {
        "UTF-8" => Cow::Borrowed(text.as_bytes()),
        "UTF-8 BOM" => Cow::Owned([b"\xef\xbb\xbf", text.as_bytes()].concat()),
        "UTF-16LE" | "UTF-16BE" | "UTF-16LE (no BOM)" | "UTF-16BE (no BOM)" => {
            let mut out = Vec::with_capacity(text.len() + 2);
            let bom = (!encoding.ends_with("(no BOM)")).then_some(0xfeff);
            for unit in bom.into_iter().chain(text.encode_utf16()) {
                let bytes = if encoding.starts_with("UTF-16LE") {
                    unit.to_le_bytes()
                } else {
                    unit.to_be_bytes()
                };
                out.extend_from_slice(&bytes);
            }
            Cow::Owned(out)
        }
        "GB18030" => {
            let (data, _, errors) = GB18030.encode(text);
            if errors
                || GB18030
                    .decode_without_bom_handling_and_without_replacement(&data)
                    .as_deref()
                    != Some(text)
            {
                return Err("FILE_ENCODING".into());
            }
            data
        }
        _ => return Err("FILE_ENCODING".into()),
    };
    if result.len() > MAX_TEXT_BYTES {
        return Err("FILE_LARGE".into());
    }
    Ok(result)
}

/// Replace a verified destination while the caller still holds its lock.
#[cfg(not(windows))]
pub(crate) fn replace_locked(temp: NamedTempFile, path: &Path) -> io::Result<()> {
    temp.persist(path).map(|_| ()).map_err(|e| e.error)
}

#[cfg(windows)]
pub(crate) fn replace_locked(temp: NamedTempFile, path: &Path) -> io::Result<()> {
    // tempfile uses MoveFileExW, which cannot replace our open destination.
    // std::fs::rename can fall back to FileRenameInfoEx on Windows. Keep the
    // original locked until that operation finishes, even on failure.
    // keep() clears FILE_ATTRIBUTE_TEMPORARY and transfers cleanup to us.
    let source = temp.into_temp_path().keep().map_err(|e| e.error)?;
    if let Err(error) = fs::rename(&source, path) {
        let _ = fs::remove_file(&source);
        return Err(error);
    }
    Ok(())
}

/// Write a flushed sibling file first. None uses a no-clobber install. Some
/// requires the existing file to have the confirmed fingerprint. The OS lock
/// serializes cooperating writers. External apps that ignore advisory locks
/// can still race in the short interval between final validation and rename.
pub fn save(
    path: &Path,
    text: &str,
    encoding: &str,
    expected_hash: Option<&str>,
) -> Result<Document, String> {
    let name = path_string(path)?;
    let data = encode(text, encoding)?;
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    // tempfile passes names directly to Win32. Get an extended-length
    // parent for deep paths without resolving the final component (a link
    // there must still be rejected). Keep the original spelling for the UI.
    #[cfg(windows)]
    let windows_parent = parent.canonicalize().map_err(io_error)?;
    #[cfg(windows)]
    let parent = windows_parent.as_path();
    #[cfg(windows)]
    let destination = parent.join(path.file_name().ok_or("FILE_PATH")?);
    #[cfg(windows)]
    let path = destination.as_path();
    let mut temp = NamedTempFile::new_in(parent).map_err(io_error)?;
    temp.write_all(&data).map_err(io_error)?;
    temp.as_file().sync_all().map_err(io_error)?;

    if let Some(expected) = expected_hash {
        let mut current = open_regular(path, true).map_err(|error| {
            if error == "FILE_MISSING" {
                "FILE_CHANGED".to_owned()
            } else {
                error
            }
        })?;
        current.try_lock().map_err(|err| match err {
            std::fs::TryLockError::WouldBlock => "FILE_CHANGED".to_owned(),
            std::fs::TryLockError::Error(error) => io_error(error),
        })?;
        if hash_file(path, &mut current)? != expected {
            return Err("FILE_CHANGED".into());
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = current.metadata().map_err(io_error)?.permissions().mode() & 0o777;
            temp.as_file()
                .set_permissions(fs::Permissions::from_mode(mode))
                .map_err(io_error)?;
        }
        replace_locked(temp, path).map_err(io_error)?;
    } else {
        temp.persist_noclobber(path)
            .map_err(|error| io_error(error.error))?;
    }
    Ok(Document {
        path: name,
        text: text.to_owned(),
        encoding: encoding.into(),
        hash: blake3::hash(&data).to_hex().to_string(),
        binary: false,
        size: data.len() as u64,
    })
}

/// Polling hint only. A matching stamp must never authorize an overwrite.
/// Follow the same no-link policy and byte fingerprint as ordinary reads.
pub fn watch(
    path: &Path,
    expected_hash: &str,
    stamp: Option<&str>,
) -> Result<Option<(String, bool)>, String> {
    let report =
        |next: String, changed: bool| Ok((stamp != Some(next.as_str())).then_some((next, changed)));
    let meta = match fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(error) => return report(io_error(error), true),
    };
    #[cfg(unix)]
    let next = {
        use std::os::unix::fs::MetadataExt;
        format!(
            "{}:{}:{}:{}:{}:{}:{}",
            meta.dev(),
            meta.ino(),
            meta.len(),
            meta.ctime(),
            meta.ctime_nsec(),
            meta.mtime(),
            meta.mtime_nsec()
        )
    };
    #[cfg(windows)]
    let next = {
        use std::os::windows::fs::MetadataExt;
        format!(
            "{}:{}:{}:{}",
            meta.file_attributes(),
            meta.file_size(),
            meta.creation_time(),
            meta.last_write_time()
        )
    };
    #[cfg(not(any(unix, windows)))]
    let next = format!(
        "{}:{:?}:{:?}",
        meta.len(),
        meta.created().ok(),
        meta.modified().ok()
    );
    if regular(&meta).is_err() {
        return report(format!("invalid:{next}"), true);
    }
    if stamp == Some(&next) {
        return Ok(None);
    }
    match fingerprint(path) {
        Ok(hash) => report(next, hash != expected_hash),
        // Keep failures distinct from a successfully hashed file. Recheck
        // transient permission/lock errors even if the metadata stays fixed.
        Err(_) => report(format!("unreadable:{next}"), true),
    }
}
