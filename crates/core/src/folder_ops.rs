//! Byte-preserving folder overlays. Preview is read-only. Rebuild the plan
//! from fresh fingerprints on confirmation, then stage all backups before
//! touching a target. Restoration revalidates each post-image too.
mod review;
use crate::{
    directory::{file_mode, is_link},
    files,
};
pub use review::{Inspection, Management};
use serde::{Deserialize, Serialize};
use similar::TextDiff;
use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    time::Duration,
};
use tempfile::NamedTempFile;

const BACKUP_PREFIX: &str = ".deltapane-backup-";
const LEGACY_PREFIX: &str = ".diffforge-backup-";

pub(crate) fn backup_suffix(name: &str) -> Option<&str> {
    name.strip_prefix(BACKUP_PREFIX)
        .or_else(|| name.strip_prefix(LEGACY_PREFIX))
}
const MANIFEST: &str = "manifest.json";
const LIMIT: u64 = 16 * 1024 * 1024;
type Result<T> = std::result::Result<T, String>;

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Selection {
    pub path: String,
    pub right_path: Option<String>,
    pub left_hash: Option<String>,
    pub right_hash: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    Backups,
    Patch {
        files: Vec<Selection>,
    },
    Sync {
        to_right: bool,
        files: Vec<Selection>,
        confirmed: bool,
        proof: Option<String>,
    },
    SyncModes {
        to_right: bool,
        files: Vec<Selection>,
        confirmed: bool,
        proof: Option<String>,
    },
    Inspect {
        to_right: bool,
        backup: String,
    },
    Recover {
        to_right: bool,
        backup: String,
        selected: Vec<String>,
        confirmed: bool,
        proof: Option<String>,
    },
    Manage {
        to_right: bool,
        backup: String,
        operation: Management,
        confirmed: bool,
        proof: Option<String>,
    },
    Restore {
        to_right: bool,
        backup: String,
        confirmed: bool,
        proof: Option<String>,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Change {
    pub path: String,
    pub before: Option<String>,
    pub after: String,
    // Omission keeps 0.2 receipt digests byte-for-byte compatible.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before_mode: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after_mode: Option<u32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    pub path: String,
    pub to_right: bool,
    pub modified: u64,
    pub bytes: u64,
    pub count: usize,
    pub protected: bool,
    pub archived: bool,
    pub valid: bool,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Response {
    pub rows: Vec<Change>,
    pub inspection: Vec<Inspection>,
    pub operation: Option<Management>,
    pub inventory: String,
    pub backups: Vec<Backup>,
    pub source: String,
    pub target: String,
    pub backup: Option<String>,
    pub proof: String,
    pub patch: String,
    pub skipped: Vec<String>,
}

fn io_err(e: io::Error) -> String {
    format!("FILE_IO: {e}")
}

fn root(input: &Path) -> Result<PathBuf> {
    let path: PathBuf = input.components().collect();
    if !path.is_absolute() || path.components().any(|c| c == Component::ParentDir) {
        return Err("FOLDER_PATH".into());
    }
    let meta = fs::symlink_metadata(&path).map_err(io_err)?;
    if !meta.is_dir() || is_link(&meta) {
        return Err("FOLDER_LINK".into());
    }
    let canonical = path.canonicalize().map_err(io_err)?;
    if canonical.to_str().is_none() {
        return Err("FOLDER_PATH".into());
    }
    Ok(canonical)
}

fn validate(name: &str) -> Result<()> {
    if name
        .split('/')
        .any(|part| backup_suffix(&part.to_ascii_lowercase()).is_some())
        || name.contains(['\\', ':', '"'])
        || name.chars().any(char::is_control)
        || name
            .split('/')
            .any(|word| matches!(word, "" | "." | "..") || word.ends_with(['.', ' ']))
        || Path::new(name)
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err(format!("FOLDER_PATH: {name:?}"));
    }
    #[cfg(windows)]
    for part in name.split('/') {
        let stem = part
            .split('.')
            .next()
            .unwrap_or_default()
            .trim()
            .to_ascii_uppercase();
        if matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4)
        {
            return Err(format!("FOLDER_PATH: {name:?}"));
        }
    }
    Ok(())
}

// Check every component below the chosen root, including Windows junctions.
// Do not follow a symlink even when its target is inside the root.
fn beneath(base: &Path, name: &str, create: bool) -> Result<PathBuf> {
    validate(name)?;
    let root_metadata = fs::symlink_metadata(base).map_err(io_err)?;
    if !root_metadata.is_dir() || is_link(&root_metadata) {
        return Err("FOLDER_LINK".into());
    }
    let mut path = base.to_owned();
    let mut parts = name.split('/').peekable();
    while let Some(part) = parts.next() {
        path.push(part);
        let last = parts.peek().is_none();
        match fs::symlink_metadata(&path) {
            Ok(m) if is_link(&m) || (if last { !m.is_file() } else { !m.is_dir() }) => {
                return Err(format!("FOLDER_LINK: {}", path.display()))
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                if create && !last {
                    fs::create_dir(&path).map_err(io_err)?;
                }
            }
            Err(e) => return Err(io_err(e)),
            Ok(_) => {}
        }
    }
    Ok(path)
}

fn verify(base: &Path, name: &str, expected: Option<&str>) -> Result<PathBuf> {
    let path = beneath(base, name, false)?;
    match (expected, files::fingerprint(&path)) {
        (None, Err(e)) if e == "FILE_MISSING" => Ok(path),
        (Some(h), Ok(actual)) if h == actual => Ok(path),
        _ => Err(format!("FOLDER_CHANGED: {}", path.display())),
    }
}

fn open(path: &Path, writable: bool) -> Result<File> {
    let mut opts = OpenOptions::new();
    opts.read(true).write(writable);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        opts.custom_flags(0x0020_0000);
    }
    let file = opts.open(path).map_err(io_err)?;
    let m = file.metadata().map_err(io_err)?;
    if !m.is_file() || is_link(&m) {
        return Err("FOLDER_LINK".into());
    }
    if writable {
        check_destination(&m, path)?;
        if m.permissions().readonly() {
            return Err(format!("FILE_READ_ONLY: {}", path.display()));
        }
        file.try_lock()
            .map_err(|_| format!("FOLDER_LOCKED: {}", path.display()))?;
    }
    Ok(file)
}

