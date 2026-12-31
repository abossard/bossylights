//! The mirror of the decks of VirtualDJ (VDJ-DECKS), the deck that the Playhead follows
//! (SONG-FOLLOW), the song, the deck and the level of each side of the crossfader (DECK-SHOWS), and the
//! side of the master song.
//!
//! ```text
//! the bytes of a connection --> Reports::take --> Line::show --> the decks --> VirtualDj --> each picture
//!                                                 the song time of each deck, `track.rs` --\
//!                               the open song, and the song at the path of each deck -------> `followed` --> the tick
//!                               the crossfader ---------------------------------------------> `sides` -----> the tick, and the shows of the sides
//! the show, the operator ---------------------------> VirtualDj::report_every --> the link subscribes
//! ```
//!
//! [`Reports`] keeps what VirtualDJ said last, and gives the decks as the desk shows them. The
//! handle [`VirtualDj`] is the one place that the connection and the desk share. It tells the
//! tick each change through a ring, so the tick takes no lock.

use crate::connections::{self, Connections};
use crate::events::{Event, EventLog};
use crate::master::{HeardDeck, Master, OnDeck};
use crate::track::Track;
use engine_core::{BeatGrid, Follow, Followed, Heard, ReportPeriod, Side, SongOnDeck};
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
    /// The volume fader, from 0 to 1.
    pub volume: Option<f64>,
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
            DeckReport::Volume(volume) => self.volume = Some(volume),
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
        volume: said.volume,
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

/// The audio hash of the song on each side of the crossfader ([`Side::ALL`]).
pub type SideSongs = [Option<[u8; 32]>; 2];

/// VirtualDJ, as the desk sees it: its decks while it is connected, and the time between two
/// reports that the operator set. Each clone is the same VirtualDJ.
#[derive(Clone, Default)]
pub struct VirtualDj(Arc<Mutex<Held>>);

/// What a connection said last.
#[derive(Default)]
struct Said {
    mixer: Arc<Mixer>,
    /// How many decks VirtualDJ has, when it said so.
    count: Option<u8>,
}

#[derive(Default)]
struct Held {
    period: ReportPeriod,
    /// The TCP port that the link listens on. `None` while there is no link.
    port: Option<u16>,
    /// How many connections there were: the number of the next one.
    connected: u64,
    connections: Connections,
    /// What each open connection said last.
    lines: BTreeMap<u64, Said>,
    /// The song time of each deck, from deck 1. It stays when the link ends: a deck that played
    /// goes on.
    tracks: Vec<Track>,
    /// The last value of the crossfader. It stays too when the link ends.
    crossfader: Option<f64>,
    /// The master song.
    master: Master,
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
    /// Takes the songs of the sides after each change of them.
    sides: Option<Box<dyn Fn(SideSongs) + Send>>,
    /// The error of the course of the followed deck at each song time that it reported.
    errors: Times,
    /// The list of what came.
    log: Option<EventLog>,
}

impl Held {
    /// Writes `event`, which came at the engine time `at`, or now, into the list.
    fn log(&self, at: Option<i64>, event: impl FnOnce() -> Event) {
        if let Some(log) = &self.log {
            log.add(at, event());
        }
    }

    /// What the connection that counts said.
    fn said(&self) -> Option<&Said> {
        self.lines.get(&self.connections.counts()?)
    }

    /// The state of the connections after `event` of the connection `number`.
    fn step(&mut self, number: u64, event: connections::Event) {
        self.connections = std::mem::take(&mut self.connections).step(number, event);
    }

    /// The decks get what the connection that counts said, at the engine time `time` in nanoseconds.
    /// `timed` has the song times of its last reports. When another connection counted before, the
    /// decks get all its song times. A deck above the number of decks of VirtualDJ is gone. Gives the
    /// report of the followed deck, when the deck ran before it.
    fn take(&mut self, mut timed: Vec<Option<f64>>, time: i64) -> Option<engine_core::Report> {
        let followed = self.sent.open.deck.map(|deck| deck.number);
        let line = self.connections.counts()?;
        let Said { mixer, count } = self.lines.get(&line)?;
        let mixer = Arc::clone(mixer);
        if let Some(count) = count {
            self.tracks.truncate(usize::from(*count));
        }
        if self.heard.replace(line) != Some(line) {
            self.tracks.iter_mut().for_each(Track::reconnected);
            timed = mixer.decks.iter().map(|deck| deck.elapsed).collect();
        }
        self.tracks
            .resize_with(self.tracks.len().max(mixer.decks.len()), Track::default);
        let told = (mixer.decks.iter()).zip(timed);
        let mut report = None;
        for ((number, track), (deck, timed)) in (1..).zip(&mut self.tracks).zip(told) {
            let error = track.take(deck, timed, time);
            if let Some(off) = error.filter(|_| followed == Some(number)) {
                self.errors.count(off);
                let at = Duration::from_nanos(u64::try_from(time).unwrap_or(0));
                report = Some(engine_core::Report { at, off });
            }
        }
        self.crossfader = mixer.crossfader.or(self.crossfader);
        self.master = std::mem::take(&mut self.master).step(self.heard_decks(), time);
        report
    }

