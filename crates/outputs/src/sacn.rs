//! sACN (ANSI E1.31) over UDP, as `docs/design/outputs-sacn.md` reads the spec. A frame is
//! one stream of channel bytes; it goes out as one data packet per universe of 512 slots,
//! to the output's first universe and on, each universe with its own sequence. Multicast to
//! each universe's group by default, unicast to one receiver as the other choice. When the
//! output ends, [`Device::terminate`] tells the receivers so. One [`Discovery`] per engine
//! tells the network which universes its multicast outputs send.
//!
//! | Byte | Data packet field |
//! |---|---|
//! | 0 to 15 | preamble size `0x0010`, postamble size 0, `ASC-E1.17` and three zeros |
//! | 16 to 17 | root flags `0x7` and the length from here to the end |
//! | 18 to 21 | root vector 4: data |
//! | 22 to 37 | CID |
//! | 38 to 39 | framing flags and length |
//! | 40 to 43 | framing vector 2: data packet |
//! | 44 to 107 | source name, zero-padded |
//! | 108 | priority 100 |
//! | 109 to 110 | sync address 0: not synchronised |
//! | 111 | sequence, per universe, wraps |
//! | 112 | options: `0x40` stream terminated |
//! | 113 to 114 | universe |
//! | 115 to 116 | DMP flags and length |
//! | 117 to 124 | vector 2, type `0xA1`, first address 0, increment 1, value count |
//! | 125 | start code 0 |
//! | 126 on | slots, 0 to 512 |

mod discovery;

pub use discovery::{DISCOVERY, Discovery};

use crate::udp::{Link, Protocol, Udp};
use crate::{Device, Limits, Rate};
use discovery::Slot;
use engine_core::{ADDRESSES, OutputNumber, ROUTE_MOST};
use std::io;
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};

/// The port sACN sends to.
pub const PORT: u16 = 5568;

const HEADER: usize = 126;
/// The highest universe.
const MOST: u16 = 63_999;
/// Universes in the longest route, each with its own sequence.
const UNIVERSES: usize = ROUTE_MOST as usize / ADDRESSES;
const NAME: usize = 64;
const PRIORITY: u8 = 100;
const TERMINATED: u8 = 0x40;
/// Rounds of terminated packets when a stream ends.
const CLOSING: u8 = 3;
/// Where a data packet holds its universe; the multicast link reads it there.
const UNIVERSE_AT: usize = 113;
/// Where each flags-and-length field starts: its length runs to the end of the packet.
const ROOT_AT: usize = 16;
const FRAMING_AT: usize = 38;
const DMP_AT: usize = 115;

const PREAMBLE: [u8; ROOT_AT] = *b"\x00\x10\x00\x00ASC-E1.17\x00\x00\x00";
const ROOT_VECTOR: [u8; 4] = [0, 0, 0, 4];
const FRAMING_VECTOR: [u8; 4] = [0, 0, 0, 2];
const SYNC: [u8; 2] = [0, 0];
/// Vector "set property", address and data type, first address 0, increment 1.
const DMP: [u8; 6] = [0x02, 0xA1, 0, 0, 0, 1];
const START_CODE: u8 = 0;

/// A universe, 1 to 63,999. Others are reserved and cannot be built.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Universe(u16);

impl Universe {
    /// The universe `value`, if it is 1 to 63,999.
    pub const fn new(value: u16) -> Option<Self> {
        if value == 0 || value > MOST {
            None
        } else {
            Some(Self(value))
        }
    }

    /// Its number.
    pub const fn get(self) -> u16 {
        self.0
    }
}

/// Where the packets go.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Destination {
    /// Each universe to its own group, `239.255.{high byte}.{low byte}`, on this port
    /// ([`PORT`] on a real network). Leaves on the interface of the default route.
    Multicast(u16),
    /// Every universe to one receiver.
    Unicast(SocketAddrV4),
}

/// Opens an sACN output that sends every universe of its route `to`, the first as
/// universe `first`, the next as `first` + 1 and on. Its packets name it with `cid` and
/// `Bossylights <output>`. Fails on port 0 and on a unicast address that is not one
/// receiver. Off the output thread.
pub fn open(
    to: Destination,
    first: Universe,
    cid: [u8; 16],
    output: OutputNumber,
) -> io::Result<Box<dyn Device>> {
    opened(to, first, cid, output, None)
}

