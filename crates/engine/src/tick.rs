//! The mutable tick state, scheduler, and cutover accounting. Nothing in this module
//! waits for the front: commands arrive through one-way queues.

use crate::before::TAKE;
use crate::doctor_light::DoctorHolds;
use crate::front::{Arrived, Brings, Retired, Sent, Version};
use crate::fx_lane::{FxFrame, FxLanes, ScriptOf};
use crate::lane::{Lane, Prefix};
use crate::publication::Hand;
use crate::records::Writer;
use crate::snapshot::{LinkTimes, OutputHealth, Publication};
use crate::*;
use cue_stacks::{CueMove, Layers, LeafFx, Pictures, Pressed, Sounding};
use engine_core::record::{
    Act, News, Part, PartKind, Record, SOUNDS, Sound, Told, What, nanos, number,
};
use engine_core::{
    ActiveCues, AtPress, CHANNELS, ChannelSet, Cue, Fade, FadeStart, Field, FxNow, FxPlaces, GRABS,
    GrabChange, GrabEntry, GrabStarts, Grabs, Held, InFade, Leaves, MAX_LIGHTS, MODIFIERS, Offers,
    Play, Progress, ROWS, RawChange, Reading, RowPress, Side, Since, SongPlace, SourceTag, StopWay,
    TempoSource, Text, TimeUnit,
};
use measure::Times;
use rig::{FieldPlan, Targets, Words};
use std::time::Instant;
use std::{io, thread};

/// Every channel at rest, on the heap. A debug build passes the 1160 KiB through the stack, which is
/// more than the thread that starts the engine has left, so a thread with its own stack makes them.
fn channels() -> io::Result<Box<Channels>> {
    let made = thread::Builder::new()
        .stack_size(4 * size_of::<Channels>())
        .spawn(|| Box::new(Channels::NEW))?;
    (made.join()).map_err(|_| io::Error::other("the channels were not made"))
}

/// No grab started with a Fade, on the heap. Its own frame: what a debug build passes through the stack
/// is gone again before the engine starts its threads.
#[inline(never)]
fn starts() -> Box<GrabStarts> {
    Box::new(GrabStarts::NONE)
}

/// No field let go with a Fade, on the heap, in its own frame as [`starts`].
#[inline(never)]
fn leaves() -> Box<Leaves> {
    Box::new(Leaves::NONE)
}

/// A reader of the records that knows nothing, on the heap, in its own frame as [`starts`].
#[inline(never)]
fn told() -> Box<Told> {
    Box::new(Told::NOTHING)
}

/// What gave values in the last frame, for the records (ENGINE-RECORDS).
struct Sounded {
    /// Each cue stack, also those of the shows of the songs. It never grows past [`SOUNDS`].
    cue_stacks: Vec<Sound>,
    /// The time that the engine took for each play, by slot.
    took: [Option<Duration>; PLAYS],
    /// The time until the engine knew the place in each song, while its Playhead runs.
    playhead: Option<Duration>,
    /// The run of each FX and the time that the engine took for it, by its place.
    fx: [Option<(FxRun, Duration)>; Cue::FX],
    /// The play that each channel has while the programmer does not hold it.
    plays: Box<[SourceTag; CHANNELS]>,
    /// The same for the intensity of each light that no dimmer carries, by the index of the light.
    intensities: Box<[SourceTag; MAX_LIGHTS as usize]>,
    /// Each cue stack that the take of the open song has on, and each part of the values that it holds
    /// in the programmer. It never grows past [`TAKE`].
    take: Vec<Held>,
}

impl Sounded {
    fn new() -> Self {
        Self {
            cue_stacks: Vec::with_capacity(SOUNDS),
            took: [None; PLAYS],
            playhead: None,
            fx: [None; Cue::FX],
            plays: Box::new([SourceTag::REST; CHANNELS]),
            intensities: Box::new([SourceTag::REST; MAX_LIGHTS as usize]),
            take: Vec::with_capacity(TAKE),
        }
    }

    fn clear(&mut self) {
        self.cue_stacks.clear();
        self.took = [None; PLAYS];
        self.playhead = None;
        self.fx = [None; Cue::FX];
        self.take.clear();
    }

    /// The cue stack `stack` gave values from the entry `entry` of the source table. `None` is for
    /// the cues of a song: their entry says it.
    fn cue_stack(&mut self, entry: usize, stack: Option<u16>) {
        if let (Ok(entry), Some(stack)) = (u16::try_from(entry), stack)
            && self.cue_stacks.len() < SOUNDS
        {
            self.cue_stacks.push(Sound { entry, stack });
        }
    }

    /// `sounding` gave values. A cue stack in its Fade out is not on.
    fn part(&mut self, sounding: &Sounding<'_>) {
        let held = match (sounding.values, sounding.own, sounding.fade_out) {
            (Some(name), ..) => Some(Held::Values(name)),
            (_, Some(_), None) => sounding.plan.stack().map(Held::Stack),
            _ => None,
        };
        if self.take.len() < TAKE {
            self.take.extend(held);
        }
    }

    fn took(&mut self, slot: usize, time: Duration) {
        if let Some(took) = self.took.get_mut(slot) {
            *took = Some(took.unwrap_or_default() + time);
        }
    }
}

/// `play` in the records: its cue stack, or the show of a song.
fn part_of(play: &Play) -> Part {
    (play.stack()).map_or(Part::only(PartKind::Song), Part::cue_stack)
}

