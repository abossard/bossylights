//! The place of the audio values for the render part: each `Values` of the analysis goes there
//! with the end time of its block, and a second thread reads it while the input part writes
//! (AUDIO-VALUES-SHARE).

#[allow(dead_code, reason = "this test uses only a part of the sounds")]
#[path = "../../audio/tests/sounds/mod.rs"]
mod sounds;

use audio::{Analyser, HOP, Parameters, RATE, Values};
use beat_input::{Hearing, Onsets};
use std::sync::mpsc::{self, TryRecvError};
use std::thread;

/// The engine time of the first sample of the sound, in nanoseconds since the engine started.
const ANCHOR: i64 = 100_000_000;
/// The engine time from one read of the input part to the next, in nanoseconds: 17.4 blocks.
const STEP: i64 = 290_000_000;

/// The engine time at which block `block` ends, counted from 1 as `Values::block` counts, in
/// whole nanoseconds, rounded down.
fn end_of(block: u64) -> i64 {
    let samples = i64::try_from(block).unwrap() * i64::try_from(HOP).unwrap();
    ANCHOR + samples * 1_000_000_000 / i64::from(RATE)
}

/// The newest block of `blocks` that ends by the engine time `until`.
fn newest(blocks: u64, until: i64) -> Option<u64> {
    (1..=blocks)
        .take_while(|block| end_of(*block) <= until)
        .last()
}

/// The block of a read, after the check that the read holds the whole `Values` of that one
/// block with the end time of that block. `at` tells when the read was.
fn whole(expected: &[Values], read: Option<(i64, Values)>, at: impl Fn() -> String) -> Option<u64> {
    let (end, values) = read?;
    let block = values.block;
    let index = usize::try_from(block).unwrap();
    assert!(
        (1..=expected.len()).contains(&index),
        "{}: the read gives block {block}, and the sound has {} blocks",
        at(),
        expected.len()
    );
    assert!(
        values == expected[index - 1],
        "{}: the read gives the whole values of block {block}, not a mix of 2 blocks",
        at()
    );
    assert_eq!(
        end,
        end_of(block),
        "{}: the end time of block {block}",
        at()
    );
    Some(block)
}

/// The input part gives each `Values` of `click_120` to the place while a second thread reads
/// it. Each read gives the whole `Values` of one block with its end time, never an older block
/// than the read before it, and never a block that ends after the engine time of the input
/// part. When the input part has read each block that ends by an engine time, a read gives the
/// newest of these blocks.
#[test]
fn each_read_gives_the_newest_whole_values_of_one_block_with_its_end_time() {
    let samples = sounds::samples("click_120");
    let mut analyser = Analyser::new(Parameters::default());
    let mut onsets = Onsets::default();
    let expected: Vec<Values> = sounds::blocks(&samples)
        .iter()
        .map(|block| onsets.scaled(analyser.push(block)))
        .collect();
    // The FX scripts read the sudden sound of the real analysis from 0 to 1.
    assert!(
        expected
            .iter()
            .all(|values| (0.0..=1.0).contains(&values.onset_level))
            && expected.iter().any(|values| values.onset_level > 0.5),
        "each click is a sudden sound between 0 and 1"
    );
    let blocks = u64::try_from(expected.len()).unwrap();
    let untils: Vec<i64> = (0..)
        .map(|step| step * STEP)
        .take_while(|until| *until - STEP < end_of(blocks))
        .collect();
    let newests: Vec<Option<u64>> = untils.iter().map(|until| newest(blocks, *until)).collect();
    assert_eq!(
        newests.first(),
        Some(&None),
        "the first read is before the first block"
    );
    assert_eq!(
        newests.last(),
        Some(&Some(blocks)),
        "the last read is after the last block"
    );

    let mut hearing = Hearing::new();
    let place = hearing.place();
    assert_eq!(
        place.read(),
        None,
        "the place holds no block before the sound"
    );
    hearing.give(ANCHOR, &sounds::bytes(&samples)).unwrap();

    let (to_reader, checkpoints) = mpsc::channel::<usize>();
    let (to_input, read) = mpsc::channel::<()>();
    let (expected, untils, newests, place) = (&expected, &untils, &newests, &place);
    thread::scope(|scope| {
        // A panic of one thread drops its sender, so the other thread stops too.
        let to_reader = to_reader;
        scope.spawn(move || {
            let mut before = None;
            let mut next = 0;
            while next < newests.len() {
                match checkpoints.try_recv() {
                    Ok(checkpoint) => {
                        let at =
                            || format!("after the input part read to {} ns", untils[checkpoint]);
                        let block = whole(expected, place.read(), at);
                        assert_eq!(block, newests[checkpoint], "{}: the newest block", at());
                        before = block;
                        next = checkpoint + 1;
                        to_input.send(()).unwrap();
                    }
                    Err(TryRecvError::Empty) => {
                        let at = || format!("while the input part reads to {} ns", untils[next]);
                        let block = whole(expected, place.read(), at);
                        assert!(
                            before <= block,
                            "{}: block {block:?} is not older than block {before:?}",
                            at()
                        );
                        assert!(
                            block <= newests[next],
                            "{}: block {block:?} ends by that time, as block {:?} does",
                            at(),
                            newests[next]
                        );
                        before = block;
                    }
                    Err(TryRecvError::Disconnected) => panic!("the input part stopped"),
                }
            }
        });
        let mut beats = Vec::new();
        for (checkpoint, until) in untils.iter().enumerate() {
            hearing.hear(*until, &mut beats);
            to_reader.send(checkpoint).unwrap();
            read.recv()
                .expect("the second thread reads the place after each read of the input part");
        }
    });
}

/// The render part reads with the engine time of its frame. After the input part read 0 to 9
/// blocks, a read at an engine time gives the newest of the last 4 blocks that ends by that
/// time, with its end time, and no block when none of the last 4 blocks ends by that time. The
/// test reads at the end time of each block, 1 ns before it, at 0 and at the latest time.
#[test]
fn a_read_at_an_engine_time_gives_the_newest_of_the_last_4_blocks_that_ends_by_it() {
    let samples = &sounds::samples("click_120")[..10 * HOP];
    let mut analyser = Analyser::new(Parameters::default());
    let mut onsets = Onsets::default();
    let expected: Vec<Values> = sounds::blocks(samples)
        .iter()
        .map(|block| onsets.scaled(analyser.push(block)))
        .collect();
    let mut hearing = Hearing::new();
    let place = hearing.place();
    hearing.give(ANCHOR, &sounds::bytes(samples)).unwrap();
    let mut beats = Vec::new();
    for read in 0..=9 {
        hearing.hear(end_of(read), &mut beats);
        let last = read.saturating_sub(3).max(1)..=read;
        let times = (1..=read)
            .flat_map(|block| [end_of(block) - 1, end_of(block)])
            .chain([0, i64::MAX]);
        for time in times {
            let at = || format!("after {read} blocks, a read at {time} ns");
            let newest = last.clone().rev().find(|block| end_of(*block) <= time);
            assert_eq!(
                whole(&expected, place.read_at(time), at),
                newest,
                "{}: the newest of the last 4 blocks that ends by then",
                at()
            );
        }
    }
}
