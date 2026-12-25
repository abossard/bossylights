//! The song as the operator sees it: the analysis with the corrections above it, as
//! `app/core/edits.ts` of Musicky calculates it.

use serde::{Deserialize, Deserializer};

/// Who says something about a song.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Bossylights,
    Musicky,
    VirtualDj,
    Analysis,
}

/// The order of the sources: for each place in a song, the first one that says something
/// there counts (D3).
pub const START_ORDER: [Source; 4] = [
    Source::Bossylights,
    Source::Musicky,
    Source::VirtualDj,
    Source::Analysis,
];

/// What a phase is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Label {
    Intro,
    Buildup,
    Drop,
    Breakdown,
    Outro,
}

/// A beat grid with 4 beats in a bar, in s.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct Grid {
    /// The time of one beat.
    pub period: f64,
    /// The time of a bar 1.
    pub first_downbeat: f64,
}

/// The grid of the analysis, and how sure the analysis is of it.
#[derive(Clone, Copy, Debug, Deserialize)]
pub(crate) struct AnalysedGrid {
    #[serde(flatten)]
    pub(crate) grid: Grid,
    confidence: Option<f64>,
}

/// A part of a song that a correction covers, in s.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Part {
    pub start: f64,
    pub end: f64,
    pub label: Label,
}

/// What one source says besides the analysis.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Track {
    pub grid: Option<Grid>,
    #[serde(default, deserialize_with = "known_parts")]
    pub sections: Vec<Part>,
}

/// The parts that the desk knows. A part with an unknown label says nothing.
fn known_parts<'de, D: Deserializer<'de>>(from: D) -> Result<Vec<Part>, D::Error> {
    let parts = Vec::<serde_json::Value>::deserialize(from)?;
    Ok(parts
        .into_iter()
        .filter_map(|part| Part::deserialize(part).ok())
        .collect())
}

/// The analysis of a song, as `final/<id>.json` has it.
#[derive(Clone, Debug, Deserialize)]
pub struct Analysis {
    pub(crate) grid: AnalysedGrid,
    sections: Vec<Section>,
    #[serde(default)]
    pub(crate) events: Vec<AnalysedEvent>,
    #[serde(default)]
    bars: Bars,
}

#[derive(Clone, Copy, Debug, Deserialize)]
struct Section {
    start_bar: u32,
    end_bar: u32,
    label: Label,
    confidence: Option<f64>,
}

#[derive(Clone, Debug, Deserialize)]
pub(crate) struct AnalysedEvent {
    kind: String,
    pub(crate) time: f64,
}

#[derive(Clone, Debug, Default, Deserialize)]
struct Bars {
    #[serde(default)]
    energy: Vec<f32>,
}

/// The song: its grid, its phases, its events and the energy of each bar. Bars count from 0.
#[derive(Clone, Debug)]
pub struct Song {
    pub grid: Grid,
    pub grid_from: Source,
    /// The confidence of the analysis in the grid, in percent. `None` where a correction decided
    /// the grid.
    pub grid_confidence: Option<u8>,
    pub bars: u32,
    pub phases: Vec<Phase>,
    /// What the analysis and Musicky each say alone, on the same bars.
    pub strips: Vec<(Source, Vec<Phase>)>,
    pub events: Vec<Event>,
    pub energy: Vec<f32>,
    /// The corrections that the reader did not take. `project` gets none of them.
    pub left_out: Vec<LeftOut>,
}

/// The corrections of a program that a song goes without.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LeftOut {
    pub of: Source,
    /// Whether their file has a form that the desk does not know. Else the desk cannot read it.
    pub new_form: bool,
}

/// Bars next to each other that one section or one correction names.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Phase {
    pub label: Label,
    pub start_bar: u32,
    /// The first bar after the phase.
    pub end_bar: u32,
    pub from: Source,
    /// In percent. `None` where a correction decided the start.
    pub confidence: Option<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Event {
    pub kind: String,
    pub bar: u32,
}

/// Some files start with a kick that is already on, so its beat is some ms before the file.
const BEFORE_FILE: f64 = 0.05;

/// More bars than a song has. A broken number in a file gives no more than these, so it cannot
/// take the memory of the engine.
const MOST_BARS: u32 = 100_000;

fn bar_of(grid: Grid) -> f64 {
    4.0 * grid.period
}

/// The time of the bar `bar` on `grid`, in s.
pub fn time_of(grid: Grid, bar: f64) -> f64 {
    grid.first_downbeat + bar * bar_of(grid)
}

/// The bar that is nearest to `time`, the later one when `time` is between two.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a bar of a song is far inside u32, and it is 0 or more"
)]
fn nearest(grid: Grid, time: f64) -> u32 {
    let bar = (time - grid.first_downbeat) / bar_of(grid);
    (bar + 1e-6 + 0.5).floor().max(0.0) as u32
}

/// How many bars on `grid` a song has that ends at `end`, in s: at least 1.
pub fn bars_to(grid: Grid, end: f64) -> u32 {
    nearest(grid, end).clamp(1, MOST_BARS)
}

/// What `source` says with its corrections, on the bars of `grid`.
fn said_by(source: Source, track: &Track, grid: Grid, bars: u32) -> impl Iterator<Item = Phase> {
    track.sections.iter().map(move |part| Phase {
        label: part.label,
        start_bar: nearest(grid, part.start).min(bars),
        end_bar: nearest(grid, part.end).min(bars),
        from: source,
        confidence: None,
    })
}

