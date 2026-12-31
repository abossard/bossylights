use crate::{Edge, Nth, Step, Where};
use alloc::collections::BTreeSet;
use alloc::vec::Vec;
use core::ops::Range;
use engine_core::PhaseLabel;
use serde::Serialize;

/// A song as the rules see it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Song {
    /// In thousandths of a BPM. `None`: nobody knows it, and no rule with a tempo fits.
    pub tempo: Option<u32>,
    /// In the order of the song.
    pub parts: Vec<Part>,
}

/// A phase of a song, in bars from 0.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Part {
    /// `None`: nobody knows it, and only a step for any phase fits.
    pub is: Option<PhaseLabel>,
    pub bars: Range<u32>,
}

/// A part of a phase in which 1 rule plays, or none.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Piece {
    pub bars: Range<u32>,
    /// The place of its phase in the song, from 0.
    pub part: usize,
    pub rule: Option<u32>,
    /// The other rules that fit there, the top one first.
    pub under: Vec<u32>,
}

/// Why a place does not fit a phase.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum WhyNot {
    /// The phase at this step of the path is another one.
    Step(u16),
    /// The phase has another number.
    Nth,
    Tempo,
}

/// What a rule does at a bar of a song.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Explained {
    Plays,
    /// The rule `by` above it wins.
    Under {
        by: u32,
    },
    Later {
        bars: u32,
    },
    /// It fits no phase of the song.
    NotInSong,
    /// It does not fit this phase, and it does not play later.
    Not(WhyNot),
    /// It fits this phase, and its bars are over.
    BarsOver,
    /// It does not play again in the song.
    NotAgain,
}

/// Whether `step` fits the phase `part`, `None` where the song has none.
fn fits(step: Step, part: Option<&Part>) -> bool {
    match part {
        None => step.not,
        Some(Part { is: None, .. }) => step.is.is_none() && !step.not,
        Some(part) => (step.is.is_none() || step.is == part.is) != step.not,
    }
}

/// The bars of the phase `part` of `song` in which `place` is, or why it is not there.
pub fn fits_in(place: &Where, song: &Song, part: usize) -> Result<Range<u32>, WhyNot> {
    let at = usize::from(place.at);
    let own = (place.path.get(at)).zip(song.parts.get(part));
    let (_, own) = own
        .filter(|(step, own)| fits(**step, Some(own)))
        .ok_or(WhyNot::Step(place.at))?;
    for (n, step) in (0_u16..).zip(&place.path) {
        let there = (part + usize::from(n)).checked_sub(at);
        if !fits(*step, there.and_then(|there| song.parts.get(there))) {
            return Err(WhyNot::Step(n));
        }
    }
    let same = |parts: &[Part]| parts.iter().filter(|other| other.is == own.is).count();
    let is_nth = match place.nth {
        None => true,
        Some(Nth::Number(number)) => {
            same(song.parts.get(..=part).unwrap_or_default()) == usize::from(number)
        }
        Some(Nth::Last) => same(song.parts.get(part + 1..).unwrap_or_default()) == 0,
    };
    if !is_nth {
        return Err(WhyNot::Nth);
    }
    if let Some(limits) = place.bpm {
        // a song with 127.6 BPM is one with 128
        let half = 500;
        let milli = |bpm: u16| u32::from(bpm) * 1000;
        let is_in = song.tempo.is_some_and(|tempo| {
            (limits.least).is_none_or(|least| milli(least) <= tempo + half)
                && (limits.most).is_none_or(|most| tempo <= milli(most) + half)
        });
        if !is_in {
            return Err(WhyNot::Tempo);
        }
    }
    let Range { start, end } = own.bars;
    Ok(match place.span {
        None => start..end,
        Some(span) => match span.edge {
            Edge::Start => start..end.min(start.saturating_add(span.bars.into())),
            Edge::End => start.max(end.saturating_sub(span.bars.into()))..end,
        },
    })
}

/// The full song in pieces. `rules` has the top rule first, and the top one that fits plays.
pub fn plan<'a>(
    rules: impl IntoIterator<Item = (u32, &'a Where)> + Clone,
    song: &Song,
) -> Vec<Piece> {
    let mut pieces: Vec<Piece> = Vec::new();
    for (part, phase) in song.parts.iter().enumerate() {
        let here: Vec<(u32, Range<u32>)> = (rules.clone().into_iter())
            .filter_map(|(id, place)| Some((id, fits_in(place, song, part).ok()?)))
            .collect();
        let mut cuts: BTreeSet<u32> = [phase.bars.start, phase.bars.end].into();
        cuts.extend(here.iter().flat_map(|(_, bars)| [bars.start, bars.end]));
        for (&start, &end) in cuts.iter().zip(cuts.iter().skip(1)) {
            let mut fit = (here.iter()).filter(|(_, bars)| bars.contains(&start));
            let rule = fit.next().map(|(id, _)| *id);
            let under = fit.map(|(id, _)| *id);
            match pieces.last_mut() {
                Some(last) if last.part == part && last.rule == rule => {
                    last.bars.end = end;
                    for id in under {
                        if !last.under.contains(&id) {
                            last.under.push(id);
                        }
                    }
                }
                _ => pieces.push(Piece {
                    bars: start..end,
                    part,
                    rule,
                    under: under.collect(),
                }),
            }
        }
    }
    pieces
}

pub fn piece_at(pieces: &[Piece], bar: u32) -> Option<&Piece> {
    pieces.iter().find(|piece| piece.bars.contains(&bar))
}

/// The next piece after `bar` with another rule than now.
pub fn next(pieces: &[Piece], bar: u32) -> Option<&Piece> {
    let now = piece_at(pieces, bar).and_then(|piece| piece.rule);
    (pieces.iter())
        .find(|piece| piece.bars.start > bar && piece.rule.is_some() && piece.rule != now)
}

/// What the rule `id` with the place `place` does at `bar` of `song`, whose pieces are `pieces`. `None` when
/// the song has no phase there.
pub fn explain(
    (id, place): (u32, &Where),
    pieces: &[Piece],
    song: &Song,
    bar: u32,
) -> Option<Explained> {
    let now = piece_at(pieces, bar)?;
    if now.rule == Some(id) {
        return Some(Explained::Plays);
    }
    let later = (pieces.iter()).find(|piece| piece.bars.start > bar && piece.rule == Some(id));
    let is_under = now.under.contains(&id);
    if let Some(by) = now.rule.filter(|_| is_under) {
        return Some(Explained::Under { by });
    }
    if let Some(later) = later {
        let bars = later.bars.start - bar;
        return Some(Explained::Later { bars });
    }
    if (0..song.parts.len()).all(|part| fits_in(place, song, part).is_err()) {
        return Some(Explained::NotInSong);
    }
    Some(match fits_in(place, song, now.part) {
        Err(why) => Explained::Not(why),
        Ok(bars) if bars.end <= bar => Explained::BarsOver,
        Ok(_) => Explained::NotAgain,
    })
}
