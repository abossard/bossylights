//! The show file on disk: opened at start or on request, saved after each change,
//! one save at a time on the blocking pool, never on the tick thread. What the file
//! holds: the `show-file` crate.

use crate::copies::{Copies, holds};
use crate::file_waits::FileWaits;
use crate::followed::{Followed, Look};
use crate::library;
use crate::played;
use crate::{Api, PREPARES};
use cue_stacks::{Pass, Show, Waiting};
use engine::{Opened, Opening, Sender, Unsent};
use engine_core::{Refusal, ShowFile, Unopened};
use rig::Patch;
use rig::room::Venue;
use show_file::{LateTake, Shown, Song};
use std::fs::File;
use std::io::{self, BufRead, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tempfile::{Builder, NamedTempFile, TempPath};
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::{JoinError, JoinHandle};
use tokio::time::{Duration, Instant, sleep_until};
use wire::SaveFailure;

/// Where the show comes from at start.
#[derive(Debug, PartialEq, Eq)]
pub enum Source {
    /// `--show`: this file.
    File(PathBuf),
    /// `--show-locator`: the file this locator names, else [`DEFAULT`] beside it.
    /// New, Open and Save as write it.
    Locator(PathBuf),
}

/// The show a locator that is not there yet starts with, beside the locator.
pub const DEFAULT: &str = "Show.bossylights";

/// Most bytes of a show path: bounds the path retained by each queued job and the read of
/// a locator. This also fits the longest Windows path (32,767 UTF-16 units) as UTF-8.
pub(crate) const MOST_PATH_BYTES: usize = 128 * 1024;

/// The locator holds the active file and, if there are any, the other recent files.
/// With just the active file the original one-line format still suffices.
const RECENT: usize = 5;

#[derive(Clone, Default)]
pub(crate) struct Location {
    locator: Option<PathBuf>,
    recent: Arc<[String]>,
    /// The copies of the active show file.
    pub(crate) copies: Copies,
    /// The active show file has the format of an older desk: the next save keeps it first.
    pub(crate) old_format: bool,
    /// The name of the file that this save kept.
    old_file: Option<String>,
    /// The file of the start, when the desk opened no show of it: it was renamed or removed while
    /// the desk was closed, or it cannot be read. The window names it, and the desk makes no file.
    pub(crate) not_opened: Option<PathBuf>,
    /// There is no locator yet: the first write of the show makes it, so the next start knows its file.
    unnamed: bool,
}

impl Source {
    pub(crate) fn start(self) -> (Result<PathBuf, Unopened>, Location) {
        match self {
            Self::File(path) => (Ok(path), Location::default()),
            Self::Locator(locator) => {
                let mut location = Location::default();
                let is_named = locator.symlink_metadata().is_ok();
                let located = locate(&locator).map(|(path, recent)| {
                    location.recent = recent.into();
                    location.unnamed = !is_named;
                    let is_gone = matches!(path.symlink_metadata(), Err(error) if error.kind() == ErrorKind::NotFound);
                    location.not_opened = (is_named && is_gone).then(|| path.clone());
                    path
                });
                if let Err(why) = located {
                    eprintln!("bossylights-engine: {}", trouble(&locator, why));
                }
                location.locator = Some(locator);
                (located, location)
            }
        }
    }
}

/// What the person does about the locator at `locator` that names no show for `why`.
fn trouble(locator: &Path, why: Unopened) -> String {
    let locator = locator.display();
    if let Unopened::Broken { line, .. } = why {
        format!(
            "the show locator {locator} is broken at line {line}: each show path must be absolute and end in .bossylights. No show is opened; Save as replaces it"
        )
    } else {
        format!(
            "cannot read the show locator {locator}. No show is opened, and Save as fails until it is a file this engine can read and write, or is removed"
        )
    }
}

/// At startup read at most one byte more than the longest locator.
fn locator_bytes(locator: &Path) -> Result<Option<Vec<u8>>, Unopened> {
    let mut text = Vec::new();
    // At most six bytes per escaped byte in the JSON form, plus quotes and separators.
    let most = ((6 * MOST_PATH_BYTES + 3) * (RECENT + 1) + 3) as u64;
    match File::open(locator).and_then(|file| file.take(most).read_to_end(&mut text)) {
        Ok(n) if n as u64 == most => Err(Unopened::Broken { line: 1, column: 1 }),
        Ok(_) => Ok(Some(text)),
        Err(error) if error.kind() == ErrorKind::NotFound && !locator.is_symlink() => Ok(None),
        Err(_) => Err(Unopened::CannotRead),
    }
}

fn locate(locator: &Path) -> Result<(PathBuf, Vec<String>), Unopened> {
    match locator_bytes(locator)? {
        Some(text) if text.first() == Some(&b'[') => {
            let broken = Unopened::Broken { line: 1, column: 1 };
            let paths: Vec<String> = serde_json::from_slice(&text).map_err(|_| broken)?;
            let mut paths = paths.into_iter();
            let path = paths.next().ok_or(broken)?;
            let recent: Vec<String> = paths.collect();
            if recent.len() > RECENT || recent.iter().any(|entry| !valid_path(entry)) {
                return Err(broken);
            }
            Ok((file_path(path).map_err(|_| broken)?, recent))
        }
        Some(text) => located(&text).map(|path| (path, Vec::new())),
        None => Ok((folder_of(locator).join(DEFAULT), Vec::new())),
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
    file_path(line.to_owned()).map_err(|_| broken(1))
}

/// Keep the file or, for a new show, the folder that the startup path names now.
pub(crate) fn startup_path(path: PathBuf) -> PathBuf {
    path.canonicalize()
        .ok()
        .or_else(|| in_resolved_folder(&path))
        .unwrap_or(path)
}

/// Opens the show file at `path` into the outputs, patch and cue stacks of `sender`, whole or
/// not at all. A file that is not there: no output, the patch stays empty and the first
/// change makes the file. A file that cannot be opened is left alone: nothing half opens, no
/// output stays, the patch and the cue stacks stay empty. A file that is
/// no JSON object is not read to its end.
///
/// The outputs open in four steps (plan #507, version 5): 1. the whole show is checked on
/// a copy, 2. each output begins ([`Sender::begin_show`]), 3. each device
/// opens, on this thread, 4. [`Sender::open`] attaches them with the patch in one chunk.
/// `Stopping` when the outputs stopped first: nothing is open.
///
/// Each fixture has the data of the file: there is no library here.
pub fn open(path: &Path, sender: &mut Sender) -> Result<ShowFile, Stopping> {
    open_with_songs(path, None, sender).map(|opened| opened.file)
}

/// A show file that the engine opened, and what the front does not have of it: nothing when the file is
/// left alone.
pub(crate) struct OpenedShow {
    pub(crate) file: ShowFile,
    /// The Song list.
    pub(crate) songs: Vec<Song>,
    pub(crate) late_takes: Vec<LateTake>,
    /// Whether the file has the format of an older desk.
    pub(crate) old_format: bool,
}

impl OpenedShow {
    /// The engine opened no show from the file.
    pub(crate) const fn nothing(file: ShowFile) -> Self {
        Self {
            file,
            songs: Vec::new(),
            late_takes: Vec::new(),
            old_format: false,
        }
    }
}

/// [`open`], with the fixture data of today from the definitions in the folder `fixtures`.
pub(crate) fn open_with_songs(
    path: &Path,
    fixtures: Option<&Path>,
    sender: &mut Sender,
) -> Result<OpenedShow, Stopping> {
    let empty = sender.patch();
    // The cues are large values, and reading them needs most of a stack. The start of the engine
    // already uses a part of its own one, so this has another one.
    let read = std::thread::scope(|scope| {
        let read = scope.spawn(|| read_show(path, fixtures, &empty, true));
        read.join()
            .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
    });
    let left_alone = |why| OpenedShow::nothing(ShowFile::LeftAlone { why });
    Ok(match read {
        Ok(shown) => {
            let Shown {
                patch,
                show,
                group_masters,
                songs,
                late_takes,
                waiting,
                only_saved_data: _,
                dark_lasers: _,
                old_format,
            } = shown;
            match start(sender, patch, show, &group_masters)? {
                Ok(()) => {
                    sender.wait_for(waiting);
                    OpenedShow {
                        file: ShowFile::Kept,
                        songs,
                        late_takes,
                        old_format,
                    }
                }
                Err(why) => left_alone(why),
            }
        }
        Err(why) => left_alone(why),
    })
}

/// A new show, with the room that the operator starts with.
fn empty_show(empty: Patch) -> Shown {
    Shown {
        patch: empty,
        show: Show::new().with_venue(Venue::of_a_new_show()),
        group_masters: Vec::new(),
        songs: Vec::new(),
        late_takes: Vec::new(),
        waiting: Waiting::new(),
        only_saved_data: None,
        dark_lasers: Vec::new(),
        old_format: false,
    }
}

/// The text of `file`, or only its start when it is no JSON object: another file can have any size.
fn text_of(file: File) -> io::Result<String> {
    let mut file = io::BufReader::new(file);
    let start = file.fill_buf()?;
    let first = start.iter().find(|byte| !byte.is_ascii_whitespace());
    if first.is_some_and(|byte| *byte != b'{') {
        return Ok(String::from_utf8_lossy(start).into_owned());
    }
    let mut text = String::new();
    file.read_to_string(&mut text)?;
    Ok(text)
}

/// Missing files start empty only at startup. Open must find an existing show.
fn read_show(
    path: &Path,
    fixtures: Option<&Path>,
    empty: &Patch,
    startup: bool,
) -> Result<Shown, Unopened> {
    match File::open(path).and_then(text_of) {
        Ok(text) => read_text(&text, fixtures, empty),
        Err(error) if startup && error.kind() == ErrorKind::NotFound && !path.is_symlink() => {
            Ok(empty_show(empty.clone()))
        }
        Err(_) => Err(Unopened::CannotRead),
    }
}

/// The show of `text`, with the data that the definitions in the folder `fixtures` have today for
/// its fixtures (OLD-PATCH). The start, Open and a copy all read a show here. It reads the few
/// definitions of the show on its own, because the full library is not there yet at the start.
fn read_text(text: &str, fixtures: Option<&Path>, empty: &Patch) -> Result<Shown, Unopened> {
    let library = fixtures.map_or_else(Vec::new, |folder| {
        library::of_types(folder, &show_file::types(text))
    });
    let shown = show_file::read_with_masters(text, empty, &library)?;
    if let Some(why) = &shown.only_saved_data {
        eprintln!(
            "bossylights-engine: the show does not open with the fixture data of the library of today. Each fixture keeps the data of the show file, also a laser: {why:?}"
        );
    }
    for laser in &shown.dark_lasers {
        let cues: Vec<String> = (laser.cues.iter())
            .map(|(stack, cue)| format!("{}, Cue {cue}", stack.as_str()))
            .collect();
        eprintln!(
            "bossylights-engine: channel {} of {} drives a laser in the library of today, and it did not in the show file. The desk removes its home value {} and sets the channel to its dark value. It was in these cues: {}",
            laser.home.channel,
            laser.name,
            laser.home.value,
            if cues.is_empty() {
                "none".to_owned()
            } else {
                cues.join("; ")
            }
        );
    }
    Ok(shown)
}

/// The outputs stopped while a show opened: nothing of it is open.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Stopping;

/// Starts a show that was read: steps 1 to 4 of [`open`]. The outer `Err` when the
/// outputs stopped first.
fn start(
    sender: &mut Sender,
    patch: Patch,
    show: Show,
    group_masters: &[u8],
) -> Result<Result<(), Unopened>, Stopping> {
    match begin_and_open(sender, patch, show, group_masters) {
        Ok(()) => Ok(Ok(())),
        Err(Unsent::Refused(reason)) => Ok(Err(Unopened::Refused { reason })),
        Err(Unsent::Stopping) => Err(Stopping),
    }
}

/// `show` with the USB serial number of each adapter that an old file has by its number.
fn with_serials(show: &Show) -> Show {
    let kinds: Vec<_> = (show.things().outputs())
        .filter_map(|(_, output)| output.device)
        .collect();
    let named = crate::adapters::named(kinds.clone(), Vec::new());
    show.with_devices(|kind| {
        let mut both = kinds.iter().zip(&named);
        both.find(|(was, _)| **was == kind)
            .map_or(kind, |(_, named)| *named)
    })
}

fn begin_and_open(
    sender: &mut Sender,
    patch: Patch,
    show: Show,
    group_masters: &[u8],
) -> Result<(), Unsent> {
    let show = with_serials(&show);
    // Dropped, each opening begun before a refusal goes back to the front (T4).
    let openings = sender.begin_show(&show)?;
    let devices: Vec<Opened> = openings.into_iter().map(Opening::open).collect();
    sender.open_with_masters(devices, patch, show, group_masters)
}

/// What the show file keeps: the front's outputs, patch, cue stacks and group master levels
/// after a change, and the Song list.
#[derive(Clone)]
pub struct Kept {
    /// The show that owns this snapshot. This ID never goes into the file.
    show_id: u32,
    patch: Arc<Patch>,
    show: Arc<Show>,
    waiting: Arc<Waiting>,
    group_masters: Vec<u8>,
    /// The Song list is outside the front: [`Kept::of`] has none, and the server gives it.
    songs: Arc<[Song]>,
    /// What Record live has of each song. The show of the engine gets it when Record live goes off,
    /// because it would play it. The file has it before that, so a crash loses at most its last moment.
    recordings: Arc<[Recording]>,
    /// What Record live has for files whose song the desk does not know.
    late_takes: Arc<[LateTake]>,
}

/// All passes of a song in 1 use of Record live, and the take that they go into. A pass that runs is in it
/// as if it ended now.
pub(crate) struct Recording {
    pub(crate) song: [u8; 32],
    pub(crate) take: u16,
    pub(crate) passes: Vec<Pass>,
}

impl Kept {
    pub fn of(sender: &Sender) -> Self {
        Self::of_show(sender, 0, Arc::from([]), Arc::from([]))
    }

    pub(crate) fn of_show(
        sender: &Sender,
        show_id: u32,
        songs: Arc<[Song]>,
        late_takes: Arc<[LateTake]>,
    ) -> Self {
        Self {
            show_id,
            patch: sender.patch(),
            show: sender.show(),
            waiting: Arc::clone(sender.waiting()),
            group_masters: sender.group_masters().to_vec(),
            songs,
            recordings: Arc::from([]),
            late_takes,
        }
    }

    pub(crate) fn patch(&self) -> &Patch {
        &self.patch
    }

    pub(crate) fn show(&self) -> &Show {
        &self.show
    }

    pub(crate) fn songs(&self) -> Arc<[Song]> {
        Arc::clone(&self.songs)
    }

    pub(crate) fn shared_show(&self) -> Arc<Show> {
        Arc::clone(&self.show)
    }

    /// Puts `passes` into the take `take` of a song, as [`engine::Base::prepare_take`] does. Only once
    /// the engine stops: the front does not have it. Refused, it changes nothing.
    pub(crate) fn record(
        &mut self,
        song: [u8; 32],
        take: u16,
        passes: &[Pass],
        plays: bool,
    ) -> Result<(), Refusal> {
        let show = (self.show).with_recorded(song, take, passes, plays, &self.patch)?;
        self.show = Arc::new(show);
        Ok(())
    }

    /// The file of the show `show_id` gets what Record live has of each song, and of each file whose song the
    /// desk does not know: whether that is a change.
    pub(crate) fn follow_recording(
        &mut self,
        show_id: u32,
        recordings: Vec<Recording>,
        late_takes: Vec<LateTake>,
    ) -> bool {
        let same = recordings.is_empty() && self.recordings.is_empty();
        let other = self.show_id == show_id && !(same && *self.late_takes == *late_takes);
        if other {
            self.recordings = recordings.into();
            self.late_takes = late_takes.into();
        }
        other
    }

    /// What Record live has for files whose song the desk does not know, in the show `show_id`.
    pub(crate) fn late_takes(&self, show_id: u32) -> &[LateTake] {
        if self.show_id == show_id {
            &self.late_takes
        } else {
            &[]
        }
    }

    /// The show for the file, with what Record live has. A song that has no room to play the take has
    /// it and does not play it.
    fn show_to_write(&self) -> Arc<Show> {
        let mut show = Arc::clone(&self.show);
        for Recording { song, take, passes } in &*self.recordings {
            let with = |plays| show.with_recorded(*song, *take, passes, plays, &self.patch);
            if let Ok(next) = with(true).or_else(|_| with(false)) {
                show = Arc::new(next);
            }
        }
        show
    }

    /// Takes the Song list `songs` when it is another than kept: whether it did.
    pub(crate) fn follow_songs(&mut self, songs: &Arc<[Song]>) -> bool {
        let other = self.songs != *songs;
        if other {
            self.songs = Arc::clone(songs);
        }
        other
    }

    fn same_edit(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.patch, &other.patch)
            && Arc::ptr_eq(&self.show, &other.show)
            && (Arc::ptr_eq(&self.waiting, &other.waiting) || self.waiting == other.waiting)
    }

    /// Whether the front's parts are the same: the Song list is not one of them.
    fn same_front(&self, other: &Self) -> bool {
        self.same_edit(other) && self.group_masters == other.group_masters
    }

    pub(crate) fn same(&self, other: &Self) -> bool {
        let nothing = self.recordings.is_empty() && other.recordings.is_empty();
        self.same_front(other)
            && (nothing || Arc::ptr_eq(&self.recordings, &other.recordings))
            && self.late_takes == other.late_takes
            && (Arc::ptr_eq(&self.songs, &other.songs) || self.songs == other.songs)
    }

    /// Whether the work of the operator is the same. The level of a group master and the
    /// VirtualDJ grid of a song are no part of it: the show file keeps them, but a move of the
    /// master is no edit, and a deck gives the grid.
    fn same_work(&self, other: &Self) -> bool {
        let work = |song: &Song| {
            let mut song = song.clone();
            song.grids.virtualdj = None;
            song
        };
        self.same_edit(other) && self.songs.iter().map(work).eq(other.songs.iter().map(work))
    }

    /// Takes the outputs, the patch, the show and the group master levels of `sender`
    /// when any is another than kept: whether it did. The Song list stays.
    pub fn follow(&mut self, sender: &Sender) -> bool {
        let now = Self {
            recordings: Arc::clone(&self.recordings),
            ..Self::of_show(
                sender,
                self.show_id,
                Arc::clone(&self.songs),
                Arc::clone(&self.late_takes),
            )
        };
        let other = !now.same_front(self);
        if other {
            *self = now;
        }
        other
    }

    /// Whether the outputs, the patch or the show of `sender` are other than kept. A
    /// press that moves a group master is no edit.
    pub fn edited_by(&self, sender: &Sender) -> bool {
        !Self::of(sender).same_edit(self)
    }

    /// The text of the file, `None` when a value has no JSON.
    fn text(&self) -> Option<String> {
        show_file::write_with_masters(
            &self.patch,
            &self.show_to_write(),
            &self.group_masters,
            &self.songs,
            &self.late_takes,
            &self.waiting,
        )
    }
}

/// All file choices pass through the same writer, including the last save of the
/// old show. A new file becomes active only after the write.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Destination {
    Current,
    /// The show file gets this name, in its folder.
    Rename(String),
    SaveAs(PathBuf),
    New(PathBuf),
    Open(PathBuf),
    /// Open [`EXAMPLE`] in a new file.
    Example(PathBuf),
    /// Open the copy of the time `copy` in the new file `path`.
    Recover {
        copy: u64,
        path: PathBuf,
    },
}

