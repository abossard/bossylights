//! The states of the decks of VirtualDJ: tables 2 and 4 of `design/round4/DJ-STATES.md`. The output thread
//! has them, and only an event changes them. A calculation: the time is in the event.
//!
//! ```text
//! the reports of 1 read, the songs of the files, the open song --> DeckEvent --\
//! the time of a frame --------------------------------------------------------> Decks --> Follow --> the Playheads
//! ```
//!
//! The states are the same with 1 frame or with 10 frames between 2 events.

mod master;
mod track;

use crate::playhead::{Follow, HeardSong, Report, SongOnDeck};
use crate::{BeatGrid, Side};
use alloc::vec::Vec;
use core::cmp::Reverse;
use core::time::Duration;
use master::{HeardDeck, Master, OnDeck};
use track::Track;

/// The audio hash of a song.
type Song = [u8; 32];

/// The number of a file that a deck had: the path is a text, and the output thread makes and frees none.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DeckFile(pub u32);

/// What came to the decks at the engine time `at` in ns, or `None` for now.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DeckEvent {
    pub at: Option<i64>,
    pub news: DeckNews,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum DeckNews {
    /// VirtualDJ is connected, or it is not.
    Linked(bool),
    /// The next reports come from another connection.
    Reconnected,
    /// What VirtualDJ says about 1 deck. It counts with the [`Self::Read`] after it.
    Deck(DeckSays),
    /// The deck with this number has no song. It counts with the [`Self::Read`] after it.
    Empty(u8),
    /// The end of 1 read of VirtualDJ, with the number of its decks and the crossfader, when it said them.
    Read {
        count: Option<u8>,
        /// From 0, all the way to deck 1, to 1.
        crossfader: Option<f64>,
    },
    /// The song of the file, or `None` for a file that is no song of the list.
    Song(DeckFile, Option<Song>),
    /// The open song. No song is open in another show.
    Open(Option<Song>),
}

/// What VirtualDJ says about a deck with a song.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DeckSays {
    /// From 1.
    pub number: u8,
    /// `None` while the deck did not tell the path.
    pub file: Option<DeckFile>,
    /// The song of the file, when it is a song of the list.
    pub song: Option<Song>,
    pub plays: bool,
    pub master: bool,
    /// The volume fader, from 0 to 1. `None` while VirtualDJ did not say it.
    pub volume: Option<f64>,
    /// In millionths of the speed of the song file.
    pub pitch: i32,
    /// The beat grid of the song file. `None` while the deck does not have all its values.
    pub grid: Option<BeatGrid>,
    pub moves: Moves,
    /// Whether a hand touches the jog wheel.
    pub touched: bool,
    /// The song time that the deck told in this read, in ns.
    pub told: Option<i64>,
}

/// How a deck goes on from a song time.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Moves {
    /// In millionths of the speed of the song file. Below 0 the deck goes back.
    pub speed: i32,
    /// The start and the end of the loop, in ns of the song.
    pub wraps: Option<(i64, i64)>,
    /// The end of the song, in ns.
    pub end: Option<i64>,
}

/// All decks, the crossfader and the master song. They stay when the connection ends: a deck that played
/// goes on.
#[derive(Debug)]
pub struct Decks {
    /// From deck 1.
    tracks: Vec<Track>,
    crossfader: Option<f64>,
    master: Master,
    linked: bool,
    open: Option<Song>,
    /// What the states give the Playheads.
    follow: Follow,
}

impl Decks {
    /// No deck. The memory has room for each number of a deck, so an event takes none.
    pub fn new() -> Self {
        Self {
            tracks: Vec::with_capacity(usize::from(u8::MAX)),
            crossfader: None,
            master: Master::None,
            linked: false,
            open: None,
            follow: Follow::default(),
        }
    }

    /// The states after `news`, which came at the engine time `at` in ns. Gives the report of the deck that
    /// the Playhead follows, when this deck ran before it.
    pub fn step(&mut self, at: i64, news: DeckNews) -> Option<Report> {
        self.frame(at);
        match news {
            DeckNews::Linked(linked) => self.linked = linked,
            DeckNews::Reconnected => self.tracks.iter_mut().for_each(Track::reconnected),
            // the decks of 1 read count together
            DeckNews::Deck(says) => {
                let off = self.track(says.number)?.take(&says, at)?;
                let followed = self.follow.open.deck?.number == says.number;
                return followed.then(|| Report {
                    at: Duration::from_nanos(u64::try_from(at).unwrap_or(0)),
                    off,
                });
            }
            DeckNews::Empty(number) => {
                *self.track(number)? = Track::default();
                return None;
            }
            DeckNews::Read { count, crossfader } => {
                if let Some(count) = count {
                    self.tracks.truncate(usize::from(count));
                }
                self.crossfader = crossfader.or(self.crossfader);
                self.hear(at);
            }
            DeckNews::Song(file, song) => {
                for track in &mut self.tracks {
                    track.known(file, song);
                }
                self.master.known(file, song);
            }
            DeckNews::Open(open) => {
                self.open = open;
                if open.is_none() && self.master.deck().is_none() {
                    self.master = Master::None;
                }
            }
        }
        self.follow = self.followed();
        None
    }

