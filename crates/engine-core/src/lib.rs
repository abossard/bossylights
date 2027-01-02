//! The real-time core: everything that runs per tick, as calculations.
//!
//! No `std`. The clock, files and the network do not exist here, so code that would use them does
//! not compile. Time comes in as a value: the time since the engine started. The things of a show
//! have lists that grow on the heap. A frame takes none of it: what a frame needs is made before,
//! and `crates/engine/tests/allocation.rs` counts it. `crates/engine` is the thin action around this crate:
//! it reads the clock, sleeps, calls [`update`] and publishes the state.

#![cfg_attr(not(any(test, feature = "ts")), no_std)] // tests and the TypeScript types may use std
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

mod api;
mod channel;
mod clock;
mod decks;
mod fx;
mod hands;
pub mod health;
mod made;
#[path = "model/beat_grid.rs"]
mod model_beat_grid;
#[path = "model/controls.rs"]
mod model_controls;
#[path = "model/failure.rs"]
mod model_failure;
#[path = "model/kinds.rs"]
mod model_kinds;
#[path = "model/light.rs"]
mod model_light;
#[path = "model/lights.rs"]
mod model_lights;
#[path = "model/mix.rs"]
mod model_mix;
#[path = "model/output.rs"]
mod model_output;
#[path = "model/song_show.rs"]
mod model_song_show;
#[path = "model/text.rs"]
mod model_text;
use clock::Moment;
pub use clock::{
    BEATS_PER_BAR, BeatOffset, BeatTime, Bpm, BpmRange, BpmState, Clock, Decoded, Reading,
    ReportPeriod, Since, Source, SourceBeat, TempoSource, When, beats,
};
mod mix;
pub use fx::{FxFade, FxItem, FxNow, FxPlaces};
pub use mix::{
    Covers, CueMix, CueWord, End, Fade, FadeStart, GRAB_ENTRIES, Grab, GrabChange, GrabEntry,
    Grabs, InFade, Leaves, OfferLevel, Offers, PROGRAMMER_FX, Progress, Ranks, SOURCES, Side,
    SongLevel, SongPart, SongPlace, stops, unkept, wins,
};
mod output;
mod pages;
mod patch;
mod playback;
mod playhead;
mod project;
pub mod record;
pub mod room;
mod show;

pub use api::Changed;
pub use api::{
    ActionRuns, Button, ButtonDown, ButtonFunction, ButtonUp, CellControl, ChannelRuns, ChaseOrder,
    Cue, CueChannels, CueColour, CueEntry, CueGroupEntry, CueOwn, CuePosition, CueShows, CueValues,
    Draws, ExecuteControl, ExecutePage, FxAlong, FxBlend, FxEffect, FxGives, FxJoin, FxMirror,
    FxMove, FxOnBeat, FxSelection, FxShape, FxTurn, FxWhite, HeldLight, HeldPress, InputState,
    LONG_PRESS, Level, Mapping, MappingAction, OutOfRange, PageSize, Percent, Playback, Press,
    ReadyLed, Real, Regions, RunningLed, SavedCue, SavedTiming, Speed, StackChaseOrder,
    StackColour, StackFadeOut, StackPriority, StackRuns, StackSoloGroup, StackSpeed, StackTimeUnit,
    StackTiming, StoredLayout, TimeUnit, View,
};
pub use channel::{
    ADDRESSES, Aside, AtPress, Channel, ChannelLevel, ChannelNumbers, ChannelSet, Channels,
    Configured, Dimmed, Field, Flags, Followers, Follows, GrabStarts, Levels, Limited,
    MAX_UNIVERSES, Page, Pair, RawChange, RawHolds, RawRow, SourceTag, Universes, White, changes,
    dimmed, press_page,
};
pub use channel::{BLACKOUT, GROUP_MASTER, MASTER};
pub use decks::{DeckEvent, DeckFile, DeckNews, DeckSays, Decks, Moves};
pub use hands::{HandStop, Hands, Held, HoldName, SongParts, SongStops};
pub use made::{MadeChannel, MadeChannels, MadeType, Work};
pub use model_beat_grid::BeatGrid;
pub use model_controls::{Control, ControlSet, ControlValue, Controls, Setting};
pub use model_failure::{FxFault, OpenFailure, Refusal};
pub use model_kinds::{Adapter, ArtNetUniverse, Color, OutputKind};
#[cfg(feature = "test-support")]
pub use model_kinds::{EXAMPLE as TEST_STREAM_KIND, OTHER as TEST_KIND};
pub use model_light::{Gobo, Light, Position, Property, Rgb, Value, Wheel};
pub use model_lights::{LightNumber, LightRun, Lights, MAX_LIGHTS};
pub use model_mix::{GrabId, MixRules, OtherEnd};
pub use model_output::{Outcome, OutputNumber, Rate, Status, Watch};
pub use model_song_show::{
    CuePhase, PhaseCell, PhaseChange, PhaseEdit, PhaseLabel, SelectedGrid, SongCueEdit, SongScope,
    TakeEdit,
};
pub use model_text::{Serial, Text, same_name};
pub use output::{Counters, Ends, OFF_BEAT, Output, UniverseSet, gather};
pub use pages::{INTENSITIES, LIGHTS_OF_PAGE, Pages, Rows};
pub use patch::{
    Along, ChannelRun, ColourPalette, Corner, DimmerCurve, FixtureOption, FixtureOptions, Fixtures,
    Grid, GridCell, GroupMaster, Grouped, Home, Homes, Layout, Limits, Member, Members, NameChange,
    Naming, NewFixture, PaletteKind, Panel, PatchCommand, Patched, PixelOrder, Pixels,
    PositionPalette, Split, Target, Wire, Wiring,
};
pub use playback::{
    ActiveCues, ActiveRow, CHASES, CUE_STARTS, ChasePlace, CueRow, GoCue, LEVELS, Launches, Play,
    PlayEvent, PlayId, PlayPlace, PlayState, Plays, PlaysChanged, PriorityLevel, RowPress, Stop,
    StopWay, next_cue, rows_after_back, rows_after_go,
};
pub use playhead::{Course, Follow, Followed, HeardSong, Playhead, Report, SongOnDeck, Transport};
pub use project::{ChannelHold, Project, ProjectEffect, ProjectEvent, ProjectOutput, Wish};
pub use show::{NamedStack, ShowFile, ThingKind, Unopened};

use alloc::vec::Vec;
use core::num::{NonZeroU16, NonZeroU32};
use core::time::Duration;
use serde::{Deserialize, Serialize};

/// What the engine is doing now, without the levels. Sent to the UI as JSON.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each one is a switch of its own"
)]
pub struct State {
    /// Frames computed since the engine started.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub frame: u64,
    /// What the system gave the output thread. Asked once, when the thread starts.
    pub priority: Priority,
    /// While on, every channel that follows Blackout goes to its dark. The held levels
    /// stay. On while the latch is on or any connection holds it (`blackout_hold`).
    pub blackout: bool,
    /// Who keeps Blackout on: the latch and how many connections hold it.
    pub blackout_hold: BlackoutHold,
    /// How much shows of every channel that follows Master: 255 full.
    pub master: u8,
    /// How much shows of every channel that follows each group master, by its slot: 255
    /// full. The picture shows them from here, beside the group of each slot (A 37).
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    group_masters: Vec<u8>,
    /// Whether Execute is locked (Q23). The picture shows it from here.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub locked: bool,
    /// The Record option of the programmer (M7, A 126). The picture shows it from here.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub record_option: RecordOption,
    /// The outputs, by number. `None` where no output is set.
    #[cfg_attr(feature = "ts", ts(type = "Array<Output | null>"))]
    outputs: Vec<Option<Output>>,
    /// When the engine last woke, since it started.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub now: Duration,
    /// When it wakes next if no output is set: the state stays alive on this beat.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub beat: Duration,
    /// The show playing or kept, by slot.
    #[cfg_attr(feature = "ts", ts(type = "Array<Play>"))]
    plays: Plays,
    /// Whether `StopAll` stops something: a play, also the show of a song, PERFORM, or a test of an output. Only a
    /// picture has it.
    stops: bool,
    /// The Mixer's settings as this frame applies them.
    pub rules: MixRules,
    /// The start order the next hold or play takes: a later start wins.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub order: u64,
    /// The start orders kept for the launches at the clock's instant.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub launches: Launches,
    /// The beat clock, settled to the frame's time.
    #[cfg_attr(feature = "ts", ts(type = "Reading"))]
    clock: Clock,
    /// The Playhead of the open song (SONG-PLAY-RUN). The picture shows it with the open song.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    song: Playhead,
    /// The Playhead of the song that plays while another song is open to edit it (SONG-OPEN), with PERFORM
    /// off. It counts while the show of its song plays ([`Self::behind`]).
    ///
    /// | Transport | this song | the open song |
    /// | --- | --- | --- |
    /// | Open, the open song has a show | the song that was open | the new one, at its start |
    /// | Open of this song | none | this one, at its place |
    /// | Open of a third song | stays | the new one, at its start |
    /// | Pause, Jump | stays | takes it |
    /// | Play, Show, PERFORM | none | takes it |
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    behind: Option<Playhead>,
    /// PERFORM is on and waits for the first deck, and the song in the player of the desk goes on. Up to
    /// then each Playhead is as with PERFORM off.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    perform_waits: bool,
    /// The Playhead of the song on each side of the crossfader (DECK-SHOWS), in the order of
    /// [`Side::ALL`]. While PERFORM is on, the open song on a side has the same Playhead here and in
    /// `song`, so its show goes on when it opens, and when another song opens.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    sides: [Playhead; 2],
    /// The side that has the master song ([`Follow::master`]).
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    master_song: Option<Side>,
    /// The song that the people hear on a deck ([`Follow::heard`]).
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    heard: Option<HeardSong>,
    /// The song that [`Transport::Stop`] stopped. It is on a side, and it is not the master song.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    stopped: Option<[u8; 32]>,
    /// The Playhead of the look (table 5 of `design/round4/DJ-STATES.md`): the master song, or the last one that
    /// had cues while the master song has none. `None` before the first one, and while PERFORM is off.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    look: Option<Playhead>,
    /// From when on the look stands while it stays on: its FX go on at the tempo of the clock.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    stands: Option<Moment>,
    /// What the hand took from the take of the look ([`Self::look`], RECORD-LIVE).
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    hands: Hands,
    /// What the operator stopped of the shows of the songs, of no take.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    song_stops: SongStops,
    /// The level that the take gives each modifier slot in this frame, over the one of the hand.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    take: Vec<Option<u8>>,
}

impl State {
    /// A new engine's state: nothing held, no outputs.
    pub fn new(priority: Priority) -> Self {
        Self {
            frame: 0,
            priority,
            blackout: false,
            blackout_hold: BlackoutHold::NONE,
            master: u8::MAX,
            group_masters: Vec::new(),
            locked: false,
            record_option: RecordOption::ChangedAttributes,
            outputs: Vec::new(),
            now: Duration::ZERO,
            beat: BEAT,
            plays: Plays::default(),
            stops: false,
            rules: MixRules {
                other_end: OtherEnd::Reveal,
            },
            order: Launches::from(1).1,
            launches: Launches::from(1).0,
            clock: Clock::START,
            song: Playhead::START,
            behind: None,
            perform_waits: false,
            sides: [Playhead::START; 2],
            master_song: None,
            heard: None,
            stopped: None,
            look: None,
            stands: None,
            hands: Hands::NONE,
            song_stops: SongStops::NONE,
            take: alloc::vec![None; GROUP_MASTER],
        }
    }

    /// This state with room for `plays` plays, `outputs` outputs and `masters` group masters, and for
    /// `hands` things in the hand.
    #[must_use]
    pub fn with_room(self, plays: usize, outputs: usize, masters: usize, hands: usize) -> Self {
        Self {
            plays: Plays::new(plays),
            outputs: alloc::vec![None; outputs],
            group_masters: alloc::vec![u8::MAX; masters],
            take: alloc::vec![None; GROUP_MASTER + masters],
            hands: Hands::with_room(hands),
            ..self
        }
    }

    /// Goes on in the memory of `room`, which [`Self::with_room`] made larger, and leaves its own there.
    pub fn take_room(&mut self, room: &mut Self) {
        self.plays.take_room(&mut room.plays);
        for (own, new) in self.outputs.iter().zip(&mut room.outputs) {
            *new = *own;
        }
        core::mem::swap(&mut self.outputs, &mut room.outputs);
        for (own, new) in self.group_masters.iter().zip(&mut room.group_masters) {
            *new = *own;
        }
        core::mem::swap(&mut self.group_masters, &mut room.group_masters);
        self.hands.take_room(&mut room.hands);
        // each frame gives the levels of the take anew
        core::mem::swap(&mut self.take, &mut room.take);
    }

    /// A state at the time, the tempo and the beat of this one, with its settings of the Mixer, in
    /// which nothing plays, no output is set and each master is full.
    pub fn beside(&self) -> Self {
        Self {
            frame: self.frame,
            now: self.now,
            beat: self.beat,
            rules: self.rules,
            clock: self.clock,
            ..Self::new(self.priority)
        }
    }

