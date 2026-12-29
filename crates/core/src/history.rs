//! Local Git inspection. Never checkout, stage or fetch.
mod project;
use crate::{files, text};
pub use project::project;
use serde_json::{json, Value};
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const LOG_LIMIT: usize = 2 * 1024 * 1024;
const BLOB_LIMIT: usize = 16 * 1024 * 1024;
const MAX_ENTRIES: usize = 200;

fn git(dir: &Path, args: &[&str], limit: usize) -> Result<Vec<u8>, String> {
    #[cfg(target_os = "macos")]
    let program = "/usr/bin/git";
    #[cfg(not(target_os = "macos"))]
    let program = "git";
    let null = if cfg!(windows) { "NUL" } else { "/dev/null" };
    let mut cmd = Command::new(program);
    cmd.current_dir(dir).env_clear();
    for key in ["PATH", "SystemRoot", "WINDIR", "TMP", "TEMP"] {
        if let Some(value) = std::env::var_os(key) {
            cmd.env(key, value);
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut process = cmd
        .env("LC_ALL", "C")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", null)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("GIT_ALLOW_PROTOCOL", "")
        .args([
            "--no-pager",
            "--literal-pathspecs",
            "--no-replace-objects",
            "-c",
            "protocol.allow=never",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "log.showSignature=false",
            "-c",
            "log.showNotes=false",
            "-c",
            "i18n.logOutputEncoding=UTF-8",
            "-c",
            "log.showRoot=true",
            "-c",
            "color.ui=false",
            "-c",
            &format!("core.hooksPath={null}"),
        ])
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "GIT_UNAVAILABLE")?;
    let output = process.stdout.take().ok_or("GIT_READ")?;
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        output
            .take(limit as u64 + 1)
            .read_to_end(&mut bytes)
            .map(|_| bytes)
    });
    let start = Instant::now();
    let success = loop {
        match process.try_wait() {
            Ok(Some(status)) => {
                break status.success()
                    || (args.first() == Some(&"merge-base") && status.code() == Some(1))
            }
            Ok(None) if start.elapsed() < Duration::from_secs(15) => {
                std::thread::sleep(Duration::from_millis(6))
            }
            _ => {
                let _ = process.kill();
                let _ = process.wait();
                return Err("GIT_TIMEOUT".into());
            }
        }
    };
    let bytes = reader
        .join()
        .map_err(|_| "GIT_READ")?
        .map_err(|_| "GIT_READ")?;
    if bytes.len() > limit {
        return Err("GIT_LARGE".into());
    }
    if !success {
        return Err("GIT_READ".into());
    }
    Ok(bytes)
}

fn oid(id: &str) -> bool {
    matches!(id.len(), 40 | 64) && id.bytes().all(|c| c.is_ascii_hexdigit())
}

