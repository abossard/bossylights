//! Which of the cue stacks that play beside each other in a cue has each channel in a frame. The one that was added
//! first has the channels on which its cue sets a thing now, and the next one has the others. In the Fade in of a
//! cue a channel can go from one cue stack to another: then both have a part of it.
//!
//! [`Turns::take`] goes 1 time through the cues that show, and then each answer is 1 look at a channel: the time for
//! a frame grows with the values of these cues and not with the number of the pairs of cue stacks.

use crate::Plan;
use crate::compile::Leaf;
use crate::trail::{TRAIL, shown_part};
use alloc::collections::BTreeSet;
use core::cell::Cell;
use core::iter::once;
use core::time::Duration;
use engine_core::{
    ADDRESSES, ActiveCues, ChannelSet, CueMix, CueWord, FadeStart, Field, FxItem, InFade, Pages,
    Progress, Rows, Since,
};
use rig::{LayerField, LitBy, Shows, Targets};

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
            count: plan.tree_count(),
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

    /// The cue before the one of each tree, in its Fade in.
    pub(crate) fn before(&self) -> impl Iterator<Item = &'a Leaf> {
        self.all().filter_map(|(_, tree)| tree.fade?.1)
    }

    /// How far the Fade in of the tree with the number `number`, from 1, is.
    fn fade(&self, number: u32) -> Option<Progress> {
        let (fade, _) = self.of(number.checked_sub(1)? as usize)?.fade?;
        Some(fade)
    }
}

/// Which end of a Fade in counts in [`Turns::join`], for each Fade in on the way.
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

/// The cue that has a field in [`Turns::join`]: the number of its tree, whether it is the cue before, the cue, and
/// whether its FX do not run there.
type Winner<'a> = (usize, bool, &'a Leaf, bool);

