//! ArtPoll and ArtPollReply, as `docs/design/outputs-artnet.md` reads the spec: the poll
//! we send, the reply we give and what a packet from the network says. Calculations only.

use super::{ID, PortAddress};
use std::net::Ipv4Addr;

/// The ESTA manufacturer code: one of the prototype codes, until the owner's own.
const ESTA: u16 = 0x7FF0;
/// The OEM code: `OemUnknown`, until the owner registers one.
const OEM: u16 = 0x00FF;
const OP_POLL: u16 = 0x2000;
const OP_POLL_REPLY: u16 = 0x2100;
const VERSION: u16 = 14;
/// The shortest ArtPoll a receiver takes: older ones end after the priority.
const POLL_SHORTEST: usize = 14;
/// The shortest ArtPollReply a receiver takes.
const REPLY_SHORTEST: usize = 207;
/// ArtPoll flags, bit 5: reply only if a port is in the range.
const TARGETED: u8 = 0x20;
/// PortTypes, bit 7: this port outputs DMX from the network.
const OUTPUTS: u8 = 0x80;
/// Style: a lighting console.
const CONTROLLER: u8 = 1;
/// Status2, bit 3: 15-bit Port-Addresses.
const FIFTEEN_BITS: u8 = 0x08;
const NAME: &[u8] = b"Bossylights";

/// Our ArtPoll: 22 bytes, no targeted mode, replies only when polled, no diagnostics.
pub(crate) const POLL: [u8; 22] = poll();

/// Our ArtPollReply: 239 bytes.
pub(crate) const REPLY: usize = 239;

// Byte offsets of the ArtPollReply.
const AT_IP: usize = 10;
const AT_PORT: usize = 14;
const AT_NET: usize = 18;
const AT_SUB: usize = 19;
const AT_OEM: usize = 20;
const AT_ESTA: usize = 24;
const AT_SHORT_NAME: usize = 26;
const AT_LONG_NAME: usize = 44;
const AT_NODE_REPORT: usize = 108;
const AT_PORT_TYPES: usize = 174;
const AT_SW_OUT: usize = 190;
const AT_STYLE: usize = 200;
const AT_BIND_INDEX: usize = 211;
const AT_STATUS_2: usize = 212;

const fn poll() -> [u8; 22] {
    let [i0, i1, i2, i3, i4, i5, i6, i7] = ID;
    let [o0, o1] = OP_POLL.to_le_bytes();
    let [v0, v1] = VERSION.to_be_bytes();
    let [e0, e1] = ESTA.to_be_bytes();
    let [m0, m1] = OEM.to_be_bytes();
    [
        i0, i1, i2, i3, i4, i5, i6, i7, o0, o1, v0, v1, 0, 0, 0, 0, 0, 0, e0, e1, m0, m1,
    ]
}

/// Our ArtPollReply, from `ip`: a controller with no ports.
pub(crate) fn reply(ip: Ipv4Addr) -> [u8; REPLY] {
    let mut packet = [0; REPLY];
    let fields: [(usize, &[u8]); 11] = [
        (0, &ID),
        (8, &OP_POLL_REPLY.to_le_bytes()),
        (AT_IP, &ip.octets()),
        (AT_PORT, &super::PORT.to_le_bytes()),
        (AT_OEM, &OEM.to_be_bytes()),
        (AT_ESTA, &ESTA.to_le_bytes()),
        (AT_SHORT_NAME, NAME),
        (AT_LONG_NAME, NAME),
        (AT_STYLE, &[CONTROLLER]),
        (AT_BIND_INDEX, &[1]),
        (AT_STATUS_2, &[FIFTEEN_BITS]),
    ];
    for (at, bytes) in fields {
        if let Some(field) = packet.get_mut(at..at + bytes.len()) {
            field.copy_from_slice(bytes);
        }
    }
    packet
}

/// What a node says about itself in its ArtPollReply.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Reply {
    pub ip: Ipv4Addr,
    /// Which part of a node with more than 4 ports, 1 for the root.
    pub bind_index: u8,
    pub short_name: String,
    pub long_name: String,
    /// The Port-Addresses its ports output, in port order.
    pub outputs: Vec<PortAddress>,
}

/// What a packet from the network says.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Heard {
    /// Someone polls: everyone answers.
    Poll,
    /// A node or a controller said who it is.
    Reply(Reply),
    /// Nothing for us: another packet, a targeted poll, an old version or broken bytes.
    Nothing,
}

/// Reads one packet.
pub(crate) fn read(packet: &[u8]) -> Heard {
    if packet.get(..8) != Some(&ID) {
        return Heard::Nothing;
    }
    match u16_le(packet, 8) {
        Some(OP_POLL) => read_poll(packet),
        Some(OP_POLL_REPLY) => read_reply(packet).map_or(Heard::Nothing, Heard::Reply),
        _ => Heard::Nothing,
    }
}

fn read_poll(packet: &[u8]) -> Heard {
    let version = packet
        .get(10..12)
        .and_then(|b| b.first_chunk())
        .map(|b| u16::from_be_bytes(*b));
    let flags = packet.get(12).copied().unwrap_or(0);
    match version {
        Some(version)
            if packet.len() >= POLL_SHORTEST && version >= VERSION && flags & TARGETED == 0 =>
        {
            Heard::Poll
        }
        _ => Heard::Nothing,
    }
}

fn read_reply(packet: &[u8]) -> Option<Reply> {
    if packet.len() < REPLY_SHORTEST {
        return None;
    }
    let ip: [u8; 4] = *packet.get(AT_IP..)?.first_chunk()?;
    let net = u16::from(packet.get(AT_NET)? & 0x7F) << 8;
    let sub = u16::from(packet.get(AT_SUB)? & 0x0F) << 4;
    let types = packet.get(AT_PORT_TYPES..AT_PORT_TYPES + 4)?;
    let sw_out = packet.get(AT_SW_OUT..AT_SW_OUT + 4)?;
    let outputs = types
        .iter()
        .zip(sw_out)
        .filter(|(kind, _)| *kind & OUTPUTS != 0)
        .filter_map(|(_, universe)| PortAddress::new(net + sub + u16::from(universe & 0x0F)))
        .collect();
    Some(Reply {
        ip: Ipv4Addr::from(ip),
        bind_index: packet.get(AT_BIND_INDEX).copied().unwrap_or(0).max(1),
        short_name: name(packet.get(AT_SHORT_NAME..AT_LONG_NAME)?),
        long_name: name(packet.get(AT_LONG_NAME..AT_NODE_REPORT)?),
        outputs,
    })
}

/// A fixed field holding a name up to its first 0.
fn name(field: &[u8]) -> String {
    let end = field.iter().position(|b| *b == 0).unwrap_or(field.len());
    String::from_utf8_lossy(field.get(..end).unwrap_or_default()).into_owned()
}

fn u16_le(packet: &[u8], at: usize) -> Option<u16> {
    let bytes = packet.get(at..at + 2)?.first_chunk()?;
    Some(u16::from_le_bytes(*bytes))
}

/// The directed broadcast of an interface: its address with every host bit set.
pub(crate) fn directed(address: Ipv4Addr, mask: Ipv4Addr) -> Ipv4Addr {
    Ipv4Addr::from(address.to_bits() | !mask.to_bits())
}
