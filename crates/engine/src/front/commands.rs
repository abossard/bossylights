//! The commands that are edits of the show, until each client sends edits. The names of the fields are
//! those of the records in the crate `show`.

use ::show::{Edit, Fields, Ref};
use engine_core::{Command, Refusal};

/// The edits of `command`. `None` for a command that changes no record.
#[expect(
    clippy::wildcard_enum_match_arm,
    reason = "a table: each command that is not in it goes its own way in `Base`"
)]
pub(super) fn edits_of(command: Command) -> Result<Option<Vec<Edit>>, Refusal> {
    let (stack, to) = match command {
        Command::SetPriorityLevel { stack, priority } => (stack, Fields::one("priority", priority)),
        Command::SetFadeOut { stack, seconds } => (stack, Fields::one("fade_out", seconds)),
        Command::SetSoloGroup { stack, group } => (stack, Fields::one("solo_group", group)),
        Command::SetTiming { stack, timing } => (stack, Fields::one("timing", timing)),
        Command::SetChaseOrder { stack, order } => (stack, Fields::one("order", order)),
        Command::SetSpeed { stack, speed } => (stack, Fields::one("speed", speed)),
        Command::SetTimeUnit { stack, unit } => (stack, Fields::one("unit", unit)),
        Command::SetStackColour { stack, colour } => (stack, Fields::one("colour", colour)),
        _ => return Ok(None),
    };
    let of = Ref::stack(stack.into());
    Ok(Some(vec![Edit::Set { of, to: to? }]))
}
