//! The settings of a cue stack, for the tests of this crate.

use cue_stacks::Show;
use engine_core::Refusal;
use rig::Patch;
use serde_json::Value;
use show::{Edit, Kind, Ref};
use std::sync::Arc;

/// `saved` with the fields `to` of the cue stack `stack`, as the `Change` of a client sets them.
pub fn set(saved: &Show, stack: u16, to: Value, patch: &Patch) -> Result<Show, Refusal> {
    let of = Ref {
        kind: Kind::Stack,
        id: stack.into(),
    };
    let to = serde_json::from_value(to).unwrap();
    let (things, _) = saved.things().after(&[Edit::Set { of, to }])?;
    saved.with_things(Arc::new(things), patch)
}
