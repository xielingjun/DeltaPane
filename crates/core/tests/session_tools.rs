use deltapane_core::session::Pool;
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tempfile::TempDir;

struct Fixture {
    pool: Pool,
    _temp: TempDir,
    dir: PathBuf,
    left: PathBuf,
    id: u64,
    status: Value,
}

impl Fixture {
    fn new(a: &[u8], b: &[u8]) -> Self {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().canonicalize().unwrap();
        let left = dir.join("input-A");
        let right = dir.join("input-B");
        fs::write(&left, a).unwrap();
        fs::write(&right, b).unwrap();
        let pool = Pool::default();
        let execute = |req: Value| {
            pool.execute(serde_json::from_value(req).unwrap(), |path| {
                Ok(path.to_owned())
            })
            .unwrap()
        };
        let mut status =
            execute(json!({"op":"open","paths":[left,right],"encodings":["auto","auto"]}));
        let id = status["id"].as_u64().unwrap();
        let mut steps = 0;
        while status["ready"] != true {
            status = execute(json!({"op":"index","id":id}));
            steps += 1;
            assert!(steps < 1024, "index stalled");
        }
        Self {
            pool,
            _temp: temp,
            dir,
            left,
            id,
            status,
        }
    }

    fn run(&self, mut request: Value) -> Result<Value, String> {
        request["id"] = json!(self.id);
        self.pool
            .execute(serde_json::from_value(request).unwrap(), |path| {
                Ok(path.to_owned())
            })
    }
    fn q(&self, request: Value) -> Value {
        self.run(request).unwrap()
    }
    fn page(&self, start: u64, count: u64) -> Value {
        self.q(json!({"op":"page","start":start,"count":count,"hex":false}))
    }
    fn find(&self, mut start: u64, reverse: bool) -> Option<u64> {
        for _ in 0..1024 {
            let trial = self.q(json!({"op":"find","start":start,"reverse":reverse,"hex":false}));
            if let Some(n) = trial["next"].as_u64() {
                start = n;
            } else {
                return trial["row"].as_u64();
            }
        }
        panic!("find stalled")
    }
    fn search(&self, query: &str, hex: bool, reverse: bool, mut from: Option<u64>) -> Value {
        for _ in 0..1024 {
            let result=self.q(json!({"op":"search","side":0,"query":query,"hex":hex,"reverse":reverse,"from":from}));
            from = result["next"].as_u64();
            if from.is_none() {
                return result;
            }
        }
        panic!("search stalled")
    }
    fn preview(&self, dest: &Path, start: u64, end: u64) -> Value {
        self.q(json!({"op":"previewExport","side":0,"path":dest,"start":start,"end":end}))
    }
    fn save(&self, p: &Value, confirmed: bool) -> Result<Value, String> {
        self.run(json!({"op":"export","confirmed":confirmed,"token":p["token"]}))
    }
}

#[test]
fn adjacent_visual_pages_align_both_sides_and_map_navigation() {
    let mut l = String::new();
    let mut r = String::new();
    for n in 0..45000 {
        let data = format!("第 {n} 行\n");
        if n == 95 {
            r.push_str("first\nsecond\n");
        }
        if n == 20100 {
            l.push_str("delete\n");
        }
        l.push_str(&data);
        r.push_str(&data);
    }
    let f = Fixture::new(l.as_bytes(), r.as_bytes());
    assert_eq!(f.status["alignedRows"], 45003);
    assert_eq!(f.find(0, false), Some(95));
    assert_eq!(f.find(97, false), Some(20102));
    assert_eq!(f.find(45002, true), Some(20102));
    assert_eq!(f.find(20103, false), None);
    assert_eq!(f.find(20101, true), Some(96));
    assert_eq!(f.page(0, 96)[95]["left"], Value::Null);
    let page = f.page(96, 96);
    assert_eq!(page[0]["right"]["text"], "second");
    assert_eq!(page[1]["left"]["line"], 96);
    assert_eq!(page[1]["right"]["line"], 98);
    assert_eq!(page[1]["changed"], false);
    for (side, pos) in [(0, 95), (1, 97)] {
        assert_eq!(
            f.q(json!({"op":"locate","side":side,"pos":pos,"byLine":true})),
            97
        );
    }
    assert_eq!(f.search("第 95 行", false, false, None)["row"], 97);
    assert_eq!(f.page(20102, 1)[0]["right"], Value::Null);
    assert_eq!(f.page(45002, 1)[0]["changed"], false);
}

