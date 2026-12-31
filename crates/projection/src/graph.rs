//! The graph of the parts, from the show: what each part gives its data to.

use alloc::collections::{BTreeMap, BTreeSet};
use alloc::{vec, vec::Vec};
use core::ops::Range;
use engine_core::record::{Group, Need, Part, PartKind};
use engine_core::{ADDRESSES, OutputNumber, Property, Rate, UniverseSet};

/// The parts of a show. The default is a show with no part.
#[derive(Default)]
pub struct Show {
    pub outputs: Vec<Output>,
    pub fixtures: Vec<Fixture>,
    /// The property of a light that each channel shows, from address 1 of universe 1 on. A channel
    /// after the last one shows none.
    pub properties: Vec<Option<Property>>,
    /// The lines from the inputs that the show or a mapping uses, each to a part that each show has.
    pub inputs: Vec<(Part, Part)>,
    pub cue_stacks: Vec<CueStack>,
    /// The numbers of the fixtures of each group, in the order of the groups.
    pub groups: Vec<Vec<u16>>,
}

pub struct CueStack {
    pub stack: u16,
    /// Its times count in beats.
    pub in_beats: bool,
}

pub struct Output {
    pub number: OutputNumber,
    pub universes: UniverseSet,
    pub rate: Rate,
}

/// A run of the channels of a fixture. One that leaves channels free between them has 1 for each run.
pub struct Fixture {
    pub number: u16,
    /// Its channels, counted from 0 at address 1 of universe 1.
    pub channels: Range<u32>,
}

/// The parts that each show has once. The FX are no parts of the show: each one that runs is a part.
const ALWAYS: [PartKind; 8] = [
    PartKind::Engine,
    PartKind::Window,
    PartKind::Press,
    PartKind::Tempo,
    PartKind::Playhead,
    PartKind::Programmer,
    PartKind::Song,
    PartKind::Frame,
];

/// The lines from each part of a kind to each part of another kind. An input has the lines of
/// [`Show::inputs`], an output has a line to the lights of its universes, and the tempo to the cue
/// stacks that count in beats.
const LINES: [(PartKind, PartKind); 13] = [
    (PartKind::Engine, PartKind::Press),
    (PartKind::Engine, PartKind::Tempo),
    (PartKind::Engine, PartKind::Playhead),
    (PartKind::Engine, PartKind::Frame),
    (PartKind::Window, PartKind::Press),
    (PartKind::Press, PartKind::Programmer),
    (PartKind::Press, PartKind::CueStack),
    (PartKind::Press, PartKind::Song),
    (PartKind::Playhead, PartKind::Song),
    (PartKind::Programmer, PartKind::Frame),
    (PartKind::CueStack, PartKind::Frame),
    (PartKind::Song, PartKind::Frame),
    (PartKind::Frame, PartKind::Output),
];

/// The parts in their order. The lines of the part at place `n` go to the places in
/// `to[ends[n - 1]..ends[n]]`.
#[derive(Default)]
pub struct Graph {
    parts: Vec<Part>,
    ends: Vec<usize>,
    to: Vec<usize>,
    /// The rate of each output, in the order of the outputs.
    rates: Vec<(OutputNumber, Rate)>,
    /// The channels of each light, in their order.
    lights: Vec<(Range<u32>, Part)>,
    /// As [`Show::properties`] has them.
    properties: Vec<Option<Property>>,
    /// The first group of each light that is in one.
    groups: BTreeMap<Part, Part>,
}

impl Graph {
    pub fn new(show: &Show) -> Self {
        let light = |fixture: &Fixture| Part {
            kind: PartKind::Light,
            number: fixture.number,
        };
        let mut parts: Vec<Part> = ALWAYS.into_iter().map(Part::only).collect();
        parts.extend(show.inputs.iter().map(|&(input, _)| input));
        parts.extend(
            show.outputs
                .iter()
                .map(|output| Part::output(output.number)),
        );
        let cue_stacks = show.cue_stacks.iter();
        parts.extend(cue_stacks.map(|stack| Part::cue_stack(stack.stack)));
        parts.extend(show.fixtures.iter().map(light));
        parts.sort_unstable();
        parts.dedup();

        let of = |kind| {
            let start = parts.partition_point(|part| part.kind < kind);
            let end = parts.partition_point(|part| part.kind <= kind);
            parts.get(start..end).unwrap_or_default().iter().copied()
        };
        let mut lines: Vec<(Part, Part)> = LINES
            .into_iter()
            .flat_map(|(from, to)| of(from).flat_map(move |from| of(to).map(move |to| (from, to))))
            .chain(show.inputs.iter().copied())
            .collect();
        let in_beats = show.cue_stacks.iter().filter(|stack| stack.in_beats);
        let tempo = Part::only(PartKind::Tempo);
        lines.extend(in_beats.map(|stack| (tempo, Part::cue_stack(stack.stack))));
        for output in &show.outputs {
            let sent = |fixture: &&Fixture| {
                let universe = |at: u32| u16::try_from(at / ADDRESSES as u32 + 1).ok();
                let ends = universe(fixture.channels.start)
                    .zip(universe(fixture.channels.end.saturating_sub(1)));
                ends.is_some_and(|(first, last)| {
                    (first..=last).any(|universe| output.universes.has(universe))
                })
            };
            let part = Part::output(output.number);
            let lights = show.fixtures.iter().filter(sent);
            lines.extend(lights.map(|to| (part, light(to))));
        }
        lines.sort_unstable();
        lines.dedup();
        let fixtures = show.fixtures.iter();
        let mut lights: Vec<_> = fixtures.map(|f| (f.channels.clone(), light(f))).collect();
        lights.sort_unstable_by_key(|(channels, _)| channels.start);
        // A light of more than 1 group shows in the smallest one, and of 2 of the same size in the
        // first one.
        let mut by_size: Vec<_> = (1..).zip(&show.groups).collect();
        by_size.sort_by_key(|(_, members)| members.iter().collect::<BTreeSet<_>>().len());
        let mut groups = BTreeMap::new();
        for (number, members) in by_size {
            let group = Part {
                kind: PartKind::LightGroup,
                number,
            };
            for &fixture in members {
                let light = Part {
                    kind: PartKind::Light,
                    number: fixture,
                };
                groups.entry(light).or_insert(group);
            }
        }
        Self {
            groups,
            ends: parts
                .iter()
                .map(|part| lines.partition_point(|(from, _)| from <= part))
                .collect(),
            to: lines
                .iter()
                .filter_map(|(_, to)| parts.binary_search(to).ok())
                .collect(),
            rates: show.outputs.iter().map(|o| (o.number, o.rate)).collect(),
            lights,
            properties: show.properties.clone(),
            parts,
        }
    }

