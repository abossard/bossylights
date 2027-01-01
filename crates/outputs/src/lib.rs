//! The outputs. Every output, whatever its kind, is a [`Device`]: it takes a frame
//! without waiting and says what happened as an [`Outcome`]. The engine turns outcomes
//! into each output's state and counters (`engine_core::Status`, `engine_core::Counters`),
//! so they live in its state and nowhere else. Only this crate knows kinds and bytes.
//! A device that can vanish finds itself again off the output thread
//! ([`dmx_usb_pro`]): the engine sees only failed, then accepted frames.
//!
//! ```text
//! blocking pool: open(kind) -> Box<dyn Device>, then start its lane
//! tick thread:   gather route into a spare box, hand the box to the lane
//! output thread: device.take(stream) -> Outcome   never waits, never allocates
//! ```

#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

pub mod art_net;
pub mod ddp;
pub mod dmx_usb_pro;
pub mod network;
mod udp;

use engine_core::health::{AfterHandoff, HandoffPart, HandoffSpan};
use engine_core::{
    Adapter, ArtNetUniverse, Color, Ends, Outcome, OutputKind, Rate, Refusal, Serial, UniverseSet,
};

use std::io;
use std::num::NonZeroU16;
use std::ops::RangeInclusive;
use std::sync::Weak;
use std::time::Duration;

/// An output, opened and ready for the output thread. Made and dropped off it. "Off the output
/// thread" includes that thread at a stop of the engine: it sends no more frames in time, so it
/// can wait while it ends its device.
pub trait Device: Send {
    /// The route this opened device can send. A byte-oriented test sink takes any route.
    fn limits(&self) -> Limits {
        Limits::RAW
    }

    /// Whether the adapter already owns a worker that reopens a lost connection.
    fn reconnects_itself(&self) -> bool {
        false
    }

    /// What it reads about itself, for [`after_handoff`]. Most devices read nothing.
    /// Called off the output thread.
    fn reading(&self) -> Reading {
        Reading::default()
    }

    /// Finishes accepted writes before a reroute. A lost port discards old-route retries.
    /// Called off the output thread, with exclusive access after the last `take`.
    fn finish_route(&mut self) {}

    /// Waits until it can take a frame, or knows that it cannot: an adapter that came back first
    /// says its settings. Only before the last frame of a stream, because nobody sends that one
    /// again. Called off the output thread, after `finish_route`.
    fn wait_ready(&mut self) {}

    /// Ends the output's stream for good: a protocol that tells its receivers so sends it
    /// now. Others do nothing.
    /// Called off the output thread, with exclusive access after the last `take` and after
    /// `finish_route`: when the output is removed, when the engine stops, and when a reroute
    /// to another kind replaces the device, before the new device sends. Not on a reroute
    /// that keeps the device or opens one of the same kind. A second call sends nothing.
    /// Not called on a device that unwound or that a reopen replaced. A device that does not
    /// reconnect itself gets no call when its output is removed while its reopened device
    /// waits: the reopened one gets it, and it sent nothing.
    fn terminate(&mut self) {}

    /// Takes the last frame of a stream. A network can lose it, so an output on the network sends it
    /// more than 1 time. Called off the output thread, after `wait_ready`.
    fn take_last(&mut self, stream: &[u8]) {
        self.take(stream);
    }

    /// Takes the route's bytes in order, without waiting or allocating. A busy device drops the frame.
    fn take(&mut self, stream: &[u8]) -> Outcome;
}

/// Opens the device for `kind`. Blocks for as long as the system takes: call it off the
/// output thread.
pub fn open(kind: OutputKind) -> io::Result<Box<dyn Device>> {
    match kind {
        OutputKind::Ddp { address, color } => {
            Ok(Box::new(ddp::Ddp::open(address, color)?) as Box<dyn Device>)
        }
        OutputKind::ArtNet { address, first } => {
            Ok(Box::new(art_net::ArtNet::open(address, first)?) as Box<dyn Device>)
        }
        OutputKind::DmxUsbPro { adapter } => {
            let find = dmx_usb_pro::find(adapter);
            Ok(Box::new(dmx_usb_pro::DmxUsbPro::open(find)?) as Box<dyn Device>)
        }
    }
}

/// [`open`] for virtual time, in a debug build: a DMX USB Pro writes each frame before
/// `take` returns, with no wait for its link ([`dmx_usb_pro::DmxUsbPro::open_virtual`]).
#[cfg(debug_assertions)]
pub fn open_virtual(kind: OutputKind) -> io::Result<Box<dyn Device>> {
    match kind {
        OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } => open(kind),
        OutputKind::DmxUsbPro { adapter } => {
            let find = dmx_usb_pro::find(adapter);
            Ok(Box::new(dmx_usb_pro::DmxUsbPro::open_virtual(find)?) as Box<dyn Device>)
        }
    }
}

/// Whether a reroute must transfer the open device because it owns an exclusive port.
pub const fn exclusive(kind: OutputKind) -> bool {
    match kind {
        OutputKind::DmxUsbPro { .. } => true,
        OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } => false,
    }
}

