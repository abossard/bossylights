//! The Bossylights engine. Everything outside talks to it; it never calls out.
//!
//! One tick thread owns the state and serves every output. It wakes when the next output
//! is due (or on a steady beat when none is set), applies the waiting commands, computes
//! the frame and hands each due output its universes. Each output sends on a
//! thread of its own (`lane.rs`), so the tick never waits behind a send. The logic lives
//! in `engine-core` (no `std`, no `alloc`); this crate is the thin action around it.
//!
//! ```text
//! Sender::send ---- command (+ device: opened, its thread started) --> queue --> tick thread --> each output's thread --> device
//!               (+ writers: the patch, compiled by the Rig)                    |   <-- what came of each frame --+
//!               (+ runs: the lights of a group)                                |
//! free thread: retired outputs, writers, runs freed here <-- return q. --------+
//!                                                                              |
//! Engine::latest, fresh --- an empty box ---> queue --> tick thread              |
//!                       <-- the box, filled -- queue <-- one wake's picture
//! Beats::send ----- a beat of a tempo source --> queue --> tick thread: the clock, at the next wake
//! Beats::read_load - what the decoder of the link did with a read --> its own queue --> the load of the link
//! Records::take <--- what the tick did, 24 bytes each --- queue <-- tick thread
//! ```
//!
//! The tick thread does five things less. Each has a check:
//!
//! | No | Check |
//! |---|---|
//! | locks | `clippy.toml` bans every std type that locks, here and in `outputs`. Commands, devices and snapshots come and go through `rtrb`, wait-free |
//! | allocation | `engine-core` has no `alloc`; buffers and snapshot boxes are made in `start`; devices are opened, their threads and frame boxes made by the `Sender` and freed by the free thread; `crates/output-orders/tests/real_code/memory.rs` finds each allocation and each free of the tick thread while outputs, plays and FX start and stop and a reader asks for pictures |
//! | blocking calls, files, network | `engine-core` has no `std`; `clippy.toml` bans files, sockets, processes, stdin here and in `rt-thread`. The tick sends nothing: it copies the frame into a spare box of the output's thread. The only wait is `thread::sleep`, then a spin, until the next output is due |
//! | logging | `clippy.toml` bans print macros and stdout/stderr; no logger dependency |
//! | calls outward | `clippy.toml` bans channels and condvars; the tick thread fills the boxes readers sent and wakes no reader. It wakes an output's own thread when it hands it a frame (`unpark`, wait-free) |

#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

use cue_stacks::Show;
use engine_core::{
    ADDRESSES, ChannelLevel, ChannelNumbers, Command, Decoded, GrabId, Heard, HeldPress, Levels,
    MAX_OUTPUTS, MAX_UNIVERSES, MixRules, OpenFailure, Outcome, Output, OutputKind, OutputNumber,
    PlayEvent, PlayId, PlayState, Press, Priority, PriorityLevel, Project, ProjectOutput, Property,
    Rate, Refusal, SourceBeat, State, Status, Stop, Text, UniverseSet, Universes, Value, When,
    changes,
};
use engine_core::{EngineCommand, GROUP_MASTERS, Watch, due, update, wait};
use fixture_library::Fixture;
use rig::Patch;
mod before;
mod blackout;
mod doctor_light;
mod engine;
mod front;
mod fx_lane;
mod grabs;
mod output_wait;
mod preview;
pub use output_wait::{OutputReading, OutputWaits};
mod publication;
mod records;
pub use records::Records;
mod snapshot;
mod song_light;
mod tick;
#[cfg(feature = "test-support")]
mod timing;

pub use engine::{Beats, Engine, QUEUE};
use engine::{FREE_EVERY, FREE_WITHIN, LIGHTS, RETIRED};
pub use front::{Used, Waiting, Waits, 
    Arrived, Base, Begun, Done, Hand, Handoff, LightsNow, NoRoom, Open, Opened, Opening, Prepared,
    ProjectView, Replacement, SaveOfPhases, ScreenEdit, Sender, ShowBase, ShowHandoff, Unsent,
    What,
};
pub use fx_lane::{ANSWERS, Draw, FX_SCRIPTS, FxPicture, LoadDraw, ScriptNow, ScriptTimes};
pub use grabs::CueStart;
pub use preview::{LightWay, PreviewLoad, Previews, Stage, TakenLight, Wake};
pub use song_light::{SongColours, song_colours};

use engine_core::{
    Channels, End, LightRun, Lights, PLAYS, ProjectEffect, ProjectEvent, stops, unkept,
};

use outputs::Device;
mod readings;
pub use readings::Readings;
mod sends;
pub use sends::Sends;
mod cutover;
use cutover::{Effect as CutoverEffect, Event as CutoverEvent, State as CutoverState};
mod lane;
mod life;
mod recovery;
mod shared;
pub use before::ValuesBefore;
pub use doctor_light::DoctorWaits;
pub use lane::Route;
use life::{EngineLife, LifeEvent};
pub use life::{TickFailed, TickStatus};
use shared::Shared;
pub use snapshot::{ByHand, FxShown, Lateness, Origin, Snapshot};
#[cfg(feature = "test-support")]
pub use timing::{Timing, Timings};
mod wake;
use std::io;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU32, AtomicU64, Ordering};
use std::thread::{self, Thread};
use std::time::Duration;
use wake::{Clock, Trace};
#[cfg(any(feature = "test-support", debug_assertions))]
pub use wake::{Event, Wakes};
