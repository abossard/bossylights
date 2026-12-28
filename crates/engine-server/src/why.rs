//! The answer to `Why` (WHY-SOURCES): each source that gives a channel a value in the frame of a
//! picture, with the one in control first, and each master that the channel follows. A calculation:
//! the Mixer decides who wins, and the plan of a cue stack says what it gives.

use super::channel_history::{ChannelHistory, slot};
use super::song_show::SongShow;
use super::update::held_lights;
use super::{Picture, json, shown_cue, songs};
use cue_stacks::{Gives, Sounding};
use engine::{ByHand, Snapshot, ValuesBefore};
use engine_core::{
    BLACKOUT, ChannelNumbers, CueFx, DecidedBy, Field, Follows, FxKind, GROUP_MASTER,
    GROUP_MASTERS, MASTER, MODIFIERS, MixSource, Play, PlayId, SongLevel, SongPart, TimeUnit,
    mastered,
};
use rig::ChannelUse;
use std::cmp::Reverse;
use std::time::Duration;
use wire::{
    ChannelMaster, ChannelSource, MasterName, Reason, Reply, SourceFx, SourceFxKind, StartedBy,
};

/// The answer to `Why`: the sources and the masters of `channel` in the picture's frame.
pub(super) fn why(
    picture: &Picture,
    (history, before): (&ChannelHistory, &ValuesBefore),
    channel: ChannelNumbers,
) -> Option<String> {
    let snapshot = &picture.snapshot;
    let origin = match snapshot.origin(channel) {
        Ok(origin) => origin,
        Err(reason) => return json(&Reply::Refused { reason }),
    };
    let at = rig::flat(channel);
    let of = picture.patch.channel_use(u32::try_from(at).ok()?);
    let held = history.held(at);
    let by_doctor = snapshot.doctor(at).is_some();
    let by_hand = match snapshot.by_hand(at) {
        Some(ByHand::Hidden) => held_lights(&picture.patch, &picture.held)(at),
        by_hand => by_hand.is_some(),
    };
    // a source above each cue, with what the sources below it lost by
    let above = if by_doctor {
        Some(Reason::Doctor)
    } else {
        by_hand.then_some(Reason::Hand)
    };
    let line = |origin, since: Option<Duration>, by| ChannelSource {
        origin,
        fx: None,
        reason: above.unwrap_or(Reason::Hand),
        on_ms: since.map(|since| ms(snapshot.now().saturating_sub(since))),
        by: Some(by),
    };
    let doctor = line(wire::Origin::Doctor, held.by_doctor, StartedBy::Doctor);
    let programmer = line(wire::Origin::Programmer, held.by_hand, StartedBy::Hand);
    // the source that has the channel, or would have it with no Doctor and no programmer
    let lead = match above {
        Some(_) => snapshot.below_programmer(u32::try_from(at).ok()?),
        None => origin,
    };
    let below = cues(picture, lead, channel, above.is_some());
    let home = ChannelSource {
        origin: wire::Origin::Home,
        fx: None,
        reason: Reason::Home,
        on_ms: None,
        by: None,
    };
    let sources: Vec<_> = (by_doctor.then_some(doctor).into_iter())
        .chain(by_hand.then_some(programmer))
        .chain(lines(&below, above, of.highest))
        .chain([home])
        .collect();
    json(&Reply::Why {
        channel,
        name: of.name,
        control: of.control,
        sources: &sources,
        masters: &masters(picture, before, (at, &of)),
        slot: slot(snapshot.now()),
    })
}

/// The answer to `ChannelHistory`: the bytes of `channel` in the last 60 s.
pub(super) fn past(
    picture: &Picture,
    history: &ChannelHistory,
    channel: ChannelNumbers,
) -> Option<String> {
    if let Err(reason) = picture.snapshot.origin(channel) {
        return json(&Reply::Refused { reason });
    }
    let (slots, now) = history.past(rig::flat(channel))?;
    json(&Reply::ChannelHistory {
        channel,
        slots: &slots,
        now,
    })
}

fn ms(time: Duration) -> u32 {
    u32::try_from(time.as_millis()).unwrap_or(u32::MAX)
}

/// What shows a cue: a play of a cue stack, or a part of the show of a song.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Who {
    Play(PlayId),
    Part(SongPart),
}

/// A cue that sounds and does something to the channel.
struct SoundingCue<'a> {
    who: Who,
    /// As the Mixer compares it.
    source: Option<MixSource>,
    /// Whether the cue has a value there, which the Mixer compares: a movement alone has none.
    has_value: bool,
    /// Whether this is a value of the cue itself.
    own: bool,
    /// The FX of the cue that change the channel, from the highest layer.
    fx: Vec<SourceFx>,
    origin: wire::Origin<'a>,
    on: Option<Duration>,
    by: StartedBy,
}

