//! The saved look graph and its immutable playback plans. Edits compile off the tick
//! thread. A new revision shares every plan outside the edited look's parent chain.

#![no_std]
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

mod compile;
mod pattern;
mod sequence;

use alloc::collections::{BTreeMap, BTreeSet};
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::{Definition, LOOKS, MixRules, Refusal, SavedLook};
use rig::Patch;

pub use compile::{PLAN_BYTES, Plan, WORK_LIMIT, compile, play_work};

/// Why the saved looks of a show file are not restored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unrestored {
    /// Two saved looks have this number.
    Taken(u16),
    /// Saved, a look would be refused for this reason.
    Refused(Refusal),
}

/// Edges of the authored graph, including a Wave that reads a step's swatches.
fn references(definition: &Definition, mut uses: impl FnMut(u16) -> bool) -> bool {
    match definition {
        Definition::Step(_) => false,
        Definition::Sequence(sequence) => sequence.as_slice().iter().any(|item| uses(item.look)),
        Definition::Pattern(pattern) => pattern::reference(pattern).is_some_and(uses),
    }
}

/// Definitions and plans belong to one revision. The sender can start any look by
/// sharing its precompiled plan, even while another revision is being prepared.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Looks {
    saved: BTreeMap<u16, Arc<SavedLook>>,
    plans: BTreeMap<u16, Arc<Plan>>,
    rules: MixRules,
}

impl Looks {
    pub fn new() -> Self {
        Self::default()
    }

    pub const fn rules(&self) -> MixRules {
        self.rules
    }

    pub fn with_rules(&self, rules: MixRules) -> Self {
        Self {
            rules,
            ..self.clone()
        }
    }

    pub fn all(&self) -> Vec<SavedLook> {
        self.rows().copied().collect()
    }

    /// Authored rows in file order, borrowed while preparing a saved edit.
    pub fn rows(&self) -> impl Iterator<Item = &SavedLook> {
        self.saved.values().map(Arc::as_ref)
    }

    pub fn get(&self, look: u16) -> Option<&SavedLook> {
        self.saved.get(&look).map(Arc::as_ref)
    }

    /// Already compiled against this revision's patch.
    pub fn plan(&self, look: u16) -> Result<Arc<Plan>, Refusal> {
        self.plans.get(&look).cloned().ok_or(Refusal::NoSuchLook)
    }

    /// Bytes of compiled plans kept solely by older revisions after this edit.
    pub fn replaced_bytes(&self, next: &Self) -> usize {
        self.plans
            .iter()
            .filter(|(id, old)| next.plans.get(id).is_none_or(|new| !Arc::ptr_eq(old, new)))
            .map(|(_, old)| old.bytes())
            .sum()
    }

    /// A replacement is atomic across every parent, even when the change makes a
    /// parent's transitive expansion too large.
    pub fn put(&self, saved: impl Into<SavedLook>, patch: &Patch) -> Result<Self, Refusal> {
        let saved = saved.into();
        if let Some(previous) = self.get(saved.look) {
            if core::mem::discriminant(&previous.definition)
                != core::mem::discriminant(&saved.definition)
            {
                return Err(Refusal::WrongLookKind);
            }
        } else {
            Self::room(self.saved.len())?;
        }
        let look = saved.look;
        let mut next = self.clone();
        next.saved.insert(look, Arc::new(saved));
        let mut parents = BTreeSet::from([look]);
        loop {
            let before = parents.len();
            for saved in next.saved.values() {
                if references(&saved.definition, |id| parents.contains(&id)) {
                    parents.insert(saved.look);
                }
            }
            if parents.len() == before {
                break;
            }
        }
        next.recompile(patch, &parents, false)?;
        Ok(next)
    }

    fn room(count: usize) -> Result<(), Refusal> {
        if count >= LOOKS {
            Err(Refusal::TooManyLooks { most: LOOKS as u16 })
        } else {
            Ok(())
        }
    }

