//! The show file on disk: opened once at start, saved after every change of the patch,
//! one save at a time on the blocking pool, never on the tick thread. What the file
//! holds: the `show-file` crate.

use engine::{Looks, Patch, Sender};
use engine_core::{ShowFile, Unopened};
use std::fs::File;
use std::io::{self, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tempfile::{Builder, NamedTempFile};
use tokio::sync::{mpsc, oneshot, watch};
use wire::SaveFailure;

/// Keep the file or, for a new show, the folder that the startup path names now.
pub(crate) fn startup_path(path: PathBuf) -> PathBuf {
    path.canonicalize()
        .ok()
        .or_else(|| in_resolved_folder(&path))
        .unwrap_or(path)
}

/// Opens the show file at `path` into the patch and looks of `sender`, whole or not at
/// all ([`Sender::open`]). A file that is not there: the patch stays empty and the first
/// change makes the file. Either way the patch is kept in the file from now on
/// ([`show_file::LIMIT`]): a change that would not fit in it is refused. A file that
/// cannot be opened is left alone: nothing half opens, the patch and the looks stay
/// empty. Reads at most one byte over [`show_file::MOST_BYTES`]: enough for `read` to
/// say the file is too big, never a file of gigabytes.
pub fn open(path: &Path, sender: &mut Sender) -> ShowFile {
    let mut text = String::new();
    let most = u64::try_from(show_file::MOST_BYTES).unwrap_or(u64::MAX);
    let empty = sender.patch();
    let read = match File::open(path).and_then(|file| file.take(most + 1).read_to_string(&mut text))
    {
        Ok(_) => show_file::read(&text, &empty),
        Err(error) if error.kind() == ErrorKind::NotFound && !path.is_symlink() => {
            Ok((Patch::clone(&empty), Looks::new()))
        }
        Err(_) => Err(Unopened::CannotRead),
    };
    let opened = read.and_then(|(patch, looks)| {
        sender
            .open(patch.kept_in(show_file::LIMIT), looks)
            .map_err(|reason| Unopened::Refused { reason })
    });
    match opened {
        Ok(()) => ShowFile::Kept,
        Err(why) => ShowFile::LeftAlone { why },
    }
}

/// What the show file keeps: the front's patch and looks after a change.
#[derive(Clone)]
pub struct Kept {
    patch: Arc<Patch>,
    looks: Arc<Looks>,
}

impl Kept {
    pub fn of(sender: &Sender) -> Self {
        Self {
            patch: sender.patch(),
            looks: sender.looks(),
        }
    }

    fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.patch, &other.patch) && Arc::ptr_eq(&self.looks, &other.looks)
    }

    /// Takes the patch and the looks of `sender` when either is another than kept: whether
    /// it did.
    pub fn follow(&mut self, sender: &Sender) -> bool {
        let now = Self::of(sender);
        let other = !now.same(self);
        if other {
            *self = now;
        }
        other
    }
}

/// Which file an explicit save uses. A new file becomes active only after the write.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Destination {
    Current,
    New(PathBuf),
}

// Bound the path retained by each queued job. This also fits the longest Windows
// path (32,767 UTF-16 units) encoded as UTF-8.
impl TryFrom<String> for Destination {
    type Error = SaveFailure;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        const MOST_PATH_BYTES: usize = 128 * 1024;
        if text.len() > MOST_PATH_BYTES || text.contains('\0') {
            return Err(SaveFailure::InvalidPath);
        }
        let path = PathBuf::from(text);
        if path.is_absolute() && path.extension().is_some_and(|ext| ext == "bossylights") {
            Ok(Self::New(path))
        } else {
            Err(SaveFailure::InvalidPath)
        }
    }
}

struct Request {
    destination: Destination,
    done: oneshot::Sender<Result<(), SaveFailure>>,
}

/// Admission to the one disk writer. The server enqueues under its admission lock,
/// then releases that lock before waiting for a reply.
#[derive(Clone)]
pub struct Saves(mpsc::UnboundedSender<Request>);

impl Saves {
    pub(crate) fn queue(
        &self,
        destination: Destination,
    ) -> oneshot::Receiver<Result<(), SaveFailure>> {
        let (done, reply) = oneshot::channel();
        let _ = self.0.send(Request { destination, done });
        reply
    }
}

