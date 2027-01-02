//! An FX: layers that each draw a picture, and what the picture of all of them sets on the fixtures. A row of
//! FX says where it runs. Between 2 rows on 1 place the rule of the values counts ([`crate::Values`]).

use crate::Of;
use crate::Ref;
use crate::rows::{Inside, leaves};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::{
    CueColour, FxGives, FxJoin, FxMirror, FxMove, FxOnBeat, FxShape, FxTurn, FxWhite, Real, Text,
};
use serde::{Deserialize, Serialize};

/// 1 FX on its places.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxRow {
    /// The same number after a change: the FX goes on and does not start again. 0 in a new row.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(as = "Option<u32>", optional))]
    pub key: u32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub on: Vec<Ref>,
    /// Places in `on` that it leaves out. The others keep their part of the picture.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "ts", ts(as = "Option<Vec<Ref>>", optional))]
    pub without: Vec<Ref>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub fx: Which,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Which {
    Own(Fx),
    /// The FX of the show with this id.
    Stored(u32),
    /// No FX: it stops the FX below it.
    Off,
}

/// An FX of the show with its name.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StoredFx {
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    pub fx: Fx,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Fx {
    /// The lowest one first.
    pub layers: Vec<Layer>,
    /// What the picture sets. The other channels keep their values. A movement sets pan and tilt and needs no
    /// name here.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub drives: Vec<Of>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub white: FxWhite,
    /// Rows and columns of its own. `None`: those of the group, of the fixture, or 1 line.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional, inline))]
    pub grid: Option<Grid>,
}

/// The place of each light in the picture, counted from 0 and row by row. A light that is not here takes the
/// next free place.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Grid {
    pub columns: u16,
    pub rows: u16,
    pub cells: Vec<(Ref, u32)>,
}

