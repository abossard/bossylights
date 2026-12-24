//! The waveform of a song, from the raw analysis of Musicky.

use crate::reader::LATE;
use serde::Deserialize;

/// The form of `<id>.json` that the desk knows.
const RAW_FORM: &str = "qlcplus-edm-analysis/1";

/// How loud a song is over its time, and how much of it each stem has in each bar.
#[derive(Clone, Debug)]
pub struct Waveform {
    /// The number of peaks in 1 s.
    pub rate: u32,
    /// The peaks from the start of the song. 255 is the highest peak of the song.
    pub peaks: Vec<u8>,
    /// In the order of their start.
    pub bars: Vec<BarStems>,
}

/// The levels of the stems from the start of a bar.
#[derive(Clone, Copy, Debug)]
pub struct BarStems {
    /// The start of the bar in s.
    pub start: f64,
    /// Kick, bass, instruments, vocal and hihat: 255 is the level 1. No value is 0.
    pub levels: [u8; 5],
}

#[derive(Deserialize)]
struct Raw {
    schema: String,
    peaks: Peaks,
    bars: Bars,
}

#[derive(Deserialize)]
struct Peaks {
    rate: u32,
    values: Vec<Option<f64>>,
}

#[derive(Deserialize)]
struct Bars {
    start: Vec<f64>,
    levels: Levels,
}

#[derive(Deserialize)]
struct Levels {
    kick: Vec<Option<f64>>,
    bass: Vec<Option<f64>>,
    instruments: Vec<Option<f64>>,
    vocal: Vec<Option<f64>>,
    hihat: Vec<Option<f64>>,
}

/// The waveform in the text of a raw analysis, or `None` when the desk does not know its form.
/// The shortest list ends the bars.
pub(crate) fn waveform_of(text: &[u8]) -> Option<Waveform> {
    let raw: Raw = serde_json::from_slice(&strict(text)).ok()?;
    if raw.schema != RAW_FORM || raw.peaks.rate == 0 {
        return None;
    }
    let highest = raw
        .peaks
        .values
        .iter()
        .flatten()
        .copied()
        .fold(0.0, f64::max);
    let Levels {
        kick,
        bass,
        instruments,
        vocal,
        hihat,
    } = &raw.bars.levels;
    let stems = [kick, bass, instruments, vocal, hihat];
    let count = stems
        .iter()
        .map(|stem| stem.len())
        .fold(raw.bars.start.len(), usize::min);
    Some(Waveform {
        rate: raw.peaks.rate,
        peaks: raw
            .peaks
            .values
            .iter()
            .map(|peak| byte(peak.unwrap_or(0.0) / highest))
            .collect(),
        bars: (0..count)
            .map(|bar| BarStems {
                start: raw.bars.start[bar] - LATE,
                levels: stems.map(|stem| byte(stem[bar].unwrap_or(0.0))),
            })
            .collect(),
    })
}

/// A part from 0 to 1 as 0 to 255.
fn byte(part: f64) -> u8 {
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "the cast keeps 0 to 255, and gives 0 for a part of a song with no peak"
    )]
    let byte = (part * 255.0).round() as u8;
    byte
}

/// `text` with `null` for each `NaN` outside a string: the file has `NaN` where it has no value,
/// which a strict JSON reader refuses.
fn strict(text: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len());
    let (mut quoted, mut escaped) = (false, false);
    let mut rest = text;
    while let Some((&next, after)) = rest.split_first() {
        if !quoted && let Some(after) = rest.strip_prefix(b"NaN") {
            out.extend_from_slice(b"null");
            rest = after;
            continue;
        }
        if escaped {
            escaped = false;
        } else if quoted && next == b'\\' {
            escaped = true;
        } else if next == b'"' {
            quoted = !quoted;
        }
        out.push(next);
        rest = after;
    }
    out
}
