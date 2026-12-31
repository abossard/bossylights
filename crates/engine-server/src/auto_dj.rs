//! Auto-DJ in the server: what the rules do in each song, as the picture shows it, and the next song at
//! the end of a song.
//!
//! ```text
//! the rules, the Song list, the data of the songs --> what the rules select in each song (`Songs`)
//! this and the bar at the Playhead --> what each rule does now (`Now`)
//! a song ends in the player of the desk --> the next song of the Song list opens and plays
//! ```

use crate::{Api, Finds, Turn};
use cue_stacks::{Plan, RulesInSong, Show, SongShow};
use engine::Sender;
use engine_core::Refusal;
use rules::{Explained, explain, fits_in};
use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;
use std::sync::{Arc, Weak};
use std::time::Duration;
use wire::{
    AudioHash, AutoDj, Coming, EmptyBars, RuleNow, RulePiece, RuleState, RulesNote, SongRules,
};

/// What the rules do in each song of the Song list.
pub(crate) struct Songs {
    rules: Vec<(u32, show::Rule)>,
    shows: Vec<([u8; 32], SongShow)>,
    list: Arc<[show_file::Song]>,
    songs: BTreeMap<[u8; 32], InSong>,
    /// The rules that play in no song, each with the rule above that hides it.
    never: BTreeMap<u32, Option<u32>>,
    empty: u8,
    own_with_empty_bars: u32,
    /// The show that the songs with a show of their own come from: each change of a cue stack can change them.
    source: Weak<Show>,
    pub(crate) shown: Arc<[SongRules]>,
}

struct InSong {
    found: RulesInSong,
    own_show: bool,
    empty: Vec<Range<u32>>,
    still_reads: bool,
}

impl Songs {
    /// `last` is the one of the picture before: it stays while the rules and the songs are the same, and with
    /// a song that has a show of its own while `show` is.
    /// `same_facts` is whether the songs have the same data as then.
    pub(crate) fn of(
        show: &Arc<Show>,
        finds: &Finds,
        last: Option<&Arc<Self>>,
        same_facts: bool,
    ) -> Arc<Self> {
        let source = Arc::downgrade(show);
        let same = |last: &&Arc<Self>| {
            same_facts
                && (last.shows.is_empty() || Weak::ptr_eq(&last.source, &source))
                && Arc::ptr_eq(&last.list, &finds.songs.0)
                && (last.rules.iter().map(|(id, rule)| (*id, rule))).eq(show.things().rules())
                && (last.shows.iter().map(|(song, own)| (song, own))).eq(show.song_shows())
        };
        if let Some(last) = last.filter(same) {
            return Arc::clone(last);
        }
        let songs: BTreeMap<[u8; 32], InSong> = (finds.songs.0.iter())
            .map(|song| {
                let data = (finds.facts).phases_of(&song.hash);
                let found = show.rules_in(&song.hash, data);
                let own_show = show.has_own_show(&song.hash);
                let own = own_show.then(|| show.song_show(&song.hash, data));
                let in_song = InSong {
                    empty: found.empty_bars(own.as_deref()),
                    found,
                    own_show,
                    still_reads: finds.facts.still_reads(song),
                };
                (song.hash, in_song)
            })
            .collect();
        Arc::new(Self {
            rules: (show.things().rules())
                .map(|(id, rule)| (id, rule.clone()))
                .collect(),
            shows: (show.song_shows())
                .map(|(song, own)| (*song, own.clone()))
                .collect(),
            list: Arc::clone(&finds.songs.0),
            never: never(show, &songs),
            empty: empty(&songs),
            own_with_empty_bars: number(
                (songs.values())
                    .filter(|song| song.own_show && !song.empty.is_empty())
                    .count(),
            ),
            source,
            shown: (songs.iter()).map(|(song, of)| of.shown(*song)).collect(),
            songs,
        })
    }
}

impl InSong {
    fn shown(&self, song: [u8; 32]) -> SongRules {
        let knows_phases = self.found.song.parts.iter().any(|part| part.is.is_some());
        let pieces = (self.found.choices.iter()).map(|choice| RulePiece {
            start_bar: choice.bars.start,
            end_bar: choice.bars.end,
            start: choice.time.start,
            end: choice.time.end,
            phase: number(choice.part),
            rule: choice.rule,
            under: choice.under.clone(),
            stack: choice.stack,
        });
        SongRules {
            song: AudioHash(song),
            note: if self.own_show {
                Some(RulesNote::OwnShow)
            } else {
                (!knows_phases && !self.still_reads).then_some(RulesNote::NoPhases)
            },
            pieces: pieces.collect(),
            empty: (self.empty.iter())
                .map(|&Range { start, end }| EmptyBars { start, end })
                .collect(),
        }
    }
}

