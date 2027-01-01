//! Auto-DJ in the server: what the rules do in each song, as the picture shows it, and the next song at
//! the end of a song.
//!
//! ```text
//! the rules, the Song list, the data of the songs --> what the rules select in each song (`Songs`)
//! this and the bar at the Playhead --> what each rule does now (`Now`)
//! a song ends in the player of the desk --> the next song of the Song list opens and plays
//! ```

use crate::record_live::AsRecorded;
use crate::{Api, Finds, Turn};
use cue_stacks::{Plan, RulesInSong, Show, SongShow};
use engine::Sender;
use engine_core::{Hands, Refusal, SongParts, SongStops};
use rules::{Explained, explain, fits_in};
use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;
use std::sync::{Arc, Weak};
use std::time::Duration;
use wire::{
    AudioHash, AutoDj, Coming, EmptyBars, OwnTime, RuleNow, RulePiece, RuleState, RulesNote,
    SongRules,
};

/// What the rules do in each song of the Song list.
pub(crate) struct Songs {
    rules: Vec<(u32, show::Rule)>,
    shows: Vec<([u8; 32], SongShow)>,
    list: Arc<[show_file::Song]>,
    songs: InSongs,
    /// The rules that play in no song, each with the rule above that hides it.
    never: BTreeMap<u32, Option<u32>>,
    empty: u8,
    /// The show that the songs with a show of their own come from: each change of a cue stack can change them.
    source: Weak<Show>,
    /// The show of the engine that `source` comes from, and the songs that Record live has in `source`.
    from: (Weak<Show>, Vec<[u8; 32]>),
}

/// A song that stays the same is the one of the picture before.
type InSongs = BTreeMap<[u8; 32], Arc<InSong>>;

struct InSong {
    found: RulesInSong,
    own_show: bool,
    shown: SongRules,
}

impl Songs {
    /// What the rules do in `show`, and in the songs of `recorded` as they are when Record live ends now.
    /// `last` is the one of the picture before: each song of it stays while the rules and the song are the
    /// same, and a song with a show of its own while `show` is and Record live has no action of it.
    /// `same_facts` is whether the songs have the same data as then.
    pub(crate) fn of(
        (show, recorded): (&Arc<Show>, Option<&AsRecorded>),
        finds: &Finds,
        last: Option<&Arc<Self>>,
        same_facts: bool,
    ) -> Arc<Self> {
        let from = recorded.map_or_else(
            || (Arc::downgrade(show), Vec::new()),
            |recorded| (recorded.from.clone(), recorded.songs.clone()),
        );
        let show = recorded.map_or(show, |recorded| &recorded.show);
        let source = Arc::downgrade(show);
        let last = last.filter(|last| {
            same_facts
                && Arc::ptr_eq(&last.list, &finds.songs.0)
                && (last.rules.iter().map(|(id, rule)| (*id, rule))).eq(show.things().rules())
        });
        let same = |last: &&Arc<Self>| {
            (last.shows.is_empty() || Weak::ptr_eq(&last.source, &source))
                && (last.shows.iter().map(|(song, own)| (song, own))).eq(show.song_shows())
        };
        if let Some(last) = last.filter(same) {
            return Arc::clone(last);
        }
        let shows: BTreeMap<&[u8; 32], &SongShow> = show.song_shows().collect();
        let before: BTreeMap<&[u8; 32], &SongShow> = (last.iter())
            .flat_map(|last| last.shows.iter().map(|(song, own)| (song, own)))
            .collect();
        let stays = |last: &Self, song: &[u8; 32], of: &InSong| {
            let other = last.from.1.contains(song) || from.1.contains(song);
            shows.get(song) == before.get(song)
                && (!of.own_show || !other && Weak::ptr_eq(&last.from.0, &from.0))
        };
        let songs: InSongs = (finds.songs.0.iter())
            .map(|song| {
                let same = last.and_then(|last| {
                    (last.songs.get(&song.hash)).filter(|of| stays(last, &song.hash, of))
                });
                let of = same.map_or_else(|| Arc::new(InSong::of(show, finds, song)), Arc::clone);
                (song.hash, of)
            })
            .collect();
        // an own cue changes nothing of the rules
        let same_for_rules = |last: &&Arc<Self>| {
            (last.songs.values().zip(songs.values()))
                .all(|(last, now)| Arc::ptr_eq(last, now) || last.found.same_rules(&now.found))
        };
        let never = (last.filter(same_for_rules))
            .map_or_else(|| never(show, &songs), |last| last.never.clone());
        Arc::new(Self {
            rules: (show.things().rules())
                .map(|(id, rule)| (id, rule.clone()))
                .collect(),
            shows: (show.song_shows())
                .map(|(song, own)| (*song, own.clone()))
                .collect(),
            list: Arc::clone(&finds.songs.0),
            never,
            empty: empty(&songs),
            source,
            from,
            songs,
        })
    }

