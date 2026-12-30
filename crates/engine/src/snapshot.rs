//! The immutable read contract for one completed engine wake.
//!
//! The tick owns mutable performance data. It publishes a [`Publication`] into a
//! preallocated reader box; callers receive only focused views and deltas from a
//! `Snapshot`.

use crate::fx_lane::{AllScriptTimes, FxLanes, ScriptTimes};
use crate::{
    ChannelLevel, ChannelNumbers, FxPicture, Levels, Output, OutputNumber, Priority, Refusal,
    ScriptNow, State, Universes,
};
use cue_stacks::Preview;
use cue_stacks::light::{Moment, RunningFx, Size};
use engine_core::health::HealthSample;
use engine_core::{
    ADDRESSES, ActiveRow, ChannelSet, Channels, Decoded, FxItem, GRAB_ENTRIES, MODIFIERS, Pages,
    Play, RawHolds, Rows, Since, SongPart, SourceBeat, SourceTag, TempoSource,
};
use measure::{SharedSum, ShortSummary, Summary, Times};
use std::sync::Arc;
use std::time::Duration;

/// The load of the link to VirtualDJ, as the tick counts it (A 186): the time from the
/// arrival of the bytes of a message to the frame that uses its beat or its tempo, the work
/// of the decoder for a message, and the messages that the decoder refused.
#[derive(Clone, Copy)]
pub(crate) struct LinkTimes {
    latency: Times,
    work: Times,
    refused: u32,
}

impl LinkTimes {
    pub(crate) const ZERO: Self = Self {
        latency: Times::ZERO,
        work: Times::ZERO,
        refused: 0,
    };

    /// Counts the latency of `beat`, which a frame at `now` uses. Only a beat of VirtualDJ
    /// counts, and a stamp from before the start counts as the start.
    pub(crate) fn latency_load(&mut self, beat: &SourceBeat, now: Duration) {
        if beat.source() == TempoSource::VirtualDJ {
            let stamped = Duration::from_nanos(u64::try_from(beat.time()).unwrap_or(0));
            self.latency.count(now.saturating_sub(stamped));
        }
    }

    /// Counts what the decoder did with a read: each message that it read to its end has the
    /// work of the read divided by their number, and each message that it stopped is refused.
    pub(crate) fn read_load(&mut self, decoded: Decoded) {
        self.refused = self.refused.saturating_add(decoded.refused);
        if let Some(each) = decoded.work.checked_div(decoded.messages) {
            for _ in 0..decoded.messages {
                self.work.count(each);
            }
        }
    }
}

/// Mutable tick data copied into one immutable publication. The tick owns every
/// instance; this packet is only the one-way handoff boundary.
pub(crate) struct Publication<'a> {
    pub state: &'a State,
    pub held: &'a RawHolds,
    /// The bytes of the frame, what the Mixer decided and the outputs send (DP5.1), and who set each
    /// channel.
    pub frame: &'a Channels,
    /// What each channel, and the intensity of each light that no dimmer carries, has while the
    /// programmer does not hold it.
    pub plays: &'a Pages<[SourceTag; ADDRESSES]>,
    pub output_health: &'a [OutputHealth],
    pub latency: Times,
    pub playhead: Times,
    /// The FX of the frame, with the load at each place and the threads of the scripts.
    pub fx: &'a [RunningFx],
    pub fx_loads: &'a [Arc<SharedSum>],
    pub lanes: &'a FxLanes,
    pub link: LinkTimes,
    /// The moment at which the play in each slot froze ([`Snapshot::moment`]).
    pub frozen: &'a [Option<Since>],
    /// The channels of the light of Doctor, while there is one.
    pub doctor: Option<&'a RawHolds>,
    pub applied: u64,
    pub revision: u64,
}

/// An FX that runs in a frame.
#[derive(Clone, Debug)]
pub struct FxShown {
    pub item: FxItem,
    /// The work of each frame since it started: its calculation, and the pictures that came.
    pub work: Arc<SharedSum>,
    /// The picture of its script that the light shows.
    pub picture: Option<Arc<FxPicture>>,
    pub now: Option<ScriptNow>,
    /// The load of its script.
    pub script: Option<Arc<ScriptTimes>>,
}

