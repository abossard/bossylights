//! Record live (RECORD-LIVE): what the hands do while a song leads becomes a take of this song. With
//! PERFORM on, the master song leads ([`engine_core::State::leads`]).
//!
//! ```text
//! the front: what each press did, and when --> Told --+
//! RecordLive { on }, and its show -------------> Told --+--> Recorder --> View --> each picture
//! each picture: the Playheads, the cue stacks that run -+       |
//!                                                               +--> Record live goes off --> 1 edit for each song: its take
//! ```
//!
//! The tick thread does nothing for it. A press has its song time from the Playhead of the first
//! picture that has what the press did. A pass is one run of the Playhead forward: Pause, a jump, a
//! loop, reverse and another master song end it. Where a jump ends it, all that was on goes off in the
//! take ([`Pass::goes_on_at`]), and the next pass starts it again. While the people still hear the old
//! song of a mix, what he stops or releases ends in its pass too ([`Pass::let_go_later`]). The recorder
//! has the passes of each song up to the end of the recording, so each song plays its take of before. Then all passes of a song go into 1 new take
//! ([`cue_stacks::Show::with_passes`]), as 1 step of Undo. A quit ends the recording too: the takes go
//! straight into the show that the last save writes (QUIT-KEEPS-TAKE). New, Open and a copy end it too,
//! before the last save of the show that they leave.
//!
//! A pass in a file whose song the desk does not know yet waits, also after Record live goes off. The song
//! gets its take when the desk knows it. The show file has these passes too, so another show and a quit lose
//! none.
//!
//! While Record live is on, the show file gets the passes after each action and each half second
//! ([`crate::show::Kept::follow_recording`]). So a crash or a power cut keeps them up to that moment.

use crate::show::{Kept, Recording};
use crate::songs::is_mp3;
use crate::{Api, Edited, Picture, Turn, admit};
use beat_input::VirtualDj;
use cue_stacks::{Deed, Pass, Show};
use engine::{Arrived, Done, Hand, What};
use engine_core::{
    BLACKOUT, DeckFile, GROUP_MASTER, MASTER, NameChange, Play, Playhead, Refusal, Text,
};
use show_file::LateTake;
use std::collections::VecDeque;
use std::path::Path;
use std::sync::{Arc, Weak};
use std::time::{Duration, UNIX_EPOCH};
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::spawn_blocking;
use wire::{NotStored, OnDeck, Recorded};

/// A Playhead that is this far from its course jumped. A deck that follows its pitch stays nearer.
const JUMP: Duration = Duration::from_millis(250);

/// The show file gets the pass that runs again after this time with no action, so it has how long
/// the hand held the last ones. It is shorter than the time for which the window still shows
/// "saving…" after a save, so the window does not change back and forth.
const HELD: Duration = Duration::from_millis(500);

/// What the recorder hears, in the order in which it happened.
pub(crate) enum Told {
    /// Record live turns on or off in the show `show_id`. `answer` hears `Stale` when the recorder is
    /// in another show, and nothing changes.
    On {
        on: bool,
        show_id: u32,
        answer: oneshot::Sender<Result<(), Refusal>>,
    },
    Done(Vec<Done>),
    /// Another show opens.
    Leaves(Leaves),
}

/// The recording ends, and its takes go into the show that the desk leaves.
pub(crate) struct Leaves {
    /// Hears when the show has the takes.
    stored: oneshot::Sender<()>,
    /// Closes once the other show is open or refused. No take changes the show until then.
    decided: oneshot::Receiver<()>,
}

/// Record live as a picture shows it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct View {
    pub(crate) on: bool,
    /// Why the song does not play a pass, and the number of this pass. So the next pass with the same
    /// reason is another view, and each page drops the actions of the pass.
    pub(crate) refused: Option<(u32, Refusal)>,
    /// The actions that Record live has of the open song, each at its number.
    pub(crate) tail: Arc<[Recorded]>,
    /// The paths of the files with a pass whose song the desk does not know.
    pub(crate) waits: Arc<[Arc<str>]>,
}

/// The show as it is when Record live ends now. So a picture says from the first cue on that the song has
/// its own cues.
pub(crate) struct AsRecorded {
    pub(crate) show_id: u32,
    pub(crate) show: Arc<Show>,
    /// The show of the engine that `show` comes from.
    pub(crate) from: Weak<Show>,
    /// The songs that are other than in `from`.
    pub(crate) songs: Vec<[u8; 32]>,
}

/// Compared by identity, so that a frame does not compare 2 shows.
impl PartialEq for AsRecorded {
    fn eq(&self, other: &Self) -> bool {
        std::ptr::eq(self, other)
    }
}

/// The way to the recorder, and what it shows. Only [`keep`] changes the view.
pub(crate) struct RecordLive {
    told: mpsc::UnboundedSender<Told>,
    view: watch::Sender<View>,
    /// `None` while Record live has no action. Only [`follow`] changes it.
    as_recorded: watch::Sender<Option<Arc<AsRecorded>>>,
}

