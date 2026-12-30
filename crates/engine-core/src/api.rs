//! The data the API carries that the core itself checks or keeps: timing, saved cue stacks,
//! why a command is refused. The messages around it (`Request`, `Reply`, the health and
//! library views, `API_VERSION`) are in `crates/wire`.

use crate::{
    ADDRESSES, ChannelSet, Command, Control, ControlSet, Controls, FxSettings, GridCell, Light,
    LightRun, NameChange, OutputNumber, Position, Property, Rgb, Setting, Text, Wheel, When,
};
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::iter::Peekable;
use core::slice::Iter;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// A number outside the range its type holds: the request is no command
/// (`NotACommand`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OutOfRange;
impl core::fmt::Display for OutOfRange {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str("out of range")
    }
}

/// A whole number from `$least` to `$most`, checked when it is built or decoded.
macro_rules! bounded {
    ($(#[$doc:meta])* $name:ident($int:ty, $repr:literal), $least:expr, $most:expr) => {
        $(#[$doc])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
        #[serde(try_from = $repr, into = $repr)]
        #[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(type = "number"))]
        pub struct $name($int);

        impl $name {
            pub const LEAST: Self = Self($least);
            pub const MOST: Self = Self($most);

            /// `None` outside `LEAST` to `MOST`.
            #[allow(
                unused_comparisons,
                clippy::absurd_extreme_comparisons,
                reason = "some bounds are the integer's own"
            )]
            pub const fn new(value: $int) -> Option<Self> {
                if value >= $least && value <= $most {
                    Some(Self(value))
                } else {
                    None
                }
            }

            pub const fn get(self) -> $int {
                self.0
            }
        }

        impl TryFrom<$int> for $name {
            type Error = OutOfRange;
            fn try_from(value: $int) -> Result<Self, OutOfRange> {
                Self::new(value).ok_or(OutOfRange)
            }
        }

        impl From<$name> for $int {
            fn from(value: $name) -> Self {
                value.0
            }
        }
    };
}

bounded!(
    /// A percentage, 0 to 100: the spread of a play.
    Percent(u8, "u8"),
    0,
    100
);
impl Default for Percent {
    fn default() -> Self {
        Self::LEAST
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Speed {
    Half,
    #[default]
    Normal,
    Double,
}

/// The state of the audio input that the operator chose (AUDIO-INPUT-DEVICE).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum InputState {
    /// The operator chose no input.
    #[default]
    Off,
    /// The chosen device is not open.
    Lost,
    /// macOS does not let the desk hear the chosen device.
    Refused,
    /// The device is open and has no sound.
    Silent,
    /// The device is open and has sound.
    Sound,
}

/// One entry of a cue: `values` on the `count` lights from light `light`, counted from 1.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct CueEntry {
    pub light: u32,
    pub count: u32,
    pub values: CueValues,
}

bounded!(
    /// The speed of an FX in a cue, 0 to 200%.
    FxSpeed(u8, "u8"),
    0,
    200
);

impl Default for FxSpeed {
    /// 100%.
    fn default() -> Self {
        Self(100)
    }
}

/// The path of a movement FX (FX-MOVE): the shapes of the crate `fx-move`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxShape {
    Circle,
    Eight,
    Line,
    Line2,
    Diamond,
    Square,
    SquareChoppy,
    SquareTrue,
    Leaf,
}

/// A movement (FX-MOVE): each head of the group goes along `shape` around the position below.
/// The full path is `width` degrees of pan wide and `height` degrees of tilt high, turned by
/// `turn` degrees. The heads are at even places over the part `spread` of a cycle.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxMove {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub shape: FxShape,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub width: Real,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub height: Real,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub turn: Real,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub spread: Percent,
}

impl Default for FxMove {
    /// The movement that Add FX gives a group.
    fn default() -> Self {
        Self {
            shape: FxShape::Circle,
            width: Real(60 * Real::UNIT),
            height: Real(40 * Real::UNIT),
            turn: Real(0),
            spread: Percent::MOST,
        }
    }
}

/// How far the picture of a script turns clockwise.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxTurn {
    None,
    Quarter,
    Half,
    ThreeQuarters,
}

/// How a mirror joins the 2 halves of a picture: one half shows on the other one, or each colour
/// has the higher value, the mean or the sum.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxBlend {
    Flip,
    Max,
    Average,
    Add,
}

/// The mirrors of the picture of a script: the left and the right half, the top and the bottom half.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxMirror {
    pub horizontal: bool,
    pub vertical: bool,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub blend: FxBlend,
}

/// What a beat does to a part of the picture of a script.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxEffect {
    Mirror,
    Invert,
    Blackout,
    Whiteout,
}

/// Which of the 4 parts of the picture a beat changes: all parts once in each bar, the parts in
/// turn, or one part at random.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxSelection {
    Downbeat,
    Walk,
    Random,
}

/// Whether the 4 parts are along the rows or along the columns.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxAlong {
    Rows,
    Columns,
}

/// The change of the picture of a script on the beat.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxOnBeat {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub effect: FxEffect,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub selection: FxSelection,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub along: FxAlong,
}

/// How a script uses the white of a light that has one: not at all, in place of the part that red,
/// green and blue have together, or with this part on top.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxWhite {
    Rgb,
    Rgbw,
    RgbwBrighter,
}

impl FxWhite {
    /// Red, green, blue and white, in 16 bits, of a light that shows the colour `rgb`.
    pub fn of(self, [red, green, blue]: [u16; 3]) -> [u16; 4] {
        let shared = red.min(green).min(blue);
        match self {
            Self::Rgb => [red, green, blue, 0],
            Self::Rgbw => [red - shared, green - shared, blue - shared, shared],
            Self::RgbwBrighter => [red, green, blue, shared],
        }
    }
}

/// What a script gives the lights of its group (FX-LAYERS): the colours of its cells, or their
/// brightness as the intensity.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxGives {
    #[default]
    Colour,
    Brightness,
}

/// How a script joins the layers below it in its cue (FX-LAYERS), as a HUE matrix of QLC+ does.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxJoin {
    /// It covers them.
    #[default]
    Normal,
    /// The value below times the value of the script.
    Mask,
    Add,
    Subtract,
}

impl FxJoin {
    /// Whether it hides what is below it.
    pub fn hides(self) -> bool {
        self == Self::Normal
    }

    /// Whether a light can be on with no light below it.
    pub fn gives_light(self) -> bool {
        match self {
            Self::Normal | Self::Add => true,
            Self::Mask | Self::Subtract => false,
        }
    }

    /// The value of the layers up to this one, rounded to the nearest: `value` of this layer at the
    /// size `size` over the value `below` of the layers below it.
    pub fn of(self, below: u16, value: u16, size: Percent) -> u16 {
        const FULL: u64 = u16::MAX as u64;
        let (below, size) = (u64::from(below), u64::from(size.get()));
        let part = size * u64::from(value);
        let step = (part + 50) / 100;
        let joined = match self {
            Self::Normal => step,
            Self::Mask => {
                let stays = (100_u64.saturating_sub(size)) * FULL + part;
                (below * stays + 50 * FULL) / (100 * FULL)
            }
            Self::Add => below + step,
            Self::Subtract => below.saturating_sub(step),
        };
        u16::try_from(joined).unwrap_or(u16::MAX)
    }
}

/// A picture that a script of the script folders draws on the cells of the group (SCRIPT-FX).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxScript {
    /// The name of its file.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub file: Text,
    #[cfg_attr(feature = "ts", ts(type = "Array<CueColour>"))]
    colours: Items<CueColour, { FxScript::COLOURS }>,
    #[cfg_attr(feature = "ts", ts(type = "Record<string, string>"))]
    pub settings: FxSettings,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub turn: FxTurn,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub mirror: FxMirror,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub on_beat: Option<FxOnBeat>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub white: FxWhite,
    /// A show file from before the layers has no `gives` and no `join`.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(inline))]
    pub gives: FxGives,
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(inline))]
    pub join: FxJoin,
}

impl FxScript {
    /// The most colours that a script takes.
    pub const COLOURS: usize = 5;

    /// The script `file` as the operator gets it first: red, green, blue, white and black, and
    /// nothing that changes its picture.
    pub fn first(file: Text) -> Self {
        const FULL: Real = Real(100 * Real::UNIT);
        const NONE: Real = Real(0);
        let colour = |red, green, blue| CueColour { red, green, blue };
        Self {
            file,
            colours: Items {
                len: 5,
                items: [
                    colour(FULL, NONE, NONE),
                    colour(NONE, FULL, NONE),
                    colour(NONE, NONE, FULL),
                    colour(FULL, FULL, FULL),
                    colour(NONE, NONE, NONE),
                ],
            },
            settings: FxSettings::default(),
            turn: FxTurn::None,
            mirror: FxMirror {
                horizontal: false,
                vertical: false,
                blend: FxBlend::Flip,
            },
            on_beat: None,
            white: FxWhite::Rgbw,
            gives: FxGives::Colour,
            join: FxJoin::Normal,
        }
    }

    /// The script with its colour `at`, counted from 1, set to `colour`. A colour before it that
    /// the show file does not have is the first one of its place.
    fn with_colour(mut self, at: u16, colour: CueColour) -> Option<Self> {
        for fresh in Self::first(self.file)
            .colours()
            .iter()
            .skip(self.colours().len())
        {
            self.colours.push(*fresh)?;
        }
        *(self.colours.items).get_mut(usize::from(at).checked_sub(1)?)? = colour;
        Some(self)
    }

    pub fn colours(&self) -> &[CueColour] {
        self.colours.as_slice()
    }
}

