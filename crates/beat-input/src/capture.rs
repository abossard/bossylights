//! The capture of a device in real time (BEAT-ANCHOR-DRIFT): it brings the samples to the rate
//! of the analysis, and gives each block an end time that follows the engine clock.

use crate::anchor::{Anchor, PARTS};
use crate::{Analysis, Heard, NANOS, Place};
use audio::{HOP, RATE};
use engine_core::SourceBeat;
use rubato::audioadapter_buffers::direct::SequentialSlice;
use rubato::{Fft, FixedSync, Resampler};
use std::mem;

/// The samples of a device on their way to the analysis.
pub struct Capture {
    /// The samples a second of the device.
    rate: u32,
    /// `None` when the device has the rate of the analysis.
    resampler: Option<Fft<f32>>,
    anchor: Anchor,
    analysis: Analysis,
    /// The samples of the device for the next block.
    waiting: Vec<f32>,
    /// The samples that the device gave before the last push.
    before: i128,
    /// The blocks that the analysis got from the device.
    blocks: i128,
}

/// The resampler from `rate` to the rate of the analysis, or `None` when it cannot take `rate`.
fn resampler(rate: u32) -> Option<Option<Fft<f32>>> {
    if rate == RATE {
        return Some(None);
    }
    let rates = [rate, RATE].map(|rate| usize::try_from(rate).ok());
    let [Some(from), Some(to)] = rates else {
        return None;
    };
    Fft::new(from, to, HOP, 1, FixedSync::Output).ok().map(Some)
}

impl Capture {
    /// A capture of a device with `rate` samples a second. `None` when no resampler takes this
    /// rate.
    pub fn new(rate: u32) -> Option<Self> {
        Some(Self {
            rate,
            resampler: resampler(rate)?,
            anchor: Anchor::default(),
            analysis: Analysis::new(),
            waiting: Vec::new(),
            before: 0,
            blocks: 0,
        })
    }

    /// Begins with a new device, or with the same device after a loss. The place stays the
    /// same. False when no resampler takes `rate`: the capture then stays as it is.
    pub fn begin(&mut self, rate: u32) -> bool {
        let Some(mut next) = Self::new(rate) else {
            return false;
        };
        mem::swap(&mut next.analysis.place, &mut self.analysis.place);
        *self = next;
        true
    }

    /// The place of the last `Values` of the analysis, for the render part.
    pub fn place(&self) -> Place {
        self.analysis.place.place()
    }

    /// True while a sample other than 0 is in the last 2 s before the engine time `now`, in
    /// nanoseconds.
    pub fn sounds(&self, now: i64) -> bool {
        self.analysis.sounds(now)
    }

    /// What the input hears of the device at the engine time `now`, in nanoseconds. `None` before its
    /// first block.
    pub fn heard(&self, now: i64) -> Option<Heard> {
        self.analysis.heard(now)
    }

    /// Takes the next samples of the device, 1 channel. `at` is the engine time of the first of
    /// them, in nanoseconds. Each block that they fill goes to the analysis, which adds the
    /// beat of each kick event to `beats`, in order.
    pub fn push(&mut self, at: i64, mut samples: &[f32], beats: &mut Vec<SourceBeat>) {
        // The engine time of the first sample of the device, as this push gives it.
        let first = i128::from(at) * PARTS - self.before * NANOS * PARTS / i128::from(self.rate);
        self.before += samples.len() as i128;
        loop {
            let wants = self
                .resampler
                .as_ref()
                .map_or(HOP, Resampler::input_frames_next);
            let missing = wants.saturating_sub(self.waiting.len());
            let Some((part, rest)) = samples.split_at_checked(missing) else {
                self.waiting.extend_from_slice(samples);
                return;
            };
            self.waiting.extend_from_slice(part);
            samples = rest;
            let (block, delay) = self.block();
            self.waiting.clear();
            self.blocks += 1;
            // The device heard the end of the block this many samples of the analysis after its
            // first sample.
            let heard = self.blocks * HOP as i128 - delay;
            let end = self.anchor.follow(first + heard * NANOS);
            self.analysis.push(end, &block, beats);
        }
    }

    /// The block that the waiting samples make, and the delay of the resampler in samples of
    /// the analysis.
    fn block(&mut self) -> ([f32; HOP], i128) {
        let mut block = [0.0; HOP];
        let Some(resampler) = &mut self.resampler else {
            block.copy_from_slice(&self.waiting);
            return (block, 0);
        };
        // The 2 buffers have the sizes that the resampler asked for, so it has no error.
        if let (Ok(from), Ok(mut to)) = (
            SequentialSlice::new(&self.waiting, 1, self.waiting.len()),
            SequentialSlice::new_mut(&mut block, 1, HOP),
        ) {
            let _ = resampler.process_into_buffer(&from, &mut to, None);
        }
        (block, resampler.output_delay() as i128)
    }
}