/// Everything a reader can observe after one completed wake.
#[derive(Clone)]
pub struct Snapshot {
    state: State,
    universes: Universes,
    held: RawHolds,
    frame: Pages<Levels>,
    sources: Pages<[SourceTag; ADDRESSES]>,
    plays: Pages<[SourceTag; ADDRESSES]>,
    output_health: Vec<OutputHealth>,
    latency: Times,
    playhead: Times,
    fx: Vec<FxShown>,
    all_scripts: Arc<AllScriptTimes>,
    link: LinkTimes,
    frozen: Vec<Option<Since>>,
    /// Whether Doctor has its light. Only then its channels are those of the frame.
    doctor_lights: bool,
    doctor: RawHolds,
    applied: u64,
    revision: u64,
}

/// What gives a channel its value at the output in one frame (M1).
#[derive(Clone, Copy, Debug)]
#[expect(
    clippy::large_enum_variant,
    reason = "the Why view asks for one origin at a time, off the tick thread"
)]
pub enum Origin {
    /// No cue stack and no programmer value: the channel shows its home value.
    Home,
    /// A programmer value or a raw hold.
    Programmer,
    /// The play of a cue stack.
    Play(Play),
    /// A part of the show of the open song.
    Song(SongPart),
}

/// How the programmer has a channel in one frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ByHand {
    /// It holds this channel value.
    Channel(u8),
    /// It has a value of a light, also in the Fade of its release.
    Light,
    /// A channel value goes in the Fade of its release.
    Leaving,
    /// Doctor has the channel, and the frame does not know whether the programmer holds a light below it.
    Hidden,
}

/// How late an output's device was handed its frames, so far: on the output's own
/// thread, as the send begins.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Lateness {
    pub p99: Duration,
    pub worst: Duration,
}

impl Snapshot {
    pub(crate) fn new(universes: Universes, priority: Priority) -> Self {
        Self {
            state: State::new(priority),
            universes,
            held: RawHolds::default(),
            frame: Pages::default(),
            sources: Pages::default(),
            plays: Pages::default(),
            output_health: Vec::new(),
            latency: Times::ZERO,
            playhead: Times::ZERO,
            fx: Vec::new(),
            all_scripts: Arc::default(),
            link: LinkTimes::ZERO,
            frozen: Vec::new(),
            doctor_lights: false,
            doctor: RawHolds::default(),
            applied: 0,
            revision: 0,
        }
    }

    /// Room for a show of the size `size`.
    pub(crate) fn with_room(universes: Universes, size: &Size) -> Self {
        let (rows, none) = (&size.rows, Rows::default());
        let tags = || Pages::new(rows, &none, || [SourceTag::REST; ADDRESSES]);
        Self {
            state: State::new(Priority::RealTime).with_room(size.plays, size.outputs),
            held: RawHolds::new(rows, &none),
            doctor: RawHolds::new(rows, &none),
            frame: Pages::new(rows, &none, || Levels::ZERO),
            sources: tags(),
            plays: tags(),
            output_health: vec![OutputHealth::ZERO; size.outputs],
            frozen: vec![None; size.plays],
            ..Self::new(universes, Priority::RealTime)
        }
    }

    /// Takes the memory for the FX of `small`.
    pub(crate) fn take_fx(&mut self, small: &mut Self) {
        std::mem::swap(&mut self.fx, &mut small.fx);
    }

    /// Whether it has as much room as the show of `from`.
    pub(crate) fn has_room_for(&self, from: &Publication<'_>) -> bool {
        let [plays, outputs] = from.state.room();
        self.frame.covers(from.plays)
            && self.frozen.len() >= plays
            && self.output_health.len() >= outputs
    }

