//! All passes of 1 use of Record live in a song (RECORD-LIVE), and the take that they give. Only
//! calculations.
//!
//! ```text
//! the passes, in the order of the recording --> parts, in the order of the song, none over another
//! parts that touch --> 1 part, in which a thing that stays on starts 1 time --> each part over the take
//! ```
//!
//! The last time counts: where 2 passes have the same song time, the later one has it alone.

use crate::line::Line;
use crate::replay::{Press, Stacks, Step, TakeRun};
use crate::song_show::millis;
use crate::take::{Action, Deed, Did, Pass, Start, Take, Thing, ms, place_of};
use alloc::collections::BTreeMap;
use alloc::vec::Vec;
use core::ops::Range;
use core::time::Duration;
use engine_core::Text;

/// A piece of an earlier pass that is shorter than this comes from the time between 2 pictures, or from
/// a press that was for the next beat.
const PIECE: u32 = 100;

/// The beats that a pass lasts at least when the operator does nothing in it.
const BEATS: u32 = 4;

/// The parts of `passes` in the order of the song, with a gap between each 2 of them. Each part has at its
/// start all that is on there, and an Off for each thing that an earlier part left on. Where the song
/// jumped away, all that is on goes off.
pub(crate) fn joined(passes: &[Pass], stacks: &impl Stacks) -> Vec<Pass> {
    let mut parts: Vec<Pass> = Vec::new();
    for pass in passes.iter().map(Pass::with_lengths) {
        let (start, end) = (pass.starts(), pass.ends());
        let mut next = Vec::new();
        // the end of what has its place before the pass
        let mut free = 0;
        for part in parts {
            let (from, to) = (part.starts(), part.ends());
            if to <= start || from >= end {
                free = if to <= start { free.max(to) } else { free };
                next.push(part);
                continue;
            }
            let goes_on = to > start.saturating_add(PIECE);
            let cut = start.saturating_sub(if goes_on { PIECE } else { 0 });
            if from <= start {
                free = start;
            }
            if to > end.saturating_add(PIECE) {
                next.push(part.after(end, stacks));
            }
            if from < cut {
                next.push(part.up_to(cut));
            }
        }
        next.push(pass.not_before(free));
        next.sort_by_key(Pass::starts);
        parts = next;
    }
    let mut all = Parts::default();
    for part in parts {
        let goes_on = (all.last.as_ref())
            .is_some_and(|last| has_all(passes, last.ends()..part.starts().saturating_sub(PIECE)));
        all.add(part, goes_on, stacks);
    }
    all.end_last(stacks);
    all.ended
}

/// Whether `passes` have each song time of `gap` in ms. An earlier pass loses a piece at each jump, so there
/// can be a gap in the parts where the song ran on.
fn has_all(passes: &[Pass], gap: Range<u32>) -> bool {
    let mut at = gap.start;
    while at < gap.end {
        let here = passes.iter().filter(|pass| pass.starts() <= at);
        match here.map(Pass::ends).max().filter(|end| *end > at) {
            Some(end) => at = end,
            None => return false,
        }
    }
    true
}

/// The parts of a recording while they come in the order of the song.
#[derive(Default)]
struct Parts {
    ended: Vec<Pass>,
    /// All actions of `ended`.
    earlier: Take,
    /// The part that the next one can go on.
    last: Option<Pass>,
}

impl Parts {
    /// `part` comes next, and `goes_on` says that the song ran on from the last one.
    fn add(&mut self, mut part: Pass, goes_on: bool, stacks: &impl Stacks) {
        let start = part.starts();
        if let Some(last) = self.last.take_if(|_| goes_on) {
            let mut earlier = self.earlier.clone();
            earlier.add(&last);
            part.let_go_at_start(&earlier, &earlier.on_at(start, stacks));
            self.last = Some(last.then(&part, &earlier, stacks));
        } else {
            self.end_last(stacks);
            part.let_go_at_start(&self.earlier, &self.earlier.on_at(start, stacks));
            self.last = Some(part);
        }
    }