impl Destination {
    /// The file that the operator chose. None for the file of the show, which the desk uses already.
    pub(crate) fn path(&self) -> Option<&Path> {
        match self {
            Self::Current | Self::Rename(_) => None,
            Self::SaveAs(path)
            | Self::New(path)
            | Self::Open(path)
            | Self::Example(path)
            | Self::Recover { path, .. } => Some(path),
        }
    }

    /// Reads the file, or opens the folder of a new one, before the one writer uses it. The first use
    /// of a folder can take minutes, because macOS asks the operator, and the show of now needs its
    /// saves in this time. A fault is left to the request.
    pub(crate) fn reach(&self) {
        match self {
            Self::Current | Self::Rename(_) => {}
            Self::Open(path) if path.is_file() => {
                let _ = File::open(path).and_then(text_of);
            }
            Self::Open(_) => {}
            Self::SaveAs(path)
            | Self::New(path)
            | Self::Example(path)
            | Self::Recover { path, .. } => {
                let _ = File::open(folder_of(path));
            }
        }
    }
}

/// The show that another file choice than Save as starts with. Save as has none: the
/// current work goes on.
enum Start {
    Empty,
    /// The show of the file that the operator chose.
    File,
    /// This text of a copy, in a new file.
    Copy(String),
    /// [`EXAMPLE`], in a new file.
    Example,
}

