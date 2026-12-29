//! Real inserts, an omitted row, end-to-end navigation, streamed text/byte
//! search and a verified no-clobber range export. No generated payload is kept.
use deltapane_core::session::Pool;
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{BufWriter, Write},
    time::Instant,
};
fn main() {
    let count = std::env::args()
        .nth(1)
        .map(|v| v.parse::<u64>().unwrap())
        .unwrap_or(2_000_000);
    assert!(count >= 10_000);
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().canonicalize().unwrap();
    let paths = ["base.log", "update.log"].map(|s| dir.join(s));
    for (side, path) in paths.iter().enumerate() {
        let mut output = BufWriter::new(File::create(path).unwrap());
        for i in 0..count {
            if side == 1 && i == 95 {
                for extra in 0..500 {
                    writeln!(output, "更新 · added {extra:03}").unwrap();
                }
            }
            if side == 1 && i == count / 2 {
                continue;
            }
            writeln!(
                output,
                "{i:09} 流式日志 · node={:03} tag=page-alignment cursor=0x{:016x}",
                i % 311,
                i * 8189
            )
            .unwrap();
        }
        write!(output, "最后一条 station=F803").unwrap();
        output.flush().unwrap();
        output.get_ref().sync_all().unwrap();
    }
    let pool = Pool::default();
    let exec = |value: Value| {
        pool.execute(serde_json::from_value(value).unwrap(), |path| {
            Ok(path.to_owned())
        })
        .unwrap()
    };
    let start = Instant::now();
    let mut info = exec(json!({"op":"open","paths":paths,"encodings":["auto","auto"]}));
    let id = info["id"].as_u64().unwrap();
    let page = |i: u64| exec(json!({"op":"page","id":id,"start":i,"count":96,"hex":false}));
    let first = serde_json::to_vec(&page(0)).unwrap().len();
    let first_elapsed = start.elapsed();
    while info["ready"] != true {
        info = exec(json!({"op":"index","id":id}));
    }
    let indexed = start.elapsed();
    assert_eq!(info["alignedRows"], count + 501);
    let mut seeks = Vec::new();
    for i in 1..=51 {
        let start = Instant::now();
        let row =
            exec(json!({"op":"locate","id":id,"side":0,"pos":i*7919%(count-96),"byLine":true}))
                .as_u64()
                .unwrap();
        let payload = page(row);
        assert_eq!(payload[0]["left"]["line"], i * 7919 % (count - 96) + 1);
        std::hint::black_box(serde_json::to_vec(&payload).unwrap());
        seeks.push(start.elapsed());
    }
    seeks.sort();
    let total = info["files"][0]["size"].as_u64().unwrap();
    let hash_bytes = info["alignmentBytes"].as_u64().unwrap()
        + info["files"][0]["indexBytes"].as_u64().unwrap()
        + info["files"][1]["indexBytes"].as_u64().unwrap();
    println!("left={total}, right={}, rows={}, first_wire={first}, first={first_elapsed:.3?}, indexed={indexed:.3?}, persistent_index_bytes={hash_bytes}, seek_page_median={:.3?}, p95={:.3?}",info["files"][1]["size"],info["alignedRows"],seeks[25],seeks[48]);
    for (query, hex) in [("最后一条 station=F803", false), ("46 38 30 33", true)] {
        let start = Instant::now();
        let mut from = Value::Null;
        let mut steps = 0;
        loop {
            let hit = exec(
                json!({"op":"search","id":id,"side":0,"query":query,"hex":hex,"reverse":false,"from":from}),
            );
            steps += 1;
            if let Some(pos) = hit["hit"].as_u64() {
                assert_eq!(pos, total - if hex { 4 } else { query.len() as u64 });
                break;
            }
            from = hit["next"].clone();
            assert!(from.is_number());
        }
        println!(
            "search_hex={hex} steps={steps} elapsed={:.3?}",
            start.elapsed()
        );
    }
    let path = dir.join("stream.bin");
    let n = (total - 1).min(64 * 1024 * 1024);
    let start = Instant::now();
    let plan = exec(json!({"op":"previewExport","id":id,"side":0,"path":path,"start":1,"end":n+1}));
    let elapsed = start.elapsed();
    let start = Instant::now();
    exec(json!({"op":"export","id":id,"token":plan["token"],"confirmed":true}));
    let written = start.elapsed();
    let mut verify = blake3::Hasher::new();
    std::io::copy(&mut File::open(&path).unwrap(), &mut verify).unwrap();
    assert_eq!(
        verify.finalize().to_hex().as_str(),
        plan["hash"].as_str().unwrap()
    );
    assert_eq!(fs::metadata(path).unwrap().len(), n);
    println!("streamed_bytes={n} preview={elapsed:.3?}, commit={written:.3?}, verified=true");
}
