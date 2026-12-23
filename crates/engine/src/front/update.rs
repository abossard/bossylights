//! Undo of an Update (UPDATE-UNDO, A 124). `BeginUpdate` keeps the patch and the looks as they
//! are. The stores of the Update change them: `UpdateCue`, `SetColourPalette` and
//! `SetPositionPalette`. `KeepUpdate` finds what they changed, and keeps it as it was.
//! `UndoUpdate` gives it back: the values of each cue and each palette that the Update changed,
//! with each reference of a cue to a palette. What no Update changed stays as it is.

use super::*;
use rig::PalettesWas;

/// The most Updates that Undo takes back: the same number as the changes of a layout (A 92).
const MOST: usize = 50;

/// What one Update changed, as it was before it: the rows of each look and each palette.
pub(super) struct Taken {
    looks: Vec<(u16, Arc<[SavedLook]>)>,
    palettes: PalettesWas,
}

impl Taken {
    /// What `now` changed of `before`, or `None` when it changed no look and no palette.
    fn since(before: &(Arc<Patch>, Arc<Looks>), now: (&Patch, &Looks)) -> Option<Self> {
        let looks = now.1.rows_changed_since(&before.1);
        let palettes = now.0.palettes_changed_since(&before.0);
        (!looks.is_empty() || !palettes.is_empty()).then_some(Self { looks, palettes })
    }
}

impl Sender {
    /// The patch and the looks as they are now are what the Update that follows changes.
    pub(super) fn begin_update(&mut self) {
        self.updating = Some((Arc::clone(&self.patch), Arc::clone(&self.looks)));
    }

    /// Keeps what the stores since `BeginUpdate` changed. `NothingToUndo` when they changed
    /// no cue and no palette, or when no Update began.
    pub(super) fn keep_update(&mut self) -> Result<(), Refusal> {
        let before = self.updating.take().ok_or(Refusal::NothingToUndo)?;
        let taken =
            Taken::since(&before, (&self.patch, &self.looks)).ok_or(Refusal::NothingToUndo)?;
        self.updates.push(taken);
        if self.updates.len() > MOST {
            self.updates.remove(0);
        }
        Ok(())
    }

    /// The cue stack `look` is gone, so no kept Update gives its cues back: Record can give
    /// its number to a new cue stack, which no Update changed (A 125).
    /// Neither does one when a cue of `look` went or moved: it would come back (CUE-REMOVE).
    pub(super) fn forget_look(&mut self, look: u16) {
        for taken in &mut self.updates {
            taken.looks.retain(|(each, _)| *each != look);
        }
    }

    /// Undo has no Update to take back: the lights, the groups or the palettes that the kept
    /// ones name are gone, or can be others.
    pub(super) fn forget_updates(&mut self) {
        self.updating = None;
        self.updates.clear();
    }

    /// Gives the cues and the palettes of the last kept Update back, and each running cue
    /// stack takes them at once, as it takes a new value of a palette (Q21).
    pub(super) fn undo_update(&mut self) -> Result<Begun, Refusal> {
        let last = self.updates.last().ok_or(Refusal::NothingToUndo)?;
        let patch = self.patch.with_palettes_back(&last.palettes);
        let looks = self.looks.with_rows_back(&last.looks, &patch)?;
        patch.fits_looks(looks.rows())?;
        let begun = self.publish(Vec::new(), Some(&looks), Some(&patch), &[], None)?;
        self.patch = Arc::new(patch);
        self.looks = Arc::new(looks);
        self.updates.pop();
        Ok(begun)
    }
}