    /// Restore the complete graph before following references. File order is by ID,
    /// so a child can occur after its parents.
    pub fn restore(
        saved: impl IntoIterator<Item = SavedLook>,
        rules: MixRules,
        patch: &Patch,
    ) -> Result<Self, Unrestored> {
        let mut all = Self {
            rules,
            ..Self::default()
        };
        for saved in saved {
            if all.saved.contains_key(&saved.look) {
                return Err(Unrestored::Taken(saved.look));
            }
            Self::room(all.saved.len()).map_err(Unrestored::Refused)?;
            all.saved.insert(saved.look, Arc::new(saved));
        }
        let ids = all.saved.keys().copied().collect();
        all.recompile(patch, &ids, false)
            .map_err(Unrestored::Refused)?;
        Ok(all)
    }

    /// Remove an unreferenced definition. The sender also checks play reservations.
    pub fn remove(&self, look: u16) -> Result<Self, Refusal> {
        if let Some(parent) = self
            .saved
            .values()
            .find(|saved| references(&saved.definition, |id| id == look))
        {
            return Err(Refusal::LookInUse { look: parent.look });
        }
        let mut next = self.clone();
        next.saved.remove(&look);
        next.plans.remove(&look);
        Ok(next)
    }

    /// Compile the whole graph against a prospective patch. A failed rebind names
    /// the definition that would no longer play.
    pub fn rebind(&self, patch: &Patch) -> Result<Self, Refusal> {
        let mut next = self.clone();
        next.recompile(patch, &self.saved.keys().copied().collect(), true)?;
        Ok(next)
    }

    pub fn check(&self, patch: &Patch) -> Result<(), Refusal> {
        self.rebind(patch).map(drop)
    }

