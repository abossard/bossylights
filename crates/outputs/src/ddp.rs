//! DDP over UDP, as WLED reads it. A frame is one stream of channel bytes;
//! it goes out in packets of at most [`MAX_DATA`] bytes, the push flag on the last one.
//!
//! | Byte | Header field |
//! |---|---|
//! | 0 | flags: version 1 (`0x40`), push (`0x01`) on the last packet of a frame |
//! | 1 | sequence, 1 to 15, the same for every packet of a frame |
//! | 2 | data type: RGB 8 bit `0x0B`, RGBW 8 bit `0x1B` |
//! | 3 | destination: 1, the default output |
//! | 4 to 7 | offset of this packet's data in the frame, bytes, big endian |
//! | 8 to 9 | length of this packet's data, bytes, big endian |

use crate::udp::{Protocol, Udp};
use crate::{Color, Limits};
use std::num::NonZeroU16;

const HEADER: usize = 10;
/// Data bytes per packet: 480 RGB or 360 RGBW pixels, as WLED expects.
const MAX_DATA: usize = 1440;
const VERSION: u8 = 0x40;
const PUSH: u8 = 0x01;
const DESTINATION: u8 = 1;

/// A DDP output: the UDP lane with DDP's packets.
pub(crate) type Ddp = Udp<Pixels>;

/// DDP's packets: the pixel colour, the frame's sequence and one packet's buffer.
pub(crate) struct Pixels {
    color: Color,
    sequence: u8,
    packet: [u8; HEADER + MAX_DATA],
}

impl Protocol for Pixels {
    type Settings = Color;
    /// Offset, length, and whether it is the frame's last packet.
    type Cut = (usize, usize, bool);

    fn new(color: Color) -> Self {
        Self {
            color,
            sequence: 0,
            packet: [0; HEADER + MAX_DATA],
        }
    }

    fn limits(&self) -> Limits {
        Limits::ddp(self.color)
    }

    fn frame(&mut self, channels: usize) -> impl Iterator<Item = Self::Cut> + use<> {
        self.sequence = next_sequence(self.sequence);
        packets(data_length(channels, self.color))
    }

    fn packet(&mut self, (offset, length, last): Self::Cut, stream: &[u8]) -> Option<&[u8]> {
        let (header, data) = self.packet.split_at_mut(HEADER);
        header.copy_from_slice(&self::header(
            self.sequence,
            self.color,
            offset,
            length,
            last,
        ));
        data.get_mut(..length)?
            .copy_from_slice(stream.get(offset..offset + length)?);
        self.packet.get(..HEADER + length)
    }
}

/// The next sequence number: 1 to 15, then 1 again. 0 means "no sequence" to WLED.
fn next_sequence(sequence: u8) -> u8 {
    sequence % 15 + 1
}

/// The channels of one pixel.
pub(crate) const fn pixel(color: Color) -> NonZeroU16 {
    let size = match color {
        Color::Rgb => NonZeroU16::new(3),
        Color::Rgbw => NonZeroU16::new(4),
    };
    match size {
        Some(size) => size,
        None => NonZeroU16::MIN,
    }
}

/// The bytes of whole pixels in `channels` channels.
fn data_length(channels: usize, color: Color) -> usize {
    let size = usize::from(pixel(color).get());
    channels / size * size
}

/// The packets for `total` bytes: offset, length, and whether it is the last.
fn packets(total: usize) -> impl Iterator<Item = (usize, usize, bool)> {
    (0..total).step_by(MAX_DATA).map(move |offset| {
        let length = MAX_DATA.min(total - offset);
        (offset, length, offset + length == total)
    })
}

/// The header of one packet.
fn header(sequence: u8, color: Color, offset: usize, length: usize, last: bool) -> [u8; HEADER] {
    let kind = match color {
        Color::Rgb => 0x0B,
        Color::Rgbw => 0x1B,
    };
    let [o0, o1, o2, o3] = u32::try_from(offset).unwrap_or(u32::MAX).to_be_bytes();
    let [l0, l1] = u16::try_from(length).unwrap_or(u16::MAX).to_be_bytes();
    let flags = if last { VERSION | PUSH } else { VERSION };
    [flags, sequence, kind, DESTINATION, o0, o1, o2, o3, l0, l1]
}
