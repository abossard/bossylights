//! The mutable tick state, scheduler, and cutover accounting. Nothing in this module
//! waits for the front: commands arrive through one-way queues.

use crate::capacity::{Outputs, Room};
use crate::front::{Arrived, Brings, Queued, Retired, Sent};
use crate::fx_lane::{FxLanes, StackSet};
use crate::lane::{Lane, Prefix};
use crate::publication::{BOXES, Hand};
use crate::records::Writer;
use crate::snapshot::{FxShown, LinkTimes, OutputHealth, Publication};
use crate::*;
use cue_stacks::ProgrammerFx;
use cue_stacks::light::{
    Live, Measure, Next, Plans, Size, Version, Work, desk_of, light, scripts_next,
};
use engine_core::record::{News, Part, PartKind, Record, What, nanos, number};
use engine_core::{
    AtPress, DeckEvent, Decks, Field, Follow, GROUP_MASTER, GrabChange, GrabEntry, Held,
    PROGRAMMER_FX, Play, RawChange, RowPress, SourceTag, StopWay, TempoSource, TimeUnit, first_due,
};
use measure::{SharedSum, Times};
use std::collections::BTreeSet;
use std::time::Instant;

/// The time that the engine took for the parts of a frame, beside [`crate::capacity::Plays::took`].
struct Took {
    clock: Clock,
    /// Until the engine knew the place in each song, while its Playhead runs.
    playhead: Option<Duration>,
    /// For each FX of the frame, in their order. A script draws on its own thread, so its time is
    /// not in it.
    fx: Vec<Duration>,
    /// For the samples of the shows of the songs whose Playhead runs, on the wall. `None` while no
    /// Playhead runs (SONG-PLAYHEAD-LOAD, A 173).
    songs: Option<Duration>,
    play_began: Duration,
    song_began: Instant,
    fx_began: Duration,
}

impl Took {
    fn new(clock: Clock) -> Self {
        Self {
            clock,
            playhead: None,
            fx: Vec::new(),
            songs: None,
            play_began: Duration::ZERO,
            song_began: Instant::now(),
            fx_began: Duration::ZERO,
        }
    }

    /// Before a frame. The Playhead of the open song also runs with no show.
    fn clear(&mut self, runs: bool) {
        self.playhead = None;
        self.fx.clear();
        self.songs = runs.then_some(Duration::ZERO);
    }
}

/// The clock of a frame.
struct Frames<'a> {
    took: &'a mut Took,
    /// For each play, by slot.
    plays: &'a mut [Option<Duration>],
}

impl Measure for Frames<'_> {
    fn begins(&mut self, work: Work) {
        let Self { took, .. } = self;
        match work {
            Work::Play { playhead, .. } => {
                took.play_began = took.clock.now();
                if playhead {
                    took.song_began = Instant::now();
                }
            }
            Work::Fx(_) => took.fx_began = took.clock.now(),
            Work::Place { .. } => {}
        }
    }

    fn ends(&mut self, work: Work) {
        let Self { took, plays } = self;
        match work {
            Work::Place { playhead: true } => {
                let found = took.clock.now();
                *took.playhead.get_or_insert_default() += found.saturating_sub(took.play_began);
                took.play_began = found;
            }
            Work::Place { playhead: false } => {}
            Work::Play { slot, playhead } => {
                let time = took.clock.now().saturating_sub(took.play_began);
                if let Some(play) = plays.get_mut(slot) {
                    *play.get_or_insert_default() += time;
                }
                if playhead {
                    *took.songs.get_or_insert_default() += took.song_began.elapsed();
                }
            }
            Work::Fx(these) => {
                let time = took.clock.now().saturating_sub(took.fx_began);
                let each = time / u32::try_from(these.len().max(1)).unwrap_or(u32::MAX);
                if took.fx.len() < these.end {
                    took.fx.resize(these.end, Duration::ZERO);
                }
                for fx in took.fx.get_mut(these).into_iter().flatten() {
                    *fx += each;
                }
                // the time of an FX is not in the time of its play
                took.play_began += time;
            }
        }
    }
}

/// The time from one place of an FX to the next one in the records: 64 of them are 0.5 s.
const FX_TURN: u128 = Duration::from_millis(500).as_nanos() / 64;

/// Whether the FX at a place tells its own time in the wake at `now`, after the one at `before`:
/// 2 times in 1 s, and not all FX in the same wake.
fn fx_tells(before: Duration, now: Duration) -> impl Fn(usize) -> bool {
    let [from, to] = [before, now].map(|at| (at.as_nanos() / FX_TURN) as usize);
    move |place| place.wrapping_sub(from + 1) % 64 < to.saturating_sub(from)
}

/// `play` in the records: its cue stack, or the show of a song.
fn part_of(play: &Play) -> Part {
    (play.stack()).map_or(Part::only(PartKind::Song), Part::cue_stack)
}

/// What the press `command` changes: a cue stack, the show of the open song or the programmer.
/// `None` for another press, for example on the Master. `state` is the one before the press, which
/// has each play that the press ends.
fn changed_by(command: &EngineCommand, state: &State) -> Option<Part> {
    let of = |play: PlayId| {
        let now = state.play_at(play.slot());
        now.filter(|now| now.play == play).map(part_of)
    };
    match *command {
        // The show of the open song starts with the cue stack 0 ([`Play::song`]).
        EngineCommand::Start { stack: 0, .. }
        | EngineCommand::FollowPlayhead { .. }
        | EngineCommand::Transport(_)
        | EngineCommand::HandTakes(_) => Some(Part::only(PartKind::Song)),
        EngineCommand::Start { stack, .. } | EngineCommand::Priority { stack, .. } => {
            Some(Part::cue_stack(stack))
        }
        EngineCommand::Grab { .. }
        | EngineCommand::Grabs
        | EngineCommand::Raw(_)
        | EngineCommand::SetChannel { .. }
        | EngineCommand::ReleaseChannel { .. }
        | EngineCommand::ReleaseChannels
        | EngineCommand::ReleaseAll => Some(Part::only(PartKind::Programmer)),
        EngineCommand::Stop(stop) => of(stop.play()),
        EngineCommand::Go(press) | EngineCommand::Back(press) => of(press.play()),
        EngineCommand::Plan { play }
        | EngineCommand::LongPress { play, .. }
        | EngineCommand::Level { play, .. }
        | EngineCommand::Release { play }
        | EngineCommand::StopOnLaunch { launch: play, .. }
        | EngineCommand::ShowCues { play, .. }
        | EngineCommand::GoTo { play, .. }
        | EngineCommand::CountOnBeat { play } => of(play),
        EngineCommand::Tick { .. }
        | EngineCommand::Handed { .. }
        | EngineCommand::Sent { .. }
        | EngineCommand::Blackout { .. }
        | EngineCommand::Master { .. }
        | EngineCommand::GroupMasters
        | EngineCommand::Lock { .. }
        | EngineCommand::RecordOption { .. }
        | EngineCommand::Attach { .. }
        | EngineCommand::RemoveOutput { .. }
        | EngineCommand::Test { .. }
        | EngineCommand::Fields
        | EngineCommand::ProgrammerFx
        | EngineCommand::Doctor(_)
        | EngineCommand::Shine { .. }
        | EngineCommand::Rules { .. }
        | EngineCommand::Settle { .. }
        | EngineCommand::Tap
        | EngineCommand::Feed { .. }
        | EngineCommand::SetDownbeat
        | EngineCommand::AutomaticTempo
        | EngineCommand::Hears { .. }
        | EngineCommand::Offset { .. }
        | EngineCommand::StartOnAudio { .. }
        | EngineCommand::BpmRange { .. }
        | EngineCommand::Beat(_) => None,
    }
}

/// The plays that must be at the time of a command before the engine applies it.
enum Settles {
    None,
    One(PlayId),
    All,
}

