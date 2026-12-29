//! Repeatable end-to-end core benchmark using physical temporary files.
use deltapane_core::{files, text};
use std::{
    fs::File,
    io::{BufWriter, Write},
    time::{Duration, Instant},
};
fn median(t: &mut [Duration]) -> f64 {
    t.sort();
    t[t.len() / 2].as_secs_f64() * 1000.
}
fn main() {
    let n = std::env::args()
        .nth(1)
        .map(|s| s.parse::<usize>().unwrap())
        .unwrap_or(500_000);
    assert!(n >= 100);
    let dir = tempfile::tempdir().unwrap();
    let paths = [dir.path().join("左侧.log"), dir.path().join("右侧.log")];
    for (side, path) in paths.iter().enumerate() {
        let mut f = BufWriter::new(File::create(path).unwrap());
        for i in 0..n {
            let state = if side == 1 && i % 10_000 == 42 {
                "warn"
            } else {
                "info"
            };
            writeln!(
                f,
                "{i:09} 采集记录  station={:03}  category={state}  packet={:016x} local",
                i % 201,
                i * 41
            )
            .unwrap();
        }
        f.flush().unwrap();
        f.get_ref().sync_all().unwrap();
    }
    let mut reads = vec![];
    let mut diffs = vec![];
    let mut ipc = vec![];
    for run in 1..=5 {
        let start = Instant::now();
        let a = files::read(&paths[0]).unwrap();
        let b = files::read(&paths[1]).unwrap();
        assert!(!a.binary && !b.binary);
        reads.push(start.elapsed());
        let t = Instant::now();
        let d = text::compare(&a.text, &b.text, Default::default());
        diffs.push(t.elapsed());
        assert_eq!(d.hunks.len(), (n - 42).div_ceil(10_000));
        let t = Instant::now();
        let bytes = serde_json::to_vec(&d).unwrap().len();
        ipc.push(t.elapsed());
        println!("run={run} bytes_per_file={} lines={n} hunks={} read_pair={:?} diff={:?} diff_json={bytes}B",a.size,d.hunks.len(),reads.last().unwrap(),diffs.last().unwrap());
    }
    println!(
        "median read_pair_ms={:.2} diff_ms={:.2} serialize_diff_ms={:.3}",
        median(&mut reads),
        median(&mut diffs),
        median(&mut ipc)
    );
}
