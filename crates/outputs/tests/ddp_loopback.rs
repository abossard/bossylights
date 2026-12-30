//! A DDP and an Art-Net output send to a socket on this machine; every byte that arrives is checked.

#![deny(warnings)]

mod test_waits;

use engine_core::{ArtNetUniverse, Color, Outcome, OutputKind};
use std::net::{SocketAddr, UdpSocket};

fn receiver() -> (UdpSocket, std::net::SocketAddrV4) {
    let socket = UdpSocket::bind("127.0.0.1:0").unwrap();
    let SocketAddr::V4(address) = socket.local_addr().unwrap() else {
        panic!("IPv4");
    };
    (socket, address)
}

/// Universes whose channel `n` (counted from 0 across the run) holds `n % 251`.
fn counting(universes: usize) -> Vec<u8> {
    (0..universes * 512).map(|n| (n % 251) as u8).collect()
}

#[test]
fn every_byte_arrives_as_wled_expects() {
    // (universes, color, packets: flags, data type, offset, length)
    let cases = [
        (1, Color::Rgbw, vec![(0x41, 0x1B, 0, 512)]),
        (1, Color::Rgb, vec![(0x41, 0x0B, 0, 510)]),
        (
            3,
            Color::Rgb,
            vec![(0x40, 0x0B, 0, 1440), (0x41, 0x0B, 1440, 96)],
        ),
        (
            4,
            Color::Rgbw,
            vec![(0x40, 0x1B, 0, 1440), (0x41, 0x1B, 1440, 608)],
        ),
    ];
    for (universes, color, expected) in cases {
        let (socket, address) = receiver();
        let mut device = outputs::open(OutputKind::Ddp { address, color }).unwrap();
        let frame = counting(universes);
        for sequence in [1, 2] {
            assert_eq!(device.take(&frame), Outcome::Accepted);
            for &(flags, kind, offset, length) in &expected {
                let mut packet = [0; 2000];
                let size = socket.recv(&mut packet).unwrap();
                assert_eq!(size, 10 + length, "{universes} {color:?}");
                let [o0, o1, o2, o3] = (offset as u32).to_be_bytes();
                let [l0, l1] = (length as u16).to_be_bytes();
                let header = [flags, sequence, kind, 1, o0, o1, o2, o3, l0, l1];
                assert_eq!(packet[..10], header, "{universes} {color:?} at {offset}");
                let data: Vec<u8> = (offset..offset + length).map(|n| (n % 251) as u8).collect();
                assert_eq!(
                    packet[10..size],
                    data[..],
                    "{universes} {color:?} at {offset}"
                );
            }
        }
    }
}

/// The bytes by hand from "ArtDmx packet definition" of <https://art-net.org.uk/downloads/art-net.pdf>.
#[test]
fn each_universe_arrives_as_an_art_net_packet() {
    // (first Art-Net universe, universes, SubUni and Net of each packet)
    let cases = [
        (0, 1, vec![(0, 0)]),
        (0x01FF, 2, vec![(0xFF, 0x01), (0x00, 0x02)]),
        (0x7FFF, 1, vec![(0xFF, 0x7F)]),
    ];
    for (first, universes, expected) in cases {
        let (socket, address) = receiver();
        let first = ArtNetUniverse::try_from(first).unwrap();
        let mut device = outputs::open(OutputKind::ArtNet { address, first }).unwrap();
        let frame = counting(universes);
        for sequence in [1, 2] {
            assert_eq!(device.take(&frame), Outcome::Accepted);
            for (&(low, high), data) in expected.iter().zip(frame.chunks(512)) {
                let mut packet = [0; 2000];
                let size = socket.recv(&mut packet).unwrap();
                let mut whole = b"Art-Net\0".to_vec();
                whole.extend([0x00, 0x50, 0, 14, sequence, 0, low, high, 2, 0]);
                whole.extend(data);
                assert_eq!(packet[..size], whole, "{first:?}");
            }
        }
    }
    assert!(ArtNetUniverse::try_from(0x8000).is_err());
}

#[test]
fn a_ddp_output_nobody_listens_to_is_steadily_failed_and_runs_again_when_one_listens() {
    let (socket, address) = receiver();
    drop(socket); // nobody listens on this port now
    let mut device = outputs::open(OutputKind::Ddp {
        address,
        color: Color::Rgb,
    })
    .unwrap();
    let frame = [7; 512];
    // The host answers a packet with a refusal, reported on a later send: frames go out
    // until the first refusal. The wait ends with that event, after as many frames as the
    // host takes.
    let mut before = vec![];
    loop {
        match device.take(&frame) {
            Outcome::Failed => break,
            outcome @ (Outcome::Accepted | Outcome::Dropped) => before.push(outcome),
        }
    }
    // The refusal comes on a later send: the first frame went out.
    assert_eq!(before.first(), Some(&Outcome::Accepted), "{before:?}");
    // From the refusal on the output is failed: the host reports a refusal once per
    // answer and limits how often it answers, so the clean frame after it proves nothing.
    assert_eq!(device.take(&frame), Outcome::Failed);

    let listener = UdpSocket::bind(address).unwrap();
    while device.take(&frame) != Outcome::Accepted {}
    let mut packet = [0; 2000];
    let size = listener.recv(&mut packet).unwrap();
    assert_eq!(size, 10 + 510);
    assert_eq!(packet[0], 0x41, "version 1 and push");
    assert!(
        packet[10..size].iter().all(|b| *b == 7),
        "the frame's bytes"
    );
}

/// @SHOW-OPEN: An LED Matrix line can change pixel format without changing receivers.
/// DDP identifies the receiver by IP address and port. USB identifies the adapter.
#[test]
fn a_change_of_pixel_format_keeps_the_destination_but_another_receiver_does_not() {
    use engine_core::Adapter;
    use outputs::same_destination;

    let (_matrix, address) = receiver();
    let (_other, other) = receiver();
    let rgbw = OutputKind::Ddp {
        address,
        color: Color::Rgbw,
    };
    let rgb = OutputKind::Ddp {
        address,
        color: Color::Rgb,
    };
    let second = OutputKind::Ddp {
        address: other,
        color: Color::Rgbw,
    };
    let usb = OutputKind::DmxUsbPro {
        adapter: Adapter::FIRST,
    };
    let spare = OutputKind::DmxUsbPro {
        adapter: Adapter::try_from(2).unwrap(),
    };

    assert!(same_destination(rgbw, rgb));
    assert!(!same_destination(rgbw, second));
    assert!(same_destination(usb, usb));
    assert!(!same_destination(usb, spare));
    assert!(!same_destination(usb, rgbw));
}