/// The plays that `command` reads or changes, or whose beats it moves. The others settle with the frame.
fn settles(command: &EngineCommand) -> Settles {
    match *command {
        EngineCommand::Stop(stop) | EngineCommand::StopOnLaunch { stop, .. } => {
            Settles::One(stop.play())
        }
        EngineCommand::Go(press) | EngineCommand::Back(press) => Settles::One(press.play()),
        EngineCommand::Start { play, .. }
        | EngineCommand::Plan { play }
        | EngineCommand::LongPress { play, .. }
        | EngineCommand::Level { play, .. }
        | EngineCommand::Release { play }
        | EngineCommand::ShowCues { play, .. }
        | EngineCommand::GoTo { play, .. }
        | EngineCommand::CountOnBeat { play } => Settles::One(play),
        EngineCommand::Priority { .. }
        | EngineCommand::Grab { .. }
        | EngineCommand::Grabs
        | EngineCommand::Raw(_)
        | EngineCommand::SetChannel { .. }
        | EngineCommand::ReleaseChannel { .. }
        | EngineCommand::ReleaseChannels
        | EngineCommand::Handed { .. }
        | EngineCommand::Sent { .. }
        | EngineCommand::Blackout { .. }
        | EngineCommand::Master { .. }
        | EngineCommand::GroupMasters
        | EngineCommand::Lock { .. }
        | EngineCommand::RecordOption { .. }
        | EngineCommand::Attach { .. }
        | EngineCommand::RemoveOutput { .. }
        | EngineCommand::Test { .. }
        | EngineCommand::ProgrammerFx
        | EngineCommand::Doctor(_)
        | EngineCommand::Shine { .. } => Settles::None,
        EngineCommand::FollowPlayhead { .. }
        | EngineCommand::Transport(_)
        | EngineCommand::HandTakes(_)
        | EngineCommand::ReleaseAll
        | EngineCommand::Tick { .. }
        | EngineCommand::Fields
        | EngineCommand::Rules { .. }
        | EngineCommand::Settle { .. }
        | EngineCommand::Tap
        | EngineCommand::Feed { .. }
        | EngineCommand::SetDownbeat
        | EngineCommand::AutomaticTempo
        | EngineCommand::Hears { .. }
        | EngineCommand::Offset { .. }
        | EngineCommand::StartOnAudio { .. }
        | EngineCommand::BpmRange { .. }
        | EngineCommand::Beat(_) => Settles::All,
    }
}

/// What the tick thread owns. Every buffer is made before it starts.
pub(crate) struct Ticker {
    shared: Arc<Shared>,
    commands: rtrb::Consumer<Sent>,
    /// The beats of the tempo sources ([`crate::Beats`]).
    beats: rtrb::Consumer<SourceBeat>,
    /// What the decoder of the link did with each read ([`crate::Beats::read_load`]).
    reads: rtrb::Consumer<Decoded>,
    /// What came to the decks ([`crate::Engine::decks`]).
    deck_events: rtrb::Consumer<DeckEvent>,
    /// The states of the decks. Only this thread changes them.
    decks: Decks,
    /// How far the course of the followed deck was from each song time that the deck reported.
    deck_error: Times,
    retired: rtrb::Producer<Retired>,
    /// The scripts of the FX that run and of those that can start next.
    lanes: FxLanes,
    /// What grows with the show.
    room: Room,
    /// The time of the last frame.
    framed: Duration,
    /// The load of the FX at each place: the work of each frame since it started.
    fx_loads: Vec<Arc<SharedSum>>,
    /// The room for the FX in the boxes of the pictures ([`Snapshot::take_room`]).
    fx_shown: [Vec<FxShown>; BOXES],
    /// The time that the parts of the last frame took, for the records (ENGINE-RECORDS).
    took: Took,
    latency: Times,
    /// The work of the Playhead in each frame in which it ran (LOAD-SUMMARY).
    playhead: Times,
    /// The load of the link to VirtualDJ (A 186).
    link: LinkTimes,
    applied: u64,
    revision: u64,
    hand: Hand,
    /// When the commands were sent, until each output carried them.
    carried: Box<Carried>,
    clock: Clock,
    trace: Trace,
    /// What this thread does, for a reader (ENGINE-RECORDS).
    records: Writer,
    /// The time of the last wake that told the records.
    noted: Duration,
    #[cfg(feature = "test-support")]
    timings: Option<timing::TimingWriter>,
}

pub(crate) struct TickerStart {
    pub universes: Universes,
    pub shared: Arc<Shared>,
    pub commands: rtrb::Consumer<Sent>,
    pub beats: rtrb::Consumer<SourceBeat>,
    pub reads: rtrb::Consumer<Decoded>,
    pub deck_events: rtrb::Consumer<DeckEvent>,
    pub retired: rtrb::Producer<Retired>,
    pub lanes: FxLanes,
    pub hand: Hand,
    pub clock: Clock,
    pub trace: Trace,
    pub records: Writer,
    #[cfg(feature = "test-support")]
    pub timings: Option<timing::TimingWriter>,
}

/// The tick owns both lanes from T6 until T9. The pending output has its own
/// deadline and press prefix, so its frames never advance the visible old run.
pub(crate) struct Switch {
    next: Box<Lane>,
    schedule: Output,
    reuse: bool,
    presses: u64,
    handed: u64,
    lateness: Times,
}

impl Ticker {
    fn revised(&mut self, revision: u64) {
        self.revision = revision;
    }

    fn applied(&self) -> u64 {
        self.applied
    }

    fn applied_one(&mut self) {
        self.applied = self.applied.wrapping_add(1);
    }

    fn update(&mut self, command: EngineCommand) {
        if let EngineCommand::Doctor(change) = command {
            self.room.doctor.apply(change);
            return;
        }
        if let EngineCommand::Shine { bright, change } = command {
            self.room.shines.apply(bright, change);
            return;
        }
        if let EngineCommand::Attach { output, rate } = command {
            // the frames of a held lane set the grid too, and the other outputs keep their schedules until T9
            let due = first_due(self.served(), rate, self.room.live.state.now);
            (self.room.live.state).set_output_schedule(output, Output::new(rate, due));
            return;
        }
        let Room { live, held, .. } = &mut self.room;
        live.state.apply(held, &mut live.grabs, command);
    }

    fn sent(
        &mut self,
        output: OutputNumber,
        (outcome, watch): (Outcome, Watch),
        at: Duration,
        prefix: lane::Prefix,
    ) {
        let slot = output.slot();
        // A show can move a lane with a frame still in flight. Its status, counters
        // and lateness count, but only its own attachment counts presses and outages.
        let current = prefix.attachment == (slot, self.generation(slot));
        let before = self
            .room
            .live
            .state
            .attached_output(output)
            .map(Output::connection);
        self.update(EngineCommand::Sent {
            output,
            outcome,
            watch: if current { watch } else { Watch::Unwatched },
            at,
        });
        if current
            && !matches!(before, Some(Status::Reconnecting { .. }))
            && matches!(
                self.room
                    .live
                    .state
                    .attached_output(output)
                    .map(Output::connection),
                Some(Status::Reconnecting { .. })
            )
            && let Some(health) = self.room.outputs.health.get_mut(slot)
        {
            health.outages = health.outages.wrapping_add(1);
        }
        if current
            && outcome == Outcome::Accepted
            && let Some(place) = self
                .room
                .outputs
                .staged
                .iter_mut()
                .find(|place| place.is_none())
        {
            *place = Some(Accepted { output, prefix, at });
        }
    }

    /// A frame of `output` that was due at `due` came to its end at `at`: counts it, and tells
    /// the reader of the records.
    fn finished(
        &mut self,
        output: OutputNumber,
        (outcome, watch): (Outcome, Watch),
        due: Duration,
        at: Duration,
        prefix: lane::Prefix,
    ) {
        let late = at.saturating_sub(due);
        self.late(output.slot(), late);
        self.sent(output, (outcome, watch), at, prefix);
        let sent = What::Sent {
            output,
            outcome,
            late: nanos(late),
        };
        self.records
            .write(Record::new(at, number(prefix.presses), sent));
    }

    /// Tells the reader of the records what changed in the wake at `now`, then the engine frame
    /// itself. The wake was to come at `target`, if an output needs it. `rest` is in
    /// [`What::Frame`]. Gives the time at its end.
    fn note(&mut self, now: Duration, target: Option<Duration>, rest: Duration) -> Duration {
        let cause = number(self.carried.presses.total);
        if self.records.recovered() {
            self.room.told.forget();
        }
        let Self {
            records,
            took,
            noted,
            room:
                Room {
                    told,
                    out,
                    plays,
                    live: Live { state, .. },
                    ..
                },
            ..
        } = self;
        let mut write = |what| records.write(Record::new(now, cause, what));
        let news = News {
            revision: number(self.revision),
            outputs: |output| state.attached_output(output),
            sounds: &out.sounds,
            plays: &out.plays,
            sources: &out.channels,
        };
        told.news(&news, &mut write);
        if let Some(playhead) = took.playhead {
            write(What::Took {
                part: Part::only(PartKind::Playhead),
                ns: nanos(playhead),
            });
        }
        if !out.fx.is_empty() {
            let all = took.fx.iter().sum();
            write(What::AllFx { ns: nanos(all) });
        }
        let tells = fx_tells(std::mem::replace(noted, now), now);
        for (fx, took) in out.fx.iter().zip(&took.fx) {
            if !fx.now.starts && !tells(fx.now.place) {
                continue;
            }
            write(What::Took {
                part: Part::fx(u16::try_from(fx.now.place).unwrap_or(u16::MAX)),
                ns: nanos(*took),
            });
        }
        for (slot, took) in plays.took.iter().enumerate() {
            let (Some(took), Some(play)) = (took, state.play_at(slot)) else {
                continue;
            };
            write(What::Took {
                part: part_of(play),
                ns: nanos(*took),
            });
        }
        let end = self.clock.now();
        let frame = What::Frame {
            late: nanos(target.map_or(Duration::ZERO, |target| now.saturating_sub(target))),
            work: nanos(end.saturating_sub(now)),
            rest: nanos(rest),
        };
        self.records.write(Record::new(now, cause, frame));
        end
    }

