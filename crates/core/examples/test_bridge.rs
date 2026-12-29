//! Local browser-test adapter. Run with one private, existing fixture directory.
//! Reads and writes one JSON message per line over stdio. This synchronous
//! example has no listener, native dialogs, or role in the desktop executable.
use deltapane_core::{directory, files, json as structured, text};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    env, fs,
    io::{self, BufRead, Write},
    path::{Component, Path, PathBuf},
    sync::atomic::AtomicBool,
};

type Reply<T> = Result<T, String>;

#[derive(Deserialize)]
#[serde(
    tag = "cmd",
    content = "args",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum Command {
    GitProject {
        path: PathBuf,
        request: Value,
    },
    GitHistory {
        path: PathBuf,
        revision: Option<String>,
    },
    FormatRead {
        path: PathBuf,
        kind: String,
        entry: Option<String>,
        expected: Option<String>,
    },
    PathTypes {
        paths: Vec<PathBuf>,
    },
    CheckWorkspacePaths {
        paths: Vec<PathBuf>,
        folders: bool,
    },
    ReadReview {
        path: PathBuf,
    },
    SaveReview {
        path: PathBuf,
        raw: String,
        #[serde(default)]
        confirmed: bool,
    },
    ReadDocument {
        path: PathBuf,
    },
    ReadWithEncoding {
        path: PathBuf,
        encoding: String,
    },
    ProbeDocument {
        path: PathBuf,
    },
    FolderTools {
        left: PathBuf,
        right: PathBuf,
        request: deltapane_core::folder_ops::Request,
    },
    WatchFile {
        path: PathBuf,
        expected_hash: String,
        stamp: Option<String>,
    },
    Fingerprint {
        path: PathBuf,
    },
    SaveDocument {
        path: PathBuf,
        text: String,
        encoding: String,
        expected_hash: Option<String>,
        #[serde(default)]
        confirmed: bool,
    },
    CompareText {
        left: String,
        right: String,
        options: text::rules::Rules,
    },
    CompareThree {
        base: String,
        left: String,
        right: String,
    },
    PreviewJsonMerge {
        left: String,
        right: String,
        array_key: Option<String>,
        index: usize,
        to_right: bool,
    },
    CompareJson {
        array_key: Option<String>,
        left: String,
        right: String,
    },
    PreviewMerge {
        left: String,
        right: String,
        options: text::rules::Rules,
        index: usize,
        to_right: bool,
    },
    CompareDirectories {
        left: PathBuf,
        right: PathBuf,
        exclude: Vec<String>,
        incremental: Option<bool>,
    },
}

// Accept both the test runner's spelling (e.g. /var/...) and the canonical
// spelling returned by the core (e.g. /private/var/...). No request can select
// another root. The test runner owns this tree exclusively for the entire run.
struct Fixture {
    supplied: PathBuf,
    root: PathBuf,
}

fn is_link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}

impl Fixture {
    fn open(path: &Path) -> io::Result<Self> {
        let supplied = std::path::absolute(path)?;
        let root = fs::canonicalize(&supplied)?;
        if root.parent().is_none() || !root.is_dir() || is_link(&fs::symlink_metadata(&supplied)?) {
            return Err(io::Error::other("Expected a private test directory"));
        }
        Ok(Self { supplied, root })
    }

    fn resolve(&self, path: &Path, directory: bool) -> Reply<PathBuf> {
        let relative = path
            .strip_prefix(&self.root)
            .or_else(|_| path.strip_prefix(&self.supplied))
            .map_err(|_| "TEST_PATH")?;
        // Do not canonicalize an arbitrary client path before checking the
        // prefix. Even a missing save target must have a verified parent.
        if !path.is_absolute() || (!directory && relative.as_os_str().is_empty()) {
            return Err("TEST_PATH".into());
        }
        let mut current = self.root.clone();
        if !fs::symlink_metadata(&current).is_ok_and(|m| m.is_dir() && !is_link(&m)) {
            return Err("TEST_PATH".into());
        }
        let mut parts = relative.components().peekable();
        while let Some(part) = parts.next() {
            let Component::Normal(name) = part else {
                return Err("TEST_PATH".into());
            };
            #[cfg(windows)]
            if name.to_string_lossy().contains(':') {
                return Err("TEST_PATH".into());
            }
            current.push(name);
            match fs::symlink_metadata(&current) {
                Ok(meta) if is_link(&meta) => return Err("FILE_LINK".into()),
                Ok(meta) if parts.peek().is_some() && !meta.is_dir() => {
                    return Err("TEST_PATH".into())
                }
                Ok(_) => {}
                Err(e) if e.kind() == io::ErrorKind::NotFound && parts.peek().is_none() => {}
                Err(_) => return Err("TEST_PATH".into()),
            }
        }
        Ok(current)
    }
}