    /// The play in the slot of `last` goes on since the start of `last`, a play of another state, and
    /// its beats go to the grid as it is now.
    pub fn start_as(&mut self, last: &Play) {
        self.plays.start_as(last);
        self.retempo();
    }

    /// The same, and it is where `last` was too: in its Fade out, and with its active cues.
    pub fn go_on(&mut self, last: &Play) {
        self.plays.go_on(last);
        self.retempo();
    }

    /// The attached output at `output`, as one immutable snapshot.
    pub fn attached_output(&self, output: OutputNumber) -> Option<Output> {
        self.outputs.get(output.slot()).copied().flatten()
    }

    /// The attached outputs, by number.
    pub fn attached_outputs(&self) -> impl Iterator<Item = (OutputNumber, Output)> {
        let outputs = self.outputs.iter().enumerate();
        outputs.filter_map(|(slot, output)| Some((OutputNumber::from_slot(slot)?, (*output)?)))
    }

    /// Installs an output schedule.
    pub fn set_output_schedule(&mut self, output: OutputNumber, schedule: Output) {
        if let Some(slot) = self.outputs.get_mut(output.slot()) {
            *slot = Some(schedule);
        }
    }

    /// Copies the state into `to`, a picture with as much room: each play with its rows of Go and Back and its cue, which
    /// `rows` gives from the plan of the play (A 146, A 147, [`Plays::set_rows`]), the cue stack of Go, and
    /// the masters and Blackout as they show in the frame ([`Self::level`]).
    /// Allocates nothing.
    pub fn show_in<I: IntoIterator<Item = ActiveRow>>(
        &self,
        to: &mut Self,
        rows: impl Fn(&Play) -> (I, Option<u16>, Option<Duration>, bool),
    ) {
        let blackout_hold =
            (self.take_level(BLACKOUT)).map_or(self.blackout_hold, |level| BlackoutHold {
                latched: level == 0,
                holders: 0,
            });
        let mut plays = core::mem::take(&mut to.plays);
        plays.copy(&self.plays);
        plays.set_rows(rows);
        let mut outputs = core::mem::take(&mut to.outputs);
        for (at, output) in outputs.iter_mut().enumerate() {
            *output = self.outputs.get(at).copied().flatten();
        }
        let mut group_masters = core::mem::take(&mut to.group_masters);
        for (slot, level) in (GROUP_MASTER..).zip(&mut group_masters) {
            *level = self.level(slot);
        }
        let mut take = core::mem::take(&mut to.take);
        for (slot, level) in take.iter_mut().enumerate() {
            *level = self.take_level(slot);
        }
        let mut hands = core::mem::replace(&mut to.hands, Hands::NONE);
        hands.copy(&self.hands);
        *to = Self {
            stops: plays.iter().any(|play| play.state.takes_stop())
                || self.performs()
                || self.outputs.iter().flatten().any(|output| output.testing),
            plays,
            outputs,
            master: self.level(MASTER),
            group_masters,
            take,
            blackout: blackout_hold.dark(),
            blackout_hold,
            hands,
            ..*self
        };
    }

    /// The room for plays, for outputs and for group masters.
    pub fn room(&self) -> [usize; 3] {
        [
            self.plays.room(),
            self.outputs.len(),
            self.group_masters.len(),
        ]
    }

    /// Whether there is room for what the hand has in `other`.
    pub fn has_room_for_hands(&self, other: &Self) -> bool {
        self.hands.has_room_for(&other.hands)
    }

    /// The level of the modifier slot `slot`: the one of the hand, and over it the one of the take of the
    /// open song (RECORD-LIVE). A group master that is not there is full.
    pub fn level(&self, slot: usize) -> u8 {
        let hand = || match slot {
            MASTER => self.master,
            BLACKOUT if self.blackout => 0,
            BLACKOUT => u8::MAX,
            group => (self.group_masters.get(group - GROUP_MASTER)).map_or(u8::MAX, |level| *level),
        };
        self.take_level(slot).unwrap_or_else(hand)
    }

    /// The level of each group master, by its slot.
    pub fn group_masters(&self) -> &[u8] {
        &self.group_masters
    }

    /// Each group master has its level of `levels`, by its slot, and is full where there is none.
    pub fn set_group_masters(&mut self, levels: &[u8]) {
        for (at, level) in self.group_masters.iter_mut().enumerate() {
            *level = levels.get(at).copied().unwrap_or(u8::MAX);
        }
    }

    /// The level that the take of the open song gives the modifier slot `slot` in this frame.
    pub fn take_level(&self, slot: usize) -> Option<u8> {
        self.take.get(slot).copied().flatten()
    }

    /// In this frame the take of the open song gives the modifier slots the levels that `write` puts in
    /// their places, which are `None` before.
    pub fn set_take_levels(&mut self, write: impl FnOnce(&Self, &mut [Option<u8>])) {
        let mut take = core::mem::take(&mut self.take);
        take.fill(None);
        write(self, &mut take);
        self.take = take;
    }

    /// The hand takes each thing of `taken`, 1 time each, from the take of the open song, up to the next action of the
    /// take on it, and gives it its level (RECORD-LIVE). A cue stack goes out in its Fade out at 0, and
    /// at once with `None`.
    pub fn hand_takes(&mut self, taken: &[(Held, Option<u8>)]) {
        self.hands.take(taken, self.look().at(self.now));
    }

    /// What the hand took from the take of the open song.
    pub const fn hands(&self) -> &Hands {
        &self.hands
    }

    /// `play` has the active cues `active`, which its plan gives.
    pub fn set_active(&mut self, play: PlayId, active: ActiveCues) {
        self.plays.set_active(play, active);
    }

    /// The show of a song that `play` plays has cues, as its plan says, or it has none, and it counts on
    /// `grid`.
    pub fn set_song_plan(&mut self, play: PlayId, has_cues: bool, grid: Option<BeatGrid>) {
        self.plays.set_song_plan(play, has_cues, grid);
    }

    /// Commits a switched schedule, carrying the old adapter status on reuse.
    pub fn commit_output_schedule(
        &mut self,
        output: OutputNumber,
        mut schedule: Output,
        reuse: bool,
    ) {
        if reuse && let Some(old) = self.attached_output(output) {
            schedule = schedule.resumed_from(old);
        }
        self.set_output_schedule(output, schedule);
    }

    /// Whether `output` has an attached schedule.
    pub fn has_output(&self, output: OutputNumber) -> bool {
        self.attached_output(output).is_some()
    }

    /// The next due output deadline, when any output is attached.
    pub fn next_output_due(&self) -> Option<Duration> {
        self.outputs
            .iter()
            .flatten()
            .map(|output| output.deadline())
            .min()
    }

    /// Copies the attached output's status and counters into a health sample.
    pub fn record_output_health(
        &self,
        output: OutputNumber,
        sample: &mut health::HealthSample,
    ) -> bool {
        let Some(attached) = self.attached_output(output) else {
            return false;
        };
        attached.record_health(sample);
        true
    }

    /// Each field of this state that a message has, with no plays: the message has them on their own
    /// ([`Self::plays_since`]). Does not copy the plays, which can be many.
    pub fn without_plays(&self) -> Self {
        Self {
            frame: self.frame,
            blackout: self.blackout,
            blackout_hold: self.blackout_hold,
            master: self.master,
            outputs: self.outputs.clone(),
            stops: self.stops,
            ..self.beside()
        }
    }

    /// The plays that a picture has other than the one with the state `last`. `None` when it has the same.
    pub fn plays_since(&self, last: &Self) -> Option<PlaysChanged> {
        let since = self.plays.since(&last.plays);
        (!since.changed.is_empty() || !since.ended.is_empty()).then_some(since)
    }

    /// Every play the performance still owns, in slot order.
    pub fn active_plays(&self) -> impl Iterator<Item = &Play> {
        self.plays.iter()
    }

    /// Every playing or kept play the Mixer hears, by slot ([`Plays::sounding`]). The
    /// show of a song is one of them while it gives light. At the level 0 only the master song is, with its
    /// take ([`Self::parts_of`]).
    pub fn sounding_plays(&self) -> impl Iterator<Item = &Play> {
        self.plays.sounding(|song| self.lit_since(song))
    }

    /// The places of [`Self::sounding_plays`] from the lowest into `places` ([`Plays::sort`]).
    pub fn sort_sounding(&self, places: &mut Vec<PlayPlace>) {
        self.plays.sort(|song| self.lit_since(song), places);
    }

    fn lit_since(&self, song: &[u8; 32]) -> Option<(bool, Duration)> {
        let looks = self.look().song().as_ref() == Some(song);
        let lit = self.lit(song).filter(|lit| looks || lit.level() > 0)?;
        Some((looks, lit.from))
    }

    /// Whether the show of `song` gives light now, and how (DECK-SHOWS): `None` while it gives none.
    ///
    /// | PERFORM | The show | It gives light |
    /// |---|---|---|
    /// | off | the open song | from the first run of its Playhead, at the full level |
    /// | on | a song on a side of the crossfader | from the first run of its Playhead, while its deck plays. After it, as [`MixRules::other_end`] says |
    /// | on | the master song | also while its deck does not play or no deck has it |
    /// | on, and the master song has no cues | the last master song that had cues | always, at the full level |
    /// | on, with no master song | the open song | also while its deck does not play or no deck has it, and no other show gives light at a level above 0 |
    ///
    /// The level is the one that VirtualDJ says about the song. At the level 0 the show offers only its take.
    /// Each view that says what a show does asks this.
    pub fn lit(&self, song: &[u8; 32]) -> Option<Lit> {
        if !self.song.perform() {
            let playhead =
                Some(self.leads()).filter(|leads| leads.song().as_ref() == Some(song))?;
            return Some(Lit {
                side: Side::Left,
                crossfader: None,
                deck: None,
                from: playhead.ran()?,
            });
        }
        if let Some(look) = self.stays_on() {
            if self.leads().song().as_ref() == Some(song) {
                return None;
            }
            if look.song().as_ref() == Some(song) {
                return Some(Lit {
                    // the show of the master song is empty, so its side is free
                    side: self.master_song?,
                    crossfader: Some(u8::MAX),
                    deck: look.followed().map(|deck| deck.number),
                    from: look.ran()?,
                });
            }
        }
        let open = || self.is_open(song).then_some(self.song);
        let lit = |side, playhead: Playhead, from| Lit {
            side,
            crossfader: Some(playhead.level()),
            deck: playhead.followed().map(|deck| deck.number),
            from,
        };
        let side = self.side_with(song);
        if let Some(side) = side
            && let Some(from) = self.lit_from(side)
        {
            return Some(lit(side, *side.of(&self.sides), from));
        }
        if self.master_song.is_some() {
            return None;
        }
        let another = |side: Side| {
            let playhead = side.of(&self.sides);
            let song = playhead.song();
            let plays = || (self.plays.iter()).any(|play| play.song.is_some() && play.song == song);
            playhead.level() > 0 && self.lit_from(side).is_some() && plays()
        };
        let playhead = open().filter(|_| !Side::ALL.into_iter().any(another))?;
        Some(lit(side.unwrap_or(Side::Left), playhead, playhead.ran()?))
    }

    /// From when on the show of the song on `side` gives light, as the deck of the side says it.
    fn lit_from(&self, side: Side) -> Option<Duration> {
        let playhead = side.of(&self.sides);
        let plays = playhead.followed().is_some_and(|deck| deck.plays);
        let stays = matches!(self.rules.other_end, OtherEnd::Stay);
        let is_master = self.master_song == Some(side);
        let stopped = self.stopped.is_some() && playhead.song() == self.stopped;
        (playhead.ran()).filter(|_| !stopped && (plays || stays || is_master))
    }

    /// `song`, while it is on a side and is not the master song.
    fn beside_master(&self, song: Option<[u8; 32]>) -> Option<[u8; 32]> {
        song.filter(|song| {
            let side = self.side_with(song);
            side.is_some() && side != self.master_song
        })
    }

    /// The side of the crossfader that has `song`.
    fn side_with(&self, song: &[u8; 32]) -> Option<Side> {
        let has = |side: &Side| side.of(&self.sides).song().as_ref() == Some(song);
        Side::ALL.into_iter().find(has)
    }

    /// Whether `song` is the open song.
    fn is_open(&self, song: &[u8; 32]) -> bool {
        self.song.song().as_ref() == Some(song)
    }

    /// Whether the show of the song of `playhead` plays.
    fn has_show(&self, playhead: Playhead) -> bool {
        (self.plays.iter()).any(|play| play.song.is_some() && play.song == playhead.song())
    }

    /// Whether the show of the song of `playhead` plays and has cues.
    fn has_cues(&self, playhead: Playhead) -> bool {
        (self.plays.iter())
            .any(|play| play.song.is_some() && play.song == playhead.song() && play.has_cues)
    }

    /// The Playhead of the song that has the hand and its take: the look, and the song of [`Self::leads`] while
    /// there is no look.
    pub fn look(&self) -> Playhead {
        self.look.unwrap_or_else(|| self.leads())
    }

    /// The Playhead of the song whose light stays on because the master song has no cues.
    pub fn stays_on(&self) -> Option<Playhead> {
        self.look.filter(|look| look.song() != self.leads().song())
    }

