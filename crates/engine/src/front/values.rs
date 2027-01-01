//! The values of the Programmer in Undo. A step has the changes that made the values of before, and those
//! that made the values of after, both without what the step did not change.

use super::*;
use crate::grabs::holds_of;
use ::show::{Act, Did, How, Part as Of};

/// The values before a press and after it.
pub(super) type Values = [Vec<PatchEffect>; 2];

/// The rows and the FX of the Programmer before a press and after it.
pub(super) type Own = [::show::Values; 2];

/// 1 light with 1 property, a group that has no light for the property, or 1 channel.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord)]
enum At {
    Light(Property, u32),
    Group(String, Property),
    Channel(usize),
}

#[expect(
    clippy::large_enum_variant,
    reason = "there is 1 for each light, and a box takes memory for each one"
)]
#[derive(Clone, PartialEq)]
enum Is {
    /// A [`PatchEffect::Grab`] with no runs, or a [`PatchEffect::GroupValue`].
    Value(PatchEffect),
    Byte(u8),
}

/// What Undo makes of the values of the Programmer.
#[derive(Default)]
pub(super) struct Back {
    pub(super) effects: Vec<PatchEffect>,
    /// The groups with no light whose value goes.
    groups: Vec<(Text, Property)>,
    /// A value that somebody changed later stays.
    pub(super) kept: bool,
}

impl Back {
    pub(super) fn is_empty(&self) -> bool {
        self.effects.is_empty() && self.groups.is_empty()
    }
}

/// What is other in `after` than in `before`. `None` when nothing is.
pub(super) fn changed(before: &[PatchEffect], after: &[PatchEffect]) -> Option<Values> {
    let only = |of: &[PatchEffect], other: &[PatchEffect]| {
        let new = of.iter().filter(|effect| !other.contains(effect));
        new.cloned().collect::<Vec<_>>()
    };
    let values = [only(before, after), only(after, before)];
    values.iter().any(|of| !of.is_empty()).then_some(values)
}

/// The step `first` and the later step `next` of the same gesture as 1 step.
pub(super) fn joined([a, b]: &Values, [c, d]: Values) -> Values {
    if *b == c {
        return [a.clone(), d];
    }
    let of = [&**a, &**b, &*c, &*d].map(spread);
    let [mut before, mut after] =
        [How::Before, How::After].map(|how| how.map(of.each_ref(), How::one));
    ::show::trim_map(&mut before, &mut after);
    [before, after].map(|values| effects_of(&values))
}

/// Whether both steps changed the same properties of the same lights: 1 move of a fader that has no end. A step
/// that changed no value, as one that gives or takes out an FX, is no move of a fader.
pub(super) fn same_place([_, a]: &Values, [_, b]: &Values) -> bool {
    let places = |of: &[PatchEffect]| spread(of).into_keys().collect::<Vec<_>>();
    let first = places(a);
    !first.is_empty() && first == places(b)
}

pub(super) fn bytes([before, after]: &Values) -> usize {
    size_of_val(&**before) + size_of_val(&**after)
}

fn spread(effects: &[PatchEffect]) -> BTreeMap<At, Is> {
    let mut values = BTreeMap::new();
    for effect in effects {
        match effect {
            PatchEffect::Grab {
                value,
                runs,
                palette,
                fade,
                group,
                by_fx,
            } => {
                let is = Is::Value(PatchEffect::Grab {
                    value: *value,
                    runs: Vec::new(),
                    palette: *palette,
                    fade: *fade,
                    group: *group,
                    by_fx: *by_fx,
                });
                for light in grabs::lights(runs) {
                    values.insert(At::Light(value.property(), light), is.clone());
                }
            }
            PatchEffect::GroupValue(of) => {
                let at = At::Group(of.group.as_str().to_owned(), of.value.property());
                values.insert(at, Is::Value(effect.clone()));
            }
            PatchEffect::Send(EngineCommand::Raw(RawChange::Hold {
                universe,
                set,
                value,
            })) => {
                let channels = set.addresses();
                let first = usize::from(*universe) * ADDRESSES;
                values.extend(channels.map(|at| (At::Channel(first + at), Is::Byte(*value))));
            }
            PatchEffect::Patched { .. }
            | PatchEffect::Copied(_)
            | PatchEffect::Fields(_)
            | PatchEffect::GroupMasters(_)
            | PatchEffect::Send(_)
            | PatchEffect::Release { .. }
            | PatchEffect::Gone { .. }
            | PatchEffect::Rebind { .. } => {}
        }
    }
    values
}