    fn late(&mut self, output: usize, time: Duration) {
        if let Some(health) = self.room.outputs.health.get_mut(output) {
            health.lateness.count(time);
        }
    }

    fn handed_one(&mut self, output: usize) {
        if let Some(health) = self.room.outputs.health.get_mut(output) {
            health.handed = health.handed.wrapping_add(1);
        }
    }

    fn attached(&mut self, output: usize) {
        if let Some(test) = self.room.outputs.tests.get_mut(output) {
            *test = Levels::ZERO;
        }
        if let Some(health) = self.room.outputs.health.get_mut(output) {
            let present = OutputNumber::from_slot(output)
                .is_some_and(|number| self.room.live.state.has_output(number));
            let generation = health.generation.wrapping_add(u64::from(present));
            *health = OutputHealth::ZERO;
            health.generation = generation;
            self.shared
                .waits
                .visible(output, if present { generation } else { 0 });
        }
    }

    /// A new attachment starts waiting at its actual first deadline, even if its
    /// first frame is dropped. A held lane starts at T6, not at visibility (T9).
    fn start_wait(&self, number: OutputNumber) {
        let slot = number.slot();
        if let (Some(Some(lane)), Some(schedule)) = (
            self.room.outputs.devices.get(slot),
            self.room.live.state.attached_output(number),
        ) {
            lane.attach(
                Prefix {
                    attachment: (slot, self.generation(slot).wrapping_add(1)),
                    presses: self.carried.presses.total,
                },
                schedule,
            );
        }
    }

    fn cutover(&mut self, output: usize, reuse: bool, handed: u64, lateness: &Times) {
        let prior = self
            .room
            .outputs
            .health
            .get(output)
            .filter(|_| reuse)
            .map(|old| {
                (
                    old.prior_runs.wrapping_add(1),
                    old.prior_outages.wrapping_add(old.outages),
                )
            });
        self.attached(output);
        if let Some(health) = self.room.outputs.health.get_mut(output) {
            (health.prior_runs, health.prior_outages) = prior.unwrap_or_default();
            health.handed = handed;
            health.lateness = *lateness;
        }
    }

    fn generation(&self, output: usize) -> u64 {
        self.room
            .outputs
            .health
            .get(output)
            .map_or(0, |health| health.generation)
    }

    fn count_accepted(&mut self, frame: Accepted) {
        let slot = frame.output.slot();
        let attached = self.room.live.state.has_output(frame.output);
        let Outputs {
            health, accepted, ..
        } = &mut self.room.outputs;
        let (Some(health), Some(accepted)) = (health.get_mut(slot), accepted.get_mut(slot)) else {
            return;
        };
        if !attached {
            return;
        }
        self.carried
            .accepted(frame, accepted, |counted| match counted {
                Counted::Missing(count) => {
                    health.press_missing = health.press_missing.wrapping_add(count);
                }
                Counted::Pressed(latency) => health.press.count(latency),
            });
    }

    /// `output` handed over a frame at `handed`: each command applied since its last
    /// frame took `handed - sent` to get there.
    fn carried_by(&mut self, output: usize, handed: Duration) {
        if let Some(carried) = self.room.outputs.carried.get_mut(output) {
            (self.carried).handed(carried, handed, |time| self.latency.count(time));
        }
    }

    /// A new attachment starts at the current press prefix. The scorecard follows
    /// the device itself, so its handoff history continues when we keep the lane.
    fn carries(&mut self, output: usize, keeps_lane: bool) {
        let Outputs {
            carried, accepted, ..
        } = &mut self.room.outputs;
        if let Some(prefix) = accepted.get_mut(output) {
            *prefix = self.carried.presses.total;
        }
        if !keeps_lane && let Some(carried) = carried.get_mut(output) {
            *carried = self.carried.commands.total;
        }
    }
}

/// Capacity of each send-time history. Overwritten press stamps count as missing.
const CARRY: usize = 4 * QUEUE;

#[derive(Clone, Copy)]
pub(crate) struct Accepted {
    output: OutputNumber,
    prefix: lane::Prefix,
    at: Duration,
}

enum Counted {
    Missing(u64),
    Pressed(Duration),
}

/// Send times indexed by the number of events recorded in this history.
struct Stamps {
    sent: [Duration; CARRY],
    total: u64,
}

impl Stamps {
    const EMPTY: Self = Self {
        sent: [Duration::ZERO; CARRY],
        total: 0,
    };

    fn push(&mut self, at: Duration) {
        if let Some(slot) = self.sent.get_mut(ring(self.total)) {
            *slot = at;
        }
        self.total = self.total.wrapping_add(1);
    }

    fn at(&self, index: u64) -> Option<Duration> {
        self.sent.get(ring(index)).copied()
    }
}

struct Carried {
    /// The scorecard times every applied command up to the lane handoff.
    commands: Stamps,
    /// Device-acceptance timing uses one stamp per command that changes what lights
    /// show: every command but `Attach` and `RemoveOutput`, which only manage outputs.
    presses: Stamps,
}

impl Carried {
    const fn new() -> Self {
        Self {
            commands: Stamps::EMPTY,
            presses: Stamps::EMPTY,
        }
    }

    /// A command sent at `at` was applied. Its press arrived at the engine at `arrived`.
    fn applied(&mut self, queued: &Queued, at: Duration, arrived: Duration) {
        self.commands.push(at);
        if queued.act.is_some() {
            self.presses.push(arrived);
        }
    }

    /// Count through this frame's prefix at the time its device took it. Commands
    /// applied after the frame can already have overwritten some of its stamps.
    fn accepted(&self, frame: Accepted, previous: &mut u64, mut each: impl FnMut(Counted)) {
        let through = frame.prefix.presses;
        let pending = through.wrapping_sub(*previous);
        let newer = self.presses.total.wrapping_sub(through);
        let retained = pending.min((CARRY as u64).saturating_sub(newer));
        each(Counted::Missing(pending - retained));
        for distance in (1..=retained).rev() {
            if let Some(sent) = self.presses.at(through.wrapping_sub(distance)) {
                each(Counted::Pressed(frame.at.saturating_sub(sent)));
            }
        }
        *previous = through;
    }

    /// Each command applied since `carried`, up to a frame handed over at `handed`.
    fn handed(&self, carried: &mut u64, handed: Duration, mut count: impl FnMut(Duration)) {
        let oldest = self.commands.total.saturating_sub(CARRY as u64);
        for command in (*carried).max(oldest)..self.commands.total {
            if let Some(at) = self.commands.at(command) {
                count(handed.saturating_sub(at));
            }
        }
        *carried = self.commands.total;
    }
}

/// Where stamp number `n` lives in its ring.
fn ring(n: u64) -> usize {
    usize::try_from(n % CARRY as u64).unwrap_or(0)
}

impl Ticker {
    pub(crate) fn new(start: TickerStart) -> Self {
        let TickerStart {
            universes,
            shared,
            commands,
            beats,
            reads,
            deck_events,
            retired,
            lanes,
            hand,
            clock,
            trace,
            records,
            #[cfg(feature = "test-support")]
            timings,
        } = start;
        let took = Took::new(clock.clone());
        Self {
            shared,
            commands,
            beats,
            reads,
            deck_events,
            decks: Decks::new(),
            deck_error: Times::ZERO,
            retired,
            lanes,
            room: Room::new(universes, &Size::default(), &Size::default()),
            framed: Duration::ZERO,
            fx_loads: Vec::new(),
            noted: Duration::ZERO,
            fx_shown: Default::default(),
            took,
            latency: Times::ZERO,
            playhead: Times::ZERO,
            link: LinkTimes::ZERO,
            applied: 0,
            revision: 0,
            hand,
            carried: Box::new(Carried::new()),
            clock,
            trace,
            records,
            #[cfg(feature = "test-support")]
            timings,
        }
    }