    /// The time is `now`, in ns. A deck that told no song time after its start plays on, and a deck at the
    /// end of its song stands. Each one counts at its own time.
    pub fn frame(&mut self, now: i64) {
        while let Some(due) =
            (self.tracks.iter().filter_map(Track::due).min()).filter(|&due| due <= now)
        {
            for track in &mut self.tracks {
                track.passed(due);
            }
            self.hear(due);
            self.follow = self.followed();
        }
    }

    /// What the states give the Playheads.
    pub const fn follow(&self) -> Follow {
        self.follow
    }

    /// The number of the deck with the master song, while the people hear it.
    pub const fn master(&self) -> Option<u8> {
        self.master.deck()
    }

    /// The deck `number`, from 1. A deck that is new has no song.
    fn track(&mut self, number: u8) -> Option<&mut Track> {
        let at = usize::from(number).checked_sub(1)?;
        if self.tracks.len() <= at {
            self.tracks.resize_with(at + 1, Track::default);
        }
        self.tracks.get_mut(at)
    }

    /// Each deck with its number.
    fn decks(&self) -> impl Iterator<Item = (u8, &Track)> {
        (1..=u8::MAX).zip(&self.tracks)
    }

    /// The people hear the decks from the engine time `now` on: they play, and their level is above 0.
    fn hear(&mut self, now: i64) {
        let heard = (1..=u8::MAX)
            .zip(&self.tracks)
            .filter_map(|(number, track)| {
                let deck = track.followed(number)?;
                let heard = deck.plays && deck_level(number, track, self.crossfader) > 0;
                heard.then_some(HeardDeck {
                    on: OnDeck {
                        deck: number,
                        file: track.file,
                        song: track.song,
                        course: deck.course,
                    },
                    is_master: track.master,
                })
            });
        self.master = self.master.step(heard, now);
    }

    fn followed(&self) -> Follow {
        let master = self.master.deck();
        let last_heard = self.master.last_heard();
        let sides = self.sides(master, last_heard);
        let open = self.open.map_or(SongOnDeck::NONE, |open| {
            let on_side = sides.iter().find(|side| side.song == Some(open));
            let before = self.follow.open.deck.map(|deck| deck.number);
            let deck = picked(self.with_song(open), master, before);
            SongOnDeck {
                song: self.open,
                file: deck.and_then(|(_, track)| track.file),
                deck: deck.and_then(|(number, track)| track.followed(number)),
                level: on_side
                    .map_or_else(|| self.level_of(open).unwrap_or(u8::MAX), |side| side.level),
                last_heard: None,
            }
        });
        Follow {
            open,
            linked: self.linked,
            sides,
            master: (master.map(side_of)).or(last_heard.map(|last| side_of(last.deck))),
            heard: self.heard(),
        }
    }

    /// The song on the master deck.
    fn heard(&self) -> Option<HeardSong> {
        let on_deck = |(number, _): &(u8, &Track)| Some(*number) == self.master.deck();
        let (number, track) = self.decks().find(on_deck)?;
        Some(HeardSong {
            course: track.followed(number)?.course,
            grid: track.grid,
        })
    }

    /// The decks that have `song`.
    fn with_song(&self, song: Song) -> impl Iterator<Item = (u8, &Track)> {
        self.decks()
            .filter(move |(_, track)| track.song == Some(song))
    }

    /// The level of `song`: the highest one of its decks. `None` with no deck.
    fn level_of(&self, song: Song) -> Option<u8> {
        let level = |(number, track)| deck_level(number, track, self.crossfader);
        self.with_song(song).map(level).max()
    }