fn check_destination(meta: &fs::Metadata, path: &Path) -> Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.nlink() != 1 || meta.mode() & 0o7000 != 0 {
            return Err(format!("FOLDER_MODE: {}", path.display()));
        }
    }
    #[cfg(not(unix))]
    let _ = (meta, path);
    Ok(())
}

fn check_mode(meta: &fs::Metadata, expected: Option<u32>) -> Result<()> {
    if expected.is_some() && file_mode(meta) != expected {
        return Err("FOLDER_CHANGED".into());
    }
    Ok(())
}

fn read_limited(path: &Path) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    open(path, false)?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(io_err)?;
    if bytes.len() as u64 > LIMIT {
        return Err("FOLDER_LARGE".into());
    }
    Ok(bytes)
}

// Stream directly to a private sibling. Preserve raw bytes for all encodings
// and binary formats. Compare both source and target again at installation.
fn install(
    from: &Path,
    expected: &str,
    target: &Path,
    name: &str,
    old: Option<&str>,
    modes: (Option<u32>, Option<u32>),
) -> Result<()> {
    let path = beneath(target, name, true)?;
    let mut src = open(from, false)?;
    #[cfg(unix)]
    if old == Some(expected) && modes.1.is_some() {
        use std::os::unix::fs::PermissionsExt;
        let mut lock = open(&path, true)?;
        check_locked(&mut lock, &path, expected)?;
        check_mode(&lock.metadata().map_err(io_err)?, modes.0)?;
        lock.set_permissions(fs::Permissions::from_mode(
            modes.1.unwrap_or_default() & 0o777,
        ))
        .map_err(io_err)?;
        return lock.sync_all().map_err(io_err);
    }
    let mut out = NamedTempFile::new_in(path.parent().ok_or("FOLDER_PATH")?).map_err(io_err)?;
    let mut hash = blake3::Hasher::new();
    let mut buf = vec![0; 128 * 1024];
    loop {
        let n = src.read(&mut buf).map_err(io_err)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
        out.write_all(&buf[..n]).map_err(io_err)?;
    }
    if hash.finalize().to_hex().as_str() != expected {
        return Err(format!("FOLDER_CHANGED: {}", from.display()));
    }
    let mut lock = if old.is_some() {
        Some(open(&path, true)?)
    } else {
        None
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let inherited = lock
            .as_ref()
            .unwrap_or(&src)
            .metadata()
            .map_err(io_err)?
            .permissions()
            .mode()
            & 0o777;
        out.as_file()
            .set_permissions(fs::Permissions::from_mode(
                modes.1.unwrap_or(inherited) & 0o777,
            ))
            .map_err(io_err)?;
    }
    out.as_file().sync_all().map_err(io_err)?;
    if let (Some(expected), Some(file)) = (old, lock.as_mut()) {
        check_locked(file, &path, expected)?;
        check_mode(&file.metadata().map_err(io_err)?, modes.0)?;
        beneath(target, name, false)?;
        files::replace_locked(out, &path).map_err(io_err)?;
    } else {
        beneath(target, name, false)?;
        out.persist_noclobber(&path).map_err(|e| io_err(e.error))?;
    }
    Ok(())
}