impl RecordLive {
    pub(crate) fn new() -> (Self, mpsc::UnboundedReceiver<Told>) {
        let (told, hears) = mpsc::unbounded_channel();
        let record_live = Self {
            told,
            view: watch::channel(View::default()).0,
            as_recorded: watch::channel(None).0,
        };
        (record_live, hears)
    }

    pub(crate) fn watch(&self) -> watch::Receiver<View> {
        self.view.subscribe()
    }

    pub(crate) fn watch_as_recorded(&self) -> watch::Receiver<Option<Arc<AsRecorded>>> {
        self.as_recorded.subscribe()
    }

    /// The recorder is gone only once the server stops.
    pub(crate) fn tell(&self, told: Told) {
        let _ = self.told.send(told);
    }

    /// Turns Record live `on` or off in the show `show_id`: `None` once the server stops.
    pub(crate) async fn turn(&self, on: bool, show_id: u32) -> Option<Result<(), Refusal>> {
        let (answer, hears) = oneshot::channel();
        self.tell(Told::On {
            on,
            show_id,
            answer,
        });
        hears.await.ok()
    }

    /// Puts what Record live has into the takes before another show opens. A later take waits until the
    /// caller drops what this gives.
    pub(crate) async fn leave(&self) -> oneshot::Sender<()> {
        let (stored, hears) = oneshot::channel();
        let (decides, decided) = oneshot::channel();
        self.tell(Told::Leaves(Leaves { stored, decided }));
        // A recorder that stopped has no recording.
        let _ = hears.await;
        decides
    }
}

/// Which song a pass is in. The desk can know the file on the deck before its song.
#[derive(Clone, Copy)]
struct InSong {
    song: Option<[u8; 32]>,
    file: Option<DeckFile>,
}

impl InSong {
    /// `None` while `playhead` has no song.
    fn of(playhead: Playhead) -> Option<Self> {
        let (song, file) = (playhead.song(), playhead.file());
        (song.is_some() || file.is_some()).then_some(Self { song, file })
    }

    fn is(self, other: Self) -> bool {
        match (self.song, other.song) {
            (Some(song), Some(other)) => song == other,
            _ => self.file.is_some() && self.file == other.file,
        }
    }
}

/// A pass and its song.
#[derive(Clone)]
struct Run {
    of: InSong,
    pass: Pass,
}

/// The passes of a song that ended, in the order of the recording.
struct SongPasses {
    song: [u8; 32],
    passes: Vec<Pass>,
}

/// The passes of `runs` for each song, and those whose song the desk does not know. All keep their order.
fn by_song(runs: impl IntoIterator<Item = Run>) -> (Vec<SongPasses>, Vec<Run>) {
    let (mut songs, mut waits) = (Vec::<SongPasses>::new(), Vec::new());
    for run in runs {
        let Some(song) = run.of.song else {
            waits.push(run);
            continue;
        };
        match songs.iter_mut().find(|of| of.song == song) {
            Some(of) => of.passes.push(run.pass),
            None => songs.push(SongPasses {
                song,
                passes: vec![run.pass],
            }),
        }
    }
    (songs, waits)
}

/// The Playhead of `song` on a side of the crossfader whose deck the people hear.
fn heard(picture: &Picture, song: InSong) -> Option<Playhead> {
    let sides = picture.snapshot.performance().sides().iter();
    sides
        .copied()
        .find(|side| side.is_heard() && InSong::of(*side).is_some_and(|of| of.is(song)))
}

/// The song time on the course of a Playhead at an engine time.
#[derive(Clone, Copy)]
struct Seen {
    playhead: Playhead,
    now: Duration,
}

impl Seen {
    /// The song that takes the presses in `picture`, after `last`.
    fn of(picture: &Picture, last: Option<Self>) -> Self {
        let now = picture.snapshot.now();
        let playhead = picture.snapshot.performance().of_presses();
        let last = last.filter(|last| last.is_in_song_of(playhead));
        Self {
            playhead: playhead.not_back(last.map_or(Duration::ZERO, Self::place), now),
            now,
        }
    }

    fn is_in_song_of(self, playhead: Playhead) -> bool {
        InSong::of(self.playhead)
            .zip(InSong::of(playhead))
            .is_some_and(|(of, next)| of.is(next))
    }

    fn place(self) -> Duration {
        self.playhead.at(self.now)
    }

