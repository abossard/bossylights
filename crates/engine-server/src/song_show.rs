//! The shows of the songs as they sound in the frame of a picture (SONG-SHOW, DECK-SHOWS):
//! Running, Update and Decks read them. A calculation.

use super::{Finds, Picture, auto_dj, cue_of, songs};
use cue_stacks::{Plan, Show, Sounding, TakeTime};
use engine::Snapshot;
use engine_core::{
    Cue, Lit, Play, Playhead, Since, SongLevel, SongPart, SongParts, State, TimeUnit,
};
use show_file::Song;
use std::collections::BTreeSet;
use std::sync::{Arc, Weak};
use std::time::Duration;
use wire::{OverriddenStack, PlayingSong, SongCueStack, SongStack};

/// The plan of the show of a song, as the engine calculates it. Most pictures have the one of
/// the picture before: a long take makes a large plan.
#[derive(Clone)]
pub(super) struct SongPlan {
    pub(super) song: [u8; 32],
    pub(super) plan: Arc<Plan>,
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

    /// Whether nothing plays at any time of `song`: neither its plan of `plans`, nor what it gets on a deck.
    pub(super) fn no_cues(plans: &[Self], auto_dj: &auto_dj::Now, song: &[u8; 32]) -> bool {
        (plans.iter().find(|each| each.song == *song))
            .map_or_else(|| !auto_dj.has_cues(song), |each| each.plan.is_empty_show())
    }

    fn of(song: [u8; 32], show: &Show, finds: &Finds) -> Self {
        let plan = show.song_show(&song, finds.facts.phases_of(&song));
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
    pub(super) play: Play,
    /// How it gives light, as [`State::lit`] says.
    pub(super) lit: Lit,
    /// Whether it has the hands and the take ([`State::plays_led`]).
    has_take: bool,
    plan: &'a Plan,
    since: Since,
    parts: SongParts<'a>,
}

impl<'a> SongShow<'a> {
    /// The show that `play` plays, also at the level 0: `None` for a cue stack, and while
    /// [`State::lit`] gives it no light.
    fn of(state: &'a State, plans: &'a [SongPlan], play: Play) -> Option<Self> {
        let song = play.song?;
        let lit = state.lit(&song)?;
        let (since, _) = play.state.samples_at(state.sample_since(&play))?;
        Some(Self {
            play,
            lit,
            has_take: state.plays_led(&play),
            plan: &plans.iter().find(|each| each.song == song)?.plan,
            since,
            parts: state.parts_of(&play),
        })
    }

    /// Each show that gives light, from the lowest in the Mixer.
    pub(super) fn sounding(snapshot: &'a Snapshot, plans: &'a [SongPlan]) -> Vec<Self> {
        let state = snapshot.performance();
        let mut places = Vec::with_capacity(state.active_plays().count());
        state.sort_sounding(&mut places);
        (places.into_iter())
            .filter_map(|place| Self::of(state, plans, *state.play_at(place.slot())?))
            .collect()
    }

    /// The shows in `picture`, as [`Self::sounding`].
    pub(super) fn in_picture(picture: &'a Picture) -> Vec<Self> {
        Self::sounding(&picture.snapshot, &picture.song_plans)
    }

