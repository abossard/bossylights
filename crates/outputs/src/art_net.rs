//! Art-Net over UDP, version 4: 1 packet `ArtDmx` for each universe, always with 512 channels.
//! <https://art-net.org.uk/downloads/art-net.pdf>, "ArtDmx packet definition".
//!
//! | Byte | Field |
//! |---|---|
//! | 0 to 7 | `Art-Net` and a 0 |
//! | 8 to 9 | operation `0x5000`, low byte first |
//! | 10 to 11 | protocol version 14, high byte first |
//! | 12 | sequence, 1 to 255, the same for every packet of a frame |
//! | 13 | physical input, 0 |
//! | 14 to 15 | universe, 0 to 32767, low byte first |
//! | 16 to 17 | number of channels, high byte first |
//!
//! [`answered`] asks the network for its nodes with `ArtPoll`. Each node answers with `ArtPollReply`:
//!
//! | Byte | Field |
//! |---|---|
//! | 0 to 9 | `Art-Net` and a 0, operation `0x2100` |
//! | 18, 19 | bits 14 to 8 and bits 7 to 4 of its universes |
//! | 26 to 43 | short name, ends with a 0 |
//! | 44 to 107 | long name, ends with a 0 |
//! | 174 to 177 | type of each port, bit 7: it gets DMX from the network |
//! | 190 to 193 | bits 3 to 0 of the universe of each port |

use crate::Limits;
use crate::network::{self, Facts};
use crate::udp::{Protocol, Udp};
use engine_core::{ADDRESSES, ArtNetUniverse};
use socket2::{Domain, Socket, Type};
use std::collections::BTreeMap;
use std::io;
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};
use std::ops::Range;

const HEADER: usize = 18;
/// The bytes 0 to 11.
const START: [u8; 12] = *b"Art-Net\0\x00\x50\x00\x0E";

/// The port of Art-Net, of each node and of each program that asks.
const PORT: u16 = 6454;
/// `ArtPoll` with no flags: each node answers 1 time.
const POLL: [u8; 14] = *b"Art-Net\0\x00\x20\x00\x0E\x00\x00";
/// The bytes 0 to 9 of `ArtPollReply`.
const POLL_REPLY: [u8; 10] = *b"Art-Net\0\x00\x21";

/// An Art-Net output: the UDP lane with Art-Net's packets.
pub(crate) type ArtNet = Udp<Packets>;

/// Art-Net's packets: the universe of the first one, the frame's sequence and one packet's buffer.
pub(crate) struct Packets {
    first: ArtNetUniverse,
    sequence: u8,
    packet: [u8; HEADER + ADDRESSES],
}

impl Protocol for Packets {
    type Settings = ArtNetUniverse;
    /// The place of the universe in the stream, from 0.
    type Cut = u16;

    fn new(first: ArtNetUniverse) -> Self {
        Self {
            first,
            sequence: 0,
            packet: [0; HEADER + ADDRESSES],
        }
    }

    fn limits(&self) -> Limits {
        Limits::art_net(self.first)
    }

    fn frame(&mut self, channels: usize) -> impl Iterator<Item = u16> + use<> {
        self.sequence = self.sequence % u8::MAX + 1; // 0 means "no sequence"
        let universes: Range<u16> = 0..u16::try_from(channels / ADDRESSES).unwrap_or(u16::MAX);
        universes
    }

    fn packet(&mut self, place: u16, stream: &[u8]) -> Option<&[u8]> {
        let from = usize::from(place) * ADDRESSES;
        let (header, data) = self.packet.split_at_mut(HEADER);
        let [low, high] = self.first.get().checked_add(place)?.to_le_bytes();
        let (start, rest) = header.split_at_mut(START.len());
        start.copy_from_slice(&START);
        rest.copy_from_slice(&[self.sequence, 0, low, high, 0x02, 0x00]);
        data.copy_from_slice(stream.get(from..from + ADDRESSES)?);
        Some(&self.packet)
    }
}

/// The Art-Net nodes that answer `ArtPoll`, each with its name and the lowest universe of its ports. A
/// node with more than 4 ports sends several replies. None when the network cannot be asked.
/// The socket listens on `listen`.
pub(crate) fn answered(listen: Ipv4Addr) -> BTreeMap<SocketAddrV4, Facts> {
    let mut nodes: BTreeMap<SocketAddrV4, Facts> = BTreeMap::new();
    let _ = socket(listen).and_then(|socket| {
        network::ask(&socket, listen, PORT, &POLL, |packet, from| {
            if let Some(facts) = facts(packet) {
                let node = nodes.entry(from).or_insert_with(|| facts.clone());
                node.first = node.first.min(facts.first);
            }
        })
    });
    nodes
}

/// A node answers to the port of Art-Net and not to the port of the question, so another program on this
/// computer must be able to have the port too. In a test the nodes are on this computer, and answer to the port of the question.
fn socket(listen: Ipv4Addr) -> io::Result<UdpSocket> {
    if listen.is_loopback() {
        return UdpSocket::bind(SocketAddrV4::new(listen, 0));
    }
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, None)?;
    socket.set_reuse_address(true)?;
    socket.set_reuse_port(true)?;
    socket.bind(&SocketAddrV4::new(listen, PORT).into())?;
    Ok(socket.into())
}

/// What an `ArtPollReply` says. `None` for another packet, and for a node with no port for DMX from the
/// network.
fn facts(packet: &[u8]) -> Option<Facts> {
    let packet = packet.strip_prefix(&POLL_REPLY)?;
    let at = |byte: usize| packet.get(byte - POLL_REPLY.len()).copied();
    let text = |bytes: Range<usize>| {
        let text: Vec<u8> = bytes.map_while(at).take_while(|byte| *byte != 0).collect();
        String::from_utf8_lossy(&text).trim().to_owned()
    };
    let high = u16::from(at(18)? & 0x7F) << 8 | u16::from(at(19)? & 0x0F) << 4;
    let ports = (0..4).filter(|port| at(174 + port).is_some_and(|kind| kind & 0x80 != 0));
    let first = ports.filter_map(|port| Some(high | u16::from(at(190 + port)? & 0x0F)));
    let (short, long) = (text(26..44), text(44..108));
    Some(Facts {
        name: if short.is_empty() { long } else { short },
        first: Some(ArtNetUniverse::try_from(first.min()?).ok()?),
        ..Facts::default()
    })
}

#[cfg(test)]
#[expect(clippy::unwrap_used, reason = "the test ends at the first fault")]
mod tests {
    use super::*;

    /// By hand from the specification: Net 1, Sub-Net 2, and the ports 1 and 3 get the universes 5 and 4.
    /// So the first universe is 1 * 256 + 2 * 16 + 4 = 292.
    #[test]
    fn a_node_says_its_name_and_its_first_universe() {
        let mut reply = [0; 207];
        reply[..10].copy_from_slice(b"Art-Net\0\x00\x21");
        reply[18..20].copy_from_slice(&[1, 2]);
        reply[26..36].copy_from_slice(b"Stage node");
        reply[174..178].copy_from_slice(&[0x80, 0x40, 0x80, 0]);
        reply[190..194].copy_from_slice(&[5, 1, 4, 0]);
        let said = facts(&reply).unwrap();
        assert_eq!(said.name, "Stage node");
        assert_eq!(said.first.map(ArtNetUniverse::get), Some(292));
        reply[174..178].fill(0x40); // each port only sends to the network
        assert_eq!(facts(&reply), None);
        assert_eq!(facts(&POLL), None);
    }
}