    /// Whether the same song ran on from here to `next` with no jump, no loop, no hold and not in
    /// reverse. The player of the desk has no loop: its Playhead follows the sound, so it can go a little
    /// back and still run on. A song that stops or starts at 1 place while it takes presses runs on too, and
    /// it can do so at each time between here and `next`.
    fn runs_on_to(self, next: Self) -> bool {
        let both = [self, next];
        let stands = !both.iter().all(|seen| seen.playhead.runs_forward());
        let back = if next.playhead.perform() && !stands {
            Duration::ZERO
        } else {
            JUMP
        };
        let expected = self.playhead.at(next.now);
        let ran = both.map(|Self { playhead, .. }| {
            (playhead.at(next.now)).saturating_sub(playhead.at(self.now))
        });
        let latest = self.place() + ran.into_iter().max().unwrap_or_default();
        let same = self.is_in_song_of(next.playhead);
        // with PERFORM on, only the deck sets the place
        let on_decks = both.iter().all(|seen| seen.playhead.perform());
        next.playhead.takes_presses()
            && same
            && (on_decks || self.playhead.placed() == next.playhead.placed())
            && self.place() <= next.place() + back
            && if stands {
                next.place() <= latest + JUMP
            } else {
                expected.abs_diff(next.place()) <= JUMP
            }
    }
}

/// The way of a song since it last started, jumped or went round a loop.
struct Way {
    /// Its place at the last picture.
    last: Seen,
    /// Each course that it had, with the engine time from which it had it.
    courses: Vec<Seen>,
}

impl Way {
    /// The engine time `at`, or the start of the way when it is before that.
    fn from(&self, at: Duration) -> Duration {
        (self.courses.first()).map_or(at, |first| at.max(first.now))
    }

    /// The song time at the engine time `at`, and not before the start of the way.
    fn place(&self, at: Duration) -> Duration {
        let at = self.from(at);
        let next = self.courses.partition_point(|course| course.now <= at);
        let course = next.checked_sub(1).and_then(|now| self.courses.get(now));
        course.unwrap_or(&self.last).playhead.at(at)
    }
}

/// The ways of the songs that take presses or run now: so what the operator has on starts in the next master
/// song at the place where he pressed it.
#[derive(Default)]
struct Ways(Vec<Way>);

impl Ways {
    /// Takes the Playheads of `picture`, in which `leads` takes the presses. One that starts or jumps does
    /// so at the engine time `from`.
    fn follow(&mut self, picture: &Picture, leads: Playhead, from: Duration) {
        let state = picture.snapshot.performance();
        let sides = state.sides().iter().copied();
        let other = |side: &Playhead| {
            InSong::of(*side)
                .is_some_and(|side| InSong::of(leads).is_none_or(|leads| !side.is(leads)))
        };
        let sides = sides.filter(|side| leads.perform() && side.runs_forward() && other(side));
        let now = picture.snapshot.now();
        let mut before = std::mem::take(&mut self.0);
        for playhead in sides.chain([leads]) {
            if !playhead.takes_presses() || InSong::of(playhead).is_none() {
                continue;
            }
            let seen = Seen { playhead, now };
            let same = before.iter().position(|way| way.last.runs_on_to(seen));
            let mut way = same.map_or_else(
                || Way {
                    last: seen,
                    courses: vec![Seen {
                        playhead,
                        now: from,
                    }],
                },
                |at| before.swap_remove(at),
            );
            if way.last.playhead != playhead {
                way.courses.push(seen);
            }
            way.last = seen;
            self.0.push(way);
        }
    }

    fn of(&self, song: InSong) -> Option<&Way> {
        (self.0.iter()).find(|way| InSong::of(way.last.playhead).is_some_and(|of| of.is(song)))
    }
}

/// What the presses and the pictures came to so far. It changes nothing outside itself.
#[derive(Default)]
struct Recorder {
    on: bool,
    run: Option<Run>,
    /// The passes of this use of Record live that ended, in the order of the recording.
    ended: Vec<Run>,
    /// The passes of the uses before it whose song the desk does not know yet.
    waits: Vec<Run>,
    /// The song of the pass that ended last.
    before: Option<InSong>,
    /// The passes in `ended` that another master song ended and whose song the people still hear.
    left: Vec<usize>,
    /// All that the operator did since Record live went on, in engine time.
    hand: Pass,
    ways: Ways,
    /// The actions of the open song, made again when they change.
    tail: Arc<[Recorded]>,
    /// How often what it has changed.
    changes: u32,
    /// The song that was open at the last picture.
    open: Option<[u8; 32]>,
    /// The picture before.
    last: Option<Seen>,
    /// What no picture has yet.
    waiting: VecDeque<Done>,
}

impl Recorder {
    /// Takes the newest picture, and that Record live `turns` on or off. Gives all that it recorded when
    /// Record live goes off. `show` is the show of now.
    fn hear(&mut self, turns: Option<bool>, picture: &Picture, show: &Show) -> Vec<SongPasses> {
        let mut changed = self.see(picture);
        let mut ended = Vec::new();
        match turns {
            Some(true) if !self.on => {
                self.on = true;
                self.hand = Pass::default();
                self.ways = Ways::default();
                // the song can run already
                changed |= self.see(picture);
            }
            Some(false) if self.on => {
                ended = self.stop_at(None);
                self.on = false;
                changed = true;
            }
            _ => {}
        }
        if changed {
            self.tail = self.recorded(show);
            self.changes = self.changes.wrapping_add(1);
        }
        ended
    }