/// The changes that hold `values`: first the lights by property, then the groups and the channels.
fn effects_of(values: &BTreeMap<At, Is>) -> Vec<PatchEffect> {
    let mut grabs: Vec<(PatchEffect, Vec<u32>)> = Vec::new();
    let (mut groups, mut bytes) = (Vec::new(), Vec::new());
    for (at, is) in values {
        match (at, is) {
            (At::Light(property, light), Is::Value(value)) => {
                // the lights of 1 property are side by side
                let same = grabs.iter_mut().rev().take_while(|(of, _)| {
                    matches!(of, PatchEffect::Grab { value, .. } if value.property() == *property)
                });
                match same.into_iter().find(|(of, _)| of == value) {
                    Some((_, all)) => all.push(*light),
                    None => grabs.push((value.clone(), vec![*light])),
                }
            }
            (At::Group(..), Is::Value(value)) => groups.push(value.clone()),
            (At::Channel(at), Is::Byte(byte)) => bytes.push((*at, *byte)),
            _ => {}
        }
    }
    let grabs = grabs.into_iter().map(|(of, all)| {
        let PatchEffect::Grab {
            value,
            palette,
            fade,
            group,
            by_fx,
            ..
        } = of
        else {
            return of;
        };
        PatchEffect::Grab {
            value,
            runs: runs_of(&all),
            palette,
            fade,
            group,
            by_fx,
        }
    });
    let bytes = holds_of(bytes).into_iter().map(EngineCommand::Raw);
    (grabs.chain(groups))
        .chain(bytes.map(PatchEffect::Send))
        .collect()
}

/// The lights `all`, in their order, as runs.
fn runs_of(all: &[u32]) -> Vec<LightRun> {
    let runs = all.chunk_by(|light, next| light.checked_add(1) == Some(*next));
    runs.filter_map(|run| {
        let first = engine_core::LightNumber::new(*run.first()?, Lights::MOST)?;
        LightRun::new(first, u32::try_from(run.len()).ok()?, Lights::MOST)
    })
    .collect()
}

/// The values of `before` that are not in `after`. `None` when `after` has a value that `before` does not have.
fn left_of(before: &[PatchEffect], after: &[PatchEffect]) -> Option<Vec<PatchEffect>> {
    // a fader that moves gives a new value, so it stops here
    let had = |now: &PatchEffect| {
        let PatchEffect::Grab { value: now, .. } = now else {
            return true;
        };
        let mut was = before.iter();
        was.any(|was| matches!(was, PatchEffect::Grab { value, .. } if value == now))
    };
    if !after.iter().all(had) {
        return None;
    }
    let (mut was, now) = (spread(before), spread(after));
    let same = now.into_iter().all(|(at, is)| was.remove(&at) == Some(is));
    same.then(|| effects_of(&was))
}

fn has_all(all: &[::show::Ref], some: &[::show::Ref]) -> bool {
    some.iter().all(|of| all.contains(of))
}

