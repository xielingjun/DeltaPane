//! A preview binds one session, one byte interval, one exact output path and
//! the selected bytes' BLAKE3 digest. Commit consumes it even on failure.
use super::{io_error, Comparison, Result, Source};
use serde_json::{json, Value};
use std::{
    fs::{self, File, Metadata},
    io::{Read, Seek, SeekFrom, Write},
    path::{Component, Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

static NONCE: AtomicU64 = AtomicU64::new(0);
pub(super) struct Preview {
    pub(super) token: String,
    side: usize,
    start: u64,
    end: u64,
    path: PathBuf,
    hash: blake3::Hash,
    parent: Metadata,
}

fn link(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        meta.is_symlink()
    }
}

fn destination(path: &Path) -> Result<Metadata> {
    if !path.is_absolute()
        || path.file_name().is_none()
        || path.components().any(|c| matches!(c, Component::ParentDir))
    {
        return Err("FILE_PATH".into());
    }
    let parent = path.parent().ok_or("FILE_PATH")?;
    let mut dir = PathBuf::new();
    for part in parent.components() {
        dir.push(part);
        if !matches!(part, Component::Normal(_)) {
            continue;
        }
        let meta = fs::symlink_metadata(&dir).map_err(io_error)?;
        if link(&meta) {
            return Err("FILE_LINK".into());
        }
        if !meta.is_dir() {
            return Err("FILE_TYPE".into());
        }
    }
    match fs::symlink_metadata(path) {
        Ok(m) if link(&m) => return Err("FILE_LINK".into()),
        Ok(_) => return Err("FILE_EXISTS".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(io_error(e)),
    }
    fs::symlink_metadata(parent).map_err(io_error)
}

fn same_dir(before: &Metadata, after: &Metadata) -> Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if before.dev() != after.dev() || before.ino() != after.ino() {
            return Err("FILE_CHANGED".into());
        }
    }
    #[cfg(not(unix))]
    if before.created().ok() != after.created().ok() {
        return Err("FILE_CHANGED".into());
    }
    Ok(())
}

impl Source {
    fn copy_range(&mut self, start: u64, end: u64, out: &mut impl Write) -> Result<blake3::Hash> {
        self.check()?;
        if end > self.meta.len() || end < start {
            return Err("EXPORT_RANGE".into());
        }
        let mut bytes = vec![0; 256 * 1024];
        self.file.seek(SeekFrom::Start(start)).map_err(io_error)?;
        let mut hash = blake3::Hasher::new();
        let mut left = end - start;
        while left > 0 {
            let n = left.min(bytes.len() as u64) as usize;
            self.file.read_exact(&mut bytes[..n]).map_err(io_error)?;
            hash.update(&bytes[..n]);
            out.write_all(&bytes[..n]).map_err(io_error)?;
            left -= n as u64;
        }
        self.check()?;
        Ok(hash.finalize())
    }
}

impl Comparison {
    pub(super) fn preview_export(
        &mut self,
        side: usize,
        path: PathBuf,
        start: u64,
        end: u64,
    ) -> Result<Value> {
        let parent = destination(&path)?;
        let src = self
            .sources
            .get_mut(side)
            .and_then(Option::as_mut)
            .ok_or("SESSION_PAIR")?;
        if start == end && src.meta.len() != 0 {
            return Err("EXPORT_RANGE".into());
        }
        let hash = src.copy_range(start, end, &mut std::io::sink())?;
        let head = super::read_at(&mut src.file, start, end, 48)?;
        let tail = super::read_at(
            &mut src.file,
            (start + head.len() as u64).max(end.saturating_sub(32)),
            end,
            32,
        )?;
        let token = format!(
            "{}-{}",
            NONCE.fetch_add(1, Ordering::Relaxed),
            hash.to_hex()
        );
        let out = json!({"token":token,"path":path,"source":src.path,"side":side,"start":start,
            "end":end,"length":end-start,"head":head,"tail":tail,"hash":hash.to_hex().to_string()});
        self.preview = Some(Preview {
            token,
            side,
            path,
            start,
            end,
            hash,
            parent,
        });
        Ok(out)
    }
    pub(super) fn commit_export(
        &mut self,
        token: &str,
        confirmed: bool,
        resolve: &impl Fn(&Path) -> Result<PathBuf>,
    ) -> Result<Value> {
        let plan = self.preview.take().ok_or("EXPORT_EXPIRED")?;
        if !confirmed {
            return Err("UNCONFIRMED".into());
        }
        if token != plan.token || resolve(&plan.path)? != plan.path {
            return Err("EXPORT_EXPIRED".into());
        }
        same_dir(&plan.parent, &destination(&plan.path)?)?;
        let src = self.sources[plan.side].as_mut().ok_or("SESSION_PAIR")?;
        let mut temp = Staged::create(&plan)?;
        let actual = src.copy_range(plan.start, plan.end, temp.file())?;
        if actual != plan.hash {
            return Err("FILE_CHANGED".into());
        }
        temp.file().sync_all().map_err(io_error)?;
        self.check()?;
        same_dir(&plan.parent, &destination(&plan.path)?)?;
        temp.publish(&plan.path)?;
        Ok(
            json!({"length":plan.end-plan.start,"path":plan.path,"hash":actual.to_hex().to_string()}),
        )
    }
}