/// What an FX of a cue gives each light of its group (FX-ITEM).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[expect(
    clippy::large_enum_variant,
    reason = "a cue holds its FX in place, with no heap"
)]
pub enum FxKind {
    /// One fixed colour.
    Colour(CueColour),
    Move(#[cfg_attr(feature = "ts", ts(inline))] FxMove),
    Script(#[cfg_attr(feature = "ts", ts(inline))] FxScript),
}

impl FxKind {
    /// The movement that a change of a movement works on.
    fn movement(&mut self) -> Option<&mut FxMove> {
        match self {
            Self::Move(movement) => Some(movement),
            Self::Colour(_) | Self::Script(_) => None,
        }
    }

    /// The script that a change of a script works on.
    fn script(&mut self) -> Option<&mut FxScript> {
        match self {
            Self::Script(script) => Some(script),
            Self::Colour(_) | Self::Move(_) => None,
        }
    }

    /// The change on the beat that a change of its parts works on.
    fn on_beat(&mut self) -> Option<&mut FxOnBeat> {
        self.script()?.on_beat.as_mut()
    }
}

/// An FX as an item of a cue (M4): it gives each light of the group `group`, by its name, what
/// `kind` says, at the level `size`. It goes with its cue through the fades and the levels.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct CueFx {
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub group: Text,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub kind: FxKind,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub speed: FxSpeed,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub size: Percent,
}

/// One setting of an FX, as the hand changes it. The engine keeps the others.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxChange {
    /// One fixed colour, White at first.
    OneColour,
    /// The fixed colour.
    Colour(CueColour),
    /// The shape of the movement. An FX of another kind becomes a movement.
    Shape(#[cfg_attr(feature = "ts", ts(inline))] FxShape),
    Width(#[cfg_attr(feature = "ts", ts(type = "number"))] Real),
    Height(#[cfg_attr(feature = "ts", ts(type = "number"))] Real),
    Turn(#[cfg_attr(feature = "ts", ts(type = "number"))] Real),
    Spread(#[cfg_attr(feature = "ts", ts(type = "number"))] Percent),
    Speed(#[cfg_attr(feature = "ts", ts(type = "number"))] FxSpeed),
    Size(#[cfg_attr(feature = "ts", ts(type = "number"))] Percent),
    /// The file of the script. The settings of the script before it go, and the rest stays.
    Script(#[cfg_attr(feature = "ts", ts(type = "string"))] Text),
    /// The colour `at` of the script, counted from 1.
    ScriptColour {
        at: u16,
        colour: CueColour,
    },
    /// A setting that the script itself has.
    Setting {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        value: Text,
    },
    ScriptTurn(#[cfg_attr(feature = "ts", ts(inline))] FxTurn),
    /// The mirrors of the script. Their blend stays.
    Mirror {
        horizontal: bool,
        vertical: bool,
    },
    Blend(#[cfg_attr(feature = "ts", ts(inline))] FxBlend),
    /// What a beat does to the picture, or nothing. It changes all parts once in each bar, along
    /// the rows, at first.
    OnBeat(#[cfg_attr(feature = "ts", ts(inline))] Option<FxEffect>),
    BeatParts(#[cfg_attr(feature = "ts", ts(inline))] FxSelection),
    Along(#[cfg_attr(feature = "ts", ts(inline))] FxAlong),
    White(#[cfg_attr(feature = "ts", ts(inline))] FxWhite),
    Gives(#[cfg_attr(feature = "ts", ts(inline))] FxGives),
    Join(#[cfg_attr(feature = "ts", ts(inline))] FxJoin),
}

impl Default for CueFx {
    /// No group, and black: the value of a free place of a list.
    fn default() -> Self {
        Self {
            group: Text::default(),
            kind: FxKind::Colour(CueColour::default()),
            speed: FxSpeed::default(),
            size: Percent::default(),
        }
    }
}

impl CueFx {
    /// What Add FX gives the group `group`: a movement, which gives no flash of light when it
    /// starts.
    pub fn added(group: Text) -> Self {
        Self {
            group,
            kind: FxKind::Move(FxMove::default()),
            speed: FxSpeed::default(),
            size: Percent::MOST,
        }
    }

    /// The FX with `change`. `None` when it has no such setting.
    pub fn with(mut self, change: FxChange) -> Option<Self> {
        match change {
            FxChange::Speed(speed) => self.speed = speed,
            FxChange::Size(size) => self.size = size,
            FxChange::OneColour => {
                if !matches!(self.kind, FxKind::Colour(_)) {
                    let full = Real(100 * Real::UNIT);
                    self.kind = FxKind::Colour(CueColour {
                        red: full,
                        green: full,
                        blue: full,
                    });
                }
            }
            FxChange::Colour(colour) => self.kind = FxKind::Colour(colour),
            FxChange::Shape(shape) => {
                let held = self.kind.movement().copied().unwrap_or_default();
                self.kind = FxKind::Move(FxMove { shape, ..held });
            }
            FxChange::Width(width) => self.kind.movement()?.width = width,
            FxChange::Height(height) => self.kind.movement()?.height = height,
            FxChange::Turn(turn) => self.kind.movement()?.turn = turn,
            FxChange::Spread(spread) => self.kind.movement()?.spread = spread,
            FxChange::Script(file) => {
                let held = self.kind.script().copied();
                self.kind = FxKind::Script(FxScript {
                    file,
                    settings: FxSettings::default(),
                    ..held.unwrap_or_else(|| FxScript::first(file))
                });
            }
            FxChange::ScriptColour { at, colour } => {
                let script = self.kind.script()?;
                *script = script.with_colour(at, colour)?;
            }
            FxChange::Setting { name, value } => {
                let script = self.kind.script()?;
                script.settings = script.settings.with(name.as_str(), value.as_str())?;
            }
            FxChange::ScriptTurn(turn) => self.kind.script()?.turn = turn,
            FxChange::Mirror {
                horizontal,
                vertical,
            } => {
                let mirror = &mut self.kind.script()?.mirror;
                (mirror.horizontal, mirror.vertical) = (horizontal, vertical);
            }
            FxChange::Blend(blend) => self.kind.script()?.mirror.blend = blend,
            FxChange::OnBeat(effect) => {
                let script = self.kind.script()?;
                script.on_beat = effect.map(|effect| FxOnBeat {
                    effect,
                    ..script.on_beat.unwrap_or(FxOnBeat {
                        effect,
                        selection: FxSelection::Downbeat,
                        along: FxAlong::Rows,
                    })
                });
            }
            FxChange::BeatParts(selection) => self.kind.on_beat()?.selection = selection,
            FxChange::Along(along) => self.kind.on_beat()?.along = along,
            FxChange::White(white) => self.kind.script()?.white = white,
            FxChange::Gives(gives) => self.kind.script()?.gives = gives,
            FxChange::Join(join) => self.kind.script()?.join = join,
        }
        Some(self)
    }

    /// The values that the FX gives each light of its group, below the picture of a script: its size
    /// as the intensity, and its colour, or black for a script. A script that does not cover the
    /// layers below it ([`Self::covers`]) has what a light shows with no value of its cue: a
    /// Brightness starts at 0%, and a Colour at black with 100% (FX-LAYERS). `None` for a movement,
    /// which changes the values below it (M11).
    pub fn values(&self) -> Option<CueValues> {
        let black = CueColour::default();
        let (percent, colour) = match self.kind {
            FxKind::Colour(colour) => (self.size.get(), Some(colour)),
            FxKind::Script(_) if self.covers() => (self.size.get(), Some(black)),
            FxKind::Script(script) => match script.gives {
                FxGives::Colour => (100, Some(black)),
                FxGives::Brightness => (0, None),
            },
            FxKind::Move(_) => return None,
        };
        Some(CueValues {
            intensity: Some(Real(u32::from(percent) * Real::UNIT)),
            colour,
            ..CueValues::default()
        })
    }

    /// Whether it hides all layers below it on its lights (FX-LAYERS): one colour, and a script that
    /// gives its colours as Normal. The others change what is below them.
    pub fn covers(&self) -> bool {
        match self.kind {
            FxKind::Colour(_) => true,
            FxKind::Script(script) => script.gives == FxGives::Colour && script.join.hides(),
            FxKind::Move(_) => false,
        }
    }

    /// Whether it hides only the brightness below it on its lights: a script that gives its brightness
    /// as Normal.
    pub fn hides_brightness(&self) -> bool {
        matches!(self.kind, FxKind::Script(script) if script.gives == FxGives::Brightness && script.join.hides())
    }

    fn too_many(&self) -> bool {
        match self.kind {
            FxKind::Script(script) => script.colours.too_many(),
            FxKind::Colour(_) | FxKind::Move(_) => false,
        }
    }

    /// Whether its values change with the beats: a movement or a script.
    pub fn moves(&self) -> bool {
        match self.kind {
            FxKind::Colour(_) => false,
            FxKind::Move(_) | FxKind::Script(_) => true,
        }
    }
}

/// One group entry of a cue (M6): `values` on each head of the group `group`, by its name.
/// A head entry of the cue has priority over it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CueGroupEntry {
    pub group: Text,
    pub values: CueValues,
}

/// The values of a cue entry in real units (M5): intensity and colour in percent,
/// pan and tilt in degrees of the travel of the fixture, a gobo by its slot, a control by its
/// number. An absent attribute lets another source through.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "ReadCueValues")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct CueValues {
    pub intensity: Option<Real>,
    pub colour: Option<CueColour>,
    /// The colour palette that gives the colour, in place of `colour`: its number, from 1
    /// in the order the palettes were made (Q21). A new colour of the palette changes the cue.
    pub colour_palette: Option<u16>,
    pub position: Option<CuePosition>,
    /// The position palette that gives the position, in place of `position`: its number,
    /// from 1 in the order the palettes were made (Q21). The palette holds the position of
    /// each light. A new position of the palette changes the cue.
    pub position_palette: Option<u16>,
    /// The slot of each gobo wheel, wheel 1 first.
    pub gobos: [Option<u8>; Wheel::COUNT],
    /// The value of each control (ALL-FADERS), each amount in percent. A colour palette also gives
    /// each part of the colour that it has and that is not here.
    #[serde(skip_serializing_if = "Controls::is_empty")]
    #[cfg_attr(
        feature = "ts",
        ts(
            optional,
            type = "Record<number, number | \"Off\" | { Step: number } | { In: { step: number, amount: number } }>"
        )
    )]
    pub controls: Controls,
}

/// [`CueValues`] as a file has them. An absent value is none, and an old show has the zoom with a
/// name of its own.
#[derive(Default, Deserialize)]
#[serde(rename = "CueValues", default, deny_unknown_fields)]
struct ReadCueValues {
    intensity: Option<Real>,
    colour: Option<CueColour>,
    colour_palette: Option<u16>,
    position: Option<CuePosition>,
    position_palette: Option<u16>,
    zoom: Option<Real>,
    gobos: [Option<u8>; Wheel::COUNT],
    controls: Controls,
}

impl TryFrom<ReadCueValues> for CueValues {
    type Error = &'static str;

    fn try_from(read: ReadCueValues) -> Result<Self, Self::Error> {
        let mut controls = Controls::NONE;
        if let Some(zoom) = read.zoom {
            let word = zoom.word(100).ok_or("a zoom is at most 100 percent")?;
            controls.set(Control::ZOOM, Some(Setting::Amount(word)));
        }
        Ok(Self {
            intensity: read.intensity,
            colour: read.colour,
            colour_palette: read.colour_palette,
            position: read.position,
            position_palette: read.position_palette,
            gobos: read.gobos,
            controls: controls.with(&read.controls),
        })
    }
}

/// The colour of a cue entry: red, green and blue, each in percent.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct CueColour {
    pub red: Real,
    pub green: Real,
    pub blue: Real,
}

impl CueColour {
    /// This colour as a light holds it. `None` when a part is above 100%.
    pub fn rgb(self) -> Option<Rgb> {
        let word = |value: Real| value.word(100);
        Some(Rgb {
            red: word(self.red)?,
            green: word(self.green)?,
            blue: word(self.blue)?,
        })
    }
}

/// The position of a cue entry: pan and tilt in degrees.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct CuePosition {
    pub pan: Real,
    pub tilt: Real,
}

impl CueValues {
    /// The values of `light` in real units, on a light that pans `pan` and tilts `tilt`
    /// degrees: an axis that does not move has 0, and a light with no such axis has no
    /// position. `None` when a value has no real unit.
    pub fn of(light: &Light, pan: u16, tilt: u16) -> Option<Self> {
        let percent = |word| Real::of(word, 100);
        let degrees = |word, travel| match travel {
            0 => Some(Real::default()),
            _ => Real::of(word, travel),
        };
        Some(Self {
            intensity: match light.intensity {
                Some(word) => Some(percent(word)?),
                None => None,
            },
            colour: match light.colour {
                Some(rgb) => Some(CueColour {
                    red: percent(rgb.red)?,
                    green: percent(rgb.green)?,
                    blue: percent(rgb.blue)?,
                }),
                None => None,
            },
            colour_palette: None,
            position: match light.position.filter(|_| pan > 0 || tilt > 0) {
                Some(at) => Some(CuePosition {
                    pan: degrees(at.pan, pan)?,
                    tilt: degrees(at.tilt, tilt)?,
                }),
                None => None,
            },
            position_palette: None,
            gobos: light.gobos,
            controls: light.controls,
        })
    }

    /// These values as a light holds them, on a light that pans `pan` and tilts `tilt`
    /// degrees. A pan or tilt past the end of its travel is the end of it, and a light with
    /// neither has no position (A 228). `None` when another value is past its full. The
    /// colour of a colour palette and the position of a position palette are not in them: the
    /// patch keeps the palettes.
    pub fn light(&self, pan: u16, tilt: u16) -> Option<Light> {
        let word = |value: Real| value.word(100);
        Some(Light {
            intensity: match self.intensity {
                Some(value) => Some(word(value)?),
                None => None,
            },
            colour: match self.colour {
                Some(colour) => Some(colour.rgb()?),
                None => None,
            },
            position: self
                .position
                .filter(|_| pan > 0 || tilt > 0)
                .map(|at| Position {
                    pan: at.pan.word_inside(pan),
                    tilt: at.tilt.word_inside(tilt),
                }),
            gobos: self.gobos,
            controls: self.controls,
        })
    }

    /// Whether it has a value of `property`, its own or of a palette.
    pub fn has(&self, property: crate::Property) -> bool {
        match property {
            crate::Property::Intensity => self.intensity.is_some(),
            crate::Property::Colour => self.colour.is_some() || self.colour_palette.is_some(),
            crate::Property::Position => self.position.is_some() || self.position_palette.is_some(),
            crate::Property::Gobo(wheel) => {
                self.gobos.get(wheel.index()).is_some_and(Option::is_some)
            }
            crate::Property::Control(control) => self.controls.has(control),
        }
    }

    /// These values with each value that `held` has on top: a colour or a palette of
    /// `held` replaces the colour and the palette here, as a position does, and the other
    /// values stay (UPDATE-CUE). A colour is complete: `parts`, the controls that are a part of
    /// the colour, stay only below no colour of `held`.
    pub fn with_held(self, held: &Self, parts: ControlSet) -> Self {
        let mut gobos = self.gobos;
        for (gobo, held) in gobos.iter_mut().zip(held.gobos) {
            *gobo = held.or(*gobo);
        }
        let colour = held.colour.is_some() || held.colour_palette.is_some();
        let position = held.position.is_some() || held.position_palette.is_some();
        Self {
            intensity: held.intensity.or(self.intensity),
            colour: if colour { held.colour } else { self.colour },
            colour_palette: if colour {
                held.colour_palette
            } else {
                self.colour_palette
            },
            position: if position {
                held.position
            } else {
                self.position
            },
            position_palette: if position {
                held.position_palette
            } else {
                self.position_palette
            },
            gobos,
            controls: if colour {
                self.controls.without(parts)
            } else {
                self.controls
            }
            .with(&held.controls),
        }
    }

    /// The values of `property` alone: a colour with its colour palette, a position with
    /// its position palette, the gobo of one wheel.
    pub fn only(&self, property: Property) -> Self {
        let none = Self::default();
        match property {
            Property::Intensity => Self {
                intensity: self.intensity,
                ..none
            },
            Property::Colour => Self {
                colour: self.colour,
                colour_palette: self.colour_palette,
                ..none
            },
            Property::Position => Self {
                position: self.position,
                position_palette: self.position_palette,
                ..none
            },
            Property::Gobo(wheel) => {
                let mut gobos = none.gobos;
                if let (Some(gobo), Some(held)) =
                    (gobos.get_mut(wheel.index()), self.gobos.get(wheel.index()))
                {
                    *gobo = *held;
                }
                Self { gobos, ..none }
            }
            Property::Control(control) => Self {
                controls: self.controls.only(ControlSet::NONE.with(control)),
                ..none
            },
        }
    }

    /// Whether the colour of a palette gives `property`: the colour, and each of `parts` that has
    /// no value here.
    pub fn from_palette(&self, property: Property, parts: ControlSet) -> bool {
        match property {
            Property::Colour => self.colour_palette.is_some(),
            Property::Control(part) => {
                self.colour_palette.is_some() && parts.has(part) && !self.controls.has(part)
            }
            Property::Intensity | Property::Position | Property::Gobo(_) => false,
        }
    }
}

/// A value in real units, to a ten-thousandth: a percent, degrees or seconds. A part of a
/// range of 7 units or more keeps each of the 65 536 words, so Record does not change the
/// output (M12). It is a number in the show file.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(type = "number"))]
pub struct Real(u32);

impl Real {
    /// Ten-thousandths in one unit.
    const UNIT: u32 = 10_000;

    /// The value of `word` on a range of `of` units, where 65 535 is `of`: the value with
    /// the fewest decimals that gives the same word again. `None` for a word other than 0
    /// on a range of 0 units.
    pub fn of(word: u16, of: u16) -> Option<Self> {
        let full = u64::from(u16::MAX);
        let exact = (u64::from(word) * u64::from(of) * u64::from(Self::UNIT) + full / 2) / full;
        let exact = Self(u32::try_from(exact).ok()?);
        [Self::UNIT, 1_000, 100, 10]
            .into_iter()
            .map(|step| Self((exact.0 + step / 2) / step * step))
            .chain([exact])
            .find(|value| value.word(of) == Some(word))
    }

    /// As a word of a range of `of` units, rounded to the nearest. `None` past the end of
    /// the range.
    pub fn word(self, of: u16) -> Option<u16> {
        let whole = u64::from(of) * u64::from(Self::UNIT);
        if self.0 == 0 {
            return Some(0);
        }
        if u64::from(self.0) > whole {
            return None;
        }
        u16::try_from((u64::from(self.0) * u64::from(u16::MAX) + whole / 2) / whole).ok()
    }

    /// As [`Self::word`], and the end of the range for a value past it: 0 on a range of 0
    /// units.
    fn word_inside(self, of: u16) -> u16 {
        self.word(of).unwrap_or(if of == 0 { 0 } else { u16::MAX })
    }

    /// `ms` in seconds.
    pub const fn of_millis(ms: u32) -> Self {
        Self(ms.saturating_mul(Self::UNIT / 1_000))
    }

    /// The number of units.
    pub fn units(self) -> f64 {
        f64::from(self.0) / f64::from(Self::UNIT)
    }

    /// As a time, for a value in seconds.
    pub fn duration(self) -> core::time::Duration {
        let micros = 1_000_000 / u64::from(Self::UNIT);
        core::time::Duration::from_micros(u64::from(self.0) * micros)
    }
}

impl Serialize for Real {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        if self.0.is_multiple_of(Self::UNIT) {
            s.serialize_u32(self.0 / Self::UNIT)
        } else {
            s.serialize_f64(f64::from(self.0) / f64::from(Self::UNIT))
        }
    }
}

impl<'de> Deserialize<'de> for Real {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let value = f64::deserialize(d)? * f64::from(Self::UNIT);
        if !(0.0..=f64::from(u32::MAX)).contains(&value) {
            return Err(serde::de::Error::custom(OutOfRange));
        }
        Ok(Self((value + 0.5) as u32))
    }
}

/// A cue: the values that Record took from the programmer, as head entries on lights that
/// do not overlap and group entries (M6), its Fade in and its Hold in seconds (M9, Q19),
/// and its note (A 57). A cue with no `groups` has no group
/// entry, a cue with no `channels` has no channel value, a cue with no `fx` has no FX, a cue with no `fade_in` has 0 s, a cue with no `hold` has 1 s, as a new cue
/// (A 49), and a cue with no `note` has an empty note. A cue that refers to a cue stack
/// holds no entries: it plays the cue stack `refers_to` (M4, A 60).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Cue {
    #[cfg_attr(feature = "ts", ts(type = "Array<CueEntry>"))]
    entries: Vec<CueEntry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(
        feature = "ts",
        ts(type = "Array<{ group: string, values: CueValues }>", optional = nullable)
    )]
    groups: Vec<CueGroupEntry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(
        feature = "ts",
        ts(
            type = "Array<{ fixture: number, channel: number, count: number, value: number }>",
            optional = nullable
        )
    )]
    channels: Vec<CueChannels>,
    /// The FX in the order of their layers, the lowest first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(
        feature = "ts",
        ts(
            type = "Array<{ group: string, kind: { Colour: CueColour } | { Move: { shape: \"Circle\" | \"Eight\" | \"Line\" | \"Line2\" | \"Diamond\" | \"Square\" | \"SquareChoppy\" | \"SquareTrue\" | \"Leaf\", width: number, height: number, turn: number, spread: number } } | { Script: { file: string, colours: Array<CueColour>, settings: Record<string, string>, turn: \"None\" | \"Quarter\" | \"Half\" | \"ThreeQuarters\", mirror: { horizontal: boolean, vertical: boolean, blend: \"Flip\" | \"Max\" | \"Average\" | \"Add\" }, on_beat: { effect: \"Mirror\" | \"Invert\" | \"Blackout\" | \"Whiteout\", selection: \"Downbeat\" | \"Walk\" | \"Random\", along: \"Rows\" | \"Columns\" } | null, white: \"Rgb\" | \"Rgbw\" | \"RgbwBrighter\", gives: \"Colour\" | \"Brightness\", join: \"Normal\" | \"Mask\" | \"Add\" | \"Subtract\" } }, speed: number, size: number }>",
            optional = nullable
        )
    )]
    fx: Vec<CueFx>,
    #[serde(default)]
    fade_in: Real,
    #[serde(default = "Cue::first_hold")]
    hold: Real,
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    note: Text,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    refers_to: Option<u16>,
}

/// What a cue has beside its values: its Fade in, its Hold, its note and the cue stack that it refers to.
pub type CueOwn = (Real, Real, Text, Option<u16>);

impl Default for Cue {
    /// A new cue with no value.
    fn default() -> Self {
        Self {
            entries: Vec::new(),
            groups: Vec::new(),
            channels: Vec::new(),
            fx: Vec::new(),
            fade_in: Real::default(),
            hold: Self::first_hold(),
            note: Text::default(),
            refers_to: None,
        }
    }
}

impl Cue {
    /// A cue with a Fade in of 0 s, so Record does not change the output (M12), a Hold of
    /// 1 s, so a new chase goes to the next cue each second (A 49), and an empty note
    /// (A 57).
    pub fn new(entries: impl Into<Vec<CueEntry>>) -> Self {
        Self {
            entries: entries.into(),
            ..Self::default()
        }
    }

    /// A cue that refers to the cue stack `stack` and plays it (M4, A 59). It has no entries,
    /// and the Fade in, the Hold and the note of a new cue.
    pub fn refers(stack: u16) -> Self {
        Self {
            refers_to: Some(stack),
            ..Self::default()
        }
    }

    /// This cue with the group entries `groups` (M6).
    pub fn with_groups(self, groups: impl Into<Vec<CueGroupEntry>>) -> Self {
        let groups = groups.into();
        Self { groups, ..self }
    }

    /// This cue with the channel values `channels` (PROGRAMMER-CHANNELS).
    pub fn with_channels(self, channels: impl Into<Vec<CueChannels>>) -> Self {
        let channels = channels.into();
        Self { channels, ..self }
    }

    /// This cue with the FX `fx`, in the order of their layers.
    pub fn with_fx(self, fx: impl Into<Vec<CueFx>>) -> Self {
        let fx = fx.into();
        Self { fx, ..self }
    }

    /// The cue stack that the cue refers to (M4): `None` for a cue with its own values.
    pub const fn refers_to(&self) -> Option<u16> {
        self.refers_to
    }

    pub const fn first_hold() -> Real {
        Real(Real::UNIT)
    }

    /// This cue with the Fade in `seconds`.
    pub fn with_fade_in(self, seconds: Real) -> Self {
        Self {
            fade_in: seconds,
            ..self
        }
    }

    /// This cue with the Hold `seconds`.
    pub fn with_hold(self, seconds: Real) -> Self {
        Self {
            hold: seconds,
            ..self
        }
    }

    /// The note that the operator typed for the cue, empty when it has none.
    pub const fn note(&self) -> Text {
        self.note
    }

    /// What the cue has beside its values.
    pub const fn own(&self) -> CueOwn {
        (self.fade_in, self.hold, self.note, self.refers_to)
    }

    /// The values of this cue with `own` beside them.
    pub fn with_own(self, (fade_in, hold, note, refers_to): CueOwn) -> Self {
        Self {
            fade_in,
            hold,
            note,
            refers_to,
            ..self
        }
    }

    /// Whether the cue holds no value.
    pub fn is_empty(&self) -> bool {
        self.as_slice().is_empty()
            && self.groups().is_empty()
            && self.channels().is_empty()
            && self.fx().is_empty()
    }

    /// This cue with the values of the cue `was`, and its references to palettes.
    /// Its Fade in, its Hold, its note and the cue stack that it refers to stay.
    pub fn with_values_of(self, was: Self) -> Self {
        Self {
            entries: was.entries,
            groups: was.groups,
            channels: was.channels,
            ..self
        }
    }

    /// This cue with the head entries `entries`.
    pub fn with_entries(self, entries: Vec<CueEntry>) -> Self {
        Self { entries, ..self }
    }

    /// The time that the cue takes to reach its values when it starts.
    pub fn fade_in(&self) -> core::time::Duration {
        self.fade_in.duration()
    }

    /// The time that a cue stack with chase timing stays on the cue after its Fade in.
    pub fn hold(&self) -> core::time::Duration {
        self.hold.duration()
    }

    pub fn as_slice(&self) -> &[CueEntry] {
        &self.entries
    }

    /// The group entries, in their order: a later one has priority over an earlier one.
    pub fn groups(&self) -> &[CueGroupEntry] {
        &self.groups
    }

    /// The FX, the lowest layer first: each one is above the entries of the cue (FX-ITEM).
    pub fn fx(&self) -> &[CueFx] {
        &self.fx
    }

    /// The channel values, which have priority over the head entries and the group entries.
    pub fn channels(&self) -> &[CueChannels] {
        &self.channels
    }

    pub fn too_many(&self) -> bool {
        self.fx().iter().any(CueFx::too_many)
    }

    /// This cue without the lights `gone`, as Remove fixture leaves it (FR2.1): a head entry
    /// loses those of its lights, and a head entry around them splits in 2. Its group
    /// entries, its Fade in, its Hold, its note and the cue stack that it refers to stay: the
    /// fixture leaves its groups.
    #[must_use]
    pub fn without(self, gone: LightRun) -> Self {
        // the lights of an entry count from 1
        let first = gone.first().index().saturating_add(1);
        let end = first.saturating_add(gone.count());
        let mut entries = Vec::with_capacity(self.entries.len());
        for entry in &self.entries {
            let before = CueEntry {
                count: first.saturating_sub(entry.light).min(entry.count),
                ..*entry
            };
            let light = end.max(entry.light);
            let after = CueEntry {
                light,
                count: entry
                    .light
                    .saturating_add(entry.count)
                    .saturating_sub(light),
                ..*entry
            };
            for part in [before, after] {
                if part.count > 0 {
                    entries.push(part);
                }
            }
        }
        Self { entries, ..self }
    }

    /// This cue without the channel values of each fixture that `gone` gives, as Remove fixture
    /// and another type or mode leave it: a channel number means another channel then. Its
    /// other entries stay.
    #[must_use]
    pub fn without_channels(mut self, gone: impl Fn(u16) -> bool) -> Self {
        self.channels.retain(|entry| !gone(entry.fixture));
        self
    }

    /// This cue with the values of `held` on top (UPDATE-CUE): on each light of `held`, each
    /// value that `held` has replaces the value of the head entry, and the other values of
    /// the cue stay. A light of `held` that no head entry has comes in. The head entries have
    /// priority over the group entries, so the values of `held` show, except where the cue has a
    /// channel value: it stays, and wins. The values of a group entry of `held` come into the entry
    /// of the group in the same way. Its
    /// Fade in, its Hold, its note and the cue stack that it refers to stay. `parts` are the controls that are a part of the
    /// colour ([`CueValues::with_held`]).
    #[must_use]
    pub fn updated(mut self, held: &Self, parts: ControlSet) -> Self {
        fn ends(entry: &CueEntry) -> [u32; 2] {
            [entry.light, entry.light.saturating_add(entry.count)]
        }
        // The entries of a cue do not overlap: the first one that ends after a light has it.
        fn at(entries: &mut Peekable<Iter<'_, CueEntry>>, light: u32) -> Option<CueValues> {
            while entries.next_if(|entry| ends(entry)[1] <= light).is_some() {}
            let entry = entries.peek().filter(|entry| ends(entry)[0] <= light);
            entry.map(|entry| entry.values)
        }
        // The lights between two edges have the same values in the cue and in `held`.
        let both = self.entries.iter().chain(&held.entries);
        let mut edges: Vec<u32> = both.flat_map(ends).collect();
        edges.sort_unstable();
        edges.dedup();
        self.entries.sort_unstable_by_key(|entry| entry.light);
        let mut over = held.entries.clone();
        over.sort_unstable_by_key(|entry| entry.light);
        let (mut here, mut over) = (self.entries.iter().peekable(), over.iter().peekable());
        let mut entries: Vec<CueEntry> = Vec::new();
        for pair in edges.windows(2) {
            let &[from, to] = pair else { continue };
            let (light, count) = (from, to - from);
            let (here, over) = (at(&mut here, from), at(&mut over, from));
            if here.is_none() && over.is_none() {
                continue;
            }
            let values = here
                .unwrap_or_default()
                .with_held(&over.unwrap_or_default(), parts);
            match entries.last_mut() {
                Some(last) if last.values == values && ends(last)[1] == from => {
                    last.count = last.count.saturating_add(count);
                }
                _ => entries.push(CueEntry {
                    light,
                    count,
                    values,
                }),
            }
        }
        self.entries = entries;
        for over in held.groups() {
            match (self.groups.iter_mut()).find(|entry| entry.group == over.group) {
                Some(entry) => entry.values = entry.values.with_held(&over.values, parts),
                None => self.groups.push(*over),
            }
        }
        self
    }
}

/// Channels of a fixture that a cue holds at one value, as Record took them from the attribute
/// Channels: `count` channels from the channel `channel`, counted from 1 in the fixture
/// `fixture`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CueChannels {
    pub fixture: u16,
    pub channel: u16,
    pub count: u16,
    pub value: u8,
}

/// The channels that a command names in a fixture, counted from 1.
pub type ChannelRuns = Runs;

/// The actions that a command names in a take, counted from 0 (RECORD-LIVE).
pub type ActionRuns = Runs;

/// The cue stacks that a command names (SONG-CUES).
pub type StackRuns = Runs;

/// The things that a command names by their numbers: runs from the first number to the last one,
/// both included.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Runs(List<(u16, u16)>);

impl Runs {
    pub fn new(runs: &[(u16, u16)]) -> Self {
        Self(List::new(runs))
    }

    pub fn has(&self, number: usize) -> bool {
        (self.as_slice().iter())
            .any(|(first, last)| (usize::from(*first)..=usize::from(*last)).contains(&number))
    }

    pub fn as_slice(&self) -> &[(u16, u16)] {
        self.0.as_slice()
    }

    /// The channels of 1 universe that they name, counted from 1. `None` when one is no address.
    pub fn addresses(&self) -> Option<ChannelSet> {
        let mut set = ChannelSet::NONE;
        for &(first, last) in self.as_slice() {
            for address in first..=last {
                let index = usize::from(address).checked_sub(1);
                set.put(index.filter(|index| *index < ADDRESSES)?, true);
            }
        }
        Some(set)
    }
}

/// A list of any length that a command carries. Each copy of the command shares it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct List<T>(Arc<[T]>);

impl<T: Copy> List<T> {
    pub(crate) fn new(items: &[T]) -> Self {
        Self(items.into())
    }

    pub(crate) fn as_slice(&self) -> &[T] {
        &self.0
    }
}

impl<T> Default for List<T> {
    fn default() -> Self {
        Self(Arc::new([]))
    }
}

impl<T: Serialize> Serialize for List<T> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.collect_seq(self.0.iter())
    }
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for List<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Vec::deserialize(d).map(|items| Self(items.into()))
    }
}