/// The show of the open song, while it gives light, with its plan.
fn song_of<'a>(state: &State, plans: &'a [Option<Version>]) -> Option<(Play, &'a Version)> {
    let song = (state.sounding_plays()).find(|play| state.plays_open(play))?;
    Some((song, plans.get(song.play.slot())?.as_ref()?))
}

/// The moment at which a play samples in a frame: the time and the beats since its start, which
/// stay at its stop in the Fade out, the same as they go on (`moving`), and its Fade out.
pub(crate) struct Moment {
    pub(crate) since: Since,
    moving: Since,
    fade_out: Option<Progress>,
}

/// The entry of the source table of what the play in the slot `slot` shows: of a part of the show of a
/// song, which has `side` in the Mixer, or of the play itself.
fn entry_of((slot, side): (usize, Side), part: Option<SongPlace>) -> usize {
    part.map_or(slot, |part| part.on(side).entry())
}

/// The entry of the FX of what the play in the slot `slot` shows: of the part `fx_of` of the show of a
/// song, or of the play itself. The FX go on when the show changes its side.
fn fx_entry_of(slot: usize, fx_of: Option<SongPlace>) -> usize {
    fx_of.map_or(slot, |part| part.fx_entry(slot))
}

impl Moment {
    /// The moment of `play`, and for a kept play the one at which it froze, `frozen`. `None` for a
    /// play that waits.
    pub(crate) fn of(state: &State, play: &Play, frozen: Option<Since>) -> Option<Self> {
        let now = state.sample_since(play);
        if play.state.holds_sample() {
            return frozen.map(|since| Self {
                since,
                moving: since,
                fade_out: None,
            });
        }
        let (since, moving) = play.state.samples_at(now)?;
        Some(Self {
            since,
            moving,
            fade_out: play.state.fade().map(|fade| Progress {
                elapsed: state.since(fade.since),
                time: fade.time,
            }),
        })
    }

    /// `sounding`, which the plan of `play` gives at this moment, as it sounds in the play: its FX
    /// count on in the Fade out of the play, and it fades out and starts at once with the play.
    fn sounding<'a>(&self, play: &Play, sounding: Sounding<'a>) -> Sounding<'a> {
        Sounding {
            moving: (sounding.part).map_or(self.moving, |_| sounding.moving),
            fade_out: self.fade_out.or(sounding.fade_out),
            at_once: play.at_once || sounding.at_once,
            ..sounding
        }
    }
}

/// The level, the cues and the last press on Go or Back of what sounds: of the play, or of the part
/// of a take, which has its own (RECORD-LIVE).
struct Own<'a> {
    level: u8,
    active: ActiveCues,
    pressed: Pressed<'a>,
}

impl<'a> Own<'a> {
    /// `pressed` is the output at the last press of `play`. The Mixer knows the level of a play.
    fn of(play: &Play, pressed: &'a AtPress, sounding: &Sounding<'a>) -> Self {
        let own = sounding.own;
        Self {
            level: own.map_or(u8::MAX, |own| own.level),
            active: sounding.active(play.active),
            pressed: own.map_or(Pressed::Output(pressed), |own| Pressed::Cues(own.before)),
        }
    }
}

/// The frame `desk` with the beat for the scripts of `sounding`.
fn frame_of(desk: FxFrame, sounding: &Sounding<'_>) -> FxFrame {
    let beat = sounding.beat.unwrap_or(desk.beat);
    FxFrame { beat, ..desk }
}

/// Runs each FX of `sounding`, what the play of `of` ([`entry_of`]) shows with its `own` level and cues, one
/// frame in `places`, and gives it a free place in `running`. A script asks its thread for the
/// frame `desk`.
fn run_fx<'a>(
    desk: FxFrame,
    (of, sounding, own): ((usize, Side), &Sounding<'a>, &Own<'a>),
    (places, lanes): (&mut FxPlaces, &mut FxLanes),
    running: &mut [Option<Running<'a>>],
) {
    let entry = entry_of(of, sounding.part);
    let frame = frame_of(desk, sounding);
    let stays = 1.0 - sounding.fade_out.map_or(0.0, Progress::part);
    let places_of = fx_entry_of(of.0, sounding.fx_of);
    sounding.plan.run_fx(
        (places, places_of),
        (sounding.since, sounding.moving, sounding.at_once),
        (&own.active, own.pressed),
        |fx, now| {
            if let Some(drawing) = fx.drawing() {
                let count = now.count;
                lanes.run(
                    (now.place, now.run),
                    ScriptOf::new(places_of, fx.item),
                    drawing,
                    FxFrame { count, ..frame },
                );
            }
            if let Some(place) = running.iter_mut().find(|place| place.is_none()) {
                *place = Some(Running {
                    fx,
                    now,
                    entry,
                    level: own.level,
                    stays,
                    took: Duration::ZERO,
                });
            }
        },
    );
}

/// An FX in a frame: the entry of its play, the level of its item, and the part of it that the Fade
/// out of the play leaves, and the time that its picture took in the frame.
struct Running<'a> {
    fx: &'a LeafFx,
    now: FxNow,
    entry: usize,
    level: u8,
    stays: f64,
    took: Duration,
}

/// The number of a run of an FX, and the file of its script: the load of an FX is that of one of
/// these.
type FxRun = (u64, Option<Text>);