    /// No other part goes on the last one.
    fn end_last(&mut self, stacks: &impl Stacks) {
        let Some(mut part) = self.last.take() else {
            return;
        };
        if part.has_jumped() {
            part = part.without_late_press();
            part.let_go_at_jump(&self.earlier, stacks);
            part = part.with_lengths();
        }
        self.earlier.add(&part);
        self.ended.push(part);
    }
}

impl Pass {
    /// What the operator has on at the engine time `now` goes into the start of the pass: `hand` is all
    /// that he did since Record live went on, in engine time. A palette and a value start where the song
    /// was when he set them, as `place` gives it, and a master starts with the pass.
    #[must_use]
    pub fn with_hand(
        mut self,
        hand: &Self,
        now: Duration,
        place: impl Fn(Duration) -> Duration,
    ) -> Self {
        let all = hand.as_take();
        let now = millis(now);
        for action in all.masters_at(now) {
            if let Some(thing) = all.thing(action) {
                self.has_master(thing);
                self.add_action(action.clone().later(now), self.starts(), thing.clone());
            }
        }
        for action in all.values_at(now) {
            if let Some(thing) = all.thing(action) {
                let last = action.end().min(now);
                let at = millis(place(ms(last)));
                self.add_action(action.clone().later(last), at, thing.clone());
            }
        }
        self.holds_as(hand);
        self
    }

    /// The operator did `deed` after the end of the pass, which another master song ended, while the people
    /// still hear its song. When `deed` stops or releases what the pass has on, the pass has it up to `at`.
    /// Each other deed changes nothing.
    pub fn let_go_later(&mut self, at: Duration, deed: &Deed, name: impl Fn(u16) -> Text) {
        let at = at.max(ms(self.ends()));
        let mut next = self.clone();
        next.press(at, deed.clone(), name);
        next.end_as(millis(at));
        let own = self.as_take();
        let stack_is_on = |number| own.has_on(|thing| thing.stack() == Some(number), 0);
        let values_go = || own.held() != next.as_take().held();
        let stops = match deed {
            Deed::Off { stack, .. } | Deed::Up { stack, .. } | Deed::Level { stack, level: 0 } => {
                stack_is_on(*stack)
            }
            // a master is let go at full
            Deed::Master { level: u8::MAX } => {
                own.has_on(|thing| *thing == Thing::GrandMaster, u8::MAX)
            }
            Deed::GroupMaster {
                group,
                level: u8::MAX,
            } => own.has_on(|thing| *thing == Thing::GroupMaster(*group), u8::MAX),
            Deed::Release { .. } => values_go(),
            Deed::ReleaseAll => values_go() || own.stacks().any(stack_is_on),
            Deed::On { .. }
            | Deed::Tap { .. }
            | Deed::Shows { .. }
            | Deed::Level { .. }
            | Deed::Go { .. }
            | Deed::Back { .. }
            | Deed::GoTo { .. }
            | Deed::Master { .. }
            | Deed::GroupMaster { .. }
            | Deed::Blackout { .. }
            | Deed::Palette { .. }
            | Deed::Value { .. }
            | Deed::Named(_) => false,
        };
        if stops {
            *self = next;
        }
    }

    /// The song goes on at the song time `at` after the end of the pass: whether it jumped there.
    pub fn goes_on_at(&mut self, at: Duration) {
        let jumped = self.ends().abs_diff(millis(at)) > PIECE;
        *self = core::mem::take(self).jumped(jumped);
    }

    /// Whether the desk stores the pass: the operator did something in it, or it lasts some beats.
    pub fn counts(&self) -> bool {
        let beat = crate::song_show::beat_of(self.song());
        let length = ms(self.ends().saturating_sub(self.starts()));
        self.has_press() || length + ms(PIECE) >= beat * BEATS
    }

