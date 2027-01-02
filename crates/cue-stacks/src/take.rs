//! A take (RECORD-LIVE): what the operator did while a song ran, and the cue stacks that play from it.
//! Only calculations.
//!
//! ```text
//! what each press did + the song time of it --> Pass
//! a take + a pass --> the take with the pass over it (`over.rs`)
//! a take + the cue stacks of today --> runs (`replay.rs`) --> parts of the show of the song
//! a take + the palettes and the lights of today --> holds (`holds.rs`) --> parts of the show of the song
//! a take + an edit of the operator --> the edited take (`take_edit.rs`)
//! ```
//!
//! A take holds the thing that the operator triggered, and never its light. So it plays the content
//! of today, and an action of a thing that is not in the show does nothing.

use crate::line::{Levels, Line, Move, Values};
use crate::phase_map::PhaseMap;
use crate::song_show::millis;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::time::Duration;
use engine_core::{
    BLACKOUT, GROUP_MASTER, LEVELS, MASTER, NameChange, PaletteKind, Property, Target, Text, Value,
};
use serde::{Deserialize, Serialize};

/// The actions of the operator in a song, in the order of their time.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Take {
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    /// Each thing one time.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub things: Vec<Thing>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub actions: Vec<Action>,
    /// The time at which its last pass started, in ms after 1970. `null` when the file does not have it.
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    pub recorded: Option<u64>,
}

/// A time in which a take has a thing on: a cue stack before its Fade out, or a value in the
/// programmer.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct TakeTime {
    /// The place in [`Take::things`].
    pub thing: u16,
    /// The song times in ms: `end` is `null` when it stays on.
    pub start: u32,
    pub end: Option<u32>,
}

/// What the operator triggers.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Thing {
    /// A cue stack, also its fader, Go and Back.
    Stack {
        /// The number of the cue stack: `None` when it is not in the show.
        #[serde(alias = "look", default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        stack: Option<u16>,
        /// The name that it had last.
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// The group master of the group with this name.
    GroupMaster(#[cfg_attr(feature = "ts", ts(type = "string"))] Text),
    #[serde(rename = "Grand Master")]
    GrandMaster,
    Blackout,
    /// The palette with this name on the lights of `target`.
    Palette {
        #[cfg_attr(feature = "ts", ts(inline))]
        kind: PaletteKind,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        target: Arc<Target>,
    },
    /// The values of the programmer: those of `property` on the lights of `target`. With no
    /// `property` each value of them, and with no `target` each light.
    Programmer {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        target: Option<Arc<Target>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        property: Option<Property>,
    },
    /// Each cue stack that the take plays, and each value that it holds in the programmer.
    All,
}

impl Thing {
    /// Whether `other` is this thing. A cue stack that is not in the show is no other one.
    fn is(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Stack { stack, .. }, Self::Stack { stack: other, .. }) => {
                stack.is_some() && stack == other
            }
            _ => self == other,
        }
    }

    /// Whether `other` is this thing, also for a palette and the values of its property.
    pub(crate) fn same(&self, other: &Self) -> bool {
        self.is(other) || self.sets().is_some() && self.sets() == other.sets()
    }

    /// Whether `other` has something of this thing: `other` is the thing itself, or a Release.
    pub(crate) fn shares(&self, other: &Self) -> bool {
        let target = |of: &Self| of.held().and_then(|(_, target)| target.cloned());
        self.is(other) || target(self).is_some() && target(self) == target(other)
    }

    /// Whether it is the Grand Master, a group master or Blackout.
    pub(crate) const fn is_master(&self) -> bool {
        matches!(
            self,
            Self::GroupMaster(_) | Self::GrandMaster | Self::Blackout
        )
    }

    /// The property and the lights that a value of it takes in the programmer.
    pub(crate) fn sets(&self) -> Option<(Property, &Target)> {
        let (property, target) = self.held()?;
        Some((property?, target?))
    }

    /// The property and the lights in the programmer that it is for: `None` for each of them.
    pub(crate) fn held(&self) -> Option<(Option<Property>, Option<&Target>)> {
        match self {
            Self::Palette { kind, target, .. } => {
                let property = match kind {
                    PaletteKind::Colour => Property::Colour,
                    PaletteKind::Position => Property::Position,
                };
                Some((Some(property), Some(target)))
            }
            Self::Programmer { target, property } => Some((*property, target.as_deref())),
            Self::Stack { .. }
            | Self::GroupMaster(_)
            | Self::GrandMaster
            | Self::Blackout
            | Self::All => None,
        }
    }

    /// A group or a palette has another name. One that goes leaves its name here.
    fn rename(&mut self, change: NameChange) {
        let group = |group| change.group(group).unwrap_or(group);
        let lights = |target: &mut Arc<Target>| {
            if let Target::Group { group: name } = **target
                && group(name) != name
            {
                *target = Arc::new(Target::Group { group: group(name) });
            }
        };
        match self {
            Self::GroupMaster(name) => *name = group(*name),
            Self::Palette { kind, name, target } => {
                *name = change.palette(*kind, *name);
                lights(target);
            }
            Self::Programmer { target, .. } => target.iter_mut().for_each(lights),
            Self::Stack { .. } | Self::GrandMaster | Self::Blackout | Self::All => {}
        }
    }
}

