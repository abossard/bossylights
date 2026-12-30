//! The values of the controls that the configuration of the engine names (ALL-FADERS). Each line of
//! the configuration has a number, and a value goes by this number: a value whose line is gone keeps
//! its place. What a line moves on a fixture is a matter of the Rig.
//!
//! | Setting | On the channel |
//! |---|---|
//! | `Off` | the range that means off |
//! | an amount | 0 is the low end of the band, and full its high end |
//! | a step | the step with this number, from 1 |
//! | an amount in a step | the amount in the values of this step, for example a pulse at 50% |

use crate::{Property, Real, Value};
use core::fmt;
use core::num::NonZeroU8;
use serde::de::value::MapAccessDeserializer;
use serde::de::{Error, IntoDeserializer, MapAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// The number of a line of the configuration, from 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "u8", into = "u8")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Control(pub(crate) u8);

impl Control {
    /// The most lines of the configuration.
    pub const COUNT: usize = 32;

    /// The line of the zoom, which had a type of its own in an old show.
    pub(crate) const ZOOM: Self = Self(18);

    /// The line `number`, or `None` for a number that no line can have.
    pub const fn new(number: u8) -> Option<Self> {
        if number >= 1 && number as usize <= Self::COUNT {
            Some(Self(number))
        } else {
            None
        }
    }

    /// Its place among the controls, number 1 at 0.
    pub const fn index(self) -> usize {
        self.0 as usize - 1
    }

    pub const fn number(self) -> u8 {
        self.0
    }

    const fn bit(self) -> u32 {
        1 << self.index()
    }
}

impl TryFrom<u8> for Control {
    type Error = &'static str;

    fn try_from(number: u8) -> Result<Self, Self::Error> {
        Self::new(number).ok_or("a control is a number from 1 to 32")
    }
}

impl From<Control> for u8 {
    fn from(control: Control) -> Self {
        control.0
    }
}

/// What a control is set to.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Setting {
    Off,
    /// 0 to 65 535 is 0 to 1.
    Amount(u16),
    /// A step of the control, from 1.
    Step(#[cfg_attr(feature = "ts", ts(type = "number"))] NonZeroU8),
    /// The step `step` of the control, from 1, at the amount 0 to 255.
    In {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        step: NonZeroU8,
        amount: u8,
    },
}

impl Setting {
    /// How much it is. `None` for a choice.
    pub const fn amount(self) -> Option<u16> {
        match self {
            Self::Amount(amount) => Some(amount),
            Self::In { amount, .. } => Some(u16::from_be_bytes([amount; 2])),
            Self::Off | Self::Step(_) => None,
        }
    }
}

/// One control and what it is set to.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ControlValue {
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub control: Control,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub setting: Setting,
}

/// Some of the controls.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ControlSet(u32);

impl ControlSet {
    pub const NONE: Self = Self(0);

    #[must_use]
    pub const fn with(self, control: Control) -> Self {
        Self(self.0 | control.bit())
    }

    pub const fn has(self, control: Control) -> bool {
        self.0 & control.bit() != 0
    }

    pub const fn is_empty(self) -> bool {
        self.0 == 0
    }

    /// Whether each of these is in `others` too.
    pub const fn is_in(self, others: Self) -> bool {
        self.0 & !others.0 == 0
    }

    /// Those that are in `others` too.
    #[must_use]
    pub const fn and(self, others: Self) -> Self {
        Self(self.0 & others.0)
    }

    /// These and `others`.
    #[must_use]
    pub const fn or(self, others: Self) -> Self {
        Self(self.0 | others.0)
    }

    /// By number, lowest first.
    pub fn iter(self) -> impl Iterator<Item = Control> + Clone {
        (1..=Control::COUNT as u8)
            .filter_map(Control::new)
            .filter(move |control| self.has(*control))
    }
}

impl FromIterator<Control> for ControlSet {
    fn from_iter<T: IntoIterator<Item = Control>>(controls: T) -> Self {
        controls.into_iter().fold(Self::NONE, Self::with)
    }
}

/// What each control is set to, `None` where nothing sets it. It has the values of the controls for a
/// light, a cue and a palette. Packed, because a cue has many. In text it is a map by number, with
/// each amount in percent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Controls {
    held: ControlSet,
    /// Those with a choice: their word is 0 for Off, else the number of the step. With an amount in the
    /// step, the high byte is the number and the low byte the amount.
    choices: ControlSet,
    words: [u16; Control::COUNT],
}

impl Default for Controls {
    fn default() -> Self {
        Self::NONE
    }
}

impl Controls {
    pub const NONE: Self = Self {
        held: ControlSet::NONE,
        choices: ControlSet::NONE,
        words: [0; Control::COUNT],
    };

    pub const fn is_empty(&self) -> bool {
        self.held.is_empty()
    }

    /// The controls that have a value.
    pub const fn held(&self) -> ControlSet {
        self.held
    }

    pub const fn has(&self, control: Control) -> bool {
        self.held.has(control)
    }