/// A bounded list of at most `MOST` items. A longer list read from text keeps its
/// count, so that the check refuses it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Items<T, const MOST: usize> {
    len: u16,
    items: [T; MOST],
}

impl<T: Copy + Default, const MOST: usize> Items<T, MOST> {
    pub(crate) fn as_slice(&self) -> &[T] {
        self.items.get(..usize::from(self.len)).unwrap_or_default()
    }

    /// Adds `item` after the last item: `None` when the list is full.
    pub(crate) fn push(&mut self, item: T) -> Option<()> {
        *self.items.get_mut(usize::from(self.len))? = item;
        self.len = self.len.checked_add(1)?;
        Some(())
    }

    pub(crate) fn too_many(&self) -> bool {
        usize::from(self.len) > MOST
    }
}

impl<T: Copy + Default, const MOST: usize> Default for Items<T, MOST> {
    fn default() -> Self {
        Self {
            len: 0,
            items: [T::default(); MOST],
        }
    }
}

impl<T: Serialize, const MOST: usize> Serialize for Items<T, MOST> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.collect_seq(self.items.iter().take(usize::from(self.len)))
    }
}

impl<'de, T: Copy + Default + Deserialize<'de>, const MOST: usize> Deserialize<'de>
    for Items<T, MOST>
{
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct List<T, const MOST: usize>(core::marker::PhantomData<T>);
        impl<'de, T: Copy + Default + Deserialize<'de>, const MOST: usize> serde::de::Visitor<'de>
            for List<T, MOST>
        {
            type Value = Items<T, MOST>;
            fn expecting(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
                f.write_str("a list")
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut list: A,
            ) -> Result<Items<T, MOST>, A::Error> {
                let mut storage = Items::default();
                while let Some(item) = list.next_element()? {
                    if let Some(slot) = storage.items.get_mut(usize::from(storage.len)) {
                        *slot = item;
                    }
                    storage.len = storage.len.saturating_add(1);
                }
                Ok(storage)
            }
        }
        d.deserialize_seq(List::<T, MOST>(core::marker::PhantomData))
    }
}