    /// The files with a pass whose song the desk does not know.
    fn files(&self) -> Vec<DeckFile> {
        let runs = self.waits.iter().chain(&self.ended).chain(&self.run);
        let unknown = runs.filter(|run| run.of.song.is_none());
        let mut files: Vec<DeckFile> = Vec::new();
        for file in unknown.filter_map(|run| run.of.file) {
            if !files.contains(&file) {
                files.push(file);
            }
        }
        files
    }

    /// The desk knows now that `file` has `song`. Gives what waited for it since Record live went off.
    fn known(&mut self, file: DeckFile, song: [u8; 32], show: &Show) -> Vec<SongPasses> {
        let runs = (self.waits.iter_mut())
            .chain(&mut self.ended)
            .chain(&mut self.run);
        for run in runs.filter(|run| run.of.file == Some(file)) {
            run.of.song.get_or_insert(song);
        }
        let (songs, waits) = by_song(std::mem::take(&mut self.waits));
        self.waits = waits;
        self.tail = self.recorded(show);
        self.changes = self.changes.wrapping_add(1);
        songs
    }

    /// The desk reads no song from `file`: nothing waits for it.
    fn forget(&mut self, file: DeckFile) {
        self.waits.retain(|run| run.of.file != Some(file));
        self.changes = self.changes.wrapping_add(1);
    }

    /// Takes `picture`: whether the actions of the open song can be other than before.
    fn see(&mut self, picture: &Picture) -> bool {
        let seen = Seen::of(picture, self.last);
        let last = self.last.replace(seen).unwrap_or(seen);
        let applied = picture.snapshot.applied();
        let has = (self.waiting).partition_point(|done| done.sent <= applied);
        let done: Vec<Done> = self.waiting.drain(..has).collect();
        let breaks = !last.runs_on_to(seen);
        let moved = (done.iter()).rposition(|done| breaks && matches!(done.what, What::Moved));
        // what happened up to the last move has its place on the course before it
        let (before, after) = done.split_at(moved.map_or(0, |at| at + 1));
        let had = self.run.is_some();
        self.on_course(last, before, picture);
        if breaks {
            let ended = self.ended.len();
            self.end(last.place());
            if self.ended.len() > ended && !last.is_in_song_of(seen.playhead) {
                self.left.push(ended);
            }
        }
        // a song that the people heard no more, or that is the master song again, keeps its look
        self.left.retain(|&pass| {
            (self.ended.get(pass)).is_some_and(|run| {
                heard(picture, run.of).is_some()
                    && InSong::of(seen.playhead).is_none_or(|leads| !leads.is(run.of))
            })
        });
        let from = before.last().map_or(seen.now, |moved| moved.at);
        self.ways.follow(picture, seen.playhead, from);
        let starts = self.on && self.run.is_none();
        if starts {
            self.start(from, seen.playhead, after, picture);
        }
        for done in after {
            self.press(seen.playhead.at(done.at), done, picture);
        }
        let open = picture.snapshot.performance().playhead().song();
        let opens = std::mem::replace(&mut self.open, open) != open;
        opens || !done.is_empty() || breaks && had || starts && self.run.is_some()
    }

    /// `done` has its place on the course of `last`. A move ends the pass.
    fn on_course(&mut self, last: Seen, done: &[Done], picture: &Picture) {
        for done in done {
            let at = last.playhead.at(done.at);
            match done.what {
                What::Did(_) => self.press(at, done, picture),
                What::Moved => self.end(at),
            }
        }
    }

    /// The engine stops or leaves the show at the engine time `now`: gives all that it recorded. What no
    /// picture has yet has its place on the course of the last one.
    fn stop(&mut self, now: Duration, picture: &Picture) -> Vec<SongPasses> {
        if let Some(last) = self.last {
            let waiting = std::mem::take(&mut self.waiting);
            self.on_course(last, &Vec::from(waiting), picture);
        }
        self.tail = Arc::default();
        self.stop_at(Some(now))
    }

    /// The recording ends at the engine time `now`, or at the last picture.
    fn stop_at(&mut self, now: Option<Duration>) -> Vec<SongPasses> {
        if let Some(last) = self.last {
            self.end(last.playhead.at(now.unwrap_or(last.now)));
        }
        self.left.clear();
        let (songs, waits) = by_song(std::mem::take(&mut self.ended));
        self.waits.extend(waits);
        songs
    }

