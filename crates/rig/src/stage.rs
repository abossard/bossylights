//! What an operator sees of a fixture: its body, and the light that each of its heads gives
//! for the bytes that go out. The one place that knows which channel gives light, colour or a
//! direction (VISUALIZER-LIVE). A calculation: a fixture is read when it is patched, and each
//! frame only looks up its bytes.
//!
//! | The file says | The light |
//! |---|---|
//! | dimmers | each on its travel, and they multiply: those of the fixture act on each head |
//! | red, green, blue, white, amber, UV, indigo, lime | add |
//! | cyan, magenta, yellow | take from white, when nothing adds |
//! | colour wheels | the light goes through each one, when nothing adds or takes. Else white |
//! | a shutter or strobe value that is closed or says dark | no light |
//! | a strobe with no hertz | 1 to 20 Hz over its values: an estimate |
//! | pan and tilt with no degrees | 540 and 270 degrees: an estimate |
//! | a channel that names a laser, or has a range that does | nothing: the desk shows no laser |
//!
//! A head gives light when it has a dimmer or a channel that adds or takes colour.

use crate::capabilities::{gobos, is_open_gobo, static_colour};
use crate::channels::{self, Lowered, Sense, Travel, axis};
use crate::heads;
use crate::taken::Taken;
use alloc::collections::BTreeMap;
use alloc::string::String;
use alloc::vec;
use alloc::vec::Vec;
use engine_core::{ADDRESSES, Gobo, Levels};
use fixture_library::{
    Byte, Channel, Direction, Does, Function, Mode, Moves, Pace, Range, Step, Turn,
};
use serde::Serialize;

/// What stands on the stage for a fixture. It changes only with the patch.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Body {
    pub fixture: u16,
    pub form: Form,
    /// How many heads give light.
    pub heads: u16,
    /// The columns of a fixture whose heads are the pixels of a grid, row by row.
    pub columns: Option<u16>,
    /// What the file does not say, so the desk assumes it.
    pub estimates: Vec<Estimate>,
    /// The picture of each gobo that has one.
    pub gobos: Vec<GoboPicture>,
    /// How far it pans and tilts, in degrees: the head looks to the middle at 0 degrees.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub(crate) travel: (u16, u16),
}

/// The picture of a gobo in the fixture library, for example "Robe/gobo00036.svg".
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct GoboPicture {
    pub gobo: Gobo,
    pub picture: String,
}

impl Body {
    /// The columns and the rows of the pixels of a strip or a panel. The heads of a bar are 1 row. Each
    /// other fixture has none.
    pub(crate) fn grid(&self) -> Option<(u16, u16)> {
        matches!(self.form, Form::Panel | Form::Bar).then(|| {
            let columns = self.columns.unwrap_or(self.heads).max(1);
            (columns, self.heads.div_ceil(columns).max(1))
        })
    }
}

/// The general shape of a fixture.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Form {
    /// It makes fog or haze and gives no light.
    Hazer,
    /// Its heads are the pixels of a grid.
    Panel,
    /// It pans or tilts. It can have a grid too.
    Mover,
    /// More than one head.
    Bar,
    Lamp,
    /// No known light.
    Plain,
}

/// A part of the picture that the file of the fixture does not give.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Estimate {
    Size,
    Beam,
    /// The degrees of pan and tilt.
    Travel,
    /// The hertz of a strobe.
    Flash,
}

/// The light of a fixture in one frame.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(rename = "StageLight"))]
pub struct Light {
    pub fixture: u16,
    /// Red, green and blue of each head, with its level.
    pub rgb: Vec<u8>,
    /// The intensity of the brightest head, from 0 to 100. `None`: it gives no light.
    pub percent: Option<u8>,
    /// Where each head points and how its beam looks. A `Panel` has one for all its pixels.
    pub heads: Vec<Aim>,
    /// How much fog or haze comes out, from 0 to 255. `None`: it makes none.
    pub haze: Option<u8>,
}

