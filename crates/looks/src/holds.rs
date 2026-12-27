//! What a take holds in the programmer (RECORD-LIVE). Only calculations.
//!
//! ```text
//! the actions on palettes and values --> events in the order of time --> Holds, with the patch of today --> one plan for each hold
//! ```
//!
//! The holds of a pass lie in a layer over those of the take up to the end of the pass. So the take
//! goes on below, and its value shows again when the hand lets a light go.
//!
//! The patch answers each action as it answers the press of the operator. So a palette gives the
//! colour of today, and what it refuses does nothing.

use crate::compile::Plan;
use crate::song_show::millis;
use crate::take::{Did, PassLayer, Take, Thing, ms};
use crate::trail::TRAIL;
use alloc::collections::BTreeSet;
use alloc::vec::Vec;
use core::ops::Range;
use core::time::Duration;
use engine_core::{
    Cue, HoldName, Light, LightNumber, LightRun, Lights, Member, PaletteKind, PatchCommand,
    Property, Real, Refusal, Target, Value,
};
use rig::{PaletteNumbers, Patch, PatchEffect};

/// Lights, each run from its first light to the one after its last. In order, and no 2 touch.
type Runs = Vec<Range<u16>>;

/// One property of some lights while the take holds it. All of these lights had the same values from
/// the time of its name on, so each value fades from the one before it.
pub(crate) struct Hold {
    pub(crate) name: HoldName,
    /// The names of the holds that had its lights before a split, with these values.
    pub(crate) split_from: Vec<HoldName>,
    lights: Runs,
    /// The time at which the take lets it go.
    pub(crate) until: Duration,
    /// Its layer in the take at its start.
    pub(crate) layer: PassLayer,
    /// The values in the order of their time. Some can be before the time of its name: the first value
    /// after it fades from them.
    steps: Vec<Step>,
}

/// The lights take a value, their own one or the one of a palette, in this Fade in ms.
#[derive(Clone)]
struct Step {
    at: Duration,
    /// The place of the thing that gives it in the things of the take.
    of: u16,
    light: Light,
    palettes: PaletteNumbers,
    fade: u32,
}

/// What happens in the programmer.
enum Event<'a> {
    Set {
        thing: &'a Thing,
        of: u16,
        value: Option<Value>,
        fade: u32,
    },
    /// The values of `property` on `target` go: each property and each light without them.
    Release {
        target: Option<&'a Target>,
        property: Option<Property>,
    },
}

impl Take {
    /// What the take holds in the programmer, with `patch`.
    pub(crate) fn holds(&self, patch: &Patch) -> Vec<Hold> {
        let mut holds = Holds::default();
        for (at, layer, event) in self.held_events() {
            holds.come_down(at);
            match event {
                Event::Set {
                    thing,
                    of,
                    value,
                    fade,
                } => {
                    let Some((property, target)) = thing.sets() else {
                        continue;
                    };
                    if let Some((lights, light, palettes)) = taken(thing, target, value, patch) {
                        let step = Step {
                            at,
                            of,
                            light,
                            palettes,
                            fade,
                        };
                        holds.set(property, &lights, &step, &layer);
                    }
                }
                Event::Release { target, property } => {
                    let all = || core::iter::once(0..Lights::MOST.count()).collect();
                    holds.release(
                        property,
                        &target.map_or_else(all, |of| lights_of(of, patch)),
                        (at, &layer),
                    );
                }
            }
        }
        holds.end()
    }