/// One thing that the operator did.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Action {
    /// The song time in ms.
    pub at: u32,
    /// The place in [`Take::things`].
    pub thing: u16,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub did: Did,
    /// The hand had the thing over the take, up to so many ms after the action. So what other actions
    /// do up to then goes below it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub over: Option<u32>,
    /// After that it is over the rest of the take as a part of each earlier pass that ended later, up
    /// to so many ms after the action. In the order of time.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "ts", ts(optional, as = "Option<Vec<u32>>"))]
    pub then: Vec<u32>,
}

/// The layer of a thing in a take: the end of its pass, and the later end of each earlier pass that it
/// went over, the latest first. Without an end it is the lowest layer. A later pass is always higher: it
/// has the ends of the longer passes below it, and its own one more.
#[derive(Clone, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct PassLayer(Vec<Duration>);

/// How a cue stack starts.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Start {
    /// It started so many ms before: it was on before the pass.
    #[serde(default, skip_serializing_if = "is_default")]
    #[cfg_attr(feature = "ts", ts(optional, as = "Option<u32>"))]
    pub age: u32,
    /// The cue of each of its rows of Go and Back, counted from 0.
    #[serde(default, skip_serializing_if = "is_default")]
    #[cfg_attr(feature = "ts", ts(optional, type = "Array<number>"))]
    pub cues: [u16; LEVELS],
    /// The id of the cue that it starts with: Go to cue started it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub cue: Option<u32>,
    /// The level of its fader: `None` is full.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub level: Option<u8>,
    /// Its Fade in ends so many ms after the action, or at its own end.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub full: Option<u32>,
}