fn check_locked(file: &mut File, path: &Path, expected: &str) -> Result<()> {
    let mut prior = blake3::Hasher::new();
    io::copy(file, &mut prior).map_err(io_err)?;
    if prior.finalize().to_hex().as_str() != expected {
        return Err(format!("FOLDER_CHANGED: {}", path.display()));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let m = file.metadata().map_err(io_err)?;
        let now = fs::symlink_metadata(path).map_err(io_err)?;
        if (m.dev(), m.ino()) != (now.dev(), now.ino()) {
            return Err("FOLDER_CHANGED".into());
        }
    }
    Ok(())
}

fn seal(response: &mut Response, confirmed: bool, proof: Option<String>) -> Result<()> {
    let json = serde_json::to_vec(&response).map_err(|e| e.to_string())?;
    if json.len() as u64 > LIMIT {
        return Err("FOLDER_LARGE".into());
    }
    response.proof = blake3::hash(&json).to_hex().to_string();
    if confirmed && proof.as_ref() != Some(&response.proof) {
        return Err("FOLDER_PREVIEW".into());
    }
    Ok(())
}

fn sync(
    source: &Path,
    target: &Path,
    files: Vec<Selection>,
    to_right: bool,
    sync_modes: bool,
    confirmed: bool,
    proof: Option<String>,
) -> Result<Response> {
    let mut response = Response {
        source: source.display().to_string(),
        target: target.display().to_string(),
        ..Default::default()
    };
    let mut names = HashSet::new();
    for file in files {
        let (name, after, before) = match (to_right, file.right_path) {
            (true, None) => (file.path, file.left_hash, file.right_hash),
            (false, None) => (file.path, file.right_hash, file.left_hash),
            // Overlay semantics. Copy to the source name but never silently
            // delete the differently-named file on the other side.
            (true, Some(_)) => (file.path, file.left_hash, None),
            (false, Some(right)) => (right, file.right_hash, None),
        };
        let Some(after) = after else { continue };
        if !sync_modes && before.as_ref() == Some(&after) {
            continue;
        }
        if !names.insert(name.to_lowercase()) {
            return Err(format!("FOLDER_DUPLICATE: {name}"));
        }
        let from = verify(source, &name, Some(&after))?;
        let dest = verify(target, &name, before.as_deref())?;
        let before_mode = if before.is_some() {
            file_mode(&open(&dest, true)?.metadata().map_err(io_err)?)
        } else {
            None
        };
        let after_mode = if sync_modes || before.is_none() {
            let source_mode = file_mode(&open(&from, false)?.metadata().map_err(io_err)?);
            if sync_modes && source_mode.is_some_and(|mode| mode & 0o7000 != 0) {
                return Err(format!("FOLDER_MODE: {name}"));
            }
            source_mode.map(|v| v & 0o777)
        } else {
            before_mode
        };
        if before.as_ref() == Some(&after) && before_mode == after_mode {
            continue;
        }
        // Never install a mode that prevents owner verification or rollback.
        if after_mode.is_some_and(|m| m & 0o600 != 0o600)
            || before_mode.is_some_and(|m| m & 0o600 != 0o600)
        {
            return Err(format!("FOLDER_MODE: {name}"));
        }
        response.rows.push(Change {
            before_mode,
            after_mode,
            path: name,
            before,
            after,
        });
    }
    if response.rows.is_empty() {
        return Err("FOLDER_EMPTY".into());
    }
    seal(&mut response, confirmed, proof)?;
    if !confirmed {
        return Ok(response);
    }

    let mut builder = tempfile::Builder::new();
    builder.prefix(BACKUP_PREFIX);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(fs::Permissions::from_mode(0o700));
    }
    let staged = builder.tempdir_in(target).map_err(io_err)?;
    for (i, item) in response.rows.iter().enumerate() {
        if let Some(before) = &item.before {
            let old = verify(target, &item.path, Some(before))?;
            check_mode(
                &fs::symlink_metadata(&old).map_err(io_err)?,
                item.before_mode,
            )?;
            install(
                &old,
                before,
                staged.path(),
                &format!("{i}.orig"),
                None,
                (None, item.before_mode),
            )?;
        }
    }
    let manifest = serde_json::to_vec(&response.rows).map_err(|e| e.to_string())?;
    let mut metadata = File::create_new(staged.path().join(MANIFEST)).map_err(io_err)?;
    metadata.write_all(&manifest).map_err(io_err)?;
    metadata.sync_all().map_err(io_err)?;
    let backup = staged.keep();
    for (index, item) in response.rows.iter().enumerate() {
        let result = verify(source, &item.path, Some(&item.after)).and_then(|from| {
            if sync_modes || item.before.is_none() {
                let current =
                    file_mode(&fs::symlink_metadata(&from).map_err(io_err)?).map(|m| m & 0o777);
                if current != item.after_mode {
                    return Err("FOLDER_CHANGED".into());
                }
            }
            install(
                &from,
                &item.after,
                target,
                &item.path,
                item.before.as_deref(),
                (item.before_mode, item.after_mode),
            )
        });
        if let Err(error) = result {
            return Err(format!("FOLDER_PARTIAL: {} · {error}", backup.display()));
        }
        // The manifest describes intent only. Publish each receipt atomically
        // after installation so recovery cannot claim a later, unattempted path.
        let record = || -> Result<()> {
            let mut receipt = NamedTempFile::new_in(&backup).map_err(io_err)?;
            receipt.write_all(&receipt_digest(item)?).map_err(io_err)?;
            receipt.as_file().sync_all().map_err(io_err)?;
            receipt
                .persist_noclobber(beneath(&backup, &format!("{index}.applied"), false)?)
                .map_err(|e| io_err(e.error))?;
            Ok(())
        };
        record().map_err(|error| {
            format!(
                "FOLDER_RECEIPT: {} · {} · {error}",
                backup.display(),
                item.path
            )
        })?;
    }
    response.backup = Some(backup.display().to_string());
    Ok(response)
}

