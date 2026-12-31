//! The Song list as the picture sends it.

use crate::AudioHash;
use alloc::vec::Vec;
use cue_stacks::{Did, Take, TakeTime, Thing};
use engine_core::{
    BeatGrid, BeatGrids, CuePhase, PhaseLabel, Real, Refusal, SelectedGrid, SongLevel, SongScope,
    Text,
};
use serde::Serialize;

/// One song of the Song list: an audio file that the desk knows, or a recording (SONG-CUES).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Song<'a> {
    /// The path of the audio file on the engine. `null` for a recording: it has no file.
    pub path: Option<&'a str>,
    /// The audio hash of the file: two files with the same audio are one song.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub hash: AudioHash,
    /// The title in the tag of the file, or the name of the file when the tag has no title.
    pub title: &'a str,
    /// The artist in the tag of the file. Empty when the desk knows none.
    pub artist: &'a str,
    /// The length of the audio in ms.
    pub length: u32,
    /// The beat grid of each source that has one: VirtualDJ, the analysis and the BPM tag. A
    /// source that has none is `null`, and a song has no grid until a source stores one.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub grids: &'a BeatGrids,
    /// The grid on which the bars of the song count, in its show and on each screen. `null` while no
    /// source gives one.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub grid: Option<BeatGrid>,
    /// Each grid that the operator can select for the song, in the order in which they count
    /// (PHASE-GRID).
    #[cfg_attr(feature = "ts", ts(inline))]
    pub all_grids: Vec<SourceGrid>,
    /// Whether the song counts on the grid of the analysis, the analysis is not sure of it, and the
    /// operator did not select it.
    pub check_grid: bool,
    /// The data that another program made for the song (SONG-DATA).
    #[cfg_attr(feature = "ts", ts(inline))]
    pub data: &'a SongData,
}

/// The beat grid that one source gives a song.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SourceGrid {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub from: SelectedGrid,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub grid: BeatGrid,
    /// Whether the song counts on this one.
    pub counts: bool,
}

/// What the desk reads for a song from the files of another program.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum SongData {
    /// No data of this song.
    #[default]
    None,
    /// The data has a form that the desk does not know.
    NewForm,
    /// A file that the desk cannot read.
    Unread,
    /// The desk did not read the song yet.
    Reading,
    Read(#[cfg_attr(feature = "ts", ts(inline))] SongParts),
}

/// The grid and the phases of a song.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SongParts {
    /// The grid that the bars of the phases count on: its bar 1 is bar 0 of a phase.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub grid: BeatGrid,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub grid_from: SongSource,
    /// The confidence of the analysis in the grid, in percent. `None` where a correction
    /// decided the grid.
    pub grid_confidence: Option<u8>,
    /// The phases in the order of the song. The first one starts at 0, and the last one ends
    /// at the length of the song.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub phases: Vec<Phase>,
    /// The corrections that the phases and the grid go without.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub left_out: Vec<LeftOutCorrections>,
}

/// The corrections of a program that the desk did not take from their file.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct LeftOutCorrections {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub of: SongSource,
    /// Whether the file has a form that the desk does not know. Else the desk cannot read it.
    pub new_form: bool,
}

/// One phase of a song.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Phase {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub label: PhaseLabel,
    /// Its place among the phases of its list with this label, counted from 1.
    pub number: u16,
    /// The first bar, counted from 0. In a song with no beat grid the time `start`.
    pub start_bar: u32,
    /// The first bar after the phase. In a song with no beat grid the time `end`.
    pub end_bar: u32,
    /// In ms from the start of the song.
    pub start: u32,
    pub end: u32,
    /// In percent, 50 when the analysis does not know. `None` for a correction.
    pub confidence: Option<u8>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub from: SongSource,
    /// A correction of Bossylights whose time the analysis changed since its Save (PHASE-PROJECT).
    pub changed: bool,
}

/// The phases of a song with the corrections of the operator (PHASE-EDIT).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SongPhases {
    /// The audio hash of the song.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub song: AudioHash,
    /// In the order of the song. A phase that the operator corrected is from `Bossylights`.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub phases: Vec<Phase>,
}

/// Who says something about a song.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum SongSource {
    Bossylights,
    Musicky,
    VirtualDj,
    Analysis,
}

/// The cues of the show of one song (SONG-PLAY-RUN).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SongCues {
    /// The audio hash of the song.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub song: AudioHash,
    /// In the order of their song time.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub cues: Vec<CueTime>,
    /// The name of the take that the song plays, `null` when it plays none.
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub take: Option<Text>,
    /// The time at which the operator recorded its newest take, in ms after 1970: `null` when it has none.
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    pub recorded: Option<u64>,
}

