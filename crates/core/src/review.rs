//! Portable, create-only three-way snapshots. Untrusted bodies are interpreted
//! by the client only after a bounded read and an integrity check. No paths
//! from the payload are ever used by the host.
use crate::files::{check_snapshot, io_error, open_regular, save};
use std::{io::Read, path::Path};

const MAX: usize = 32 * 1024 * 1024;
const MAGIC: &str = "DeltaPane/three/1";
const HEADER: usize = MAGIC.len() + 66;

fn extension(path: &Path) -> Result<(), String> {
    path.extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("dpane") || s.eq_ignore_ascii_case("dforge"))
        .then_some(())
        .ok_or_else(|| "SESSION_EXTENSION".into())
}

pub fn create(path: &Path, raw: &str, confirmed: bool) -> Result<(), String> {
    if !confirmed {
        return Err("UNCONFIRMED".into());
    }
    extension(path)?;
    if raw.len() > MAX {
        return Err("SESSION_LARGE".into());
    }
    if !raw.starts_with('{') || !raw.ends_with('}') {
        return Err("SESSION_INVALID".into());
    }
    let hash = blake3::hash(raw.as_bytes());
    save(path, &format!("{MAGIC}\n{hash}\n{raw}"), "UTF-8", None)?;
    Ok(())
}

pub fn read(path: &Path) -> Result<String, String> {
    extension(path)?;
    let file = open_regular(path, false)?;
    let meta = file.metadata().map_err(io_error)?;
    let limit = (MAX + HEADER) as u64;
    if meta.len() > limit {
        return Err("SESSION_LARGE".into());
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(io_error)?;
    check_snapshot(path, &meta, bytes.len() as u64)?;
    let body = String::from_utf8(bytes).map_err(|_| "SESSION_INVALID")?;
    let (version, rest) = body.split_once('\n').ok_or("SESSION_INVALID")?;
    if version != MAGIC && version != "DiffForge/three/1" {
        return Err("SESSION_VERSION".into());
    }
    let (hash, raw) = rest.split_once('\n').ok_or("SESSION_INVALID")?;
    if raw.len() > MAX || hash != blake3::hash(raw.as_bytes()).to_hex().as_str() {
        return Err("SESSION_INVALID".into());
    }
    Ok(raw.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn explicit_new_snapshot_only() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("草稿.dpane");
        let original = r#"{"text":"中文\r\n👋","empty":""}"#;
        assert_eq!(create(&file, original, false).unwrap_err(), "UNCONFIRMED");
        assert!(!file.exists());
        assert_eq!(
            create(&file.with_extension("ts"), original, true).unwrap_err(),
            "SESSION_EXTENSION"
        );
        create(&file, original, true).unwrap();
        assert_eq!(create(&file, "{}", true).unwrap_err(), "FILE_EXISTS");
        assert_eq!(read(&file).unwrap(), original);
        let legacy = root.path().join("legacy.dforge");
        fs::write(
            &legacy,
            fs::read_to_string(&file)
                .unwrap()
                .replacen(MAGIC, "DiffForge/three/1", 1),
        )
        .unwrap();
        assert_eq!(read(&legacy).unwrap(), original);
        #[cfg(unix)]
        {
            use std::os::unix::fs::{symlink, PermissionsExt};
            assert_eq!(fs::metadata(&file).unwrap().permissions().mode() & 0o077, 0);
            let link = root.path().join("link.dforge");
            symlink(&file, &link).unwrap();
            assert_eq!(read(&link).unwrap_err(), "FILE_LINK");
        }
    }
    #[test]
    fn reject_corruption_and_oversize() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("conflict.dforge");
        create(&file, "{}", true).unwrap();
        let mut bytes = fs::read(&file).unwrap();
        bytes.pop();
        fs::write(&file, bytes).unwrap();
        assert_eq!(read(&file).unwrap_err(), "SESSION_INVALID");
        fs::write(&file, "DeltaPane/three/2\n").unwrap();
        assert_eq!(read(&file).unwrap_err(), "SESSION_VERSION");
        fs::File::create(&file)
            .unwrap()
            .set_len((MAX + HEADER + 1) as u64)
            .unwrap();
        assert_eq!(read(&file).unwrap_err(), "SESSION_LARGE");
    }
}
