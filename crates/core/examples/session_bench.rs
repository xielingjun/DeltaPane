//! Physical file benchmark with bounded IPC, first page, index, seek and search.
//! Use /usr/bin/time -l on macOS or /usr/bin/time -v on Linux for peak RSS.
use deltapane_core::session::{Pool, Request};
use std::{
    fs::File,
    io::{BufWriter, Write},
    time::Instant,
};

fn main() {
    let n = std::env::args()
        .nth(1)
        .map(|x| x.parse::<u64>().unwrap())
        .unwrap_or(2_000_000);
    assert!(n >= 10_000);
    let dir = tempfile::tempdir().unwrap();
    let paths =
        ["left.log", "right.log"].map(|name| dir.path().join(name).to_str().unwrap().to_owned());
    let mut size = 0;
    for (index, path) in paths.iter().enumerate() {
        let mut w = BufWriter::new(File::create(path).unwrap());
        for i in 0..n {
            let state = if i == n - 5 && index == 1 {
                "FAIL"
            } else {
                "PASS"
            };
            writeln!(
                w,
                "{i:09} 采样日志 station={:03} status={state} sensor=0x{:016x} local",
                i % 105,
                i * 93
            )
            .unwrap();
        }
        w.flush().unwrap();
        w.get_ref().sync_all().unwrap();
        size = w.get_ref().metadata().unwrap().len();
    }
    let p = Pool::default();
    let exec = |r| p.execute(r, |path| Ok(path.to_owned())).unwrap();
    let start = Instant::now();
    let mut status = exec(Request::Open {
        paths,
        encodings: ["auto".into(), "auto".into()],
    });
    let id = status["id"].as_u64().unwrap();
    let page = |row| {
        exec(Request::Page {
            id,
            start: row,
            count: 96,
            hex: false,
        })
    };
    let first = page(0);
    assert_eq!(first[0]["left"]["line"], 1);
    let first_wire = serde_json::to_vec(&first).unwrap().len();
    let first_time = start.elapsed();
    let mut steps = 0;
    while status["ready"] != true {
        status = exec(Request::Index { id });
        steps += 1;
    }
    assert_eq!(status["files"][0]["lines"], n);
    let full_time = start.elapsed();
    let persistent = status["files"][0]["indexBytes"].as_u64().unwrap()
        + status["files"][1]["indexBytes"].as_u64().unwrap();
    println!("bytes/file={size}, rows/file={n}, index_steps={steps}, pair_index_bytes={persistent}, 96_row_ipc_bytes={first_wire}, first_page={first_time:.3?}, indexed_pair={full_time:.3?}");
    let mut times = vec![];
    for i in 1..=51 {
        let at = i * 198731 % (n - 96);
        let start = Instant::now();
        let row = exec(Request::Locate {
            id,
            side: 0,
            pos: at,
            by_line: true,
        })
        .as_u64()
        .unwrap();
        let data = page(row);
        let bytes = serde_json::to_vec(&data).unwrap().len();
        times.push(start.elapsed());
        assert_eq!(data[0]["left"]["line"], at + 1);
        assert!(bytes < 512 * 1024);
    }
    times.sort();
    let start = Instant::now();
    let mut at = 0;
    loop {
        let hit = exec(Request::Find {
            id,
            start: at,
            reverse: false,
            hex: false,
        });
        if hit["row"].is_number() {
            assert_eq!(hit["row"], n - 5);
            break;
        }
        at = hit["next"].as_u64().unwrap();
    }
    let found = start.elapsed();
    let start = Instant::now();
    let hex = exec(Request::Page {
        id,
        start: size / 16 - 96,
        count: 96,
        hex: true,
    });
    assert_eq!(hex.as_array().unwrap().len(), 96);
    let bytes = serde_json::to_vec(&hex).unwrap().len();
    println!("seek_plus_page_51 median={:.3?} p95={:.3?}, find_last_change={found:.3?}, hex_tail={:.3?}, hex_ipc_bytes={bytes}",times[25],times[48],start.elapsed());
    exec(Request::Close { id });
}