    pub(crate) fn shown(&self) -> impl Iterator<Item = &SongRules> {
        self.songs.values().map(|song| &song.shown)
    }

    /// What is shown of each song in which it is other than in `last`. `None` when `last` has other songs.
    pub(crate) fn changed_since(&self, last: &Self) -> Option<Vec<&SongRules>> {
        let other = |(now, last): (&Arc<InSong>, &Arc<InSong>)| {
            !Arc::ptr_eq(now, last) && now.shown != last.shown
        };
        let both = || self.songs.values().zip(last.songs.values());
        (self.songs.keys().eq(last.songs.keys())).then(|| {
            both()
                .filter(|&both| other(both))
                .map(|(now, _)| &now.shown)
                .collect()
        })
    }
}

impl InSong {
    fn of(show: &Show, finds: &Finds, song: &show_file::Song) -> Self {
        let data = (finds.facts).phases_of(&song.hash);
        let found = show.rules_in(&song.hash, data);
        let own_show = show.has_own_show(&song.hash);
        let knows_phases = found.song.parts.iter().any(|part| part.is.is_some());
        let pieces = (found.choices.iter()).map(|choice| RulePiece {
            start_bar: choice.bars.start,
            end_bar: choice.bars.end,
            start: choice.time.start,
            end: choice.time.end,
            phase: number(choice.part),
            rule: choice.rule,
            under: choice.under.clone(),
            stack: choice.stack,
        });
        let shown = SongRules {
            song: AudioHash(song.hash),
            note: (!knows_phases && !finds.facts.still_reads(song)).then_some(RulesNote::NoPhases),
            pieces: pieces.collect(),
            own: (found.own.iter())
                .map(|own| {
                    let [start, end] = [own.start, own.end].map(ms);
                    OwnTime { start, end }
                })
                .collect(),
            empty: (found.empty_bars().into_iter())
                .map(|Range { start, end }| EmptyBars { start, end })
                .collect(),
        };
        Self {
            found,
            own_show,
            shown,
        }
    }
}

fn number(place: usize) -> u32 {
    u32::try_from(place).unwrap_or(u32::MAX)
}

/// `time` in ms, as the window has it. The end of a song with no data is the largest number.
fn ms(time: Duration) -> u32 {
    u32::try_from(time.as_millis()).unwrap_or(u32::MAX)
}

/// The part of the bars of `songs` in which nothing plays, in percent.
fn empty(songs: &InSongs) -> u8 {
    let (mut none, mut all) = (0_u64, 0_u64);
    for song in songs.values() {
        all += (song.found.choices.last()).map_or(0, |choice| u64::from(choice.bars.end));
        none += (song.shown.empty.iter())
            .map(|bars| u64::from(bars.end - bars.start))
            .sum::<u64>();
    }
    (none * 100 + all / 2)
        .checked_div(all)
        .and_then(|percent| u8::try_from(percent).ok())
        .unwrap_or(0)
}

/// The rules of `show` that play in none of `songs`, each with the nearest rule above that plays in its
/// place: `None` when no song has its place. With no song nobody knows it.
fn never(show: &Show, songs: &InSongs) -> BTreeMap<u32, Option<u32>> {
    let songs: Vec<&RulesInSong> = songs.values().map(|song| &song.found).collect();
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
    /// The switch, the open song, its bar at the Playhead, and whether an own cue plays there.
    at: (bool, Option<[u8; 32]>, Option<u32>, bool),
    /// The show of the open song, what the hand has of its take, which is `None` while the desk does not play the
    /// take, what the operator stopped of the other cue stacks, and whether the decks play.
    of: (Option<Arc<Plan>>, Option<Hands>, SongStops, bool),
    pub(crate) shown: Arc<AutoDj>,
}