impl<'a> Running<'a> {
    /// The layers of its cue, which the picture of its script joins.
    fn layers(&self) -> Option<&'a Arc<Layers>> {
        Some(&self.fx.drawing()?.layers)
    }

    fn run(&self) -> FxRun {
        let file = self.fx.drawing().map(|drawing| drawing.script.file);
        (self.now.run, file)
    }
}

/// The layers that the FX in `running` of the play with the entry `entry` have, each one time.
fn layers_of<'a>(
    running: &[Option<Running<'a>>],
    entry: usize,
) -> [Option<&'a Arc<Layers>>; Cue::FX] {
    let mut all: [Option<&Arc<Layers>>; Cue::FX] = [None; Cue::FX];
    let own = running.iter().flatten().filter(|fx| fx.entry == entry);
    for layers in own.filter_map(Running::layers) {
        let mut places = all.iter_mut();
        let place = places.find(|held| held.is_none_or(|held| Arc::ptr_eq(held, layers)));
        if let Some(place) = place {
            *place = Some(layers);
        }
    }
    all
}

/// Joins the layers of the cues that the play with the entry `entry` shows, with the pictures of the
/// scripts of `running` from `lanes`: `emit` takes what they add to each field. The scripts of a cue
/// have equal parts of the time that `now` gives for the join.
fn join_layers(
    running: &mut [Option<Running<'_>>],
    entry: usize,
    (targets, lanes): (Targets<'_>, &FxLanes),
    now: impl Fn() -> Duration,
    mut emit: impl FnMut(Field, InFade<i32>),
) {
    for layers in layers_of(running, entry).into_iter().flatten() {
        let began = now();
        let mut pictures: Pictures<'_> = Default::default();
        let joins = |fx: &Running<'_>| {
            fx.entry == entry && fx.layers().is_some_and(|of| Arc::ptr_eq(of, layers))
        };
        let mut count = 0;
        for fx in running.iter().flatten().filter(|fx| joins(fx)) {
            if let Some(part) = pictures.get_mut(fx.fx.item.at) {
                let picture = lanes.shown(fx.now.place);
                let cells = picture.map_or(&[][..], |picture| &picture.cells);
                let part_of = InFade {
                    now: fx.now.part * fx.stays,
                    to: fx.now.to,
                };
                *part = (cells, part_of);
            }
            count += 1;
        }
        layers.offsets(&pictures, targets, &mut emit);
        let took = now().saturating_sub(began).checked_div(count);
        for fx in running.iter_mut().flatten().filter(|fx| joins(fx)) {
            fx.took += took.unwrap_or_default();
        }
    }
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
    /// The patch's field table: each light index to its fields, every frame.
    table: FieldPlan,
    /// Each play's plan, by slot, beside `State::plays`.
    plans: [Option<Version>; PLAYS],
    /// The time and the beats since the start of each kept play when it froze, by slot: sampled
    /// there every frame.
    frozen: [Option<Since>; PLAYS],
    /// The stop that waits for the launch of a play, by the slot of the play that stops: the
    /// play that launches, and how the other play stops (A 134).
    stops_on_launch: [Option<(PlayId, Stop)>; PLAYS],
    /// The value of each channel in the last frame after the offers, before limits, raw holds
    /// and modifiers, one row for each universe.
    mixed: Box<[Levels; MAX_UNIVERSES as usize]>,
    /// The value of each channel and each intensity of a light that no dimmer carries in
    /// the last frame after the offers of the plays, before the intensity scales the colour,
    /// one row for each of [`ROWS`]: a Go or Back fades from there.
    played: Box<[Levels; ROWS]>,
    /// The time of the last frame.
    framed: Duration,
    /// The FX that run.
    places: FxPlaces,
    /// The load of the last FX at each place, and its run: the work of each frame of this run.
    fx: Box<[Times; Cue::FX]>,
    fx_runs: [Option<FxRun>; Cue::FX],
    /// The output at the last Go or Back of each play, by slot, or at the last change of the cue
    /// that it shows ([`Self::move_cue`]): its cue fades from there (A 55).
    pressed: Box<[AtPress]>,
    /// Room for the channels that a play had control of at its last Go or Back and that it
    /// did not offer yet in this sample.
    unclaimed: Box<[ChannelSet; ROWS]>,
    state: State,
    universes: Universes,
    held: Box<[Levels; MAX_UNIVERSES as usize]>,
    holds: Box<[ChannelSet; MAX_UNIVERSES as usize]>,
    /// The light of Doctor, over the raw channels.
    doctor: DoctorHolds,
    /// The direct grabs, by entry, beside the words each offers. The front keeps a clone
    /// of every box until this thread applied the command that dropped it: nothing is
    /// freed here.
    grabs: Box<Grabs>,
    boxes: Box<[Option<Arc<Words>>]>,
    /// The output at the start of each grab with a Fade: its fade channels fade from there
    /// (A 64).
    starts: Box<GrabStarts>,
    /// The fields that the programmer let go of with a Fade: they fade from the output to the
    /// value below (A 65).
    leaves: Box<Leaves>,
    /// The raw channels that let go with a Fade: they fade from the held value to the value
    /// below (PROGRAMMER-CHANNELS).
    raw_leaves: Box<Leaves>,
    health: Box<[OutputHealth; MAX_OUTPUTS]>,
    latency: Times,
    /// The work of the Playhead in each frame in which it ran (LOAD-SUMMARY).
    playhead: Times,
    /// The load of the link to VirtualDJ (A 186).
    link: LinkTimes,
    applied: u64,
    revision: u64,
    hand: Hand,
    /// Every channel, 8 bytes each: the frame that goes out and who set each byte.
    channels: Box<Channels>,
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
    sounded: Sounded,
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
            self.state
        };
        let count = usize::from(self.universes.count());
        let held = self.held.get_mut(..count).unwrap_or_default();
        let holds = self.holds.get_mut(..count).unwrap_or_default();
        let updated = update(input, held, holds, &mut self.grabs, command);
        if let EngineCommand::Attach { output, .. } = command {
            // The other outputs keep their visible schedules until T9.
            if let Some(schedule) = updated.attached_output(output) {
                self.state = self.state.with_output_schedule(output, schedule);
            }
        } else {
            self.state = updated;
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
        let before = self.state.attached_output(output).map(Output::connection);
        self.update(EngineCommand::Sent {
            output,
            outcome,
            watch: if current { watch } else { Watch::Unwatched },
            at,
        });
        if current
            && !matches!(before, Some(Status::Reconnecting { .. }))
            && matches!(
                self.state.attached_output(output).map(Output::connection),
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
            sounded,
            state,
            channels,
            ..
        } = self;
        let mut write = |what| records.write(Record::new(now, cause, what));
        let count = usize::from(self.universes.count());
        let sources = channels.sources();
        let news = News {
            revision: number(self.revision),
            outputs: |output| state.attached_output(output),
            sounds: &sounded.cue_stacks,
            plays: sounded.plays.get(..count * ADDRESSES).unwrap_or_default(),
            sources: sources.get(..count * ADDRESSES).unwrap_or_default(),
        };
        told.news(&news, &mut write);
        if let Some(took) = sounded.playhead {
            write(What::Took {
                part: Part::only(PartKind::Playhead),
                ns: nanos(took),
            });
        }
        for (place, ran) in (0..).zip(sounded.fx) {
            if let Some((_, took)) = ran {
                write(What::Took {
                    part: Part::fx(place),
                    ns: nanos(took),
                });
            }
        }
        for (slot, took) in sounded.took.iter().enumerate() {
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
            let present =
                OutputNumber::from_slot(output).is_some_and(|number| self.state.has_output(number));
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
        if let (Some(Some(lane)), Some(schedule)) =
            (self.devices.get(slot), self.state.attached_output(number))
        {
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
        let attached = self.state.has_output(frame.output);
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
            table: FieldPlan::default(),
            plans: std::array::from_fn(|_| None),
            frozen: [None; PLAYS],
            stops_on_launch: [None; PLAYS],
            mixed: Box::new([Levels::ZERO; MAX_UNIVERSES as usize]),
            played: Box::new([Levels::ZERO; ROWS]),
            framed: Duration::ZERO,
            places: FxPlaces::FREE,
            fx: Box::new([Times::ZERO; Cue::FX]),
            fx_runs: [None; Cue::FX],
            pressed: vec![AtPress::NONE; PLAYS].into_boxed_slice(),
            unclaimed: Box::new([ChannelSet::NONE; ROWS]),
            state: State::new(Priority::RealTime),
            universes,
            held: Box::new([Levels::ZERO; MAX_UNIVERSES as usize]),
            holds: Box::new([ChannelSet::NONE; MAX_UNIVERSES as usize]),
            doctor: DoctorHolds::new(universes),
            grabs: Box::new(Grabs::NONE),
            boxes: std::iter::repeat_with(|| None).take(GRABS).collect(),
            starts: starts(),
            leaves: leaves(),
            raw_leaves: leaves(),
            health: Box::new([OutputHealth::ZERO; MAX_OUTPUTS]),
            latency: Times::ZERO,
            playhead: Times::ZERO,
            link: LinkTimes::ZERO,
            applied: 0,
            revision: 0,
            hand,
            channels,
            carried: Box::new(Carried::new()),
            staged: Box::new([None; (lane::BOXES + 1) * MAX_OUTPUTS]),
            clock,
            trace,
            records,
            told: told(),
            sounded: Sounded::new(),
            #[cfg(feature = "test-support")]
            timings,
        })
    }

    /// The real-time loop, an action: reads the clock, waits, hands frames over and
    /// the snapshot. The logic is in `engine-core`. Nothing here may lock, allocate,
    /// block, log or call out. Its devices stay with the caller, including on unwind.
    pub(crate) fn run(&mut self, priority: Priority) {
        self.state = State::new(priority);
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
                let play = changed_by(&sent.command, &self.state);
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
                let off = self.state.clock().off(&beat);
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
                self.state.hear(heard.follow);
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
            let loads = self.fx.iter_mut().zip(&mut self.fx_runs);
            for ((times, counts), ran) in loads.zip(self.sounded.fx) {
                if let Some((run, took)) = ran {
                    if counts.replace(run) != Some(run) {
                        *times = Times::ZERO;
                    }
                    times.count(took);
                }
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
                    ref state,
                    ref universes,
                    ref held,
                    ref holds,
                    ref health,
                    ref latency,
                    ref playhead,
                    ref fx,
                    ref lanes,
                    ref link,
                    ref applied,
                    ref revision,
                    ref channels,
                    ref plans,
                    ref sounded,
                    ref frozen,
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
                        frame: channels.values(),
                        sources: channels.sources(),
                        plays: &sounded.plays,
                        intensities: &sounded.intensities,
                        output_health: health.as_ref(),
                        latency: *latency,
                        playhead: *playhead,
                        fx,
                        pictures: std::array::from_fn(|at| lanes.shown(at)),
                        link: *link,
                        frozen,
                        doctor: doctor.rows(),
                        applied: *applied,
                        revision: *revision,
                    },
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
        let state = &self.state;
        let in_song = state.sounding_plays().filter_map(|play| {
            let playhead = state.playhead_of(&play)?;
            let version = self.plans.get(play.play.slot())?.as_ref()?;
            let next =
                (version.plan).until_beat(state.sample_since(&play), state.hands_of(&play))?;
            playhead.until(next)
        });
        (in_song.min()).unwrap_or_else(|| state.clock().settle(now).until_beat(now))
    }

    /// Cross waiting launches, the ends of One time, the ends of Fade outs and the
    /// starts of cues before the next FIFO event.
    fn settle(&mut self, at: Duration) {
        self.apply(EngineCommand::Settle { at });
        self.stop_launched();
        for slot in 0..PLAYS {
            let Some(play) = self.state.play_at(slot) else {
                continue;
            };
            if let Some(fade) = play.state.fade()
                && self.state.since(fade.since) >= fade.time
            {
                self.ended(play.play);
            } else if play.state.plays()
                && let Some(Some(version)) = self.plans.get(slot)
                && version.plan.ends()
                && let Some(time) = version
                    .plan
                    .ended(&play.active, self.state.sample_since(&play))
                && let Some(stop) = play.state.stop(play.play, self.state.rules, time)
            {
                // a cue stack with the order One time stops as Stop stops it (A 52)
                self.stop(stop);
            } else if play.state.plays()
                && let Some(Some(version)) = self.plans.get(slot)
                && let Some(starts) = version
                    .plan
                    .cue_starts(play.active, self.state.sample_since(&play))
                    .filter(|starts| *starts != play.active.starts)
            {
                let active = ActiveCues {
                    starts,
                    ..play.active
                };
                self.state = self.state.with_active(play.play, active);
            }
        }
    }

    /// Gives the front what only the frame tells of each play: whether it launched, and how many of
    /// its FX still fade out after a Go or Back.
    fn show_plays(&self) {
        let shown = self.shared.launched.iter().zip(&self.shared.leaving);
        for (slot, (launched, leaving)) in shown.enumerate() {
            if let Some(play) = self.state.play_at(slot)
                && !play.state.waits()
            {
                launched.store(play.play.generation, Ordering::Release);
            }
            leaving.store(self.places.fading_out(slot), Ordering::Release);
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
    /// ends the play, because the front gave the FX places of the play away at the press.
    fn stop(&mut self, stop: Stop) {
        let id = stop.play();
        let Some(play) = (self.state.play_at(id.slot())).filter(|play| play.play == id) else {
            return;
        };
        if stop.way() != StopWay::Release && !play.state.takes_stop() {
            return;
        }
        self.apply(EngineCommand::Stop(stop));
        // The stop ended it, or it has no sample to keep.
        let stays = (self.state.play_at(id.slot()))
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
                .get(slot)
                .and_then(Option::as_ref)
                .filter(|version| version.play == play)
                .and_then(|version| version.plan.rows(now.active).nth(usize::from(row.level)))
                .is_some_and(|shown| shown.stack == row.stack)
        };
        if self
            .state
            .play_at(slot)
            .is_some_and(|now| now.play == play && now.state.plays() && shows(now))
            && let Some(pressed) = self.pressed.get_mut(slot)
        {
            pressed.take(slot, &self.channels, &self.played[..]);
            self.places.press(slot);
            self.apply(command);
        }
    }

    /// The play of `version` goes on where it is after the change `moved` of the cues of its plan,
    /// or after a new Speed, which `version` brings ([`Plan::active_after`]). A cue that starts now,
    /// and the cue of a chase in its Fade in, go on from the output of the last frame, as after a
    /// Go (A 55).
    fn move_cue(&mut self, version: &Version, moved: CueMove) {
        let slot = version.play.slot();
        let (Some(play), Some(Some(old))) = (self.state.play_at(slot), self.plans.get(slot)) else {
            return;
        };
        let moment = play.state.plays().then(|| {
            let now = self.state.sample_since(&play);
            let ago = self.state.since(self.framed);
            (now.before(TimeUnit::Seconds, ago), now)
        });
        let (active, fades) = (old.plan).active_after(moved, &version.plan, play.active, moment);
        if fades && let Some(pressed) = self.pressed.get_mut(slot) {
            pressed.take(slot, &self.channels, &self.played[..]);
            self.places.press(slot);
        }
        self.state = self.state.with_active(version.play, active);
    }

    /// Freeze the sample of `play` at the event, even when a higher priority level covers it. Whether
    /// it had one.
    fn freeze(&mut self, play: &Play) -> bool {
        let slot = play.play.slot();
        let since = self.state.sample_since(play);
        let (_, targets) = self.table.parts();
        if let Some(Some(version)) = self.plans.get(slot)
            && let Some(pressed) = self.pressed.get(slot)
            && version.plan.offer(
                (since, play.at_once),
                (play.active, pressed, &mut self.unclaimed[..]),
                targets,
                |_, _, _| {},
            )
        {
            if let Some(kept) = self.shared.kept.get(slot) {
                kept.store(version.sent, Ordering::Release);
            }
            if let Some(frozen) = self.frozen.get_mut(slot) {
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
                self.leaves.clear();
            }
            // Rules can clear a natural hold before the sender has observed it.
            for slot in 0..PLAYS {
                if !self.state.has_play(slot) {
                    if let Some(Some(version)) = self.plans.get(slot)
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
            Brings::Plan(version, moved) => {
                let slot = version.play.slot();
                if self.state.takes_plan(version.play) {
                    if let Some(moved) = moved {
                        self.move_cue(&version, moved);
                    }
                    if let Some(Some(old)) = self.plans.get(slot) {
                        let to = |item| old.plan.fx_after(item, moved, &version.plan);
                        self.places.moved(slot, to);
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
                let old = std::mem::replace(&mut self.table, table);
                // a Move: the fade of each play goes on at the new channels of its fixture
                for pressed in self.pressed.iter_mut() {
                    pressed.follow(self.table.targets().moved_from(old.targets()));
                }
                // the fade of a release ends when its field does not show the same of its light
                for field in self.table.targets().gone_from(old.targets()) {
                    self.leaves.cancel(field, field);
                }
                self.channels
                    .configure(old.configured(), self.table.configured());
                self.channels.scaled(old.dimmed(), self.table.dimmed());
                self.highest();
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
                        let targets = self.table.targets();
                        self.leaves.release(
                            by,
                            (self.state.now, time),
                            (&self.channels, &self.mixed[..]),
                            |each| {
                                words.offer(targets, |field, _| {
                                    targets.faded(field, |faded| each(faded, field));
                                });
                            },
                        );
                        continue;
                    }
                    if let (GrabChange::Cut, Some(words)) = (set.change, &set.words) {
                        if !self.leaves.is_idle() {
                            let targets = self.table.targets();
                            words.offer(targets, |field, _| {
                                targets.faded(field, |faded| self.leaves.cancel(faded, field));
                            });
                        }
                        continue;
                    }
                    if let Some(place) = self.boxes.get_mut(set.entry.index()) {
                        if self.grabs.get(set.entry).is_none() {
                            *place = None;
                        } else if let Some(words) = &set.words {
                            *place = Some(Arc::clone(words));
                        }
                    }
                    // a new value on a field stops its fade out (A 65)
                    if let (GrabChange::Start { .. }, Some(words)) = (set.change, &set.words) {
                        let targets = self.table.targets();
                        words.offer(targets, |field, _| {
                            targets.faded(field, |faded| {
                                self.leaves.cancel(faded, field);
                                self.raw_leaves.cancel(faded, field);
                            });
                        });
                    }
                    // a grab with a Fade fades from the output of the last frame (A 64)
                    if let (GrabChange::Start { fade }, Some(words)) = (set.change, &set.words)
                        && !fade.is_zero()
                    {
                        let targets = self.table.targets();
                        words.offer(targets, |field, _| {
                            self.starts.take(set.entry, field, &self.mixed[..]);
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
        let mut served = self.state;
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
            self.state.without_output_schedules()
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
                self.state =
                    self.state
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
            let Some(output) = self.state.attached_output(number) else {
                return;
            };
            self.apply(EngineCommand::Handed { output: number, at });
            let generation = self.generation(slot);
            let Some(lane) = self.devices.get_mut(slot).and_then(Option::as_mut) else {
                return;
            };
            let next = self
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
        let frame = self.channels.values();
        let prefix = lane::Prefix {
            presses: self.carried.presses.total,
            attachment: (slot, generation),
        };
        let test = (output.testing)
            .then(|| self.tests.get(slot).filter(|_| !self.state.blackout))
            .map(|test| test.unwrap_or(&Levels::ZERO));
        let handed = lane.hand(
            frame,
            self.table.ends(),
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
            } if !fade.is_zero() => self.raw_leaves.release(
                SourceTag::RAW,
                (self.state.now, fade),
                (&self.channels, &self.held[..]),
                |each| {
                    for field in set.channels(universe).filter_map(field) {
                        each(field, field);
                    }
                },
            ),
            RawChange::Hold { universe, set, .. } | RawChange::Leave { universe, set, .. } => {
                for field in set.channels(universe).filter_map(field) {
                    self.raw_leaves.cancel(field, field);
                }
            }
            RawChange::Clear => self.raw_leaves.clear(),
        }
    }

    /// `plan` in place of the plan of `slot`, which goes back.
    fn replan(&mut self, slot: usize, plan: Option<Version>) {
        let Some(at) = self.plans.get_mut(slot) else {
            return;
        };
        if let Some(frozen) = self.frozen.get_mut(slot) {
            *frozen = None;
        }
        if plan.as_ref().map(|new| new.play) != at.as_ref().map(|old| old.play) {
            self.places.clear(slot);
        }
        if let Some(old) = std::mem::replace(at, plan) {
            // The queue has room for every box a wake can retire (see `start`).
            let _ = self.retired.push(Retired::Plan(old.plan));
        }
    }

    fn apply(&mut self, command: EngineCommand) {
        self.update(command);
    }

    /// The dimmers and the intensities of the lights that no dimmer carries take the
    /// highest offer among equals.
    fn highest(&mut self) {
        let dimmers = self.table.dimmers().iter().copied();
        self.channels
            .highest(dimmers.chain(self.table.intensities()));
    }

    /// The boxes of the grab entries the table no longer has let go (`ReleaseAll`, or
    /// `Rules` that no longer keep them). The front still has each: nothing is freed.
    fn unboxed(&mut self) {
        for (entry, place) in self.boxes.iter_mut().enumerate() {
            if place.is_some() && GrabEntry::new(entry).is_none_or(|e| self.grabs.get(e).is_none())
            {
                *place = None;
            }
        }
    }

    /// The output of this frame before the masters, for Record (A 126): the bytes of the
    /// universes after the offers, and the intensity of each light that no dimmer carries,
    /// once for each light: the colour channels of a light come one after the other.
    fn before_masters(&self) {
        let count = usize::from(self.universes.count());
        let channels = &self.channels;
        let mut last = None;
        let lights = self
            .table
            .dimmed()
            .iter()
            .map(|dimmed| dimmed.light)
            .filter(|light| last.replace(*light) != Some(*light));
        let given = |slot: &usize| self.state.take_level(*slot).is_some();
        let modifiers = (0..MODIFIERS).filter(given).map(Held::Modifier);
        let stacks = self.sounded.take.iter().copied();
        self.shared
            .before_masters
            .write_take(modifiers.chain(stacks), self.state.hands().values_gone());
        self.shared.before_masters.write(
            (
                self.mixed.get(..count).unwrap_or_default(),
                channels.direct(),
            ),
            lights.map(|light| (light, channels.intensity(light))),
        );
    }

    /// The frame: each sounding play and grab offers its words on its fields through the
    /// field table, one mixer decides each channel, raw holds and modifiers follow. A
    /// playing play samples now, a kept one at its frozen moment. The programmer offers the
    /// intensity of each light that no dimmer carries first, so it dims the colour of a play as a
    /// dimmer does. Each script adds its picture to the words of its own play, and the Mixer compares
    /// the plays with their pictures. After the plays, each movement FX moves the values that they
    /// gave (M11), and this intensity scales the colour; the grabs offer their other values after
    /// that. The values after the offers of the plays, with no picture of a script, stay for the next
    /// Go or Back (A 55), and the values after all offers for the next grab with a Fade (A 64).
    ///
    /// While the Playhead of a song whose show gives light runs, it gives the time that the Playheads
    /// took in the frame: the sample of the show of each such song at its own (SONG-PLAYHEAD-LOAD, A 173).
    fn frame(&mut self) -> Option<Duration> {
        let Self {
            state,
            universes,
            held,
            holds,
            doctor,
            grabs,
            boxes,
            starts,
            leaves,
            raw_leaves,
            plans,
            frozen,
            mixed,
            played,
            framed,
            places,
            lanes,
            pressed,
            unclaimed,
            table,
            channels,
            clock,
            sounded,
            ..
        } = self;
        sounded.clear();
        lanes.begin_frame(places);
        let count = usize::from(universes.count());
        state.loop_hands();
        let song = song_of(state, plans);
        let masters = song.map(|(play, version)| {
            let group = |group: &Text| table.group_master(group);
            (version.plan).master_levels(state.sample_since(&play), state.hands(), group)
        });
        state.set_take_levels(masters.unwrap_or_default());
        let state = &*state;
        let (patch, targets) = table.parts();
        let raw = doctor.over((
            held.get(..count).unwrap_or_default(),
            holds.get(..count).unwrap_or_default(),
        ));
        let runs = |play: &Play| {
            state
                .playhead_of(play)
                .is_some_and(|playhead| playhead.runs())
        };
        let Reading { beat, bpm, .. } = state.clock().reading();
        let desk = FxFrame {
            time: state.now,
            beat,
            count: 0.0,
            bpm,
            sound: state.now,
        };
        // the Playhead of the open song also runs with no show
        let mut work = (state.playhead().runs()).then_some(Duration::ZERO);
        engine_core::frame(state, grabs, raw, patch, channels, |offers| {
            let grab_words = |offers: &mut Offers<'_>, intensities: bool| {
                for (entry, words) in boxes.iter().enumerate() {
                    if let (Some(entry), Some(words)) = (GrabEntry::new(entry), words) {
                        let fade_in = grabs
                            .get(entry)
                            .and_then(|grab| grab.fading(state.since(grab.begun)));
                        words.offer(targets, |field, word| {
                            if field.is_intensity() != intensities {
                                return;
                            }
                            let fade = fade_in.and_then(|fade_in| {
                                starts.word(entry, field).map(|from| Fade {
                                    from: FadeStart::Output(from),
                                    to_below: false,
                                    fade_in,
                                    fade_out: None,
                                })
                            });
                            offers.grab(entry, field, word, fade);
                        });
                    }
                }
            };
            let dimmerless = !targets.dimmed().is_empty();
            if dimmerless {
                grab_words(offers, true);
            }
            // a fade of a channel value reads the intensity of a light that no dimmer carries, so
            // with a channel value all plays offer these intensities first (PROGRAMMER-CHANNELS)
            let first = (plans.iter().flatten()).any(|version| version.plan.intensities_first());
            let passes: &[Option<bool>] = if dimmerless && first {
                &[Some(true), Some(false)]
            } else {
                &[None]
            };
            // the FX of this frame, in the order of the plays
            let mut running: [Option<Running<'_>>; Cue::FX] = [const { None }; Cue::FX];
            for (pass, &intensities) in passes.iter().enumerate() {
                for play in state.sounding_plays() {
                    let slot = play.play.slot();
                    let mut start = clock.now();
                    let began = runs(&play).then(Instant::now);
                    let side = state.side_of(&play);
                    let open = state.plays_open(&play);
                    let moment = Moment::of(state, &play, frozen.get(slot).copied().flatten());
                    if began.is_some() {
                        let found = clock.now();
                        *sounded.playhead.get_or_insert_default() += found.saturating_sub(start);
                        start = found;
                    }
                    if let (Some(moment), Some(Some(version)), Some(pressed)) =
                        (moment, plans.get(slot), pressed.get(slot))
                    {
                        // the play itself, or each part of the show of a song
                        for sounding in version
                            .plan
                            .sounding_with(moment.since, state.hands_of(&play))
                        {
                            let entry = entry_of((slot, side), sounding.part);
                            offers.rank(entry, sounding.rank);
                            if intensities != Some(true) {
                                sounded.cue_stack(entry, sounding.plan.stack());
                                if open {
                                    sounded.part(&sounding);
                                }
                            }
                            let sounding = moment.sounding(&play, sounding);
                            let own = Own::of(&play, pressed, &sounding);
                            let Sounding {
                                since,
                                at_once,
                                fade_out,
                                ..
                            } = sounding;
                            // a picture comes before the words of its play
                            if pass == 0 {
                                let fx = (&mut *places, &mut *lanes);
                                run_fx(desk, ((slot, side), &sounding, &own), fx, &mut running);
                            }
                            join_layers(
                                &mut running,
                                entry,
                                (targets, lanes),
                                || clock.now(),
                                |field, by| {
                                    if intensities.is_none_or(|only| only == field.is_intensity()) {
                                        offers.picture(entry, field, by);
                                    }
                                },
                            );
                            sounding.plan.offer(
                                (since, at_once),
                                (own.active, own.pressed, &mut unclaimed[..]),
                                targets,
                                |field, word, fade| {
                                    if intensities.is_none_or(|only| only == field.is_intensity()) {
                                        let fade = Fade { fade_out, ..fade };
                                        offers.item(entry, field, word, fade, own.level);
                                    }
                                },
                            );
                            if intensities != Some(true) {
                                sounding.plan.offer_channels(
                                    (since, at_once),
                                    (own.active, own.pressed, targets),
                                    |at, value, fade| {
                                        let fade = Fade { fade_out, ..fade };
                                        offers.channel(entry, at, value, fade, own.level);
                                    },
                                );
                            }
                        }
                        sounded.took(slot, clock.now().saturating_sub(start));
                    }
                    if let Some(began) = began {
                        *work.get_or_insert(Duration::ZERO) += began.elapsed();
                    }
                }
            }
            places.end_frame();
            // the values of the plays before the intensity scales the colour (A 55): the
            // rows of the universes, then the rows of the intensities. A script runs on while its
            // cue fades out after a Go, so its picture is not in them: the light goes from the word
            // below it, and the picture adds its own part.
            let after = offers.values_below_pictures();
            for (row, value) in played.iter_mut().zip(after).take(count) {
                *row = *value;
            }
            let lights = usize::from(MAX_UNIVERSES);
            for (row, value) in played.iter_mut().zip(after).skip(lights) {
                *row = *value;
            }
            let mut start = clock.now();
            for fx in running.iter().flatten() {
                (fx.fx).offer(
                    fx.now,
                    targets,
                    (&mut *offers, fx.entry),
                    (fx.level, fx.stays),
                );
                let done = clock.now();
                if let Some(ran) = sounded.fx.get_mut(fx.now.place) {
                    *ran = Some((fx.run(), fx.took + done.saturating_sub(start)));
                }
                start = done;
            }
            for (drew, ran) in lanes.end_frame().into_iter().zip(&mut sounded.fx) {
                if let (Some(drew), Some((_, took))) = (drew, ran) {
                    *took += drew;
                }
            }
            let plays = sounded.plays.iter_mut().zip(offers.sources());
            for (play, source) in plays.take(count * ADDRESSES) {
                *play = *source;
            }
            for light in targets.dimmed().iter().map(|dimmed| dimmed.light) {
                if let Some(play) = sounded.intensities.get_mut(usize::from(light)) {
                    *play = offers.intensity_source(light);
                }
            }
            offers.dim(targets.dimmed());
            grab_words(offers, false);
            // the fields that the programmer let go of fade out to the value below (A 65)
            leaves.offer(offers, state.now, count);
            for (row, value) in mixed.iter_mut().zip(offers.values()).take(count) {
                *row = *value;
            }
            // the raw channels that were let go of fade to it (PROGRAMMER-CHANNELS)
            raw_leaves.offer(offers, state.now, count);
        });
        // a play that is kept or in its Fade out starts no cue
        let plays = || state.sounding_plays().filter(|play| play.state.plays());
        let next = plays().filter_map(|play| {
            let moment = Moment::of(state, &play, None)?;
            let slot = play.play.slot();
            let version = plans.get(slot)?.as_ref()?;
            let next = (version.plan).fx_next(&play.active, moment.since, state.hands_of(&play));
            Some(next.map(move |(place, sounding, fx)| {
                let frame = frame_of(desk, &sounding);
                let count = fx.count(moment.sounding(&play, sounding).moving);
                let of = ScriptOf::new(fx_entry_of(slot, sounding.fx_of), fx.item);
                (place, of, fx, FxFrame { count, ..frame })
            }))
        });
        lanes.wait(next.flatten(), desk, |stack| {
            plays().any(|play| play.stack() == Some(stack))
        });
        *framed = state.now;
        work
    }
}