    /// A pass starts at the engine time `from`: each cue stack that runs is on from the place where the
    /// operator started it, with the level of its fader and its cues, and so is what he has in the
    /// programmer. What `after` changes comes after the start.
    fn start(&mut self, from: Duration, playhead: Playhead, after: &[Done], picture: &Picture) {
        let Some((of, way)) = InSong::of(playhead).and_then(|of| Some((of, self.ways.of(of)?)))
        else {
            return;
        };
        let new = |stack: u16, play: &Play| {
            after.iter().any(|done| {
                let on = matches!(done.what, What::Did(Deed::On { stack: number, .. }) if number == stack);
                let level =
                    matches!(done.what, What::Did(Deed::Level { stack: number, .. }) if number == stack);
                // a fader can start it too
                on || level && play.begun > from
            })
        };
        let mut plays: Vec<_> = (picture.snapshot.active_plays())
            .filter(|play| play.state.plays())
            .filter_map(|play| Some((play.stack()?, play)))
            .filter(|(stack, play)| !new(*stack, play))
            .collect();
        plays.sort_unstable_by_key(|(_, play)| play.order);
        let on = plays.iter().map(|&(stack, play)| {
            let at = way.from(play.begun).min(from);
            let age = at.saturating_sub(play.begun);
            (stack, name_of(picture, stack), way.place(at), age)
        });
        let mut pass = Pass::starting(way.place(from), on)
            .in_song((of.song).and_then(|song| picture.phases_of(&song).cloned()))
            .recorded_at(
                UNIX_EPOCH
                    .elapsed()
                    .ok()
                    .and_then(|since| u64::try_from(since.as_millis()).ok()),
            )
            .with_masters(masters_of(picture))
            .with_hand(&self.hand, from, |at| way.place(at.min(from)));
        for (stack, play) in plays {
            let (level, cues) = (play.level, play.active.cues);
            let shows = Deed::Shows { stack, level, cues };
            pass.press(way.place(from), shows, |stack| name_of(picture, stack));
        }
        if self.before.is_some_and(|before| before.is(of))
            && let Some(before) = self.ended.iter_mut().rfind(|run| run.of.is(of))
        {
            before.pass.goes_on_at(way.place(from));
        }
        self.run = Some(Run { of, pass });
    }

    /// The operator did `done`, at the song time `at` of the song that leads. A new name goes into each
    /// pass.
    fn press(&mut self, at: Duration, done: &Done, picture: &Picture) {
        let What::Did(deed) = &done.what else {
            return;
        };
        if let Deed::Named(change) = deed {
            return self.rename(*change);
        }
        if !self.on {
            return;
        }
        let name = |stack| name_of(picture, stack);
        self.hand.press(done.at, deed.clone(), name);
        if let Some(run) = &mut self.run {
            run.pass.press(at, deed.clone(), name);
        }
        for &pass in &self.left {
            if let Some(run) = self.ended.get_mut(pass)
                && let Some(side) = heard(picture, run.of)
            {
                run.pass.let_go_later(side.at(done.at), deed, name);
            }
        }
    }

    fn rename(&mut self, change: NameChange) {
        let runs = (self.waits.iter_mut())
            .chain(&mut self.ended)
            .chain(&mut self.run);
        for pass in runs.map(|run| &mut run.pass).chain([&mut self.hand]) {
            pass.rename(change);
        }
    }

    /// The pass that runs ends at the song time `at`.
    fn end(&mut self, at: Duration) {
        let Some(mut run) = self.run.take() else {
            return;
        };
        self.before = Some(run.of);
        run.pass.end(at);
        if run.pass.counts() {
            self.ended.push(run);
        }
    }

    /// The passes of this use of Record live up to now, the one that runs as `now` gives it.
    fn passes(&self, now: impl Fn(&Pass, Duration) -> Pass) -> impl Iterator<Item = Run> {
        let run = self.run.iter().zip(self.last).map(move |(run, last)| Run {
            of: run.of,
            pass: now(&run.pass, last.place()),
        });
        self.ended.iter().cloned().chain(run)
    }

    /// All that it has of the songs that the desk knows, as if Record live went off now, and all that waits
    /// for its song then.
    fn so_far(&self, show: &Show) -> (Vec<Recording>, Vec<Run>) {
        let passes = self.passes(|pass, at| {
            let mut pass = pass.clone();
            pass.end(at);
            pass
        });
        let (mut songs, waits) = by_song(self.waits.iter().cloned().chain(passes));
        songs.retain(|of| !show.actions_of(&of.passes).is_empty());
        let songs = (songs.into_iter())
            .zip(show.free_takes())
            .map(|(SongPasses { song, passes }, take)| Recording { song, take, passes })
            .collect();
        (songs, waits)
    }

    fn recorded(&self, show: &Show) -> Arc<[Recorded]> {
        let of_open = |run: &Run| run.of.song.is_some() && run.of.song == self.open;
        let runs = self.passes(Pass::so_far).filter(of_open);
        let passes: Vec<Pass> = runs.map(|run| run.pass).collect();
        let actions = show.actions_of(&passes);
        (0..)
            .zip(actions)
            .map(|(number, (thing, action))| Recorded {
                number,
                thing,
                at: action.at,
                did: action.did,
            })
            .collect()
    }
}

