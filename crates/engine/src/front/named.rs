//! The names of the steps of Undo that the 2 shows do not say: what a command added, removed, moved
//! or split in the room, the song and its phases.

use super::*;
use cue_stacks::phase_numbers;
use engine_core::SongCueEdit;
use engine_core::room::{PlaceAct, RoomEdit, ThingKind};

/// The change that gives `show`, with `did` as the name of its step.
pub(super) fn named(show: impl Into<Chunk>, did: Option<Did>) -> Change {
    Change::from(Chunk {
        named: did,
        ..show.into()
    })
}

/// What `act` does with a fixture.
pub(super) const fn act_of(act: PlaceAct) -> Act {
    match act {
        PlaceAct::AngleTo { .. } | PlaceAct::AngleBy { .. } => Act::Change,
        PlaceAct::To { .. }
        | PlaceAct::By { .. }
        | PlaceAct::Hang
        | PlaceAct::Stand
        | PlaceAct::BackToRow
        | PlaceAct::Grid { .. }
        | PlaceAct::On { .. }
        | PlaceAct::ByKind
        | PlaceAct::SpaceEvenly { .. }
        | PlaceAct::AsGroup(_) => Act::Move,
    }
}

fn counted(act: Act, of: Of, name: &str, count: usize) -> Did {
    Did {
        count,
        ..Did::one(act, of, name)
    }
}

impl Base {
    pub(super) fn placed_did(&self, act: Act, members: &[Member]) -> Did {
        let patched = self.patch.fixtures();
        let fixtures: BTreeSet<u16> = (members.iter())
            .filter_map(|member| rig::room::fixture_of(*member, &patched))
            .collect();
        let first = patched
            .iter()
            .find(|of| fixtures.first() == u16::try_from(of.number).ok().as_ref());
        let name = first.map_or("", |of| of.name);
        counted(act, Of::Fixture, name, fixtures.len())
    }

    /// `None` when the edit names a thing that the room does not have.
    pub(super) fn room_did(&self, edit: RoomEdit) -> Option<Did> {
        let of = |kind| match kind {
            ThingKind::Wall => Of::Wall,
            ThingKind::Booth => Of::Booth,
        };
        let kind = |number| {
            let things = self.show.venue().things();
            (things.iter().find(|thing| thing.thing == number)).map(|thing| of(thing.kind))
        };
        let (act, of) = match edit {
            RoomEdit::Side { .. }
            | RoomEdit::Height(_)
            | RoomEdit::Width(_)
            | RoomEdit::Depth(_) => (Act::Change, Of::Room),
            RoomEdit::Haze(_) => (Act::Change, Of::Haze),
            RoomEdit::Add(added) => (Act::Add, of(added)),
            RoomEdit::Put { thing, .. } => (Act::Change, kind(thing)?),
            RoomEdit::Remove { thing } => (Act::Remove, kind(thing)?),
            RoomEdit::AddTruss => (Act::Add, Of::Truss),
            RoomEdit::PutTruss { .. } => (Act::Move, Of::Truss),
            RoomEdit::RemoveTruss { .. } => (Act::Remove, Of::Truss),
        };
        Some(Did::one(act, of, ""))
    }

    fn stack_name(&self, stack: u16) -> String {
        self.show.stack(stack).name.as_str().to_owned()
    }

    pub(super) fn song_cue_did(
        &self,
        song: &[u8; 32],
        data: Option<&PhaseMap>,
        edit: &SongCueEdit,
    ) -> Option<Did> {
        let cues = self.show.song_cues(song, data);
        // a cue with its own values has no name
        let name = |number: u16| {
            let cue = cues.iter().find(|(each, _)| *each == number);
            let stack = cue.and_then(|(_, cue)| cue.cue.refers_to());
            stack.map_or_else(String::new, |stack| self.stack_name(stack))
        };
        let (act, number) = match edit {
            SongCueEdit::Add { stacks, .. } => {
                let runs = stacks.as_slice().iter();
                let count = runs
                    .clone()
                    .map(|(first, last)| usize::from(last.saturating_sub(*first)) + 1)
                    .sum();
                let first = stacks.as_slice().first();
                let first = first.map_or_else(String::new, |(stack, _)| self.stack_name(*stack));
                return Some(counted(Act::Add, Of::Cue, &first, count));
            }
            SongCueEdit::Place { cue, .. } => (Act::Move, cue),
            SongCueEdit::FadeIn { cue, .. } | SongCueEdit::Pin { cue, .. } => (Act::Change, cue),
            SongCueEdit::Copy { cue } => (Act::Add, cue),
            SongCueEdit::Delete { cue } => (Act::Remove, cue),
        };
        Some(Did::one(act, Of::Cue, name(*number)))
    }

    pub(super) fn phase_stack_did(&self, edit: &PhaseEdit) -> Option<Did> {
        match edit {
            PhaseEdit::Put { stack, .. } => Some((Act::Add, *stack)),
            PhaseEdit::Remove { stack, .. } => Some((Act::Remove, *stack)),
            PhaseEdit::NoHit { .. } | PhaseEdit::Instead { .. } => None,
        }
        .map(|(act, stack)| Did::one(act, Of::PhaseStack, self.stack_name(stack)))
    }

    /// The name of the phase that `change` is for, for example "Drop 1".
    pub(super) fn phase_did(&self, change: PhaseChange) -> Result<Option<Did>, Refusal> {
        let (song, data) = self.open_phases()?;
        let phases = self.show.phases_of(song, data);
        let numbers = phase_numbers(phases.iter().map(|phase| phase.label));
        let bars =
            |phase: &CorrectedPhase| data.place_of(phase.time.start)..data.place_of(phase.time.end);
        let of: Vec<_> = (phases.iter().zip(numbers))
            .map(|(phase, number)| (bars(phase), format!("{:?} {number}", phase.label)))
            .collect();
        let at = match change {
            PhaseChange::Put { at, .. } | PhaseChange::Delete { at } | PhaseChange::Back { at } => {
                at
            }
            PhaseChange::Move { from, .. } => from,
        };
        let starts = of.iter().find(|(bars, _)| bars.start == at);
        let holds = starts.or_else(|| of.iter().find(|(bars, _)| bars.contains(&at)));
        let name = holds.or_else(|| of.last()).map(|(_, name)| name.clone());
        let act = match change {
            PhaseChange::Put { .. } if starts.is_some() => Act::Change,
            PhaseChange::Put { .. } if holds.is_some() => Act::Split,
            PhaseChange::Put { label, .. } => {
                return Ok(Some(Did::one(Act::Add, Of::Phase, format!("{label:?}"))));
            }
            PhaseChange::Move { .. } => Act::Move,
            PhaseChange::Delete { .. } => Act::Remove,
            PhaseChange::Back { .. } => Act::Reset,
        };
        Ok(name.map(|name| Did::one(act, Of::Phase, name)))
    }
}