/// The beam of a head.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Aim {
    /// Degrees from the middle.
    pub pan: f32,
    /// Degrees from the middle.
    pub tilt: f32,
    /// Degrees from one side of the beam to the other.
    pub width: f32,
    /// The gobo in the beam. `None`: open.
    pub gobo: Option<Gobo>,
    /// The turns of the gobo in 1000 seconds: more than 0 is clockwise.
    pub spin: i32,
    /// Where the focus is, from 0 to 100. `None`: it has no focus.
    pub focus: Option<f32>,
    /// The beams that a prism makes. 0: no prism.
    pub facets: u8,
    /// The flashes in 1000 seconds. 0: it does not flash.
    pub flash: u32,
    /// How far the iris is open, from 0 to 100. 100: it has no iris.
    pub iris: f32,
    /// How soft a frost makes the edge of the beam, from 0 to 100: the larger one of 2 frosts.
    pub soft: f32,
}

/// How much red, green and blue a channel gives at full, in percent.
type Mix = [u16; 3];

/// What a channel adds to the colour of its head.
const ADDS: [(Function, Mix); 8] = [
    (Function::Red, [100, 0, 0]),
    (Function::Green, [0, 100, 0]),
    (Function::Blue, [0, 0, 100]),
    (Function::White, [100, 100, 100]),
    (Function::Amber, [100, 75, 0]),
    (Function::Uv, [40, 0, 100]),
    (Function::Indigo, [30, 0, 100]),
    (Function::Lime, [75, 100, 0]),
];

fn mix_of(all: &[(Function, Mix)], function: &Function) -> Option<Mix> {
    let own = all.iter().find(|(each, _)| each == function);
    own.map(|(_, mix)| *mix)
}

/// What the LED `function` adds. A cyan, magenta or yellow one adds the colour that a filter would
/// leave.
fn added_by(function: &Function) -> Option<Mix> {
    let left = || mix_of(&TAKES, function).map(|taken| taken.map(|percent| 100 - percent));
    mix_of(&ADDS, function).or_else(left)
}

/// The light of `colour` with the LEDs `leds` on top, each a function and how much it gives. A sum
/// over full gets back to full, with the same hue.
pub(crate) fn with_leds<'a>(
    colour: engine_core::Rgb,
    leds: impl Iterator<Item = (&'a Function, u16)>,
) -> engine_core::Rgb {
    let engine_core::Rgb { red, green, blue } = colour;
    let mut sum = [red, green, blue].map(u32::from);
    for (function, amount) in leds {
        let Some(mix) = added_by(function) else {
            continue;
        };
        for (all, percent) in sum.iter_mut().zip(mix) {
            *all += u32::from(amount) * u32::from(percent) / 100;
        }
    }
    let full = u32::from(u16::MAX);
    let most = sum.into_iter().fold(full, u32::max);
    let [red, green, blue] = sum.map(|all| {
        u16::try_from(u64::from(all) * u64::from(full) / u64::from(most)).unwrap_or(u16::MAX)
    });
    engine_core::Rgb { red, green, blue }
}

/// What a channel takes from white.
const TAKES: [(Function, Mix); 3] = [
    (Function::Cyan, [100, 0, 0]),
    (Function::Magenta, [0, 100, 0]),
    (Function::Yellow, [0, 0, 100]),
];

/// Where a control moves a channel, by the place of the channel: its band, and the function that
/// its line names first.
pub(crate) type Bands<'a> = BTreeMap<usize, (Travel, Option<&'a Function>)>;

/// The pan and the tilt of a fixture whose file does not give them, in degrees.
const TRAVEL: (u16, u16) = (540, 270);
/// The width of a beam with no zoom, of a mover and of each other fixture, in degrees.
const WIDTH: (f32, f32) = (12., 25.);
/// The narrowest and the widest beam of a zoom, in degrees.
const ZOOM: (f32, f32) = (8., 50.);
/// The slowest and the fastest flash of a strobe with no hertz, in millihertz.
const FLASH: (u32, u32) = (1_000, 20_000);
/// The slowest and the fastest turn of a gobo with no hertz, in millihertz.
const SPIN: (u32, u32) = (50, 1_000);
/// The facets of a prism whose file does not give them.
const FACETS: u8 = 3;

