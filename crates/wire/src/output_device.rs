use alloc::string::String;
use engine_core::{OutputNumber, Panel};
use serde::Serialize;

/// A device that an output can send to.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct OutputDevice {
    pub kind: OutputDeviceKind,
    /// The IP address with its port, or the USB serial number.
    pub address: String,
    /// The number of a DMX USB Pro, as an output has it.
    pub adapter: Option<u8>,
    /// The name that the device gives itself. Empty when it gives none.
    pub name: String,
    /// The maker that the device gives itself. Empty when it gives none.
    pub maker: String,
    /// The number of its LEDs, when it says it.
    pub leds: Option<u32>,
    /// The pixel panel that fits: its columns, its rows and its colours, when it says them. A strip has 1
    /// row.
    pub panel: Option<Panel>,
    /// The Art-Net universe of the first port of an Art-Net node, when it says it.
    pub first: Option<u16>,
    /// Its LEDs from the first one to the last one that a fixture uses. Only of a device on the network
    /// with an output.
    pub pixels: Option<u32>,
    pub state: OutputDeviceState,
    /// The output that uses it.
    pub output: Option<OutputNumber>,
    /// The other output that sends to it now, in the state `InUse`.
    pub used_by: Option<OutputNumber>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum OutputDeviceKind {
    Ddp,
    ArtNet,
    DmxUsbPro,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum OutputDeviceState {
    /// It is there, and no output uses it.
    Found,
    Opening,
    /// It takes the frames of its output, or it answers on the network.
    Answers,
    /// Its output sends, and nothing answers at the address.
    NoAnswer,
    /// Its output has no connection to it.
    Lost,
    /// Another output sends to it: a device takes the frames of 1 output.
    InUse,
}