    /// Copies one completed wake into an existing publication box without allocating. `rows` gives the rows
    /// of Go and Back of a play, and the cue that shows.
    pub(crate) fn publish<I: IntoIterator<Item = ActiveRow>>(
        &mut self,
        from: Publication<'_>,
        rows: impl Fn(&Play) -> (I, Option<u16>, Option<Duration>),
    ) {
        from.state.show_in(&mut self.state, rows);
        self.held.copy(from.held);
        from.frame.copy_values(&mut self.frame);
        from.frame.copy_sources(&mut self.sources);
        self.plays.each_with(from.plays, |to, from| *to = *from);
        for (to, from) in self.output_health.iter_mut().zip(from.output_health) {
            *to = *from;
        }
        self.latency = from.latency;
        self.playhead = from.playhead;
        self.fx.clear();
        self.fx.extend(from.fx.iter().filter_map(|fx| {
            let place = fx.now.place;
            Some(FxShown {
                item: fx.item,
                work: Arc::clone(from.fx_loads.get(place)?),
                picture: from.lanes.picture(place).map(Arc::clone),
                now: from.lanes.script(place),
                script: from.lanes.load(place).map(Arc::clone),
            })
        }));
        self.all_scripts.clone_from(&from.lanes.all);
        self.link = from.link;
        for (to, from) in self.frozen.iter_mut().zip(from.frozen) {
            *to = *from;
        }
        self.doctor_lights = from.doctor.is_some();
        if let Some(doctor) = from.doctor {
            self.doctor.copy(doctor);
        }
        self.applied = from.applied;
        self.revision = from.revision;
    }

    /// The immutable performance state used on the wire.
    pub const fn performance(&self) -> &State {
        &self.state
    }

    pub fn frame(&self) -> u64 {
        self.state.frame
    }

    pub fn now(&self) -> Duration {
        self.state.now
    }

    /// The time and the beats since its start at which `play` sampled in the frame.
    pub fn sample_since(&self, play: &Play) -> Since {
        self.state.sample_since(play)
    }

    /// The moment since its start whose values `play` shows in the frame: in its Fade out the one of
    /// its stop, and for a kept play the one at which it froze. `None` while it waits.
    pub fn moment(&self, play: &Play) -> Option<Since> {
        let frozen = self.frozen.get(play.play.slot()).copied().flatten();
        Moment::of(&self.state, play, frozen).map(|moment| moment.since)
    }

    /// The level of each modifier slot in the frame.
    pub fn levels(&self) -> [u8; MODIFIERS] {
        self.state.levels()
    }

    pub fn blackout(&self) -> bool {
        self.state.blackout
    }

    pub fn output(&self, output: OutputNumber) -> Option<Output> {
        self.state.attached_output(output)
    }

    pub fn next_output_due(&self) -> Option<Duration> {
        self.state.next_output_due()
    }

    pub fn outputs_due_at(&self, at: Duration) -> usize {
        crate::due(self.state.attached_outputs(), at).count()
    }

