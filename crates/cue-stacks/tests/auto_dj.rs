//! The cue stack that a rule selects for each part of a song: Drop 0-34, Breakdown 34-42, Drop 42-58, with
//! bars of 2 s.

use cue_stacks::{PhaseMap, Show, SongMaps};
use engine_core::PhaseLabel::{Breakdown, Drop};
use engine_core::{Lights, Since, SongCueEdit, TimeUnit, Universes};
use rig::Patch;
use serde_json::{Value, json};
use show::Edit;
use std::time::Duration;

const SONG: [u8; 32] = [7; 32];

fn song() -> PhaseMap {
    let bars: Vec<Duration> = (0..=58).map(|bar| Duration::from_secs(bar * 2)).collect();
    PhaseMap {
        phases: [(Drop, 0, 34), (Breakdown, 34, 42), (Drop, 42, 58)]
            .map(|(label, start, end)| (label, bars[start]..bars[end]))
            .into(),
        bars,
        beat: Duration::from_millis(500),
        saved: Vec::new(),
    }
}

/// A show with the cue stacks 1 to 3, each with a cue with a Fade in of 2 s, and 1 rule that selects from them in the phases `is`.
fn show(is: Option<&str>, pick: &str, every: Option<u16>) -> Show {
    let stacks = (1..=3).flat_map(|new| {
        [
            json!({ "Put": { "new": new, "is": { "Stack": { "name": format!("Stack {new}") } } } }),
            json!({ "Put": { "new": new + 3, "is": { "Cue": { "stack": { "New": new }, "fade_in": 2 } } } }),
        ]
    });
    let place = json!({ "path": [{ "is": is }], "at": 0 });
    let rule = json!({ "place": place, "stacks": [1, 2, 3], "pick": pick, "every": every });
    let rule = json!({ "Put": { "new": 7, "is": { "Rule": rule } } });
    let edits: Vec<Edit> = stacks
        .chain([rule])
        .map(|edit: Value| serde_json::from_value(edit).unwrap())
        .collect();
    let patch = Patch::new(Universes::new(1).unwrap(), Lights::new(32).unwrap());
    Show::new().changed(&edits, &patch).unwrap().0
}

/// The bars of each choice with a cue stack, and the cue stack.
fn choices(show: &Show, song: &[u8; 32], data: Option<&PhaseMap>) -> Vec<(u32, u32, u16)> {
    let choices = show.rules_in(song, data).choices.into_iter();
    choices
        .filter_map(|choice| Some((choice.bars.start, choice.bars.end, choice.stack?)))
        .collect()
}

#[test]
fn a_rule_selects_for_each_phase_or_again_after_its_bars() {
    let in_order = [
        (None, vec![(0, 34, 1), (42, 58, 2)]),
        (Some(16), vec![(0, 16, 1), (16, 34, 2), (42, 58, 3)]),
        (
            Some(8),
            vec![
                (0, 8, 1),
                (8, 16, 2),
                (16, 24, 3),
                (24, 34, 1),
                (42, 50, 2),
                (50, 58, 3),
            ],
        ),
    ];
    for (every, expected) in in_order {
        let show = show(Some("Drop"), "InOrder", every);
        assert_eq!(choices(&show, &SONG, Some(&song())), expected, "{every:?}");
    }
    for pick in ["Random", "NoRepeat"] {
        let of = |song_hash| {
            let show = show(Some("Drop"), pick, Some(1));
            let stacks = choices(&show, &song_hash, Some(&song())).into_iter();
            stacks.map(|(.., stack)| stack).collect::<Vec<u16>>()
        };
        let stacks = of(SONG);
        assert_eq!(stacks, of(SONG), "{pick}: the same song has the same plan");
        assert_ne!(stacks, of([8; 32]), "{pick}: another song has another plan");
        assert!([1, 2, 3].iter().all(|stack| stacks.contains(stack)));
        let repeats = stacks.windows(2).any(|two| two[0] == two[1]);
        assert_eq!(repeats, pick == "Random", "{pick}: {stacks:?}");
    }
}

