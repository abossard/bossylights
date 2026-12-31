//! The tracker hears a rhythm with a kick, a snare and a hat, and gives its tempo and its beats.

use beat_tracker::{BLOCK, RATE, Tracker};

/// A step is 1/4 beat. The kick and the snare are at these steps of a bar.
const RHYTHMS: [(&str, f64, &[usize], &[usize]); 4] = [
    ("a kick on each beat", 124.0, &[0, 4, 8, 12], &[4, 12]),
    ("a breakbeat", 132.0, &[0, 10], &[4, 12]),
    ("hip-hop", 90.5, &[0, 7, 10], &[4, 12]),
    ("half time", 140.0, &[0, 6], &[8]),
];

/// `seconds` of a rhythm. Its first beat is at 0.3 s.
fn sound(bpm: f64, kicks: &[usize], snares: &[usize], seconds: f64) -> Vec<f32> {
    let rate = f64::from(RATE);
    let mut sound = vec![0.0; (seconds * rate) as usize];
    let mut seed = 0x1234_5678_u32;
    let mut noise = || {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        f64::from(seed) / 2_147_483_648.0 - 1.0
    };
    for step in 0.. {
        let start = ((0.3 + f64::from(step) * 15.0 / bpm) * rate) as usize;
        if start >= sound.len() {
            return sound;
        }
        let place = step as usize % 16;
        let (kick, snare) = (kicks.contains(&place), snares.contains(&place));
        for (i, sample) in sound[start..].iter_mut().take(9000).enumerate() {
            let t = i as f64 / rate;
            let turns = 50.0 * t + 3.5 * (1.0 - (-t / 0.03).exp());
            let click = 0.2 * noise() * (-t / 0.003).exp();
            let tone = (std::f64::consts::TAU * turns).sin() * (-t / 0.12).exp();
            let kick = if kick { 0.6 * (tone + click) } else { 0.0 };
            let snare = if snare {
                0.25 * noise() * (-t / 0.07).exp()
            } else {
                0.0
            };
            let hat = if place.is_multiple_of(2) {
                0.05 * noise() * (-t / 0.02).exp()
            } else {
                0.0
            };
            *sample += (kick + snare + hat) as f32;
        }
    }
    sound
}

/// From 8 s on the tempo is at most 0.1 BPM off, and the beat at most 20 ms. In the silence after the
/// rhythm the tempo goes on.
#[test]
fn it_finds_the_tempo_and_the_beats_of_a_rhythm() {
    for (name, bpm, kicks, snares) in RHYTHMS {
        let mut rhythm = sound(bpm, kicks, snares, 30.0);
        rhythm.resize(35 * RATE as usize, 0.0);
        let mut tracker = Tracker::new();
        for (block, samples) in rhythm.as_chunks::<BLOCK>().0.iter().enumerate() {
            tracker.push(samples);
            let time = (block + 1) as f64 * BLOCK as f64 / f64::from(RATE);
            if time < 8.0 {
                continue;
            }
            let grid = tracker.grid().expect("a tempo after 8 s");
            let heard = 60.0 / grid.period;
            assert!(
                (heard - bpm).abs() <= 0.1,
                "{name}, {time:.1} s: {heard} BPM, not {bpm}"
            );
            let beats = (grid.beat - 0.3) * bpm / 60.0;
            let off = (beats - beats.round()) * 60_000.0 / bpm;
            assert!(
                off.abs() <= 20.0,
                "{name}, {time:.1} s: the beat is {off:.0} ms off"
            );
        }
    }
}
