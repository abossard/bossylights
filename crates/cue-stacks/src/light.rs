//! The light of 1 frame: 1 calculation for the stage and for each preview. It has no clock, no thread
//! and no file. The caller says the time in [`Live::state`], draws the pictures of the scripts
//! ([`Scripts`]) and reads its own clock ([`Measure`]).

use crate::turns::{CueOf, Presses, Thing, Trees};
use crate::{FxDrawing, LeafFx, Plan, Pressed, ProgrammerFx, Sounding, Turns};
use alloc::collections::BTreeMap;
use alloc::collections::BTreeSet;
use alloc::sync::Arc;
use alloc::vec;
use alloc::vec::Vec;
use core::cell::Cell;
use core::iter;
use core::ops::Range;
use core::time::Duration;
use engine_core::record::Sound;
use engine_core::{
    ADDRESSES, ActiveCues, Aside, AtPress, ChannelSet, Channels, Covers, Fade, FadeStart, Field,
    FxFade, FxItem, FxNow, FxPlaces, GrabEntry, GrabStarts, Grabs, Held, InFade, Leaves, Levels,
    Offers, PROGRAMMER_FX, Pages, Play, PlayId, PlayPlace, Playhead, Priority, Progress, Ranks,
    RawHolds, Reading, Rows, Scratch, Side, Since, SongPlace, SourceTag, State, Stop, Text,
    TimeUnit,
};
use rig::{FieldPlan, Targets, Turned, Words};

