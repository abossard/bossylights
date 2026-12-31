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
use alloc::boxed::Box;
use alloc::collections::BTreeSet;
use alloc::vec;
use alloc::vec::Vec;
use core::ops::Range;
use core::time::Duration;
use engine_core::{
    ControlSet, HoldName, Light, LightNumber, LightRun, Lights, Member, PaletteKind, PatchCommand,
    Property, Real, Rgb, Target, Value,
};
use rig::{PaletteNumbers, Patch, PatchEffect};

/// Lights, each run from its first light to the one after its last. In order, and no 2 touch.
type Runs = Vec<Range<u32>>;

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
    /// The holds of the parts of its colour whose values its steps have, each from this time on.
    pub(crate) parts: Vec<(Duration, HoldName)>,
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
    /// The time and the Fade of its last value of its own property: a colour also has a step for each
    /// value of a part.
    own: (Duration, u32),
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
        let mut holds = Holds {
            parts: patch.colour_parts(),
            ..Holds::default()
        };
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
                            own: (at, fade),
                        };
                        holds.set(property, &lights, &step, &layer);
                        if step.light.colour.is_some_and(|colour| colour != Rgb::BLACK) {
                            holds.light_again(&dimmers_of(&lights, patch), &step, &layer);
                        }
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
                    | Did::GoTo { .. }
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
    // a colour palette gives the colour and its parts
    let mut held: Option<(Light, PaletteNumbers)> = None;
    for effect in effects {
        if let PatchEffect::Grab {
            value,
            runs,
            palette,
            ..
        } = effect
        {
            lights.extend(runs.iter().map(range_of));
            let (light, mut palettes) = held.unwrap_or_default();
            match value.property() {
                Property::Colour => palettes.colour = palette,
                Property::Position => palettes.position = palette,
                Property::Control(part) if palette.is_some() => {
                    palettes.parts = palettes.parts.with(part);
                }
                Property::Intensity | Property::Gobo(_) | Property::Control(_) => {}
            }
            held = Some((light.with(value.property(), &value.light()), palettes));
        }
    }
    let (light, palettes) = held?;
    Some((joined(lights), light, palettes))
}

