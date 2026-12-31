//! The capture of a device with a clock that is faster or slower than the clock of the engine
//! (BEAT-ANCHOR-DRIFT).

#[allow(dead_code, reason = "this test uses only a part of the sounds")]
#[path = "../../audio/tests/sounds/mod.rs"]
mod sounds;

use audio::{HOP, RATE};
use beat_input::{Capture, Hearing};
use rubato::{Fft, FixedSync, Resampler};

const NANOS: i64 = 1_000_000_000;
/// The sound comes this many times one after the other: 10 minutes.
const TIMES: usize = 20;
/// The engine time from the first sample of one device to the first sample of the next, in
/// nanoseconds: more than 10 minutes.
const APART: i64 = 700 * NANOS;
/// The samples that the device gives at a time. At each rate they are less than 1 block of the
/// analysis, so that a read of the place after each push finds each block.
const PUSH: usize = 480;
/// The stamps of the device are not exact: each one is off by the next of these times, in
/// nanoseconds.
const OFF: [i64; 5] = [0, 500_000, -500_000, 250_000, -250_000];
/// The nominal length of a block of the analysis, in nanoseconds, rounded up.
const BLOCK: i64 = (HOP as i64 * NANOS).div_euclid(RATE as i64) + 1;
/// The most that the end of a block is off the engine clock, in nanoseconds.
const LIMIT: i64 = 1_100_000;
/// The length of a buffer of 512 samples of a device with 48,000 samples a second, in
/// nanoseconds: the device loses at least 1 buffer.
const BUFFER: i64 = 512 * NANOS / 48_000;
/// A sample other than 0 counts as sound for 2 s, in nanoseconds.
const SOUNDS: i64 = 2 * NANOS;

/// The time that a device needs for `count` samples at the nominal rate `rate`, in nanoseconds
/// of the engine clock, when its clock is `ppm` parts in a million fast.
fn time_of(count: f64, rate: u32, ppm: f64) -> i64 {
    (count * NANOS as f64 / (f64::from(rate) * (1.0 + ppm / 1e6))).round() as i64
}

/// The sample `at` of a device with the rate `rate` that hears `sound` again and again: the
/// linear interpolation of the 2 samples of the sound around it.
fn heard(sound: &[f32], rate: u32, at: usize) -> f32 {
    let (rate, place) = (rate as usize, at * RATE as usize);
    let [before, after] = [place / rate, place / rate + 1].map(|index| sound[index % sound.len()]);
    before + (after - before) * ((place % rate) as f32 / rate as f32)
}

/// The delay of the resampler from `rate` to the rate of the analysis, in samples of the
/// analysis.
fn delay(rate: u32) -> usize {
    if rate == RATE {
        return 0;
    }
    Fft::<f32>::new(rate as usize, RATE as usize, HOP, 1, FixedSync::Output)
        .unwrap()
        .output_delay()
}

/// The device gives `click_120` for 10 minutes with a clock that is 50 ppm off and with stamps
/// that are not exact. The end of each block makes no step: its distance to the end before it
/// is in 1/1000 of a block. It stays in 1.1 ms of the engine time at which the device heard
/// the last sample of the block. The beats are all there, and their times rise. Then the next
/// device begins, and its blocks go to the same place.
///
/// The second and the third device lose samples in the middle: 1 buffer, and more than 100 ms.
/// The stamps from there on are later by the time of these samples. The first block with
/// its last sample after the loss ends at the engine time of this sample again. The sound goes on
/// where it stopped, so the blocks and the beats stay the same.
#[test]
fn the_end_of_each_block_follows_the_engine_clock_with_no_step() {
    let sound = sounds::samples("click_120");
    let bytes: Vec<u8> = (sound.repeat(TIMES).iter())
        .flat_map(|sample| sample.to_le_bytes())
        .collect();
    let (mut hearing, mut heard_beats) = (Hearing::new(), Vec::new());
    hearing.give(0, &bytes).unwrap();
    hearing.hear(i64::MAX, &mut heard_beats);
    let mut capture = Capture::new(RATE).expect("the rate of the analysis is a rate");
    let place = capture.place();
    let mut read = place.read();
    assert_eq!(read, None, "the place holds no block before the sound");
    for (start, (rate, ppm, lost)) in (1..).map(|device| device * APART).zip([
        (RATE, 50.0, 0),
        (RATE, -50.0, BUFFER),
        (48_000, 50.0, 15 * BUFFER),
    ]) {
        let row = format!("{rate} samples a second, {ppm} ppm, {lost} ns lost");
        assert!(capture.begin(rate), "{row}: the capture takes the rate");
        let delay = delay(rate) as f64;
        let mut beats = Vec::new();
        let mut ends = Vec::new();
        let count = TIMES * sound.len() * rate as usize / RATE as usize;
        let half = (TIMES / 2 * sound.len()) as f64;
        let mut lost_before = 0;
        for (push, off) in (0..count).step_by(PUSH).zip(OFF.into_iter().cycle()) {
            let samples: Vec<f32> = (push..count.min(push + PUSH))
                .map(|at| heard(&sound, rate, at))
                .collect();
            let late = if push < count / 2 { 0 } else { lost };
            let stamp = start + late + time_of(push as f64, rate, ppm) + off;
            capture.push(stamp, &samples, &mut beats);
            let before = std::mem::replace(&mut read, place.read());
            if read == before {
                continue;
            }
            let (end, values) = read.unwrap();
            let block = values.block;
            assert_eq!(
                usize::try_from(block).unwrap(),
                ends.len() + 1,
                "{row}: a push ends at most 1 block, and the analysis starts again with the device"
            );
            let heard = block as f64 * HOP as f64 - delay;
            let lost_now = if heard <= half { 0 } else { lost };
            let exact = start + lost_now + time_of(heard, RATE, ppm);
            // The resampler holds the end of this block back until after the loss.
            let over = heard <= half && heard + delay > half;
            assert!(
                over || (end - exact).abs() <= LIMIT,
                "{row}: block {block} ends at {end} ns, and the device heard its end at {exact} ns"
            );
            let steady = !over && lost_now == std::mem::replace(&mut lost_before, lost_now);
            if let Some(last) = ends.last().filter(|_| steady) {
                let distance: i64 = end - last;
                assert!(
                    (distance - BLOCK).abs() <= BLOCK / 1000 + 1,
                    "{row}: block {block} ends {distance} ns after the block before it, and a block has {BLOCK} ns"
                );
            }
            ends.push(end);
        }
        assert_eq!(
            ends.len(),
            TIMES * sound.len() / HOP,
            "{row}: the blocks of the sound"
        );
        // the resampler changes the samples a little, so aubio can place some beats differently
        assert!(
            beats.len().abs_diff(heard_beats.len()) <= heard_beats.len() / 50,
            "{row}: {} beats, and {} with no device",
            beats.len(),
            heard_beats.len()
        );
        assert!(
            beats.windows(2).all(|pair| pair[0].time() < pair[1].time()),
            "{row}: the times of the beats rise"
        );
        let last = ends[ends.len() - 1];
        assert!(
            capture.sounds(last),
            "{row}: the device has sound at the end of the sound"
        );
        assert!(
            !capture.sounds(last + SOUNDS + BLOCK),
            "{row}: more than 2 s after the sound the device has no sound"
        );
    }
}