/// Why Record live stores no press into the song that plays in `picture`. `None` while it takes presses, also
/// while the desk does not know the song of the file yet.
pub(crate) fn not_stored(picture: &Picture) -> Option<NotStored> {
    let leads = picture.snapshot.performance().of_presses();
    if leads.song().is_some() && leads.takes_presses() {
        return None;
    }
    Some(if leads.perform() {
        let deck = leads.followed().map(|deck| deck.number);
        match deck.and_then(|deck| picture.finds.on_deck(deck)) {
            Some(OnDeck::Unread) => NotStored::Unread,
            Some(OnDeck::NotMp3) => NotStored::NotMp3,
            _ if leads.takes_presses() && leads.file().is_some() => return None,
            _ => NotStored::NoDeck,
        }
    } else if leads.song().is_some() {
        NotStored::Holds
    } else {
        NotStored::NoSong
    })
}

/// The masters, and Blackout when it is on, as the hand has them in `picture`. A master that the
/// take gives its level already is not in it.
fn masters_of(picture: &Picture) -> Vec<Deed> {
    let state = picture.snapshot.performance();
    let hand = |slot: usize| state.take_level(slot).is_none();
    let grand = hand(MASTER).then_some(Deed::Master {
        level: state.master,
    });
    let blackout = (state.blackout && hand(BLACKOUT)).then_some(Deed::Blackout { on: true });
    let groups = picture.patch.group_masters(state.group_masters());
    let groups = (GROUP_MASTER..).zip(groups).filter_map(|(slot, master)| {
        let group = Text::new(master.group).filter(|_| hand(slot))?;
        let level = master.level;
        Some(Deed::GroupMaster { group, level })
    });
    grand.into_iter().chain(blackout).chain(groups).collect()
}

/// The name of the cue stack `stack` in `picture`.
pub(crate) fn name_of(picture: &Picture, stack: u16) -> Text {
    (picture.cues.iter())
        .find(|saved| saved.stack == stack)
        .map_or_else(Text::default, |saved| saved.name)
}

/// What the recorder hears, and what it did not take yet.
struct Hears {
    told: mpsc::UnboundedReceiver<Told>,
    /// What came while a pass went into its take: it is before all of `told`.
    later: VecDeque<Told>,
}

impl Hears {
    async fn next(&mut self) -> Option<Told> {
        match self.later.pop_front() {
            None => self.told.recv().await,
            told => told,
        }
    }

    fn now(&mut self) -> Option<Told> {
        self.later.pop_front().or_else(|| self.told.try_recv().ok())
    }

    /// The new names in all that came up to now. The recorder still takes each of them.
    fn names(&mut self) -> impl Iterator<Item = NameChange> {
        while let Ok(told) = self.told.try_recv() {
            self.later.push_back(told);
        }
        (self.later.iter())
            .filter_map(|told| match told {
                Told::Done(done) => Some(done),
                Told::On { .. } | Told::Leaves(_) => None,
            })
            .flatten()
            .filter_map(name_in)
    }
}

/// The new name that `done` gave.
const fn name_in(done: &Done) -> Option<NameChange> {
    match done.what {
        What::Did(Deed::Named(change)) => Some(change),
        What::Did(_) | What::Moved => None,
    }
}

/// How the recordings go into the show and into its file.
struct Takes {
    /// The recorder's own hand, so that its steps of Undo join no other.
    hand: Hand,
    /// The number of the step of Undo: each song has its own.
    step: u32,
    /// While another show opens: the next take waits for this.
    leaving: Option<oneshot::Receiver<()>>,
    /// [`Recorder::changes`] of what the show file has, and the engine time of that. `None` while it has
    /// nothing of a recording.
    written: Option<(u32, Duration)>,
    /// What [`follow`] makes the newest [`AsRecorded`] from.
    as_recorded: watch::Sender<Kept>,
    /// The [`Recorder::changes`] and the show of it.
    recorded: Option<(u32, Weak<Show>)>,
}

impl Takes {
    /// Asks for a new [`AsRecorded`] after a new action or a change of the show, not while a control is
    /// held.
    fn ask_as_recorded(&mut self, api: &Api, changes: u32) {
        let kept = api.patch.borrow();
        let from = Arc::downgrade(&kept.shared_show());
        let is_old =
            (self.recorded.as_ref()).is_none_or(|(was, of)| *was != changes || !of.ptr_eq(&from));
        if is_old {
            self.recorded = Some((changes, from));
            self.as_recorded.send_replace(kept.clone());
        }
    }

    /// Whether another show opens now.
    fn leaves(&mut self) -> bool {
        use oneshot::error::TryRecvError::Empty;
        let undecided = |decided: &mut oneshot::Receiver<()>| decided.try_recv() == Err(Empty);
        let leaves = self.leaving.as_mut().is_some_and(undecided);
        if !leaves {
            self.leaving = None;
        }
        leaves
    }