    /// What happens in the programmer, each with its song time and with the layer of its
    /// action.
    fn held_events(&self) -> Vec<(Duration, PassLayer, Event<'_>)> {
        let mut events = Vec::new();
        for action in &self.actions {
            let Some(thing) = self.thing(action) else {
                continue;
            };
            let (at, layer) = (action.at(), action.layer());
            let set = |value, fade| Event::Set {
                thing,
                of: action.thing,
                value,
                fade,
            };
            match (&action.did, thing) {
                (Did::Apply { fade }, _) => events.push((at, layer, set(None, *fade))),
                (Did::Values(values), _) => {
                    let points = values.points().iter();
                    events.extend(points.map(|&(since, value)| {
                        (at + ms(since), layer.clone(), set(Some(value), 0))
                    }));
                }
                (Did::Release, Thing::Programmer { target, property }) => {
                    let (target, property) = (target.as_deref(), *property);
                    events.push((at, layer, Event::Release { target, property }));
                }
                (Did::ReleaseAll, _) => {
                    let (target, property) = (None, None);
                    events.push((at, layer, Event::Release { target, property }));
                }
                (
                    Did::On(_)
                    | Did::Off { .. }
                    | Did::Held { .. }
                    | Did::Line(_)
                    | Did::Go { .. }
                    | Did::Back { .. }
                    | Did::Release,
                    _,
                ) => {}
            }
        }
        events.sort_by_key(|(at, ..)| *at);
        events
    }
}

/// The lights of `target` that take `value`, or the values of the palette `thing`, as the patch gives
/// them after the same press.
fn taken(
    thing: &Thing,
    target: &Target,
    value: Option<Value>,
    patch: &Patch,
) -> Option<(Runs, Light, PaletteNumbers)> {
    let press = |target| {
        // the fade is the one of the step
        let fade = Duration::ZERO;
        match (thing, value) {
            (Thing::Palette { kind, name, .. }, _) => {
                let palette = *name;
                Some(match kind {
                    PaletteKind::Colour => PatchCommand::ApplyPalette {
                        target,
                        palette,
                        fade,
                    },
                    PaletteKind::Position => PatchCommand::ApplyPositionPalette {
                        target,
                        palette,
                        fade,
                    },
                })
            }
            (_, value) => value.map(|value| PatchCommand::Grab { target, value }),
        }
    };
    let effects = each_of(target, |target| {
        Some(patch.update(press(target)?, &[]).ok()?.1)
    });
    let mut lights = Runs::new();
    let mut held = None;
    for effect in effects {
        if let PatchEffect::Grab {
            value,
            runs,
            palette,
            ..
        } = effect
        {
            lights.extend(runs.iter().map(range_of));
            let of = |property| palette.filter(|_| value.property() == property);
            let palettes = PaletteNumbers {
                colour: of(Property::Colour),
                position: of(Property::Position),
            };
            held = Some((value.light(), palettes));
        }
    }
    let (light, palettes) = held?;
    Some((joined(lights), light, palettes))
}

/// What `of` gives `target`. When it gives nothing, a list gives what `of` gives each of its members:
/// a fixture that is not in the patch does nothing.
fn each_of<T>(target: &Target, of: impl Fn(Target) -> Option<Vec<T>>) -> Vec<T> {
    of(*target).unwrap_or_else(|| {
        let members = match target {
            Target::Members { members } => members.as_slice(),
            Target::Light { .. } | Target::Fixture { .. } | Target::Group { .. } => &[],
        };
        let one = members.iter().map(|member| match *member {
            Member::Light { light } => Target::Light { light },
            Member::Fixture { fixture } => Target::Fixture { fixture },
        });
        one.filter_map(of).flatten().collect()
    })
}

fn lights_of(target: &Target, patch: &Patch) -> Runs {
    let runs = each_of(target, |target| patch.runs(target).ok());
    joined(runs.iter().map(range_of).collect())
}

fn range_of(run: &LightRun) -> Range<u16> {
    let first = run.first().index();
    first..first.saturating_add(run.count())
}

/// `runs` in order, as the fewest runs.
fn joined(mut runs: Runs) -> Runs {
    runs.sort_unstable_by_key(|run| run.start);
    let mut joined = Runs::with_capacity(runs.len());
    for run in runs {
        match joined.last_mut() {
            Some(last) if run.start <= last.end => last.end = last.end.max(run.end),
            Some(_) | None => joined.push(run),
        }
    }
    joined
}