    /// The decks that the people hear: they play, and their level is above 0.
    fn heard_decks(&self) -> impl Iterator<Item = HeardDeck> {
        let tracks = (1..).zip(&self.tracks);
        tracks.filter_map(|(number, track)| {
            let deck = track.followed(number)?;
            let heard = deck.plays && deck_level(number, track, self.crossfader) > 0;
            heard.then(|| HeardDeck {
                on: OnDeck {
                    deck: number,
                    path: track.path().cloned(),
                    course: deck.course,
                },
                is_master: track.master,
            })
        })
    }

    /// Tells the Playhead what changed, with the `report` that changed it. While the way is full it
    /// knows less, and the next report tells it.
    fn tell(&mut self, report: Option<engine_core::Report>) {
        let song_at = |path: Option<&Arc<str>>| self.songs.get(path?).copied().flatten();
        let decks: Vec<(u8, &Track, Option<[u8; 32]>)> = (1..)
            .zip(&self.tracks)
            .map(|(number, track)| (number, track, song_at(track.path())))
            .collect();
        let last_heard = match &self.master {
            Master::LastHeard(on) => Some(LastHeard {
                side: side_of(on.deck),
                song: song_at(on.path.as_ref()),
                at: on.course.at(0),
            }),
            Master::None | Master::On(_) => None,
        };
        let master = self.master.deck();
        let sides = sides(&decks, self.crossfader, master, last_heard, self.sent.sides);
        let follow = Follow {
            open: self.open.map_or(SongOnDeck::NONE, |open| {
                let with_song = || decks.iter().filter(|(.., song)| *song == Some(open));
                let on_side = sides.iter().find(|side| side.song == Some(open));
                SongOnDeck {
                    song: self.open,
                    deck: followed(
                        with_song(),
                        master,
                        self.sent.open.deck.map(|deck| deck.number),
                    ),
                    level: on_side.map_or_else(
                        || level_of(with_song(), self.crossfader).unwrap_or(u8::MAX),
                        |side| side.level,
                    ),
                    last_heard: None,
                }
            }),
            linked: self.said().is_some(),
            sides,
            master: (master.map(side_of)).or(last_heard.map(|last| last.side)),
        };
        if let Some(way) = &mut self.way
            && follow != self.sent
            && way.push(Heard { follow, report }).is_ok()
        {
            let songs = |follow: Follow| follow.sides.map(|side| side.song);
            let before = std::mem::replace(&mut self.sent, follow);
            if let Some(sides) = &self.sides
                && songs(before) != songs(follow)
            {
                sides(songs(follow));
            }
        }
    }
}

/// A deck with its number, and the audio hash of its song, when the song is in the list.
type DeckOf<'a> = (u8, &'a Track, Option<[u8; 32]>);

/// The song that the people heard last, while they hear no deck.
#[derive(Clone, Copy)]
struct LastHeard {
    side: Side,
    song: Option<[u8; 32]>,
    /// Its song time, in ns.
    at: i64,
}

/// The deck of `decks` that counts. The one with the `master` song comes first, then one that plays, then
/// the master deck of VirtualDJ, then the deck `before` that counted until now, then the lowest number.
/// A deck that told no song time comes last.
fn picked<'a>(
    decks: impl Iterator<Item = &'a DeckOf<'a>>,
    master: Option<u8>,
    before: Option<u8>,
) -> Option<&'a DeckOf<'a>> {
    decks.max_by_key(|(number, track, _)| {
        let deck = track.followed(*number);
        let plays = deck.is_some_and(|deck| deck.plays);
        (
            deck.is_some(),
            master == Some(*number),
            plays,
            track.master,
            before == Some(*number),
            Reverse(*number),
        )
    })
}

