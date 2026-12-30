//! A dark fixture gets light with a colour, an intensity or an FX, so that the operator sees what he set. The
//! engine decides at the press for each light if it is dark: it has no value in the Programmer and none in the last
//! frame.

use super::*;
use engine_core::Rgb;

impl Sender {
    /// Adds to the `effects` of a press what the dark lights need: an intensity for a colour and for the lights
    /// `fx`, which a new FX gives light, and white for an intensity. Gives what it added, for the take of a song.
    pub(super) fn light_dark(&self, effects: &mut Vec<PatchEffect>, fx: &[LightRun]) -> Vec<Deed> {
        let mut needs = Vec::new();
        if !fx.is_empty() {
            needs.push((Property::Colour, fx, Duration::ZERO));
        }
        let mut given = BTreeSet::new();
        for effect in &*effects {
            let PatchEffect::Grab {
                value, runs, fade, ..
            } = effect
            else {
                continue;
            };
            let gives_light = match value {
                Value::Intensity(intensity) => *intensity > 0,
                Value::Colour(colour) => *colour != Rgb::BLACK,
                Value::Position(_) | Value::Gobo(_) | Value::Control(_) => continue,
            };
            given.extend(grabs::lights(runs).map(|light| (value.property(), light)));
            if gives_light {
                needs.push((value.property(), runs, *fade));
            }
        }
        let light: Vec<PatchEffect> = (needs.into_iter())
            .filter_map(|(has, runs, fade)| {
                let value = if has == Property::Colour {
                    Value::Intensity(u16::MAX)
                } else {
                    Value::Colour(Rgb::WHITE)
                };
                let needs = value.property();
                let is_dark = |run: &LightRun| {
                    let light = run.first();
                    !given.contains(&(needs, light.index())) && self.is_dark(light, needs)
                };
                let mut fixtures = self.patch.partners(runs, has, needs);
                if needs == Property::Colour {
                    // A light with a colour wheel is white at rest, so its fixture has light.
                    let has_wheel = |run: &LightRun| {
                        (self.patch.fields(run.first())).is_some_and(|own| !own.mixes_colour())
                    };
                    fixtures.retain(|lights| {
                        !(lights.iter()).any(|run| has_wheel(run) && !is_dark(run))
                    });
                }
                let mut runs = fixtures.concat();
                runs.retain(is_dark);
                (!runs.is_empty()).then_some(PatchEffect::Grab {
                    value,
                    runs,
                    palette: None,
                    fade,
                    group: None,
                })
            })
            .collect();
        let deeds = self.values_of(&light);
        effects.extend(light);
        deeds
    }

    /// `show` where a new colour of `effects` takes the place of the FX of the programmer that drive the
    /// colour there. `None` when no FX goes.
    pub(super) fn with_new_colour(&self, show: &Show, effects: &[PatchEffect]) -> Option<Show> {
        if !show.has_programmer_fx() {
            return None;
        }
        let parts = self.patch.colour_parts();
        let is_colour = |value: &Value| {
            let of = value.property();
            of == Property::Colour || matches!(of, Property::Control(part) if parts.has(part))
        };
        let (mut lights, mut groups) = (Vec::new(), Vec::new());
        for effect in effects {
            if let PatchEffect::Grab { value, runs, .. } = effect
                && is_colour(value)
            {
                lights.extend(runs);
            } else if let PatchEffect::GroupValue(of) = effect
                && is_colour(&of.value)
            {
                let group = Target::Group { group: of.group };
                groups.extend(self.patch.refs_of(&group).into_iter().flatten());
            }
        }
        show.with_colour_on(&lights, &groups, &self.patch)
    }

    /// The values of `effects` as the presses that give them.
    pub(super) fn values_of(&self, effects: &[PatchEffect]) -> Vec<Deed> {
        let value = |effect: &PatchEffect| {
            if let PatchEffect::Grab { value, runs, .. } = effect {
                let target = self.patch.target_of(None, runs)?;
                let value = *value;
                Some(Deed::Value { target, value })
            } else if let PatchEffect::GroupValue(of) = effect {
                let target = Target::Group { group: of.group };
                let value = of.value;
                Some(Deed::Value { target, value })
            } else {
                None
            }
        };
        effects.iter().filter_map(value).collect()
    }

    /// The lights that the FX of the programmer of `show` give light, and those of now do not.
    pub(super) fn new_light(&self, show: &Show) -> Vec<LightRun> {
        let mut lit = show.lit_by_programmer_fx(&self.patch);
        let before = self.show.lit_by_programmer_fx(&self.patch);
        lit.retain(|light| !before.contains(light));
        let run = |light| LightRun::new(light, 1, Lights::MOST);
        lit.into_iter().filter_map(run).collect()
    }

    /// A light with no dimmer that has no intensity gets one too, so that a later cue does not dim it.
    fn is_dark(&self, light: LightNumber, needs: Property) -> bool {
        if self.grabs.holds(light.index(), needs) {
            return false;
        }
        let before = &self.shared.before_masters;
        let word = |field| before.word(field, |at| self.held_channel(at));
        let shown = (self.patch.fields(light)).map(|own| own.seen(word, before.intensity(light)));
        shown.is_some_and(|shown| {
            if needs == Property::Intensity {
                shown.intensity.is_none_or(|part| part == 0)
            } else {
                shown.colour == Some(Rgb::BLACK)
            }
        })
    }

    /// The name of the step of `change`, a press on an FX of the programmer or on Edit cue.
    pub(super) fn did_in_programmer(&self, change: &Change) -> Option<::show::Did> {
        if let Change::EditCue { cue } = change {
            self.show.things().did_edit(*cue)
        } else if let Change::Edit(edit) = change {
            (edit.show.as_ref())?
                .things()
                .did_in_hand(self.show.things())
        } else {
            None
        }
    }
}
