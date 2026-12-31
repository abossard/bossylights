//! The show file wherever the operator puts it. The desk has it open, so a new name or a new place in
//! the Finder is the same file. Deleted or in the Trash, it is gone.

use crate::show::valid_path;
use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The file that has the show, and where the system had it at the open. Empty until it is on the disk.
#[derive(Clone, Default)]
pub(crate) struct Followed(Option<Arc<(File, PathBuf)>>);

pub(crate) enum Look {
    /// The show is at its path. With it the file to follow from now on.
    Here(Followed),
    /// The operator gave the file this path.
    Moved(PathBuf),
    Gone,
}

impl Followed {
    /// Opens the file at `path`, when it is there.
    pub(crate) fn of(path: &Path) -> Self {
        let file = open(path).ok();
        Self(file.and_then(|file| place_of(&file).map(|place| Arc::new((file, place)))))
    }

    /// Where the file of the show at `path` is now. `gone`: the desk said that it is gone.
    pub(crate) fn look(&self, path: &Path, gone: bool) -> Look {
        let Some((file, was)) = self.0.as_deref() else {
            return Look::Here(Self::of(path));
        };
        match place_of(file) {
            Some(now) if now == *was => Look::Here(self.clone()),
            Some(now) if is_show(&now) => Look::Moved(now),
            // Another program saved the show again at its path. After the desk said that it is gone,
            // the operator chooses the file.
            _ if !gone && path.try_exists().unwrap_or(true) => Look::Here(Self::of(path)),
            _ => Look::Gone,
        }
    }
}

/// Whether the show can stay in a file with the path `path`.
fn is_show(path: &Path) -> bool {
    let trash = |part: std::path::Component<'_>| {
        matches!(part.as_os_str().to_str(), Some(".Trash" | ".Trashes"))
    };
    path.to_str().is_some_and(valid_path) && !path.components().any(trash)
}

fn open(path: &Path) -> io::Result<File> {
    let mut options = File::options();
    options.read(true);
    // Only for events (`O_EVTONLY`), so the disk of the file can still be ejected.
    #[cfg(target_vendor = "apple")]
    std::os::unix::fs::OpenOptionsExt::custom_flags(&mut options, 0x8000);
    options.open(path)
}

/// The path of `file` now. None when it is deleted.
#[cfg(unix)]
fn place_of(file: &File) -> Option<PathBuf> {
    use std::os::unix::fs::MetadataExt;
    if file.metadata().ok()?.nlink() == 0 {
        return None;
    }
    #[cfg(target_vendor = "apple")]
    {
        use std::os::unix::ffi::OsStringExt;
        let path = rustix::fs::getpath(file).ok()?;
        Some(std::ffi::OsString::from_vec(path.into_bytes()).into())
    }
    #[cfg(not(target_vendor = "apple"))]
    {
        use std::os::fd::AsRawFd;
        std::fs::read_link(format!("/proc/self/fd/{}", file.as_raw_fd())).ok()
    }
}

/// This system does not tell the path of an open file, so the desk follows no file.
#[cfg(not(unix))]
fn place_of(_: &File) -> Option<PathBuf> {
    None
}