    /// The pass without each thing that started and stopped at 1 song time, as while its deck stood. The
    /// replay takes a stop before a start of the same time, so the thing would play on.
    fn with_lengths(&self) -> Self {
        let all = self.as_take();
        // by song time, each with its place in the pass: only actions of 1 song time stop each other here
        let mut kept: BTreeMap<u32, Vec<(usize, &Action)>> = BTreeMap::new();
        for (place, action) in all.actions.iter().enumerate() {
            let here = kept.entry(action.at).or_default();
            let (gone, stay): (Vec<_>, Vec<_>) = core::mem::take(here)
                .into_iter()
                .partition(|(_, old)| all.stops(action, old));
            *here = stay;
            let held = |(_, old): &(usize, &Action)| all.thing(old).and_then(Thing::held).is_some();
            // one with an age was on before
            let started =
                || (gone.iter()).any(|(_, old)| matches!(old.did, Did::On(on) if on.age == 0));
            let whole = matches!(action.did, Did::Held { length: 0, .. })
                || matches!(action.did, Did::Off { .. }) && started()
                || action.did == Did::Release
                    && !gone.is_empty()
                    && !kept.values().flatten().any(held);
            if !whole {
                kept.entry(action.at).or_default().push((place, action));
            }
        }
        let mut kept: Vec<_> = kept.into_values().flatten().collect();
        kept.sort_unstable_by_key(|(place, _)| *place);
        let kept = (kept.into_iter())
            .filter_map(|(_, action)| Some((all.thing(action)?.clone(), action.clone())));
        let mut pass = self.with_actions(self.starts(), kept);
        pass.end_as(self.ends());
        pass.jumped(self.has_jumped())
    }

    /// This pass and then `next`, which starts where it ends. What is on at the end of this one and at the
    /// start of `next` stays on and does not start again. `earlier` is all up to the end of this pass.
    fn then(mut self, next: &Self, earlier: &Take, stacks: &impl Stacks) -> Self {
        let mut actions: Vec<(Thing, Action)> = next.actions().collect();
        self.stacks_go_on(next, &mut actions, earlier, stacks);
        others_go_on(next.starts(), &mut actions, earlier);
        for (thing, action) in actions {
            let at = action.at;
            self.add_action(action, at, thing);
        }
        self.end_as(next.ends());
        self.jumped(next.has_jumped())
    }

    /// Takes the start of each cue stack that stays on from `actions`, those of `next`. When its fader has
    /// another level than before, this level stays.
    fn stacks_go_on(
        &mut self,
        next: &Self,
        actions: &mut Vec<(Thing, Action)>,
        earlier: &Take,
        stacks: &impl Stacks,
    ) {
        let start = next.starts();
        let had = earlier.runs(stacks);
        let has = next.as_take().runs(stacks);
        for run in has.iter().filter(|run| run.on <= ms(start)) {
            let stack = run.run.stack;
            let was = (had.iter()).rfind(|was| was.run.stack == stack);
            let Some(was) = was.filter(|was| was.goes_on_as(run, start, stacks)) else {
                continue;
            };
            if was.run.stops() <= ms(start) && !self.holds_on(stack) {
                continue;
            }
            let level = |of: &TakeRun| of.levels.at(ms(start)).map_or(u8::MAX, |(_, level)| level);
            let moved = (level(was) != level(run)).then(|| Did::Line(Line::still(level(run))));
            actions.retain_mut(|(thing, action)| {
                if thing.stack() != Some(stack) || action.at > start {
                    return true;
                }
                match (&action.did, &moved) {
                    (Did::On(_), Some(moved)) => {
                        action.did = moved.clone();
                        true
                    }
                    (Did::On(_) | Did::Go { .. } | Did::Back { .. } | Did::GoTo { .. }, _) => false,
                    _ => true,
                }
            });
        }
    }

