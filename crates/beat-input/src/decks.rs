//! The mirror of the decks of VirtualDJ (VDJ-DECKS).
//!
//! ```text
//! the bytes of a connection --> Reports::take --> Reports::mixer --> Line::show --> VirtualDj --> each picture
//! the show, the operator ---------------------------> VirtualDj::report_every --> the link subscribes
//! ```
//!
//! [`Reports`] keeps what VirtualDJ said last, and gives the decks as the desk shows them. The
//! handle [`VirtualDj`] is the one place that the connection and the desk share.

use engine_core::{BeatGrid, ReportPeriod};
use os2l::{DeckReport, Report};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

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
                }
                if let Some(deck) = number.checked_sub(1).and_then(|at| self.said.get_mut(at)) {
                    deck.take(said);
                }
            }
        }
    }

    /// The decks that VirtualDJ has, and the crossfader. A deck above their number is no deck:
    /// VirtualDJ answers for it with the values of another deck.
    pub(crate) fn mixer(&mut self) -> Mixer {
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
    /// What each open connection said last. The newest one has the highest number.
    lines: BTreeMap<u64, Arc<Mixer>>,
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

    /// VirtualDJ is connected, and has sent no deck.
    pub(crate) fn connect(&self) -> Line {
        let mut held = self.held();
        let number = held
            .lines
            .last_key_value()
            .map_or(0, |(newest, _)| newest + 1);
        held.lines.insert(number, Arc::default());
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
    pub(crate) fn show(&self, mixer: Mixer) {
        let mut held = self.virtualdj.held();
        held.lines.insert(self.number, Arc::new(mixer));
    }
}

impl Drop for Line {
    fn drop(&mut self) {
        self.virtualdj.held().lines.remove(&self.number);
    }
}