/// What an action does with its thing.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Did {
    /// The cue stack starts, or Blackout is on.
    On(#[cfg_attr(feature = "ts", ts(inline))] Start),
    /// The cue stack stops, with no Fade out when `at_once`, or Blackout is off.
    Off {
        #[serde(default, skip_serializing_if = "is_default")]
        #[cfg_attr(feature = "ts", ts(optional, as = "Option<bool>"))]
        at_once: bool,
    },
    /// The operator held the cue stack for `length` ms: `On` and then `Off`.
    Held {
        length: u32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        full: Option<u32>,
        #[serde(default, skip_serializing_if = "is_default")]
        #[cfg_attr(feature = "ts", ts(optional, as = "Option<bool>"))]
        at_once: bool,
    },
    /// The level of the fader. A cue stack starts where its level leaves 0, and it stops at 0.
    Line(#[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))] Line),
    /// The next cue of the row `row` of Go and Back, counted from 0. Go and Back do nothing on a cue
    /// stack that is off.
    Go {
        #[serde(default, skip_serializing_if = "is_default")]
        #[cfg_attr(feature = "ts", ts(optional, as = "Option<u8>"))]
        row: u8,
    },
    /// The cue before.
    Back {
        #[serde(default, skip_serializing_if = "is_default")]
        #[cfg_attr(feature = "ts", ts(optional, as = "Option<u8>"))]
        row: u8,
    },
    /// The cue with this id, as Go to cue. It does nothing on a cue stack that is off.
    GoTo { cue: u32 },
    /// The lights take the values of the palette in this time in ms.
    Apply {
        #[serde(default, skip_serializing_if = "is_default")]
        #[cfg_attr(feature = "ts", ts(optional, as = "Option<u32>"))]
        fade: u32,
    },
    /// The programmer holds each of these values up to the next one.
    Values(#[cfg_attr(feature = "ts", ts(type = "Array<[number, Value]>"))] Values),
    /// The programmer lets the values go.
    Release,
    #[serde(rename = "Release all")]
    ReleaseAll,
}

fn is_default<T: Default + PartialEq>(value: &T) -> bool {
    *value == T::default()
}

/// What a press did, as the desk accepted it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Deed {
    /// The cue stack started. Its Fade in ends `full` after the press, or at its own end. From
    /// `holds` after the press the release of the button stops the cue stack: `None` when it does
    /// not.
    On {
        stack: u16,
        full: Option<Duration>,
        holds: Option<Duration>,
    },
    /// The release of the press that started the cue stack does not stop it. The Fade in ends at its
    /// own end.
    Tap {
        stack: u16,
    },
    /// The release of the button stopped the cue stack.
    Up {
        stack: u16,
        at_once: bool,
    },
    /// The cue stack stopped.
    Off {
        stack: u16,
        at_once: bool,
    },
    /// The cue stack started with this level of its fader, and with these cues of its rows of Go
    /// and Back. It comes after the On.
    Shows {
        stack: u16,
        level: u8,
        cues: [u16; LEVELS],
    },
    /// The fader of the cue stack. It starts the cue stack, and 0 stops it.
    Level {
        stack: u16,
        level: u8,
    },
    /// Go in a row of a cue stack that runs.
    Go {
        stack: u16,
        row: u8,
    },
    Back {
        stack: u16,
        row: u8,
    },
    /// Go to the cue with the id `cue`, with each timing. At the time of the On it is the cue that the
    /// cue stack starts with.
    GoTo {
        stack: u16,
        cue: u32,
    },
    Master {
        level: u8,
    },
    GroupMaster {
        group: Text,
        level: u8,
    },
    Blackout {
        on: bool,
    },
    /// The lights took the values of the palette in `fade`.
    Palette {
        kind: PaletteKind,
        palette: Text,
        target: Target,
        fade: Duration,
    },
    /// The programmer holds `value` on the lights of `target`.
    Value {
        target: Target,
        value: Value,
    },
    /// The programmer let values go, as [`Thing::Programmer`] names them.
    Release {
        target: Option<Target>,
        property: Option<Property>,
    },
    ReleaseAll,
    /// A group or a palette got another name, also by Undo. It is no action.
    Named(NameChange),
}

impl Deed {
    /// What this press does to the cue stack `of`, which the take of the open song has on: it has the
    /// level from the hand, and stops with its Fade out at 0. With `Some(None)` it stops at once,
    /// because Execute has it from then on. `runs` says that Execute has it already, and `group` gives
    /// the solo group of a cue stack.
    pub fn takes(
        &self,
        (of, runs): (u16, bool),
        group: impl Fn(u16) -> Option<Text>,
    ) -> Option<Option<u8>> {
        match *self {
            Self::On { stack, .. } if stack != of => {
                // a start stops the others of its solo group
                let same = group(of).is_some() && group(of) == group(stack);
                same.then_some(Some(0))
            }
            Self::On { .. } => Some(None),
            Self::Go { stack, .. } | Self::Back { stack, .. } | Self::GoTo { stack, .. }
                if stack == of =>
            {
                Some(None)
            }
            Self::Off { stack, at_once } if stack == of => Some((!at_once).then_some(0)),
            Self::Level { stack, level } if stack == of => Some((!runs).then_some(level)),
            Self::Go { .. }
            | Self::Back { .. }
            | Self::GoTo { .. }
            | Self::Off { .. }
            | Self::Level { .. }
            | Self::Tap { .. }
            | Self::Up { .. }
            | Self::Shows { .. }
            | Self::Master { .. }
            | Self::GroupMaster { .. }
            | Self::Blackout { .. }
            | Self::Palette { .. }
            | Self::Value { .. }
            | Self::Release { .. }
            | Self::ReleaseAll
            | Self::Named(_) => None,
        }
    }

    /// The master, or Blackout, that it changes, and its level: Blackout is on at 0.
    pub fn master(&self) -> Option<(Thing, u8)> {
        match *self {
            Self::Master { level } => Some((Thing::GrandMaster, level)),
            Self::GroupMaster { group, level } => Some((Thing::GroupMaster(group), level)),
            Self::Blackout { on } => Some((Thing::Blackout, if on { 0 } else { u8::MAX })),
            Self::On { .. }
            | Self::Tap { .. }
            | Self::Up { .. }
            | Self::Off { .. }
            | Self::Shows { .. }
            | Self::Level { .. }
            | Self::Go { .. }
            | Self::Back { .. }
            | Self::GoTo { .. }
            | Self::Palette { .. }
            | Self::Value { .. }
            | Self::Release { .. }
            | Self::ReleaseAll
            | Self::Named(_) => None,
        }
    }
}

/// The actions of one run of the Playhead while Record live is on. The show file has it as an [`EndedPass`].
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(from = "EndedPass", into = "EndedPass")]
pub struct Pass {
    things: Vec<Thing>,
    actions: Vec<Action>,
    /// The presses whose release stops their cue stack: the cue stack, the place of its On in
    /// `actions`.
    down: Vec<(u16, usize)>,
    /// The faders in motion: the place in `actions` of each.
    moves: Vec<(usize, Move)>,
    /// The song time of its start.
    start: Duration,
    /// How the masters were at the start of the pass. One goes into `actions` with the first action of
    /// the hand on it.
    masters: Vec<Deed>,
    /// Whether the operator did something in the pass.
    pressed: bool,
    /// The song time of its end: `None` while it runs.
    end: Option<Duration>,
    /// Whether the song jumped away at its end.
    jumped: bool,
    /// What the data of the song gives.
    song: Option<PhaseMap>,
    /// The time at which it started, in ms after 1970.
    recorded: Option<u64>,
}

/// A pass that ended, with its times in ms.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct EndedPass {
    start: u32,
    end: u32,
    jumped: bool,
    things: Vec<Thing>,
    actions: Vec<Action>,
    recorded: Option<u64>,
}

impl From<Pass> for EndedPass {
    fn from(pass: Pass) -> Self {
        Self {
            start: pass.starts(),
            end: pass.ends(),
            jumped: pass.jumped,
            things: pass.things,
            actions: pass.actions,
            recorded: pass.recorded,
        }
    }
}