/// 1 layer. A field that is not in the text has its first value.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, default)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Layer {
    /// The same number after a change, as [`FxRow::key`]. Each layer of an FX has another one.
    pub key: u32,
    pub on: bool,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub draws: Draws,
    /// The settings of the script that he changed.
    pub settings: BTreeMap<String, String>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub colours: Vec<CueColour>,
    pub invert: bool,
    /// The colour under the cells that are dark.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub background: Option<CueColour>,
    /// In percent.
    pub level: Real,
    /// The intensity that a dark light and a full light of the script get, in percent.
    pub least: Real,
    pub most: Real,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub join: FxJoin,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub gives: FxGives,
    /// 1 is the speed of the script itself.
    pub speed: Real,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub follows: Follows,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub order: Order,
    pub back: bool,
    /// The length of 1 round. This time and those of `hold` and the fades are in beats, or in seconds when the
    /// layer follows them.
    pub round: Real,
    pub fade_in: Real,
    pub hold: Real,
    pub fade_out: Real,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub turn: FxTurn,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub mirror: FxMirror,
    /// How far the picture moves to the right and down, in cells.
    pub x: i32,
    pub y: i32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub on_beat: Option<FxOnBeat>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Draws {
    /// The first colour of the layer on each light.
    Colour,
    /// The file of the script or the shape.
    Script(String),
    Move(#[cfg_attr(feature = "ts", ts(inline))] FxMove),
}

impl Draws {
    /// The name on the screen of each script and of each shape that comes with the desk, by its file with no
    /// ending.
    pub const SCRIPTS: [(&str, &str); 78] = [
        ("audioaurora", "Aurora"),
        ("audiobands", "Bands"),
        ("audiobandsmatrix", "Band columns"),
        ("audiobarcode", "Barcode"),
        ("audiobasslaser", "Bass laser"),
        ("audiobeatcolors", "Beat colours"),
        ("audiobladepower", "Light blade"),
        ("audiobleep", "Sound trace"),
        ("audioblocks", "Blocks"),
        ("audioblurz", "Soft spots"),
        ("audiobpmbar", "Beat bar"),
        ("audiobuildup", "Buildup"),
        ("audiocellular", "Cells"),
        ("audiochaser", "Chaser"),
        ("audioconcentric", "Rings"),
        ("audiocrawler", "Crawler"),
        ("audiodigitalrain", "Digital rain"),
        ("audiodjlight", "DJ light"),
        ("audioenergy", "Energy"),
        ("audioenergy2", "Energy 2"),
        ("audioequalizer", "Equalizer"),
        ("audioequalizer2d", "Equalizer 2D"),
        ("audiofilter", "Loudness"),
        ("audiofire", "Fire"),
        ("audiofireworks", "Fireworks"),
        ("audioflame", "Flame"),
        ("audioflowfield", "Flow"),
        ("audiogameoflife", "Game of life"),
        ("audioglitch", "Glitch"),
        ("audioglitch2", "Glitch 2"),
        ("audiogravimeter", "Gravity meter"),
        ("audiohierarchy", "Bass, mid, high"),
        ("audiohueshift", "Hue shift"),
        ("audiolava", "Lava lamp"),
        ("audiomagnitude", "Loudness gradient"),
        ("audiomarching", "Marching"),
        ("audiomelt", "Melt"),
        ("audiomeltsparkle", "Melt and sparkle"),
        ("audiomulticolorbar", "Colour bar"),
        ("audionoise", "Coloured noise"),
        ("audiopitchspectrum", "Pitch"),
        ("audioplasma", "Music plasma"),
        ("audiopower", "Bass and sparks"),
        ("audiopuddles", "Puddles"),
        ("audioreaction", "Coral"),
        ("audioreactor", "Reactor"),
        ("audioscan", "Scan"),
        ("audioscanflare", "Scan and flare"),
        ("audioscanmulti", "Triple scan"),
        ("audioshockwave", "Shockwave"),
        ("audioshot", "Shots"),
        ("audiosmoke", "Smoke"),
        ("audiosoap", "Soap"),
        ("audiospectralblocks", "Spectrum blocks"),
        ("audiospectrum", "Spectrum"),
        ("audiosplittower", "Split towers"),
        ("audiospotlight", "Spotlights"),
        ("audiostrobe", "Music strobe"),
        ("audiotunnel", "Tunnel"),
        ("audiovortex", "Vortex"),
        ("audiovumeter", "Level meter"),
        ("audiowater", "Water"),
        ("audiowaterfall", "Waterfall"),
        ("huefade", "Colour fade"),
        ("huegradient", "Gradient"),
        ("huemetro", "Metronome"),
        ("huepixels", "Pixels"),
        ("huerainbow", "Rainbow lines"),
        ("huerandomflash", "Random flash"),
        ("huesinglecolor", "Solid colour"),
        ("shapechase", "Chase"),
        ("shapenoise", "Noise"),
        ("shapeplasma", "Plasma"),
        ("shapepulse", "Pulse"),
        ("shaperainbow", "Rainbow"),
        ("shapesparkle", "Sparkle"),
        ("shapestrobe", "Strobe"),
        ("shapewave", "Wave"),
    ];

    /// The name on the screen of each movement.
    pub const MOVEMENTS: [(&str, FxShape); 9] = [
        ("Circle", FxShape::Circle),
        ("Eight", FxShape::Eight),
        ("Line", FxShape::Line),
        ("Diagonal line", FxShape::Line2),
        ("Diamond", FxShape::Diamond),
        ("Square", FxShape::Square),
        ("Square, stepped", FxShape::SquareChoppy),
        ("Square, corners", FxShape::SquareTrue),
        ("Leaf", FxShape::Leaf),
    ];

    /// Its name on the screen. A script of the operator has the name of its file.
    pub fn name(&self) -> &str {
        match self {
            Self::Colour => "Solid colour",
            Self::Move(of) => (Self::MOVEMENTS.iter())
                .find(|(_, shape)| *shape == of.shape)
                .map_or("Movement", |(name, _)| name),
            Self::Script(file) => {
                let stem = file.strip_suffix(".js").unwrap_or(file);
                (Self::SCRIPTS.iter())
                    .find(|(own, _)| *own == stem)
                    .map_or(stem, |(_, name)| name)
            }
        }
    }
}

/// What the speed of a layer follows.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Follows {
    #[default]
    Tempo,
    Seconds,
    /// Only the steps of the script follow the tempo and the speed: an FX of a show from before the layers.
    Steps,
}