/// The show "Garage" of the menu File: the garage with a filled page, its places in the room and cue stacks for the phases of each song. It is inside the engine, so each build has it.
const EXAMPLE: &str = include_str!("garage.bossylights");

pub(crate) fn valid_path(text: &str) -> bool {
    let path = Path::new(text);
    text.len() <= MOST_PATH_BYTES
        && !text.contains(['\0', '\n'])
        && path.is_absolute()
        && path.extension().is_some_and(|ext| ext == "bossylights")
}

pub(crate) fn file_path(text: String) -> Result<PathBuf, SaveFailure> {
    if valid_path(&text) {
        Ok(PathBuf::from(text))
    } else {
        Err(SaveFailure::InvalidPath)
    }
}

/// The name `text` of a show, as the name of its file has it.
pub(crate) fn file_name(text: &str) -> Result<String, SaveFailure> {
    let name = text.trim();
    if name.is_empty() {
        Err(SaveFailure::EmptyName)
    } else if name.contains(std::path::is_separator) {
        Err(SaveFailure::SlashInName)
    } else {
        Ok(format!("{name}.bossylights"))
    }
}

#[expect(clippy::large_enum_variant, reason = "as `Unopened`")]
pub(crate) enum Trouble {
    Save(SaveFailure),
    Open(Unopened),
    Stale,
    Stopping,
}