fn receipt_digest(item: &Change) -> Result<[u8; 32]> {
    Ok(*blake3::hash(&serde_json::to_vec(item).map_err(|e| e.to_string())?).as_bytes())
}

fn restore(
    target: &Path,
    backup: &str,
    selected: Option<Vec<String>>,
    confirmed: bool,
    proof: Option<String>,
) -> Result<Response> {
    let (dir, rows) = review::load(target, backup)?;
    let mut wanted = selected.map(|v| v.into_iter().collect::<HashSet<_>>());
    let mut response = Response {
        source: dir.display().to_string(),
        target: target.display().to_string(),
        backup: Some(dir.display().to_string()),
        ..Default::default()
    };
    let mut indices = Vec::new();
    for (i, item) in rows.into_iter().enumerate() {
        if wanted.as_ref().is_some_and(|set| !set.contains(&item.path)) {
            continue;
        }
        if review::receipt(&dir, i, "restored", &item)? {
            continue;
        }
        if !review::receipt(&dir, i, "applied", &item)? {
            continue;
        }
        if review::matches(target, &item.path, item.before.as_deref(), item.before_mode) {
            continue;
        }
        let path = verify(target, &item.path, Some(&item.after))?;
        check_mode(
            &open(&path, true)?.metadata().map_err(io_err)?,
            item.after_mode,
        )?;
        if let Some(before) = &item.before {
            verify(&dir, &format!("{i}.orig"), Some(before))?;
        } else {
            let parked = format!("{i}.reverted");
            // Retry safely after an interruption between copying the file
            // into recovery storage and removing its synced path.
            if verify(&dir, &parked, None).is_err() {
                verify(&dir, &parked, Some(&item.after))?;
            }
        }
        if let Some(set) = &mut wanted {
            set.remove(&item.path);
        }
        response.rows.push(item);
        indices.push(i);
    }
    if wanted.is_some_and(|set| !set.is_empty()) {
        return Err("FOLDER_CHANGED".into());
    }
    if response.rows.is_empty() {
        return Err("FOLDER_RESTORED".into());
    }
    seal(&mut response, confirmed, proof)?;
    if confirmed {
        for (item, i) in response.rows.iter().zip(indices) {
            if !review::receipt(&dir, i, "applied", item)?
                || review::receipt(&dir, i, "restored", item)?
            {
                return Err("FOLDER_CHANGED".into());
            }
            let path = verify(target, &item.path, Some(&item.after))?;
            if let Some(before) = &item.before {
                let original = verify(&dir, &format!("{i}.orig"), Some(before))?;
                install(
                    &original,
                    before,
                    target,
                    &item.path,
                    Some(&item.after),
                    (item.after_mode, item.before_mode),
                )?;
            } else {
                // Preserve newly created files in recovery storage too.
                let parked = format!("{i}.reverted");
                if verify(&dir, &parked, None).is_ok() {
                    install(
                        &path,
                        &item.after,
                        &dir,
                        &parked,
                        None,
                        (None, item.after_mode),
                    )?;
                }
                verify(&dir, &parked, Some(&item.after))?;
                let mut lock = open(&path, true)?;
                check_locked(&mut lock, &path, &item.after)?;
                check_mode(&lock.metadata().map_err(io_err)?, item.after_mode)?;
                beneath(target, &item.path, false)?;
                fs::remove_file(&path).map_err(io_err)?;
            }
            // A later user-created copy must never be moved by a repeated restore.
            let receipt = beneath(&dir, &format!("{i}.applied"), false)?;
            let restored = verify(&dir, &format!("{i}.restored"), None)?;
            review::rename_new(&receipt, &restored)?;
        }
    }
    Ok(response)
}

