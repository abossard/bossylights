//! The song as the operator sees it: the analysis with the corrections above it, as
//! `app/core/edits.ts` of Musicky calculates it.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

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
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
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
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Part {
    pub start: f64,
    pub end: f64,
    pub label: Label,
    /// Whether the analysis says another thing in its time than when the file got it (PHASE-PROJECT).
    /// [`project`] sets it, and no file has it.
    #[serde(skip)]
    pub changed: bool,
}

/// What one source says besides the analysis.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(from = "TrackFile")]
pub struct Track {
    pub grid: Option<Grid>,
    pub sections: Vec<Part>,
    /// For each of `sections`: what the analysis said in its time at the Save, the field
    /// `analysis` of the file of Bossylights. `None` with no such field.
    pub(crate) then: Vec<Option<Vec<Part>>>,
}

#[derive(Deserialize)]
struct TrackFile {
    grid: Option<Grid>,
    #[serde(default, deserialize_with = "known")]
    sections: Vec<SectionFile>,
}

#[derive(Deserialize)]
struct SectionFile {
    #[serde(flatten)]
    part: Part,
    analysis: Option<Value>,
}

impl From<TrackFile> for Track {
    fn from(TrackFile { grid, sections }: TrackFile) -> Self {
        let (sections, then) = (sections.into_iter())
            .map(|SectionFile { part, analysis }| {
                (part, analysis.and_then(|parts| known(parts).ok()))
            })
            .unzip();
        Self {
            grid,
            sections,
            then,
        }
    }
}