/// What a press on a button of Execute does.
#[derive(
    Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize,
)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Press {
    /// A tap starts or stops the cue stack. A long press plays it only while the button
    /// is held.
    #[default]
    Hybrid,
    /// Each press starts or stops the cue stack.
    Toggle,
    /// Each press plays the cue stack only while the button is held.
    Flash,
    /// Each press starts the next cue of the cue stack, and starts a cue stack that does not run.
    Go,
}

/// How a held press plays the cue stack of a button: each press on Flash, and a long press
/// on Hybrid (M23, A 42).
#[derive(
    Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize,
)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum HeldPress {
    /// The output shows the full values of the cue while the button is held, and the value
    /// below at once at the release.
    #[default]
    AtOnce,
    /// The cue stack starts with its Fade in and stops with its Fade out, as after a tap.
    FadeTimes,
}

/// A press of this time or more is a long press (A 35).
pub const LONG_PRESS: core::time::Duration = core::time::Duration::from_millis(350);

/// What a press on a button does on the way down (A 35, A 42). This is data: the front has
/// not yet applied it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ButtonDown {
    /// The cue stack starts: with no Fade in when `at_once`. When `long`, the rest of its
    /// Fade in goes when the press becomes a long press.
    Start { at_once: bool, long: bool },
    /// The cue stack stops with its Fade out.
    Stop,
    /// Nothing changes now.
    Nothing,
}

