//! The MIDI controllers of the desk (APC-MINI, Q37).
//!
//! ```text
//! port (port.rs) --> bytes --> Stream --> message --> Profile::input --> Event::Input --> the server
//!                <-- bytes <-- Leds <-------------------- Profile::led <-- what each LED shows
//! ```
//!
//! A [`Profile`] is a file: the port, the controls with their places and addresses, the colours
//! and what each LED shows. The code knows no controller by its name. The operator can replace a
//! built-in profile with a file.
#![forbid(unsafe_code)]

mod port;
mod profile;
mod profiles;
mod stream;

pub use port::{Event, Leds, Opener, Port, Ports, Want, Work, assigned};
pub use profile::{
    Control, Function, Input, Kind, LedPicture, Light, Phase, Profile, ShiftUse, Shows,
};
pub use profiles::Profiles;
