//! A run of the analyser: equal blocks give equal bits and finite values, and a block that
//! is not finite counts as silence.

#[allow(dead_code, reason = "this test uses only a part of the sounds")]
mod sounds;

use audio::{Analyser, HOP, Parameters};
use std::hash::{DefaultHasher, Hash, Hasher};

/// The input thread of the lane owns the analyser: it is `Send`. The test does not compile
/// if it is not.
const _: fn() = || {
    fn send<T: Send>() {}
    send::<Analyser>();
};

/// A hash of the bits of each block of a run. Each value of each block is finite.
fn run(blocks: &[[f32; HOP]]) -> u64 {
    let mut analyser = Analyser::new(Parameters::default());
    let mut hasher = DefaultHasher::new();
    for (block, hop) in blocks.iter().enumerate() {
        let text = format!("{:?}", analyser.push(hop));
        assert!(
            !text.contains("NaN") && !text.contains("inf"),
            "block {block}: {text}"
        );
        text.hash(&mut hasher);
    }
    hasher.finish()
}

/// 2 runs of the same sound give equal bits in each field of each block. A block with a
/// sample that is not finite, or above 1000 in size, gives the bits of a block of zeros.
///
/// No reference of the fork exists for `click_40`, `waltz_120` and `tone_2000`: at 41.9 BPM
/// or less aubio reads past the end of a vector.
#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn equal_blocks_give_equal_bits() {
    for id in ["silence_music", "click_40", "waltz_120", "tone_2000"] {
        let blocks = sounds::blocks(&sounds::samples(id));
        let first = run(&blocks);
        println!("{id}, {} blocks: hash {first:016x}", blocks.len());
        assert_eq!(run(&blocks), first, "{id}: 2 runs");
    }

    let blocks = sounds::blocks(&sounds::samples("silence_music"));
    let first = run(&blocks);

    // A block in the music, after the silence of 5 s.
    let at = 600;
    let mut zeros = blocks.clone();
    if let Some(hop) = zeros.get_mut(at) {
        *hop = [0.0; HOP];
    }
    let silence = run(&zeros);
    assert_ne!(silence, first, "the block of zeros changes the values");
    // The next value above 1000.
    let above = f32::from_bits(1000.0_f32.to_bits() + 1);
    for (row, sample, silent) in [
        ("NaN", f32::NAN, true),
        ("+inf", f32::INFINITY, true),
        ("-inf", f32::NEG_INFINITY, true),
        ("1000", 1000.0, false),
        ("next above 1000", above, true),
        ("1e17", 1e17, true),
        ("3.4e38", 3.4e38, true),
    ] {
        let mut bad = blocks.clone();
        if let Some(hop) = bad.get_mut(at) {
            hop[HOP / 2] = sample;
        }
        let hash = run(&bad);
        println!("{row} in block {at}: hash {hash:016x}, zeros {silence:016x}");
        assert_eq!(run(&bad), hash, "{row}: 2 runs");
        assert_eq!(hash == silence, silent, "{row}");
    }
}
