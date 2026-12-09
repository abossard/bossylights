//! Art-Net discovery reads polls and replies from the network: a fake controller and a fake
//! node on 127.0.0.1 send it hand-made packets (docs/design/outputs-artnet.md). A poll that
//! it answers, a reply that lists a node, and a packet that it ignores, each one a row.
//! A valid poll after each row is the marker: its reply proves that the row was read.

#![expect(clippy::unwrap_used, reason = "a test that cannot set itself up fails")]
#![expect(
    clippy::indexing_slicing,
    reason = "a test writes fields at the byte the spec names"
)]

use outputs::artnet::{Discovery, Node, PortAddress};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::time::{Duration, Instant};

/// A guard: what does not happen in this long never happens.
const NEVER: Duration = Duration::from_secs(10);
const ART_NET: [u8; 8] = *b"Art-Net\0";
const POLL: u16 = 0x2000;
const REPLY: u16 = 0x2100;

/// A peer on 127.0.0.1 and the port it listens on.
fn peer() -> (UdpSocket, u16) {
    let socket = UdpSocket::bind("127.0.0.1:0").unwrap();
    socket
        .set_read_timeout(Some(Duration::from_millis(50)))
        .unwrap();
    let port = socket.local_addr().unwrap().port();
    (socket, port)
}

/// The next packet at a peer and who sent it, if one comes within 50 ms.
fn heard(peer: &UdpSocket) -> Option<(Vec<u8>, SocketAddrV4)> {
    let mut packet = [0; 1_000];
    match peer.recv_from(&mut packet) {
        Ok((size, SocketAddr::V4(from))) => Some((packet[..size].to_vec(), from)),
        _ => None,
    }
}

fn opcode(packet: &[u8]) -> u16 {
    u16::from_le_bytes([packet[8], packet[9]])
}

/// A discovery that polls the controller, the controller, and the discovery's address.
struct Rig {
    discovery: Discovery,
    controller: UdpSocket,
    ours: SocketAddrV4,
    /// Our first poll as it came to the controller.
    first_poll: Vec<u8>,
}

fn rig() -> Rig {
    let (controller, port) = peer();
    let discovery = Discovery::start(
        SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0),
        port,
        vec![Ipv4Addr::LOCALHOST],
    )
    .unwrap();
    let started = Instant::now();
    let (first_poll, ours) = loop {
        assert!(started.elapsed() < NEVER, "no ArtPoll came"); // guard
        if let Some((packet, from)) = heard(&controller)
            && opcode(&packet) == POLL
        {
            break (packet, from);
        }
    };
    Rig {
        discovery,
        controller,
        ours,
        first_poll,
    }
}

/// Sends `packet` to the discovery, then the marker poll. The number of ArtPollReply that
/// came to the controller up to the marker's reply, the marker's included.
fn replies_after(rig: &Rig, packet: &[u8]) -> usize {
    let (asks, _) = peer();
    asks.send_to(packet, rig.ours).unwrap();
    asks.send_to(&a_poll(&[0x00, 0x20, 0, 14, 0, 0]), rig.ours)
        .unwrap();
    let (mut count, started) = (0, Instant::now());
    loop {
        assert!(started.elapsed() < NEVER, "no marker reply came"); // guard
        match heard(&rig.controller) {
            Some((reply, _)) if opcode(&reply) == REPLY => count += 1,
            Some(_) => {}
            // The replies go out in order: silence after one means the marker's came.
            None if count > 0 => return count,
            None => {}
        }
    }
}

fn a_poll(bytes: &[u8]) -> Vec<u8> {
    let mut packet = ART_NET.to_vec();
    packet.extend(bytes);
    packet
}

/// A reply from 127.0.0.1 with `fields` set over 239 zero bytes, cut to `len`.
fn a_reply(len: usize, fields: &[(usize, &[u8])]) -> Vec<u8> {
    let mut packet = vec![0; 239];
    packet[..8].copy_from_slice(&ART_NET);
    packet[8..10].copy_from_slice(&REPLY.to_le_bytes());
    packet[10..14].copy_from_slice(&Ipv4Addr::LOCALHOST.octets());
    for (at, bytes) in fields {
        packet[*at..at + bytes.len()].copy_from_slice(bytes);
    }
    packet.truncate(len);
    packet
}

