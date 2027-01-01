//! Which of the cue stacks that play beside each other in a cue has each channel in a frame. The one that was added
//! first has the channels on which its cue sets a thing now, and the next one has the others. In the Fade in of a
//! cue a channel can go from one cue stack to another: then both have a part of it.
//!
//! [`Turns::take`] goes 1 time through the cues that show, and then each answer is 1 look at a channel: the time for
//! a frame grows with the values of these cues and not with the number of the pairs of cue stacks.

use crate::Plan;
use crate::compile::Leaf;
use crate::trail::TRAIL;
use alloc::collections::BTreeSet;
use core::cell::Cell;
use core::iter::once;
use core::time::Duration;
use engine_core::{
    ADDRESSES, ActiveCues, CueMix, FadeStart, Field, FxItem, InFade, Pages, Progress, Rows, Since,
};
use rig::{LayerField, Shows, Targets};

/// What 1 cue stack shows: its cue, and in the Fade in of this cue how far it is, with the cue before it.
#[derive(Clone, Copy)]
pub(crate) struct Tree<'a> {
    pub leaf: &'a Leaf,
    pub fade: Option<(Progress, Option<&'a Leaf>)>,
}

impl<'a> Tree<'a> {
    /// Its cue and, `with_before`, the one before it, each with whether it is that one.
    fn cues(&self, with_before: bool) -> [(bool, Option<&'a Leaf>); 2] {
        let before = self.fade.and_then(|(_, before)| before);
        [
            (false, Some(self.leaf)),
            (true, before.filter(|_| with_before)),
        ]
    }
}

/// The cue stacks that play beside each other in a plan at 1 moment, from the one that was added first.
pub(crate) struct Trees<'a> {
    plan: &'a Plan,
    active: ActiveCues,
    since: Since,
    count: usize,
    /// The last ones that [`Self::of`] found: the channels of a cue ask for the same ones.
    known: [Cell<Known<'a>>; KNOWN],
}

/// The number of a tree and the tree.
type Known<'a> = Option<(usize, Option<Tree<'a>>)>;

/// A cue seldom has more cue stacks that play beside each other. The others are found again each time.
const KNOWN: usize = 32;

impl<'a> Trees<'a> {
    pub(crate) fn new(plan: &'a Plan, active: ActiveCues, since: Since) -> Self {
        Self {
            plan,
            active,
            since,
            count: plan.beside(),
            known: [const { Cell::new(None) }; KNOWN],
        }
    }

    fn of(&self, at: usize) -> Option<Tree<'a>> {
        let known = self.known.get(at % self.known.len())?;
        if let Some((_, tree)) = known.get().filter(|(own, _)| *own == at) {
            return tree;
        }
        let tree = self.plan.tree(at, &self.active, self.since);
        known.set(Some((at, tree)));
        tree
    }

    fn all(&self) -> impl Iterator<Item = (usize, Tree<'a>)> {
        (0..self.count).filter_map(|at| Some((at, self.of(at)?)))
    }

    /// How far the Fade in of the tree with the number `number`, from 1, is.
    fn fade(&self, number: u32) -> Option<Progress> {
        let (fade, _) = self.of(number.checked_sub(1)? as usize)?.fade?;
        Some(fade)
    }
}

/// Which end of a Fade in counts in [`join`], for each Fade in on the way.
struct Ends<'a> {
    fade: Progress,
    is_before: bool,
    rest: Option<&'a Self>,
}

impl Ends<'_> {
    fn of(&self, fade: Progress) -> Option<bool> {
        if self.fade == fade {
            return Some(self.is_before);
        }
        self.rest?.of(fade)
    }
}

/// The cue that has a field in [`join`]: the number of its tree, whether it is the cue before, the cue, and
/// whether its FX do not run there.
type Winner<'a> = (usize, bool, &'a Leaf, bool);

/// What [`join`] makes of a field.
struct Joins<'f, 'a, T> {
    /// What the cue that has the field gives, or what no cue gives.
    found: &'f dyn Fn(Option<Winner<'a>>) -> T,
    /// A part of the way between the 2 ends of a Fade in.
    mix: fn(T, T, f64) -> T,
}

/// What a frame asks for: who has the value of a channel, or who moves it.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Thing {
    Value,
    Movement,
}

