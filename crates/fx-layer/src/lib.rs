//! 1 layer of an FX in time. A script or a shape draws a picture for each frame. [`Pace`] says which time
//! and which beat it gets, and [`Pictures`] makes the picture that the lights show: the order and the
//! direction, then the hold, the offset, the background and the fades.
#![no_std]
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

use alloc::boxed::Box;
use alloc::vec::Vec;

/// Red, green and blue of 1 cell.
pub type Cell = [u8; 3];

/// A script goes at its own speed at this tempo.
const TEMPO: f64 = 120.0;
/// The pictures of 1 beat, or of 1 second, that a round keeps.
const KEPT: f64 = 8.0;

/// What the speed of a layer follows.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Follows {
    /// All that the script counts goes with the tempo.
    #[default]
    Tempo,
    /// The tempo changes nothing.
    Seconds,
}

/// The frame of the desk.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Desk {
    pub seconds: f64,
    pub beat: f64,
    pub bpm: f64,
}

/// What the script of a layer gets.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Own {
    pub seconds: f64,
    /// The steps that it counted.
    pub count: f64,
    /// The beat of a shape.
    pub beat: f64,
}

/// The clock of a script. It goes on when the speed changes.
#[derive(Clone, Copy, Debug, Default)]
pub struct Pace {
    /// The time of the desk in the last frame, and the time of the script.
    last: Option<(f64, f64)>,
    count: f64,
}

impl Pace {
    /// The frame `desk` for a script with the speed `speed`, where 1 is its own speed.
    pub fn next(&mut self, desk: Desk, speed: f64, follows: Follows) -> Own {
        let (before, own) = self.last.unwrap_or((desk.seconds, desk.seconds));
        let passed = (desk.seconds - before).max(0.0);
        let tempo = desk.bpm / TEMPO;
        let rate = match follows {
            Follows::Tempo => speed * tempo,
            Follows::Seconds => speed,
        };
        let own = own + passed * rate;
        self.last = Some((desk.seconds, own));
        self.count += passed * rate * TEMPO / 60.0;
        Own {
            seconds: own,
            count: self.count,
            beat: match follows {
                Follows::Tempo => desk.beat * speed,
                Follows::Seconds => self.count,
            },
        }
    }
}

/// The order of the pictures. An order that is not `Loop` works with rounds.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Order {
    #[default]
    Loop,
    /// 1 round forward and 1 round backward.
    PingPong,
    /// 1 round, and then its last picture stays.
    Once,
    /// The pictures of the round before, in no order.
    Random,
}

/// The settings of a layer that change its pictures. A time is in beats or in seconds, as the caller counts.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Settings {
    pub order: Order,
    /// Each round shows the pictures of the round before from the last one to the first one. Ping-pong goes
    /// both ways already.
    pub back: bool,
    /// How long 1 round is.
    pub round: f64,
    /// How long each picture stays. 0 is off, here and for the fades.
    pub hold: f64,
    /// How long a cell needs from dark to full, and back.
    pub fade_in: f64,
    pub fade_out: f64,
    /// How many cells the picture moves to the right and down. What goes out comes in on the other side.
    pub x: i32,
    pub y: i32,
    /// The colour under the cells that are dark.
    pub background: Option<Cell>,
    pub range: Range,
}

/// Where the light of each cell goes: a dark cell to `least` and a full one to `most`, from 0 to 1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Range {
    pub least: f32,
    pub most: f32,
    /// The colour of a cell that had no light yet.
    pub colour: Cell,
}

impl Default for Range {
    fn default() -> Self {
        Self {
            least: 0.0,
            most: 1.0,
            colour: [u8::MAX; 3],
        }
    }
}

/// A cell with less light than this, of 255, keeps the colour that it had: so few steps do not show a colour.
const SHOWS_COLOUR: f32 = 13.0;

impl Range {
    /// `light` in this range. `colour` is the colour that the cell had, with 1 as its brightest part.
    fn of(self, light: [f32; 3], colour: &mut Option<[f32; 3]>) -> [f32; 3] {
        let least = self.least.min(self.most);
        if least <= 0.0 {
            return light.map(|part| part * self.most);
        }
        let full = |of: [f32; 3]| {
            let brightest = brightest(of);
            (brightest >= SHOWS_COLOUR).then(|| of.map(|part| part / brightest))
        };
        *colour = full(light).or(*colour);
        let shown = colour.or_else(|| full(self.colour.map(f32::from)));
        let level = least * 255.0 + (self.most - least) * brightest(light).min(255.0);
        shown.unwrap_or_default().map(|part| part * level)
    }
}

type Picture = Box<[Cell]>;

/// The pictures of 1 round, each at its place.
type Round = Vec<Option<Picture>>;

/// The pictures of a layer that runs.
#[derive(Clone, Debug, Default)]
pub struct Pictures {
    /// The place in time at which the rounds began.
    from: Option<f64>,
    round: u64,
    /// The place in the round of the last picture that it kept.
    kept: Option<u64>,
    now: Round,
    before: Round,
    /// The number of the hold that shows, and its picture.
    held: Option<(f64, Picture)>,
    /// The light of each cell. A fade gives less than 1 step in a frame.
    light: Vec<[f32; 3]>,
    /// The last colour of each cell, for [`Range`].
    colours: Vec<Option<[f32; 3]>>,
    out: Vec<Cell>,
}

