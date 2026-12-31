//! The cue stack that a rule selects for each part of a song: Drop 0-34, Breakdown 34-42, Drop 42-58, with
//! bars of 2 s.

use cue_stacks::{PhaseMap, Plan, Show, SongMaps};
use engine_core::PhaseLabel::{Breakdown, Drop};
use engine_core::{Lights, SongCueEdit, Universes};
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

/// A show with the cue stacks 1 to 3 and 1 rule that selects from them in the phases `is`.
fn show(is: Option<&str>, pick: &str, every: Option<u16>) -> Show {
    let stacks = (1..=3).flat_map(|new| {
        [
            json!({ "Put": { "new": new, "is": { "Stack": { "name": format!("Stack {new}") } } } }),
            json!({ "Put": { "new": new + 3, "is": { "Cue": { "stack": { "New": new } } } } }),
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

#[test]
fn the_bars_with_no_cue_of_a_song_with_its_own_cues_are_empty() {
    let data = song();
    let rules = show(Some("Drop"), "InOrder", None);
    let empty = |show: &Show, own: Option<&Plan>| -> Vec<(u32, u32)> {
        let empty = show.rules_in(&SONG, Some(&data)).empty_bars(own);
        empty.iter().map(|bars| (bars.start, bars.end)).collect()
    };
    assert_eq!(empty(&rules, None), [(34, 42)]);
    let patch = Patch::new(Universes::new(1).unwrap(), Lights::new(32).unwrap());
    for (cues, expected) in [
        // 4 ms before its bar line
        (vec![(19_996, 116_000)], vec![(0, 10)]),
        (vec![(20_000, 28_000)], vec![(0, 10), (14, 58)]),
        (
            vec![(0, 20_000), (18_000, 28_003), (60_000, 116_000)],
            vec![(14, 30)],
        ),
        (vec![(0, 116_000)], vec![]),
    ] {
        let mut own = rules.clone();
        for (cue, (start, end)) in (0..).zip(cues) {
            let stacks = serde_json::from_value(json!([[cue + 1, cue + 1]])).unwrap();
            let at = Some(start);
            for edit in [
                SongCueEdit::Add { stacks, at },
                SongCueEdit::Place { cue, start, end },
            ] {
                own = (own.with_song_cue_edit(&SONG, Some(&data), None, edit, &patch)).unwrap();
            }
        }
        assert!(own.has_own_show(&SONG));
        let plan = own.song_show(&SONG, Some(&data));
        assert_eq!(empty(&own, Some(&plan)), expected);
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
