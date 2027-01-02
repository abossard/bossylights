//! The show of a song through the public API of the crate (SONG-SHOW-PLAYS): which cue stacks
//! sound at a place of the song, from its phases and from what the show file and This song have
//! for them.

mod common;

use common::{Edits, set, set_timing};
use cue_stacks::*;
use engine_core::*;
use rig::Patch;
use serde_json::json;
use std::ops::Range;
use std::slice;
use std::sync::Arc;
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
        saved: Vec::new(),
    }
}

fn seconds(count: u16) -> Real {
    Real::of(u16::MAX, count).unwrap_or_default()
}

fn red(hold: Real) -> Cue {
    Cue::new([CueEntry {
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
    .with_hold(hold)
}

fn patch() -> Patch {
    Patch::new(Universes::new(1).unwrap(), Lights::new(32).unwrap())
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

/// [`patch`] with the group Heads, which has the strip, and the colour palette Red.
fn lit_patch() -> Patch {
    let strip = [Member::Fixture { fixture: 1 }];
    [
        PatchCommand::SetGroup {
            name: Text::new("Heads").unwrap(),
            members: Members::new(&strip),
        },
        PatchCommand::SetColourPalette {
            name: Text::new("Red").unwrap(),
            colour: Rgb {
                red: u16::MAX,
                green: 0,
                blue: 0,
            },
        },
    ]
    .into_iter()
    .fold(patch(), |patch, command| {
        patch.update(command, &[]).unwrap().0.unwrap()
    })
}

fn on_heads() -> Target {
    let group = Text::new("Heads").unwrap();
    Target::Group { group }
}

/// A cue stack with the Strobe FX, which only 1 test adds.
const STROBE: u16 = 9;

fn stacks(patch: &Patch) -> Show {
    let saved = [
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
    .fold(Show::new(), |saved, (stack, cues, hold)| {
        let first = saved
            .put(
                SavedCue {
                    stack,
                    name: Text::new("stack").unwrap(),
                    cue: red(seconds(hold)),
                    groups: Vec::new(),
                    shows: Default::default(),
                },
                patch,
            )
            .unwrap();
        (1..cues).fold(first, |saved, _| {
            saved.record_cue(stack, red(seconds(hold)), patch).unwrap()
        })
    });
    let saved = [
        (ONCE, ChaseOrder::OneTime),
        (ONCE_BEATS, ChaseOrder::OneTime),
        (NO_LENGTH, ChaseOrder::OneTime),
        (RANDOM, ChaseOrder::Random),
    ]
    .into_iter()
    .fold(saved, |saved, (stack, order)| {
        set(&saved, stack, json!({"order": order}), patch).unwrap()
    });
    let saved = [FADES, ONCE, RANDOM, BEATS]
        .into_iter()
        .fold(saved, |saved, stack| {
            set(&saved, stack, json!({"fade_out": 2}), patch).unwrap()
        });
    let saved = [ONCE_BEATS, BEATS].into_iter().fold(saved, |saved, stack| {
        set(&saved, stack, json!({"unit": "Beats"}), patch).unwrap()
    });
    set_timing(&saved, BY_GO, StackTiming::Cue, patch).unwrap()
}

/// What the hand did with a thing of the take: the song time in ms, the thing, and the level that it
/// gave it, or `None` for a stop at once.
type ByHand = (u64, Held, Option<u8>);

/// The hand after each thing of `did` up to the song time `at` in ms.
fn hands_at(at: u64, did: &[ByHand]) -> Hands {
    let (mut raw, mut grabs) = (RawHolds::default(), Grabs::new(0));
    let mut go_on = |state, command| update(state, &mut raw, &mut grabs, command);
    let play = EngineCommand::Transport(Transport::Play);
    let mut state = go_on(State::new(Priority::RealTime), play);
    for &(when, thing, level) in did.iter().filter(|(when, ..)| *when <= at) {
        let now = Duration::from_millis(when);
        state = go_on(state, EngineCommand::Tick { now });
        state.hand_takes(&[(thing, level)]);
    }
    state.hands().clone()
}

/// As [`heard_with`], with nothing in the hand.
fn heard(show: &cue_stacks::Plan, at: u64) -> Vec<String> {
    heard_with(show, at, &Hands::NONE)
}

/// What sounds at `at` ms of the song, from the lowest to the highest, while the hand has what
/// `hands` say: the level, the cue stack and its cue, its own time, the level of its fader below
/// full, whether its Fade in is over at once, and how far its Fade out is. The cues of the song are
/// no cue stack. Then each master that the take has, with its level.
fn heard_with(show: &cue_stacks::Plan, at: u64, hands: &Hands) -> Vec<String> {
    let mut places = Vec::new();
    let since = Since::from(Duration::from_millis(at));
    let heard = show
        .sounding_with(
            since,
            SongParts {
                cues: true,
                take: Some(hands),
                runs_on: Since::ZERO,
                stops: SongParts::ALL.stops,
            },
        )
        .map(|sounding| {
            let part = sounding.part.expect("a part of the show of the song");
            places.push((part.level, part.place));
            let active = (sounding.own).map_or_else(ActiveCues::default, |own| own.active);
            let level = (sounding.own.map(|own| own.level))
                .filter(|level| *level < u8::MAX)
                .map_or(String::new(), |level| format!(" level {level}"));
            let cue = sounding
                .plan
                .shown_cue(active, Some(sounding.since))
                .map_or(String::new(), |(stack, cue)| {
                    format!(" {stack}.{}", cue + 1)
                });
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
            let at_once = if sounding.at_once { " at once" } else { "" };
            format!("{:?}{cue} at {since}{level}{at_once}{fade_out}", part.level)
        })
        .collect::<Vec<String>>();
    // A pass over a take can have its cue stacks above the values of the take (RECORD-LIVE).
    let of_take = |level| matches!(level, SongLevel::Take | SongLevel::TakeValues);
    assert!(
        places.is_sorted_by(|a, b| a < b || a.0 != b.0 && of_take(a.0) && of_take(b.0)),
        "at {at} ms: a later part wins, so each part has a higher place: {places:?}"
    );
    let group = |group: &Text| (group.as_str() == "Heads").then_some(0);
    let mut masters = [None; GROUP_MASTER + 1];
    show.master_levels(since, hands, group, &mut masters);
    let named = [
        (MASTER, "Grand Master"),
        (BLACKOUT, "Blackout"),
        (GROUP_MASTER, "Group master"),
    ]
    .into_iter()
    .filter_map(|(slot, name)| Some(format!("{name} {}", masters[slot]?)));
    heard.into_iter().chain(named).collect()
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
    let saved = stacks(&patch);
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
        let saved = saved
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
        let own = saved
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

        // The cues of the song win over each cue stack. With no phases, with no song data or with
        // data that has only its bars, a song has its Full song cue stacks and its cues.
        let cue = timed(0, u32::MAX, BY_GO);
        let with_cues = saved
            .with_song_shows([(SONG, song(vec![cue]))], &patch)
            .unwrap();
        let show = with_cues.song_show(&SONG, Some(&maps[0]));
        let only_bars = song_of(0, 2000, &[]);
        let no_phases = [None, Some(&only_bars)].map(|data| with_cues.song_show(&SONG, data));
        for (at, expected) in case.at {
            let cues = format!("Cues {BY_GO}.1 at {at}");
            let below = || expected.iter().map(ToString::to_string);
            let all: Vec<String> = below().chain([cues.clone()]).collect();
            assert_eq!(heard(&show, *at), all, "{} at {at} ms", case.name);
            let whole = below().filter(|part| part.starts_with("WholeSong"));
            let whole: Vec<String> = whole.chain([cues]).collect();
            for alone in &no_phases {
                assert_eq!(heard(alone, *at), whole, "{} with no phases", case.name);
            }
        }
    }
}

/// The phases of the song with the corrections of the operator, each with its time in seconds. A
/// phase of the data has its place in the data too, and a correction has none. A correction with the
/// mark Analysis changed says so.
fn corrected(saved: &Show, data: &PhaseMap) -> String {
    let phases: Vec<String> = (saved.phases_of(&SONG, data).iter())
        .map(|phase| {
            let CorrectedPhase {
                label,
                time,
                of,
                changed,
            } = phase;
            let of = of.map_or(String::new(), |place| format!(" of {place}"));
            let changed = if *changed { " changed" } else { "" };
            let [start, end] = [time.start, time.end].map(|at| at.as_secs_f64());
            format!("{label:?} {start}-{end}{of}{changed}")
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
    let saved = stacks(&patch);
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
    // A song with bars and no phase, and a song with no bars (FIRST-PHASE).
    let no_phases = |of: &PhaseMap| PhaseMap {
        phases: Vec::new(),
        ..of.clone()
    };
    let [bars, bars_later] = &[song, beat_later].map(no_phases);
    let no_bars = &PhaseMap {
        bars: Vec::new(),
        ..bars.clone()
    };
    let by_time = &SongMaps::with_no_grid(Duration::from_secs(60)).0[0].1;
    let at_20_s = Put {
        at: 20_000,
        label: Outro,
    };
    let first = Put { at: 7, label: Drop };
    let second = Put {
        at: 10,
        label: Outro,
    };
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
        same("no edit makes no phase", bars, &[], Ok("")),
        same(
            "the first label is over the full song",
            bars,
            &[first],
            Ok("Drop 0-60"),
        ),
        same(
            "the first label at the last bar",
            bars,
            &[Put {
                at: 29,
                label: Drop,
            }],
            Ok("Drop 0-60"),
        ),
        same(
            "a second label at a later bar",
            bars,
            &[first, second],
            Ok("Drop 0-20, Outro 20-60"),
        ),
        same(
            "a second label at the first bar",
            bars,
            &[
                first,
                Put {
                    at: 0,
                    label: Outro,
                },
            ],
            Ok("Outro 0-60"),
        ),
        same(
            "a third label inside the first phase",
            bars,
            &[
                first,
                second,
                Put {
                    at: 5,
                    label: Buildup,
                },
            ],
            Ok("Drop 0-10, Buildup 10-20, Outro 20-60"),
        ),
        same(
            "the border between 2 labels",
            bars,
            &[first, second, Move { from: 10, to: 12 }],
            Ok("Drop 0-24, Outro 24-60"),
        ),
        same(
            "Delete of the second label",
            bars,
            &[first, second, Delete { at: 10 }],
            Ok("Drop 0-60"),
        ),
        same(
            "the only label stays",
            bars,
            &[first, Delete { at: 0 }],
            refused,
        ),
        same(
            "Back to analysis of the only label",
            bars,
            &[first, Back { at: 0 }],
            Ok(""),
        ),
        // The analysis has no phase there, and each bar keeps one, as with Delete.
        same(
            "Back to analysis of the second label",
            bars,
            &[first, second, Back { at: 10 }],
            Ok("Drop 0-60"),
        ),
        same(
            "Back to analysis of the first of 2 labels",
            bars,
            &[first, second, Back { at: 0 }],
            Ok("Outro 0-60"),
        ),
        same(
            "no first label after the end of the song",
            bars,
            &[Put {
                at: 30,
                label: Drop,
            }],
            refused,
        ),
        same(
            "no border with no phase",
            bars,
            &[Move { from: 5, to: 6 }],
            refused,
        ),
        same("no phase to delete", bars, &[Delete { at: 0 }], refused),
        same("no phase to give back", bars, &[Back { at: 0 }], refused),
        same(
            "no label with no bars",
            no_bars,
            &[Put { at: 0, label: Drop }],
            refused,
        ),
        same(
            "with no beat grid a second label starts at its time",
            by_time,
            &[first, at_20_s],
            Ok("Drop 0-20, Outro 20-60"),
        ),
        same(
            "with no beat grid a border goes to a time",
            by_time,
            &[
                first,
                at_20_s,
                Move {
                    from: 20_000,
                    to: 25_500,
                },
            ],
            Ok("Drop 0-25.5, Outro 25.5-60"),
        ),
        same(
            "with no beat grid each phase keeps 1 s",
            by_time,
            &[
                first,
                at_20_s,
                Move {
                    from: 20_000,
                    to: u32::MAX,
                },
            ],
            Ok("Drop 0-59, Outro 59-60"),
        ),
        same(
            "with no beat grid the phase before takes the time of a deleted phase",
            by_time,
            &[first, at_20_s, Delete { at: 20_000 }],
            Ok("Drop 0-60"),
        ),
        same(
            "with no beat grid no label after the end of the song",
            by_time,
            &[Put {
                at: 60_001,
                label: Drop,
            }],
            refused,
        ),
        Correct {
            name: "a song that gets a beat grid has its borders on the nearest bars",
            on: by_time,
            changes: &[
                first,
                Put {
                    at: 20_900,
                    label: Outro,
                },
            ],
            read: bars,
            phases: Ok("Drop 0-20, Outro 20-60"),
        },
        Correct {
            name: "2 labels on a grid that is 1 beat later",
            on: bars,
            changes: &[first, second],
            read: bars_later,
            phases: Ok("Drop 0-20.5, Outro 20.5-60"),
        },
        Correct {
            name: "an analysis that comes after the first label is below it",
            on: bars,
            changes: &[first],
            read: song,
            phases: Ok("Drop 0-60"),
        },
    ] {
        let edited = case
            .changes
            .iter()
            .try_fold(saved.clone(), |saved, change| {
                saved.with_phase_change(&SONG, case.on, *change)
            });
        assert_eq!(
            edited.map(|saved| corrected(&saved, case.read)),
            case.phases.map(ToString::to_string),
            "{}",
            case.name
        );
    }

    // The file of Bossylights has LATER, so the data of the song has it. The phases of the data stay without it: Back
    // to analysis never goes to an older Save. A draft is there only while it gives other phases.
    let correction = |start, end, label| Correction {
        start,
        end,
        label,
        changed: false,
    };
    let after_save = &PhaseMap {
        saved: vec![
            correction(0, 12_000, Intro),
            correction(12_000, 20_000, Drop),
        ],
        ..song.clone()
    };
    const LATEST: &str =
        "Intro 0-14, Drop 14-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4";
    const INTRO: &str =
        "Intro 0-10, Drop 10-20 of 1, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4";
    // The analysis in the range of each saved correction is another one now (PHASE-PROJECT).
    let marked = &PhaseMap {
        saved: (after_save.saved.iter())
            .map(|&saved| Correction {
                changed: true,
                ..saved
            })
            .collect(),
        ..song.clone()
    };
    // The file has 2 phases of a song that has none in its data (FIRST-PHASE).
    let alone = &PhaseMap {
        saved: vec![
            correction(0, 12_000, Intro),
            correction(12_000, 60_000, Drop),
        ],
        ..bars.clone()
    };
    // A part that no edit touched keeps its mark, also as a piece. A part that an edit lays has none,
    // Accept too: then only the mark differs, and that is a draft.
    const MARKED: &str = "Intro 0-12 changed, Drop 12-20 changed, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4";
    const ACCEPTED: &str =
        "Intro 0-12 changed, Drop 12-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4";
    const CUT: &str = "Intro 0-10 changed, Drop 10-20 of 1, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4";
    let cue = in_drop(1, 1_000, timed(13_000, 500, LOOP));
    let with_cue = saved
        .with_song_shows(
            [(
                SONG,
                SongShow {
                    cues: vec![cue],
                    ..SongShow::default()
                },
            )],
            &patch,
        )
        .unwrap();
    for (name, on, changes, phases, changed, starts) in [
        ("the saved list", after_save, &[][..], LATER, false, 13_000),
        (
            "an edit after a Save",
            after_save,
            &[Move { from: 6, to: 7 }][..],
            LATEST,
            true,
            15_000,
        ),
        (
            "an edit back to the saved list",
            after_save,
            &[Move { from: 6, to: 7 }, Move { from: 7, to: 6 }][..],
            LATER,
            false,
            13_000,
        ),
        (
            "Back on the Drop",
            after_save,
            &[Back { at: 6 }][..],
            INTRO,
            true,
            11_000,
        ),
        (
            "Back on each saved correction",
            after_save,
            &[Back { at: 6 }, Back { at: 0 }][..],
            DATA,
            true,
            11_000,
        ),
        (
            "a new Drop before the Drop of the cue",
            after_save,
            &[
                Put {
                    at: 4,
                    label: Buildup,
                },
                Put { at: 2, label: Drop },
            ][..],
            "Intro 0-4, Drop 4-8, Buildup 8-12, Drop 12-20, Breakdown 20-22 of 2, Drop 22-30 of 3, Outro 30-60 of 4",
            true,
            13_000,
        ),
        ("the saved marks", marked, &[][..], MARKED, false, 13_000),
        (
            "Accept of a marked Drop",
            marked,
            &[Put { at: 6, label: Drop }][..],
            ACCEPTED,
            true,
            13_000,
        ),
        (
            "Back on a marked Drop cuts the marked Intro",
            marked,
            &[Back { at: 6 }][..],
            CUT,
            true,
            11_000,
        ),
        (
            "the saved phases of a song with no phase",
            alone,
            &[][..],
            "Intro 0-12, Drop 12-60",
            false,
            13_000,
        ),
        (
            "an edit of the saved phases of a song with no phase",
            alone,
            &[Move { from: 6, to: 7 }][..],
            "Intro 0-14, Drop 14-60",
            true,
            15_000,
        ),
        (
            "Back on each saved phase of a song with no phase",
            alone,
            &[Back { at: 6 }, Back { at: 0 }][..],
            "",
            true,
            13_000,
        ),
    ] {
        let edited = changes.iter().fold(with_cue.clone(), |saved, change| {
            saved.with_phase_change(&SONG, on, *change).unwrap()
        });
        assert_eq!(corrected(&edited, on), phases, "{name}");
        assert_eq!(
            edited.corrections().next().is_some(),
            changed,
            "{name}: a change that the data does not have"
        );
        let times: Vec<u32> = (edited.song_cues(&SONG, Some(on)).into_iter())
            .map(|(_, cue)| cue.time)
            .collect();
        assert_eq!(times, [starts], "{name}: the cue of the Drop");
    }
    let first_label = saved.with_phase_change(&SONG, bars, first).unwrap();
    assert!(
        first_label.corrections().next().is_some(),
        "the first label"
    );
    // The data gets the corrections of the edit. The show of the edit and the one from before it,
    // which a step of Undo has, keep their phases.
    let edited = saved
        .with_phase_change(&SONG, song, Move { from: 5, to: 6 })
        .unwrap();
    for (show, has_own) in [(&edited, false), (&saved, true)] {
        let (was, now) = (&song.saved, &after_save.saved);
        let after = show.with_data_corrected(&SONG, was, now);
        assert_eq!(corrected(&after, after_save), corrected(show, song));
        assert_eq!(after.corrections().next().is_some(), has_own);
        let back = after.with_data_corrected(&SONG, now, was);
        assert_eq!(corrected(&back, song), corrected(show, song));
    }

    // The show of the song plays the corrected phases: each cue stack starts with its phase, and
    // the cue stacks of This phase only stay with theirs when another phase goes.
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
    let show = saved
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
            vec!["ShowFile 1.2 at 1500", "OnePhase 7.1 at 1500"],
        ),
    ] {
        let edited = show.with_phase_change(&SONG, song, change).unwrap();
        for (saved, expected) in [(&show, before), (&edited, after)] {
            let plays = saved.song_show(&SONG, Some(song));
            assert_eq!(heard(&plays, at), expected, "{change:?} at {at} ms");
        }
    }

    // The cue stacks, the hit and Instead of the show file of This phase only stay with their
    // phase, and they go when their phase goes.
    let three_drops = &song_of(
        0,
        2000,
        &[
            (Intro, 0..5),
            (Drop, 5..10),
            (Breakdown, 10..12),
            (Drop, 12..16),
            (Drop, 18..22),
            (Outro, 22..30),
        ],
    );
    let own = |stack, hit: Option<&[u16]>, instead| SongStacks {
        cue_stacks: vec![stack],
        hit: hit.map(Into::into),
        instead,
    };
    let intro = own(BY_GO, None, false);
    let first = own(LOOP, None, false);
    let second = own(FADES, Some(&[ONCE]), true);
    let third = own(BEATS, Some(&[]), false);
    // No phase has this one. It stays until a phase gets its number.
    let fourth = own(RANDOM, None, false);
    // These 2 are not for one phase, so no edit changes them.
    let whole = own(NO_LENGTH, None, false);
    let each = own(ONCE_BEATS, None, false);
    let show_of = |scopes: &[(PhaseLabel, u16, &SongStacks)]| SongShow {
        stacks: (scopes.iter())
            .map(|&(label, number, stacks)| (SongScope::One { label, number }, stacks.clone()))
            .chain([(SongScope::Whole, whole.clone()), (EACH_DROP, each.clone())])
            .collect(),
        ..SongShow::default()
    };
    let in_show = |saved: &Show| {
        let mut shows = saved.song_shows();
        let (_, show) = shows.find(|(song, _)| **song == SONG).unwrap();
        show.stacks.clone()
    };
    let start = [
        (Intro, 1, &intro),
        (Drop, 1, &first),
        (Drop, 2, &second),
        (Drop, 3, &third),
        (Drop, 4, &fourth),
    ];
    let without_first = [
        (Intro, 1, &intro),
        (Drop, 2, &second),
        (Drop, 3, &third),
        (Drop, 4, &fourth),
    ];
    let without_intro = [
        (Drop, 1, &first),
        (Drop, 2, &second),
        (Drop, 3, &third),
        (Drop, 4, &fourth),
    ];
    let three = saved
        .with_song_shows([(SONG, show_of(&start))], &patch)
        .unwrap();
    for (name, changes, after) in [
        (
            "the first Drop goes: the other 2 get their new numbers",
            &[Delete { at: 5 }][..],
            &[
                (Intro, 1, &intro),
                (Drop, 1, &second),
                (Drop, 2, &third),
                (Drop, 4, &fourth),
            ][..],
        ),
        (
            "Back to analysis brings it back without them too",
            &[Delete { at: 5 }, Back { at: 0 }],
            &without_first,
        ),
        (
            "the last Drop goes",
            &[Delete { at: 18 }],
            &[
                (Intro, 1, &intro),
                (Drop, 1, &first),
                (Drop, 2, &second),
                (Drop, 4, &fourth),
            ],
        ),
        (
            "the first phase goes, and the Drop takes its time",
            &[Delete { at: 0 }],
            &without_intro,
        ),
        (
            "the second Drop gets another label",
            &[Put {
                at: 12,
                label: Buildup,
            }],
            &[
                (Intro, 1, &intro),
                (Drop, 1, &first),
                (Buildup, 1, &second),
                (Drop, 2, &third),
                (Drop, 4, &fourth),
            ],
        ),
        (
            "both borders of the first Drop move",
            &[Move { from: 5, to: 8 }, Move { from: 10, to: 9 }],
            &start,
        ),
        (
            "both borders of the last Drop move past its old end",
            &[Move { from: 22, to: 28 }, Move { from: 18, to: 24 }],
            &start,
        ),
        (
            "a new Drop at the place of the deleted one has no cue stacks",
            &[Delete { at: 5 }, Put { at: 5, label: Drop }],
            &without_first,
        ),
        (
            "a new Drop cuts the first one, and there is a fourth Drop now",
            &[Put { at: 7, label: Drop }],
            &[
                (Intro, 1, &intro),
                (Drop, 1, &first),
                (Drop, 3, &second),
                (Drop, 4, &third),
            ],
        ),
        (
            "a new Drop comes before them",
            &[Put { at: 2, label: Drop }],
            &[
                (Intro, 1, &intro),
                (Drop, 2, &first),
                (Drop, 3, &second),
                (Drop, 4, &third),
            ],
        ),
        (
            "a new Drop after them gets the number that no phase had",
            &[Put {
                at: 26,
                label: Drop,
            }],
            &[
                (Intro, 1, &intro),
                (Drop, 1, &first),
                (Drop, 2, &second),
                (Drop, 3, &third),
            ],
        ),
    ] {
        let edited = (changes.iter()).fold(three.clone(), |saved, &change| {
            saved.with_phase_change(&SONG, three_drops, change).unwrap()
        });
        assert_eq!(in_show(&edited), show_of(after).stacks, "{name}");
    }
}

/// A cue of the song with the cue stack `stack`, at `time` ms from its start, with its length in ms.
fn timed(time: u32, length: u32, stack: u16) -> SongCue {
    SongCue {
        time,
        length,
        phase: None,
        pinned: false,
        fade_in: None,
        under: None,
        stack,
    }
}

/// `cue` as a cue of the Drop `number`, `offset` ms after its start.
fn in_drop(number: u16, offset: u32, cue: SongCue) -> SongCue {
    let phase = CuePhase {
        label: PhaseLabel::Drop,
        number,
        offset,
    };
    SongCue {
        phase: Some(phase),
        ..cue
    }
}

fn pinned(cue: SongCue) -> SongCue {
    SongCue {
        pinned: true,
        ..cue
    }
}

struct CueCase<'a> {
    name: &'a str,
    /// The cue stacks of each Drop in the show file.
    drop: &'a [u16],
    cues: &'a [SongCue],
    /// What the operator corrects in the phases.
    changes: &'a [PhaseChange],
    /// What sounds at each place of the song, in ms.
    at: &'a [(u64, &'a [&'a str])],
}

#[test]
fn a_cue_of_a_song_plays_for_its_length_at_the_place_of_its_phase() {
    let patch = patch();
    let high = json!({"priority": "High"});
    let saved = set(&stacks(&patch), BY_GO, high, &patch).unwrap();
    let data = song_of(0, 2000, &PHASES);
    let show = |cues: &[SongCue]| SongShow {
        cues: cues.to_vec(),
        ..SongShow::default()
    };
    let in_both_drops = [(1, 11_000), (2, 23_000)]
        .map(|(number, time)| in_drop(number, 1_000, timed(time, 500, LOOP)));
    for case in [
        CueCase {
            name: "a cue plays for its length, above the cue stacks of the phase",
            drop: &[LOOP],
            cues: &[timed(11_000, 1_000, LOOP)],
            changes: &[],
            at: &[
                (10_999, &["ShowFile 1.1 at 999"]),
                (11_000, &["ShowFile 1.2 at 1000", "Cues 1.1 at 0"]),
                (11_999, &["ShowFile 1.2 at 1999", "Cues 1.1 at 999"]),
                (12_000, &["ShowFile 1.1 at 2000"]),
            ],
        },
        CueCase {
            name: "a cue plays its cue stack from its start, for its length, and then its Fade out",
            drop: &[],
            cues: &[timed(11_000, 1_500, LOOP), timed(30_000, 1_000, FADES)],
            changes: &[],
            at: &[
                (10_999, &[]),
                (11_000, &["Cues 1.1 at 0"]),
                (12_000, &["Cues 1.2 at 1000"]),
                (12_500, &[]),
                (31_500, &["Cues 2.1 at 1000 out 500 of 2000"]),
            ],
        },
        CueCase {
            name: "a cue that starts or ends 1 ms after a bar line plays from this line and up to this line",
            drop: &[],
            cues: &[timed(4_000, 2_001, LOOP), timed(12_001, 1_000, LOOP)],
            changes: &[],
            at: &[
                (5_999, &["Cues 1.2 at 1999"]),
                (6_000, &[]),
                (12_000, &["Cues 1.1 at 0"]),
            ],
        },
        CueCase {
            name: "of 2 cues, the priority level wins, then the later start",
            drop: &[],
            cues: &[
                timed(11_000, 4_000, BY_GO),
                timed(12_000, 4_000, LOOP),
                timed(13_000, 4_000, BEATS),
            ],
            changes: &[],
            at: &[(
                13_600,
                &["Cues 1.2 at 1600", "Cues 8.2 at 600", "Cues 7.1 at 2600"],
            )],
        },
        CueCase {
            name: "a cue of a phase plays at its place in the phase, a pinned cue and a cue of a phase that is not there at their time",
            drop: &[],
            cues: &[
                in_drop(2, 1_000, timed(3_000, 2_000, LOOP)),
                pinned(in_drop(2, 1_000, timed(4_000, 500, LOOP))),
                in_drop(3, 0, timed(5_000, 500, LOOP)),
                timed(22_500, 2_000, LOOP),
            ],
            changes: &[],
            at: &[
                (3_000, &[]),
                (4_000, &["Cues 1.1 at 0"]),
                (5_000, &["Cues 1.1 at 0"]),
                (23_200, &["Cues 1.1 at 700", "Cues 1.1 at 200"]),
            ],
        },
        CueCase {
            name: "a cue of a phase moves with a border that the operator drags",
            drop: &[],
            cues: &[
                in_drop(1, 500, timed(10_500, 500, LOOP)),
                pinned(in_drop(1, 1_500, timed(11_500, 500, LOOP))),
                in_drop(1, 4_000, timed(14_000, 500, LOOP)),
            ],
            changes: &[PhaseChange::Move { from: 5, to: 6 }],
            at: &[
                (10_500, &[]),
                (11_500, &["Cues 1.1 at 0"]),
                (12_500, &["Cues 1.1 at 0"]),
                (14_000, &[]),
                (16_000, &["Cues 1.1 at 0"]),
            ],
        },
        CueCase {
            name: "a phase with another label keeps its cues, and the next phase of the old label too",
            drop: &[],
            cues: &in_both_drops,
            changes: &[PhaseChange::Put {
                at: 5,
                label: PhaseLabel::Buildup,
            }],
            at: &[(11_000, &["Cues 1.1 at 0"]), (23_000, &["Cues 1.1 at 0"])],
        },
        CueCase {
            name: "a phase with another label still takes its cues with its border",
            drop: &[],
            cues: &in_both_drops,
            changes: &[
                PhaseChange::Put {
                    at: 5,
                    label: PhaseLabel::Buildup,
                },
                PhaseChange::Move { from: 5, to: 6 },
            ],
            at: &[
                (11_000, &[]),
                (13_000, &["Cues 1.1 at 0"]),
                (23_000, &["Cues 1.1 at 0"]),
            ],
        },
        CueCase {
            name: "a phase with another label that goes back to the data takes its cues with it",
            drop: &[],
            cues: &in_both_drops,
            changes: &[
                PhaseChange::Put {
                    at: 5,
                    label: PhaseLabel::Buildup,
                },
                PhaseChange::Move { from: 5, to: 6 },
                PhaseChange::Back { at: 6 },
            ],
            at: &[(11_000, &["Cues 1.1 at 0"]), (23_000, &["Cues 1.1 at 0"])],
        },
        CueCase {
            name: "a new phase moves no cue of a later phase with the same label",
            drop: &[],
            cues: &in_both_drops,
            changes: &[PhaseChange::Put {
                at: 2,
                label: PhaseLabel::Drop,
            }],
            at: &[(11_000, &["Cues 1.1 at 0"]), (23_000, &["Cues 1.1 at 0"])],
        },
        CueCase {
            name: "a new phase that goes again moves no cue",
            drop: &[],
            cues: &in_both_drops,
            changes: &[
                PhaseChange::Put {
                    at: 2,
                    label: PhaseLabel::Drop,
                },
                PhaseChange::Back { at: 2 },
            ],
            at: &[(11_000, &["Cues 1.1 at 0"]), (23_000, &["Cues 1.1 at 0"])],
        },
        CueCase {
            name: "a deleted phase leaves its cues at their time, and the next phase of its label keeps its own",
            drop: &[],
            cues: &in_both_drops,
            changes: &[PhaseChange::Delete { at: 5 }],
            at: &[(11_000, &["Cues 1.1 at 0"]), (23_000, &["Cues 1.1 at 0"])],
        },
    ] {
        let drops = PhaseStacks {
            cue_stacks: case.drop.to_vec(),
            hit: Vec::new(),
        };
        let saved = saved
            .with_phases([(PhaseLabel::Drop, drops)], &patch)
            .unwrap()
            .with_song_shows([(SONG, show(case.cues))], &patch)
            .unwrap();
        let saved = case.changes.iter().fold(saved, |saved, change| {
            saved.with_phase_change(&SONG, &data, *change).unwrap()
        });
        let plays = saved.song_show(&SONG, Some(&data));
        for (at, expected) in case.at {
            assert_eq!(heard(&plays, *at), *expected, "{} at {at} ms", case.name);
        }
    }

    // A cue stack that is removed takes its cues, and no other cue.
    let both = show(&[timed(11_000, 2_000, LOOP), timed(11_000, 2_000, FADES)]);
    let kept = saved
        .with_song_shows([(SONG, both)], &patch)
        .unwrap()
        .remove(LOOP, &patch)
        .unwrap();
    let cues: Vec<SongCue> = (kept.song_shows())
        .flat_map(|(_, show)| show.cues.clone())
        .collect();
    assert_eq!(cues, [timed(11_000, 2_000, FADES)]);
    assert_eq!(
        heard(&kept.song_show(&SONG, Some(&data)), 11_500),
        ["Cues 2.1 at 500"]
    );

    let nothing = show(&[timed(11_000, 2_000, 99)]);
    assert_eq!(
        saved.with_song_shows([(SONG, nothing)], &patch),
        Err(Refusal::NoSuchStack),
        "a cue plays a cue stack that the show has"
    );
}

struct TakeCase<'a> {
    name: &'a str,
    /// The cue stacks of each Drop in the show file.
    drop: &'a [u16],
    /// The cues of the song.
    cues: &'a [SongCue],
    /// The actions of the take: the song time in ms, the cue stack or another thing, and what the
    /// operator did with it, each as the show file has it.
    actions: &'a [(u32, u16, &'a str)],
    /// What the hand does while the take plays.
    hands: &'a [ByHand],
    /// What sounds at each place of the song, in ms.
    at: &'a [(u64, &'a [&'a str])],
}

/// The thing of Release all.
const ALL: u16 = 0;
/// The things of the masters: the group master of the group Heads, the Grand Master and Blackout.
const HEADS: u16 = 9;
const GRAND: u16 = 10;
const DARK: u16 = 11;
/// The things of the programmer: the colour palette Red on the group Heads, the intensity and the
/// colour of this group, and each value of each light.
const RED: u16 = 12;
const BRIGHT: u16 = 13;
const COLOUR: u16 = 14;
const HELD: u16 = 15;
/// A cue stack that is not in the show.
const GONE: u16 = 16;

/// The actions of the show file with no settings.
const ON: &str = r#"{"On":{}}"#;
const OFF: &str = r#"{"Off":{}}"#;
const GO: &str = r#"{"Go":{}}"#;
const BACK: &str = r#"{"Back":{}}"#;
/// To cue 2 of LOOP and of BY_GO, by the ids that the cues get in [`stacks`].
const TO_LOOP_2: &str = r#"{"GoTo":{"cue":3}}"#;
const TO_BY_GO_2: &str = r#"{"GoTo":{"cue":16}}"#;
const APPLY: &str = r#"{"Apply":{}}"#;
const RELEASE: &str = r#""Release""#;

/// The take 1 with `actions`, in the form of the show file. Its things are `ALL` and each cue
/// stack of the show, at the place of its number, and the other things up to the last one of
/// `actions`. The text of what an action did can have the key `over` of the action after it.
fn take_of(actions: &[(u32, u16, &str)]) -> Take {
    let stack = |number| format!(r#"{{"Stack":{{"look":{number},"name":"stack"}}}}"#);
    let others = [
        r#"{"GroupMaster":"Heads"}"#,
        r#""Grand Master""#,
        r#""Blackout""#,
        r#"{"Palette":{"kind":"Colour","name":"Red","target":{"Group":{"group":"Heads"}}}}"#,
        r#"{"Programmer":{"target":{"Group":{"group":"Heads"}},"property":"Intensity"}}"#,
        r#"{"Programmer":{"target":{"Group":{"group":"Heads"}},"property":"Colour"}}"#,
        r#"{"Programmer":{}}"#,
        r#"{"Stack":{"name":"stack"}}"#,
    ];
    let last = actions.iter().map(|(_, thing, _)| *thing).max();
    let things: Vec<String> = [r#""All""#.to_owned()]
        .into_iter()
        .chain((LOOP..=BEATS).map(stack))
        .chain(others.map(str::to_owned))
        .take(usize::from(last.unwrap_or(ALL).max(BEATS)) + 1)
        .collect();
    let actions: Vec<String> = (actions.iter())
        .map(|(at, thing, did)| format!(r#"{{"at":{at},"thing":{thing},"did":{did}}}"#))
        .collect();
    serde_json::from_str(&format!(
        r#"{{"name":"Take 1","things":[{}],"actions":[{}]}}"#,
        things.join(","),
        actions.join(",")
    ))
    .unwrap()
}

#[test]
fn a_take_plays_the_actions_of_the_operator_at_each_place_of_the_song() {
    const RELEASE_ALL: &str = r#""Release all""#;
    let patch = lit_patch();
    let with_button = |saved: &Show, stack: u16, start: When| {
        let fields = json!({"page": 1, "cell": [stack, 1], "stack": stack, "start": start});
        let is = show::New::Cell(serde_json::from_value(fields).unwrap());
        saved.edited(show::Edit::Put { new: 1, is }, &patch)
    };
    let group = Text::new("Back").unwrap();
    // LOOP and BY_GO are in one solo group. BEATS starts on a beat, and ONCE_BEATS on a bar.
    let solo = json!({"solo_group": group});
    let saved = set(&stacks(&patch), LOOP, solo.clone(), &patch)
        .and_then(|saved| set(&saved, BY_GO, solo, &patch))
        .and_then(|saved| with_button(&saved, BEATS, When::Beat))
        .and_then(|saved| with_button(&saved, ONCE_BEATS, When::Bar))
        .unwrap();
    // The bars of 2 s start at 1 s.
    let data = song_of(1000, 2000, &PHASES);
    let of_song = |saved: &Show, drop: &[u16], cues: &[SongCue], take: Take| {
        let drops = PhaseStacks {
            cue_stacks: drop.to_vec(),
            hit: Vec::new(),
        };
        let show = SongShow {
            cues: cues.to_vec(),
            takes: vec![1],
            plays: Some(1),
            ..SongShow::default()
        };
        saved
            .with_phases([(PhaseLabel::Drop, drops)], &patch)
            .and_then(|saved| saved.with_takes([(1, take)]))
            .and_then(|saved| saved.with_song_shows([(SONG, show)], &patch))
            .unwrap()
    };
    let more = (0..2_000).flat_map(|at: u16| {
        let name = HoldName {
            property: Property::Intensity,
            from: 0,
            light: at.into(),
            among: 0,
        };
        [Held::Stack(1_000 + at), Held::Values(name)].map(|thing| (3_001, thing, None))
    });
    let many: Vec<ByHand> = [(3_000, Held::Stack(LOOP), None)]
        .into_iter()
        .chain(more)
        .collect();
    for case in [
        TakeCase {
            name: "On plays a cue stack up to Off, and the next On starts it again",
            drop: &[],
            cues: &[],
            actions: &[(2_000, LOOP, ON), (3_500, LOOP, OFF), (5_000, LOOP, ON)],
            hands: &[],
            at: &[
                (1_999, &[]),
                (2_000, &["Take 1.1 at 0"]),
                (3_499, &["Take 1.2 at 1499"]),
                (3_500, &[]),
                (6_500, &["Take 1.2 at 1500"]),
            ],
        },
        TakeCase {
            name: "On while the cue stack plays starts it again",
            drop: &[],
            cues: &[],
            actions: &[(2_000, LOOP, ON), (3_500, LOOP, ON)],
            hands: &[],
            at: &[
                (3_499, &["Take 1.2 at 1499"]),
                (3_500, &["Take 1.1 at 0"]),
                (5_000, &["Take 1.2 at 1500"]),
            ],
        },
        TakeCase {
            name: "a held press plays for its length",
            drop: &[],
            cues: &[],
            actions: &[(2_000, LOOP, r#"{"Held":{"length":500}}"#)],
            hands: &[],
            at: &[(2_499, &["Take 1.1 at 499"]), (2_500, &[])],
        },
        TakeCase {
            name: "the Fade in ends at the time that the press gave it",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, FADES, r#"{"On":{"full":350}}"#),
                (
                    3_000,
                    FADES,
                    r#"{"Held":{"length":500,"full":0,"at_once":true}}"#,
                ),
            ],
            hands: &[],
            at: &[
                (2_349, &["Take 2.1 at 349"]),
                (2_350, &["Take 2.1 at 350 at once"]),
                (3_000, &["Take 2.1 at 0 at once"]),
                (3_499, &["Take 2.1 at 499 at once"]),
                (3_500, &[]),
            ],
        },
        TakeCase {
            name: "a cue stack that is on at the start has the time that it played before",
            drop: &[],
            cues: &[],
            actions: &[(0, LOOP, r#"{"On":{"age":1500}}"#), (1_000, LOOP, OFF)],
            hands: &[],
            at: &[
                (0, &["Take 1.2 at 1500"]),
                (600, &["Take 1.1 at 2100"]),
                (1_000, &[]),
            ],
        },
        TakeCase {
            name: "Off starts the Fade out, and Off at once has none",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, FADES, ON),
                (3_000, FADES, OFF),
                (6_000, FADES, ON),
                (7_000, FADES, r#"{"Off":{"at_once":true}}"#),
            ],
            hands: &[],
            at: &[
                (3_500, &["Take 2.1 at 1000 out 500 of 2000"]),
                (5_000, &[]),
                (6_500, &["Take 2.1 at 500"]),
                (7_000, &[]),
            ],
        },
        TakeCase {
            name: "On stops the other cue stacks of its solo group and no other cue stack",
            drop: &[],
            cues: &[],
            actions: &[(2_000, LOOP, ON), (2_200, FADES, ON), (3_000, BY_GO, ON)],
            hands: &[],
            at: &[
                (2_999, &["Take 1.1 at 999", "Take 2.1 at 799"]),
                (3_000, &["Take 2.1 at 800", "Take 7.1 at 0"]),
            ],
        },
        TakeCase {
            name: "a cue stack with the order One time ends after its pass, and a later Off does nothing",
            drop: &[],
            cues: &[],
            actions: &[(2_000, ONCE, ON), (4_500, ONCE, OFF)],
            hands: &[],
            at: &[
                (3_500, &["Take 3.2 at 1500"]),
                (4_400, &["Take 3.2 at 2000 out 400 of 2000"]),
                (5_000, &["Take 3.2 at 2000 out 1000 of 2000"]),
                (6_000, &[]),
            ],
        },
        TakeCase {
            name: "a cue stack waits for the next beat or bar of the song, and an Off before it leaves nothing",
            drop: &[],
            cues: &[],
            actions: &[
                (2_200, BEATS, ON),
                (3_000, BEATS, r#"{"Off":{"at_once":true}}"#),
                (3_400, ONCE_BEATS, ON),
                (7_400, BEATS, ON),
                (7_450, BEATS, r#"{"Off":{"at_once":true}}"#),
            ],
            hands: &[],
            at: &[
                (2_499, &[]),
                (2_500, &["Take 8.1 at 0"]),
                (4_999, &[]),
                (5_600, &["Take 4.2 at 600"]),
                (7_600, &[]),
            ],
        },
        TakeCase {
            name: "the later press is above, and Release all ends each cue stack of the take at once",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, FADES, ON),
                (2_500, LOOP, ON),
                (3_000, FADES, ON),
                (4_000, ALL, RELEASE_ALL),
            ],
            hands: &[],
            at: &[
                (2_600, &["Take 2.1 at 600", "Take 1.1 at 100"]),
                (3_600, &["Take 1.2 at 1100", "Take 2.1 at 600"]),
                (4_000, &[]),
            ],
        },
        TakeCase {
            name: "the take is above the cue stacks of the phases and the cues of the song, and its Release all leaves them",
            drop: &[LOOP],
            // cues from before the recording
            cues: &[
                SongCue {
                    under: Some(1),
                    ..timed(11_000, 10_000, BY_GO)
                },
                SongCue {
                    under: Some(1),
                    ..timed(11_600, 2_000, LOOP)
                },
            ],
            actions: &[(11_500, FADES, ON), (12_500, ALL, RELEASE_ALL)],
            hands: &[],
            at: &[
                (
                    12_000,
                    &[
                        "ShowFile 1.2 at 1000",
                        "Cues 7.1 at 1000",
                        "Cues 1.1 at 400",
                        "Take 2.1 at 500",
                    ],
                ),
                (
                    12_500,
                    &[
                        "ShowFile 1.2 at 1500",
                        "Cues 7.1 at 1500",
                        "Cues 1.1 at 900",
                    ],
                ),
            ],
        },
        TakeCase {
            name: "a level of a fader starts its cue stack, the next level goes on with it, and 0 stops it",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, FADES, r#"{"Line":[[0,51],[1000,204]]}"#),
                (4_000, FADES, r#"{"Line":[[0,100]]}"#),
                (5_000, FADES, r#"{"Line":[[0,0]]}"#),
            ],
            hands: &[],
            at: &[
                (1_999, &[]),
                (2_000, &["Take 2.1 at 0 level 51"]),
                (2_500, &["Take 2.1 at 500 level 128"]),
                (4_500, &["Take 2.3 at 2500 level 100"]),
                (5_500, &["Take 2.3 at 3000 level 100 out 500 of 2000"]),
                (7_100, &[]),
            ],
        },
        TakeCase {
            name: "a fader moves the level of a cue stack that a press started, and a start in its solo group stops it",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, LOOP, ON),
                (2_500, LOOP, r#"{"Line":[[0,128],[500,255]]}"#),
                (3_800, BY_GO, r#"{"Line":[[0,10],[500,255]]}"#),
            ],
            hands: &[],
            at: &[
                (2_750, &["Take 1.1 at 750 level 192"]),
                (3_400, &["Take 1.2 at 1400"]),
                (3_900, &["Take 7.1 at 100 level 59"]),
            ],
        },
        TakeCase {
            name: "the line of a group master plays and stops no cue stack",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, LOOP, ON),
                (2_200, HEADS, r#"{"Line":[[0,255],[100,0]]}"#),
            ],
            hands: &[],
            at: &[
                (2_250, &["Take 1.1 at 250", "Group master 128"]),
                (2_600, &["Take 1.1 at 600", "Group master 0"]),
            ],
        },
        TakeCase {
            name: "Go and Back go through the cues of a cue stack, whose time goes on",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, BY_GO, ON),
                (3_000, BY_GO, GO),
                (4_000, BY_GO, GO),
                (5_000, BY_GO, BACK),
            ],
            hands: &[],
            at: &[
                (2_500, &["Take 7.1 at 500"]),
                (3_000, &["Take 7.2 at 1000"]),
                (4_500, &["Take 7.1 at 2500"]),
                (5_200, &["Take 7.2 at 3200"]),
            ],
        },
        TakeCase {
            name: "Go and Back do nothing on a cue stack that is off, and on one with no cue timing",
            drop: &[],
            cues: &[],
            actions: &[
                (1_000, BY_GO, GO),
                (2_000, LOOP, ON),
                (2_500, LOOP, GO),
                (3_800, BY_GO, BACK),
            ],
            hands: &[],
            at: &[
                (1_500, &[]),
                (2_600, &["Take 1.1 at 600"]),
                (3_900, &["Take 1.2 at 1900"]),
            ],
        },
        TakeCase {
            name: "Go to cue starts its cue with each timing, goes on from there, and does nothing on a cue stack that is off or for a cue that is gone",
            drop: &[],
            cues: &[],
            actions: &[
                (1_000, LOOP, TO_LOOP_2),
                (2_000, LOOP, ON),
                (2_500, LOOP, TO_LOOP_2),
                (2_600, LOOP, r#"{"GoTo":{"cue":60000}}"#),
                (5_000, BY_GO, r#"{"On":{"cue":16}}"#),
                (6_000, BY_GO, GO),
                (7_000, BY_GO, TO_BY_GO_2),
                (8_000, LOOP, r#"{"On":{"cue":3}}"#),
            ],
            hands: &[],
            at: &[
                (1_500, &[]),
                (2_400, &["Take 1.1 at 400"]),
                (3_400, &["Take 1.2 at 1400"]),
                (3_600, &["Take 1.1 at 1600"]),
                (5_500, &["Take 7.2 at 500"]),
                (6_500, &["Take 7.1 at 1500"]),
                (7_500, &["Take 7.2 at 2500"]),
                (8_500, &["Take 1.2 at 500"]),
                (9_200, &["Take 1.1 at 1200"]),
            ],
        },
        TakeCase {
            name: "a Go puts its cue stack above the others, and a Back leaves the order",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, BY_GO, ON),
                (2_500, FADES, ON),
                (3_000, BY_GO, GO),
                (3_500, FADES, ON),
                (4_000, BY_GO, BACK),
            ],
            hands: &[],
            at: &[
                (2_600, &["Take 7.1 at 600", "Take 2.1 at 100"]),
                (3_100, &["Take 2.1 at 600", "Take 7.2 at 1100"]),
                (3_600, &["Take 7.2 at 1600", "Take 2.1 at 100"]),
                (4_100, &["Take 7.1 at 2100", "Take 2.1 at 600"]),
            ],
        },
        TakeCase {
            name: "a cue stack that is on at the start has its cue and the level of its fader",
            drop: &[],
            cues: &[],
            actions: &[
                (
                    0,
                    BY_GO,
                    r#"{"On":{"age":700,"cues":[1,0,0,0,0,0,0,0],"level":51}}"#,
                ),
                (1_000, BY_GO, GO),
            ],
            hands: &[],
            at: &[
                (500, &["Take 7.2 at 1200 level 51"]),
                (1_500, &["Take 7.1 at 2200 level 51"]),
            ],
        },
        TakeCase {
            name: "a cue stack of a later pass is above the programmer and each cue stack of the take up to the end of its pass, and goes on in its time below the programmer",
            drop: &[],
            cues: &[],
            actions: &[
                (1_000, RED, APPLY),
                (2_000, LOOP, r#"{"On":{}},"over":2000"#),
                (3_000, FADES, ON),
            ],
            hands: &[],
            at: &[
                (2_500, &["TakeValues at 2500", "Take 1.1 at 500"]),
                (
                    3_500,
                    &["Take 2.1 at 500", "TakeValues at 3500", "Take 1.2 at 1500"],
                ),
                (
                    4_500,
                    &["Take 2.2 at 1500", "Take 1.1 at 2500", "TakeValues at 4500"],
                ),
            ],
        },
        TakeCase {
            name: "the Grand Master has its levels and Blackout its On and Off from their first action on",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, GRAND, r#"{"Line":[[0,255],[1000,55]]}"#),
                (3_500, DARK, ON),
                (4_000, DARK, OFF),
                (4_200, GRAND, r#"{"Line":[[0,255]]}"#),
            ],
            hands: &[],
            at: &[
                (1_999, &[]),
                (2_500, &["Grand Master 155"]),
                (3_600, &["Grand Master 55", "Blackout 0"]),
                (4_100, &["Grand Master 55", "Blackout 255"]),
                (4_300, &["Grand Master 255", "Blackout 255"]),
            ],
        },
        TakeCase {
            name: "the hand has the fader of a cue stack up to the next level of the take, and at 0 the cue stack goes out from the last level of the hand",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, FADES, ON),
                (4_000, FADES, r#"{"Line":[[0,100]]}"#),
                (5_200, FADES, r#"{"Line":[[0,200]]}"#),
                (6_000, FADES, ON),
            ],
            hands: &[
                (3_000, Held::Stack(FADES), Some(30)),
                (3_200, Held::Stack(FADES), Some(60)),
                (4_500, Held::Stack(FADES), Some(40)),
                (5_000, Held::Stack(FADES), Some(0)),
            ],
            at: &[
                (2_900, &["Take 2.1 at 900"]),
                (3_100, &["Take 2.2 at 1100 level 30"]),
                (3_500, &["Take 2.2 at 1500 level 60"]),
                (4_200, &["Take 2.3 at 2200 level 100"]),
                (4_600, &["Take 2.3 at 2600 level 40"]),
                (5_500, &["Take 2.3 at 3000 level 40 out 500 of 2000"]),
                (6_500, &["Take 2.1 at 500"]),
            ],
        },
        TakeCase {
            name: "a cue stack that the hand stopped is off up to its next On in the take, also after a Go",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, LOOP, ON),
                (4_000, LOOP, ON),
                (5_000, BY_GO, ON),
                (6_000, BY_GO, GO),
                (7_000, BY_GO, ON),
            ],
            hands: &[
                (3_000, Held::Stack(LOOP), None),
                (5_500, Held::Stack(BY_GO), Some(0)),
            ],
            at: &[
                (2_900, &["Take 1.1 at 900"]),
                (3_000, &[]),
                (4_000, &["Take 1.1 at 0"]),
                (5_400, &["Take 7.1 at 400"]),
                (5_500, &[]),
                (6_100, &[]),
                (7_100, &["Take 7.1 at 100"]),
            ],
        },
        TakeCase {
            name: "a cue stack that the hand stopped stays off when the hand takes many more things",
            drop: &[],
            cues: &[],
            actions: &[(2_000, LOOP, ON), (4_000, LOOP, ON)],
            hands: &many,
            at: &[
                (2_900, &["Take 1.1 at 900"]),
                (3_500, &[]),
                (4_000, &["Take 1.1 at 0"]),
            ],
        },
        TakeCase {
            name: "the take is silent on a master of the hand up to its next action on it, and not on the others",
            drop: &[],
            cues: &[],
            actions: &[
                (2_000, HEADS, r#"{"Line":[[0,100]]}"#),
                (3_000, GRAND, r#"{"Line":[[0,80]]}"#),
                (4_000, HEADS, r#"{"Line":[[0,50]]}"#),
            ],
            hands: &[(2_500, Held::Modifier(GROUP_MASTER), Some(200))],
            at: &[
                (2_400, &["Group master 100"]),
                (2_600, &[]),
                (3_500, &["Grand Master 80"]),
                (4_100, &["Grand Master 80", "Group master 50"]),
            ],
        },
    ] {
        let plays = of_song(&saved, case.drop, case.cues, take_of(case.actions))
            .song_show(&SONG, Some(&data));
        for (at, expected) in case.at {
            let hands = hands_at(*at, case.hands);
            let heard = heard_with(&plays, *at, &hands);
            assert_eq!(heard, *expected, "{} at {at} ms", case.name);
        }
    }

    // The end of a pass is no new start: a cue stack and a value that go on there have 1 time.
    let bright = r#"{"Values":[[0,{"Intensity":90}]]},"over":1000"#;
    let of_pass = take_of(&[
        (2_000, LOOP, r#"{"On":{}},"over":2000"#),
        (3_000, BRIGHT, bright),
        (5_000, LOOP, OFF),
        (6_000, HELD, RELEASE),
    ]);
    let times = of_song(&saved, &[], &[], of_pass.clone())
        .song_show(&SONG, Some(&data))
        .take_times(&of_pass);
    assert_eq!(
        times,
        [(LOOP, 2_000, Some(5_000)), (BRIGHT, 3_000, Some(6_000))]
            .map(|(thing, start, end)| TakeTime { thing, start, end })
    );

    // A cue stack that is removed does nothing in the take, also when a new cue stack gets its
    // number, and each other action plays as before.
    let both = take_of(&[(2_000, LOOP, ON), (2_200, FADES, ON)]);
    let kept = of_song(&saved, &[], &[], both)
        .remove(LOOP, &patch)
        .unwrap();
    let new = SavedCue {
        stack: LOOP,
        name: Text::new("new").unwrap(),
        cue: red(seconds(1)),
        groups: Vec::new(),
        shows: Default::default(),
    };
    for saved in [kept.put(new, &patch).unwrap(), kept] {
        assert_eq!(
            heard(&saved.song_show(&SONG, Some(&data)), 2_600),
            ["Take 2.1 at 400"]
        );
    }
}

/// A pass over a take: what the operator did in one run of the Playhead.
struct PassCase<'a> {
    name: &'a str,
    /// The actions of the take that the song plays.
    before: &'a [(u32, u16, &'a str)],
    /// The cue stacks that ran at the start of the pass, each with the time that it played, in ms.
    on: &'a [(u16, u64)],
    /// The masters at the start of the pass.
    masters: &'a [Deed],
    /// The start of the pass, the song time of each press and of its release, and the end, in ms.
    start: u64,
    presses: &'a [(u64, Deed)],
    end: u64,
    /// The actions of the take with the pass over it.
    after: &'a [(u32, u16, &'a str)],
}

#[test]
fn a_pass_of_the_hand_goes_over_the_take_that_the_song_plays() {
    let ms = Duration::from_millis;
    let stack = |_| Text::new("stack").unwrap();
    let on = |number, full: Option<u64>, holds: Option<u64>| Deed::On {
        stack: number,
        full: full.map(ms),
        holds: holds.map(ms),
    };
    let to = |stack, cue| Deed::GoTo { stack, cue };
    let up = |number, at_once| Deed::Up {
        stack: number,
        at_once,
    };
    let level = |number, level| Deed::Level {
        stack: number,
        level,
    };
    let heads = |level| Deed::GroupMaster {
        group: Text::new("Heads").unwrap(),
        level,
    };
    let red_in = |fade| Deed::Palette {
        kind: PaletteKind::Colour,
        palette: Text::new("Red").unwrap(),
        target: on_heads(),
        fade: ms(fade),
    };
    let set = |value| Deed::Value {
        target: on_heads(),
        value,
    };
    let bright = |level| set(Value::Intensity(level));
    let blue = |blue| {
        set(Value::Colour(Rgb {
            red: 0,
            green: 0,
            blue,
        }))
    };
    let release = |property: Option<Property>| Deed::Release {
        target: property.map(|_| on_heads()),
        property,
    };
    let data = song_of(0, 2000, &PHASES);
    let patch = patch();
    let of_song = |actions| {
        let show = SongShow {
            takes: vec![1],
            plays: Some(1),
            ..SongShow::default()
        };
        (stacks(&patch).with_takes([(1, take_of(actions))]))
            .and_then(|saved| saved.with_song_shows([(SONG, show)], &patch))
            .unwrap()
    };
    let pass_of = |case: &PassCase<'_>| {
        let runs = case
            .on
            .iter()
            .map(|(number, age)| (*number, stack(*number), ms(case.start), ms(*age)));
        let mut pass = Pass::starting(ms(case.start), runs).with_masters(case.masters.to_vec());
        for (at, deed) in case.presses {
            pass.press(ms(*at), deed.clone(), stack);
        }
        pass.end(ms(case.end));
        pass
    };
    for case in [
        PassCase {
            name: "the hand adds its actions, and what ran at the start is on from there",
            before: &[(1_000, LOOP, ON), (4_000, LOOP, OFF)],
            on: &[(FADES, 700)],
            masters: &[],
            start: 500,
            presses: &[
                (2_000, on(BY_GO, None, None)),
                (
                    3_000,
                    Deed::Off {
                        stack: FADES,
                        at_once: false,
                    },
                ),
                (5_000, Deed::ReleaseAll),
            ],
            end: 6_000,
            after: &[
                (500, FADES, r#"{"On":{"age":700}},"over":5500"#),
                (1_000, LOOP, ON),
                (2_000, BY_GO, r#"{"On":{}},"over":4000"#),
                (3_000, FADES, OFF),
                (4_000, LOOP, OFF),
                (5_000, BY_GO, r#"{"Off":{"at_once":true}}"#),
            ],
        },
        PassCase {
            name: "a held press takes the place of the actions of its cue stack up to the release, and of no other cue stack",
            before: &[
                (1_500, LOOP, r#"{"Held":{"length":1000}}"#),
                (2_500, FADES, ON),
                (2_700, LOOP, ON),
                (3_500, LOOP, OFF),
            ],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[(2_000, on(LOOP, Some(0), Some(0))), (3_000, up(LOOP, true))],
            end: 6_000,
            after: &[
                (1_500, LOOP, r#"{"Held":{"length":500}}"#),
                (
                    2_000,
                    LOOP,
                    r#"{"Held":{"length":1000,"full":0,"at_once":true}},"over":4000"#,
                ),
                (2_500, FADES, ON),
                (3_500, LOOP, OFF),
            ],
        },
        PassCase {
            name: "a tap keeps the Fade in, and a long press ends it and is held",
            before: &[],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[
                (1_000, on(LOOP, Some(350), Some(350))),
                (1_100, Deed::Tap { stack: LOOP }),
                (2_000, on(FADES, Some(350), Some(350))),
                (2_600, up(FADES, true)),
            ],
            end: 6_000,
            after: &[
                (1_000, LOOP, ON),
                (
                    2_000,
                    FADES,
                    r#"{"Held":{"length":600,"full":350,"at_once":true}}"#,
                ),
            ],
        },
        PassCase {
            name: "a press that the operator still holds at the end of the pass ends there",
            before: &[],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[(2_000, on(LOOP, None, Some(0)))],
            end: 2_800,
            after: &[(2_000, LOOP, r#"{"Held":{"length":800}}"#)],
        },
        PassCase {
            name: "the release of a press from before the pass is Off",
            before: &[],
            on: &[(LOOP, 700)],
            masters: &[],
            start: 500,
            presses: &[(1_000, up(LOOP, true))],
            end: 6_000,
            after: &[
                (500, LOOP, r#"{"On":{"age":700}}"#),
                (1_000, LOOP, r#"{"Off":{"at_once":true}}"#),
            ],
        },
        PassCase {
            name: "a fader makes a line with the points that it needs: a short rest is a step, and a long one ends the move",
            before: &[],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[
                (1_000, level(FADES, 10)),
                (1_040, level(FADES, 20)),
                (1_080, level(FADES, 30)),
                (1_300, level(FADES, 40)),
                (1_801, level(FADES, 50)),
                (1_900, level(FADES, 0)),
            ],
            end: 6_000,
            after: &[
                (
                    1_000,
                    FADES,
                    r#"{"Line":[[0,10],[80,30],[299,30],[300,40]]}"#,
                ),
                (1_801, FADES, r#"{"Line":[[0,50],[98,50],[99,0]]}"#),
            ],
        },
        PassCase {
            name: "a level is no new On, and Go and Back have their row",
            before: &[],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[
                (1_000, on(BY_GO, None, None)),
                (1_200, level(BY_GO, 128)),
                (
                    1_300,
                    Deed::Go {
                        stack: BY_GO,
                        row: 0,
                    },
                ),
                (1_350, level(BY_GO, 100)),
                (
                    1_400,
                    Deed::Back {
                        stack: BY_GO,
                        row: 1,
                    },
                ),
            ],
            end: 6_000,
            after: &[
                (1_000, BY_GO, ON),
                (1_200, BY_GO, r#"{"Line":[[0,128]]}"#),
                (1_300, BY_GO, GO),
                (1_350, BY_GO, r#"{"Line":[[0,100]]}"#),
                (1_400, BY_GO, r#"{"Back":{"row":1}}"#),
            ],
        },
        PassCase {
            name: "Go to cue has its cue, and at the time of an On it is the cue of the start",
            before: &[],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[
                (1_000, on(LOOP, None, None)),
                (1_000, to(LOOP, 3)),
                (1_300, to(LOOP, 1)),
                (1_300, to(LOOP, 3)),
            ],
            end: 6_000,
            after: &[
                (1_000, LOOP, r#"{"On":{"cue":3}}"#),
                (1_300, LOOP, r#"{"GoTo":{"cue":1}}"#),
                (1_300, LOOP, TO_LOOP_2),
            ],
        },
        PassCase {
            name: "a cue stack that is on at the start has its level and its cues",
            before: &[],
            on: &[(BY_GO, 700)],
            masters: &[],
            start: 500,
            presses: &[(
                500,
                Deed::Shows {
                    stack: BY_GO,
                    level: 128,
                    cues: [1, 0, 0, 0, 0, 0, 0, 0],
                },
            )],
            end: 6_000,
            after: &[(
                500,
                BY_GO,
                r#"{"On":{"age":700,"cues":[1,0,0,0,0,0,0,0],"level":128}}"#,
            )],
        },
        PassCase {
            name: "a master that the hand moves has its level of the start too, and the other masters are not in the pass",
            before: &[],
            on: &[],
            masters: &[
                Deed::Master { level: 200 },
                heads(255),
                Deed::Blackout { on: true },
            ],
            start: 500,
            presses: &[
                (2_000, heads(128)),
                (3_000, heads(60)),
                (4_000, Deed::Master { level: 51 }),
            ],
            end: 6_000,
            after: &[
                (500, HEADS, r#"{"Line":[[0,255]]}"#),
                (500, GRAND, r#"{"Line":[[0,200]]}"#),
                (2_000, HEADS, r#"{"Line":[[0,128]]}"#),
                (3_000, HEADS, r#"{"Line":[[0,60]]}"#),
                (4_000, GRAND, r#"{"Line":[[0,51]]}"#),
            ],
        },
        PassCase {
            name: "the hand cuts the line of the take that runs, and Blackout of the hand takes the place of the one of the take",
            before: &[
                (1_000, HEADS, r#"{"Line":[[0,255],[1000,0]]}"#),
                (1_500, DARK, ON),
                (3_000, HEADS, r#"{"Line":[[0,100]]}"#),
            ],
            on: &[],
            masters: &[],
            start: 500,
            presses: &[(1_500, heads(60)), (1_500, Deed::Blackout { on: false })],
            end: 6_000,
            after: &[
                (1_000, HEADS, r#"{"Line":[[0,255],[500,128]]}"#),
                (1_500, HEADS, r#"{"Line":[[0,60]]}"#),
                (1_500, DARK, OFF),
                (3_000, HEADS, r#"{"Line":[[0,100]]}"#),
            ],
        },
        PassCase {
            name: "after a fader of the hand at 0 the levels and the steps of the take go up to its next start",
            before: &[
                (1_000, BY_GO, ON),
                (2_000, BY_GO, GO),
                (3_000, BY_GO, r#"{"Line":[[0,50]]}"#),
                (4_000, BY_GO, ON),
                (5_000, BY_GO, BACK),
            ],
            on: &[],
            masters: &[],
            start: 500,
            presses: &[(1_500, level(BY_GO, 0))],
            end: 6_000,
            after: &[
                (1_000, BY_GO, ON),
                (1_500, BY_GO, r#"{"Line":[[0,0]]}"#),
                (4_000, BY_GO, ON),
                (5_000, BY_GO, BACK),
            ],
        },
        PassCase {
            name: "the values of one property are one action up to a rest of the hand, a Release and a palette are one action each, and an equal value is none",
            before: &[(9_000, HELD, RELEASE)],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[
                (1_000, red_in(1_500)),
                (1_200, bright(100)),
                (1_300, bright(200)),
                (1_400, bright(200)),
                (1_500, blue(7)),
                (1_600, bright(50)),
                (2_200, bright(50)),
                (3_000, release(Some(Property::Intensity))),
                (3_100, bright(70)),
                (4_000, release(None)),
            ],
            end: 6_000,
            after: &[
                (1_000, RED, r#"{"Apply":{"fade":1500}}"#),
                (
                    1_200,
                    BRIGHT,
                    r#"{"Values":[[0,{"Intensity":100}],[100,{"Intensity":200}],[400,{"Intensity":50}]]}"#,
                ),
                (
                    1_500,
                    COLOUR,
                    r#"{"Values":[[0,{"Colour":{"red":0,"green":0,"blue":7}}]]}"#,
                ),
                (2_200, BRIGHT, r#"{"Values":[[0,{"Intensity":50}]]}"#),
                (3_000, BRIGHT, RELEASE),
                (3_100, BRIGHT, r#"{"Values":[[0,{"Intensity":70}]]}"#),
                (4_000, HELD, RELEASE),
                (9_000, HELD, RELEASE),
            ],
        },
        PassCase {
            name: "the programmer of the hand has a property from its first value to its Release or to the end of the pass, over the palettes and the values of the take",
            before: &[
                (1_000, RED, APPLY),
                (
                    1_000,
                    BRIGHT,
                    r#"{"Values":[[0,{"Intensity":10}],[1000,{"Intensity":20}]]}"#,
                ),
                (2_410, RED, APPLY),
                (
                    2_500,
                    COLOUR,
                    r#"{"Values":[[0,{"Colour":{"red":9,"green":0,"blue":0}}]]}"#,
                ),
                (2_600, BRIGHT, r#"{"Values":[[0,{"Intensity":30}]]}"#),
                (2_900, BRIGHT, r#"{"Values":[[0,{"Intensity":40}]]}"#),
                (3_000, RED, APPLY),
                (7_000, RED, APPLY),
            ],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[
                (1_500, bright(90)),
                (2_400, blue(1)),
                (2_550, blue(2)),
                (2_700, release(Some(Property::Intensity))),
            ],
            end: 6_000,
            after: &[
                (1_000, RED, APPLY),
                (1_000, BRIGHT, r#"{"Values":[[0,{"Intensity":10}]]}"#),
                (
                    1_500,
                    BRIGHT,
                    r#"{"Values":[[0,{"Intensity":90}]]},"over":4500"#,
                ),
                (
                    2_400,
                    COLOUR,
                    r#"{"Values":[[0,{"Colour":{"red":0,"green":0,"blue":1}}],[150,{"Colour":{"red":0,"green":0,"blue":2}}]]},"over":3600"#,
                ),
                (2_700, BRIGHT, r#""Release","over":3300"#),
                (2_900, BRIGHT, r#"{"Values":[[0,{"Intensity":40}]]}"#),
                (7_000, RED, APPLY),
            ],
        },
        PassCase {
            name: "a cue stack that the hand starts is in Execute up to the Off of the hand, and the actions of the take on it go",
            before: &[
                (1_000, LOOP, ON),
                (2_200, LOOP, ON),
                (2_300, FADES, ON),
                (2_500, LOOP, r#"{"Line":[[0,50]]}"#),
                (2_800, FADES, OFF),
                (3_000, LOOP, OFF),
                (3_100, FADES, ON),
                (5_000, LOOP, ON),
            ],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[
                (1_500, level(FADES, 100)),
                (2_000, on(LOOP, None, None)),
                (3_500, level(FADES, 0)),
                (
                    4_000,
                    Deed::Off {
                        stack: LOOP,
                        at_once: false,
                    },
                ),
            ],
            end: 6_000,
            after: &[
                (1_000, LOOP, ON),
                (1_500, FADES, r#"{"Line":[[0,100]]},"over":4500"#),
                (2_000, LOOP, r#"{"On":{}},"over":4000"#),
                (3_500, FADES, r#"{"Line":[[0,0]]}"#),
                (4_000, LOOP, OFF),
                (5_000, LOOP, ON),
            ],
        },
        PassCase {
            name: "a cue stack that Execute has on from the start to the end of the pass has no action of the take between them",
            before: &[(1_000, LOOP, ON), (3_000, LOOP, OFF), (5_000, LOOP, ON)],
            on: &[(LOOP, 700)],
            masters: &[],
            start: 500,
            presses: &[],
            end: 4_000,
            after: &[(500, LOOP, r#"{"On":{"age":700}}"#), (5_000, LOOP, ON)],
        },
        PassCase {
            name: "Release all of the hand leaves the take as it is",
            before: &[
                (1_000, FADES, r#"{"Line":[[0,255]]}"#),
                (3_000, FADES, r#"{"Line":[[0,150]]}"#),
                (5_000, FADES, ON),
            ],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[(2_000, Deed::ReleaseAll)],
            end: 4_000,
            after: &[
                (1_000, FADES, r#"{"Line":[[0,255]]}"#),
                (3_000, FADES, r#"{"Line":[[0,150]]}"#),
                (5_000, FADES, ON),
            ],
        },
        PassCase {
            name: "each action of a pass goes over the take up to one time, the end of the pass",
            before: &[
                (1_000, LOOP, r#"{"On":{}},"over":2500"#),
                (1_500, FADES, ON),
                (4_500, FADES, r#"{"On":{}},"over":4500"#),
                (9_000, BRIGHT, RELEASE),
            ],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[(2_000, on(BY_GO, None, None)), (3_000, bright(90))],
            end: 4_000,
            after: &[
                (1_000, LOOP, r#"{"On":{}},"over":2500"#),
                (1_500, FADES, ON),
                (2_000, BY_GO, r#"{"On":{}},"over":2000"#),
                (
                    3_000,
                    BRIGHT,
                    r#"{"Values":[[0,{"Intensity":90}]]},"over":1000"#,
                ),
                (4_500, FADES, r#"{"On":{}},"over":4500"#),
                (9_000, BRIGHT, RELEASE),
            ],
        },
        PassCase {
            name: "the hand stops a cue stack, and its fader starts it again after the Release all of the take",
            before: &[
                (1_000, FADES, r#"{"Line":[[0,255]]}"#),
                (3_000, ALL, r#""Release all""#),
                (4_000, FADES, r#"{"Line":[[0,255]]}"#),
            ],
            on: &[],
            masters: &[],
            start: 0,
            presses: &[(2_000, level(FADES, 0))],
            end: 6_000,
            after: &[
                (1_000, FADES, r#"{"Line":[[0,255]]}"#),
                (2_000, FADES, r#"{"Line":[[0,0]]}"#),
                (3_000, ALL, r#""Release all""#),
                (4_000, FADES, r#"{"Line":[[0,255]]}"#),
            ],
        },
    ] {
        let saved = of_song(case.before);
        let pass = pass_of(&case);
        // The same use of Record live goes on in its take.
        let same = saved.with_passes(SONG, 1, slice::from_ref(&pass), true);
        assert_eq!(
            same.take(&SONG).map(AsRef::as_ref),
            Some(&take_of(case.after)),
            "{}",
            case.name
        );
        // A new use makes a new take, which starts as the take that the song plays. This one stays.
        let number = saved.free_takes().next().unwrap();
        for plays in [true, false] {
            let next = saved.with_passes(SONG, number, slice::from_ref(&pass), plays);
            let new = Take {
                name: Text::new("Take 2").unwrap(),
                ..take_of(case.after)
            };
            let takes: Vec<(u16, &Take)> = next.takes().collect();
            assert_eq!(
                takes,
                [(1, &take_of(case.before)), (2, &new)],
                "{}",
                case.name
            );
            let shown = if plays { &new } else { &take_of(case.before) };
            assert_eq!(
                next.take(&SONG).map(AsRef::as_ref),
                Some(shown),
                "{}",
                case.name
            );
            // Its plan is the plan of this take.
            let light = |saved: &Show| heard(&saved.song_show(&SONG, Some(&data)), 2_550);
            let like = if plays { &same } else { &saved };
            assert_eq!(light(&next), light(like), "{}", case.name);
        }
    }
}

/// Record live with a loop of 2 bars over an older take whose loop ended 8 ms later: the actions at
/// the end of the new loop, as the desk wrote them.
#[test]
fn a_take_has_no_rest_of_an_older_take() {
    const AT_ONCE: &str = r#"{"Off":{"at_once":true}}"#;
    const AGAIN: &str = r#"{"On":{"age":9000}}"#;
    // a flash that he held, and a press that he ended himself, each of 20 ms
    let flash = (11_000, FADES, r#"{"Held":{"length":20,"at_once":true}}"#);
    let short = [(12_000, BY_GO, ON), (12_020, BY_GO, OFF)];
    let before = [
        (1_000, LOOP, ON),
        (1_000, FADES, ON),
        (1_000, BY_GO, ON),
        (9_700, LOOP, OFF),
        // the new loop ends: BY_GO goes off, and the older take is back for 8 ms
        (10_000, LOOP, AGAIN),
        (10_000, FADES, AGAIN),
        (10_000, BY_GO, AT_ONCE),
        (10_000, LOOP, AT_ONCE),
        (10_000, FADES, AT_ONCE),
        (10_008, LOOP, AT_ONCE),
        (10_008, FADES, AGAIN),
        (10_008, FADES, AT_ONCE),
        flash,
        short[0],
        short[1],
    ];
    let after = [
        (1_000, LOOP, ON),
        (1_000, FADES, ON),
        (1_000, BY_GO, ON),
        (9_700, LOOP, OFF),
        // what came in the 8 ms comes at their end, and LOOP does not go on
        (10_008, BY_GO, AT_ONCE),
        (10_008, LOOP, AT_ONCE),
        (10_008, FADES, AGAIN),
        flash,
        short[0],
        short[1],
    ];
    let beat = Duration::from_millis(470);
    assert_eq!(take_of(&before).without_rests(beat), take_of(&after));
}

/// A pass of 1 use of Record live in a song.
struct Part<'a> {
    /// The cue stacks that are on, each with its song time and the time that it played before it, in ms.
    on: &'a [(u16, u64, u64)],
    start: u64,
    presses: Vec<(u64, Deed)>,
    end: u64,
    /// Where the song goes on after the end, when no other song had the recording between.
    then: Option<u64>,
}

#[test]
fn the_last_time_counts_when_a_part_of_a_song_plays_again() {
    let ms = Duration::from_millis;
    let name = |_| Text::new("stack").unwrap();
    let press = |stack| Deed::On {
        stack,
        full: None,
        holds: Some(ms(300)),
    };
    let up = |stack| Deed::Up {
        stack,
        at_once: false,
    };
    let off = |stack| Deed::Off {
        stack,
        at_once: false,
    };
    let blackout = |on| Deed::Blackout { on };
    let grand = |level| Deed::Master { level };
    let part = |on, start, presses, end| Part {
        on,
        start,
        presses,
        end,
        then: None,
    };
    let jumps = |then, part: Part<'static>| Part {
        then: Some(then),
        ..part
    };
    type Actions<'a> = &'a [(u32, u16, &'a str)];
    let level = |stack, level| Deed::Level { stack, level };
    let bright = |level| Deed::Value {
        target: on_heads(),
        value: Value::Intensity(level),
    };
    // a loop of 2 beats, 20 times: a pass that goes round starts and ends some ms early or late
    let lit: Vec<[(u16, u64, u64); 3]> = (1..20)
        .map(|pass| {
            let start = 4_000 + pass * 7 % 30;
            let age = |since| start - since + pass * 1_000;
            [(LOOP, 1_000), (FADES, 2_000), (BY_GO, 3_000)]
                .map(|(stack, since)| (stack, start, age(since)))
        })
        .collect();
    let goes_round = |last: Vec<(u64, Deed)>, end| -> Vec<Part<'_>> {
        let first = vec![
            (1_000, press(LOOP)),
            (1_100, Deed::Tap { stack: LOOP }),
            (2_000, press(FADES)),
            (2_100, Deed::Tap { stack: FADES }),
            (3_000, press(BY_GO)),
            (3_100, Deed::Tap { stack: BY_GO }),
            (4_200, press(BEATS)),
            (4_600, up(BEATS)),
        ];
        let first = jumps(4_007, part(&[], 0, first, 5_140));
        let passes = lit.iter().enumerate().map(|(at, on)| Part {
            on,
            start: on[0].1,
            presses: if at + 1 == lit.len() {
                last.clone()
            } else {
                vec![]
            },
            end: if at + 1 == lit.len() {
                end
            } else {
                5_000 + at as u64 * 37 % 150
            },
            then: (lit.get(at + 1)).map(|on| on[0].1),
        });
        [first].into_iter().chain(passes).collect()
    };
    let flash_last = goes_round(vec![(4_500, press(BEATS)), (4_900, up(BEATS))], 9_000);
    let off_last = goes_round(vec![(4_500, off(FADES))], 9_000);
    let in_loop = goes_round(vec![(4_200, off(FADES)), (4_300, off(BY_GO))], 4_600);
    let cases: [(&str, &[Part<'_>], Actions<'_>); 24] = [
        (
            "a loop of 2 beats, 20 times: what stays on is 1 entry, and the flash is the one of the last time",
            &flash_last,
            &[
                (1_000, LOOP, ON),
                (2_000, FADES, ON),
                (3_000, BY_GO, ON),
                (4_500, BEATS, r#"{"Held":{"length":400}}"#),
            ],
        ),
        (
            "a stop in the last time of a loop is the only one",
            &off_last,
            &[
                (1_000, LOOP, ON),
                (2_000, FADES, ON),
                (3_000, BY_GO, ON),
                (4_500, FADES, OFF),
            ],
        ),
        (
            "the recording ends in the middle of a loop: the rest of it is the time before, up to the jump",
            &in_loop,
            &[
                (1_000, LOOP, ON),
                (2_000, FADES, ON),
                (3_000, BY_GO, ON),
                (4_200, FADES, OFF),
                (4_300, BY_GO, OFF),
                (4_600, FADES, r#"{"On":{"age":20600}}"#),
                (4_600, BY_GO, r#"{"On":{"age":19600}}"#),
                (5_142, LOOP, r#"{"Off":{"at_once":true}}"#),
                (5_142, FADES, r#"{"Off":{"at_once":true}}"#),
                (5_142, BY_GO, r#"{"Off":{"at_once":true}}"#),
            ],
        ),
        (
            "a button that is down round a loop is 1 entry, up to its release",
            &[
                jumps(4_000, part(&[], 0, vec![(3_000, press(LOOP))], 5_000)),
                jumps(4_000, part(&[(LOOP, 4_000, 2_000)], 4_000, vec![], 5_000)),
                part(
                    &[(LOOP, 4_000, 3_000)],
                    4_000,
                    vec![(4_800, up(LOOP))],
                    9_000,
                ),
            ],
            &[(3_000, LOOP, ON), (4_800, LOOP, OFF)],
        ),
        (
            "a level that he moved in a loop is a level of the same entry",
            &[
                jumps(
                    4_000,
                    part(
                        &[],
                        0,
                        vec![
                            (1_000, press(LOOP)),
                            (1_100, Deed::Tap { stack: LOOP }),
                            (4_500, level(LOOP, 100)),
                        ],
                        5_000,
                    ),
                ),
                part(
                    &[(LOOP, 4_000, 4_000)],
                    4_000,
                    vec![(
                        4_000,
                        Deed::Shows {
                            stack: LOOP,
                            level: 100,
                            cues: Default::default(),
                        },
                    )],
                    9_000,
                ),
            ],
            &[(1_000, LOOP, ON), (4_000, LOOP, r#"{"Line":[[0,100]]}"#)],
        ),
        (
            "a master and a value that he set before a loop are there 1 time",
            &[
                jumps(
                    4_000,
                    part(
                        &[],
                        0,
                        vec![(1_000, grand(200)), (2_000, bright(300))],
                        5_000,
                    ),
                ),
                part(
                    &[],
                    4_000,
                    vec![(4_000, grand(200)), (4_000, bright(300))],
                    9_000,
                ),
            ],
            &[
                (1_000, GRAND, r#"{"Line":[[0,200]]}"#),
                (2_000, BRIGHT, r#"{"Values":[[0,{"Intensity":300}]]}"#),
            ],
        ),
        (
            "another program moves the deck while he holds a button: the press ends there and goes on where the song lands",
            &[
                jumps(9_000, part(&[], 0, vec![(3_000, press(LOOP))], 3_400)),
                part(
                    &[(LOOP, 9_000, 400)],
                    9_000,
                    vec![(9_300, up(LOOP))],
                    12_000,
                ),
            ],
            &[
                (3_000, LOOP, r#"{"Held":{"length":400}}"#),
                (9_000, LOOP, r#"{"On":{"age":400}}"#),
                (9_300, LOOP, OFF),
            ],
        ),
        (
            "a press just before the song jumps away is only where the song lands",
            &[
                jumps(
                    9_000,
                    part(
                        &[],
                        0,
                        vec![
                            (3_390, press(FADES)),
                            (3_392, Deed::Tap { stack: FADES }),
                            (3_392, press(LOOP)),
                        ],
                        3_400,
                    ),
                ),
                part(
                    &[(FADES, 9_000, 10), (LOOP, 9_000, 8)],
                    9_000,
                    vec![(9_300, up(LOOP)), (9_500, off(FADES))],
                    12_000,
                ),
            ],
            &[
                (9_000, FADES, r#"{"On":{"age":10}}"#),
                (9_000, LOOP, r#"{"On":{"age":8}}"#),
                (9_300, LOOP, OFF),
                (9_500, FADES, OFF),
            ],
        ),
        (
            "what the song left on does not come back where the song jumps away later",
            &[
                part(
                    &[],
                    0,
                    vec![(1_000, press(LOOP)), (1_100, Deed::Tap { stack: LOOP })],
                    5_000,
                ),
                jumps(20_000, part(&[(LOOP, 8_000, 30_000)], 8_000, vec![], 9_000)),
                part(
                    &[(LOOP, 20_000, 31_000)],
                    20_000,
                    vec![(21_000, off(LOOP))],
                    25_000,
                ),
            ],
            &[
                (1_000, LOOP, ON),
                (8_000, LOOP, r#"{"On":{"age":30000}}"#),
                (9_000, LOOP, r#"{"Off":{"at_once":true}}"#),
                (20_000, LOOP, r#"{"On":{"age":31000}}"#),
                (21_000, LOOP, OFF),
            ],
        ),
        (
            "a jump forward ends what he has on, and each master has its first level up to the next part",
            &[
                jumps(
                    8_000,
                    part(
                        &[],
                        0,
                        vec![
                            (1_000, press(LOOP)),
                            (1_100, Deed::Tap { stack: LOOP }),
                            (2_000, grand(200)),
                            (3_000, grand(100)),
                        ],
                        4_000,
                    ),
                ),
                part(
                    &[(LOOP, 8_000, 3_000)],
                    8_000,
                    vec![(9_000, off(LOOP))],
                    12_000,
                ),
            ],
            &[
                (1_000, LOOP, ON),
                (2_000, GRAND, r#"{"Line":[[0,200]]}"#),
                (3_000, GRAND, r#"{"Line":[[0,100]]}"#),
                (4_000, LOOP, r#"{"Off":{"at_once":true}}"#),
                (4_000, GRAND, r#"{"Line":[[0,200]]}"#),
                (8_000, LOOP, r#"{"On":{"age":3000}}"#),
                (9_000, LOOP, OFF),
            ],
        ),
        (
            "a jump back ends what he has on at the place where the song jumps away",
            &[
                jumps(
                    2_000,
                    part(
                        &[],
                        0,
                        vec![(1_000, press(LOOP)), (1_100, Deed::Tap { stack: LOOP })],
                        9_000,
                    ),
                ),
                part(
                    &[(LOOP, 2_000, 8_000)],
                    2_000,
                    vec![(3_000, off(LOOP))],
                    6_000,
                ),
            ],
            &[
                (1_000, LOOP, ON),
                (3_000, LOOP, OFF),
                (6_000, LOOP, r#"{"On":{"age":5000}}"#),
                (9_000, LOOP, r#"{"Off":{"at_once":true}}"#),
            ],
        ),
        (
            "Pause and Play at the same place end nothing",
            &[
                jumps(
                    4_000,
                    part(
                        &[],
                        0,
                        vec![(1_000, press(LOOP)), (1_100, Deed::Tap { stack: LOOP })],
                        4_000,
                    ),
                ),
                part(
                    &[(LOOP, 4_000, 3_000)],
                    4_000,
                    vec![(5_000, off(LOOP))],
                    9_000,
                ),
            ],
            &[(1_000, LOOP, ON), (5_000, LOOP, OFF)],
        ),
        (
            "of a loop, the take has only the last flash",
            &[
                part(&[], 0, vec![(4_000, press(LOOP)), (4_400, up(LOOP))], 5_990),
                part(
                    &[],
                    4_010,
                    vec![(4_500, press(LOOP)), (4_900, up(LOOP))],
                    5_980,
                ),
                part(
                    &[],
                    4_005,
                    vec![(5_000, press(LOOP)), (5_400, up(LOOP))],
                    5_970,
                ),
            ],
            &[(5_000, LOOP, r#"{"Held":{"length":400}}"#)],
        ),
        (
            "a cue stack that he turned off while another song had the recording is off when the song comes back",
            &[
                part(
                    &[],
                    0,
                    vec![(1_000, press(LOOP)), (1_100, Deed::Tap { stack: LOOP })],
                    5_000,
                ),
                part(
                    &[],
                    8_000,
                    vec![(9_000, press(FADES)), (9_500, up(FADES))],
                    12_000,
                ),
            ],
            &[
                (1_000, LOOP, ON),
                (8_000, LOOP, r#"{"Off":{"at_once":true}}"#),
                (9_000, FADES, r#"{"Held":{"length":500}}"#),
            ],
        ),
        (
            "a button that is down at the end of a part has an Off in each part",
            &[
                part(&[], 0, vec![(3_950, press(LOOP))], 4_000),
                part(&[(LOOP, 2_000, 50)], 2_000, vec![(2_950, up(LOOP))], 4_000),
                part(&[], 4_000, vec![], 9_000),
            ],
            &[(2_000, LOOP, r#"{"On":{"age":50}}"#), (2_950, LOOP, OFF)],
        ),
        (
            "Blackout as the last press has its Off, and the last move of the Grand Master to 0 goes",
            &[part(
                &[],
                0,
                vec![
                    (1_000, grand(200)),
                    (3_000, grand(0)),
                    (4_000, blackout(true)),
                ],
                5_000,
            )],
            &[
                (1_000, GRAND, r#"{"Line":[[0,200]]}"#),
                (4_000, DARK, ON),
                (5_000, DARK, OFF),
            ],
        ),
        (
            "after a jump back into a part and a jump forward, the rest of this part goes on as it was",
            &[
                part(
                    &[],
                    0,
                    vec![
                        (1_000, press(LOOP)),
                        (1_100, Deed::Tap { stack: LOOP }),
                        (3_000, press(FADES)),
                        (3_400, up(FADES)),
                        (8_000, off(LOOP)),
                    ],
                    9_000,
                ),
                part(
                    &[],
                    2_500,
                    vec![(4_000, press(FADES)), (4_500, up(FADES))],
                    6_000,
                ),
            ],
            &[
                (1_000, LOOP, ON),
                (2_500, LOOP, r#"{"Off":{"at_once":true}}"#),
                (4_000, FADES, r#"{"Held":{"length":500}}"#),
                (6_000, LOOP, r#"{"On":{"age":5000}}"#),
                (8_000, LOOP, OFF),
            ],
        ),
        (
            "a cue stack that he started before the song became the master song starts there, and not in a part that is recorded",
            &[
                part(
                    &[],
                    0,
                    vec![(1_000, press(LOOP)), (1_100, Deed::Tap { stack: LOOP })],
                    2_000,
                ),
                part(&[(LOOP, 1_000, 0), (FADES, 2_500, 0)], 4_000, vec![], 9_000),
            ],
            &[
                (1_000, LOOP, ON),
                (2_000, LOOP, r#"{"On":{"age":1000}}"#),
                (2_500, FADES, ON),
            ],
        ),
        (
            "a press just before a jump back is for the beat after it",
            &[
                part(&[], 0, vec![(3_970, press(LOOP)), (4_400, up(LOOP))], 8_000),
                part(&[], 4_000, vec![], 8_000),
            ],
            &[],
        ),
        (
            "Release all stops what he has on",
            &[part(
                &[(LOOP, 0, 0)],
                0,
                vec![
                    (3_000, Deed::ReleaseAll),
                    (4_000, press(FADES)),
                    (4_500, up(FADES)),
                ],
                5_000,
            )],
            &[
                (0, LOOP, ON),
                (3_000, LOOP, r#"{"Off":{"at_once":true}}"#),
                (4_000, FADES, r#"{"Held":{"length":500}}"#),
            ],
        ),
        (
            "what he starts and stops while the song stands is not in the take, and what he had on before it stops there",
            &[part(
                &[(LOOP, 0, 0)],
                0,
                vec![
                    (3_000, press(FADES)),
                    (
                        3_000,
                        Deed::Level {
                            stack: FADES,
                            level: 100,
                        },
                    ),
                    (3_000, off(FADES)),
                    (3_000, press(FADES)),
                    (3_000, up(FADES)),
                    (3_000, blackout(true)),
                    (3_000, blackout(false)),
                    (
                        3_000,
                        Deed::Value {
                            target: Target::Fixture { fixture: 1 },
                            value: Value::Intensity(65_535),
                        },
                    ),
                    (
                        3_000,
                        Deed::Release {
                            target: None,
                            property: None,
                        },
                    ),
                    (3_000, off(LOOP)),
                    (3_000, press(LOOP)),
                    (3_000, off(LOOP)),
                ],
                3_000,
            )],
            &[(0, LOOP, ON), (3_000, LOOP, OFF)],
        ),
        (
            "what is on when the song goes on starts where the song stood",
            &[part(
                &[],
                0,
                vec![
                    (3_000, press(FADES)),
                    (3_000, off(FADES)),
                    (3_000, press(FADES)),
                    (3_000, Deed::Tap { stack: FADES }),
                ],
                5_000,
            )],
            &[(3_000, FADES, ON)],
        ),
        (
            "what he starts while the song stands is not at this place in the take when the song then jumps away",
            &[
                jumps(
                    8_000,
                    part(
                        &[],
                        0,
                        vec![(3_000, press(FADES)), (3_000, Deed::Tap { stack: FADES })],
                        3_000,
                    ),
                ),
                part(&[(FADES, 8_000, 0)], 8_000, vec![], 9_000),
            ],
            &[(8_000, FADES, ON)],
        ),
        (
            "a cue stack that is not in the show any more does nothing",
            &[part(
                &[],
                0,
                vec![(1_000, press(99)), (1_500, up(99))],
                5_000,
            )],
            &[(1_000, GONE, r#"{"Held":{"length":500}}"#)],
        ),
    ];
    let saved = stacks(&patch());
    let data = song_of(0, 2000, &PHASES);
    for (case, parts, after) in cases {
        let passes: Vec<Pass> = (parts.iter())
            .map(|part| {
                let on =
                    (part.on.iter()).map(|&(stack, at, age)| (stack, name(stack), ms(at), ms(age)));
                let mut pass = Pass::starting(ms(part.start), on);
                for (at, deed) in &part.presses {
                    pass.press(ms(*at), deed.clone(), name);
                }
                pass.end(ms(part.end));
                if let Some(then) = part.then {
                    pass.goes_on_at(ms(then));
                }
                pass
            })
            .collect();
        let next = saved.with_passes(SONG, 1, &passes, true);
        let take = next.take(&SONG).unwrap();
        let said = |take: &Take| -> Vec<_> {
            (take.actions.iter())
                .map(|action| {
                    let mut thing = take.things[usize::from(action.thing)].clone();
                    if let Thing::Stack { name, .. } = &mut thing {
                        *name = Text::default();
                    }
                    (action.at, thing, action.did.clone())
                })
                .collect()
        };
        assert_eq!(said(take), said(&take_of(after)), "{case}");
        // 2 entries of a cue stack never touch, and none has the length 0
        let times = (next.song_show(&SONG, Some(&data))).take_times(take);
        for (at, one) in times.iter().enumerate() {
            let ends = one.end.unwrap_or(u32::MAX);
            let next = times.get(at + 1).filter(|next| next.thing == one.thing);
            assert!(
                one.start < ends && next.is_none_or(|next| ends < next.start),
                "{case}: {times:?}"
            );
        }
    }
}

/// The values of a fader are exact (RECORD-LIVE): the group master of the take has each level that
/// the desk got, at the time of it. A line has only the points that this needs.
#[test]
fn the_line_of_a_fader_gives_back_each_level_that_the_desk_got() {
    /// A gesture: the time from one level to the next in ms, how many levels, each level, and the
    /// most points that its lines need: one for each level, and one more for each rest.
    type Gesture<'a> = (&'a str, u32, u32, fn(u32) -> f64, usize);
    let gestures: [Gesture<'_>; 5] = [
        (
            "an even move over the full range",
            10,
            256,
            |at| f64::from(at),
            // it leaves 0 in a step
            4,
        ),
        (
            "a move with a soft start and a soft end",
            7,
            300,
            |at| 127.5 - 127.5 * (f64::from(at) / 95.5).cos(),
            300,
        ),
        ("a slow move", 90, 120, |at| f64::from(at / 7), 120),
        (
            "a shake with a new direction at each level",
            13,
            700,
            |at| f64::from(at * 97 % 256),
            700,
        ),
        (
            "steps with a rest between them",
            350,
            60,
            |at| f64::from(at * 41 % 256),
            120,
        ),
    ];
    let saved = stacks(&patch());
    let group = Text::new("Heads").unwrap();
    for (name, step, count, level, most) in gestures {
        let got: Vec<(u64, u8)> = (0..count)
            .map(|at| (u64::from(500 + at * step), (level(at) + 0.5) as u8))
            .collect();
        let mut pass = Pass::starting(Duration::ZERO, []);
        for (at, level) in &got {
            let deed = Deed::GroupMaster {
                group,
                level: *level,
            };
            pass.press(Duration::from_millis(*at), deed, |_| group);
        }
        let saved = saved.with_passes(SONG, 1, &[pass], true);
        let show = saved.song_show(&SONG, None);
        let wrong: Vec<(u64, u8, Vec<String>)> = (got.iter())
            .map(|&(at, level)| (at, level, heard(&show, at)))
            .filter(|(_, level, heard)| *heard != [format!("Group master {level}")])
            .collect();
        assert_eq!(
            wrong,
            [],
            "{name}: the levels that the take does not give back"
        );
        let points: usize = (saved.take(&SONG).unwrap().actions.iter())
            .map(|action| {
                let Did::Line(line) = &action.did else {
                    panic!("{name}: {action:?} is no level");
                };
                line.points().len()
            })
            .sum();
        assert!(points <= most, "{name}: {points} points for {count} levels");
    }
}

/// An edit of a take, and what it gives.
struct EditCase<'a> {
    name: &'a str,
    edit: TakeEdit,
    /// The actions of the take after the edit, or why the desk refuses it.
    after: Result<&'a [(u32, u16, &'a str)], Refusal>,
}

/// The edits of a take (RECORD-LIVE), and the choice of the take that a song plays.
#[test]
fn an_edit_of_a_take_gives_the_take_that_the_song_plays_from_then_on() {
    const HALF: &str = r#"{"Held":{"length":500}}"#;
    const LINE: &str = r#"{"Line":[[0,0],[1000,200]]}"#;
    /// It goes over the take up to 5 s, the end of its pass.
    const OF_PASS: &str = r#"{"On":{}},"over":3000"#;
    const BEFORE: [(u32, u16, &str); 7] = [
        (1_000, LOOP, HALF),
        (2_000, FADES, OF_PASS),
        (3_000, HEADS, LINE),
        (4_000, LOOP, ON),
        (5_000, GONE, ON),
        (6_000, GONE, OFF),
        (7_000, RED, APPLY),
    ];
    /// `BEFORE` with the action `place` in another form.
    fn with(place: usize, did: &str) -> Vec<(u32, u16, &str)> {
        let mut actions = BEFORE.to_vec();
        actions[place].2 = did;
        actions
    }
    let no = Err(Refusal::NotACommand);
    let runs = |runs: &[(u16, u16)]| ActionRuns::new(runs);
    let moved = |by, actions: &[(u16, u16)]| TakeEdit::Move {
        actions: runs(actions),
        by,
    };
    let delete = |actions: &[(u16, u16)]| TakeEdit::Delete {
        actions: runs(actions),
    };
    let length = |action, length| TakeEdit::Length { action, length };
    let start = |action, at| TakeEdit::Start { action, at };
    let off = |action, at| TakeEdit::Off { action, at };
    let points = |action, (first, last), by, up| TakeEdit::MovePoints {
        action,
        first,
        last,
        by,
        up,
    };
    let add = |action, ms| TakeEdit::AddPoint { action, ms };
    let remove = |action, (first, last)| TakeEdit::RemovePoints {
        action,
        first,
        last,
    };
    let give = |thing, stack| TakeEdit::Give { thing, stack };

    let patch = lit_patch();
    let show = |takes: &[u16]| SongShow {
        takes: takes.to_vec(),
        plays: Some(1),
        ..SongShow::default()
    };
    let only_red = [(500, RED, APPLY), (1_500, HELD, RELEASE)];
    let saved = stacks(&patch)
        .with_takes([(1, take_of(&BEFORE)), (2, take_of(&only_red))])
        .and_then(|saved| saved.with_song_shows([(SONG, show(&[1, 2]))], &patch))
        .unwrap();
    let plays = |saved: &Show, at| heard(&saved.song_show(&SONG, None), at);
    let red_is_on = |saved: &Show, at| plays(saved, at).contains(&format!("TakeValues at {at}"));
    for case in [
        EditCase {
            name: "an action goes to a later place, past the ones after it",
            edit: moved(2_500, &[(1, 1)]),
            after: Ok(&[
                BEFORE[0],
                BEFORE[2],
                BEFORE[3],
                (4_500, FADES, r#"{"On":{}},"over":500"#),
                BEFORE[4],
                BEFORE[5],
                BEFORE[6],
            ]),
        },
        EditCase {
            name: "2 runs of actions go the same way, up to the start of the song",
            edit: moved(-1_000, &[(0, 1), (6, 6)]),
            after: Ok(&[
                (0, LOOP, HALF),
                (1_000, FADES, r#"{"On":{}},"over":4000"#),
                BEFORE[2],
                BEFORE[3],
                BEFORE[4],
                BEFORE[5],
                (6_000, RED, APPLY),
            ]),
        },
        EditCase {
            name: "an action that goes to the end of its pass is a normal one of the take",
            edit: moved(3_000, &[(1, 1)]),
            after: Ok(&[
                BEFORE[0],
                BEFORE[2],
                BEFORE[3],
                (5_000, FADES, ON),
                BEFORE[4],
                BEFORE[5],
                BEFORE[6],
            ]),
        },
        EditCase {
            name: "no action goes before the start of the song",
            edit: moved(-1_001, &[(0, 1)]),
            after: no,
        },
        EditCase {
            name: "a move of no action",
            edit: moved(100, &[]),
            after: no,
        },
        EditCase {
            name: "a move of an action that the take does not have",
            edit: moved(100, &[(6, 7)]),
            after: no,
        },
        EditCase {
            name: "2 runs of actions go away, and the others stay",
            edit: delete(&[(0, 1), (4, 6)]),
            after: Ok(&[BEFORE[2], BEFORE[3]]),
        },
        EditCase {
            name: "a held press gets another length",
            edit: length(0, 900),
            after: Ok(&with(0, r#"{"Held":{"length":900}}"#)),
        },
        EditCase {
            name: "a held press with no length",
            edit: length(0, 0),
            after: no,
        },
        EditCase {
            name: "the length of an action that is no held press",
            edit: length(1, 900),
            after: no,
        },
        EditCase {
            name: "a held press starts later and keeps its release",
            edit: start(0, 1_200),
            after: Ok(&{
                let mut after = with(0, r#"{"Held":{"length":300}}"#);
                after[0].0 = 1_200;
                after
            }),
        },
        EditCase {
            name: "a held press starts after its release",
            edit: start(0, 1_500),
            after: no,
        },
        EditCase {
            name: "the start of a press that he did not hold",
            edit: start(1, 2_100),
            after: no,
        },
        EditCase {
            name: "a cue stack with no Off gets one",
            edit: off(3, 6_500),
            after: Ok(&{
                let mut after = BEFORE.to_vec();
                after.insert(6, (6_500, LOOP, OFF));
                after
            }),
        },
        EditCase {
            name: "an Off in the pass that has its cue stack over the take is over it too",
            edit: off(1, 2_500),
            after: Ok(&{
                let mut after = BEFORE.to_vec();
                after.insert(2, (2_500, FADES, r#"{"Off":{}},"over":2500"#));
                after
            }),
        },
        EditCase {
            name: "an Off before its On",
            edit: off(3, 4_000),
            after: no,
        },
        EditCase {
            name: "an Off for a line",
            edit: off(2, 4_000),
            after: no,
        },
        EditCase {
            name: "a point goes to another time and level",
            edit: points(2, (1, 1), 500, -100),
            after: Ok(&with(2, r#"{"Line":[[0,0],[1500,100]]}"#)),
        },
        EditCase {
            name: "the first point keeps its time, and a level goes up to 255",
            edit: points(2, (0, 1), 400, 60),
            after: Ok(&with(2, r#"{"Line":[[0,60],[1400,255]]}"#)),
        },
        EditCase {
            name: "a point stays after the one before it",
            edit: points(2, (1, 1), -1_000, 0),
            after: no,
        },
        EditCase {
            name: "a point that the line does not have",
            edit: points(2, (1, 2), 1_000, 0),
            after: no,
        },
        EditCase {
            name: "a point of an action that is no line",
            edit: points(1, (0, 0), 0, 100),
            after: no,
        },
        EditCase {
            name: "a new point has the level of the line there",
            edit: add(2, 500),
            after: Ok(&with(2, r#"{"Line":[[0,0],[500,100],[1000,200]]}"#)),
        },
        EditCase {
            name: "a new point at the time of another one",
            edit: add(2, 1_000),
            after: no,
        },
        EditCase {
            name: "a point goes away",
            edit: remove(2, (1, 1)),
            after: Ok(&with(2, r#"{"Line":[[0,0]]}"#)),
        },
        EditCase {
            name: "the first point of a line stays",
            edit: remove(2, (0, 1)),
            after: no,
        },
        EditCase {
            name: "the actions of a cue stack that is not in the show go to one that the take has already",
            edit: give(GONE, LOOP),
            after: Ok(&[
                BEFORE[0],
                BEFORE[1],
                BEFORE[2],
                BEFORE[3],
                (5_000, LOOP, ON),
                (6_000, LOOP, OFF),
                BEFORE[6],
            ]),
        },
        EditCase {
            name: "a cue stack of the show keeps its actions",
            edit: give(FADES, LOOP),
            after: no,
        },
        EditCase {
            name: "no actions go to a cue stack that is not in the show",
            edit: give(GONE, 99),
            after: no,
        },
    ] {
        let edited = saved.with_take_edit(1, case.edit, &patch);
        assert_eq!(
            edited.map(|saved| saved.take(&SONG).unwrap().actions.clone()),
            case.after.map(|after| take_of(after).actions),
            "{}",
            case.name
        );
    }

    // The plan of the song follows, also for a palette.
    let later = saved
        .with_take_edit(1, moved(500, &[(6, 6)]), &patch)
        .unwrap();
    let red_at = |saved: &Show| [7_200, 7_600].map(|at| red_is_on(saved, at));
    assert_eq!(red_at(&saved), [true, true]);
    assert_eq!(red_at(&later), [false, true]);

    // Each cue stack that the take has on keeps the place of its FX in the next form of the take, also
    // where the pass that has it over the take ends, at 5 s. A new one gets the lowest free place.
    let [first, fades, last] = [BEFORE[0], BEFORE[1], BEFORE[3]];
    let [beats, by_go, random] =
        [(500, BEATS), (600, BY_GO), (700, RANDOM)].map(|(at, stack)| (at, stack, ON));
    let mut before: Option<Arc<Plan>> = None;
    for (name, actions, places) in [
        (
            "each run has its number",
            &[first, fades, last][..],
            &[(FADES, 1), (LOOP, 2)][..],
        ),
        (
            "the first run goes",
            &[fades, last],
            &[(FADES, 1), (LOOP, 2)],
        ),
        (
            "2 new runs come before them",
            &[beats, by_go, fades, last],
            &[(BEATS, 0), (FADES, 1), (LOOP, 2), (BY_GO, 3)],
        ),
        (
            "2 runs go, and a new one comes",
            &[by_go, random, last],
            &[(RANDOM, 0), (LOOP, 2), (BY_GO, 3)],
        ),
    ] {
        let saved = saved.with_takes([(1, take_of(actions))]).unwrap();
        let mut plan = saved.song_show(&SONG, None);
        if let Some(before) = &before {
            plan = plan.after(before);
        }
        for at in [4_900, 5_100] {
            let mut found: Vec<_> = (plan.sounding(Since::from(Duration::from_millis(at))))
                .map(|part| (part.plan.stack().unwrap(), part.fx_of.unwrap().place))
                .collect();
            found.sort_by_key(|(_, place)| *place);
            assert_eq!(found, places, "{name}, at {at} ms");
        }
        before = Some(plan);
    }

    // A cue stack that the take does not have yet takes the place of the one that is not in the show.
    let gone = r#"{"name":"Take 1","things":[{"Stack":{"name":"old"}}],"actions":[{"at":2000,"thing":0,"did":{"On":{}}}]}"#;
    let given = saved
        .with_takes([(1, serde_json::from_str(gone).unwrap())])
        .and_then(|saved| saved.with_take_edit(1, give(0, LOOP), &patch))
        .unwrap();
    assert_eq!(given.take(&SONG).unwrap().things, take_of(&[]).things[1..2]);
    assert_eq!(plays(&given, 2_100), ["Take 1.1 at 100"]);

    // The song plays another one of its takes, or none.
    let choose = |song, take| saved.with_chosen_take(song, take, &patch);
    let other = choose(SONG, Some(2)).unwrap();
    assert!(red_is_on(&other, 1_000));
    assert_eq!(plays(&other, 2_100), [""; 0]);
    assert_eq!(plays(&choose(SONG, None).unwrap(), 2_100), [""; 0]);
    for (song, take) in [(SONG, 3), ([8; 32], 1)] {
        assert_eq!(choose(song, Some(take)).err(), Some(Refusal::NotACommand));
    }
    let edit = moved(100, &[(0, 0)]);
    assert_eq!(
        saved.with_take_edit(3, edit, &patch).err(),
        Some(Refusal::NotACommand),
        "a take that is not in the show"
    );
}

struct CueEditCase<'a, 'b> {
    name: &'a str,
    edit: SongCueEdit,
    /// Where the Playhead is, in ms. Only a new cue asks it.
    playhead: Option<u64>,
    /// The phases of the song: `None` for a song with no data.
    data: Option<&'a PhaseMap>,
    /// The cues after the edit with their numbers, in the order of their song time, or why the desk
    /// refuses it.
    after: Result<&'b [(u16, SongCue)], Refusal>,
}

/// The edits of the cues of a song (SONG-CUES). A cue has its number in the list of the song, and an
/// edit of a cue gives no other cue another number.
#[test]
fn an_edit_of_a_cue_gives_it_its_place_in_the_phase_that_holds_it() {
    let patch = patch();
    let data = song_of(0, 2000, &PHASES);
    let looped = |time, length| timed(time, length, LOOP);
    let in_the_drop = in_drop(1, 1_000, looped(11_000, 2_000));
    let free = timed(61_000, 500, FADES);
    let whole = stacks(&patch)
        .with_song_shows(
            [(
                SONG,
                SongShow {
                    cues: vec![free, in_the_drop],
                    ..SongShow::default()
                },
            )],
            &patch,
        )
        .unwrap();
    let strobe = json!({"rows": [], "fx": [{"on": [{"kind": "Group", "id": 0}], "fx": {"Own": {
        "layers": [{"key": 1, "draws": {"Script": "shapestrobe.js"}}], "drives": ["Intensity"], "white": "Rgb"}}}]});
    let new = SavedCue {
        stack: STROBE,
        name: Text::new("stack").unwrap(),
        cue: red(seconds(1)),
        groups: Vec::new(),
        shows: Default::default(),
    };
    let whole = whole
        .put(new, &patch)
        .and_then(|saved| saved.set_cue((STROBE, 1), "values", strobe, &patch))
        .unwrap();
    let add = |stacks: &[(u16, u16)]| SongCueEdit::Add {
        stacks: StackRuns::new(stacks),
        at: None,
    };
    let place = |cue, start, end| SongCueEdit::Place { cue, start, end };
    let no = Err(Refusal::NotACommand);
    let song = Some(&data);
    let edit_at = |whole: &Show, data, playhead: Option<u64>, edit| {
        let playhead = playhead.map(Duration::from_millis);
        whole.with_song_cue_edit(&SONG, data, playhead, edit, &patch)
    };
    let edit = |whole: &Show, data, edit| edit_at(whole, data, None, edit);
    for case in [
        CueEditCase {
            name: "each cue stack gets a cue at the nearest bar, up to the end of the phase",
            edit: add(&[(1, 2)]),
            playhead: Some(15_000),
            data: song,
            after: Ok(&[
                (1, in_the_drop),
                (2, in_drop(1, 6_000, looped(16_000, 4_000))),
                (3, in_drop(1, 6_000, timed(16_000, 4_000, FADES))),
                (0, free),
            ]),
        },
        CueEditCase {
            name: "a new cue at a time goes to its nearest bar, and not to the Playhead",
            edit: SongCueEdit::Add {
                stacks: StackRuns::new(&[(1, 1)]),
                at: Some(15_000),
            },
            playhead: Some(60_000),
            data: song,
            after: Ok(&[
                (1, in_the_drop),
                (2, in_drop(1, 6_000, looped(16_000, 4_000))),
                (0, free),
            ]),
        },
        CueEditCase {
            name: "a cue stack whose cues have the Strobe FX starts with 2 bars",
            edit: add(&[(STROBE, STROBE)]),
            playhead: Some(60_000),
            data: song,
            after: Ok(&[
                (1, in_the_drop),
                (2, timed(60_000, 4_000, STROBE)),
                (0, free),
            ]),
        },
        CueEditCase {
            name: "the song starts a cue stack with the Fade in of the cue",
            edit: SongCueEdit::FadeIn {
                cue: 1,
                seconds: Some(seconds(2)),
            },
            playhead: None,
            data: song,
            after: Ok(&[
                (
                    1,
                    SongCue {
                        fade_in: Some(seconds(2)),
                        ..in_the_drop
                    },
                ),
                (0, free),
            ]),
        },
        CueEditCase {
            name: "in no phase, a new cue lasts 4 bars of the song",
            edit: add(&[(1, 1)]),
            playhead: Some(60_000),
            data: song,
            after: Ok(&[(1, in_the_drop), (2, looped(60_000, 8_000)), (0, free)]),
        },
        CueEditCase {
            name: "in a song with no data, a beat lasts 1 s",
            edit: add(&[(1, 1)]),
            playhead: Some(14_000),
            data: None,
            after: Ok(&[(1, in_the_drop), (2, looped(14_000, 16_000)), (0, free)]),
        },
        CueEditCase {
            name: "a cue stack does not get a second cue where it plays already",
            edit: add(&[(1, 1)]),
            playhead: Some(3_000),
            data: None,
            after: Err(Refusal::PlaysThere),
        },
        CueEditCase {
            name: "a cue plays a cue stack that the show has",
            edit: add(&[(1, 1), (99, 99)]),
            playhead: Some(16_000),
            data: song,
            after: Err(Refusal::NoSuchStack),
        },
        CueEditCase {
            name: "a cue that goes to another phase belongs to that phase, and keeps its number",
            edit: place(0, 5_000, 6_000),
            playhead: None,
            data: song,
            after: Ok(&[
                (
                    0,
                    SongCue {
                        phase: Some(CuePhase {
                            label: PhaseLabel::Intro,
                            number: 1,
                            offset: 5_000,
                        }),
                        ..timed(5_000, 1_000, FADES)
                    },
                ),
                (1, in_the_drop),
            ]),
        },
        CueEditCase {
            name: "a cue that goes out of the phases belongs to none",
            edit: place(1, 62_000, 63_000),
            playhead: None,
            data: song,
            after: Ok(&[(0, free), (1, looped(62_000, 1_000))]),
        },
        CueEditCase {
            name: "a cue has a length",
            edit: place(1, 12_000, 12_000),
            playhead: None,
            data: song,
            after: no,
        },
        CueEditCase {
            name: "a place for a cue that the song does not have",
            edit: place(2, 12_000, 13_000),
            playhead: None,
            data: song,
            after: no,
        },
        CueEditCase {
            name: "a copy has the same distance from the start of the next phase with the label",
            edit: SongCueEdit::Copy { cue: 1 },
            playhead: None,
            data: song,
            after: Ok(&[
                (1, in_the_drop),
                (2, in_drop(2, 1_000, looped(23_000, 2_000))),
                (0, free),
            ]),
        },
        CueEditCase {
            name: "a cue with no phase has no next phase",
            edit: SongCueEdit::Copy { cue: 0 },
            playhead: None,
            data: song,
            after: Err(Refusal::NoNextPhase),
        },
        CueEditCase {
            name: "a deleted cue is gone, and the other one stays",
            edit: SongCueEdit::Delete { cue: 0 },
            playhead: None,
            data: song,
            after: Ok(&[(0, in_the_drop)]),
        },
        CueEditCase {
            name: "Delete of a cue that the song does not have",
            edit: SongCueEdit::Delete { cue: 2 },
            playhead: None,
            data: song,
            after: no,
        },
        CueEditCase {
            name: "Pin of a cue that the song does not have",
            edit: SongCueEdit::Pin { cue: 2, on: true },
            playhead: None,
            data: song,
            after: no,
        },
    ] {
        let edited = edit_at(&whole, case.data, case.playhead, case.edit);
        assert_eq!(
            edited.map(|whole| whole.song_cues(&SONG, case.data)),
            case.after.map(<[_]>::to_vec),
            "{}",
            case.name
        );
    }

    // A new cue needs the Playhead. In the first bar it starts at the first beat, and not at the
    // start of the song.
    let new = add(&[(1, 1)]);
    assert_eq!(
        edit(&whole, song, new.clone()).err(),
        Some(Refusal::NotACommand)
    );
    let pickup = song_of(1_000, 2000, &PHASES);
    let first = edit_at(&whole, Some(&pickup), Some(1_900), new).unwrap();
    assert_eq!(first.song_cues(&SONG, Some(&pickup))[0].1.time, 1_000);

    // The show of the song follows the edit.
    let copied = edit(&whole, song, SongCueEdit::Copy { cue: 1 }).unwrap();
    let plays = |whole: &Show, at| heard(&whole.song_show(&SONG, Some(&data)), at);
    assert_eq!(plays(&whole, 23_100), [""; 0]);
    assert_eq!(plays(&copied, 23_100), ["Cues 1.1 at 100"]);

    // The last Drop has no next one.
    assert_eq!(
        edit(&copied, song, SongCueEdit::Copy { cue: 2 }).err(),
        Some(Refusal::NoNextPhase)
    );

    // The second Drop is 2 s shorter than the first one. A copy ends with it at the latest, and the desk
    // refuses a copy that would start after it.
    let placed = |start, end| edit(&whole, song, place(1, start, end)).unwrap();
    let full = edit(&placed(10_000, 20_000), song, SongCueEdit::Copy { cue: 1 }).unwrap();
    assert_eq!(
        full.song_cues(&SONG, song)[1],
        (2, in_drop(2, 0, looped(22_000, 8_000)))
    );
    let late = edit(&placed(19_000, 20_000), song, SongCueEdit::Copy { cue: 1 });
    assert!(late.is_err(), "the second Drop has no place at 9 s");

    // Pin holds a cue at the place where it plays, also after its border moved. With no Pin it goes
    // with the border again, from the place where it was pinned.
    let border = |whole: &Show, from, to| {
        whole
            .with_phase_change(&SONG, &data, PhaseChange::Move { from, to })
            .unwrap()
    };
    let time_of = |whole: &Show| {
        let cues = whole.song_cues(&SONG, Some(&data));
        cues.iter().find(|(cue, _)| *cue == 1).unwrap().1.time
    };
    let pin = |whole: &Show, on| edit(whole, song, SongCueEdit::Pin { cue: 1, on }).unwrap();
    let held = pin(&border(&whole, 5, 6), true);
    assert_eq!(time_of(&held), 13_000);
    let back = border(&held, 6, 5);
    assert_eq!(time_of(&back), 13_000, "a pinned cue keeps its time");
    let let_go = border(&pin(&back, false), 5, 6);
    assert_eq!(time_of(&let_go), 15_000, "a cue goes with its phase");

    // After the data got the corrections of the edit, a cue goes with its phase from the place that
    // it had then, also past its old end.
    let long = &song_of(
        0,
        2000,
        &[
            (PhaseLabel::Intro, 0..5),
            (PhaseLabel::Drop, 5..10),
            (PhaseLabel::Outro, 10..30),
        ],
    );
    let correction = |start, end, label| Correction {
        start,
        end,
        label,
        changed: false,
    };
    let saved = &PhaseMap {
        saved: vec![
            correction(0, 12_000, PhaseLabel::Intro),
            correction(12_000, 20_000, PhaseLabel::Drop),
        ],
        ..long.clone()
    };
    let moved = |whole: &Show, data, from, to| {
        let change = PhaseChange::Move { from, to };
        whole.with_phase_change(&SONG, data, change).unwrap()
    };
    let start_of = |whole: &Show| {
        let cues = whole.song_cues(&SONG, Some(saved));
        cues.iter().find(|(cue, _)| *cue == 1).unwrap().1.time
    };
    let edited = moved(&whole, long, 5, 6).with_data_corrected(&SONG, &long.saved, &saved.saved);
    assert_eq!(start_of(&edited), 13_000, "after the edit");
    let far = moved(&moved(&edited, saved, 10, 15), saved, 6, 12);
    assert_eq!(start_of(&far), 25_000, "with its phase past the old end");

    // A cue from before the first phase belongs to the phase that holds its start, once there is one.
    // The new phases move no cue. Then the cue goes with its border, and a pinned one stays.
    let bars = &PhaseMap {
        phases: Vec::new(),
        ..data.clone()
    };
    let put = |at, label| PhaseChange::Put { at, label };
    let in_new_drop = Some(CuePhase {
        label: PhaseLabel::Drop,
        number: 1,
        offset: 4_000,
    });
    for (name, early, moved) in [
        ("a cue", looped(8_000, 4_000), 10_000),
        ("a pinned cue", pinned(looped(8_000, 4_000)), 8_000),
    ] {
        let change = |whole: &Show, change| whole.with_phase_change(&SONG, bars, change).unwrap();
        let show = SongShow {
            cues: vec![early],
            ..SongShow::default()
        };
        let before = stacks(&patch)
            .with_song_shows([(SONG, show)], &patch)
            .unwrap();
        let cue_of = |whole: &Show| whole.song_cues(&SONG, Some(bars))[0].1;
        assert!(cue_of(&before) == early, "{name}, with no phase");
        let first = change(&before, put(0, PhaseLabel::Intro));
        assert_eq!(cue_of(&first).time, 8_000, "{name}, after the first phase");
        let drop = change(&first, put(2, PhaseLabel::Drop));
        let new = cue_of(&drop);
        assert_eq!(
            (new.time, new.length),
            (8_000, early.length),
            "{name}, new Drop"
        );
        let later = change(&drop, PhaseChange::Move { from: 2, to: 3 });
        let start = |whole: &Show| (cue_of(whole).time, cue_of(whole).length);
        assert_eq!(start(&later), (moved, early.length), "{name}, later border");
        let starts = |whole: &Show, at| !heard(&whole.song_show(&SONG, Some(bars)), at).is_empty();
        assert!(starts(&drop, 8_100), "{name} gives light at 8.1 s");
        assert_eq!(starts(&later, 8_100), moved == 8_000, "{name}, at 8.1 s");
        assert!(starts(&later, 10_100), "{name} gives light at 10.1 s");
        assert_eq!(new.phase, in_new_drop, "{name}, the phase that holds it");
    }
}
