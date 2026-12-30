//! The light of 1 frame: 1 calculation for the stage and for each preview. It has no clock, no thread
//! and no file. The caller says the time in [`Live::state`], draws the pictures of the scripts
//! ([`Scripts`]) and reads its own clock ([`Measure`]).

use crate::{FxDrawing, Layers, LeafFx, Pictures, Placed, Plan, Pressed, Sounding, WORK_LIMIT};
use alloc::boxed::Box;
use alloc::sync::Arc;
use alloc::vec;
use alloc::vec::Vec;
use core::array;
use core::cmp::Reverse;
use core::iter;
use core::time::Duration;
use engine_core::record::{SOUNDS, Sound};
use engine_core::{
    ADDRESSES, ActiveCues, AtPress, CHANNELS, ChannelSet, Channels, Fade, FadeStart, Field, FxCue,
    FxItem, FxLoad, FxNow, FxPlaces, FxRank, GRABS, GrabEntry, GrabStarts, Grabs, Held, InFade,
    Leaves, Levels, MAX_LIGHTS, MAX_UNIVERSES, Offers, PLAYS, Play, PlayId, Priority, Progress,
    ROWS, Reading, Side, Since, SongPlace, SourceTag, State, Stop, Text, Universes,
};
use rig::{FieldPlan, Targets, Words};

/// The cue stacks and the values that a take has in one frame at most: each visits a light or more,
/// and a play books its frame twice ([`crate::play_work`]).
pub const TAKE: usize = WORK_LIMIT / 2;

/// The cues that can ask for places for their FX in one frame.
const NEEDS: usize = 4 * SOUNDS;

