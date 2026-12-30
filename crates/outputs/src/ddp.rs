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
//!
//! [`answered`] asks the network for its DDP devices: a query (`0x02`) for the JSON status
//! (destination 251). Each device answers with a reply (`0x04`) from its IP address.

use crate::network::Facts;
use crate::udp::{Protocol, Udp};
use crate::{Color, Limits};
use nix::ifaddrs::getifaddrs;
use nix::net::if_::InterfaceFlags;
use serde_json::Value;
use std::collections::BTreeMap;
use std::io;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::num::NonZeroU16;
use std::time::{Duration, Instant};

const HEADER: usize = 10;
/// Data bytes per packet: 480 RGB or 360 RGBW pixels, as WLED expects.
const MAX_DATA: usize = 1440;
const VERSION: u8 = 0x40;
/// The bits of byte 0 that give the version.
const VERSION_BITS: u8 = 0xC0;
const PUSH: u8 = 0x01;
const QUERY: u8 = 0x02;
const REPLY: u8 = 0x04;
const DESTINATION: u8 = 1;
/// The destination of the JSON status of a device.
const STATUS: u8 = 251;
/// The port that a DDP device listens on.
pub(crate) const PORT: u16 = 4048;
/// How long [`answered`] waits for the replies to its query.
const ANSWER_WITHIN: Duration = Duration::from_secs(1);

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

/// The DDP devices that answer a status query within [`ANSWER_WITHIN`]: the IP address of each reply
/// with what it says. A reply has no number of LEDs. The query goes to the broadcast address
/// of each network interface. None when the network cannot be asked.
pub(crate) fn answered() -> BTreeMap<SocketAddrV4, Facts> {
    asked().unwrap_or_default()
}

/// Sends the status query, then keeps the source of each status reply until
/// [`ANSWER_WITHIN`] ends or the socket fails.
fn asked() -> io::Result<BTreeMap<SocketAddrV4, Facts>> {
    let socket = UdpSocket::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0))?;
    socket.set_broadcast(true)?;
    let query = [VERSION | QUERY, 0, 0, STATUS, 0, 0, 0, 0, 0, 0];
    for to in broadcasts() {
        // A network that refuses the query hides no device of another network.
        let _ = socket.send_to(&query, to);
    }
    let until = Instant::now() + ANSWER_WITHIN;
    let mut devices = BTreeMap::new();
    let mut reply = [0; HEADER + MAX_DATA];
    while let Some(left) = until
        .checked_duration_since(Instant::now())
        .filter(|left| !left.is_zero())
    {
        socket.set_read_timeout(Some(left))?;
        let Ok((size, from)) = socket.recv_from(&mut reply) else {
            break;
        };
        if let (Some(packet), SocketAddr::V4(from)) = (reply.get(..size), from)
            && is_status(packet)
        {
            devices.insert(from, facts(packet).unwrap_or_default());
        }
    }
    Ok(devices)
}

/// The model and the maker in a status reply: `{"status": {"mod": "LED Matrix", "man": "Maker"}}`.
fn facts(packet: &[u8]) -> Option<Facts> {
    let reply: Value = serde_json::from_slice(packet.get(HEADER..)?).ok()?;
    let status = reply.get("status")?;
    Some(Facts {
        name: text(status, "mod"),
        maker: text(status, "man"),
        leds: None,
    })
}

/// The text at `key`. Empty when it has none.
pub(crate) fn text(of: &Value, key: &str) -> String {
    let text = of.get(key).and_then(Value::as_str);
    text.unwrap_or_default().to_owned()
}

/// Whether the engine can connect to the devices of the network: not in a test with [`TEST_BROADCAST`].
pub(crate) fn is_real_network() -> bool {
    #[cfg(debug_assertions)]
    let is_test = std::env::var_os(TEST_BROADCAST).is_some();
    #[cfg(not(debug_assertions))]
    let is_test = false;
    !is_test
}

/// Whether a packet is the status reply of a device: version 1, Reply, destination 251.
fn is_status(packet: &[u8]) -> bool {
    matches!(packet, [flags, _, _, STATUS, _, _, _, _, _, _, ..] if flags & VERSION_BITS == VERSION && flags & REPLY != 0)
}

/// Where the status query goes: the broadcast address of each network interface that is
/// up, on [`PORT`]. A debug build with [`TEST_BROADCAST`] sends it only to that address.
fn broadcasts() -> Vec<SocketAddrV4> {
    #[cfg(debug_assertions)]
    if let Some(test) = std::env::var_os(TEST_BROADCAST) {
        return test
            .to_str()
            .and_then(|to| to.parse().ok())
            .into_iter()
            .collect();
    }
    let Ok(interfaces) = getifaddrs() else {
        return Vec::new();
    };
    interfaces
        .filter(|interface| {
            interface
                .flags
                .contains(InterfaceFlags::IFF_UP | InterfaceFlags::IFF_BROADCAST)
        })
        .filter_map(|interface| {
            let broadcast = SocketAddrV4::from(*interface.broadcast?.as_sockaddr_in()?);
            Some(SocketAddrV4::new(*broadcast.ip(), PORT))
        })
        .collect()
}

/// The address that stands for the broadcast address of the network in a test, for a
/// debug build only.
#[cfg(debug_assertions)]
const TEST_BROADCAST: &str = "BOSSYLIGHTS_TEST_BROADCAST";
