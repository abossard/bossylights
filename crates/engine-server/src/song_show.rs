//! The shows of the songs as they sound in the frame of a picture (SONG-SHOW, DECK-SHOWS): `Why`,
//! Running, Update and Decks read them. A calculation. [`hand_over`] is the one action: a cue takes the
//! light over that the programmer holds for it.

use super::{Api, Finds, Picture, Press, Turn, cue_of};
use cue_stacks::{Plan, Show, Sounding, TakeTime};
use engine::{Sender, Snapshot};
use engine_core::{ActiveCues, Cue, Hands, Lit, Play, Since, SongPart, State};
use std::collections::BTreeSet;
use std::sync::{Arc, Weak};
use wire::SongStack;

/// While Record as cue made a cue after the Playhead, the programmer holds the light. Lets it go once
/// a picture has the Playhead in the cue, or has another song: so no frame is dark.
pub(super) async fn hand_over(api: Arc<Api>) {
    let mut life = api.life.subscribe();
    let mut pictures = api.pictures.clone();
    loop {
        tokio::select! {
            biased;
            _ = life.wait_for(|life| life.ending()) => return,
            changed = pictures.changed() => if changed.is_err() { return },
        }
        let (show_id, song, playhead) = {
            let picture = pictures.borrow_and_update();
            let song = picture.open_song();
            let playhead = super::playhead_of(&picture.snapshot.performance());
            if !(picture.waits_for_cue).is_some_and(|start| start.ends(song, playhead)) {
                continue;
            }
            (picture.show_id, song, playhead)
        };
        // With no room, the light stays up to the next picture.
        let Ok(mut credit) = Press::Releases.credit(&api) else {
            continue;
        };
        let change = |sender: &mut Sender| sender.hand_over(song, playhead);
        let _ = (api.changing(Turn::Press, Some(show_id), &mut credit, change)).await;
    }
}

/// The plan of the show of a song, as the engine calculates it. Most pictures have the one of
/// the picture before: a long take makes a large plan.
#[derive(Clone)]
pub(super) struct SongPlan {
    pub(super) song: [u8; 32],
    plan: Arc<Plan>,
    /// The times in which the take of the song has each of its things on.
    pub(super) take_times: Arc<[TakeTime]>,
}

impl SongPlan {
    /// The plan of the open song, and of each other song whose show has a play. `last` is the
    /// picture before.
    pub(super) fn all(
        snapshot: &Snapshot,
        show: &Arc<Show>,
        finds: &Finds,
        last: Option<&Picture>,
    ) -> Vec<Self> {
        let source = Arc::downgrade(show);
        let last = last
            .filter(|last| Weak::ptr_eq(&last.source, &source))
            .filter(|last| last.finds.facts.same_songs(&finds.facts))
            .map_or(&[][..], |last| &last.song_plans);
        let state = snapshot.performance();
        let songs: BTreeSet<[u8; 32]> = (state.playhead().song().into_iter())
            .chain(state.active_plays().filter_map(|play| play.song))
            .collect();
        songs
            .into_iter()
            .map(|song| {
                let same = last.iter().find(|each| each.song == song);
                same.cloned().unwrap_or_else(|| Self::of(song, show, finds))
            })
            .collect()
    }

    fn of(song: [u8; 32], show: &Show, finds: &Finds) -> Self {
        let plan = show.song_show(
            &song,
            finds.facts.phases_of(&song, show.selected_grid(&song)),
        );
        let take_times = (show.take(&song)).map_or_else(Vec::new, |take| plan.take_times(take));
        Self {
            song,
            plan,
            take_times: take_times.into(),
        }
    }
}

/// The show of a song and the play that samples it.
pub(super) struct SongShow<'a> {
    play: Play,
    /// How it gives light, as [`State::lit`] says.
    pub(super) lit: Lit,
    pub(super) song: [u8; 32],
    /// Whether it is the show of the song that plays ([`State::plays_led`]): only that one has the
    /// hands and the take.
    leads: bool,
    plan: &'a Plan,
    since: Since,
    hands: Hands,
}