fn check_length(value: &str) -> Reply<()> {
    if value.len() > files::MAX_TEXT_BYTES || text::line_count(value) > 2_000_000 {
        Err("FILE_LARGE".into())
    } else {
        Ok(())
    }
}

fn output(value: impl Serialize) -> Reply<Value> {
    serde_json::to_value(value).map_err(|e| e.to_string())
}

fn run(dir: &Fixture, request: Value) -> Reply<Value> {
    if request["cmd"] == "session_action" {
        static POOL: std::sync::LazyLock<deltapane_core::session::Pool> =
            std::sync::LazyLock::new(Default::default);
        let req = serde_json::from_value(request["args"]["request"].clone())
            .map_err(|e| e.to_string())?;
        return POOL.execute(req, |p| dir.resolve(p, false));
    }
    let command: Command = serde_json::from_value(request).map_err(|e| e.to_string())?;
    match command {
        Command::ReadWithEncoding { path, encoding } => {
            let doc = files::read_with_encoding(&dir.resolve(&path, false)?, &encoding)?;
            check_length(&doc.text)?;
            output(doc)
        }
        Command::ProbeDocument { path } => {
            output(deltapane_core::session::probe(&dir.resolve(&path, false)?)?)
        }
        Command::FolderTools {
            left,
            right,
            request,
        } => output(deltapane_core::folder_ops::run(
            &dir.resolve(&left, true)?,
            &dir.resolve(&right, true)?,
            request,
        )?),
        Command::GitProject { path, request } => {
            deltapane_core::history::project(&dir.resolve(&path, true)?, request)
        }
        Command::GitHistory { path, revision } => {
            deltapane_core::history::inspect(&dir.resolve(&path, false)?, revision.as_deref())
        }
        Command::FormatRead {
            path,
            kind,
            entry,
            expected,
        } => deltapane_core::formats::read(
            &dir.resolve(&path, false)?,
            &kind,
            entry.as_deref(),
            expected.as_deref(),
        ),
        Command::CheckWorkspacePaths { paths, folders } => {
            let resolved = paths
                .iter()
                .map(|path| dir.resolve(path, folders))
                .collect::<Reply<Vec<_>>>();
            output(resolved.is_ok_and(|paths| files::check_workspace_paths(&paths, folders)))
        }
        Command::PathTypes { paths } => output(
            paths
                .iter()
                .map(|p| dir.resolve(p, true).is_ok_and(|path| path.is_dir()))
                .collect::<Vec<_>>(),
        ),
        Command::ReadReview { path } => {
            output(deltapane_core::review::read(&dir.resolve(&path, false)?)?)
        }
        Command::SaveReview {
            path,
            raw,
            confirmed,
        } => {
            deltapane_core::review::create(&dir.resolve(&path, false)?, &raw, confirmed)?;
            Ok(Value::Null)
        }
        Command::ReadDocument { path } => {
            let doc = files::read(&dir.resolve(&path, false)?)?;
            check_length(&doc.text)?;
            output(doc)
        }
        Command::WatchFile {
            path,
            expected_hash,
            stamp,
        } => output(files::watch(
            &dir.resolve(&path, false)?,
            &expected_hash,
            stamp.as_deref(),
        )?),
        Command::Fingerprint { path } => match files::fingerprint(&dir.resolve(&path, false)?) {
            Err(e) if e == "FILE_MISSING" => Ok(Value::Null),
            result => output(result?),
        },
        Command::SaveDocument {
            path,
            text,
            encoding,
            expected_hash,
            confirmed,
        } => {
            if !confirmed {
                return Err("UNCONFIRMED".into());
            }
            check_length(&text)?;
            output(files::save(
                &dir.resolve(&path, false)?,
                &text,
                &encoding,
                expected_hash.as_deref(),
            )?)
        }
        Command::CompareText {
            left,
            right,
            options,
        } => {
            check_length(&left)?;
            check_length(&right)?;
            output(text::rules::compare(&left, &right, &options)?)
        }
        Command::CompareJson {
            left,
            right,
            array_key,
        } => output(structured::compare_keyed(
            &left,
            &right,
            array_key.as_deref(),
        )?),
        Command::CompareThree { base, left, right } => {
            output(text::three::plan(&base, &left, &right)?)
        }
        Command::PreviewJsonMerge {
            left,
            right,
            array_key,
            index,
            to_right,
        } => {
            let result =
                structured::preview_merge(&left, &right, array_key.as_deref(), index, to_right)?;
            check_length(&result)?;
            output(result)
        }
        Command::PreviewMerge {
            left,
            right,
            options,
            index,
            to_right,
        } => output(text::rules::merge(
            &left, &right, &options, index, to_right,
        )?),
        Command::CompareDirectories {
            left,
            right,
            exclude,
            incremental,
        } => output(directory::compare_cached(
            &dir.resolve(&left, true)?,
            &dir.resolve(&right, true)?,
            &exclude,
            incremental.unwrap_or(false),
            &AtomicBool::new(false),
            |_| {},
        )?),
    }
}