/// The lights of `lights` that are in `by`, and those that are not.
fn cut(lights: &[Range<u16>], by: &[Range<u16>]) -> [Runs; 2] {
    let [mut inside, mut outside] = [Runs::new(), Runs::new()];
    for run in lights {
        let mut from = run.start;
        for by in by {
            let both = by.start.max(from)..by.end.min(run.end);
            if !both.is_empty() {
                outside.push(from..both.start);
                from = both.end;
                inside.push(both);
            }
        }
        outside.push(from..run.end);
    }
    outside.retain(|run| !run.is_empty());
    [inside, outside]
}

/// The holds while the events come one after the other. No 2 open holds of one property and one layer
/// have the same light.
#[derive(Default)]
struct Holds {
    open: Vec<Hold>,
    closed: Vec<Hold>,
    /// The layers up to this time came down.
    down: Duration,
}

impl Holds {
    /// The holds of each pass that ends up to `at` come down to the passes below it that did not, and
    /// take their lights from them.
    fn come_down(&mut self, at: Duration) {
        let ends: BTreeSet<Duration> = (self.open.iter())
            .flat_map(|hold| hold.layer.ends())
            .filter(|end| self.down < *end && *end <= at)
            .collect();
        for end in ends {
            let comes = |hold: &Hold| hold.layer.ends().any(|of| of == end);
            let down: Vec<(PassLayer, Property, Runs)> = (self.open.iter())
                .filter(|hold| comes(hold))
                .map(|hold| (hold.layer.at(end), hold.name.property, hold.lights.clone()))
                .collect();
            for (layer, property, lights) in down {
                self.let_go(end, &lights, |hold| {
                    hold.name.property == property && !comes(hold) && hold.layer.at(end) == layer
                });
            }
        }
        self.down = at;
    }

    /// `lights` take the value of `step`, whose action has the layer `layer`.
    fn set(&mut self, property: Property, lights: &[Range<u16>], step: &Step, layer: &PassLayer) {
        let layer = layer.at(step.at);
        let same = |hold: &Hold| hold.name.property == property && hold.layer.at(step.at) == layer;
        self.split(step.at, lights, same);
        let mut rest = lights.to_vec();
        for hold in (self.open.iter_mut()).filter(|hold| same(hold)) {
            if hold.is_in(lights) {
                hold.steps.push(step.clone());
            }
            let [_, outside] = cut(&rest, &hold.lights);
            rest = outside;
        }
        // a cue has room for so many runs
        for lights in rest.chunks(Cue::MOST) {
            let steps = Vec::from([step.clone()]);
            let new = self.hold((property, lights.to_vec()), (step.at, layer.clone()), steps);
            self.open.push(new);
        }
    }

    /// `lights` let `property` go at `at`, or each property, by a Release of the layer
    /// `layer`. A hold of a lower layer goes only as a whole, as live.
    fn release(
        &mut self,
        property: Option<Property>,
        lights: &[Range<u16>],
        (at, layer): (Duration, &PassLayer),
    ) {
        let layer = layer.at(at);
        let of = |hold: &Hold| property.is_none_or(|property| property == hold.name.property);
        self.let_go(at, lights, |hold| of(hold) && hold.layer.at(at) == layer);
        self.close(at, |hold| {
            of(hold) && hold.layer.at(at) < layer && cut(&hold.lights, lights)[1].is_empty()
        });
    }

    /// Each hold that is `of` ends at `at` on `lights`.
    fn let_go(&mut self, at: Duration, lights: &[Range<u16>], of: impl Fn(&Hold) -> bool) {
        self.split(at, lights, &of);
        self.close(at, |hold| of(hold) && hold.is_in(lights));
    }

    /// Each open hold that is `of` ends at `at`. One that starts there never was.
    fn close(&mut self, at: Duration, of: impl Fn(&Hold) -> bool) {
        let (ends, stay): (Vec<_>, _) = (core::mem::take(&mut self.open).into_iter()).partition(of);
        self.open = stay;
        let ends = ends.into_iter().map(|hold| Hold { until: at, ..hold });
        (self.closed).extend(ends.filter(|hold| ms(hold.name.from) < hold.until));
    }