    /// The cue stack `stack` stays on when its button was down at the end of the pass. Gives whether it was
    /// so.
    fn holds_on(&mut self, stack: u16) -> bool {
        let of = |(thing, action): &(Thing, Action)| {
            thing.stack() == Some(stack) && !matches!(action.did, Did::Line(_))
        };
        let mut actions: Vec<(Thing, Action)> = self.actions().collect();
        let Some(place) = actions.iter().rposition(of) else {
            return false;
        };
        let Some((_, last)) = actions.get_mut(place) else {
            return false;
        };
        if last.end().saturating_add(PIECE) < self.ends() {
            return false;
        }
        if let Did::Held { full, .. } = last.did {
            last.did = Did::On(Start {
                full,
                ..Start::default()
            });
        } else if matches!(last.did, Did::Off { .. }) {
            actions.remove(place);
        } else {
            return false;
        }
        let (start, end, jumped) = (self.starts(), self.ends(), self.has_jumped());
        *self = self.with_actions(start, actions.into_iter());
        self.end_as(end);
        *self = core::mem::take(self).jumped(jumped);
        true
    }

    /// The pass, where the song jumped away at its end, without each cue stack that started just before
    /// that: the press was for the place where the song landed.
    fn without_late_press(self) -> Self {
        let (start, end) = (self.starts(), self.ends());
        let late = |action: &Action| {
            let starts = matches!(action.did, Did::On(on) if on.age == 0);
            let is_cut = matches!(action.did, Did::Held { .. }) && action.end() >= end;
            end.saturating_sub(action.at) < PIECE && (starts || is_cut)
        };
        let kept =
            (self.actions()).filter(|(thing, action)| thing.stack().is_none() || !late(action));
        let mut pass = self.with_actions(start, kept);
        pass.end_as(end);
        pass.jumped(self.has_jumped())
    }

    /// The part of the pass before the song time `at`. A press that it cuts to a short piece goes.
    fn up_to(&self, at: u32) -> Self {
        let kept = (self.actions()).filter_map(|(thing, action)| {
            let (whole, action) = (action.end(), action.clone().cut(at));
            let held = matches!(action.did, Did::Held { .. });
            let piece = held && whole > at && at.saturating_sub(action.at) < PIECE;
            (action.at < at && !piece).then_some((thing, action))
        });
        let mut part = self.with_actions(self.starts(), kept);
        part.end(ms(at));
        part
    }

    /// The part of the pass from the song time `at` on, which starts with all that was on there.
    fn after(&self, at: u32, stacks: &impl Stacks) -> Self {
        let all = self.as_take();
        let on = (all.on_at(at, stacks).into_iter())
            .filter_map(|action| Some((all.thing(&action)?.clone(), action)));
        let later = self.actions().filter(|(_, action)| action.at >= at);
        let mut part = self.with_actions(at, on.chain(later));
        part.end(ms(self.ends()));
        part.jumped(self.has_jumped())
    }

    /// The pass, in which nothing starts before the song time `at`.
    fn not_before(self, at: u32) -> Self {
        let start = self.starts();
        let end = self.ends();
        let jumped = self.has_jumped();
        let actions = (self.actions()).map(|(thing, action)| (thing, action.later(at)));
        let mut pass = self.with_actions(start, actions);
        pass.end_as(end);
        pass.jumped(jumped)
    }

    /// Each thing of `left`, which the parts before have on, goes off at the start, when the pass does
    /// not have it on there.
    fn let_go_at_start(&mut self, earlier: &Take, left: &[Action]) {
        let start = self.starts();
        for action in left {
            let Some(thing) = earlier.thing(action) else {
                continue;
            };
            let has = (self.actions()).any(|(of, action)| action.at <= start && of.same(thing));
            if let Some((thing, did)) = off(thing).filter(|_| !has) {
                self.add_action(Action::new(start, did), start, thing);
            }
        }
    }

