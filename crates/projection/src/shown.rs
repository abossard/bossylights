//! What the picture of the view Engine draws (ENGINE-GRAPH): the parts that show, the lines between
//! them, and the lights that each part controls now. A large show draws no more than it needs:
//! a light that is in a group shows as its group until it has a finding, and a cue stack shows
//! while it gives values, has a finding or is on the way of the last press. An FX shows while it
//! runs or has a finding.

use crate::control::Control;
use crate::part::PartState;
use crate::{Graph, milliseconds};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::Property;
use engine_core::health::AfterHandoff;
use engine_core::record::{Condition, Measure, Part, PartKind};
use serde::Serialize;

/// The readings in which an FX, a song or its Playhead with no value still runs: 1 s.
const RUNS: u64 = 10;

/// A part that shows.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PartNow {
    #[cfg_attr(feature = "ts", ts(flatten))]
    #[serde(flatten)]
    pub part: Part,
    /// `absent`, `ok`, `held`, `lost` or `again`.
    pub state: &'static str,
    /// Whether it gives values: `false` for a cue stack that ended, and for the song and the
    /// Playhead while the song does not run.
    pub runs: bool,
    /// The newest value of what the engine measures there first, in ms or as a count. The time
    /// between data is the usual one.
    pub value: Option<f64>,
    /// The lights that it controls now. A light that cue stacks take from each other is of each one.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub controls: BTreeSet<Part>,
    /// Who controls it, for a light or a group that a part controls.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub holders: Option<Holders>,
    /// The lights of a group that show as the group.
    pub lights: u16,
    /// What follows the handoff of an output. The server fills it in.
    pub after_handoff: Option<AfterHandoff>,
}

/// The parts that have the intensity, the colour and the position of a light now. More than one
/// has a property when cue stacks take it from each other, or in a light with more than one head.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Holders {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub intensity: BTreeSet<Part>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub colour: BTreeSet<Part>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub position: BTreeSet<Part>,
}

impl Holders {
    fn add(&mut self, property: Option<Property>, holder: Part) {
        let holders = match property {
            Some(Property::Intensity) => &mut self.intensity,
            Some(Property::Colour) => &mut self.colour,
            Some(Property::Position) => &mut self.position,
            Some(Property::Gobo(_) | Property::Control(_)) | None => return,
        };
        holders.insert(holder);
    }
}

/// A line of the picture: from one part to another.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Line {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub from: Part,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub to: Part,
    /// Whether a fault of `from` can give one of `to` ([`Graph::results`]).
    pub carries: bool,
}

/// The picture.
pub(crate) struct Shown {
    pub parts: Vec<PartNow>,
    pub lines: Vec<Line>,
    /// The cue stacks that do not show.
    pub hidden: usize,
}