    /// The real-time loop, an action: reads the clock, waits, hands frames over and
    /// the snapshot. The logic is in `engine-core`. Nothing here may lock, allocate,
    /// block, log or call out. Its devices stay with the caller, including on unwind.
    pub(crate) fn run(&mut self, priority: Priority) {
        self.room.live.state.priority = priority;
        let mut worked = self.clock.now();
        while !self.shared.life.get().over() {
            // Sleep, then spin the last millisecond before an output: a sleep can wake
            // late, a spin cannot. A beat with no output only sleeps.
            let now = self.clock.now();
            let (sleep, spin) = wait(self.scheduled(), self.room.live.state.beat, now);
            let next = spin.unwrap_or_else(|| now.saturating_add(sleep));
            self.lanes.ask(next);
            // The asks take time, so the sleep starts after them.
            let now = self.clock.now();
            let rest = now.saturating_sub(worked);
            let (sleep, spin) = wait(self.scheduled(), self.room.live.state.beat, now);
            self.clock.wait(sleep, spin, &self.shared.life);
            // The cutoff (`wake.rs`): the picture asked for and the commands published
            // so far belong to this wake, then the frame time is read. A command
            // published after it waits for the next wake.
            let asked = self.hand.asked();
            self.shared.wake.fetch_add(1, Ordering::AcqRel);
            let published = self.commands.slots();
            let heard = self.beats.slots();
            let read = self.reads.slots();
            let mut decked = self.deck_events.slots();
            for (action, lane) in self
                .room
                .outputs
                .actions
                .iter_mut()
                .zip(&self.room.outputs.devices)
            {
                *action = (lane.as_ref()).map_or(CutoverEffect::Nothing, |lane| lane.wake_action());
            }
            // read after the commands are counted: a change it counts has all its
            // commands in this wake, or its moment's commands are more than applied
            self.revised(self.shared.revision.load(Ordering::Acquire));
            let now = self.clock.cutoff(&self.shared.life);
            self.apply(EngineCommand::Tick { now });

            // Apply them right before the frame: a press is in the next one.
            for _ in 0..published {
                let Ok(mut sent) = self.commands.pop() else {
                    break;
                };
                // in time order: what the decks did and the grid reached before it was sent comes first
                self.take_decks(&mut decked, Some(sent.at), now);
                self.settle_for(&sent);
                self.take_queued(&mut sent.first, sent.at, sent.arrived);
                for queued in &mut sent.rest {
                    self.take_queued(queued, sent.at, sent.arrived);
                }
                if !sent.rest.is_empty() {
                    let _ = self.retired.push(Retired::Rest(sent.rest));
                }
            }
            // A beat applies after the commands, so that the frame has its grid.
            for _ in 0..heard {
                let Ok(beat) = self.beats.pop() else {
                    break;
                };
                let off = self.room.live.state.clock().off(&beat);
                self.apply(EngineCommand::Beat(beat));
                if let Some(off) = off {
                    let cause = number(self.carried.presses.total);
                    self.records
                        .write(Record::new(now, cause, What::Beat { off }));
                    if beat.source() == TempoSource::Audio {
                        let at = Duration::from_nanos(u64::try_from(beat.time()).unwrap_or(0));
                        let [came, found] = beat.delays().map(Duration::from_nanos).map(nanos);
                        self.records
                            .write(Record::new(at, cause, What::Detected { came, found }));
                        let heard = What::Heard {
                            read: nanos(now.saturating_sub(at)),
                            next: nanos(self.until_step(now)),
                        };
                        self.records.write(Record::new(at, cause, heard));
                    }
                }
                self.link.latency_load(&beat, now);
            }
            for _ in 0..read {
                let Ok(decoded) = self.reads.pop() else {
                    break;
                };
                self.link.read_load(decoded);
            }
            self.take_decks(&mut decked, None, now);
            // the show of a song can have its first cue now, or it lost the last one
            self.room.live.state.settle_look(now);
            self.room.live.state.settle_tempo();
            self.settle(now);
            if let Some(work) = self.frame() {
                self.playhead.count(work);
            }
            self.before_masters();
            self.back();
            self.show_returned();
            // the list goes out of the room while each output of it is served
            let mut serve = std::mem::take(&mut self.room.outputs.serve);
            serve.clear();
            let most = serve.capacity();
            serve.extend(due(self.scheduled(), now).take(most));
            for number in &serve {
                if let Some(action) = self.room.outputs.actions.get(number.slot()).copied() {
                    self.serve(*number, action);
                }
                self.carried_by(number.slot(), self.clock.now());
            }
            self.room.outputs.serve = serve;
            worked = self.note(now, spin, rest);
            self.shared.wake.fetch_add(1, Ordering::Release);
            // Each lane returns frames in order. Across its accepted prefixes this
            // wake, at most CARRY surviving send times can be visited.
            for slot in 0..self.room.outputs.staged.len() {
                if let Some(frame) = self
                    .room
                    .outputs
                    .staged
                    .get_mut(slot)
                    .and_then(Option::take)
                {
                    self.count_accepted(frame);
                    self.trace.counted(frame.output);
                }
            }
            self.show_plays();
            self.shared.applied.store(self.applied(), Ordering::Release);
            self.shared.told.fetch_add(1, Ordering::Release);
            if let Some(asked) = asked {
                let Self {
                    hand,
                    room:
                        Room {
                            plans: Plans { plays: plans, .. },
                            live:
                                Live {
                                    state,
                                    frozen,
                                    wheels,
                                    ..
                                },
                            held,
                            doctor,
                            out,
                            outputs,
                            pictures,
                            ..
                        },
                    fx_loads,
                    fx_shown,
                    lanes,
                    ..
                } = self;
                // The rows of Go and Back of each play, each with the cue that Go starts next in
                // it, from the plan that it plays (A 146, A 147), and the cue that shows.
                let rows = |now: &Play| {
                    let active = now.active;
                    let plan = (plans.get(now.play.slot()).and_then(Option::as_ref))
                        .filter(|version| version.play == now.play)
                        .map(|version| &version.plan);
                    let since = state.sample_since(now);
                    let cue = plan.and_then(|plan| plan.cue_now(&active, since));
                    let left = plan.and_then(|plan| plan.next_in(&active, since));
                    let fades = plan.is_some_and(|plan| plan.fades(&active, since));
                    (
                        plan.into_iter().flat_map(move |plan| plan.rows(active)),
                        cue,
                        left,
                        fades,
                    )
                };
                let small = hand.fill(
                    asked,
                    (pictures, fx_shown),
                    Publication {
                        state,
                        held,
                        frame: &out.channels,
                        plays: &out.plays,
                        output_health: &outputs.health,
                        latency: self.latency,
                        playhead: self.playhead,
                        deck_error: self.deck_error,
                        fx: &out.fx,
                        wheels,
                        fx_loads,
                        lanes,
                        link: self.link,
                        frozen,
                        doctor: doctor.holds(),
                        applied: self.applied,
                        revision: self.revision,
                    },
                    rows,
                );
                if let Some(small) = small {
                    let _ = self.retired.push(Retired::Picture(small));
                }
            }
        }
        for lane in self.room.outputs.devices.iter().flatten() {
            lane.stop_cutover();
        }
    }

    /// How long the FX have from `now` to their next step on the beat: on the grid of the songs whose
    /// shows give light and run, else on the grid of the tempo.
    fn until_step(&self, now: Duration) -> Duration {
        let state = &self.room.live.state;
        let in_song = state.sounding_plays().filter_map(|play| {
            let playhead = state.playhead_of(play)?;
            let version = self.room.plans.plays.get(play.play.slot())?.as_ref()?;
            let next = (version.plan).until_beat(state.sample_since(play), state.parts_of(play))?;
            playhead.until(next)
        });
        (in_song.min()).unwrap_or_else(|| state.clock().settle(now).until_beat(now))
    }

    /// Cross waiting launches, the ends of One time, the ends of Fade outs, the cues that come by
    /// themselves and the starts of cues before the next FIFO event.
    fn settle(&mut self, at: Duration) {
        self.launch(at);
        for slot in 0..self.room.plans.plays.len() {
            self.settle_play(slot);
        }
    }

    /// As [`Self::settle`], before the commands of `sent`, only for the plays that they need ([`settles`]).
    fn settle_for(&mut self, sent: &Sent) {
        let commands = || std::iter::once(&sent.first).chain(&sent.rest);
        if commands().any(|queued| matches!(settles(&queued.command), Settles::All)) {
            return self.settle(sent.at);
        }
        self.launch(sent.at);
        for queued in commands() {
            if let Settles::One(play) = settles(&queued.command) {
                self.settle_play(play.slot());
            }
        }
    }

    /// The decks take the events that came before the engine time `before`, of the `left` events of this
    /// wake. With no such time they take all, and then their time is `now`.
    fn take_decks(&mut self, left: &mut usize, before: Option<Duration>, now: Duration) {
        let now_ns = i64::try_from(now.as_nanos()).unwrap_or(i64::MAX);
        let before = before.map(|at| i64::try_from(at.as_nanos()).unwrap_or(i64::MAX));
        while *left > 0 {
            let came = (self.deck_events.peek()).map(|event| event.at.unwrap_or(now_ns));
            let Some(at) = (came.ok()).filter(|at| before.is_none_or(|before| *at < before)) else {
                break;
            };
            let Ok(DeckEvent { news, .. }) = self.deck_events.pop() else {
                break;
            };
            *left -= 1;
            let follow = self.decks.follow();
            let report = self.decks.step(at, news);
            self.follow_decks(follow, at);
            if let Some(report) = report {
                self.deck_error.count(report.off);
                let cause = number(self.carried.presses.total);
                let used = What::Report {
                    read: nanos(now.saturating_sub(report.at)),
                    off: u32::try_from(report.off.as_micros()).unwrap_or(u32::MAX),
                };
                self.records.write(Record::new(report.at, cause, used));
            }
        }
        if before.is_none() {
            let follow = self.decks.follow();
            self.decks.frame(now_ns);
            self.follow_decks(follow, now_ns);
        }
    }