    pub fn active_plays(&self) -> impl Iterator<Item = Play> + '_ {
        self.state.active_plays().copied()
    }

    pub fn play_at(&self, slot: usize) -> Option<Play> {
        self.state.play_at(slot)
    }

    pub fn has_play(&self, slot: usize) -> bool {
        self.state.has_play(slot)
    }

    /// How many universes the picture shows, from universe 1 on: up to the last one that something uses, and at
    /// least [`Universes::DEFAULT`]. An engine for fewer universes shows fewer.
    fn count(&self) -> usize {
        let used = self.frame.count().max(Universes::DEFAULT.count().into());
        used.min(self.universes.count().into())
    }

    /// The levels that the raw channels of each universe hold.
    pub fn universes(&self) -> Vec<&Levels> {
        self.held_rows().map(|(levels, _)| levels).collect()
    }

    /// The levels that the raw channels hold and the bytes of the frame, universe by universe: what the Mixer
    /// decided and the outputs send. The whole frame each time, never a change (DP5.1). `None` for a universe
    /// that nothing uses, past those that the desk always shows, so that a universe with a high number costs no
    /// row of 512 channels for each one before it.
    pub fn rows(&self) -> [Vec<Option<&Levels>>; 2] {
        let shown = usize::from(Universes::DEFAULT.count());
        let row =
            |universe: usize, own: Option<_>| own.or((universe < shown).then_some(&Levels::ZERO));
        let held = |universe| self.held.universe(universe).map(|row| &row.levels);
        let count = 0..self.count();
        [
            count.clone().map(|at| row(at, held(at))).collect(),
            count.map(|at| row(at, self.sends(at))).collect(),
        ]
    }

    /// Each universe that something uses, counted from 0, with its bytes.
    pub fn used(&self) -> impl Iterator<Item = (usize, &Levels)> {
        self.frame.universes()
    }

    /// The bytes of the universe `universe`, counted from 0: `None` when nothing uses it.
    pub fn sends(&self, universe: usize) -> Option<&Levels> {
        self.frame.universe(universe)
    }

    /// The raw channels that are held in each universe.
    pub fn holds(&self) -> Vec<&ChannelSet> {
        self.held_rows().map(|(_, held)| held).collect()
    }

    fn held_rows(&self) -> impl Iterator<Item = (&Levels, &ChannelSet)> {
        (0..self.count()).map(|universe| {
            let row = self.held.universe(universe);
            row.map_or((&Levels::ZERO, &ChannelSet::NONE), |row| {
                (&row.levels, &row.held)
            })
        })
    }

    /// What gives `channel` its value in this wake's frame: the winner that the Mixer
    /// tagged. A play that left its slot after the frame gives the home value.
    pub fn origin(&self, channel: ChannelNumbers) -> Result<Origin, Refusal> {
        let at = channel.check(self.universes)?;
        let tag = self.source(at.index()).unwrap_or(SourceTag::REST);
        Ok(self.origin_of(tag))
    }

    /// What gives the channel `at` of the Mixer its value while the programmer does not hold it,
    /// as the Mixer decided it in this wake's frame. `at` counts from 0 over the space, with the
    /// intensity of each light that no dimmer carries after the channels ([`Pair::intensity`]).
    pub fn below_programmer(&self, at: u32) -> Origin {
        let tag = (self.plays.get(at as usize)).and_then(|(row, at)| row.get(at).copied());
        self.origin_of(tag.unwrap_or(SourceTag::REST))
    }

    /// Each channel of the Mixer that a play has while the programmer does not hold it, counted from 0 over
    /// the space, with the slot of the play.
    pub fn played(&self) -> impl Iterator<Item = (u32, usize)> + '_ {
        (self.plays.universes()).flat_map(|(universe, row)| {
            (row.iter().enumerate()).filter_map(move |(at, tag)| {
                let slot = tag.entry().filter(|slot| *slot < GRAB_ENTRIES)?;
                Some((u32::try_from(universe * ADDRESSES + at).ok()?, slot))
            })
        })
    }

    /// Each channel of the Mixer that the programmer has, counted from 0 over the space.
    pub fn programmed(&self) -> impl Iterator<Item = u32> + '_ {
        (self.sources.universes()).flat_map(|(universe, row)| {
            (row.iter().enumerate())
                .filter(|(_, tag)| tag.is_programmer())
                .filter_map(move |(at, _)| u32::try_from(universe * ADDRESSES + at).ok())
        })
    }

    /// The value at which the programmer holds the raw channel `at`, counted from 0 over the space.
    pub fn held(&self, at: usize) -> Option<u8> {
        self.held.held(at)
    }

    /// Who set the channel `at`, counted from 0 over the space.
    fn source(&self, at: usize) -> Option<SourceTag> {
        let (row, at) = self.sources.get(at)?;
        row.get(at).copied()
    }

    /// The value that the light of Doctor gives the channel `at`, counted from 0 over the space, in
    /// this wake's frame.
    pub fn doctor(&self, at: usize) -> Option<u8> {
        self.doctor.held(at).filter(|_| self.doctor_lights)
    }

    /// How the programmer has the channel `at`, counted from 0 over the space, in this wake's frame.
    pub fn by_hand(&self, at: usize) -> Option<ByHand> {
        let tag = self.source(at)?;
        if tag != SourceTag::RAW {
            return tag.is_programmer().then_some(ByHand::Light);
        }
        Some(match self.held.held(at) {
            Some(value) => ByHand::Channel(value),
            None if self.doctor(at).is_some() => ByHand::Hidden,
            None => ByHand::Leaving,
        })
    }

    fn origin_of(&self, tag: SourceTag) -> Origin {
        match (tag, tag.entry()) {
            (SourceTag::RAW, _) => Origin::Programmer,
            (_, None) => Origin::Home,
            // The source table has the plays by slot first, then the grabs, then the parts of
            // the show of the open song.
            (_, Some(slot)) if slot < GRAB_ENTRIES => {
                self.play_at(slot).map_or(Origin::Home, Origin::Play)
            }
            (_, Some(entry)) => SongPart::at(entry).map_or(Origin::Programmer, Origin::Song),
        }
    }

    /// For each channel of this wake's frame that has a source: the part of the show of the open
    /// song that holds it, `None` when something else does.
    pub fn sources(&self) -> impl Iterator<Item = Option<SongPart>> + '_ {
        (self.sources.universes())
            .flat_map(|(_, row)| row)
            .filter(|&&tag| tag != SourceTag::REST)
            .map(|tag| tag.entry().and_then(SongPart::at))
    }

    /// The byte the Mixer decided for `address` of `universe` (both from 1) in this
    /// wake's frame, for tests.
    #[cfg(feature = "test-support")]
    pub fn sent(&self, universe: u16, address: u16) -> u8 {
        let (Some(universe), Some(address)) = (universe.checked_sub(1), address.checked_sub(1))
        else {
            return 0;
        };
        self.sends(usize::from(universe))
            .and_then(|row| row.0.get(usize::from(address)))
            .copied()
            .unwrap_or(0)
    }

    /// The channels whose held levels changed since `before`.
    pub fn channel_changes_since<'a>(
        &'a self,
        before: &'a Self,
    ) -> impl Iterator<Item = ChannelLevel> + 'a {
        let row = |of: &'a Self, universe| of.held.universe(universe).map(|row| &row.levels);
        let universes = 0..self.frame.count().max(before.frame.count());
        universes.flat_map(move |universe| {
            let [before, now] = [before, self].map(|of| row(of, universe).unwrap_or(&Levels::ZERO));
            crate::changes(universe, before, now)
        })
    }

    /// Fills the cumulative measurements for this output at the snapshot's wake time.
    /// Returns false if the slot has no output.
    pub fn health_sample(&self, output: OutputNumber, sample: &mut HealthSample) -> bool {
        let Some(health) = self.output_health.get(output.slot()) else {
            return false;
        };
        if !self.state.record_output_health(output, sample) {
            return false;
        }
        sample.at = self.state.now;
        sample.generation = health.generation;
        sample.lateness = health.lateness;
        sample.press = health.press;
        sample.press_missing = health.press_missing;
        sample.outages = health.outages;
        sample.prior_runs = health.prior_runs;
        sample.prior_outages = health.prior_outages;
        sample.frames_handed = health.handed;
        true
    }

    /// How late this output's device was handed its frames. `None` before its first.
    pub fn lateness(&self, output: OutputNumber) -> Option<Lateness> {
        let lateness = self.output_health.get(output.slot())?.lateness.summary()?;
        Some(Lateness {
            p99: lateness.p99,
            worst: lateness.worst,
        })
    }

    /// Frames handed to this output's own thread since it was attached, this wake's
    /// too. What came of each is counted in its counters once its thread is done with it.
    pub fn handed(&self, output: OutputNumber) -> u64 {
        self.output_health
            .get(output.slot())
            .map_or(0, |health| health.handed)
    }

    /// The load of the Playhead of the open song: the work of each frame in which it ran, so
    /// the count is the number of these frames. `None` until it has run (LOAD-SUMMARY).
    pub fn playhead_load(&self) -> Option<Summary> {
        self.playhead.summary()
    }

    /// The picture of a script that the FX `item` showed in the frame, and the load of the FX.
    /// `None` for an FX that does not run.
    pub fn fx_picture(&self, item: FxItem) -> Option<(&FxPicture, ShortSummary)> {
        let fx = self.fx.iter().find(|fx| fx.item == item)?;
        Some((fx.picture.as_deref()?, fx.work.summary()?))
    }

    /// The joined picture of the cue of the FX `item`, on the cells of this FX (FX-LAYERS). `None` for
    /// an FX that shows no picture.
    pub fn fx_preview(&self, item: FxItem) -> Option<Preview> {
        let (own, _) = self.fx_picture(item)?;
        let picture = |at| {
            let item = FxItem { at, ..item };
            let shown = (self.fx.iter()).find(|fx| fx.item == item);
            let cells = shown.and_then(|fx| Some(&*fx.picture.as_ref()?.cells));
            (cells.unwrap_or_default(), 1.0.into())
        };
        Some(own.drawing.layers.preview(item.at, &picture))
    }

    /// Each FX that runs, with its load.
    pub fn fx(&self) -> &[FxShown] {
        &self.fx
    }

    /// The load of all scripts together, since the engine started.
    pub fn all_scripts(&self) -> &AllScriptTimes {
        &self.all_scripts
    }

    /// Lets the FX go, so that the tick frees nothing.
    pub(crate) fn clear_fx(&mut self) {
        self.fx.clear();
    }

    /// Takes the larger one of `room` when it has too little room for `count` FX, and leaves its own.
    pub(crate) fn take_room(&mut self, count: usize, room: &mut [Vec<FxShown>]) {
        if self.fx.capacity() < count
            && let Some(more) = room.iter_mut().max_by_key(|more| more.capacity())
        {
            std::mem::swap(&mut self.fx, more);
        }
    }

    /// The script of each FX that runs in the frame.
    pub fn scripts(&self) -> impl Iterator<Item = ScriptNow> {
        self.fx.iter().filter_map(|fx| fx.now)
    }

    /// The time from the arrival of the bytes of a message of VirtualDJ to the frame that uses
    /// its beat or its tempo. `None` until the first one (A 186).
    pub fn link_latency_load(&self) -> Option<Summary> {
        self.link.latency.summary()
    }

    /// The work of the decoder of the link for a message that it read to its end. `None`
    /// until the first one (A 186).
    pub fn link_work_load(&self) -> Option<Summary> {
        self.link.work.summary()
    }

    /// How many messages of VirtualDJ the decoder refused (A 186).
    pub const fn link_refused_load(&self) -> u32 {
        self.link.refused
    }

    /// The time from a send to the frame that carries it, for 95 of 100 commands.
    pub fn send_to_frame_p95(&self) -> Option<Duration> {
        self.latency.summary().map(|latency| latency.p95)
    }

    /// How many commands this wake and the ones before applied.
    pub fn applied(&self) -> u64 {
        self.applied
    }

    /// The front revision read at this wake's cutoff.
    pub fn revision(&self) -> u64 {
        self.revision
    }

    pub(crate) fn generation(&self, output: usize) -> u64 {
        self.output_health
            .get(output)
            .map_or(0, |health| health.generation)
    }
}

#[derive(Clone, Copy)]
pub(crate) struct OutputHealth {
    pub lateness: Times,
    pub press: Times,
    pub generation: u64,
    pub handed: u64,
    pub press_missing: u64,
    pub outages: u64,
    pub prior_runs: u64,
    pub prior_outages: u64,
}

impl OutputHealth {
    pub(crate) const ZERO: Self = Self {
        lateness: Times::ZERO,
        press: Times::ZERO,
        generation: 0,
        handed: 0,
        press_missing: 0,
        outages: 0,
        prior_runs: 0,
        prior_outages: 0,
    };
}
