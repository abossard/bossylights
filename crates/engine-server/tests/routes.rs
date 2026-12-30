//! Output routes on the production tick, inspected at the other end of UDP and USB.

mod common;
#[path = "../../outputs/tests/common/stream.rs"]
mod stream;
use stream::receiver as ddp;
mod test_waits;
#[path = "../../outputs/tests/common/mod.rs"]
mod usb;

use engine::Unsent;
use engine::{Begun, Engine, Event, Open, Sender, Wakes};
use engine_core::Pixels;
use engine_core::health::HealthSample;
use engine_core::{
    Adapter, ChannelNumbers, Color, Command, Naming, Outcome, Output, OutputKind, OutputNumber,
    Rate, Refusal, Status, Text, UniverseSet, Universes,
};
use outputs::dmx_usb_pro::DmxUsbPro;
use serde_json::{Value, json};
use std::net::{SocketAddr, UdpSocket};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc;
use std::thread::{self, ThreadId};
use std::time::Duration;

fn output(number: u16) -> OutputNumber {
    OutputNumber::try_from(number).unwrap()
}

fn start(open: Open) -> (Engine, Sender, Wakes) {
    let (engine, sender, wakes) = Engine::start_stepped(Universes::new(4).unwrap(), open).unwrap();
    wakes.hold().unwrap();
    (engine, sender, wakes)
}

fn hold(sender: &mut Sender, index: u16, value: u8) {
    let channel = ChannelNumbers {
        universe: index / 512 + 1,
        address: index % 512 + 1,
    };
    sender.send(Command::SetChannel { channel, value }).unwrap();
}

/// Verifies the header, the declared length and the actual datagram length independently.
fn packet(
    socket: &UdpSocket,
    flags: u8,
    kind: u8,
    offset: u32,
    length: u16,
) -> (SocketAddr, u8, Vec<u8>) {
    let mut bytes = [0; 2048];
    let (len, peer) = socket.recv_from(&mut bytes).expect("hang: no packet came");
    assert_eq!(len, 10 + usize::from(length));
    assert_eq!(bytes[0], flags);
    assert!((1..=15).contains(&bytes[1]));
    assert_eq!(bytes[2..4], [kind, 1]);
    assert_eq!(bytes[4..8], offset.to_be_bytes());
    assert_eq!(bytes[8..10], length.to_be_bytes());
    (peer, bytes[1], bytes[10..len].to_vec())
}

/// Finish the current send with the clock held before the next due time.
fn no_more_packets(socket: &UdpSocket, wakes: &mut Wakes, at: Duration) {
    loop {
        wakes.wake_at(at).unwrap();
        if wakes.events().iter().any(|event| {
            matches!(
                event,
                Event::Came {
                    outcome: Outcome::Accepted,
                    ..
                }
            )
        }) {
            break;
        }
    }
    assert_eq!(common::arrived(socket), Vec::<Vec<u8>>::new());
}

/// Output 1 of `kind`, which sends `universes`.
fn universes<const N: usize>(kind: OutputKind, universes: [u16; N]) -> Command {
    Command::SetOutput {
        output: output(1),
        kind,
        universes: UniverseSet::of(universes),
        rate: None,
    }
}

fn attach_ddp(sender: &mut Sender, kind: OutputKind, universe: u16) {
    let one = UniverseSet::of([universe]);
    sender
        .attach(output(1), outputs::open(kind).unwrap(), one, Rate::Sixty)
        .unwrap();
}

fn attach_usb(sender: &mut Sender, universe: u16) -> serialport::TTYPort {
    let (find, mut fake) = usb::Fake::new(true);
    let pro = Box::new(DmxUsbPro::open(find).unwrap());
    let end = fake.next_end();
    usb::until_answered(&pro);
    let one = UniverseSet::of([universe]);
    sender.attach(output(2), pro, one, Rate::FortyFour).unwrap();
    end
}

include!("routes/framing.rs");

include!("routes/route_edits.rs");

include!("routes/cutover.rs");

include!("routes/recovery.rs");

include!("routes/publication.rs");

include!("routes/outage.rs");

include!("routes/completion.rs");

include!("routes/stall.rs");

include!("routes/grid.rs");
