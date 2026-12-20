//! The bytes of a connection of VirtualDJ in virtual time: each piece waits for its engine
//! time (VDJ-OS2L-LINK).

use beat_input::Replay;
use engine_core::{SourceBeat, TempoSource};

/// A beat message of VirtualDJ: its place in the song, a change and its tempo.
const BEAT: &[u8] = br#"{"evt":"beat","change":true,"pos":4,"bpm":126}"#;

/// The beat that `BEAT` gives when its bytes arrive at the engine time `time`.
fn beat(time: i64) -> SourceBeat {
    SourceBeat::new(TempoSource::VirtualDJ, time, Some(126_000))
        .unwrap()
        .in_song(Some(4), true)
}

#[test]
fn a_piece_gives_its_beat_at_its_engine_time_and_not_before() {
    let mut replay = Replay::new();
    replay.give(1_000, BEAT);
    replay.give(3_000, BEAT);
    for (until, expected) in [
        (999, vec![]),
        (1_000, vec![beat(1_000)]),
        (2_999, vec![]),
        (3_000, vec![beat(3_000)]),
    ] {
        let mut beats = Vec::new();
        replay.arrive(until, &mut beats);
        assert_eq!(beats, expected, "by the engine time {until}");
    }
}
