//! The mutable tick state, scheduler, and cutover accounting. Nothing in this module
//! waits for the front: commands arrive through one-way queues.

use crate::doctor_light::DoctorHolds;
use crate::front::{Arrived, Brings, Retired, Sent};
use crate::fx_lane::FxLanes;
use crate::lane::{Lane, Prefix};
use crate::publication::{BOXES, Hand};
use crate::records::Writer;
use crate::snapshot::{FxShown, LinkTimes, OutputHealth, Publication};
use crate::*;
use cue_stacks::light::{
    Frame, Live, Measure, Next, Plans, Version, Work, desk_of, light, scripts_next,
};
use engine_core::record::{Act, News, Part, PartKind, Record, Told, What, nanos, number};
use engine_core::{
    ChannelSet, Field, GrabChange, GrabEntry, Held, MODIFIERS, Play, RawChange, RowPress,
    SourceTag, StopWay, TempoSource, TimeUnit,
};
use measure::{SharedTimes, Times};
use std::time::Instant;
use std::{io, thread};

/// Every channel at rest, on the heap. A debug build passes the 1608 KiB through the stack, which is
/// more than the thread that starts the engine has left, so a thread with its own stack makes them.
pub(crate) fn channels() -> io::Result<Box<Channels>> {
    let made = thread::Builder::new()
        .stack_size(4 * size_of::<Channels>())
        .spawn(|| Box::new(Channels::NEW))?;
    (made.join()).map_err(|_| io::Error::other("the channels were not made"))
}

/// A reader of the records that knows nothing, on the heap. Its own frame: what a debug build passes
/// through the stack is gone again before the engine starts its threads.
#[inline(never)]
fn told() -> Box<Told> {
    Box::new(Told::NOTHING)
}

/// The time that the engine took for the parts of a frame.
struct Took {
    clock: Clock,
    /// For each play, by slot.
    plays: [Option<Duration>; PLAYS],
    /// Until the engine knew the place in each song, while its Playhead runs.
    playhead: Option<Duration>,
    /// For each FX of the frame, in their order.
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
            plays: [None; PLAYS],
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
        self.plays = [None; PLAYS];
        self.playhead = None;
        self.fx.clear();
        self.songs = runs.then_some(Duration::ZERO);
    }
}

impl Measure for Took {
    fn begins(&mut self, work: Work) {
        match work {
            Work::Play { playhead, .. } => {
                self.play_began = self.clock.now();
                if playhead {
                    self.song_began = Instant::now();
                }
            }
            Work::Fx(_) => self.fx_began = self.clock.now(),
            Work::Place { .. } => {}
        }
    }

    fn ends(&mut self, work: Work) {
        match work {
            Work::Place { playhead: true } => {
                let found = self.clock.now();
                *self.playhead.get_or_insert_default() += found.saturating_sub(self.play_began);
                self.play_began = found;
            }
            Work::Place { playhead: false } => {}
            Work::Play { slot, playhead } => {
                let time = self.clock.now().saturating_sub(self.play_began);
                if let Some(took) = self.plays.get_mut(slot) {
                    *took.get_or_insert_default() += time;
                }
                if playhead {
                    *self.songs.get_or_insert_default() += self.song_began.elapsed();
                }
            }
            Work::Fx(these) => {
                let time = self.clock.now().saturating_sub(self.fx_began);
                let each = time / u32::try_from(these.len().max(1)).unwrap_or(u32::MAX);
                if self.fx.len() < these.end {
                    self.fx.resize(these.end, Duration::ZERO);
                }
                for took in self.fx.get_mut(these).into_iter().flatten() {
                    *took += each;
                }
            }
        }
    }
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
        now.filter(|now| now.play == play).map(|now| part_of(&now))
    };
    match *command {
        // The show of the open song starts with the cue stack 0 ([`Play::song`]).
        EngineCommand::Start { stack: 0, .. }
        | EngineCommand::FollowPlayhead { .. }
        | EngineCommand::Transport(_)
        | EngineCommand::HandTakes { .. } => Some(Part::only(PartKind::Song)),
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
        | EngineCommand::GroupMasters { .. }
        | EngineCommand::Lock { .. }
        | EngineCommand::RecordOption { .. }
        | EngineCommand::Attach { .. }
        | EngineCommand::RemoveOutput { .. }
        | EngineCommand::Test { .. }
        | EngineCommand::Fields
        | EngineCommand::Doctor(_)
        | EngineCommand::Rules { .. }
        | EngineCommand::Settle { .. }
        | EngineCommand::Tap
        | EngineCommand::Feed { .. }
        | EngineCommand::Select { .. }
        | EngineCommand::Offset { .. }
        | EngineCommand::StartOnAudio { .. }
        | EngineCommand::BpmRange { .. }
        | EngineCommand::Beat(_) => None,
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
    /// What VirtualDJ says about the open song ([`crate::Engine::follows`]).
    follows: rtrb::Consumer<Heard>,
    retired: rtrb::Producer<Retired>,
    /// The scripts of the FX that run and of those that can start next.
    lanes: FxLanes,
    /// Each output's own thread, by output number, beside `State::outputs`.
    devices: [Option<Box<Lane>>; MAX_OUTPUTS],
    /// The channels of the test of each output, for as long as it sends its test.
    tests: Box<[Levels; MAX_OUTPUTS]>,
    switching: Box<[Option<Switch>; MAX_OUTPUTS]>,
    /// The stop that waits for the launch of a play, by the slot of the play that stops: the
    /// play that launches, and how the other play stops (A 134).
    stops_on_launch: [Option<(PlayId, Stop)>; PLAYS],
    /// The time of the last frame.
    framed: Duration,
    /// The load of the FX at each place: the work of each frame since it started.
    fx_loads: Vec<Arc<SharedTimes>>,
    /// The room for the FX in the boxes of the pictures ([`Snapshot::take_room`]).
    fx_shown: [Vec<FxShown>; BOXES],
    /// What the show gives each frame.
    plans: Plans,
    /// What each frame reads and changes. The front keeps a clone of every box of `Live::boxes` until
    /// this thread applied the command that dropped it: nothing is freed here.
    live: Live,
    /// The last frame.
    out: Frame,
    /// The time that the parts of the last frame took, for the records (ENGINE-RECORDS).
    took: Took,
    held: Box<[Levels; MAX_UNIVERSES as usize]>,
    holds: Box<[ChannelSet; MAX_UNIVERSES as usize]>,
    /// The light of Doctor, over the raw channels.
    doctor: DoctorHolds,
    health: Box<[OutputHealth; MAX_OUTPUTS]>,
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
    /// Results waiting until all due outputs have been served. Room for every lane
    /// box plus one immediate result per output.
    staged: Box<[Option<Accepted>; (lane::BOXES + 1) * MAX_OUTPUTS]>,
    clock: Clock,
    trace: Trace,
    /// What this thread does, for a reader (ENGINE-RECORDS), and what the reader knows.
    records: Writer,
    told: Box<Told>,
    #[cfg(feature = "test-support")]
    timings: Option<timing::TimingWriter>,
}