    /// What each side of the crossfader has (DECK-SHOWS): the song of the deck of the side that counts
    /// ([`picked`]), at its level ([`Self::level_of`]). A song on both sides is on the side of the deck that
    /// counts of all its decks. On the side of the deck `master`, only this deck counts. A side with no deck
    /// that has a song keeps the song that it had, without a deck and at the level of the side. The song
    /// `last_heard` has its side, whatever its deck has now, and it is on no other side.
    fn sides(&self, master: Option<u8>, last_heard: Option<OnDeck>) -> [SongOnDeck; 2] {
        let before = self.follow.sides;
        let of = |side: Side| {
            self.decks().filter(move |(number, _)| {
                side_of(*number) == side
                    && master.is_none_or(|master| side_of(master) != side || master == *number)
            })
        };
        let number = |side: Side| side.of(&before).deck.map(|deck| deck.number);
        let stands = |side: Side| last_heard.filter(|last| side_of(last.deck) == side);
        // the outer `None`: no deck of the side has a file
        let found = Side::ALL.map(|side| {
            if let Some(last) = stands(side) {
                return Some(last.song);
            }
            let loaded = of(side).filter(|(_, track)| track.file.is_some());
            picked(loaded, master, number(side)).map(|(_, track)| track.song)
        });
        Side::ALL.map(|side| {
            let other = match side {
                Side::Left => found[1].flatten(),
                Side::Right => found[0].flatten(),
            };
            let Some(song) = *side.of(&found) else {
                let last = side.of(&before).song.filter(|last| other != Some(*last));
                return last.map_or(SongOnDeck::NONE, |last| SongOnDeck {
                    song: Some(last),
                    file: None,
                    deck: None,
                    level: side_level(side, self.crossfader),
                    last_heard: None,
                });
            };
            let Some(song) = song else {
                // the desk does not know the song: only the master song has its deck and its place
                let master = self.master.song().filter(|on| side_of(on.deck) == side);
                return master.map_or(SongOnDeck::NONE, |on| {
                    let same = |(number, track): &(u8, &Track)| {
                        *number == on.deck && track.file == on.file
                    };
                    let deck = self.decks().find(same);
                    SongOnDeck {
                        song: None,
                        file: on.file,
                        deck: deck.and_then(|(number, track)| track.followed(number)),
                        level: deck.map_or(0, |(number, track)| {
                            deck_level(number, track, self.crossfader)
                        }),
                        last_heard: stands(side).map(|last| last.course.at(0)),
                    }
                });
            };
            let last = Side::ALL
                .into_iter()
                .find(|side| side.of(&before).song == Some(song));
            let deck = picked(self.with_song(song), master, last.and_then(number));
            let on_other = match last_heard {
                Some(last) => side_of(last.deck) != side,
                None => deck.is_some_and(|(number, _)| side_of(number) != side),
            };
            if other == Some(song) && on_other {
                return SongOnDeck::NONE;
            }
            SongOnDeck {
                song: Some(song),
                file: stands(side)
                    .map_or_else(|| deck.and_then(|(_, track)| track.file), |last| last.file),
                deck: deck.and_then(|(number, track)| track.followed(number)),
                level: (self.level_of(song)).unwrap_or_else(|| side_level(side, self.crossfader)),
                last_heard: stands(side).map(|last| last.course.at(0)),
            }
        })
    }
}

impl Default for Decks {
    fn default() -> Self {
        Self::new()
    }
}

/// The deck of `decks` that counts. The deck `master` comes first, then one that plays, then the master deck
/// of VirtualDJ, then the deck `before` that counted until now, then the lowest number. A deck that told no
/// song time comes last.
fn picked<'a>(
    decks: impl Iterator<Item = (u8, &'a Track)>,
    master: Option<u8>,
    before: Option<u8>,
) -> Option<(u8, &'a Track)> {
    decks.max_by_key(|(number, track)| {
        let deck = track.followed(*number);
        (
            deck.is_some(),
            master == Some(*number),
            deck.is_some_and(|deck| deck.plays),
            track.master,
            before == Some(*number),
            Reverse(*number),
        )
    })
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

/// `part` of the full level, from 0 to 1.
fn level(part: f64) -> u8 {
    // rounded: a cast stays from 0 to 255
    (part * f64::from(u8::MAX) + 0.5) as u8
}

/// The level that the crossfader at `at` gives `side`: full up to the middle, then in a straight
/// line to 0 at the other end. Full with no value of it.
fn side_level(side: Side, at: Option<f64>) -> u8 {
    let far = match side {
        Side::Left => at.map(|at| 1.0 - at),
        Side::Right => at,
    };
    far.map_or(u8::MAX, |far| level((2.0 * far).min(1.0)))
}

/// The level at which you hear the deck `number`: its volume times the level of its side. The volume is
/// full with no value of it.
fn deck_level(number: u8, track: &Track, crossfader: Option<f64>) -> u8 {
    let volume = track.volume.unwrap_or(1.0).clamp(0.0, 1.0);
    let side = f64::from(side_level(side_of(number), crossfader));
    level(volume * side / f64::from(u8::MAX))
}
