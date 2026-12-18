//! A filter of the second order. The pre-emphasis and the peak picker each have one.
//!
//! This file is a port of `src/temporal/filter.c` and `src/temporal/biquad.c` of aubio:
//! Copyright (C) 2003-2009 Paul Brossier <piem@aubio.org>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.

/// `VERY_SMALL_NUMBER` of `aubio_priv.h`: the filter reads a smaller sample as 0.
const VERY_SMALL: f64 = 2.0e-42;

pub(crate) struct Biquad {
    /// The weights of the input: b0, b1, b2.
    forward: [f64; 3],
    /// The weights of the output: a1, a2.
    back: [f64; 2],
    /// The last 2 inputs and the last 2 outputs, the newest first.
    inputs: [f64; 2],
    outputs: [f64; 2],
}

impl Biquad {
    /// `new_aubio_filter_biquad`.
    pub(crate) const fn new(b0: f64, b1: f64, b2: f64, a1: f64, a2: f64) -> Self {
        Self {
            forward: [b0, b1, b2],
            back: [a1, a2],
            inputs: [0.0; 2],
            outputs: [0.0; 2],
        }
    }

    /// `aubio_filter_do`: filters the samples in their place. The state is in `f64`, as in
    /// aubio.
    pub(crate) fn run(&mut self, samples: &mut [f32]) {
        let ([b0, b1, b2], [a1, a2]) = (self.forward, self.back);
        for sample in samples {
            let input = if f64::from(sample.abs()) < VERY_SMALL {
                0.0
            } else {
                f64::from(*sample)
            };
            let ([input_1, input_2], [output_1, output_2]) = (self.inputs, self.outputs);
            let mut output = b0 * input;
            output += b1 * input_1;
            output -= a1 * output_1;
            output += b2 * input_2;
            output -= a2 * output_2;
            *sample = output as f32;
            (self.inputs, self.outputs) = ([input, input_1], [output, output_1]);
        }
    }

    /// `aubio_filter_do_filtfilt`: filters the samples from the first to the last, then
    /// from the last to the first. The filter starts each way with no past.
    pub(crate) fn run_both_ways(&mut self, samples: &mut [f32]) {
        for _ in 0..2 {
            (self.inputs, self.outputs) = ([0.0; 2], [0.0; 2]);
            self.run(samples);
            samples.reverse();
        }
    }
}