/// [`open`], and the output tells `announce` what it sends.
fn opened(
    to: Destination,
    first: Universe,
    cid: [u8; 16],
    output: OutputNumber,
    announce: Option<Slot>,
) -> io::Result<Box<dyn Device>> {
    let source = Source {
        first,
        cid,
        name: name(output),
        announce,
    };
    let refused = |why| Err(io::Error::new(io::ErrorKind::InvalidInput, why));
    match to {
        Destination::Unicast(address) => {
            let ip = address.ip();
            if ip.is_broadcast() || ip.is_multicast() || ip.is_unspecified() {
                return refused("unicast goes to one receiver");
            }
            Ok(Box::new(Sacn::open(address, source)?))
        }
        Destination::Multicast(0) => refused("no port"),
        Destination::Multicast(port) => Ok(Box::new(Sacn::with(
            groups(port).ok(),
            Box::new(move || groups(port)),
            source,
        )?)),
    }
}

/// An sACN output: the UDP lane with sACN data packets.
type Sacn = Udp<Streams>;

/// What every packet of one output says about its sender.
pub(crate) struct Source {
    first: Universe,
    cid: [u8; 16],
    name: [u8; NAME],
    /// Where the output tells discovery what it sends: multicast outputs of a [`Discovery`].
    announce: Option<Slot>,
}

/// `Bossylights <output>`, zero-padded to 64 bytes.
fn name(output: OutputNumber) -> [u8; NAME] {
    padded(&format!("Bossylights {}", output.slot() + 1))
}

/// `text`, zero-padded to 64 bytes.
fn padded(text: &str) -> [u8; NAME] {
    let mut name = [0; NAME];
    for (byte, value) in name.iter_mut().zip(text.bytes()) {
        *byte = value;
    }
    name
}

/// Where an output's stream is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Stream {
    /// Frames go out as data packets.
    Live,
    /// Ended by `stop`: frames send what the universes still close, then nothing for good.
    Stopped,
}

/// Where one universe of the route is. Every pair: the table in `tests` and
/// `docs/design/outputs-sacn.md`.
///
/// ```text
/// Silent --in frame--> Sent --not in frame--> Closing{2} --> Closing{1} --> Silent
///                        \--stop--> Closing{3}
/// Closing{n} --in frame--> Sent
/// ```
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Place {
    /// No packet goes out for it.
    Silent,
    /// The last data frame held it.
    Sent,
    /// It left the stream: `left` rounds of terminated packets still go out (E1.31-2025, 6.2.6).
    Closing { left: u8 },
}

/// What happens to a universe.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Event {
    /// A data frame holds it.
    InFrame,
    /// A frame does not hold it: a shorter route, or a frame after `stop`.
    NotInFrame,
    /// The output is removed or the engine stops.
    Stop,
}

/// What a frame sends for a universe.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Sends {
    /// A data packet.
    Data,
    /// A terminated packet, the start code only.
    Terminated,
    Nothing,
}

/// The one transition function of a universe: a calculation.
const fn next(place: Place, event: Event) -> (Place, Sends) {
    match (place, event) {
        (Place::Silent | Place::Sent | Place::Closing { .. }, Event::InFrame) => {
            (Place::Sent, Sends::Data)
        }
        (Place::Silent, Event::NotInFrame | Event::Stop) => (Place::Silent, Sends::Nothing),
        (Place::Sent, Event::NotInFrame) => closing(CLOSING),
        (Place::Sent, Event::Stop) => (Place::Closing { left: CLOSING }, Sends::Nothing),
        (Place::Closing { left }, Event::NotInFrame) => closing(left),
        (same @ Place::Closing { .. }, Event::Stop) => (same, Sends::Nothing),
    }
}

/// One round of terminated packets for a universe with `left` rounds: the last one makes it
/// silent.
const fn closing(left: u8) -> (Place, Sends) {
    let place = if left > 1 {
        Place::Closing { left: left - 1 }
    } else {
        Place::Silent
    };
    (place, Sends::Terminated)
}

/// The closing frames a universe still sends.
const fn rounds_left(place: Place) -> u8 {
    match place {
        Place::Closing { left } => left,
        Place::Silent | Place::Sent => 0,
    }
}