/// What the release of a press on a button does (A 35, A 42). This is data: the front has
/// not yet applied it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ButtonUp {
    /// Nothing changes.
    Nothing,
    /// The press was a tap: the play that it started keeps its Fade in.
    Tap,
    /// The play of the press stops: when `at_once` each channel has the value below at
    /// once, else the play stops with its Fade out.
    Stop { at_once: bool },
}

impl Press {
    /// The press on Blackout of a command that names none.
    pub(crate) const fn flash() -> Self {
        Self::Flash
    }

    /// Returns what the press does on the way down, with the setting "Held press" `held`,
    /// on a cue stack that `runs` or not. A cue stack in its Fade out does not run (A 40).
    /// This is the statechart of a button. It changes no state.
    ///
    /// | Press \ cue stack | does not run | runs |
    /// |---|---|---|
    /// | Hybrid | start with the Fade in. At once: the Fade in ends at the long press | stop |
    /// | Toggle | start with the Fade in | stop |
    /// | Flash | start. At once: with no Fade in | nothing |
    /// | Go | start with the Fade in | nothing: the cue stack gets a Go |
    #[must_use]
    pub const fn down(self, held: HeldPress, runs: bool) -> ButtonDown {
        let at_once = matches!(held, HeldPress::AtOnce);
        match (self, runs) {
            (_, false) => ButtonDown::Start {
                at_once: at_once && matches!(self, Self::Flash),
                long: at_once && matches!(self, Self::Hybrid),
            },
            (Self::Hybrid | Self::Toggle, true) => ButtonDown::Stop,
            (Self::Flash | Self::Go, true) => ButtonDown::Nothing,
        }
    }