impl From<SaveFailure> for Trouble {
    fn from(why: SaveFailure) -> Self {
        Self::Save(why)
    }
}

impl From<Refusal> for Trouble {
    fn from(reason: Refusal) -> Self {
        Self::Open(Unopened::Refused { reason })
    }
}

enum Request {
    File {
        destination: Destination,
        show_id: u32,
        api: Arc<Api>,
        done: oneshot::Sender<Result<(), Trouble>>,
    },
    #[cfg(feature = "test-support")]
    Observe(oneshot::Sender<()>),
}

/// Admission to the one disk writer. The server enqueues under its admission lock,
/// then releases that lock before waiting for a reply.
#[derive(Clone)]
pub struct Saves {
    jobs: mpsc::UnboundedSender<Request>,
    pub(crate) files: watch::Receiver<Arc<Files>>,
    /// `None` until the show has a file.
    pub(crate) active: watch::Receiver<Option<Active>>,
}

/// What a client shows about the file of the show `show_id`. One value, so that one change
/// gives one message.
#[derive(PartialEq)]
pub(crate) struct Files {
    pub(crate) show_id: u32,
    /// The name of the file without its extension. `None` until the show has a file.
    name: Option<String>,
    /// The folder of the file.
    folder: Option<String>,
    pub(crate) recent: Arc<[String]>,
    /// The copies of the file.
    copies: Option<wire::ShowCopies>,
    /// [`Location::old_file`].
    old_file: Option<String>,
}

impl Files {
    fn of(
        show_id: u32,
        path: Option<&Path>,
        location: &Location,
        copies: Option<wire::ShowCopies>,
    ) -> Arc<Self> {
        let path = path.or(location.not_opened.as_deref());
        let name = path.and_then(Path::file_stem);
        let folder = path.and_then(Path::parent);
        Arc::new(Self {
            show_id,
            name: name.map(|name| name.to_string_lossy().into_owned()),
            folder: folder.map(|folder| folder.to_string_lossy().into_owned()),
            recent: Arc::clone(&location.recent),
            copies,
            old_file: location.old_file.clone(),
        })
    }

    /// The name for a picture of the show `show_id`: after New and Open, a picture has the new
    /// show before the file is told.
    pub(crate) fn name(&self, show_id: u32) -> Option<&str> {
        self.name.as_deref().filter(|_| self.show_id == show_id)
    }

    /// The folder for a picture of the show `show_id`, as [`Files::name`].
    pub(crate) fn folder(&self, show_id: u32) -> Option<&str> {
        self.folder.as_deref().filter(|_| self.show_id == show_id)
    }

    /// The copies for a picture of the show `show_id`, as [`Files::name`].
    pub(crate) fn copies(&self, show_id: u32) -> Option<&wire::ShowCopies> {
        self.copies.as_ref().filter(|_| self.show_id == show_id)
    }

    /// The old file for a picture of the show `show_id`, as [`Files::name`].
    pub(crate) fn old_file(&self, show_id: u32) -> Option<&str> {
        self.old_file.as_deref().filter(|_| self.show_id == show_id)
    }
}

/// The show and the file that keeps it.
pub(crate) type Active = (u32, Arc<Path>);

impl Saves {
    #[cfg(feature = "test-support")]
    pub(crate) fn observe(&self) -> oneshot::Receiver<()> {
        let (done, reply) = oneshot::channel();
        let _ = self.jobs.send(Request::Observe(done));
        reply
    }

    pub(crate) fn queue(
        &self,
        destination: Destination,
        show_id: u32,
        api: Arc<Api>,
    ) -> oneshot::Receiver<Result<(), Trouble>> {
        let (done, reply) = oneshot::channel();
        let _ = self.jobs.send(Request::File {
            destination,
            show_id,
            api,
            done,
        });
        reply
    }
}

/// The same writer as the server, without a locator or recent files.
pub fn keep(
    path: Option<PathBuf>,
    saved: Kept,
    patches: watch::Receiver<Kept>,
    state: watch::Sender<ShowFile>,
    stopped: watch::Receiver<bool>,
) -> (Saves, impl Future<Output = ()>) {
    let waits = FileWaits::new();
    keep_at(
        path,
        Location::default(),
        saved,
        patches,
        state,
        stopped,
        waits,
    )
}

/// The shortest time from the end of a write of the show file to the next one that a change starts. A
/// recording changes the show many times in 1 second.
const SAVE_PERIOD: Duration = Duration::from_secs(1);

/// The time between 2 looks at where the show file is.
const LOOK_PERIOD: Duration = Duration::from_secs(1);

