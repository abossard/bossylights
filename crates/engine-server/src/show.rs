//! The show file on disk: opened once at start, saved after every change of the patch,
//! one save at a time on the blocking pool, never on the tick thread. What the file
//! holds: the `show-file` crate.

use engine::{Begun, Looks, Opened, Opening, Patch, Sender, Unsent};
use engine_core::{Command, MAX_OUTPUTS, Refusal, RunNumbers, ShowFile, Unopened};
use show_file::SavedOutput;
use std::fs::File;
use std::io::{self, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tempfile::{Builder, NamedTempFile};
use tokio::sync::{mpsc, oneshot, watch};
use wire::SaveFailure;

/// Where the show comes from at start.
#[derive(Debug, PartialEq, Eq)]
pub enum Source {
    /// `--show`: this file.
    File(PathBuf),
    /// `--show-locator`: the file this locator names, else [`DEFAULT`] beside it. Every
    /// Save as writes it.
    Locator(PathBuf),
}

/// The show a locator that is not there yet starts with, beside the locator.
pub const DEFAULT: &str = "Show.bossylights";

/// Most bytes of a show path: bounds the path retained by each queued job and the read of
/// a locator. This also fits the longest Windows path (32,767 UTF-16 units) as UTF-8.
pub(crate) const MOST_PATH_BYTES: usize = 128 * 1024;

impl Source {
    /// The show file to open, or why there is none, and the locator a Save as writes. A
    /// locator that names no show is named on stderr: the picture's reason does not say
    /// which file is at fault.
    pub(crate) fn start(self) -> (Result<PathBuf, Unopened>, Option<PathBuf>) {
        match self {
            Self::File(path) => (Ok(path), None),
            Self::Locator(locator) => {
                let located = locate(&locator);
                if let Err(why) = located {
                    eprintln!("bossylights-engine: {}", trouble(&locator, why));
                }
                (located, Some(locator))
            }
        }
    }
}

/// What the person does about the locator at `locator` that names no show for `why`.
fn trouble(locator: &Path, why: Unopened) -> String {
    let locator = locator.display();
    if let Unopened::Broken { line, .. } = why {
        format!(
            "the show locator {locator} is broken at line {line}: it holds one absolute path ending .bossylights. No show is opened; Save as replaces it"
        )
    } else {
        format!(
            "cannot read the show locator {locator}. No show is opened, and Save as fails until it is a file this engine can read and write, or is removed"
        )
    }
}

/// The show file the locator at `locator` names: [`DEFAULT`] beside it when it is not there.
/// Reads at most one byte over the longest locator.
fn locate(locator: &Path) -> Result<PathBuf, Unopened> {
    let mut text = Vec::new();
    let most = u64::try_from(MOST_PATH_BYTES + 2).unwrap_or(u64::MAX);
    match File::open(locator).and_then(|file| file.take(most).read_to_end(&mut text)) {
        Ok(_) => located(&text),
        Err(error) if error.kind() == ErrorKind::NotFound && !locator.is_symlink() => {
            Ok(folder_of(locator).join(DEFAULT))
        }
        Err(_) => Err(Unopened::CannotRead),
    }
}

/// The show file a locator's bytes name: one path as Save as takes it, then one `\n` at
/// most. Longer than the longest path and its `\n`: broken at line 1, whatever follows, so
/// the answer does not hang on how much [`locate`] read. Broken at line 2 when there is
/// more, else at line 1. Column 1: it has one field.
pub(crate) fn located(text: &[u8]) -> Result<PathBuf, Unopened> {
    let broken = |line| Unopened::Broken { line, column: 1 };
    if text.len() > MOST_PATH_BYTES + 1 {
        return Err(broken(1));
    }
    let text = std::str::from_utf8(text).map_err(|_| broken(1))?;
    let line = text.strip_suffix('\n').unwrap_or(text);
    if line.contains('\n') {
        return Err(broken(2));
    }
    match Destination::try_from(line.to_owned()) {
        Ok(Destination::New(path)) => Ok(path),
        Ok(Destination::Current) | Err(_) => Err(broken(1)),
    }
}

/// Keep the file or, for a new show, the folder that the startup path names now.
pub(crate) fn startup_path(path: PathBuf) -> PathBuf {
    path.canonicalize()
        .ok()
        .or_else(|| in_resolved_folder(&path))
        .unwrap_or(path)
}

/// Opens the show file at `path` into the outputs, patch and looks of `sender`, whole or
/// not at all. A file that is not there: no output, the patch stays empty and the first
/// change makes the file. Either way the show is kept in the file from now on
/// ([`show_file::LIMIT`]): a change that would not fit in it is refused. A file that
/// cannot be opened is left alone: nothing half opens, no output stays, the patch and the
/// looks stay empty. Reads at most one byte over [`show_file::MOST_BYTES`]: enough for
/// `read` to say the file is too big, never a file of gigabytes.
///
/// The outputs open in four steps (plan #507, version 5): 1. the whole show is checked on
/// a copy ([`Sender::check_show`]), 2. each output begins as `SetOutput`, 3. each device
/// opens, on this thread, 4. [`Sender::open`] attaches them with the patch in one chunk.
/// `Stopping` when the outputs stopped first: nothing is open.
pub fn open(path: &Path, sender: &mut Sender) -> Result<ShowFile, Stopping> {
    let mut text = String::new();
    let most = u64::try_from(show_file::MOST_BYTES).unwrap_or(u64::MAX);
    let empty = sender.patch();
    let read = match File::open(path).and_then(|file| file.take(most + 1).read_to_string(&mut text))
    {
        Ok(_) => show_file::read(&text, &empty),
        Err(error) if error.kind() == ErrorKind::NotFound && !path.is_symlink() => {
            Ok((Patch::clone(&empty), Looks::new(), Vec::new()))
        }
        Err(_) => Err(Unopened::CannotRead),
    };
    let opened = match read {
        Ok((patch, looks, outputs)) => start(sender, patch, looks, &outputs)?,
        Err(why) => Err(why),
    };
    Ok(match opened {
        Ok(()) => ShowFile::Kept,
        Err(why) => ShowFile::LeftAlone { why },
    })
}

/// The outputs stopped while a show opened: nothing of it is open.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Stopping;

/// Starts a show that was read: steps 1 to 4 of [`open`]. The outer `Err` when the
/// outputs stopped first.
fn start(
    sender: &mut Sender,
    patch: Patch,
    looks: Looks,
    outputs: &[SavedOutput],
) -> Result<Result<(), Unopened>, Stopping> {
    match begin_and_open(sender, patch, looks, outputs) {
        Ok(()) => Ok(Ok(())),
        Err(Unsent::Refused(reason)) => Ok(Err(Unopened::Refused { reason })),
        Err(Unsent::Stopping) => Err(Stopping),
    }
}

fn begin_and_open(
    sender: &mut Sender,
    patch: Patch,
    looks: Looks,
    outputs: &[SavedOutput],
) -> Result<(), Unsent> {
    let commands: Vec<Command> = outputs.iter().map(SavedOutput::command).collect();
    sender.check_show(&commands, &patch)?;
    let mut openings = Vec::with_capacity(commands.len());
    for command in commands {
        // Dropped, each opening begun before a refusal goes back to the front (T4).
        match sender.begin(command, &[])? {
            Begun::Opening(opening) => openings.push(opening),
            // a new output always opens: the check found none set before
            Begun::Queued
            | Begun::Patched { .. }
            | Begun::Started { .. }
            | Begun::Grabbed { .. } => {
                return Err(Refusal::Stale.into());
            }
        }
    }
    let devices: Vec<Opened> = openings.into_iter().map(Opening::open).collect();
    sender.open(devices, patch.kept_in(show_file::LIMIT), looks)
}

/// What the show file keeps: the front's outputs, patch and looks after a change.
#[derive(Clone)]
pub struct Kept {
    patch: Arc<Patch>,
    looks: Arc<Looks>,
    outputs: [Option<SavedOutput>; MAX_OUTPUTS],
}

impl Kept {
    pub fn of(sender: &Sender) -> Self {
        let mut outputs = [None; MAX_OUTPUTS];
        for (id, kind, run, rate) in sender.project_for_snapshot().kept_outputs() {
            if let Some(kept) = outputs.get_mut(id.slot()) {
                *kept = Some(SavedOutput {
                    id,
                    kind,
                    rate,
                    universes: RunNumbers {
                        first: run.first(),
                        count: run.count(),
                    },
                });
            }
        }
        Self {
            patch: sender.patch(),
            looks: sender.looks(),
            outputs,
        }
    }

    fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.patch, &other.patch)
            && Arc::ptr_eq(&self.looks, &other.looks)
            && self.outputs == other.outputs
    }

    /// Takes the outputs, the patch and the looks of `sender` when any is another than
    /// kept: whether it did.
    pub fn follow(&mut self, sender: &Sender) -> bool {
        let now = Self::of(sender);
        let other = !now.same(self);
        if other {
            *self = now;
        }
        other
    }

    /// The text of the file, `None` when it would be over [`show_file::MOST_BYTES`].
    fn text(&self) -> Option<String> {
        let outputs: Vec<SavedOutput> = self.outputs.iter().flatten().copied().collect();
        show_file::write(&self.patch, &self.looks, &outputs)
    }
}