    /// Returns the time from a press that started a cue stack to the moment from which its
    /// release stops the cue stack ([`Self::up`]): `None` when it never does.
    #[must_use]
    pub const fn holds(self) -> Option<core::time::Duration> {
        match self {
            Self::Flash => Some(core::time::Duration::ZERO),
            Self::Hybrid => Some(LONG_PRESS),
            Self::Toggle | Self::Go => None,
        }
    }

    /// Returns what the release does, with the setting "Held press" `held`, after a press
    /// that `started` the cue stack or not, and that was `long` or a tap. It changes no
    /// state. A stop waits while another hand holds the same play with Flash.
    ///
    /// | Press \ release | after a tap | after a long press |
    /// |---|---|---|
    /// | Hybrid, the press started it | At once: the play keeps its Fade in | stop |
    /// | Hybrid, the press did not start it | nothing | nothing |
    /// | Toggle and Go | nothing | nothing |
    /// | Flash | stop | stop |
    #[must_use]
    pub const fn up(self, held: HeldPress, started: bool, long: bool) -> ButtonUp {
        let at_once = matches!(held, HeldPress::AtOnce);
        match self {
            Self::Flash => ButtonUp::Stop { at_once },
            Self::Hybrid if started && long => ButtonUp::Stop { at_once },
            Self::Hybrid if started && at_once => ButtonUp::Tap,
            Self::Hybrid | Self::Toggle | Self::Go => ButtonUp::Nothing,
        }
    }
}

/// The control of a cue stack in Execute (Q33, A 44).
#[derive(
    Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize,
)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Playback {
    /// A press starts or stops the cue stack, as `press` and `held` say.
    #[default]
    Button,
    /// The cue stack starts as the latest when the fader leaves 0%, the fader sets its
    /// intensity, and 0% stops it (M17, M18, A 45). It opens at 0%.
    Fader,
}

/// The size of a page of Execute: its columns and its rows (PAGE-SIZE, A 149). A new page has
/// 8 by 8 cells, the 64 pads of the APC mini mk2 (A 22): only a page of 8 by 8 mirrors the MIDI
/// controller one to one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PageSize(pub u16, pub u16);

impl Default for PageSize {
    fn default() -> Self {
        Self(8, 8)
    }
}

impl PageSize {
    /// Whether `cell` is in the columns and rows of the page.
    #[must_use]
    pub const fn holds(self, cell: crate::GridCell) -> bool {
        cell.0 >= 1 && cell.0 <= self.0 && cell.1 >= 1 && cell.1 <= self.1
    }
}

/// A page of Execute: its size, and its name when the operator gave it one (PAGE-NAMES).
/// `[columns, rows]` or `[columns, rows, name]` on the wire and in the show file, short
/// because the file holds one for each page.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[cfg_attr(
    feature = "ts",
    derive(ts_rs::TS),
    ts(type = "[columns: number, rows: number, name?: string]")
)]
pub struct ExecutePage {
    pub size: PageSize,
    pub name: Option<crate::Text>,
}

impl Serialize for ExecutePage {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let PageSize(columns, rows) = self.size;
        match self.name {
            Some(name) => (columns, rows, name).serialize(s),
            None => (columns, rows).serialize(s),
        }
    }
}

impl<'de> Deserialize<'de> for ExecutePage {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Row;
        impl<'de> serde::de::Visitor<'de> for Row {
            type Value = ExecutePage;

            fn expecting(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
                f.write_str("the columns, the rows and the name of a page")
            }

            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut row: A,
            ) -> Result<ExecutePage, A::Error> {
                let mut number = |at| {
                    row.next_element()?
                        .ok_or_else(|| serde::de::Error::invalid_length(at, &self))
                };
                Ok(ExecutePage {
                    size: PageSize(number(0)?, number(1)?),
                    name: row.next_element()?,
                })
            }
        }
        d.deserialize_seq(Row)
    }
}

/// A button in Execute. A cue stack can have several. The cue stack that it plays, its page, the cell of its top left
/// corner, what a press does, how a held press plays, whether it is a button or a fader,
/// and when a press starts the cue stack. It fills `columns` cells to the right and `rows`
/// cells down from that cell. A row `{stack, page, cell, columns, rows, press, held,
/// playback, start}` on the wire and in the show file. A row with no `press` gives Hybrid,
/// a row with no `held` gives At once, a row with no `playback` gives Button, and a row
/// with no `start` gives Now.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Button {
    /// The id of its cell. An old show file has none.
    #[serde(default)]
    pub id: u32,
    #[serde(alias = "look")] // its key in a show file
    pub stack: u16,
    pub page: u16,
    pub cell: crate::GridCell,
    pub columns: u16,
    pub rows: u16,
    #[serde(default)]
    pub press: Press,
    #[serde(default)]
    pub held: HeldPress,
    #[serde(default)]
    pub playback: Playback,
    /// When a press that starts the cue stack plays it: at once, or on the next beat or
    /// bar of the tempo (A 134).
    #[serde(default)]
    pub start: When,
}

impl Button {
    /// Whether the button fits on a page of the size `size`: it fills at least one cell,
    /// and each cell that it fills is in the columns and rows of the page.
    #[must_use]
    pub const fn on_page(self, size: PageSize) -> bool {
        self.columns >= 1
            && self.columns <= size.0
            && self.rows >= 1
            && self.rows <= size.1
            && self.cell.0 >= 1
            && self.cell.0 <= size.0 + 1 - self.columns
            && self.cell.1 >= 1
            && self.cell.1 <= size.1 + 1 - self.rows
    }

    /// Whether the two buttons fill one cell of one page.
    #[must_use]
    pub const fn overlaps(self, other: Self) -> bool {
        self.page == other.page
            && self.cell.0 < other.cell.0.saturating_add(other.columns)
            && other.cell.0 < self.cell.0.saturating_add(self.columns)
            && self.cell.1 < other.cell.1.saturating_add(other.rows)
            && other.cell.1 < self.cell.1.saturating_add(self.rows)
    }

    /// Whether the button fills the cell `cell` of the page `page`.
    #[must_use]
    pub const fn fills(self, page: u16, cell: crate::GridCell) -> bool {
        self.page == page
            && self.cell.0 <= cell.0
            && cell.0 < self.cell.0.saturating_add(self.columns)
            && self.cell.1 <= cell.1
            && cell.1 < self.cell.1.saturating_add(self.rows)
    }
}

/// A control in a cell of Execute that is not a cue stack (A 138): the fader of the group
/// master of `group`, which sets the same level as the fader of the group master in Masters,
/// the Tap of the tempo, which shows the tempo in charge and sends the same tap as the
/// Tap below the grid (A 140), the XY pad of `group`, which sets Pan and Tilt of each
/// fixture of the group as the programmer holds them (A 142), the colour palettes of
/// `group`: one button for each colour palette of the desk, which applies the palette to
/// each fixture of the group (A 144), or the speed of the cue stack `stack`: Half, Normal and
/// Double (CELL-SPEED, Q33).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum CellControl {
    GroupMaster {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
    },
    TapTempo,
    XyPad {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
    },
    ColourPalettes {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
    },
    Speed {
        #[serde(alias = "look")] // its key in a show file
        stack: u16,
    },
    Do(ButtonFunction),
}

impl CellControl {
    /// This control after `change`: `None` when its group or its group master goes.
    pub fn after(self, change: NameChange) -> Option<Self> {
        Some(match self {
            Self::GroupMaster { group } => Self::GroupMaster {
                group: change.group_master(group)?,
            },
            Self::XyPad { group } => Self::XyPad {
                group: change.group(group)?,
            },
            Self::ColourPalettes { group } => Self::ColourPalettes {
                group: change.group(group)?,
            },
            Self::Do(function) => Self::Do(function.after(change)?),
            Self::TapTempo | Self::Speed { .. } => self,
        })
    }
}

/// A control of Execute that is not a cue stack, on its page, its cell and its size (A 138). A row
/// `{id, page, cell, columns, rows, control}` on the wire, and `{page, cell, control}` in an old show file.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ExecuteControl {
    /// The id of its cell.
    #[serde(default)]
    pub id: u32,
    pub page: u16,
    pub cell: crate::GridCell,
    #[serde(default = "one")]
    pub columns: u16,
    #[serde(default = "one")]
    pub rows: u16,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub control: CellControl,
}

impl ExecuteControl {
    /// Whether the control fills the cell `cell` of the page `page`.
    #[must_use]
    pub const fn fills(self, page: u16, cell: crate::GridCell) -> bool {
        self.page == page
            && self.cell.0 <= cell.0
            && cell.0 < self.cell.0.saturating_add(self.columns)
            && self.cell.1 <= cell.1
            && cell.1 < self.cell.1.saturating_add(self.rows)
    }
}

const fn one() -> u16 {
    1
}

/// The priority level of a saved cue stack (M16). A pair `{stack, priority}` on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StackPriority {
    #[serde(alias = "look")] // its key in a show file
    pub stack: u16,
    pub priority: crate::PriorityLevel,
}

/// The Fade out of a saved cue stack, in seconds (M9, M21). A pair `{stack, seconds}` on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StackFadeOut {
    #[serde(alias = "look")] // its key in a show file
    pub stack: u16,
    pub seconds: Real,
}

/// The solo group of a saved cue stack (Q28, A 48). A pair `{stack, group}` on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StackSoloGroup {
    #[serde(alias = "look")] // its key in a show file
    pub stack: u16,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub group: Text,
}

/// The timing of a cue stack (M3, A 54): Chase timing runs on time, and Cue timing waits
/// for Go.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum StackTiming {
    #[default]
    Chase,
    Cue,
}