/// The picture of `graph` at the reading `now`, with the state of each part, who has each light,
/// the parts with an open finding (`open`) and the part that the last press changed (`pressed`).
pub(crate) fn shown(
    graph: &Graph,
    states: &BTreeMap<Part, Arc<PartState>>,
    control: &Control,
    (open, pressed): (&BTreeSet<Part>, Option<Part>),
    now: u64,
) -> Shown {
    let running: BTreeSet<Part> = control.running().collect();
    let works = |part: Part| (states.get(&part)).is_some_and(|state| state.worked(now, RUNS));
    // Where the picture draws `part`: `None` for a cue stack and for an FX that do not show.
    let place = |part: Part| {
        if part.kind == PartKind::CueStack {
            let shows = running.contains(&part) || open.contains(&part) || pressed == Some(part);
            return shows.then_some(part);
        }
        if part.kind == PartKind::Fx {
            return (works(part) || open.contains(&part)).then_some(part);
        }
        let light = part.kind == PartKind::Light && !open.contains(&part);
        let group = light.then(|| graph.group(part)).flatten();
        Some(group.unwrap_or(part))
    };
    let fx = states
        .keys()
        .copied()
        .filter(|part| part.kind == PartKind::Fx);
    let all: Vec<Part> = graph.parts().chain(fx).collect();
    let mut lights = BTreeMap::<Part, u16>::new();
    let mut parts = BTreeSet::new();
    let mut hidden = 0;
    for &part in &all {
        match place(part) {
            None => hidden += usize::from(part.kind == PartKind::CueStack),
            Some(at) => {
                if at != part {
                    *lights.entry(at).or_default() += 1;
                }
                parts.insert(at);
            }
        }
    }
    let mut lines = BTreeSet::new();
    for &from in &all {
        for to in graph.next(from) {
            if let (Some(from), Some(to)) = (place(from), place(to)) {
                lines.insert((from, to));
            }
        }
    }
    let mut controls = BTreeMap::<Part, BTreeSet<Part>>::new();
    let mut holders = BTreeMap::<Part, Holders>::new();
    for (channels, light) in graph.channels() {
        let Some(at) = place(light) else { continue };
        let now = control.holders(channels);
        let now = now.map(|(channel, holder)| (graph.property(channel), holder));
        // The channels of a light with a finding can change hands more often than somebody asks.
        let state = states.get(&light).filter(|_| open.contains(&light));
        let hands = state.map_or(&[][..], |state| state.hands());
        // Most channels in a row are the same.
        let mut before = None;
        for (property, holder) in now.chain(hands.iter().copied()) {
            if before.replace((property, holder)) != Some((property, holder)) {
                controls.entry(holder).or_default().insert(at);
                holders.entry(at).or_default().add(property, holder);
            }
        }
    }
    let parts = parts.into_iter().map(|part| {
        let state = states.get(&part);
        let measure = part.kind.row().measures.first();
        let value = state.zip(measure).and_then(|(state, &measure)| {
            if measure == Measure::Gap {
                state.middle(measure)
            } else {
                state.newest(measure)
            }
        });
        let runs = if part.kind == PartKind::CueStack {
            running.contains(&part)
        } else {
            let rests = [PartKind::Fx, PartKind::Song, PartKind::Playhead];
            works(part) || !rests.contains(&part.kind)
        };
        PartNow {
            part,
            state: state
                .map_or(Condition::Absent, |state| state.condition())
                .word(),
            runs,
            value,
            controls: controls.remove(&part).unwrap_or_default(),
            holders: holders.remove(&part),
            lights: lights.get(&part).copied().unwrap_or(0),
            after_handoff: None,
        }
    });
    Shown {
        parts: parts.collect(),
        lines: lines
            .into_iter()
            .map(|(from, to)| Line {
                from,
                to,
                carries: Graph::carries(from, to),
            })
            .collect(),
        hidden,
    }
}

/// What a picked part measured in the last 2 minutes.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Readings {
    /// The word of the measure in the rules.
    pub measure: &'static str,
    pub now: Option<f64>,
    pub usual: Option<f64>,
    pub most: Option<f64>,
    /// The values of the first measure, each with the time of its reading in ms.
    #[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))]
    pub values: Vec<(u64, f64)>,
}

/// The readings that the desk keeps of a picked part: 2 minutes.
const KEPT: u64 = 1_200;

/// The values of one part, from the time when somebody picked it.
#[derive(Clone)]
pub(crate) struct Watched {
    pub part: Part,
    values: Vec<(u64, Measure, f64)>,
}

impl Watched {
    pub(crate) fn new(part: Part) -> Self {
        Self {
            part,
            values: Vec::new(),
        }
    }

    /// The values of the reading `reading`.
    pub(crate) fn add(&mut self, reading: u64, values: &[(Measure, f64)]) {
        let old = self
            .values
            .partition_point(|&(each, ..)| each + KEPT <= reading);
        // Once in a while, so a reading costs little.
        if old > KEPT as usize / 4 {
            self.values.drain(..old);
        }
        let values = values
            .iter()
            .map(|&(measure, value)| (reading, measure, value));
        self.values.extend(values);
    }

    /// Each time that the part has, at the reading `now`.
    pub(crate) fn told(&self, state: Option<&PartState>, now: u64) -> Vec<Readings> {
        let measures = self.part.kind.row().measures.iter();
        let measures = measures.filter(|&&measure| measure != Measure::State);
        (measures.enumerate())
            .map(|(at, &measure)| {
                let of = || {
                    (self.values.iter())
                        .filter(move |&&(reading, each, _)| each == measure && reading + KEPT > now)
                };
                Readings {
                    measure: measure.word(),
                    now: state.and_then(|state| state.newest(measure)),
                    usual: state.and_then(|state| state.middle(measure)),
                    most: of().map(|&(_, _, value)| value).reduce(f64::max),
                    values: if at == 0 {
                        of().map(|&(reading, _, value)| (milliseconds(reading), value))
                            .collect()
                    } else {
                        Vec::new()
                    },
                }
            })
            .collect()
    }
}