    /// The clock takes the tempo and the beat of the song that the people hear: the one on a deck of VirtualDJ
    /// that plays, and with no such deck the one that the desk plays itself. The beat grid of its show counts,
    /// because the operator can select it, and for a deck else the one of VirtualDJ. While no song plays, the
    /// last tempo goes on.
    pub fn settle_tempo(&mut self) {
        let deck = self.heard.filter(|heard| heard.course.runs());
        let here = self.behind().unwrap_or(self.song);
        let here = (deck.is_none() && here.runs()).then_some(here);
        let song = match here {
            Some(here) => here.song(),
            None => (self.master_song).and_then(|side| side.of(&self.sides).song()),
        };
        let own = (self.plays.iter())
            .find(|play| play.song.is_some() && play.song == song)
            .and_then(|play| play.grid);
        let heard = match here {
            Some(here) => own.map(|grid| (grid, here.course())),
            None => deck.and_then(|deck| Some((own.or(deck.grid)?, deck.course))),
        };
        self.clock = self.clock.plays(here.is_some() && heard.is_some());
        if let Some((grid, course)) = heard {
            self.clock = self.clock.song(grid, course);
        }
    }

    /// The look at the engine time `at`, after the songs, their cues or PERFORM changed. A song that stays on
    /// follows its deck while the people hear it, and else it stands. Another song has its complete take.
    pub fn settle_look(&mut self, at: Duration) {
        self.new_look(self.look().song(), at);
    }

    /// The same, when the song `had` had the hand and its take before the change.
    fn new_look(&mut self, had: Option<[u8; 32]>, at: Duration) {
        let leads = self.leads();
        self.look = if !self.song.perform() || self.master_song.is_none() {
            None
        } else if self.has_cues(leads) {
            Some(leads)
        } else {
            (self.stays_on().filter(|look| self.has_cues(*look))).map(|look| {
                let on_side = |side: &&Playhead| side.song() == look.song() && side.is_heard();
                (self.sides.iter().find(on_side)).map_or_else(|| look.stands(at), |side| *side)
            })
        };
        let stands = self.stays_on().is_some_and(|look| !look.is_heard());
        self.stands = stands.then(|| self.stands.unwrap_or_else(|| self.clock.moment(at)));
        if self.look().song() != had {
            self.hands.clear();
        }
    }

    /// The Playhead of the song that plays while another song is open to edit it (SONG-OPEN). `None`
    /// while the open song has the light, while PERFORM is on, because then the decks say what plays, and for
    /// a song that never ran.
    pub fn behind(&self) -> Option<Playhead> {
        let plays = |behind: &Playhead| behind.ran().is_some() && self.has_show(*behind);
        self.behind.filter(plays)
    }

    /// The song that ran to the end of its file in the player of the desk, until the next Play or another
    /// song.
    pub fn ended_song(&self) -> Option<[u8; 32]> {
        let playheads = [self.behind, Some(self.song)].into_iter().flatten();
        playheads
            .filter(|playhead| playhead.ended())
            .find_map(Playhead::song)
    }

    /// The Playhead of the song that plays. While PERFORM is on, it is the master song,
    /// and the open song before the first one. While PERFORM is off, it is the song that plays, and never
    /// the one that the operator opened beside it (SONG-OPEN).
    pub fn leads(&self) -> Playhead {
        match self.master_song.filter(|_| self.song.perform()) {
            Some(side) => *side.of(&self.sides),
            None => self.behind().unwrap_or(self.song),
        }
    }

    /// The Playhead of the song that Record live stores the presses into: the song of [`Self::leads`], also at
    /// the place of a deck that the people do not hear now.
    pub fn of_presses(&self) -> Playhead {
        self.leads().of_presses()
    }

    /// The Playhead of the song on each side of the crossfader, in the order of [`Side::ALL`].
    pub const fn sides(&self) -> &[Playhead; 2] {
        &self.sides
    }

    /// Whether `play` plays the show of the song that has the hand and its take.
    pub fn plays_led(&self, play: &Play) -> bool {
        play.song.is_some() && play.song == self.look().song()
    }

    /// The song `song` opens. The show of the song that plays goes on, and the open song gets its light
    /// with Play. While PERFORM is on, the show of a song on a deck goes on.
    fn open(&mut self, song: Option<[u8; 32]>) {
        if self.song.song() == song {
            return;
        }
        let opened = self.song.after(Transport::Open(song), self.now);
        if self.song.perform() {
            let side = song.and_then(|song| self.side_with(&song));
            self.song = side.map_or(opened, |side| *side.of(&self.sides));
            return;
        }
        let leads = self.leads();
        let comes_back = leads.song() == song;
        self.behind = Some(leads).filter(|leads| !comes_back && self.has_show(*leads));
        self.song = if comes_back {
            leads.heard(self.song.hearing(), self.now)
        } else {
            opened
        };
    }

    /// The side whose place `play`, the show of a song, has in the Mixer ([`SongPart::side`]).
    pub fn side_of(&self, play: &Play) -> Side {
        (play.song.and_then(|song| self.lit(&song))).map_or(Side::Left, |lit| lit.side)
    }

    /// The level of the show that gives light on each side. A show at the level 0 offers nothing, and
    /// another show can have its side.
    fn show_levels(&self) -> [u8; 2] {
        let mut levels = [u8::MAX; 2];
        let lit = (self.plays.iter()).filter_map(|play| self.lit(&play.song?));
        for lit in lit.filter(|lit| lit.level() > 0) {
            let [left, right] = &mut levels;
            *match lit.side {
                Side::Left => left,
                Side::Right => right,
            } = lit.level();
        }
        levels
    }

    /// The play currently occupying `slot`.
    pub fn play_at(&self, slot: usize) -> Option<&Play> {
        self.plays.at(slot)
    }

    /// Whether a play currently occupies `slot`.
    pub fn has_play(&self, slot: usize) -> bool {
        self.plays.has(slot)
    }

    /// Whether a plan for `play` can still install.
    pub fn takes_plan(&self, play: PlayId) -> bool {
        self.plays.takes_plan(play)
    }

    /// The tempo and the place in the beat, as the picture shows them.
    pub fn tempo(&self) -> Reading {
        self.clock.reading()
    }

    /// The beat clock, settled to the time of the frame.
    pub fn clock(&self) -> &Clock {
        &self.clock
    }

    /// The time from `begun` to the frame now.
    pub fn since(&self, begun: Duration) -> Duration {
        self.now.saturating_sub(begun)
    }

    /// The Playhead of the open song (SONG-PLAY-RUN).
    pub const fn playhead(&self) -> Playhead {
        self.song
    }

    /// The Playhead at which `play` samples: `None` for a cue stack, and for the show of a song that
    /// no deck has any more.
    pub fn playhead_of(&self, play: &Play) -> Option<Playhead> {
        let song = play.song?;
        if let Some(look) = self.look.filter(|look| look.song() == Some(song)) {
            return Some(look);
        }
        let on_side = || Some(*self.side_with(&song)?.of(&self.sides));
        let own = [Some(self.song), self.behind()].into_iter().flatten();
        let own = || {
            own.into_iter()
                .find(|playhead| playhead.song() == Some(song))
        };
        // with PERFORM on, the song on a side gives the light, also when it is open too
        if self.song.perform() {
            on_side().or_else(own)
        } else {
            own().or_else(on_side)
        }
    }

    /// The parts of `play`, the show of a song, that sound: only the look plays its take.
    /// A cue stack has no such parts.
    pub fn parts_of(&self, play: &Play) -> SongParts<'_> {
        let shines = |song: [u8; 32]| self.lit(&song).is_some_and(|lit| lit.level() > 0);
        SongParts {
            cues: play.song.is_some_and(shines),
            take: self.plays_led(play).then_some(&self.hands),
            runs_on: (self.stands.filter(|_| self.plays_led(play)))
                .map_or(Since::ZERO, |moment| self.clock.since(moment)),
            stops: (&self.song_stops, play.song.unwrap_or_default()),
        }
    }

    /// VirtualDJ said `follow` at the engine time `at`: while PERFORM is on, each Playhead follows its deck (SONG-FOLLOW,
    /// DECK-SHOWS). A song that comes to a side brings the Playhead that it has, from the other side or
    /// as the open song: so its show goes on. Else it gets a new one.
    pub fn hear(&mut self, follow: Follow, at: Duration) {
        let (perform, now) = (self.song.perform(), self.now);
        let had = self.look().song();
        let [left, right] = self.sides;
        let before = [Some(left), Some(right), perform.then_some(self.song)];
        let stops = &mut self.song_stops;
        self.sides = follow.sides.map(|on| {
            let has = |playhead: &Playhead| on.song.is_some() && playhead.song() == on.song;
            let had = before.into_iter().flatten().find(has);
            // a song that comes to a side again has each cue stack again
            if had.is_none() {
                stops.forget(|song| on.song == Some(song));
            }
            had.unwrap_or(Playhead::new(on.song, perform))
                .heard((on, follow.linked), now)
        });
        self.song = self.song.heard((follow.open, follow.linked), now);
        self.clock = self.clock.linked(follow.linked);
        self.master_song = follow.master;
        self.heard = follow.heard;
        self.stopped = self.beside_master(self.stopped);
        self.join_open();
        self.new_look(had, at);
        if self.perform_waits && self.deck_lights() {
            self.perform_waits = false;
            self.transport(Transport::Perform(true));
        }
    }

    /// The Playheads after `transport`. PERFORM waits for the first deck while the player of the desk plays a
    /// song, and it leaves this song as it is when it goes off before that.
    fn transport(&mut self, transport: Transport) {
        let (now, performed) = (self.now, self.song.perform());
        if let Transport::Perform(on) = transport {
            let waits = on && self.player_leads();
            let waited = core::mem::replace(&mut self.perform_waits, waits);
            if waits || waited && !on {
                return;
            }
        }
        if let Transport::StopStack { song, stack } = transport {
            let sides = self.sides.into_iter().chain([self.song]).chain(self.behind);
            let mut each = [self.look()].into_iter().chain(sides);
            if let Some(playhead) = each.find(|each| each.song() == Some(song)) {
                self.song_stops.push(song, stack, playhead.at(now));
            }
            return;
        }
        let had = self.look().song();
        match transport {
            Transport::Open(song) => self.open(song),
            Transport::StopStack { .. } => {}
            Transport::Jump(_) | Transport::End(_) => {
                self.song = self.song.after(transport, now);
            }
            // the player has 1 speed, 1 Pause and 1 sound, also for the song that plays while another one
            // is open
            Transport::Pause | Transport::Speed(_) | Transport::Sound { .. } => {
                self.behind = self.behind.map(|behind| behind.after(transport, now));
                self.song = self.song.after(transport, now);
            }
            Transport::Stop(song) => {
                self.stopped = self.beside_master(Some(song));
                self.look = self.look.filter(|look| look.song() != Some(song));
            }
            Transport::Play | Transport::Show | Transport::Perform(_) => {
                self.behind = None;
                self.song = self.song.after(transport, now);
            }
        }
        // only PERFORM moves the Playhead of a song on a deck, and the shows start with it
        if self.song.perform() != performed {
            self.sides = (self.sides).map(|side| side.after(transport, now).with_new_show(now));
            self.stopped = None;
            self.look = None;
        }
        self.join_open();
        self.new_look(had, now);
        let keeps_hands = match transport {
            Transport::Jump(_) => self.behind().is_some(),
            Transport::Open(_)
            | Transport::Pause
            | Transport::Perform(false)
            | Transport::Show
            | Transport::Speed(_)
            | Transport::Sound { .. }
            | Transport::Stop(_)
            | Transport::StopStack { .. }
            | Transport::End(_) => true,
            Transport::Perform(true) => performed,
            Transport::Play => false,
        };
        if !keeps_hands {
            self.hands.clear();
            self.song_stops = SongStops::NONE;
        }
    }

    /// Whether PERFORM is on, also while it waits for the first deck.
    pub const fn performs(&self) -> bool {
        self.song.perform() || self.perform_waits
    }

    /// Whether the song is in the player of the desk, also when PERFORM comes on now: it plays there, or
    /// PERFORM waits already. From the first deck on, the decks have it.
    pub fn player_leads(&self) -> bool {
        let plays = || !self.song.perform() && self.leads().runs() && !self.deck_lights();
        self.perform_waits || plays()
    }

    /// Whether a song on a side of the crossfader plays on its deck, at a level above 0.
    fn deck_lights(&self) -> bool {
        self.sides.into_iter().any(Playhead::is_heard)
    }

    /// Whether a deck of VirtualDJ plays a song that the desk follows.
    pub fn deck_plays(&self) -> bool {
        let plays = |playhead: Playhead| playhead.followed().is_some_and(|deck| deck.plays);
        self.sides.into_iter().chain([self.song]).any(plays)
    }

    /// While PERFORM is on, the open song on a side has 1 Playhead, which follows the deck of the side:
    /// also between a song that opens and the first word of VirtualDJ about it as the open song. The song that
    /// the people heard last has 2: its light stands, and the open song goes with the deck.
    fn join_open(&mut self) {
        let open = self.song.song().filter(|_| self.song.perform());
        let on_side = |side: &&mut Playhead| {
            open.is_some() && side.song() == open && side.last_heard().is_none()
        };
        if let Some(side) = self.sides.iter_mut().find(on_side) {
            self.song = self.song.heard(side.hearing(), self.now);
            *side = self.song;
        }
    }

    /// The Playhead is at its place of this frame: after a jump back the hand keeps what it took later in
    /// the song ([`Hands::at`]).
    pub fn loop_hands(&mut self) {
        let (look, now) = (self.look(), self.now);
        self.hands.at(look.at(now));
        if let Some(song) = look.song() {
            self.song_stops.back(song, look.at(now));
        }
    }

    /// The time and the beats since its start at which `play` samples now (CHASE-BEATS): the
    /// Playhead for the show of a song (SONG-PLAY-RUN), else since it began.
    pub fn sample_since(&self, play: &Play) -> Since {
        match (self.playhead_of(play), play.song) {
            (Some(playhead), _) => playhead.at(self.now).into(),
            (None, Some(_)) => Duration::ZERO.into(),
            (None, None) => play.since(&self.clock, self.now),
        }
    }
}

