//! The last 10 different saved states of each show file, away from the show (SHOW-COPIES).
//!
//! ```text
//! <folder of the copies>/<full path of the show file>/<time in ms since 1970>.copy
//! ```
//!
//! A new copy is complete on the disk before an old one goes. The show file is only read.

use crate::show::{new_file, same_file, write_file};
use std::fs;
use std::io::{self, ErrorKind, Write as _};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tempfile::TempPath;
use wire::SaveFailure;

/// The number of states that each show keeps.
const KEPT: usize = 10;
const EXTENSION: &str = "copy";

/// The copies of one show file. Without a folder for copies or without a show, there are
/// none and each call does nothing.
#[derive(Clone, Default)]
pub(crate) struct Copies {
    root: Option<PathBuf>,
    show: Option<PathBuf>,
}

impl Copies {
    pub(crate) fn new(root: Option<PathBuf>, show: Option<&Path>) -> Self {
        Self {
            root,
            show: show.map(Path::to_owned),
        }
    }

    /// The copies of the show file `show`, in the same folder of copies.
    pub(crate) fn of_show(&self, show: &Path) -> Self {
        Self::new(self.root.clone(), Some(show))
    }

    /// Keeps the state that the show file has on the disk now, and gives the list. A failure
    /// is in the list and on stderr. Blocks on the disk.
    pub(crate) fn keep(&self) -> Option<wire::ShowCopies> {
        let (show, folder) = self.place()?;
        let kept = take(show, &folder);
        if let Err(error) = &kept {
            // The list tells the operator too. So a log with no reader is no reason to stop.
            let _ = writeln!(
                io::stderr(),
                "bossylights-engine: cannot keep a copy of the show {}: {error}",
                show.display()
            );
        }
        let mut list = self.list()?;
        list.failed |= kept.is_err();
        Some(list)
    }

    /// The times of the copies, the newest first. Blocks on the disk.
    pub(crate) fn list(&self) -> Option<wire::ShowCopies> {
        let (_, folder) = self.place()?;
        let found = times_in(&folder);
        let failed = found.is_err();
        let mut times = found.unwrap_or_default();
        times.truncate(KEPT);
        Some(wire::ShowCopies { times, failed })
    }

    /// The text of the copy of the time `time`. Blocks on the disk.
    pub(crate) fn read(&self, time: u64) -> io::Result<String> {
        let (_, folder) = self.place().ok_or(ErrorKind::NotFound)?;
        fs::read_to_string(file(&folder, time))
    }

    /// Gives the same copies to `to`, the same show with a new name. `new` gets each file that it
    /// makes. Blocks on the disk.
    pub(crate) fn share(&self, to: &Self, new: &mut Vec<TempPath>) -> Result<(), SaveFailure> {
        let Some((from, to)) = self.folders(to) else {
            return Ok(());
        };
        set_aside(&to)?;
        let times = times_in(&from).map_err(|_| SaveFailure::CannotWrite)?;
        if !times.is_empty() {
            fs::create_dir_all(&to).map_err(|_| SaveFailure::CannotWrite)?;
        }
        for time in times {
            let text = fs::read(file(&from, time)).map_err(|_| SaveFailure::CannotWrite)?;
            let copy = file(&to, time);
            write_file(&copy, text, false)?;
            new.push(new_file(&copy)?);
        }
        Ok(())
    }

    /// After [`Self::share`], the old name has no copies. Blocks on the disk.
    pub(crate) fn leave(&self, to: &Self) {
        let Some((from, to)) = self.folders(to) else {
            return;
        };
        let shared = times_in(&from).unwrap_or_default();
        for old in shared.into_iter().map(|time| file(&from, time)) {
            let _ = fs::remove_file(old);
        }
        let _ = fs::remove_dir(&from);
    }

    /// The show file is new, so copies with its name are of an earlier show: see [`set_aside`]. Blocks on
    /// the disk.
    pub(crate) fn begin(&self) -> Result<(), SaveFailure> {
        self.place()
            .map_or(Ok(()), |(_, folder)| set_aside(&folder))
    }

    /// The folders of the copies of this show and of `to`. None when they are 1 folder.
    fn folders(&self, to: &Self) -> Option<(PathBuf, PathBuf)> {
        let ((_, from), (_, to)) = (self.place()?, to.place()?);
        (!same_file(&from, &to)).then_some((from, to))
    }

