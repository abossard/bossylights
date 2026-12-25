//! A text a client sends: a search, a maker, a model, a name. The library's answers are
//! in `crates/wire`.

use crate::Refusal;
use core::fmt;
use serde::de::{Deserializer, Error, Visitor};
use serde::{Deserialize, Serialize};

/// A text a client sends: a search, a maker, a model. At most [`Text::MOST`] bytes of
/// UTF-8, kept in place so a request needs no heap.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Text {
    len: u8,
    bytes: [u8; Text::MOST],
}

impl Text {
    /// Longer than any maker, model or mode name of the QLC+ library (66 at most).
    pub const MOST: usize = 128;

    /// `None` when `text` is longer than [`Text::MOST`] bytes.
    pub fn new(text: &str) -> Option<Self> {
        let mut bytes = [0; Self::MOST];
        bytes
            .get_mut(..text.len())?
            .copy_from_slice(text.as_bytes());
        Some(Self {
            len: u8::try_from(text.len()).ok()?,
            bytes,
        })
    }

    /// The start of `text` that has room, cut at a character.
    pub fn cut(text: &str) -> Self {
        let (start, _) = text.split_at(text.floor_char_boundary(Self::MOST));
        Self::new(start).unwrap_or_default() // the start has room
    }

    /// The text with no spaces at its ends, as each name that a hand gives.
    #[must_use]
    pub fn trimmed(self) -> Self {
        Self::cut(self.as_str().trim())
    }

    /// The text as a name that a hand gives a thing: [`Self::trimmed`], and `none` when it is empty.
    pub fn given(self, none: Refusal) -> Result<Self, Refusal> {
        let name = self.trimmed();
        if name.len == 0 { Err(none) } else { Ok(name) }
    }

    pub fn as_str(&self) -> &str {
        let bytes = self.bytes.get(..usize::from(self.len)).unwrap_or_default();
        core::str::from_utf8(bytes).unwrap_or_default() // made from a `&str`: always UTF-8
    }
}

impl Default for Text {
    /// The empty text.
    fn default() -> Self {
        Self {
            len: 0,
            bytes: [0; Self::MOST],
        }
    }
}

impl fmt::Debug for Text {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Debug::fmt(self.as_str(), f)
    }
}

impl Serialize for Text {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for Text {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Short;
        impl Visitor<'_> for Short {
            type Value = Text;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                write!(f, "a string of at most {} bytes", Text::MOST)
            }
            fn visit_str<E: Error>(self, text: &str) -> Result<Text, E> {
                Text::new(text).ok_or_else(|| E::invalid_length(text.len(), &self))
            }
        }
        deserializer.deserialize_str(Short)
    }
}