#[test]
fn giant_line_spans_multiple_index_windows_and_realignment_survives_eof() {
    let prefix = "prefix\n".repeat(95);
    let suffix = "omega\n".repeat(1100);
    let left = format!("{prefix}{}\n{suffix}", "中文".repeat(1500000));
    let right = format!("{prefix}{suffix}");
    let f = Fixture::new(left.as_bytes(), right.as_bytes());
    let end = f.status["alignedRows"].as_u64().unwrap();
    assert!(end > 9000);
    let next = end - 1100;
    let pair = f.page(next - 1, 2);
    assert_eq!(pair[0]["right"], Value::Null);
    assert_eq!(pair[1]["changed"], false);
    assert_eq!(pair[1]["left"]["line"], 97);
    assert_eq!(pair[1]["right"]["line"], 96);
    assert_eq!(f.find(next, false), None);
    assert_eq!(f.find(end - 1, true), Some(next - 1));
    assert_eq!(
        f.q(json!({"op":"locate","side":1,"pos":95,"byLine":true})),
        next
    );
}

#[test]
fn gap_spanning_many_pages_never_loses_source_rows() {
    let common = (0..15000).map(|n| format!("row {n}\n")).collect::<String>();
    let right = format!("{}{common}", "extra\n".repeat(700));
    let f = Fixture::new(common.as_bytes(), right.as_bytes());
    assert_eq!(f.status["alignedRows"], 15700);
    assert_eq!(f.page(699, 2)[1]["changed"], false);
    assert_eq!(f.find(700, false), None);
    assert_eq!(f.search("row 1\n", false, false, None)["row"], 701);
}

#[test]
fn forward_and_backward_search_preserve_overlap_and_cross_io_boundaries() {
    let pos = 2 * 1024 * 1024 - 4;
    let left = format!("{}🌙中文\r\n1234{}", "x".repeat(pos), "y".repeat(pos + 32));
    let f = Fixture::new(left.as_bytes(), b"");
    for reverse in [false, true] {
        let query = f.search("🌙中文\r\n1234", false, reverse, None);
        assert_eq!(query["hit"], pos);
        assert_eq!(query["length"], 16);
        assert!(query["marks"].as_array().unwrap().len() >= 3);
        assert_eq!(
            f.search("F0 9F 8C 99 E4 B8 AD E6 96 87", true, reverse, None)["hit"],
            pos
        );
    }
    assert!(f.search("missing", false, false, None)["hit"].is_null());
    assert_eq!(f.search("xxx", false, false, Some(1))["hit"], 1);
    assert_eq!(f.search("xxx", false, true, Some(22))["hit"], 22);
    assert_eq!(f.search("zzz", false, true, Some(0))["hit"], Value::Null);
    assert_eq!(
        f.run(json!({"op":"search","side":0,"query":"A0 1","hex":true,"reverse":false}))
            .unwrap_err(),
        "SEARCH_HEX"
    );
}

#[test]
fn search_advances_between_chunks_and_rejects_gb_trail_bytes() {
    let mut blob = vec![0; 3 * 1024 * 1024];
    blob.extend_from_slice(b"\xde\xad\xbe\xef");
    let f = Fixture::new(&blob, b"");
    let first = f.q(json!({"op":"search","side":0,"query":"DEADBEEF","hex":true,"reverse":false}));
    assert_eq!(first["next"], 2 * 1024 * 1024);
    assert_eq!(
        f.search("0xDE AD be ef", true, false, None)["hit"],
        3 * 1024 * 1024
    );
    let gb = Fixture::new(&[0x81, 0x61, 0x61], b"");
    assert_eq!(gb.search("a", false, false, None)["hit"], 2);
    assert_eq!(gb.search("a", false, true, Some(1))["hit"], Value::Null);
    assert_eq!(gb.search("61", true, false, None)["hit"], 1);
    let utf16 = "\u{feff}配🌙置"
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect::<Vec<_>>();
    let pair = Fixture::new(&utf16, b"");
    let hit = pair.search("🌙", false, false, None);
    assert_eq!(hit["hit"], 4);
    assert_eq!(hit["marks"][0], json!([0, 1, 3]));
}

