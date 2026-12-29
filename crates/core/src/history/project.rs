//! Project comparisons use only commits advertised by the selected repository.
use super::{at, blob_doc, brief, git, oid, root, safe_name, LOG_LIMIT};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;

type Reply<T> = Result<T, String>;
const DIFF_LIMIT: usize = 16 * 1024 * 1024;

#[derive(Deserialize, Serialize, PartialEq)]
struct Branch {
    name: String,
    id: String,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum Request {
    Refs,
    Changes {
        left: Branch,
        right: Branch,
    },
    Open {
        left: Branch,
        right: Branch,
        row: Row,
        base: Option<String>,
    },
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Row {
    status: String,
    paths: [String; 2],
    modes: [String; 2],
    #[serde(skip)]
    blobs: [String; 2],
}

fn refs(dir: &Path) -> Reply<Vec<Branch>> {
    let raw = git(
        dir,
        &[
            "for-each-ref",
            "--sort=-HEAD",
            "--format=%(refname)%00%(objectname)",
            "refs/heads/",
        ],
        LOG_LIMIT,
    )?;
    let mut result = Vec::new();
    for row in std::str::from_utf8(&raw).map_err(|_| "GIT_READ")?.lines() {
        let (name, id) = row.split_once('\0').ok_or("GIT_READ")?;
        if !oid(id) {
            return Err("GIT_READ".into());
        }
        let name = safe_name(name.strip_prefix("refs/heads/").ok_or("GIT_READ")?)?;
        result.push(Branch {
            name: name.to_owned(),
            id: id.to_owned(),
        });
        if result.len() > 2000 {
            return Err("GIT_LARGE".into());
        }
    }
    Ok(result)
}

// NUL delimiters distinguish a path containing spaces from a second name.
fn changes(dir: &Path, left: &str, right: &str) -> Reply<Vec<Row>> {
    let raw = git(
        dir,
        &[
            "diff-tree",
            "--no-commit-id",
            "--no-ext-diff",
            "--no-textconv",
            "--ignore-submodules=none",
            "-r",
            "--find-renames=50%",
            "-l500",
            "--no-abbrev",
            "--raw",
            "-z",
            left,
            right,
            "--",
        ],
        DIFF_LIMIT,
    )?;
    if raw.is_empty() {
        return Ok(vec![]);
    }
    let mut fields = std::str::from_utf8(&raw)
        .map_err(|_| "GIT_READ")?
        .strip_suffix('\0')
        .ok_or("GIT_READ")?
        .split('\0');
    let mut rows = Vec::new();
    while let Some(header) = fields.next() {
        let fields_info = header
            .strip_prefix(':')
            .ok_or("GIT_READ")?
            .split_ascii_whitespace()
            .collect::<Vec<_>>();
        let [a, b, l, r, status] = fields_info.as_slice() else {
            return Err("GIT_READ".into());
        };
        if !oid(l) || !oid(r) {
            return Err("GIT_READ".into());
        }
        let from = safe_name(fields.next().ok_or("GIT_READ")?)?;
        let to = if status.starts_with('R') {
            safe_name(fields.next().ok_or("GIT_READ")?)?
        } else {
            from
        };
        rows.push(Row {
            status: (*status).to_owned(),
            paths: [from.to_owned(), to.to_owned()],
            modes: [(*a).to_owned(), (*b).to_owned()],
            blobs: [(*l).to_owned(), (*r).to_owned()],
        });
        if rows.len() > 50_000 {
            return Err("GIT_LARGE".into());
        }
    }
    Ok(rows)
}

fn bases(dir: &Path, left: &str, right: &str) -> Reply<Vec<Value>> {
    let ids = git(dir, &["merge-base", "--all", left, right], 8192)?;
    let ids = std::str::from_utf8(&ids)
        .map_err(|_| "GIT_READ")?
        .lines()
        .collect::<Vec<_>>();
    if ids.is_empty() {
        return Ok(vec![]);
    }
    if !ids.iter().all(|s| oid(s)) {
        return Err("GIT_READ".into());
    }
    let mut args = vec![
        "log",
        "--no-show-signature",
        "--no-ext-diff",
        "--no-textconv",
        "--max-count=100",
        "--topo-order",
        "--format=%H%x00%s",
        "-z",
    ];
    args.extend(&ids);
    args.push("--");
    let raw = git(dir, &args, LOG_LIMIT)?;
    let raw = String::from_utf8_lossy(&raw);
    let mut tokens = raw.strip_suffix('\0').ok_or("GIT_READ")?.split('\0');
    let mut result = Vec::new();
    while let Some(id) = tokens.next() {
        if !oid(id) {
            return Err("GIT_READ".into());
        }
        let subject = tokens.next().ok_or("GIT_READ")?;
        result.push(json!({"id":id,"subject":brief(subject),"best":ids.contains(&id)}));
    }
    result.sort_by_key(|e| e["best"] != true);
    Ok(result)
}

fn ancestor_name(dir: &Path, base: &str, tip: &str, path: &str) -> Reply<Option<String>> {
    if base != tip {
        for row in changes(dir, base, tip)? {
            if row.paths[1] == path {
                if row.status == "A" {
                    return Ok(None);
                }
                return Ok(Some(row.paths[0].clone()));
            }
        }
    }
    Ok(Some(path.to_owned()))
}

pub fn project(path: &Path, request: Value) -> Reply<Value> {
    let request: Request = serde_json::from_value(request).map_err(|_| "GIT_REVISION")?;
    let dir = root(path)?;
    let branches = refs(&dir)?;
    let (left, right, open) = match request {
        Request::Refs => return Ok(json!({"root":dir,"branches":branches})),
        Request::Changes { left, right } => (left, right, None),
        Request::Open {
            left,
            right,
            row,
            base,
        } => (left, right, Some((row, base))),
    };
    if left.name == right.name || !branches.contains(&left) || !branches.contains(&right) {
        return Err("GIT_REVISION".into());
    }
    let rows = changes(&dir, &left.id, &right.id)?;
    let Some((choice, base)) = open else {
        return Ok(json!({"entries":rows,"bases":bases(&dir,&left.id,&right.id)?}));
    };
    // Never trust a supplied pathname, blob id or a stale branch selection.
    let row = rows
        .into_iter()
        .find(|r| r.paths == choice.paths && r.status == choice.status && r.modes == choice.modes)
        .ok_or("GIT_REVISION")?;
    let mut result = json!({});
    let mut ancestor = None;
    if let Some(base) = &base {
        if !oid(base)
            || !bases(&dir, &left.id, &right.id)?
                .iter()
                .any(|v| v["id"] == *base)
        {
            return Err("GIT_REVISION".into());
        }
    }
    for (i, (key, tip)) in [("left", left), ("right", right)].into_iter().enumerate() {
        let name = &row.paths[i];
        let missing = row.modes[i] == "000000";
        let text = match row.modes[i].as_str() {
            "100644" | "100755" => blob_doc(&dir, &tip.id, &row.blobs[i])?["text"].take(),
            "000000" => json!(""),
            _ => return Err("FILE_TYPE".into()),
        };
        result[key] = json!({"path":name,"text":text,"missing":missing});
        if let Some(base) = &base {
            if !missing {
                if let Some(name) = ancestor_name(&dir, base, &tip.id, name)? {
                    if ancestor.as_ref().is_some_and(|prev| prev != &name) {
                        return Err("GIT_AMBIGUOUS".into());
                    }
                    ancestor = Some(name)
                }
            }
        }
    }
    if let Some(base) = base {
        let previous = if let Some(path) = &ancestor {
            at(&dir, &base, path)?
        } else {
            None
        };
        let name = ancestor.unwrap_or_else(|| row.paths[0].clone());
        let missing = previous.is_none();
        result["base"] = json!({"path":name,"missing":missing,"text":previous.map(|mut doc|doc["text"].take()).unwrap_or_else(||json!(""))});
    }
    if ["left", "right", "base"]
        .iter()
        .map(|key| result[*key]["text"].as_str().map_or(0, str::len))
        .sum::<usize>()
        > 48 * 1024 * 1024
        && result.get("base").is_some()
    {
        return Err("GIT_LARGE".into());
    }
    Ok(result)
}