impl From<EndedPass> for Pass {
    fn from(pass: EndedPass) -> Self {
        Self {
            start: ms(pass.start),
            end: Some(ms(pass.end)),
            jumped: pass.jumped,
            things: pass.things,
            actions: pass.actions,
            recorded: pass.recorded,
            ..Self::default()
        }
    }
}

impl Pass {
    /// Whether it records between `from` and `to` ms: from its first action up to its end.
    pub(crate) fn records(&self, from: u32, to: u32) -> bool {
        let first = self.actions.iter().map(|action| action.at).min();
        first.is_some_and(|first| first < to && from < self.ends())
    }

    /// A pass that starts at `start`. Each cue stack of `on`, with its name, has the song time from which
    /// it is on, and how long it played before that.
    pub fn starting(
        start: Duration,
        on: impl IntoIterator<Item = (u16, Text, Duration, Duration)>,
    ) -> Self {
        let mut pass = Self {
            start,
            ..Self::default()
        };
        for (number, name, at, age) in on {
            let on = Start {
                age: millis(age),
                ..Start::default()
            };
            pass.push(at, stack(number, name), Did::On(on));
        }
        pass
    }

    /// The pass, which starts while the masters are as `masters` say. A master that the hand does not
    /// touch in the pass is not in it.
    #[must_use]
    pub fn with_masters(self, masters: Vec<Deed>) -> Self {
        Self { masters, ..self }
    }

    /// The pass in the song whose data gives `song`.
    #[must_use]
    pub fn in_song(self, song: Option<PhaseMap>) -> Self {
        Self { song, ..self }
    }

    /// The pass, which started at the time `recorded` in ms after 1970.
    #[must_use]
    pub fn recorded_at(self, recorded: Option<u64>) -> Self {
        Self { recorded, ..self }
    }

    /// A group or a palette has another name, as in a take of the show.
    pub fn rename(&mut self, change: NameChange) {
        for thing in &mut self.things {
            thing.rename(change);
        }
        for master in &mut self.masters {
            if let Deed::GroupMaster { group, .. } = master {
                *group = change.group(*group).unwrap_or(*group);
            }
        }
    }

    pub(crate) const fn song(&self) -> Option<&PhaseMap> {
        self.song.as_ref()
    }

    pub(crate) const fn recorded(&self) -> Option<u64> {
        self.recorded
    }

    /// The song time in ms of its start.
    pub(crate) fn starts(&self) -> u32 {
        millis(self.start)
    }

    /// Whether the operator did something in it.
    pub(crate) const fn has_press(&self) -> bool {
        self.pressed
    }

    /// Its things and its actions.
    pub(crate) fn as_take(&self) -> Take {
        Take {
            name: Text::default(),
            things: self.things.clone(),
            actions: self.actions.clone(),
            recorded: self.recorded,
        }
    }

    /// The same pass from `start` in ms with other actions, each with its thing.
    pub(crate) fn with_actions(
        &self,
        start: u32,
        actions: impl Iterator<Item = (Thing, Action)>,
    ) -> Self {
        let mut pass = Self {
            start: ms(start),
            song: self.song.clone(),
            pressed: self.pressed,
            ..Self::default()
        };
        for (thing, action) in actions {
            let at = action.at;
            pass.add_action(action, at, thing);
        }
        pass
    }

    /// `action` of `thing` comes last, at `at` in ms.
    pub(crate) fn add_action(&mut self, action: Action, at: u32, thing: Thing) {
        let thing = place_of(&mut self.things, thing);
        self.actions.push(Action {
            at,
            thing,
            ..action
        });
    }

    /// The pass has the master `thing` from its start on.
    pub(crate) fn has_master(&mut self, thing: &Thing) {
        (self.masters).retain(|was| was.master().is_none_or(|(of, _)| of != *thing));
    }

    /// The buttons that are down in `hand` are down here, for the cue stacks that are on.
    pub(crate) fn holds_as(&mut self, hand: &Self) {
        let down = (hand.down.iter()).filter_map(|&(stack, _)| {
            Some((stack, self.last_of(&self::stack(stack, Text::default()))?))
        });
        self.down = down.collect();
    }

    /// The end of the pass is at `end` in ms, and nothing else changes.
    pub(crate) fn end_as(&mut self, end: u32) {
        self.end = (end < u32::MAX).then(|| ms(end));
    }

    /// Whether the song jumped away at its end.
    pub(crate) const fn has_jumped(&self) -> bool {
        self.jumped
    }

    /// Whether the song `jumped` away at the end of the pass, and nothing else changes.
    #[must_use]
    pub(crate) fn jumped(self, jumped: bool) -> Self {
        Self { jumped, ..self }
    }

    /// The song time in ms up to which the hand has what it does not let go.
    pub(crate) fn ends(&self) -> u32 {
        self.end.map_or(u32::MAX, millis)
    }