/// One cue of the show of a song.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct CueTime {
    /// The number of the cue in the list of the song: the edits of the cues name it.
    pub cue: u16,
    /// The time in ms from the start of the song at which the cue plays.
    pub time: u32,
    /// How long it plays, in ms: `null` for a cue of an old file.
    pub length: Option<u32>,
    /// The cue stack that it plays: `null` for a cue with its own values.
    pub stack: Option<u16>,
    /// The note of the cue, empty when it has none.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub note: Text,
    /// The phase that it belongs to.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub phase: Option<CuePhase>,
    /// It keeps its time when its phase moves.
    pub pinned: bool,
    /// The Fade in in s with which the song starts it: its own one, or that of the first cue of its
    /// cue stack.
    pub fade_in: Real,
}

/// The waveform of a song, as `/song/<audio hash>/waveform` gives it (TIMELINE-VIEW). It is
/// large, so no picture has it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Waveform {
    /// The number of peaks in 1 s.
    pub rate: u32,
    /// The peaks from the start of the song. 255 is the highest peak of the song.
    pub peaks: Vec<u8>,
    /// In the order of their start.
    pub bars: Vec<BarStems>,
}

/// The light of a song at 1 of the times that `/song/<audio hash>/light/<from>/<to>/<count>` asks for, for
/// the colours of the waveform. Each colour is red, green and blue. `null`: no such light.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SongLight {
    /// The colour that most fixtures have, while at least half of the fixtures give light.
    pub most: Option<[u8; 3]>,
    /// The next colour, or the first one while fewer fixtures give light.
    pub few: Option<[u8; 3]>,
}

/// The levels of the stems from the start of a bar.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct BarStems {
    /// The start of the bar in ms from the start of the song.
    pub start: f64,
    /// Kick, bass, instruments, vocal and hihat: 255 is the level 1.
    pub levels: [u8; 5],
}

/// The song that the layout Song shows as the open song (SONG-OPEN). The engine holds it, so each
/// desk page that connects shows it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct OpenSong {
    /// The place in `songs` of the open song, counted from 0. `None` while no song is open.
    pub song: Option<u32>,
    /// The place of the Playhead in the open song, in ms from its start. 0 when a song opens.
    pub playhead: u32,
    /// Whether the Playhead runs: Play shows pressed (SONG-PLAY-RUN).
    pub runs: bool,
    /// It grows with each action that sets the place of the song that sounds, the one that gives the
    /// light, else the open one: a song opens, Play, a jump. A window sets the place of its sound
    /// then, and only then.
    pub placed: u32,
    /// The speed of the player of the desk: 1 is normal.
    pub speed: u8,
    /// Whether PERFORM is on: the Playhead follows VirtualDJ, and no press on Play, Pause or Jump
    /// moves it (SONG-PERFORM), but for `waits`.
    pub perform: bool,
    /// Whether PERFORM is on and waits for the first deck, and the player of the desk has the song: Play,
    /// Pause and Jump work, and the song sounds.
    pub waits: bool,
    /// The deck that the Playhead follows. `None` while PERFORM is off, and while no deck of
    /// VirtualDJ plays the open song.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub follows: Option<Follows>,
    /// The song that gives the light while this one is open to edit it. `None` while the open song gives
    /// the light, and while no song does.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub light: Option<SongOfLight>,
}

/// A song that gives light now, or that plays and has no cues: 1 line in Running. The song that Record live
/// stores into is first.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each one is a word of the line, and any of them can come together"
)]
pub struct PlayingSong {
    /// Its place in `songs`, counted from 0.
    pub song: u32,
    /// The deck that has it, from 1. `None` while PERFORM is off and while no deck has it.
    pub deck: Option<u8>,
    /// The level that the crossfader and the volume give its cues, in percent. `None` while PERFORM is off.
    pub level: Option<u8>,
    /// Whether it plays. Else its light stands.
    pub runs: bool,
    /// Whether its light stays on because the song that plays has no cues.
    pub stays_on: bool,
    /// Whether nothing plays at any time of the song: it has no cue, no cue stack for its phases and
    /// nothing recorded.
    pub no_cues: bool,
    /// Its cue stacks that sound now, the highest first.
    pub stacks: Vec<u16>,
    /// Whether cue stacks that the operator started have all channels of `stacks`.
    pub overridden: bool,
}

/// The song that plays, or holds its light, while another song is open (SONG-OPEN).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SongOfLight {
    /// Its place in `songs`, counted from 0.
    pub song: u32,
    /// The place of its Playhead, in ms from its start.
    pub playhead: u32,
    /// Whether its Playhead runs.
    pub runs: bool,
}