/// What `of` gives `target`. When it gives nothing, a list gives what `of` gives each of its members:
/// a fixture that is not in the patch does nothing.
fn each_of<T>(target: &Target, of: impl Fn(Target) -> Option<Vec<T>>) -> Vec<T> {
    of(target.clone()).unwrap_or_else(|| {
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

/// The lights whose intensity dims the colour of `lights`.
fn dimmers_of(lights: &[Range<u32>], patch: &Patch) -> Runs {
    let runs = patch.partners(&runs_in(lights), Property::Colour, Property::Intensity);
    joined(runs.iter().flatten().map(range_of).collect())
}

fn runs_in(lights: &[Range<u32>]) -> Vec<LightRun> {
    (lights.iter())
        .filter_map(|run| {
            let first = LightNumber::new(run.start, Lights::MOST)?;
            LightRun::new(first, run.end.checked_sub(run.start)?, Lights::MOST)
        })
        .collect()
}

fn range_of(run: &LightRun) -> Range<u32> {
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
fn cut(lights: &[Range<u32>], by: &[Range<u32>]) -> [Runs; 2] {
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
///
/// A control of `parts` is a part of the colour (ALL-FADERS). In one layer its hold is above the one of
/// the colour ([`HoldName`] has the colour first), and each value of the colour also has the values of
/// the parts that this layer holds then, so a new colour fades from them to their rest.
///
/// | Event | The hold of a part on the same lights, in the same layer | The hold of the colour there |
/// |---|---|---|
/// | a new colour, or a colour comes down from a pass that ends | ends, or takes the value of the palette | takes the colour |
/// | a new value of a part, or a part comes down from a pass that ends | takes it | takes it too |
/// | the colour goes | stays | ends |
/// | the part goes | ends | loses the value of the part |
#[derive(Default)]
struct Holds {
    parts: ControlSet,
    open: Vec<Hold>,
    closed: Vec<Hold>,
    /// The intensities that a Release of a higher layer ended, each with its layer, its lights and its
    /// last value.
    dark: Vec<(PassLayer, Runs, Light)>,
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
            let down: Vec<(PassLayer, Property, Runs, Light)> = (self.open.iter())
                .filter(|hold| comes(hold))
                .filter_map(|hold| {
                    let (of, light) = (hold.name.property, hold.steps.last()?.light);
                    Some((hold.layer.at(end), of, hold.lights.clone(), light))
                })
                .collect();
            for (layer, property, lights, _) in &down {
                // a colour is complete, so the parts of the one below it go too
                let parts = self.parts;
                let goes = |of: Property| {
                    of == *property || (*property == Property::Colour && is_in(parts, of))
                };
                self.let_go(end, lights, |hold| {
                    goes(hold.name.property) && !comes(hold) && hold.layer.at(end) == *layer
                });
            }
            for (layer, part, lights, light) in &down {
                if is_in(self.parts, *part) {
                    self.join(*part, lights, (end, layer), light);
                }
            }
        }
        self.down = at;
    }

    /// `lights` take the value of `step`, whose action has the layer `layer`.
    fn set(&mut self, property: Property, lights: &[Range<u32>], step: &Step, layer: &PassLayer) {
        let layer = &layer.at(step.at);
        match property {
            Property::Colour => self.set_colour(lights, step, layer),
            Property::Intensity => self.put_intensity(lights, (step, layer)),
            Property::Position | Property::Gobo(_) | Property::Control(_) => {
                self.put(property, lights, (step, layer), None);
            }
        }
        if is_in(self.parts, property) {
            self.join(property, lights, (step.at, layer), &step.light);
        }
    }

    /// The new colour of `step` on lights that `dimmers` dim also gives its layer the intensity again
    /// that the hand let go, as a press on a dark fixture does. The other intensities get the value
    /// that they have, because the engine turns a hold that the hand let go on again at its next value.
    fn light_again(&mut self, dimmers: &[Range<u32>], step: &Step, layer: &PassLayer) {
        let layer = &layer.at(step.at);
        let is_of = |hold: &Hold| hold.is_of(Property::Intensity, (step.at, layer));
        let held = (self.open.iter()).filter(|hold| is_of(hold));
        let lit = held.filter_map(|hold| {
            let last = hold.steps.last()?;
            // a new value in a Fade would start the Fade again
            let stays = last.at + ms(last.fade) <= step.at;
            stays.then(|| (cut(&hold.lights, dimmers)[0].clone(), last.light))
        });
        let dark = (self.dark.iter())
            .filter(|(of, ..)| of.at(step.at) == *layer)
            .map(|(_, lights, light)| (cut(lights, dimmers)[0].clone(), *light));
        let again: Vec<(Runs, Light)> = (lit.chain(dark))
            .filter(|(lights, light)| !lights.is_empty() && light.intensity > Some(0))
            .collect();
        for (lights, light) in again {
            let own = Step {
                light,
                palettes: PaletteNumbers::default(),
                ..step.clone()
            };
            self.put_intensity(&lights, (&own, layer));
        }
    }

    /// `lights` take the intensity of `step`, so the one that the hand let go does not come back.
    fn put_intensity(&mut self, lights: &[Range<u32>], (step, layer): (&Step, &PassLayer)) {
        self.forget_dark(lights, (step.at, layer));
        self.put(Property::Intensity, lights, (step, layer), None);
    }

    fn forget_dark(&mut self, lights: &[Range<u32>], (at, layer): (Duration, &PassLayer)) {
        for (of, dark, _) in &mut self.dark {
            if of.at(at) == *layer {
                *dark = cut(dark, lights)[1].clone();
            }
        }
        self.dark.retain(|(_, lights, _)| !lights.is_empty());
    }

    /// The colour of `step`, and each part of it that a palette gives. The other parts end.
    fn set_colour(&mut self, lights: &[Range<u32>], step: &Step, layer: &PassLayer) {
        let when = (step.at, layer);
        // the lights by the values of the parts that they have now
        let mut had: Vec<(Runs, Option<Step>)> = Vec::from([(lights.to_vec(), None)]);
        for part in self.parts.iter().map(Property::Control) {
            self.split(step.at, lights, |hold| hold.is_of(part, when));
            let holds = (self.open.iter()).filter(|hold| hold.is_of(part, when));
            for (hold, last) in holds
                .filter(|hold| hold.is_in(lights))
                .filter_map(|hold| Some((hold, hold.steps.last()?)))
            {
                let mut now = Vec::new();
                for (lights, before) in had {
                    let [inside, outside] = cut(&lights, &hold.lights);
                    let light = before.as_ref().map_or(Light::DARK, |before| before.light);
                    let with = Step {
                        at: last.at.min(step.at),
                        light: light.with(part, &last.light),
                        ..last.clone()
                    };
                    now.extend([(inside, Some(with)), (outside, before)]);
                }
                now.retain(|(lights, _)| !lights.is_empty());
                had = now;
            }
        }
        let given = step.light.controls;
        for part in self.parts.iter().filter(|part| !given.has(*part)) {
            let part = Property::Control(part);
            self.let_go(step.at, lights, |hold| hold.is_of(part, when));
        }
        let own = Step {
            light: Light::DARK.with(Property::Colour, &step.light),
            palettes: PaletteNumbers {
                parts: ControlSet::NONE,
                ..step.palettes
            },
            ..step.clone()
        };
        for (lights, before) in had {
            self.put(Property::Colour, &lights, (&own, layer), before);
        }
        for value in given.values() {
            let (part, light) = (value.property(), value.light());
            // the colour below fades to this value, so the hold of the part gives it only from the end
            // of the Fade: 2 fades of 1 channel are too fast
            let own = Step {
                at: step.at + ms(step.fade),
                light,
                palettes: PaletteNumbers::default(),
                fade: 0,
                ..step.clone()
            };
            self.let_go(step.at, lights, |hold| hold.is_of(part, when));
            let new = self.hold((part, lights.to_vec()), (step.at, layer.clone()), vec![own]);
            self.open.push(new);
            self.join(part, lights, when, &light);
        }
    }

    /// Each hold of the colour on `lights` in the layer `layer` has the value of `part` that `from` has,
    /// from `at` on. The Fade of its colour goes on.
    fn join(
        &mut self,
        part: Property,
        lights: &[Range<u32>],
        (at, layer): (Duration, &PassLayer),
        from: &Light,
    ) {
        let of = |hold: &Hold| hold.is_of(Property::Colour, (at, layer));
        self.split(at, lights, of);
        for hold in (self.open.iter_mut()).filter(|hold| of(hold) && hold.is_in(lights)) {
            let Some(last) = hold.steps.last_mut() else {
                continue;
            };
            let light = last.light.with(part, from);
            if last.at == at || last.light == light {
                last.light = light;
                continue;
            }
            let end = last.at + ms(last.fade);
            let step = Step {
                at,
                light,
                fade: millis(end.saturating_sub(at)),
                ..last.clone()
            };
            hold.steps.push(step);
        }
    }

    /// `lights` take the value of `step` in `property`, in the layer `layer`. The first value of a new
    /// hold fades from the one of `before`.
    fn put(
        &mut self,
        property: Property,
        lights: &[Range<u32>],
        (step, layer): (&Step, &PassLayer),
        before: Option<Step>,
    ) {
        let same = |hold: &Hold| hold.is_of(property, (step.at, layer));
        self.split(step.at, lights, same);
        let mut rest = lights.to_vec();
        for hold in (self.open.iter_mut()).filter(|hold| same(hold)) {
            if hold.is_in(lights) {
                // a value that waits for the end of a Fade does not come any more
                (hold.steps).retain(|each| each.at <= step.at);
                hold.steps.push(step.clone());
            }
            let [_, outside] = cut(&rest, &hold.lights);
            rest = outside;
        }
        if !rest.is_empty() {
            let steps = before.iter().chain([step]).cloned().collect();
            let new = self.hold((property, rest), (step.at, layer.clone()), steps);
            self.open.push(new);
        }
    }

    /// `lights` let `property` go at `at`, or each property, by a Release of the layer
    /// `layer`. A hold of a lower layer goes only as a whole, as live.
    fn release(
        &mut self,
        property: Option<Property>,
        lights: &[Range<u32>],
        (at, layer): (Duration, &PassLayer),
    ) {
        let layer = layer.at(at);
        let of = |hold: &Hold| property.is_none_or(|property| property == hold.name.property);
        self.let_go(at, lights, |hold| of(hold) && hold.layer.at(at) == layer);
        let below = |hold: &Hold| {
            of(hold) && hold.layer.at(at) < layer && cut(&hold.lights, lights)[1].is_empty()
        };
        if let Some(part) = property.filter(|property| is_in(self.parts, *property)) {
            let goes = (self.open.iter()).filter(|hold| below(hold));
            let goes: Vec<(PassLayer, Runs)> = goes
                .map(|hold| (hold.layer.at(at), hold.lights.clone()))
                .chain([(layer.clone(), lights.to_vec())])
                .collect();
            for (layer, lights) in goes {
                self.join(part, &lights, (at, &layer), &Light::DARK);
            }
        }
        if property.is_none_or(|property| property == Property::Intensity) {
            self.forget_dark(lights, (at, &layer));
            let ends = (self.open.iter())
                .filter(|hold| hold.name.property == Property::Intensity && below(hold));
            let dark = ends.filter_map(|hold| {
                let light = hold.steps.last()?.light;
                Some((hold.layer.clone(), hold.lights.clone(), light))
            });
            self.dark.extend(dark);
        }
        self.close(at, below);
    }

    /// Each hold that is `of` ends at `at` on `lights`.
    fn let_go(&mut self, at: Duration, lights: &[Range<u32>], of: impl Fn(&Hold) -> bool) {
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
    fn split(&mut self, at: Duration, lights: &[Range<u32>], of: impl Fn(&Hold) -> bool) {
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
            parts: Vec::new(),
        }
    }

    fn end(mut self) -> Vec<Hold> {
        self.come_down(Duration::MAX);
        self.closed.append(&mut self.open);
        let of_part: Vec<(HoldName, Runs, [Duration; 2], PassLayer)> = (self.closed.iter())
            .filter(|hold| is_in(self.parts, hold.name.property))
            .map(|hold| {
                (
                    hold.name,
                    hold.lights.clone(),
                    hold.during(),
                    hold.layer.clone(),
                )
            })
            .collect();
        let colours = (self.closed.iter_mut()).filter(|hold| hold.has_parts());
        for hold in colours {
            let [from, until] = hold.during();
            let joined = of_part.iter().filter(|(_, lights, ..)| hold.is_in(lights));
            hold.parts = joined
                .filter_map(|(name, _, [start, end], layer)| {
                    let (from, until) = (from.max(*start), until.min(*end));
                    let ends = hold
                        .layer
                        .ends()
                        .chain(layer.ends())
                        .filter(|end| from < *end);
                    let same = |at: &Duration| hold.layer.at(*at) == layer.at(*at);
                    let at = ends.chain([from]).filter(same).min()?;
                    (at <= until).then_some((at, *name))
                })
                .collect();
            hold.parts.sort_unstable();
        }
        self.closed
    }
}

/// Whether `property` is a control of `parts`.
fn is_in(parts: ControlSet, property: Property) -> bool {
    matches!(property, Property::Control(control) if parts.has(control))
}

impl Hold {
    /// Whether it is a hold of `property` in the layer `layer` at `at`.
    fn is_of(&self, property: Property, (at, layer): (Duration, &PassLayer)) -> bool {
        self.name.property == property && self.layer.at(at) == *layer
    }

    /// The thing whose values it has from each song time in ms on, by its place in the take.
    pub(crate) fn things(&self) -> Vec<(u32, u16)> {
        let from = |step: &Step| (millis(step.own.0).max(self.name.from), step.of);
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
    fn is_in(&self, lights: &[Range<u32>]) -> bool {
        self.lights == lights || !cut(&self.lights, lights)[0].is_empty()
    }

    /// The song times at which it starts and ends.
    fn during(&self) -> [Duration; 2] {
        [ms(self.name.from), self.until]
    }

    /// Whether it is a colour with the value of a part of it.
    fn has_parts(&self) -> bool {
        self.name.property == Property::Colour
            && (self.steps.iter()).any(|step| !step.light.controls.held().is_empty())
    }

    /// Its plan: a cue for each of its values. `None` when its lights cannot show
    /// one of them any more.
    pub(crate) fn plan(&self, patch: &Patch) -> Option<Plan> {
        self.plan_of(self.steps.iter().cloned(), patch)
    }

    /// The plan of a colour without the values of its parts, for the time after the hand let one of
    /// them go: each part has the rest that the colour gives it, or its own hold. `None` for a hold with no such value.
    pub(crate) fn plan_alone(&self, patch: &Patch) -> Option<Plan> {
        if !self.has_parts() {
            return None;
        }
        let mut steps: Vec<Step> = Vec::new();
        for step in (self.steps.iter()).filter(|step| step.light.colour.is_some()) {
            let (at, fade) = step.own;
            if steps.last().is_none_or(|last| last.at != at) {
                steps.push(Step {
                    at,
                    fade,
                    light: Light::DARK.with(Property::Colour, &step.light),
                    ..step.clone()
                });
            }
        }
        self.plan_of(steps.into_iter(), patch)
    }

    fn plan_of(&self, steps: impl Iterator<Item = Step>, patch: &Patch) -> Option<Plan> {
        let runs = runs_in(&self.lights);
        let cues = steps.map(|step| {
            let held: Vec<_> = (runs.iter())
                .map(|run| (*run, step.light, step.palettes))
                .collect();
            let cue = patch.cue(&held, &[], &[]).ok()?;
            let fade_in = Real::of_millis(step.fade);
            Some((step.at, cue.with_fade_in(fade_in), Box::default()))
        });
        let cues: Vec<_> = cues.collect::<Option<_>>()?;
        Plan::song(cues.into_iter(), patch).ok()
    }
}