    /// The show file gets what `recorder` has up to now, and `ended`, which goes into the show next.
    fn write(&mut self, api: &Api, recorder: &Recorder, ended: &[SongPasses], show_id: u32) {
        if self.leaves() {
            return;
        }
        let Some(now) = recorder.last.map(|seen| seen.now) else {
            return;
        };
        let written = self.written.filter(|(changes, at)| {
            let rests = recorder.run.is_none() || now.saturating_sub(*at) < HELD;
            *changes == recorder.changes && rests && ended.is_empty()
        });
        let records = recorder.run.is_some()
            || !recorder.ended.is_empty()
            || !recorder.waits.is_empty()
            || !ended.is_empty();
        if written.is_some() && records || !records && self.written.is_none() {
            return;
        }
        self.written = records.then_some((recorder.changes, now));
        api.change_kept(|kept| {
            let ended = (ended.iter().zip(kept.show().free_takes())).map(|(of, take)| Recording {
                song: of.song,
                take,
                passes: of.passes.clone(),
            });
            let mut recordings: Vec<Recording> = ended.collect();
            let (now, waits) = recorder.so_far(kept.show());
            if recordings.is_empty() {
                recordings = now;
            }
            kept.follow_recording(show_id, recordings, late_takes(&api.virtualdj, waits))
        });
    }
}

/// The passes of `runs` for each file, as the show file has them.
fn late_takes(virtualdj: &VirtualDj, runs: Vec<Run>) -> Vec<LateTake> {
    let mut takes: Vec<LateTake> = Vec::new();
    for Run { of, pass } in runs {
        let Some((path, _)) = of.file.and_then(|file| virtualdj.file(file)) else {
            continue;
        };
        match takes.iter_mut().find(|take| *take.file == *path) {
            Some(take) => take.passes.push(pass),
            None => takes.push(LateTake {
                file: path.to_string(),
                passes: vec![pass],
            }),
        }
    }
    takes
}

/// The runs of the show `show_id` whose song the desk did not know when the show file was written.
fn runs_of(api: &Api, show_id: u32) -> Vec<Run> {
    let kept = api.patch.borrow();
    let takes = kept.late_takes(show_id).iter();
    let runs = takes.flat_map(|LateTake { file, passes }| {
        let file = Some(api.virtualdj.number(file));
        let of = InSong { song: None, file };
        passes.iter().map(move |pass| Run {
            of,
            pass: pass.clone(),
        })
    });
    runs.collect()
}

/// Makes the newest [`AsRecorded`] on a thread of its own until [`keep`] ends, so no press waits for it. What
/// comes meanwhile counts 1 time.
async fn follow(api: Arc<Api>, mut asked: watch::Receiver<Kept>) {
    while asked.changed().await.is_ok() {
        let kept = asked.borrow_and_update().clone();
        let made = spawn_blocking(move || kept.as_recorded().map(Arc::new)).await;
        let now = made.ok().flatten();
        (api.record_live.as_recorded).send_if_modified(|last| {
            let changed = *last != now;
            *last = now;
            changed
        });
    }
}