/// Frames for the same receiver need an ordered handoff, even on a change of pixel format.
pub fn same_destination(left: OutputKind, right: OutputKind) -> bool {
    match (left, right) {
        (OutputKind::Ddp { address: a, .. }, OutputKind::Ddp { address: b, .. })
        | (OutputKind::ArtNet { address: a, .. }, OutputKind::ArtNet { address: b, .. }) => a == b,
        _ => left == right,
    }
}

/// What a kind can send. An output whose universes do not fit is refused when it is set.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    /// The most universes of one output.
    pub universes: u16,
    /// The channels go out in whole units of this many: the last channels of the stream
    /// that make no whole unit are never sent. DDP: a pixel, 3 for RGB, 4 for RGBW.
    pub whole: NonZeroU16,
    /// The fastest rate it sends at (theory.md, idea 1: a USB DMX adapter only lower
    /// than its default).
    pub rate: Rate,
    /// The universes make 1 stream, and the pixels in it follow each other with no gap. Else each
    /// universe goes out in full.
    pub joined: bool,
}

/// What each kind can send: a DMX USB Pro one universe of every channel, DDP every
/// universe an engine has, in whole pixels, Art-Net each one up to its last universe.
pub fn limits(kind: OutputKind) -> Limits {
    match kind {
        OutputKind::Ddp { color, .. } => Limits::ddp(color),
        OutputKind::ArtNet { first, .. } => Limits::art_net(first),
        OutputKind::DmxUsbPro { .. } => Limits::USB,
    }
}

/// What an open device read about itself, readable from any thread: the settings a DMX
/// USB Pro's widget answered. Reads nothing once its device is gone.
#[derive(Clone, Default)]
pub struct Reading(Weak<dmx_usb_pro::Shared>);

impl Reading {
    /// Whether its device is still open.
    pub fn is_open(&self) -> bool {
        self.0.strong_count() > 0
    }

    /// The settings its device read, if it is open and read them.
    pub fn settings(&self) -> Option<dmx_usb_pro::Settings> {
        self.0.upgrade()?.settings()
    }
}

/// What follows the handoff on the way to the light, for an output of `kind` whose
/// lowest and highest patched channels, counted from 1 in its stream, are `patched`.
/// `None`: a device brought through the engine's attach door, its kind not known.
/// `read`: the settings its device read ([`Reading`]), if any.
pub fn after_handoff(
    kind: Option<OutputKind>,
    patched: Option<RangeInclusive<u32>>,
    read: Option<dmx_usb_pro::Settings>,
) -> AfterHandoff {
    let not_known = |stage| {
        AfterHandoff::new([HandoffPart {
            stage,
            span: HandoffSpan::NotKnown,
        }])
    };
    match kind {
        Some(OutputKind::DmxUsbPro { .. }) => dmx_usb_pro::after_handoff(patched, read),
        // A network has no timing; the frame's other packets, the network, the controller and its
        // strips are the user's.
        Some(OutputKind::Ddp { .. } | OutputKind::ArtNet { .. }) => {
            not_known("NetworkAndController")
        }
        None => not_known("Device"),
    }
}

/// A span from a spec in whole microseconds, rounded outward.
fn computed(low: Duration, high: Duration, source: &'static str) -> HandoffSpan {
    let micros = |time: u128| u32::try_from(time).unwrap_or(u32::MAX);
    HandoffSpan::Computed {
        low_us: micros(low.as_micros()),
        high_us: micros(high.as_nanos().div_ceil(1_000)),
        source,
    }
}

impl Limits {
    const USB: Self = Self {
        universes: 1,
        whole: NonZeroU16::MIN,
        rate: Rate::FortyFour,
        joined: false,
    };

    const fn ddp(color: Color) -> Self {
        Self {
            whole: ddp::pixel(color),
            ..Self::RAW
        }
    }

    fn art_net(first: ArtNetUniverse) -> Self {
        let free = ArtNetUniverse::LAST - first.get() + 1;
        Self {
            universes: engine_core::MAX_UNIVERSES.min(free),
            joined: false,
            ..Self::RAW
        }
    }

    /// How many channels of each universe go out, for a patch with the ends `patch`.
    pub const fn ends(self, patch: &Ends) -> &Ends {
        if self.joined { patch } else { Ends::FULL }
    }

    /// A device brought through the engine's attach door takes every byte.
    pub const RAW: Self = Self {
        universes: engine_core::MAX_UNIVERSES,
        whole: NonZeroU16::MIN,
        rate: Rate::Sixty,
        joined: true,
    };

    /// How many bytes a frame of `universes` has: whole units. With no universe a frame has the
    /// room of one, for a test of the output.
    pub fn length(self, universes: UniverseSet) -> usize {
        let count = universes.count() as usize;
        let channels = (if count == 0 { 1 } else { count }) * engine_core::ADDRESSES;
        channels - channels % self.whole.get() as usize
    }

    /// The universes, if all of them fit and the rate (`None`: the kind's default) is not
    /// faster than the kind sends; else why not.
    pub fn check(self, universes: UniverseSet, rate: Option<Rate>) -> Result<UniverseSet, Refusal> {
        if universes.count() > self.universes {
            return Err(Refusal::TooManyUniverses {
                most: self.universes,
            });
        }
        match rate {
            Some(rate) if rate.per_second() > self.rate.per_second() => {
                Err(Refusal::TooFast { most: self.rate })
            }
            Some(_) | None => Ok(universes),
        }
    }
}