/// The frame `live` at its time ([`State::now`]), into `out`. Each sounding play and grab offers its
/// words on its fields through the field table, one mixer decides each channel, the raw channels
/// `raw` and the modifiers follow. A playing play samples now, a kept one at its frozen moment. The
/// programmer offers the intensity of each light that no dimmer carries first, so it dims the colour
/// of a play as a dimmer does. Each script adds its picture to the words of its own play, and the
/// Mixer compares the plays with their pictures. After the plays, each movement FX moves the values
/// that they gave (M11), and this intensity scales the colour; the grabs offer their other values
/// after that. The FX of the programmer come before this intensity too, and win over the values of the
/// programmer. The values after the offers of the plays, with no picture of a script, stay for the
/// next Go or Back (A 55), and the values after all offers for the next grab with a Fade (A 64).
/// On a field where a play above has a whole value, the plays of the cue stacks below it are not calculated.
/// Allocates nothing.
pub fn light(
    plans: &Plans,
    live: &mut Live,
    raw: &RawHolds,
    (scripts, measure): (&mut impl Scripts, &mut impl Measure),
    out: &mut Frame,
) {
    let Live {
        state,
        frozen,
        places,
        wheels,
        pressed,
        unclaimed,
        turns,
        before,
        mixed,
        played,
        grabs,
        boxes,
        starts,
        leaves,
        raw_leaves,
        scratch,
        order,
        covers,
        ..
    } = live;
    let Frame {
        channels,
        plays: sources,
        sounds,
        take,
        fx: running,
    } = out;
    sounds.clear();
    take.clear();
    running.clear();
    state.loop_hands();
    let song = song_of(state, plans);
    state.set_take_levels(|state, levels| {
        if let Some((play, plan)) = song {
            let group = |group: &Text| plans.table.group_master(group);
            plan.master_levels(state.sample_since(&play), state.hands(), group, levels);
        }
    });
    let state = &*state;
    state.sort_sounding(order);
    let (patch, targets) = plans.table.parts();
    let desk = desk_of(state);
    let programmer = plans.programmer.as_deref();
    let none = BTreeSet::new();
    let no_fx = programmer.map_or(&none, |own| &own.no_fx);
    let plays = || (1..).zip(order.iter().filter_map(|place| state.play_at(place.slot())));
    covers.clear();
    for (place, play) in plays() {
        let slot = play.play.slot();
        if let Some(moment) = Moment::of(state, play, frozen.get(slot).copied().flatten())
            && moment.fade_out.is_none()
            && let Some(plan) = plans.of(slot)
        {
            let stays = play.level == u8::MAX && !plan.fx_have_intensity();
            plan.whole(
                moment.since,
                &play.active,
                (targets, no_fx),
                |field, word| {
                    if channels.is_covered_by(field, stays.then_some(word)) {
                        covers.cover(place, field);
                    }
                },
            );
        }
    }
    let covers = &*covers;
    engine_core::frame(state, grabs, raw, patch, (channels, scratch), |offers| {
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
        for (pass, &intensities) in passes.iter().enumerate() {
            // the FX before this one belong to the plays before it
            let mut at = 0;
            for (place, play) in plays() {
                let slot = play.play.slot();
                let side = state.side_of(play);
                let open = state.plays_led(play);
                let playhead = state
                    .playhead_of(play)
                    .is_some_and(|playhead| playhead.runs());
                measure.begins(Work::Play { slot, playhead });
                let moment = Moment::of(state, play, frozen.get(slot).copied().flatten());
                measure.ends(Work::Place { playhead });
                if let (Some(moment), Some(plan), Some(pressed)) =
                    (moment, plans.of(slot), pressed.get(slot))
                {
                    // the play itself, or each part of the show of a song
                    for sounding in plan.sounding_with(moment.since, state.parts_of(play)) {
                        let entry = entry_of((slot, side), sounding.part);
                        // each part of a song offers, because the first one says which show is the lower one
                        let is_stack = sounding.part.is_none();
                        let hidden = |field| is_stack && covers.hides(place, field);
                        offers.rank(entry, sounding.rank);
                        if intensities != Some(true) {
                            gave(sounds, entry, sounding.plan.stack());
                            if open {
                                take_holds(take, &sounding);
                            }
                        }
                        let sounding = moment.sounding(play, sounding);
                        let own = Own::of(play, pressed, &sounding);
                        let Sounding {
                            since,
                            at_once,
                            fade_out,
                            ..
                        } = sounding;
                        let on = (targets, no_fx);
                        if !is_stack && sounding.plan.fades_from_cues(&own.active, since) {
                            turns.take_below(targets, |intensity| offers.is_lit(intensity));
                        }
                        let presses = (sounding.plan).presses(
                            (since, at_once, Thing::Value),
                            (&own.active, own.pressed),
                            on,
                            before,
                        );
                        let with_parts = presses.is_some() || (is_stack && pressed.has_parts());
                        let moment = (&own.active, since);
                        let trees = sounding.plan.fx_trees_at(moment, with_parts);
                        if let Some(trees) = &trees {
                            turns.take((Thing::Value, own.level), trees, on);
                        }
                        let from = presses.as_ref().map_or(own.pressed, Pressed::Presses);
                        let share = |field: Field, fx: &RunningFx| {
                            let trees = trees.as_ref().map(|trees| (trees, &*turns));
                            let of = (field, Thing::Value);
                            let presses = presses.as_ref().map(|presses| (presses, Some(&*turns)));
                            fx.share(of, trees, || fx.at_press(of, presses, pressed), on)
                        };
                        // a picture comes before the words of its play
                        if pass == 0 {
                            let of = ((slot, side), &sounding, &own);
                            run_fx(desk, of, (&mut *places, &mut *scripts), running);
                        }
                        let rest = running.get(at..).unwrap_or_default();
                        let own_fx =
                            at..at + rest.iter().take_while(|fx| fx.entry == entry).count();
                        at = own_fx.end;
                        join_layers(
                            plans,
                            (running, own_fx),
                            ((targets, no_fx), &*scripts, &mut *measure),
                            (hidden, share),
                            |field, by| {
                                if intensities.is_none_or(|only| only == field.is_intensity()) {
                                    by.offer(offers, entry, field);
                                }
                            },
                        );
                        sounding.plan.offer(
                            (since, at_once),
                            (own.active, from, &mut *unclaimed, &*turns),
                            (targets, no_fx),
                            |field, word, fade| {
                                if intensities.is_none_or(|only| only == field.is_intensity())
                                    && !hidden(field)
                                {
                                    let fade = Fade { fade_out, ..fade };
                                    offers.item(entry, field, word, fade, own.level);
                                }
                            },
                        );
                        if intensities != Some(true) {
                            sounding.plan.offer_channels(
                                (since, at_once),
                                (own.active, from),
                                (targets, no_fx),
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
        offers.copy_values_below_pictures(played);
        let mut at = 0;
        for own in running.chunk_by(|fx, next| fx.entry == next.entry) {
            let on = (targets, no_fx);
            turn_wheels(
                plans,
                own,
                (on, &*scripts),
                (&mut *wheels, desk.time),
                offers,
            );
            // who moves each light, when cue stacks play beside each other
            let beside = own.first().and_then(|fx| {
                let plan = plans
                    .of(fx.slot)
                    .filter(|_| own.iter().any(|fx| fx.moves(plans)))?;
                let play = state.play_at(fx.slot)?;
                let moment = Moment::of(state, play, frozen.get(fx.slot).copied().flatten())?;
                let sounding = (plan.sounding_with(moment.since, state.parts_of(play)))
                    .find(|sounding| sounding.part == fx.part)?;
                let sounding = moment.sounding(play, sounding);
                let at_press = pressed.get(fx.slot)?;
                let own = Own::of(play, at_press, &sounding);
                let Sounding {
                    plan,
                    since,
                    at_once,
                    ..
                } = sounding;
                let with_parts = fx.part.is_none() && at_press.has_parts();
                let trees = plan.fx_trees_at((&own.active, since), with_parts)?;
                let of = (&own.active, own.pressed);
                let presses = plan.presses((since, at_once, Thing::Movement), of, on, before);
                Some((trees, presses, at_press))
            });
            if let Some((trees, ..)) = &beside {
                turns.take((Thing::Movement, u8::MAX), trees, on);
            }
            for fx in own {
                let share = |field| {
                    let Some((trees, presses, pressed)) = &beside else {
                        return 1.0;
                    };
                    let of = (field, Thing::Movement);
                    let presses = presses.as_ref().map(|presses| (presses, None));
                    let part = || fx.at_press(of, presses, pressed);
                    fx.share(of, Some((trees, &*turns)), part, on).now
                };
                offer_movement(plans, (at, fx), (&mut *offers, on), share, &mut *measure);
                at += 1;
            }
        }
        offers.copy_sources(sources);
        let own_fx = running.len();
        if let Some(own) = programmer {
            run_programmer_fx(desk, own, (&mut *places, &mut *scripts), running);
            join_layers(
                plans,
                (running, own_fx..running.len()),
                ((targets, no_fx), &*scripts, &mut *measure),
                (|_| false, |_, _: &RunningFx| InFade::from(1.0)),
                |field, by| by.offer(offers, PROGRAMMER_FX, field),
            );
            own.words
                .offer(targets, |field, word| offers.programmer_fx(field, word));
        }
        places.end_frame();
        offers.dim(targets.dimmed());
        grab_words(offers, false);
        for (at, fx) in running.iter().enumerate().skip(own_fx) {
            let on = (&mut *offers, (targets, no_fx));
            offer_movement(plans, (at, fx), on, |_| 1.0, &mut *measure);
        }
        let own = running.get(own_fx..).unwrap_or_default();
        let on = ((targets, no_fx), &*scripts);
        turn_wheels(plans, own, on, (&mut *wheels, desk.time), offers);
        // the fields that the programmer let go of fade out to the value below (A 65)
        leaves.offer(offers, state.now);
        offers.whiten(targets.whites(), played);
        offers.copy_values(mixed);
        // the raw channels that were let go of fade to it (PROGRAMMER-CHANNELS)
        raw_leaves.offer(offers, state.now);
    });
}

/// A press on Go or Back in the play in `slot`, or a change of its cues: the next cue goes from the output of the last
/// frame, `out`, which came `ago` before now (A 55). Each FX goes from the part that showed on each channel then.
/// Allocates nothing.
pub fn press(plans: &Plans, live: &mut Live, out: &Frame, (slot, ago): (usize, Duration)) {
    let Live {
        state,
        places,
        pressed,
        turns,
        played,
        ..
    } = live;
    let Some(pressed) = pressed.get_mut(slot) else {
        return;
    };
    let none = BTreeSet::new();
    let no_fx = plans.programmer.as_deref().map_or(&none, |own| &own.no_fx);
    let on = (plans.table.targets(), no_fx);
    let cues = || {
        let cues = out.fx.chunk_by(RunningFx::is_beside);
        cues.filter(|cue| cue.iter().all(|fx| fx.slot == slot && fx.part.is_none()))
    };
    // the FX of a cue join to 1 picture, and the first one has its parts
    let pictures = |emit: &mut dyn FnMut(&RunningFx, Field)| {
        for cue in cues() {
            if let (Some(first), Some(layers)) = (
                cue.first(),
                cue.iter().find_map(|fx| fx.of(plans)?.layers()),
            ) {
                layers.each(|light, fields| {
                    let fields = fields.iter().filter_map(|at| on.0.of(light).get(at.place));
                    fields.for_each(|field| emit(first, *field));
                });
            }
        }
    };
    let was_whole = !pressed.has_parts();
    let trees = (state.play_at(slot).zip(plans.of(slot)))
        .filter(|(_, plan)| plan.has_parts())
        .and_then(|(play, plan)| {
            let since = state.sample_since(play).before(TimeUnit::Seconds, ago);
            plan.fx_trees_at((&play.active, since), !was_whole)
                .or_else(|| {
                    let mut ends = false;
                    pictures(&mut |_, field| ends |= out.channels.shows_end(field));
                    ends.then(|| Trees::new(plan, play.active, since))
                })
        });
    pressed.start_parts(trees.is_some(), |place| places.was_pressed(slot, place));
    if let Some(trees) = &trees {
        for thing in [Thing::Value, Thing::Movement] {
            turns.take((thing, u8::MAX), trees, on);
            let mut shows = |fx: &RunningFx, field: Field| {
                let place = fx.now.place;
                let part = || {
                    if was_whole {
                        1.0
                    } else {
                        pressed.part(field, place)
                    }
                };
                let share = fx.share((field, thing), Some((trees, &*turns)), part, on);
                let FxNow { part, to, .. } = fx.now;
                let shown = InFade {
                    now: share.now * part,
                    to: share.to * to,
                };
                let shown = out.channels.shown(field, shown);
                pressed.set_part(field, place, if part > 0.0 { shown / part } else { 0.0 });
            };
            if thing == Thing::Value {
                pictures(&mut shows);
                continue;
            }
            for fx in cues().flatten() {
                if let Some(of) = fx.of(plans).filter(|of| of.layers().is_none()) {
                    of.fields(on.0, |field| shows(fx, field));
                }
            }
        }
    }
    pressed.take(slot, &out.channels, played);
    if let Some((play, plan)) = state.play_at(slot).zip(plans.of(slot)) {
        let since = state.sample_since(play).before(TimeUnit::Seconds, ago);
        plan.opened((&play.active, since), on.0, |field, opens| {
            pressed.set_opened(field, opens);
        });
    }
    places.press(slot);
}

/// Runs the FX of the frame `live` as [`light`] does, with no light: each script is asked for its frame.
pub fn run_all_fx(plans: &Plans, live: &mut Live, scripts: &mut impl Scripts) {
    let Live {
        state,
        frozen,
        places,
        pressed,
        ..
    } = live;
    let state = &*state;
    let desk = desk_of(state);
    let mut running = Vec::new();
    for play in state.sounding_plays() {
        let slot = play.play.slot();
        let side = state.side_of(play);
        let moment = Moment::of(state, play, frozen.get(slot).copied().flatten());
        if let (Some(moment), Some(plan), Some(pressed)) =
            (moment, plans.of(slot), pressed.get(slot))
        {
            for sounding in plan.sounding_with(moment.since, state.parts_of(play)) {
                let sounding = moment.sounding(play, sounding);
                let own = Own::of(play, pressed, &sounding);
                let of = ((slot, side), &sounding, &own);
                run_fx(desk, of, (&mut *places, &mut *scripts), &mut running);
            }
        }
    }
    places.end_frame();
}

/// The FX with a script that can start next in the plays of `live`, each with its place among them
/// and the frame of its first picture. A play that is kept or in its Fade out starts no cue.
pub fn scripts_next<'a>(
    plans: &'a Plans,
    live: &'a Live,
) -> impl Iterator<Item = (usize, ScriptOf, &'a LeafFx, FxFrame)> {
    let state = &live.state;
    let desk = desk_of(state);
    // a song on a deck is ready before you hear it
    let sounds = |play: &Play| state.sounding_plays().any(|other| other.play == play.play);
    let waits = (state.active_plays()).filter(move |play| play.song.is_some() && !sounds(play));
    let plays = state.sounding_plays().chain(waits);
    let next = plays
        .filter(|play| play.state.plays())
        .filter_map(move |play| {
            let slot = play.play.slot();
            let plan = (plans.of(slot)).filter(|plan| play.song.is_some() || plan.has_fx())?;
            let moment = Moment::of(state, play, None)?;
            let next = plan.fx_next(&play.active, moment.since, state.parts_of(play));
            Some(next.map(move |(place, sounding, fx)| {
                let frame = frame_of(desk, &sounding);
                let count = fx.count(moment.sounding(play, sounding).moving);
                let of = ScriptOf::new(fx_entry_of(slot, sounding.fx_of), fx.item);
                (place, of, fx, FxFrame { count, ..frame })
            }))
        });
    next.flatten()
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

/// How much the show needs of the memory of a frame. The memory has room for this much and no more, because
/// the output thread takes none by itself.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Size {
    /// The universes that something uses, and the lights.
    pub rows: Rows,
    /// The slots of the plays.
    pub plays: usize,
    pub outputs: usize,
    pub masters: usize,
    /// The entries of the grabs.
    pub grabs: usize,
    /// The fields whose highest offer wins ([`Aside`]).
    pub highest: usize,
    /// The parts of a take of a song ([`Ranks`]).
    pub parts: usize,
    /// The parts of the show of a song, at most ([`Plan::parts`]).
    pub sounding: usize,
    /// The things of a take that the hand has ([`engine_core::Hands`]).
    pub hands: usize,
    /// The presses that a cue of a take fades in from ([`Plan::most_presses`]).
    pub presses: usize,
}

impl Size {
    /// The cue stacks that can give values in 1 frame: 1 for each play, and the parts of the song on each side.
    pub const fn sounds(&self) -> usize {
        self.plays + Side::ALL.len() * self.sounding
    }

    /// What a frame of `table` needs with `plays` plays.
    pub fn of(table: &FieldPlan, plays: usize) -> Self {
        Self {
            rows: table.rows(),
            plays,
            outputs: 0,
            masters: table.group_masters(),
            grabs: 0,
            highest: table.dimmers().len() + table.intensities().count(),
            parts: 0,
            sounding: 0,
            hands: 0,
            presses: 0,
        }
    }

    /// Whether `other` has nothing more than this.
    pub fn covers(&self, other: &Self) -> bool {
        self.rows.covers(&other.rows)
            && self.plays >= other.plays
            && self.outputs >= other.outputs
            && self.masters >= other.masters
            && self.grabs >= other.grabs
            && self.highest >= other.highest
            && self.parts >= other.parts
            && self.sounding >= other.sounding
            && self.hands >= other.hands
            && self.presses >= other.presses
    }

    /// As much as this and as `other`.
    #[must_use]
    pub fn with(&self, other: &Self) -> Self {
        Self {
            rows: self.rows.with(&other.rows),
            plays: self.plays.max(other.plays),
            outputs: self.outputs.max(other.outputs),
            masters: self.masters.max(other.masters),
            grabs: self.grabs.max(other.grabs),
            highest: self.highest.max(other.highest),
            parts: self.parts.max(other.parts),
            sounding: self.sounding.max(other.sounding),
            hands: self.hands.max(other.hands),
            presses: self.presses.max(other.presses),
        }
    }
}

/// What the show gives a frame. It changes only when the show does.
#[derive(Default)]
pub struct Plans {
    /// The patch's field table: each light index to its fields, every frame.
    pub table: FieldPlan,
    /// Each play's plan, by slot, beside `State::plays`.
    pub plays: Vec<Option<Version>>,
    /// The FX of the programmer.
    pub programmer: Option<Arc<ProgrammerFx>>,
}

impl Plans {
    /// No show yet, with room for `plays` plays.
    pub fn new(plays: usize) -> Self {
        Self {
            table: FieldPlan::default(),
            plays: iter::repeat_with(|| None).take(plays).collect(),
            programmer: None,
        }
    }

    /// Goes on in the memory of `room`, which is larger, and leaves its own there.
    pub fn take_room(&mut self, room: &mut Self) {
        longer(&mut self.plays, &mut room.plays);
    }

    /// The plan of the play in `slot`.
    fn of(&self, slot: usize) -> Option<&Plan> {
        Some(&*self.plays.get(slot)?.as_ref()?.plan)
    }

    /// What `play` does in the frame `state` with no press. The stage and each preview ask it before the
    /// light of each frame.
    pub fn next_of(&self, state: &State, play: &Play) -> Option<Next> {
        if state.playhead_of(play).is_some_and(Playhead::ended) {
            return Some(Next::Ends);
        }
        if let Some(fade) = play.state.fade() {
            return (state.since(fade.since) >= fade.time).then_some(Next::Ends);
        }
        let plan = self.of(play.play.slot()).filter(|_| play.state.plays())?;
        let since = state.sample_since(play);
        let stop = (plan.ended(&play.active, since))
            .and_then(|time| play.state.stop(play.play, state.rules, time));
        stop.map(Next::Stops)
            .or_else(|| plan.active_now(&play.active, since).map(Next::Starts))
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
#[expect(
    clippy::large_enum_variant,
    reason = "a frame takes 1 at a time, and the output thread allocates nothing"
)]
pub enum Next {
    /// Its Fade out is over, or the file of its song.
    Ends,
    /// Its round is done: a cue stack with the order One time stops as Stop stops it (A 52).
    Stops(Stop),
    /// It shows other cues than in the last frame. They keep the time and the beats of their start
    /// ([`ActiveCues::starts`]).
    Starts(ActiveCues),
}

/// Where the FX have each colour wheel, by the entry of their play and the light. A wheel holds its
/// slot from frame to frame.
pub type Wheels = BTreeMap<(usize, u32), Turned>;

/// All that a frame reads and changes. The stage has 1, and each preview has 1 of its own.
pub struct Live {
    /// The plays, the levels, the hands and the time of the frame.
    pub state: State,
    /// The time and the beats since the start of each kept play when it froze, by slot: sampled
    /// there every frame.
    pub frozen: Vec<Option<Since>>,
    /// The FX that run.
    pub places: FxPlaces,
    /// Where the FX have each colour wheel.
    pub wheels: Wheels,
    /// The output at the last Go or Back of each play, by slot, or at the last change of the cue
    /// that it shows: its cue fades from there (A 55).
    pub pressed: Vec<AtPress>,
    /// Room for the channels that a play had control of at its last Go or Back and that it
    /// did not offer yet in this sample.
    pub unclaimed: Pages<ChannelSet>,
    /// Which of the cue stacks that play beside each other in a play has each channel.
    pub turns: Turns,
    /// The same at each press that a cue of a take fades in from, the newest one first.
    pub before: Vec<Turns>,
    /// The value of each channel in the last frame after the offers, before limits, raw holds
    /// and modifiers.
    pub mixed: Pages<Levels>,
    /// The value of each channel and each intensity of a light that no dimmer carries in
    /// the last frame after the offers of the plays, before the intensity scales the colour: a Go or Back fades from there.
    pub played: Pages<Levels>,
    /// The direct grabs, by entry, beside the words each offers.
    pub grabs: Grabs,
    pub boxes: Vec<Option<Arc<Words>>>,
    /// The output at the start of each grab with a Fade: its fade channels fade from there
    /// (A 64).
    pub starts: GrabStarts,
    /// The fields that the programmer let go of with a Fade: they fade from the output to the
    /// value below (A 65).
    pub leaves: Leaves,
    /// The raw channels that let go with a Fade: they fade from the held value to the value
    /// below (PROGRAMMER-CHANNELS).
    pub raw_leaves: Leaves,
    pub scratch: Scratch,
    /// The plays that hide those below them in this frame.
    pub covers: Covers,
    /// The plays of the frame, from the lowest ([`State::sort_sounding`]).
    pub order: Vec<PlayPlace>,
}

impl Live {
    /// Nothing plays, and the Programmer is empty. It has room for `size`, but not for what `had` has:
    /// that room is there already ([`Self::take_room`]).
    pub fn new(priority: Priority, size: &Size, had: &Size) -> Self {
        let (rows, had_rows) = (&size.rows, &had.rows);
        let levels = || Pages::new(rows, had_rows, || Levels::ZERO);
        Self {
            state: State::new(priority).with_room(
                size.plays,
                size.outputs,
                size.masters,
                size.hands,
            ),
            frozen: vec![None; size.plays],
            places: FxPlaces::FREE,
            wheels: Wheels::new(),
            pressed: vec![AtPress::default(); size.plays],
            unclaimed: Pages::new(rows, had_rows, || ChannelSet::NONE),
            turns: Turns::new(rows, had_rows),
            before: (0..size.presses)
                .map(|at| match at < had.presses {
                    true => Turns::new(rows, had_rows),
                    false => Turns::new(rows, &Rows::default()),
                })
                .collect(),
            mixed: levels(),
            played: levels(),
            grabs: Grabs::new(size.grabs),
            boxes: vec![None; size.grabs],
            starts: GrabStarts::new(rows, had_rows),
            leaves: Leaves::new(rows, had_rows),
            raw_leaves: Leaves::new(rows, had_rows),
            scratch: Scratch {
                aside: Aside::new(size.highest),
                ranks: Ranks::new(size.parts),
            },
            covers: Covers::new(rows, had_rows),
            order: Vec::with_capacity(size.plays),
        }
    }

    /// Goes on in the memory of `room`, which [`Self::new`] made larger, and leaves its own there. The
    /// FX stay as they are. Allocates nothing and frees nothing.
    pub fn take_room(&mut self, room: &mut Self) {
        longer(&mut self.frozen, &mut room.frozen);
        longer(&mut self.pressed, &mut room.pressed);
        self.unclaimed.take_room(&mut room.unclaimed);
        self.turns.take_room(&mut room.turns);
        for (own, new) in self.before.iter_mut().zip(&mut room.before) {
            own.take_room(new);
        }
        longer(&mut self.before, &mut room.before);
        self.mixed.take_room(&mut room.mixed);
        self.played.take_room(&mut room.played);
        self.grabs.take_room(&mut room.grabs);
        longer(&mut self.boxes, &mut room.boxes);
        self.starts.take_room(&mut room.starts);
        self.leaves.take_room(&mut room.leaves);
        self.raw_leaves.take_room(&mut room.raw_leaves);
        self.covers.take_room(&mut room.covers);
        core::mem::swap(&mut self.scratch, &mut room.scratch);
        core::mem::swap(&mut self.order, &mut room.order);
        self.state.take_room(&mut room.state);
    }
}

/// `own` goes on in the memory of `room`, which is as long or longer, with its own values. Its old memory stays
/// in `room`, with the values that `room` had in their places.
pub fn longer<T>(own: &mut Vec<T>, room: &mut Vec<T>) {
    for (own, new) in own.iter_mut().zip(room.iter_mut()) {
        core::mem::swap(own, new);
    }
    core::mem::swap(own, room);
}

/// `own` goes on in the memory of `room`, which has places for as many or more, and keeps its values.
fn roomier<T: Copy>(own: &mut Vec<T>, room: &mut Vec<T>) {
    room.clear();
    room.extend_from_slice(own);
    core::mem::swap(own, room);
}

/// What a frame gives.
pub struct Frame {
    /// Every channel: the bytes, and who set each one.
    pub channels: Channels,
    /// The play that each channel, and the intensity of each light that no dimmer carries, has while the
    /// programmer does not hold it.
    pub plays: Pages<[SourceTag; ADDRESSES]>,
    /// Each cue stack, also those of the shows of the songs.
    pub sounds: Vec<Sound>,
    /// Each cue stack that the take of the song that plays has on, and each part of the values that it holds
    /// in the programmer.
    pub take: Vec<Held>,
    /// Each FX that runs, in the order of the plays. The FX of a cue are side by side.
    pub fx: Vec<RunningFx>,
}

impl Frame {
    /// Nothing gives light. It has room for `size`, but not for what `had` has.
    pub fn new(size: &Size, had: &Size) -> Self {
        Self {
            channels: Channels::new(&size.rows, &had.rows),
            plays: Pages::new(&size.rows, &had.rows, || [SourceTag::REST; ADDRESSES]),
            sounds: Vec::with_capacity(size.sounds()),
            take: Vec::with_capacity(size.sounding),
            fx: Vec::new(),
        }
    }

    /// Goes on in the memory of `room`, which is larger, and leaves its own there.
    pub fn take_room(&mut self, room: &mut Self) {
        self.channels.take_room(&mut room.channels);
        self.plays.take_room(&mut room.plays);
        roomier(&mut self.sounds, &mut room.sounds);
        roomier(&mut self.take, &mut room.take);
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

impl FxFrame {
    /// The frame at the later engine time `time`, when the tempo stays, of an FX that counts `rate` in one
    /// beat.
    pub fn at(self, time: Duration, rate: f64) -> Self {
        let beats = time.saturating_sub(self.time).as_secs_f64() * self.bpm / 60.0;
        Self {
            time,
            beat: self.beat + beats,
            count: self.count + beats * rate,
            bpm: self.bpm,
            sound: time,
        }
    }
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
#[derive(Clone)]
pub enum Work {
    /// Finds the moment that a play shows. It is the first part of the work of the play.
    Place { playhead: bool },
    /// The play in this slot.
    Play { slot: usize, playhead: bool },
    /// These FX of [`Frame::fx`]: they share the work.
    Fx(Range<usize>),
}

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
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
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
    let song = (state.sounding_plays())
        .filter(|play| state.plays_led(play))
        .min_by_key(|play| (play.priority, play.order))?;
    Some((*song, plans.of(song.play.slot())?))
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
            level: own.map_or(sounding.level, |own| own.level),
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
/// frame in `places`, and puts it into `running`. A script gets the frame `desk`.
fn run_fx<'a>(
    desk: FxFrame,
    (of, sounding, own): ((usize, Side), &Sounding<'a>, &Own<'a>),
    (places, scripts): (&mut FxPlaces, &mut impl Scripts),
    running: &mut Vec<RunningFx>,
) {
    let entry = entry_of(of, sounding.part);
    let frame = frame_of(desk, sounding);
    let stays = 1.0 - sounding.fade_out.map_or(0.0, Progress::part);
    let places_of = fx_entry_of(of.0, sounding.fx_of);
    sounding.plan.run_fx(
        (places, places_of),
        (sounding.since, sounding.moving, sounding.at_once),
        (&own.active, own.pressed),
        |fx, now, cue| {
            if let Some(drawing) = fx.drawing() {
                let count = now.count;
                scripts.ask(
                    (now.place, now.run),
                    ScriptOf::new(places_of, fx.item),
                    drawing,
                    FxFrame { count, ..frame },
                );
            }
            running.push(RunningFx {
                item: fx.item,
                now,
                slot: of.0,
                part: sounding.part,
                entry,
                level: own.level,
                stays,
                cue,
            });
        },
    );
}

/// An FX in a frame: what it is and how it is, the play that has it with the part of a song, the entry of
/// both in the Mixer, the level of its item, and the part of it that the Fade out of the play leaves.
#[derive(Clone, Copy, Debug)]
pub struct RunningFx {
    pub item: FxItem,
    pub now: FxNow,
    slot: usize,
    part: Option<SongPlace>,
    entry: usize,
    level: u8,
    stays: f64,
    /// The cue stack that has it, of those that play beside each other, and which cue of it.
    cue: (usize, CueOf),
}

impl RunningFx {
    /// Its settings and its lights, in the plan that runs it.
    fn of<'a>(&self, plans: &'a Plans) -> Option<&'a LeafFx> {
        if self.is_of_programmer() {
            return plans.programmer.as_ref()?.fx.get(self.item.at);
        }
        plans.of(self.slot)?.fx(self.part, self.item)
    }

    pub const fn is_of_programmer(&self) -> bool {
        self.entry == PROGRAMMER_FX
    }

    /// Whether it is a movement and not a picture.
    fn moves(&self, plans: &Plans) -> bool {
        self.of(plans).is_some_and(|of| of.layers().is_none())
    }

    /// The part of it that showed on a field at the last press: a take has its `presses`, with the intensities below
    /// it ([`Turns::take_below`]), and a play `pressed`.
    fn at_press(
        &self,
        of: (Field, Thing),
        presses: Option<(&Presses<'_>, Option<&Turns>)>,
        pressed: &AtPress,
    ) -> f64 {
        presses.map_or_else(
            || pressed.part(of.0, self.now.place),
            |(presses, below)| presses.part(of, (self.cue.0, self.item), below),
        )
    }

    /// The part of it that shows on `field`: with `trees`, a cue stack before its own can have the field. What is
    /// still from the last press shows as much as it did then, `at_press`.
    fn share(
        &self,
        of: (Field, Thing),
        trees: Option<(&Trees<'_>, &Turns)>,
        at_press: impl FnOnce() -> f64,
        on: (Targets<'_>, &BTreeSet<u32>),
    ) -> InFade<f64> {
        let Some((trees, turns)) = trees else {
            return InFade::from(1.0);
        };
        let share = turns.share(of, self.cue, trees, on);
        let FxNow {
            part,
            pressed: of_press,
            ..
        } = self.now;
        if of_press <= 0.0 || part <= 0.0 {
            return share;
        }
        let was = at_press() * of_press;
        InFade {
            now: (was + share.now * (part - of_press)) / part,
            ..share
        }
    }

    /// Whether `other` is an FX of the same cue in the same play.
    fn is_beside(&self, other: &Self) -> bool {
        let cue = |fx: &Self| (fx.entry, fx.item.stack, fx.item.cue, fx.cue);
        cue(self) == cue(other)
    }
}

/// What the layers of a cue give a field.
enum Joined {
    /// What the pictures add to the word of the play.
    Picture(InFade<i32>),
    /// The word of a light with no colour, which only its FX makes bright.
    White(u16),
}

impl Joined {
    fn offer(self, offers: &mut Offers<'_>, entry: usize, field: Field) {
        match self {
            Self::Picture(by) => offers.picture(entry, field, by),
            Self::White(word) => offers.rest(field, word),
        }
    }
}

/// The picture of the FX `at` of the cue `cue`, and the part of it that shows.
fn picture_of<'a>(
    cue: &[RunningFx],
    scripts: &'a impl Scripts,
    at: usize,
) -> crate::layers::Picture<'a> {
    cue.get(at).map_or_else(Default::default, |fx| {
        let part = InFade {
            now: fx.now.part * fx.stays,
            to: fx.now.to,
        };
        (scripts.shown(fx.now.place), part)
    })
}

/// Turns the colour wheels that the FX `own` of 1 play color, and dims their lights to the
/// brightness of the colour. It comes after the words of the play, and it acts on a wheel only while
/// the wheel has the word of this play.
fn turn_wheels(
    plans: &Plans,
    own: &[RunningFx],
    (on, scripts): ((Targets<'_>, &BTreeSet<u32>), &impl Scripts),
    (wheels, now): (&mut Wheels, Duration),
    offers: &mut Offers<'_>,
) {
    for cue in own.chunk_by(RunningFx::is_beside) {
        let layers = cue.iter().find_map(|fx| fx.of(plans)?.layers());
        let (Some(first), Some(layers)) = (cue.first(), layers) else {
            continue;
        };
        let picture = |at: usize| picture_of(cue, scripts, at);
        layers.turns(&picture, on, |turn| {
            let (at, wheel) = turn.wheel;
            let key = (first.entry, turn.light);
            let held = wheel.turn(turn.colour, now, wheels.get(&key).copied());
            if !offers.turn(first.entry, at, held.map(Turned::word)) {
                return;
            }
            if let Some(held) = held {
                wheels.insert(key, held);
            }
            if let Some((dimmer, dark)) = turn.shade {
                offers.shade(dimmer, dark, turn.brightness);
            }
        });
    }
}

/// Joins the layers of the cues that a play shows, with the pictures of the scripts of its FX `own` of
/// `running`: `emit` takes what they add to each field for which `hidden` does not hold, as much as the `share` of the
/// FX there. The FX of a cue run one after the other, the first one first, and its scripts share the work.
fn join_layers(
    plans: &Plans,
    (running, own): (&[RunningFx], Range<usize>),
    ((targets, no_fx), scripts, measure): (
        (Targets<'_>, &BTreeSet<u32>),
        &impl Scripts,
        &mut impl Measure,
    ),
    (hidden, share): (
        impl Fn(Field) -> bool,
        impl Fn(Field, &RunningFx) -> InFade<f64>,
    ),
    mut emit: impl FnMut(Field, Joined),
) {
    let mut from = own.start;
    let own = running.get(own).unwrap_or_default();
    for cue in own.chunk_by(RunningFx::is_beside) {
        let work = Work::Fx(from..from + cue.len());
        from += cue.len();
        let Some(layers) = cue.iter().find_map(|fx| fx.of(plans)?.layers()) else {
            continue;
        };
        measure.begins(work.clone());
        let picture = |at: usize| picture_of(cue, scripts, at);
        let has_fx = |light: u32| !no_fx.contains(&light);
        (layers.white).offer_from(&Words::default(), targets, has_fx, |field, word, _| {
            emit(field, Joined::White(word));
        });
        // a field comes 2 times, one after the other
        let last = Cell::new(None);
        let share = |field| {
            if let Some((_, share)) = last.get().filter(|(own, _)| *own == field) {
                return share;
            }
            let share = (cue.first()).map_or_else(InFade::default, |fx| share(field, fx));
            last.set(Some((field, share)));
            share
        };
        let hides = |field| hidden(field) || share(field) == InFade::default();
        layers.offsets(&picture, (targets, no_fx), hides, |field, by| {
            let share = share(field);
            // a cast cuts the decimals
            let part = |by: i32, share: f64| (f64::from(by) * share).round_ties_even() as i32;
            let by = InFade {
                now: part(by.now, share.now),
                to: part(by.to, share.to),
            };
            emit(field, Joined::Picture(by));
        });
        measure.ends(work);
    }
}

/// Runs each FX of the programmer one frame, as [`run_fx`] does. They count the beats of the desk.
fn run_programmer_fx(
    desk: FxFrame,
    own: &ProgrammerFx,
    (places, scripts): (&mut FxPlaces, &mut impl Scripts),
    running: &mut Vec<RunningFx>,
) {
    let whole = FxFade {
        from: Some(1.0),
        to: 1.0,
        fade_in: Progress {
            elapsed: Duration::ZERO,
            time: Duration::ZERO,
        },
    };
    for fx in own.fx.iter() {
        let now = places.run((PROGRAMMER_FX, fx.item), (desk.beat, fx.rate()), whole);
        if let Some(drawing) = fx.drawing() {
            let count = now.count;
            let of = ScriptOf::new(PROGRAMMER_FX, fx.item);
            scripts.ask((now.place, now.run), of, drawing, FxFrame { count, ..desk });
        }
        running.push(RunningFx {
            item: fx.item,
            now,
            slot: PROGRAMMER_FX,
            part: None,
            entry: PROGRAMMER_FX,
            level: u8::MAX,
            stays: 1.0,
            cue: (0, CueOf::Now),
        });
    }
}

/// Adds the movement of the FX `fx`, the one `at` of the frame, to the values below it. The picture of a
/// script is in the values of its play already. `share` is the part of the movement that shows on a field.
fn offer_movement(
    plans: &Plans,
    (at, fx): (usize, &RunningFx),
    (offers, on): (&mut Offers<'_>, (Targets<'_>, &BTreeSet<u32>)),
    share: impl Fn(Field) -> f64,
    measure: &mut impl Measure,
) {
    if let Some(of) = fx.of(plans).filter(|of| of.layers().is_none()) {
        measure.begins(Work::Fx(at..at + 1));
        of.offer(fx.now, on, (offers, fx.entry), (fx.level, fx.stays), share);
        measure.ends(Work::Fx(at..at + 1));
    }
}

/// The cue stack `stack` gave values from the entry `entry` of the source table. `None` is for the
/// cues of a song: their entry says it.
fn gave(sounds: &mut Vec<Sound>, entry: usize, stack: Option<u16>) {
    if let (Ok(entry), Some(stack)) = (u32::try_from(entry), stack) {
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
    take.extend(held);
}
