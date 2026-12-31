//! The edits of the cue stacks and the cues, for the tests of this crate, as a `Change` of a client
//! makes them.

use cue_stacks::Show;
use engine_core::{Cue, Real, Refusal, SavedCue, StackTiming, Text};
use rig::Patch;
use serde_json::{Value, json};
use show::{Edit, New, Record, Ref, Stack};
use std::sync::Arc;

/// `saved` with the fields `to` of the cue stack `stack`.
pub fn set(saved: &Show, stack: u16, to: Value, patch: &Patch) -> Result<Show, Refusal> {
    let to = serde_json::from_value(to).unwrap();
    let of = Ref::stack(stack).into();
    saved.edited(Edit::Set { of, to }, patch)
}

/// `saved` with each cue of the cue stack `stack` as the command `SetTiming` sets it: with the timing Cue it
/// waits for Go, and with Chase it goes on after its Hold.
pub fn set_timing(
    saved: &Show,
    stack: u16,
    timing: StackTiming,
    patch: &Patch,
) -> Result<Show, Refusal> {
    let next = match timing {
        StackTiming::Chase => "Hold",
        StackTiming::Cue => "Go",
    };
    let edits: Vec<_> = (saved.things().cues(stack))
        .map(|(id, _)| Edit::Set {
            of: Ref::cue(id).into(),
            to: serde_json::from_value(json!({"next": next})).unwrap(),
        })
        .collect();
    Ok(saved.changed(&edits, patch)?.0)
}

#[allow(dead_code, reason = "each file of tests uses a part of them")]
pub trait Edits: Sized {
    fn edited(&self, edit: Edit, patch: &Patch) -> Result<Self, Refusal>;
    /// With the new cue stack `saved.stack`, which has the cue `saved.cue`.
    fn put(&self, saved: SavedCue, patch: &Patch) -> Result<Self, Refusal>;
    /// With `cue` after the last cue of the cue stack `stack`. It takes the `next` of this last cue.
    fn record_cue(&self, stack: u16, cue: Cue, patch: &Patch) -> Result<Self, Refusal>;
    /// With the field `name` of the cue `cue` of the cue stack `stack`: Cue 1 is 1.
    fn set_cue(
        &self,
        cue: (u16, u16),
        name: &str,
        to: Value,
        patch: &Patch,
    ) -> Result<Self, Refusal>;

    fn refer(&self, stack: u16, to: u16, patch: &Patch) -> Result<Self, Refusal> {
        self.record_cue(stack, Cue::refers(to), patch)
    }
    fn hold(&self, cue: (u16, u16), seconds: Real, patch: &Patch) -> Result<Self, Refusal> {
        self.set_cue(cue, "hold", json!(seconds), patch)
    }
    fn fade_in(&self, cue: (u16, u16), seconds: Real, patch: &Patch) -> Result<Self, Refusal> {
        self.set_cue(cue, "fade_in", json!(seconds), patch)
    }
    fn note(&self, cue: (u16, u16), note: Text, patch: &Patch) -> Result<Self, Refusal> {
        self.set_cue(cue, "name", json!(note), patch)
    }
    fn remove(&self, stack: u16, patch: &Patch) -> Result<Self, Refusal> {
        self.edited(Edit::Remove(Ref::stack(stack).into()), patch)
    }
}

impl Edits for Show {
    fn edited(&self, edit: Edit, patch: &Patch) -> Result<Self, Refusal> {
        Ok(self.changed(&[edit], patch)?.0)
    }

    fn put(&self, saved: SavedCue, patch: &Patch) -> Result<Self, Refusal> {
        let SavedCue {
            stack, name, cue, ..
        } = saved;
        let mut things = show::Show::clone(self.things());
        let id = things.things().map(|thing| thing.id).max().unwrap_or(0) + 1;
        let settings = Stack {
            name,
            ..Stack::default()
        };
        assert!(things.add(stack.into(), Arc::new(Record::Stack(settings))));
        assert!(things.add(id, Arc::new(Record::Cue(cue_of(stack, &cue, patch)))));
        self.with_things(Arc::new(things), patch)
    }

    fn record_cue(&self, stack: u16, cue: Cue, patch: &Patch) -> Result<Self, Refusal> {
        let mut fields = serde_json::to_value(cue_of(stack, &cue, patch)).unwrap();
        fields.as_object_mut().unwrap().remove("next");
        let is = New::Cue(serde_json::from_value(fields).unwrap());
        self.edited(Edit::Put { new: 1, is }, patch)
    }

    fn set_cue(
        &self,
        (stack, cue): (u16, u16),
        name: &str,
        to: Value,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let (id, _) = (self.things().cues(stack).nth(usize::from(cue) - 1)).unwrap();
        let of = Ref::cue(id).into();
        let to = serde_json::from_value(json!({ name: to })).unwrap();
        self.edited(Edit::Set { of, to }, patch)
    }
}

/// The cue of the cue stack `stack` with the values that `cue` has by light on `patch`.
pub fn cue_of(stack: u16, cue: &Cue, patch: &Patch) -> show::Cue {
    let (fade_in, hold, name, refers) = cue.own();
    show::Cue {
        stack,
        name,
        fade_in,
        hold,
        next: show::Next::Hold,
        contains: refers.map(show::Contained::plain).into_iter().collect(),
        values: show::Values {
            rows: rig::contents::rows_of(cue, patch),
            fx: Vec::new(),
        },
        old_fx: cue.fx().to_vec(),
    }
}