    /// The Playheads take what the decks give at the engine time `at` in ns, when it is not `before` any more.
    fn follow_decks(&mut self, before: Follow, at: i64) {
        let follow = self.decks.follow();
        if follow != before {
            let at = Duration::from_nanos(u64::try_from(at).unwrap_or(0));
            self.room.live.state.hear(follow, at);
        }
    }

    /// The launches that the grid reached by `at`, and the stops that wait for them.
    fn launch(&mut self, at: Duration) {
        self.apply(EngineCommand::Settle { at });
        self.stop_launched();
    }

    fn settle_play(&mut self, slot: usize) {
        let Some(play) = self.room.live.state.play_at(slot) else {
            return;
        };
        match self.room.plans.next_of(&self.room.live.state, play) {
            Some(Next::Ends) => self.ended(play.play),
            Some(Next::Stops(stop)) => self.stop(stop),
            Some(Next::Starts(active)) => self.room.live.state.set_active(play.play, active),
            None => {}
        }
    }

    /// Gives the front what only the frame tells of each play: whether it launched, and which cues it
    /// shows.
    fn show_plays(&self) {
        for (slot, SharedPlay { launched, cues, .. }) in self.shared.plays.iter() {
            let Some(play) = self.room.live.state.play_at(slot) else {
                continue;
            };
            if !play.state.waits() {
                launched.store(play.play.generation, Ordering::Release);
            }
            if let Some(Some(version)) = self.room.plans.plays.get(slot) {
                let since = self.room.live.state.sample_since(play);
                for (cue, shows) in cues.iter().zip(version.plan.rows_now(&play.active, since)) {
                    cue.store(shows, Ordering::Release);
                }
            }
        }
    }

    /// `stop` takes place in the frame in which `launch` launches (A 134).
    fn stop_on_launch(&mut self, launch: PlayId, stop: Stop) {
        if let Some(waits) = self.room.plays.stops.get_mut(stop.play().slot()) {
            *waits = Some((launch, stop));
            self.room.plays.stops_wait = true;
        }
        self.stop_launched();
    }

    /// Each stop that waits for a launch takes place if its play launched by now, in the
    /// frame of the launch, as Stop stops it. It is gone if its play ended before it
    /// launched. A play that is not the one that the stop names, because it ended and
    /// another took its slot, does not stop.
    fn stop_launched(&mut self) {
        if !std::mem::take(&mut self.room.plays.stops_wait) {
            return;
        }
        for slot in 0..self.room.plays.stops.len() {
            let Some((launch, stop)) = self.room.plays.stops.get(slot).copied().flatten() else {
                continue;
            };
            let state = self
                .room
                .live
                .state
                .play_at(launch.slot())
                .filter(|play| play.play == launch)
                .map(|play| play.state);
            if state.is_some_and(PlayState::waits) {
                self.room.plays.stops_wait = true;
                continue;
            }
            if let Some(waits) = self.room.plays.stops.get_mut(slot) {
                *waits = None;
            }
            if state.is_some() {
                self.stop(stop);
            }
        }
    }

    /// `stop` takes place in this frame, if its play is there. Since the press the play can have
    /// stopped or launched, so it is asked again. Only a stop with no Fade out does not ask: it always
    /// ends the play.
    fn stop(&mut self, stop: Stop) {
        let id = stop.play();
        let Some(play) =
            (self.room.live.state.play_at(id.slot()).copied()).filter(|play| play.play == id)
        else {
            return;
        };
        if stop.way() != StopWay::Release && !play.state.takes_stop() {
            return;
        }
        self.apply(EngineCommand::Stop(stop));
        // The stop ended it, or it has no sample to keep.
        let now = (self.room.live.state.play_at(id.slot())).map(|now| now.state.holds_sample());
        let stays = now.is_some_and(|holds| !holds || self.freeze(&play));
        if !stays {
            return self.ended(id);
        }
        if let StopWay::FadeOut(_) = stop.way()
            && let Some(shared) = self.shared.plays.get(id.slot())
        {
            shared.fading.store(id.generation, Ordering::Release);
        }
    }

    /// `press` in its row, if its play plays and its plan has this row with the cue stack of the
    /// row now (A 147): first the output now, from which its next cue fades (A 55). A row that its
    /// play no longer shows does not step.
    fn step(&mut self, press: RowPress, command: EngineCommand) {
        let (play, row) = (press.play(), press.row());
        let slot = play.slot();
        let shows = |now: &Play| {
            self.room
                .plans
                .plays
                .get(slot)
                .and_then(Option::as_ref)
                .filter(|version| version.play == play)
                .and_then(|version| version.plan.rows(now.active).nth(usize::from(row.level)))
                .is_some_and(|shown| shown.stack == row.stack)
        };
        if self
            .room
            .live
            .state
            .play_at(slot)
            .is_some_and(|now| now.play == play && now.state.plays() && shows(now))
        {
            self.press(slot);
            self.apply(command);
        }
    }

    /// The next cue of the play in `slot` goes from the output of the last frame.
    fn press(&mut self, slot: usize) {
        let ago = self.room.live.state.since(self.framed);
        let Room {
            plans, live, out, ..
        } = &mut self.room;
        cue_stacks::light::press(plans, live, out, (slot, ago));
    }

    /// `play` goes to a cue of its cue stack, if it plays: first the output now, from which the cue fades,
    /// as after a Go.
    fn go_to(&mut self, play: PlayId, to: (u16, bool), command: EngineCommand) {
        let slot = play.slot();
        let now = (self.room.live.state.play_at(slot)).filter(|now| now.play == play);
        if let Some(now) = now.filter(|now| now.state.plays())
            && let Some(Some(version)) = self.room.plans.plays.get(slot)
            && let since = self.room.live.state.sample_since(now)
            && let Some(active) = version.plan.goes_to(now.active, since, to)
        {
            self.press(slot);
            self.room.live.state.set_active(play, active);
            self.apply(command);
        }
    }

    /// The play of `version` goes on where it is in the plan that `version` brings
    /// ([`Plan::active_after`]). A cue that starts now, and the cue of a chase in its Fade in, go on from
    /// the output of the last frame, as after a Go (A 55).
    fn go_on(&mut self, version: &Version) {
        let slot = version.play.slot();
        let (Some(play), Some(Some(old))) = (
            self.room.live.state.play_at(slot),
            self.room.plans.plays.get(slot),
        ) else {
            return;
        };
        let moment = play.state.plays().then(|| {
            let now = self.room.live.state.sample_since(play);
            let ago = self.room.live.state.since(self.framed);
            (now.before(TimeUnit::Seconds, ago), now)
        });
        let (active, fades) = (old.plan).active_after(&version.plan, play.active, moment);
        if fades {
            self.press(slot);
        }
        self.room.live.state.set_active(version.play, active);
    }

    /// Freeze the sample of `play` at the event, even when a higher priority level covers it. Whether
    /// it had one.
    fn freeze(&mut self, play: &Play) -> bool {
        let slot = play.play.slot();
        let since = self.room.live.state.sample_since(play);
        let (_, targets) = self.room.plans.table.parts();
        if let Some(Some(version)) = self.room.plans.plays.get(slot)
            && let Some(pressed) = self.room.live.pressed.get(slot)
            && let on = (targets, &BTreeSet::new())
            && let turns = &mut self.room.live.turns
            && let () = version
                .plan
                .take_turns((&play.active, since, u8::MAX), on, turns)
            && version.plan.offer(
                (since, play.at_once),
                (play.active, pressed, &mut self.room.live.unclaimed, &*turns),
                on,
                |_, _, _| {},
            )
        {
            if let Some(shared) = self.shared.plays.get(slot) {
                shared.kept.store(version.sent, Ordering::Release);
            }
            if let Some(frozen) = self.room.live.frozen.get_mut(slot) {
                *frozen = Some(since);
            }
            true
        } else {
            false
        }
    }

    /// The programmer has the FX `next`. An FX that stays goes on, and the old ones go back.
    fn programmer_fx(&mut self, next: Option<Arc<ProgrammerFx>>) {
        let old = std::mem::replace(&mut self.room.plans.programmer, next);
        let next = self.room.plans.programmer.as_ref();
        self.room.live.places.moved(PROGRAMMER_FX, |item| {
            old.as_ref()?.after(item, next?.as_ref())
        });
        if let Some(old) = old {
            let _ = self.retired.push(Retired::ProgrammerFx(old));
        }
    }

    fn ended(&mut self, play: PlayId) {
        self.apply(EngineCommand::Release { play });
        self.replan(play.slot(), None);
        if let Some(shared) = self.shared.plays.get(play.slot()) {
            shared.ended.store(play.generation, Ordering::Release);
        }
    }