pub fn run(left: &Path, right: &Path, request: Request) -> Result<Response> {
    let left = root(left)?;
    let right = root(right)?;
    if left.starts_with(&right) || right.starts_with(&left) {
        return Err("FOLDER_OVERLAP".into());
    }
    match request {
        Request::Backups => {
            let mut response = Response::default();
            for (to_right, base) in [(false, &left), (true, &right)] {
                for child in fs::read_dir(base).map_err(io_err)? {
                    let entry = child.map_err(io_err)?;
                    if backup_suffix(&entry.file_name().to_string_lossy()).is_none() {
                        continue;
                    }
                    let path = entry.path();
                    let Ok(manifest) = beneath(&path, MANIFEST, false) else {
                        continue;
                    };
                    let Ok(meta) = fs::symlink_metadata(manifest) else {
                        continue;
                    };
                    if !meta.is_file() || is_link(&meta) {
                        continue;
                    }
                    let modified = meta
                        .modified()
                        .ok()
                        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                        .map_or(0, |d| d.as_secs());
                    response
                        .backups
                        .push(review::summary(&path, to_right, modified));
                }
            }
            response
                .backups
                .sort_by_key(|b| std::cmp::Reverse(b.modified));
            Ok(response)
        }
        Request::Patch { files } => patch(&left, &right, files),
        Request::Sync {
            to_right,
            files,
            confirmed,
            proof,
        } => {
            let (source, target) = if to_right {
                (&left, &right)
            } else {
                (&right, &left)
            };
            sync(source, target, files, to_right, false, confirmed, proof)
        }
        Request::SyncModes {
            to_right,
            files,
            confirmed,
            proof,
        } => {
            let (source, target) = if to_right {
                (&left, &right)
            } else {
                (&right, &left)
            };
            sync(source, target, files, to_right, true, confirmed, proof)
        }
        Request::Inspect { to_right, backup } => {
            review::inspect(if to_right { &right } else { &left }, &backup)
        }
        Request::Recover {
            to_right,
            backup,
            selected,
            confirmed,
            proof,
        } => restore(
            if to_right { &right } else { &left },
            &backup,
            Some(selected),
            confirmed,
            proof,
        ),
        Request::Manage {
            to_right,
            backup,
            operation,
            confirmed,
            proof,
        } => review::manage(
            if to_right { &right } else { &left },
            &backup,
            to_right,
            operation,
            confirmed,
            proof,
        ),
        Request::Restore {
            to_right,
            backup,
            confirmed,
            proof,
        } => restore(
            if to_right { &right } else { &left },
            &backup,
            None,
            confirmed,
            proof,
        ),
    }
}

