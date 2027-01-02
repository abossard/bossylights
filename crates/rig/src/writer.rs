//! How a light's value lands on its channels inside the Rig: what each channel takes from
//! the value and how. `compile` makes these per mode at an address; [`crate::LightFields`]
//! turns them into the words a light offers per field. Nothing here knows a fixture, a
//! mode, a maker or a colour model: only the values of a light and arithmetic on them.
//!
//! | A light | 16 bits, 0 to 65 535 is 0 to 1, or not held |
//! |---|---|
//! | intensity | how bright |
//! | red, green, blue | its colour, one part |
//! | pan, tilt | its position, one part |
//!
//! A colour on a wheel and a gobo are choices, not amounts: a [`Writer::Picks`] shows the
//! byte of one slot, never one between two slots. A gobo shows the slot the light holds.
//! A colour shows the slot of the nearest colour of the wheel (Q13, A 20), and a saturated
//! colour never the open one.

use alloc::sync::Arc;
use core::time::Duration;
use engine_core::{Channel, Gobo, Light, LightNumber, Property, Rgb};

/// One channel, or a coarse and fine pair, and what goes there each frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Writer {
    /// The same byte every frame: a shutter held open, the default of a channel no
    /// light writes.
    Fixed { at: Channel, value: u8 },
    /// A value taken from a light, or `unheld` when nothing holds the part it takes: the
    /// default of its channel from the definition, the coarse byte high.
    Takes {
        light: LightNumber,
        take: Take,
        at: Place,
        unheld: u16,
    },
    /// A channel of slots, a wheel: the value of the slot that [`pick`] gives from the
    /// `slots` slot writers right after it, else `unheld`, the default of its channel. A
    /// change of choice cuts to the new slot.
    Picks {
        light: LightNumber,
        at: Channel,
        slots: u8,
        unheld: u8,
    },
    /// One slot of the [`Writer::Picks`] before it: its channel shows `value` while
    /// `colour` is the nearest colour of the wheel to the colour of the light. Writes
    /// nothing of its own.
    ColourSlot { colour: Rgb, value: u8 },
    /// One slot of the [`Writer::Picks`] before it: its channel shows `value` while the
    /// light holds `gobo` on its wheel. Writes nothing of its own.
    GoboSlot { gobo: Gobo, value: u8 },
}

/// The byte that a wheel of `slots` shows for `light`. A gobo: the slot that the light
/// holds. A colour: the slot whose colour has the smallest distance in red, green and
/// blue to the colour of the light, the first of equal ones (A 20). A colour with a part
/// under half of its largest one is saturated: it takes open or white only on a wheel with
/// no colour. `None` when the light holds no choice that a slot shows.
pub fn pick(slots: &[Writer], light: &Light) -> Option<u8> {
    let nearest = light.colour.and_then(|held| {
        let saturated = held.shared() < held.red.max(held.green).max(held.blue) / 2;
        slots
            .iter()
            .filter_map(|slot| match *slot {
                Writer::ColourSlot { colour, value } => {
                    let open_for_saturated = saturated && colour.shared() == u16::MAX;
                    Some(((open_for_saturated, distance(colour, held)), value))
                }
                Writer::Fixed { .. }
                | Writer::Takes { .. }
                | Writer::Picks { .. }
                | Writer::GoboSlot { .. } => None,
            })
            .min_by_key(|&(rank, _)| rank)
            .map(|(_, value)| value)
    });
    nearest.or_else(|| {
        slots.iter().find_map(|slot| match *slot {
            Writer::GoboSlot { gobo, value } => {
                (light.gobo(gobo.wheel) == Some(gobo.slot)).then_some(value)
            }
            Writer::Fixed { .. }
            | Writer::Takes { .. }
            | Writer::Picks { .. }
            | Writer::ColourSlot { .. } => None,
        })
    })
}

/// How far the colour `held` is from the colour of a slot.
fn distance(slot: Rgb, held: Rgb) -> u64 {
    let part = |a: u16, b: u16| u64::from(a.abs_diff(b)).pow(2);
    part(slot.red, held.red) + part(slot.green, held.green) + part(slot.blue, held.blue)
}

/// A colour wheel that an FX turns, on a light that mixes no colour. It shows the slot that
/// [`pick`] gives for the colour of the FX at full brightness: the brightness goes to the dimmer.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WheelTake(Arc<[Writer]>);