/// The channels of a fixture that make its body and its light. Each channel counts from 0 at
/// the first channel of the fixture.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Lamps {
    form: Form,
    columns: Option<u16>,
    estimates: Vec<Estimate>,
    /// The dimmers of the fixture that act on each head.
    masters: Vec<Dimmer>,
    /// The beam channels of the fixture that act on each head.
    beam: Beam,
    heads: Vec<Head>,
    haze: Vec<usize>,
    /// How far it pans and tilts, in degrees.
    travel: (u16, u16),
}

/// The channels of a head.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Head {
    dimmers: Vec<Dimmer>,
    colour: Colour,
    beam: Beam,
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Colour {
    Adds(Vec<(usize, Mix)>),
    Takes(Vec<(usize, Mix)>),
    /// With no wheel it is white.
    Wheels(Vec<Dial<engine_core::Rgb>>),
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Beam {
    pan: Option<Reach>,
    tilt: Option<Reach>,
    zoom: Option<Reach>,
    focus: Option<Reach>,
    iris: Option<Reach>,
    frosts: Vec<Reach>,
    gates: Vec<Dial<Gate>>,
    gobos: Vec<Dial<Gobo>>,
    pictures: Vec<GoboPicture>,
    spins: Vec<Dial<Turning>>,
    prisms: Vec<Dial<u8>>,
}

/// A dimmer on its travel, and the values beside it that let all light out.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Dimmer {
    reach: Reach,
    whole: Option<Dial<()>>,
}

/// The values of a channel that say something.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Dial<T> {
    at: usize,
    values: Vec<Band<T>>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Band<T> {
    low: u8,
    high: u8,
    says: T,
}

/// A value of a shutter or of a strobe.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Gate {
    Dark,
    Flash(Pulse),
}

/// A frequency in millihertz, from the start of a range to its end.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Pulse {
    from: u32,
    to: u32,
    /// The file does not give it.
    estimate: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Turning {
    pulse: Pulse,
    clockwise: bool,
}

/// A channel that moves something from one end to the other.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Reach {
    at: usize,
    fine: Option<usize>,
    travel: Travel,
}