    pub(crate) fn has(&self, part: Part) -> bool {
        part.kind == PartKind::Fx || self.parts.binary_search(&part).is_ok()
    }

    /// The parts that get data directly from `part`. An FX gives it to the engine frame.
    pub(crate) fn next(&self, part: Part) -> impl Iterator<Item = Part> {
        let place = self.parts.binary_search(&part).ok();
        let lines = place.and_then(|place| {
            let start = place
                .checked_sub(1)
                .and_then(|before| self.ends.get(before));
            self.to.get(*start.unwrap_or(&0)..*self.ends.get(place)?)
        });
        let places = lines.unwrap_or_default().iter();
        let frame = (part.kind == PartKind::Fx).then_some(Part::only(PartKind::Frame));
        places
            .filter_map(|&place| self.parts.get(place).copied())
            .chain(frame)
    }

    /// Whether a fault of `from` goes on to `to`, the part after it. A fault before the engine frame
    /// changes the values, but it stops no frame: a finding at the frame, at an output or at a
    /// light does not come from it.
    pub(crate) fn carries(from: Part, to: Part) -> bool {
        to.kind != PartKind::Frame || from.kind.row().group == Group::Engine
    }

    /// `part` and each part that can have a finding because of a fault there.
    pub(crate) fn results(&self, part: Part) -> BTreeSet<Part> {
        let mut results = BTreeSet::from([part]);
        let mut open = vec![part];
        while let Some(part) = open.pop() {
            let next = self.next(part).filter(|&next| Self::carries(part, next));
            open.extend(next.filter(|&next| results.insert(next)));
        }
        results
    }

    /// The lights with a channel in the `count` channels from `first` on, each with these channels.
    pub(crate) fn lights(
        &self,
        first: u32,
        count: u16,
    ) -> impl Iterator<Item = (Range<u32>, Part)> {
        let end = first + u32::from(count);
        let start = self
            .lights
            .partition_point(|(channels, _)| channels.end <= first);
        let lights = self.lights.get(start..).unwrap_or_default().iter();
        let lights = lights.take_while(move |(channels, _)| channels.start < end);
        lights.map(move |(channels, light)| {
            (channels.start.max(first)..channels.end.min(end), *light)
        })
    }

    /// Each part of the show, in the order of the kinds and the numbers. The FX are not here.
    pub(crate) fn parts(&self) -> impl Iterator<Item = Part> {
        self.parts.iter().copied()
    }

    /// The channels of each light.
    pub(crate) fn channels(&self) -> impl Iterator<Item = (Range<u32>, Part)> {
        self.lights.iter().cloned()
    }

    /// The property of a light that `channel` shows.
    pub(crate) fn property(&self, channel: u32) -> Option<Property> {
        self.properties.get(channel as usize).copied().flatten()
    }

    /// The group that the picture shows `light` in.
    pub(crate) fn group(&self, light: Part) -> Option<Part> {
        self.groups.get(&light).copied()
    }

    pub(crate) fn rate(&self, output: OutputNumber) -> Option<Rate> {
        let mut rates = self.rates.iter();
        rates.find_map(|&(number, rate)| (number == output).then_some(rate))
    }

    /// The parts that the show plays with, those that it needs first.
    pub(crate) fn needs(&self) -> Vec<(Part, Need)> {
        let mut needs: Vec<_> = self
            .parts
            .iter()
            .filter_map(|&part| Some((part, part.kind.row().need?)))
            .collect();
        needs.sort_by_key(|&(_, need)| need);
        needs
    }
}
