//! Which of the cue stacks that play beside each other in a cue has each channel in a frame. The one that was added
//! first has the channels on which its cue sets a thing now, and the next one has the others. In the Fade in of a
//! cue a channel can go from one cue stack to another: then both have a part of it.
//!
//! [`Turns::take`] goes 1 time through the cues that show, and then each answer is 1 look at a channel: the time for
//! a frame grows with the values of these cues and not with the number of the pairs of cue stacks.

use crate::Plan;
use crate::compile::Leaf;
use alloc::collections::BTreeSet;
use core::cell::Cell;
use engine_core::{ADDRESSES, ActiveCues, FadeStart, Field, InFade, Pages, Progress, Rows, Since};
use rig::{Shows, Targets};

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
    /// A cue that showed at the last press on Go or Back.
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

    /// Finds who has each channel for `thing` among `trees`. The lights in `no_fx` have no FX.
    pub(crate) fn take(
        &mut self,
        thing: Thing,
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
        self.fill((At::Now, thing), trees, on);
        if trees.all().any(|(_, tree)| tree.fade.is_some()) {
            self.find_fades(thing, trees, on);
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
                        leaf.pictures(|light, fields| {
                            let Some(first) = targets.of(light).first() else {
                                return;
                            };
                            let now = self.of(*first);
                            if !shows(&now, &tree, is_before) {
                                return;
                            }
                            let is_lit = fields.iter().any(|at| {
                                let field = targets.of(light).get(at.place);
                                !matches!(at.shows, Shows::Dimmer(_))
                                    && field.is_some_and(|field| {
                                        of(&self.of(*field)).shows_fx(at_of(own))
                                    })
                            });
                            let lit = of(&now).lit;
                            if is_lit && matches!(lit, 0 | HIDDEN) {
                                self.set(*first, |each| change(each, &|has| has.lit = own));
                            } else if !is_lit && lit == 0 {
                                self.set(*first, |each| change(each, &|has| has.lit = HIDDEN));
                            }
                        });
                    }
                }
            }
        }
    }

    /// Finds the Fade in that changes each channel: that of the first tree which had the channel before it, or
    /// which has the channel now. A tree after the one that has the channel changes nothing.
    fn find_fades(
        &mut self,
        thing: Thing,
        trees: &Trees<'_>,
        (targets, _): (Targets<'_>, &BTreeSet<u32>),
    ) {
        for opens in [false, true] {
            for (at, tree) in trees.all() {
                let Some((_, before)) = tree.fade else {
                    continue;
                };
                let own = number(at);
                let turn = if opens { own | OPENS } else { own };
                let mut fades = |field: Field, had: bool| {
                    let Turn { now, fade, .. } = self.of(field);
                    let comes = now.turn == turn || (had && (now.turn == 0 || turn <= now.turn));
                    if fade == 0 && comes {
                        self.set(field, |each| each.fade = own);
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

    /// The Fade in that changes `field`, and the value of the field at its start. `None` with no such Fade in.
    pub(crate) fn start(
        &self,
        field: Field,
        trees: &Trees<'_>,
        targets: Targets<'_>,
    ) -> Option<(FadeStart, Progress)> {
        let Turn { was, fade, .. } = self.of(field);
        let fade = trees.fade(fade)?;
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
        field: Field,
        (at, cue): (usize, CueOf),
        trees: &Trees<'_>,
    ) -> InFade<f64> {
        let part = |shows: bool| if shows { 1.0 } else { 0.0 };
        let turn = self.of(field);
        let (now, was) = (turn.now.shows_fx(at), turn.was.shows_fx(at));
        let Some(fade) = trees.fade(turn.fade).filter(|_| cue != CueOf::Press) else {
            return InFade::from(part(now || cue == CueOf::Press));
        };
        let own = trees.of(at).and_then(|tree| tree.fade);
        // in the same Fade in the FX gets its part already
        let has_part = own.is_some_and(|(own, _)| own == fade);
        let done = fade.part();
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
