//! A dark fixture gets an intensity with a colour or an FX, so that the operator sees what he set. The
//! engine decides at the press for each light if it is dark: it has no value in the Programmer and none in the last
//! frame. A light with an intensity and no colour is white at the output, and no white is stored
//! ([`engine_core::Offers::whiten`]).
//!
//! The intensity of an FX goes with the FX ([`Sender::without_fx_light`]). The intensity of a colour stays.

use super::*;
use engine_core::Rgb;

impl Sender {
    /// Adds to the `effects` of a press what the dark lights need: an intensity for a colour and for the lights
    /// `fx`, which a new FX gives light. Gives what it added, for the take of a song.
    pub(super) fn light_dark(&self, effects: &mut Vec<PatchEffect>, fx: &[LightRun]) -> Vec<Deed> {
        let mut needs = Vec::new();
        if !fx.is_empty() {
            needs.push((fx, Duration::ZERO, true));
        }
        let mut given = BTreeSet::new();
        for effect in &*effects {
            let PatchEffect::Grab {
                value, runs, fade, ..
            } = effect
            else {
                continue;
            };
            match value {
                Value::Intensity(_) => given.extend(grabs::lights(runs)),
                Value::Colour(colour) if *colour != Rgb::BLACK => needs.push((runs, *fade, false)),
                Value::Colour(_) | Value::Position(_) | Value::Gobo(_) | Value::Control(_) => {}
            }
        }
        let light: Vec<PatchEffect> = (needs.into_iter())
            .filter_map(|(runs, fade, by_fx)| {
                let is_dark = |run: &LightRun| {
                    let light = run.first();
                    !given.contains(&light.index()) && self.is_dark(light)
                };
                let mut runs = with_intensity(&self.patch, runs);
                runs.retain(is_dark);
                (!runs.is_empty()).then_some(PatchEffect::Grab {
                    value: Value::Intensity(u16::MAX),
                    runs,
                    palette: None,
                    fade,
                    group: None,
                    by_fx,
                })
            })
            .collect();
        let deeds = self.values_of(&light);
        effects.extend(light);
        deeds
    }

    /// Adds to `effects` the intensity that an FX gave each light that gets a colour: it is the intensity of the
    /// colour from now on, so it stays when the FX goes.
    pub(super) fn keep_fx_light(&self, effects: &mut Vec<PatchEffect>) {
        let by_fx = self.grabs.lit_by_fx();
        if by_fx.is_empty() {
            return;
        }
        let (mut coloured, mut given) = (BTreeSet::new(), BTreeSet::new());
        for effect in &*effects {
            let PatchEffect::Grab { value, runs, .. } = effect else {
                continue;
            };
            if let Value::Intensity(_) = value {
                given.extend(grabs::lights(runs));
            } else if self.is_colour(value) && *value != Value::Colour(Rgb::BLACK) {
                coloured.extend(grabs::lights(&with_intensity(&self.patch, runs)));
            }
        }
        let runs = grabs::selected(&by_fx, |light| {
            coloured.contains(&light) && !given.contains(&light)
        });
        effects.extend((!runs.is_empty()).then_some(PatchEffect::Grab {
            value: Value::Intensity(u16::MAX),
            runs,
            palette: None,
            fade: Duration::ZERO,
            group: None,
            by_fx: false,
        }));
    }

    /// What takes back each intensity that an FX of the programmer gave and that no FX of `show` on `patch` needs.
    /// `None` when there is none.
    pub(super) fn without_fx_light(&self, show: &Show, patch: &Patch) -> Option<PatchEffect> {
        let given = self.grabs.lit_by_fx();
        if given.is_empty() {
            return None;
        }
        let lit = runs_of(show.lit_by_programmer_fx(patch));
        let needed: BTreeSet<u32> = grabs::lights(&with_intensity(patch, &lit)).collect();
        let runs = grabs::selected(&given, |light| !needed.contains(&light));
        (!runs.is_empty()).then_some(PatchEffect::Release {
            property: Property::Intensity,
            runs,
            fade: Duration::ZERO,
        })
    }

    /// `show` where a new colour of `effects` takes the place of the FX of the programmer that drive the
    /// colour there. `None` when no FX goes.
    pub(super) fn with_new_colour(&self, show: &Show, effects: &[PatchEffect]) -> Option<Show> {
        if !show.has_programmer_fx() {
            return None;
        }
        let (mut lights, mut groups) = (Vec::new(), Vec::new());
        for effect in effects {
            if let PatchEffect::Grab { value, runs, .. } = effect
                && self.is_colour(value)
            {
                lights.extend(runs);
            } else if let PatchEffect::GroupValue(of) = effect
                && self.is_colour(&of.value)
            {
                let group = Target::Group { group: of.group };
                groups.extend(self.patch.refs_of(&group).into_iter().flatten());
            }
        }
        show.with_colour_on(&lights, &groups, &self.patch)
    }

    /// Whether `value` is a colour or a part of it.
    fn is_colour(&self, value: &Value) -> bool {
        let of = value.property();
        let parts = self.patch.colour_parts();
        of == Property::Colour || matches!(of, Property::Control(part) if parts.has(part))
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
        runs_of(lit)
    }

    /// A light with no dimmer that has no intensity gets one too, so that a later cue does not dim it.
    fn is_dark(&self, light: LightNumber) -> bool {
        if self.grabs.holds(light.index(), Property::Intensity) {
            return false;
        }
        let before = &self.shared.before_masters;
        let word = |field| before.word(field, |at| self.held_channel(at));
        let shown = (self.patch.fields(light)).map(|own| own.seen(word, before.intensity(light)));
        shown.is_some_and(|shown| shown.intensity.is_none_or(|part| part == 0))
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

/// The lights that have the intensity of `runs`: a light itself, or the dimmer that the heads share.
fn with_intensity(patch: &Patch, runs: &[LightRun]) -> Vec<LightRun> {
    (patch.partners(runs, Property::Colour, Property::Intensity)).concat()
}

fn runs_of(lights: Vec<LightNumber>) -> Vec<LightRun> {
    let run = |light| LightRun::new(light, 1, Lights::MOST);
    lights.into_iter().filter_map(run).collect()
}