    /// Applies a command of a chunk that was sent at `sent`, whose press arrived at the engine at `arrived`.
    fn take_queued(&mut self, queued: &mut Queued, sent: Duration, arrived: Arrived) {
        if let Some(mut room) = queued.room.take() {
            self.room.take_room(&mut room);
            let back = room.back.take();
            // The queue has room for the boxes of each chunk ([`capacity::way_back`]).
            let _ = self.retired.push(Retired::Room(room));
            if let Some(back) = back {
                let short = std::mem::replace(&mut self.retired, back);
                let _ = self.retired.push(Retired::Way(short));
            }
        }
        let play = changed_by(&queued.command, &self.room.live.state);
        let rerouted = match (queued.command, &queued.brings) {
            (EngineCommand::Attach { output, .. }, Brings::Reroute(_, _)) => Some(output),
            _ => None,
        };
        match (queued.command, &queued.brings) {
            (_, Brings::Reroute(_, _) | Brings::Probe(_)) => {}
            (command, _) => self.take(command),
        }
        if let EngineCommand::Attach { output, .. } = queued.command {
            match &queued.brings {
                Brings::Device(delivery) => {
                    if let Some(action) = self.room.outputs.actions.get_mut(output.slot()) {
                        *action = delivery.lane.wake_action();
                    }
                }
                Brings::Reuse { from, .. } => {
                    self.room.outputs.actions.swap(from.slot(), output.slot())
                }
                Brings::Nothing
                | Brings::Reroute(_, _)
                | Brings::Probe(_)
                | Brings::Fields(..)
                | Brings::GroupMasters(_)
                | Brings::HandTakes(_)
                | Brings::ProgrammerFx(_)
                | Brings::Grabs(_)
                | Brings::Plan(..) => {}
            }
        }
        self.swap(
            queued.command,
            std::mem::replace(&mut queued.brings, Brings::Nothing),
        );
        // T6 decided: frames go to the new lane (T7) or T9 shows it
        if let Some(output) = rerouted
            && let Some(action) = self.room.outputs.actions.get_mut(output.slot())
        {
            *action = (self.room.outputs.devices.get(output.slot()))
                .and_then(Option::as_ref)
                .map_or(CutoverEffect::Nothing, |lane| lane.wake_action());
        }
        self.carried.applied(queued, sent, arrived.at);
        self.applied_one();
        if let Some(act) = queued.act {
            let Arrived { at, from, ago } = arrived;
            let cause = number(self.carried.presses.total);
            if let Some(ago) = ago.map(nanos) {
                self.records
                    .write(Record::new(at, cause, What::Pressed { ago }));
            }
            let read = nanos(sent.saturating_sub(at));
            let press = What::Press {
                act,
                read,
                from,
                play,
            };
            self.records.write(Record::new(at, cause, press));
        }
        #[cfg(feature = "test-support")]
        {
            let applied = self.applied;
            if let Some(timings) = &mut self.timings {
                timings.write(Timing::Applied {
                    number: applied,
                    at: sent,
                });
            }
        }
    }

    /// Does what `command` does to the state and to the plays, before [`Self::swap`].
    fn take(&mut self, command: EngineCommand) {
        if let EngineCommand::Stop(stop) = command {
            return self.stop(stop);
        }
        if let EngineCommand::StopOnLaunch { launch, stop } = command {
            return self.stop_on_launch(launch, stop);
        }
        if let EngineCommand::Go(press) | EngineCommand::Back(press) = command {
            return self.step(press, command);
        }
        if let EngineCommand::GoTo { play, cue, at_once } = command {
            return self.go_to(play, (cue, at_once), command);
        }
        if let Some(change) = command.raw() {
            self.leave_raw(change);
        }
        self.apply(command);
    }

    /// For `Attach` and `RemoveOutput`: puts the device brought at the output, sends the
    /// old one back to be freed and starts the output's lateness afresh. `Attach` without
    /// a device keeps the one there. For `Fields`: the field table brought takes the place
    /// of the old one, which goes back, and the output at the last Go or Back of each play
    /// follows the fields that moved. For `Grabs`: each grab change brought is applied,
    /// in order, in this wake; the boxes it lets go stay with the front. Others change
    /// nothing.
    fn swap(&mut self, command: EngineCommand, brings: Brings) {
        if let EngineCommand::Release { play } = command {
            self.replan(play.slot(), None);
            return;
        }
        if let EngineCommand::Test { output, change } = command {
            if let Some(test) = self.room.outputs.tests.get_mut(output.slot()) {
                match change {
                    Some((set, value)) => {
                        for address in set.addresses() {
                            if let Some(level) = test.0.get_mut(address) {
                                *level = value;
                            }
                        }
                    }
                    None => *test = Levels::ZERO,
                }
            }
            return;
        }
        if let EngineCommand::ReleaseAll | EngineCommand::Rules { .. } = command {
            self.unboxed();
            if matches!(command, EngineCommand::ReleaseAll) {
                self.room.outputs.tests.fill(Levels::ZERO);
                self.room.live.leaves.clear();
                self.programmer_fx(None);
            }
            // Rules can clear a natural hold before the sender has observed it.
            for slot in 0..self.room.plans.plays.len() {
                if !self.room.live.state.has_play(slot) {
                    if let Some(Some(version)) = self.room.plans.plays.get(slot)
                        && let Some(shared) = self.shared.plays.get(slot)
                    {
                        shared
                            .ended
                            .store(version.play.generation, Ordering::Release);
                    }
                    self.replan(slot, None);
                }
            }
            return;
        }
        let device = match brings {
            Brings::Plan(version, room) => {
                let slot = version.play.slot();
                if self.room.live.state.takes_plan(version.play) {
                    self.go_on(&version);
                    if let Some(Some(old)) = self.room.plans.plays.get(slot) {
                        let to = |item| old.plan.fx_after(item, &version.plan);
                        self.room.live.places.moved(slot, to);
                    }
                    let (has_cues, grid) = (!version.plan.is_empty_show(), version.plan.grid());
                    (self.room.live.state).set_song_plan(version.play, has_cues, grid);
                    self.replan(slot, Some((version, room)));
                } else {
                    // Its reserved return carries the unused replacement itself.
                    let room = room.unwrap_or_default();
                    let _ = self.retired.push(Retired::Plan(version.plan, room));
                }
                return;
            }
            Brings::Reroute(delivery, reuse) => {
                let next = delivery.lane;
                let schedule = |output: OutputNumber, rate| {
                    let (_, now) = self.served().find(|(number, _)| *number == output)?;
                    let due = first_due(self.served(), rate, self.room.live.state.now);
                    Some(now.rerouted(rate, due))
                };
                if let EngineCommand::Attach { output, rate } = command
                    && let Some(schedule) = schedule(output, rate)
                    && let Some(Some(old)) = self.room.outputs.devices.get(output.slot())
                    && let Some(place) = self.room.outputs.switching.get_mut(output.slot())
                {
                    old.publish_cutoff();
                    if !old.cutoff() {
                        // stopped (T13): no switch
                        let _ = self.retired.push(Retired::Device(next));
                        return;
                    }
                    next.attach(
                        Prefix {
                            attachment: (
                                output.slot(),
                                self.room
                                    .outputs
                                    .health
                                    .get(output.slot())
                                    .map_or(0, |health| health.generation)
                                    .wrapping_add(1),
                            ),
                            presses: self.carried.presses.total,
                        },
                        schedule,
                    );
                    *place = Some(Switch {
                        next,
                        schedule: schedule.fresh_lane(),
                        reuse,
                        presses: self.carried.presses.total,
                        handed: 0,
                        lateness: Times::ZERO,
                    });
                } else {
                    let _ = self.retired.push(Retired::Device(next));
                }
                return;
            }
            Brings::Device(delivery) => Some(delivery.lane),
            Brings::Probe(probe) => {
                let _ = self.retired.push(Retired::Probe(probe));
                return;
            }
            Brings::Reuse { from, universes } => {
                if let EngineCommand::Attach { output, .. } = command {
                    self.room.outputs.devices.swap(from.slot(), output.slot());
                    if let Some(Some(lane)) = self.room.outputs.devices.get_mut(output.slot()) {
                        let old = lane.reuse(universes);
                        let _ = self.retired.push(Retired::Universes(old));
                    }
                    self.start_wait(output);
                    self.carries(output.slot(), true);
                    self.attached(output.slot());
                }
                return;
            }
            Brings::Nothing => {
                if let EngineCommand::Attach { output, .. } = command {
                    self.start_wait(output);
                    self.carries(output.slot(), true);
                    self.attached(output.slot());
                    return;
                }
                None
            }
            Brings::Fields(table, mut rooms) => {
                let old = std::mem::replace(&mut self.room.plans.table, table);
                // a Move: the fade of each play goes on at the new channels of its fixture
                let Room { plans, live, .. } = &mut self.room;
                for (play, room) in &mut rooms {
                    let slot = play.slot();
                    let plays = |version: &Version| version.play == *play;
                    if (plans.plays.get(slot)).is_some_and(|has| has.as_ref().is_some_and(plays))
                        && let Some(pressed) = live.pressed.get_mut(slot)
                    {
                        let moves = plans.table.targets().moved_from(old.targets());
                        pressed.follow(moves, room);
                    }
                }
                // the fade of a release ends when its field does not show the same of its light
                for field in self.room.plans.table.targets().gone_from(old.targets()) {
                    self.room.live.leaves.cancel(field, field);
                }
                self.room.out.follow(&old, &self.room.plans.table);
                let _ = self.retired.push(Retired::Fields(old, rooms));
                return;
            }
            Brings::GroupMasters(levels) => {
                self.room.live.state.set_group_masters(&levels);
                let _ = self.retired.push(Retired::GroupMasters(levels));
                return;
            }
            Brings::HandTakes(taken) => {
                self.room.live.state.hand_takes(&taken);
                let _ = self.retired.push(Retired::HandTakes(taken));
                return;
            }
            Brings::ProgrammerFx(next) => {
                self.programmer_fx(next);
                return;
            }
            Brings::Grabs(changes) => {
                // `changes` and every box in it stay with the front until it sees this
                // command applied: dropping them here frees nothing
                for set in changes.iter() {
                    self.apply(EngineCommand::Grab {
                        entry: set.entry,
                        change: set.change,
                    });
                    // lights that let go with a Fade fade from the output of the last frame
                    // (A 65): the entry itself changes with the next change
                    if let (GrabChange::Leave { time }, Some(words), Some(by)) =
                        (set.change, &set.words, SourceTag::of_grab(set.entry))
                    {
                        let targets = self.room.plans.table.targets();
                        self.room.live.leaves.release(
                            by,
                            (self.room.live.state.now, time),
                            (&self.room.out.channels, |at| {
                                Some(self.room.live.mixed.byte(at))
                            }),
                            |each| {
                                words.offer(targets, |field, _| {
                                    targets.faded(field, |faded| each(faded, field));
                                });
                            },
                        );
                        continue;
                    }
                    if let (GrabChange::Cut, Some(words)) = (set.change, &set.words) {
                        if !self.room.live.leaves.is_idle() {
                            let targets = self.room.plans.table.targets();
                            words.offer(targets, |field, _| {
                                targets.faded(field, |faded| {
                                    self.room.live.leaves.cancel(faded, field)
                                });
                            });
                        }
                        continue;
                    }
                    if let Some(place) = self.room.live.boxes.get_mut(set.entry.index()) {
                        if self.room.live.grabs.get(set.entry).is_none() {
                            *place = None;
                        } else if let Some(words) = &set.words {
                            *place = Some(Arc::clone(words));
                        }
                    }
                    // a new value on a field stops its fade out (A 65)
                    if let (GrabChange::Start { .. }, Some(words)) = (set.change, &set.words) {
                        let targets = self.room.plans.table.targets();
                        words.offer(targets, |field, _| {
                            targets.faded(field, |faded| {
                                self.room.live.leaves.cancel(faded, field);
                                self.room.live.raw_leaves.cancel(faded, field);
                            });
                        });
                    }
                    // a grab with a Fade fades from the output of the last frame (A 64)
                    if let (GrabChange::Start { fade }, Some(words)) = (set.change, &set.words)
                        && !fade.is_zero()
                    {
                        let targets = self.room.plans.table.targets();
                        words.offer(targets, |field, _| {
                            self.room
                                .live
                                .starts
                                .take(set.entry, field, &self.room.live.mixed);
                        });
                    }
                }
                return;
            }
        };
        let (EngineCommand::Attach { output, .. } | EngineCommand::RemoveOutput { output }) =
            command
        else {
            return;
        };
        let Some(slot) = self.room.outputs.devices.get_mut(output.slot()) else {
            return;
        };
        if let Some(old) = std::mem::replace(slot, device) {
            // The queue has room for every device a wake can retire (see `start`).
            let _ = self.retired.push(Retired::Device(old));
        }
        self.carries(output.slot(), false);
        self.start_wait(output);
        self.attached(output.slot());
    }