impl Lamps {
    /// The light of `mode`, whose channels are `lowered` on the channels `taken`. A control moves
    /// the channel at a place over its band of `bands`.
    pub(crate) fn of(mode: &Mode, lowered: &Lowered, taken: &Taken, bands: &Bands) -> Self {
        let index = |at: u32| taken.index(at);
        let reach = |at: usize, travel: Travel| Reach {
            at,
            fine: lowered
                .pairs
                .iter()
                .find(|pair| index(pair.coarse) == Some(at))
                .and_then(|pair| index(pair.fine)),
            travel,
        };
        let coarse = |(_, channel): &(usize, &Channel)| channel.byte == Byte::Coarse;
        let mut groups: BTreeMap<Option<usize>, Vec<(usize, &Channel)>> = BTreeMap::new();
        for (channel, head) in mode.channels.iter().enumerate().zip(heads(mode)) {
            if coarse(&channel) && !channel.1.drives_a_laser() {
                groups.entry(head).or_default().push(channel);
            }
        }
        let own = groups
            .remove(&None)
            .map(|channels| Head::of(&channels, reach, bands));
        let mut heads: Vec<Head> = groups
            .values()
            .map(|channels| Head::of(channels, reach, bands))
            .filter(Head::lit)
            .collect();
        let (mut masters, mut beam) = (Vec::new(), Beam::default());
        if let Some(mut own) = own.filter(|own| own.lit() || !heads.is_empty()) {
            beam = core::mem::take(&mut own.beam);
            if heads.is_empty() {
                heads.push(own);
            } else {
                masters = core::mem::take(&mut own.dimmers);
                if own.colour.mixes() {
                    heads.insert(0, own);
                }
            }
        }
        let columns = mode
            .layout
            .filter(|grid| {
                heads.len() > 1 && heads.len() == usize::from(grid.width) * usize::from(grid.height)
            })
            .map(|grid| grid.width);
        let beams = || core::iter::once(&beam).chain(heads.iter().map(|head| &head.beam));
        let (pans, tilts) = (
            beams().any(|beam| beam.pan.is_some()),
            beams().any(|beam| beam.tilt.is_some()),
        );
        let haze: Vec<usize> = mode
            .channels
            .iter()
            .enumerate()
            .filter(|channel| coarse(channel) && channel.1.runs_fog())
            .map(|(at, _)| at)
            .collect();
        let form = if heads.is_empty() {
            if haze.is_empty() {
                Form::Plain
            } else {
                Form::Hazer
            }
        } else if pans || tilts {
            Form::Mover
        } else if columns.is_some() {
            Form::Panel
        } else if heads.len() > 1 {
            Form::Bar
        } else {
            Form::Lamp
        };
        let (pan, tilt) = degrees(mode);
        let estimates = [
            Some(Estimate::Size),
            Some(Estimate::Beam),
            (pans && pan.is_none() || tilts && tilt.is_none()).then_some(Estimate::Travel),
            beams()
                .any(Beam::guesses_the_flash)
                .then_some(Estimate::Flash),
        ]
        .into_iter()
        .flatten()
        .collect();
        Self {
            form,
            columns,
            estimates,
            masters,
            beam,
            heads,
            haze,
            travel: (pan.unwrap_or(TRAVEL.0), tilt.unwrap_or(TRAVEL.1)),
        }
    }

    /// Whether a head gives light.
    pub(crate) fn lit(&self) -> bool {
        !self.heads.is_empty()
    }

    pub(crate) fn body(&self, fixture: u16) -> Body {
        Body {
            fixture,
            form: self.form,
            heads: u16::try_from(self.heads.len()).unwrap_or(u16::MAX),
            columns: self.columns,
            estimates: self.estimates.clone(),
            gobos: core::iter::once(&self.beam)
                .chain(self.heads.iter().map(|head| &head.beam))
                .flat_map(|beam| &beam.pictures)
                .fold(Vec::new(), |mut all, each| {
                    // each head of a fixture has the same wheels
                    if !all.contains(each) {
                        all.push(each.clone());
                    }
                    all
                }),
            travel: self.travel,
        }
    }