pub(crate) struct TickerStart {
    pub universes: Universes,
    pub shared: Arc<Shared>,
    pub commands: rtrb::Consumer<Sent>,
    pub beats: rtrb::Consumer<SourceBeat>,
    pub reads: rtrb::Consumer<Decoded>,
    pub follows: rtrb::Consumer<Heard>,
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
struct Switch {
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
            self.doctor.apply(change);
            return;
        }
        let input = if matches!(command, EngineCommand::Attach { .. }) {
            self.served()
        } else {
            self.live.state
        };
        let count = usize::from(self.plans.universes.count());
        let held = self.held.get_mut(..count).unwrap_or_default();
        let holds = self.holds.get_mut(..count).unwrap_or_default();
        let updated = update(input, held, holds, &mut self.live.grabs, command);
        if let EngineCommand::Attach { output, .. } = command {
            // The other outputs keep their visible schedules until T9.
            if let Some(schedule) = updated.attached_output(output) {
                self.live.state = self.live.state.with_output_schedule(output, schedule);
            }
        } else {
            self.live.state = updated;
        }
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
                self.live
                    .state
                    .attached_output(output)
                    .map(Output::connection),
                Some(Status::Reconnecting { .. })
            )
            && let Some(health) = self.health.get_mut(slot)
        {
            health.outages = health.outages.wrapping_add(1);
        }
        if current
            && outcome == Outcome::Accepted
            && let Some(place) = self.staged.iter_mut().find(|place| place.is_none())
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
    /// itself. The wake was to come at `target`, if an output needs it.
    fn note(&mut self, now: Duration, target: Option<Duration>) {
        let cause = number(self.carried.presses.total);
        if self.records.recovered() {
            self.told.forget();
        }
        let Self {
            told,
            records,
            out,
            took,
            live: Live { state, .. },
            ..
        } = self;
        let mut write = |what| records.write(Record::new(now, cause, what));
        let count = usize::from(self.plans.universes.count());
        let sources = out.channels.sources();
        let news = News {
            revision: number(self.revision),
            outputs: |output| state.attached_output(output),
            sounds: &out.sounds,
            plays: out.plays.get(..count * ADDRESSES).unwrap_or_default(),
            sources: sources.get(..count * ADDRESSES).unwrap_or_default(),
        };
        told.news(&news, &mut write);
        if let Some(playhead) = took.playhead {
            write(What::Took {
                part: Part::only(PartKind::Playhead),
                ns: nanos(playhead),
            });
        }
        for (fx, took) in out.fx.iter().zip(&took.fx) {
            write(What::Took {
                part: Part::fx(u16::try_from(fx.now.place).unwrap_or(u16::MAX)),
                ns: nanos(*took),
            });
        }
        for (slot, took) in took.plays.iter().enumerate() {
            let (Some(took), Some(play)) = (took, state.play_at(slot)) else {
                continue;
            };
            write(What::Took {
                part: part_of(&play),
                ns: nanos(*took),
            });
        }
        let frame = What::Frame {
            late: nanos(target.map_or(Duration::ZERO, |target| now.saturating_sub(target))),
            work: nanos(self.clock.now().saturating_sub(now)),
        };
        self.records.write(Record::new(now, cause, frame));
    }

    fn late(&mut self, output: usize, time: Duration) {
        if let Some(health) = self.health.get_mut(output) {
            health.lateness.count(time);
        }
    }

    fn handed_one(&mut self, output: usize) {
        if let Some(health) = self.health.get_mut(output) {
            health.handed = health.handed.wrapping_add(1);
        }
    }

    fn attached(&mut self, output: usize) {
        if let Some(test) = self.tests.get_mut(output) {
            *test = Levels::ZERO;
        }
        if let Some(health) = self.health.get_mut(output) {
            let present = OutputNumber::from_slot(output)
                .is_some_and(|number| self.live.state.has_output(number));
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
            self.devices.get(slot),
            self.live.state.attached_output(number),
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
        let prior = self.health.get(output).filter(|_| reuse).map(|old| {
            (
                old.prior_runs.wrapping_add(1),
                old.prior_outages.wrapping_add(old.outages),
            )
        });
        self.attached(output);
        if let Some(health) = self.health.get_mut(output) {
            (health.prior_runs, health.prior_outages) = prior.unwrap_or_default();
            health.handed = handed;
            health.lateness = *lateness;
        }
    }

    fn generation(&self, output: usize) -> u64 {
        self.health
            .get(output)
            .map_or(0, |health| health.generation)
    }

    fn count_accepted(&mut self, frame: Accepted) {
        let attached = self.live.state.has_output(frame.output);
        let (carried, health) = (&mut self.carried, &mut self.health);
        carried.accepted(frame, attached, |counted| match counted {
            Counted::Missing { output, count } => {
                if let Some(health) = health.get_mut(output) {
                    health.press_missing = health.press_missing.wrapping_add(count);
                }
            }
            Counted::Pressed { output, latency } => {
                if let Some(health) = health.get_mut(output) {
                    health.press.count(latency);
                }
            }
        });
    }
}