    /// The pass with what a press did at `at`. `name` gives the name of a cue stack.
    pub fn press(&mut self, at: Duration, deed: Deed, name: impl Fn(u16) -> Text) {
        self.pressed |= !matches!(deed, Deed::Shows { .. } | Deed::Named(_));
        let of = |deed: &Deed| deed.master().map(|(thing, _)| thing);
        if let Some(thing) = of(&deed)
            && let Some(was) = (self.masters.iter()).position(|was| of(was) == Some(thing.clone()))
        {
            let was = self.masters.swap_remove(was);
            self.add(self.start, was, &name);
        }
        self.add(at, deed, &name);
    }

    fn add(&mut self, at: Duration, deed: Deed, name: &impl Fn(u16) -> Text) {
        let named = |number| stack(number, name(number));
        match deed {
            Deed::On { stack, full, holds } => {
                self.let_go(stack);
                let on = Start {
                    full: full.map(millis),
                    ..Start::default()
                };
                let place = self.push(at, named(stack), Did::On(on));
                if holds.is_some() {
                    self.down.push((stack, place));
                }
            }
            Deed::Tap { stack } => {
                let place = self.let_go(stack);
                if let Some(on) = place.and_then(|place| self.start(place)) {
                    on.full = None;
                }
            }
            Deed::Up { stack, at_once } => match self.let_go(stack) {
                Some(place) => self.hold(place, at, at_once),
                None => {
                    self.push(at, named(stack), Did::Off { at_once });
                }
            },
            Deed::Off { stack, at_once } => {
                self.let_go(stack);
                self.push(at, named(stack), Did::Off { at_once });
            }
            Deed::Shows { stack, level, cues } => {
                let on = self.last_of(&named(stack));
                if let Some(on) = on.and_then(|on| self.start(on)) {
                    on.level = (level < u8::MAX).then_some(level);
                    on.cues = cues;
                }
            }
            Deed::Level { stack, level } => self.level(at, named(stack), level),
            Deed::Go { stack, row } => {
                self.push(at, named(stack), Did::Go { row });
            }
            Deed::Back { stack, row } => {
                self.push(at, named(stack), Did::Back { row });
            }
            Deed::GoTo { stack, cue } => {
                let last = self.last_of(&named(stack));
                let now = last.filter(|last| {
                    (self.actions.get(*last)).is_some_and(|action| action.at == millis(at))
                });
                if let Some(on) = now.and_then(|on| self.start(on)) {
                    on.cue = Some(cue);
                } else {
                    self.push(at, named(stack), Did::GoTo { cue });
                }
            }
            Deed::Master { level } => self.level(at, Thing::GrandMaster, level),
            Deed::GroupMaster { group, level } => {
                self.level(at, Thing::GroupMaster(group), level);
            }
            Deed::Blackout { on } => {
                let did = if on {
                    Did::On(Start::default())
                } else {
                    Did::Off { at_once: false }
                };
                self.push(at, Thing::Blackout, did);
            }
            Deed::Palette {
                kind,
                palette: name,
                target,
                fade,
            } => {
                let target = Arc::new(target);
                let fade = millis(fade);
                self.push(
                    at,
                    Thing::Palette { kind, name, target },
                    Did::Apply { fade },
                );
            }
            Deed::Value { target, value } => {
                let (target, property) = (Some(Arc::new(target)), Some(value.property()));
                self.value(at, Thing::Programmer { target, property }, value);
            }
            Deed::Release { target, property } => {
                let target = target.map(Arc::new);
                self.push(at, Thing::Programmer { target, property }, Did::Release);
            }
            Deed::ReleaseAll => {
                self.down.clear();
                self.moves.clear();
                self.push(at, Thing::All, Did::ReleaseAll);
            }
            Deed::Named(change) => self.rename(change),
        }
    }

    /// The fader of `thing` has the level `level` from `at` on: it goes on with its action, or it
    /// starts one.
    fn level(&mut self, at: Duration, thing: Thing, level: u8) {
        let of = place_of(&mut self.things, thing.clone());
        for (place, line) in &mut self.moves {
            let action = self.actions.get_mut(*place);
            if let Some(action) = action.filter(|action| action.thing == of)
                && line.add(millis(at).saturating_sub(action.at), level)
            {
                action.did = Did::Line(line.line());
                return;
            }
        }
        let place = self.push(at, thing, Did::Line(Line::still(level)));
        self.moves.push((place, Move::new(level)));
    }

    /// The programmer holds `value` of `thing` from `at` on: it goes on with the last action on it, or
    /// it starts one.
    fn value(&mut self, at: Duration, thing: Thing, value: Value) {
        let of = place_of(&mut self.things, thing.clone());
        let newest = self.actions.len().checked_sub(1);
        let mut actions = self.actions.iter_mut().enumerate().rev();
        if let Some((place, action)) = actions.find(|(_, action)| action.thing == of)
            && let Did::Values(values) = &mut action.did
        {
            let since = millis(at).saturating_sub(action.at);
            if let Some(next) = values.with_value(since, value, Some(place) == newest) {
                *values = next;
                return;
            }
        }
        self.push(at, thing, Did::Values(Values::still(value)));
    }