    /// The light of `fixture`, on the channels `taken`, in the bytes of `frame`, which has the levels of a universe,
    /// counted from 0.
    pub(crate) fn light<'a>(
        &self,
        fixture: u16,
        taken: &Taken,
        frame: impl Fn(usize) -> Option<&'a Levels>,
    ) -> Light {
        let byte = |index: usize| {
            let at = taken.at(index).map_or(usize::MAX, |at| at as usize);
            frame(at / ADDRESSES)
                .and_then(|levels| levels.0.get(at % ADDRESSES))
                .copied()
                .unwrap_or(0)
        };
        let dim = |dimmers: &[Dimmer]| {
            dimmers
                .iter()
                .fold(1., |all, dimmer| all * f64::from(dimmer.share(byte)))
        };
        let master = dim(&self.masters);
        let aims = if self.form == Form::Panel {
            1
        } else {
            self.heads.len()
        };
        let mut rgb = Vec::with_capacity(self.heads.len() * 3);
        let mut brightest: Option<f64> = None;
        for head in &self.heads {
            let colour = head.colour.shown(byte);
            let dark = self.beam.dark(byte) || head.beam.dark(byte);
            let level = if dark {
                0.
            } else {
                master * dim(&head.dimmers)
            };
            rgb.extend(colour.map(|part| to_byte(part * level)));
            let light = if head.dimmers.is_empty() {
                level * colour.into_iter().fold(0., f64::max).min(255.) / 255.
            } else {
                level
            };
            brightest = Some(brightest.map_or(light, |most| most.max(light)));
        }
        Light {
            fixture,
            rgb,
            // half up
            percent: brightest.map(|light| (light * 100. + 0.5) as u8),
            heads: self
                .heads
                .iter()
                .take(aims)
                .map(|head| self.aim(&head.beam, byte))
                .collect(),
            haze: self.haze.iter().map(|&at| byte(at)).max(),
        }
    }

    /// The beam of a head with the channels `own`. The pan and the tilt of the fixture move each
    /// head.
    fn aim(&self, own: &Beam, byte: impl Fn(usize) -> u8 + Copy) -> Aim {
        let both = || [own, &self.beam].into_iter();
        let turned = |of: fn(&Beam) -> Option<Reach>, degrees: u16| {
            both()
                .filter_map(of)
                .map(|reach| (reach.share(byte) - 0.5) * f32::from(degrees))
                .sum()
        };
        let gobo = both()
            .flat_map(|beam| &beam.gobos)
            .find_map(|dial| dial.says(byte))
            .map(|(&gobo, _)| gobo);
        let (narrow, wide) = ZOOM;
        Aim {
            pan: turned(|beam| beam.pan, self.travel.0),
            tilt: turned(|beam| beam.tilt, self.travel.1),
            width: match both().find_map(|beam| beam.zoom) {
                Some(zoom) => narrow + (wide - narrow) * zoom.share(byte),
                None if self.form == Form::Mover => WIDTH.0,
                None => WIDTH.1,
            },
            gobo,
            // an open gobo does not turn
            spin: gobo
                .and_then(|_| {
                    both()
                        .flat_map(|beam| &beam.spins)
                        .find_map(|dial| dial.says(byte))
                })
                .map_or(0, |(turning, share)| turning.at(share)),
            focus: both()
                .find_map(|beam| beam.focus)
                .map(|focus| focus.share(byte) * 100.),
            facets: both()
                .flat_map(|beam| &beam.prisms)
                .find_map(|dial| dial.says(byte))
                .map_or(0, |(&facets, _)| facets),
            iris: (both().find_map(|beam| beam.iris)).map_or(100., |iris| iris.share(byte) * 100.),
            soft: (both().flat_map(|beam| &beam.frosts))
                .map(|frost| frost.share(byte) * 100.)
                .fold(0., f32::max),
            flash: both()
                .flat_map(|beam| &beam.gates)
                .filter_map(|dial| match dial.says(byte)? {
                    (Gate::Dark, _) => None,
                    (Gate::Flash(pulse), share) => Some(pulse.at(share)),
                })
                .max()
                .unwrap_or(0),
        }
    }
}