/// Capacity of each send-time history. Overwritten press stamps count as missing.
const CARRY: usize = 4 * QUEUE;

#[derive(Clone, Copy)]
struct Accepted {
    output: OutputNumber,
    prefix: lane::Prefix,
    at: Duration,
}

enum Counted {
    Missing { output: usize, count: u64 },
    Pressed { output: usize, latency: Duration },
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
    /// Per output: the commands applied before its last frame, or before it was attached.
    carried: [u64; MAX_OUTPUTS],
    /// Prefix of each output's last accepted frame in this attachment.
    last_accepted: [u64; MAX_OUTPUTS],
}

impl Carried {
    const fn new() -> Self {
        Self {
            commands: Stamps::EMPTY,
            presses: Stamps::EMPTY,
            carried: [0; MAX_OUTPUTS],
            last_accepted: [0; MAX_OUTPUTS],
        }
    }

    /// A command sent at `at` was applied. Its press arrived at the engine at `arrived`.
    fn applied(&mut self, command: &EngineCommand, at: Duration, arrived: Duration) {
        self.commands.push(at);
        if Act::of(command).is_some() {
            self.presses.push(arrived);
        }
    }

    /// A new attachment starts at the current press prefix. The scorecard follows
    /// the device itself, so its handoff history continues when we keep the lane.
    fn attached(&mut self, output: usize, keeps_lane: bool) {
        if let Some(prefix) = self.last_accepted.get_mut(output) {
            *prefix = self.presses.total;
        }
        if !keeps_lane && let Some(carried) = self.carried.get_mut(output) {
            *carried = self.commands.total;
        }
    }

    /// Count through this frame's prefix at the time its device took it. Commands
    /// applied after the frame can already have overwritten some of its stamps.
    fn accepted(&mut self, frame: Accepted, attached: bool, mut each: impl FnMut(Counted)) {
        let slot = frame.output.slot();
        let Some(previous) = self.last_accepted.get_mut(slot).filter(|_| attached) else {
            return;
        };
        let through = frame.prefix.presses;
        let pending = through.wrapping_sub(*previous);
        let newer = self.presses.total.wrapping_sub(through);
        let retained = pending.min((CARRY as u64).saturating_sub(newer));
        each(Counted::Missing {
            output: slot,
            count: pending - retained,
        });
        for distance in (1..=retained).rev() {
            if let Some(sent) = self.presses.at(through.wrapping_sub(distance)) {
                each(Counted::Pressed {
                    output: slot,
                    latency: frame.at.saturating_sub(sent),
                });
            }
        }
        *previous = through;
    }

    /// `output` handed over a frame at `handed`: each command applied since its last
    /// frame took `handed - sent` to get there.
    fn handed(&mut self, output: usize, handed: Duration, mut count: impl FnMut(Duration)) {
        let Some(carried) = self.carried.get_mut(output) else {
            return;
        };
        let oldest = self.commands.total.saturating_sub(CARRY as u64);
        for command in (*carried).max(oldest)..self.commands.total {
            if let Some(at) = self.commands.at(command) {
                count(handed.saturating_sub(at));
            }
        }
        *carried = self.commands.total;
    }

    fn cutover(&mut self, output: usize, accepted: u64) {
        if let Some(prefix) = self.last_accepted.get_mut(output) {
            *prefix = accepted;
        }
    }
}

/// Where stamp number `n` lives in its ring.
fn ring(n: u64) -> usize {
    usize::try_from(n % CARRY as u64).unwrap_or(0)
}

impl Ticker {
    pub(crate) fn new(start: TickerStart) -> io::Result<Self> {
        // Before the frame of `with`, which is large too: a thread has 2 MiB for all of them.
        let channels = channels()?;
        Self::with(start, channels)
    }