/// A deck of VirtualDJ that plays the open song (SONG-FOLLOW).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Follows {
    /// The number of the deck, from 1.
    pub deck: u8,
    /// Its pitch, in millionths of the speed of the song file: 1 000 000 is 100 %.
    pub pitch: i32,
    /// Whether VirtualDJ is connected. After a lost link the Playhead runs on.
    pub linked: bool,
    /// Whether the grid that VirtualDJ gives the song is another one than the grid on which the song
    /// counts (PHASE-GRID).
    pub other_grid: bool,
}

/// The cue stacks of the phases (SONG-SHOW): what the show file has for each label and under
/// all phases, and what This song has for the open song. A label and a scope with nothing have no
/// row.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PhaseStacks<'a> {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub show: &'a [LabelStacks],
    /// Empty while no song is open.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub song: &'a [ScopeStacks],
}

/// What the show file has for the phases with one label, and with `label` `null` under all phases.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct LabelStacks {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub label: Option<PhaseLabel>,
    pub cue_stacks: Vec<u16>,
    pub hit: Vec<u16>,
}

/// What This song has for the phases `of`. `hit` is `None` while the hit stays as a wider scope
/// or the show file has it, and empty for No hit in this song.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ScopeStacks {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub of: SongScope,
    pub cue_stacks: Vec<u16>,
    pub hit: Option<Vec<u16>>,
    pub instead: bool,
}

/// Record live of the open song (RECORD-LIVE).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct RecordLive<'a> {
    pub on: bool,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub stores: Stores,
    /// The take that the open song plays, `null` when it plays none. No key when only `tail` is
    /// other than in the last message.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional, as = "Option<Option<Take>>", inline))]
    pub take: Option<Option<&'a Take>>,
    /// The takes of the open song, in the order in which it got them. It comes with `take`.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional, inline))]
    pub takes: Option<&'a [NamedTake]>,
    /// The times in which `take` has each of its things on, as the desk plays it. No key when they are
    /// as in the last message.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional, inline))]
    pub times: Option<&'a [TakeTime]>,
    /// Why the song does not play the last pass, or why the last pass is in no take.
    #[cfg_attr(feature = "ts", ts(type = "Refusal | null"))]
    pub refused: Option<Refusal>,
    /// The actions that are in no take yet. With `take` all of them, else those that are other
    /// than in the last message.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub tail: Vec<Recorded>,
}

/// Where Record live puts what the operator does now. It is here also while Record live is off: the song
/// is the one that plays its take.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Stores {
    /// Into this song. With PERFORM on it is the master song, on the deck with the number `deck`.
    Into {
        /// Its audio hash.
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        song: AudioHash,
        deck: Option<u8>,
    },
    /// Nowhere.
    Not {
        #[cfg_attr(feature = "ts", ts(inline))]
        why: NotStored,
    },
}

/// Why Record live stores nothing now.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum NotStored {
    /// PERFORM is off, and no song is open.
    NoSong,
    /// PERFORM is off, and the Playhead of the open song holds.
    Holds,
    /// PERFORM is on, and no deck that you can hear plays.
    NoDeck,
    /// The desk reads the song file of the master deck.
    Reading,
    /// The desk cannot read the song file of the master deck.
    Unread,
    /// The song of the master deck is not in the Song list. While Record live is on, the desk adds it.
    NotInList,
    /// The song file of the master deck is no MP3 file, and the desk reads only these.
    NotMp3,
}

/// A take of a song by its number.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct NamedTake {
    pub take: u16,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    /// The song plays it.
    pub plays: bool,
}

/// An action that is in no take yet.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Recorded {
    /// Its number, counted from 0. It keeps the number when it changes.
    pub number: u32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub thing: Thing,
    /// The song time in ms.
    pub at: u32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub did: Did,
}

/// A cue stack that plays and gives no channel: the cue stack `under`, which started later, has them. Its
/// light comes back when that one stops.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct CoveredStack {
    pub stack: u16,
    pub under: u16,
}

/// A cue stack that plays while other cue stacks or the programmer have channels to which its cue gives a value.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct OverriddenStack {
    pub stack: u16,
    /// The cue stacks that have these channels. `None` is the programmer.
    pub by: Vec<Option<u16>>,
    /// Whether it has no other channel.
    pub all: bool,
}

/// A cue stack of the show of a song that sounds at the Playhead of its song (SONG-SHOW,
/// DECK-SHOWS).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SongStack {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub level: SongLevel,
    pub stack: u16,
    /// The channels that it holds, in percent of the channels that have a source.
    pub control: u8,
    /// The values that it gives in each frame at most.
    pub load: u32,
    /// The level of its fader while the take has it on: `null` in its Fade out, and for each cue
    /// stack that the take does not play.
    pub take: Option<u8>,
    /// The deck that has the song of the show, from 1. No key while PERFORM is off and while no
    /// deck has it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub deck: Option<u8>,
    /// The level that the crossfader gives the show, in percent. No key while PERFORM is off.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub show_level: Option<u8>,
}
