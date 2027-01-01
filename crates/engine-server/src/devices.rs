//! The devices that an output can send to: each one that is plugged in or on the network, and each one
//! that an output of the show uses, also when it is not there.
//!
//! | State | When |
//! |---|---|
//! | `Found` | the device is there, and no output uses it |
//! | `Opening` | the output opens it, or the search did not look for its address yet |
//! | `Answers` | the adapter takes the frames, or the device on the network answers |
//! | `NoAnswer` | the output sends to an address, and nothing answers there |
//! | `Lost` | the output has no connection to it, or it did not open |
//! | `InUse` | another output sends to it. A device takes the frames of 1 output |

use crate::adapters::{Adapters, outputs_of};
use crate::found::Network;
use ::show::{Output, Show};
use engine::Snapshot;
use engine_core::{
    Adapter, ArtNetUniverse, OutputKind, OutputNumber, Project, ProjectOutput, Serial, Status,
};
use outputs::network::same_device;
use rig::Patch;
use std::net::SocketAddrV4;
use wire::{
    OutputDevice as Device, OutputDeviceKind as DeviceKind, OutputDeviceState as DeviceState,
};

/// The address of each output on the network.
pub(crate) fn addresses(show: &Show) -> impl Iterator<Item = SocketAddrV4> {
    outputs_of(show).filter_map(|kind| match kind {
        OutputKind::Ddp { address, .. } | OutputKind::ArtNet { address, .. } => Some(address),
        OutputKind::DmxUsbPro { .. } => None,
    })
}

/// The LEDs of each output on the network, from the first one to the last one that a fixture uses.
pub(crate) fn pixels(show: &Show, patch: &Patch) -> Vec<(OutputNumber, u32)> {
    let pixels = |output: &Output| match output.device? {
        kind @ OutputKind::Ddp { .. } => {
            let last = patch.patched_in(output.universes.clone());
            let channels = u32::from(outputs::limits(kind).whole.get());
            let pixels = last.map_or(0, |channel| channel.end().div_ceil(channels));
            Some((output.number, pixels))
        }
        OutputKind::ArtNet { .. } | OutputKind::DmxUsbPro { .. } => None,
    };
    (show.outputs())
        .filter_map(|(_, output)| pixels(output))
        .collect()
}

/// The devices of the outputs of `show` by number, then the others: `plugged` has the serial numbers
/// of the adapters that the computer lists. `project` has what each output sends to now, and `pixels` is
/// of [`pixels`].
pub(crate) fn devices(
    show: &Show,
    project: &Project,
    snapshot: &Snapshot,
    adapters: &Adapters,
    plugged: &[Serial],
    network: &Network,
    pixels: &[(OutputNumber, u32)],
) -> Vec<Device> {
    let sends = |number, kind: OutputKind| match project.output(number) {
        Some(ProjectOutput::Kind { kind: now, .. }) => now.same_device(kind),
        Some(ProjectOutput::Attached { .. }) | None => false,
    };
    let mut outputs: Vec<_> = show.outputs().map(|(_, output)| output).collect();
    outputs.sort_by_key(|output| output.number.slot());
    let used = outputs.iter().filter_map(|output| {
        let (kind, number) = (output.device?, output.number);
        let holds = |other: &&&Output| {
            let same = other.device.is_some_and(|device| device.same_device(kind));
            other.number != number && same && sends(other.number, kind)
        };
        let user = (outputs.iter().find(holds)).filter(|_| !sends(number, kind));
        let state = match snapshot.output(number).map(|output| output.connection()) {
            _ if user.is_some() => DeviceState::InUse,
            _ if !sends(number, kind) && project.idle(number).is_ok() => DeviceState::Lost,
            Some(Status::NotFound | Status::Reconnecting { .. }) => DeviceState::Lost,
            Some(Status::Connecting) | None => DeviceState::Opening,
            Some(Status::Running) => DeviceState::Answers,
        };
        let device = match kind {
            OutputKind::DmxUsbPro { .. } => {
                adapter(adapters.by_number(kind), kind, state, Some(number))
            }
            OutputKind::Ddp { address, .. } | OutputKind::ArtNet { address, .. } => {
                let mut found = network.devices.iter();
                let there = found.find(|device| device.address == address);
                let state = if state != DeviceState::Answers || there.is_some() {
                    state
                } else if network.asked.contains(&address) {
                    DeviceState::NoAnswer
                } else {
                    DeviceState::Opening
                };
                let pixels = pixels.iter().find(|(output, _)| *output == number);
                Device {
                    pixels: pixels.map(|(_, pixels)| *pixels),
                    ..on_network(kind_of(kind), address, there, state, Some(number))
                }
            }
        };
        Some(Device {
            used_by: user.map(|user| user.number),
            ..device
        })
    });
    let mut all: Vec<Device> = used.collect();
    for serial in plugged {
        if !all.iter().any(|device| device.address == serial.as_str()) {
            let kind = OutputKind::DmxUsbPro {
                adapter: Adapter::Serial(*serial),
            };
            all.push(adapter(
                adapters.by_number(kind),
                kind,
                DeviceState::Found,
                None,
            ));
        }
    }
    for device in network.devices.iter() {
        if !addresses(show).any(|used| same_device(used, device.address)) {
            let is_node = device.facts.first.is_some();
            all.push(on_network(
                if is_node {
                    DeviceKind::ArtNet
                } else {
                    DeviceKind::Ddp
                },
                device.address,
                Some(device),
                DeviceState::Found,
                None,
            ));
        }
    }
    all
}

fn adapter(
    numbered: OutputKind,
    kind: OutputKind,
    state: DeviceState,
    output: Option<OutputNumber>,
) -> Device {
    let place = |kind| match kind {
        OutputKind::DmxUsbPro {
            adapter: Adapter::Place(place),
        } => Some(place.get()),
        OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } | OutputKind::DmxUsbPro { .. } => None,
    };
    let address = match kind {
        OutputKind::DmxUsbPro {
            adapter: Adapter::Serial(serial),
        } => serial.as_str().to_owned(),
        OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } | OutputKind::DmxUsbPro { .. } => {
            String::new()
        }
    };
    Device {
        kind: DeviceKind::DmxUsbPro,
        address,
        adapter: place(numbered),
        name: "DMX USB Pro".to_owned(),
        maker: "ENTTEC".to_owned(),
        leds: None,
        panel: None,
        first: None,
        pixels: None,
        state,
        output,
        used_by: None,
    }
}

const fn kind_of(kind: OutputKind) -> DeviceKind {
    match kind {
        OutputKind::Ddp { .. } => DeviceKind::Ddp,
        OutputKind::ArtNet { .. } => DeviceKind::ArtNet,
        OutputKind::DmxUsbPro { .. } => DeviceKind::DmxUsbPro,
    }
}

fn on_network(
    kind: DeviceKind,
    address: SocketAddrV4,
    device: Option<&outputs::network::Found>,
    state: DeviceState,
    output: Option<OutputNumber>,
) -> Device {
    let facts = device.map(|device| device.facts.clone());
    let outputs::network::Facts {
        name,
        maker,
        leds,
        panel,
        first,
    } = facts.unwrap_or_default();
    Device {
        kind,
        address: address.to_string(),
        adapter: None,
        name,
        maker,
        leds,
        panel,
        first: first.map(ArtNetUniverse::get),
        pixels: None,
        state,
        output,
        used_by: None,
    }
}