/// Which file an explicit save uses. A new file becomes active only after the write.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Destination {
    Current,
    New(PathBuf),
}

impl TryFrom<String> for Destination {
    type Error = SaveFailure;

    fn try_from(text: String) -> Result<Self, Self::Error> {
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
/// A Save as also names its file in `locator`, or fails whole.
pub fn keep(
    mut path: Option<PathBuf>,
    locator: Option<PathBuf>,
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
                    let named = locator.clone().filter(|_| fresh);
                    let result = match target {
                        Some(file) => write_snapshot(file, now.clone(), fresh, named).await,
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
                        let result = write_snapshot(target.clone(), now.clone(), false, None).await;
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
/// A new (`fresh`) file is then named in `locator`. A locator that cannot be written
/// removes the new file: the Save as did not happen.
async fn write_snapshot(
    path: PathBuf,
    kept: Kept,
    fresh: bool,
    locator: Option<PathBuf>,
) -> Result<PathBuf, SaveFailure> {
    tokio::task::spawn_blocking(move || {
        let target = if fresh {
            in_resolved_folder(&path).ok_or(SaveFailure::CannotWrite)?
        } else {
            path
        };
        let text = kept.text().ok_or(SaveFailure::CannotWrite)?;
        write_file(&target, &text, fresh)?;
        if let Some(locator) = locator {
            name(&locator, &target).inspect_err(|_| {
                let _ = std::fs::remove_file(&target);
            })?;
        }
        Ok(target)
    })
    .await
    .unwrap_or(Err(SaveFailure::CannotWrite))
}

/// Writes `show` into the locator at `locator`, as an autosave replaces a show file.
fn name(locator: &Path, show: &Path) -> Result<(), SaveFailure> {
    let path = show.to_str().ok_or(SaveFailure::CannotWrite)?;
    write_file(locator, &format!("{path}\n"), false)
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
    // Save As needs no look first: the no-replace rename refuses anything already there.
    if !fresh
        && path
            .symlink_metadata()
            .is_ok_and(|info| !info.is_file() || info.permissions().readonly())
    {
        return Err(SaveFailure::CannotWrite);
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
        let folder =
            std::env::temp_dir().join(format!("bossylights-stop-saves-{}", std::process::id()));
        fs::create_dir(&folder).unwrap();
        let locator = folder.join("show-location");
        let (saves, writer) = keep(None, Some(locator.clone()), opened, changes, state, stopped);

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
        let second = folder.canonicalize().unwrap().join("two.bossylights");
        assert_eq!(
            fs::read_to_string(&locator).unwrap(),
            format!("{}\n", second.display()),
            "the locator names the last save as"
        );
        fs::remove_file(locator).unwrap();
        fs::remove_dir(folder).unwrap();
    }

    #[test]
    fn the_longest_locator_is_read_whole() {
        let folder = tempfile::tempdir().unwrap();
        let locator = folder.path().join("show-location");
        let longest = format!("/{}.bossylights", "a".repeat(MOST_PATH_BYTES - 13));
        assert_eq!(longest.len(), MOST_PATH_BYTES);
        fs::write(&locator, format!("{longest}\n")).unwrap();
        assert_eq!(locate(&locator), Ok(PathBuf::from(longest.clone())));
        // one byte longer, then a second line past the read bound: still line 1
        fs::write(&locator, format!("{longest}a\nx")).unwrap();
        assert_eq!(
            locate(&locator),
            Err(Unopened::Broken { line: 1, column: 1 })
        );
    }

    #[test]
    fn a_locator_names_one_absolute_show_path() {
        let broken = |line| Err(Unopened::Broken { line, column: 1 });
        let friday = || Ok(PathBuf::from("/shows/Friday.bossylights"));
        let long = format!("/{}.bossylights", "a".repeat(MOST_PATH_BYTES));
        let long_two_lines = format!("{long}\n/shows/Friday.bossylights\n");
        // (the locator's bytes, the show it names or where it is broken)
        let cases: [(&[u8], Result<PathBuf, Unopened>); 13] = [
            (b"/shows/Friday.bossylights\n", friday()),
            (b"/shows/Friday.bossylights", friday()),
            (b"", broken(1)),
            (b"\n", broken(1)),
            (b"Friday.bossylights\n", broken(1)),
            (b"/shows/Friday.json\n", broken(1)),
            (b"/shows/\0.bossylights\n", broken(1)),
            (b"/shows/\xff.bossylights\n", broken(1)),
            (long.as_bytes(), broken(1)),
            (long_two_lines.as_bytes(), broken(1)),
            (b"/shows/Friday.bossylights\n\n", broken(2)),
            (
                b"/shows/Friday.bossylights\n/shows/Saturday.bossylights\n",
                broken(2),
            ),
            (b"/shows/Friday.bossylights\r\n", broken(1)),
        ];
        for (text, expected) in cases {
            assert_eq!(
                located(text),
                expected,
                "{:?}",
                String::from_utf8_lossy(text)
            );
        }
    }
}
