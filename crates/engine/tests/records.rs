//! The records of the engine (`Engine::records`): a ring that nobody reads changes no frame. A
//! full ring counts what it loses, and the tick then tells again what the reader does not know. A
//! press, the cue stack that it starts and the channels that this cue stack takes are records, and
//! so is the time of each part that plays: the cue stack, or the song and its Playhead.

#![deny(warnings)]
#![cfg(feature = "test-support")]

mod mock;

use engine::{Begun, Records, Sender};
use engine_core::record::{Part, PartKind, Record, Sound, What};
use engine_core::{
    ChannelNumbers, Color, Command, PhaseCell, PhaseChange, PhaseLabel, PlayId, SourceTag, Target,
    Text, Universes,
};
use looks::PhaseMap;
use std::time::Duration;

/// More wakes than the ring has room for: each wake writes `Sent` and `Frame`.
const WAKES: usize = 10_000;

fn take(records: &mut Records) -> Vec<Record> {
    let mut taken = Vec::new();
    let _ = records.take(|record| taken.push(record));
    taken
}

/// The last thing that `records` tell of the show and of each part.
fn told(records: &[Record]) -> Vec<What> {
    let same = |old: &What, new: &What| match (old, new) {
        (What::Show { .. }, What::Show { .. }) => true,
        (What::State { part: old, .. }, What::State { part: new, .. }) => old == new,
        _ => false,
    };
    let mut last: Vec<What> = Vec::new();
    for what in records.iter().map(|record| record.what) {
        if matches!(what, What::Show { .. } | What::State { .. }) {
            last.retain(|old| !same(old, &what));
            last.push(what);
        }
    }
    last.sort_by_key(|what| format!("{what:?}"));
    last
}

fn frames(records: &[Record]) -> usize {
    records
        .iter()
        .filter(|record| matches!(record.what, What::Frame { .. }))
        .count()
}

#[test]
fn a_ring_that_nobody_reads_stops_no_frame_and_counts_what_it_loses() {
    // A reader that takes the records after each wake gets each one.
    let all: Vec<Record> = {
        let (mut rig, sender) = mock::single_output(Universes::ONE);
        let mut records = rig.engine.records().expect("the first call gets the ring");
        assert!(rig.engine.records().is_none(), "the ring has one reader");
        (0..WAKES)
            .flat_map(|_| {
                rig.step(&sender);
                take(&mut records)
            })
            .collect()
    };
    assert_eq!(frames(&all), WAKES, "one Frame for each wake");
    assert!(
        !all.iter()
            .any(|record| matches!(record.what, What::Lost { .. }))
    );
    assert!(
        told(&all)
            .iter()
            .any(|what| matches!(what, What::Show { .. }))
    );
    assert!(
        told(&all)
            .iter()
            .any(|what| matches!(what, What::State { .. }))
    );

    // Nobody reads the same wakes. Each step checks that the device got its frame.
    let (mut rig, sender) = mock::single_output(Universes::ONE);
    let mut records = rig.engine.records().expect("the first call gets the ring");
    for _ in 0..WAKES {
        rig.step(&sender);
    }
    let kept = take(&mut records);
    assert!(kept.len() < all.len(), "the ring was full");
    assert_eq!(kept, all[..kept.len()], "the ring keeps the oldest records");

    for _ in 0..2 {
        rig.step(&sender);
    }
    let after = take(&mut records);
    assert_eq!(frames(&after), 2);
    let Some(What::Lost { count }) = after.first().map(|record| record.what) else {
        panic!(
            "the first record after a full ring is Lost: {:?}",
            after.first()
        );
    };
    assert_eq!(usize::try_from(count).unwrap(), all.len() - kept.len());
    assert_eq!(told(&after), told(&all), "the tick tells all again");
}

/// Records Cue stack 1, the strip in red, and Record starts it.
fn record_red(sender: &mut Sender) -> PlayId {
    let name = Text::new("strip").unwrap();
    let strip = Command::PatchStrip {
        name,
        pixels: 1.try_into().unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
    };
    let red = Command::SetColour {
        target: Target::Fixture { fixture: 1 },
        red: u16::MAX,
        green: 0,
        blue: 0,
    };
    for command in [strip, red] {
        sender.send(command).unwrap();
    }
    let Ok(Begun::Started { play }) = sender.begin(Command::Record, &[]) else {
        panic!("Record starts no cue stack");
    };
    play
}

/// Opens a song that has Cue stack 1 for its first phase, and plays it.
fn play_song(sender: &mut Sender) {
    let label = PhaseLabel::Drop;
    let cell = PhaseCell::Show { label, hit: false };
    let stack = Command::PutPhaseStack {
        cell,
        look: 1,
        alone: false,
    };
    sender.send(stack).unwrap();
    let beat = Duration::from_millis(500);
    let phases = PhaseMap {
        phases: vec![(label, Duration::ZERO..8 * beat)],
        bars: vec![Duration::ZERO, 4 * beat, 8 * beat],
        beat,
    };
    sender.open_song([7; 32], Some(phases)).unwrap();
    sender.play_song().unwrap();
}

