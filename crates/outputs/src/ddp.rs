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
#[cfg(test)]
use {
    crate::udp::{CLEAN, Link, Reopen, SOCKET_THREAD},
    crate::{Device, Outcome},
    std::io::{self, ErrorKind},
    std::sync::{Arc, atomic::Ordering},
    std::thread,
    std::time::Duration,
};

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

#[cfg(test)]
#[expect(clippy::unwrap_used, reason = "a test that cannot set itself up fails")]
mod tests {
    use super::*;

    /// A link that fails every send the same way, and says on which thread it was dropped:
    /// 0 not yet, 1 the socket thread, 2 another.
    struct Fails(ErrorKind, Arc<std::sync::atomic::AtomicU8>);
    impl Link for Fails {
        fn send(&mut self, _: &[u8]) -> io::Result<usize> {
            Err(self.0.into())
        }
    }
    impl Drop for Fails {
        fn drop(&mut self) {
            let on_socket_thread = thread::current().name() == Some(SOCKET_THREAD);
            self.1
                .store(if on_socket_thread { 1 } else { 2 }, Ordering::SeqCst);
        }
    }

    /// A link that sends, counting what it was given.
    struct Counts(Arc<std::sync::atomic::AtomicUsize>);
    impl Link for Counts {
        fn send(&mut self, packet: &[u8]) -> io::Result<usize> {
            self.0.fetch_add(1, Ordering::SeqCst);
            Ok(packet.len())
        }
    }

    #[test]
    fn a_broken_socket_is_replaced_once_off_the_output_thread() {
        let sent = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let opened = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let reopen: Reopen = {
            let (sent, opened) = (Arc::clone(&sent), Arc::clone(&opened));
            Box::new(move || {
                opened.fetch_add(1, Ordering::SeqCst);
                Ok(Box::new(Counts(Arc::clone(&sent))) as Box<dyn Link>)
            })
        };
        let dropped = Arc::new(std::sync::atomic::AtomicU8::new(0));
        let mut ddp = Ddp::with(
            Some(Box::new(Fails(
                ErrorKind::AddrNotAvailable,
                Arc::clone(&dropped),
            ))),
            reopen,
            Color::Rgb,
        )
        .unwrap();
        let frame = [0; engine_core::ADDRESSES];
        assert_eq!(
            ddp.take(&frame),
            Outcome::Failed,
            "the old socket is broken"
        );
        let started = std::time::Instant::now();
        while ddp.take(&frame) != Outcome::Accepted {
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "never replaced"
            ); // guard
            thread::yield_now();
        }
        assert_eq!(
            opened.load(Ordering::SeqCst),
            1,
            "opened once, however many frames failed meanwhile"
        );
        assert!(
            sent.load(Ordering::SeqCst) > 0,
            "the new socket carries the frames"
        );
        drop(ddp);
        let started = std::time::Instant::now();
        while dropped.load(Ordering::SeqCst) == 0 {
            assert!(started.elapsed() < Duration::from_secs(10), "never dropped"); // guard
            thread::yield_now();
        }
        assert_eq!(
            dropped.load(Ordering::SeqCst),
            1,
            "the broken socket is closed and freed on the socket thread"
        );
    }

    /// A socket the system refuses at the start is opened by the socket thread, never by
    /// the engine: frames fail until then, then `CLEAN` frames prove it, as after a
    /// refusal (`docs/engine.md`, each output's states).
    #[test]
    fn an_output_whose_socket_did_not_open_is_opened_by_its_own_thread() {
        let opened = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let sent = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let reopen: Reopen = {
            let (opened, sent) = (Arc::clone(&opened), Arc::clone(&sent));
            Box::new(move || {
                if opened.fetch_add(1, Ordering::SeqCst) == 0 {
                    return Err(ErrorKind::NetworkUnreachable.into());
                }
                Ok(Box::new(Counts(Arc::clone(&sent))) as Box<dyn Link>)
            })
        };
        let mut ddp = Ddp::with(None, reopen, Color::Rgb).unwrap();
        let frame = [0; engine_core::ADDRESSES];
        let (mut seen, started) = (vec![], std::time::Instant::now());
        while seen.last() != Some(&Outcome::Accepted) {
            assert!(started.elapsed() < Duration::from_secs(10), "{seen:?}"); // guard
            seen.push(ddp.take(&frame));
            thread::yield_now();
        }
        let failed = seen.iter().filter(|o| **o == Outcome::Failed).count();
        let clean = usize::try_from(CLEAN).unwrap();
        assert!(failed >= clean - 1, "{failed} failed");
        assert_eq!(
            opened.load(Ordering::SeqCst),
            2,
            "one failed open, one retry"
        );
        assert_eq!(
            sent.load(Ordering::SeqCst),
            clean,
            "the proving frames went out"
        );
    }
}