/// Each cue below the programmer that does something to `channel`, from the highest. The Mixer named
/// `lead`, which has the channel, so it is the first one also when its cue gives the channel nothing: a
/// channel that fades to the value below, or a kept play from before an edit. With no lead each cue
/// does nothing, except that a movement can be below the programmer (`covered`).
fn cues(
    picture: &Picture,
    lead: engine::Origin,
    channel: ChannelNumbers,
    covered: bool,
) -> Vec<SoundingCue<'_>> {
    let lead = match lead {
        engine::Origin::Play(play) => Some(Who::Play(play.play)),
        engine::Origin::Song(part) => Some(Who::Part(part)),
        engine::Origin::Home | engine::Origin::Programmer if covered => None,
        engine::Origin::Home | engine::Origin::Programmer => return Vec::new(),
    };
    let plays =
        (picture.snapshot.active_plays()).filter_map(|play| of_play(picture, &play, channel, lead));
    let shows = SongShow::in_picture(picture);
    // the shows come from the lowest
    let parts = shows.iter().zip([false, true]).flat_map(|(show, upper)| {
        show.parts()
            .filter_map(move |sounding| of_part(picture, (show, upper), sounding, channel, lead))
    });
    let mut cues: Vec<_> = plays.chain(parts).collect();
    cues.sort_by_key(|each| {
        let place = each.source.map(MixSource::place);
        Reverse((Some(each.who) == lead, place))
    });
    // what a take holds in the programmer is 1 source of a channel, as the programmer by hand: the
    // rest that a colour gives a part is below the value of the part
    let mut held = Vec::new();
    cues.retain(|each| match each.who {
        Who::Part(part) if part.level == SongLevel::TakeValues => {
            let first = !held.contains(&part.side);
            held.push(part.side);
            first
        }
        Who::Part(_) | Who::Play(_) => true,
    });
    cues
}

/// What the cue `gives` the channel, as far as it sounds: in its Fade out (`ends`) a value sounds only
/// where it fades. `None` when it does nothing there.
fn sounds<'a>(picture: &Picture, gives: Option<Gives<'a>>, ends: bool) -> Option<Gives<'a>> {
    let gives = gives?;
    let does = match gives.word {
        Some((field, word)) => !ends || picture.patch.fades(field, word),
        None => !gives.fx.is_empty(),
    };
    does.then_some(gives)
}

/// The FX of `gives`, from the highest layer.
fn fx_of(gives: &Gives<'_>) -> Vec<SourceFx> {
    let of = |(at, fx): &(usize, &CueFx)| SourceFx {
        number: u16::try_from(at + 1).unwrap_or(u16::MAX),
        kind: match fx.kind {
            FxKind::Colour(_) => SourceFxKind::Colour,
            FxKind::Move(path) => SourceFxKind::Move(path.shape),
            FxKind::Script(script) => SourceFxKind::Script(script.join),
        },
    };
    gives.fx.iter().rev().map(of).collect()
}

/// The cue of `play`, a play of a cue stack.
fn of_play<'a>(
    picture: &'a Picture,
    play: &Play,
    channel: ChannelNumbers,
    lead: Option<Who>,
) -> Option<SoundingCue<'a>> {
    let who = Who::Play(play.play);
    let at = u32::try_from(rig::flat(channel)).ok()?;
    let source = MixSource::of_play(play);
    let plan = (picture.source.upgrade()).and_then(|source| source.plan(play.stack()?).ok());
    let gives = source.and(plan.as_ref()).and_then(|plan| {
        let moment = (play.active, picture.snapshot.moment(play)?);
        sounds(
            picture,
            plan.gives(moment, (&picture.patch, at)),
            !play.state.runs(),
        )
    });
    if gives.is_none() && lead != Some(who) {
        return None;
    }
    let gives = gives.unwrap_or_default();
    Some(SoundingCue {
        who,
        source,
        has_value: gives.word.is_some(),
        own: gives.own,
        fx: fx_of(&gives),
        origin: play_origin(picture, play, channel)?,
        on: Some(picture.snapshot.sample_since(play).of(TimeUnit::Seconds)),
        by: started_by(picture, play).unwrap_or(StartedBy::Hand),
    })
}