/// The name of a step of the Programmer: what the values are of, and on how many fixtures.
fn did_with(
    show: &::show::Show,
    patch: &Patch,
    [before, after]: &Values,
    own: Option<&Own>,
) -> Did {
    // a release can leave a line with fewer fixtures
    let had = |[was, now]: &Own| {
        let rows = |row: &::show::Row| {
            let mut old = was.rows.iter();
            old.any(|old| (&old.what, &old.to) == (&row.what, &row.to) && has_all(&old.on, &row.on))
        };
        let fx = |row: &::show::FxRow| {
            let mut old = was.fx.iter();
            old.any(|old| old.fx == row.fx && has_all(&old.on, &row.on))
        };
        now.rows.iter().all(rows) && now.fx.iter().all(fx)
    };
    let left = left_of(before, after);
    let act = if left.is_some() && own.is_none_or(had) {
        Act::Release
    } else {
        Act::Set
    };
    let of = left.as_ref().unwrap_or(after);
    // a line of values can have the same first value as before, and then only its row is new
    let new_spreads = own.into_iter().flat_map(|[was, now]| {
        let new = now.rows.iter().filter(|row| !was.rows.contains(row));
        let new = new.filter(|row| row.to.is_some());
        new.filter_map(|row| Some(rig::choices::first_of(row, patch)?.value.property()))
    });
    let mut properties: Vec<(Option<Property>, String)> = (of.iter())
        .map(|effect| {
            let property = match effect {
                PatchEffect::Grab { value, .. } => Some(value.property()),
                PatchEffect::GroupValue(of) => Some(of.value.property()),
                PatchEffect::Patched { .. }
                | PatchEffect::Copied(_)
                | PatchEffect::Fields(_)
                | PatchEffect::GroupMasters(_)
                | PatchEffect::Send(_)
                | PatchEffect::Release { .. }
                | PatchEffect::Gone { .. }
                | PatchEffect::Rebind { .. } => None,
            };
            let name = property.map_or_else(|| "Channels".to_owned(), |of| patch.name_of(of));
            (property, name)
        })
        .chain(new_spreads.map(|of| (Some(of), patch.name_of(of))))
        .collect();
    properties.sort_unstable();
    properties.dedup();
    let mut properties: Vec<String> = properties.into_iter().map(|(_, name)| name).collect();
    if properties.is_empty() {
        // Store of a palette links the values of the Programmer to it: no value changes
        let linked = own.into_iter().flat_map(|[was, now]| {
            let new = now.rows.iter().filter(|row| !was.rows.contains(row));
            new.filter_map(|row| {
                let ::show::What::Palette(id) = row.what else {
                    return None;
                };
                show.palette(id)
            })
        });
        if let Some(palette) = linked.into_iter().next() {
            return Did::one(act, Of::Palette, palette.name.as_str());
        }
        properties.push("FX".to_owned());
    }
    let runs = of.iter().flat_map(|effect| match effect {
        PatchEffect::Grab { runs, .. } => runs.as_slice(),
        PatchEffect::Patched { .. }
        | PatchEffect::Copied(_)
        | PatchEffect::Fields(_)
        | PatchEffect::GroupMasters(_)
        | PatchEffect::Send(_)
        | PatchEffect::Release { .. }
        | PatchEffect::Gone { .. }
        | PatchEffect::Rebind { .. }
        | PatchEffect::GroupValue(_) => &[],
    });
    Did {
        count: patch.fixtures_on(runs),
        properties,
        ..Did::one(act, Of::Values, "")
    }
}

impl Sender {
    /// Does `press` of the client `who`. What it changes in the Programmer is a step of Undo: a part of the
    /// step of the same `gesture`, and for a control with no gesture a part of its last step while it moves
    /// the same values.
    pub fn values_by<T>(
        &mut self,
        who: Hand,
        gesture: Option<u32>,
        press: impl FnOnce(&mut Self) -> T,
    ) -> T {
        self.values_did(who, gesture, None, press)
    }

    /// [`Self::values_by`], where `did` says what the press does.
    pub(super) fn values_did<T>(
        &mut self,
        who: Hand,
        gesture: Option<u32>,
        did: Option<Did>,
        press: impl FnOnce(&mut Self) -> T,
    ) -> T {
        let (before, steps, show) = (self.held_values(), self.steps_load().0, self.show());
        let pressed = press(self);
        if self.steps_load().0 != steps {
            return pressed;
        }
        let own = [&show, &self.show].map(|show| show.things().hand());
        let own =
            (own[0] != own[1]).then(|| Box::new(own.map(|own| own.cloned().unwrap_or_default())));
        let values = changed(&before, &self.held_values());
        if values.is_some() || own.is_some() {
            let values = values.unwrap_or_default();
            let (show, patch) = (self.show.things(), &self.patch);
            let name = |whole: &Values, own: Option<&Own>| {
                did.unwrap_or_else(|| did_with(show, patch, whole, own))
            };
            self.steps.keep_values(who, gesture, (values, own), name);
        }
        pressed
    }