/// The phases that `parts` give a song of `bars` bars: for each bar, the last part that has it.
fn painted(parts: &[Phase], bars: u32) -> Vec<Phase> {
    let mut said: Vec<Option<usize>> = vec![None; bars as usize];
    for (index, part) in parts.iter().enumerate() {
        for bar in said
            .iter_mut()
            .take(part.end_bar as usize)
            .skip(part.start_bar as usize)
        {
            *bar = Some(index);
        }
    }
    let mut phases = Vec::new();
    let mut start = 0;
    for run in said.chunk_by(|a, b| a == b) {
        let end = start + u32::try_from(run.len()).unwrap_or(u32::MAX);
        if let Some(part) = run.first().copied().flatten().and_then(|at| parts.get(at)) {
            phases.push(Phase {
                start_bar: start,
                end_bar: end,
                // The confidence is about the start of the section of the analysis.
                confidence: part.confidence.filter(|_| part.start_bar == start),
                ..*part
            });
        }
        start = end;
    }
    phases
}

/// `edit` with the bar 1 that is nearest to the bar 1 of the analysis.
fn bar_near(edit: Grid, analysis: Grid) -> Grid {
    let bar = bar_of(edit);
    let first = edit.first_downbeat - ((edit.first_downbeat + BEFORE_FILE) / bar).floor() * bar;
    let later = ((analysis.first_downbeat - first) / bar - 0.5).ceil();
    Grid {
        period: edit.period,
        first_downbeat: first + later.max(0.0) * bar,
    }
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a percent from 0 to 100"
)]
fn percent(confidence: Option<f64>) -> Option<u8> {
    confidence.map(|percent| percent.round().clamp(0.0, 100.0) as u8)
}

/// The song of `analysis` with `tracks` above it, each in the place of its source in `order`.
/// A source after [`Source::Analysis`] does not count.
pub fn project(analysis: &Analysis, tracks: &[(Source, Track)], order: &[Source]) -> Song {
    let above: Vec<(Source, &Track)> = order
        .iter()
        .take_while(|&&source| source != Source::Analysis)
        .filter_map(|&source| {
            let track = tracks.iter().find(|(by, _)| *by == source)?;
            Some((source, &track.1))
        })
        .collect();
    let old = analysis.grid.grid;
    let old_bars = analysis
        .sections
        .iter()
        .map(|section| section.end_bar)
        .max()
        .unwrap_or(0)
        .max(u32::try_from(analysis.bars.energy.len()).unwrap_or(u32::MAX));
    let decided = above.iter().find_map(|&(source, track)| {
        let grid = track.grid.filter(|grid| grid.period > 0.0)?;
        Some((source, bar_near(grid, old)))
    });
    let (grid_from, grid) = decided.unwrap_or((Source::Analysis, old));
    let end = time_of(old, f64::from(old_bars));
    let bars = if decided.is_some() {
        bars_to(grid, end)
    } else {
        old_bars.min(MOST_BARS)
    };
    let to_bar = |bar: u32| {
        if decided.is_some() {
            nearest(grid, time_of(old, f64::from(bar))).min(bars)
        } else {
            bar
        }
    };

    // Each part is a phase that has no bars yet. The later ones count.
    let originals: Vec<Phase> = (analysis.sections.iter())
        .map(|section| {
            let from = if section.start_bar == 0 {
                0
            } else {
                to_bar(section.start_bar)
            };
            let to = if section.end_bar == old_bars {
                bars
            } else {
                to_bar(section.end_bar)
            };
            Phase {
                label: section.label,
                start_bar: from,
                end_bar: to,
                from: Source::Analysis,
                confidence: percent(section.confidence),
            }
        })
        .collect();
    let corrections = above
        .iter()
        .rev()
        .flat_map(|&(source, track)| said_by(source, track, grid, bars));
    let parts: Vec<Phase> = originals.iter().copied().chain(corrections).collect();
    let phases = painted(&parts, bars);
    let musicky: Vec<Phase> = (tracks.iter())
        .filter(|(by, _)| *by == Source::Musicky)
        .flat_map(|(by, track)| said_by(*by, track, grid, bars))
        .collect();
    let strips = vec![
        (Source::Analysis, painted(&originals, bars)),
        (Source::Musicky, painted(&musicky, bars)),
    ];

    let events = analysis
        .events
        .iter()
        .map(|event| Event {
            kind: event.kind.clone(),
            bar: nearest(grid, event.time),
        })
        .collect();
    let energy = &analysis.bars.energy;
    let energy = if decided.is_some() {
        (0..bars)
            .filter_map(|bar| {
                let middle = time_of(grid, f64::from(bar) + 0.5);
                let old_bar = ((middle - old.first_downbeat) / bar_of(old)).floor();
                #[expect(
                    clippy::cast_possible_truncation,
                    clippy::cast_sign_loss,
                    reason = "a bar of a song is far inside usize, and it is 0 or more"
                )]
                let at = old_bar.max(0.0) as usize;
                energy.get(at.min(energy.len().checked_sub(1)?)).copied()
            })
            .collect()
    } else {
        energy.clone()
    };
    Song {
        grid,
        grid_from,
        grid_confidence: decided
            .is_none()
            .then(|| percent(analysis.grid.confidence))
            .flatten(),
        bars,
        phases,
        strips,
        events,
        energy,
        left_out: Vec::new(),
    }
}
