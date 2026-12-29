//! Recovery records describe observed evidence. A matching post-image on its
//! own never authorizes a rollback, even for a file created by the plan.
use super::*;
use std::collections::BTreeMap;

const ARCHIVED: &str = ".deltapane-backup-archive-";
const KEEP: &str = "protected";
const LEGACY_MARK: &[u8] = b"DiffForge protected backup v1\n";
const MARK: &[u8] = b"DeltaPane protected backup v1\n";

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Management {
    Protect,
    Unprotect,
    Archive,
    Unarchive,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inspection {
    #[serde(flatten)]
    pub row: Change,
    pub state: &'static str,
    pub receipt: &'static str,
    pub current: Option<String>,
    pub current_mode: Option<u32>,
    pub index: usize,
}

pub(super) fn load(target: &Path, backup: &str) -> Result<(PathBuf, Vec<Change>)> {
    let chosen = Path::new(backup);
    if chosen.parent() != Some(target) {
        return Err("FOLDER_BACKUP".into());
    }
    let dir = root(chosen)?;
    if dir.parent() != Some(target)
        || !dir
            .file_name()
            .is_some_and(|n| backup_suffix(&n.to_string_lossy()).is_some())
    {
        return Err("FOLDER_BACKUP".into());
    }
    let bytes = read_limited(&beneath(&dir, MANIFEST, false)?)?;
    let rows: Vec<Change> = serde_json::from_slice(&bytes).map_err(|_| "FOLDER_BACKUP")?;
    let mut names = HashSet::new();
    if rows.is_empty() {
        return Err("FOLDER_BACKUP".into());
    }
    for row in &rows {
        validate(&row.path)?;
        if !names.insert(row.path.to_lowercase())
            || row
                .before
                .iter()
                .chain([&row.after])
                .any(|hash| blake3::Hash::from_hex(hash).is_err())
            || row
                .before_mode
                .into_iter()
                .chain(row.after_mode)
                .any(|m| m > 0o777 || m & 0o600 != 0o600)
            || row.before.is_none() && row.before_mode.is_some()
            || row.before.is_some() && row.after_mode.is_some() != row.before_mode.is_some()
            || row.before.as_ref() == Some(&row.after) && row.before_mode == row.after_mode
        {
            return Err("FOLDER_BACKUP".into());
        }
    }
    Ok((dir, rows))
}

fn present(path: &Path) -> Result<bool> {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(io_err(e)),
        Ok(_) => Ok(true),
    }
}
pub(super) fn receipt(dir: &Path, i: usize, suffix: &str, item: &Change) -> Result<bool> {
    let file = beneath(dir, &format!("{i}.{suffix}"), false)?;
    if !present(&file)? {
        return Ok(false);
    }
    if read_limited(&file)? != receipt_digest(item)? {
        return Err("FOLDER_BACKUP".into());
    }
    Ok(true)
}
pub(super) fn matches(target: &Path, name: &str, hash: Option<&str>, mode: Option<u32>) -> bool {
    verify(target, name, hash).is_ok_and(|p| {
        mode.is_none() || fs::symlink_metadata(p).is_ok_and(|m| file_mode(&m) == mode)
    })
}

