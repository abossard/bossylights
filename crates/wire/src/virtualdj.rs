//! The decks and the crossfader of VirtualDJ, as the desk sees them (VDJ-DECKS).

use alloc::vec::Vec;
use engine_core::{Refusal, ReportPeriod};
use serde::Serialize;

/// The link to VirtualDJ.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct VirtualDj<'a> {
    /// The time between two reports that the operator set, in ms from 1 to 1000.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub report_period: ReportPeriod,
    /// The TCP port of this desk for VirtualDJ. `None` while the desk does not listen.
    pub port: Option<u16>,
    /// `None` while VirtualDJ is not connected.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub mixer: Option<Mixer<'a>>,
}

/// The decks and the crossfader. A value that VirtualDJ did not send is `None`.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Mixer<'a> {
    /// From 0, all the way to deck 1, to 1.
    pub crossfader: Option<f64>,
    /// Each deck that VirtualDJ has, from deck 1.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub decks: Vec<Deck<'a>>,
}

/// One deck. A deck with no song keeps the values of its last song.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each one is a word of VirtualDJ or of the desk about the deck, and any of them can come together"
)]
pub struct Deck<'a> {
    /// Whether the deck has a song.
    pub loaded: bool,
    pub playing: bool,
    /// Whether it is the master deck.
    pub master: bool,
    pub title: Option<&'a str>,
    pub artist: Option<&'a str>,
    /// The length of the song in seconds.
    pub length: Option<f64>,
    /// The tempo in beats a minute, with the pitch in it.
    pub bpm: Option<f64>,
    /// The place in the song, in ms at the speed of the song file.
    pub elapsed: Option<f64>,
    /// The time to the end of the song, in ms at the pitch.
    pub remains: Option<f64>,
    /// The place in the song in beats, from its first beat.
    pub beat: Option<f64>,
    /// What the desk found for the song file of the deck. `None` while the deck has no song or
    /// VirtualDJ sent no path.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub song: Option<OnDeck>,
    /// Whether nothing plays at any time of the song: it has no cue, no cue stack for its phases, nothing
    /// recorded, and no rule of Auto-DJ while Auto-DJ is on. `false` while the song is not in the list.
    pub no_cues: bool,
    /// The Song link of the song (DECK-SHOWS): the cue stacks that This song has for the Whole
    /// song. No key while the song has none.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub link: Option<&'a [u16]>,
    /// Why the show of the song does not play, while PERFORM is on and the desk has no room for it. No
    /// key while it has room.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub no_room: Option<Refusal>,
    /// The level that the crossfader gives the show of the deck, in percent (DECK-SHOWS). No key
    /// while PERFORM is off and while the deck has no show that gives light.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub show_level: Option<u8>,
}

/// The song file of a deck, and the Song list.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum OnDeck {
    /// The desk reads the file.
    Reading,
    /// The desk cannot read the file.
    Unread,
    /// No song of the list has its audio.
    NotInList,
    /// It is no MP3 file, and the desk reads only these.
    NotMp3,
    /// The song at place `song` of the list of the same picture, counted from 0, has its audio.
    InList { song: u32 },
}