    /// The held lane owns the grid from T6 to T9. Each edit reads this view,
    /// including queued edits that reach their cutoff after sends stop.
    fn served(&self) -> impl Iterator<Item = (OutputNumber, Output)> {
        let slots = self.room.outputs.switching.iter().enumerate();
        slots.filter_map(|(slot, switch)| {
            let number = OutputNumber::from_slot(slot)?;
            let now = || self.room.live.state.attached_output(number);
            Some((
                number,
                switch.as_ref().map(|switch| switch.schedule).or_else(now)?,
            ))
        })
    }

    /// Only schedules that may send contribute to the next wake and its due frames.
    fn scheduled(&self) -> impl Iterator<Item = (OutputNumber, Output)> {
        let sends = self.shared.life.get().sends();
        self.served().filter(move |_| sends)
    }

    /// T9. back() has counted the old boxes. Finish their press prefix before
    /// retiring the old lane or advancing its generation in the snapshot.
    fn show_returned(&mut self) {
        for slot in 0..self.room.outputs.actions.len() {
            if self.room.outputs.actions.get(slot) != Some(&CutoverEffect::ShowNew) {
                continue;
            }
            let Some(switch) = self
                .room
                .outputs
                .switching
                .get_mut(slot)
                .and_then(Option::take)
            else {
                continue;
            };
            for staged in 0..self.room.outputs.staged.len() {
                if self
                    .room
                    .outputs
                    .staged
                    .get(staged)
                    .is_some_and(|sent| sent.is_some_and(|sent| sent.output.slot() == slot))
                    && let Some(sent) = self
                        .room
                        .outputs
                        .staged
                        .get_mut(staged)
                        .and_then(Option::take)
                {
                    self.count_accepted(sent);
                    self.trace.counted(sent.output);
                }
            }
            let Some(installed) = self.room.outputs.devices.get_mut(slot) else {
                continue;
            };
            if let Some(old) = installed.replace(switch.next) {
                let _ = self.retired.push(Retired::Device(old));
            }
            if let Some(number) = OutputNumber::from_slot(slot) {
                (self.room.live.state).commit_output_schedule(
                    number,
                    switch.schedule,
                    switch.reuse,
                );
            }
            self.cutover(slot, switch.reuse, switch.handed, &switch.lateness);
            if let Some(prefix) = self.room.outputs.accepted.get_mut(slot) {
                *prefix = switch.presses;
            }
            if let Some(new) = self.room.outputs.devices.get(slot).and_then(Option::as_ref) {
                // T9 commits: the serving lane number moves to the new lane. Stopped since
                // the peek (T13), each lane ends by the engine's life instead.
                new.show_new();
            }
        }
    }

    /// Gathers a due output's route, and when its next is due, on to its own
    /// thread. What comes of it is counted when its thread hands the box back ([`Ticker::back`]). With no spare
    /// box, the device is still on older frames: this one is dropped and counted now.
    fn serve(&mut self, number: OutputNumber, action: CutoverEffect) {
        let slot = number.slot();
        if !self.shared.life.get().sends() {
            return;
        }
        let at = self.clock.now();
        let (output, next, lane, generation) = if action == CutoverEffect::SendNew {
            let generation = self.generation(slot).wrapping_add(1);
            let Some(switch) = self
                .room
                .outputs
                .switching
                .get_mut(slot)
                .and_then(Option::as_mut)
            else {
                return;
            };
            let output = switch.schedule;
            switch.schedule = output.handed(at);
            (
                output,
                switch.schedule.deadline(),
                &mut switch.next,
                generation,
            )
        } else {
            if !matches!(action, CutoverEffect::SendOld | CutoverEffect::ShowNew) {
                return;
            }
            let Some(output) = self.room.live.state.attached_output(number) else {
                return;
            };
            self.apply(EngineCommand::Handed { output: number, at });
            let generation = self.generation(slot);
            let Some(lane) = self
                .room
                .outputs
                .devices
                .get_mut(slot)
                .and_then(Option::as_mut)
            else {
                return;
            };
            let next = self
                .room
                .live
                .state
                .attached_output(number)
                .map_or(at, Output::deadline);
            (output, next, lane, generation)
        };
        #[cfg(feature = "test-support")]
        let applied = self.applied;
        self.trace.handed(number, output.deadline(), at);
        #[cfg(feature = "test-support")]
        if let Some(timings) = &mut self.timings {
            timings.write(Timing::Due {
                output: number,
                due: output.deadline(),
                applied,
            });
        }
        let channels = &self.room.out.channels;
        let prefix = lane::Prefix {
            presses: self.carried.presses.total,
            attachment: (slot, generation),
        };
        let test = (output.testing)
            .then(|| {
                self.room
                    .outputs
                    .tests
                    .get(slot)
                    .filter(|_| !self.room.live.state.blackout)
            })
            .map(|test| test.unwrap_or(&Levels::ZERO));
        let handed = lane.hand(
            |universe| channels.values(universe),
            self.room.plans.table.ends(),
            test,
            output.deadline(),
            next,
            prefix,
        );
        if handed != lane::Hand::Full {
            if let Some(Some(switch)) = self.room.outputs.switching.get_mut(slot) {
                switch.handed = switch.handed.wrapping_add(1);
            } else {
                self.handed_one(slot);
            }
        }
        let dropped = match handed {
            lane::Hand::Replaced(sent) => Some((sent.due, sent.at)),
            lane::Hand::Full => Some((output.due, at)),
            lane::Hand::Handed => None,
        };
        if let Some((due, at)) = dropped {
            let outcome = Outcome::Dropped;
            self.trace.came(number, outcome, due);
            #[cfg(feature = "test-support")]
            if let Some(timings) = &mut self.timings {
                timings.write(Timing::Finished {
                    output: number,
                    due,
                    at,
                    outcome,
                });
            }
            if let Some(Some(switch)) = self.room.outputs.switching.get_mut(slot) {
                switch.schedule = switch.schedule.sent(outcome, Watch::Unwatched, at);
                switch.lateness.count(at.saturating_sub(due));
            } else {
                self.finished(number, (outcome, Watch::Unwatched), due, at, prefix);
            }
        }
    }