fn inspect_one(dir: &Path, target: &Path, i: usize, row: Change) -> Inspection {
    let mut record = Inspection {
        row,
        state: "damaged",
        receipt: "invalid",
        current: None,
        current_mode: None,
        index: i,
    };
    let mut check = || -> Result<()> {
        let item = &record.row;
        let applied = receipt(dir, i, "applied", item)?;
        let restored = receipt(dir, i, "restored", item)?;
        if applied && restored {
            return Err("FOLDER_BACKUP".into());
        }
        record.receipt = if applied {
            "applied"
        } else if restored {
            "restored"
        } else {
            "missing"
        };
        if let Some(before) = &item.before {
            verify(dir, &format!("{i}.orig"), Some(before))?;
        } else {
            let parked = format!("{i}.reverted");
            if present(&beneath(dir, &parked, false)?)? || restored {
                verify(dir, &parked, Some(&item.after))?;
            }
        }
        record.state = "blocked";
        let file = beneath(target, &item.path, false)?;
        if present(&file)? {
            record.current_mode = file_mode(&fs::symlink_metadata(&file).map_err(io_err)?);
            record.current = Some(files::fingerprint(&file)?);
        }
        let before = record.current == item.before
            && (item.before_mode.is_none() || record.current_mode == item.before_mode);
        let after = record.current.as_ref() == Some(&item.after)
            && (item.after_mode.is_none() || record.current_mode == item.after_mode);
        record.state = if restored {
            if before {
                "restored"
            } else {
                "conflict"
            }
        } else if before {
            if applied {
                "original"
            } else {
                "planned"
            }
        } else if after && applied {
            drop(open(&file, true)?);
            "ready"
        } else if after {
            "missing"
        } else {
            "conflict"
        };
        Ok(())
    };
    let _ = check(); // The row retains its failure state. Other files remain reviewable.
    record
}
pub(super) fn inspect(target: &Path, backup: &str) -> Result<Response> {
    let (dir, rows) = load(target, backup)?;
    let inspection = rows
        .into_iter()
        .enumerate()
        .map(|(i, row)| inspect_one(&dir, target, i, row))
        .collect();
    Ok(Response {
        source: dir.display().to_string(),
        target: target.display().to_string(),
        backup: Some(backup.into()),
        inspection,
        ..Default::default()
    })
}

// A quick list only checks the manifest and file types. Every change to
// retention revalidates all originals and receipts, including archived data.
pub(super) fn summary(dir: &Path, to_right: bool, modified: u64) -> Backup {
    let path = dir.display().to_string();
    let mut b = Backup {
        path,
        to_right,
        modified,
        bytes: 0,
        count: 0,
        protected: false,
        archived: dir.file_name().is_some_and(|n| {
            backup_suffix(&n.to_string_lossy()).is_some_and(|s| s.starts_with("archive-"))
        }),
        valid: false,
    };
    let mut read = || -> Result<()> {
        let (_, rows) = load(dir.parent().ok_or("FOLDER_BACKUP")?, &b.path)?;
        b.count = rows.len();
        for file in fs::read_dir(dir).map_err(io_err)? {
            let file = file.map_err(io_err)?;
            let m = fs::symlink_metadata(file.path()).map_err(io_err)?;
            if !m.is_file() || is_link(&m) {
                return Err("FOLDER_LINK".into());
            }
            b.bytes = b.bytes.saturating_add(m.len());
            if file.file_name() == KEEP {
                if ![MARK, LEGACY_MARK].contains(&read_limited(&file.path())?.as_slice()) {
                    return Err("FOLDER_BACKUP".into());
                }
                b.protected = true;
            }
        }
        Ok(())
    };
    b.valid = read().is_ok();
    b
}

fn inventory(dir: &Path, rows: &[Change]) -> Result<String> {
    let mut files = BTreeMap::new();
    for file in fs::read_dir(dir).map_err(io_err)? {
        let file = file.map_err(io_err)?;
        let name = file
            .file_name()
            .into_string()
            .map_err(|_| "FOLDER_BACKUP")?;
        let meta = fs::symlink_metadata(file.path()).map_err(io_err)?;
        if !meta.is_file() || is_link(&meta) {
            return Err("FOLDER_LINK".into());
        }
        check_destination(&meta, &file.path())?;
        files.insert(name, files::fingerprint(&file.path())?);
    }
    let digest = blake3::hash(&serde_json::to_vec(&files).map_err(|_| "FOLDER_BACKUP")?)
        .to_hex()
        .to_string();
    let hash = |buf: &[u8]| blake3::hash(buf).to_hex().to_string();
    if files.remove(MANIFEST)
        != Some(hash(
            &serde_json::to_vec(rows).map_err(|_| "FOLDER_BACKUP")?,
        ))
        || files
            .remove(KEEP)
            .is_some_and(|h| h != hash(MARK) && h != hash(LEGACY_MARK))
    {
        return Err("FOLDER_BACKUP".into());
    }
    for (i, item) in rows.iter().enumerate() {
        let proof = hash(&receipt_digest(item)?);
        let applied = files.remove(&format!("{i}.applied"));
        let restored = files.remove(&format!("{i}.restored"));
        if applied.is_some() && restored.is_some()
            || applied.iter().chain(restored.iter()).any(|h| h != &proof)
        {
            return Err("FOLDER_BACKUP".into());
        }
        if let Some(before) = &item.before {
            if files.remove(&format!("{i}.orig")).as_ref() != Some(before) {
                return Err("FOLDER_BACKUP".into());
            }
        } else {
            let parked = files.remove(&format!("{i}.reverted"));
            if restored.is_some() && parked.is_none() || parked.is_some_and(|h| h != item.after) {
                return Err("FOLDER_BACKUP".into());
            }
        }
    }
    if !files.is_empty() {
        return Err("FOLDER_EXTRA".into());
    }
    Ok(digest)
}