/// The order of the pictures of a layer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Order {
    #[default]
    Loop,
    PingPong,
    Once,
    Random,
}

const fn whole(of: u32) -> Real {
    Real::of_millis(of * 1_000)
}

impl Default for Layer {
    fn default() -> Self {
        let colour = |red, green, blue| CueColour {
            red: whole(red),
            green: whole(green),
            blue: whole(blue),
        };
        Self {
            key: 0,
            on: true,
            draws: Draws::Colour,
            settings: BTreeMap::new(),
            colours: [
                colour(100, 0, 0),
                colour(0, 100, 0),
                colour(0, 0, 100),
                colour(100, 100, 100),
                colour(0, 0, 0),
            ]
            .into(),
            invert: false,
            background: None,
            level: whole(100),
            least: Real::default(),
            most: whole(100),
            join: FxJoin::Normal,
            gives: FxGives::Colour,
            speed: whole(1),
            follows: Follows::Tempo,
            order: Order::Loop,
            back: false,
            round: whole(8),
            fade_in: Real::default(),
            hold: Real::default(),
            fade_out: Real::default(),
            turn: FxTurn::None,
            mirror: FxMirror {
                horizontal: false,
                vertical: false,
                blend: engine_core::FxBlend::Flip,
            },
            x: 0,
            y: 0,
            on_beat: None,
        }
    }
}

/// The FX of the show by its id.
pub type Stored<'a> = &'a dyn Fn(u32) -> Option<Fx>;

/// Puts `new` over the rows that are there. A row goes when `new` covers all of its places, and the first one
/// that goes gives its key.
pub(crate) fn put(rows: &mut Vec<FxRow>, mut new: FxRow, inside: Inside) {
    let covers = places(&new, inside);
    let is_gone = |old: &FxRow| places(old, inside).is_subset(&covers);
    let next = rows.iter().map(|row| row.key).max().unwrap_or(0) + 1;
    let own = rows.iter().find(|old| is_gone(old));
    new.key = own.map_or(next, |own| own.key);
    rows.retain(|old| !is_gone(old));
    rows.push(new);
}

/// The FX leave the places `on`, and no place is each one. `is` says which FX.
pub(crate) fn leave(
    rows: &mut Vec<FxRow>,
    on: &[Ref],
    is: impl Fn(&Which) -> bool,
    inside: Inside,
) {
    let gone = leaves(on, inside);
    rows.retain_mut(|row| {
        let own = places(row, inside);
        if !is(&row.fx) || (!on.is_empty() && own.is_disjoint(&gone)) {
            return true;
        }
        let stays = !on.is_empty() && !own.is_subset(&gone);
        if stays {
            row.without.extend(own.intersection(&gone));
        }
        stays
    });
}

/// Whether a new colour takes its place.
pub(crate) fn drives_colour(which: &Which, stored: Stored) -> bool {
    let drives = |fx: &Fx| fx.drives.contains(&Of::Colour);
    match which {
        Which::Own(fx) => drives(fx),
        Which::Stored(id) => stored(*id).is_some_and(|fx| drives(&fx)),
        Which::Off => false,
    }
}

fn places(row: &FxRow, inside: Inside) -> BTreeSet<Ref> {
    let without = leaves(&row.without, inside);
    let mut own = leaves(&row.on, inside);
    own.retain(|place| !without.contains(place));
    own
}