    #[inline(never)]
    fn with(start: TickerStart, channels: Box<Channels>) -> io::Result<Self> {
        let TickerStart {
            universes,
            shared,
            commands,
            beats,
            reads,
            follows,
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
        Ok(Self {
            shared,
            commands,
            beats,
            reads,
            follows,
            retired,
            lanes,
            devices: std::array::from_fn(|_| None),
            tests: Box::new([Levels::ZERO; MAX_OUTPUTS]),
            switching: Box::new(std::array::from_fn(|_| None)),
            stops_on_launch: [None; PLAYS],
            framed: Duration::ZERO,
            fx_loads: Vec::new(),
            fx_shown: Default::default(),
            plans: Plans::new(universes),
            live: Live::new(Priority::RealTime),
            out: Frame::new(channels),
            took,
            held: Box::new([Levels::ZERO; MAX_UNIVERSES as usize]),
            holds: Box::new([ChannelSet::NONE; MAX_UNIVERSES as usize]),
            doctor: DoctorHolds::new(universes),
            health: Box::new([OutputHealth::ZERO; MAX_OUTPUTS]),
            latency: Times::ZERO,
            playhead: Times::ZERO,
            link: LinkTimes::ZERO,
            applied: 0,
            revision: 0,
            hand,
            carried: Box::new(Carried::new()),
            staged: Box::new([None; (lane::BOXES + 1) * MAX_OUTPUTS]),
            clock,
            trace,
            records,
            told: told(),
            #[cfg(feature = "test-support")]
            timings,
        })
    }

    /// The real-time loop, an action: reads the clock, waits, hands frames over and
    /// the snapshot. The logic is in `engine-core`. Nothing here may lock, allocate,
    /// block, log or call out. Its devices stay with the caller, including on unwind.
    pub(crate) fn run(&mut self, priority: Priority) {
        self.live.state = State::new(priority);
        while !self.shared.life.get().over() {
            // Sleep, then spin the last millisecond before an output: a sleep can wake
            // late, a spin cannot. A beat with no output only sleeps.
            let now = self.clock.now();
            let (sleep, spin) = wait(&self.scheduled(), now);
            let next = spin.unwrap_or_else(|| now.saturating_add(sleep));
            self.lanes.ask(next);
            self.clock.wait(sleep, spin, &self.shared.life);
            // The cutoff (`wake.rs`): the picture asked for and the commands published
            // so far belong to this wake, then the frame time is read. A command
            // published after it waits for the next wake.
            let asked = self.hand.asked();
            self.shared.wake.fetch_add(1, Ordering::AcqRel);
            let published = self.commands.slots().min(QUEUE);
            let heard = self.beats.slots();
            let read = self.reads.slots();
            let followed = self.follows.slots();
            let mut wake_actions = self.devices.each_ref().map(|lane| {
                lane.as_ref()
                    .map_or(CutoverEffect::Nothing, |lane| lane.wake_action())
            });
            // read after the commands are counted: a change it counts has all its
            // commands in this wake, or its moment's commands are more than applied
            self.revised(self.shared.revision.load(Ordering::Acquire));
            let now = self.clock.cutoff(&self.shared.life);
            self.apply(EngineCommand::Tick { now });

            // Apply them right before the frame: a press is in the next one.
            for _ in 0..published {
                let Ok(sent) = self.commands.pop() else {
                    break;
                };
                // in time order: what the grid reached before it was sent comes first
                self.settle(sent.at);
                let play = changed_by(&sent.command, &self.live.state);
                let rerouted = match (sent.command, &sent.brings) {
                    (EngineCommand::Attach { output, .. }, Brings::Reroute(_, _)) => Some(output),
                    _ => None,
                };
                match (sent.command, &sent.brings) {
                    (EngineCommand::Stop(stop), _) => self.stop(stop),
                    (EngineCommand::StopOnLaunch { launch, stop }, _) => {
                        self.stop_on_launch(launch, stop)
                    }
                    (EngineCommand::Go(press) | EngineCommand::Back(press), _) => {
                        self.step(press, sent.command)
                    }
                    (EngineCommand::GoTo { play, cue, at_once }, _) => {
                        self.go_to(play, (cue, at_once), sent.command)
                    }
                    (_, Brings::Reroute(_, _) | Brings::Probe(_)) => {}
                    (command, _) => {
                        if let Some(change) = command.raw() {
                            self.leave_raw(change);
                        }
                        self.apply(command);
                    }
                }
                if let EngineCommand::Attach { output, .. } = sent.command {
                    match &sent.brings {
                        Brings::Device(delivery) => {
                            if let Some(action) = wake_actions.get_mut(output.slot()) {
                                *action = delivery.lane.wake_action();
                            }
                        }
                        Brings::Reuse { from, .. } => wake_actions.swap(from.slot(), output.slot()),
                        Brings::Nothing
                        | Brings::Reroute(_, _)
                        | Brings::Probe(_)
                        | Brings::Fields(_)
                        | Brings::Grabs(_)
                        | Brings::Plan(..) => {}
                    }
                }
                self.swap(sent.command, sent.brings);
                // T6 decided: frames go to the new lane (T7) or T9 shows it
                if let Some(output) = rerouted
                    && let Some(action) = wake_actions.get_mut(output.slot())
                {
                    *action = self
                        .devices
                        .get(output.slot())
                        .and_then(Option::as_ref)
                        .map_or(CutoverEffect::Nothing, |lane| lane.wake_action());
                }
                self.carried
                    .applied(&sent.command, sent.at, sent.arrived.at);
                self.applied_one();
                if let Some(act) = Act::of(&sent.command) {
                    let Arrived { at, from, ago } = sent.arrived;
                    let cause = number(self.carried.presses.total);
                    if let Some(ago) = ago.map(nanos) {
                        self.records
                            .write(Record::new(at, cause, What::Pressed { ago }));
                    }
                    let read = nanos(sent.at.saturating_sub(at));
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
                            at: sent.at,
                        });
                    }
                }
            }
            // A beat applies after the commands, so that the frame has its grid.
            for _ in 0..heard {
                let Ok(beat) = self.beats.pop() else {
                    break;
                };
                let off = self.live.state.clock().off(&beat);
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
            // The deck applies after the commands, so that a song that opens is open.
            for _ in 0..followed {
                let Ok(heard) = self.follows.pop() else {
                    break;
                };
                self.live.state.hear(heard.follow);
                if let Some(report) = heard.report {
                    let cause = number(self.carried.presses.total);
                    let used = What::Report {
                        read: nanos(now.saturating_sub(report.at)),
                        off: u32::try_from(report.off.as_micros()).unwrap_or(u32::MAX),
                    };
                    self.records.write(Record::new(report.at, cause, used));
                }
            }
            self.settle(now);
            if let Some(work) = self.frame() {
                self.playhead.count(work);
            }
            self.before_masters();
            self.back();
            self.show_returned(&wake_actions);
            let mut serve = [None; MAX_OUTPUTS];
            for (slot, number) in serve.iter_mut().zip(due(&self.scheduled(), now)) {
                *slot = Some(number);
            }
            for number in serve.into_iter().flatten() {
                if let Some(action) = wake_actions.get(number.slot()) {
                    self.serve(number, *action);
                }
                let handed = self.clock.now();
                let (carried, latency) = (&mut self.carried, &mut self.latency);
                carried.handed(number.slot(), handed, |time| latency.count(time));
            }
            self.note(now, spin);
            self.shared.wake.fetch_add(1, Ordering::Release);
            // Each lane returns frames in order. Across its accepted prefixes this
            // wake, at most CARRY surviving send times can be visited.
            for slot in 0..self.staged.len() {
                if let Some(frame) = self.staged.get_mut(slot).and_then(Option::take) {
                    self.count_accepted(frame);
                    self.trace.counted(frame.output);
                }
            }
            self.show_plays();
            self.shared.applied.store(self.applied(), Ordering::Release);
            if let Some(asked) = asked {
                let Self {
                    ref mut hand,
                    live:
                        Live {
                            ref state,
                            ref frozen,
                            ..
                        },
                    plans:
                        Plans {
                            ref universes,
                            plays: ref plans,
                            ..
                        },
                    ref held,
                    ref holds,
                    ref health,
                    ref latency,
                    ref playhead,
                    ref fx_loads,
                    ref mut fx_shown,
                    ref lanes,
                    ref link,
                    ref applied,
                    ref revision,
                    ref out,
                    ref doctor,
                    ..
                } = *self;
                // The rows of Go and Back of each play, each with the cue that Go starts next in
                // it, from the plan that it plays (A 146, A 147).
                let rows = |&Play { play, active, .. }: &Play| {
                    plans
                        .get(play.slot())
                        .and_then(Option::as_ref)
                        .filter(|version| version.play == play)
                        .into_iter()
                        .flat_map(move |version| version.plan.rows(active))
                };
                hand.fill(
                    asked,
                    Publication {
                        state: state.in_picture(rows),
                        universes: *universes,
                        held,
                        holds,
                        frame: out.channels.values(),
                        sources: out.channels.sources(),
                        plays: &out.plays,
                        intensities: &out.intensities,
                        output_health: health.as_ref(),
                        latency: *latency,
                        playhead: *playhead,
                        fx: &out.fx,
                        fx_loads,
                        lanes,
                        link: *link,
                        frozen,
                        doctor: doctor.rows(),
                        applied: *applied,
                        revision: *revision,
                    },
                    fx_shown,
                );
            }
        }
        for lane in self.devices.iter().flatten() {
            lane.stop_cutover();
        }
    }

    /// How long the FX have from `now` to their next step on the beat: on the grid of the songs whose
    /// shows give light and run, else on the grid of the tempo.
    fn until_step(&self, now: Duration) -> Duration {
        let state = &self.live.state;
        let in_song = state.sounding_plays().filter_map(|play| {
            let playhead = state.playhead_of(&play)?;
            let version = self.plans.plays.get(play.play.slot())?.as_ref()?;
            let next =
                (version.plan).until_beat(state.sample_since(&play), state.hands_of(&play))?;
            playhead.until(next)
        });
        (in_song.min()).unwrap_or_else(|| state.clock().settle(now).until_beat(now))
    }

    /// Cross waiting launches, the ends of One time, the ends of Fade outs, the cues that come by
    /// themselves and the starts of cues before the next FIFO event.
    fn settle(&mut self, at: Duration) {
        self.apply(EngineCommand::Settle { at });
        self.stop_launched();
        for slot in 0..PLAYS {
            let Some(play) = self.live.state.play_at(slot) else {
                continue;
            };
            match self.plans.next_of(&self.live.state, &play) {
                Some(Next::Ends) => self.ended(play.play),
                Some(Next::Stops(stop)) => self.stop(stop),
                Some(Next::Starts(active)) => {
                    self.live.state = self.live.state.with_active(play.play, active);
                }
                None => {}
            }
        }
    }

    /// Gives the front what only the frame tells of each play: whether it launched, and which cues it
    /// shows.
    fn show_plays(&self) {
        let shown = self.shared.launched.iter().zip(&self.shared.cues);
        for (slot, (launched, cues)) in shown.enumerate() {
            let Some(play) = self.live.state.play_at(slot) else {
                continue;
            };
            if !play.state.waits() {
                launched.store(play.play.generation, Ordering::Release);
            }
            if let Some(Some(version)) = self.plans.plays.get(slot) {
                let since = self.live.state.sample_since(&play);
                for (cue, shows) in cues.iter().zip(version.plan.rows_now(&play.active, since)) {
                    cue.store(shows, Ordering::Release);
                }
            }
        }
    }

    /// `stop` takes place in the frame in which `launch` launches (A 134).
    fn stop_on_launch(&mut self, launch: PlayId, stop: Stop) {
        if let Some(waits) = self.stops_on_launch.get_mut(stop.play().slot()) {
            *waits = Some((launch, stop));
        }
        self.stop_launched();
    }

    /// Each stop that waits for a launch takes place if its play launched by now, in the
    /// frame of the launch, as Stop stops it. It is gone if its play ended before it
    /// launched. A play that is not the one that the stop names, because it ended and
    /// another took its slot, does not stop.
    fn stop_launched(&mut self) {
        for slot in 0..PLAYS {
            let Some((launch, stop)) = self.stops_on_launch.get(slot).copied().flatten() else {
                continue;
            };
            let state = self
                .live
                .state
                .play_at(launch.slot())
                .filter(|play| play.play == launch)
                .map(|play| play.state);
            if state.is_some_and(PlayState::waits) {
                continue;
            }
            if let Some(waits) = self.stops_on_launch.get_mut(slot) {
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
        let Some(play) = (self.live.state.play_at(id.slot())).filter(|play| play.play == id) else {
            return;
        };
        if stop.way() != StopWay::Release && !play.state.takes_stop() {
            return;
        }
        self.apply(EngineCommand::Stop(stop));
        // The stop ended it, or it has no sample to keep.
        let stays = (self.live.state.play_at(id.slot()))
            .is_some_and(|now| !now.state.holds_sample() || self.freeze(&play));
        if !stays {
            return self.ended(id);
        }
        if let StopWay::FadeOut(_) = stop.way()
            && let Some(fading) = self.shared.fading.get(id.slot())
        {
            fading.store(id.generation, Ordering::Release);
        }
    }

    /// `press` in its row, if its play plays and its plan has this row with the cue stack of the
    /// row now (A 147): first the output now, from which its next cue fades (A 55). A row that its
    /// play no longer shows does not step.
    fn step(&mut self, press: RowPress, command: EngineCommand) {
        let (play, row) = (press.play(), press.row());
        let slot = play.slot();
        let shows = |now: Play| {
            self.plans
                .plays
                .get(slot)
                .and_then(Option::as_ref)
                .filter(|version| version.play == play)
                .and_then(|version| version.plan.rows(now.active).nth(usize::from(row.level)))
                .is_some_and(|shown| shown.stack == row.stack)
        };
        if self
            .live
            .state
            .play_at(slot)
            .is_some_and(|now| now.play == play && now.state.plays() && shows(now))
            && let Some(pressed) = self.live.pressed.get_mut(slot)
        {
            pressed.take(slot, &self.out.channels, &self.live.played[..]);
            self.live.places.press(slot);
            self.apply(command);
        }
    }

    /// `play` goes to a cue of its cue stack, if it plays: first the output now, from which the cue fades,
    /// as after a Go.
    fn go_to(&mut self, play: PlayId, to: (u16, bool), command: EngineCommand) {
        let slot = play.slot();
        let now = (self.live.state.play_at(slot)).filter(|now| now.play == play);
        if let Some(now) = now.filter(|now| now.state.plays())
            && let Some(Some(version)) = self.plans.plays.get(slot)
            && let since = self.live.state.sample_since(&now)
            && let Some(active) = version.plan.goes_to(now.active, since, to)
            && let Some(pressed) = self.live.pressed.get_mut(slot)
        {
            pressed.take(slot, &self.out.channels, &self.live.played[..]);
            self.live.places.press(slot);
            self.live.state = self.live.state.with_active(play, active);
            self.apply(command);
        }
    }

    /// The play of `version` goes on where it is in the plan that `version` brings
    /// ([`Plan::active_after`]). A cue that starts now, and the cue of a chase in its Fade in, go on from
    /// the output of the last frame, as after a Go (A 55).
    fn go_on(&mut self, version: &Version) {
        let slot = version.play.slot();
        let (Some(play), Some(Some(old))) =
            (self.live.state.play_at(slot), self.plans.plays.get(slot))
        else {
            return;
        };
        let moment = play.state.plays().then(|| {
            let now = self.live.state.sample_since(&play);
            let ago = self.live.state.since(self.framed);
            (now.before(TimeUnit::Seconds, ago), now)
        });
        let (active, fades) = (old.plan).active_after(&version.plan, play.active, moment);
        if fades && let Some(pressed) = self.live.pressed.get_mut(slot) {
            pressed.take(slot, &self.out.channels, &self.live.played[..]);
            self.live.places.press(slot);
        }
        self.live.state = self.live.state.with_active(version.play, active);
    }

    /// Freeze the sample of `play` at the event, even when a higher priority level covers it. Whether
    /// it had one.
    fn freeze(&mut self, play: &Play) -> bool {
        let slot = play.play.slot();
        let since = self.live.state.sample_since(play);
        let (_, targets) = self.plans.table.parts();
        if let Some(Some(version)) = self.plans.plays.get(slot)
            && let Some(pressed) = self.live.pressed.get(slot)
            && version.plan.offer(
                (since, play.at_once),
                (play.active, pressed, &mut self.live.unclaimed[..]),
                targets,
                |_, _, _| {},
            )
        {
            if let Some(kept) = self.shared.kept.get(slot) {
                kept.store(version.sent, Ordering::Release);
            }
            if let Some(frozen) = self.live.frozen.get_mut(slot) {
                *frozen = Some(since);
            }
            true
        } else {
            false
        }
    }

    fn ended(&mut self, play: PlayId) {
        self.apply(EngineCommand::Release { play });
        self.replan(play.slot(), None);
        if let Some(ended) = self.shared.ended.get(play.slot()) {
            ended.store(play.generation, Ordering::Release);
        }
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
            if let Some(test) = self.tests.get_mut(output.slot()) {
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
                self.tests.fill(Levels::ZERO);
                self.live.leaves.clear();
            }
            // Rules can clear a natural hold before the sender has observed it.
            for slot in 0..PLAYS {
                if !self.live.state.has_play(slot) {
                    if let Some(Some(version)) = self.plans.plays.get(slot)
                        && let Some(ended) = self.shared.ended.get(slot)
                    {
                        ended.store(version.play.generation, Ordering::Release);
                    }
                    self.replan(slot, None);
                }
            }
            return;
        }
        let device = match brings {
            Brings::Plan(version) => {
                let slot = version.play.slot();
                if self.live.state.takes_plan(version.play) {
                    self.go_on(&version);
                    if let Some(Some(old)) = self.plans.plays.get(slot) {
                        let to = |item| old.plan.fx_after(item, &version.plan);
                        self.live.places.moved(slot, to);
                    }
                    self.replan(slot, Some(version));
                } else {
                    // Its reserved return carries the unused replacement itself.
                    let _ = self.retired.push(Retired::Plan(version.plan));
                }
                return;
            }
            Brings::Reroute(delivery, reuse) => {
                let next = delivery.lane;
                if let EngineCommand::Attach {
                    output,
                    universes,
                    rate,
                } = command
                    && let Some(Some(old)) = self.devices.get(output.slot())
                    && let Some(schedule) = self.served().rerouted_output(output, universes, rate)
                    && let Some(place) = self.switching.get_mut(output.slot())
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
                                self.health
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
            Brings::Reuse { from } => {
                if let EngineCommand::Attach {
                    output, universes, ..
                } = command
                {
                    self.devices.swap(from.slot(), output.slot());
                    if let Some(Some(lane)) = self.devices.get_mut(output.slot()) {
                        lane.reuse(universes);
                    }
                    self.start_wait(output);
                    self.carried.attached(output.slot(), true);
                    self.attached(output.slot());
                }
                return;
            }
            Brings::Nothing => {
                if let EngineCommand::Attach { output, .. } = command {
                    self.start_wait(output);
                    self.carried.attached(output.slot(), true);
                    self.attached(output.slot());
                    return;
                }
                None
            }
            Brings::Fields(table) => {
                let old = std::mem::replace(&mut self.plans.table, table);
                // a Move: the fade of each play goes on at the new channels of its fixture
                for pressed in self.live.pressed.iter_mut() {
                    pressed.follow(self.plans.table.targets().moved_from(old.targets()));
                }
                // the fade of a release ends when its field does not show the same of its light
                for field in self.plans.table.targets().gone_from(old.targets()) {
                    self.live.leaves.cancel(field, field);
                }
                self.out.follow(&old, &self.plans.table);
                let _ = self.retired.push(Retired::Fields(old));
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
                        let targets = self.plans.table.targets();
                        self.live.leaves.release(
                            by,
                            (self.live.state.now, time),
                            (&self.out.channels, &self.live.mixed[..]),
                            |each| {
                                words.offer(targets, |field, _| {
                                    targets.faded(field, |faded| each(faded, field));
                                });
                            },
                        );
                        continue;
                    }
                    if let (GrabChange::Cut, Some(words)) = (set.change, &set.words) {
                        if !self.live.leaves.is_idle() {
                            let targets = self.plans.table.targets();
                            words.offer(targets, |field, _| {
                                targets.faded(field, |faded| self.live.leaves.cancel(faded, field));
                            });
                        }
                        continue;
                    }
                    if let Some(place) = self.live.boxes.get_mut(set.entry.index()) {
                        if self.live.grabs.get(set.entry).is_none() {
                            *place = None;
                        } else if let Some(words) = &set.words {
                            *place = Some(Arc::clone(words));
                        }
                    }
                    // a new value on a field stops its fade out (A 65)
                    if let (GrabChange::Start { .. }, Some(words)) = (set.change, &set.words) {
                        let targets = self.plans.table.targets();
                        words.offer(targets, |field, _| {
                            targets.faded(field, |faded| {
                                self.live.leaves.cancel(faded, field);
                                self.live.raw_leaves.cancel(faded, field);
                            });
                        });
                    }
                    // a grab with a Fade fades from the output of the last frame (A 64)
                    if let (GrabChange::Start { fade }, Some(words)) = (set.change, &set.words)
                        && !fade.is_zero()
                    {
                        let targets = self.plans.table.targets();
                        words.offer(targets, |field, _| {
                            self.live
                                .starts
                                .take(set.entry, field, &self.live.mixed[..]);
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
        let Some(slot) = self.devices.get_mut(output.slot()) else {
            return;
        };
        self.carried.attached(output.slot(), false);
        if let Some(old) = std::mem::replace(slot, device) {
            // The queue has room for every device a wake can retire (see `start`).
            let _ = self.retired.push(Retired::Device(old));
        }
        self.start_wait(output);
        self.attached(output.slot());
    }

    /// The held lane owns the grid from T6 to T9. Each edit reads this view,
    /// including queued edits that reach their cutoff after sends stop.
    fn served(&self) -> State {
        let mut served = self.live.state;
        for (slot, switch) in self.switching.iter().enumerate() {
            if let (Some(number), Some(switch)) = (OutputNumber::from_slot(slot), switch) {
                served = served.with_output_schedule(number, switch.schedule);
            }
        }
        served
    }

    /// Only schedules that may send contribute to the next wake and its due frames.
    fn scheduled(&self) -> State {
        if self.shared.life.get().sends() {
            self.served()
        } else {
            self.live.state.without_output_schedules()
        }
    }

    /// T9. back() has counted the old boxes. Finish their press prefix before
    /// retiring the old lane or advancing its generation in the snapshot.
    fn show_returned(&mut self, actions: &[CutoverEffect; MAX_OUTPUTS]) {
        for (slot, action) in actions.iter().enumerate() {
            if *action != CutoverEffect::ShowNew {
                continue;
            }
            let Some(switch) = self.switching.get_mut(slot).and_then(Option::take) else {
                continue;
            };
            for staged in 0..self.staged.len() {
                if self
                    .staged
                    .get(staged)
                    .is_some_and(|sent| sent.is_some_and(|sent| sent.output.slot() == slot))
                    && let Some(sent) = self.staged.get_mut(staged).and_then(Option::take)
                {
                    self.count_accepted(sent);
                    self.trace.counted(sent.output);
                }
            }
            let Some(installed) = self.devices.get_mut(slot) else {
                continue;
            };
            if let Some(old) = installed.replace(switch.next) {
                let _ = self.retired.push(Retired::Device(old));
            }
            if let Some(number) = OutputNumber::from_slot(slot) {
                self.live.state =
                    self.live
                        .state
                        .commit_output_schedule(number, switch.schedule, switch.reuse);
            }
            self.cutover(slot, switch.reuse, switch.handed, &switch.lateness);
            self.carried.cutover(slot, switch.presses);
            if let Some(new) = self.devices.get(slot).and_then(Option::as_ref) {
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
            let Some(switch) = self.switching.get_mut(slot).and_then(Option::as_mut) else {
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
            let Some(output) = self.live.state.attached_output(number) else {
                return;
            };
            self.apply(EngineCommand::Handed { output: number, at });
            let generation = self.generation(slot);
            let Some(lane) = self.devices.get_mut(slot).and_then(Option::as_mut) else {
                return;
            };
            let next = self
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
        let frame = self.out.channels.values();
        let prefix = lane::Prefix {
            presses: self.carried.presses.total,
            attachment: (slot, generation),
        };
        let test = (output.testing)
            .then(|| self.tests.get(slot).filter(|_| !self.live.state.blackout))
            .map(|test| test.unwrap_or(&Levels::ZERO));
        let handed = lane.hand(
            frame,
            self.plans.table.ends(),
            test,
            output.deadline(),
            next,
            prefix,
        );
        if handed != lane::Hand::Full {
            if let Some(Some(switch)) = self.switching.get_mut(slot) {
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
            if let Some(Some(switch)) = self.switching.get_mut(slot) {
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
        for slot in 0..MAX_OUTPUTS {
            let Some(number) = u8::try_from(slot + 1)
                .ok()
                .and_then(|number| OutputNumber::try_from(number).ok())
            else {
                continue;
            };
            let mut returned: [Option<(lane::Sent, Watch)>; lane::BOXES] = [None; lane::BOXES];
            if let Some(lane) = self.devices.get_mut(slot).and_then(Option::as_mut) {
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
            } if !fade.is_zero() => self.live.raw_leaves.release(
                SourceTag::RAW,
                (self.live.state.now, fade),
                (&self.out.channels, &self.held[..]),
                |each| {
                    for field in set.channels(universe).filter_map(field) {
                        each(field, field);
                    }
                },
            ),
            RawChange::Hold { universe, set, .. } | RawChange::Leave { universe, set, .. } => {
                for field in set.channels(universe).filter_map(field) {
                    self.live.raw_leaves.cancel(field, field);
                }
            }
            RawChange::Clear => self.live.raw_leaves.clear(),
        }
    }

    /// `plan` in place of the plan of `slot`, which goes back.
    fn replan(&mut self, slot: usize, plan: Option<Version>) {
        let Some(at) = self.plans.plays.get_mut(slot) else {
            return;
        };
        if let Some(frozen) = self.live.frozen.get_mut(slot) {
            *frozen = None;
        }
        if plan.as_ref().map(|new| new.play) != at.as_ref().map(|old| old.play) {
            self.live.places.clear(slot);
        }
        if let Some(old) = std::mem::replace(at, plan) {
            // The queue has room for every box a wake can retire (see `start`).
            let _ = self.retired.push(Retired::Plan(old.plan));
        }
    }

    fn apply(&mut self, command: EngineCommand) {
        self.update(command);
    }

    /// The boxes of the grab entries the table no longer has let go (`ReleaseAll`, or
    /// `Rules` that no longer keep them). The front still has each: nothing is freed.
    fn unboxed(&mut self) {
        for (entry, place) in self.live.boxes.iter_mut().enumerate() {
            if place.is_some()
                && GrabEntry::new(entry).is_none_or(|e| self.live.grabs.get(e).is_none())
            {
                *place = None;
            }
        }
    }

    /// The output of this frame before the masters, for Record (A 126): the bytes of the
    /// universes after the offers, and the intensity of each light that no dimmer carries,
    /// once for each light: the colour channels of a light come one after the other.
    fn before_masters(&self) {
        let count = usize::from(self.plans.universes.count());
        let channels = &self.out.channels;
        let mut last = None;
        let lights = self
            .plans
            .table
            .dimmed()
            .iter()
            .map(|dimmed| dimmed.light)
            .filter(|light| last.replace(*light) != Some(*light));
        let given = |slot: &usize| self.live.state.take_level(*slot).is_some();
        let modifiers = (0..MODIFIERS).filter(given).map(Held::Modifier);
        let stacks = self.out.take.iter().copied();
        self.shared.before_masters.write_take(
            modifiers.chain(stacks),
            self.live.state.hands().values_gone(),
        );
        self.shared.before_masters.write(
            (
                self.live.mixed.get(..count).unwrap_or_default(),
                channels.direct(),
            ),
            lights.map(|light| (light, channels.intensity(light))),
        );
    }

    /// The frame ([`light`]), with the pictures of the scripts of its FX. Gives the time that the
    /// Playheads took in it, while one runs.
    fn frame(&mut self) -> Option<Duration> {
        let Self {
            plans,
            live,
            out,
            took,
            lanes,
            held,
            holds,
            doctor,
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
        let count = usize::from(plans.universes.count());
        let raw = doctor.over((
            held.get(..count).unwrap_or_default(),
            holds.get(..count).unwrap_or_default(),
        ));
        light(plans, live, raw, (&mut *lanes, &mut *took), out);
        lanes.end_frame();
        took.fx.resize(out.fx.len(), Duration::ZERO);
        for (fx, took) in out.fx.iter().zip(&mut took.fx) {
            *took += lanes.work(fx.now.place).unwrap_or_default();
            if let Some(load) = fx_loads.get(fx.now.place) {
                if fx.now.starts {
                    load.clear();
                }
                load.count(*took);
            }
        }
        let state = &live.state;
        lanes.wait(scripts_next(plans, live), desk_of(state), |stack| {
            let mut plays = state.sounding_plays().filter(|play| play.state.plays());
            plays.any(|play| play.stack() == Some(stack))
        });
        *framed = state.now;
        took.songs
    }
}