/// Records until the engine stops. The recording then ends there, and is in its takes when this returns.
pub(crate) async fn keep(api: Arc<Api>, told: mpsc::UnboundedReceiver<Told>) {
    let later = VecDeque::new();
    let mut hears = Hears { told, later };
    let mut life = api.life.subscribe();
    let mut pictures = api.pictures.clone();
    let mut show_id = pictures.borrow().show_id;
    let mut recorder = Recorder {
        waits: runs_of(&api, show_id),
        ..Recorder::default()
    };
    let (as_recorded, asked) = watch::channel(api.patch.borrow().clone());
    tokio::spawn(follow(Arc::clone(&api), asked));
    let mut takes = Takes {
        hand: api.hand().await,
        step: 0,
        leaving: None,
        written: None,
        as_recorded,
        recorded: None,
    };
    let mut stops = false;
    loop {
        let told = if stops {
            hears.now()
        } else {
            tokio::select! {
                biased;
                _ = life.wait_for(|life| life.ending()) => {
                    stops = true;
                    continue;
                }
                told = hears.next() => told,
                changed = pictures.changed() => {
                    stops = changed.is_err();
                    None
                }
            }
        };
        // Each act before the stop is in the channel already.
        let last = stops && told.is_none();
        let picture = Arc::clone(&pictures.borrow_and_update());
        if picture.show_id != show_id {
            show_id = picture.show_id;
            recorder = Recorder {
                waits: runs_of(&api, show_id),
                ..Recorder::default()
            };
            takes.written = None;
            api.record_live.view.send_replace(View::default());
        }
        let was = recorder.on;
        let (mut turns, mut answers, mut leaves) = (None, None, None);
        match told {
            Some(Told::On {
                on,
                show_id: of,
                answer,
            }) => {
                let turned = if of == show_id {
                    turns = Some(on);
                    Ok(())
                } else {
                    Err(Refusal::Stale)
                };
                answers = Some((answer, turned));
            }
            Some(Told::Done(done)) => recorder.waiting.extend(done),
            Some(Told::Leaves(left)) => leaves = Some(left),
            None => {}
        }
        let show = api.patch.borrow().shared_show();
        let mut ended = recorder.hear(turns, &picture, &show);
        if last || leaves.is_some() {
            ended.extend(recorder.stop(api.waits.now(), &picture));
        }
        let mut waits = Vec::new();
        for file in recorder.files() {
            match api.virtualdj.file(file) {
                Some((_, Some(song))) => ended.extend(recorder.known(file, song, &show)),
                Some((path, None)) if is_mp3(Path::new(&*path)) => waits.push(path),
                Some((_, None)) | None => recorder.forget(file),
            }
        }
        ended.retain(|of| !show.actions_of(&of.passes).is_empty());
        let (on, tail) = (recorder.on, Arc::clone(&recorder.tail));
        // before the view, so no client sees an action while the show counts as saved
        takes.write(&api, &recorder, &ended, show_id);
        takes.ask_as_recorded(&api, recorder.changes);
        api.record_live.view.send_if_modified(|view| {
            let refused = view.refused.filter(|_| was || !on);
            let waits = waits.into();
            let next = View {
                on,
                refused,
                tail,
                waits,
            };
            let changed = *view != next;
            *view = next;
            changed
        });
        if let Some((answer, turned)) = answers {
            let _ = answer.send(turned);
        }
        while !ended.is_empty() {
            let of = ended.remove(0);
            let mut names = || {
                let waiting = recorder.waiting.iter().filter_map(name_in);
                waiting.chain(hears.names()).collect()
            };
            takes.step = takes.step.wrapping_add(1);
            let refused = store(&api, &mut takes, &mut pictures, show_id, &of, &mut names).await;
            let refused = refused.map(|reason| (takes.step, reason));
            (api.record_live.view)
                .send_if_modified(|view| std::mem::replace(&mut view.refused, refused) != refused);
            takes.write(&api, &recorder, &ended, show_id);
        }
        if let Some(Leaves { stored, decided }) = leaves {
            takes.leaving = Some(decided);
            let _ = stored.send(());
        }
        if last {
            return;
        }
    }
}

/// Puts all that Record live has `of` a song into a new take, as 1 step of Undo. Gives the reason when the
/// song cannot play it: then the take is in the show and does not play. `names` gives the new names since
/// the end of the recording, so the take has the names of the show that it goes into.
async fn store(
    api: &Api,
    takes: &mut Takes,
    pictures: &mut watch::Receiver<Arc<Picture>>,
    show_id: u32,
    of: &SongPasses,
    names: &mut (dyn FnMut() -> Vec<NameChange> + Send),
) -> Option<Refusal> {
    if let Some(decided) = takes.leaving.take() {
        let _ = decided.await;
    }
    let song = of.song;
    let mut life = api.life.subscribe();
    let mut refused = None;
    loop {
        let mut passes = of.passes.clone();
        let base = {
            let front = api.turn(Turn::Edit).await;
            if front.publisher.show_id != show_id {
                return refused;
            }
            // each change of the show before this turn is told already
            for change in names() {
                passes.iter_mut().for_each(|pass| pass.rename(change));
            }
            if !api.running() {
                // The front admits nothing more, so the passes go straight to the last save.
                api.change_kept(|kept| {
                    let Some(take) = kept.show().free_takes().next() else {
                        return false;
                    };
                    while let Err(reason) = kept.record(song, take, &passes, refused.is_none()) {
                        if refused.replace(reason).is_some() {
                            return false;
                        }
                    }
                    true
                });
                return refused;
            }
            front.publisher.sender.base()
        };
        let take = base.show().free_takes().next()?;
        let songs = api.patch.borrow().songs();
        let title =
            (songs.iter().find(|of| of.hash == song)).map_or(String::new(), |of| of.title.clone());
        let plays = refused.is_none();
        let by = (takes.hand, Some(takes.step));
        let arrived = Arrived {
            at: api.waits.now(),
            from: None,
            ago: None,
        };
        let stored = admit(api, base, by, arrived, show_id, move |base| {
            Ok(base.prepare_take(song, take, &passes, plays, &title))
        })
        .await;
        match stored {
            Edited::Begun(_) | Edited::Failed => return refused,
            // the engine stops, or another edit came first
            Edited::Stopped | Edited::Refused(Refusal::Stale) => {}
            Edited::Refused(reason) if plays => refused = Some(reason),
            // no room in this frame: a take is never lost
            Edited::Refused(_) => {
                tokio::select! {
                    _ = life.wait_for(|life| life.ending()) => {}
                    changed = pictures.changed() => if changed.is_err() { return refused },
                }
            }
        }
    }
}
