//! The mirror of the decks of VirtualDJ (VDJ-DECKS), and the deck that the Playhead follows
//! (SONG-FOLLOW).
//!
//! ```text
//! the bytes of a connection --> Reports::take --> Line::show --> the decks --> VirtualDj --> each picture
//!                                                 the song time of each deck, `track.rs` --\
//!                               the open song, and the song at the path of each deck -------> `followed` --> the tick
//! the show, the operator ---------------------------> VirtualDj::report_every --> the link subscribes
//! ```
//!
//! [`Reports`] keeps what VirtualDJ said last, and gives the decks as the desk shows them. The
//! handle [`VirtualDj`] is the one place that the connection and the desk share. It tells the
//! tick each change through a ring, so the tick takes no lock.

use crate::track::Track;
use engine_core::{BeatGrid, Follow, Followed, Heard, ReportPeriod};
use measure::{Summary, Times};
use os2l::{DeckReport, Report};
use rtrb::Producer;
use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

/// The decks and the crossfader of VirtualDJ. A value that did not come is `None`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Mixer {
    /// From 0, all the way to deck 1, to 1.
    pub crossfader: Option<f64>,
    /// From deck 1.
    pub decks: Vec<Deck>,
}

/// One deck. A deck with no song keeps the values of its last song.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Deck {
    pub loaded: bool,
    pub playing: bool,
    pub master: bool,
    pub song: DeckSong,
    /// The tempo in beats a minute, with the pitch in it.
    pub bpm: Option<f64>,
    /// The speed in percent: 100 is the speed of the song file.
    pub pitch: Option<f64>,
    /// The place of the first beat in the song, in ms.
    pub first_beat: Option<f64>,
    /// The place in the song, in ms at the speed of the song file.
    pub elapsed: Option<f64>,
    /// The time to the end of the song, in ms at the pitch.
    pub remains: Option<f64>,
    /// The place in the song in beats, from its first beat.
    pub beat: Option<f64>,
    pub motion: Motion,
}

/// How a deck moves through its song, other than by its pitch.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Motion {
    /// Whether the deck plays in a loop.
    pub looping: bool,
    /// The start of the loop in the song, in ms.
    pub loop_in: Option<f64>,
    /// The end of the loop in the song, in ms.
    pub loop_out: Option<f64>,
    /// Whether the deck plays back.
    pub reverse: bool,
    /// Whether a hand touches the jog wheel.
    pub touched: bool,
}

impl Motion {
    /// The start and the end of the loop that the deck plays in, in ns of the song.
    pub(crate) fn wraps(self) -> Option<(i64, i64)> {
        let nanos = |ms: f64| (ms * 1e6).round() as i64;
        let ends = self.loop_in.zip(self.loop_out).filter(|_| self.looping);
        ends.map(|(start, end)| (nanos(start), nanos(end)))
    }
}

/// The song of a deck.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct DeckSong {
    /// The path of the file on the computer of VirtualDJ.
    pub path: Option<Arc<str>>,
    pub title: Option<Arc<str>>,
    pub artist: Option<Arc<str>>,
    /// In seconds.
    pub length: Option<f64>,
}

impl Deck {
    fn take(&mut self, said: DeckReport<'_>) {
        match said {
            DeckReport::Path(path) => self.song.path = Some(path.into()),
            DeckReport::Title(title) => self.song.title = Some(title.into()),
            DeckReport::Artist(artist) => self.song.artist = Some(artist.into()),
            DeckReport::Length(length) => self.song.length = Some(length),
            DeckReport::Bpm(bpm) => self.bpm = Some(bpm),
            DeckReport::Pitch(pitch) => self.pitch = Some(pitch),
            DeckReport::FirstBeat(first_beat) => self.first_beat = Some(first_beat),
            DeckReport::Elapsed(elapsed) => self.elapsed = Some(elapsed),
            DeckReport::Remains(remains) => self.remains = Some(remains),
            DeckReport::Beat(beat) => self.beat = Some(beat),
            DeckReport::Playing(playing) => self.playing = playing,
            DeckReport::Loaded(loaded) => self.loaded = loaded,
            DeckReport::Master(master) => self.master = master,
            DeckReport::Looping(looping) => self.motion.looping = looping,
            DeckReport::LoopIn(ms) => self.motion.loop_in = Some(ms),
            DeckReport::LoopOut(ms) => self.motion.loop_out = Some(ms),
            DeckReport::Reverse(reverse) => self.motion.reverse = reverse,
            DeckReport::Touched(touched) => self.motion.touched = touched,
        }
    }

    /// The beat grid of the song file of the deck: bar 1 is at the first beat, and the period is
    /// the one at the speed of the file, so without the pitch that `bpm` has in it. `None` while
    /// the deck has no song, without one of the values, and with a BPM or a pitch of 0.
    pub fn grid(&self) -> Option<BeatGrid> {
        let round = |ms: f64| (ms * 1000.0).round() / 1000.0;
        let grid = BeatGrid {
            bar_1_ms: round(self.first_beat?),
            period_ms: round(60_000.0 * (self.pitch? / 100.0) / self.bpm?),
        };
        (self.loaded && grid.period_ms.is_finite() && grid.period_ms > 0.0).then_some(grid)
    }