/// The deck that the Playhead follows, of the decks `with_song` that have its song ([`picked`]).
fn followed<'a>(
    with_song: impl Iterator<Item = &'a DeckOf<'a>>,
    master: Option<u8>,
    before: Option<u8>,
) -> Option<Followed> {
    let (number, track, _) = picked(with_song, master, before)?;
    track.followed(*number)
}

/// The side of the crossfader of the deck `number`: VirtualDJ does not report it, so the decks with
/// an odd number are on the left side.
const fn side_of(number: u8) -> Side {
    if number % 2 == 1 {
        Side::Left
    } else {
        Side::Right
    }
}

/// The level that the crossfader at `at` gives `side`: full up to the middle, then in a straight
/// line to 0 at the other end. Full with no value of it.
fn side_level(side: Side, at: Option<f64>) -> u8 {
    let far = match side {
        Side::Left => at.map(|at| 1.0 - at),
        Side::Right => at,
    };
    // a cast stays from 0 to 255
    far.map_or(u8::MAX, |far| {
        ((2.0 * far).min(1.0) * f64::from(u8::MAX)).round() as u8
    })
}

/// The level at which you hear the deck `number`: its volume times the level of its side. The volume is
/// full with no value of it.
fn deck_level(number: u8, track: &Track, crossfader: Option<f64>) -> u8 {
    let volume = track.volume.unwrap_or(1.0).clamp(0.0, 1.0);
    (volume * f64::from(side_level(side_of(number), crossfader))).round() as u8
}

/// The level of a song that the decks `with_song` have: the highest one of these decks.
/// `None` with no deck.
fn level_of<'a>(
    with_song: impl Iterator<Item = &'a DeckOf<'a>>,
    crossfader: Option<f64>,
) -> Option<u8> {
    with_song
        .map(|(number, track, _)| deck_level(*number, track, crossfader))
        .max()
}