    /// Counts what came of the frames each output's thread handed back since the last
    /// wake: the outcome, and how late the device was handed each.
    fn back(&mut self) {
        for slot in 0..self.room.outputs.devices.len() {
            let Some(number) = OutputNumber::from_slot(slot) else {
                continue;
            };
            let mut returned: [Option<(lane::Sent, Watch)>; lane::BOXES] = [None; lane::BOXES];
            if let Some(lane) = self
                .room
                .outputs
                .devices
                .get_mut(slot)
                .and_then(Option::as_mut)
            {
                let mut place = returned.iter_mut();
                lane.returned(|sent, watch| {
                    if let Some(cell) = place.next() {
                        *cell = Some((sent, watch));
                    }
                });
            }
            for (sent, watch) in returned.into_iter().flatten() {
                let output = number;
                self.trace.came(output, sent.outcome, sent.due);
                #[cfg(feature = "test-support")]
                if let Some(writer) = &mut self.timings {
                    writer.write(Timing::Finished {
                        output,
                        due: sent.due,
                        at: sent.at,
                        outcome: sent.outcome,
                    });
                }
                // A watched lane's failed frame is a lost device, even if it had only
                // dropped frames before (core's Status::after).
                self.finished(
                    output,
                    (sent.outcome, watch),
                    sent.due,
                    sent.at,
                    sent.prefix,
                );
            }
        }
    }

    /// The fades of the raw channels for `change`, before it changes the raw holds: a channel
    /// that it names fades no more, and a held channel that it lets go with a Fade starts to
    /// fade from its held value (PROGRAMMER-CHANNELS).
    fn leave_raw(&mut self, change: RawChange) {
        let field = |at: usize| u32::try_from(at).map(Field::Byte).ok();
        match change {
            RawChange::Leave {
                universe,
                set,
                fade,
            } if !fade.is_zero() => self.room.live.raw_leaves.release(
                SourceTag::RAW,
                (self.room.live.state.now, fade),
                (&self.room.out.channels, |at| self.room.held.held(at)),
                |each| {
                    for field in set.channels(universe).filter_map(field) {
                        each(field, field);
                    }
                },
            ),
            RawChange::Hold { universe, set, .. } | RawChange::Leave { universe, set, .. } => {
                for field in set.channels(universe).filter_map(field) {
                    self.room.live.raw_leaves.cancel(field, field);
                }
            }
            RawChange::Clear => self.room.live.raw_leaves.clear(),
        }
    }

    /// `plan` in place of the plan of `slot`, which goes back. The output at the last press of the same play
    /// goes on in the room that `plan` brings, and the one of another play goes back too.
    fn replan(&mut self, slot: usize, plan: Option<(Version, Option<AtPress>)>) {
        let Some(at) = self.room.plans.plays.get_mut(slot) else {
            return;
        };
        if let Some(frozen) = self.room.live.frozen.get_mut(slot) {
            *frozen = None;
        }
        let (plan, room) = plan.unzip();
        let goes_on = plan.as_ref().map(|new| new.play) == at.as_ref().map(|old| old.play);
        if !goes_on {
            self.room.live.places.clear(slot);
        }
        let mut room = room.flatten();
        if let Some(pressed) = self.room.live.pressed.get_mut(slot) {
            match &mut room {
                Some(room) if goes_on => pressed.take_room(room),
                None if goes_on => {}
                other => std::mem::swap(pressed, other.get_or_insert_default()),
            }
        }
        if let Some(old) = std::mem::replace(at, plan) {
            // The queue has room for every box a wake can retire (see `start`).
            let _ = (self.retired).push(Retired::Plan(old.plan, room.unwrap_or_default()));
        }
    }

    fn apply(&mut self, command: EngineCommand) {
        self.update(command);
    }

    /// The boxes of the grab entries the table no longer has let go (`ReleaseAll`, or
    /// `Rules` that no longer keep them). The front still has each: nothing is freed.
    fn unboxed(&mut self) {
        for (entry, place) in self.room.live.boxes.iter_mut().enumerate() {
            if place.is_some()
                && GrabEntry::new(entry).is_none_or(|e| self.room.live.grabs.get(e).is_none())
            {
                *place = None;
            }
        }
    }

    /// The output of this frame before the masters, for Record (A 126): the bytes of the
    /// universes after the offers, and the intensity of each light that no dimmer carries,
    /// once for each light: the colour channels of a light come one after the other.
    fn before_masters(&self) {
        let Room {
            plans, live, out, ..
        } = &self.room;
        let mut last = None;
        let lights = plans.table.dimmed().iter().map(|dimmed| dimmed.light);
        let lights = lights.filter(|light| last.replace(*light) != Some(*light));
        let modifiers = 0..GROUP_MASTER + live.state.group_masters().len();
        let given = |slot: &usize| live.state.take_level(*slot).is_some();
        let modifiers = modifiers.filter(given).map(Held::Modifier);
        let things = modifiers.chain(out.take.iter().copied());
        let led = (live.state.active_plays()).find(|play| live.state.plays_led(play));
        let place = |play| {
            let playhead = live.state.playhead_of(play);
            playhead.map_or(Duration::ZERO, |playhead| playhead.at(live.state.now))
        };
        self.shared
            .before_masters
            .set_deck_plays(live.state.deck_plays());
        self.shared
            .before_masters
            .set_player_leads(live.state.player_leads());
        self.shared.before_masters.write(
            led.map(|play| (play.play, place(play))),
            (things, live.state.hands().count(), self.applied),
            &live.mixed,
            out.channels.direct(),
            lights.map(|light| (light, out.channels.intensity(light))),
        );
    }

    /// The frame ([`light`]), with the pictures of the scripts of its FX. Gives the time that the
    /// Playheads took in it, while one runs.
    fn frame(&mut self) -> Option<Duration> {
        let Self {
            room:
                Room {
                    plans,
                    live,
                    out,
                    held,
                    doctor,
                    shines,
                    plays,
                    ..
                },
            took,
            lanes,
            framed,
            fx_loads,
            fx_shown,
            ..
        } = self;
        lanes.take_rooms(|room| {
            live.places.take_room(&mut room.places);
            std::mem::swap(&mut out.fx, &mut room.running);
            std::mem::swap(&mut took.fx, &mut room.took);
            std::mem::swap(fx_loads, &mut room.loads);
            std::mem::swap(fx_shown, &mut room.shown);
        });
        lanes.begin_frame(&live.places, live.state.now);
        took.clear(live.state.playhead().runs());
        plays.took.fill(None);
        let mut measure = Frames {
            took: &mut *took,
            plays: &mut plays.took,
        };
        light(
            plans,
            live,
            shines.over(doctor.over(held), live.state.now),
            (&mut *lanes, &mut measure),
            out,
        );
        lanes.end_frame();
        took.fx.resize(out.fx.len(), Duration::ZERO);
        for (fx, took) in out.fx.iter().zip(&took.fx) {
            let drew = lanes.work(fx.now.place).unwrap_or_default();
            if let Some(load) = fx_loads.get(fx.now.place) {
                if fx.now.starts {
                    load.clear();
                }
                load.count(*took + drew);
            }
        }
        let state = &live.state;
        lanes.wait(
            || scripts_next(plans, live),
            desk_of(state),
            || {
                let plays = state.sounding_plays().filter(|play| play.state.plays());
                StackSet::of(plays.filter_map(Play::stack))
            },
        );
        *framed = state.now;
        took.songs
    }
}