/// One packet of a frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Cut {
    /// The universe's place in the route.
    index: usize,
    /// Where its slots start in the stream, and how many.
    from: usize,
    slots: usize,
    options: u8,
}

/// sACN's packets: the source, the stream's state, each universe's place and next
/// sequence, and one packet's buffer. Made at open: a frame allocates nothing.
pub(crate) struct Streams {
    source: Source,
    stream: Stream,
    places: [Place; UNIVERSES],
    sequences: [u8; UNIVERSES],
    packet: [u8; HEADER + ADDRESSES],
}

impl Protocol for Streams {
    type Settings = Source;
    type Cut = Cut;

    fn new(source: Source) -> Self {
        Self {
            source,
            stream: Stream::Live,
            places: [Place::Silent; UNIVERSES],
            sequences: [0; UNIVERSES],
            packet: [0; HEADER + ADDRESSES],
        }
    }

    /// 44 a second, as a DMX universe. A route whose last universe would pass 63,999
    /// does not fit.
    fn limits(&self) -> Limits {
        let fit = u32::from(MOST - self.source.first.get() + 1) * ADDRESSES as u32;
        Limits {
            channels: ROUTE_MOST.min(fit),
            rate: Rate::FortyFour,
            ..Limits::RAW
        }
    }

    fn frame(&mut self, channels: usize) -> impl Iterator<Item = Cut> + use<> {
        let held = match self.stream {
            Stream::Live => universes(channels, self.source.first),
            Stream::Stopped => 0,
        };
        // Past the last universe that is not Silent, a frame that holds none moves nothing.
        let end = held.max(announced(&self.places));
        let mut sends = [Sends::Nothing; UNIVERSES];
        let places = self.places.iter_mut().zip(&mut sends).take(end);
        for (index, (place, send)) in places.enumerate() {
            let event = if index < held {
                Event::InFrame
            } else {
                Event::NotInFrame
            };
            (*place, *send) = next(*place, event);
        }
        if let Some(slot) = &self.source.announce {
            slot.set(self.source.first, announced(&self.places));
        }
        // Data packets hold the first universes, so by index they come first.
        sends
            .into_iter()
            .enumerate()
            .filter_map(move |(index, send)| match send {
                Sends::Data => {
                    let from = index * ADDRESSES;
                    Some(Cut {
                        index,
                        from,
                        slots: (channels - from).min(ADDRESSES),
                        options: 0,
                    })
                }
                Sends::Terminated => Some(Cut {
                    index,
                    from: 0,
                    slots: 0,
                    options: TERMINATED,
                }),
                Sends::Nothing => None,
            })
    }

    fn packet(&mut self, cut: Cut, stream: &[u8]) -> Option<&[u8]> {
        let next_sequence = self.sequences.get_mut(cut.index)?;
        let sequence = *next_sequence;
        *next_sequence = sequence.wrapping_add(1);
        let universe = self.source.first.get() + u16::try_from(cut.index).ok()?;
        let (head, data) = self.packet.split_at_mut(HEADER);
        head.copy_from_slice(&header(
            &self.source,
            sequence,
            cut.options,
            universe,
            u16::try_from(cut.slots).ok()?,
        ));
        data.get_mut(..cut.slots)?
            .copy_from_slice(stream.get(cut.from..cut.from + cut.slots)?);
        self.packet.get(..HEADER + cut.slots)
    }

    fn stop(&mut self) -> u8 {
        self.stream = Stream::Stopped;
        let mut most = 0;
        for place in &mut self.places {
            *place = next(*place, Event::Stop).0;
            most = most.max(rounds_left(*place));
        }
        most
    }
}

/// The universes discovery lists: from the first up to the last that still sends a packet,
/// data or terminated.
fn announced(places: &[Place]) -> usize {
    places
        .iter()
        .rposition(|place| *place != Place::Silent)
        .map_or(0, |last| last + 1)
}

/// The universes `channels` channels fill from `first`. Never past 63,999, never more
/// than a route holds.
fn universes(channels: usize, first: Universe) -> usize {
    let room = usize::from(MOST - first.get() + 1).min(UNIVERSES);
    channels.div_ceil(ADDRESSES).min(room)
}

/// A flags-and-length field for `length` bytes.
const fn flags(length: usize) -> [u8; 2] {
    (0x7000 | (length as u16 & 0x0FFF)).to_be_bytes()
}

