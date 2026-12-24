//! The show of a song through the public API of the crate (SONG-SHOW-PLAYS): which cue stacks
//! sound at a place of the song, from its phases and from what the show file and This song have
//! for them.

use engine_core::*;
use looks::*;
use rig::{Patch, Whole};
use std::num::NonZeroU16;
use std::ops::Range;
use std::time::Duration;

const SONG: [u8; 32] = [7; 32];

/// The phases of the song, each with its bars, counted from 0. The song is 60 s long, and a beat
/// of it is 500 ms, so a bar is 2 s.
const PHASES: [(PhaseLabel, Range<usize>); 5] = [
    (PhaseLabel::Intro, 0..5),
    (PhaseLabel::Drop, 5..10),
    (PhaseLabel::Breakdown, 10..11),
    (PhaseLabel::Drop, 11..15),
    (PhaseLabel::Outro, 15..30),
];

const EACH_DROP: SongScope = SongScope::Each {
    label: PhaseLabel::Drop,
};
const SECOND_DROP: SongScope = SongScope::One {
    label: PhaseLabel::Drop,
    number: 2,
};

/// The cue stacks of the show. Each cue holds for 1 s, or for 1 beat, and has no Fade in.
/// 2 cues, in a loop.
const LOOP: u16 = 1;
/// 3 cues in a loop, and a Fade out of 2 s.
const FADES: u16 = 2;
/// 2 cues in the order One time, and a Fade out of 2 s.
const ONCE: u16 = 3;
/// 2 cues in the order One time, in beats.
const ONCE_BEATS: u16 = 4;
/// 1 cue with a Hold of 0 in the order One time: its pass has no length.
const NO_LENGTH: u16 = 5;
/// 3 cues in the order Random, and a Fade out of 2 s.
const RANDOM: u16 = 6;
/// 2 cues with cue timing: Go starts Cue 2.
const BY_GO: u16 = 7;
/// 2 cues in a loop, in beats, and a Fade out of 2 s.
const BEATS: u16 = 8;

/// The song on another beat grid: bar 1 starts at `bar_1` ms, and a bar lasts `bar` ms. The first
/// phase starts with the song, and the last one ends with it.
fn song_of(bar_1: u64, bar: u64, phases: &[(PhaseLabel, Range<usize>)]) -> PhaseMap {
    let last = phases.last().map_or(0, |(_, bars)| bars.end) as u64;
    let bars: Vec<Duration> = [0]
        .into_iter()
        .chain((1..last).map(|at| bar_1 + at * bar))
        .chain([60_000])
        .map(Duration::from_millis)
        .collect();
    PhaseMap {
        phases: (phases.iter())
            .map(|(label, Range { start, end })| (*label, bars[*start]..bars[*end]))
            .collect(),
        beat: Duration::from_millis(bar / 4),
        bars,
    }
}

fn seconds(count: u16) -> Real {
    Real::of(u16::MAX, count).unwrap_or_default()
}

fn red(hold: Real) -> Cue {
    Cue::new(&[CueEntry {
        light: 1,
        count: 3,
        values: CueValues {
            colour: Some(CueColour {
                red: Real::of(u16::MAX, 100).unwrap(),
                green: Real::default(),
                blue: Real::default(),
            }),
            ..CueValues::default()
        },
    }])
    .unwrap()
    .with_hold(hold)
}

fn patch() -> Patch {
    Patch::new(
        Universes::new(1).unwrap(),
        Lights::new(32).unwrap(),
        Whole(|_| NonZeroU16::MIN),
    )
    .update(
        PatchCommand::PatchStrip {
            name: Text::new("strip").unwrap(),
            pixels: Pixels::try_from(3).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        },
        &[],
    )
    .unwrap()
    .0
    .unwrap()
}