/// The cue of a tree that an FX belongs to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum CueOf {
    /// The cue that shows.
    Now,
    /// The one before it, in its Fade in.
    Before,
    /// A cue that showed at the last press on Go or Back: nothing of it stays.
    Press,
}

/// Who has a channel at 1 moment. The numbers of the trees count from 1, and 0 is none.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Has {
    /// The tree, and [`OPENS`] when its word only opens a light for an FX: another word comes before it.
    turn: u32,
    /// The first tree that stops the FX of those after it.
    stop: u32,
    /// The first tree whose picture gives the light of the channel its light, or [`HIDDEN`].
    lit: u32,
}

const OPENS: u32 = 1 << 31;
const HIDDEN: u32 = u32::MAX;

const fn number(at: usize) -> u32 {
    at as u32 + 1
}

impl Has {
    /// Whether the picture or the movement of an FX of the tree `at` shows.
    const fn shows_fx(self, at: usize) -> bool {
        self.turn == number(at) && !self.stops(at)
    }

    const fn stops(self, at: usize) -> bool {
        self.stop != 0 && self.stop < number(at)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Turn {
    /// The count of [`Turns::take`] that it is of: an older one says nothing.
    of: u32,
    now: Has,
    /// At the start of the Fade in of `fade`.
    was: Has,
    /// The tree whose Fade in changes the channel.
    fade: u32,
    /// A Fade in of another tree, which is not as far, can change it too ([`join`]).
    more: bool,
}

/// The memory for it: the channels of 1 play at a time.
#[derive(Debug)]
pub struct Turns {
    pages: Pages<[Turn; ADDRESSES]>,
    count: u32,
    /// Whether a tree has No FX on a light, so that a tree after it can show its values with no FX.
    has_stops: bool,
    /// The last tree that has a channel now: those after it offer nothing.
    last: u32,
    /// The level of the values.
    level: u8,
}

/// The 2 moments of a [`Turn`].
#[derive(Clone, Copy, PartialEq, Eq)]
enum At {
    Now,
    Start,
}

impl Turns {
    /// Room for `rows` but not for those in `had`.
    pub fn new(rows: &Rows, had: &Rows) -> Self {
        Self {
            pages: Pages::new(rows, had, || [Turn::default(); ADDRESSES]),
            count: 0,
            has_stops: false,
            last: 0,
            level: u8::MAX,
        }
    }

    /// [`Pages::take_room`].
    pub fn take_room(&mut self, room: &mut Self) {
        self.pages.take_room(&mut room.pages);
    }

    fn get(&self, channel: Option<usize>) -> Turn {
        let turn = channel.and_then(|at| {
            let (page, at) = self.pages.get(at)?;
            page.get(at).copied()
        });
        turn.filter(|turn| turn.of == self.count)
            .unwrap_or_default()
    }

    fn of(&self, field: Field) -> Turn {
        self.get(field.channels().0)
    }

    /// Changes each channel of `field`.
    fn set(&mut self, field: Field, change: impl Fn(&mut Turn)) {
        let (coarse, fine) = field.channels();
        for at in [coarse, fine].into_iter().flatten() {
            let Some((page, at)) = self.pages.get_mut(at) else {
                continue;
            };
            if let Some(turn) = page.get_mut(at) {
                if turn.of != self.count {
                    *turn = Turn {
                        of: self.count,
                        ..Turn::default()
                    };
                }
                change(turn);
            }
        }
    }

    /// Finds who has each channel for `thing` among `trees`, whose values have the level `level`. The lights in
    /// `no_fx` have no FX.
    pub(crate) fn take(
        &mut self,
        (thing, level): (Thing, u8),
        trees: &Trees<'_>,
        on: (Targets<'_>, &BTreeSet<u32>),
    ) {
        self.count = self.count.wrapping_add(1);
        if self.count == 0 {
            for (_, page) in self.pages.iter_mut() {
                page.fill(Turn::default());
            }
            self.count = 1;
        }
        self.has_stops = trees.all().any(|(_, tree)| {
            let stops = |leaf: &Leaf| leaf.stops().next().is_some();
            stops(tree.leaf) || tree.fade.and_then(|(_, before)| before).is_some_and(stops)
        });
        self.last = 0;
        self.level = level;
        self.fill((At::Now, thing), trees, on);
        let mut fades = trees.all().filter_map(|(_, tree)| Some(tree.fade?.0));
        if let Some(first) = fades.next() {
            let differ = fades.any(|fade| fade != first);
            self.find_fades((thing, differ), trees, on);
            self.fill((At::Start, thing), trees, on);
        }
    }

    fn fill(
        &mut self,
        (moment, thing): (At, Thing),
        trees: &Trees<'_>,
        (targets, no_fx): (Targets<'_>, &BTreeSet<u32>),
    ) {
        let of = |turn: &Turn| match moment {
            At::Now => turn.now,
            At::Start => turn.was,
        };
        let change = |turn: &mut Turn, to: &dyn Fn(&mut Has)| match moment {
            At::Now => to(&mut turn.now),
            At::Start => to(&mut turn.was),
        };
        // whether the tree shows its cue `is_before` on the channel at this moment
        let shows = |turn: &Turn, tree: &Tree<'_>, is_before: bool| {
            moment == At::Now
                || trees.fade(turn.fade).is_some_and(|fade| {
                    tree.fade
                        .is_some_and(|(own, _)| own.elapsed <= fade.elapsed)
                        == is_before
                })
        };
        for opens in [false, true] {
            for (at, tree) in trees.all() {
                for (is_before, leaf) in tree.cues(moment == At::Start) {
                    let Some(leaf) = leaf.filter(|leaf| !opens || leaf.has_opened()) else {
                        continue;
                    };
                    let own = number(at);
                    let turn = if opens { own | OPENS } else { own };
                    let with_plain = self.has_stops || !no_fx.is_empty();
                    leaf.each(
                        (thing, with_plain),
                        targets,
                        |field, with_fx, only_opens| {
                            let now = self.of(field);
                            let has = of(&now);
                            let is_plain = || {
                                has.stops(at)
                                    || (!no_fx.is_empty()
                                        && light_of(field, targets)
                                            .is_some_and(|light| no_fx.contains(&light)))
                            };
                            if only_opens != opens
                                || has.turn != 0
                                || !shows(&now, &tree, is_before)
                                || with_fx.is_some_and(|with_fx| with_fx == is_plain())
                            {
                                return;
                            }
                            if opens {
                                let lit = of(&self.of(first_of(field, targets))).lit;
                                if lit != 0 && lit != own {
                                    return;
                                }
                            }
                            self.set(field, |each| change(each, &|has| has.turn = turn));
                            if moment == At::Now {
                                self.last = self.last.max(own);
                            }
                        },
                    );
                    if opens {
                        continue;
                    }
                    for field in leaf.stops().flat_map(|light| targets.of(light)) {
                        let now = self.of(*field);
                        if of(&now).stop == 0 && shows(&now, &tree, is_before) {
                            self.set(*field, |each| change(each, &|has| has.stop = own));
                        }
                    }
                    if thing == Thing::Value && leaf.has_opened() {
                        leaf.pictures(|light, fields, opened_for| {
                            let colours = || colours_of(light, fields, targets);
                            let changes = colours()
                                .map(|field| self.of(field))
                                .find(|turn| turn.fade != 0);
                            let is_lit = colours().any(|at| of(&self.of(at)).shows_fx(at_of(own)));
                            for light in lights_for(light, opened_for) {
                                let Some(first) = targets.of(light).first() else {
                                    continue;
                                };
                                let now = self.of(*first);
                                let lit = match changes {
                                    // the same as at the end of the Fade in
                                    None if moment == At::Start => now.now.lit,
                                    _ if !shows(&changes.unwrap_or(now), &tree, is_before) => {
                                        continue;
                                    }
                                    _ if is_lit => own,
                                    _ => HIDDEN,
                                };
                                let before = of(&now).lit;
                                if before == 0 || (before == HIDDEN && lit != 0) {
                                    self.set(*first, |each| change(each, &|has| has.lit = lit));
                                }
                            }
                        });
                    }
                }
            }
        }
    }

    /// Finds the Fade in that changes each channel: that of the first tree which had the channel before it, or
    /// which has the channel now. A tree after the one that has the channel changes nothing. `differ`: not all
    /// Fade ins are as far.
    fn find_fades(
        &mut self,
        (thing, differ): (Thing, bool),
        trees: &Trees<'_>,
        (targets, _): (Targets<'_>, &BTreeSet<u32>),
    ) {
        for opens in [false, true] {
            for (at, tree) in trees.all() {
                let Some((progress, before)) = tree.fade else {
                    continue;
                };
                let own = number(at);
                let turn = if opens { own | OPENS } else { own };
                let mut fades = |field: Field, had: bool| {
                    let Turn {
                        now, fade, more, ..
                    } = self.of(field);
                    let comes = now.turn == turn || (had && (now.turn == 0 || turn <= now.turn));
                    if fade == 0 && comes {
                        self.set(field, |each| each.fade = own);
                    } else if differ && !more && trees.fade(fade).is_some_and(|of| of != progress) {
                        self.set(field, |each| each.more = true);
                    }
                };
                for (had, leaf) in [(true, before), (false, Some(tree.leaf))] {
                    let Some(leaf) = leaf.filter(|leaf| !opens || leaf.has_opened()) else {
                        continue;
                    };
                    leaf.each((thing, false), targets, |field, _, only_opens| {
                        if only_opens == opens {
                            fades(field, had);
                        }
                    });
                }
                if opens {
                    continue;
                }
                // No FX that comes or goes changes the lights of the cue stacks after it
                let stops =
                    |leaf: Option<&Leaf>, light| leaf.is_some_and(|leaf| leaf.stops_on(light));
                for (leaf, other) in [(before, Some(tree.leaf)), (Some(tree.leaf), before)] {
                    let lights = leaf.into_iter().flat_map(Leaf::stops);
                    for light in lights.filter(|light| !stops(other, *light)) {
                        targets
                            .of(light)
                            .iter()
                            .for_each(|field| fades(*field, true));
                    }
                }
            }
        }
        if thing == Thing::Value {
            self.find_opened_fades(trees, targets);
        }
    }

    /// The Fade in that changes the colour of a light changes the intensity too that only opens it for an FX.
    fn find_opened_fades(&mut self, trees: &Trees<'_>, targets: Targets<'_>) {
        for (_, tree) in trees.all() {
            let leaves = tree.cues(true).into_iter().filter_map(|(_, leaf)| leaf);
            for leaf in leaves.filter(|leaf| leaf.has_opened()) {
                leaf.pictures(|light, fields, opened_for| {
                    let mut colours = colours_of(light, fields, targets).map(|at| self.of(at));
                    let Some(colour) = colours.find(|turn| turn.fade != 0) else {
                        return;
                    };
                    let opened = lights_for(light, opened_for).flat_map(|light| targets.of(light));
                    for field in opened.filter(|field| leaf.opens(**field, targets)) {
                        let Turn { now, fade, .. } = self.of(*field);
                        if fade == 0 && (now.turn == 0 || now.turn & OPENS != 0) {
                            self.set(*field, |each| {
                                (each.fade, each.more) = (colour.fade, colour.more);
                            });
                        }
                    }
                });
            }
        }
    }

    /// Whether the tree `at` or one after it has a channel.
    pub(crate) const fn has_from(&self, at: usize) -> bool {
        self.last >= number(at)
    }

    /// Whether [`Self::stops`] can hold for a light.
    pub(crate) const fn has_stops(&self) -> bool {
        self.has_stops
    }

    /// Whether No FX of a tree before the tree `at` stops its FX on `light`.
    pub(crate) fn stops(&self, light: u32, at: usize, targets: Targets<'_>) -> bool {
        let first = targets.of(light).first();
        first.is_some_and(|field| self.of(*field).now.stops(at))
    }

    /// Whether the word of the tree `at` is the one on the channel `channel`.
    pub(crate) fn has(&self, channel: u32, (opens, at): (bool, usize)) -> bool {
        let own = number(at);
        self.get(Some(channel as usize)).now.turn == if opens { own | OPENS } else { own }
    }

    /// The Fade in that changes `field`, and the value of the field at its start. `None` with no such Fade in. With
    /// more of them it is the value now, which goes no further in this frame.
    pub(crate) fn start(
        &self,
        field: Field,
        trees: &Trees<'_>,
        on: (Targets<'_>, &BTreeSet<u32>),
    ) -> Option<(FadeStart, Progress)> {
        let (targets, _) = on;
        let Turn {
            was, fade, more, ..
        } = self.of(field);
        let fade = trees.fade(fade)?;
        if more {
            let found = |winner: Option<Winner<'_>>| word_of(winner, (field, self.level), targets);
            let from = (0, false, false);
            let of = (field, Thing::Value);
            let joins = Joins {
                found: &found,
                mix: CueMix::between,
            };
            let now = join(of, trees, on, from, None, &joins);
            let stays = Progress {
                elapsed: Duration::ZERO,
                time: Duration::from_nanos(1),
            };
            return Some((now.map_or(FadeStart::Below, FadeStart::Mix), stays));
        }
        let word = || {
            let at = at_of(Some(was.turn & !OPENS).filter(|own| *own != 0)?);
            let tree = trees.of(at)?;
            let leaf = match tree.fade {
                Some((own, before)) if own.elapsed <= fade.elapsed => before?,
                _ => tree.leaf,
            };
            leaf.word_with((field, was.stops(at)), targets)
        };
        Some((word().map_or(FadeStart::Below, FadeStart::Cue), fade))
    }

    /// The part of an FX of the cue `cue` of the tree `at` that shows on `field`, now and at the end of the Fade in.
    pub(crate) fn share(
        &self,
        (field, thing): (Field, Thing),
        (at, cue): (usize, CueOf),
        trees: &Trees<'_>,
        on: (Targets<'_>, &BTreeSet<u32>),
    ) -> InFade<f64> {
        let turn = self.of(field);
        let (now, was) = (turn.now.shows_fx(at), turn.was.shows_fx(at));
        if cue == CueOf::Press {
            return InFade::from(0.0);
        }
        let Some(fade) = trees.fade(turn.fade) else {
            return InFade::from(part_of(now));
        };
        let own = trees.of(at).and_then(|tree| tree.fade);
        if turn.more {
            // the FX gets its part in its own Fade in already
            let is_before = cue == CueOf::Before;
            let ends = own.map(|(fade, _)| Ends {
                fade,
                is_before,
                rest: None,
            });
            let found = |winner: Option<Winner<'_>>| {
                let own = winner.filter(|(of, before, ..)| (*of, *before) == (at, is_before));
                part_of(own.is_some_and(|(.., is_plain)| !is_plain))
            };
            let joins = Joins {
                found: &found,
                mix: part_way,
            };
            let from = (0, false, false);
            let of = (field, thing);
            return InFade {
                now: join(of, trees, on, from, ends.as_ref(), &joins),
                to: part_of(now),
            };
        }
        // in the same Fade in the FX gets its part already
        let has_part = own.is_some_and(|(own, _)| own == fade);
        let done = fade.part();
        InFade {
            now: match cue {
                CueOf::Now if has_part => part_of(now),
                CueOf::Before if has_part => part_of(was),
                CueOf::Now | CueOf::Before | CueOf::Press => {
                    part_way(part_of(was), part_of(now), done)
                }
            },
            to: part_of(now),
        }
    }
}

/// What `field` has when the Fade ins on it are not as far as each other: with each Fade in at 1 of its 2 ends,
/// `joins` gives what the field has, and it mixes the 2 ends of each Fade in. So each Fade in goes on, whatever
/// the other ones do. `ends` has the ends that are set.
/// It starts at the tree `from`, and `stopped` says that No FX of a tree before it stops the FX. The words that
/// only open a light come last (`opens`), each one as much as the pictures of its cue give the light its colour.
fn join<'a, T>(
    (field, thing): (Field, Thing),
    trees: &Trees<'a>,
    on: (Targets<'_>, &BTreeSet<u32>),
    (from, mut stopped, opens): (usize, bool, bool),
    ends: Option<&Ends<'_>>,
    joins: &Joins<'_, 'a, T>,
) -> T {
    let (targets, no_fx) = on;
    let light = light_of(field, targets);
    let has_no_fx = light.is_some_and(|light| no_fx.contains(&light));
    for at in from..trees.count {
        let Some(tree) = trees.of(at) else {
            continue;
        };
        let is_plain = stopped || has_no_fx;
        let has = |leaf: &Leaf| match thing {
            Thing::Movement => !is_plain && leaf.moves(field, targets),
            Thing::Value => {
                (!is_plain && leaf.opens(field, targets)) == opens
                    && (leaf.word_with((field, is_plain), targets)).is_some()
            }
        };
        let stops = |leaf: &Leaf| !stopped && light.is_some_and(|light| leaf.stops_on(light));
        let (is_before, before) = match tree.fade {
            None => (Some(false), None),
            Some((fade, before)) => (ends.and_then(|ends| ends.of(fade)), before),
        };
        match (is_before, tree.fade) {
            (None, Some((fade, _))) => {
                let changes = |leaf: &Leaf| has(leaf) || stops(leaf);
                if changes(tree.leaf) || before.is_some_and(changes) {
                    let [was, now] = [true, false].map(|is_before| {
                        let ends = Ends {
                            fade,
                            is_before,
                            rest: ends,
                        };
                        let from = (at, stopped, opens);
                        join((field, thing), trees, on, from, Some(&ends), joins)
                    });
                    return (joins.mix)(was, now, fade.part());
                }
            }
            (is_before, _) => {
                let is_before = is_before == Some(true);
                let Some(leaf) = (if is_before { before } else { Some(tree.leaf) }) else {
                    continue;
                };
                if has(leaf) {
                    let own = (joins.found)(Some((at, is_before, leaf, is_plain)));
                    let lit = light.filter(|_| opens);
                    let lit = lit.map_or(1.0, |light| lit_part((leaf, light), trees, on, ends));
                    if lit >= 1.0 {
                        return own;
                    }
                    let from = (at + 1, stopped || stops(leaf), opens);
                    let rest = join((field, thing), trees, on, from, ends, joins);
                    return (joins.mix)(rest, own, lit);
                }
                stopped |= stops(leaf);
            }
        }
    }
    if opens || thing == Thing::Movement {
        return (joins.found)(None);
    }
    let from = (0, false, true);
    join((field, thing), trees, on, from, ends, joins)
}

/// How much the pictures of `leaf` give the light `dimmer` its colour, from 0 to 1, when the intensity in `leaf`
/// only opens it for them.
fn lit_part(
    (leaf, dimmer): (&Leaf, u32),
    trees: &Trees<'_>,
    on: (Targets<'_>, &BTreeSet<u32>),
    ends: Option<&Ends<'_>>,
) -> f64 {
    let found = |winner: Option<Winner<'_>>| {
        part_of(winner.is_some_and(|(.., own, is_plain)| core::ptr::eq(own, leaf) && !is_plain))
    };
    let joins = Joins {
        found: &found,
        mix: part_way,
    };
    let shown = |field| {
        let from = (0, false, false);
        join((field, Thing::Value), trees, on, from, ends, &joins)
    };
    let parts = leaf.lit_by(dimmer, on.0).map(shown);
    parts.reduce(f64::max).unwrap_or(1.0)
}

const fn part_of(shows: bool) -> f64 {
    if shows { 1.0 } else { 0.0 }
}

fn part_way(was: f64, now: f64, part: f64) -> f64 {
    part.mul_add(now - was, was)
}

/// What the cue stacks that play beside each other in a take showed when a press on Go or Back came.
pub(crate) struct Press<'a> {
    pub trees: Trees<'a>,
    /// How far the Fade in from the press before it was.
    pub part: f64,
    /// The level of the fader.
    pub level: u8,
}

/// The presses of a take from which a cue still fades in. A take has no output at a press ([`crate::trail`]).
pub(crate) struct Presses<'a> {
    /// The newest one first.
    all: [Option<Press<'a>>; TRAIL],
    /// The cue stack has no Fade in from the value below.
    at_once: bool,
    on: (Targets<'a>, &'a BTreeSet<u32>),
}

impl<'a> Presses<'a> {
    /// `presses` gives the newest one first.
    pub(crate) fn new(
        mut presses: impl Iterator<Item = Press<'a>>,
        at_once: bool,
        on: (Targets<'a>, &'a BTreeSet<u32>),
    ) -> Self {
        Self {
            all: core::array::from_fn(|_| presses.next()),
            at_once,
            on,
        }
    }

    fn oldest_first(&self) -> impl Iterator<Item = &Press<'a>> {
        self.all.iter().rev().flatten()
    }

    /// Where `field` was at the last press.
    pub(crate) fn start(&self, field: Field) -> FadeStart {
        let mut now = None;
        for press in self.oldest_first() {
            let found =
                |winner: Option<Winner<'_>>| word_of(winner, (field, press.level), self.on.0);
            let joins = Joins {
                found: &found,
                mix: CueMix::between,
            };
            let from = (0, false, false);
            let of = (field, Thing::Value);
            let to = join(of, &press.trees, self.on, from, None, &joins);
            let at_once = self.at_once && now.is_none();
            now = CueMix::between(now, to, if at_once { 1.0 } else { press.part });
        }
        now.map_or(FadeStart::Below, FadeStart::Mix)
    }

    /// How much of its size in the tree `at` the FX `item` showed on a field at the last press, from 0 to 1.
    pub(crate) fn part(&self, of: (Field, Thing), (at, item): (usize, FxItem)) -> f64 {
        let found = |winner: Option<Winner<'_>>| {
            part_of(winner.is_some_and(|(tree, _, own, is_plain)| {
                tree == at && own.has_fx(item) && !is_plain
            }))
        };
        let joins = Joins {
            found: &found,
            mix: part_way,
        };
        let in_tree = |tree: Tree<'_>| {
            let is_in = |leaf: Option<&Leaf>| part_of(leaf.is_some_and(|leaf| leaf.has_fx(item)));
            let [(_, now), (_, before)] = tree.cues(true);
            let done = tree.fade.map_or(1.0, |(fade, _)| fade.part());
            part_way(is_in(before), is_in(now), done)
        };
        let (mut whole, mut shown) = (0.0, 0.0);
        for press in self.oldest_first() {
            let now = press.trees.of(at).map_or(0.0, in_tree);
            whole = part_way(whole, now, press.part);
            if whole > 0.0 {
                let from = (0, false, false);
                let now = join(of, &press.trees, self.on, from, None, &joins);
                shown = part_way(shown, now, press.part);
            }
        }
        if whole > 0.0 { shown / whole } else { 0.0 }
    }

    /// Each cue that showed.
    pub(crate) fn leaves(&self) -> impl Iterator<Item = &'a Leaf> {
        let trees = (self.oldest_first()).flat_map(|press| press.trees.all());
        trees.flat_map(|(_, tree)| tree.cues(true).into_iter().filter_map(|(_, leaf)| leaf))
    }
}