impl Pictures {
    /// The picture for the lights at the place `at` in time, `passed` after the picture before it. `live` is
    /// what the script drew now, row by row with `columns` cells.
    pub fn next(
        &mut self,
        live: &[Cell],
        columns: usize,
        settings: &Settings,
        (at, passed): (f64, f64),
    ) -> &[Cell] {
        let ordered = if settings.order == Order::Loop && !settings.back {
            self.from = None;
            None
        } else {
            self.ordered(live, settings, at)
        };
        let shown = ordered.unwrap_or_else(|| live.into());
        let shown = if settings.hold > 0.0 {
            let number = floor(at / settings.hold);
            match &self.held {
                Some((held, picture)) if *held == number && picture.len() == live.len() => {
                    picture.clone()
                }
                _ => {
                    self.held = Some((number, shown.clone()));
                    shown
                }
            }
        } else {
            self.held = None;
            shown
        };
        self.light.resize(live.len(), [0.0; 3]);
        self.colours.resize(live.len(), None);
        self.out.resize(live.len(), [0; 3]);
        let most = |fade: f64| {
            if fade > 0.0 {
                (255.0 * passed / fade) as f32
            } else {
                f32::MAX
            }
        };
        let (up, down) = (most(settings.fade_in), most(settings.fade_out));
        let rows = live.len().checked_div(columns).unwrap_or(0);
        let cells = (self.light.iter_mut()).zip(&mut self.colours);
        for (place, ((light, colour), out)) in cells.zip(&mut self.out).enumerate() {
            let from = moved(place / columns.max(1), settings.y, rows) * columns
                + moved(place % columns.max(1), settings.x, columns);
            let cell = shown.get(from).copied().unwrap_or_default();
            let cell = settings
                .background
                .map_or(cell.map(f32::from), |back| over(cell, back));
            for (light, to) in light.iter_mut().zip(cell) {
                *light = if to > *light {
                    to.min(*light + up)
                } else {
                    to.max(*light - down)
                };
            }
            // a cast stops at 255
            *out = (settings.range.of(*light, colour)).map(|part| (part + 0.5) as u8);
        }
        &self.out
    }

    /// The picture that the order gives. `None` while it shows what the script draws now.
    fn ordered(&mut self, live: &[Cell], settings: &Settings, at: f64) -> Option<Picture> {
        let from = *self.from.get_or_insert_with(|| {
            (self.round, self.kept) = (0, None);
            self.now.clear();
            self.before.clear();
            at
        });
        let all = ((settings.round * KEPT) as u64).max(1);
        let number = ((at - from).max(0.0) * KEPT) as u64;
        let (round, place) = (number / all, number % all);
        let is_way_back = settings.order == Order::PingPong && round % 2 == 1;
        let is_over = settings.order == Order::Once && round > 0;
        if round != self.round {
            self.round = round;
            if !is_way_back && !is_over {
                self.before = core::mem::take(&mut self.now);
            }
        }
        if !is_way_back && !is_over && self.kept != Some(number) {
            self.kept = Some(number);
            let place = usize::try_from(place).ok()?;
            if self.now.len() <= place {
                self.now.resize(place + 1, None);
            }
            *self.now.get_mut(place)? = Some(live.into());
        }
        let from_the_end = |round: &Round| back(round, usize::try_from(all - 1 - place).ok()?);
        match settings.order {
            Order::Loop => from_the_end(&self.before),
            Order::PingPong => is_way_back.then(|| from_the_end(&self.now)).flatten(),
            Order::Once if !is_over => None,
            Order::Once if !settings.back => self.now.iter().flatten().next_back().cloned(),
            Order::Once if round == 1 => from_the_end(&self.now),
            Order::Once => self.now.iter().flatten().next().cloned(),
            Order::Random => {
                let round = if self.before.is_empty() {
                    &self.now
                } else {
                    &self.before
                };
                let one = number.wrapping_mul(0x9E37_79B9_7F4A_7C15);
                let one = (one ^ (one >> 29)).wrapping_mul(0xBF58_476D_1CE4_E5B9) >> 32;
                let one = usize::try_from(one).ok()?.checked_rem(round.len())?;
                back(round, one)
            }
        }
    }
}

/// The picture at `place` of `round`, or the nearest one before it, or the first one: a round has a gap when
/// the frames are slow.
fn back(round: &Round, place: usize) -> Option<Picture> {
    let until = round.get(..=place).unwrap_or(round);
    let mut all = until.iter().rev().chain(round).flatten();
    all.next().cloned()
}

/// Where the cell `at` of `count` cells comes from, when the picture moves by `by`.
fn moved(at: usize, by: i32, count: usize) -> usize {
    let (Ok(at), Ok(count)) = (i64::try_from(at), i64::try_from(count)) else {
        return at;
    };
    let from = (at - i64::from(by)).checked_rem_euclid(count);
    from.and_then(|from| usize::try_from(from).ok())
        .unwrap_or(0)
}

/// `cell` with the colour `back` under it. The brighter the cell is, the less of `back` shows.
fn over(cell: Cell, back: Cell) -> [f32; 3] {
    let brightest = cell.into_iter().max().unwrap_or(0);
    let shows = 1.0 - f32::from(brightest) / 255.0;
    let [red, green, blue] = cell.map(f32::from);
    let [r, g, b] = back.map(|part| f32::from(part) * shows);
    [red + r, green + g, blue + b]
}

fn brightest(of: [f32; 3]) -> f32 {
    of.into_iter().fold(0.0, f32::max)
}

fn floor(value: f64) -> f64 {
    let whole = value as i64 as f64;
    if whole > value { whole - 1.0 } else { whole }
}
