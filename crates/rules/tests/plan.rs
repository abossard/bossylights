//! Where a rule plays in 1 song: Intro 0-8, Buildup 8-16, Drop 16-32, Breakdown 32-40, Buildup 40-48,
//! Drop 48-64, Outro 64-72, with 128 BPM.

use engine_core::PhaseLabel::{self, Breakdown, Buildup, Drop, Intro, Outro};
use rules::{BpmLimits, Edge, Nth, Part, Song, Span, Step, Where, place_for, plan};

fn song() -> Song {
    let phases = [
        (Intro, 0..8),
        (Buildup, 8..16),
        (Drop, 16..32),
        (Breakdown, 32..40),
        (Buildup, 40..48),
        (Drop, 48..64),
        (Outro, 64..72),
    ];
    Song {
        tempo: Some(128_000),
        parts: (phases.into_iter())
            .map(|(is, bars)| Part { is: Some(is), bars })
            .collect(),
    }
}

const fn is(label: PhaseLabel) -> Step {
    Step {
        is: Some(label),
        not: false,
    }
}

const ANY: Step = Step {
    is: None,
    not: false,
};

const fn no(label: PhaseLabel) -> Step {
    Step {
        is: Some(label),
        not: true,
    }
}

fn place(path: &[Step], at: u16) -> Where {
    Where {
        path: path.into(),
        at,
        span: None,
        nth: None,
        bpm: None,
    }
}

fn bars(edge: Edge, bars: u16, place: Where) -> Where {
    Where {
        span: Some(Span { edge, bars }),
        ..place
    }
}

fn nth(nth: Nth, place: Where) -> Where {
    Where {
        nth: Some(nth),
        ..place
    }
}

fn bpm(least: Option<u16>, most: Option<u16>, place: Where) -> Where {
    Where {
        bpm: Some(BpmLimits { least, most }),
        ..place
    }
}

/// The bars in which each rule of `rules` plays, with its place in the list.
fn plays(rules: &[Where], song: &Song) -> Vec<(u32, u32, u32)> {
    let pieces = plan((0..).zip(rules), song);
    (pieces.iter())
        .filter_map(|piece| Some((piece.rule?, piece.bars.start, piece.bars.end)))
        .collect()
}

#[test]
fn each_kind_of_rule_plays_in_its_bars() {
    let drop = || place(&[is(Drop)], 0);
    let cases = [
        ("a phase", drop(), vec![(16, 32), (48, 64)]),
        (
            "the first bars",
            bars(Edge::Start, 2, drop()),
            vec![(16, 18), (48, 50)],
        ),
        (
            "the last bars before a phase",
            bars(Edge::End, 4, place(&[ANY, is(Drop)], 0)),
            vec![(12, 16), (44, 48)],
        ),
        (
            "more bars than the phase has",
            bars(Edge::End, 99, drop()),
            vec![(16, 32), (48, 64)],
        ),
        (
            "a path of 3 phases",
            place(&[is(Drop), is(Breakdown), is(Buildup)], 2),
            vec![(40, 48)],
        ),
        (
            "not after a phase",
            place(&[no(Breakdown), is(Buildup)], 1),
            vec![(8, 16)],
        ),
        (
            "not before a phase, also at the end of the song",
            place(&[is(Outro), no(Drop)], 0),
            vec![(64, 72)],
        ),
        (
            "each phase but 1 kind",
            place(&[no(Drop)], 0),
            vec![(0, 8), (8, 16), (32, 40), (40, 48), (64, 72)],
        ),
        (
            "the second one",
            nth(Nth::Number(2), drop()),
            vec![(48, 64)],
        ),
        (
            "the last one",
            nth(Nth::Last, place(&[is(Buildup)], 0)),
            vec![(40, 48)],
        ),
        (
            "a tempo",
            bpm(Some(120), Some(128), drop()),
            vec![(16, 32), (48, 64)],
        ),
        ("another tempo", bpm(Some(130), None, drop()), vec![]),
    ];
    for (name, rule, expected) in cases {
        let plays: Vec<_> = (plays(&[rule], &song()).into_iter())
            .map(|(_, start, end)| (start, end))
            .collect();
        assert_eq!(plays, expected, "{name}");
    }
}

#[test]
fn the_top_rule_wins_and_a_new_rule_goes_below_those_with_fewer_bars() {
    let drop = place(&[is(Drop)], 0);
    let hit = bars(Edge::Start, 2, drop.clone());
    assert_eq!(place_for([&hit], &drop), 1);
    assert_eq!(place_for([&drop], &hit), 0);
    let wins = [(0, 16, 18), (1, 18, 32), (0, 48, 50), (1, 50, 64)];
    assert_eq!(plays(&[hit.clone(), drop.clone()], &song()), wins);
    let hidden = [(0, 16, 32), (0, 48, 64)];
    assert_eq!(plays(&[drop, hit], &song()), hidden);
}

#[test]
fn a_song_with_no_known_phase_plays_only_the_rules_for_any_phase() {
    let song = Song {
        tempo: None,
        parts: vec![Part {
            is: None,
            bars: 0..100,
        }],
    };
    let rules = [is(Drop), no(Drop), ANY].map(|step| place(&[step], 0));
    assert_eq!(plays(&rules, &song), [(2, 0, 100)]);
}