fn brief(field: &str) -> String {
    field
        .chars()
        .filter(|c| {
            !c.is_control() && !matches!(*c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
        })
        .take(300)
        .collect()
}

fn checked_path(path: &Path) -> Result<(), String> {
    if !path.is_absolute()
        || path.components().any(|p| {
            matches!(p, std::path::Component::ParentDir)
                || p.as_os_str().eq_ignore_ascii_case(".git")
        })
    {
        return Err("FILE_PATH".into());
    }
    Ok(())
}

fn root(path: &Path) -> Result<std::path::PathBuf, String> {
    checked_path(path)?;
    let meta = std::fs::symlink_metadata(path).map_err(|_| "FILE_MISSING")?;
    if meta.file_type().is_symlink() {
        return Err("FILE_LINK".into());
    }
    let dir = if meta.is_dir() {
        path
    } else {
        let _file = files::open_regular(path, false)?;
        path.parent().ok_or("FILE_PATH")?
    };
    let bytes = git(dir, &["rev-parse", "--show-toplevel"], 65536)?;
    let root = std::str::from_utf8(&bytes)
        .map_err(|_| "FILE_PATH")?
        .strip_suffix('\n')
        .ok_or("GIT_READ")?;
    let root = Path::new(root);
    checked_path(root)?;
    let root = root.canonicalize().map_err(|_| "FILE_PATH")?;
    checked_path(&root)?;
    if !dir
        .canonicalize()
        .map_err(|_| "FILE_PATH")?
        .starts_with(&root)
    {
        return Err("FILE_PATH".into());
    }
    Ok(root)
}

fn safe_name(path: &str) -> Result<&str, String> {
    if path
        .split('/')
        .any(|p| p.is_empty() || p == "." || p == ".." || p.eq_ignore_ascii_case(".git"))
        || path
            .chars()
            .any(|c| c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
    {
        return Err("FILE_PATH".into());
    }
    Ok(path)
}

pub fn inspect(path: &Path, revision: Option<&str>) -> Result<Value, String> {
    checked_path(path)?;
    let _file = files::open_regular(path, false)?;
    if revision.is_some_and(|id| !oid(id)) {
        return Err("GIT_REVISION".into());
    }
    let root = root(path)?;
    let full = path.canonicalize().map_err(|_| "FILE_PATH")?;
    let relative = full
        .strip_prefix(&root)
        .ok()
        .and_then(|p| p.to_str())
        .ok_or("FILE_PATH")?;
    #[cfg(windows)]
    let relative = relative.replace('\\', "/");
    #[cfg(windows)]
    let relative = relative.as_str();
    let relative = safe_name(relative)?;
    let raw = git(
        &root,
        &[
            "log",
            "--no-show-signature",
            "--no-ext-diff",
            "--no-textconv",
            "--follow",
            "--find-renames=50%",
            "-l500",
            "--diff-filter=AMTR",
            "--format=%H%x00%aI%x00%an%x00%s",
            "--name-status",
            "-z",
            &format!("-{}", MAX_ENTRIES + 1),
            "HEAD",
            "--",
            relative,
        ],
        LOG_LIMIT,
    )?;
    if raw.is_empty() {
        return Err("GIT_UNTRACKED".into());
    }
    // Keep exact path bytes. Unlike a commit subject, a filename cannot be
    // lossily decoded without risking selecting a different object.
    let raw = std::str::from_utf8(&raw).map_err(|_| "GIT_READ")?;
    let mut fields = raw.strip_suffix('\0').ok_or("GIT_READ")?.split('\0');
    let mut entries = Vec::new();
    while let Some(id) = fields.next() {
        if !oid(id) {
            return Err("GIT_READ".into());
        }
        let date = fields.next().ok_or("GIT_READ")?;
        let author = fields.next().ok_or("GIT_READ")?;
        let subject = fields.next().ok_or("GIT_READ")?;
        let status = fields.next().ok_or("GIT_READ")?.trim_start();
        let first = safe_name(fields.next().ok_or("GIT_READ")?)?;
        let (name, previous) = if status.starts_with('R') {
            (safe_name(fields.next().ok_or("GIT_READ")?)?, Some(first))
        } else if matches!(status, "M" | "A" | "T") {
            (first, None)
        } else {
            return Err("GIT_READ".into());
        };
        entries.push(json!({"id":id,"date":brief(date),"author":brief(author),"subject":brief(subject),"path":name,"previous":previous}));
    }
    let limited = entries.len() > MAX_ENTRIES;
    entries.truncate(MAX_ENTRIES);
    let Some(id) = revision else {
        return Ok(json!({"entries":entries,"limited":limited}));
    };
    let selected = entries
        .iter()
        .find(|e| e["id"] == id)
        .ok_or("GIT_REVISION")?;
    let name = selected["path"].as_str().ok_or("GIT_READ")?;
    let mut doc = at(&root, id, name)?.ok_or("GIT_REVISION")?;
    doc["path"] = json!(name);
    Ok(doc)
}

fn at(dir: &Path, id: &str, filename: &str) -> Result<Option<Value>, String> {
    safe_name(filename)?;
    let tree = git(dir, &["ls-tree", "-z", id, "--", filename], 64 * 1024)?;
    if tree.is_empty() {
        return Ok(None);
    }
    let tree = std::str::from_utf8(&tree).map_err(|_| "GIT_READ")?;
    let (info, name) = tree.split_once('\t').ok_or("GIT_READ")?;
    if name.strip_suffix('\0') != Some(filename) {
        return Err("GIT_REVISION".into());
    }
    let mut parts = info.split_whitespace();
    if !matches!(parts.next(), Some("100644" | "100755")) || parts.next() != Some("blob") {
        return Err("FILE_TYPE".into());
    }
    let blob = parts.next().filter(|v| oid(v)).ok_or("GIT_READ")?;
    blob_doc(dir, id, blob).map(Some)
}
fn blob_doc(dir: &Path, id: &str, blob: &str) -> Result<Value, String> {
    let size = git(dir, &["cat-file", "-s", blob], 64)?;
    let size = std::str::from_utf8(&size)
        .ok()
        .and_then(|s| s.trim().parse::<usize>().ok())
        .ok_or("GIT_READ")?;
    if size > BLOB_LIMIT {
        return Err("GIT_LARGE".into());
    }
    let bytes = git(dir, &["cat-file", "blob", blob], BLOB_LIMIT)?;
    if bytes.len() != size {
        return Err("GIT_READ".into());
    }
    let (text, encoding) = files::decode(bytes).ok_or("GIT_BINARY")?;
    if text::line_count(&text) > 500_000 {
        return Err("GIT_LARGE".into());
    }
    Ok(json!({"id":id, "text":text, "encoding":encoding,"size":size}))
}
