//! The list of output kinds a client can ask for: data, and the default rate of each kind.
//! Nothing in the engine acts on a kind: `crates/outputs` opens it and knows its bytes. A
//! new kind is a new row here and its code there.

use crate::Rate;
use core::net::SocketAddrV4;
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
    /// An ENTTEC DMX USB Pro, found by its USB identity. One universe, 512 channels.
    DmxUsbPro { adapter: Adapter },
}

impl OutputKind {
    /// The rate when a command names none: 60 for DDP, 44 for DMX kinds.
    pub const fn default_rate(self) -> Rate {
        match self {
            Self::Ddp { .. } => Rate::Sixty,
            Self::DmxUsbPro { .. } => Rate::FortyFour,
        }
    }

    /// Whether both send to one device. The pixels of a DDP device do not count.
    pub fn same_device(self, other: Self) -> bool {
        match (self, other) {
            (Self::Ddp { address: a, .. }, Self::Ddp { address: b, .. }) => a == b,
            (Self::DmxUsbPro { adapter: a }, Self::DmxUsbPro { adapter: b }) => a == b,
            _ => false,
        }
    }
}

/// Which DMX USB Pro: 1 is the first such adapter in the order of their USB serial
/// numbers. 0 does not parse.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "u8")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(type = "number"))]
pub struct Adapter(u8);

impl Adapter {
    pub const FIRST: Self = Self(1);

    /// Counted from 1.
    pub const fn number(self) -> u8 {
        self.0
    }
}

impl TryFrom<u8> for Adapter {
    type Error = &'static str;
    fn try_from(number: u8) -> Result<Self, Self::Error> {
        if number >= 1 {
            Ok(Self(number))
        } else {
            Err("adapters are counted from 1")
        }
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