/// The cue of `part` of the show of a song, which is the `upper` one of 2.
fn of_part<'a>(
    picture: &'a Picture,
    (show, upper): (&SongShow<'_>, bool),
    (part, sounding): (SongPart, Sounding<'_>),
    channel: ChannelNumbers,
    lead: Option<Who>,
) -> Option<SoundingCue<'a>> {
    let who = Who::Part(part);
    let at = u32::try_from(rig::flat(channel)).ok()?;
    let gives = (sounding.plan).gives(show.moment(&sounding), (&picture.patch, at));
    let gives = sounds(picture, gives, show.ends(&sounding));
    if gives.is_none() && lead != Some(who) {
        return None;
    }
    let gives = gives.unwrap_or_default();
    Some(SoundingCue {
        who,
        source: Some(MixSource::of_part(part, sounding.rank, upper)),
        has_value: gives.word.is_some(),
        own: gives.own,
        fx: fx_of(&gives),
        origin: song_origin(picture, show, (part, &sounding), channel),
        on: Some(sounding.on_for()),
        by: StartedBy::Song,
    })
}

/// The lines of `cues`: each cue with a value of its own there, and after it its FX. An FX that acts on
/// the value says so, and another one has the reason of its cue. `above` is the reason for each line
/// below Doctor or the programmer.
fn lines<'a>(
    cues: &[SoundingCue<'a>],
    above: Option<Reason>,
    highest: bool,
) -> Vec<ChannelSource<'a>> {
    let lead = cues.first();
    let mut lines = Vec::new();
    for (place, cue) in cues.iter().enumerate() {
        let rival = if place == 0 {
            cues.iter().skip(1).find(|each| each.has_value)
        } else {
            lead
        };
        let reason = above.unwrap_or_else(|| {
            rival.map_or(Reason::Only, |rival| {
                reason_of(cue.source, rival.source, highest)
            })
        });
        let line = |fx, reason, by| ChannelSource {
            origin: cue.origin,
            fx,
            reason,
            on_ms: cue.on.map(ms),
            by: Some(by),
        };
        if cue.own || cue.fx.is_empty() {
            lines.push(line(None, reason, cue.by));
        }
        let moves_lead = || {
            let sources = lead.and_then(|lead| lead.source.zip(cue.source));
            sources.is_some_and(|(lead, own)| !lead.stays_under(own, highest))
        };
        for fx in &cue.fx {
            let acts = above.is_none()
                && (place == 0 || matches!(fx.kind, SourceFxKind::Move(_)) && moves_lead());
            let reason = if acts { Reason::Adds } else { reason };
            lines.push(line(
                Some(*fx),
                reason,
                cue_of(cue.origin).unwrap_or(cue.by),
            ));
        }
    }
    lines
}

/// The cue of a cue stack that `origin` names.
fn cue_of(origin: wire::Origin<'_>) -> Option<StartedBy> {
    let (stack, cue) = match origin {
        wire::Origin::CueStack { stack, cue, .. } => (stack, cue?),
        wire::Origin::Song { stack, cue, .. } => (stack?, cue?),
        wire::Origin::Home | wire::Origin::Programmer | wire::Origin::Doctor => return None,
    };
    Some(StartedBy::Cue { stack, cue })
}

/// Why the Mixer puts the one source over the other.
fn reason_of(one: Option<MixSource>, other: Option<MixSource>, highest: bool) -> Reason {
    let Some((one, other)) = one.zip(other) else {
        return Reason::Priority;
    };
    match one.decided_by(other, highest) {
        DecidedBy::Level if one.of_song() && other.of_song() => Reason::SongLevel,
        DecidedBy::Level => Reason::Priority,
        DecidedBy::Rank => Reason::Rank,
        DecidedBy::Highest => Reason::Highest,
        DecidedBy::Show => Reason::Show,
        // the rank and then the start give the place of a part in its take
        DecidedBy::Latest if one.of_take() && other.of_take() => Reason::Rank,
        DecidedBy::Latest => Reason::Latest,
    }
}

/// The cue whose reference shows the cue of `play`. `None` when the cue stack shows its own cue.
fn started_by(picture: &Picture, play: &Play) -> Option<StartedBy> {
    let plan = picture.source.upgrade()?.plan(play.stack()?).ok()?;
    let (stack, cue) = plan.shown_by(play.active, picture.snapshot.moment(play))?;
    let cue = u16::try_from(cue).ok()?.checked_add(1)?;
    Some(StartedBy::Cue { stack, cue })
}

/// A play names its cue stack, whose button plays, and apart from it the cue stack of the cue that
/// gives the value, that cue, and the palette that the cue refers to for the channel.
fn play_origin<'a>(
    picture: &'a Picture,
    play: &Play,
    channel: ChannelNumbers,
) -> Option<wire::Origin<'a>> {
    let number = play.stack()?;
    let shown = shown_cue(picture, play);
    Some(wire::Origin::CueStack {
        playing_stack: number,
        stack: shown.map_or(number, |(stack, _, _)| stack),
        cue: shown.map(|(_, number, _)| number),
        palette: shown.and_then(|(_, _, cue)| picture.patch.cue_palette(cue, channel)),
    })
}