/// Make the single writer of this desk's show. Its last flush includes every edit and
/// save admitted before Stop. An edit during I/O wakes it again with the latest show.
pub fn keep(
    mut path: Option<PathBuf>,
    mut saved: Kept,
    mut patches: watch::Receiver<Kept>,
    state: watch::Sender<ShowFile>,
    mut stopped: watch::Receiver<bool>,
) -> (Saves, impl Future<Output = ()>) {
    let (jobs, mut requests) = mpsc::unbounded_channel::<Request>();
    let keeper = async move {
        enum Work {
            Save(Request),
            Changed,
            Stop,
        }
        loop {
            // Stop closes admission first. Finish already admitted jobs before flushing.
            let work = tokio::select! {
                biased;
                Some(job) = requests.recv() => Work::Save(job),
                _ = stopped.wait_for(|stop| *stop) => Work::Stop,
                changed = patches.changed() => if changed.is_ok() { Work::Changed } else { Work::Stop },
            };
            let now = patches.borrow().clone();
            match work {
                Work::Save(job) => {
                    let (target, fresh) = match job.destination {
                        Destination::New(target) => (Some(target), true),
                        Destination::Current => (path.clone(), false),
                    };
                    let result = match target {
                        Some(file) => write_snapshot(file, now.clone(), fresh).await,
                        None => Err(SaveFailure::ChooseFile),
                    }
                    .map(|file| {
                        saved = now;
                        path = Some(file);
                        state.send_replace(ShowFile::Kept);
                    });
                    if result.is_err() && !fresh {
                        state.send_modify(|status| *status = status.saved(false));
                    }
                    let _ = job.done.send(result);
                }
                Work::Changed | Work::Stop => {
                    if !now.same(&saved)
                        && let Some(target) = &path
                    {
                        let result = write_snapshot(target.clone(), now.clone(), false).await;
                        state.send_modify(|status| *status = status.saved(result.is_ok()));
                        if result.is_ok() {
                            saved = now;
                        }
                    }
                    if matches!(work, Work::Stop) {
                        return;
                    }
                }
            }
        }
    };
    (Saves(jobs), keeper)
}

/// Returns the actual destination the writer used. A later edit uses that same
/// file even if a directory link in the operator's selection has been retargeted.
async fn write_snapshot(path: PathBuf, kept: Kept, fresh: bool) -> Result<PathBuf, SaveFailure> {
    tokio::task::spawn_blocking(move || {
        let target = if fresh {
            in_resolved_folder(&path).ok_or(SaveFailure::CannotWrite)?
        } else {
            path
        };
        let text = show_file::write(&kept.patch, &kept.looks).ok_or(SaveFailure::CannotWrite)?;
        write_file(&target, &text, fresh)?;
        Ok(target)
    })
    .await
    .unwrap_or(Err(SaveFailure::CannotWrite))
}

/// Resolve only the folder so a new filename stays available for no-replace publication.
fn in_resolved_folder(path: &Path) -> Option<PathBuf> {
    Some(folder_of(path).canonicalize().ok()?.join(path.file_name()?))
}

/// Create a private staging file without following or truncating an existing one.
/// An interrupted write can leave a regular staging file. Use a fresh sibling then,
/// leaving the old bytes alone (another desk may still own them).
fn stage(path: &Path) -> io::Result<NamedTempFile> {
    let new = saving(path);
    let folder = folder_of(path);
    let mut builder = Builder::new();
    // Match File::create_new's permissions, including the process umask.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(std::fs::Permissions::from_mode(0o666));
    }
    builder
        .prefix(new.file_name().unwrap_or_default())
        .rand_bytes(0);
    match builder.tempfile_in(folder) {
        Err(error)
            if error.kind() == ErrorKind::AlreadyExists && new.symlink_metadata()?.is_file() =>
        {
            builder
                .prefix(".bossylights-")
                .rand_bytes(8)
                .tempfile_in(folder)
        }
        result => result,
    }
}