/// The output thread's priority, as the system answered when the thread started.
///
/// ```text
/// start the thread -> ask for real-time -> granted ----------> RealTime
///                                       -> refused ----------> BestEffort { Refused }
///                                       -> no such policy ---> BestEffort { NotSupported }
/// ```
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Priority {
    /// The system's real-time class: the thread wakes on time.
    RealTime,
    /// The default class: the thread may wake late.
    BestEffort { reason: BestEffort },
}

/// Why the output thread runs best effort.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum BestEffort {
    /// The system said no. `code` is its answer: a Mach `kern_return_t` or an `errno`.
    Refused { code: i32 },
    /// This system has no real-time policy we know how to ask for.
    NotSupported,
}

/// Who keeps Blackout on: the latch, and how many connections hold it. The front counts
/// them (`docs/design/channel-model.md`, slot 1).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct BlackoutHold {
    pub latched: bool,
    pub holders: u32,
}

impl BlackoutHold {
    /// Nobody keeps it on.
    pub const NONE: Self = Self {
        latched: false,
        holders: 0,
    };

    /// Dark while the latch is on or any connection holds it.
    pub const fn dark(self) -> bool {
        self.latched || self.holders > 0
    }
}

/// The Record option of the programmer (M7, A 126): which values Record stores.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum RecordOption {
    /// Only the values that the programmer holds: the mode of a new desk.
    #[default]
    ChangedAttributes,
    /// Each attribute of each fixture that the programmer holds a value on, with the value
    /// of the output before the Grand Master, the group masters and Blackout.
    TouchedFixtures,
    /// Each attribute of each fixture, with the value of the output before the Grand
    /// Master, the group masters and Blackout.
    FullOutput,
}