    /// The pass ends at `at`: each button that is down stops its cue stack there, and Blackout goes off.
    /// A last move of a master to 0 was for the end of the song, so the pass does not have it.
    pub fn end(&mut self, at: Duration) {
        self.end = Some(at);
        for (_, place) in core::mem::take(&mut self.down) {
            self.hold(place, at, false);
        }
        self.moves.clear();
        let masters: Vec<Thing> = (self.things.iter())
            .filter(|thing| thing.is_master())
            .cloned()
            .collect();
        for thing in masters {
            let Some(last) = self.last_of(&thing) else {
                continue;
            };
            match self.actions.get(last).map(|action| &action.did) {
                Some(Did::On(_)) => {
                    self.push(at, thing, Did::Off { at_once: false });
                }
                Some(Did::Line(line)) if line.level(line.length()) == 0 => {
                    self.actions.remove(last);
                }
                _ => {}
            }
        }
    }

    /// The pass up to `at`, while it goes on: each button that is down stays down.
    #[must_use]
    pub fn so_far(&self, at: Duration) -> Self {
        Self {
            end: Some(at),
            ..self.clone()
        }
    }

    /// Each action with its thing, in the order of the presses.
    pub fn actions(&self) -> impl Iterator<Item = (Thing, Action)> {
        (self.actions.iter()).filter_map(|action| {
            Some((
                self.things.get(usize::from(action.thing))?.clone(),
                action.clone(),
            ))
        })
    }

    pub fn is_empty(&self) -> bool {
        self.actions.is_empty()
    }

    /// A new action on `thing`. A move of its fader ends there.
    fn push(&mut self, at: Duration, thing: Thing, did: Did) -> usize {
        let thing = place_of(&mut self.things, thing);
        let at = millis(at);
        let of = |place: &usize| self.actions.get(*place).map(|action| action.thing);
        self.moves.retain(|(place, _)| of(place) != Some(thing));
        self.actions.push(Action {
            at,
            thing,
            did,
            over: None,
            then: Vec::new(),
        });
        self.actions.len() - 1
    }

    /// The place of the last action of `thing`.
    fn last_of(&self, thing: &Thing) -> Option<usize> {
        (self.actions.iter()).rposition(|action| {
            let of = self.things.get(usize::from(action.thing));
            of.is_some_and(|of| of.is(thing))
        })
    }

    /// The On at `place` of `actions`.
    fn start(&mut self, place: usize) -> Option<&mut Start> {
        if let Did::On(start) = &mut self.actions.get_mut(place)?.did {
            Some(start)
        } else {
            None
        }
    }

    /// The place of the On whose button is down for `stack`: the button counts no more.
    fn let_go(&mut self, stack: u16) -> Option<usize> {
        let at = (self.down.iter()).position(|(down, ..)| *down == stack)?;
        Some(self.down.swap_remove(at).1)
    }

    /// The On at `place` ends at `at`: the operator held it, and with the length 0 no take gets it. One that was on before the pass, or that
    /// has a level or a cue of its own, keeps them and gets an Off.
    fn hold(&mut self, place: usize, at: Duration, at_once: bool) {
        let Some(action) = self.actions.get_mut(place) else {
            return;
        };
        if let Did::On(start) = action.did
            && start
                != (Start {
                    full: start.full,
                    ..Start::default()
                })
        {
            let of = action.thing;
            if let Some(thing) = self.things.get(usize::from(of)).cloned() {
                self.push(at, thing, Did::Off { at_once });
            }
            return;
        }
        let Action { at: start, did, .. } = action;
        if let Did::On(Start { full, .. }) = *did {
            *did = Did::Held {
                length: millis(at).saturating_sub(*start),
                full,
                at_once,
            };
        }
    }
}

const fn stack(stack: u16, name: Text) -> Thing {
    let stack = Some(stack);
    Thing::Stack { stack, name }
}

/// The place of `thing` in `things`, where it comes last when it is new. A cue stack takes the name
/// of `thing`.
pub(crate) fn place_of(things: &mut Vec<Thing>, thing: Thing) -> u16 {
    let same = things.iter().position(|other| thing.is(other));
    let place = same.unwrap_or(things.len());
    match things.get_mut(place) {
        Some(at) => *at = thing,
        None => things.push(thing),
    }
    u16::try_from(place).unwrap_or(u16::MAX)
}

impl Action {
    /// `did` at the song time `at` in ms, with the first thing.
    pub(crate) const fn new(at: u32, did: Did) -> Self {
        Self {
            at,
            thing: 0,
            did,
            over: None,
            then: Vec::new(),
        }
    }

    /// The action for the thing at the place `thing`.
    pub(crate) fn of(self, thing: u16) -> Self {
        Self { thing, ..self }
    }

    pub(crate) fn at(&self) -> Duration {
        ms(self.at)
    }

    /// The song times in ms up to which its thing is over what other actions do, in the order of time.
    pub(crate) fn ends_over(&self) -> impl DoubleEndedIterator<Item = u32> {
        (self.over.iter().chain(&self.then)).map(|over| self.at.saturating_add(*over))
    }