/// The frame `live` at its time ([`State::now`]), into `out`. Each sounding play and grab offers its
/// words on its fields through the field table, one mixer decides each channel, the raw channels
/// `raw` and the modifiers follow. A playing play samples now, a kept one at its frozen moment. The
/// programmer offers the intensity of each light that no dimmer carries first, so it dims the colour
/// of a play as a dimmer does. Each script adds its picture to the words of its own play, and the
/// Mixer compares the plays with their pictures. After the plays, each movement FX moves the values
/// that they gave (M11), and this intensity scales the colour; the grabs offer their other values
/// after that. The values after the offers of the plays, with no picture of a script, stay for the
/// next Go or Back (A 55), and the values after all offers for the next grab with a Fade (A 64).
/// Allocates nothing.
pub fn light(
    plans: &Plans,
    live: &mut Live,
    raw: (&[Levels], &[ChannelSet]),
    (scripts, measure): (&mut impl Scripts, &mut impl Measure),
    out: &mut Frame,
) {
    let Live {
        state,
        frozen,
        places,
        needs,
        pressed,
        unclaimed,
        mixed,
        played,
        grabs,
        boxes,
        starts,
        leaves,
        raw_leaves,
    } = live;
    let Frame {
        channels,
        plays: sources,
        intensities: sources_of_lights,
        sounds,
        take,
        fx: runs,
        no_place,
        fx_load,
    } = out;
    sounds.clear();
    take.clear();
    *runs = [None; FxPlaces::MOST];
    let count = usize::from(plans.universes.count());
    state.loop_hands();
    let masters = song_of(state, plans).map(|(play, plan)| {
        let group = |group: &Text| plans.table.group_master(group);
        plan.master_levels(state.sample_since(&play), state.hands(), group)
    });
    state.set_take_levels(masters.unwrap_or_default());
    let state = &*state;
    let (patch, targets) = plans.table.parts();
    let desk = desk_of(state);
    let sources_of_fx = (&frozen[..], &pressed[..]);
    share_places(plans, state, sources_of_fx, (places, needs), measure);
    *no_place = [false; PLAYS];
    *fx_load = FxLoad {
        used: places.used(),
        waiting: 0,
    };
    for (rank, cue) in needs.iter().filter(|(_, cue)| !places.has(cue)) {
        fx_load.waiting += cue.count;
        if let Some(play) = no_place.get_mut(SongPlace::slot_of_fx(cue.entry)) {
            *play |= !rank.leaves;
        }
    }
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
        let first = (plans.plays.iter().flatten()).any(|version| version.plan.intensities_first());
        let passes: &[Option<bool>] = if dimmerless && first {
            &[Some(true), Some(false)]
        } else {
            &[None]
        };
        // the FX of this frame, in the order of the plays
        let mut running: [Option<Running<'_>>; FxPlaces::MOST] = [const { None }; FxPlaces::MOST];
        for (pass, &intensities) in passes.iter().enumerate() {
            for play in state.sounding_plays() {
                let slot = play.play.slot();
                let side = state.side_of(&play);
                let open = state.plays_led(&play);
                let playhead = state
                    .playhead_of(&play)
                    .is_some_and(|playhead| playhead.runs());
                measure.begins(Work::Play { slot, playhead });
                let moment = Moment::of(state, &play, frozen.get(slot).copied().flatten());
                measure.ends(Work::Place { playhead });
                if let (Some(moment), Some(plan), Some(pressed)) =
                    (moment, plans.of(slot), pressed.get(slot))
                {
                    // the play itself, or each part of the show of a song
                    for sounding in plan.sounding_with(moment.since, state.hands_of(&play)) {
                        let entry = entry_of((slot, side), sounding.part);
                        offers.rank(entry, sounding.rank);
                        if intensities != Some(true) {
                            gave(sounds, entry, sounding.plan.stack());
                            if open {
                                take_holds(take, &sounding);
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
                            let of = ((slot, side), &sounding, &own);
                            run_fx(desk, of, (&mut *places, &mut *scripts), &mut running);
                        }
                        join_layers(
                            &running,
                            entry,
                            (targets, &*scripts, &mut *measure),
                            |field, by| {
                                if intensities.is_none_or(|only| only == field.is_intensity()) {
                                    offers.picture(entry, field, by);
                                }
                            },
                        );
                        let placed = Placed::In(places, fx_entry_of(slot, sounding.fx_of));
                        sounding.plan.offer_placed(
                            (since, at_once),
                            (own.active, own.pressed, &mut unclaimed[..]),
                            (targets, placed),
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
                                (own.active, own.pressed),
                                (targets, placed),
                                |at, value, fade| {
                                    let fade = Fade { fade_out, ..fade };
                                    offers.channel(entry, at, value, fade, own.level);
                                },
                            );
                        }
                    }
                }
                measure.ends(Work::Play { slot, playhead });
            }
        }
        // the values of the plays before the intensity scales the colour (A 55): the
        // rows of the universes, then the rows of the intensities. A script runs on while its
        // cue fades out after a Go, so its picture is not in them: the light goes from the word
        // below it, and the picture adds its own part.
        let after = offers.values_below_pictures();
        let lights = usize::from(MAX_UNIVERSES);
        for (row, value) in played.iter_mut().zip(after).take(count) {
            *row = *value;
        }
        for (row, value) in played.iter_mut().zip(after).skip(lights) {
            *row = *value;
        }
        for fx in running.iter().flatten() {
            measure.begins(Work::Fx(fx.bit()));
            let (gives, stays) = ((&mut *offers, fx.entry), (fx.level, fx.stays));
            fx.fx.offer(fx.now, targets, gives, stays);
            measure.ends(Work::Fx(fx.bit()));
            if let Some(run) = runs.get_mut(fx.now.place) {
                *run = Some(fx.run());
            }
        }
        for (play, source) in (sources.iter_mut().zip(offers.sources())).take(count * ADDRESSES) {
            *play = *source;
        }
        for light in targets.dimmed().iter().map(|dimmed| dimmed.light) {
            if let Some(play) = sources_of_lights.get_mut(usize::from(light)) {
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
}

/// Runs the FX of the frame `live` as [`light`] does, with no light: each cue gets the places for its FX, and
/// each script is asked for its frame.
pub fn run_all_fx(plans: &Plans, live: &mut Live, scripts: &mut impl Scripts) {
    let Live {
        state,
        frozen,
        places,
        needs,
        pressed,
        ..
    } = live;
    let state = &*state;
    let desk = desk_of(state);
    let presses = (&frozen[..], &pressed[..]);
    share_places(plans, state, presses, (places, needs), &mut ());
    for play in state.sounding_plays() {
        let slot = play.play.slot();
        let side = state.side_of(&play);
        let moment = Moment::of(state, &play, frozen.get(slot).copied().flatten());
        if let (Some(moment), Some(plan), Some(pressed)) =
            (moment, plans.of(slot), pressed.get(slot))
        {
            for sounding in plan.sounding_with(moment.since, state.hands_of(&play)) {
                let sounding = moment.sounding(&play, sounding);
                let own = Own::of(&play, pressed, &sounding);
                let of = ((slot, side), &sounding, &own);
                run_fx(desk, of, (&mut *places, &mut *scripts), &mut []);
            }
        }
    }
}

/// Gives the places of the FX to the cues that `state` shows in this frame ([`FxPlaces::share`]), and
/// writes these cues into `needs`.
fn share_places(
    plans: &Plans,
    state: &State,
    (frozen, pressed): (&[Option<Since>], &[AtPress]),
    (places, needs): (&mut FxPlaces, &mut Vec<(FxRank, FxCue)>),
    measure: &mut impl Measure,
) {
    needs.clear();
    for play in state.sounding_plays() {
        let slot = play.play.slot();
        let playhead = false;
        measure.begins(Work::Play { slot, playhead });
        let moment = Moment::of(state, &play, frozen.get(slot).copied().flatten());
        if let (Some(moment), Some(plan), Some(pressed)) =
            (moment, plans.of(slot), pressed.get(slot))
        {
            for sounding in plan.sounding_with(moment.since, state.hands_of(&play)) {
                let sounding = moment.sounding(&play, sounding);
                let own = Own::of(&play, pressed, &sounding);
                let since = Reverse(sounding.on_for());
                sounding.plan.fx_needs(
                    (&mut *places, fx_entry_of(slot, sounding.fx_of)),
                    (sounding.since, sounding.at_once),
                    (&own.active, own.pressed),
                    |cue, leaves| {
                        if needs.len() < NEEDS {
                            let order = play.order;
                            let rank = FxRank {
                                leaves,
                                order,
                                since,
                            };
                            needs.push((rank, cue));
                        }
                    },
                );
            }
        }
        measure.ends(Work::Play { slot, playhead });
    }
    places.share(needs);
}

/// The FX with a script that can start next in the plays of `live`, each with its place among them
/// and the frame of its first picture: first those of the cues that wait for places for their FX, in
/// the order in which they get them. A play that is kept or in its Fade out starts no other cue.
pub fn scripts_next<'a>(
    plans: &'a Plans,
    live: &'a Live,
) -> impl Iterator<Item = (usize, ScriptOf, &'a LeafFx, FxFrame)> {
    let state = &live.state;
    let desk = desk_of(state);
    let script = move |(moment, play, slot): (&Moment, &Play, usize), sounding, fx: &LeafFx| {
        let frame = frame_of(desk, &sounding);
        let of = ScriptOf::new(fx_entry_of(slot, sounding.fx_of), fx.item);
        let count = fx.count(moment.sounding(play, sounding).moving);
        (of, FxFrame { count, ..frame })
    };
    let needs = live.needs.iter().enumerate();
    let waiting = needs.filter(|(_, (_, cue))| !live.places.has(cue));
    let waiting = waiting.filter_map(move |(turn, (_, cue))| {
        let slot = SongPlace::slot_of_fx(cue.entry);
        let play = state.play_at(slot)?;
        let moment = Moment::of(state, &play, live.frozen.get(slot).copied().flatten())?;
        let mut parts = (plans.of(slot)?).sounding_with(moment.since, state.hands_of(&play));
        let sounding = parts.find(|part| fx_entry_of(slot, part.fx_of) == cue.entry)?;
        let scripts = sounding.plan.scripts_of(cue);
        Some(scripts.map(move |fx| {
            let (of, frame) = script((&moment, &play, slot), sounding, fx);
            (turn, of, fx, frame)
        }))
    });
    let plays = state.sounding_plays().filter(|play| play.state.plays());
    let next = plays.filter_map(move |play| {
        let moment = Moment::of(state, &play, None)?;
        let slot = play.play.slot();
        let next = (plans.of(slot)?).fx_next(&play.active, moment.since, state.hands_of(&play));
        Some(next.map(move |(place, sounding, fx)| {
            let (of, frame) = script((&moment, &play, slot), sounding, fx);
            (live.needs.len() + place, of, fx, frame)
        }))
    });
    waiting.flatten().chain(next.flatten())
}

/// What each script of the desk gets in this frame, before the FX counts at its own speed.
pub fn desk_of(state: &State) -> FxFrame {
    let Reading { beat, bpm, .. } = state.clock().reading();
    FxFrame {
        time: state.now,
        beat,
        count: 0.0,
        bpm,
        sound: state.now,
    }
}

/// What the show gives a frame. It changes only when the show does.
pub struct Plans {
    pub universes: Universes,
    /// The patch's field table: each light index to its fields, every frame.
    pub table: FieldPlan,
    /// Each play's plan, by slot, beside `State::plays`.
    pub plays: [Option<Version>; PLAYS],
}

impl Plans {
    pub fn new(universes: Universes) -> Self {
        Self {
            universes,
            table: FieldPlan::default(),
            plays: array::from_fn(|_| None),
        }
    }

    /// The plan of the play in `slot`.
    fn of(&self, slot: usize) -> Option<&Plan> {
        Some(&*self.plays.get(slot)?.as_ref()?.plan)
    }

    /// What `play` does in the frame `state` with no press. The stage and each preview ask it before the
    /// light of each frame.
    pub fn next_of(&self, state: &State, play: &Play) -> Option<Next> {
        if let Some(fade) = play.state.fade() {
            return (state.since(fade.since) >= fade.time).then_some(Next::Ends);
        }
        let plan = self.of(play.play.slot()).filter(|_| play.state.plays())?;
        let since = state.sample_since(play);
        let stop = (plan.ended(&play.active, since))
            .and_then(|time| play.state.stop(play.play, state.rules, time));
        stop.map(Next::Stops).or_else(|| {
            let starts = plan.cue_starts(play.active, since)?;
            (starts != play.active.starts).then_some(Next::Starts(ActiveCues {
                starts,
                ..play.active
            }))
        })
    }
}

/// The plan of a play. The number of the command that sent it names the precise plan that supplied a
/// frozen sample.
#[derive(Clone)]
pub struct Version {
    pub play: PlayId,
    pub sent: u64,
    pub plan: Arc<Plan>,
}

/// What a play does in a frame with no press ([`Plans::next_of`]).
pub enum Next {
    /// Its Fade out is over.
    Ends,
    /// Its round is done: a cue stack with the order One time stops as Stop stops it (A 52).
    Stops(Stop),
    /// It shows other cues than in the last frame. They keep the time and the beats of their start
    /// ([`ActiveCues::starts`]).
    Starts(ActiveCues),
}

/// All that a frame reads and changes. The stage has 1, and each preview has 1 of its own.
pub struct Live {
    /// The plays, the levels, the hands and the time of the frame.
    pub state: State,
    /// The time and the beats since the start of each kept play when it froze, by slot: sampled
    /// there every frame.
    pub frozen: [Option<Since>; PLAYS],
    /// The FX that run.
    pub places: FxPlaces,
    /// The cues with FX of the last frame, in the order in which they get places for them. It never
    /// grows past its first size.
    pub needs: Vec<(FxRank, FxCue)>,
    /// The output at the last Go or Back of each play, by slot, or at the last change of the cue
    /// that it shows: its cue fades from there (A 55).
    pub pressed: Box<[AtPress]>,
    /// Room for the channels that a play had control of at its last Go or Back and that it
    /// did not offer yet in this sample.
    pub unclaimed: Box<[ChannelSet; ROWS]>,
    /// The value of each channel in the last frame after the offers, before limits, raw holds
    /// and modifiers, one row for each universe.
    pub mixed: Box<[Levels; MAX_UNIVERSES as usize]>,
    /// The value of each channel and each intensity of a light that no dimmer carries in
    /// the last frame after the offers of the plays, before the intensity scales the colour,
    /// one row for each of [`ROWS`]: a Go or Back fades from there.
    pub played: Box<[Levels; ROWS]>,
    /// The direct grabs, by entry, beside the words each offers.
    pub grabs: Box<Grabs>,
    pub boxes: Box<[Option<Arc<Words>>]>,
    /// The output at the start of each grab with a Fade: its fade channels fade from there
    /// (A 64).
    pub starts: Box<GrabStarts>,
    /// The fields that the programmer let go of with a Fade: they fade from the output to the
    /// value below (A 65).
    pub leaves: Box<Leaves>,
    /// The raw channels that let go with a Fade: they fade from the held value to the value
    /// below (PROGRAMMER-CHANNELS).
    pub raw_leaves: Box<Leaves>,
}

impl Live {
    /// Nothing plays, and the Programmer is empty.
    pub fn new(priority: Priority) -> Self {
        Self {
            state: State::new(priority),
            frozen: [None; PLAYS],
            places: FxPlaces::FREE,
            needs: Vec::with_capacity(NEEDS),
            pressed: vec![AtPress::NONE; PLAYS].into_boxed_slice(),
            unclaimed: Box::new([ChannelSet::NONE; ROWS]),
            mixed: Box::new([Levels::ZERO; MAX_UNIVERSES as usize]),
            played: Box::new([Levels::ZERO; ROWS]),
            grabs: Box::new(Grabs::NONE),
            boxes: iter::repeat_with(|| None).take(GRABS).collect(),
            starts: starts(),
            leaves: leaves(),
            raw_leaves: leaves(),
        }
    }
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

/// What a frame gives.
pub struct Frame {
    /// Every channel, 8 bytes each: the bytes, and who set each one.
    pub channels: Box<Channels>,
    /// The play that each channel has while the programmer does not hold it.
    pub plays: Box<[SourceTag; CHANNELS]>,
    /// The same for the intensity of each light that no dimmer carries, by the index of the light.
    pub intensities: Box<[SourceTag; MAX_LIGHTS as usize]>,
    /// Each cue stack, also those of the shows of the songs. It never grows past [`SOUNDS`].
    pub sounds: Vec<Sound>,
    /// Each cue stack that the take of the song that plays has on, and each part of the values that it holds
    /// in the programmer. It never grows past [`TAKE`].
    pub take: Vec<Held>,
    /// The run of each FX, by its place.
    pub fx: [Option<FxRun>; FxPlaces::MOST],
    /// For each play, by slot: whether a cue that it shows has no place for its FX.
    pub no_place: [bool; PLAYS],
    pub fx_load: FxLoad,
}

impl Frame {
    pub fn new(channels: Box<Channels>) -> Self {
        Self {
            channels,
            plays: Box::new([SourceTag::REST; CHANNELS]),
            intensities: Box::new([SourceTag::REST; MAX_LIGHTS as usize]),
            sounds: Vec::with_capacity(SOUNDS),
            take: Vec::with_capacity(TAKE),
            fx: [None; FxPlaces::MOST],
            no_place: [false; PLAYS],
            fx_load: FxLoad::default(),
        }
    }

    /// The channels follow the field table `new` in place of `old`. The dimmers and the intensities of
    /// the lights that no dimmer carries take the highest offer among equals.
    pub fn follow(&mut self, old: &FieldPlan, new: &FieldPlan) {
        self.channels.configure(old.configured(), new.configured());
        self.channels.scaled(old.dimmed(), new.dimmed());
        let dimmers = new.dimmers().iter().copied();
        self.channels.highest(dimmers.chain(new.intensities()));
    }
}

/// The number of a run of an FX, and the file of its script: the load of an FX is that of one of
/// these.
pub type FxRun = (u64, Option<Text>);

/// A frame of a script.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FxFrame {
    /// The engine time.
    pub time: Duration,
    /// The beat grid: a whole number is a beat, a multiple of 4 is a bar.
    pub beat: f64,
    /// The beats that the FX counted at its own speed.
    pub count: f64,
    /// The tempo of the desk.
    pub bpm: f64,
    /// The engine time up to which the script hears the sound: that of the frame which shows the
    /// picture.
    pub sound: Duration,
}

/// The scripts of the FX of a frame. Each answer is at once: a script that needs longer shows the
/// picture that it had.
pub trait Scripts {
    /// The FX `of` runs at the place and with the run `at`, and shows `frame` of `drawing`.
    fn ask(&mut self, at: (usize, u64), of: ScriptOf, drawing: &Arc<FxDrawing>, frame: FxFrame);
    /// The newest picture of the FX at `place`: red, green and blue of each cell, row by row. Empty
    /// while it has none.
    fn shown(&self, place: usize) -> &[[u8; 3]];
}

/// A part of the work of a frame. `playhead` says that the Playhead of the song of the play runs.
#[derive(Clone, Copy)]
pub enum Work {
    /// Finds the moment that a play shows. It is the first part of the work of the play.
    Place { playhead: bool },
    /// The play in this slot.
    Play { slot: usize, playhead: bool },
    /// The FX at these places, 1 bit for each: they share the work.
    Fx(u32),
}

const _: () = assert!(FxPlaces::MOST <= u32::BITS as usize);

/// Where the caller reads its clock. The calculation gets no answer from it, so no light depends on
/// the time that a frame takes.
pub trait Measure {
    fn begins(&mut self, work: Work);
    fn ends(&mut self, work: Work);
}

impl Measure for () {
    fn begins(&mut self, _: Work) {}
    fn ends(&mut self, _: Work) {}
}

/// An FX with a script. The FX of a cue stack is the same one in each play, so the script that waits
/// for it serves the play that starts it first. A cue of a song has no cue stack and its FX have the
/// names of those of each other cue of a song, so there the entry of its part is a part of the name.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct ScriptOf {
    item: FxItem,
    entry: Option<usize>,
}

impl ScriptOf {
    /// The FX `item` that runs with the entry `entry` ([`FxPlaces::run`]).
    pub fn new(entry: usize, item: FxItem) -> Self {
        Self {
            item,
            entry: item.stack.is_none().then_some(entry),
        }
    }

    /// The FX `item` of a cue stack.
    pub const fn of_a_stack(item: FxItem) -> Self {
        Self { item, entry: None }
    }

    pub const fn item(&self) -> FxItem {
        self.item
    }

    /// Whether 2 songs can have it, each with another picture.
    pub const fn is_of_a_song(&self) -> bool {
        self.entry.is_some()
    }
}

/// The show of the song that has the take ([`State::plays_led`]), while it gives light, with its plan.
fn song_of<'a>(state: &State, plans: &'a Plans) -> Option<(Play, &'a Plan)> {
    let song = (state.sounding_plays()).find(|play| state.plays_led(play))?;
    Some((song, plans.of(song.play.slot())?))
}