impl Head {
    fn of(
        light: &[(usize, &Channel)],
        reach: impl Fn(usize, Travel) -> Reach,
        bands: &Bands,
    ) -> Self {
        let mut head = Self {
            dimmers: Vec::new(),
            colour: Colour::Wheels(Vec::new()),
            beam: Beam::default(),
        };
        let (mut added, mut taken) = (Vec::new(), Vec::new());
        for &(at, channel) in light {
            let role = channel.role();
            let beam = &mut head.beam;
            if channel.filters() {
                taken.extend(mix_of(&TAKES, &role).map(|mix| (at, mix)));
            } else {
                added.extend(added_by(&role).map(|mix| (at, mix)));
            }
            let moved = |travel: Option<Travel>| travel.map(|travel| reach(at, travel));
            // a control of an iris or of a frost says which channel changes the beam so
            if let Some(&(travel, of)) = bands.get(&at) {
                match of {
                    Some(Function::Iris) => beam.iris = beam.iris.or(moved(Some(travel))),
                    Some(Function::Frost) => beam.frosts.extend(moved(Some(travel))),
                    _ => {}
                }
            }
            if role == Function::Dimmer {
                head.dimmers.push(Dimmer {
                    reach: reach(at, channels::travel(channel)),
                    whole: Dial::said(at, channel, |range| {
                        channel.opens_beside_its_band(range).then_some(())
                    }),
                });
                if !channel.is_plain() {
                    beam.gates.extend(gate(at, channel, &role));
                }
            } else if role == Function::Pan {
                // the first one of a head
                beam.pan = beam.pan.or(moved(axis::classify(channel).travel()));
            } else if role == Function::Tilt {
                beam.tilt = beam.tilt.or(moved(axis::classify(channel).travel()));
            } else if role == Function::Zoom {
                beam.zoom = beam
                    .zoom
                    .or(moved(bands.get(&at).map(|(travel, _)| *travel)));
            } else if role == Function::Focus {
                beam.focus = beam
                    .focus
                    .or(moved(bands.get(&at).map(|(travel, _)| *travel)));
            } else if matches!(role, Function::Shutter | Function::Strobe) {
                beam.gates.extend(gate(at, channel, &role));
            } else if role == Function::Gobo {
                let slots = gobos(light.iter().map(|&(_, channel)| channel), channel);
                let slots = (channel.ranges.iter().zip(slots))
                    .filter(|(range, _)| !is_open_gobo(range))
                    .filter_map(|(range, gobo)| Some((range, gobo?)));
                let pictures = slots.clone().filter_map(|(range, gobo)| {
                    let Some(Does::Gobo { picture, .. }) = &range.does else {
                        return None;
                    };
                    let picture = picture.clone()?;
                    Some(GoboPicture { gobo, picture })
                });
                beam.pictures.extend(pictures);
                let bands = slots.map(|(range, gobo)| Band::of(range, gobo));
                beam.gobos.extend(Dial::of(at, bands));
                beam.spins.extend(Dial::said(at, channel, turning));
            }
        }
        head.beam.prisms = prisms(light);
        head.colour = if !added.is_empty() {
            Colour::Adds(added)
        } else if !taken.is_empty() {
            Colour::Takes(taken)
        } else {
            let wheels = light
                .iter()
                .filter_map(|&(at, channel)| Dial::said(at, channel, static_colour));
            Colour::Wheels(wheels.collect())
        };
        head
    }

    /// It has a channel that gives light.
    fn lit(&self) -> bool {
        self.colour.mixes() || !self.dimmers.is_empty()
    }
}

impl Colour {
    const fn mixes(&self) -> bool {
        matches!(self, Self::Adds(_) | Self::Takes(_))
    }

    /// The colour with the dimmers open: 255 is full, and a mix can be over it.
    fn shown(&self, byte: impl Fn(usize) -> u8 + Copy) -> [f64; 3] {
        let sum = |parts: &[(usize, Mix)]| {
            let mut sum = [0_u32; 3];
            for &(at, mix) in parts {
                for (all, percent) in sum.iter_mut().zip(mix) {
                    *all += u32::from(byte(at)) * u32::from(percent);
                }
            }
            sum.map(|all| f64::from(all) / 100.)
        };
        match self {
            Self::Adds(parts) => sum(parts),
            Self::Takes(parts) => sum(parts).map(|taken| (255. - taken).max(0.)),
            Self::Wheels(wheels) => wheels.iter().filter_map(|wheel| wheel.says(byte)).fold(
                [255.; 3],
                |[red, green, blue]: [f64; 3], (colour, _)| {
                    let through = |light: f64, part: u16| light.min(f64::from(part >> 8));
                    [
                        through(red, colour.red),
                        through(green, colour.green),
                        through(blue, colour.blue),
                    ]
                },
            ),
        }
    }
}

impl Beam {
    fn dark(&self, byte: impl Fn(usize) -> u8 + Copy) -> bool {
        self.gates
            .iter()
            .any(|gate| matches!(gate.says(byte), Some((Gate::Dark, _))))
    }

    fn guesses_the_flash(&self) -> bool {
        self.gates
            .iter()
            .flat_map(|gate| &gate.values)
            .any(|band| matches!(band.says, Gate::Flash(Pulse { estimate: true, .. })))
    }
}