/// A value of the show of a song names the song, the level of its part, the deck and the level of the
/// show, and the cue stack, the cue and the palette that give the value. No playback plays it.
fn song_origin<'a>(
    picture: &'a Picture,
    show: &SongShow<'_>,
    (part, sounding): (SongPart, &Sounding<'_>),
    channel: ChannelNumbers,
) -> wire::Origin<'a> {
    let song = songs::in_list(&picture.finds.songs.0, &show.song);
    let shown = show.cue(picture, sounding);
    wire::Origin::Song {
        song: song.map(|(_, song)| song.title.as_str()),
        level: part.level,
        deck: show.lit.deck,
        show_level: show.level_percent(),
        stack: shown
            .map(|(stack, _, _)| stack)
            .or_else(|| sounding.plan.stack()),
        cue: shown.map(|(_, number, _)| number),
        palette: shown.and_then(|(_, _, cue)| picture.patch.cue_palette(cue, channel)),
    }
}

/// The value of `moves` before the masters: of the light of Doctor and of a channel value of the
/// programmer its byte, else what the Mixer decided. `None` in the Fade of a channel value that the programmer let go: the desk
/// knows only the value below this Fade.
fn first_value(snapshot: &Snapshot, before: &ValuesBefore, moves: Field) -> Option<u16> {
    let [coarse, fine] = match moves {
        Field::Byte(at) => [at, at],
        Field::Word(pair) => [pair.coarse, pair.fine],
    }
    .map(|at| usize::try_from(at).unwrap_or(usize::MAX));
    let [high, low] = before.bytes([coarse, fine]);
    let byte = |at, below| match (snapshot.doctor(at), snapshot.by_hand(at)) {
        (Some(value), _) | (None, Some(ByHand::Channel(value))) => Some(value),
        (None, Some(ByHand::Leaving | ByHand::Hidden)) => None,
        (None, Some(ByHand::Light) | None) => Some(below),
    };
    let (high, low) = (byte(coarse, high)?, byte(fine, low)?);
    Some(match moves {
        Field::Byte(_) => u16::from(low),
        Field::Word(_) => u16::from_be_bytes([high, low]),
    })
}

/// Each master that the channel follows: the Grand Master, the group masters by name, and Blackout
/// while it is on. The value goes through them in this order, with 1 rounding as in the frame.
fn masters<'a>(
    picture: &'a Picture,
    before: &ValuesBefore,
    (at, of): (usize, &ChannelUse<'_>),
) -> Vec<ChannelMaster<'a>> {
    let levels = picture.snapshot.levels();
    let mut groups: Vec<_> = (picture
        .patch
        .group_masters(&[u8::MAX; GROUP_MASTERS])
        .iter())
    .zip(0..)
    .filter_map(|(master, at)| {
        let follows = Follows::group_master(at)?;
        Some((MasterName::Group(master.group), GROUP_MASTER + at, follows))
    })
    .collect();
    groups.sort_by_key(|(name, ..)| match name {
        MasterName::Group(group) => *group,
        MasterName::GrandMaster | MasterName::Blackout | MasterName::BlackoutOfLasers => "",
    });
    let grand = (MasterName::GrandMaster, MASTER, Follows::MASTER);
    let name = if of.laser {
        MasterName::BlackoutOfLasers
    } else {
        MasterName::Blackout
    };
    let blackout = (name, BLACKOUT, Follows::BLACKOUT);
    let on = levels.get(BLACKOUT) == Some(&0);
    let first = first_value(&picture.snapshot, before, of.moves);
    let wide = matches!(of.moves, Field::Word(_));
    // the byte of the channel once the masters so far have their levels
    let byte = |through: [u8; MODIFIERS]| {
        let word = mastered((first?, of.dark), (of.flags, wide), (of.follows, through));
        let [high, low] = word.to_be_bytes();
        let coarse =
            matches!(of.moves, Field::Word(pair) if usize::try_from(pair.coarse) == Ok(at));
        Some(if coarse { high } else { low })
    };
    let mut through = [u8::MAX; MODIFIERS];
    (std::iter::once(grand).chain(groups))
        .chain(on.then_some(blackout))
        .filter(|(_, _, follows)| of.follows.has(*follows))
        .filter_map(|(master, slot, _)| {
            let level = *levels.get(slot)?;
            let from = byte(through);
            *through.get_mut(slot)? = level;
            Some(ChannelMaster {
                master,
                level,
                values: from.zip(byte(through)).map(|(from, to)| [from, to]),
            })
        })
        .collect()
}
