//! Compare repeat-heavy logs with a long insertion, an out-of-order group
//! and a unique final edit. Passing a directory keeps both input files for
//! measuring the native WebView. Never overwrite an existing sample.
use deltapane_core::session::Pool;
use serde_json::{json, Value};
use std::{
    fs::File,
    io::{BufWriter, Write},
    path::PathBuf,
    time::Instant,
};

const N: u64 = 2_000_000;
const AT: u64 = 16_012;
const INSERT: u64 = 160_004;
const OFFSET: u64 = 1_000_000;
const A: u64 = 2048;
const B: u64 = 240;

fn generate(file: File, side: usize) {
    let mut out = BufWriter::new(file);
    for row in 0..N {
        if side == 1 && row == AT {
            for _ in 0..INSERT {
                writeln!(
                    out,
                    "等待恢复 · status=replica_sync retry=queued group=background_01"
                )
                .unwrap();
            }
        }
        let n = if side == 1 && (OFFSET..OFFSET + B).contains(&row) {
            row + A
        } else if side == 1 && (OFFSET + B..OFFSET + A + B).contains(&row) {
            row - B
        } else {
            row
        };
        if n == N - 1 {
            writeln!(out, "末条记录 · node=上海 event=final state={side}").unwrap();
        } else if n % 4 == 3 {
            writeln!(
                out,
                "心跳 · node=上海 event=pulse status=ok channel=dispatch frequency=1hz"
            )
            .unwrap();
        } else {
            writeln!(
                out,
                "序号={n:09} node=上海 event=report port=8443 status=ok batch=0x{:08X}",
                n * 7
            )
            .unwrap();
        }
    }
    out.flush().unwrap();
    out.get_ref().sync_all().unwrap();
}

fn main() {
    let temp = tempfile::tempdir().unwrap();
    let root = std::env::args_os()
        .nth(1)
        .map_or_else(|| temp.path().to_path_buf(), PathBuf::from);
    std::fs::create_dir_all(&root).unwrap();
    let paths = ["left.log", "right.log"].map(|name| root.join(name));
    for (s, p) in paths.iter().enumerate() {
        generate(File::create_new(p).unwrap(), s);
        println!(
            "side={s} size={} rows={}",
            p.metadata().unwrap().len(),
            N + if s == 1 { INSERT } else { 0 }
        );
    }
    let pool = Pool::default();
    let ask = |v: Value| {
        pool.execute(serde_json::from_value(v).unwrap(), |path| {
            Ok(path.to_owned())
        })
        .unwrap()
    };
    let clock = Instant::now();
    let mut meta = ask(json!({"op":"open","paths":paths,"encodings":["auto","auto"]}));
    let id = meta["id"].as_u64().unwrap();
    let page = |row| ask(json!({"op":"page","id":id,"start":row,"count":96,"hex":false}));
    let wire = serde_json::to_vec(&page(0)).unwrap().len();
    let first = clock.elapsed();
    let mut steps = 0;
    while meta["ready"] != true {
        meta = ask(json!({"op":"index","id":id}));
        steps += 1;
        assert!(steps < 1024);
    }
    let elapsed = clock.elapsed();
    let rows = meta["alignedRows"].as_u64().unwrap();
    println!(
        "first={first:.3?} wire={wire} index={elapsed:.3?} batches={steps} rows={rows} bytes={}",
        meta["alignmentBytes"].as_u64().unwrap()
            + meta["files"][0]["indexBytes"].as_u64().unwrap()
            + meta["files"][1]["indexBytes"].as_u64().unwrap()
    );
    assert_eq!(rows, N + INSERT + B);
    for (pos, left, right) in [
        (AT, None, Some(AT)),
        (AT + INSERT - 1, None, Some(AT + INSERT - 1)),
        (AT + INSERT, Some(AT), Some(AT + INSERT)),
        (OFFSET + INSERT, None, Some(OFFSET + INSERT)),
        (OFFSET + INSERT + B, Some(OFFSET), Some(OFFSET + INSERT + B)),
        (OFFSET + INSERT + B + A, Some(OFFSET + A), None),
        (
            OFFSET + INSERT + B + A + B,
            Some(OFFSET + A + B),
            Some(OFFSET + A + B + INSERT),
        ),
    ] {
        let p = &page(pos)[0];
        for (key, expected) in [("left", left), ("right", right)] {
            assert_eq!(
                p[key]["line"].as_u64(),
                expected.map(|n| n + 1),
                "aligned row {pos} {key}"
            );
        }
        assert_eq!(p["changed"], left.is_none() || right.is_none());
    }
    let now = Instant::now();
    let mut from = OFFSET + INSERT + B + A + B;
    loop {
        let v = ask(json!({"op":"find","id":id,"start":from,"hex":false,"reverse":false}));
        if let Some(next) = v["next"].as_u64() {
            from = next;
        } else {
            assert_eq!(v["row"], rows - 1);
            break;
        }
    }
    println!(
        "verified=true last_change_row={rows} find_tail={:.3?}",
        now.elapsed()
    );
}
