//! The table of the states and events of the player of the desk: what each event does to the
//! Playhead. A window sets the place of its sound when `placed` grows, and only then
//! (SONG-PLAY-AUDIO).

use engine_core::{Playhead, Transport};
use std::time::Duration;

const SONG: Option<[u8; 32]> = Some([1; 32]);

const fn ms(ms: u64) -> Duration {
    Duration::from_millis(ms)
}

#[test]
fn each_event_in_each_state_of_the_player() {
    use Transport::{End, Jump, Open, Pause, Perform, Play, Sound, Speed};
    let start = ms(0);
    // the song has 60 s, the Playhead is at 10 s
    let holds = [Open(SONG), End(Some(ms(60_000))), Jump(ms(10_000))]
        .into_iter()
        .fold(Playhead::START, |playhead, event| {
            playhead.after(event, start)
        });
    let runs = holds.after(Play, start);
    let ended = runs.in_frame(ms(55_000));
    let deck = holds.after(Perform(true), start);
    let none = Playhead::START;
    // the report of the sound of this placement, and of the one before
    let now = |playhead: Playhead, at| Sound {
        placed: playhead.placed(),
        at: ms(at),
        heard: ms(1_000),
    };
    let before = |playhead: Playhead, at| Sound {
        placed: playhead.placed().wrapping_sub(1),
        at: ms(at),
        heard: ms(1_000),
    };
    // state, event at 1 s -> whether it runs, its place at 1 s in ms, its speed, how much `placed` grows
    #[rustfmt::skip]
    let table = [
        ("no song", none, now(none, 20_000), (false, 0, 1, 0)),
        ("no song", none, Open(SONG), (false, 0, 1, 1)),
        ("holds", holds, Play, (true, 10_000, 1, 1)),
        ("holds", holds, Pause, (false, 10_000, 1, 0)),
        ("holds", holds, Jump(ms(30_000)), (false, 30_000, 1, 1)),
        ("holds", holds, Speed(8), (false, 10_000, 8, 0)),
        ("holds", holds, Perform(true), (false, 10_000, 1, 0)),
        ("holds", holds, now(holds, 20_000), (false, 10_000, 1, 0)),
        ("runs", runs, Play, (true, 11_000, 1, 0)),
        ("runs", runs, Pause, (false, 11_000, 1, 0)),
        ("runs", runs, Jump(ms(30_000)), (true, 30_000, 1, 1)),
        ("runs", runs, Speed(8), (true, 11_000, 8, 0)),
        ("runs", runs, Open(None), (false, 0, 1, 1)),
        ("runs", runs, now(runs, 10_700), (true, 10_700, 1, 0)),
        ("runs", runs, before(runs, 40_000), (true, 11_000, 1, 0)),
        ("at the end", ended, Play, (true, 0, 1, 1)),
        ("at the end", ended, Pause, (false, 60_000, 1, 0)),
        ("at the end", ended, Jump(ms(5_000)), (false, 5_000, 1, 1)),
        ("at the end", ended, now(ended, 20_000), (false, 60_000, 1, 0)),
        ("a deck leads", deck, now(deck, 20_000), (false, 10_000, 1, 0)),
        ("a deck leads", deck, Perform(false), (false, 10_000, 1, 0)),
    ];
    for (state, playhead, event, expected) in table {
        let next = playhead.after(event, ms(1_000));
        let got = (
            next.runs(),
            next.at(ms(1_000)).as_millis(),
            next.speed(),
            next.placed() - playhead.placed(),
        );
        assert_eq!(got, expected, "{state}: {event:?}");
    }
}