/// The timing of a saved cue stack (A 54). A pair `{stack, timing}` on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SavedTiming {
    #[serde(alias = "look")] // its key in a show file
    pub stack: u16,
    pub timing: StackTiming,
}

/// A view of the desk (A 67). Playback is the old name of Masters, and an old show file holds it (A 78). Show file has two words as the operator reads it (A 103). A new view goes at the end, so an old list of views keeps its regions (A 105, A 160).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum View {
    Execute,
    #[serde(alias = "Playback")]
    Masters,
    Running,
    Programmer,
    Patch,
    Outputs,
    #[serde(rename = "Show file")]
    ShowFile,
    Why,
    #[serde(rename = "Song list")]
    SongList,
    /// The attributes of the programmer (PROGRAMMER-LAYOUT).
    Attribute,
    /// The groups and the fixtures of the programmer (PROGRAMMER-LAYOUT).
    #[serde(rename = "Fixture selection")]
    FixtureSelection,
    /// The cue stacks of the phases, in the show file and in This song (SONG-SHOW).
    Phases,
    /// The time of the open song with its phases and its cues (TIMELINE-VIEW).
    Timeline,
    /// What is not as usual in the engine (ENGINE-VIEW).
    Engine,
    /// The rig live, in rows by group (VISUALIZER-LIVE).
    Visualizer,
}

impl View {
    const ALL: [Self; 15] = [
        Self::Execute,
        Self::Masters,
        Self::Running,
        Self::Programmer,
        Self::Patch,
        Self::Outputs,
        Self::ShowFile,
        Self::Why,
        Self::SongList,
        Self::Attribute,
        Self::FixtureSelection,
        Self::Phases,
        Self::Timeline,
        Self::Engine,
        Self::Visualizer,
    ];

    const fn bit(self) -> u16 {
        1 << self as u16
    }
}

/// The views that an old stored layout shows (A 72): a set. On the wire it is a list of views. A stored layout has regions now (A 78): this list only opens an old show file.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(type = "Array<View>"))]
pub struct LayoutViews(u16);

impl LayoutViews {
    pub const fn contains(self, view: View) -> bool {
        self.0 & view.bit() != 0
    }
}

impl<'de> Deserialize<'de> for LayoutViews {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct List;
        impl<'de> serde::de::Visitor<'de> for List {
            type Value = LayoutViews;

            fn expecting(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
                f.write_str("a list of views")
            }

            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut list: A,
            ) -> Result<LayoutViews, A::Error> {
                let mut views = LayoutViews::default();
                while let Some(view) = list.next_element::<View>()? {
                    views.0 |= view.bit();
                }
                Ok(views)
            }
        }
        d.deserialize_seq(List)
    }
}

/// How the Visualizer draws the rig.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Draws {
    #[default]
    #[serde(rename = "2D")]
    TwoD,
    #[serde(rename = "3D")]
    ThreeD,
}

impl Draws {
    fn is_first(&self) -> bool {
        *self == Self::default()
    }
}

/// The place of a view in a layout (A 78): its column, its row, its columns and its rows,
/// counted from 1, as a control on a page of Execute (A 33). `{view, at}` on the wire, and
/// `draws` for a Visualizer in 3D (VISUALIZER-LIVE).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Region {
    view: View,
    at: [u8; 4],
    #[serde(default, skip_serializing_if = "Draws::is_first")]
    draws: Draws,
}

/// The regions of a layout (A 78): one place for each view at most, so a view shows one time.
/// On the wire it is a list of regions, in the order of the views.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Regions([Option<Region>; View::ALL.len()]);

impl Regions {
    /// Gives the view of `region` this region, and returns the region that it had before.
    fn put(&mut self, region: Region) -> Option<Region> {
        self.0.get_mut(region.view as usize)?.replace(region)
    }

    /// A place for each view of `views`, side by side in the order of the views. Each place has
    /// all rows of the grid and the same share of its columns, and covers no other place.
    fn side_by_side(views: LayoutViews) -> Self {
        let shown = View::ALL.iter().filter(|view| views.contains(**view));
        let count = shown.clone().count() as u8;
        let mut regions = Self::default();
        for (at, view) in (0..).zip(shown) {
            let (from, to) = (
                at * StoredLayout::COLUMNS / count,
                (at + 1) * StoredLayout::COLUMNS / count,
            );
            regions.put(Region {
                view: *view,
                at: [from + 1, 1, to - from, StoredLayout::ROWS],
                draws: Draws::default(),
            });
        }
        regions
    }

    /// True when each region is inside a grid of `columns` and `rows`, and no region covers a cell of another.
    fn fit(&self, columns: u8, rows: u8) -> bool {
        let places = || {
            self.0
                .iter()
                .flatten()
                .map(|region| region.at.map(u16::from))
        };
        let inside = |[column, row, wide, high]: [u16; 4]| {
            column >= 1
                && row >= 1
                && wide >= 1
                && high >= 1
                && column + wide - 1 <= columns.into()
                && row + high - 1 <= rows.into()
        };
        let apart =
            |[column, row, wide, high]: [u16; 4],
             [other_column, other_row, other_wide, other_high]: [u16; 4]| {
                column + wide <= other_column
                    || other_column + other_wide <= column
                    || row + high <= other_row
                    || other_row + other_high <= row
            };
        places().all(inside)
            && places()
                .enumerate()
                .all(|(at, place)| places().skip(at + 1).all(|other| apart(place, other)))
    }
}

impl Serialize for Regions {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.collect_seq(self.0.iter().flatten())
    }
}

impl<'de> Deserialize<'de> for Regions {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct List;
        impl<'de> serde::de::Visitor<'de> for List {
            type Value = Regions;

            fn expecting(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
                f.write_str("a list of regions")
            }

            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut list: A,
            ) -> Result<Regions, A::Error> {
                let mut regions = Regions::default();
                while let Some(region) = list.next_element::<Region>()? {
                    if region.view != View::Visualizer && region.draws != Draws::default() {
                        return Err(serde::de::Error::custom("only the Visualizer draws in 3D"));
                    }
                    if regions.put(region).is_some() {
                        return Err(serde::de::Error::custom("a view has one region"));
                    }
                }
                Ok(regions)
            }
        }
        d.deserialize_seq(List)
    }
}

/// A stored layout as a show file or a client holds it: with regions, or an old list of views (A 78).
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Stored {
    name: Text,
    columns: Option<u8>,
    rows: Option<u8>,
    regions: Option<Regions>,
    views: Option<LayoutViews>,
}

/// An error that says what a stored layout lacks.
struct Unfit(&'static str);

impl core::fmt::Display for Unfit {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str(self.0)
    }
}

impl TryFrom<Stored> for StoredLayout {
    type Error = Unfit;

    fn try_from(stored: Stored) -> Result<Self, Unfit> {
        let layout = match stored {
            Stored {
                name,
                columns: Some(columns),
                rows: Some(rows),
                regions: Some(regions),
                views: None,
            } => Self {
                name,
                columns,
                rows,
                regions,
            },
            Stored {
                name,
                columns: None,
                rows: None,
                regions: None,
                views: Some(views),
            } => Self {
                name,
                columns: Self::COLUMNS,
                rows: Self::ROWS,
                regions: Regions::side_by_side(views),
            },
            _ => {
                return Err(Unfit(
                    "a layout has columns, rows and regions, or a list of views",
                ));
            }
        };
        if !Self::COLUMNS_BETWEEN.contains(&layout.columns)
            || !Self::ROWS_BETWEEN.contains(&layout.rows)
        {
            Err(Unfit("a layout has 6 to 16 columns and 4 to 12 rows"))
        } else if layout.regions.fit(layout.columns, layout.rows) {
            Ok(layout)
        } else {
            Err(Unfit(
                "a region is inside the grid and covers no other region",
            ))
        }
    }
}

/// A layout that the operator stored (A 72, A 78): its name, its grid of columns and rows, and
/// one region for each view that it shows. A show file with a list of views, and no regions, in
/// a layout opens: the layout has 12 columns and 8 rows, and each view gets a region.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "Stored")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StoredLayout {
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    pub columns: u8,
    pub rows: u8,
    #[cfg_attr(
        feature = "ts",
        ts(
            type = "Array<{ view: View, at: [number, number, number, number], draws?: \"2D\" | \"3D\" }>"
        )
    )]
    pub regions: Regions,
}

impl StoredLayout {
    /// The most layouts of the operator that the desk stores.
    pub const MOST: usize = 16;

    /// The columns and the rows of a layout at first (A 78).
    pub const COLUMNS: u8 = 12;
    pub const ROWS: u8 = 8;

    /// The columns and the rows that a layout has at least and at most (A 79). A show file or
    /// a client with a layout outside them does not decode, also when the layout has no region.
    pub const COLUMNS_BETWEEN: core::ops::RangeInclusive<u8> = 6..=16;
    pub const ROWS_BETWEEN: core::ops::RangeInclusive<u8> = 4..=12;

    /// The names of the layouts that the desk builds in, in the order of their buttons (A 76).
    /// A stored layout with one of these names holds the regions that the operator stored in
    /// place for that layout (A 86). It is not one of the [`StoredLayout::MOST`] layouts.
    pub const BUILT_IN: [&'static str; 7] = [
        "Show",
        "Programmer",
        "Patch",
        "Outputs",
        "Stage",
        "Song",
        "Engine",
    ];

    /// The most stored layouts of all kinds: the layouts of the operator, and the layouts of
    /// the desk that the operator stored in place.
    pub const ROOM: usize = Self::MOST + Self::BUILT_IN.len();
}