    /// Whether the deck has a song. An eject empties the path first, and `loaded` goes off
    /// later. VirtualDJ can also load the last song again without its path.
    fn has_song(&self) -> bool {
        self.loaded && self.song.path.as_deref() != Some("")
    }
}

/// The deck that the desk shows after `last`, when VirtualDJ said `said`. After an eject
/// VirtualDJ sends 120 BPM and the title "Drag a song on this deck to load it", so a deck with
/// no song keeps the values of `last`.
fn shown(last: &Deck, said: &Deck) -> Deck {
    if said.has_song() {
        return said.clone();
    }
    Deck {
        loaded: false,
        playing: false,
        master: said.master,
        ..last.clone()
    }
}

/// The reports of one connection.
#[derive(Default)]
pub(crate) struct Reports {
    /// How many decks VirtualDJ has.
    count: Option<u8>,
    crossfader: Option<f64>,
    /// What VirtualDJ said last about each deck, from deck 1.
    said: Vec<Deck>,
    /// The decks as the desk showed them last.
    shown: Vec<Deck>,
    /// The last song time that each deck told since [`Reports::timed`], in ms.
    timed: Vec<Option<f64>>,
}

impl Reports {
    pub(crate) fn take(&mut self, report: Report<'_>) {
        match report {
            Report::Decks(count) => self.count = Some(count),
            Report::Crossfader(place) => self.crossfader = Some(place),
            Report::Deck(number, said) => {
                let number = usize::from(number);
                if self.said.len() < number {
                    self.said.resize_with(number, Deck::default);
                    self.timed.resize(number, None);
                }
                let Some(at) = number.checked_sub(1) else {
                    return;
                };
                if let (DeckReport::Elapsed(ms), Some(timed)) = (&said, self.timed.get_mut(at)) {
                    *timed = Some(*ms);
                }
                if let Some(deck) = self.said.get_mut(at) {
                    deck.take(said);
                }
            }
        }
    }

    /// The last song time that each deck told since the last call, in ms. In a burst at one time
    /// only the last one counts (R35 of the song time).
    fn timed(&mut self) -> Vec<Option<f64>> {
        self.timed.iter_mut().map(Option::take).collect()
    }

    /// The decks that VirtualDJ has, and the crossfader. A deck above their number is no deck:
    /// VirtualDJ answers for it with the values of another deck.
    fn mixer(&mut self) -> Mixer {
        let count = self.count.map_or(self.said.len(), usize::from);
        self.shown.resize_with(self.said.len(), Deck::default);
        for (last, said) in self.shown.iter_mut().zip(&self.said) {
            *last = shown(last, said);
        }
        Mixer {
            crossfader: self.crossfader,
            decks: self.shown.iter().take(count).cloned().collect(),
        }
    }
}

/// VirtualDJ, as the desk sees it: its decks while it is connected, and the time between two
/// reports that the operator set. Each clone is the same VirtualDJ.
#[derive(Clone, Default)]
pub struct VirtualDj(Arc<Mutex<Held>>);

#[derive(Default)]
struct Held {
    period: ReportPeriod,
    /// How many connections there were: the number of the next one.
    connected: u64,
    /// What each open connection said last. The newest one has the highest number.
    lines: BTreeMap<u64, Arc<Mixer>>,
    /// The song time of each deck, from deck 1. It stays when the link ends: a deck that played
    /// goes on.
    tracks: Vec<Track>,
    /// The connection whose reports `tracks` took last.
    heard: Option<u64>,
    /// The audio hash of the song of the list at each path that a deck had. `None` for a file
    /// that is no song of the list.
    songs: HashMap<Arc<str>, Option<[u8; 32]>>,
    /// The audio hash of the open song.
    open: Option<[u8; 32]>,
    /// The way to the Playhead, and what it knows.
    way: Option<Producer<Heard>>,
    sent: Follow,
    /// The error of the course of the followed deck at each song time that it reported.
    errors: Times,
}

impl Held {
    /// The newest connection, `line`, told `mixer` and `timed`, the song times of its last
    /// reports, at the engine time `time` in nanoseconds. VirtualDJ has `count` decks, when it said
    /// so: a deck above them is gone. Gives the report of the followed deck, when the deck ran
    /// before it.
    fn take(
        &mut self,
        line: u64,
        count: Option<u8>,
        mixer: &Mixer,
        timed: &[Option<f64>],
        time: i64,
    ) -> Option<engine_core::Report> {
        let followed = self.sent.deck.map(|deck| deck.number);
        if self.heard.replace(line) != Some(line) {
            self.tracks.iter_mut().for_each(Track::reconnected);
        }
        if let Some(count) = count {
            self.tracks.truncate(usize::from(count));
        }
        self.tracks
            .resize_with(self.tracks.len().max(mixer.decks.len()), Track::default);
        let told = (mixer.decks.iter()).zip(timed);
        let mut report = None;
        for ((number, track), (deck, timed)) in (1..).zip(&mut self.tracks).zip(told) {
            let error = track.take(deck, *timed, time);
            if let Some(off) = error.filter(|_| followed == Some(number)) {
                self.errors.count(off);
                let at = Duration::from_nanos(u64::try_from(time).unwrap_or(0));
                report = Some(engine_core::Report { at, off });
            }
        }
        report
    }

