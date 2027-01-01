//! Which channels a fixture takes from an address on, and how a pixel panel is made.
//!
//! ```text
//! type, mode and wiring --Kind::shape--> Shape --Shape::from(first channel)--> Taken
//! ```
//!
//! | Fixture | At the end of a universe |
//! |---|---|
//! | a pixel panel or an LED strip | goes on in the next universe. Its [`Split`] says what stays together, and what is left of the universe is free |
//! | more than 512 channels | goes on in the next universe |
//! | each other one | does not fit |

use crate::{ADDRESSES, Placed, unflat};
use alloc::boxed::Box;
use alloc::format;
use alloc::string::String;
use alloc::vec;
use alloc::vec::Vec;
use core::num::{NonZeroU16, NonZeroU32};
use engine_core::{
    Along, ChannelNumbers, ChannelRun, Color, Corner, FixtureOptions, LightNumber, Panel,
    PixelOrder, Pixels, Refusal, Split, Wire, Wiring,
};
use fixture_library::{Byte, Channel, Function, Layout, Mode};

/// The maker of the fixtures that have no definition file.
const GENERIC: &str = "Generic";
const PANELS: [&str; 2] = ["Pixel panel", "RGBW pixel panel"];
const STRIPS: [&str; 2] = ["RGB strip", "RGBW strip"];

/// The channels of a fixture over the full space, counted from 0, in the order of its mode.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Taken(Box<[ChannelRun]>);

impl Taken {
    /// `count` channels one after the other.
    pub fn run(start: u32, count: usize) -> Self {
        let count = u32::try_from(count).unwrap_or(u32::MAX);
        Self(vec![ChannelRun { start, count }].into())
    }

    pub fn runs(&self) -> &[ChannelRun] {
        &self.0
    }

    /// The first channel.
    pub fn start(&self) -> u32 {
        self.0.first().map_or(0, |run| run.start)
    }

    /// Each universe with a channel of it, from 0, maybe more than 1 time.
    pub fn universes(&self) -> impl Iterator<Item = usize> + '_ {
        let universe = |at: u32| at as usize / ADDRESSES;
        (self.0.iter()).flat_map(move |run| {
            universe(run.start)..=universe(run.start + run.count.saturating_sub(1))
        })
    }

    /// The channel after the last one.
    pub fn end(&self) -> u32 {
        self.0.last().map_or(0, end)
    }

    /// The channel at the place `index` of the mode, from 0.
    pub fn at(&self, index: usize) -> Option<u32> {
        ChannelRun::at(&self.0, index)
    }

    /// The place in the mode, from 0, of the channel `at`.
    pub fn index(&self, at: u32) -> Option<usize> {
        let mut before = 0;
        for run in &self.0 {
            if (run.start..end(run)).contains(&at) {
                return usize::try_from(before + at - run.start).ok();
            }
            before += run.count;
        }
        None
    }

    pub fn channels(&self) -> impl Iterator<Item = u32> + '_ {
        self.0.iter().flat_map(|run| run.start..end(run))
    }

    /// The end of the first run here that has a channel of `other`.
    pub fn meets(&self, other: &Self) -> Option<u32> {
        let meets = |run: &&ChannelRun| {
            (other.0.iter()).any(|each| run.start < end(each) && each.start < end(run))
        };
        self.0.iter().find(meets).map(end)
    }

    /// The address of the first channel.
    pub fn address(&self) -> ChannelNumbers {
        let first = usize::try_from(self.start()).ok().and_then(unflat);
        first.unwrap_or(ChannelNumbers {
            universe: 1,
            address: 1,
        })
    }
}

fn end(run: &ChannelRun) -> u32 {
    run.start.saturating_add(run.count)
}

/// How many channels a fixture takes, and what of it stays together in 1 universe.
#[derive(Clone, Copy)]
pub(crate) struct Shape {
    pub channels: usize,
    /// The channels of each part that stays together, `None` for no such part.
    block: Option<usize>,
    /// It goes on in the next universe.
    crosses: bool,
}

impl Shape {
    /// `channels` channels one after the other.
    pub fn plain(channels: usize) -> Self {
        Self {
            channels,
            block: None,
            crosses: channels > ADDRESSES,
        }
    }

    /// This shape for a fixture that goes on in the next universe, whatever it is.
    pub fn crossing(self) -> Self {
        Self {
            crosses: true,
            ..self
        }
    }