/// What a client may send: the closed list, numbers as sent. The engine front checks it
/// against the project ([`Project::update`]); only that makes an [`EngineCommand`].
/// No heap: `Patch` carries its four names in place, and `SetGroup` its members.
/// Moved once per request, off the tick thread. The trace of a MIDI controller writes it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Command {
    /// Hold a channel at a level. It wins over the light that writes it.
    SetChannel { channel: ChannelNumbers, value: u8 },
    /// Let a channel go: the light that writes it shows again, else zero.
    ReleaseChannel { channel: ChannelNumbers },
    /// Let every raw channel go.
    ReleaseChannels,
    /// Hold each channel of `channels` of each fixture that `target` names at `value`, all in
    /// one frame: the attribute Channels of the programmer. `channels` is a list of runs from
    /// the first number to the last one, counted from 1 in the fixture. A fixture that has no
    /// such channel refuses it, and then no channel changes.
    SetChannels {
        target: Target,
        #[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))]
        channels: ChannelRuns,
        value: u8,
    },
    /// Let each channel of `channels` of each fixture that `target` names go,
    /// all from the same frame. Each fade channel goes from its held value to the value below
    /// in `fade` seconds, and the other channels jump (M20).
    ReleaseFixtureChannels {
        target: Target,
        #[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))]
        channels: ChannelRuns,
        fade: Real,
    },
    /// Let every play, every direct hold and every raw channel go. Blackout, Master and
    /// tempo stay. While PERFORM is on, the shows of the songs go on, and the take of the song that plays
    /// has each thing again that the hand took (RECORD-LIVE).
    ReleaseAll,
    /// A press of this connection on Blackout goes down (`on`), or comes up. With Flash it holds
    /// Blackout while it is down. With Hybrid a tap also changes the latch, and a long press ends a
    /// latch that was on. With Toggle each press changes the latch, and its release does nothing.
    /// A press shorter than 350 ms is a tap, on the clock of the engine (A 35).
    ///
    /// While the latch is on or any connection holds, every channel that follows Blackout goes to
    /// its dark: dimmers, emitters no dimmer carries, shutters with a Closed range. Fog, motion and
    /// the rest stay. The held levels stay and come back when off. A connection that closes lets
    /// its hold go in the next frame, and the latch stays.
    Blackout {
        on: bool,
        #[serde(default = "Press::flash")]
        #[cfg_attr(feature = "ts", ts(as = "Option<Press>", optional))]
        press: Press,
    },
    /// How much shows of every channel that follows Master, 255 full: a dimmer at 70%
    /// under Master at 50% sends 35%. Full when the engine starts.
    SetMaster { level: u8 },
    /// Add a group master for the group `group` in Playback, at full (A 37). Nothing
    /// happens if the group has one.
    AddGroupMaster {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
    },
    /// Remove the group master of the group `group`: its fixtures are at full under it, and its
    /// cell of Execute and its mapping go (MASTER-REMOVE). The group stays. Nothing happens if
    /// the group has none. Refused with `Locked` while Execute is locked.
    RemoveGroupMaster {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
    },
    /// How much shows of the intensity of each fixture of the group `group` under its
    /// group master, 255 full. It multiplies with Master and with each other group master
    /// of the fixture (A 37).
    SetGroupMaster {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
        level: u8,
    },
    /// Add an output, or replace the one with this number. Its counters start at zero.
    /// Without a rate, the kind's default.
    SetOutput {
        output: OutputNumber,
        kind: OutputKind,
        #[cfg_attr(feature = "ts", ts(type = "Array<number>"))]
        universes: UniverseSet,
        rate: Option<Rate>,
    },
    /// Add an output at the first free number, with the default rate of its kind. Refused with
    /// `NoSuchOutput` when each number has an output.
    AddOutput {
        kind: OutputKind,
        #[cfg_attr(feature = "ts", ts(type = "Array<number>"))]
        universes: UniverseSet,
    },
    /// Remove an output. Nothing happens if there is none.
    RemoveOutput { output: OutputNumber },
    /// Try an output, also one with no universe and no fixture: from now on it sends its test, and
    /// not the light of the show. The channels `channels` of the test, counted from 1 on the first
    /// 512 channels of the output, get `value`, and each other channel stays: 0 at first. Blackout
    /// takes a test to 0, the Grand Master does not change it, and each other output stays the same.
    TestChannels {
        output: OutputNumber,
        #[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))]
        channels: ChannelRuns,
        value: u8,
    },
    /// The output sends the light of the show again. `ReleaseAll` ends each test too.
    EndTest { output: OutputNumber },
    /// Add a fixture of the library in one of its modes, from `at` on. The reply carries
    /// its number. A fixture on any of the same channels is refused (`Overlaps`).
    Patch {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        maker: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        model: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        mode: Text,
        at: ChannelNumbers,
    },
    /// Add `quantity` fixtures one after the other, the first at `at`: all or none. The first fixture
    /// with a name has the name `name`, and the next ones have "`name` 2", "`name` 3" and so on. More
    /// than one that are the first have "`name` 1", "`name` 2" and so on. Each one after the first goes
    /// to the next free place, past the fixtures that are there. With no `into`, the fixtures with this
    /// name and this type are a group, from the second one on: not when the operator put them into
    /// another group. The reply carries the number of the first, and with more than one all numbers.
    PatchMany {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        maker: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        model: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        mode: Text,
        at: ChannelNumbers,
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        quantity: NonZeroU16,
        /// The group that they go into. A group that is not there is a new one.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(type = "string", optional))]
        into: Option<Text>,
        /// The number of the first one, and each other one has the next number. With none, they get
        /// the numbers after the highest one. Refused with `NumberInUse`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(type = "number", optional))]
        number: Option<NonZeroU32>,
        /// What the engine does with the name.
        #[serde(default, skip_serializing_if = "Naming::is_group")]
        #[cfg_attr(feature = "ts", ts(as = "Option<Naming>", optional))]
        naming: Naming,
    },
    /// Add a generic strip of `pixels` pixels, each red, green, blue (and white for
    /// `Rgbw`), from `at` on: one light per pixel, no definition file. As `Patch` otherwise.
    PatchStrip {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        pixels: Pixels,
        color: Color,
        at: ChannelNumbers,
    },
    /// Add `quantity` generic pixel panels, the first at `at`, as `PatchMany` adds fixtures: one
    /// light per pixel, row by row from the top left, wherever the wire starts. With no `into` and
    /// with `Group` as `naming`, each has a group with the name of the panel, or that name and " 2" and
    /// so on when a group has it.
    PatchPanel {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        panel: Panel,
        at: ChannelNumbers,
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        quantity: NonZeroU16,
        /// The group that they go into. A group that is not there is a new one.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(type = "string", optional))]
        into: Option<Text>,
        /// The number of the first one, and each other one has the next number. With none, they get
        /// the numbers after the highest one. Refused with `NumberInUse`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(type = "number", optional))]
        number: Option<NonZeroU32>,
        /// What the engine does with the name.
        #[serde(default, skip_serializing_if = "Naming::is_group")]
        #[cfg_attr(feature = "ts", ts(as = "Option<Naming>", optional))]
        naming: Naming,
    },
    /// Give fixtures a new address. The first one, by its address of now, goes to `at`, and the
    /// others keep their distance to it. Refused with `Overlaps` when another fixture is there.
    /// With `in_line` they go one after the other, each to the next place that is free. Their
    /// lights keep their numbers and held values.
    Move {
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
        at: ChannelNumbers,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(as = "Option<bool>", optional))]
        in_line: bool,
    },
    /// Copy fixtures, `quantity` copies of each: all or none. They go in the order of their
    /// addresses, the first one to `at`. 1 copy of several fixtures keeps the distances between them, and more
    /// copies go one after the other, each to the next free place. A copy
    /// has the type, the mode, the options and the groups of its fixture, the next free number after its
    /// name, for example "Wash 8", and the same light in each cue: answered `Copied`.
    CopyFixtures {
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
        at: ChannelNumbers,
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        quantity: NonZeroU16,
    },
    /// Give fixtures another mode of their type, or another type of the library. Each keeps its
    /// number, name, groups, options and cues: the values of a cue go to the channels of the new
    /// mode by attribute. Each keeps its address too when there is room, else it goes to the
    /// next free place. The programmer keeps its values while a fixture has as many lights as before.
    ChangeType {
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        maker: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        model: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        mode: Text,
    },
    /// Give pixel panels another size, other pixels or another wiring, as `ChangeType` gives a
    /// type. Each pixel keeps its light by its place on the panel. The programmer keeps its values
    /// too while the panel has as many columns and rows as before. Refused with `NoSuchFixture`
    /// for a fixture that is no pixel panel.
    ChangePanel {
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
        panel: Panel,
    },
    /// Make the fixture type `name` with `channels`, for this show. Refused with `InvalidName` when another
    /// type has the name, also in other letters.
    MakeType {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        #[cfg_attr(feature = "ts", ts(type = "MadeChannel[]"))]
        channels: MadeChannels,
    },
    /// Give the type `id` that the operator made another name or other channels. Each fixture of the type
    /// follows, as with `ChangeType`. Refused as `MakeType` and `ChangeType` are.
    EditType {
        id: u32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(type = "string", optional))]
        name: Option<Text>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(type = "MadeChannel[]", optional))]
        channels: Option<MadeChannels>,
    },
    /// Remove fixtures. The held values of their lights go.
    Unpatch {
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
    },
    /// Give fixtures the name `name`. More than one get a number after it, as with `PatchMany`,
    /// in the order of the list: from the number at the end of `name` on, when it has one. They go into the group with this name as new ones do. The group with the
    /// name that they had together gets the new name, when it has only these fixtures.
    Rename {
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// Give fixtures the numbers from `first` on, in the order of their addresses. Refused with
    /// `NumberInUse` when another fixture has one of them.
    SetNumbers {
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        first: NonZeroU32,
    },
    /// Change one option of fixtures. The others stay.
    SetOption {
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
        #[cfg_attr(feature = "ts", ts(inline))]
        option: FixtureOption,
    },
    /// `SetProperty` of an intensity: 0 to 65 535 is 0 to 1.
    SetIntensity { target: Target, intensity: u16 },
    /// `SetProperty` of a colour, 16 bits each.
    SetColour {
        target: Target,
        red: u16,
        green: u16,
        blue: u16,
    },
    /// `ReleaseProperty` of the colour.
    ReleaseColour { target: Target },
    /// Grab a property of a light, or of every light of a fixture or a group, in the
    /// programmer: answered `Grabbed` with its grab, the latest start. It holds until a release or
    /// a new grab. A colour is complete: each control that is a part of the colour is let go.
    SetProperty { target: Target, value: Value },
    /// Grab a property of each light of the group `group` in the programmer: `from` at its first fixture, `to` at
    /// its last one, and the values between them for the others. A cue keeps the 2 ends, so a fixture that
    /// comes into the group or leaves it changes the values of the others. A position is the one of a head with 540
    /// and 270 degrees.
    Spread {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
        from: Value,
        to: Value,
    },
    /// Grab in the programmer what the palette with this id has, for the fixtures and the group of `target`. A cue
    /// keeps the palette, so new values of the palette change the cue. A light that has none of its properties stays as it is.
    HoldPalette { target: Target, palette: u32 },
    /// Let every direct hold of `property` go on the lights `target` names: each shows
    /// what plays underneath, else the definition's default. The plays stay. Each fade
    /// channel goes from its value at the output to the value below in `fade` seconds, the
    /// Fade of the programmer, and the other channels jump (M22, A 65).
    ReleaseProperty {
        target: Target,
        property: Property,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(optional = nullable))]
        fade: Real,
    },
    /// The Release of the programmer: let every direct hold of each property go on the
    /// lights `target` names, and each raw channel of their fixtures, in one step. As `ReleaseProperty` otherwise: each fade channel
    /// starts its fade at the same frame, and no property shows a value between (A 65).
    /// With no `target` it lets go of each value of the programmer (RELEASE-NOTHING).
    Release { target: Option<Target>, fade: Real },
    /// Make a group, or replace the one of this name. Its members are lights or fixtures,
    /// in the order given, each patched. Unpatching a fixture takes it out of its groups.
    /// A new group is a list: a grid of one row, its members in their order. On a name that
    /// is in use, each member that stays keeps its cell (STORE-REPLACES).
    SetGroup {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        #[cfg_attr(feature = "ts", ts(type = "Array<Member>"))]
        members: Members,
    },
    /// Put fixtures into a group, after the members that are there. A fixture that is there already, also
    /// with only some of its heads, stays as it is. A group that is not there is a new one. With no
    /// `group` it is a new one, also with no fixture: answered `Made`. Its name is the one of its fixtures
    /// beside their numbers ("Wash"), and else the first free name "Group 1".
    AddToGroup {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(type = "string", optional))]
        group: Option<Text>,
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
    },
    /// Take fixtures out of a group, each with all its heads. The other members stay.
    RemoveFromGroup {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
    },
    /// Make a colour palette, or replace the one of this name. It holds one general
    /// colour, 16 bits each (M8).
    SetColourPalette {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        red: u16,
        green: u16,
        blue: u16,
    },
    /// Make a colour palette of each of the 10 basic colours, but not of one whose name a colour
    /// palette has. Refused as `SetColourPalette`.
    AddBasicColours,
    /// `SetColourPalette` with the values of the controls that are a part of the colour, for
    /// example of an amber LED (ALL-FADERS).
    StoreColourPalette {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        colour: Rgb,
        #[cfg_attr(
            feature = "ts",
            ts(
                type = "Record<number, number | \"Off\" | { Step: number } | { In: { step: number, amount: number } }>"
            )
        )]
        parts: Controls,
    },
    /// `SetColour` of the colour and the parts of the palette `palette` on the lights `target` names. Each
    /// fade channel goes from its value at the output to the palette in `fade` seconds, the
    /// Fade of the programmer (M22, A 64).
    ApplyPalette {
        target: Target,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        palette: Text,
        fade: Real,
    },
    /// Make a position palette, or replace the one of this name. It holds the pan and tilt
    /// that the programmer holds on each light of `members`: one position for each head (M8). With
    /// `group`, a group with no fixture, it has the position that the programmer holds for the
    /// group, for each head that the palette does not have. With `look`, the heads look there now, and
    /// they look there again after each change of the room.
    SetPositionPalette {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        #[cfg_attr(feature = "ts", ts(type = "Array<Member>"))]
        members: Members,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(optional, type = "string"))]
        group: Option<Text>,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(optional))]
        look: Option<room::Look>,
    },
    /// Each light that `target` names and the position palette `palette` holds takes its
    /// own position from the palette. A light that the palette does not hold does not change.
    /// Each fade channel goes from its value at the output to the palette in `fade` seconds,
    /// as in `ApplyPalette`.
    ApplyPositionPalette {
        target: Target,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        palette: Text,
        fade: Real,
    },
    /// Give the group `from` the name `to` in each place that has it, with no change of the
    /// output (GROUP-REMOVE). Refused with `InvalidName` when `to` is empty or another group
    /// has it.
    RenameGroup {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        from: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        to: Text,
    },
    /// Remove a group with its group master. Each cue keeps the values that it gave the lights
    /// of the group (GROUP-REMOVE). Nothing happens if there is none. Refused with `Locked`
    /// while Execute is locked, and with `TooManyEntries` when a cue has no room for the
    /// values.
    RemoveGroup {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// Give the palette `from` of `kind` the name `to`, with no change of the output
    /// (PALETTE-REMOVE). Refused with `InvalidName` when `to` is empty or another palette of
    /// the kind has it.
    RenamePalette {
        #[cfg_attr(feature = "ts", ts(inline))]
        kind: PaletteKind,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        from: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        to: Text,
    },
    /// Remove the palette `name` of `kind`. Each cue keeps the values that it had from the
    /// palette (PALETTE-REMOVE). Otherwise as `RemoveGroup`.
    RemovePalette {
        #[cfg_attr(feature = "ts", ts(inline))]
        kind: PaletteKind,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// Give a group a grid of `columns` by `rows` cells: `None` keeps the number it has.
    /// Each member keeps its cell.
    SetGroupGrid {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        columns: Option<u16>,
        rows: Option<u16>,
    },
    /// Put a member of a group on `cell`, a free cell of its grid.
    MoveInGroup {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        member: Member,
        cell: GridCell,
    },
    /// Remove a saved cue stack that no play uses. Nothing happens if there is none.
    RemoveStack { stack: u16 },
    /// Store every value of the programmer as the cue of a new cue stack, start the cue
    /// stack and let every direct hold go, in one change: answered `Started`
    /// with its play. The new cue stack takes the first free number, and its button
    /// fills the first free cell of Execute, page by page and row by row (A 22): a cell
    /// that a button or a control fills is not free (A 33, A 138).
    Record,
    /// As `Record`, with the button on the cell of the page `at`, counted from 1, else on the first free cell. Each
    /// cue of the new cue stack waits for Go. The cue stack and its cue get `name`: with an empty one
    /// both names follow the contents of the cue.
    RecordAt {
        at: Option<(u16, GridCell)>,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// Store every value of the programmer as a new cue after the last cue of the cue stack
    /// `stack`, or into its only cue when this cue is empty, and let every direct hold go, in one
    /// change (A 49). A new cue has a Fade in of 0 s and a Hold of 1 s. The cue stack does not start or stop: a play of it that
    /// runs takes the new cue at once.
    RecordCue { stack: u16 },
    /// As `RecordCue`, and the cue stack then shows the cue at once, with no Fade in, so the light of the
    /// programmer stays: a cue stack that is off starts. The new cue also has the values of the cue that
    /// shows, or of the last cue when the cue stack is off, where the programmer has none. With `cue`,
    /// counted from 1, this cue gets the values of the programmer in place of its own, and no cue is new. A new
    /// cue gets `name`, and with an empty one its name follows its contents. With no `cue`, the only cue of the
    /// cue stack gets the values when it is empty.
    RecordAndGo {
        stack: u16,
        cue: Option<u16>,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(as = "Option<String>", optional))]
        name: Text,
    },
    /// The programmer gets the values and the FX of the cue `cue` of the cue stack `stack`, counted from 1, in
    /// place of its own. The cue stays as it is until `UpdateEditedCue` with this cue.
    EditCue { stack: u16, cue: u16 },
    /// Update after `EditCue`: the cue `cue` of the cue stack `stack`, counted from 1, gets the values of
    /// the programmer in place of its own, and the programmer lets its values go, in one change. No cue
    /// stack starts, stops or goes to another cue: a play that shows this cue takes its new values at once.
    UpdateEditedCue { stack: u16, cue: u16 },
    /// Set the Record option of the programmer (M7, A 126): what `Record` and `RecordCue`
    /// store from now on. The show file does not keep it.
    SetRecordOption {
        #[cfg_attr(feature = "ts", ts(inline))]
        option: RecordOption,
    },
    /// The switch "Cue only" of the operator: while it is on, each command that changes a cue changes this cue
    /// only, and the other cues show what they showed. Off is tracking, as a new desk starts. The show file
    /// does not keep it.
    SetCueOnly { on: bool },
    /// Update (UPDATE-CUE): store the values of `property` that the programmer holds on the
    /// lights `target` names into the cue `cue` of the cue stack `stack`, counted from 1. A
    /// value of the cue on those lights that the programmer does not hold stays, and so do the
    /// other cues. The programmer keeps its values, and the output does not change.
    UpdateCue {
        stack: u16,
        cue: u16,
        target: Target,
        property: Property,
    },
    /// As `UpdateCue` for raw channels: the values that the programmer holds on the channels
    /// `channels` of the fixture `fixture` become channel values of the cue (UPDATE-ADD). A
    /// channel value replaces what the cue held on that channel.
    UpdateCueChannels {
        stack: u16,
        cue: u16,
        fixture: u16,
        #[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))]
        channels: ChannelRuns,
    },
    /// As `UpdateCue` for the FX of the programmer with the keys `keys`.
    UpdateCueFx {
        stack: u16,
        cue: u16,
        keys: alloc::vec::Vec<u32>,
    },
    /// Take back the last change of the show, or of a screen. Only
    /// what the change did goes: what somebody else changed after it stays. What the change stopped
    /// plays again. A change of a layout is answered with the layout, for the desk to show. An output
    /// that comes back opens its device as `SetOutput` does: the change stays the last one until then.
    /// Refused with `NothingToUndo` when no change is kept, and with `Locked` while Execute is locked
    /// for a change that Lock protects.
    Undo,
    /// The operator accepts these changes that wait: the real rig follows them, or he wants them.
    Accept { changes: alloc::vec::Vec<Changed> },
    /// Take these changes that wait back, and keep all that came after them. A value that he set in a cue
    /// after the change stays. Refused when a place is not free any more.
    Reject { changes: alloc::vec::Vec<Changed> },
    /// Do the last change again that `Undo` took back. A new change ends it. Refused with
    /// `NothingToRedo` when there is none, else as `Undo`.
    Redo,
    /// Add an empty page to Execute, after the last page.
    AddPage,
    /// Give the page `page` of Execute the name `name` (PAGE-NAMES). An empty name, a name of
    /// spaces and its own number, for example "Page 2", take the name away. Refused with
    /// `InvalidPageName` when another page has the name or can show it as its number, and with
    /// `OutsideGrid` when Execute has no such page. Lock does not refuse it.
    SetPageName {
        page: u16,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// Remove the page `page` of Execute with the buttons and the controls on it (CELL-REMOVE).
    /// Its cue stacks stay in the show and play on. The pages after it move up by one. Refused
    /// with `OutsideGrid` when Execute has no such page, and with `LastPage` for the only page.
    RemovePage { page: u16 },
    /// Set what a press on the button of the cue stack `stack` does.
    SetButtonPress { stack: u16, press: Press },
    /// Lock Execute when `on`, or unlock it (Q23). While Execute is locked, its layout
    /// does not change: Move button, Set button size, Add page, Put control, Set button
    /// press, Set held press, Set playback and Set button start are refused. Record still puts a new button. The show file does not keep the lock.
    LockExecute { on: bool },
    /// Set the priority level of the saved cue stack `stack` (M16). Its plays take it at once.
    SetPriorityLevel { stack: u16, priority: PriorityLevel },
    /// Set the Fade in of the cue `cue` of the cue stack `stack` to `seconds` (M9): Cue 1 is
    /// `cue` 1. A play of it that runs takes the new time at once.
    SetFadeIn { stack: u16, cue: u16, seconds: Real },
    /// Set the Hold of the cue `cue` of the cue stack `stack` to `seconds` (Q19, A 49): Cue 1
    /// is `cue` 1. A play of it that runs takes the new time at once.
    SetHold { stack: u16, cue: u16, seconds: Real },
    /// Set the Fade out of the cue stack `stack` to `seconds` (M9, M21). A play of it takes
    /// the new time at its stop.
    SetFadeOut { stack: u16, seconds: Real },
    /// Put the cue stack `stack` in the solo group `group` (Q28, A 48). An empty `group`
    /// puts it in no solo group. When a cue stack of a solo group starts, each other cue
    /// stack of the group stops with its Fade out.
    SetSoloGroup {
        stack: u16,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
    },
    /// Set the name of the cue stack `stack` to `name` (STACK-NAME, A 151): each cue of it takes
    /// the name, and a play of it does not change. Refused with `InvalidStackName` when `name`
    /// is empty, or when another cue stack has it (A 152).
    SetName {
        stack: u16,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// Set the timing of the cue stack `stack` to `timing` (M3, A 54). The cue stack does not
    /// start or stop, and each cue keeps its Fade in and its Hold.
    SetTiming { stack: u16, timing: StackTiming },
    /// Set the order of the cue stack `stack` with chase timing to `order` (Q19, A 52). A play
    /// of it that runs takes the new order at once.
    SetChaseOrder { stack: u16, order: ChaseOrder },
    /// Set the Speed of the cue stack `stack` to `speed` (STACK-SPEED, Q30, A 132): at Half the
    /// Fade in and the Hold of each cue take twice as long, at Double half as long. Each cue
    /// keeps the times that the operator typed. A play of it that runs takes the new Speed at
    /// once and goes on from its place in the cue, so no value jumps (CELL-SPEED).
    SetSpeed { stack: u16, speed: Speed },
    /// Set the Time unit of the cue stack `stack` to `unit` (CHASE-BEATS, Q17): the Fade in and
    /// the Hold of each cue count seconds or beats of the desk. Each cue keeps the numbers that
    /// the operator typed. A play of it that runs takes the new unit at once.
    SetTimeUnit {
        stack: u16,
        #[cfg_attr(feature = "ts", ts(inline))]
        unit: TimeUnit,
    },
    /// Put the cue stack `stack` into the cell of the view Phases (SONG-SHOW), `alone` in place
    /// of each other cue stack of the cell. A cell of This song is for the open song: refused
    /// with `NotACommand` while no song is open.
    PutPhaseStack {
        #[cfg_attr(feature = "ts", ts(inline))]
        cell: PhaseCell,
        stack: u16,
        alone: bool,
    },
    /// Set the Song link of the song at place `song` of the Song list, open or not (DECK-SHOWS):
    /// `stack` is the one cue stack of This song for the Full song, and `None` takes each one
    /// away. Refused with `NotACommand` when the list has no song there.
    LinkSong { song: u32, stack: Option<u16> },
    /// Take the cue stack `stack` out of the cell of the view Phases.
    RemovePhaseStack {
        #[cfg_attr(feature = "ts", ts(inline))]
        cell: PhaseCell,
        stack: u16,
    },
    /// No hit in this song: no hit plays at the start of the phases `of` of the open song while
    /// `on`.
    SetNoHit {
        #[cfg_attr(feature = "ts", ts(inline))]
        of: SongScope,
        on: bool,
    },
    /// Instead of the show file: its cue stacks do not play in the phases `of` of the open song
    /// while `on`.
    SetInstead {
        #[cfg_attr(feature = "ts", ts(inline))]
        of: SongScope,
        on: bool,
    },
    /// Correct the phases of the open song (PHASE-EDIT): its show follows at once. Refused with
    /// `NotACommand` while no song with phases is open, and when no phase or border is where the
    /// change says.
    CorrectPhase {
        #[cfg_attr(feature = "ts", ts(inline))]
        change: PhaseChange,
    },
    /// Edit the cues of the open song (SONG-CUES): its show follows at once. Refused with
    /// `NotACommand` while no song is open.
    EditSongCues {
        #[cfg_attr(feature = "ts", ts(inline))]
        edit: SongCueEdit,
    },
    /// Put cue stacks of Execute on the phases with each label, for the open song, or for `all` songs.
    /// The names of the cue stacks say their labels. The other cue stacks go round the labels that no
    /// name says, in the order of their buttons. Refused with `NoSuchStack` when Execute has no cue stack.
    FillPhases { all: bool },
    /// Put the label at the Playhead of the open song, on the bar that starts nearest to it, as
    /// `CorrectPhase` puts it on a bar. In a song with no beat grid it goes to the time of the Playhead.
    LabelPlayhead {
        #[cfg_attr(feature = "ts", ts(inline))]
        label: PhaseLabel,
    },
    /// Edit the take `take` (RECORD-LIVE): each song that plays it follows at once.
    EditTake {
        take: u16,
        #[cfg_attr(feature = "ts", ts(inline))]
        edit: TakeEdit,
    },
    /// The open song plays the take `take`, which is one of its takes, or no take (RECORD-LIVE).
    /// Refused with `NotACommand` while no song is open.
    ChooseTake { take: Option<u16> },
    /// Set the colour of the cue stack `stack` to `colour`, or to the colour of its Cue 1 when
    /// `colour` is `None` (STACK-COLOUR, A 242). It is the colour of its controls: the output
    /// does not change.
    SetStackColour { stack: u16, colour: Option<Rgb> },
    /// Give each fixture of `members` a place of its own in the room of the Visualizer
    /// (VISUALIZER-ROOM): the output does not change. Refused with `EmptyGroup` for no members, and
    /// with `OutsideTheRoom` when a coordinate would be over its limit: then no fixture moves.
    Place {
        #[cfg_attr(feature = "ts", ts(type = "Array<Member>"))]
        members: Members,
        act: room::PlaceAct,
    },
    /// Give each strip and panel of `members` a form of its own in the room of the Visualizer
    /// (STRIPS): no fixture moves and the output does not change. A fixture with no pixels stays as
    /// it is. Refused with `EmptyGroup` for no members, with `NoPixels` when no member has pixels,
    /// and with the limit of the setting: then no form changes.
    ShapeStrip {
        #[cfg_attr(feature = "ts", ts(type = "Array<Member>"))]
        members: Members,
        act: room::StripAct,
    },
    /// Change one setting of the room of the Visualizer (VISUALIZER-ROOM): the output does not
    /// change, and only the fixtures on a truss move with it. Refused with the limit of the setting,
    /// and with `NoSuchThing` and `NoSuchTruss`.
    EditRoom(room::RoomEdit),
    /// Set the Default Fade out to `seconds` (M21): the Fade out of each new cue stack. The
    /// cue stacks that exist keep their Fade out.
    SetDefaultFadeOut { seconds: Real },
    /// Store the mapping (Q37): it replaces the one of the same control, with Shift or without.
    /// Refused while Execute is locked.
    MapControl(Mapping),
    /// Take the mapping of `control` of the MIDI controller `input` out, the one with Shift or the
    /// one without. The control has its default function again. Refused while Execute is locked.
    UnmapControl {
        input: u32,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        control: Text,
        shift: bool,
    },
    /// The press on the cell `cell` of a page goes down, and the connection holds it until its
    /// `ReleaseCell`: as `PressButton`, with the settings of this cell. A cue stack that another button
    /// or a fader keeps on stays on after a Flash. The Flash shows it at the full level, and after it the
    /// level is the one from before. `press` takes the place of the setting "Press" of the cell.
    PressCell {
        cell: u32,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(optional = nullable))]
        press: Option<Press>,
    },
    /// The press on the cell `cell` that this connection holds comes up.
    ReleaseCell { cell: u32 },
    /// The press on the first button of the cue stack `stack` goes down, and the connection holds
    /// the button until its `ReleaseButton`. A cue stack with no button has the settings of a new one. The settings "Press" and "Held press" of the
    /// button give what it does ([`Press::down`]): answered `Started` with its play when it
    /// starts the cue stack. A press of 350 ms or more is a long press, on the clock of the
    /// engine (A 35, A 42).
    PressButton { stack: u16 },
    /// As `PressButton`, with `press` in place of the setting "Press" of the button: the press
    /// on a control of the MIDI controller with a mapping (Q37).
    PressMapping { stack: u16, press: Press },
    /// The press on the button of the cue stack `stack` that this connection holds comes up
    /// ([`Press::up`]). Nothing happens when it holds no press on that button.
    ReleaseButton { stack: u16 },
    /// The fader of the cue stack `stack` moves to `level`, 255 full (A 45). At 0 the cue stack
    /// stops with its Fade out, and nothing happens when it does not run. Above 0 a cue stack
    /// that runs offers `level` of its intensity and keeps its start order. A cue stack that
    /// does not run, also one in its Fade out, starts as the latest start with `level`:
    /// answered `Started` with its play (A 40).
    SetFader { stack: u16, level: u8 },
    /// Play a saved cue stack at its priority level: answered `Started` with its play. The cue stack
    /// playing or kept already starts afresh, as the latest start.
    StartStack {
        stack: u16,
        /// At once when not given, or on the next beat or bar of the grid: then the
        /// play waits, and plays from the frame of that crossing.
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(optional = nullable))]
        when: When,
        /// With no Fade in: the output shows the full values of the cue at the first frame
        /// of the play (A 42).
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(optional = nullable))]
        at_once: bool,
        /// How much of the intensity of the cue shows, 255 full when not given: the level
        /// of the fader of the cue stack (A 45).
        #[serde(default = "full")]
        #[cfg_attr(feature = "ts", ts(optional = nullable))]
        level: u8,
    },
    /// Start the next cue of the cue stack `stack`, after the last cue Cue 1,
    /// from the next frame with the Fade in of the cue (A 55, A 56). A chase goes on from there. Its play
    /// becomes the latest (M17). A cue stack that does not run, also one in its Fade out, starts with
    /// Cue 1 as the latest start: answered `Started` with its play (A 40). A play that is kept is a
    /// harmless no-op.
    Go { stack: u16 },
    /// Start the cue `cue` of the cue stack `stack`, counted from 1, from the next frame with its Fade in.
    /// The cue stack goes on from this cue, and its play becomes the latest. A cue stack that does not
    /// run starts with this cue.
    GoToCue { stack: u16, cue: u16 },
    /// Start the cue before of the cue stack `stack`, before Cue 1 the last cue, from the next frame with
    /// the Fade in of the cue (A 55, A 56). A chase goes on from there. Its play keeps its start order. A
    /// cue stack that does not run is a harmless no-op.
    BackStack { stack: u16 },
    /// Stop the cue stack `stack` under the end rule ([`MixRules`]): kept, or ended. One that only the take of the
    /// open song has on stops there with its Fade out, up to its next start in the take. In its Fade
    /// out and while it is off this does nothing, and one that only a phase or a cue plays goes on.
    StopStack { stack: u16 },
    /// Stop each play as `StopStack` does, also the show of a song, and end the test of each output. A song
    /// that plays pauses, so its next cue gives no light. While PERFORM is on, the shows of the songs go on,
    /// and each cue stack of the take stops up to its next start there. Find ends too. The values of the
    /// programmer stay.
    StopAll,
    /// These fixtures blink in white over each cue stack, so that the operator sees where they are. They are
    /// those of Find from now on, and with none Find ends. The Grand Master and Blackout win over it. It is
    /// not in the show, and it is no step of Undo.
    Find {
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
    },
    /// These fixtures are at full in white, as those of [`Command::Find`], and they do not blink.
    Highlight {
        #[cfg_attr(feature = "ts", ts(type = "number[]"))]
        fixtures: Fixtures,
    },
    /// End a play, playing or kept: what it held shows what is underneath in the next
    /// frame. An ended play is a harmless no-op.
    ReleaseHold { play: PlayId },
    /// Set what a stopped play leaves ([`OtherEnd`]) and save it with the show. Switching
    /// to `Reveal` ends the kept plays. A kept grab stays: only a release ends it.
    SetOtherEnd { other_end: OtherEnd },
    /// The internal feed's tempo, 30 to 300 beats a minute: the tempo, unless taps set it.
    /// The show file keeps it.
    SetInternalTempo { bpm: Bpm },
    /// The Beat offset of the source Audio, in whole ms from -200 to 200: a positive value
    /// moves the beats of the Tempo source Audio later. It moves them at once and changes no tempo.
    /// The show file keeps it.
    SetBeatOffset {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        offset: BeatOffset,
    },
    /// The switch Start on audio beats. Off, a button with Start Beat or Bar starts at once
    /// while the source is Audio. On, it waits for the next beat or bar of Audio. The beats
    /// of Audio drive FX in both states. The show file keeps it.
    SetStartOnAudio { on: bool },
    /// The switch of Auto-DJ. On, its rules select the cue stacks of each song while no cue stack of the song
    /// itself plays, in place of the cue stacks of all songs. Undo does not change it, and it is off after a start.
    SetAutoDj { on: bool },
    /// The BPM range of the source Audio: 72 to 144, the first value, or 100 to 200 for fast
    /// music. It changes only the tempo of the beats of Audio. The show file keeps it.
    SetBpmRange {
        #[cfg_attr(feature = "ts", ts(inline))]
        range: BpmRange,
    },
    /// Hear the audio input with the name `input`, or no input when it is `None`
    /// (AUDIO-INPUT-DEVICE). The desk keeps the name of a device that it does not find, and
    /// opens the device when it comes. The show file keeps it.
    SetAudioInput {
        #[cfg_attr(feature = "ts", ts(type = "string | null"))]
        input: Option<Text>,
    },
    /// Ask VirtualDJ for a report of each deck every `period` ms, from 1 to 1000 (VDJ-DECKS).
    /// The show file keeps it.
    SetReportPeriod {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        period: ReportPeriod,
    },
    /// A tap at the time the engine takes it: it marks a beat, and a second one 200 ms
    /// to 2 s later sets the tempo for every play, until `SetInternalTempo` or `AutomaticTempo`.
    TapTempo,
    /// The beat at the time the engine takes it is beat 1 of the bar. The song of VirtualDJ has its own
    /// beat 1, and sets it again.
    SetDownbeat,
    /// The tempo comes from VirtualDJ while it is connected, and else from the Audio input. It is so
    /// after a start, until a tap.
    AutomaticTempo,
}