    /// The show with the rows and the FX of before the step `own`. `None` when they are other now than the step left
    /// them.
    pub(super) fn own_back(&self, [before, after]: &Own) -> Option<Show> {
        let now = self.show.things().hand();
        let same = now.map_or(after.is_empty(), |now| now == after);
        same.then(|| self.show.with_programmer(before.clone()))
    }

    /// Takes `show`, whose Programmer has other rows and FX.
    pub(super) fn take_own(&mut self, show: Show) -> Result<(), Refusal> {
        if self.show.has_programmer_fx() || show.has_programmer_fx() {
            self.publish(Vec::new(), Some(&show), None, &[])?;
        }
        self.show.set(Arc::new(show));
        Ok(())
    }

    /// The values of the Programmer without the step from `before` to `after`. A value that is no longer as
    /// the step left it stays.
    pub(super) fn values_back(&self, [before, after]: &Values) -> Back {
        let (was, left, now) = (spread(before), spread(after), spread(&self.held_values()));
        let mut back = Back::default();
        let (mut held, mut gone) = (BTreeMap::new(), BTreeMap::new());
        for at in was.keys().chain(left.keys()).collect::<BTreeSet<_>>() {
            let (was, left, now) = (was.get(at), left.get(at), now.get(at));
            if was == left || now == was {
                continue;
            }
            let has_light = match at {
                At::Light(_, light) => (engine_core::LightNumber::new(*light, Lights::MOST))
                    .is_some_and(|light| self.patch.fields(light).is_some()),
                At::Group(..) | At::Channel(_) => true,
            };
            if now != left {
                back.kept = true;
            } else if let Some(was) = was.filter(|_| has_light) {
                held.insert(at.clone(), was.clone());
            } else if let Some(left) = left {
                gone.insert(at.clone(), left.clone());
            }
        }
        // a colour takes its lights from the controls that are a part of it
        let parts = self.patch.colour_parts();
        for (at, is) in &now {
            if let At::Light(property @ Property::Control(control), light) = at
                && parts.has(*control)
                && !gone.contains_key(at)
                && held.contains_key(&At::Light(Property::Colour, *light))
            {
                held.entry(At::Light(*property, *light))
                    .or_insert_with(|| is.clone());
            }
        }
        for effect in effects_of(&gone) {
            match effect {
                PatchEffect::Grab { value, runs, .. } => back.effects.push(PatchEffect::Release {
                    property: value.property(),
                    runs,
                    fade: Duration::ZERO,
                }),
                PatchEffect::GroupValue(of) => back.groups.push((of.group, of.value.property())),
                PatchEffect::Send(EngineCommand::Raw(RawChange::Hold {
                    universe, set, ..
                })) => {
                    let raw = self.raw_leave(vec![(universe, set)], Duration::ZERO);
                    let raw = raw.into_iter().map(EngineCommand::Raw);
                    back.effects.extend(raw.map(PatchEffect::Send));
                }
                PatchEffect::Patched { .. }
                | PatchEffect::Copied(_)
                | PatchEffect::Fields(_)
                | PatchEffect::GroupMasters(_)
                | PatchEffect::Send(_)
                | PatchEffect::Release { .. }
                | PatchEffect::Gone { .. }
                | PatchEffect::Rebind { .. } => {}
            }
        }
        back.effects.extend(effects_of(&held));
        back
    }

    pub(super) fn take_values_back(&mut self, back: Back) -> Result<(), Refusal> {
        if !back.effects.is_empty() {
            self.publish(back.effects, None, None, &[])?;
        }
        for (group, property) in back.groups {
            self.grabs.let_go_group(Some(group), Some(property));
        }
        Ok(())
    }
}