    /// The song jumps away at the end of the pass: each thing that is on goes off there, and each master
    /// has the level again that it had first, here or in the parts before (`earlier`). The pass ends 1 ms
    /// later, so it still has these actions.
    fn let_go_at_jump(&mut self, earlier: &Take, stacks: &impl Stacks) {
        let end = self.ends();
        let own = self.as_take();
        // a press at the same time came before it
        let mut on = own.on_at(end.saturating_add(1), stacks);
        on.dedup_by_key(|action| action.thing);
        for action in &on {
            let Some(thing) = own.thing(action) else {
                continue;
            };
            let first = || {
                earlier
                    .first_level(thing)
                    .or_else(|| own.first_level(thing))
            };
            let level = || Some((thing.clone(), Did::Line(Line::still(first()?))));
            let goes = off(thing).or_else(level);
            if let Some((thing, did)) = goes.filter(|(_, did)| *did != action.did) {
                self.add_action(Action::new(end, did), end, thing);
            }
        }
        self.end_as(end.saturating_add(1));
    }

    /// Whether `action` is of the end of the pass, where the song jumped away.
    fn is_at_jump(&self, action: &Action) -> bool {
        self.has_jumped() && action.at.saturating_add(1) == self.ends()
    }

    /// The pass as it goes over the take `below`, which was `first` before the recording. Release all lets
    /// go of what the pass has on, and then the song has these things of `first` again: gives the actions
    /// for that too. A jump away does the same.
    pub(crate) fn over_take(
        &self,
        (first, below): (&Take, &Take),
        stacks: &impl Stacks,
    ) -> (Take, Vec<Action>) {
        let mut hand = below.clone();
        hand.actions.clear();
        let mut back = Vec::new();
        for (thing, action) in self.actions() {
            let at = action.at;
            if action.did != Did::ReleaseAll {
                if self.is_at_jump(&action) {
                    let had = first.on_at(at, stacks).into_iter();
                    let had =
                        had.filter(|old| first.thing(old).is_some_and(|of| of.shares(&thing)));
                    let before = back.len();
                    back.extend(had);
                    // a master has 1 level, so it has the one of the take
                    if back.len() > before && thing.is_master() {
                        continue;
                    }
                }
                let thing = place_of(&mut hand.things, thing);
                hand.actions.push(Action { thing, ..action });
                continue;
            }
            // a press at the same time came before it
            let mut on = hand.on_at(at.saturating_add(1), stacks);
            on.dedup_by_key(|action| action.thing);
            let gone: Vec<(Thing, Did)> = (on.iter())
                .filter_map(|action| hand.thing(action))
                .filter(|thing| !thing.is_master())
                .filter_map(off)
                .collect();
            let had = first.on_at(at, stacks).into_iter();
            back.extend(had.filter(|old| {
                let of = first.thing(old);
                (gone.iter()).any(|(gone, _)| of.is_some_and(|of| of.shares(gone)))
            }));
            for (thing, did) in gone {
                let thing = place_of(&mut hand.things, thing);
                (hand.actions).push(Action::new(at, did).of(thing));
            }
        }
        (hand, back)
    }
}

/// Takes from `actions`, those of a part from the song time `start` in ms on, each master and the values
/// of the programmer that are there as `earlier` has them.
fn others_go_on(start: u32, actions: &mut Vec<(Thing, Action)>, earlier: &Take) {
    let as_now = |had: Vec<&Action>| -> Vec<(Thing, Did)> {
        let now = |action: &Action| {
            let thing = earlier.thing(action)?.clone();
            Some((thing, action.clone().later(start).did))
        };
        had.into_iter().filter_map(now).collect()
    };
    let masters = as_now(earlier.masters_at(start));
    let values = as_now(earlier.values_at(start));
    let is_on = |did: &Did| matches!(did, Did::On(_));
    actions.retain(|(thing, action)| {
        let same = |(was, did): &(Thing, Did)| {
            was == thing && (*did == action.did || is_on(did) && is_on(&action.did))
        };
        action.at > start || !thing.is_master() || !masters.iter().any(same)
    });
    let sets = |action: &Action| {
        action.at <= start && matches!(action.did, Did::Apply { .. } | Did::Values(_))
    };
    // a later value can be over an earlier one, so the order is a part of it
    let mut values = values.iter();
    let same = (actions.iter().filter(|(_, action)| sets(action)))
        .all(|(thing, action)| values.any(|(was, did)| was == thing && *did == action.did));
    if same {
        actions.retain(|(_, action)| !sets(action));
    }
}