    /// The action, with its thing over what other actions do up to each of the song times `ends`, which
    /// are in the order of time.
    pub(crate) fn with_over(self, ends: impl IntoIterator<Item = u32>) -> Self {
        let mut ends = (ends.into_iter())
            .filter_map(|end| end.checked_sub(self.at))
            .filter(|over| *over > 0);
        Self {
            over: ends.next(),
            then: ends.collect(),
            ..self
        }
    }

    /// The layer of its thing at its start.
    pub(crate) fn layer(&self) -> PassLayer {
        PassLayer(self.ends_over().rev().map(ms).collect())
    }

    /// Whether the song time `at` is in the action.
    pub(crate) fn during(&self, at: Duration) -> bool {
        self.at() <= at && at <= ms(self.end())
    }

    /// The song time in ms at which the operator let the thing go.
    pub(crate) fn end(&self) -> u32 {
        let length = match &self.did {
            Did::Held { length, .. } => *length,
            Did::Line(line) => line.length(),
            Did::Values(values) => values.length(),
            Did::On(_)
            | Did::Off { .. }
            | Did::Go { .. }
            | Did::Back { .. }
            | Did::GoTo { .. }
            | Did::Apply { .. }
            | Did::Release
            | Did::ReleaseAll => 0,
        };
        self.at.saturating_add(length)
    }

    /// What the action still does from the song time `at` in ms on, as an action there. One that comes
    /// later stays.
    pub(crate) fn later(self, at: u32) -> Self {
        let gone = at.saturating_sub(self.at);
        if gone == 0 {
            return self;
        }
        let rest = |time: u32| time.saturating_sub(gone);
        let did = match self.did {
            Did::On(start) => Did::On(Start {
                age: start.age.saturating_add(gone),
                full: start.full.map(rest).filter(|full| *full > 0),
                ..start
            }),
            Did::Held {
                length,
                full,
                at_once,
            } => Did::Held {
                length: rest(length).max(1),
                full: full.map(rest),
                at_once,
            },
            Did::Line(line) => Did::Line(line.after(gone)),
            Did::Values(values) => Did::Values(values.after(gone)),
            Did::Apply { fade } => Did::Apply { fade: rest(fade) },
            did @ (Did::Off { .. }
            | Did::Go { .. }
            | Did::Back { .. }
            | Did::GoTo { .. }
            | Did::Release
            | Did::ReleaseAll) => did,
        };
        Self { at, did, ..self }
    }

    /// The action, which the hand lets go at the song time `at` in ms at the latest.
    pub(crate) fn cut(self, at: u32) -> Self {
        let most = at.saturating_sub(self.at);
        if self.end() <= at {
            return self;
        }
        let did = match self.did {
            Did::Held { full, at_once, .. } => Did::Held {
                length: most,
                full,
                at_once,
            },
            Did::Line(line) => Did::Line(line.up_to(most)),
            Did::Values(values) => Did::Values(values.up_to(most)),
            did @ (Did::On(_)
            | Did::Off { .. }
            | Did::Go { .. }
            | Did::Back { .. }
            | Did::GoTo { .. }
            | Did::Apply { .. }
            | Did::Release
            | Did::ReleaseAll) => did,
        };
        Self { did, ..self }
    }
}

impl Take {
    pub(crate) fn thing(&self, action: &Action) -> Option<&Thing> {
        self.things.get(usize::from(action.thing))
    }

    /// The take with no rest of an older take in a song with this `beat`. A rest is a time under a
    /// quarter of a beat in which a cue stack is on that goes on from before, or that stops at once.
    /// What comes in that time comes at its end, so the light before it goes on up to there. No cue
    /// stack goes on and off at 1 song time. A press of the operator stays, also a short one.
    #[must_use]
    pub fn without_rests(mut self, beat: Duration) -> Self {
        self.actions
            .sort_by_key(|action| (action.at, matches!(action.did, Did::On(_))));
        self.once_at_each_time();
        let short = millis(beat / 4);
        let mut on: BTreeMap<u16, (u32, bool)> = BTreeMap::new();
        let mut rests = Vec::new();
        for action in &self.actions {
            match action.did {
                Did::On(start) => {
                    on.entry(action.thing).or_insert((action.at, start.age > 0));
                }
                Did::Off { at_once } => {
                    if let Some((from, goes_on)) = on.remove(&action.thing)
                        && action.at - from < short
                        && (goes_on || at_once)
                    {
                        rests.push(from..action.at);
                    }
                }
                Did::Held { .. }
                | Did::Line(_)
                | Did::Go { .. }
                | Did::Back { .. }
                | Did::GoTo { .. }
                | Did::Apply { .. }
                | Did::Values(_)
                | Did::Release
                | Did::ReleaseAll => {}
            }
        }
        if rests.is_empty() {
            return self;
        }
        for action in &mut self.actions {
            // a press that he held is his own, however short
            if !matches!(action.did, Did::Held { .. })
                && let Some(rest) = rests.iter().find(|rest| rest.contains(&action.at))
            {
                *action = action.clone().later(rest.end);
            }
        }
        self.actions.sort_by_key(|action| action.at);
        self.once_at_each_time();
        self
    }