/// What a command is, for the code that admits it. Hold, Release and Free are presses:
/// answered at once, in the very next frame (theory idea 8: the performance).
///
/// | Kind | Means |
/// |---|---|
/// | `Edit` | changes what the show file keeps: prepared off the front |
/// | `Output` | sets up an output, may wait for a device. The show file keeps it once it is open |
/// | `Hold` | a hand takes something, a value or a palette: one revision of history |
/// | `Release` | a hand lets go |
/// | `Free` | the rest of the performance: keeps no history |
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Edit,
    Output,
    Hold,
    Release,
    Free,
}

/// A level with nothing taken away.
const fn full() -> u8 {
    u8::MAX
}

impl Command {
    /// The one list of which command is which kind (#396). A new command needs its row here.
    #[must_use]
    pub const fn kind(&self) -> Kind {
        match self {
            Self::Patch { .. }
            | Self::PatchMany { .. }
            | Self::PatchStrip { .. }
            | Self::PatchPanel { .. }
            | Self::Move { .. }
            | Self::CopyFixtures { .. }
            | Self::ChangeType { .. }
            | Self::ChangePanel { .. }
            | Self::MakeType { .. }
            | Self::EditType { .. }
            | Self::Unpatch { .. }
            | Self::Rename { .. }
            | Self::SetNumbers { .. }
            | Self::SetOption { .. }
            | Self::SetGroup { .. }
            | Self::AddToGroup { .. }
            | Self::RemoveFromGroup { .. }
            | Self::RenameGroup { .. }
            | Self::RemoveGroup { .. }
            | Self::RenamePalette { .. }
            | Self::RemovePalette { .. }
            | Self::SetGroupGrid { .. }
            | Self::MoveInGroup { .. }
            | Self::SetColourPalette { .. }
            | Self::AddBasicColours
            | Self::StoreColourPalette { .. }
            | Self::SetPositionPalette { .. }
            | Self::RemoveStack { .. }
            | Self::Record
            | Self::RecordAt { .. }
            | Self::RecordCue { .. }
            | Self::RecordAndGo { .. }
            | Self::UpdateEditedCue { .. }
            | Self::UpdateCue { .. }
            | Self::UpdateCueChannels { .. }
            | Self::UpdateCueFx { .. }
            | Self::Undo
            | Self::Redo
            | Self::Accept { .. }
            | Self::Reject { .. }
            | Self::AddPage
            | Self::SetPageName { .. }
            | Self::RemovePage { .. }
            | Self::SetButtonPress { .. }
            | Self::SetPriorityLevel { .. }
            | Self::SetFadeIn { .. }
            | Self::SetHold { .. }
            | Self::SetFadeOut { .. }
            | Self::SetSoloGroup { .. }
            | Self::SetName { .. }
            | Self::SetTiming { .. }
            | Self::SetChaseOrder { .. }
            | Self::SetSpeed { .. }
            | Self::SetTimeUnit { .. }
            | Self::PutPhaseStack { .. }
            | Self::LinkSong { .. }
            | Self::RemovePhaseStack { .. }
            | Self::SetNoHit { .. }
            | Self::SetInstead { .. }
            | Self::CorrectPhase { .. }
            | Self::EditSongCues { .. }
            | Self::FillPhases { .. }
            | Self::LabelPlayhead { .. }
            | Self::EditTake { .. }
            | Self::ChooseTake { .. }
            | Self::SetStackColour { .. }
            | Self::Place { .. }
            | Self::ShapeStrip { .. }
            | Self::EditRoom(_)
            | Self::SetDefaultFadeOut { .. }
            | Self::MapControl(_)
            | Self::UnmapControl { .. }
            | Self::SetOtherEnd { .. }
            | Self::SetInternalTempo { .. }
            | Self::SetBeatOffset { .. }
            | Self::SetStartOnAudio { .. }
            | Self::SetAutoDj { .. }
            | Self::SetBpmRange { .. }
            | Self::SetAudioInput { .. }
            | Self::SetReportPeriod { .. }
            | Self::AddGroupMaster { .. }
            | Self::RemoveGroupMaster { .. } => Kind::Edit,
            Self::SetOutput { .. } | Self::AddOutput { .. } | Self::RemoveOutput { .. } => {
                Kind::Output
            }
            Self::SetIntensity { .. }
            | Self::SetColour { .. }
            | Self::SetProperty { .. }
            | Self::ApplyPalette { .. }
            | Self::ApplyPositionPalette { .. }
            | Self::EditCue { .. }
            | Self::Spread { .. }
            | Self::HoldPalette { .. }
            | Self::SetChannels { .. } => Kind::Hold,
            Self::ReleaseColour { .. }
            | Self::ReleaseProperty { .. }
            | Self::Release { .. }
            | Self::ReleaseFixtureChannels { .. }
            | Self::ReleaseAll => Kind::Release,
            Self::SetChannel { .. }
            | Self::ReleaseChannel { .. }
            | Self::ReleaseChannels
            | Self::Blackout { .. }
            | Self::SetMaster { .. }
            | Self::SetGroupMaster { .. }
            | Self::LockExecute { .. }
            | Self::SetRecordOption { .. }
            | Self::SetCueOnly { .. }
            | Self::PressCell { .. }
            | Self::ReleaseCell { .. }
            | Self::PressButton { .. }
            | Self::PressMapping { .. }
            | Self::ReleaseButton { .. }
            | Self::SetFader { .. }
            | Self::StartStack { .. }
            | Self::Go { .. }
            | Self::GoToCue { .. }
            | Self::BackStack { .. }
            | Self::StopStack { .. }
            | Self::StopAll
            | Self::Find { .. }
            | Self::Highlight { .. }
            | Self::ReleaseHold { .. }
            | Self::TestChannels { .. }
            | Self::EndTest { .. }
            | Self::TapTempo
            | Self::SetDownbeat
            | Self::AutomaticTempo => Kind::Free,
        }
    }
}