/// The parts that the desk knows. A part with an unknown label says nothing.
fn known<'de, D: Deserializer<'de>, T: DeserializeOwned>(from: D) -> Result<Vec<T>, D::Error> {
    let parts = Vec::<Value>::deserialize(from)?;
    Ok(parts
        .into_iter()
        .filter_map(|part| T::deserialize(part).ok())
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
    /// The id under which the folders have the song. The reader sets it: `project` does not know it.
    pub id: String,
    pub grid: Grid,
    pub grid_from: Source,
    /// The confidence of the analysis in the grid, in percent. `None` where a correction decided
    /// the grid.
    pub grid_confidence: Option<u8>,
    pub bars: u32,
    /// The phases without the corrections of Bossylights: the desk puts its own on them.
    pub below: Vec<Phase>,
    /// The corrections of Bossylights, as their file has them, each with its mark.
    pub saved: Vec<Part>,
    /// The phases that the analysis says, at its own times and not on these bars: what [`crate::save`]
    /// keeps under a correction. So it is the same on each grid.
    pub analysis: Vec<Part>,
    /// What the analysis and Musicky each say alone, on the same bars.
    pub strips: Vec<(Source, Vec<Phase>)>,
    pub events: Vec<Event>,
    pub energy: Vec<f32>,
    /// The corrections that the reader did not take. `project` gets none of them.
    pub left_out: Vec<LeftOut>,
    /// The same song on the grid of each other source that has one, in the order of the sources. The
    /// reader sets it.
    pub others: Vec<Song>,
}

/// Below this confidence, in percent, the operator must check the grid of the analysis: 39 of the 931
/// analyses of the owner are below it (measured 2026-12-26, D3).
const SURE_GRID: u8 = 80;

impl Song {
    /// Whether the song counts on a grid of which the analysis is not sure.
    pub fn has_unsure_grid(&self) -> bool {
        self.grid_confidence.is_some_and(|sure| sure < SURE_GRID)
    }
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

/// `grid` with its bar 1 on the first line of a bar at or after 0:00 in the file: the beat grid is for
/// the complete file, so no time of a song is before a full bar.
pub fn from_start(grid: Grid) -> Grid {
    let bar = bar_of(grid);
    let before = ((grid.first_downbeat + BEFORE_FILE) / bar).floor();
    Grid {
        first_downbeat: grid.first_downbeat - before * bar,
        ..grid
    }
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

/// What `source` says with its corrections `parts`, on the bars of `grid`.
fn said_by(source: Source, parts: &[Part], grid: Grid, bars: u32) -> impl Iterator<Item = Phase> {
    parts.iter().map(move |part| Phase {
        label: part.label,
        start_bar: nearest(grid, part.start).min(bars),
        end_bar: nearest(grid, part.end).min(bars),
        from: source,
        confidence: None,
    })
}

/// For each bar of a song of `bars` bars: the place in `parts` of the last part that has it.
fn last_part(parts: &[Phase], bars: u32) -> Vec<Option<usize>> {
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
    said
}

/// For each bar of a song of `bars` bars: the label that `parts` give it.
fn labels(parts: &[Phase], bars: u32) -> Vec<Option<Label>> {
    (last_part(parts, bars).into_iter())
        .map(|at| Some(parts.get(at?)?.label))
        .collect()
}

/// The corrections of `track`, each with the mark when `now`, the label that the analysis gives each
/// bar of `grid`, differs in its time from what it said at the Save.
fn marked(track: &Track, grid: Grid, now: &[Option<Label>]) -> Vec<Part> {
    let bars = u32::try_from(now.len()).unwrap_or(u32::MAX);
    (track.sections.iter().enumerate())
        .map(|(place, &part)| {
            let changed = (track.then.get(place).and_then(Option::as_ref)).is_some_and(|then| {
                let then: Vec<Phase> = said_by(Source::Analysis, then, grid, bars).collect();
                let bar = |time| nearest(grid, time).min(bars) as usize;
                let time = bar(part.start)..bar(part.end);
                labels(&then, bars).get(time.clone()) != now.get(time)
            });
            Part { changed, ..part }
        })
        .collect()
}

/// The phases that `parts` give a song of `bars` bars: for each bar, the last part that has it.
fn painted(parts: &[Phase], bars: u32) -> Vec<Phase> {
    let said = last_part(parts, bars);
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

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a percent from 0 to 100"
)]
fn percent(confidence: Option<f64>) -> Option<u8> {
    confidence.map(|percent| percent.round().clamp(0.0, 100.0) as u8)
}

/// The grid that a correction or VirtualDJ gives, when it is one.
fn grid_of(track: &Track) -> Option<Grid> {
    track.grid.filter(|grid| grid.period > 0.0)
}

/// Each source of `order` that has a grid: the analysis, and each one that gives a grid in `tracks`.
pub(crate) fn with_grid(
    tracks: &[(Source, Track)],
    order: &[Source],
) -> impl Iterator<Item = Source> {
    order.iter().copied().filter(|&source| {
        source == Source::Analysis
            || (tracks.iter()).any(|(by, track)| *by == source && grid_of(track).is_some())
    })
}

impl Analysis {
    /// How many bars the analysis says that the song has.
    fn bars_said(&self) -> u32 {
        (self.sections.iter())
            .map(|section| section.end_bar)
            .max()
            .unwrap_or(0)
            .max(u32::try_from(self.bars.energy.len()).unwrap_or(u32::MAX))
    }

    /// The beat grid is for the complete file of `length` s: bar 1 moves to the start of the file
    /// ([`from_start`]), and the bars go on to its end. Each section and the energy of each bar stay at
    /// their times, and the last section and the last energy go on with the bars. With no length the
    /// song ends where the analysis ends.
    pub(crate) fn over_file(&mut self, length: f64) {
        let grid = from_start(self.grid.grid);
        let moved = nearest(grid, self.grid.grid.first_downbeat);
        let said = self.bars_said();
        let bars = if length > 0.0 {
            bars_to(grid, length)
        } else {
            said.saturating_add(moved).min(MOST_BARS)
        };
        for section in &mut self.sections {
            if section.start_bar > 0 {
                section.start_bar = section.start_bar.saturating_add(moved).min(bars);
            }
            section.end_bar = if section.end_bar == said {
                bars
            } else {
                section.end_bar.saturating_add(moved).min(bars)
            };
        }
        let energy = &mut self.bars.energy;
        if let (Some(&first), Some(&last)) = (energy.first(), energy.last()) {
            energy.splice(0..0, std::iter::repeat_n(first, moved.min(bars) as usize));
            energy.resize(bars as usize, last);
        }
        self.grid.grid = grid;
    }
}

/// The song of `analysis` with `tracks` above it, each in the place of its source in `order`.
/// A source after [`Source::Analysis`] does not count. The song counts on the grid of `selected`. With
/// `None`, or when that source has no grid, the first source with a grid gives it.
pub fn project(
    analysis: &Analysis,
    tracks: &[(Source, Track)],
    order: &[Source],
    selected: Option<Source>,
) -> Song {
    let above: Vec<(Source, &Track)> = order
        .iter()
        .take_while(|&&source| source != Source::Analysis)
        .filter_map(|&source| {
            let track = tracks.iter().find(|(by, _)| *by == source)?;
            Some((source, &track.1))
        })
        .collect();
    let old = analysis.grid.grid;
    let old_bars = analysis.bars_said();
    let given = |of: Option<Source>| {
        (above.iter())
            .filter(|(source, _)| of.is_none_or(|of| of == *source))
            .find_map(|&(source, track)| Some((source, from_start(grid_of(track)?))))
    };
    let decided = match selected {
        Some(Source::Analysis) => None,
        selected => given(selected).or_else(|| given(None)),
    };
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
    let now = labels(&originals, bars);
    // The first bar starts with the song.
    let start = |bar| match bar {
        0 => 0.0,
        bar => time_of(old, f64::from(bar)),
    };
    let said = (analysis.sections.iter())
        .map(|section| Part {
            start: start(section.start_bar),
            end: time_of(old, f64::from(section.end_bar)),
            label: section.label,
            changed: false,
        })
        .collect();
    let saved: Vec<Part> = (above.iter())
        .filter(|(source, _)| *source == Source::Bossylights)
        .flat_map(|(_, track)| marked(track, grid, &now))
        .collect();
    let corrections = (above.iter().rev())
        .filter(|(source, _)| *source != Source::Bossylights)
        .flat_map(|&(source, track)| said_by(source, &track.sections, grid, bars));
    let parts: Vec<Phase> = originals.iter().copied().chain(corrections).collect();
    let below = painted(&parts, bars);
    let musicky: Vec<Phase> = (tracks.iter())
        .filter(|(by, _)| *by == Source::Musicky)
        .flat_map(|(by, track)| said_by(*by, &track.sections, grid, bars))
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
        id: String::new(),
        grid,
        grid_from,
        grid_confidence: decided
            .is_none()
            .then(|| percent(analysis.grid.confidence))
            .flatten(),
        bars,
        below,
        saved,
        analysis: said,
        strips,
        events,
        energy,
        left_out: Vec::new(),
        others: Vec::new(),
    }
}
