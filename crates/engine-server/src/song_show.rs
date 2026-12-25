//! The show of the open song as it sounds in the frame of a picture (SONG-SHOW): `Why`, Running
//! and Update read it. A calculation.

use super::{Finds, Picture, cue_of, sample_of};
use engine::Snapshot;
use engine_core::{Cue, Hands, Play, Since, SongPart};
use looks::{Looks, Plan, Sounding, TakeTime};
use std::sync::{Arc, Weak};
use wire::SongStack;

/// The plan of the show of the open song, as the engine calculates it. Most pictures have the one of
/// the picture before: a long take makes a large plan.
#[derive(Clone)]
pub(super) struct SongPlan {
    song: [u8; 32],
    plan: Arc<Plan>,
    /// The times in which the take of the song has each of its things on.
    pub(super) take_times: Arc<[TakeTime]>,
}

impl SongPlan {
    /// `None` while no song is open. `last` is the picture before.
    pub(super) fn of(looks: &Arc<Looks>, finds: &Finds, last: Option<&Picture>) -> Option<Self> {
        let song = *finds.open_song()?;
        let source = Arc::downgrade(looks);
        let same = last
            .filter(|last| Weak::ptr_eq(&last.source, &source))
            .filter(|last| last.finds.facts.same_songs(&finds.facts))
            .and_then(|last| last.song_plan.as_ref())
            .filter(|last| last.song == song);
        if let Some(last) = same {
            return Some(last.clone());
        }
        let plan = looks.song_show(&song, finds.facts.phases_of(&song));
        let take_times = (looks.take(&song)).map_or_else(Vec::new, |take| plan.take_times(take));
        Some(Self {
            song,
            plan,
            take_times: take_times.into(),
        })
    }
}

/// The show of the open song and the play that samples it.
pub(super) struct SongShow<'a> {
    play: Play,
    plan: &'a Plan,
    since: Since,
    hands: Hands,
}

impl<'a> SongShow<'a> {
    /// `None` while the show of a song does not play, and before it gives light: PERFORM starts it
    /// before a deck plays the song.
    pub(super) fn of(snapshot: &Snapshot, plan: Option<&'a SongPlan>) -> Option<Self> {
        let state = snapshot.performance();
        let playhead = state.playhead();
        let play = snapshot
            .active_plays()
            .find(|play| play.song && playhead.shows())?;
        let since = sample_of(snapshot, &play)?;
        let plan = &plan?.plan;
        let hands = *state.hands();
        Some(Self {
            play,
            plan,
            since,
            hands,
        })
    }

    /// The show in `picture`, as [`Self::of`].
    pub(super) fn in_picture(picture: &'a Picture) -> Option<Self> {
        Self::of(&picture.snapshot, picture.song_plan.as_ref())
    }

    /// Each part that sounds in the frame, from the lowest to the highest.
    pub(super) fn parts(&self) -> impl Iterator<Item = (SongPart, Sounding<'_>)> {
        (self.plan.sounding_with(self.since, &self.hands))
            .filter_map(|sounding| Some((sounding.part?, sounding)))
    }

    /// The cue that `sounding`, one of the [`Self::parts`], shows in `picture`, as [`cue_of`].
    pub(super) fn cue<'p>(
        &self,
        picture: &'p Picture,
        sounding: &Sounding<'_>,
    ) -> Option<(u16, u16, &'p Cue)> {
        cue_of(
            picture,
            sounding.plan,
            sounding.own.map_or(self.play.steps, |own| own.steps),
            Some(sounding.since),
        )
    }

    /// The cue stacks that sound, from the lowest level, each with its control of the frame of
    /// `snapshot`.
    pub(super) fn stacks(&self, snapshot: &Snapshot) -> Vec<SongStack> {
        let parts: Vec<(SongPart, u16, usize, Option<u8>)> = (self.parts())
            .filter_map(|(part, sounding)| {
                let take = (sounding.own).filter(|_| sounding.fade_out.is_none());
                let plan = sounding.plan;
                Some((part, plan.look()?, plan.work(), take.map(|own| own.level)))
            })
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
            .map(|((part, look, work, take), held)| SongStack {
                level: part.level,
                look,
                control: u8::try_from((held * 100 + all / 2).checked_div(all).unwrap_or(0))
                    .unwrap_or(100),
                load: u32::try_from(work).unwrap_or(u32::MAX),
                take,
            })
            .collect()
    }
}