#[test]
fn previews_are_one_shot_and_stream_exact_bytes_without_overwrite() {
    let bytes = (0..=255_u8).cycle().take(3_100_000).collect::<Vec<_>>();
    let f = Fixture::new(&bytes, b"");
    let path = f.dir.join("range.bin");
    let declined = f.preview(&path, 9, 3_000_009);
    assert_eq!(declined["length"], 3_000_000);
    assert!(!path.exists());
    assert_eq!(f.save(&declined, false).unwrap_err(), "UNCONFIRMED");
    assert_eq!(f.save(&declined, true).unwrap_err(), "EXPORT_EXPIRED");
    let discarded = f.preview(&path, 9, 3_000_009);
    f.q(json!({"op":"discardExport","token":discarded["token"]}));
    assert_eq!(f.save(&discarded, true).unwrap_err(), "EXPORT_EXPIRED");
    let p = f.preview(&path, 9, 3_000_009);
    assert_eq!(p["head"][0], 9);
    f.save(&p, true).unwrap();
    assert_eq!(fs::read(&path).unwrap(), bytes[9..3_000_009]);
    assert_eq!(f.save(&p, true).unwrap_err(), "EXPORT_EXPIRED");
    assert_eq!(
        f.run(json!({"op":"previewExport","side":0,"path":path,"start":0,"end":1}))
            .unwrap_err(),
        "FILE_EXISTS"
    );
    assert_eq!(fs::read(&f.left).unwrap(), bytes);
    assert_eq!(fs::read_dir(&f.dir).unwrap().count(), 3);
}

#[test]
fn changed_content_or_replaced_destination_blocks_publication() {
    let f = Fixture::new(b"original", b"");
    let path = f.dir.join("new");
    let p = f.preview(&path, 0, 8);
    fs::write(&path, b"external").unwrap();
    assert_eq!(f.save(&p, true).unwrap_err(), "FILE_EXISTS");
    assert_eq!(fs::read(&path).unwrap(), b"external");
    let dest = f.dir.join("copy");
    let p = f.preview(&dest, 0, 8);
    let before = fs::metadata(&f.left).unwrap().modified().unwrap();
    let mut file = fs::OpenOptions::new().write(true).open(&f.left).unwrap();
    file.write_all(b"modified").unwrap();
    file.set_modified(before).unwrap();
    drop(file);
    assert_eq!(f.save(&p, true).unwrap_err(), "FILE_CHANGED");
    assert!(!dest.exists());
    assert_eq!(fs::read_dir(&f.dir).unwrap().count(), 3);
}

#[test]
fn rejects_bad_ranges_and_allows_explicit_empty_source() {
    let f = Fixture::new(b"", b"");
    let path = f.dir.join("empty");
    assert_eq!(
        f.run(json!({"op":"previewExport","side":0,"path":path,"start":0,"end":1}))
            .unwrap_err(),
        "EXPORT_RANGE"
    );
    let p = f.preview(&path, 0, 0);
    f.save(&p, true).unwrap();
    assert_eq!(fs::metadata(&path).unwrap().len(), 0);
    let f = Fixture::new(b"abc", b"");
    assert_eq!(
        f.run(json!({"op":"previewExport","side":0,"path":f.dir.join("new"),"start":2,"end":1}))
            .unwrap_err(),
        "EXPORT_RANGE"
    );
}

#[cfg(unix)]
#[test]
fn refuses_linked_parent_and_directory_replacement_after_confirmation() {
    use std::os::unix::fs::symlink;
    let f = Fixture::new(b"data", b"");
    let a = f.dir.join("real");
    let link = f.dir.join("link");
    fs::create_dir(&a).unwrap();
    symlink(&a, &link).unwrap();
    assert_eq!(
        f.run(json!({"op":"previewExport","path":link.join("new"),"side":0,"start":0,"end":4}))
            .unwrap_err(),
        "FILE_LINK"
    );
    let path = a.join("new");
    let p = f.preview(&path, 0, 4);
    fs::rename(&a, f.dir.join("renamed")).unwrap();
    fs::create_dir(&a).unwrap();
    assert_eq!(f.save(&p, true).unwrap_err(), "FILE_CHANGED");
    assert!(!path.exists());
}