    /// The refusal of a place that does not hold the fixture.
    pub fn past_the_end(&self) -> Refusal {
        Refusal::PastTheEnd {
            channels: u16::try_from(self.channels).unwrap_or(u16::MAX),
        }
    }

    /// The channels of the fixture from the channel `start` on.
    pub fn from(&self, start: usize) -> Taken {
        let number = |at: usize| u32::try_from(at).unwrap_or(u32::MAX);
        let Some(block) = self.block else {
            return Taken::run(number(start), self.channels);
        };
        let mut runs: Vec<ChannelRun> = Vec::new();
        let mut at = start;
        for _ in 0..self.channels / block.max(1) {
            let rest = ADDRESSES - at % ADDRESSES;
            if block > rest {
                at += rest;
            }
            match runs.last_mut().filter(|run| end(run) == number(at)) {
                Some(run) => run.count += number(block),
                None => runs.push(ChannelRun {
                    start: number(at),
                    count: number(block),
                }),
            }
            at += block;
        }
        Taken(runs.into())
    }

    /// Whether the fixture can be at `start`, in an engine with `space` channels.
    pub fn fits(&self, start: usize, space: usize) -> bool {
        let inside = self.crosses || start % ADDRESSES + self.channels <= ADDRESSES;
        inside && self.from(start).end() as usize <= space
    }

    /// Whether the desk selects `start` with no hand: it splits no fixture over 2 universes that 1
    /// can hold, and a panel that keeps its pixels together starts with a universe.
    pub fn suits(&self, start: usize) -> bool {
        let taken = self.from(start);
        let one = taken.start() as usize / ADDRESSES
            == taken.end().saturating_sub(1) as usize / ADDRESSES;
        one || self.block.is_some() && start.is_multiple_of(ADDRESSES)
            || self.block.is_none() && self.channels > ADDRESSES
    }
}

/// A type in one of its modes, with the wiring of a pixel panel.
#[derive(Clone, Copy)]
pub(crate) struct Kind<'a> {
    pub maker: &'a str,
    pub model: &'a str,
    pub mode: &'a Mode,
    pub wiring: Wiring,
}

impl<'a> Kind<'a> {
    /// The type `model` of the fixtures with no definition file.
    pub fn generic(model: &'a str, mode: &'a Mode) -> Self {
        Self {
            maker: GENERIC,
            model,
            mode,
            wiring: Wiring::default(),
        }
    }

    /// A fixture of this kind, as a show file keeps it.
    pub fn placed(
        &self,
        fixture: NonZeroU16,
        user_number: u32,
        name: String,
        at: ChannelNumbers,
        first: LightNumber,
        options: FixtureOptions,
    ) -> Placed {
        Placed {
            fixture,
            user_number: NonZeroU32::new(user_number).unwrap_or(NonZeroU32::MIN),
            name,
            maker: self.maker.into(),
            model: self.model.into(),
            mode: self.mode.clone(),
            at,
            wiring: self.wiring,
            first: first.index() + 1,
            options,
        }
    }

    /// What the pixel panel is, `None` for each other fixture.
    pub fn panel(&self) -> Option<Panel> {
        let Layout { width, height } =
            (self.mode.layout).filter(|_| self.maker == GENERIC && PANELS.contains(&self.model))?;
        let size = self.mode.channels.len() / self.mode.pixels.len().max(1);
        let first = || {
            (self.mode.channels.iter().take(size)).filter_map(|each| each.declared.colour.as_ref())
        };
        let color = ORDERS
            .into_iter()
            .find(|order| functions(*order).iter().eq(first()))?;
        Some(Panel {
            columns: Pixels::try_from(width).ok()?,
            rows: Pixels::try_from(height).ok()?,
            color,
            wiring: self.wiring,
        })
    }

    pub fn shape(&self) -> Shape {
        let channels = self.mode.channels.len();
        let Some(panel) = self.panel() else {
            let strip = self.maker == GENERIC && STRIPS.contains(&self.model);
            return Shape {
                crosses: strip || channels > ADDRESSES,
                ..Shape::plain(channels)
            };
        };
        let pixel = functions(panel.color).len();
        let line = match panel.wiring.along {
            Along::Rows => panel.columns,
            Along::Columns => panel.rows,
        };
        let line = pixel * usize::from(line.count());
        Shape {
            channels,
            block: match panel.wiring.split {
                Split::Fill => None,
                Split::FullPixels => Some(pixel),
                Split::FullRows => Some(if line <= ADDRESSES { line } else { pixel }),
            },
            crosses: true,
        }
    }
}