/// Where an FX has a colour wheel.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Turned {
    slot: u8,
    /// The time of the last turn.
    since: Duration,
    /// The last time that the FX asked for a turn too soon.
    refused: Option<Duration>,
}

impl WheelTake {
    /// A colour below this brightness is dark and does not turn the wheel: 1 part in 8.
    const DARK: u16 = u16::MAX / 8;
    /// The shortest time between 2 turns: at most 2 turns each second.
    const REST: Duration = Duration::from_millis(500);

    pub(crate) fn new(slots: &[Writer]) -> Self {
        Self(slots.into())
    }

    /// Where the wheel is at `now` for the colour `colour`, after `held`. It turns only when
    /// another slot is clearly nearer, and at most 2 times each second. `None` while no colour
    /// turned it.
    pub fn turn(&self, colour: Rgb, now: Duration, held: Option<Turned>) -> Option<Turned> {
        let brightest = colour.red.max(colour.green).max(colour.blue);
        if brightest < Self::DARK {
            return held;
        }
        let full = |part: u16| {
            let full = u32::from(part) * u32::from(u16::MAX) / u32::from(brightest);
            u16::try_from(full).unwrap_or(u16::MAX)
        };
        let colour = Rgb {
            red: full(colour.red),
            green: full(colour.green),
            blue: full(colour.blue),
        };
        let light = Light {
            colour: Some(colour),
            ..Light::DARK
        };
        let Some(slot) = pick(&self.0, &light) else {
            return held;
        };
        let turned = Turned {
            slot,
            since: now,
            refused: None,
        };
        let Some(held) = held else {
            return Some(turned);
        };
        let far = |slot| {
            self.0.iter().find_map(|own| match *own {
                Writer::ColourSlot { colour: own, value } if value == slot => {
                    Some(distance(own, colour))
                }
                Writer::Fixed { .. }
                | Writer::Takes { .. }
                | Writer::Picks { .. }
                | Writer::ColourSlot { .. }
                | Writer::GoboSlot { .. } => None,
            })
        };
        // clearly nearer: at least a fifth less far, in the square of the distance
        let nearer = far(slot)
            .zip(far(held.slot))
            .is_some_and(|(new, old)| new * 5 < old * 4);
        if held.slot == slot || !nearer {
            Some(held)
        } else if now.saturating_sub(held.since) < Self::REST {
            Some(Turned {
                refused: Some(now),
                ..held
            })
        } else {
            Some(Turned {
                refused: held.refused,
                ..turned
            })
        }
    }
}

impl Turned {
    /// The word of the slot.
    pub fn word(self) -> u16 {
        u16::from(self.slot) << 8
    }

    /// Whether the FX asks for more turns than the wheel makes: it asked too soon in the last
    /// 2 seconds.
    pub fn is_behind(self, now: Duration) -> bool {
        let lately = Duration::from_secs(2);
        self.refused
            .is_some_and(|at| now.saturating_sub(at) < lately)
    }
}

impl Writer {
    /// The property a slot writer picks by: the colour or the gobo of its wheel. `None`
    /// for any other.
    pub fn picks(&self) -> Option<Property> {
        match *self {
            Self::ColourSlot { .. } => Some(Property::Colour),
            Self::GoboSlot { gobo, .. } => Some(Property::Gobo(gobo.wheel)),
            Self::Fixed { .. } | Self::Takes { .. } | Self::Picks { .. } => None,
        }
    }
}

/// Where a value of 16 bits goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Place {
    /// Its high byte only.
    Byte(Channel),
    /// The high byte to `coarse`, the low byte to `fine`.
    Pair { coarse: Channel, fine: Channel },
}

/// What a writer takes from its light, and how: the part `of` the light, less `less`,
/// then scaled, then turned, then laid over the bytes it travels.
///
/// | Channel | Take |
/// |---|---|
/// | a dimmer | intensity, falling when the channel runs the other way, over the range it travels. None is the dark end of the run; where that is not the channel's dark (a Closed range beside it), Blackout still goes to dark |
/// | a shutter that is the intensity | intensity, from closed to open and nothing between |
/// | white, amber or UV that no colour sets and no dimmer carries | intensity |
/// | red a dimmer carries (its own, or a shared one) | red |
/// | red no dimmer carries | red, times intensity |
/// | red beside white | red, less shared |
/// | white | shared: the part red, green and blue all have |
/// | cyan | red, falling: full less red |
/// | pan, tilt | pan, tilt, falling when the channel runs the other way, over the range it travels |
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Take {
    pub of: Part,
    pub less: Less,
    pub scale: Scale,
    pub sense: Sense,
    pub travel: Travel,
}