/// Without an own cue, the rule plays the cue stack 1 from 0 to 68 s and the cue stack 2 from 84 to 116 s.
/// Each case has the times of the own cues in ms, which have the cue stack 3. Then it has the empty bars, and
/// for some times in ms the cue stack that plays, its time in ms and its level.
#[test]
fn the_rules_play_beside_the_own_cues_of_a_song() {
    type Heard = (u64, Option<(u16, u128, u8)>);
    type Times<'a> = &'a [(u32, u32)];
    let cases: [(Times<'_>, Times<'_>, &[Heard]); 5] = [
        (
            &[],
            &[(34, 42)],
            &[(1_000, Some((1, 1_000, 255))), (70_000, None)],
        ),
        (
            &[(20_000, 21_000), (21_003, 28_000)],
            &[(34, 42)],
            &[
                (19_000, Some((1, 19_000, 255))),
                (20_000, Some((3, 0, 255))),
                (21_001, None),
                (21_003, Some((3, 0, 255))),
                (28_000, Some((1, 28_000, 0))),
                (29_000, Some((1, 29_000, 128))),
                (30_000, Some((1, 30_000, 255))),
                (84_000, Some((2, 0, 255))),
            ],
        ),
        // over the start of a rule, and 4 ms before its bar line
        (
            &[(75_996, 88_000)],
            &[(34, 38)],
            &[
                (75_000, None),
                (84_000, Some((3, 8_004, 255))),
                (89_000, Some((2, 5_000, 128))),
            ],
        ),
        (
            &[(72_000, 76_000)],
            &[(34, 36), (38, 42)],
            &[(74_000, Some((3, 2_000, 255))), (76_000, None)],
        ),
        (
            &[(0, 116_000)],
            &[],
            &[
                (1_000, Some((3, 1_000, 255))),
                (100_000, Some((3, 100_000, 255))),
            ],
        ),
    ];
    let data = song();
    let patch = Patch::new(Universes::new(1).unwrap(), Lights::new(32).unwrap());
    let rules = show(Some("Drop"), "InOrder", None).with_auto_dj(true);
    for (cues, empty, heard) in cases {
        let mut own = rules.clone();
        for (cue, &(start, end)) in (0..).zip(cues) {
            let stacks = serde_json::from_value(json!([[3, 3]])).unwrap();
            let at = Some(start);
            for edit in [
                SongCueEdit::Add { stacks, at },
                SongCueEdit::Place { cue, start, end },
            ] {
                own = (own.with_song_cue_edit(&SONG, Some(&data), None, edit, &patch)).unwrap();
            }
        }
        let found = own.rules_in(&SONG, Some(&data));
        assert!(found.same_rules(&rules.rules_in(&SONG, Some(&data))));
        let bars = found.empty_bars().into_iter();
        let bars: Vec<(u32, u32)> = bars.map(|bars| (bars.start, bars.end)).collect();
        assert_eq!(bars, empty, "the empty bars with {cues:?}");
        let plan = own.song_show(&SONG, Some(&data));
        for &(at, expected) in heard {
            let sounds: Vec<(u16, u128, u8)> = plan
                .sounding(Since::from(Duration::from_millis(at)))
                .filter(|each| each.fade_out.is_none())
                .map(|each| {
                    let since = each.since.of(TimeUnit::Seconds).as_millis();
                    (each.plan.stack().unwrap(), since, each.level)
                })
                .collect();
            assert_eq!(sounds, Vec::from_iter(expected), "{cues:?} at {at} ms");
        }
    }
}

#[test]
fn a_song_with_no_analysis_plays_the_rules_for_any_phase() {
    let no_grid = SongMaps::with_no_grid(Duration::from_secs(90));
    let of_file = no_grid.counts();
    let any = show(None, "InOrder", Some(16));
    assert_eq!(choices(&any, &SONG, of_file), [(0, 16, 1), (16, 23, 2)]);
    assert_eq!(choices(&any, &SONG, None), [(0, 1, 1)]);
    let drop = show(Some("Drop"), "InOrder", None);
    assert_eq!(choices(&drop, &SONG, of_file), []);
}