pub(super) fn manage(
    target: &Path,
    backup: &str,
    to_right: bool,
    operation: Management,
    confirmed: bool,
    proof: Option<String>,
) -> Result<Response> {
    use Management::*;
    let (dir, rows) = load(target, backup)?;
    let modified = fs::symlink_metadata(dir.join(MANIFEST))
        .map_err(io_err)?
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |v| v.as_secs());
    let b = summary(&dir, to_right, modified);
    if !b.valid {
        return Err("FOLDER_BACKUP".into());
    }
    if b.protected && operation != Unprotect {
        return Err("FOLDER_PROTECTED".into());
    }
    if !b.protected && operation == Unprotect
        || operation == Archive && b.archived
        || operation == Unarchive && !b.archived
    {
        return Err("FOLDER_PREVIEW".into());
    }
    let name = dir
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("FOLDER_BACKUP")?;
    let suffix = backup_suffix(name).ok_or("FOLDER_BACKUP")?;
    let suffix = suffix.strip_prefix("archive-").unwrap_or(suffix);
    if suffix.is_empty() || !suffix.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("FOLDER_BACKUP".into());
    }
    let dest = match operation {
        Archive => target.join(format!("{ARCHIVED}{suffix}")),
        Unarchive => target.join(format!("{BACKUP_PREFIX}{suffix}")),
        Protect | Unprotect => beneath(&dir, KEEP, false)?,
    };
    if operation != Unprotect && present(&dest)? {
        return Err("FILE_EXISTS".into());
    }
    let mut result = Response {
        source: b.path.clone(),
        target: dest.display().to_string(),
        operation: Some(operation),
        backups: vec![b],
        inventory: inventory(&dir, &rows)?,
        ..Default::default()
    };
    seal(&mut result, confirmed, proof)?;
    if confirmed {
        match operation {
            Archive | Unarchive => rename_new(&dir, &dest)?,
            Protect => {
                let mut marker = NamedTempFile::new_in(&dir).map_err(io_err)?;
                marker.write_all(MARK).map_err(io_err)?;
                marker.as_file().sync_all().map_err(io_err)?;
                marker
                    .persist_noclobber(dest)
                    .map_err(|e| io_err(e.error))?;
            }
            Unprotect => {
                if ![MARK, LEGACY_MARK].contains(&read_limited(&dest)?.as_slice()) {
                    return Err("FOLDER_BACKUP".into());
                }
                fs::remove_file(dest).map_err(io_err)?;
            }
        }
    }
    Ok(result)
}

// Never replace a newly-created item between preview and archive.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(super) fn rename_new(from: &Path, to: &Path) -> Result<()> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let from = CString::new(from.as_os_str().as_bytes()).map_err(|_| "FOLDER_PATH")?;
    let to = CString::new(to.as_os_str().as_bytes()).map_err(|_| "FOLDER_PATH")?;
    // SAFETY: both owned C strings stay alive across this one synchronous syscall.
    #[cfg(target_os = "macos")]
    let code = unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) };
    #[cfg(target_os = "linux")]
    let code = unsafe {
        // musl does not export a renameat2 wrapper on all targets.
        libc::syscall(
            libc::SYS_renameat2,
            libc::AT_FDCWD,
            from.as_ptr(),
            libc::AT_FDCWD,
            to.as_ptr(),
            libc::RENAME_NOREPLACE,
        )
    };
    if code == 0 {
        Ok(())
    } else {
        Err(io_err(io::Error::last_os_error()))
    }
}
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub(super) fn rename_new(from: &Path, to: &Path) -> Result<()> {
    if present(to)? {
        return Err("FILE_EXISTS".into());
    }
    fs::rename(from, to).map_err(io_err)
}