impl Take {
    /// Intensity as it is: a dimmer.
    pub const INTENSITY: Self = Self {
        of: Part::Intensity,
        less: Less::Nothing,
        scale: Scale::Whole,
        sense: Sense::Rising,
        travel: Travel::FULL,
    };

    /// The value of this take for `light`, 16 bits. `None` when nothing holds the part it
    /// takes. Intensity not held scales as 0.
    pub fn value(self, light: &Light) -> Option<u16> {
        let part = self.of.value_in(light)?;
        let shared = light.colour.map_or(0, Rgb::shared);
        let less = match self.less {
            Less::Nothing => part,
            Less::Shared => part.saturating_sub(shared),
        };
        let scaled = match self.scale {
            Scale::Whole | Scale::Opens => less,
            Scale::ByIntensity => times(less, light.intensity.unwrap_or(0)),
        };
        Some(self.laid(scaled))
    }

    /// `part`, 16 bits, as it goes out on the channel: turned when the channel runs the
    /// other way, then laid over the bytes it travels.
    pub fn laid(self, part: u16) -> u16 {
        let part = match self.scale {
            Scale::Opens if part > 0 => u16::MAX,
            Scale::Opens | Scale::Whole | Scale::ByIntensity => part,
        };
        let turned = match self.sense {
            Sense::Rising => part,
            Sense::Falling => u16::MAX - part,
        };
        self.travel.over(turned)
    }
}

/// The high bytes a value travels over, both included: a zoom of 0 to 244 leaves 245 to
/// 255 to what is not zoom.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Travel {
    pub low: u8,
    pub high: u8,
}

impl Travel {
    /// Every byte.
    pub const FULL: Self = Self {
        low: 0,
        high: u8::MAX,
    };

    /// `value`, 0 to full, laid over the travel: 0 is `low` 00, full is `high` ff.
    pub(crate) fn over(self, value: u16) -> u16 {
        let low = u32::from(self.low) << 8;
        let span = (u32::from(self.high) << 8 | 0xff).saturating_sub(low);
        let laid = low + (u32::from(value) * span + u32::from(u16::MAX / 2)) / u32::from(u16::MAX);
        u16::try_from(laid).unwrap_or(u16::MAX)
    }
}

/// A part of a light.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part {
    Intensity,
    Red,
    Green,
    Blue,
    /// The smallest of red, green and blue: the part all three have.
    Shared,
    Pan,
    Tilt,
}

impl Part {
    /// The property of a light that has this part.
    pub const fn property(self) -> Property {
        match self {
            Self::Intensity => Property::Intensity,
            Self::Red | Self::Green | Self::Blue | Self::Shared => Property::Colour,
            Self::Pan | Self::Tilt => Property::Position,
        }
    }

    /// The value of this part in `light`. `None` when it holds no value of the property.
    pub fn value_in(self, light: &Light) -> Option<u16> {
        match self {
            Self::Intensity => light.intensity,
            Self::Red => light.colour.map(|c| c.red),
            Self::Green => light.colour.map(|c| c.green),
            Self::Blue => light.colour.map(|c| c.blue),
            Self::Shared => light.colour.map(Rgb::shared),
            Self::Pan => light.position.map(|p| p.pan),
            Self::Tilt => light.position.map(|p| p.tilt),
        }
    }
}

/// What is taken off the part.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Less {
    Nothing,
    /// The part red, green and blue all have, which another channel shows.
    Shared,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scale {
    Whole,
    /// Times the light's intensity: no dimmer carries the light.
    ByIntensity,
    /// All or nothing: any of the part opens the shutter, none closes it.
    Opens,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sense {
    /// More of the part, a higher value.
    Rising,
    /// More of the part, a lower value: full less the value.
    Falling,
}

/// `a` times `b`, both 0 to 1 in 16 bits, rounded to the nearest.
pub(crate) fn times(a: u16, b: u16) -> u16 {
    let product = u32::from(a) * u32::from(b) + u32::from(u16::MAX / 2);
    u16::try_from(product / u32::from(u16::MAX)).unwrap_or(u16::MAX)
}