    /// Keeps the last On or Off of each thing at each song time. Of an On and an Off that were at
    /// 1 time before, that is the On, as the replay takes the Off first.
    fn once_at_each_time(&mut self) {
        let switches = |action: &Action| matches!(action.did, Did::On(_) | Did::Off { .. });
        let mut seen = BTreeSet::new();
        let mut kept = Vec::new();
        for (place, action) in self.actions.iter().enumerate().rev() {
            if switches(action) && !seen.insert((action.at, action.thing)) {
                continue;
            }
            kept.push(place);
        }
        let mut places = kept.into_iter().rev().peekable();
        let mut place = 0;
        self.actions.retain(|_| {
            let keeps = places.next_if_eq(&place).is_some();
            place += 1;
            keeps
        });
    }

    /// The place of the cue stack `stack` in the things of the take.
    pub(crate) fn place_of_stack(&self, stack: u16) -> Option<u16> {
        let place = (self.things.iter()).position(|thing| thing.stack() == Some(stack))?;
        u16::try_from(place).ok()
    }

    /// The cue stacks of the take that are in the show.
    pub(crate) fn stacks(&self) -> impl Iterator<Item = u16> {
        self.things.iter().filter_map(Thing::stack)
    }

    /// The cue stacks `gone` leave the show: each keeps its actions and its last name of `name`.
    pub(crate) fn remove(&mut self, gone: &[u16], last: impl Fn(u16) -> Option<Text>) {
        for thing in &mut self.things {
            if let Thing::Stack { stack, name } = thing
                && let Some(left) = stack.take_if(|stack| gone.contains(stack))
            {
                *name = last(left).unwrap_or(*name);
            }
        }
    }

    /// A group or a palette has another name. The actions of one that goes do nothing.
    pub(crate) fn rename(&mut self, change: NameChange) {
        for thing in &mut self.things {
            thing.rename(change);
        }
    }

    /// The levels of each master, and of Blackout, which is on at 0.
    pub(crate) fn masters(&self) -> Vec<(Thing, Levels)> {
        let mut masters: BTreeMap<u16, Levels> = BTreeMap::new();
        for action in &self.actions {
            let line = match (self.thing(action), &action.did) {
                (Some(Thing::Blackout), Did::On(_)) => Line::still(0),
                (Some(Thing::Blackout), Did::Off { .. }) => Line::still(u8::MAX),
                (Some(Thing::GrandMaster | Thing::GroupMaster(_)), Did::Line(line)) => line.clone(),
                _ => continue,
            };
            let levels = masters.entry(action.thing).or_default();
            levels.push(ms(action.at), line);
        }
        (masters.into_iter())
            .filter_map(|(thing, levels)| {
                Some((self.things.get(usize::from(thing))?.clone(), levels))
            })
            .collect()
    }
}

impl Thing {
    /// Its slot of the modifiers ([`engine_core::State::level`]): `None` for a cue stack. `group` gives
    /// the place of the group master of a group.
    pub fn modifier(&self, group: impl Fn(&Text) -> Option<usize>) -> Option<usize> {
        match self {
            Self::GrandMaster => Some(MASTER),
            Self::Blackout => Some(BLACKOUT),
            Self::GroupMaster(name) => Some(GROUP_MASTER + group(name)?),
            Self::Stack { .. } | Self::Palette { .. } | Self::Programmer { .. } | Self::All => None,
        }
    }

    /// The number of the cue stack in the show.
    pub(crate) const fn stack(&self) -> Option<u16> {
        match self {
            Self::Stack { stack, .. } => *stack,
            Self::GroupMaster(_)
            | Self::GrandMaster
            | Self::Blackout
            | Self::Palette { .. }
            | Self::Programmer { .. }
            | Self::All => None,
        }
    }
}

pub(crate) fn ms(time: u32) -> Duration {
    Duration::from_millis(u64::from(time))
}

impl PassLayer {
    /// The layer at `at`: each pass that ended comes down to the passes below it that did not.
    pub(crate) fn at(&self, at: Duration) -> Self {
        Self(self.ends().take_while(|end| *end > at).collect())
    }

    /// The song times at which it changes, the latest first.
    pub(crate) fn ends(&self) -> impl DoubleEndedIterator<Item = Duration> {
        self.0.iter().copied()
    }

    /// The song time from which it is what it is at `at`: 0 when no pass ended before.
    pub(crate) fn since(&self, at: Duration) -> Duration {
        self.ends().find(|end| *end <= at).unwrap_or_default()
    }

    /// Whether a thing of this layer stays as it is after an action at `at`, whose own thing has the
    /// layer `own`.
    pub(crate) fn stays(&self, (at, own): (Duration, &Self)) -> bool {
        self.at(at) > own.at(at)
    }
}