/// What each side of the crossfader has, with it at `crossfader` (DECK-SHOWS): the song of the deck of
/// the side that counts ([`picked`]), at its level ([`level_of`]). A song on both sides is on the side of
/// the deck that counts of all its decks. On the side of the deck `master`, only this deck counts. A side
/// with no deck that has a song keeps its song of `before`, without a deck and at the level of the side. The
/// song `last_heard` has its side, whatever its deck has now, and it is on no other side.
fn sides(
    decks: &[DeckOf<'_>],
    crossfader: Option<f64>,
    master: Option<u8>,
    last_heard: Option<LastHeard>,
    before: [SongOnDeck; 2],
) -> [SongOnDeck; 2] {
    let of = |side: Side| {
        decks
            .iter()
            .filter(move |(number, ..)| side_of(*number) == side)
            .filter(move |(number, ..)| {
                master.is_none_or(|master| side_of(master) != side || master == *number)
            })
    };
    let number = |side: Side| side.of(&before).deck.map(|deck| deck.number);
    let stands = |side: Side| last_heard.filter(|last| last.side == side);
    let found = Side::ALL.map(|side| {
        if let Some(last) = stands(side) {
            return Some(last.song);
        }
        let loaded = of(side).filter(|(_, track, _)| track.path().is_some());
        picked(loaded, master, number(side)).map(|(.., song)| *song)
    });
    Side::ALL.map(|side| {
        let other = match side {
            Side::Left => found[1].flatten(),
            Side::Right => found[0].flatten(),
        };
        let Some(song) = side.of(&found) else {
            // no deck of the side has a song
            let last = side.of(&before).song.filter(|last| other != Some(*last));
            return last.map_or(SongOnDeck::NONE, |last| SongOnDeck {
                song: Some(last),
                deck: None,
                level: side_level(side, crossfader),
                last_heard: None,
            });
        };
        let Some(song) = *song else {
            return SongOnDeck::NONE;
        };
        let with_song = || decks.iter().filter(|(.., on)| *on == Some(song));
        let last = Side::ALL
            .into_iter()
            .find(|side| side.of(&before).song == Some(song));
        let deck = picked(with_song(), master, last.and_then(number));
        let on_other = match last_heard {
            Some(last) => last.side != side,
            None => deck.is_some_and(|(number, ..)| side_of(*number) != side),
        };
        if other == Some(song) && on_other {
            return SongOnDeck::NONE;
        }
        SongOnDeck {
            song: Some(song),
            deck: deck.and_then(|(number, track, _)| track.followed(*number)),
            level: level_of(with_song(), crossfader)
                .unwrap_or_else(|| side_level(side, crossfader)),
            last_heard: stands(side).map(|last| last.at),
        }
    })
}

impl VirtualDj {
    fn held(&self) -> MutexGuard<'_, Held> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The decks and the crossfader. `None` while VirtualDJ is not connected.
    pub fn view(&self) -> Option<Arc<Mixer>> {
        self.held().said().map(|said| Arc::clone(&said.mixer))
    }

    /// The number of the deck with the master song, while the people hear it ([`Follow::master`]).
    pub fn master(&self) -> Option<u8> {
        self.held().master.deck()
    }

    /// The TCP port that VirtualDJ connects to. `None` while the desk has no link.
    pub fn port(&self) -> Option<u16> {
        self.held().port
    }

    /// The link listens on `port`.
    pub(crate) fn listens(&self, port: u16) {
        self.held().port = Some(port);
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

    /// Writes what comes from now on into `log`.
    pub fn log(&self, log: EventLog) {
        self.held().log = Some(log);
    }

    /// The song with the audio hash `open` is the open song. No song is open in another show: there only a
    /// deck that the people hear now has the master song.
    pub fn open(&self, open: Option<[u8; 32]>) {
        self.change(|held| {
            held.log(None, || Event::Open(open));
            held.open = open;
            if open.is_none() && held.master.deck().is_none() {
                held.master = Master::None;
            }
        });
    }

    /// `tell` takes the songs of the sides of the crossfader after each change of them (DECK-SHOWS). It
    /// runs under the lock of the decks, so it does not wait.
    pub fn tell_sides(&self, tell: impl Fn(SideSongs) + Send + 'static) {
        self.held().sides = Some(Box::new(tell));
    }

    /// The songs at the paths of decks, each with its audio hash, or `None` for a file that is no
    /// song of the list. A path that `found` does not have keeps its song: after a lost link no
    /// deck has a path, and the deck that played goes on.
    pub fn songs(&self, found: impl IntoIterator<Item = (Arc<str>, Option<[u8; 32]>)>) {
        self.change(|held| {
            let new = |(path, song): &(Arc<str>, _)| held.songs.get(path) != Some(song);
            let new: Vec<_> = found.into_iter().filter(new).collect();
            if !new.is_empty() {
                let paths = new.iter().map(|(path, song)| (path.to_string(), *song));
                held.log(None, || Event::Songs(paths.collect()));
            }
            held.songs.extend(new);
        });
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
            held.log(None, || Event::Opens(number));
            held.lines.insert(number, Said::default());
            held.step(number, connections::Event::Opens);
        });
        Line {
            virtualdj: self.clone(),
            number,
        }
    }
}

/// One connection of VirtualDJ. Dropping it ends the connection. `connections.rs` says which one counts.
pub(crate) struct Line {
    virtualdj: VirtualDj,
    number: u64,
}

impl Line {
    /// The bytes `bytes` came at the engine time `time` in nanoseconds.
    pub(crate) fn heard(&self, time: i64, bytes: &[u8]) {
        let held = self.virtualdj.held();
        held.log(Some(time), || Event::says(self.number, bytes));
    }

    /// Shows the decks after the bytes that came at the engine time `time` in nanoseconds, when they
    /// `reported` something. Gives whether this connection counts.
    pub(crate) fn show(&self, reports: &mut Reports, reported: bool, time: i64) -> bool {
        // also while another connection counts: a song time is of its own read
        let timed = reports.timed();
        let mut held = self.virtualdj.held();
        held.step(self.number, connections::Event::Sends(time));
        let counts = held.connections.counts() == Some(self.number);
        if reported {
            let said = Said {
                mixer: Arc::new(reports.mixer()),
                count: reports.count,
            };
            held.lines.insert(self.number, said);
        }
        if counts && (reported || held.heard != Some(self.number)) {
            let report = held.take(timed, time);
            held.tell(report);
        }
        counts
    }
}

impl Drop for Line {
    fn drop(&mut self) {
        self.virtualdj.change(|held| {
            held.log(None, || Event::Closes(self.number));
            held.lines.remove(&self.number);
            held.step(self.number, connections::Event::Closes);
            // the decks go on from where the other connection said them
            if held.heard == Some(self.number)
                && let Some(sent) = held.connections.sent()
            {
                held.take(Vec::new(), sent);
            }
        });
    }
}
