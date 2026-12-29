//! Compare directory trees by relative path. Neither source is modified.
//! Unreadable entries are errors, never evidence that the other side is new.

use globset::{GlobBuilder, GlobSet, GlobSetBuilder};
use serde::Serialize;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs::{self, Metadata, OpenOptions},
    io::{self, Read},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::SystemTime,
};
use walkdir::WalkDir;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub path: String,
    pub status: String,
    pub kind: String,
    pub left_mode: Option<u32>,
    pub right_mode: Option<u32>,
    pub left_size: Option<u64>,
    pub right_size: Option<u64>,
    pub error: Option<String>,
    pub left_hash: Option<String>,
    pub right_hash: Option<String>,
    /// Only present for a unique, byte-identical rename.
    pub right_path: Option<String>,
    pub reused: u8,
}

struct Exclusions {
    all: GlobSet,
    directories: GlobSet,
}

impl Exclusions {
    fn new(patterns: &[String]) -> Result<Self, String> {
        let mut all = GlobSetBuilder::new();
        let mut directories = GlobSetBuilder::new();
        for raw in patterns {
            let rule = raw.trim();
            if rule.is_empty() {
                continue;
            }
            let rooted = rule.starts_with('/');
            let folder = rule.ends_with('/') || rule.ends_with("/**");
            let body = rule.trim_start_matches('/');
            let body = body
                .strip_suffix("/**")
                .unwrap_or(body)
                .trim_end_matches('/');
            if body.is_empty() {
                return Err(format!("Invalid exclude rule: {raw}"));
            }
            let glob = if !rooted && !body.contains('/') {
                format!("**/{body}")
            } else {
                body.to_owned()
            };
            let compiled = GlobBuilder::new(&glob)
                .literal_separator(true)
                .backslash_escape(false)
                .build()
                .map_err(|err| format!("{raw}: {err}"))?;
            if folder {
                directories.add(compiled);
            } else {
                all.add(compiled);
            }
        }
        Ok(Self {
            all: all.build().map_err(|err| err.to_string())?,
            directories: directories.build().map_err(|err| err.to_string())?,
        })
    }

    fn skip(&self, relative: &Path, directory: bool) -> bool {
        self.all.is_match(relative) || (directory && self.directories.is_match(relative))
    }
}

pub(crate) fn file_mode(meta: &Metadata) -> Option<u32> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        Some(meta.permissions().mode() & 0o7777)
    }
    #[cfg(not(unix))]
    {
        let _ = meta;
        None
    }
}

#[derive(Clone, PartialEq)]
struct Version {
    mode: Option<u32>,
    size: u64,
    modified: Option<SystemTime>,
    #[cfg(unix)]
    identity: (u64, u64, i64, i64),
    #[cfg(not(unix))]
    created: Option<SystemTime>,
}

impl Version {
    fn of(meta: &Metadata) -> Self {
        Self {
            mode: file_mode(meta),
            size: meta.len(),
            #[cfg(not(unix))]
            created: meta.created().ok(),
            modified: meta.modified().ok(),
            #[cfg(unix)]
            identity: {
                use std::os::unix::fs::MetadataExt;
                (meta.dev(), meta.ino(), meta.ctime(), meta.ctime_nsec())
            },
        }
    }

    fn check(&self, meta: &Metadata) -> io::Result<()> {
        if meta.is_file() && !is_link(meta) && *self == Self::of(meta) {
            Ok(())
        } else {
            Err(io::Error::other("File changed while comparing"))
        }
    }
}

pub(crate) fn is_link(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Also prune junctions and other reparse points.
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        meta.is_symlink()
    }
}

enum Item {
    File(Version),
    Directory,
    Link(PathBuf),
    Failed(String),
}

impl Item {
    fn kind(&self) -> &'static str {
        match self {
            Self::File(_) => "file",
            Self::Directory => "directory",
            Self::Link(_) => "symlink",
            Self::Failed(_) => "unknown",
        }
    }

    fn mode(&self) -> Option<u32> {
        match self {
            Self::File(v) => v.mode,
            _ => None,
        }
    }

    fn size(&self) -> Option<u64> {
        match self {
            Self::File(v) => Some(v.size),
            _ => None,
        }
    }
}

fn check_cancel(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::Relaxed) {
        Err("cancelled".to_owned())
    } else {
        Ok(())
    }
}