impl Dimmer {
    /// How much light the dimmer lets out, from 0 to 1.
    fn share(&self, byte: impl Fn(usize) -> u8 + Copy) -> f32 {
        let whole = self.whole.as_ref().and_then(|whole| whole.says(byte));
        whole.map_or_else(|| self.reach.share(byte), |_| 1.)
    }
}

impl<T> Dial<T> {
    /// `None` when no value says anything.
    fn of(at: usize, values: impl Iterator<Item = Band<T>>) -> Option<Self> {
        let values: Vec<_> = values.collect();
        (!values.is_empty()).then_some(Self { at, values })
    }

    /// The ranges of `channel` that say something.
    fn said(at: usize, channel: &Channel, says: impl Fn(&Range) -> Option<T>) -> Option<Self> {
        let band = |range| Some(Band::of(range, says(range)?));
        Self::of(at, channel.ranges.iter().filter_map(band))
    }

    /// What the value of the channel says, and how far it is from the start of its range (0) to
    /// the end (1).
    fn says(&self, byte: impl Fn(usize) -> u8) -> Option<(&T, f64)> {
        let value = byte(self.at);
        let band = self
            .values
            .iter()
            .find(|band| (band.low..=band.high).contains(&value))?;
        let span = f64::from(band.high - band.low).max(1.);
        Some((&band.says, f64::from(value - band.low) / span))
    }
}

impl<T> Band<T> {
    const fn of(range: &Range, says: T) -> Self {
        Self {
            low: range.min,
            high: range.max,
            says,
        }
    }
}

impl Pulse {
    /// `pace` between `slow` and `fast`, when the file gives no hertz.
    const fn of(pace: Pace, (slow, fast): (u32, u32)) -> Self {
        let (from, to, estimate) = match pace {
            Pace::Hertz(hertz) => (hertz.from, hertz.to, false),
            Pace::Goes(Direction::Down) | Pace::RandomGoes(Direction::Down) => (fast, slow, true),
            Pace::Goes(Direction::Up)
            | Pace::RandomGoes(Direction::Up)
            | Pace::Random
            | Pace::Unsaid => (slow, fast, true),
        };
        Self { from, to, estimate }
    }

    fn at(self, share: f64) -> u32 {
        let (from, to) = (f64::from(self.from), f64::from(self.to));
        (from + (to - from) * share + 0.5) as u32
    }
}

impl Turning {
    fn at(self, share: f64) -> i32 {
        let turns = i32::try_from(self.pulse.at(share)).unwrap_or(i32::MAX);
        if self.clockwise { turns } else { -turns }
    }
}

impl Reach {
    /// Where the channel is on its travel, from 0 to 1.
    fn share(self, byte: impl Fn(usize) -> u8) -> f32 {
        let word = |coarse: u8, fine: u8| f32::from(u16::from_be_bytes([coarse, fine]));
        let Travel { low, high, sense } = self.travel;
        let coarse = byte(self.at);
        // with no fine channel the coarse byte alone goes from one end to the other
        let now = word(coarse, self.fine.map_or(coarse, byte));
        let (start, end) = match self.fine {
            Some(_) => (word(low, 0), word(high, u8::MAX)),
            None => (word(low, low), word(high, high)),
        };
        let share = ((now - start) / (end - start).max(1.)).clamp(0., 1.);
        match sense {
            Sense::Rising => share,
            Sense::Falling => 1. - share,
        }
    }
}

/// What the values of a shutter or strobe channel do. A strobe with no steps stands still at 0
/// and flashes from there.
fn gate(at: usize, channel: &Channel, role: &Function) -> Option<Dial<Gate>> {
    let flash = |pace| Gate::Flash(Pulse::of(pace, FLASH));
    let strobe = *role == Function::Strobe || has_word(&channel.name, "strobe");
    let gates = Dial::said(at, channel, |range| {
        if let Some(pace) = range.does.as_ref().and_then(Does::flashes) {
            return Some(flash(pace));
        }
        let open = range.does == Some(Does::Open);
        let dark = range.does == Some(Does::Closed) || (!open && range.says_dark());
        dark.then_some(Gate::Dark)
    });
    gates.or_else(|| {
        let pace = channel.direction.map_or(Pace::Unsaid, Pace::Goes);
        let band = Band {
            low: 1,
            high: u8::MAX,
            says: flash(pace),
        };
        (strobe && channel.is_plain()).then(|| Dial {
            at,
            values: vec![band],
        })
    })
}