    /// The show file and the folder of its copies.
    fn place(&self) -> Option<(&Path, PathBuf)> {
        let show = self.show.as_deref()?;
        Some((show, folder(self.root.as_deref()?, show)))
    }
}

/// Moves the copies in `folder` to `<name of the show file> (earlier)` beside it, or to `(earlier 2)` and so
/// on, because they can be the last ones of a show whose file is gone.
fn set_aside(folder: &Path) -> Result<(), SaveFailure> {
    let times = times_in(folder).map_err(|_| SaveFailure::CannotWrite)?;
    if times.is_empty() {
        return Ok(());
    }
    let mut number = 1;
    loop {
        let mut name = folder.file_name().unwrap_or_default().to_owned();
        name.push(match number {
            1 => " (earlier)".to_owned(),
            _ => format!(" (earlier {number})"),
        });
        let aside = folder.with_file_name(name);
        if aside.symlink_metadata().is_err() {
            return fs::rename(folder, aside).map_err(|_| SaveFailure::CannotWrite);
        }
        number += 1;
    }
}

/// The folder of the copies of `show`: its full path below `root`, so two shows with the
/// same file name stay separate.
fn folder(root: &Path, show: &Path) -> PathBuf {
    let parts = show
        .components()
        .filter(|part| matches!(part, Component::Normal(_)));
    root.join(parts.collect::<PathBuf>())
}

fn file(folder: &Path, time: u64) -> PathBuf {
    folder.join(format!("{time}.{EXTENSION}"))
}

/// The times of the copies among the file names, the newest first. Other names are not
/// copies.
fn times(names: impl Iterator<Item = PathBuf>) -> Vec<u64> {
    let mut times: Vec<u64> = names
        .filter(|name| name.extension().is_some_and(|ext| ext == EXTENSION))
        .filter_map(|name| name.file_stem()?.to_str()?.parse().ok())
        .collect();
    times.sort_unstable_by(|a, b| b.cmp(a));
    times
}

/// The time of a new copy: `now`, but always after the newest copy, also after a clock that
/// went back.
fn next(newest: Option<u64>, now: u64) -> u64 {
    newest.map_or(now, |newest| now.max(newest.saturating_add(1)))
}

/// The copies that go after a new one: `same`, which has the state of the new one, and all
/// that are then too many. `before` is the newest first.
fn superseded(before: &[u64], same: Option<u64>) -> impl Iterator<Item = u64> {
    let others = before
        .iter()
        .copied()
        .filter(move |&time| Some(time) != same);
    same.into_iter().chain(others.skip(KEPT - 1))
}

/// The times of the copies in `folder`. A folder that is not there has none.
fn times_in(folder: &Path) -> io::Result<Vec<u64>> {
    let entries = match fs::read_dir(folder) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        entries => entries?,
    };
    let names = entries
        .map(|entry| entry.map(|entry| entry.path()))
        .collect::<io::Result<Vec<_>>>()?;
    Ok(times(names.into_iter()))
}

/// Whether the file at `path` has exactly `text`. A file of another length is not read.
pub(crate) fn holds(path: &Path, text: &[u8]) -> bool {
    u64::try_from(text.len()).is_ok_and(|length| {
        fs::metadata(path).is_ok_and(|info| info.len() == length)
            && fs::read(path).is_ok_and(|kept| kept == text)
    })
}

fn take(show: &Path, folder: &Path) -> io::Result<()> {
    let text = match fs::read(show) {
        // A new show has no file yet.
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
        text => text?,
    };
    let before = times_in(folder)?;
    let same = before
        .iter()
        .copied()
        .find(|&time| holds(&file(folder, time), &text));
    if same.is_some() && same == before.first().copied() {
        return Ok(());
    }
    fs::create_dir_all(folder)?;
    let since = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(io::Error::other)?;
    let now = u64::try_from(since.as_millis()).map_err(io::Error::other)?;
    let new = file(folder, next(before.first().copied(), now));
    write_file(&new, &text, true)
        .map_err(|why| io::Error::other(format!("cannot write {}: {why:?}", new.display())))?;
    // Only now can an old one go. One that stays goes with the next copy.
    for old in superseded(&before, same) {
        let _ = fs::remove_file(file(folder, old));
    }
    Ok(())
}