    pub fn get(&self, control: Control) -> Option<Setting> {
        let word = *self.words.get(control.index())?;
        self.has(control).then(|| {
            if !self.choices.has(control) {
                return Setting::Amount(word);
            }
            match word.to_be_bytes().map(NonZeroU8::new) {
                [Some(step), amount] => Setting::In {
                    step,
                    amount: amount.map_or(0, NonZeroU8::get),
                },
                [None, Some(step)] => Setting::Step(step),
                [None, None] => Setting::Off,
            }
        })
    }

    pub fn set(&mut self, control: Control, setting: Option<Setting>) {
        let word = match setting {
            Some(Setting::Amount(word)) => word,
            Some(Setting::Step(step)) => u16::from(step.get()),
            Some(Setting::In { step, amount }) => u16::from_be_bytes([step.get(), amount]),
            Some(Setting::Off) | None => 0,
        };
        let choice = setting.is_some_and(|setting| !matches!(setting, Setting::Amount(_)));
        let put = |set: &mut ControlSet, on: bool| {
            *set = ControlSet(set.0 & !control.bit() | if on { control.bit() } else { 0 });
        };
        put(&mut self.held, setting.is_some());
        put(&mut self.choices, choice);
        if let Some(place) = self.words.get_mut(control.index()) {
            *place = word;
        }
    }

    /// The values of the controls `of` alone.
    #[must_use]
    pub fn only(&self, of: ControlSet) -> Self {
        let mut only = Self::NONE;
        for control in self.held.and(of).iter() {
            only.set(control, self.get(control));
        }
        only
    }

    /// These values without those of the controls `of`.
    #[must_use]
    pub fn without(&self, of: ControlSet) -> Self {
        self.only(ControlSet(!of.0))
    }

    /// These values with each value of `over` on top.
    #[must_use]
    pub fn with(mut self, over: &Self) -> Self {
        for control in over.held.iter() {
            self.set(control, over.get(control));
        }
        self
    }

    /// Each value, as a grab holds it, by number.
    pub fn values(&self) -> impl Iterator<Item = Value> + '_ {
        self.held.iter().filter_map(|control| {
            let setting = self.get(control)?;
            Some(Value::Control(ControlValue { control, setting }))
        })
    }

    /// Each control that has a value.
    pub fn properties(&self) -> impl Iterator<Item = Property> + Clone {
        self.held.iter().map(Property::Control)
    }
}

/// A setting as text has it: an amount in percent. An amount in a step is as the message has it.
struct Said(Setting);

impl Serialize for Said {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        match self.0 {
            Setting::Amount(word) => Real::of(word, 100)
                .ok_or_else(|| serde::ser::Error::custom("each word is a percent"))?
                .serialize(s),
            Setting::Off => s.serialize_str("Off"),
            Setting::Step(_) | Setting::In { .. } => self.0.serialize(s),
        }
    }
}

impl<'de> Deserialize<'de> for Said {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Read;

        impl<'de> Visitor<'de> for Read {
            type Value = Said;

            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("a percent, Off, a step or an amount in a step")
            }

            fn visit_f64<E: Error>(self, percent: f64) -> Result<Said, E> {
                let percent = Real::deserialize(percent.into_deserializer())?;
                let word = percent.word(100);
                let word = word.ok_or_else(|| E::custom("more than 100 percent"))?;
                Ok(Said(Setting::Amount(word)))
            }

            fn visit_u64<E: Error>(self, percent: u64) -> Result<Said, E> {
                let percent = u32::try_from(percent).map_err(E::custom)?;
                self.visit_f64(f64::from(percent))
            }

            fn visit_str<E: Error>(self, choice: &str) -> Result<Said, E> {
                match choice {
                    "Off" => Ok(Said(Setting::Off)),
                    _ => Err(E::unknown_variant(choice, &["Off"])),
                }
            }

            fn visit_map<A: MapAccess<'de>>(self, map: A) -> Result<Said, A::Error> {
                Setting::deserialize(MapAccessDeserializer::new(map)).and_then(|setting| {
                    match setting {
                        Setting::Step(_) | Setting::In { .. } => Ok(Said(setting)),
                        // an amount in text is a percent, and never the word of a message
                        Setting::Amount(_) | Setting::Off => {
                            Err(A::Error::unknown_variant("Amount", &["Step", "In"]))
                        }
                    }
                })
            }
        }

        d.deserialize_any(Read)
    }
}

impl Serialize for Controls {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.collect_map(
            (self.held.iter()).filter_map(|control| Some((control, Said(self.get(control)?)))),
        )
    }
}

impl<'de> Deserialize<'de> for Controls {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct ByNumber;

        impl<'de> Visitor<'de> for ByNumber {
            type Value = Controls;

            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("the values of the controls by number")
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Controls, A::Error> {
                let mut controls = Controls::NONE;
                while let Some((control, Said(setting))) = map.next_entry::<Control, Said>()? {
                    controls.set(control, Some(setting));
                }
                Ok(controls)
            }
        }

        d.deserialize_map(ByNumber)
    }
}