/// Make the single writer of this desk's show. The first change is written at once, and later changes
/// at most 1 time in each [`SAVE_PERIOD`]. Its last flush includes every edit and
/// save admitted before Stop. An edit during I/O wakes it again with the latest show.
pub(crate) fn keep_at(
    path: Option<PathBuf>,
    location: Location,
    saved: Kept,
    mut patches: watch::Receiver<Kept>,
    state: watch::Sender<ShowFile>,
    mut stopped: watch::Receiver<bool>,
    waits: FileWaits,
) -> (Saves, impl Future<Output = ()>) {
    let (jobs, mut requests) = mpsc::unbounded_channel::<Request>();
    // A file that is left alone is not copied, and its copies stay in the list.
    let copies = match &path {
        Some(_) => location.copies.keep(),
        None => location.copies.list(),
    };
    let copied = copied(&saved, copies.as_ref());
    let first = Files::of(saved.show_id, path.as_deref(), &location, copies);
    let (tell, files) = watch::channel(first);
    let first = path.as_deref().map(|path| (saved.show_id, path.into()));
    let (activate, active) = watch::channel(first);
    let mut disk = Disk {
        path,
        followed: Followed::default(),
        location,
        newest: patches.clone(),
        saved,
        copied,
        copying: None,
        state,
        files: tell,
        active: activate,
        waits,
    };
    let keeper = async move {
        #[cfg(feature = "test-support")]
        let mut waiting = Vec::new();
        // The next time at which a change is written.
        let mut due = Instant::now();
        let mut look = Instant::now();
        loop {
            // Stop closes admission first. Finish already admitted jobs before flushing.
            let request = tokio::select! {
                biased;
                Some(job) = requests.recv() => Some(Some(job)),
                _ = stopped.wait_for(|stop| *stop) => break,
                list = ended(&mut disk.copying) => {
                    disk.end_copy(list);
                    continue;
                }
                () = sleep_until(look) => {
                    look = Instant::now() + LOOK_PERIOD;
                    None
                }
                changed = async {
                    sleep_until(due).await;
                    patches.changed().await
                } => if changed.is_ok() { Some(None) } else { break },
            };
            // Before each use of the file.
            disk.follow().await;
            let Some(request) = request else {
                continue;
            };
            match request {
                Some(Request::File {
                    destination,
                    show_id,
                    api,
                    done,
                }) => {
                    // During a request, only the request starts copies.
                    disk.finish_copies().await;
                    // A preceding request can switch shows after this one entered the queue.
                    // Check the ID before any file work. Only this writer switches shows.
                    if patches.borrow().show_id != show_id {
                        let _ = done.send(Err(Trouble::Stale));
                        continue;
                    }
                    // The show that the desk leaves gets the pass of Record live that runs, and no
                    // pass changes it from its last save to the switch.
                    let _leaving = match destination {
                        Destination::Current | Destination::Rename(_) | Destination::SaveAs(_) => {
                            None
                        }
                        Destination::New(_)
                        | Destination::Open(_)
                        | Destination::Example(_)
                        | Destination::Recover { .. } => Some(api.record_live.leave().await),
                    };
                    let mut tries = PREPARES;
                    let result = loop {
                        let now = patches.borrow().clone();
                        let destination = destination.clone();
                        let result = disk.request(destination, Arc::clone(&api), now).await;
                        tries -= 1;
                        // An edit came after the last save of the show that the desk leaves: its
                        // file gets the edit too.
                        let edited = matches!(
                            result,
                            Err(Trouble::Open(Unopened::Refused {
                                reason: Refusal::Stale
                            }))
                        );
                        if !edited || tries == 0 {
                            break result;
                        }
                    };
                    let _ = done.send(result);
                }
                #[cfg(feature = "test-support")]
                Some(Request::Observe(done)) => {
                    // Earlier file requests have finished. Only changed() can mark an
                    // edit seen. If one waits, let the normal branch below answer.
                    match patches.has_changed() {
                        Ok(true) => {
                            waiting.push(done);
                            due = Instant::now();
                        }
                        Ok(false) => {
                            let _ = done.send(());
                        }
                        Err(_) => {}
                    }
                }
                None => {
                    let now = patches.borrow().clone();
                    disk.autosave(now).await;
                    due = Instant::now() + SAVE_PERIOD;
                    #[cfg(feature = "test-support")]
                    for done in waiting.drain(..) {
                        let _ = done.send(());
                    }
                }
            }
        }
        let last = patches.borrow().clone();
        disk.follow().await;
        disk.autosave(last).await;
        disk.finish_copies().await;
    };
    let saves = Saves {
        jobs,
        files,
        active,
    };
    (saves, keeper)
}

/// A copy that the blocking pool makes, and the saved state that it is for.
struct Copying {
    of: Kept,
    list: JoinHandle<Result<Option<wire::ShowCopies>, JoinError>>,
}

/// The active path, its last saved state, and its list of previous files have one owner.
struct Disk {
    path: Option<PathBuf>,
    /// The file at `path`, wherever the operator puts it.
    followed: Followed,
    location: Location,
    /// The show after the last change.
    newest: watch::Receiver<Kept>,
    saved: Kept,
    /// The last saved state that has a copy. `None` after a copy that failed.
    copied: Option<Kept>,
    copying: Option<Copying>,
    state: watch::Sender<ShowFile>,
    files: watch::Sender<Arc<Files>>,
    active: watch::Sender<Option<Active>>,
    waits: FileWaits,
}

impl Disk {
    fn is_gone(&self) -> bool {
        *self.state.borrow() == ShowFile::Gone
    }

    /// The show goes on in its file where the operator put it. When the file is gone, the clients hear
    /// it, and nothing is written until it is back or the operator chooses another.
    async fn follow(&mut self) {
        let Some(path) = self.path.clone() else {
            return;
        };
        let (followed, gone) = (self.followed.clone(), self.is_gone());
        let file = path.clone();
        let look = self.waits.run(&path, move || followed.look(&file, gone));
        match look.await {
            Ok(Look::Here(followed)) => self.followed = followed,
            Ok(Look::Moved(to)) => self.moved(to).await,
            Ok(Look::Gone) => return self.tell_state(|_| ShowFile::Gone),
            Err(_) => return,
        }
        if gone {
            self.tell_state(|_| ShowFile::Kept);
            let now = self.newest.borrow().clone();
            self.autosave(now).await;
        }
    }

    /// The operator gave the show file the path `to`. Its copies and the next start go with it.
    async fn moved(&mut self, to: PathBuf) {
        self.finish_copies().await;
        let recent = self.location.previous(None, &to);
        let location = self.location.clone();
        let (file, recents) = (to.clone(), Arc::clone(&recent));
        let done = self
            .waits
            .run(&to, move || location.follow(&file, &recents));
        if !matches!(done.await, Ok(Ok(()))) {
            eprintln!(
                "bossylights-engine: the show file is now {}, but the desk could not move its copies or the show locator to it",
                to.display()
            );
        }
        self.goes_on_at(to, recent);
    }

    /// The show file of the show of now is at `path`.
    fn goes_on_at(&mut self, path: PathBuf, recent: Arc<[String]>) {
        self.active
            .send_replace(Some((self.saved.show_id, path.as_path().into())));
        self.location.recent = recent;
        self.location.copies = self.location.copies.of_show(&path);
        self.followed = Followed::of(&path);
        self.path = Some(path);
        let copies = self.files.borrow().copies.clone();
        self.tell_files(copies);
        self.start_copy();
    }

    async fn autosave(&mut self, now: Kept) {
        if self.flush(now).await.is_ok() {
            self.start_copy();
        }
    }

    /// Writes the show file when it does not have `now`.
    async fn flush(&mut self, now: Kept) -> Result<(), SaveFailure> {
        if now.same(&self.saved) {
            self.tell_state(|state| {
                if matches!(state, ShowFile::Saving) {
                    state.saved(true)
                } else {
                    state
                }
            });
            return Ok(());
        }
        self.write(now).await
    }