/// A thing with a change that waits until the operator accepts or rejects it: the change can break the show,
/// or the real rig must follow it.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Changed {
    Fixture(u16),
    Group(alloc::string::String),
    ColourPalette(alloc::string::String),
    PositionPalette(alloc::string::String),
    CueStack(u32),
    Output(u32),
    Controller(u32),
}

/// What a control of the MIDI controller does after Learn (Q37).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum MappingAction {
    /// Shows this layout.
    Layout {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// Shows this page of Execute, counted from 1.
    Page {
        page: u16,
    },
    /// A press on the button of this cue stack.
    Stack {
        #[serde(alias = "look")] // its key in a show file
        stack: u16,
    },
    /// A press on what is in this cell of a page of Execute, counted from 1, also when the cell is
    /// empty now or has another button later.
    Cell {
        page: u16,
        cell: GridCell,
    },
    Blackout,
    TapTempo,
    /// Sets this level. A fader has only this, and a key or a pad has only the others.
    Level(#[cfg_attr(feature = "ts", ts(inline))] Level),
    Do(ButtonFunction),
    /// Nothing, also when the MIDI profile gives the control a function.
    Nothing,
}

/// What 1 press does, on a button of a page, on a control of a MIDI controller and in the window.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ButtonFunction {
    /// The next cue of the cue stack that started last, or had the last Go.
    Go,
    /// The cue before it.
    Back,
    /// Stops this cue stack.
    Stop,
    /// Stops all cue stacks, the song and each test.
    StopAll,
    /// Takes all values out of the programmer.
    Release,
    NextPage,
    PreviousPage,
    /// Plays or pauses the open song.
    Play,
    RecordLive,
    /// The song follows VirtualDJ, or not.
    Perform,
    /// Selects this group.
    Group {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
    },
}

impl ButtonFunction {
    /// This function after `change`: `None` when its group goes.
    pub fn after(self, change: NameChange) -> Option<Self> {
        if let Self::Group { group } = self {
            let group = change.group(group)?;
            return Some(Self::Group { group });
        }
        Some(self)
    }
}

impl MappingAction {
    /// The page that it names.
    pub const fn page(&mut self) -> Option<&mut u16> {
        match self {
            Self::Page { page } | Self::Cell { page, .. } => Some(page),
            Self::Layout { .. }
            | Self::Stack { .. }
            | Self::Blackout
            | Self::TapTempo
            | Self::Level(_)
            | Self::Do(_)
            | Self::Nothing => None,
        }
    }

    /// This function after `change`: `None` when its group or its group master goes.
    pub fn after(self, change: NameChange) -> Option<Self> {
        if let Self::Do(function) = self {
            return function.after(change).map(Self::Do);
        }
        if let Self::Level(Level::GroupMaster { group }) = self {
            let group = change.group_master(group)?;
            return Some(Self::Level(Level::GroupMaster { group }));
        }
        Some(self)
    }

    /// Whether `command` can take away what this function names, or give it another name or
    /// number. Then Learn waits for nothing. Undo and Redo can do each of them.
    pub fn is_lost_by(self, command: &Command) -> bool {
        match self {
            Self::Blackout | Self::TapTempo | Self::Level(Level::GrandMaster) | Self::Nothing => {
                false
            }
            Self::Do(ButtonFunction::Group { group }) => {
                matches!(
                    command,
                    Command::RenameGroup { from: gone, .. } | Command::RemoveGroup { name: gone }
                        if *gone == group
                ) || matches!(command, Command::Undo | Command::Redo)
            }
            Self::Do(_) => false,
            Self::Layout { name } => {
                matches!(
                    *command,
                    Command::RenameLayout { from: gone, .. } | Command::RemoveLayout { name: gone }
                        if gone == name
                ) || matches!(command, Command::Undo | Command::Redo)
            }
            // the pages after a page that goes move up
            Self::Page { .. } | Self::Cell { .. } => {
                matches!(
                    command,
                    Command::Undo | Command::Redo | Command::RemovePage { .. }
                )
            }
            Self::Stack { stack } | Self::Level(Level::Stack { stack }) => {
                matches!(*command, Command::RemoveStack { stack: gone } if gone == stack)
                    || matches!(command, Command::Undo | Command::Redo)
            }
            Self::Level(Level::GroupMaster { group }) => {
                matches!(
                    *command,
                    Command::RenameGroup { from: gone, .. }
                    | Command::RemoveGroup { name: gone }
                    | Command::RemoveGroupMaster { group: gone }
                        if gone == group
                ) || matches!(command, Command::Undo | Command::Redo)
            }
        }
    }
}

/// A level that a fader of the MIDI controller sets, from 0 to 255.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Level {
    /// Of this cue stack.
    Stack {
        #[serde(alias = "look")] // its key in a show file
        stack: u16,
    },
    /// The group master of this group.
    GroupMaster {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
    },
    GrandMaster,
}

/// The LED of a mapping while its function is off.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ReadyLed {
    Off,
    /// As `Bright` on a key.
    Dim,
    Bright,
}

/// The LED of a mapping while its function is on.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum RunningLed {
    Bright,
    /// On the beat on a pad. A key blinks with the clock of the controller.
    Blink,
}

/// A control of a MIDI controller, and what the operator gave it with Learn (Q37). It has one
/// mapping without Shift and one with Shift. Without `press`, `ready` or `running` the MIDI
/// profile decides, and without `colour` the function.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Mapping {
    /// The id of the controller in the show.
    pub input: u32,
    /// The name of the control in the MIDI profile of the controller.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub control: Text,
    pub shift: bool,
    pub action: MappingAction,
    /// Only `Stack` and `Blackout` use it.
    pub press: Option<Press>,
    pub colour: Option<Rgb>,
    pub ready: Option<ReadyLed>,
    pub running: Option<RunningLed>,
}

/// One setting of a mapping, as the hand changes it. With none the MIDI profile decides, or the
/// function for the colour.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum MappingChange {
    Press(Option<Press>),
    Colour(Option<Rgb>),
    Ready(Option<ReadyLed>),
    Running(Option<RunningLed>),
}

impl Mapping {
    /// The mapping with `change`.
    pub fn with(self, change: MappingChange) -> Self {
        match change {
            MappingChange::Press(press) => Self { press, ..self },
            MappingChange::Colour(colour) => Self { colour, ..self },
            MappingChange::Ready(ready) => Self { ready, ..self },
            MappingChange::Running(running) => Self { running, ..self },
        }
    }

    /// Whether this is the mapping of `control` of the controller `input`, with Shift or without.
    pub fn is_of(&self, input: u32, control: &Text, shift: bool) -> bool {
        self.input == input && self.control == *control && self.shift == shift
    }
}

/// The order of a cue stack with chase timing (Q19, A 52): Loop plays Cue 1 to the last cue
/// again and again, One time plays them once and then stops, Ping-pong plays them to the
/// last cue and back, and Random plays a random cue that is not the cue before it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ChaseOrder {
    #[default]
    Loop,
    OneTime,
    PingPong,
    Random,
}

/// The order of a saved cue stack (A 52). A pair `{stack, order}` on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StackChaseOrder {
    #[serde(alias = "look")] // its key in a show file
    pub stack: u16,
    pub order: ChaseOrder,
}

/// The Speed of a saved cue stack (STACK-SPEED, Q30, A 132). A pair `{stack, speed}` on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StackSpeed {
    #[serde(alias = "look")] // its key in a show file
    pub stack: u16,
    pub speed: Speed,
}

/// The unit of the Fade in and the Hold of each cue of a cue stack (CHASE-BEATS, Q17): seconds,
/// or beats of the desk.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum TimeUnit {
    #[default]
    Seconds,
    Beats,
}

/// The Time unit of a saved cue stack (CHASE-BEATS). A pair `{stack, unit}` on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StackTimeUnit {
    #[serde(alias = "look")] // its key in a show file
    pub stack: u16,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub unit: TimeUnit,
}

/// The colour of a saved cue stack that has one (STACK-COLOUR, A 242). `set` says that the
/// operator chose it: else it comes from Cue 1. `{stack, colour, set}` on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StackColour {
    #[serde(alias = "look")] // its key in a show file
    pub stack: u16,
    pub colour: Rgb,
    pub set: bool,
}

/// One cue of a cue stack. A cue stack has one row for each cue, one after the other in the
/// order of its cues, Cue 1 first: each row has the number and the name of the cue stack.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SavedCue {
    #[serde(alias = "look")] // its key in a show file
    pub stack: u16,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    pub cue: Cue,
    /// The groups that it has values or FX for, by their ids. 0 is All. A picture has them, and a file does not.
    #[serde(default, skip_deserializing)]
    pub groups: alloc::vec::Vec<u32>,
}

// Commands read a one-based output number. Replies write it with the same numbering.
impl Serialize for OutputNumber {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        (self.slot() + 1).serialize(serializer)
    }
}

/// A light's held parts, as the picture shows them: its number, counted from 1, and each
/// part's value, `None` where nothing holds it. The front builds it from its grabs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct HeldLight {
    pub light: u32,
    pub intensity: Option<u16>,
    pub colour: Option<crate::Rgb>,
    pub position: Option<crate::Position>,
    /// Whether something holds each gobo wheel of it, wheel 1 first. The frame has the values.
    pub gobos: [bool; crate::Wheel::COUNT],
    /// What it holds of each control.
    #[serde(skip_serializing_if = "Controls::is_empty")]
    #[cfg_attr(
        feature = "ts",
        ts(
            optional,
            type = "Record<number, number | \"Off\" | { Step: number } | { In: { step: number, amount: number } }>"
        )
    )]
    pub controls: Controls,
}