#[test]
fn repeated_delimiter_cannot_steal_a_stronger_nearby_anchor() {
    let l = b"frame 7\n---\nA\nB\nC\nD\nE\nF\n";
    let r = b"extra\nframe 7\nnoise\nframe 7\n---\nA\nB\nC\nD\nE\nF\n";
    let f = Fixture::new(l, r);
    let page = f.page(0, 11);
    for i in 0..3 {
        assert!(page[i]["left"].is_null());
    }
    assert_eq!(page[3]["left"]["line"], 1);
    assert_eq!(page[3]["right"]["line"], 4);
    assert_eq!(f.find(3, false), None);
}

#[test]
fn deferred_unanchored_insert_resumes_the_original_window_in_both_directions() {
    let common = (0..90000)
        .map(|n| format!("row {n:06}\n"))
        .collect::<String>();
    let updated = format!("{}{common}", "流式输入等待\n".repeat(160004));
    for (a, b, side) in [(&common, &updated, 0), (&updated, &common, 1)] {
        let f = Fixture::new(a.as_bytes(), b.as_bytes());
        assert_eq!(f.status["alignedRows"], 250004);
        let page = f.page(160003, 2);
        let col = if side == 0 { "left" } else { "right" };
        assert!(page[0][col].is_null());
        assert_eq!(page[1][col]["line"], 1);
        assert_eq!(page[1]["changed"], false);
        assert_eq!(
            f.q(json!({"op":"locate","side":side,"pos":777,"byLine":true})),
            160781
        );
        assert_eq!(f.find(160004, false), None);
    }
}

#[test]
fn disjoint_blocks_stay_paired_and_reordered_rows_remain_recoverable() {
    let f = Fixture::new(
        "left\n".repeat(155000).as_bytes(),
        "right\n".repeat(155000).as_bytes(),
    );
    assert_eq!(f.status["alignedRows"], 155000);
    for i in [0, 65536, 154999] {
        let row = &f.page(i, 1)[0];
        assert_eq!(row["left"]["line"], i + 1);
        assert_eq!(row["right"]["line"], i + 1);
        assert_eq!(row["changed"], true);
    }
    let block = |prefix: &str, n: usize| {
        (0..n)
            .map(|i| format!("{prefix} {i}\n"))
            .collect::<String>()
    };
    let (a, b, c) = (block("甲", 87), block("乙", 21), block("丙", 101));
    let (l, r) = (format!("{a}{b}{c}"), format!("{b}{a}{c}"));
    let f = Fixture::new(l.as_bytes(), r.as_bytes());
    assert_eq!(f.status["alignedRows"], 230);
    let mut observed = [String::new(), String::new()];
    for from in [0, 96, 192] {
        for row in f.page(from, 96).as_array().unwrap() {
            for (s, key) in ["left", "right"].into_iter().enumerate() {
                if let Some(text) = row[key]["text"].as_str() {
                    observed[s].push_str(text);
                    observed[s].push('\n');
                }
            }
        }
    }
    assert_eq!(observed, [l, r]);
    assert_eq!(f.find(129, false), None);
}

#[test]
fn a_periodic_heartbeat_does_not_hide_a_reordered_interval() {
    let emit = |i: usize| {
        if i % 4 == 3 {
            "pulse\n".to_owned()
        } else {
            format!("packet {i}\n")
        }
    };
    let stream = |from, until| (from..until).map(emit).collect::<String>();
    let (a, b, c) = (stream(0, 2048), stream(2048, 2288), stream(2288, 5000));
    let l = format!("{a}{b}{c}");
    let r = format!("{b}{a}{c}");
    let f = Fixture::new(l.as_bytes(), r.as_bytes());
    assert_eq!(f.status["alignedRows"], 5240);
    assert!(f.page(239, 1)[0]["left"].is_null());
    assert_eq!(f.page(240, 1)[0]["left"]["line"], 1);
    assert_eq!(f.page(240, 1)[0]["changed"], false);
    assert_eq!(f.find(240, false), Some(2288));
    assert_eq!(f.find(2528, false), None);
}