    /// The level that the line of a deck says, with the number of the deck: for each show that
    /// gives light at this song time, also at the level 0.
    pub(super) fn deck_levels(snapshot: &'a Snapshot, plans: &'a [SongPlan]) -> Vec<(u8, u8)> {
        let state = snapshot.performance();
        (state.active_plays())
            .filter(|play| play.state.sounds())
            .filter_map(|play| Self::of(state, plans, *play))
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
        (self.plan.sounding_with(self.since, self.parts))
            .filter_map(|sounding| Some((sounding.part?.on(self.lit.side), sounding)))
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
    /// control of the frame of `snapshot`, and with the number of its show.
    pub(super) fn stacks(shows: &[Self], snapshot: &Snapshot) -> Vec<(usize, SongStack)> {
        let parts: Vec<(SongPart, (usize, SongStack))> = (shows.iter().enumerate())
            .flat_map(|(number, show)| {
                show.parts().filter_map(move |(part, sounding)| {
                    let take =
                        (sounding.own).filter(|_| show.has_take && sounding.fade_out.is_none());
                    let plan = sounding.plan;
                    let stack = SongStack {
                        level: part.level,
                        stack: plan.stack()?,
                        control: 0,
                        load: u32::try_from(plan.work()).unwrap_or(u32::MAX),
                        take: take.map(|own| own.level),
                        deck: show.lit.deck,
                        // the crossfader does not change a take
                        show_level: (show.level_percent())
                            .map(|level| if part.of_take().is_some() { 100 } else { level }),
                    };
                    Some((part, (number, stack)))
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
            .map(|((_, (number, stack)), held)| {
                let control = (held * 100 + all / 2).checked_div(all).unwrap_or(0);
                let control = u8::try_from(control).unwrap_or(100);
                (number, SongStack { control, ..stack })
            })
            .collect()
    }

    /// The lines of the songs in Running: each song of `shows` that gives light, with its own cue stacks of
    /// [`Self::stacks`], and the song that plays also when it gives none. `overridden` says for a show, by its
    /// number, who has the channels of its cue stacks.
    pub(super) fn playing(
        shows: &[Self],
        stacks: &[(usize, SongStack)],
        state: &State,
        (no_cues, list): (impl Fn(&[u8; 32]) -> bool, &[Song]),
        rule_of: impl Fn(&[u8; 32], Duration, u16) -> Option<u32>,
        overridden: &[(usize, OverriddenStack)],
    ) -> Vec<PlayingSong> {
        let by_operator =
            (state.active_plays()).any(|play| play.stack().is_some() && play.state.plays());
        let led = state.leads().song();
        let leads = |show: &Self| show.play.song == led;
        let stays_on = state.stays_on().and_then(Playhead::song);
        let line = |playhead: Playhead, of: Option<(usize, &Self)>| {
            let own: Vec<&SongStack> = (stacks.iter().rev())
                .filter(|(number, _)| of.is_some_and(|(at, _)| at == *number))
                .map(|(_, stack)| stack)
                .collect();
            let sounds = of.is_some_and(|(_, show)| show.parts().next().is_some());
            let plays = of.is_none_or(|(_, show)| leads(show)) && playhead.runs();
            if !sounds && !plays {
                return None;
            }
            let song = playhead.song()?;
            let mut cue_stacks: Vec<SongCueStack> = Vec::new();
            for stack in &own {
                let number = stack.stack;
                if cue_stacks.iter().any(|each| each.stack == number) {
                    continue;
                }
                let by_rules = (own.iter().filter(|each| each.stack == number))
                    .all(|each| each.level == SongLevel::Rules);
                let rule = of
                    .filter(|_| by_rules)
                    .and_then(|(_, show)| rule_of(&song, show.since.of(TimeUnit::Seconds), number));
                let overridden = (overridden.iter())
                    .find(|(at, of_stack)| {
                        of_stack.stack == number && of.is_some_and(|(show, _)| show == *at)
                    })
                    .map(|(_, of_stack)| of_stack.clone());
                cue_stacks.push(SongCueStack {
                    stack: number,
                    rule,
                    overridden,
                });
            }
            Some(PlayingSong {
                song: songs::in_list(list, &song)?.0,
                deck: playhead.followed().map(|deck| deck.number),
                master: Some(song) == led,
                level: of.and_then(|(_, show)| show.level_percent()),
                runs: playhead.runs(),
                stays_on: stays_on == Some(song),
                no_cues: no_cues(&song),
                overridden: by_operator
                    && !own.is_empty()
                    && own.iter().all(|stack| stack.control == 0),
                stacks: cue_stacks,
            })
        };
        let plays = shows.iter().enumerate().find(|(_, show)| leads(show));
        let others = (shows.iter().enumerate().rev())
            .filter(|(_, show)| !leads(show))
            .filter_map(|(at, show)| line(state.playhead_of(&show.play)?, Some((at, show))));
        line(state.leads(), plays)
            .into_iter()
            .chain(others)
            .collect()
    }
}
