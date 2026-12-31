//! The mirror of the decks of VirtualDJ (VDJ-DECKS), and what the desk tells the output thread about them.
//!
//! ```text
//! the bytes of a connection --> Reports::take --> Line::show --> VirtualDj --> each picture
//!                               the open song, and the song of each file --> VirtualDj
//!                               VirtualDj --> DeckEvent --> `engine_core::Decks` in the output thread
//! the show, the operator ---------------------------> VirtualDj::report_every --> the link subscribes
//! ```
//!
//! [`Reports`] keeps what VirtualDJ said last, and gives the decks as the desk shows them. The
//! handle [`VirtualDj`] is the one place that the connections and the desk share. It has no state of a
//! deck: it sends each event to the output thread through a ring, in 1 order.

use crate::connections::{self, Connections};
use crate::events::{Event, EventLog};
use engine_core::{BeatGrid, DeckEvent, DeckFile, DeckNews, DeckSays, Moves, ReportPeriod};
use os2l::{DeckReport, Report};
use rtrb::Producer;
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

/// A time in ms in ns.
fn nanos(ms: f64) -> i64 {
    (ms * 1e6).round() as i64
}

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
    fn wraps(self) -> Option<(i64, i64)> {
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

    /// What the deck `number` with `file` says after a read, with the song time `told` in this read, in ms.
    fn says(&self, number: u8, file: Option<File>, told: Option<f64>) -> DeckNews {
        if !self.loaded {
            return DeckNews::Empty(number);
        }
        let pitch = (self.pitch.unwrap_or(100.0) * 1e4).round() as i32;
        let motion = self.motion;
        // a touched jog wheel stops the song, and the deck still plays it
        let speed = match (self.playing && !motion.touched, motion.reverse) {
            (false, _) => 0,
            (true, false) => pitch,
            (true, true) => -pitch,
        };
        // VirtualDJ gives whole seconds
        let end = (self.song.length)
            .filter(|length| *length > 0.0)
            .map(|length| ((length + 1.0) * 1e9) as i64);
        DeckNews::Deck(DeckSays {
            number,
            file: file.map(|file| file.number),
            song: file.and_then(|file| file.song),
            plays: self.playing,
            master: self.master,
            volume: self.volume,
            pitch,
            grid: self.grid(),
            moves: Moves {
                speed,
                wraps: motion.wraps(),
                end,
            },
            touched: motion.touched,
            told: told.map(nanos),
        })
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

/// A file that a deck had, or that the desk looked at.
#[derive(Clone, Copy)]
struct File {
    number: DeckFile,
    /// The audio hash of its song. `None` for a file that is no song of the list.
    song: Option<[u8; 32]>,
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
    /// The connection whose reports the decks took last.
    heard: Option<u64>,
    files: HashMap<Arc<str>, File>,
    /// The way to the output thread, and the events that had no room in it yet.
    way: Option<Producer<DeckEvent>>,
    waiting: Vec<DeckEvent>,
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
        let linked = self.said().is_some();
        self.connections = std::mem::take(&mut self.connections).step(number, event);
        let links = self.said().is_some();
        if links != linked {
            self.tell(None, [DeckNews::Linked(links)]);
        }
    }

    /// The decks get what the connection that counts said, at the engine time `time` in nanoseconds.
    /// `timed` has the song times of its last reports. When another connection counted before, the
    /// decks get all its song times.
    fn read(&mut self, mut timed: Vec<Option<f64>>, time: i64) {
        let Some(line) = self.connections.counts() else {
            return;
        };
        let Some(Said { mixer, count }) = self.lines.get(&line) else {
            return;
        };
        let (mixer, count) = (Arc::clone(mixer), *count);
        let mut news = Vec::with_capacity(mixer.decks.len() + 2);
        if self.heard.replace(line) != Some(line) {
            news.push(DeckNews::Reconnected);
            timed = mixer.decks.iter().map(|deck| deck.elapsed).collect();
        }
        for (number, (deck, told)) in (1..=u8::MAX).zip(mixer.decks.iter().zip(timed)) {
            // the course goes on for a deck of a new connection that did not tell a song time yet
            if deck.elapsed.is_some() {
                let file = deck.song.path.as_ref().map(|path| self.file(path));
                news.push(deck.says(number, file, told));
            }
        }
        news.push(DeckNews::Read {
            count,
            crossfader: mixer.crossfader,
        });
        self.tell(Some(time), news);
    }

    /// The file at `path`. A new one gets the next number.
    fn file(&mut self, path: &Arc<str>) -> File {
        let next = u32::try_from(self.files.len()).unwrap_or(u32::MAX);
        *self.files.entry(Arc::clone(path)).or_insert(File {
            number: DeckFile(next),
            song: None,
        })
    }

    /// Sends `news`, which came at the engine time `at` in ns, or now, to the output thread. While the way is
    /// full, or before there is one, the events wait in their order.
    fn tell(&mut self, at: Option<i64>, news: impl IntoIterator<Item = DeckNews>) {
        let events = news.into_iter().map(|news| DeckEvent { at, news });
        self.waiting.extend(events);
        if let Some(way) = &mut self.way {
            let fits = way.slots().min(self.waiting.len());
            if let Ok(room) = way.write_chunk_uninit(fits) {
                room.fill_from_iter(self.waiting.drain(..fits));
            }
        }
    }
}

impl VirtualDj {
    fn held(&self) -> MutexGuard<'_, Held> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The decks and the crossfader. `None` while VirtualDJ is not connected.
    pub fn view(&self) -> Option<Arc<Mixer>> {
        self.held().said().map(|said| Arc::clone(&said.mixer))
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

    /// The output thread takes the events of the decks from `way` (`Engine::decks`).
    pub fn lead(&self, way: Producer<DeckEvent>) {
        let mut held = self.held();
        held.way = Some(way);
        held.tell(None, []);
    }

    /// Writes what comes from now on into `log`.
    pub fn log(&self, log: EventLog) {
        self.held().log = Some(log);
    }

    /// The window sent the request `text`, which came at the engine time `at`. The list has it in 1 order with
    /// the events of VirtualDJ.
    pub fn pressed(&self, at: Duration, text: &str) {
        let at = i64::try_from(at.as_nanos()).unwrap_or(i64::MAX);
        self.held().log(Some(at), || Event::Press(text.into()));
    }

    /// The song with the audio hash `open` is the open song. No song is open in another show: there only a
    /// deck that the people hear now has the master song.
    pub fn open(&self, open: Option<[u8; 32]>) {
        let mut held = self.held();
        held.log(None, || Event::Open(open));
        held.tell(None, [DeckNews::Open(open)]);
    }

    /// The songs at the paths of decks, each with its audio hash, or `None` for a file that is no
    /// song of the list. A path that `found` does not have keeps its song: after a lost link no
    /// deck has a path, and the deck that played goes on.
    pub fn songs(&self, found: impl IntoIterator<Item = (Arc<str>, Option<[u8; 32]>)>) {
        let mut held = self.held();
        let new =
            |(path, song): &(Arc<str>, _)| held.files.get(path).and_then(|file| file.song) != *song;
        let new: Vec<_> = found.into_iter().filter(new).collect();
        if new.is_empty() {
            return;
        }
        let paths = new.iter().map(|(path, song)| (path.to_string(), *song));
        held.log(None, || Event::Songs(paths.collect()));
        let news: Vec<_> = (new.into_iter())
            .map(|(path, song)| {
                let number = held.file(&path).number;
                held.files.insert(path, File { number, song });
                DeckNews::Song(number, song)
            })
            .collect();
        held.tell(None, news);
    }

    /// The path of `file`, and the audio hash of its song. `None` while the desk does not know that the file is
    /// a song of the list.
    pub fn file(&self, file: DeckFile) -> Option<(Arc<str>, Option<[u8; 32]>)> {
        (self.held().files.iter())
            .find(|(_, of)| of.number == file)
            .map(|(path, of)| (Arc::clone(path), of.song))
    }

    /// The number of the file at `path`, also when no deck had it yet.
    pub fn number(&self, path: &str) -> DeckFile {
        self.held().file(&path.into()).number
    }

    /// VirtualDJ is connected, and has sent no deck.
    pub(crate) fn connect(&self) -> Line {
        let mut held = self.held();
        let number = held.connected;
        held.connected += 1;
        held.log(None, || Event::Opens(number));
        held.lines.insert(number, Said::default());
        held.step(number, connections::Event::Opens);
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
            held.read(timed, time);
        }
        counts
    }
}

impl Drop for Line {
    fn drop(&mut self) {
        let mut held = self.virtualdj.held();
        held.log(None, || Event::Closes(self.number));
        held.step(self.number, connections::Event::Closes);
        held.lines.remove(&self.number);
        // the decks go on from where the other connection said them
        if held.heard == Some(self.number)
            && let Some(sent) = held.connections.sent()
        {
            held.read(Vec::new(), sent);
        }
    }
}