impl<'a> SongShow<'a> {
    /// The show that `play` plays, also at the level 0: `None` for a cue stack, and while
    /// [`State::lit`] gives it no light.
    fn of(state: &State, plans: &'a [SongPlan], play: Play) -> Option<Self> {
        let song = play.song?;
        let lit = state.lit(&song)?;
        let (since, _) = play.state.samples_at(state.sample_since(&play))?;
        Some(Self {
            play,
            lit,
            song,
            leads: state.plays_led(&play),
            plan: &plans.iter().find(|each| each.song == song)?.plan,
            since,
            hands: *state.hands_of(&play),
        })
    }

    /// Each show that gives light above the level 0, from the lowest in the Mixer.
    pub(super) fn sounding(snapshot: &Snapshot, plans: &'a [SongPlan]) -> Vec<Self> {
        let state = snapshot.performance();
        let plays = state.sounding_plays();
        plays
            .filter_map(|play| Self::of(&state, plans, play))
            .collect()
    }

    /// The shows in `picture`, as [`Self::sounding`].
    pub(super) fn in_picture(picture: &'a Picture) -> Vec<Self> {
        Self::sounding(&picture.snapshot, &picture.song_plans)
    }

    /// The level that the line of a deck says, with the number of the deck: for each show that
    /// gives light at this song time, also at the level 0.
    pub(super) fn deck_levels(snapshot: &Snapshot, plans: &'a [SongPlan]) -> Vec<(u8, u8)> {
        let state = snapshot.performance();
        (state.active_plays())
            .filter(|play| play.state.sounds())
            .filter_map(|play| Self::of(&state, plans, *play))
            .filter(|show| show.parts().next().is_some())
            .filter_map(|show| Some((show.lit.deck?, show.level_percent()?)))
            .collect()
    }

    /// The level that the crossfader gives the show, in percent: `None` while PERFORM is off.
    pub(super) fn level_percent(&self) -> Option<u8> {
        let level = u16::from(self.lit.crossfader?);
        u8::try_from((level * 100 + 127) / 255).ok()
    }

    /// Each part that sounds in the frame, from the lowest to the highest.
    pub(super) fn parts(&self) -> impl Iterator<Item = (SongPart, Sounding<'_>)> {
        (self.plan.sounding_with(self.since, &self.hands))
            .filter_map(|sounding| Some((sounding.part?.on(self.lit.side), sounding)))
    }

    /// The cues of `sounding`, one of the [`Self::parts`], and the moment since its start that it
    /// shows, as [`Plan::gives`] takes them.
    pub(super) fn moment(&self, sounding: &Sounding<'_>) -> (ActiveCues, Since) {
        (sounding.active(self.play.active), sounding.since)
    }

    /// Whether `sounding`, one of the [`Self::parts`], is in its Fade out.
    pub(super) fn ends(&self, sounding: &Sounding<'_>) -> bool {
        sounding.fade_out.is_some() || !self.play.state.runs()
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
            sounding.active(self.play.active),
            Some(sounding.since),
        )
    }

    /// The cue stacks that sound in `shows`, from the lowest level of each show, each with its
    /// control of the frame of `snapshot`.
    pub(super) fn stacks(shows: &[Self], snapshot: &Snapshot) -> Vec<SongStack> {
        let parts: Vec<(SongPart, SongStack)> = (shows.iter())
            .flat_map(|show| {
                show.parts().filter_map(|(part, sounding)| {
                    let take = (sounding.own).filter(|_| show.leads && sounding.fade_out.is_none());
                    let plan = sounding.plan;
                    let stack = SongStack {
                        level: part.level,
                        stack: plan.stack()?,
                        control: 0,
                        load: u32::try_from(plan.work()).unwrap_or(u32::MAX),
                        take: take.map(|own| own.level),
                        deck: show.lit.deck,
                        show_level: show.level_percent(),
                    };
                    Some((part, stack))
                })
            })
            .collect();
        let mut held = vec![0_u32; parts.len()];
        let mut all = 0_u32;
        for source in snapshot.sources() {
            all += 1;
            let at = source.and_then(|by| parts.iter().position(|&(part, _)| part == by));
            if let Some(count) = at.and_then(|at| held.get_mut(at)) {
                *count += 1;
            }
        }
        (parts.into_iter().zip(held))
            .map(|((_, stack), held)| SongStack {
                control: u8::try_from((held * 100 + all / 2).checked_div(all).unwrap_or(0))
                    .unwrap_or(100),
                ..stack
            })
            .collect()
    }
}
