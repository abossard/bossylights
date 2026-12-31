//! The audio values of one block: all that an FX and the beat clock read. Plain data.

/// The rate of the analysis in samples for each second, as in the fork.
pub const RATE: u32 = 30_000;
/// The samples of one block. Thus the analysis gives 60 blocks for each second.
pub const HOP: usize = 500;
/// The bands of each bank.
pub const BANDS: usize = 24;

/// The levels of the 5 frequency ranges, each from 0 to 1.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Powers {
    pub beat: f32,
    pub bass: f32,
    /// The mean of `beat` and `bass`.
    pub low: f32,
    pub mid: f32,
    pub high: f32,
}

/// One mel bank: its layout and its levels.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Bank {
    /// The lowest frequency of the bank in Hz.
    pub min_hz: f32,
    /// The highest frequency of the bank in Hz.
    pub max_hz: f32,
    /// The centre of each band in Hz.
    pub centres_hz: [f32; BANDS],
    /// The level of each band after the gain control and the smoothing. It can pass 1.
    pub processed: [f32; BANDS],
    /// How much each band rose above its slow mean.
    pub novelty: [f32; BANDS],
}

/// How many times each event came since the analysis started. A reader keeps the last
/// counts that it saw: the difference is what came since then, so no reader loses an event.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Events {
    pub onset: u64,
    pub beat: u64,
    pub kick: u64,
}

/// The tempo as the fork hears it. The beat clock of the desk reads [`crate::Beats`], and an FX gets
/// the beat of the desk.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Tempo {
    /// The tempo in beats for each minute, as the fork gives it. `None` while the analysis
    /// hears no tempo: in the first 128 blocks. The number is about 2 % too high.
    pub bpm: Option<f32>,
    /// How much the beat period stands out. 0 while the tracker has no known period.
    pub confidence: f32,
}

/// How loud the block is.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Volume {
    /// The root mean square of the samples, from 0 to 1.
    pub raw_rms: f32,
    /// `raw_rms` in dB. -100 for a block of zeros.
    pub rms_db: f32,
    /// The largest sample in dB. -100 for a block of zeros.
    pub peak_db: f32,
    /// `rms_db` on a scale from 0 at -100 dB to 1 at 0 dB, smoothed, as the noise gate reads
    /// it. Before the first block the smoothed value is -90, as in the fork. So block 1 gives
    /// 0.99 times the level minus 0.9, from -0.9 to 0.09, and the gate stays closed in block
    /// 1. From block 2 the value is within 0.01 of the range from 0 to 1.
    pub normalised: f32,
}

/// The pitch that the analysis hears.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Pitch {
    /// The pitch in Hz. 0 when the analysis hears no pitch.
    pub hz: f32,
    /// 1 minus the value of the yin function at the last short period: near 1 for a clear
    /// pitch, as the fork gives it. A short period is 23 samples or less: a pitch of 1304 Hz
    /// or more. For a longer period aubio does not keep its place, so the value is that of
    /// the last short period, or 0 before the first one. Thus a clear low pitch can give 0,
    /// and a value below 0 can come. It keeps its value also when `hz` is 0, as in the fork.
    pub confidence: f32,
}

/// The audio values after one block.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Values {
    /// Blocks since the analysis started: 60 for each second of sound.
    pub block: u64,
    /// False while the sound is below the noise gate. Then the banks are 0 and the powers
    /// fall.
    pub gate_open: bool,
    pub volume: Volume,
    pub powers: Powers,
    /// The powers before the smoothing.
    pub powers_raw: Powers,
    /// Low, mid and full range.
    pub banks: [Bank; 3],
    /// How far the onset descriptor is above its threshold. Above 0 near an onset.
    pub onset_level: f32,
    pub events: Events,
    pub tempo: Tempo,
    pub pitch: Pitch,
}