impl TakeRun {
    /// Whether `next`, which is on at the song time `start` in ms, only goes on with this: it shows the
    /// same cue, and it stops by itself at the same time.
    fn goes_on_as(&self, next: &Self, start: u32, stacks: &impl Stacks) -> bool {
        let ends = |of: &Self| {
            let pass = stacks.pass(of.run.stack)?;
            Some((of.run.start + pass).saturating_sub(of.run.age))
        };
        let same_end = ends(self)
            .zip(ends(next))
            .is_none_or(|(was, next)| was.abs_diff(next) <= ms(PIECE));
        same_end && stacks.cues(self, ms(start)) == stacks.cues(next, ms(start))
    }
}

/// How `thing` goes off: `None` for a master, which has no off.
fn off(thing: &Thing) -> Option<(Thing, Did)> {
    match thing {
        Thing::Stack { .. } | Thing::Blackout => Some((thing.clone(), Did::Off { at_once: true })),
        // a palette also gives values of other properties
        Thing::Palette { target, .. } => Some((
            Thing::Programmer {
                target: Some(target.clone()),
                property: None,
            },
            Did::Release,
        )),
        Thing::Programmer { .. } => Some((thing.clone(), Did::Release)),
        Thing::GroupMaster(_) | Thing::GrandMaster | Thing::All => None,
    }
}

impl Take {
    /// The actions of `pass` come last.
    fn add(&mut self, pass: &Pass) {
        for (thing, action) in pass.actions() {
            let thing = place_of(&mut self.things, thing);
            self.actions.push(Action { thing, ..action });
        }
    }

    /// The actions at the song time `at` in ms that give all that the take has on there.
    pub(crate) fn on_at(&self, at: u32, stacks: &impl Stacks) -> Vec<Action> {
        let runs = self.runs(stacks);
        let on = runs
            .iter()
            .filter(|run| run.on < ms(at) && ms(at) < run.run.stops());
        let stacks = on.flat_map(|run| self.stack_at(run, at));
        let others = self.masters_at(at).into_iter().chain(self.values_at(at));
        stacks
            .chain(others.map(|action| action.clone().later(at)))
            .collect()
    }

    /// The actions at `at` for a cue stack that is on: its start, each Go and Back since then, and what
    /// the hand still does with it.
    fn stack_at(&self, of: &TakeRun, at: u32) -> Vec<Action> {
        let Some(thing) = self.place_of_stack(of.run.stack) else {
            return Vec::new();
        };
        let here = ms(at);
        let level = of.levels.at(here).map_or(u8::MAX, |(_, level)| level);
        let start = Start {
            age: millis(of.run.age + here.saturating_sub(of.run.start)),
            cues: of.cues,
            cue: of.cue,
            level: (level < u8::MAX).then_some(level),
            full: (of.run.full != Duration::MAX)
                .then(|| millis(of.run.full).checked_sub(at))
                .flatten(),
        };
        let step = |press: &Press| match press.step {
            Step::Go { row } => Did::Go { row },
            Step::Back { row } => Did::Back { row },
            Step::GoTo { cue } => Did::GoTo { cue },
        };
        let steps = (of.presses.iter()).filter(|press| press.at < here);
        let own = |action: &&Action| action.thing == thing && action.at < at && at < action.end();
        let goes_on = (self.actions.iter()).filter(own).filter_map(|action| {
            let did = match action.did {
                Did::Held { at_once, .. } => Did::Off { at_once },
                Did::Line(_) => return Some(action.clone().later(at)),
                Did::On(_)
                | Did::Off { .. }
                | Did::Go { .. }
                | Did::Back { .. }
                | Did::GoTo { .. }
                | Did::Apply { .. }
                | Did::Values(_)
                | Did::Release
                | Did::ReleaseAll => return None,
            };
            Some(Action::new(action.end(), did).of(thing))
        });
        core::iter::once(Did::On(start))
            .chain(steps.map(step))
            .map(|did| Action::new(at, did).of(thing))
            .chain(goes_on)
            .collect()
    }

