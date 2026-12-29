//! Reproducible release benchmark on actual files. Creation and cleanup are
//! excluded; the operating system may cache recently written data.
use deltapane_core::directory::compare;
use std::{
    fs::{self, File},
    io::{self, Write},
    sync::atomic::AtomicBool,
    time::Instant,
};

fn main() -> io::Result<()> {
    let workspace = tempfile::tempdir()?;
    let left = workspace.path().join("left");
    let right = workspace.path().join("right");
    let mut block = vec![0u8; 1024 * 1024];
    for (n, byte) in block.iter_mut().enumerate() {
        *byte = (n.wrapping_mul(101) >> 5) as u8;
    }
    for (side, root) in [&left, &right].into_iter().enumerate() {
        fs::create_dir_all(root.join("示例/数据/三层"))?;
        fs::create_dir_all(root.join("build/deep"))?;
        fs::write(root.join("build/deep/excluded"), "excluded")?;
        for i in 0..1_000 {
            fs::write(
                root.join(format!("示例/数据/三层/{i:04}.txt")),
                format!("{i} 号文件\n"),
            )?;
        }
        let mut file = File::create(root.join("binary.dat"))?;
        for _ in 0..63 {
            file.write_all(&block)?;
        }
        *block.last_mut().unwrap() ^= side as u8;
        file.write_all(&block)?;
        file.sync_all()?;
    }
    let cancel = AtomicBool::new(false);
    for pass in 1..=3 {
        let mut visited = 0;
        let start = Instant::now();
        let entries = compare(&left, &right, &["build/".into()], &cancel, |n| visited = n)
            .map_err(io::Error::other)?;
        let elapsed = start.elapsed();
        assert_eq!(visited, 2008);
        assert_eq!(entries.len(), 1004);
        let hashed_bytes = entries
            .iter()
            .map(|entry| {
                let expected = if entry.path == "binary.dat" {
                    "modified"
                } else {
                    "same"
                };
                assert_eq!(entry.status, expected, "{}", entry.path);
                entry.left_size.unwrap_or_default() + entry.right_size.unwrap_or_default()
            })
            .sum::<u64>();
        println!(
            "pass {pass}: {} pairs, {hashed_bytes} bytes hashed, {:.2} ms (scan + hash + compare)",
            entries.len(),
            elapsed.as_secs_f64() * 1000.0
        );
    }
    Ok(())
}