fn digest(
    path: &Path,
    version: &Version,
    scratch: &mut [u8],
    cancel: &AtomicBool,
) -> io::Result<blake3::Hash> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
    }
    let mut file = options.open(path)?;
    version.check(&file.metadata()?)?;
    let mut hash = blake3::Hasher::new();
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelled"));
        }
        match file.read(scratch) {
            Ok(0) => break,
            Ok(n) => hash.update(&scratch[..n]),
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e),
        };
    }
    version.check(&file.metadata()?)?;
    Ok(hash.finalize())
}

// Keep only the previous completed scan. A canceled scan never publishes
// partial cache entries. The cache is an accelerator, never write authority.
type Index = HashMap<PathBuf, (Version, blake3::Hash)>;
static CACHE: Mutex<Option<Arc<Index>>> = Mutex::new(None);

fn compare_pair(
    pair: &[Option<Item>; 2],
    hashes: &[Option<String>; 2],
) -> Result<&'static str, String> {
    let equal = match (&pair[0], &pair[1]) {
        (Some(Item::Failed(reason)), _) | (_, Some(Item::Failed(reason))) => {
            return Err(reason.clone())
        }
        (Some(_), None) => return Ok("leftOnly"),
        (None, Some(_)) => return Ok("rightOnly"),
        (Some(Item::Directory), Some(Item::Directory)) => true,
        (Some(Item::Link(a)), Some(Item::Link(b))) => a.as_os_str() == b.as_os_str(),
        (Some(Item::File(a)), Some(Item::File(b))) => {
            if hashes[0] == hashes[1] && a.mode != b.mode {
                return Ok("permissions");
            }
            hashes[0] == hashes[1]
        }
        _ => return Ok("typeChanged"),
    };
    Ok(if equal { "same" } else { "modified" })
}

fn link_renames(entries: &mut Vec<Entry>) {
    // Never pair arbitrarily when two copies have the same content.
    let mut unmatched: HashMap<String, [Vec<usize>; 2]> = HashMap::new();
    for (i, row) in entries.iter().enumerate() {
        if row.left_size == Some(0) || row.right_size == Some(0) {
            continue;
        }
        let hit = match row.status.as_str() {
            "leftOnly" => row.left_hash.as_ref().map(|hash| (0, hash)),
            "rightOnly" => row.right_hash.as_ref().map(|hash| (1, hash)),
            _ => None,
        };
        if let Some((side, hash)) = hit {
            unmatched.entry(hash.clone()).or_default()[side].push(i);
        }
    }
    for [left, right] in unmatched.into_values() {
        if let ([i], [j]) = (&left[..], &right[..]) {
            entries[*i].right_path = Some(entries[*j].path.clone());
            entries[*i].right_mode = entries[*j].right_mode;
            entries[*i].right_size = entries[*j].right_size;
            entries[*i].right_hash = entries[*j].right_hash.take();
            entries[*i].reused += entries[*j].reused;
            entries[*i].status = "renamed".into();
            entries[*j].status.clear();
        }
    }
    entries.retain(|e| !e.status.is_empty());
}

/// Compare recursively, reporting the number of non-excluded entries visited
/// across both roots. The result is sorted, case-sensitive and root-relative.
/// A directory's own status describes presence/type, independent of children.
/// A rule without a slash matches a basename at any depth. Use a leading slash
/// to anchor it, trailing slash or `/**` for directories, and `**` for recursion.
pub fn compare(
    left: &Path,
    right: &Path,
    exclude: &[String],
    cancel: &AtomicBool,
    progress: impl FnMut(usize),
) -> Result<Vec<Entry>, String> {
    compare_cached(left, right, exclude, false, cancel, progress)
}