    /// The level that the master `thing` had first.
    fn first_level(&self, thing: &Thing) -> Option<u8> {
        let mut own = (self.actions.iter()).filter(|action| self.thing(action) == Some(thing));
        own.find_map(|action| {
            if let Did::Line(line) = &action.did {
                Some(line.level(0))
            } else {
                None
            }
        })
    }

    /// Whether the thing that `is` names is on after all actions: a cue stack that no Off, release or
    /// Release all ended, or a master whose fader is not at `rest`, its level when it is let go.
    fn has_on(&self, is: impl Fn(&Thing) -> bool, rest: u8) -> bool {
        let last = (self.actions.iter()).rev().find_map(|action| {
            let named = self.thing(action).is_some_and(&is);
            match &action.did {
                Did::ReleaseAll if rest == 0 => Some(false),
                Did::On(_) if named => Some(true),
                Did::Off { .. } | Did::Held { .. } if named => Some(false),
                Did::Line(line) if named => Some(line.level(line.length()) != rest),
                Did::On(_)
                | Did::Off { .. }
                | Did::Held { .. }
                | Did::Line(_)
                | Did::Go { .. }
                | Did::Back { .. }
                | Did::GoTo { .. }
                | Did::Apply { .. }
                | Did::Values(_)
                | Did::Release
                | Did::ReleaseAll => None,
            }
        });
        last.unwrap_or(false)
    }

    /// The actions that give the values that the programmer holds after all actions.
    fn held(&self) -> Vec<Action> {
        self.values_at(u32::MAX).into_iter().cloned().collect()
    }

    /// The last action of each master before `at`, and the On of Blackout while it is on.
    fn masters_at(&self, at: u32) -> Vec<&Action> {
        let mut last: Vec<&Action> = Vec::new();
        for action in self.actions.iter().filter(|action| action.at < at) {
            if self.thing(action).is_some_and(Thing::is_master) {
                last.retain(|other| other.thing != action.thing);
                last.push(action);
            }
        }
        last.retain(|action| !matches!(action.did, Did::Off { .. }));
        last
    }

    /// The actions before `at` that give the values that the programmer holds at `at`.
    fn values_at(&self, at: u32) -> Vec<&Action> {
        let mut held: Vec<&Action> = Vec::new();
        for action in self.actions.iter().filter(|action| action.at < at) {
            match action.did {
                Did::Apply { .. } | Did::Values(_) => {
                    let same = |other: &&Action| other.thing != action.thing;
                    held.retain(same);
                    held.push(action);
                }
                Did::Release | Did::ReleaseAll => {
                    let part = self.release(&mut held, action);
                    held.extend(part.then_some(action));
                }
                Did::On(_)
                | Did::Off { .. }
                | Did::Held { .. }
                | Did::Line(_)
                | Did::Go { .. }
                | Did::Back { .. }
                | Did::GoTo { .. } => {}
            }
        }
        held
    }

    /// The cue stacks that are not in the show, of those of the take.
    pub(crate) fn stacks_gone(&self, has: impl Fn(u16) -> bool) -> Vec<(u16, Text)> {
        (self.things.iter())
            .filter_map(|thing| match thing {
                Thing::Stack {
                    stack: Some(stack),
                    name,
                } if !has(*stack) => Some((*stack, *name)),
                Thing::Stack { .. }
                | Thing::GroupMaster(_)
                | Thing::GrandMaster
                | Thing::Blackout
                | Thing::Palette { .. }
                | Thing::Programmer { .. }
                | Thing::All => None,
            })
            .collect()
    }
}