/// What changes the state on the tick thread. The front makes these from a checked
/// [`Command`]; the tick thread makes `Tick`, `Handed` and `Sent` itself. No kind gets here: a
/// device is opened first and arrives with `Attach`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EngineCommand {
    /// The engine woke at `now`, since it started.
    Tick {
        now: Duration,
    },
    /// A frame went to an output's own thread at `at`, since the engine started: its
    /// next frame is due a period on.
    Handed {
        output: OutputNumber,
        at: Duration,
    },
    /// What came of a frame on an output's own thread: its device was handed it at `at`,
    /// or it was dropped then. Moves the output's state and counters.
    Sent {
        output: OutputNumber,
        outcome: Outcome,
        watch: Watch,
        at: Duration,
    },
    SetChannel {
        channel: Channel,
        value: u8,
    },
    ReleaseChannel {
        channel: Channel,
    },
    ReleaseChannels,
    /// A change of the raw holds from the attribute Channels of the programmer or from a change
    /// of the patch (PROGRAMMER-CHANNELS).
    Raw(RawChange),
    /// A change of the light of Doctor: channels over the raw holds that no show and no programmer
    /// has (DOCTOR-LIGHT). The tick thread keeps them, and no state here has them.
    Doctor(RawChange),
    /// A change of the light of Find and Highlight, as that of Doctor. A fixture of Find blinks: `bright` says
    /// for which part of the time the channels are.
    Shine {
        bright: bool,
        change: RawChange,
    },
    /// Every raw channel, every direct hold and every play let go; the plans of
    /// the plays go back to be freed. While PERFORM is on, the shows of the songs stay.
    ReleaseAll,
    /// Who keeps Blackout on now, as the front counts them: dark while latched or held.
    Blackout {
        hold: BlackoutHold,
    },
    Master {
        level: u8,
    },
    /// The group masters take the levels that come with the command ([`State::set_group_masters`]).
    GroupMasters,
    /// Execute is locked when `on` (Q23). Only the picture reads it.
    Lock {
        on: bool,
    },
    /// The Record option of the programmer (A 126). Only the picture reads it.
    RecordOption {
        option: RecordOption,
    },
    /// An opened device takes the place of `output`, or the device there stays and only
    /// its universes and rate change. Its counters start at zero.
    Attach {
        output: OutputNumber,
        rate: Rate,
    },
    /// The channels of the set get the value in the test of `output`, which starts when there is
    /// none. `None` ends it.
    Test {
        output: OutputNumber,
        change: Option<(ChannelSet, u8)>,
    },
    RemoveOutput {
        output: OutputNumber,
    },
    /// The patch's field table arrives with this command and takes the place of the one
    /// there, which goes back to be freed: each patched channel as its file says, and
    /// each light's fields. No offer changes.
    Fields,
    /// The FX of the programmer arrive with this command and take the place of those there.
    ProgrammerFx,
    /// The grab at `entry` takes `change`. Offers that start or replace a grab's arrive
    /// with this command.
    Grab {
        entry: GrabEntry,
        change: GrabChange,
    },
    /// The grab changes of one press arrive with this command, each a [`EngineCommand::Grab`]
    /// the tick applies in order, all in one frame.
    Grabs,
    /// `play` of `stack` starts at `priority` in its slot, in place of the play there. Its
    /// plan arrives with this command and takes the place of the slot's plan.
    Start {
        play: PlayId,
        stack: u16,
        priority: PriorityLevel,
        when: When,
        at_once: bool,
        level: u8,
    },
    /// Every play of `stack` takes the priority level `priority`.
    Priority {
        stack: u16,
        priority: PriorityLevel,
    },
    /// The Mixer's settings from this frame on. The kept plays they no longer keep end;
    /// their plans go back to be freed.
    Rules {
        rules: MixRules,
    },
    /// The plan of `play` arrives with this command: the play keeps its start order.
    Plan {
        play: PlayId,
    },
    /// The press on a button that started `play` is down, and it becomes a long press at
    /// `at`: then the rest of the Fade in of the play goes (A 42). `None`: the press came up
    /// before, as a tap, and the play keeps its Fade in.
    LongPress {
        play: PlayId,
        at: Option<Duration>,
    },
    /// From this frame `play` offers `level` of the intensity of its cue (A 45).
    Level {
        play: PlayId,
        level: u8,
    },
    /// From this frame the row of the press fades to its next cue, after the last cue to Cue 1, and
    /// its play becomes the latest (A 55, A 56, A 147, M17). The tick applies it only while the row
    /// steps the cue stack of the press.
    Go(RowPress),
    /// From this frame `play` fades to the cue `cue` of its cue stack, counted from 0, or shows it with no
    /// Fade in, and it becomes the latest (M17). Its plan gives the place of the cue
    /// (`cue_stacks::Plan::goes_to`).
    GoTo {
        play: PlayId,
        cue: u16,
        at_once: bool,
    },
    /// From this frame the row of the press fades to the cue before, before Cue 1 to the last cue
    /// (A 55, A 56, A 147).
    Back(RowPress),
    /// A play stops from this frame, if it takes a stop. After its Fade out the tick ends it.
    Stop(Stop),
    /// `play` ends; its plan goes back to be freed.
    Release {
        play: PlayId,
    },
    /// `stop` takes place in the frame in which the waiting play `launch` launches, and
    /// not before (A 134). If `launch` ends before it launches, nothing stops. A new
    /// command for the same play replaces the one that waits. The tick thread keeps it
    /// outside the [`State`].
    StopOnLaunch {
        launch: PlayId,
        stop: Stop,
    },
    /// Time reaches `at`, if it was not there yet: the commands sent by then are
    /// applied, the waiting plays whose beat the grid reaches launch, one tap lapses, and
    /// each press on a button that is a long press by then ends a Fade in. The tick settles before each command at the time it was sent, and at the frame.
    Settle {
        at: Duration,
    },
    /// A tap, at the time the clock was settled to.
    Tap,
    /// `play` starts with `cues`, one cue for each row of Go and Back, and not with Cue 1
    /// (A 213). The front sends it with the `Start` of the play.
    ShowCues {
        play: PlayId,
        cues: [u16; LEVELS],
    },
    /// `play` starts at once, and its beats go to the beat, because the button of its cue stack
    /// has Start Beat or Bar (CHASE-BEATS). The front sends it with the `Start` of the play.
    CountOnBeat {
        play: PlayId,
    },
    /// From this frame `play`, the show of `song`, samples at the Playhead of the song
    /// (SONG-PLAY-RUN), and it gives light when this Playhead runs. The front sends it with the
    /// `Start` of the play.
    FollowPlayhead {
        play: PlayId,
        song: [u8; 32],
    },
    /// From this frame the Playhead of the open song runs, holds, stands at the start or
    /// follows VirtualDJ (SONG-PLAY-RUN, SONG-FOLLOW).
    Transport(Transport),
    /// The hand takes things from the take of the open song with a press that does this. The levels come
    /// beside it ([`State::hand_takes`]).
    HandTakes(record::Act),
    Feed {
        bpm: Bpm,
    },
    /// The operator presses on beat 1 of the bar.
    SetDownbeat,
    /// The operator selects Automatic for the source of the tempo.
    AutomaticTempo,
    /// The operator selects an Audio input, or none.
    Hears {
        on: bool,
    },
    /// The operator sets the Beat offset.
    Offset {
        offset: BeatOffset,
    },
    /// The operator sets the switch Start on audio beats.
    StartOnAudio {
        on: bool,
    },
    /// The operator selects the BPM range of Audio.
    BpmRange {
        range: BpmRange,
    },
    /// A beat of a tempo source, at the first wake after it came: it has no due time.
    Beat(SourceBeat),
}

