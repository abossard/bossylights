//! The show of the open song as it sounds in the frame of a picture (SONG-SHOW): `Why`, Running
//! and Update read it. A calculation.

use super::{Finds, Picture, cue_of, sample_of};
use engine::Snapshot;
use engine_core::{Cue, Play, Since, SongPart};
use looks::{Looks, Plan, Sounding};
use std::sync::Arc;
use wire::SongStack;

/// The plan of the show, as the engine calculates it, and the play that samples it.
pub(super) struct SongShow {
    play: Play,
    plan: Arc<Plan>,
    since: Since,
}

impl SongShow {
    /// `None` while the show of a song does not play, and before it gives light: PERFORM starts it
    /// before a deck plays the song.
    pub(super) fn of(snapshot: &Snapshot, looks: &Looks, finds: &Finds) -> Option<Self> {
        let playhead = snapshot.performance().playhead();
        let play = snapshot
            .active_plays()
            .find(|play| play.song && playhead.shows())?;
        let since = sample_of(snapshot, &play)?;
        let hash = finds.songs.0.get(finds.open? as usize)?.hash;
        let plan = looks.song_show(&hash, finds.facts.phases_of(&hash).as_ref());
        Some(Self { play, plan, since })
    }

    /// The show in `picture`, as [`Self::of`].
    pub(super) fn in_picture(picture: &Picture) -> Option<Self> {
        let looks = picture.source.upgrade()?;
        Self::of(&picture.snapshot, &looks, &picture.finds)
    }

    /// Each part that sounds in the frame, from the lowest to the highest.
    pub(super) fn parts(&self) -> impl Iterator<Item = (SongPart, Sounding<'_>)> {
        (self.plan.sounding(self.since)).filter_map(|sounding| Some((sounding.part?, sounding)))
    }

    /// The cue that `sounding`, one of the [`Self::parts`], shows in `picture`, as [`cue_of`].
    pub(super) fn cue<'a>(
        &self,
        picture: &'a Picture,
        sounding: &Sounding<'_>,
    ) -> Option<(u16, u16, &'a Cue)> {
        cue_of(
            picture,
            sounding.plan,
            self.play.steps,
            Some(sounding.since),
        )
    }

    /// The cue stacks that sound, from the lowest level, each with its control of the frame of
    /// `snapshot`.
    pub(super) fn stacks(&self, snapshot: &Snapshot) -> Vec<SongStack> {
        let parts: Vec<(SongPart, u16, usize)> = (self.parts())
            .filter_map(|(part, Sounding { plan, .. })| Some((part, plan.look()?, plan.work())))
            .collect();
        let mut held = vec![0_u32; parts.len()];
        let mut all = 0_u32;
        for source in snapshot.sources() {
            all += 1;
            let at = source.and_then(|by| parts.iter().position(|&(part, ..)| part == by));
            if let Some(count) = at.and_then(|at| held.get_mut(at)) {
                *count += 1;
            }
        }
        (parts.into_iter().zip(held))
            .map(|((part, look, work), held)| SongStack {
                level: part.level,
                look,
                control: u8::try_from((held * 100 + all / 2).checked_div(all).unwrap_or(0))
                    .unwrap_or(100),
                load: u32::try_from(work).unwrap_or(u32::MAX),
            })
            .collect()
    }
}
