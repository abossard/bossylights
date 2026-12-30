//! The list of output kinds a client can ask for: data, and the default rate of each kind.
//! Nothing in the engine acts on a kind: `crates/outputs` opens it and knows its bytes. A
//! new kind is a new row here and its code there.

use crate::{Rate, Serial};
use core::fmt;
use core::net::SocketAddrV4;
use core::num::NonZeroU8;
use serde::de::{Deserializer, Error, Visitor};
use serde::{Deserialize, Serialize};

/// What kind of output, and where it sends.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum OutputKind {
    /// DDP over UDP, as WLED takes it. `address` is `"192.168.1.50:4048"`.
    Ddp {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        address: SocketAddrV4,
        /// Whole pixels only: RGB sends 510 of a universe's 512 channels, RGBW all 512.
        color: Color,
    },
    /// Art-Net over UDP: each universe as a packet of 512 channels. `address` is `"192.168.1.60:6454"`.
    ArtNet {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        address: SocketAddrV4,
        /// The Art-Net universe of the lowest universe of the output, 0 to 32767. The others follow it.
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        first: ArtNetUniverse,
    },
    /// An ENTTEC DMX USB Pro, found by its USB identity. One universe, 512 channels.
    DmxUsbPro { adapter: Adapter },
}

impl OutputKind {
    /// The rate when a command names none: 60 for DDP, 44 for the kinds that end in DMX.
    pub const fn default_rate(self) -> Rate {
        match self {
            Self::Ddp { .. } => Rate::Sixty,
            Self::ArtNet { .. } | Self::DmxUsbPro { .. } => Rate::FortyFour,
        }
    }

    /// Whether both send to one device. The pixels of a DDP device do not count. An Art-Net address can
    /// have several nodes, so there the first universe counts.
    pub fn same_device(self, other: Self) -> bool {
        match (self, other) {
            (Self::Ddp { address: a, .. }, Self::Ddp { address: b, .. }) => a == b,
            (Self::ArtNet { .. }, Self::ArtNet { .. }) => self == other,
            (Self::DmxUsbPro { adapter: a }, Self::DmxUsbPro { adapter: b }) => a == b,
            _ => false,
        }
    }
}

/// A universe of Art-Net, 0 to 32767: the 15 bits of its net, its subnet and its universe.
#[derive(
    Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize,
)]
#[serde(try_from = "u16")]
pub struct ArtNetUniverse(u16);

impl ArtNetUniverse {
    pub const LAST: u16 = 0x7FFF;

    pub const fn get(self) -> u16 {
        self.0
    }
}

impl TryFrom<u16> for ArtNetUniverse {
    type Error = &'static str;
    fn try_from(universe: u16) -> Result<Self, Self::Error> {
        (universe <= Self::LAST)
            .then_some(Self(universe))
            .ok_or("an Art-Net universe is 0 to 32767")
    }
}

/// Which DMX USB Pro. A client always gets the place.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Adapter {
    /// The place in the order of the USB serial numbers, counted from 1: as the old window and an
    /// old show file name it, and an adapter with no serial number.
    Place(NonZeroU8),
    /// The USB serial number: always the same adapter.
    #[cfg_attr(feature = "ts", ts(skip))]
    Serial(Serial),
}

impl Adapter {
    pub const FIRST: Self = Self::Place(NonZeroU8::MIN);
}

// by hand: the derive of `untagged` needs a heap
impl<'de> Deserialize<'de> for Adapter {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Either;
        impl Visitor<'_> for Either {
            type Value = Adapter;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("the place of an adapter, from 1, or its serial number")
            }
            fn visit_u64<E: Error>(self, place: u64) -> Result<Adapter, E> {
                let place = u8::try_from(place).map_err(E::custom)?;
                Adapter::try_from(place).map_err(E::custom)
            }
            fn visit_str<E: Error>(self, serial: &str) -> Result<Adapter, E> {
                Serial::new(serial)
                    .map(Adapter::Serial)
                    .ok_or_else(|| E::invalid_length(serial.len(), &self))
            }
        }
        deserializer.deserialize_any(Either)
    }
}

impl TryFrom<u8> for Adapter {
    type Error = &'static str;
    fn try_from(place: u8) -> Result<Self, Self::Error> {
        NonZeroU8::new(place)
            .map(Self::Place)
            .ok_or("adapters are counted from 1")
    }
}

/// Channels per pixel.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Color {
    Rgb,
    Rgbw,
}

/// A kind with a stream of whole pixels for tests in crates that name no kind.
#[cfg(any(test, feature = "test-support"))]
pub const EXAMPLE: OutputKind = OutputKind::Ddp {
    address: core::net::SocketAddrV4::new(core::net::Ipv4Addr::LOCALHOST, 4048),
    color: Color::Rgb,
};

/// Another kind, for tests that need two, and for tests outside `engine-core`
/// (`TEST_KIND`), which name none.
#[cfg(any(test, feature = "test-support"))]
pub const OTHER: OutputKind = OutputKind::DmxUsbPro {
    adapter: Adapter::FIRST,
};