    /// Tells the clients the state `after` of the file, or `Saving` when the show is newer than the
    /// file. A change of the show takes these 2 locks in the same order ([`Api::change_kept`]), so
    /// it cannot come between the comparison and the state.
    fn tell_state(&self, after: impl FnOnce(ShowFile) -> ShowFile) {
        let newest = self.newest.borrow();
        let is_newest = newest.same(&self.saved);
        self.state.send_if_modified(|state| {
            let before = *state;
            *state = after(before);
            if !is_newest {
                *state = state.changed();
            }
            *state != before
        });
    }

    async fn write(&mut self, now: Kept) -> Result<(), SaveFailure> {
        let path = self.path.clone().ok_or(SaveFailure::ChooseFile)?;
        if self.is_gone() {
            return Err(SaveFailure::ChooseFile);
        }
        let old_format = self.location.old_format;
        let followed = self.followed.clone();
        let file = path.clone();
        let unnamed = self.location.unnamed.then(|| self.location.clone());
        let write = self.waits.run(&file, move || {
            #[cfg(feature = "test-support")]
            held_write(&path);
            let old_file = if old_format {
                keep_old_format(&path)?
            } else {
                None
            };
            write_snapshot(&path, &now, false)?;
            let is_named = unnamed.is_some_and(|location| {
                (location.select(&path, &location.recent, || Ok(()))).is_ok()
            });
            let written = Followed::of(&path);
            // The operator gave the file another path during the write: the new file takes it.
            if let Look::Moved(to) = followed.look(&path, false) {
                let _ = std::fs::rename(&path, to);
            }
            Ok((now, old_file, written, is_named))
        });
        let result = write.await.unwrap_or(Err(SaveFailure::CannotWrite));
        let (saved, old_file, written, is_named) = match result {
            Ok(written) => written,
            Err(why) => {
                self.tell_state(|state| state.saved(false));
                return Err(why);
            }
        };
        self.saved = saved;
        self.followed = written;
        self.location.unnamed &= !is_named;
        self.tell_state(|state| state.saved(true));
        self.location.old_format = false;
        if old_file.is_some() {
            self.location.old_file = old_file;
            let copies = self.files.borrow().copies.clone();
            self.tell_files(copies);
        }
        Ok(())
    }

    /// The copies that the show file must go into: none when its work has a copy, and none
    /// for a file that is left alone.
    fn due(&self) -> Option<Copies> {
        self.path.as_ref().filter(|_| !self.is_gone())?;
        let copied = self.copied.as_ref();
        let has_copy = copied.is_some_and(|copied| copied.same_work(&self.saved));
        (!has_copy).then(|| self.location.copies.clone())
    }

    /// Starts a copy of the show file when one is due. It runs beside the writer, so a copy
    /// never delays the next save. One runs at a time: [`Disk::end_copy`] starts the next.
    fn start_copy(&mut self) {
        if self.copying.is_some() {
            return;
        }
        if let Some(copies) = self.due()
            && let Some(path) = self.path.clone()
        {
            let waits = self.waits.clone();
            self.copying = Some(Copying {
                of: self.saved.clone(),
                list: tokio::spawn(async move { waits.run(&path, move || copies.keep()).await }),
            });
        }
    }

    /// Takes the `list` of the copy that ended, and tells the clients of the file.
    fn end_copy(&mut self, list: Option<wire::ShowCopies>) {
        let Some(Copying { of, .. }) = self.copying.take() else {
            return;
        };
        self.copied = copied(&of, list.as_ref());
        self.tell_files(list);
        // A copy that failed waits for the next save. Only a save during the copy starts one now.
        if !of.same_work(&self.saved) {
            self.start_copy();
        }
    }

    /// Tells the clients of the file, with the list `copies` of its copies.
    fn tell_files(&self, copies: Option<wire::ShowCopies>) {
        let (id, path) = (self.saved.show_id, self.path.as_deref());
        let now = Files::of(id, path, &self.location, copies);
        self.files.send_if_modified(|files| {
            let other = *files != now;
            *files = now;
            other
        });
    }

    async fn finish_copies(&mut self) {
        while self.copying.is_some() {
            let list = ended(&mut self.copying).await;
            self.end_copy(list);
        }
    }

    async fn request(
        &mut self,
        destination: Destination,
        api: Arc<Api>,
        now: Kept,
    ) -> Result<(), Trouble> {
        let (path, start) = match destination {
            Destination::Current => {
                self.write(now).await?;
                self.start_copy();
                return Ok(());
            }
            Destination::Rename(name) => return self.rename(name, now).await,
            // Save as to the file of the show only saves it.
            Destination::SaveAs(path)
                if !self.is_gone()
                    && self
                        .path
                        .as_deref()
                        .is_some_and(|open| same_file(open, &path)) =>
            {
                self.write(now).await?;
                self.start_copy();
                return Ok(());
            }
            Destination::SaveAs(path) => (path, None),
            Destination::New(path) => (path, Some(Start::Empty)),
            Destination::Open(path) => (path, Some(Start::File)),
            Destination::Example(path) => (path, Some(Start::Example)),
            Destination::Recover { copy, path } => {
                (path, Some(Start::Copy(self.copy(copy).await?)))
            }
        };
        let new = !matches!(start, Some(Start::File));
        // Save as takes the current work with it. Each other choice leaves that work behind:
        // first save it, even if an autosave still waits. Never discard an unsaved edit.
        let base = match start {
            Some(start) => {
                self.flush(now.clone()).await?;
                Some((api.show_base().await?, start))
            }
            None => None,
        };
        let location = self.location.clone();
        let previous = self.path.clone();
        let (file, keeps_show) = (path.clone(), base.is_none());
        let work = move || {
            #[cfg(feature = "test-support")]
            if new {
                held_write(&path);
            }
            let target = if new {
                in_resolved_folder(&path).ok_or(SaveFailure::CannotWrite)?
            } else {
                path.canonicalize()
                    .ok()
                    .filter(|path| path.is_file())
                    .ok_or(Trouble::Open(Unopened::CannotRead))?
            };
            let recent = location.previous(previous.as_deref(), &target);
            // Each choice of a new file can replace one: the file selector asked the operator.
            let replaces = new && target.is_file();
            let switch = base
                .map(|(base, start)| {
                    let fixtures = api.fixtures.as_deref();
                    Switch::prepare(base, &target, fixtures, start, !replaces)
                })
                .transpose()?;
            let old_format = switch.as_ref().is_some_and(|switch| switch.old_format);
            if switch.is_none() {
                write_snapshot(&target, &now, !replaces)?;
            }
            let result = location.select(&target, &recent, || {
                if new {
                    location.copies.of_show(&target).begin()?;
                }
                match switch {
                    Some(switch) => switch.publish(&api, &now),
                    None => Ok(now),
                }
            });
            let saved = result.inspect_err(|_| {
                if new && !replaces {
                    let _ = std::fs::remove_file(&target);
                }
            })?;
            Ok::<_, Trouble>((target, recent, saved, old_format))
        };
        // Another show also opens its devices here, and that is no wait for a file.
        let done = if keeps_show {
            self.waits.run(&file, work).await
        } else {
            tokio::task::spawn_blocking(work).await
        };
        let (path, recent, saved, old_format) = done.map_err(|_| SaveFailure::CannotWrite)??;
        // A copy can take the place of an old one. So the last save of the show from before gets
        // its copy only now: a refusal above leaves each copy for another try.
        let left = self.due();
        self.active
            .send_replace(Some((saved.show_id, path.as_path().into())));
        self.saved = saved;
        self.copied = None;
        self.location.recent = recent;
        self.location.old_format = old_format;
        self.location.old_file = None;
        self.location.copies = self.location.copies.of_show(&path);
        self.followed = Followed::of(&path);
        self.path = Some(path);
        self.tell_state(|_| ShowFile::Kept);
        if let Some(copies) = left {
            // This show is no longer open, so no client shows the list.
            let _ = tokio::task::spawn_blocking(move || copies.keep()).await;
        }
        self.start_copy();
        self.finish_copies().await;
        Ok(())
    }