/// The header of one data packet of `slots` slots.
fn header(source: &Source, sequence: u8, options: u8, universe: u16, slots: u16) -> [u8; HEADER] {
    let end = HEADER + usize::from(slots);
    let count = (slots + 1).to_be_bytes();
    let fields: [&[u8]; 16] = [
        &PREAMBLE,
        &flags(end - ROOT_AT),
        &ROOT_VECTOR,
        &source.cid,
        &flags(end - FRAMING_AT),
        &FRAMING_VECTOR,
        &source.name,
        &[PRIORITY],
        &SYNC,
        &[sequence],
        &[options],
        &universe.to_be_bytes(),
        &flags(end - DMP_AT),
        &DMP,
        &count,
        &[START_CODE],
    ];
    let mut header = [0; HEADER];
    for (byte, value) in header.iter_mut().zip(fields.into_iter().flatten()) {
        *byte = *value;
    }
    header
}

/// The multicast group of the data packet's universe: `239.255.{high}.{low}`. `None`
/// cannot happen: every packet holds a universe.
fn group(packet: &[u8]) -> Option<Ipv4Addr> {
    let [high, low] = *packet.get(UNIVERSE_AT..UNIVERSE_AT + 2)?.first_chunk()?;
    Some(Ipv4Addr::new(239, 255, high, low))
}

/// A socket that sends each data packet to its universe's group.
struct Groups {
    socket: UdpSocket,
    port: u16,
}

impl Link for Groups {
    fn send(&mut self, packet: &[u8]) -> io::Result<usize> {
        let to = group(packet).ok_or(io::ErrorKind::InvalidData)?;
        self.socket
            .send_to(packet, SocketAddrV4::new(to, self.port))
    }
}

fn groups(port: u16) -> io::Result<Box<dyn Link>> {
    let socket = UdpSocket::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0))?;
    socket.set_nonblocking(true)?;
    Ok(Box::new(Groups { socket, port }))
}

#[cfg(test)]
#[expect(clippy::unwrap_used, reason = "a test that cannot set itself up fails")]
mod tests {
    use super::*;

    const CID: [u8; 16] = [
        0x6B, 0xA7, 0xB8, 0x10, 0x9D, 0xAD, 0x11, 0xD1, 0x80, 0xB4, 0x00, 0xC0, 0x4F, 0xD4, 0x30,
        0xC8,
    ];

    fn source(first: u16, output: u8) -> Source {
        Source {
            first: Universe::new(first).unwrap(),
            cid: CID,
            name: name(OutputNumber::try_from(output).unwrap()),
            announce: None,
        }
    }

    #[test]
    fn a_universe_is_1_to_63999() {
        // (value, a universe)
        let cases = [
            (0, false),
            (1, true),
            (63_999, true),
            (64_000, false),
            (64_214, false),
            (u16::MAX, false),
        ];
        for (value, valid) in cases {
            assert_eq!(
                Universe::new(value).map(Universe::get),
                valid.then_some(value),
                "{value}"
            );
        }
    }

    #[test]
    fn each_universe_goes_to_its_group() {
        // (universe, its group): outputs-sacn.md, Addressing
        let cases = [
            (1, Ipv4Addr::new(239, 255, 0, 1)),
            (256, Ipv4Addr::new(239, 255, 1, 0)),
            (0x1234, Ipv4Addr::new(239, 255, 0x12, 0x34)),
            (63_999, Ipv4Addr::new(239, 255, 249, 255)),
        ];
        for (universe, expected) in cases {
            let packet = header(&source(1, 1), 0, 0, universe, 0);
            assert_eq!(group(&packet), Some(expected), "{universe}");
        }
        assert_eq!(group(&[0; UNIVERSE_AT + 1]), None, "too short");
    }

    #[test]
    fn the_route_fits_below_63999() {
        // (first universe, most channels)
        let cases = [
            (1, 65_536),
            (63_872, 65_536),
            (63_873, 65_024),
            (63_999, 512),
        ];
        for (first, expected) in cases {
            let limits = Streams::new(source(first, 1)).limits();
            assert_eq!(limits.channels, expected, "{first}");
            assert_eq!(limits.rate, Rate::FortyFour, "{first}");
        }
    }
}
