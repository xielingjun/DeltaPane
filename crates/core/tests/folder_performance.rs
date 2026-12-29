//! Run as a separate integration test executable to measure this scan's own
//! in-memory cache. No time threshold depends on filesystem speed.
use deltapane_core::directory::compare_cached;
use std::{
    fs::{self, File},
    io::Write,
    sync::atomic::AtomicBool,
    time::Instant,
};

#[test]
fn real_folder_rescan_rehashes_only_the_changed_file() {
    let temp = tempfile::tempdir().unwrap();
    let left = temp.path().join("left");
    let right = temp.path().join("right");
    let large = std::env::var_os("DELTAPANE_BENCH_FOLDERS").is_some();
    let files = if large { 1000 } else { 32 };
    let mib = if large { 64 } else { 2 };
    let data = vec![0xa7; 1024 * 1024];
    for base in [&left, &right] {
        fs::create_dir_all(base.join("nested")).unwrap();
        for n in 0..files {
            fs::write(base.join(format!("nested/{n}.txt")), format!("样本 {n}")).unwrap();
        }
        let mut stream = File::create(base.join("blob")).unwrap();
        for _ in 0..mib {
            stream.write_all(&data).unwrap();
        }
        stream.sync_all().unwrap();
    }
    let cancel = AtomicBool::new(false);
    for pass in 0..if large { 3 } else { 1 } {
        fs::write(right.join("nested/0.txt"), "样本 0").unwrap();
        for incremental in [false, true] {
            if incremental {
                fs::write(right.join("nested/0.txt"), format!("changed {pass}")).unwrap();
            }
            let start = Instant::now();
            let rows = compare_cached(&left, &right, &[], incremental, &cancel, |_| {}).unwrap();
            let elapsed = start.elapsed().as_secs_f64() * 1000.0;
            let reused = rows.iter().map(|r| usize::from(r.reused)).sum::<usize>();
            assert_eq!(rows.len(), files + 2);
            assert_eq!(reused, if incremental { files * 2 + 1 } else { 0 });
            assert_eq!(
                rows.iter().filter(|r| r.status == "modified").count(),
                usize::from(incremental)
            );
            assert!(rows.iter().all(|r| r.error.is_none()));
            println!("Pass {} · {files} text files + {mib} MiB per side · incremental={incremental} · {reused} hashes reused · {elapsed:.2} ms",pass+1);
        }
    }
}