    /// The show goes on in its file with the name `name`, after a save of the last edit.
    async fn rename(&mut self, name: String, now: Kept) -> Result<(), Trouble> {
        let from = self.path.clone().filter(|_| !self.is_gone());
        let from = from.ok_or(SaveFailure::ChooseFile)?;
        self.flush(now).await?;
        let (location, saved) = (self.location.clone(), self.saved.clone());
        let file = from.clone();
        let rename = move || location.rename(&from, &name, &saved);
        let renamed = self.waits.run(&file, rename).await;
        let (path, recent) = renamed.map_err(|_| SaveFailure::CannotWrite)??;
        self.goes_on_at(path, recent);
        Ok(())
    }

    /// The text of a copy of the active show. A copy that is gone makes the request stale.
    async fn copy(&self, time: u64) -> Result<String, Trouble> {
        let copies = self.location.copies.clone();
        match tokio::task::spawn_blocking(move || copies.read(time)).await {
            Ok(Ok(text)) => Ok(text),
            Ok(Err(error)) if error.kind() == ErrorKind::NotFound => Err(Trouble::Stale),
            Ok(Err(_)) | Err(_) => Err(Trouble::Open(Unopened::CannotRead)),
        }
    }
}

/// The list after the copy that runs now. While none runs, this does not end.
async fn ended(copying: &mut Option<Copying>) -> Option<wire::ShowCopies> {
    let Some(copy) = copying else {
        return std::future::pending().await;
    };
    let list = (&mut copy.list).await.and_then(|list| list);
    list.unwrap_or(Some(wire::ShowCopies {
        times: Vec::new(),
        failed: true,
    }))
}

/// The state that has a copy after a copy of `saved` gave `list`.
fn copied(saved: &Kept, list: Option<&wire::ShowCopies>) -> Option<Kept> {
    let failed = list.is_some_and(|list| list.failed);
    (!failed).then(|| saved.clone())
}

/// Copies the show file `path` of an older desk to `<name> (old format).bossylights` beside it, because
/// that desk cannot open the file of this one. When another file has this name, the copy is
/// `<name> (old format 2).bossylights`, and so on. Gives the name, or none when there is no show file.
fn keep_old_format(path: &Path) -> Result<Option<String>, SaveFailure> {
    let old = match std::fs::read(path) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        read => read.map_err(|_| SaveFailure::CannotWrite)?,
    };
    let mut number = 1;
    loop {
        let mut name = path.file_stem().unwrap_or_default().to_owned();
        name.push(match number {
            1 => " (old format).bossylights".to_owned(),
            _ => format!(" (old format {number}).bossylights"),
        });
        let copy = path.with_file_name(&name);
        match write_file(&copy, &old, true) {
            Err(SaveFailure::AlreadyExists) if !holds(&copy, &old) => number += 1,
            Ok(()) | Err(SaveFailure::AlreadyExists) => {
                return Ok(Some(name.to_string_lossy().into_owned()));
            }
            Err(why) => return Err(why),
        }
    }
}

fn write_snapshot(path: &Path, kept: &Kept, fresh: bool) -> Result<(), SaveFailure> {
    let text = kept.text().ok_or(SaveFailure::CannotWrite)?;
    write_file(path, &text, fresh)
}

struct Switch {
    show: engine::Replacement,
    songs: Arc<[Song]>,
    late_takes: Arc<[LateTake]>,
    /// [`Location::old_format`] of its file.
    old_format: bool,
}

impl Switch {
    /// On the blocking pool, with no front lock: read, check, compile and open devices.
    fn prepare(
        base: engine::ShowBase,
        target: &Path,
        fixtures: Option<&Path>,
        start: Start,
        fresh: bool,
    ) -> Result<Self, Trouble> {
        let empty = base.empty_patch();
        // The show, and the text of the file when the choice makes a new one.
        let (shown, text) = match start {
            Start::Empty => {
                let shown = empty_show(empty);
                let text =
                    show_file::write(&shown.patch, &shown.show).ok_or(SaveFailure::CannotWrite)?;
                (shown, Some(text))
            }
            Start::File => {
                let shown = read_show(target, fixtures, &empty, false).map_err(Trouble::Open)?;
                (shown, None)
            }
            Start::Copy(text) => {
                let shown = read_text(&text, fixtures, &empty).map_err(Trouble::Open)?;
                (shown, Some(text))
            }
            Start::Example => {
                let mut shown = read_text(EXAMPLE, fixtures, &empty).map_err(Trouble::Open)?;
                // A new file has no old desk that reads it: the first save keeps no copy of it.
                shown.old_format = false;
                (shown, Some(EXAMPLE.to_owned()))
            }
        };
        let show = with_serials(&shown.show);
        let mut show = base.prepare(shown.patch, show, &shown.group_masters)?;
        show.waiting = shown.waiting;
        if let Some(text) = text {
            write_file(target, &text, fresh)?;
        }
        Ok(Self {
            show,
            songs: shown.songs.into(),
            late_takes: shown.late_takes.into(),
            old_format: shown.old_format,
        })
    }

    fn publish(self, api: &Api, before: &Kept) -> Result<Kept, Trouble> {
        api.replace_show(before, self.show, self.songs, self.late_takes)
    }
}

/// Under `test-support`, a write that a test holds: the show file, where the write says
/// that it waits, and the release.
#[cfg(feature = "test-support")]
type HeldWrite = (PathBuf, oneshot::Sender<()>, oneshot::Receiver<()>);

/// Under `test-support`, the writes that tests hold, in this process.
#[cfg(feature = "test-support")]
static HELD_WRITES: std::sync::Mutex<Vec<HeldWrite>> = std::sync::Mutex::new(Vec::new());

/// Under `test-support`: the next write of the show file `path` waits, as on a slow disk,
/// until `release` gives a message or closes. `reached` hears when it waits.
#[cfg(feature = "test-support")]
pub fn hold_write(path: &Path, reached: oneshot::Sender<()>, release: oneshot::Receiver<()>) {
    if let Ok(mut held) = HELD_WRITES.lock() {
        held.push((path.to_owned(), reached, release));
    }
}

