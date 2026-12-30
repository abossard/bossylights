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

use crate::Limits;
use crate::udp::{Protocol, Udp};
use engine_core::{ADDRESSES, ArtNetUniverse};
use std::ops::Range;

const HEADER: usize = 18;
/// The bytes 0 to 11.
const START: [u8; 12] = *b"Art-Net\0\x00\x50\x00\x0E";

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
