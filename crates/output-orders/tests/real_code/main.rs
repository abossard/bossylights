//! The real engine and the real outputs, unchanged, on a computer that the test controls.
//! This crate stands in for `std`, for the serial driver and for the queues, so the product
//! files meet the threads and the clock of the test.

#![allow(
    dead_code,
    private_interfaces,
    unused_imports,
    unfulfilled_lint_expectations,
    clippy::duplicate_mod,
    reason = "the product files are here in full, and only their way from a press to a device runs"
)]

extern crate nix as real_nix;
extern crate rtrb as real_rtrb;
extern crate serialport as real_serialport;
extern crate std as real;

extern crate self as nix;
extern crate self as outputs;
extern crate self as rt_thread;
extern crate self as rtrb;
extern crate self as serialport;
extern crate self as std;

mod computer;
mod port;
mod queue;
mod sync;
mod thread;

// `std`
pub use real::{
    any, array, cmp, collections, env, error, fmt, fs, io, iter, mem, num, ops, os, panic, path,
    slice,
};
/// `std::net` and `nix::net`.
pub mod net {
    pub use real::net::*;
    pub use real_nix::net::if_;
}
pub mod hint {
    /// A thread that spins stays on its processor: only the clock goes on.
    pub fn spin_loop() {
        super::computer::spend(super::Duration::from_micros(100));
    }
}
pub mod time {
    use real::ops::Add;
    pub use real::time::Duration;

    /// A time on the clock of the test.
    #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
    pub struct Instant(Duration);

    impl Instant {
        pub fn now() -> Self {
            Self(super::computer::now())
        }
        pub fn elapsed(&self) -> Duration {
            super::computer::now().saturating_sub(self.0)
        }
        pub fn checked_duration_since(&self, earlier: Self) -> Option<Duration> {
            self.0.checked_sub(earlier.0)
        }
        pub fn saturating_duration_since(&self, earlier: Self) -> Duration {
            self.0.saturating_sub(earlier.0)
        }
    }
    impl Add<Duration> for Instant {
        type Output = Self;
        fn add(self, time: Duration) -> Self {
            Self(self.0 + time)
        }
    }
}

// `nix`
pub use real_nix::{errno, fcntl, ifaddrs};
pub mod unistd {
    pub use super::port::{read, write};
}

// `serialport`
pub use port::{SerialPort, TTYPort, new};
pub use real_serialport::{
    ClearBuffer, DataBits, Error, FlowControl, Parity, SerialPortType, StopBits, available_ports,
};

// `rtrb`
pub use queue::{Consumer, Producer, PushError, RingBuffer, chunks};

/// `rt_thread::spawn`.
pub fn spawn<T: Send + 'static>(
    name: &str,
    run: impl FnOnce(engine_core::Priority) -> T + Send + 'static,
) -> io::Result<(thread::JoinHandle<T>, engine_core::Priority)> {
    let priority = engine_core::Priority::RealTime;
    Ok((thread::start(name, move || run(priority)), priority))
}

// The product: `crates/outputs`.
#[path = "../../../outputs/src/lib.rs"]
mod product;
#[path = "../../../outputs/src/udp.rs"]
mod udp;
use product::dmx_usb_pro;
pub use product::{
    Device, Limits, Reading, after_handoff, exclusive, limits, open, same_destination,
};

/// `outputs::Reading` of a device in this test: nobody reads it.
#[allow(non_snake_case, reason = "it stands in for a tuple struct")]
fn Reading(_: sync::Weak<dmx_usb_pro::Shared>) -> Reading {
    Reading::default()
}

fn computed(_: Duration, _: Duration, _: &'static str) -> engine_core::health::HandoffSpan {
    engine_core::health::HandoffSpan::NotKnown
}

// The product: `crates/engine`, with the names of its `lib.rs`.
#[path = "../../../engine/src"]
mod engine_src {
    pub mod before;
    pub mod blackout;
    pub mod cutover;
    pub mod doctor_light;
    pub mod front;
    pub mod fx_lane;
    pub mod grabs;
    pub mod lane;
    pub mod life;
    pub mod output_wait;
    pub mod publication;
    pub mod records;
    pub mod recovery;
    pub mod shared;
    pub mod snapshot;
    pub mod tick;
    pub mod wake;
}
use cutover::{Effect as CutoverEffect, Event as CutoverEvent, State as CutoverState};
use engine_core::{
    ADDRESSES, Adapter, Button, ChannelLevel, ChannelNumbers, Channels, Color, Command, Decoded,
    End, EngineCommand, GROUP_MASTERS, GrabId, Heard, HeldPress, Levels, LightRun, Lights,
    LookCommand, MAX_OUTPUTS, MAX_UNIVERSES, MixRules, OpenFailure, Outcome, Output, OutputKind,
    OutputNumber, PLAYS, PlayEvent, PlayId, PlayState, Playback, Press, Priority, PriorityLevel,
    Project, ProjectEffect, ProjectEvent, ProjectOutput, Property, Rate, Refusal, Repeat, Run,
    RunNumbers, SavedLook, SourceBeat, Span, State, Status, Stop, Text, Universes, Use, Value,
    Watch, When, changes, due, stops, unkept, update, wait,
};
use engine_src::{
    before, blackout, cutover, doctor_light, front, fx_lane, grabs, lane, life, output_wait,
    publication, records, recovery, shared, snapshot, tick, wake,
};
use fixture_library::Fixture;
use front::{
    Begun, Hand, Handoff, Open, Opened, Opening, Prepared, ProjectView, Replacement, Sender, Unsent,
};
use fx_lane::FxPicture;
use lane::Route;
use life::{EngineLife, LifeEvent, TickFailed};
use looks::Looks;
use rig::Patch;
use shared::Shared;
use snapshot::{Lateness, Origin, Snapshot};
use sync::Arc;
use sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use thread::Thread;
use time::Duration;
use wake::{Clock, Trace};

mod constants {
    //! The numbers of `lib.rs`.
    use super::*;
    pub const QUEUE: usize = 256;
    pub const LIGHTS: Lights = Lights::MOST;
    pub const RETIRED: usize = QUEUE + MAX_OUTPUTS;
    pub const FREE_EVERY: Duration = Duration::from_millis(100);
    pub const FREE_WITHIN: Duration = Duration::from_secs(1);
    pub const REFUSED_ROUTE: Refusal = Refusal::CannotOpen {
        why: OpenFailure::Device { with: None },
    };
}
use constants::*;

mod engine;
mod orders;
