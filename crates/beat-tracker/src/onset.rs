//! How much the sound rises, [`STEPS`] times a second.

use std::f32::consts::TAU;

/// The samples of a second of the sound.
pub const RATE: u32 = 30_000;
/// The samples of one step.
pub(crate) const STEP: usize = 250;
/// The steps of a second.
pub(crate) const STEPS: f64 = RATE as f64 / STEP as f64;

/// The samples that a step looks at: 34 ms.
const WINDOW: usize = 1024;
const BINS: usize = WINDOW / 2;
/// The width of a bin in Hz.
const BIN_HZ: f32 = RATE as f32 / WINDOW as f32;
/// The steps until the window has only samples of the sound.
const FILL: u32 = 5;

/// The part of the loudest bin that stays after 1 step: 1/e after 10 s.
const TOP_STAYS: f32 = 0.9992;
/// The part of the largest rise of a band that stays after 1 step, for the tempo: 1/e after 3 s.
const RISE_STAYS: f32 = 0.9972;
/// The same for the kick, 1/e after 17 s: a quiet part after a loud one stays quiet.
const KICK_STAYS: f32 = 0.9995;

/// How much the sound rises in one step.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Rise {
    /// All bands on a scale of the ear, for the tempo and the time of the beats.
    pub all: f32,
    /// How much it looks like a kick, from 0 to 1 for the loudest one, for the place of the beat.
    pub kick: f32,
}

pub(crate) struct Onset {
    samples: Box<[f32]>,
    window: Box<[f32]>,
    turns: Box<[(f32, f32)]>,
    re: Box<[f32]>,
    im: Box<[f32]>,
    /// The logarithm of each bin in the step before.
    before: Box<[f32]>,
    /// The loudest bin of the last seconds.
    top: f32,
    /// The largest rise of the last seconds below 150 Hz, to 2 kHz, and above.
    rises: [f32; 3],
    /// The level below 150 Hz and to 2.5 kHz in the step before, and its largest rise.
    levels: [f32; 2],
    kicks: [f32; 2],
    fed: u32,
}

impl Onset {
    pub fn new() -> Self {
        let turn = |part: f32| (TAU * part).sin_cos();
        Self {
            samples: vec![0.0; WINDOW].into(),
            window: (0..WINDOW)
                .map(|i| 0.5 - 0.5 * turn(i as f32 / WINDOW as f32).1)
                .collect(),
            turns: (0..BINS)
                .map(|i| turn(-(i as f32) / WINDOW as f32))
                .collect(),
            re: vec![0.0; WINDOW].into(),
            im: vec![0.0; WINDOW].into(),
            before: vec![0.0; BINS].into(),
            top: 0.0,
            rises: [0.0; 3],
            levels: [0.0; 2],
            kicks: [0.0; 2],
            fed: 0,
        }
    }

    /// The rise in the next step of the sound.
    pub fn step(&mut self, step: &[f32; STEP]) -> Rise {
        self.samples.copy_within(STEP.., 0);
        self.samples[WINDOW - STEP..].copy_from_slice(step);
        for (re, (sample, part)) in (self.re.iter_mut()).zip(self.samples.iter().zip(&self.window))
        {
            *re = sample * part;
        }
        self.im.fill(0.0);
        transform(&mut self.re, &mut self.im, &self.turns);
        for (re, im) in self.re.iter_mut().zip(&self.im).take(BINS) {
            *re = (*re * *re + im * im).sqrt();
        }
        let bins = &self.re[..BINS];
        self.top = (bins.iter().skip(1).copied())
            .fold(self.top * TOP_STAYS, f32::max)
            .max(1e-3);

        let (mut rises, mut counts, mut levels) = ([0.0_f32; 3], [0.0_f32; 3], [0.0_f32; 2]);
        for (i, bin) in bins.iter().enumerate().skip(1) {
            let hz = i as f32 * BIN_HZ;
            let loud = (1.0 + 300.0 * bin / self.top).ln();
            let band = usize::from(hz >= 150.0) + usize::from(hz >= 2000.0);
            rises[band] += (loud - self.before[i]).max(0.0);
            counts[band] += 1.0;
            self.before[i] = loud;
            if hz < 2500.0 {
                levels[usize::from(hz >= 150.0)] += bin;
            }
        }
        let ups = [0, 1].map(|band| (levels[band] - self.levels[band]).max(0.0));
        self.levels = levels;
        self.fed = self.fed.saturating_add(1);
        if self.fed < FILL {
            return Rise::default();
        }
        let mut part = [0.0; 3];
        for band in 0..3 {
            let rise = rises[band] / counts[band];
            let most = rise.max(self.rises[band] * RISE_STAYS);
            self.rises[band] = most;
            if most > 0.02 {
                part[band] = rise / (rise + 0.5 * most);
            }
        }
        let mut kick = [0.0; 2];
        for band in 0..2 {
            let most = ups[band].max(self.kicks[band] * KICK_STAYS).max(1e-6);
            self.kicks[band] = most;
            kick[band] = ups[band] / most;
        }
        Rise {
            all: part[0] + 0.7 * part[1] + 0.5 * part[2],
            // Learned from the kicks of 32 songs (harness/out/engine/t252): the 2 numbers that find
            // the beat among the 4 quarters of a beat most often.
            kick: 0.35 * kick[0] + 0.65 * kick[1],
        }
    }
}

/// The Fourier transform in place, for a power of 2 of values.
fn transform(re: &mut [f32], im: &mut [f32], turns: &[(f32, f32)]) {
    let count = re.len();
    let mut to = 0;
    for from in 1..count {
        let mut bit = count >> 1;
        while to & bit != 0 {
            to ^= bit;
            bit >>= 1;
        }
        to ^= bit;
        if from < to {
            re.swap(from, to);
            im.swap(from, to);
        }
    }
    let mut length = 2;
    while length <= count {
        let half = length / 2;
        for (re, im) in (re.chunks_exact_mut(length)).zip(im.chunks_exact_mut(length)) {
            let ((re, re_high), (im, im_high)) = (re.split_at_mut(half), im.split_at_mut(half));
            let turns = turns.iter().step_by(count / length);
            for ((((a, b), c), d), (sin, cos)) in
                (re.iter_mut().zip(im).zip(re_high).zip(im_high)).zip(turns)
            {
                let (x, y) = (*c * cos - *d * sin, *c * sin + *d * cos);
                (*c, *d) = (*a - x, *b - y);
                *a += x;
                *b += y;
            }
        }
        length *= 2;
    }
}