/// What [`Turns::join`] makes of a field.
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
    /// A Fade in of another tree, which is not as far, can change it too ([`Turns::join`]).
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
    /// Whether a channel goes to the value below, because no cue gives it a value now.
    goes: bool,
    /// The level of the values.
    level: u8,
    /// The intensities that give light below the play ([`Self::take_below`]).
    lit: Pages<ChannelSet>,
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
            goes: false,
            level: u8::MAX,
            lit: Pages::new(rows, had, || ChannelSet::NONE),
        }
    }

    /// [`Pages::take_room`].
    pub fn take_room(&mut self, room: &mut Self) {
        self.pages.take_room(&mut room.pages);
        self.lit.take_room(&mut room.lit);
    }

    /// Keeps for which intensities `is_lit` holds, before the play offers: in a take, a colour needs it to know whether
    /// its light came from dark ([`shown_part`]).
    pub(crate) fn take_below(&mut self, targets: Targets<'_>, is_lit: impl Fn(Field) -> bool) {
        for (_, set) in self.lit.iter_mut() {
            *set = ChannelSet::NONE;
        }
        for white in targets.whites() {
            if is_lit(white.intensity) {
                white.intensity.put_in(&mut self.lit);
            }
        }
    }

    pub(crate) fn is_lit_below(&self, intensity: Field) -> bool {
        let page = intensity.channels().0.and_then(|at| self.lit.get(at));
        page.is_some_and(|(set, at)| set.has(at))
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
        self.goes = false;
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
                        self.goes |= now.turn == 0;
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

    /// What `field` has when the Fade ins on it are not as far as each other: with each Fade in at 1 of its 2 ends,
    /// `joins` gives what the field has, and it mixes the 2 ends of each Fade in. So each Fade in goes on, whatever
    /// the other ones do. `ends` has the ends that are set.
    /// It starts at the tree `from`, and `stopped` says that No FX of a tree before it stops the FX. The words that
    /// only open a light come last (`opens`).
    fn join<'a, T>(
        &self,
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
                            self.join((field, thing), trees, on, from, Some(&ends), joins)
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
                        return (joins.found)(Some((at, is_before, leaf, is_plain)));
                    }
                    stopped |= stops(leaf);
                }
            }
        }
        let lit = self.of(first_of(field, targets));
        let is_hidden = [lit.now, lit.was].iter().all(|has| has.lit == HIDDEN);
        if opens || thing == Thing::Movement || is_hidden {
            return (joins.found)(None);
        }
        let from = (0, false, true);
        self.join((field, thing), trees, on, from, ends, joins)
    }

    /// Whether the tree `at` or one after it has a channel.
    pub(crate) const fn has_from(&self, at: usize) -> bool {
        self.last >= number(at)
    }

    /// Whether a channel goes to the value below ([`Self::is_free`]).
    pub(crate) const fn goes(&self) -> bool {
        self.goes
    }

    /// Whether no cue gives `field` a value now.
    pub(crate) fn is_free(&self, field: Field) -> bool {
        self.of(field).now.turn == 0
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
        let word = |leaf: &Leaf, is_plain| leaf.word_with((field, is_plain), on.0);
        self.start_with(field, &word, trees, on)
    }

    /// As [`Self::start`], where `word` says what a cue gives the field.
    fn start_with(
        &self,
        field: Field,
        word: GivenBy<'_>,
        trees: &Trees<'_>,
        on: (Targets<'_>, &BTreeSet<u32>),
    ) -> Option<(FadeStart, Progress)> {
        let Turn {
            was, fade, more, ..
        } = self.of(field);
        let fade = trees.fade(fade)?;
        if more {
            let found = |winner: Option<Winner<'_>>| {
                let (_, _, leaf, is_plain) = winner?;
                Some(CueMix::new(word(leaf, is_plain)?, self.level))
            };
            let from = (0, false, false);
            let of = (field, Thing::Value);
            let joins = Joins {
                found: &found,
                mix: CueMix::between,
            };
            let now = self.join(of, trees, on, from, None, &joins);
            let stays = Progress {
                elapsed: Duration::ZERO,
                time: Duration::from_nanos(1),
            };
            return Some((now.map_or(FadeStart::Below, FadeStart::Mix), stays));
        }
        let from = || {
            let at = at_of(Some(was.turn & !OPENS).filter(|own| *own != 0)?);
            let tree = trees.of(at)?;
            let leaf = match tree.fade {
                Some((own, before)) if own.elapsed <= fade.elapsed => before?,
                _ => tree.leaf,
            };
            word(leaf, was.stops(at))
        };
        Some((from().map_or(FadeStart::Below, FadeStart::Cue), fade))
    }

    /// The value of `field` at the 2 ends of the Fade in that changes it, and how far this Fade in is. `word` is as in
    /// [`Self::start_with`].
    fn ends(
        &self,
        field: Field,
        word: GivenBy<'_>,
        trees: &Trees<'_>,
        on: (Targets<'_>, &BTreeSet<u32>),
    ) -> ([Option<CueMix>; 2], f64) {
        let of = |word| CueMix::new(word, self.level);
        let now = self.of(field).now;
        let own = Some(now.turn & !OPENS).filter(|own| *own != 0);
        let to = own.and_then(|own| {
            let at = at_of(own);
            let light = light_of(field, on.0);
            let is_plain = now.stops(at) || light.is_some_and(|light| on.1.contains(&light));
            word(trees.of(at)?.leaf, is_plain).map(of)
        });
        let Some((from, fade)) = self.start_with(field, word, trees, on) else {
            return ([to; 2], 1.0);
        };
        let from = match from {
            FadeStart::Cue(word) => Some(of(word)),
            FadeStart::Mix(mix) => Some(mix),
            FadeStart::Below | FadeStart::Output(_) | FadeStart::OutputDirect(_) => None,
        };
        ([from, to], fade.part())
    }

    /// The value of `field`, as it shows, with the intensity `by` when it is a colour: `below` is as in [`shown_part`].
    fn word(
        &self,
        (field, by): (Field, Option<LitBy>),
        trees: &Trees<'_>,
        on: (Targets<'_>, &BTreeSet<u32>),
        below: Option<&Self>,
    ) -> Option<CueMix> {
        let word = |leaf: &Leaf, is_plain| leaf.word_with((field, is_plain), on.0);
        let ([from, to], part) = self.ends(field, &word, trees, on);
        let shown = by.and_then(|by| self.shown_end(by, trees, on, below));
        CueMix::between(from, to, shown.unwrap_or(part))
    }

    /// The intensity `by` at the 2 ends of its Fade in, and how far this Fade in is.
    fn intensity(
        &self,
        by: LitBy,
        trees: &Trees<'_>,
        on: (Targets<'_>, &BTreeSet<u32>),
    ) -> ([Option<CueMix>; 2], f64) {
        let word = |leaf: &Leaf, is_plain| leaf.intensity_with((by, is_plain), on.0);
        self.ends(by.intensity, &word, trees, on)
    }

    /// The end of its Fade in, 1 or 0, that a colour with the intensity `by` shows in a light that comes from dark or
    /// goes to dark.
    fn shown_end(
        &self,
        by: LitBy,
        trees: &Trees<'_>,
        on: (Targets<'_>, &BTreeSet<u32>),
        below: Option<&Self>,
    ) -> Option<f64> {
        let (ends, part) = self.intensity(by, trees, on);
        shown_part(by, ends, below).filter(|_| part < 1.0)
    }

    /// The part of an FX of the cue `cue` of the tree `at` that shows on `field`, now and at the end of the Fade in.
    pub(crate) fn share(
        &self,
        of: (Field, Thing),
        cue: (usize, CueOf),
        trees: &Trees<'_>,
        on: (Targets<'_>, &BTreeSet<u32>),
    ) -> InFade<f64> {
        self.share_at(of, cue, (trees, None), on)
    }

    /// As [`Self::share`], on a colour that shows the end `end` of its Fade in ([`Self::shown_end`]).
    fn share_at(
        &self,
        (field, thing): (Field, Thing),
        (at, cue): (usize, CueOf),
        (trees, end): (&Trees<'_>, Option<f64>),
        on: (Targets<'_>, &BTreeSet<u32>),
    ) -> InFade<f64> {
        let part = |shows: bool| if shows { 1.0 } else { 0.0 };
        let turn = self.of(field);
        let (now, was) = (turn.now.shows_fx(at), turn.was.shows_fx(at));
        if cue == CueOf::Press {
            return InFade::from(0.0);
        }
        let Some(fade) = trees.fade(turn.fade) else {
            return InFade::from(part(now));
        };
        let own = trees.of(at).and_then(|tree| tree.fade);
        if turn.more && end == Some(1.0) {
            return InFade::from(part(now));
        }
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
                part(own.is_some_and(|(.., is_plain)| !is_plain))
            };
            let joins = Joins {
                found: &found,
                mix: |was, now, part: f64| part.mul_add(now - was, was),
            };
            let from = (0, false, false);
            let of = (field, thing);
            return InFade {
                now: self.join(of, trees, on, from, ends.as_ref(), &joins),
                to: part(now),
            };
        }
        // in the same Fade in the FX gets its part already
        let has_part = own.is_some_and(|(own, _)| own == fade);
        let done = end.unwrap_or_else(|| fade.part());
        InFade {
            now: match cue {
                CueOf::Now if has_part => part(now),
                CueOf::Before if has_part => part(was),
                CueOf::Now | CueOf::Before | CueOf::Press => {
                    done.mul_add(part(now) - part(was), part(was))
                }
            },
            to: part(now),
        }
    }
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
pub struct Presses<'a> {
    /// The newest one first.
    all: [Option<Press<'a>>; TRAIL],
    /// Who had each channel at each of them.
    turns: &'a [Turns],
    /// The cue stack has no Fade in from the value below.
    at_once: bool,
    on: (Targets<'a>, &'a BTreeSet<u32>),
}

impl<'a> Presses<'a> {
    /// `presses` gives the newest one first. `turns` has room for the presses that count.
    pub(crate) fn new(
        mut presses: impl Iterator<Item = Press<'a>>,
        (at_once, thing): (bool, Thing),
        on: (Targets<'a>, &'a BTreeSet<u32>),
        turns: &'a mut [Turns],
    ) -> Self {
        let mut all = [const { None }; TRAIL];
        for (turns, own) in turns.iter_mut().zip(&mut all) {
            let Some(press) = presses.next() else {
                break;
            };
            turns.take((thing, press.level), &press.trees, on);
            *own = Some(press);
        }
        Self {
            all,
            turns,
            at_once,
            on,
        }
    }

    fn oldest_first(&self) -> impl Iterator<Item = (&Press<'a>, &Turns)> {
        let all = self.all.iter().zip(self.turns).rev();
        all.filter_map(|(press, turns)| Some((press.as_ref()?, turns)))
    }

    /// Where `field` was at the last press. `below` is as in [`shown_part`].
    pub(crate) fn start(&self, field: Field, below: Option<&Turns>) -> FadeStart {
        let mut now = None;
        let by = self.on.0.lit_by(field);
        let mut ends = self.shown_ends(by, below);
        for (press, turns) in self.oldest_first() {
            let to = turns.word((field, by), &press.trees, self.on, below);
            let end = ends(press, turns);
            let at_once = self.at_once && now.is_none();
            let part = if at_once { 1.0 } else { press.part };
            now = CueMix::between(now, to, end.unwrap_or(part));
        }
        now.map_or(FadeStart::Below, FadeStart::Mix)
    }

    /// For each press, from the oldest one: the end of the Fade in from the press before it that a colour with the
    /// intensity `by` shows, as in [`Turns::shown_end`].
    fn shown_ends<'s>(
        &'s self,
        by: Option<LitBy>,
        below: Option<&'s Turns>,
    ) -> impl FnMut(&Press<'a>, &Turns) -> Option<f64> + 's {
        let mut light = None;
        move |press, turns| {
            let by = by?;
            let ([from, to], part) = turns.intensity(by, &press.trees, self.on);
            let to = CueMix::between(from, to, part);
            let end = shown_part(by, [light, to], below).filter(|_| press.part < 1.0);
            light = CueMix::between(light, to, press.part);
            end
        }
    }

    /// How much of its size in the tree `at` the FX `item` showed on a field at the last press: 1 is all of it, and a
    /// colour can show more ([`engine_core::Channels::shown`]). `below` is as in [`shown_part`].
    pub(crate) fn part(
        &self,
        of: (Field, Thing),
        (at, item): (usize, FxItem),
        below: Option<&Turns>,
    ) -> f64 {
        let (mut size, mut shown) = (0.0, 0.0);
        let by = self.on.0.lit_by(of.0);
        let mut ends = self.shown_ends(by, below);
        for (press, turns) in self.oldest_first() {
            let (mut own, mut shows) = (0.0, 0.0);
            if let Some(tree) = press.trees.of(at) {
                let end = by.and_then(|by| turns.shown_end(by, &press.trees, self.on, below));
                let done = tree.fade.map_or(1.0, |(fade, _)| fade.part());
                for (is_before, leaf) in tree.cues(true) {
                    if leaf.is_some_and(|leaf| leaf.has_fx(item)) {
                        let cue = if is_before { CueOf::Before } else { CueOf::Now };
                        let part = |done: f64| if is_before { 1.0 - done } else { done };
                        let share = turns.share_at(of, (at, cue), (&press.trees, end), self.on);
                        own += part(done);
                        shows += part(tree.fade.and(end).unwrap_or(done)) * share.now;
                    }
                }
            }
            size += (own - size) * press.part;
            shown += (shows - shown) * ends(press, turns).unwrap_or(press.part);
        }
        if size > 0.0 { shown / size } else { 0.0 }
    }

    /// Each cue that showed.
    pub(crate) fn leaves(&self) -> impl Iterator<Item = &'a Leaf> {
        let trees = (self.oldest_first()).flat_map(|(press, _)| press.trees.all());
        trees.flat_map(|(_, tree)| tree.cues(true).into_iter().filter_map(|(_, leaf)| leaf))
    }
}

/// What a cue gives a field, and with `true` what it gives with no FX.
type GivenBy<'f> = &'f dyn Fn(&Leaf, bool) -> Option<CueWord>;

const fn at_of(number: u32) -> usize {
    number as usize - 1
}

pub(crate) fn light_of(field: Field, targets: Targets<'_>) -> Option<u32> {
    let at = u32::try_from(field.channels().0?).ok()?;
    targets.owner(at).map(|(_, light, _)| light)
}

/// The first field of the light that has `field`: it keeps what is of the light.
fn first_of(field: Field, targets: Targets<'_>) -> Field {
    let first = light_of(field, targets).and_then(|light| targets.of(light).first().copied());
    first.unwrap_or(field)
}

/// The fields of `light` that show the colour of a picture, of those in `fields`.
fn colours_of<'a>(
    light: u32,
    fields: &'a [LayerField],
    targets: Targets<'a>,
) -> impl Iterator<Item = Field> + 'a {
    let colours = (fields.iter()).filter(|at| !matches!(at.shows, Shows::Dimmer(_)));
    colours.filter_map(move |at| targets.of(light).get(at.place).copied())
}

/// The light `light`, and each other light whose dimmer opens for it.
fn lights_for(light: u32, opened_for: &[(u32, u32)]) -> impl Iterator<Item = u32> + '_ {
    once(light).chain(opened_for.iter().map(|(_, dimmer)| *dimmer))
}