fn stacks(patch: &Patch) -> Looks {
    let looks = [
        (LOOP, 2, 1),
        (FADES, 3, 1),
        (ONCE, 2, 1),
        (ONCE_BEATS, 2, 1),
        (NO_LENGTH, 1, 0),
        (RANDOM, 3, 1),
        (BY_GO, 2, 1),
        (BEATS, 2, 1),
    ]
    .into_iter()
    .fold(Looks::new(), |looks, (look, cues, hold)| {
        let first = looks
            .put(
                SavedLook {
                    look,
                    name: Text::new("stack").unwrap(),
                    definition: Definition::Cue(red(seconds(hold))),
                },
                patch,
            )
            .unwrap();
        (1..cues).fold(first, |looks, _| {
            looks.record_cue(look, red(seconds(hold)), patch).unwrap()
        })
    });
    let looks = [
        (ONCE, ChaseOrder::OneTime),
        (ONCE_BEATS, ChaseOrder::OneTime),
        (NO_LENGTH, ChaseOrder::OneTime),
        (RANDOM, ChaseOrder::Random),
    ]
    .into_iter()
    .fold(looks, |looks, (look, order)| {
        looks.with_chase_order(look, order, patch).unwrap()
    });
    let looks = [FADES, ONCE, RANDOM, BEATS]
        .into_iter()
        .fold(looks, |looks, look| {
            looks.with_fade_out(look, seconds(2), patch).unwrap()
        });
    [ONCE_BEATS, BEATS]
        .into_iter()
        .fold(looks, |looks, look| {
            looks.with_time_unit(look, TimeUnit::Beats, patch).unwrap()
        })
        .with_timing(BY_GO, StackTiming::Cue, patch)
        .unwrap()
}

/// What sounds at `at` ms of the song, from the lowest to the highest: the level, the cue stack
/// and its cue, its own time, and how far its Fade out is. The cues of the song are no cue stack.
fn heard(show: &looks::Plan, at: u64) -> Vec<String> {
    let mut places = Vec::new();
    let heard = show
        .sounding(Since::from(Duration::from_millis(at)))
        .map(|sounding| {
            let part = sounding.part.expect("a part of the show of the song");
            places.push((part.level, part.place));
            let cue = sounding
                .plan
                .shown_cue(CueSteps::default(), Some(sounding.since))
                .map_or(String::new(), |(look, cue)| format!(" {look}.{}", cue + 1));
            // In its Fade out a part holds the time just before its end, so its last cue stays.
            // How long before is not a rule, so this time is rounded up to 10 ms.
            let step = if sounding.fade_out.is_some() { 10 } else { 1 };
            let since = (sounding.since.of(TimeUnit::Seconds).as_millis()).next_multiple_of(step);
            let fade_out = sounding.fade_out.map_or(String::new(), |fade| {
                format!(
                    " out {} of {}",
                    fade.elapsed.as_millis(),
                    fade.time.as_millis()
                )
            });
            format!("{:?}{cue} at {since}{fade_out}", part.level)
        })
        .collect();
    assert!(
        places.is_sorted_by(|a, b| a < b),
        "at {at} ms: a later part wins, so each part has a higher place: {places:?}"
    );
    heard
}

/// The cue stacks and the hit of a phase label in the show file.
type ShowFile<'a> = (PhaseLabel, &'a [u16], &'a [u16]);
/// The cue stacks of This song for a scope, its hit, and whether it plays Instead of the show file.
type ThisSong<'a> = (SongScope, &'a [u16], Option<&'a [u16]>, bool);

struct Case<'a> {
    name: &'a str,
    show_file: &'a [ShowFile<'a>],
    this_song: &'a [ThisSong<'a>],
    /// What sounds at each place of the song, in ms.
    at: &'a [(u64, &'a [&'a str])],
}