impl EngineCommand {
    /// What it changes of the raw holds, if it changes them.
    pub fn raw(self) -> Option<RawChange> {
        if let Self::Raw(change) = self {
            return Some(change);
        }
        if let Self::SetChannel { channel, value } = self {
            return Some(RawChange::hold(channel, value));
        }
        if let Self::ReleaseChannel { channel } = self {
            return Some(RawChange::leave(channel));
        }
        matches!(self, Self::ReleaseChannels | Self::ReleaseAll).then_some(RawChange::Clear)
    }
}

/// How the show of a song gives light ([`State::lit`]).
#[derive(Clone, Copy, Debug)]
pub struct Lit {
    /// Its place in the Mixer.
    pub side: Side,
    /// The level that the crossfader gives the show, from 0 to 255, where at 0 it offers nothing.
    /// `None` while PERFORM is off: then no crossfader sets it, and the show has the full level.
    pub crossfader: Option<u8>,
    /// The deck that has the song, from 1: `None` while PERFORM is off and while no deck has it.
    pub deck: Option<u8>,
    /// The first run of its Playhead: the show with the later one is above.
    from: Duration,
}

impl Lit {
    /// The level of the show in the Mixer.
    pub fn level(self) -> u8 {
        self.crossfader.unwrap_or(u8::MAX)
    }
}

/// The only place state changes: state and command in, new state out. `raw` has
/// the raw holds, and `grabs` the direct grabs by entry: buffers the caller owns; a command changes
/// them in place, so nothing allocates. No command needs anything done outside yet: the
/// first that does returns it as data beside the state, never in a `Vec`.
pub fn update(
    mut state: State,
    raw: &mut RawHolds,
    grabs: &mut Grabs,
    command: EngineCommand,
) -> State {
    state.apply(raw, grabs, command);
    state
}

impl State {
    /// [`update`] in place: the state of the tick is never copied over its stack.
    pub fn apply(&mut self, raw: &mut RawHolds, grabs: &mut Grabs, command: EngineCommand) {
        let next = self.order.saturating_add(1);
        match command {
            EngineCommand::Tick { now } => {
                self.frame = self.frame.wrapping_add(1);
                self.now = now;
                self.song = self.song.in_frame(now);
                self.behind = self.behind.map(|behind| behind.in_frame(now));
                self.sides = self.sides.map(|side| side.in_frame(now));
                // Only a due beat moves on: a wake for an output must not push it ahead.
                if now >= self.beat {
                    self.beat = next_frame(self.beat, now, BEAT);
                }
            }
            EngineCommand::Handed { output, at } => {
                if let Some(Some(handed)) = self.outputs.get_mut(output.slot()) {
                    *handed = handed.handed(at);
                }
            }
            EngineCommand::Sent {
                output,
                outcome,
                watch,
                at,
            } => {
                if let Some(Some(sent)) = self.outputs.get_mut(output.slot()) {
                    *sent = sent.sent(outcome, watch, at);
                }
            }
            EngineCommand::Attach { output, rate } => {
                let due = first_due(self.attached_outputs(), rate, self.now);
                if let Some(slot) = self.outputs.get_mut(output.slot()) {
                    *slot = Some(Output::new(rate, due));
                }
            }
            EngineCommand::RemoveOutput { output } => {
                if let Some(slot) = self.outputs.get_mut(output.slot()) {
                    *slot = None;
                }
            }
            EngineCommand::Test { output, change } => {
                if let Some(Some(output)) = self.outputs.get_mut(output.slot()) {
                    output.testing = change.is_some();
                }
            }
            EngineCommand::SetChannel { .. }
            | EngineCommand::ReleaseChannel { .. }
            | EngineCommand::ReleaseChannels
            | EngineCommand::Raw(_) => {
                if let Some(change) = command.raw() {
                    raw.change(change);
                }
            }
            EngineCommand::Doctor(_) | EngineCommand::Shine { .. } => {}
            EngineCommand::ReleaseAll => {
                let performs = self.performs();
                raw.change(RawChange::Clear);
                grabs.release_all();
                (self.plays).release_where(|play| !performs || play.song.is_none());
                self.hands.clear();
                self.song_stops = SongStops::NONE;
                for output in self.outputs.iter_mut().flatten() {
                    output.testing = false;
                }
            }
            EngineCommand::Blackout { hold } => {
                self.blackout = hold.dark();
                self.blackout_hold = hold;
            }
            EngineCommand::Master { level } => self.master = level,
            EngineCommand::Lock { on } => self.locked = on,
            EngineCommand::RecordOption { option } => self.record_option = option,
            // `Plan`: the plays stay; whether its plan installs is `Plays::takes_plan`.
            EngineCommand::Fields
            | EngineCommand::GroupMasters
            | EngineCommand::HandTakes(_)
            | EngineCommand::ProgrammerFx
            | EngineCommand::Grabs
            | EngineCommand::Plan { .. }
            | EngineCommand::StopOnLaunch { .. } => {}
            EngineCommand::Grab { entry, change } => {
                if grabs.change(entry, change, (self.order, self.now)) {
                    self.order = next;
                }
            }
            EngineCommand::Start {
                play,
                stack,
                priority,
                when,
                at_once,
                level,
            } => {
                self.plays.start(
                    (play, stack, priority),
                    (when, at_once, level),
                    &self.clock,
                    self.now,
                    (self.order, &mut self.launches),
                );
                self.order = next;
            }
            EngineCommand::Priority { stack, priority } => self.plays.prioritise(stack, priority),
            EngineCommand::Rules { rules } => {
                self.rules = rules;
                self.plays.release_where(|play| unkept(play.state, rules));
            }
            EngineCommand::LongPress { play, at } => self.plays.long_press(play, at),
            EngineCommand::Level { play, level } => self.plays.set_level(play, level),
            EngineCommand::Go(press) => {
                let now = (&self.clock, self.now);
                if self.plays.go(press, now, self.order) {
                    self.order = next;
                }
            }
            EngineCommand::GoTo { play, .. } => {
                if self.plays.make_latest(play, self.order) {
                    self.order = next;
                }
            }
            EngineCommand::Back(press) => self.plays.back(press, (&self.clock, self.now)),
            EngineCommand::Stop(stop) => self.plays.stop(stop, (&self.clock, self.now)),
            EngineCommand::Release { play } => {
                self.plays.release(play);
            }
            EngineCommand::Settle { at } => {
                let before = self.clock.at();
                self.clock = self.clock.settle(at);
                // a new instant keeps the orders of its launches before its commands
                if self.clock.at() > before {
                    (self.launches, self.order) = Launches::from(self.order);
                }
                self.launch();
                self.plays.pressed_long(at);
            }
            EngineCommand::Tap => {
                self.clock = self.clock.tap();
                self.launch();
                self.retempo();
            }
            EngineCommand::ShowCues { play, cues } => self.plays.show_cues(play, cues),
            EngineCommand::CountOnBeat { play } => self.plays.count_on_beat(play, &self.clock),
            EngineCommand::FollowPlayhead { play, song } => {
                self.plays.follow_playhead(play, song);
                for playhead in core::iter::once(&mut self.song).chain(&mut self.sides) {
                    if playhead.song() == Some(song) {
                        *playhead = playhead.with_new_show(self.now);
                    }
                }
            }
            EngineCommand::Transport(transport) => self.transport(transport),
            EngineCommand::Feed { bpm } => {
                self.clock = self.clock.set_feed(bpm);
                self.retempo();
            }
            EngineCommand::SetDownbeat => self.clock = self.clock.set_downbeat(),
            EngineCommand::AutomaticTempo => self.clock = self.clock.automatic(),
            EngineCommand::Hears { on } => self.clock = self.clock.hears(on),
            EngineCommand::Offset { offset } => {
                self.clock = self.clock.offset(offset);
                self.launch();
                self.retempo();
            }
            EngineCommand::StartOnAudio { on } => self.clock = self.clock.start_on_audio(on),
            EngineCommand::BpmRange { range } => self.clock = self.clock.bpm_range(range),
            EngineCommand::Beat(beat) => {
                self.clock = self.clock.beat(beat);
                self.launch();
                self.retempo();
            }
        }
    }

    /// The waiting plays whose beat the grid reached by now play.
    fn launch(&mut self) {
        self.plays.launch(&self.clock, &mut self.launches);
    }

    /// After a change of tempo or grid: the plays started at once begin at the frame as it is
    /// now, and the beats of the other plays go to the grid (CHASE-BEATS).
    fn retempo(&mut self) {
        self.plays.begin_at(&self.clock, self.now);
    }
}

/// The patched channels as their files say, the follower index: the channels that
/// follow a modifier, a pair as one word, and the fields in limits.
pub type PatchedChannels<'a> = (&'a [Configured], &'a [Followers], &'a [Limited]);

/// The memory that a frame needs and that nothing keeps for the next frame.
#[derive(Debug, Default)]
pub struct Scratch {
    pub aside: Aside,
    pub ranks: Ranks,
}

/// The bytes that go out now, written into `channels`, which the caller owns. Every
/// `patched` channel starts at its rest; `offer` makes each sounding play and grab offer
/// its words ([`Offers`]), and who wins takes each channel; each of `limited` stays in
/// its limits; then the raw channels held (`raw`) replace their bytes, and
/// each of `followers` (a pair as one word) moves by its modifiers: Master and the
/// group masters, then Blackout. Allocates nothing.
pub fn frame(
    state: &State,
    grabs: &Grabs,
    raw: &RawHolds,
    (patched, followers, limited): PatchedChannels<'_>,
    (channels, scratch): (&mut Channels, &mut Scratch),
    offer: impl FnOnce(&mut Offers<'_>),
) {
    channels.reset(patched);
    let shows = state.plays.iter().filter(|play| play.song.is_some());
    let mut offers = Offers {
        channels: &mut *channels,
        plays: &state.plays,
        grabs,
        levels: state.show_levels(),
        lower: None,
        turn: None,
        aside: (shows.count() > 1).then_some(&mut scratch.aside),
        ranks: &mut scratch.ranks,
    };
    offer(&mut offers);
    offers.join_shows();
    channels.limit(limited);
    channels.apply_winners(followers, raw, |slot| state.level(slot));
}

/// How many frames late the tick may fall before it gives up catching up.
const MAX_BEHIND: u32 = 10;

/// When the frame after `due` is due. A late frame is made up at once, so the rate
/// holds when the OS oversleeps. Far behind (the machine slept), it skips whole periods
/// to the first frame of its grid after `now`: outputs of one rate stay on one grid.
/// All times are since the engine started.
pub fn next_frame(due: Duration, now: Duration, period: Duration) -> Duration {
    let next = due.saturating_add(period);
    if now <= next.saturating_add(period.saturating_mul(MAX_BEHIND)) {
        return next;
    }
    // how far `now` is past its grid point; with no period, nothing
    let past = now
        .saturating_sub(due)
        .as_nanos()
        .checked_rem(period.as_nanos())
        .unwrap_or(0);
    // `past` is less than one period, so `from_nanos_u128` cannot panic
    now.saturating_add(period.saturating_sub(Duration::from_nanos_u128(past)))
}

/// With no output set, the engine still wakes 44 times a second, so the state stays alive.
pub const BEAT: Duration = Duration::from_nanos(1_000_000_000 / 44);

/// When the engine wakes next: when the first output is due, or on the beat if none is set.
impl State {}

/// When the first frame of an output with the rate `rate` is due that starts at `now` beside `outputs`: at the
/// next frame of one of them with the same rate, or at `now` if none runs. The tick supplies the
/// schedules it serves, including held lanes.
pub fn first_due(
    outputs: impl Iterator<Item = (OutputNumber, Output)>,
    rate: Rate,
    now: Duration,
) -> Duration {
    let same = outputs.filter(|(_, output)| output.runs_at(rate));
    same.map(|(_, output)| output.deadline())
        .min()
        .unwrap_or(now)
}

/// Those of `outputs` to serve at `now`: those due, and those due within [`SPIN`]
/// after. A wake costs a spin, so outputs due that close together go out in one.
pub fn due(
    outputs: impl Iterator<Item = (OutputNumber, Output)>,
    now: Duration,
) -> impl Iterator<Item = OutputNumber> {
    let soon = now.saturating_add(SPIN);
    outputs
        .filter(move |(_, output)| output.deadline() <= soon)
        .map(|(number, _)| number)
}

/// The output thread sleeps until this long before a frame is due, then spins: a
/// sleep can wake late, a spin cannot. Measured in spike #23.
const SPIN: Duration = Duration::from_millis(1);

/// How long to sleep at `now` before spinning until `due`. All times since the engine started.
pub fn sleep_before(due: Duration, now: Duration) -> Duration {
    due.saturating_sub(now).saturating_sub(SPIN)
}

/// How the tick thread waits at `now` for its next wake: it sleeps this long, then spins
/// until the time returned, if any. Only a wake that serves an output spins. On the beat
/// with no output set nothing goes out, so it only sleeps.
pub fn wait(
    outputs: impl Iterator<Item = (OutputNumber, Output)>,
    beat: Duration,
    now: Duration,
) -> (Duration, Option<Duration>) {
    let wake = outputs.map(|(_, output)| output.deadline()).min();
    wake.map_or_else(
        || (beat.saturating_sub(now), None),
        |wake| (sleep_before(wake, now), Some(wake)),
    )
}
