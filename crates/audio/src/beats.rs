//! The tempo and the beats of the music, for the beat clock: aubio with the sizes that are the nearest to the
//! BPM of VirtualDJ, and 1 step after it ([`Grid`]). Measured with 22 songs: at most 0.1 BPM from VirtualDJ in
//! 90 % of the time.
//!
//! aubio runs 2 times. The first one gives the BPM and the beats. The second one hears only the low sounds,
//! so it finds the kick, and gives the place of the beat.

use crate::beattracking::NEAR;
use crate::fft::{self, Fft};
use crate::filter::Biquad;
use crate::grid::Grid;
use crate::math::sin_cos;
use crate::mathutils::{level_db, round};
use crate::phasevoc::{self, Frames};
use crate::tempo::Detector;
use crate::{HOP as BLOCK, RATE};
use alloc::boxed::Box;
use core::f64::consts::{SQRT_2, TAU};

/// The samples between 2 values of aubio. 5 of them are 1 block.
const HOP: usize = 100;
/// The windows of the 2 runs of aubio, in samples.
const TEMPO_WINDOW: usize = 1024;
const PLACE_WINDOW: usize = 2048;
/// The second run hears the sound up to this frequency.
const LOW_HZ: f64 = 1500.0;
/// The tempo that aubio prefers in music that it knows nothing about. aubio has 120: with 130, fast songs have a
/// wrong multiple in 10 % of the time and not in 28 %, and slow songs in 12 % and not in 8 %.
const PREFERRED_BPM: f64 = 130.0;
/// The beat period changes by more than this many hops when another song starts. aubio has 2 times this: with it,
/// 130 BPM after 123 BPM was no new tempo, and the BPM of the old song stayed for 40 s in a part with no kick.
const STEP: f64 = NEAR as f64;
/// The threshold of the peak picker, as in the fork.
const THRESHOLD: f32 = 0.3;
/// The beat period of aubio is this many hops shorter than the true one: its comb filter is not centred.
const SHORT: f64 = 0.67;
/// A beat of aubio comes this long after the attack of the kick, in s.
const ATTACK: f64 = 0.012;

/// A beat of the music.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Beat {
    /// The time from the attack of its kick to the end of the block that gives it, in s.
    pub ago: f64,
    /// The tempo in beats for each minute.
    pub bpm: f64,
    /// The newest measurement of aubio has this tempo. Else the music can have another one.
    pub sure: bool,
}

/// `aubio_tempo` with a window of its own.
struct Aubio {
    fft: Fft,
    window: Box<[f32]>,
    frames: Frames,
    norm: Box<[f32]>,
    detector: Detector,
}

impl Aubio {
    fn new(window: usize) -> Self {
        Self {
            fft: Fft::new(window),
            window: phasevoc::window(window),
            frames: Frames::new(window),
            norm: alloc::vec![0.0; fft::bins(window)].into(),
            detector: Detector::new(window, HOP, PREFERRED_BPM, STEP),
        }
    }

    /// Takes the next hop. Gives the time of a beat in it, in samples from its start, and the tempo.
    fn step(&mut self, hop: &[f32; HOP]) -> (Option<f64>, f32) {
        self.frames.push(hop, &self.window, &mut self.fft);
        fft::norms(&self.frames.re, &self.frames.im, &mut self.norm);
        let tempo = (self.detector).step(&self.norm, level_db(hop), THRESHOLD);
        let at = (tempo.beat).map(|place| f64::from(round(place * HOP as f32)));
        (at, tempo.bpm)
    }
}

/// The beats of 1 sound.
pub struct Beats {
    tempo: Aubio,
    place: Aubio,
    /// Each filter lets the low sounds through: 2 of them, one after the other.
    low: [Biquad; 2],
    grid: Grid,
    /// The hops before the next one.
    hops: u64,
    /// aubio heard a beat after the last one that `push` gave, and the time of that one.
    heard: bool,
    last: f64,
}

impl Default for Beats {
    fn default() -> Self {
        Self::new()
    }
}

impl Beats {
    pub fn new() -> Self {
        let low = || {
            let (sin, cos) = sin_cos(TAU * LOW_HZ / f64::from(RATE));
            let q = sin / SQRT_2;
            let n = 1.0 + q;
            let side = (1.0 - cos) / (2.0 * n);
            Biquad::new(side, 2.0 * side, side, -2.0 * cos / n, (1.0 - q) / n)
        };
        Self {
            tempo: Aubio::new(TEMPO_WINDOW),
            place: Aubio::new(PLACE_WINDOW),
            low: [low(), low()],
            grid: Grid::default(),
            hops: 0,
            heard: false,
            last: f64::NEG_INFINITY,
        }
    }

    /// Takes the next block. Gives each beat of the grid 1 time, and none while aubio hears none.
    pub fn push(&mut self, block: &[f32; BLOCK]) -> Option<Beat> {
        let seconds = |samples: f64| samples / f64::from(RATE);
        let looks = self.tempo.detector.looks();
        for hop in block.as_chunks::<HOP>().0 {
            let from = self.hops as f64 * HOP as f64;
            self.hops += 1;
            let (beat, bpm) = self.tempo.step(hop);
            if self.hops.is_multiple_of(looks) && bpm > 0.0 {
                let hops = 60.0 * f64::from(RATE) / HOP as f64;
                // aubio can divide by 0 here: a tempo of 0 has no place in a range
                let newest = f64::from(self.tempo.detector.newest_period()).clamp(1.0, hops);
                self.grid.look(
                    hops / (hops / f64::from(bpm) + SHORT),
                    hops / (newest + SHORT),
                );
            }
            if let Some(at) = beat {
                self.grid.beat(seconds(from + at));
                self.heard = true;
            }
            let mut low = *hop;
            self.low.iter_mut().for_each(|filter| filter.run(&mut low));
            if let (Some(at), _) = self.place.step(&low) {
                self.grid.kick(seconds(from + at));
            }
        }
        let now = seconds(self.hops as f64 * HOP as f64);
        let (at, period) = self.grid.newest(now)?;
        if !self.heard || at < self.last + period / 2.0 {
            return None;
        }
        self.heard = false;
        self.last = at;
        Some(Beat {
            ago: now - at + ATTACK,
            bpm: 60.0 / period,
            sure: self.grid.is_sure(period),
        })
    }
}