#[test]
fn a_place_of_the_song_gives_the_cue_stacks_of_its_phase_at_their_own_time() {
    use PhaseLabel::{Breakdown, Drop};
    let patch = patch();
    let looks = stacks(&patch);
    // A phase starts on a beat, but the song data rounds its start to 1 ms. With the second beat
    // length, the 20 beats of the first Drop end 0.4 ms before the Breakdown starts.
    let maps = [500_000, 499_980].map(|beat| PhaseMap {
        beat: Duration::from_micros(beat),
        ..song_of(0, 2000, &PHASES)
    });
    for case in [
        Case {
            name: "a cue stack starts with each phase of its label",
            show_file: &[(Drop, &[LOOP], &[])],
            this_song: &[],
            at: &[
                (9_999, &[]),
                (10_000, &["ShowFile 1.1 at 0"]),
                (11_500, &["ShowFile 1.2 at 1500"]),
                (20_000, &[]),
                (23_500, &["ShowFile 1.2 at 1500"]),
                (30_000, &[]),
            ],
        },
        Case {
            name: "a cue stack in neighbour phases plays on, but not from one level to another",
            show_file: &[(Drop, &[LOOP], &[]), (Breakdown, &[LOOP], &[])],
            this_song: &[(SECOND_DROP, &[LOOP], None, false)],
            at: &[
                (21_500, &["ShowFile 1.2 at 11500"]),
                (22_500, &["ShowFile 1.1 at 12500", "OnePhase 1.1 at 500"]),
            ],
        },
        Case {
            name: "the order in the list of a phase",
            show_file: &[(Drop, &[BY_GO, LOOP], &[])],
            this_song: &[],
            at: &[(11_500, &["ShowFile 7.1 at 1500", "ShowFile 1.2 at 1500"])],
        },
        Case {
            name: "a Fade out after the phase, below the cue stack that starts there",
            show_file: &[(Drop, &[FADES], &[]), (Breakdown, &[LOOP], &[])],
            this_song: &[],
            at: &[
                (
                    21_500,
                    &[
                        "ShowFile 2.1 at 10000 out 1500 of 2000",
                        "ShowFile 1.2 at 1500",
                    ],
                ),
                (22_000, &["ShowFile 2.1 at 0"]),
            ],
        },
        Case {
            name: "One time ends after its pass, with its Fade out",
            show_file: &[(Drop, &[ONCE], &[])],
            this_song: &[],
            at: &[
                (11_500, &["ShowFile 3.2 at 1500"]),
                (12_500, &["ShowFile 3.2 at 2000 out 500 of 2000"]),
                (14_000, &[]),
            ],
        },
        Case {
            name: "beats have the length of a beat of the song",
            show_file: &[(Drop, &[ONCE_BEATS, BEATS], &[])],
            this_song: &[],
            at: &[
                (10_600, &["ShowFile 4.2 at 600", "ShowFile 8.2 at 600"]),
                (11_000, &["ShowFile 8.1 at 1000"]),
                (20_500, &["ShowFile 8.2 at 10000 out 500 of 2000"]),
            ],
        },
        Case {
            name: "a pass with no length lasts 1 bar",
            show_file: &[(Drop, &[NO_LENGTH], &[])],
            this_song: &[],
            at: &[(11_999, &["ShowFile 5.1 at 1999"]), (12_000, &[])],
        },
        Case {
            name: "a hit plays each cue one time in any order and timing, and goes past its phase",
            show_file: &[(Drop, &[LOOP], &[BY_GO]), (Breakdown, &[], &[RANDOM])],
            this_song: &[],
            at: &[
                (11_500, &["ShowFile 1.2 at 1500", "Hit 7.2 at 1500"]),
                (12_000, &["ShowFile 1.1 at 2000"]),
                (20_500, &["Hit 6.1 at 500"]),
                (21_500, &["Hit 6.2 at 1500"]),
                (
                    22_500,
                    &["ShowFile 1.1 at 500", "Hit 6.3 at 2500", "Hit 7.1 at 500"],
                ),
                (
                    24_500,
                    &["ShowFile 1.1 at 2500", "Hit 6.3 at 3000 out 1500 of 2000"],
                ),
            ],
        },
        Case {
            name: "This song adds to the show file, from the full song to one phase",
            show_file: &[(Drop, &[BY_GO], &[])],
            this_song: &[
                (SongScope::Whole, &[FADES], None, false),
                (EACH_DROP, &[LOOP], None, false),
                (SECOND_DROP, &[BEATS], None, false),
            ],
            at: &[
                (1_000, &["WholeSong 2.2 at 1000"]),
                (
                    11_500,
                    &[
                        "ShowFile 7.1 at 1500",
                        "WholeSong 2.3 at 11500",
                        "EachPhase 1.2 at 1500",
                    ],
                ),
                (
                    22_600,
                    &[
                        "ShowFile 7.1 at 600",
                        "WholeSong 2.2 at 22600",
                        "EachPhase 1.1 at 600",
                        "OnePhase 8.2 at 600",
                    ],
                ),
            ],
        },
        Case {
            name: "Instead of the show file takes its cue stacks away and keeps its hit",
            show_file: &[(Drop, &[BY_GO], &[ONCE])],
            this_song: &[(SECOND_DROP, &[LOOP], None, true)],
            at: &[
                (11_500, &["ShowFile 7.1 at 1500", "Hit 3.2 at 1500"]),
                (23_500, &["OnePhase 1.2 at 1500", "Hit 3.2 at 1500"]),
            ],
        },
        Case {
            name: "the hit of the narrowest scope that has one, also when it is no hit",
            show_file: &[(Drop, &[], &[ONCE])],
            this_song: &[
                (EACH_DROP, &[], Some(&[NO_LENGTH]), false),
                (SECOND_DROP, &[], Some(&[]), false),
            ],
            at: &[(11_500, &["Hit 5.1 at 1500"]), (23_500, &[])],
        },
    ] {
        let looks = looks
            .with_phases(
                case.show_file.iter().map(|&(label, cue_stacks, hit)| {
                    let stacks = PhaseStacks {
                        cue_stacks: cue_stacks.into(),
                        hit: hit.into(),
                    };
                    (label, stacks)
                }),
                &patch,
            )
            .unwrap();
        let song = |cues| SongShow {
            cues,
            stacks: (case.this_song.iter())
                .map(|&(scope, cue_stacks, hit, instead)| {
                    let stacks = SongStacks {
                        cue_stacks: cue_stacks.into(),
                        hit: hit.map(Into::into),
                        instead,
                    };
                    (scope, stacks)
                })
                .collect(),
            ..SongShow::default()
        };
        let own = looks
            .with_song_shows([(SONG, song(Vec::new()))], &patch)
            .unwrap();
        for phases in &maps {
            let show = own.song_show(&SONG, Some(phases));
            for (at, expected) in case.at {
                let beat = phases.beat;
                assert_eq!(
                    heard(&show, *at),
                    *expected,
                    "{} at {at} ms, {beat:?}",
                    case.name
                );
            }
        }

        // The cues of the song win over each cue stack. With no phases, a song has only its cues.
        let cue = SongCue {
            time: 5_000,
            cue: red(seconds(1)),
        };
        let with_cues = looks
            .with_song_shows([(SONG, song(vec![cue]))], &patch)
            .unwrap();
        let show = with_cues.song_show(&SONG, Some(&maps[0]));
        let alone = with_cues.song_show(&SONG, None);
        for (at, expected) in case.at {
            let cues = format!("Cues at {at}");
            let below = expected.iter().map(ToString::to_string);
            let expected: Vec<String> = below.chain([cues.clone()]).collect();
            assert_eq!(heard(&show, *at), expected, "{} at {at} ms", case.name);
            assert_eq!(heard(&alone, *at), [cues], "{} with no phases", case.name);
        }
    }
}