/// The moment at which a play samples in a frame: the time and the beats since its start, which
/// stay at its stop in the Fade out, the same as they go on (`moving`), and its Fade out.
#[derive(Clone, Copy)]
pub struct Moment {
    pub since: Since,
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
    pub fn of(state: &State, play: &Play, frozen: Option<Since>) -> Option<Self> {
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
/// frame in `places`, and gives it a free place in `running`. A script gets the frame `desk`.
fn run_fx<'a>(
    desk: FxFrame,
    (of, sounding, own): ((usize, Side), &Sounding<'a>, &Own<'a>),
    (places, scripts): (&mut FxPlaces, &mut impl Scripts),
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
                scripts.ask(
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
                });
            }
        },
    );
}

/// An FX in a frame: the entry of its play, the level of its item, and the part of it that the Fade
/// out of the play leaves.
struct Running<'a> {
    fx: &'a LeafFx,
    now: FxNow,
    entry: usize,
    level: u8,
    stays: f64,
}

impl<'a> Running<'a> {
    /// The layers of its cue, which the picture of its script joins.
    fn layers(&self) -> Option<&'a Arc<Layers>> {
        Some(&self.fx.drawing()?.layers)
    }

    /// Its place, as 1 bit.
    fn bit(&self) -> u32 {
        1 << self.now.place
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
) -> [Option<&'a Arc<Layers>>; FxPlaces::MOST] {
    let mut all: [Option<&Arc<Layers>>; FxPlaces::MOST] = [None; FxPlaces::MOST];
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
/// scripts of `running`: `emit` takes what they add to each field. The scripts of a cue share the
/// work.
fn join_layers(
    running: &[Option<Running<'_>>],
    entry: usize,
    (targets, scripts, measure): (Targets<'_>, &impl Scripts, &mut impl Measure),
    mut emit: impl FnMut(Field, InFade<i32>),
) {
    for layers in layers_of(running, entry).into_iter().flatten() {
        let mut pictures: Pictures<'_> = Default::default();
        let joins = |fx: &Running<'_>| {
            fx.entry == entry && fx.layers().is_some_and(|of| Arc::ptr_eq(of, layers))
        };
        let work =
            (running.iter().flatten().filter(|fx| joins(fx))).fold(0, |all, fx| all | fx.bit());
        measure.begins(Work::Fx(work));
        for fx in running.iter().flatten().filter(|fx| joins(fx)) {
            if let Some(part) = pictures.get_mut(fx.fx.item.at) {
                let cells = scripts.shown(fx.now.place);
                let part_of = InFade {
                    now: fx.now.part * fx.stays,
                    to: fx.now.to,
                };
                *part = (cells, part_of);
            }
        }
        layers.offsets(&pictures, targets, &mut emit);
        measure.ends(Work::Fx(work));
    }
}

/// The cue stack `stack` gave values from the entry `entry` of the source table. `None` is for the
/// cues of a song: their entry says it.
fn gave(sounds: &mut Vec<Sound>, entry: usize, stack: Option<u16>) {
    if let (Ok(entry), Some(stack)) = (u16::try_from(entry), stack)
        && sounds.len() < SOUNDS
    {
        sounds.push(Sound { entry, stack });
    }
}

/// What `sounding` holds of the take of the song that plays. A cue stack in its Fade out is not on.
fn take_holds(take: &mut Vec<Held>, sounding: &Sounding<'_>) {
    let held = match (sounding.values, sounding.own, sounding.fade_out) {
        (Some(name), ..) => Some(Held::Values(name)),
        (_, Some(_), None) => sounding.plan.stack().map(Held::Stack),
        _ => None,
    };
    if take.len() < TAKE {
        take.extend(held);
    }
}