/// The word of the cue that has `field` ([`join`]), with the fader at `level`.
fn word_of(
    winner: Option<Winner<'_>>,
    (field, level): (Field, u8),
    targets: Targets<'_>,
) -> Option<CueMix> {
    let (_, _, leaf, is_plain) = winner?;
    let word = leaf.word_with((field, is_plain), targets)?;
    Some(CueMix::new(word, level))
}

const fn at_of(number: u32) -> usize {
    number as usize - 1
}

fn light_of(field: Field, targets: Targets<'_>) -> Option<u32> {
    let at = u32::try_from(field.channels().0?).ok()?;
    targets.owner(at).map(|(_, light, _)| light)
}

/// The first field of the light that has `field`: it keeps what is of the light.
fn first_of(field: Field, targets: Targets<'_>) -> Field {
    let first = light_of(field, targets).and_then(|light| targets.of(light).first().copied());
    first.unwrap_or(field)
}

/// Those of `fields` that show the colour of a picture.
pub(crate) fn colours_in(fields: &[LayerField]) -> impl Iterator<Item = &LayerField> {
    (fields.iter()).filter(|at| !matches!(at.shows, Shows::Dimmer(_)))
}

/// Those of `opened_for` ([`rig::FxLights::opened_for`]) with the light `light`.
pub(crate) fn of_light(opened_for: &[(u32, u32)], light: u32) -> &[(u32, u32)] {
    let from = opened_for.partition_point(|(head, _)| *head < light);
    let to = opened_for.partition_point(|(head, _)| *head <= light);
    opened_for.get(from..to).unwrap_or_default()
}

/// The fields of `light` that show the colour of a picture, of those in `fields`.
fn colours_of<'a>(
    light: u32,
    fields: &'a [LayerField],
    targets: Targets<'a>,
) -> impl Iterator<Item = Field> + 'a {
    colours_in(fields).filter_map(move |at| targets.of(light).get(at.place).copied())
}

/// The light `light`, and each other light whose dimmer opens for it.
pub(crate) fn lights_for(light: u32, opened_for: &[(u32, u32)]) -> impl Iterator<Item = u32> + '_ {
    once(light).chain(opened_for.iter().map(|(_, dimmer)| *dimmer))
}