fn number(place: usize) -> u32 {
    u32::try_from(place).unwrap_or(u32::MAX)
}

/// The part of the bars of `songs` in which no rule plays, in percent.
fn empty(songs: &BTreeMap<[u8; 32], InSong>) -> u8 {
    let (mut none, mut all) = (0_u64, 0_u64);
    let of_rules = songs.values().filter(|song| !song.own_show);
    for choice in of_rules.flat_map(|song| &song.found.choices) {
        let bars = u64::from(choice.bars.end - choice.bars.start);
        all += bars;
        none += if choice.rule.is_none() { bars } else { 0 };
    }
    (none * 100 + all / 2)
        .checked_div(all)
        .and_then(|percent| u8::try_from(percent).ok())
        .unwrap_or(0)
}

/// The rules of `show` that play in none of `songs`, each with the nearest rule above that plays in its
/// place: `None` when no song has its place. With no song for the rules nobody knows it.
fn never(show: &Show, songs: &BTreeMap<[u8; 32], InSong>) -> BTreeMap<u32, Option<u32>> {
    let songs: Vec<&RulesInSong> = (songs.values())
        .filter(|song| !song.own_show)
        .map(|song| &song.found)
        .collect();
    if songs.is_empty() {
        return BTreeMap::new();
    }
    let plays: BTreeSet<u32> = (songs.iter())
        .flat_map(|song| song.pieces.iter().filter_map(|piece| piece.rule))
        .collect();
    let hidden_by = |place: &rules::Where| {
        let hiders: BTreeSet<u32> = (songs.iter())
            .flat_map(|found| {
                (0..found.song.parts.len()).filter_map(move |part| {
                    let bars = fits_in(place, &found.song, part).ok()?;
                    Some((found.pieces.iter()).filter(move |piece| {
                        piece.part == part
                            && piece.bars.start < bars.end
                            && bars.start < piece.bars.end
                    }))
                })
            })
            .flatten()
            .filter_map(|piece| piece.rule)
            .collect();
        (show.things().rules())
            .filter_map(|(id, _)| hiders.contains(&id).then_some(id))
            .last()
    };
    (show.things().rules())
        .filter(|(id, _)| !plays.contains(id))
        .map(|(id, rule)| (id, hidden_by(&rule.place)))
        .collect()
}

/// What Auto-DJ does at the Playhead of the open song.
#[derive(Clone)]
pub(crate) struct Now {
    songs: Arc<Songs>,
    /// The switch, the open song and its bar at the Playhead.
    at: (bool, Option<[u8; 32]>, Option<u32>),
    /// The show of the open song, and whether the decks play.
    of: (Option<Arc<Plan>>, bool),
    pub(crate) shown: Arc<AutoDj>,
}

impl Now {
    /// `last` is the one of the picture before: it stays up to the next bar.
    pub(crate) fn of(
        on: bool,
        songs: Arc<Songs>,
        (open, playhead): (Option<[u8; 32]>, Duration),
        (plan, performs): (Option<&Arc<Plan>>, bool),
        last: Option<&Self>,
    ) -> Self {
        let in_song = open.and_then(|open| songs.songs.get(&open));
        let bar = in_song.and_then(|song| song.found.bar_at(playhead));
        let at = (on, open, bar);
        let same = |last: &&Self| {
            Arc::ptr_eq(&last.songs, &songs)
                && last.at == at
                && last.of.0.as_ref().map(Arc::as_ptr) == plan.map(Arc::as_ptr)
                && last.of.1 == performs
        };
        if let Some(last) = last.filter(same) {
            return last.clone();
        }
        let choices = in_song.map_or(&[][..], |song| &song.found.choices);
        let piece = bar.and_then(|bar| choices.iter().position(|of| of.bars.contains(&bar)));
        let state = |(id, rule): &(u32, show::Rule)| RuleNow {
            rule: *id,
            is: state_of((*id, rule), &songs, in_song, bar),
        };
        let shown = AutoDj {
            on,
            rules: songs.rules.iter().map(state).collect(),
            piece: piece.map(number),
            coming: (in_song.zip(bar))
                .and_then(|(song, bar)| coming(on, song, plan?, (playhead, bar), performs)),
            empty: songs.empty,
            own_with_empty_bars: songs.own_with_empty_bars,
        };
        Self {
            songs,
            at,
            of: (plan.map(Arc::clone), performs),
            shown: Arc::new(shown),
        }
    }