/// Publish a synced snapshot all at once. Save As uses the system's no-replace
/// rename where available and reports an occupied destination to the caller.
fn write_file(path: &Path, text: &str, fresh: bool) -> Result<(), SaveFailure> {
    match path.symlink_metadata() {
        Ok(_) if fresh => return Err(SaveFailure::AlreadyExists),
        Ok(info) if !info.is_file() || info.permissions().readonly() => {
            return Err(SaveFailure::CannotWrite);
        }
        Err(error) if error.kind() != ErrorKind::NotFound => return Err(SaveFailure::CannotWrite),
        _ => {}
    }
    let mut file = stage(path).map_err(|_| SaveFailure::CannotWrite)?;
    file.write_all(text.as_bytes())
        .and_then(|()| file.as_file().sync_all())
        .map_err(|_| SaveFailure::CannotWrite)?;
    let staged = file.into_temp_path();
    if fresh {
        staged.persist_noclobber(path).map_err(|error| {
            if error.error.kind() == ErrorKind::AlreadyExists {
                SaveFailure::AlreadyExists
            } else {
                SaveFailure::CannotWrite
            }
        })?;
    } else {
        staged.persist(path).map_err(|_| SaveFailure::CannotWrite)?;
    }
    sync_folder(path).map_err(|_| SaveFailure::CannotWrite)
}

fn folder_of(path: &Path) -> &Path {
    path.parent()
        .filter(|folder| !folder.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."))
}

/// Syncs the folder of `path`, where the system allows it, so a rename in it is on the
/// disk. A rename is a change of the folder, not of the file: syncing the file does not
/// keep it.
///
/// | System | What happens |
/// |---|---|
/// | Linux | `fsync` of the folder: the way `fsync(2)` names to keep a rename |
/// | macOS | `F_FULLFSYNC` of the folder (Rust's `sync_all` there), which also empties the drive's cache |
/// | Windows | nothing: a folder cannot be opened as a file. NTFS writes the rename to its journal, flushed within seconds: a power cut right after a save can bring back the old file, never half of one |
#[cfg(unix)]
fn sync_folder(path: &Path) -> io::Result<()> {
    File::open(folder_of(path))?.sync_all()
}

#[cfg(not(unix))]
fn sync_folder(_: &Path) -> io::Result<()> {
    Ok(())
}

/// The new file a save writes before it is renamed: `<name>.saving`, beside the show file.
pub fn saving(path: &Path) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_owned();
    name.push(".saving");
    path.with_file_name(name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn a_save_job_carries_only_a_usable_bounded_show_path() {
        let root = std::env::temp_dir();
        let ordinary = root
            .join("Friday.bossylights")
            .to_string_lossy()
            .into_owned();
        let prefix = root.join("a").to_string_lossy().into_owned();
        let full = format!(
            "{prefix}{}.bossylights",
            "a".repeat(128 * 1024 - prefix.len() - ".bossylights".len())
        );
        let mut over = full.clone();
        over.insert(prefix.len(), 'a');
        for (path, valid) in [
            (ordinary, true),
            (full, true),
            (over, false),
            (root.join("show.json").to_string_lossy().into_owned(), false),
            ("relative.bossylights".into(), false),
            (format!("{prefix}\0.bossylights"), false),
        ] {
            assert_eq!(Destination::try_from(path).is_ok(), valid);
        }
    }

    #[tokio::test]
    async fn stop_finishes_every_save_as_already_admitted() {
        let opened = {
            let (_engine, sender) =
                engine::Engine::start(engine::Universes::new(1).unwrap()).unwrap();
            Kept::of(&sender)
        };
        let (_patches, changes) = watch::channel(opened.clone());
        let (state, shown) = watch::channel(ShowFile::None);
        let (stop, stopped) = watch::channel(false);
        let (saves, writer) = keep(None, opened, changes, state, stopped);

        let folder =
            std::env::temp_dir().join(format!("bossylights-stop-saves-{}", std::process::id()));
        fs::create_dir(&folder).unwrap();
        let pending = ["one.bossylights", "two.bossylights"].map(|name| {
            let path = folder.join(name);
            let reply = saves.queue(Destination::New(path.clone()));
            (path, reply)
        });

        // The writer first runs with both requests and Stop already waiting.
        stop.send_replace(true);
        writer.await;
        for (path, reply) in pending {
            assert_eq!(reply.await.unwrap(), Ok(()));
            let file: serde_json::Value =
                serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
            assert_eq!(file["patch"], serde_json::json!([]));
            fs::remove_file(&path).unwrap();
        }
        assert_eq!(*shown.borrow(), ShowFile::Kept);
        fs::remove_dir(folder).unwrap();
    }
}