/// Rewalk both trees. An incremental pass reuses hashes only for matching
/// paths and metadata. A full pass always reads file bytes again.
pub fn compare_cached(
    left: &Path,
    right: &Path,
    exclude: &[String],
    incremental: bool,
    cancel: &AtomicBool,
    mut progress: impl FnMut(usize),
) -> Result<Vec<Entry>, String> {
    check_cancel(cancel)?;
    let rules = Exclusions::new(exclude)?;
    // Remove trailing separators before symlink_metadata: Unix would resolve
    // a root symlink ending in '/' as the target directory.
    let left: PathBuf = left.components().collect();
    let right: PathBuf = right.components().collect();
    let roots = [left.as_path(), right.as_path()];
    let mut index: BTreeMap<PathBuf, [Option<Item>; 2]> = BTreeMap::new();
    let mut blocked = BTreeSet::new();
    let mut visited = 0;
    for (side, root) in roots.into_iter().enumerate() {
        let meta = fs::symlink_metadata(root).map_err(|e| format!("{}: {e}", root.display()))?;
        if !meta.is_dir() || is_link(&meta) {
            return Err(format!("Expected a non-link directory: {}", root.display()));
        }
        let mut walker = WalkDir::new(root)
            .follow_links(false)
            .follow_root_links(false)
            .min_depth(1)
            .into_iter();
        loop {
            check_cancel(cancel)?;
            let Some(result) = walker.next() else { break };
            let absolute = match &result {
                Ok(entry) => entry.path(),
                Err(e) => match e.path() {
                    Some(path) if path != root => path,
                    _ => return Err(e.to_string()),
                },
            };
            let relative = absolute.strip_prefix(root).map_err(|e| e.to_string())?;
            let item = match &result {
                Ok(entry) => {
                    let descends = entry.file_type().is_dir();
                    if rules.skip(relative, descends)
                        || (descends
                            && crate::folder_ops::backup_suffix(
                                &entry.file_name().to_string_lossy(),
                            )
                            .is_some())
                    {
                        if descends {
                            walker.skip_current_dir();
                        }
                        continue;
                    }
                    match entry.metadata() {
                        Ok(meta) if is_link(&meta) => {
                            if descends {
                                walker.skip_current_dir();
                            }
                            fs::read_link(absolute).map(Item::Link).unwrap_or_else(|e| {
                                Item::Failed(format!("{}: {e}", absolute.display()))
                            })
                        }
                        Ok(meta) if meta.is_dir() => Item::Directory,
                        Ok(meta) if meta.is_file() => Item::File(Version::of(&meta)),
                        Ok(_) => Item::Failed(format!("Unsupported file: {}", absolute.display())),
                        Err(e) => Item::Failed(e.to_string()),
                    }
                }
                Err(e) => Item::Failed(e.to_string()),
            };
            if matches!(item, Item::Failed(_)) {
                blocked.insert(relative.to_owned());
            }
            index.entry(relative.to_owned()).or_default()[side] = Some(item);
            visited += 1;
            progress(visited);
        }
        check_cancel(cancel)?;
    }

    let old = if incremental {
        CACHE.lock().map_err(|_| "SCAN_LOCK")?.clone()
    } else {
        None
    };
    let mut fresh = Index::new();
    let mut scratch = vec![0; 128 * 1024];
    let mut entries = Vec::with_capacity(index.len());
    for (path, pair) in index {
        check_cancel(cancel)?;
        let mut hashes = [None, None];
        let mut reused = 0;
        let result = if path.to_str().is_none() {
            Err(format!("Non-UTF-8 path: {path:?}"))
        } else if !blocked.is_empty() && path.ancestors().skip(1).any(|p| blocked.contains(p)) {
            Err("An ancestor could not be inspected".to_owned())
        } else {
            let mut result = Ok(());
            for (side, item) in pair.iter().enumerate() {
                let Some(Item::File(version)) = item else {
                    continue;
                };
                let absolute = roots[side].join(&path);
                let cached = old
                    .as_ref()
                    .and_then(|cache| cache.get(&absolute))
                    .filter(|(prior, _)| prior == version && version.modified.is_some());
                let read = if let Some((_, hash)) = cached {
                    reused += 1;
                    fs::symlink_metadata(&absolute)
                        .and_then(|meta| version.check(&meta))
                        .map(|_| *hash)
                } else {
                    digest(&absolute, version, &mut scratch, cancel)
                };
                match read {
                    Ok(hash) => {
                        fresh.insert(absolute, (version.clone(), hash));
                        hashes[side] = Some(hash.to_hex().to_string());
                    }
                    Err(error) => {
                        result = Err(format!("{}: {error}", absolute.display()));
                        break;
                    }
                }
            }
            result.and_then(|_| compare_pair(&pair, &hashes))
        };
        check_cancel(cancel)?;
        let kind = pair.iter().flatten().next().map_or("unknown", Item::kind);
        let path = path.to_string_lossy().into_owned();
        #[cfg(windows)]
        let path = path.replace('\\', "/");
        let [left_hash, right_hash] = hashes;
        entries.push(Entry {
            left_hash,
            right_hash,
            right_path: None,
            reused,
            path,
            kind: kind.into(),
            status: result.as_deref().unwrap_or("error").into(),
            error: result.err(),
            left_mode: pair[0].as_ref().and_then(Item::mode),
            right_mode: pair[1].as_ref().and_then(Item::mode),
            left_size: pair[0].as_ref().and_then(Item::size),
            right_size: pair[1].as_ref().and_then(Item::size),
        });
    }
    link_renames(&mut entries);
    check_cancel(cancel)?;
    *CACHE.lock().map_err(|_| "SCAN_LOCK")? = Some(Arc::new(fresh));
    Ok(entries)
}
