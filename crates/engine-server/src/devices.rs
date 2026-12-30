//! The devices that an output can send to: each one that is plugged in or on the network, and each one
//! that an output of the show uses, also when it is not there.
//!
//! | State | When |
//! |---|---|
//! | `Found` | the device is there, and no output uses it |
//! | `Opening` | the output opens it, or the search did not look for its address yet |
//! | `Answers` | the adapter takes the frames, or the device on the network answers |
//! | `NoAnswer` | the output sends to an address, and nothing answers there |
//! | `Lost` | the output has no connection to it |

use crate::adapters::Adapters;
use crate::found::Network;
use engine::Snapshot;
use engine_core::{
    Adapter, MAX_OUTPUTS, OutputKind, OutputNumber, Project, ProjectOutput, Serial, Status,
};
use std::net::SocketAddrV4;
use wire::{
    OutputDevice as Device, OutputDeviceKind as DeviceKind, OutputDeviceState as DeviceState,
};

/// The address of each output on the network.
pub(crate) fn addresses(project: &Project) -> impl Iterator<Item = SocketAddrV4> {
    crate::adapters::outputs_of(project).filter_map(|kind| match kind {
        OutputKind::Ddp { address, .. } => Some(address),
        OutputKind::DmxUsbPro { .. } => None,
    })
}

/// The devices of the outputs of `project` by number, then the others: `plugged` has the serial numbers
/// of the adapters that the computer lists.
pub(crate) fn devices(
    project: &Project,
    snapshot: &Snapshot,
    adapters: &Adapters,
    plugged: &[Serial],
    network: &Network,
) -> Vec<Device> {
    let used = (0..MAX_OUTPUTS).filter_map(|slot| {
        let output = OutputNumber::from_slot(slot)?;
        let ProjectOutput::Kind { kind, .. } = project.output(output)? else {
            return None;
        };
        let status = snapshot.output(output).map(|output| output.connection());
        let state = match status.unwrap_or(Status::Connecting) {
            Status::NotFound | Status::Reconnecting { .. } => DeviceState::Lost,
            Status::Connecting => DeviceState::Opening,
            Status::Running => DeviceState::Answers,
        };
        Some(match kind {
            OutputKind::DmxUsbPro { .. } => {
                adapter(adapters.by_number(kind), kind, state, Some(output))
            }
            OutputKind::Ddp { address, .. } => {
                let there = network
                    .devices
                    .iter()
                    .find(|device| device.address == address);
                let state = match state {
                    DeviceState::Answers if there.is_none() => {
                        if network.asked.contains(&address) {
                            DeviceState::NoAnswer
                        } else {
                            DeviceState::Opening
                        }
                    }
                    state => state,
                };
                on_network(address, there, state, Some(output))
            }
        })
    });
    let mut all: Vec<Device> = used.collect();
    let is_used =
        |all: &[Device], address: &str| all.iter().any(|device| device.address == address);
    for serial in plugged {
        if !is_used(&all, serial.as_str()) {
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
        if !is_used(&all, &device.address.to_string()) {
            all.push(on_network(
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
        _ => None,
    };
    let address = match kind {
        OutputKind::DmxUsbPro {
            adapter: Adapter::Serial(serial),
        } => serial.as_str().to_owned(),
        _ => String::new(),
    };
    Device {
        kind: DeviceKind::DmxUsbPro,
        address,
        adapter: place(numbered),
        name: "DMX USB Pro".to_owned(),
        leds: None,
        state,
        output,
    }
}

fn on_network(
    address: SocketAddrV4,
    device: Option<&outputs::network::Found>,
    state: DeviceState,
    output: Option<OutputNumber>,
) -> Device {
    Device {
        kind: DeviceKind::Ddp,
        address: address.to_string(),
        adapter: None,
        name: device.map_or_else(String::new, |device| device.name.clone()),
        leds: device.and_then(|device| device.leds),
        state,
        output,
    }
}