impl Now {
    /// `plan` is the show of the open song, and `parts` is what sounds of it while it plays. `last` is the one of the
    /// picture before: it stays up to the next bar, own cue or press.
    pub(crate) fn of(
        on: bool,
        songs: Arc<Songs>,
        (open, playhead): (Option<[u8; 32]>, Duration),
        (plan, parts, performs): (Option<&Arc<Plan>>, SongParts<'_>, bool),
        last: Option<&Self>,
    ) -> Self {
        let in_song = (open.and_then(|open| songs.songs.get(&open))).map(AsRef::as_ref);
        let bar = in_song.and_then(|song| song.found.bar_at(playhead));
        // the plan has the rules only while Auto-DJ is on
        let plays_own = |at| match plan.filter(|_| on) {
            Some(plan) => plan.plays_own(at, parts),
            None => in_song.is_some_and(|song| song.found.plays_own(at)),
        };
        let own = in_song.is_some() && plays_own(playhead);
        let at = (on, open, bar, own);
        let same = |last: &&Self| {
            Arc::ptr_eq(&last.songs, &songs)
                && last.at == at
                && last.of.0.as_ref().map(Arc::as_ptr) == plan.map(Arc::as_ptr)
                && last.of.1.as_ref() == parts.take
                && last.of.2 == *parts.stops.0
                && last.of.3 == performs
        };
        if let Some(last) = last.filter(same) {
            return last.clone();
        }
        let choices = in_song.map_or(&[][..], |song| &song.found.choices);
        let piece = bar.and_then(|bar| choices.iter().position(|of| of.bars.contains(&bar)));
        let state = |(id, rule): &(u32, show::Rule)| RuleNow {
            rule: *id,
            is: state_of((*id, rule), &songs, in_song, (bar, own)),
        };
        let shown = AutoDj {
            on,
            rules: songs.rules.iter().map(state).collect(),
            piece: piece.map(number),
            coming: (in_song.zip(bar)).and_then(|(song, bar)| {
                let next = plan?.next_stacks(playhead, parts);
                let next = next.map(|(at, stacks)| (at, stacks, on && !plays_own(at)));
                coming(on, song, next, bar, performs)
            }),
            own,
            empty: songs.empty,
        };
        Self {
            songs,
            at,
            of: (
                plan.map(Arc::clone),
                parts.take.cloned(),
                *parts.stops.0,
                performs,
            ),
            shown: Arc::new(shown),
        }
    }

    /// Whether `song` has cues of its own, or Auto-DJ is on and a rule selects a cue stack for it.
    /// The rule that plays the cue stack `stack` at the time `at` of `song`.
    pub(crate) fn rule_of(&self, song: &[u8; 32], at: Duration, stack: u16) -> Option<u32> {
        let at = u32::try_from(at.as_millis()).unwrap_or(u32::MAX);
        let choices = &self.songs.songs.get(song)?.found.choices;
        let found = choices
            .iter()
            .find(|each| each.time.contains(&at) && each.stack == Some(stack));
        found?.rule
    }

    pub(crate) fn has_cues(&self, song: &[u8; 32]) -> bool {
        let (on, ..) = self.at;
        let by_rule = |of: &InSong| on && of.found.choices.iter().any(|of| of.stack.is_some());
        (self.songs.songs.get(song)).is_some_and(|of| of.own_show || by_rule(of))
    }
}

/// What `song` plays after the bar `bar` of the Playhead. `next` has the time of its next cue stacks, and whether a
/// rule plays them.
fn coming(
    on: bool,
    song: &InSong,
    next: Option<(Duration, Vec<u16>, bool)>,
    bar: u32,
    performs: bool,
) -> Option<Coming> {
    // A cue can start some ms before its bar line.
    const NEAR: Duration = Duration::from_millis(5);
    let found = &song.found;
    let next = next.and_then(|(time, stacks, by_rules)| {
        let then = found.bar_at(time.saturating_add(NEAR))?;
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
    (bar, own): (Option<u32>, bool),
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
    let Some(InSong { found, .. }) = open else {
        return RuleState::NoSong;
    };
    let explained = bar.and_then(|bar| explain((id, &rule.place), &found.pieces, &found.song, bar));
    match explained {
        None => RuleState::End,
        Some(Explained::Plays) if own => RuleState::UnderOwn,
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
