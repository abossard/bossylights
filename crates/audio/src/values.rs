//! The audio values of one block: all that an FX and the beat clock read. Plain data.

/// The rate of the analysis in samples for each second, as in the fork.
pub const RATE: u32 = 30_000;
/// The samples of one block. Thus the analysis gives 60 blocks for each second.
pub const HOP: usize = 500;
/// The bands of each bank.
pub const BANDS: usize = 24;
/// A kick event comes this long after its kick in the sound, in ms, measured to the end of
/// the block that counts it. For a `Values` with the block count `n`, the kick was in the
/// sound at `n * HOP / RATE` s less this delay: block `n` ends at sample `n * HOP`. The
/// median of the 6 drum models of the spike `clock`, measured with `Parameters::default()`.
/// Other values of `kick.level` and `kick.rise` move it by -7.7 to +5.5 ms. `kick.max_hz` at
/// 80 Hz moves it by +39.6 ms.
pub const KICK_DELAY_MS: f32 = 61.15;
/// A beat event comes this long after the attack of the kick in the sound, in ms, measured to the
/// end of the block that counts it: the median of 10 songs.
pub const BEAT_DELAY_MS: f32 = 25.0;
/// The beat period of the tracker is this much shorter than the true period, in blocks: the
/// comb of `aubio_beattracking_do` is not centred (spike `clock`, `TRACKER_SHORT`).
const TRACKER_SHORT_BLOCKS: f64 = 0.586;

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

/// The tempo that the analysis hears. With the tempo source Audio, the beat clock of the desk
/// reads the kick events and `corrected_bpm()`. An FX gets the beat of the desk, not this.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Tempo {
    /// The tempo in beats for each minute, as the fork gives it. `None` while the analysis
    /// hears no tempo: in the first 128 blocks. The number is about 2 % too high. A reader
    /// that wants the tempo of the music uses `corrected_bpm()`.
    pub bpm: Option<f32>,
    /// How much the beat period stands out. 0 while the tracker has no known period.
    pub confidence: f32,
}

impl Tempo {
    /// The tempo in beats for each minute, with the known error of the tracker taken off: the
    /// tempo of the period of `bpm` plus 0.586 blocks. `None` while `bpm` is `None`, not
    /// finite, or not above zero. Above 144 BPM the tracker gives the half tempo, and so does this.
    pub fn corrected_bpm(&self) -> Option<f32> {
        let blocks_per_minute = 60.0 * f64::from(RATE) / HOP as f64;
        self.bpm
            .filter(|bpm| bpm.is_finite() && *bpm > 0.0)
            .map(|bpm| {
                let period = blocks_per_minute / f64::from(bpm) + TRACKER_SHORT_BLOCKS;
                (blocks_per_minute / period) as f32
            })
            .filter(|bpm| bpm.is_finite() && *bpm > 0.0)
    }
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