    fn recompile(
        &mut self,
        patch: &Patch,
        roots: &BTreeSet<u16>,
        rebinding: bool,
    ) -> Result<(), Refusal> {
        // Count unaffected roots first. A valid edit may shrink one parent and grow
        // another. Never charge the replaced roots to the prospective revision.
        let mut bytes = self
            .plans
            .iter()
            .filter(|(look, _)| !roots.contains(look))
            .map(|(_, plan)| plan.bytes())
            .sum::<usize>();
        for &look in roots {
            let room = Plan::content_room(PLAN_BYTES - bytes).map_err(|reason| {
                if rebinding && reason != Refusal::WorkLimit {
                    Refusal::LookInUse { look }
                } else {
                    reason
                }
            })?;
            let saved = self.saved.get(&look).ok_or(Refusal::NoSuchLook)?;
            let plan = match &saved.definition {
                Definition::Step(step) => Plan::step(look, step.step(), patch, room),
                Definition::Sequence(_) | Definition::Pattern(_) => {
                    sequence::compile(&self.saved, look, patch, room)
                        .and_then(|(timed, work)| Plan::timed(look, timed, work, room))
                }
            }
            .map_err(|reason| {
                if rebinding && reason != Refusal::WorkLimit {
                    Refusal::LookInUse { look }
                } else {
                    reason
                }
            })?;
            bytes += plan.bytes();
            if self.plans.get(&look).is_none_or(|prior| **prior != plan) {
                self.plans.insert(look, Arc::new(plan));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
#[expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "the test fixture supplies the named looks and bound lights"
)]
mod tests {
    use super::*;
    use core::num::NonZeroU16;
    use engine_core::Step;
    use engine_core::{
        ChannelNumbers, Color, Definition, Light, Lights, PatchCommand, Pixels, SavedLook,
        Sequence, SequenceItem, Target, Text, Universes, Use,
    };
    use engine_core::{Percent, Width};
    use rig::Whole;

    pub(super) fn patch() -> Patch {
        let empty = Patch::new(
            Universes::new(1).unwrap(),
            Lights::new(32).unwrap(),
            Whole(|_| NonZeroU16::MIN),
        );
        empty
            .update(
                PatchCommand::PatchStrip {
                    name: Text::new("strip").unwrap(),
                    pixels: Pixels::try_from(3).unwrap(),
                    color: Color::Rgb,
                    at: ChannelNumbers {
                        universe: 1,
                        address: 1,
                    },
                },
                &[],
            )
            .unwrap()
            .0
            .unwrap()
    }

    /// What `plan` offers at `at` under `usage` on `patch`, through its field table:
    /// each light that has a word (counted from 1) and its words in field order.
    pub(super) fn offered(
        plan: &Plan,
        patch: &Patch,
        at: u64,
        usage: Use,
    ) -> Vec<(u16, Vec<Option<u16>>)> {
        use engine_core::Field;
        let coarse = |field: Field| match field {
            Field::Byte(at) => at,
            Field::Word(pair) => pair.coarse,
        };
        let mut table = patch.prepare();
        let mut got = BTreeMap::new();
        let (targets, scratch) = table.split();
        let any = plan.offer((at.into(), usage), (targets, scratch), |field, word| {
            got.insert(coarse(field), word);
        });
        assert_eq!(any, !got.is_empty(), "offered anything");
        (0..32)
            .filter_map(|light| {
                let (fields, _) = table.targets().of(light);
                let words: Vec<_> = fields
                    .iter()
                    .map(|f| got.get(&coarse(*f)).copied())
                    .collect();
                words
                    .iter()
                    .any(Option::is_some)
                    .then_some((light + 1, words))
            })
            .collect()
    }

    /// The step of a leaf look: fixture 1 dark.
    pub(super) const REST: Step = Step {
        target: Target::Fixture { fixture: 1 },
        values: Light::DARK,
    };

    pub(super) fn step_look(look: u16, step: Step) -> SavedLook {
        SavedLook {
            look,
            name: Text::new("rest").unwrap(),
            definition: Definition::Step(step.into()),
        }
    }

    pub(super) fn leaf(look: u16) -> SavedLook {
        step_look(look, REST)
    }

    pub(super) fn item(look: u16) -> SequenceItem {
        SequenceItem {
            look,
            width: Width::new(16).unwrap(),
            transition: Percent::LEAST,
            usage: Use::default(),
        }
    }

    pub(super) fn sequence(look: u16, items: &[SequenceItem]) -> SavedLook {
        SavedLook {
            look,
            name: Text::new("sequence").unwrap(),
            definition: Definition::Sequence(Sequence::new(items).unwrap()),
        }
    }

    #[test]
    fn an_invalid_edit_is_refused_as_a_whole() {
        let patch = patch();
        let looks = Looks::new().put(leaf(1), &patch).unwrap();
        let looks = looks.put(sequence(2, &[item(1)]), &patch).unwrap();
        let looks = looks.put(sequence(3, &[item(2); 64]), &patch).unwrap();
        let looks = looks.put(sequence(4, &[item(3); 64]), &patch).unwrap();
        for (name, invalid, reason) in [
            (
                "cycle through a parent",
                sequence(2, &[item(4)]),
                Refusal::LookCycle,
            ),
            (
                "step to sequence",
                sequence(1, &[item(2)]),
                Refusal::WrongLookKind,
            ),
            ("sequence to step", leaf(2), Refusal::WrongLookKind),
            ("absent child", sequence(2, &[item(9)]), Refusal::NoSuchLook),
            (
                "reverse expansion past limit",
                sequence(2, &[item(1); 64]),
                Refusal::WorkLimit,
            ),
        ] {
            let before = looks.clone();
            assert_eq!(looks.put(invalid, &patch), Err(reason), "{name}");
            assert_eq!(before, looks, "{name}");
        }
        assert_eq!(looks.remove(1), Err(Refusal::LookInUse { look: 2 }));
    }

    #[test]
    fn compiled_spread_uses_each_looks_own_order_and_skips_repeated_lights() {
        use engine_core::{Member, Members, Rgb};
        const BEAT: u64 = 1 << 32;
        let group = Text::new("front").unwrap();
        let spread = Use {
            spread: Percent::MOST,
            ..Use::default()
        };
        for (members, sequence_phase, step_entry) in [
            ([3, 1, 3, 2], [22, 22, 11], [11, 11, 22]),
            ([1, 2, 2, 3], [11, 22, 22], [22, 11, 11]),
        ] {
            let patch = patch()
                .update(
                    PatchCommand::SetGroup {
                        name: group,
                        members: Members::new(&members.map(|light| Member::Light { light }))
                            .unwrap(),
                    },
                    &[],
                )
                .unwrap()
                .0
                .unwrap();
            let mut looks = Looks::new();
            for (id, value, target) in [
                (1, 11, Target::Group { group }),
                (2, 22, Target::Group { group }),
                (3, 11, Target::Fixture { fixture: 1 }),
            ] {
                let mut step = REST;
                step.target = target;
                step.values.colour = Some(Rgb {
                    red: value,
                    ..Rgb::BLACK
                });
                looks = looks.put(step_look(id, step), &patch).unwrap();
            }
            let delayed = SequenceItem {
                usage: spread,
                ..item(2)
            };
            for (items, at, usage, expected) in [
                ([item(1), item(2)], BEAT / 2, spread, sequence_phase),
                // The fixture gives the parent order 1, 2, 3. A quarter into the
                // group step, only its first distinct light should have entered.
                (
                    [item(3), delayed],
                    BEAT + BEAT / 4,
                    Use::default(),
                    step_entry,
                ),
            ] {
                let looks = looks.put(sequence(4, &items), &patch).unwrap();
                let plan = looks.plan(4).unwrap();
                // each light's red word
                let red: Vec<_> = offered(&plan, &patch, at, usage)
                    .into_iter()
                    .map(|(_, words)| words[0])
                    .collect();
                assert_eq!(red, expected.map(Some), "members {members:?} at {at}");
            }
        }
    }

    #[test]
    fn a_shared_subgraph_cannot_hide_a_path_past_eight_looks() {
        let patch = patch();
        let mut looks = Looks::new().put(leaf(1), &patch).unwrap();
        for id in 2..=8 {
            looks = looks.put(sequence(id, &[item(id - 1)]), &patch).unwrap();
        }
        for children in [[item(2), item(8)], [item(8), item(2)]] {
            assert_eq!(
                looks.put(sequence(9, &children), &patch),
                Err(Refusal::WorkLimit)
            );
        }
    }

    #[test]
    fn a_plan_is_refused_one_byte_past_its_room() {
        let patch = patch();
        // the strip's three lights take the same words: one run, a word per colour field
        let step_bytes = size_of::<(engine_core::LightRun, u32)>() + 3 * size_of::<Option<u16>>();
        let step = |room| Plan::step(1, REST, &patch, room);
        let saved: BTreeMap<u16, Arc<SavedLook>> = [leaf(1), sequence(2, &[item(1)])]
            .into_iter()
            .map(|saved: SavedLook| (saved.look, Arc::new(saved)))
            .collect();
        let timed = |room| {
            let (timed, work) = crate::sequence::compile(&saved, 2, &patch, usize::MAX).unwrap();
            Plan::timed(2, timed, work, room)
        };
        // sequence 2 over step 1, counted by hand (count x size per term):
        // saved looks 1 and 2, palettes none, nodes step and sequence, one item,
        // a shows per node, the three lights, the step's three words kept once (the
        // sequence has none), waves none, one leaf, two bindings per light, and the
        // leaf's own words as the step above
        let sequence_bytes = 2 * size_of::<u16>()
            + 2 * size_of::<engine_core::Node>()
            + size_of::<engine_core::Item>()
            + 2 * size_of::<compile::Shows>()
            + 3 * size_of::<compile::Target>()
            + 3 * size_of::<Option<u16>>()
            + size_of::<compile::Leaf>()
            + 3 * 2 * size_of::<engine_core::Binding>()
            + step_bytes;
        // (plan, built in its bytes, built a byte short)
        let plans = [
            ("a step", step(step_bytes), step(step_bytes - 1)),
            (
                "a sequence",
                timed(sequence_bytes),
                timed(sequence_bytes - 1),
            ),
        ];
        for (plan, fits, short) in plans {
            assert!(fits.is_ok(), "{plan} in its bytes");
            assert_eq!(short.err(), Some(Refusal::WorkLimit), "{plan} a byte short");
        }
    }
}
