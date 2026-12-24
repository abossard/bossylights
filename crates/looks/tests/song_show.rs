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

/// The phases of the song, each with its time in seconds. The song is 60 s long, and a beat of
/// it is 500 ms, so a bar is 2 s.
const PHASES: [(PhaseLabel, Range<u64>); 5] = [
    (PhaseLabel::Intro, 0..10),
    (PhaseLabel::Drop, 10..20),
    (PhaseLabel::Breakdown, 20..22),
    (PhaseLabel::Drop, 22..30),
    (PhaseLabel::Outro, 30..60),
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
        phases: PHASES
            .iter()
            .map(|(label, Range { start, end })| {
                (
                    *label,
                    Duration::from_secs(*start)..Duration::from_secs(*end),
                )
            })
            .collect(),
        beat: Duration::from_micros(beat),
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