    /// Whether `song` has cues of its own, or Auto-DJ is on and a rule selects a cue stack for it.
    pub(crate) fn has_cues(&self, song: &[u8; 32]) -> bool {
        let (on, ..) = self.at;
        let by_rule = |of: &InSong| on && of.found.choices.iter().any(|of| of.stack.is_some());
        (self.songs.songs.get(song)).is_some_and(|of| of.own_show || by_rule(of))
    }
}

/// What `song`, whose show is `plan`, plays after the Playhead `at`, which is in the bar `bar`.
fn coming(
    on: bool,
    song: &InSong,
    plan: &Plan,
    (at, bar): (Duration, u32),
    performs: bool,
) -> Option<Coming> {
    // A cue can start some ms before its bar line.
    const NEAR: Duration = Duration::from_millis(5);
    let found = &song.found;
    let next = plan.next_stacks(at).and_then(|(time, stacks)| {
        let then = found.bar_at(time.saturating_add(NEAR))?;
        let by_rules = on && !song.own_show;
        let piece = (found.choices.iter()).find(|choice| choice.bars.contains(&then));
        Some(Coming::Stacks {
            bars: then.saturating_sub(bar).max(1),
            rule: piece.filter(|_| by_rules).and_then(|choice| choice.rule),
            stacks,
        })
    });
    next.or_else(|| {
        let end = found.choices.last()?.bars.end;
        (on && !performs).then(|| Coming::NextSong {
            bars: end.saturating_sub(bar).max(1),
        })
    })
}

fn state_of(
    (id, rule): (u32, &show::Rule),
    songs: &Songs,
    open: Option<&InSong>,
    bar: Option<u32>,
) -> RuleState {
    if rule.off {
        return RuleState::Off;
    }
    if rule.stacks.is_empty() {
        return RuleState::Empty;
    }
    if let Some(&by) = songs.never.get(&id) {
        return RuleState::Never { by };
    }
    let Some(InSong {
        found, own_show, ..
    }) = open
    else {
        return RuleState::NoSong;
    };
    if *own_show {
        return RuleState::OwnShow;
    }
    let explained = bar.and_then(|bar| explain((id, &rule.place), &found.pieces, &found.song, bar));
    match explained {
        None => RuleState::End,
        Some(Explained::Plays) => RuleState::Here,
        Some(Explained::Under { by }) => RuleState::Under { by },
        Some(Explained::Later { bars }) => RuleState::Later { bars },
        Some(Explained::NotInSong) => RuleState::NotInSong,
        Some(Explained::Not(why)) => RuleState::Not { why },
        Some(Explained::BarsOver) => RuleState::BarsOver,
        Some(Explained::NotAgain) => RuleState::NotAgain,
    }
}

/// While Auto-DJ is on, the next song of the Song list plays when a song ends in the player of the desk,
/// until the engine of `api` ends.
pub(crate) async fn next_songs(api: Arc<Api>) {
    let mut life = api.life.subscribe();
    let mut pictures = api.pictures.clone();
    let mut before = None;
    loop {
        tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => return,
            changed = pictures.changed() => if changed.is_err() { return },
        }
        let (ended, open, on, show_id) = {
            let picture = pictures.borrow_and_update();
            let state = picture.snapshot.performance();
            let ended = state.ended_song();
            (
                ended,
                picture.open_song(),
                picture.auto_dj.at.0,
                picture.show_id,
            )
        };
        let ends_now = ended.filter(|_| ended != before);
        before = ended;
        if let Some(ended) = ends_now.filter(|_| on) {
            let change = |sender: &mut Sender| play_next(&api, sender, ended, open);
            // refused, the song that ended stays at its end, as with Auto-DJ off
            let _ = (api.changing(Turn::Press, Some(show_id), change)).await;
        }
    }
}

/// The song after `ended` plays from its start. The screen goes on with it when the operator looked at
/// `ended`, else the open song `open` stays open, at its place.
fn play_next(
    api: &Api,
    sender: &mut Sender,
    ended: [u8; 32],
    open: Option<[u8; 32]>,
) -> Result<(), Refusal> {
    if sender.song() != open || !sender.show().auto_dj() {
        return Ok(());
    }
    let next = api.songs.after(&ended).ok_or(Refusal::NotACommand)?;
    let looks_at = open.filter(|open| *open != ended && *open != next);
    let place = super::playhead_of(api.pictures.borrow().snapshot.performance());
    super::open_in(api, sender, next)?;
    sender.jump_song(Duration::ZERO)?;
    sender.play_song()?;
    if let Some(open) = looks_at {
        super::open_in(api, sender, open)?;
        sender.jump_song(place)?;
    }
    Ok(())
}
