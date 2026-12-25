//! Reads the DDP frames of an output from a UDP socket, each with the time when the system
//! received it. So a reader that wakes late changes no time.

use nix::errno::Errno;
use nix::sys::socket::{ControlMessageOwned, MsgFlags, SockaddrIn, recvmsg, setsockopt, sockopt};
use nix::sys::time::{TimeVal, TimeValLike as _};
use std::io::IoSliceMut;
use std::net::UdpSocket;
use std::os::fd::AsRawFd as _;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const HEADER: usize = 10;
/// The flag of the last packet of a frame.
const PUSH: u8 = 0x01;
/// The longest time until the reader sees that it must stop.
const LOOK: Duration = Duration::from_millis(50);

/// A socket for [`read`]. The system gives each packet its time from the first one on.
pub fn open() -> std::io::Result<UdpSocket> {
    let socket = UdpSocket::bind("127.0.0.1:0")?;
    setsockopt(socket.as_raw_fd(), sockopt::ReceiveTimestamp, &true)?;
    Ok(socket)
}

/// Gives `frame` the time and the channels of the first packet of each frame, until `stop`. The
/// answer is the count of the places where a packet is missing. `socket` comes from [`open`].
pub fn read(
    socket: &UdpSocket,
    stop: &AtomicBool,
    mut frame: impl FnMut(Instant, &[u8]),
) -> Result<u64, String> {
    let fd = socket.as_raw_fd();
    socket
        .set_read_timeout(Some(LOOK))
        .map_err(|error| error.to_string())?;
    let mut order = Order::default();
    let mut lost = 0;
    let mut packet = [0; 1500];
    let mut control = nix::cmsg_space!(TimeVal);
    while !stop.load(Ordering::Relaxed) {
        let mut buffers = [IoSliceMut::new(&mut packet)];
        let received =
            recvmsg::<SockaddrIn>(fd, &mut buffers, Some(&mut control), MsgFlags::empty());
        let message = match received {
            Ok(message) => message,
            Err(Errno::EAGAIN | Errno::EINTR) => continue,
            Err(error) => return Err(error.to_string()),
        };
        let (now, wall) = (Instant::now(), SystemTime::now());
        let stamp = message.cmsgs().find_map(|control| {
            if let ControlMessageOwned::ScmTimestamp(stamp) = control {
                u64::try_from(stamp.num_microseconds()).ok()
            } else {
                None
            }
        });
        let stamp = stamp.ok_or("a packet has no time stamp of the system")?;
        let length = message.bytes;
        let wall = wall.duration_since(UNIX_EPOCH).unwrap_or_default();
        // How long the packet waited for this thread, on the clock that has the stamp.
        let waited = wall.saturating_sub(Duration::from_micros(stamp));
        let at = now.checked_sub(waited).ok_or("a time stamp is too old")?;
        let packet = &packet[..length];
        let (place, missing) = order.next(packet);
        lost += missing;
        if place == Some(0) {
            frame(at, &packet[HEADER..]);
        }
    }
    Ok(lost)
}

/// The place of the next packet.
#[derive(Default)]
struct Order {
    sequence: Option<u8>,
    /// The offset of the next packet of the frame, `None` after its last one.
    offset: Option<u32>,
}

impl Order {
    /// The offset of `packet` in its frame, `None` when it is no DDP packet, and how many places
    /// before it miss a packet.
    fn next(&mut self, packet: &[u8]) -> (Option<u32>, u64) {
        let Some(&[flags, sequence, _, _, o0, o1, o2, o3, l0, l1]) = packet.first_chunk::<HEADER>()
        else {
            return (None, 1);
        };
        let offset = u32::from_be_bytes([o0, o1, o2, o3]);
        let missing = if offset == 0 {
            let skips = self.sequence.is_some_and(|last| sequence != last % 15 + 1);
            u64::from(self.offset.is_some()) + u64::from(skips)
        } else {
            u64::from(self.offset != Some(offset) || self.sequence != Some(sequence))
        };
        self.sequence = Some(sequence);
        let length = u32::from(u16::from_be_bytes([l0, l1]));
        self.offset = (flags & PUSH == 0).then_some(offset + length);
        (Some(offset), missing)
    }
}