const ORDERS: [PixelOrder; 5] = [
    PixelOrder::Rgb,
    PixelOrder::Grb,
    PixelOrder::Bgr,
    PixelOrder::Rgbw,
    PixelOrder::Grbw,
];

/// The channels of a pixel.
fn functions(order: PixelOrder) -> &'static [Function] {
    use Function::{Blue, Green, Red, White};
    match order {
        PixelOrder::Rgb => &[Red, Green, Blue],
        PixelOrder::Grb => &[Green, Red, Blue],
        PixelOrder::Bgr => &[Blue, Green, Red],
        PixelOrder::Rgbw => &[Red, Green, Blue, White],
        PixelOrder::Grbw => &[Green, Red, Blue, White],
    }
}

/// A generic strip of `pixels` pixels without a definition file: its model's name, and a
/// mode of one head per pixel in one row.
pub(crate) fn strip(pixels: Pixels, color: Color) -> (&'static str, Mode) {
    let [rgb, rgbw] = STRIPS;
    let (model, order) = match color {
        Color::Rgb => (rgb, PixelOrder::Rgb),
        Color::Rgbw => (rgbw, PixelOrder::Rgbw),
    };
    let row = 0..pixels.count();
    let name = format!("{} pixels", pixels.count());
    (
        model,
        grid(name, (pixels.count(), 1), order, row.map(|x| (x, 0))),
    )
}

/// A generic pixel panel without a definition file: its model's name, and a mode of one head per
/// pixel, row by row from the top left. The wiring says which channels each head has.
pub(crate) fn panel(panel: &Panel) -> (&'static str, Mode) {
    let size = (panel.columns.count(), panel.rows.count());
    let name = format!("{} columns, {} rows", size.0, size.1);
    let [rgb, rgbw] = PANELS;
    let model = if functions(panel.color).len() == 4 {
        rgbw
    } else {
        rgb
    };
    (
        model,
        grid(name, size, panel.color, wire(size, &panel.wiring)),
    )
}

/// The place of each pixel of a panel, its column and its row from 0, in the order of the wire.
fn wire((columns, rows): (u16, u16), wiring: &Wiring) -> impl Iterator<Item = (u16, u16)> + use<> {
    let Wiring {
        corner,
        wire,
        along,
        ..
    } = *wiring;
    let (lines, long) = match along {
        Along::Rows => (rows, columns),
        Along::Columns => (columns, rows),
    };
    let turned = |on: bool, at: u16, most: u16| if on { most - 1 - at } else { at };
    (0..lines).flat_map(move |line| {
        (0..long).map(move |at| {
            let at = turned(wire == Wire::Snake && line % 2 == 1, at, long);
            let (x, y) = match along {
                Along::Rows => (at, line),
                Along::Columns => (line, at),
            };
            let right = matches!(corner, Corner::TopRight | Corner::BottomRight);
            let low = matches!(corner, Corner::BottomLeft | Corner::BottomRight);
            (turned(right, x, columns), turned(low, y, rows))
        })
    })
}

/// A mode `name` of `width` by `height` heads, row by row. The channels of the pixels follow each
/// other as `wire` gives their places.
fn grid(
    name: String,
    (width, height): (u16, u16),
    order: PixelOrder,
    wire: impl Iterator<Item = (u16, u16)>,
) -> Mode {
    let functions = functions(order);
    let channel = |function: &Function| {
        let mut channel = Channel {
            name: format!("{function:?}"),
            declared: Default::default(),
            byte: Byte::Coarse,
            default: None,
            direction: None,
            ranges: vec![],
        };
        channel.declared.colour = Some(function.clone());
        channel
    };
    let count = usize::from(width) * usize::from(height);
    let mut pixels: Vec<Vec<u16>> = vec![vec![]; count];
    let mut numbers = 0..=u16::MAX;
    for (x, y) in wire {
        let at = usize::from(y) * usize::from(width) + usize::from(x);
        if let Some(pixel) = pixels.get_mut(at) {
            *pixel = numbers.by_ref().take(functions.len()).collect();
        }
    }
    Mode {
        name,
        channels: (0..count)
            .flat_map(|_| functions.iter().map(channel))
            .collect(),
        beams: vec![],
        pixels,
        layout: Some(Layout { width, height }),
        degrees: None,
    }
}