fn reply(dir: &Fixture, line: &str) -> Value {
    let Ok(request) = serde_json::from_str::<Value>(line) else {
        return json!({"id":null, "ok":false, "error":"INVALID_JSON"});
    };
    let Some(id) = request["id"].as_u64() else {
        return json!({"id":null, "ok":false, "error":"INVALID_ID"});
    };
    match run(dir, request) {
        Ok(value) => json!({"id":id, "ok":true, "value":value}),
        Err(error) => json!({"id":id, "ok":false, "error":error}),
    }
}

fn main() -> io::Result<()> {
    let path = env::args_os()
        .nth(1)
        .ok_or_else(|| io::Error::other("Usage: test_bridge <fixture-directory>"))?;
    let fixture = Fixture::open(Path::new(&path))?;
    let mut out = io::BufWriter::new(io::stdout().lock());
    for line in io::stdin().lock().lines() {
        serde_json::to_writer(&mut out, &reply(&fixture, &line?))?;
        out.write_all(b"\n")?;
        out.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn boundary_and_confirmation() {
        let temp = tempfile::tempdir().unwrap();
        let dir = Fixture::open(temp.path()).unwrap();
        assert!(dir.resolve(temp.path(), false).is_err());
        assert!(dir.resolve(&temp.path().join("../outside"), false).is_err());
        assert!(dir.resolve(Path::new("relative"), false).is_err());
        let path = temp.path().join("output.txt");
        let mut request = json!({"id":3, "cmd":"save_document",
            "args":{"path":path, "text":"需确认", "encoding":"UTF-8"}});
        assert_eq!(reply(&dir, &request.to_string())["error"], "UNCONFIRMED");
        assert!(!path.exists());
        request["args"]["confirmed"] = json!(true);
        assert_eq!(reply(&dir, &request.to_string())["ok"], true);
        assert_eq!(fs::read_to_string(&path).unwrap(), "需确认");
        assert_eq!(reply(&dir, &request.to_string())["error"], "FILE_EXISTS");
    }

    #[test]
    fn workspace_checks_one_tab_at_a_time_without_opening_or_creating_files() {
        let temp = tempfile::tempdir().unwrap();
        let dir = Fixture::open(temp.path()).unwrap();
        let folder = temp.path();
        let file = folder.join("binary.dat");
        let missing = folder.join("missing.dat");
        fs::write(&file, [0xff, 0x00, 0xfe]).unwrap();
        let check = |paths: &[&Path], folders: bool| {
            let req = json!({"id":1,"cmd":"check_workspace_paths","args":{"paths":paths,"folders":folders}});
            let result = reply(&dir, &req.to_string());
            assert_eq!(result["ok"], true);
            result["value"].as_bool().unwrap()
        };
        assert!(!check(&[], false));
        assert!(!check(&[], true));
        assert!(!check(&[&file, &missing], false));
        assert!(!check(&[&missing], true));
        assert!(!check(&[folder, &file], true));
        assert!(!check(&[folder], false));
        assert!(!check(&[folder, folder, folder], true));
        assert!(!check(&[&file, &file, &file, &file], false));
        assert!(!check(&[folder.parent().unwrap()], true));
        assert!(check(&[&file], false));
        assert!(check(&[&file, &file, &file], false));
        assert!(check(&[folder], true));
        assert!(check(&[folder, folder], true));
        assert!(!missing.exists());
        assert_eq!(fs::read(&file).unwrap(), [0xff, 0x00, 0xfe]);
    }

    #[test]
    #[cfg(unix)]
    fn linked_parents_cannot_escape() {
        let temp = tempfile::tempdir().unwrap();
        let dir = Fixture::open(temp.path()).unwrap();
        let link = temp.path().join("link");
        std::os::unix::fs::symlink("..", &link).unwrap();
        assert!(!files::check_workspace_paths(&[link.as_path()], true));
        assert!(!files::check_workspace_paths(
            &[format!("{}/", link.display())],
            true
        ));
        assert!(dir.resolve(&link, true).is_err());
        assert!(dir.resolve(&link.join("new"), false).is_err());
    }
}
