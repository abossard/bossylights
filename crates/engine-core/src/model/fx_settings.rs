//! The settings of an FX script that the operator changed (SCRIPT-FX), kept in place so that a cue
//! needs no heap.

use core::fmt;
use serde::de::{DeserializeSeed, Deserializer, Error, MapAccess, Visitor};
use serde::{Deserialize, Serialize, Serializer};

/// The values that the operator gave the settings of a script, by the names that the script has for
/// them. A setting that he did not change is not here. In JSON it is an object of texts.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct FxSettings {
    len: u16,
    /// Each name and each value, with [`END`] after it. The bytes after `len` are 0.
    bytes: [u8; FxSettings::MOST],
}

/// The end of a name and of a value, so no name and no value has this character.
const END: char = '\0';

impl FxSettings {
    /// More than all settings of each shipped script need, which is 741 at most.
    pub const MOST: usize = 1022;

    pub fn iter(&self) -> impl Iterator<Item = (&str, &str)> {
        let held = self.bytes.get(..usize::from(self.len)).unwrap_or_default();
        // made from texts: always UTF-8
        let mut texts = core::str::from_utf8(held)
            .unwrap_or_default()
            .split_terminator(END);
        core::iter::from_fn(move || Some((texts.next()?, texts.next()?)))
    }

    pub fn get(&self, name: &str) -> Option<&str> {
        self.iter()
            .find(|(own, _)| *own == name)
            .map(|(_, value)| value)
    }

    /// These settings with the value `value` for the setting `name`. `None` when they have no room,
    /// or when a text has a character that a setting cannot have.
    pub fn with(&self, name: &str, value: &str) -> Option<Self> {
        (self.iter().filter(|(own, _)| *own != name))
            .chain([(name, value)])
            .try_fold(Self::default(), |all, (name, value)| {
                all.ending(name)?.ending(value)
            })
    }

    /// These settings with `text` and its end after them. `None` when they have no room, or when
    /// `text` has a character that a setting cannot have.
    fn ending(mut self, text: &str) -> Option<Self> {
        let start = usize::from(self.len);
        let end = start.checked_add(text.len())?;
        // the byte after the text stays 0, which is its end
        self.bytes.get(end)?;
        let room = self.bytes.get_mut(start..end)?;
        room.copy_from_slice(text.as_bytes());
        self.len = u16::try_from(end + 1).ok()?;
        (!text.contains(END)).then_some(self)
    }
}

impl Default for FxSettings {
    /// No setting has another value than the script gives it.
    fn default() -> Self {
        Self {
            len: 0,
            bytes: [0; Self::MOST],
        }
    }
}

impl fmt::Debug for FxSettings {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_map().entries(self.iter()).finish()
    }
}

impl Serialize for FxSettings {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_map(self.iter())
    }
}

impl<'de> Deserialize<'de> for FxSettings {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct All;
        impl<'de> Visitor<'de> for All {
            type Value = FxSettings;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                write!(f, "settings of at most {} bytes", FxSettings::MOST)
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<FxSettings, A::Error> {
                let mut all = FxSettings::default();
                while let Some(named) = map.next_key_seed(Ending(all))? {
                    all = map.next_value_seed(Ending(named))?;
                }
                Ok(all)
            }
        }
        deserializer.deserialize_map(All)
    }
}

/// Reads one text behind the settings that it has.
struct Ending(FxSettings);

impl<'de> DeserializeSeed<'de> for Ending {
    type Value = FxSettings;
    fn deserialize<D: Deserializer<'de>>(self, deserializer: D) -> Result<FxSettings, D::Error> {
        deserializer.deserialize_str(self)
    }
}

impl Visitor<'_> for Ending {
    type Value = FxSettings;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "settings of at most {} bytes", FxSettings::MOST)
    }
    fn visit_str<E: Error>(self, text: &str) -> Result<FxSettings, E> {
        (self.0.ending(text)).ok_or_else(|| E::invalid_length(text.len(), &self))
    }
}