    /// From `at` on, each hold that is `of` is on lights that are all in `lights`, or all beside them.
    fn split(&mut self, at: Duration, lights: &[Range<u16>], of: impl Fn(&Hold) -> bool) {
        let mut parts = Vec::new();
        for hold in self.open.iter().filter(|hold| of(hold)) {
            if hold.lights == lights {
                continue;
            }
            let [inside, outside] = cut(&hold.lights, lights);
            if inside.is_empty() || outside.is_empty() {
                continue;
            }
            let last = hold.steps.len().saturating_sub(TRAIL);
            let steps: Vec<Step> = hold.steps.iter().skip(last).cloned().collect();
            let split_from: Vec<HoldName> = (hold.split_from.iter().copied())
                .chain([hold.name])
                .collect();
            let layer = hold.layer.at(at);
            parts.push((hold.name, [inside, outside], layer, steps, split_from));
        }
        for (name, both, layer, steps, split_from) in parts {
            self.close(at, |hold| hold.name == name);
            for lights in both {
                let part = self.hold((name.property, lights), (at, layer.clone()), steps.clone());
                self.open.push(Hold {
                    split_from: split_from.clone(),
                    ..part
                });
            }
        }
    }

    /// `property` of `lights` from `from` on, in the layer `layer`, with the values of `steps`.
    fn hold(
        &self,
        (property, lights): (Property, Runs),
        (from, layer): (Duration, PassLayer),
        steps: Vec<Step>,
    ) -> Hold {
        let mut name = HoldName {
            property,
            from: millis(from),
            light: lights.first().map_or(0, |run| run.start),
            among: 0,
        };
        // one of another layer can have the same start and the same first light
        while (self.open.iter().chain(&self.closed)).any(|hold| hold.name == name) {
            let Some(next) = name.among.checked_add(1) else {
                break;
            };
            name.among = next;
        }
        Hold {
            name,
            split_from: Vec::new(),
            lights,
            until: Duration::MAX,
            layer,
            steps,
        }
    }

    fn end(mut self) -> Vec<Hold> {
        self.come_down(Duration::MAX);
        self.closed.append(&mut self.open);
        self.closed
    }
}

impl Hold {
    /// The thing whose values it has from each song time in ms on, by its place in the take.
    pub(crate) fn things(&self) -> Vec<(u32, u16)> {
        let from = |step: &Step| (millis(step.at).max(self.name.from), step.of);
        let mut things: Vec<(u32, u16)> = Vec::new();
        for (at, new) in self.steps.iter().map(from) {
            match things.last_mut() {
                // a step before the start of the hold, whose value did not stay
                Some(last) if last.0 == at => last.1 = new,
                Some(last) if last.1 == new => {}
                Some(_) | None => things.push((at, new)),
            }
        }
        things
    }

    /// Whether its lights are in `lights`, when they are not beside them ([`Holds::split`]).
    fn is_in(&self, lights: &[Range<u16>]) -> bool {
        self.lights == lights || !cut(&self.lights, lights)[0].is_empty()
    }

    /// Its plan, which fits `room`: a cue for each of its values. `None` when its lights cannot show
    /// one of them any more.
    pub(crate) fn plan(&self, patch: &Patch, room: usize) -> Result<Option<Plan>, Refusal> {
        let runs: Vec<LightRun> = (self.lights.iter())
            .filter_map(|run| {
                let first = LightNumber::new(run.start, Lights::MOST)?;
                LightRun::new(first, run.end.checked_sub(run.start)?, Lights::MOST)
            })
            .collect();
        let mut refused = None;
        // a cue is large, so only one at a time is in memory
        let cues = self.steps.iter().map_while(|step| {
            let held: Vec<_> = (runs.iter())
                .map(|run| (*run, step.light, step.palettes))
                .collect();
            match patch.cue(&held, &[]) {
                Ok(cue) => Some((step.at, cue.with_fade_in(Real::of_millis(step.fade)))),
                Err(reason) => {
                    refused = Some(reason);
                    None
                }
            }
        });
        let plan = Plan::song(cues, patch, room);
        match refused.map_or(plan, Err) {
            Ok(plan) => Ok(Some(plan)),
            Err(Refusal::WorkLimit) => Err(Refusal::WorkLimit),
            Err(_) => Ok(None),
        }
    }
}