#[test]
fn a_press_and_the_cue_stack_that_it_starts_are_records_also_in_the_show_of_a_song() {
    let (mut rig, mut sender) = mock::single_output(Universes::ONE);
    let mut records = rig.engine.records().expect("the first call gets the ring");
    rig.step(&sender);
    take(&mut records);
    let mut presses = 0;
    // The records of the next wake, and the red of the strip in its frame.
    let mut wake = |sender: &Sender, sent: u64| {
        let red = rig.step(sender).dmx.level(1, 1);
        let taken = take(&mut records);
        let pressed = taken.iter().filter_map(|record| {
            matches!(record.what, What::Press { .. }).then_some(u64::from(record.cause))
        });
        let count = sender.sent() - sent;
        let numbers: Vec<u64> = (presses + 1..=presses + count).collect();
        assert_eq!(
            pressed.collect::<Vec<_>>(),
            numbers,
            "one Press for each press"
        );
        presses += count;
        let frame = taken.last().expect("a wake writes records");
        assert!(matches!(frame.what, What::Frame { .. }));
        assert_eq!(
            u64::from(frame.cause),
            presses,
            "the last press in the frame"
        );
        (red, taken)
    };
    let plays = |taken: &[Record]| -> Vec<(Sound, bool)> {
        let plays = taken.iter().filter_map(|record| {
            let What::Play { sound, on } = record.what else {
                return None;
            };
            Some((sound, on))
        });
        plays.collect()
    };
    let took = |taken: &[Record]| -> Vec<Part> {
        let took = taken.iter().filter_map(|record| {
            let What::Took { part, .. } = record.what else {
                return None;
            };
            Some(part)
        });
        let mut took: Vec<_> = took.collect();
        took.sort_unstable();
        took
    };
    // Each part that a press changes, one time.
    let changed = |taken: &[Record]| -> Vec<Part> {
        let changed = taken.iter().filter_map(|record| {
            let What::Press { play, .. } = record.what else {
                return None;
            };
            play
        });
        let mut changed: Vec<_> = changed.collect();
        changed.sort_unstable();
        changed.dedup();
        changed
    };
    // Where the first channel, the red of the strip, went from and to.
    let red_went = |taken: &[Record]| -> Vec<(SourceTag, SourceTag)> {
        let went = taken.iter().filter_map(|record| {
            let What::Control {
                first: 0, from, to, ..
            } = record.what
            else {
                return None;
            };
            Some((from, to))
        });
        went.collect()
    };

    let mut entries = Vec::new();
    let song = Part::only(PartKind::Song);
    for (in_song, parts, by_press) in [
        (
            false,
            vec![Part::cue_stack(1)],
            vec![Part::only(PartKind::Programmer), Part::cue_stack(1)],
        ),
        (true, vec![Part::only(PartKind::Playhead), song], vec![song]),
    ] {
        let sent = sender.sent();
        let play = if in_song {
            play_song(&mut sender);
            None
        } else {
            Some(record_red(&mut sender))
        };
        let (red, taken) = wake(&sender, sent);
        assert_eq!(red, 255, "{parts:?} give red");
        let [(sound, true)] = plays(&taken)[..] else {
            panic!("one cue stack starts: {taken:?}");
        };
        assert_eq!(sound.look, 1, "the cue stack, also in the show of the song");
        let tag = SourceTag::of(sound.entry.into()).unwrap();
        assert_eq!(red_went(&taken), [(SourceTag::REST, tag)]);
        assert_eq!(took(&taken), parts);
        assert_eq!(changed(&taken), by_press, "what the presses change");
        entries.push(sound.entry);

        // Nothing changes: only the work is a record.
        let (red, taken) = wake(&sender, sender.sent());
        assert_eq!((red, took(&taken)), (255, parts.clone()));
        assert_eq!((plays(&taken), red_went(&taken)), (vec![], vec![]));

        // A correction gives the phase another label, so the song goes on without its cue stack.
        let correction = Command::CorrectPhase {
            change: PhaseChange::Put {
                at: 0,
                label: PhaseLabel::Intro,
            },
        };
        let (ends, parts) = play.map_or((correction, parts), |play| {
            (Command::StopLook { play }, vec![])
        });
        let sent = sender.sent();
        sender.send(ends).unwrap();
        let (red, taken) = wake(&sender, sent);
        assert_eq!((red, took(&taken)), (0, parts));
        assert_eq!(plays(&taken), [(sound, false)]);
        assert_eq!(red_went(&taken), [(tag, SourceTag::REST)]);
        if in_song {
            assert_eq!(changed(&taken), [song], "what the correction changes");
        }
    }
    assert_ne!(entries[0], entries[1], "a source of its own in the song");
}
