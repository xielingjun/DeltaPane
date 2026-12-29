use deltapane_core::history::inspect;
use std::{fs, path::Path, process::Command};

fn git(dir: &Path, args: &[&str]) -> String {
    let cmd = Command::new("git")
        .current_dir(dir)
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env(
            "GIT_CONFIG_GLOBAL",
            if cfg!(windows) { "NUL" } else { "/dev/null" },
        )
        .args([
            "--literal-pathspecs",
            "-c",
            "user.name=本地审阅",
            "-c",
            "user.email=test@example.invalid",
            "-c",
            "commit.gpgSign=false",
        ])
        .args(args)
        .output()
        .expect("local git required");
    assert!(
        cmd.status.success(),
        "{}",
        String::from_utf8_lossy(&cmd.stderr)
    );
    String::from_utf8(cmd.stdout).unwrap().trim().to_owned()
}

fn init() -> tempfile::TempDir {
    let tmp = tempfile::tempdir().unwrap();
    git(tmp.path(), &["init", "-q"]);
    fs::create_dir(tmp.path().join("语言 示例")).unwrap();
    tmp
}

fn commit(root: &Path, message: &str) -> String {
    git(root, &["add", "-A"]);
    git(root, &["commit", "-q", "-m", message]);
    git(root, &["rev-parse", "HEAD"])
}

#[test]
fn literal_selection_revisions_and_working_copy_are_isolated() {
    let tmp = init();
    let root = tmp.path();
    let path = root.join("语言 示例/-[a].ts");
    fs::write(&path, "中文甲\r\n").unwrap();
    let first = commit(root, "第一版中文");
    fs::write(&path, "").unwrap();
    let second = commit(root, "清空");
    fs::write(root.join("语言 示例/-a.ts"), "other").unwrap();
    let other = commit(root, "glob");
    fs::write(&path, "未提交").unwrap();
    git(root, &["config", "core.fsmonitor", "not-a-trusted-program"]);
    git(root, &["config", "log.showSignature", "true"]);
    let list = inspect(&path, None).unwrap();
    assert_eq!(list["entries"].as_array().unwrap().len(), 2);
    assert_eq!(list["entries"][0]["id"], second);
    assert_eq!(list["entries"][1]["subject"], "第一版中文");
    assert_eq!(list["entries"][1]["author"], "本地审阅");
    assert_eq!(inspect(&path, Some(&first)).unwrap()["text"], "中文甲\r\n");
    assert_eq!(inspect(&path, Some(&second)).unwrap()["text"], "");
    for id in [&other, "--version", "HEAD", "abc", "../../config"] {
        assert_eq!(inspect(&path, Some(id)).unwrap_err(), "GIT_REVISION");
    }
    assert_eq!(fs::read_to_string(path).unwrap(), "未提交");
}

#[test]
fn binary_and_untracked_files_are_explicit() {
    let tmp = init();
    let root = tmp.path();
    let path = root.join("x");
    fs::write(&path, [0, 1, 2, 3]).unwrap();
    let first = commit(root, "binary");
    assert_eq!(inspect(&path, Some(&first)).unwrap_err(), "GIT_BINARY");
    fs::write(&path, [0xff, 0xfe, b'A', 0]).unwrap();
    let id = commit(root, "BOM");
    assert_eq!(inspect(&path, Some(&id)).unwrap()["text"], "A");
    let new = root.join("new");
    fs::write(&new, "").unwrap();
    assert_eq!(inspect(&new, None).unwrap_err(), "GIT_UNTRACKED");
    assert!(inspect(Path::new("relative"), None).is_err());
}

#[cfg(unix)]
#[test]
fn both_working_and_historical_symlinks_are_refused() {
    let tmp = init();
    let root = tmp.path();
    let path = root.join("linked");
    std::os::unix::fs::symlink("missing", &path).unwrap();
    let id = commit(root, "link");
    assert_eq!(inspect(&path, None).unwrap_err(), "FILE_LINK");
    fs::remove_file(&path).unwrap();
    fs::write(&path, "real").unwrap();
    commit(root, "regular");
    assert_eq!(inspect(&path, Some(&id)).unwrap_err(), "FILE_TYPE");
}

use deltapane_core::history::project;
use serde_json::{json, Value};

fn branches(dir: &Path, first: &str, second: &str) -> (Value, Value) {
    let list = project(dir, json!({"kind":"refs"})).unwrap();
    let select = |name: &str| {
        list["branches"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["name"] == name)
            .unwrap()
            .clone()
    };
    (select(first), select(second))
}