/// The nodes that discovery lists after it read `packet` from a node.
fn listed_after(packet: &[u8]) -> Vec<Node> {
    let rig = rig();
    let (node, _) = peer();
    node.send_to(packet, rig.ours).unwrap();
    replies_after(&rig, &[]);
    rig.discovery.nodes()
}

#[test]
fn our_poll_is_what_the_spec_table_says() {
    // Worked by hand from outputs-artnet.md: id, OpPoll low first, version 14 high
    // first, flags, priority, target top and bottom, ESTA high first, OEM high first.
    let mut expected = ART_NET.to_vec();
    expected.extend([
        0x00, 0x20, 0x00, 0x0E, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x7F, 0xF0, 0x00, 0xFF,
    ]);
    assert_eq!(rig().first_poll, expected);
}

#[test]
fn a_poll_is_answered_unless_targeted_or_old() {
    let rig = rig();
    let poll = rig.first_poll.clone();
    let mut other_id = a_poll(&[0x00, 0x20, 0, 14, 0, 0]);
    other_id[7] = b'X';
    // (packet, answered)
    let cases = [
        (a_poll(&[0x00, 0x20, 0, 14, 0, 0]), true),
        (a_poll(&[0x00, 0x20, 0, 14, 0x02, 0x10]), true),
        (poll, true),
        (a_poll(&[0x00, 0x20, 0, 15, 0, 0]), true),
        (a_poll(&[0x00, 0x20, 1, 0, 0, 0]), true),
        (a_poll(&[0x00, 0x20, 0, 14, 0x20, 0]), false),
        (a_poll(&[0x00, 0x20, 0, 14, 0x3F, 0]), false),
        (a_poll(&[0x00, 0x20, 0, 13, 0, 0]), false),
        (a_poll(&[0x00, 0x20, 0, 14, 0]), false),
        (a_poll(&[0x00, 0x20, 0, 14]), false),
        (a_poll(&[0x20, 0x00, 0, 14, 0, 0]), false),
        (a_poll(&[0x00, 0x50, 0, 14, 0, 0]), false),
        (other_id, false),
        (vec![], false),
    ];
    for (packet, answered) in cases {
        let expected = if answered { 2 } else { 1 };
        assert_eq!(replies_after(&rig, &packet), expected, "{packet:?}");
    }
}

#[test]
fn a_reply_says_which_port_addresses_the_node_outputs() {
    // (length, fields, Port-Addresses), worked by hand: Net bits 14-8, Sub-Net 7-4,
    // SwOut 3-0, only ports whose PortTypes bit 7 is set
    let pa = |n| PortAddress::new(n).unwrap();
    let cases = [
        (239, vec![(174, &[0x80][..]), (190, &[0x05])], vec![pa(5)]),
        (
            239,
            vec![
                (18, &[0x12][..]),
                (19, &[0x03]),
                (174, &[0xC0]),
                (190, &[0x0A]),
            ],
            vec![pa(0x123A)],
        ),
        (
            239,
            vec![(174, &[0x80, 0x40, 0x85, 0x80][..]), (190, &[1, 2, 3, 4])],
            vec![pa(1), pa(3), pa(4)],
        ),
        (
            239,
            vec![
                (18, &[0xFF][..]),
                (19, &[0xFF]),
                (174, &[0x80]),
                (190, &[0xFF]),
            ],
            vec![pa(0x7FFF)],
        ),
        (239, vec![(174, &[0x80][..]), (190, &[0])], vec![]),
        (239, vec![(174, &[0x40][..]), (186, &[7])], vec![]),
        (239, vec![(172, &[0, 4][..])], vec![]),
        (207, vec![(174, &[0x80][..]), (190, &[0x05])], vec![pa(5)]),
    ];
    for (len, fields, outputs) in cases {
        let nodes = listed_after(&a_reply(len, &fields));
        let found: Vec<_> = nodes.iter().map(|node| node.outputs.clone()).collect();
        assert_eq!(found, vec![outputs], "{fields:?}");
    }
}

#[test]
fn a_short_or_foreign_reply_lists_no_node() {
    let mut other_op = a_reply(239, &[]);
    other_op[8] = 0x01;
    // (packet, why)
    let cases = [
        (a_reply(206, &[]), "206 bytes"),
        (other_op, "another opcode"),
        (a_reply(239, &[(0, b"Art-Nex")]), "another id"),
    ];
    for (packet, why) in cases {
        assert_eq!(listed_after(&packet), vec![], "{why}");
    }
}