    /// Tells the Playhead what changed, with the `report` that changed it. While the way is full it
    /// knows less, and the next report tells it.
    fn tell(&mut self, report: Option<engine_core::Report>) {
        let playing = (1..).zip(&self.tracks).filter(|(_, track)| {
            let song = track.path().and_then(|path| self.songs.get(path));
            self.open.is_some() && song.copied().flatten() == self.open
        });
        let follow = Follow {
            song: self.open,
            linked: !self.lines.is_empty(),
            deck: followed(playing, self.sent.deck.map(|deck| deck.number)),
        };
        if let Some(way) = &mut self.way
            && follow != self.sent
            && way.push(Heard { follow, report }).is_ok()
        {
            self.sent = follow;
        }
    }
}

/// The deck that the Playhead follows, of the decks `with_song` that have the open song, each with
/// its number. One that plays comes first, then the master deck, then the deck `before` that it
/// followed until now, then the lowest number.
fn followed<'a>(
    with_song: impl Iterator<Item = (u8, &'a Track)>,
    before: Option<u8>,
) -> Option<Followed> {
    with_song
        .filter_map(|(number, track)| Some((track.master, track.followed(number)?)))
        .max_by_key(|&(master, Followed { number, plays, .. })| {
            (plays, master, before == Some(number), Reverse(number))
        })
        .map(|(_, deck)| deck)
}

impl VirtualDj {
    fn held(&self) -> MutexGuard<'_, Held> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The decks and the crossfader. `None` while VirtualDJ is not connected.
    pub fn view(&self) -> Option<Arc<Mixer>> {
        self.held()
            .lines
            .last_key_value()
            .map(|(_, mixer)| Arc::clone(mixer))
    }

    /// Sets the time between two reports. The link asks VirtualDJ for it.
    pub fn report_every(&self, period: ReportPeriod) {
        self.held().period = period;
    }

    /// The time between two reports that the operator set.
    pub(crate) fn period(&self) -> ReportPeriod {
        self.held().period
    }

    /// The Playhead takes what this VirtualDJ says from `way` (`Engine::follows`).
    pub fn lead(&self, way: Producer<Heard>) {
        self.change(|held| held.way = Some(way));
    }

    /// The song with the audio hash `open` is the open song, or no song is open.
    pub fn open(&self, open: Option<[u8; 32]>) {
        self.change(|held| held.open = open);
    }

    /// The songs at the paths of decks, each with its audio hash, or `None` for a file that is no
    /// song of the list. A path that `found` does not have keeps its song: after a lost link no
    /// deck has a path, and the deck that played goes on.
    pub fn songs(&self, found: impl IntoIterator<Item = (Arc<str>, Option<[u8; 32]>)>) {
        self.change(|held| held.songs.extend(found));
    }

    /// The load of the Playhead (SONG-FOLLOW-LOAD): how far the calculated song time of the
    /// followed deck was from each song time that the deck reported. A jump of the deck counts
    /// too. `None` until its first count.
    pub fn error_load(&self) -> Option<Summary> {
        self.held().errors.summary()
    }

    /// Makes `change`, which is no report, and tells the Playhead.
    fn change(&self, change: impl FnOnce(&mut Held)) {
        let mut held = self.held();
        change(&mut held);
        held.tell(None);
    }

    /// VirtualDJ is connected, and has sent no deck.
    pub(crate) fn connect(&self) -> Line {
        let mut number = 0;
        self.change(|held| {
            number = held.connected;
            held.connected += 1;
            held.lines.insert(number, Arc::default());
        });
        Line {
            virtualdj: self.clone(),
            number,
        }
    }
}

/// One connection of VirtualDJ. Dropping it ends the connection. The newest open one counts:
/// VirtualDJ can connect again before the end of its last connection arrives, and a second
/// VirtualDJ can come and go.
pub(crate) struct Line {
    virtualdj: VirtualDj,
    number: u64,
}

impl Line {
    /// Shows the decks after the reports that came at the engine time `time` in nanoseconds.
    pub(crate) fn show(&self, reports: &mut Reports, time: i64) {
        let (mixer, timed) = (reports.mixer(), reports.timed());
        let mut held = self.virtualdj.held();
        let newest = held.lines.keys().next_back();
        let report = if newest == Some(&self.number) {
            held.take(self.number, reports.count, &mixer, &timed, time)
        } else {
            None
        };
        held.lines.insert(self.number, Arc::new(mixer));
        held.tell(report);
    }
}

impl Drop for Line {
    fn drop(&mut self) {
        self.virtualdj.change(|held| {
            held.lines.remove(&self.number);
        });
    }
}