/// Under `test-support`: waits while a test holds the write of `path`. On the thread of
/// the writer.
#[cfg(feature = "test-support")]
fn held_write(path: &Path) {
    let held = HELD_WRITES.lock().ok().and_then(|mut held| {
        let at = held.iter().position(|(file, ..)| file == path)?;
        Some(held.swap_remove(at))
    });
    if let Some((_, reached, release)) = held {
        let _ = reached.send(());
        let _ = release.blocking_recv();
    }
}

impl Location {
    /// Never list the current file twice, or offer an initial show that has no file yet.
    fn previous(&self, current: Option<&Path>, target: &Path) -> Arc<[String]> {
        current
            .filter(|file| file.is_file())
            .and_then(Path::to_str)
            .filter(|path| valid_path(path))
            .into_iter()
            .chain(self.recent.iter().map(String::as_str))
            .filter(|path| Path::new(path) != target)
            .take(RECENT)
            .map(str::to_owned)
            .collect()
    }

    /// Commit the choice before switching the front. Never hold a turn for disk I/O.
    /// A refusal at the front restores the old locator, including the one-line format.
    fn select<T>(
        &self,
        target: &Path,
        recent: &[String],
        activate: impl FnOnce() -> Result<T, Trouble>,
    ) -> Result<T, Trouble> {
        let Some(locator) = &self.locator else {
            return activate();
        };
        let path = target
            .to_str()
            .filter(|path| valid_path(path))
            .ok_or(SaveFailure::InvalidPath)?;
        let text = if recent.is_empty() {
            format!("{path}\n")
        } else {
            let paths: Vec<_> = std::iter::once(path)
                .chain(recent.iter().map(String::as_str))
                .collect();
            serde_json::to_string(&paths).map_err(|_| SaveFailure::CannotWrite)?
        };
        // Keep the old file under a temporary name without reading or copying it.
        // Even a locator too large to open at startup can be replaced or restored.
        let before = match Builder::new()
            .prefix(".bossylights-")
            .make_in(folder_of(locator), |link| std::fs::hard_link(locator, link))
        {
            Ok(link) => Some(link),
            Err(error) if error.kind() == ErrorKind::NotFound => None,
            Err(_) => return Err(SaveFailure::CannotWrite.into()),
        };
        publish_file(locator, &text, false)?;
        // The rename already changed the next startup, even if the folder sync fails.
        // Roll it back on either failure before the caller removes a new show.
        let result = sync_folder(locator)
            .map_err(|_| Trouble::Save(SaveFailure::CannotWrite))
            .and_then(|()| activate());
        if result.is_err() {
            if let Some(link) = before {
                link.persist(locator)
                    .map_err(|_| SaveFailure::CannotWrite)?;
            } else {
                std::fs::remove_file(locator).map_err(|_| SaveFailure::CannotWrite)?;
            }
            sync_folder(locator).map_err(|_| SaveFailure::CannotWrite)?;
        }
        result
    }

    /// [`Self::rename`] by the operator in the Finder: what goes with the file, which has its new path.
    fn follow(&self, to: &Path, recent: &[String]) -> Result<(), Trouble> {
        let copies = self.copies.of_show(to);
        let mut new: Vec<TempPath> = Vec::new();
        self.copies.share(&copies, &mut new)?;
        self.select(to, recent, || Ok(()))?;
        for file in &mut new {
            file.disable_cleanup(true);
        }
        self.copies.leave(&copies);
        Ok(())
    }

    /// Gives the show file `from` the name `name` in its folder, and its path and the recent shows.
    ///
    /// ```text
    /// the new file, its file of Play again and its copies, each beside the old one
    ///   --> the locator names the new file --> the old file goes --> the old copies go
    /// ```
    ///
    /// A step up to the end of the old file can fail. Then the new files go and the locator names
    /// the old file again. After a power cut the locator names a whole show with its copies, the old
    /// one or the new one, and files of the other name can stay. `now` is the show, for a file that
    /// is not there yet.
    fn rename(
        &self,
        from: &Path,
        name: &str,
        now: &Kept,
    ) -> Result<(PathBuf, Arc<[String]>), Trouble> {
        let to = from.with_file_name(name);
        let recent = self.previous(None, &to);
        if to == from {
            return Ok((to, recent));
        }
        let copies = self.copies.of_show(&to);
        let same = same_file(from, &to);
        // Each file goes when this ends before the show has its new name.
        let mut new: Vec<TempPath> = Vec::new();
        if !same {
            let bytes = match std::fs::read(from) {
                Err(error) if error.kind() == ErrorKind::NotFound => {
                    now.text().ok_or(SaveFailure::CannotWrite)?.into_bytes()
                }
                read => read.map_err(|_| SaveFailure::CannotWrite)?,
            };
            publish_file(&to, bytes, true)?;
            new.push(new_file(&to)?);
            played::share(from, &to, &mut new)?;
            sync_folder(&to).map_err(|_| SaveFailure::CannotWrite)?;
        }
        self.copies.share(&copies, &mut new)?;
        self.select(&to, &recent, || {
            let done = if same {
                std::fs::rename(from, &to)
            } else {
                std::fs::remove_file(from)
            };
            match done {
                Err(error) if error.kind() != ErrorKind::NotFound => {
                    Err(SaveFailure::CannotWrite.into())
                }
                _ => Ok(()),
            }
        })?;
        for file in &mut new {
            file.disable_cleanup(true);
        }
        // The show has its new name. When one of these fails, only old files stay.
        let _ = sync_folder(&to);
        self.copies.leave(&copies);
        Ok((to, recent))
    }
}

/// The file at `path`, which goes again when nobody disables that.
pub(crate) fn new_file(path: &Path) -> Result<TempPath, SaveFailure> {
    TempPath::try_from_path(path).map_err(|_| SaveFailure::CannotWrite)
}

/// Whether 2 names are 1 file: many file systems take an upper case and a lower case letter as the same.
pub(crate) fn same_file(from: &Path, to: &Path) -> bool {
    let real = (from.canonicalize(), to.canonicalize());
    !to.is_symlink() && matches!(real, (Ok(from), Ok(to)) if from == to)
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

pub(crate) fn write_file(
    path: &Path,
    text: impl AsRef<[u8]>,
    fresh: bool,
) -> Result<(), SaveFailure> {
    publish_file(path, text, fresh)?;
    sync_folder(path).map_err(|_| SaveFailure::CannotWrite)
}

/// Publish a synced snapshot all at once. The caller must sync the folder after the rename.
fn publish_file(path: &Path, text: impl AsRef<[u8]>, fresh: bool) -> Result<(), SaveFailure> {
    // Save As needs no cue stack first: the no-replace rename refuses anything already there.
    if !fresh
        && path
            .symlink_metadata()
            .is_ok_and(|info| !info.is_file() || info.permissions().readonly())
    {
        return Err(SaveFailure::CannotWrite);
    }
    let mut file = stage(path).map_err(|_| SaveFailure::CannotWrite)?;
    file.write_all(text.as_ref())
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
    Ok(())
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