fn patch_text(base: &Path, name: &str, expected: Option<&str>) -> Result<Option<String>> {
    let path = verify(base, name, expected)?;
    let Some(expected) = expected else {
        return Ok(Some(String::new()));
    };
    let bytes = match read_limited(&path) {
        Err(e) if e == "FOLDER_LARGE" => return Ok(None),
        other => other?,
    };
    if blake3::hash(&bytes).to_hex().as_str() != expected {
        return Err(format!("FOLDER_CHANGED: {name}"));
    }
    if bytes
        .iter()
        .any(|byte| matches!(*byte,0..=8|11|14..=26|28..=31|127))
        || bytes
            .windows(2)
            .any(|pair| pair[0] == b'\r' && pair[1] != b'\n')
        || bytes.ends_with(b"\r")
        || bytes.iter().filter(|&&b| b == b'\n').count() > 250_000
    {
        return Ok(None);
    }
    Ok(String::from_utf8(bytes).ok())
}

fn patch(left: &Path, right: &Path, files: Vec<Selection>) -> Result<Response> {
    let mut out = Response {
        source: left.display().to_string(),
        target: right.display().to_string(),
        ..Default::default()
    };
    for file in files {
        let a = file.path;
        let b = file.right_path.as_deref().unwrap_or(&a);
        if file.left_hash == file.right_hash && a == b {
            continue;
        }
        let before = file.left_hash.as_deref();
        let after = file.right_hash.as_deref();
        let chunk = if a != b {
            if before.is_none() || before != after {
                return Err("FOLDER_CHANGED".into());
            }
            verify(left, &a, before)?;
            verify(right, b, after)?;
            verify(right, &a, None)?;
            verify(left, b, None)?;
            format!(
                "diff --git a/{a} b/{b}\nsimilarity index 100%\nrename from {a}\nrename to {b}\n"
            )
        } else {
            let (Some(old), Some(new)) =
                (patch_text(left, &a, before)?, patch_text(right, b, after)?)
            else {
                out.skipped.push(a);
                continue;
            };
            let mut part = format!("diff --git a/{a} b/{b}\n");
            let mut old_name = format!("a/{a}");
            let mut new_name = format!("b/{b}");
            if before.is_none() {
                part.push_str("new file mode 100644\n");
                old_name = "/dev/null".into();
            }
            if after.is_none() {
                part.push_str("deleted file mode 100644\n");
                new_name = "/dev/null".into();
            }
            let diff = TextDiff::configure()
                .timeout(Duration::from_millis(500))
                .diff_lines(&old, &new);
            part.push_str(&diff.unified_diff().header(&old_name, &new_name).to_string());
            part
        };
        if (out.patch.len() + chunk.len()) as u64 > LIMIT {
            return Err("FOLDER_LARGE".into());
        }
        out.patch.push_str(&chunk);
    }
    Ok(out)
}