/// The phases of the song with the corrections of the operator, each with its time in seconds. A
/// phase of the data has its place in the data too, and a correction has none.
fn corrected(looks: &Looks, data: &PhaseMap) -> String {
    let phases: Vec<String> = (looks.phases_of(&SONG, data).iter())
        .map(|CorrectedPhase { label, time, of }| {
            let of = of.map_or(String::new(), |place| format!(" of {place}"));
            let [start, end] = [time.start, time.end].map(|at| at.as_secs_f64());
            format!("{label:?} {start}-{end}{of}")
        })
        .collect();
    phases.join(", ")
}

/// The changes that the operator makes with the song `on`, and the phases that the song has then
/// with the data `read`, or the refusal of the last change.
struct Correct<'a> {
    name: &'a str,
    on: &'a PhaseMap,
    changes: &'a [PhaseChange],
    read: &'a PhaseMap,
    phases: Result<&'a str, Refusal>,
}

#[test]
fn a_correction_of_the_operator_wins_in_its_range() {
    use PhaseChange::{Back, Delete, Move, Put};
    use PhaseLabel::{Breakdown, Buildup, Drop, Intro, Outro};
    const DATA: &str =
        "Intro 0-10 of 0, Drop 10-20 of 1, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4";
    const LATER: &str =
        "Intro 0-12, Drop 12-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4";
    let patch = patch();
    let looks = stacks(&patch);
    let song = &song_of(0, 2000, &PHASES);
    let gap = &song_of(0, 2000, &[(Intro, 0..5), (Drop, 7..10), (Outro, 10..30)]);
    let one = &song_of(0, 2000, &[(Drop, 0..30)]);
    let long_drop = &song_of(0, 2000, &[(Intro, 0..5), (Drop, 5..15), (Outro, 15..30)]);
    let half = &song_of(
        0,
        4000,
        &[
            (Intro, 0..2),
            (Drop, 2..5),
            (Breakdown, 5..6),
            (Outro, 6..15),
        ],
    );
    let beat_later = &song_of(500, 2000, &PHASES);
    let refused = Err(Refusal::NotACommand);
    // The data stays the same, except where a case says it.
    let same = |name, on, changes, phases| Correct {
        name,
        on,
        changes,
        read: on,
        phases,
    };
    for case in [
        same("no correction", song, &[], Ok(DATA)),
        same(
            "a border later",
            song,
            &[Move { from: 5, to: 6 }],
            Ok(LATER),
        ),
        same(
            "a border earlier",
            song,
            &[Move { from: 5, to: 4 }],
            Ok("Intro 0-8, Drop 8-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4"),
        ),
        same(
            "a border that moved goes back by 2 of its 3 bars",
            song,
            &[Move { from: 5, to: 8 }, Move { from: 8, to: 6 }],
            Ok(LATER),
        ),
        same(
            "the phase after the border keeps 1 bar",
            song,
            &[Move {
                from: 5,
                to: u32::MAX,
            }],
            Ok("Intro 0-18, Drop 18-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4"),
        ),
        same(
            "the phase before the border keeps 1 bar",
            song,
            &[Move { from: 5, to: 0 }],
            Ok("Intro 0-2, Drop 2-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4"),
        ),
        same(
            "the last phase keeps the end of the song",
            song,
            &[Move { from: 15, to: 16 }],
            Ok("Intro 0-10 of 0, Drop 10-20 of 1, Breakdown 20-22 of 2, Drop 22-32, Outro 32-60"),
        ),
        same(
            "the phase before takes the bars with no phase",
            gap,
            &[Move { from: 7, to: 8 }],
            Ok("Intro 0-16, Drop 16-20, Outro 20-60 of 2"),
        ),
        same(
            "a new phase inside a phase goes to the end of it",
            song,
            &[Put {
                at: 7,
                label: Breakdown,
            }],
            Ok(
                "Intro 0-10 of 0, Drop 10-14, Breakdown 14-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4",
            ),
        ),
        same(
            "a new phase in bars with no phase goes to the next phase",
            gap,
            &[Put {
                at: 6,
                label: Buildup,
            }],
            Ok("Intro 0-10 of 0, Buildup 12-14, Drop 14-20 of 1, Outro 20-60 of 2"),
        ),
        same(
            "Accept keeps the label and the time",
            song,
            &[Put { at: 5, label: Drop }],
            Ok(
                "Intro 0-10 of 0, Drop 10-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4",
            ),
        ),
        same(
            "a phase gets another label",
            song,
            &[Put {
                at: 0,
                label: Buildup,
            }],
            Ok(
                "Buildup 0-10, Drop 10-20 of 1, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4",
            ),
        ),
        same(
            "the phase before goes on over a deleted phase",
            song,
            &[Delete { at: 5 }],
            Ok("Intro 0-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4"),
        ),
        same(
            "the next phase takes the time of the deleted first phase",
            song,
            &[Delete { at: 0 }],
            Ok("Drop 0-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4"),
        ),
        same(
            "Back to analysis of a phase that starts later",
            song,
            &[Move { from: 5, to: 6 }, Back { at: 6 }],
            Ok(
                "Intro 0-10, Drop 10-20 of 1, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4",
            ),
        ),
        same(
            "Back to analysis of the phase before a border that moved later",
            song,
            &[Move { from: 5, to: 6 }, Back { at: 0 }],
            Ok(DATA),
        ),
        same(
            "Back to analysis of a phase that starts earlier",
            song,
            &[Move { from: 5, to: 4 }, Back { at: 4 }],
            Ok(DATA),
        ),
        same(
            "Back to analysis of a new phase",
            song,
            &[
                Put {
                    at: 7,
                    label: Breakdown,
                },
                Back { at: 7 },
            ],
            Ok(DATA),
        ),
        same(
            "Back to analysis over a deleted phase",
            song,
            &[Delete { at: 5 }, Back { at: 0 }],
            Ok(DATA),
        ),
        Correct {
            name: "a correction inside a phase of new data",
            on: song,
            changes: &[Put {
                at: 10,
                label: Buildup,
            }],
            read: long_drop,
            phases: Ok(
                "Intro 0-10 of 0, Drop 10-20 of 1, Buildup 20-22, Drop 22-30 of 1, Outro 30-60 of 2",
            ),
        },
        Correct {
            name: "half the bars: a border between 2 bars goes to the later one",
            on: song,
            changes: &[Move { from: 5, to: 7 }],
            read: half,
            phases: Ok("Intro 0-16, Drop 16-20, Breakdown 20-24 of 2, Outro 24-60 of 3"),
        },
        Correct {
            name: "half the bars: a correction with no bar left goes",
            on: song,
            changes: &[Put {
                at: 12,
                label: Buildup,
            }],
            read: half,
            phases: Ok(
                "Intro 0-8 of 0, Drop 8-20 of 1, Breakdown 20-24 of 2, Buildup 24-32, Outro 32-60 of 3",
            ),
        },
        Correct {
            name: "a grid that is 1 beat later",
            on: song,
            changes: &[Move { from: 5, to: 6 }],
            read: beat_later,
            phases: Ok(
                "Intro 0-12.5, Drop 12.5-20.5, Breakdown 20.5-22.5 of 2, Drop 22.5-30.5 of 3, Outro 30.5-60 of 4",
            ),
        },
        same(
            "no border at the bar",
            song,
            &[Move { from: 6, to: 7 }],
            refused,
        ),
        same(
            "no border before the first phase",
            song,
            &[Move { from: 0, to: 1 }],
            refused,
        ),
        same(
            "no phase starts at the bar to delete",
            song,
            &[Delete { at: 6 }],
            refused,
        ),
        same(
            "no phase starts at the bar to give back",
            song,
            &[Back { at: 6 }],
            refused,
        ),
        same(
            "no bar after the end of the song",
            song,
            &[Put {
                at: 30,
                label: Drop,
            }],
            refused,
        ),
        same("the only phase stays", one, &[Delete { at: 0 }], refused),
    ] {
        let edited = case
            .changes
            .iter()
            .try_fold(looks.clone(), |looks, change| {
                looks.with_phase_change(&SONG, case.on, *change)
            });
        assert_eq!(
            edited.map(|looks| corrected(&looks, case.read)),
            case.phases.map(ToString::to_string),
            "{}",
            case.name
        );
    }

    // The show of the song plays the corrected phases: each cue stack starts with its phase, and
    // This phase only counts the phases that are there.
    let drops = PhaseStacks {
        cue_stacks: vec![LOOP],
        hit: Vec::new(),
    };
    let own = SongShow {
        stacks: [(
            SECOND_DROP,
            SongStacks {
                cue_stacks: vec![BY_GO],
                ..SongStacks::default()
            },
        )]
        .into(),
        ..SongShow::default()
    };
    let show = looks
        .with_phases([(Drop, drops)], &patch)
        .unwrap()
        .with_song_shows([(SONG, own)], &patch)
        .unwrap();
    for (change, at, before, after) in [
        (
            Move { from: 5, to: 6 },
            13_500,
            vec!["ShowFile 1.2 at 3500"],
            vec!["ShowFile 1.2 at 1500"],
        ),
        (
            Move { from: 5, to: 6 },
            11_500,
            vec!["ShowFile 1.2 at 1500"],
            vec![],
        ),
        (
            Delete { at: 5 },
            23_500,
            vec!["ShowFile 1.2 at 1500", "OnePhase 7.1 at 1500"],
            vec!["ShowFile 1.2 at 1500"],
        ),
    ] {
        let edited = show.with_phase_change(&SONG, song, change).unwrap();
        for (looks, expected) in [(&show, before), (&edited, after)] {
            let plays = looks.song_show(&SONG, Some(song));
            assert_eq!(heard(&plays, at), expected, "{change:?} at {at} ms");
        }
    }
}