#[cfg(unix)]
use std::{
    ffi::CString,
    os::{
        fd::{AsRawFd, FromRawFd},
        unix::{ffi::OsStrExt, fs::OpenOptionsExt},
    },
};

// Directory-relative creation and installation keep a substituted ancestor
// from redirecting the stream. linkat fails atomically if the name now exists.
#[cfg(unix)]
struct Staged {
    file: File,
    parent: File,
    temp: CString,
}
#[cfg(unix)]
impl Staged {
    fn create(plan: &Preview) -> Result<Self> {
        let parent = File::options()
            .read(true)
            .custom_flags(libc::O_NOFOLLOW | libc::O_DIRECTORY)
            .open(plan.path.parent().ok_or("FILE_PATH")?)
            .map_err(io_error)?;
        same_dir(&plan.parent, &parent.metadata().map_err(io_error)?)?;
        let tmp = CString::new(format!(
            ".deltapane-{}-{}.tmp",
            std::process::id(),
            NONCE.fetch_add(1, Ordering::Relaxed)
        ))
        .unwrap();
        // SAFETY: parent is an open directory for this call and tmp is a valid C string.
        let fd = unsafe {
            libc::openat(
                parent.as_raw_fd(),
                tmp.as_ptr(),
                libc::O_CREAT | libc::O_WRONLY | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                0o600 as libc::c_int,
            )
        };
        if fd < 0 {
            return Err(io_error(std::io::Error::last_os_error()));
        }
        // SAFETY: successful openat returned this owned fd.
        let file = unsafe { File::from_raw_fd(fd) };
        Ok(Self {
            file,
            parent,
            temp: tmp,
        })
    }
    fn file(&mut self) -> &mut File {
        &mut self.file
    }
    fn owns_name(&self) -> bool {
        use std::os::unix::fs::MetadataExt;
        let Ok(meta) = self.file.metadata() else {
            return false;
        };
        let mut stat = std::mem::MaybeUninit::<libc::stat>::uninit();
        // SAFETY: the directory fd, C string and writable stat buffer all
        // outlive fstatat. Do not inspect the result if the call failed.
        if unsafe {
            libc::fstatat(
                self.parent.as_raw_fd(),
                self.temp.as_ptr(),
                stat.as_mut_ptr(),
                libc::AT_SYMLINK_NOFOLLOW,
            )
        } != 0
        {
            return false;
        }
        // SAFETY: fstatat initialized the buffer on success.
        let actual = unsafe { stat.assume_init() };
        u128::from(meta.dev()) == actual.st_dev as u128
            && u128::from(meta.ino()) == actual.st_ino as u128
    }
    fn publish(self, path: &Path) -> Result<()> {
        if !self.owns_name() {
            return Err("FILE_CHANGED".into());
        }
        let target = CString::new(path.file_name().ok_or("FILE_PATH")?.as_bytes())
            .map_err(|_| "FILE_PATH")?;
        let fd = self.parent.as_raw_fd();
        // SAFETY: both names and the directory fd outlive linkat.
        if unsafe { libc::linkat(fd, self.temp.as_ptr(), fd, target.as_ptr(), 0) } < 0 {
            return Err(io_error(std::io::Error::last_os_error()));
        }
        Ok(())
    }
}
#[cfg(unix)]
impl Drop for Staged {
    fn drop(&mut self) {
        if !self.owns_name() {
            return;
        }
        // SAFETY: private name in the same directory referenced by the live fd.
        unsafe {
            libc::unlinkat(self.parent.as_raw_fd(), self.temp.as_ptr(), 0);
        }
    }
}

#[cfg(not(unix))]
struct Staged(tempfile::NamedTempFile);
#[cfg(not(unix))]
impl Staged {
    fn create(plan: &Preview) -> Result<Self> {
        tempfile::NamedTempFile::new_in(plan.path.parent().ok_or("FILE_PATH")?)
            .map(Self)
            .map_err(io_error)
    }
    fn file(&mut self) -> &mut File {
        self.0.as_file_mut()
    }
    fn publish(self, path: &Path) -> Result<()> {
        self.0
            .persist_noclobber(path)
            .map_err(|e| io_error(e.error))?;
        Ok(())
    }
}