#[test]
fn project_revision_membership_renames_and_custom_shared_base() {
    let tmp = init();
    let root = tmp.path();
    let file = root.join("语言 示例/-[a].ts");
    let old = root.join("语言 示例/旧.ts");
    fs::write(&old, "a\nb\nc\nd\n").unwrap();
    fs::write(root.join("config"), "first").unwrap();
    let earliest = commit(root, "initial");
    fs::write(root.join("config"), "common").unwrap();
    let base = commit(root, "common");
    git(root, &["checkout", "-qb", "left/甲"]);
    fs::write(root.join("config"), "left").unwrap();
    commit(root, "left");
    git(root, &["checkout", "-qb", "right/乙", &base]);
    fs::rename(&old, &file).unwrap();
    fs::write(&file, "a\nb\nc\nd\ne\n").unwrap();
    fs::write(root.join("config"), "right").unwrap();
    let head = commit(root, "rename and change");
    fs::write(&file, "working file").unwrap();
    let log = inspect(&file, None).unwrap();
    assert_eq!(log["entries"][0]["previous"], "语言 示例/旧.ts");
    assert_eq!(
        inspect(&file, Some(&earliest)).unwrap()["text"],
        "a\nb\nc\nd\n"
    );
    let (left, right) = branches(&file, "left/甲", "right/乙");
    let diff = project(root, json!({"kind":"changes","left":left,"right":right})).unwrap();
    assert_eq!(diff["bases"][0]["id"], base);
    assert_eq!(diff["bases"][1]["id"], earliest);
    let rows = diff["entries"].as_array().unwrap();
    assert_eq!(rows.len(), 2);
    let open = |i: usize, id: &str| json!({"kind":"open","left":left,"right":right,"row":rows[i],"base":id});
    let two = project(root, open(0, &earliest)).unwrap();
    assert_eq!(two["left"]["text"], "left");
    assert_eq!(two["right"]["text"], "right");
    assert_eq!(two["base"]["text"], "first");
    let rename = project(root, open(1, &base)).unwrap();
    assert_eq!(rename["base"]["path"], "语言 示例/旧.ts");
    assert_eq!(rename["right"]["text"], "a\nb\nc\nd\ne\n");
    assert_eq!(rename["base"]["text"], rename["left"]["text"]);
    let mut forged = open(0, &base);
    forged["row"]["paths"][0] = json!("../config");
    assert_eq!(project(root, forged).unwrap_err(), "GIT_REVISION");
    assert_eq!(project(root, open(0, &head)).unwrap_err(), "GIT_REVISION");
    assert_eq!(git(root, &["rev-parse", "HEAD"]), head);
    assert_eq!(fs::read_to_string(&file).unwrap(), "working file");
    commit(root, "moved tip");
    assert_eq!(project(root, open(0, &base)).unwrap_err(), "GIT_REVISION");
}

#[test]
fn project_missing_binary_unrelated_branches_and_invalid_inputs() {
    let tmp = init();
    let root = tmp.path();
    git(root, &["checkout", "-qb", "first"]);
    fs::write(root.join("deleted"), "only in first").unwrap();
    commit(root, "left");
    git(root, &["checkout", "--orphan", "second"]);
    fs::remove_file(root.join("deleted")).unwrap();
    fs::write(root.join("added"), "only in second").unwrap();
    fs::write(root.join("binary"), [0, 0, 1, 0]).unwrap();
    commit(root, "right");
    let (left, right) = branches(root, "first", "second");
    let diff = project(root, json!({"kind":"changes","left":left,"right":right})).unwrap();
    assert_eq!(diff["bases"], json!([]));
    assert_eq!(diff["entries"].as_array().unwrap().len(), 3);
    let open = |n: usize| {
        project(
            root,
            json!({"kind":"open","left":left,"right":right,"row":diff["entries"][n]}),
        )
    };
    assert_eq!(open(0).unwrap()["left"]["missing"], true);
    assert_eq!(open(1).unwrap_err(), "GIT_BINARY");
    assert_eq!(open(2).unwrap()["right"]["text"], "");
    assert!(project(&root.join(".git"), json!({"kind":"refs"})).is_err());
    assert!(project(&root.join("missing/.."), json!({"kind":"refs"})).is_err());
    assert!(project(
        root,
        json!({"kind":"changes","left":{"name":"--not-a-ref","id":"HEAD"},"right":right})
    )
    .is_err());
}

#[cfg(unix)]
#[test]
fn project_refuses_link_content_and_directory_links() {
    let tmp = init();
    let root = tmp.path();
    fs::write(root.join("safe"), "normal").unwrap();
    commit(root, "regular");
    git(root, &["branch", "one"]);
    std::os::unix::fs::symlink("safe", root.join("linked")).unwrap();
    commit(root, "link");
    git(root, &["branch", "two"]);
    let (left, right) = branches(root, "one", "two");
    let data = project(root, json!({"kind":"changes","left":left,"right":right})).unwrap();
    assert_eq!(data["entries"][0]["modes"][1], "120000");
    let opened = project(
        root,
        json!({"kind":"open","left":left,"right":right,"row":data["entries"][0]}),
    );
    assert_eq!(opened.unwrap_err(), "FILE_TYPE");
    std::os::unix::fs::symlink(root, root.join("loop")).unwrap();
    assert_eq!(
        project(&root.join("loop"), json!({"kind":"refs"})).unwrap_err(),
        "FILE_LINK"
    );
}