/// The facets of each prism at each value of its channel. When a channel can take the prism out, only
/// such a channel puts it in: another one only turns it.
fn prisms(light: &[(usize, &Channel)]) -> Vec<Dial<u8>> {
    let all: Vec<_> = (light.iter())
        .filter(|(_, channel)| channel.role() == Function::Prism)
        .map(|&(at, channel)| (at, channel, channel.prism_steps()))
        .collect();
    let some_take_out = all.iter().any(|(.., steps)| steps.is_some());
    all.into_iter()
        .filter(|(.., steps)| steps.is_some() || !some_take_out)
        .filter_map(|(at, channel, steps)| prism(at, channel, steps.as_ref()))
        .collect()
}

/// The facets of the prism at each value. It stays in the beam while it turns. Each step beside Off
/// of `moves` is a prism, also with a name such as "On".
fn prism(at: usize, channel: &Channel, moves: Option<&Moves>) -> Option<Dial<u8>> {
    let is_step = |range: &Range| {
        let same = |step: &Step| step.number > 0 && (step.low, step.high) == (range.min, range.max);
        moves.is_some_and(|moves| moves.steps.iter().any(same))
    };
    let facets = |range: &Range| match range.does {
        Some(Does::Prism { faces }) => Some(faces.unwrap_or(FACETS)),
        None => (names_a_prism(&range.label) || is_step(range)).then_some(FACETS),
        Some(_) => None,
    };
    let first = channel.ranges.iter().find_map(facets)?;
    Dial::said(at, channel, |range| {
        let turns = matches!(range.does, Some(Does::Rotation(_)));
        facets(range).or(turns.then_some(first))
    })
}

/// Whether a label names a prism that is in the beam: "Prism", and not "Prism off".
fn names_a_prism(label: &str) -> bool {
    let label = label.to_ascii_lowercase();
    let mut words = label.split(|letter: char| !letter.is_ascii_alphanumeric());
    (label.contains("prism") || label.contains("facet"))
        && !words.any(|word| matches!(word, "off" | "open" | "no" | "without"))
}

/// How a range turns a gobo. `None` when it stands still.
fn turning(range: &Range) -> Option<Turning> {
    let Some(Does::Rotation(turn)) = range.does else {
        return None;
    };
    let (pace, clockwise) = match turn {
        Turn::Clockwise(pace) => (pace, true),
        Turn::CounterClockwise(pace) => (pace, false),
        Turn::Stop | Turn::Indexed => return None,
    };
    Some(Turning {
        pulse: Pulse::of(pace, SPIN),
        clockwise,
    })
}

/// How far a fixture in `mode` pans and tilts, in degrees. `None` when its file does not say.
fn degrees(mode: &Mode) -> (Option<u16>, Option<u16>) {
    let said = |degrees: u16| (degrees > 0).then_some(degrees);
    mode.degrees.map_or((None, None), |degrees| {
        (said(degrees.pan), said(degrees.tilt))
    })
}

fn has_word(text: &str, word: &str) -> bool {
    text.split(|c: char| !c.is_alphanumeric())
        .any(|each| each.eq_ignore_ascii_case(word))
}

/// `value` as a byte: the nearest one, and a half to the even one.
fn to_byte(value: f64) -> u8 {
    let down = value as u8; // `as` stops at 0 and at 255
    let rest = value - f64::from(down);
    let up = rest > 0.5 || (rest == 0.5 && down % 2 == 1);
    down.saturating_add(u8::from(up))
}
