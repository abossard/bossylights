//! What a take holds in the programmer (RECORD-LIVE). Only calculations.
//!
//! ```text
//! the actions on palettes and values --> events in the order of time --> Holds, with the patch of today --> one plan for each hold
//! ```
//!
//! The patch answers each action as it answers the press of the operator. So a palette gives the
//! colour of today, and what it refuses does nothing.

use crate::compile::Plan;
use crate::song_show::millis;
use crate::take::{Did, Take, Thing, ms, stays};
use crate::trail::TRAIL;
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
    /// The values in the order of their time. Some can be before the time of its name: the first value
    /// after it fades from them.
    steps: Vec<Step>,
}

/// The lights take a value, their own one or the one of a palette, in this Fade in ms.
#[derive(Clone)]
struct Step {
    at: Duration,
    /// The song time up to which it is over what the rest of the take does.
    over: Duration,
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
        for (at, over, event) in self.held_events() {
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
                            over,
                            of,
                            light,
                            palettes,
                            fade,
                        };
                        holds.set(property, &lights, &step);
                    }
                }
                Event::Release { target, property } => {
                    let all = || core::iter::once(0..Lights::MOST.count()).collect();
                    holds.release(
                        property,
                        &target.map_or_else(all, |of| lights_of(of, patch)),
                        (at, over),
                    );
                }
            }
        }
        holds.close()
    }

    /// What happens in the programmer, each with its song time and with the one up to which it is over
    /// what the rest of the take does.
    fn held_events(&self) -> Vec<(Duration, Duration, Event<'_>)> {
        let mut events = Vec::new();
        for action in &self.actions {
            let Some(thing) = self.thing(action) else {
                continue;
            };
            let (at, over) = (action.at(), action.over());
            let set = |value, fade| Event::Set {
                thing,
                of: action.thing,
                value,
                fade,
            };
            match (&action.did, thing) {
                (Did::Apply { fade }, _) => events.push((at, over, set(None, *fade))),
                (Did::Values(values), _) => {
                    let points = values.points().iter();
                    events.extend(
                        points.map(|&(since, value)| (at + ms(since), over, set(Some(value), 0))),
                    );
                }
                (Did::Release, Thing::Programmer { target, property }) => {
                    let (target, property) = (target.as_deref(), *property);
                    events.push((at, over, Event::Release { target, property }));
                }
                (Did::ReleaseAll, _) => {
                    let (target, property) = (None, None);
                    events.push((at, over, Event::Release { target, property }));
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

/// The holds while the events come one after the other. No 2 open holds of one property have the
/// same light.
#[derive(Default)]
struct Holds {
    open: Vec<Hold>,
    closed: Vec<Hold>,
}

impl Holds {
    /// `lights` take the value of `step`, but not those of a hold that is over it.
    fn set(&mut self, property: Property, lights: &[Range<u16>], step: &Step) {
        let when = (step.at, step.over);
        self.split(Some(property), lights, when);
        let mut rest = lights.to_vec();
        for hold in (self.open.iter_mut()).filter(|hold| hold.name.property == property) {
            if hold.gives_way(Some(property), when) && hold.is_in(lights) {
                hold.steps.push(step.clone());
            }
            let [_, outside] = cut(&rest, &hold.lights);
            rest = outside;
        }
        // a cue has room for so many runs
        for lights in rest.chunks(Cue::MOST) {
            let steps = Vec::from([step.clone()]);
            let new = Hold::new(property, lights.to_vec(), step.at, steps);
            self.open.push(new);
        }
    }

    /// `lights` let `property` go at `at`, or each property, but not a hold that is over this Release,
    /// which is over the take up to `over`.
    fn release(
        &mut self,
        property: Option<Property>,
        lights: &[Range<u16>],
        (at, over): (Duration, Duration),
    ) {
        self.split(property, lights, (at, over));
        for hold in core::mem::take(&mut self.open) {
            if hold.gives_way(property, (at, over)) && hold.is_in(lights) {
                self.closed.push(Hold { until: at, ..hold });
            } else {
                self.open.push(hold);
            }
        }
    }

    /// From `at` on, each hold that [gives way](Hold::gives_way) is on lights that are all in `lights`,
    /// or all beside them.
    fn split(
        &mut self,
        property: Option<Property>,
        lights: &[Range<u16>],
        (at, over): (Duration, Duration),
    ) {
        let mut beside = Vec::new();
        for hold in (self.open.iter_mut()).filter(|hold| hold.gives_way(property, (at, over))) {
            if hold.lights == lights {
                continue;
            }
            let [inside, outside] = cut(&hold.lights, lights);
            if inside.is_empty() || outside.is_empty() {
                continue;
            }
            let last = hold.steps.len().saturating_sub(TRAIL);
            let part = |lights| Hold {
                split_from: (hold.split_from.iter().copied())
                    .chain([hold.name])
                    .collect(),
                ..Hold::new(
                    hold.name.property,
                    lights,
                    at,
                    hold.steps.iter().skip(last).cloned().collect(),
                )
            };
            beside.push(part(outside));
            let whole = core::mem::replace(hold, part(inside));
            self.closed.push(Hold { until: at, ..whole });
        }
        self.open.append(&mut beside);
    }

    fn close(mut self) -> Vec<Hold> {
        self.closed.append(&mut self.open);
        (self.closed).retain(|hold| ms(hold.name.from) < hold.until);
        self.closed
    }
}

impl Hold {
    /// `property` of `lights` from `from` on, with the values of `steps`.
    fn new(property: Property, lights: Runs, from: Duration, steps: Vec<Step>) -> Self {
        Self {
            name: HoldName {
                property,
                from: millis(from),
                light: lights.first().map_or(0, |run| run.start),
            },
            split_from: Vec::new(),
            lights,
            until: Duration::MAX,
            steps,
        }
    }

    /// Whether an action on `property`, or on each property, at the song time `at` can change it: the
    /// action is over the take up to `over`, and the hold is not over the action.
    fn gives_way(&self, property: Option<Property>, (at, over): (Duration, Duration)) -> bool {
        let above = (self.steps.last()).is_some_and(|step| stays(step.over, (at, over)));
        !above && property.is_none_or(|property| property == self.name.property)
    }

    /// The thing whose values it has from each song time in ms on, by its place in the take.
    pub(crate) fn things(&self) -> Vec<(u32, u16)> {
        let from = |step: &Step| (millis(step.at).max(self.name.from), step.of);
        let mut things: Vec<(u32, u16)> = Vec::new();
        for (at, thing) in self.steps.iter().map(from) {
            match things.last_mut() {
                // a step before the start of the hold, whose value did not stay
                Some(last) if last.0 == at => last.1 = thing,
                Some(last) if last.1 == thing => {}
                Some(_) | None => things.push((at, thing)),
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
