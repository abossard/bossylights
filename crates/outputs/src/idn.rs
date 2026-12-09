//! IDN (ILDA Digital Network) for lasers over UDP, as `docs/design/outputs-idn.md` reads
//! ILDA's papers. A frame is a route of points, 7 channels each: X coarse and fine, Y coarse
//! and fine, red, green, blue. It goes out as one discrete frame in one datagram; the
//! projector draws it at the output's points a second and repeats it until the next. A
//! laser is dark on doubt: it starts disarmed and sends empty frames until its [`Arm`] is
//! armed, and a failed send disarms it.
//!
//! | Byte | Field |
//! |---|---|
//! | 0 to 3 | Hello: command `40`, client group 0, sequence |
//! | 4 to 5 | total size of the channel message, from byte 4 |
//! | 6 to 7 | content: channel message, config follows, channel 0, chunk type frame |
//! | 8 to 11 | timestamp, µs |
//! | 12 to 15 | config: 4 words of tags, routing, default service, discrete mode |
//! | 16 to 31 | tags: X 16 bits, Y 16 bits, red, green, blue, void |
//! | 32 to 35 | chunk: flags 0, duration in µs (24 bits) |
//! | 36 on | points: X, Y signed, red, green, blue |

use crate::udp::{Link, Protocol, Udp};
use crate::{Device, Limits};
use std::io;
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};
use std::num::NonZeroU16;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

/// The port a projector listens on.
pub const PORT: u16 = 7255;

/// Channels of one point.
const POINT: usize = 7;
const HELLO: usize = 4;
/// Channel message header, config, tags and chunk header.
const MESSAGE_HEAD: usize = 32;
const CHUNK: usize = 4;
/// The largest channel message.
const MESSAGE_MOST: usize = 65_280;
/// The most points in one frame.
const POINTS_MOST: usize = (MESSAGE_MOST - MESSAGE_HEAD) / POINT;
const PACKET_MOST: usize = HELLO + MESSAGE_HEAD + POINTS_MOST * POINT;

const CHANNEL_MESSAGE: u8 = 0x40;
const CLOSE_SESSION: u8 = 0x44;
/// Content: a channel message (`80`), config follows (`40`), channel 0.
const CONTENT: u8 = 0xC0;
const FRAME_CHUNK: u8 = 0x02;
const VOID_CHUNK: u8 = 0x00;
/// 4 words of tags, routing, the default service, discrete mode.
const OPEN: [u8; 4] = [4, 0x01, 0, 0x02];
/// No tags, close, no service, no mode.
const CLOSE: [u8; 4] = [0, 0x02, 0, 0];
/// X 16 bits, Y 16 bits, red 638 nm, green 532 nm, blue 460 nm, void.
const TAGS: [u8; 16] = [
    0x42, 0x00, 0x40, 0x10, 0x42, 0x10, 0x40, 0x10, 0x52, 0x7E, 0x52, 0x14, 0x51, 0xCC, 0x00, 0x00,
];
/// Flips a coordinate's top bit: a channel word, centre 32,768, becomes IDN's signed value.
const SIGN: u8 = 0x80;

/// How many points a second the projector draws: 1,000 to 100,000. Fewer would make the
/// longest frame overflow its 24-bit duration; every projector plays 100,000 (S 3.1).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PointRate(u32);

impl PointRate {
    /// 30,000 a second, as ILDA's samples.
    pub const DEFAULT: Self = Self(30_000);

    /// The rate `value`, if it is 1,000 to 100,000.
    pub const fn new(value: u32) -> Option<Self> {
        if value < 1_000 || value > 100_000 {
            None
        } else {
            Some(Self(value))
        }
    }

    /// Its number.
    pub const fn get(self) -> u32 {
        self.0
    }
}

/// Whether a laser may draw. Every pair: the table in `tests` and `outputs-idn.md`.
///
/// ```text
/// [*] --> Disarmed --arm--> Armed --disarm, lost--> Disarmed
/// ```
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Safety {
    /// Empty frames only.
    Disarmed,
    /// Frames are drawn.
    Armed,
}

/// What changes a laser's safety.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Order {
    Arm,
    Disarm,
    /// A send failed: nobody listens, or the socket broke.
    Lost,
}

/// The one transition function of the safety: a calculation.
const fn next_safety(safety: Safety, order: Order) -> Safety {
    match (safety, order) {
        (Safety::Disarmed | Safety::Armed, Order::Arm) => Safety::Armed,
        (Safety::Disarmed | Safety::Armed, Order::Disarm | Order::Lost) => Safety::Disarmed,
    }
}

/// The safety of one output, shared by it and its [`Arm`]: one atomic.
struct Shared(AtomicBool);

impl Shared {
    fn get(&self) -> Safety {
        if self.0.load(Ordering::Relaxed) {
            Safety::Armed
        } else {
            Safety::Disarmed
        }
    }

    fn order(&self, order: Order) {
        let armed = next_safety(self.get(), order) == Safety::Armed;
        self.0.store(armed, Ordering::Relaxed);
    }
}

/// Arms and disarms one IDN output, from any thread. The output starts disarmed and
/// disarms itself when a send fails.
pub struct Arm(Arc<Shared>);

impl Arm {
    /// The next frame is drawn.
    pub fn arm(&self) {
        self.0.order(Order::Arm);
    }

    /// The next frame is empty.
    pub fn disarm(&self) {
        self.0.order(Order::Disarm);
    }

    /// Whether the output draws.
    pub fn armed(&self) -> bool {
        self.0.get() == Safety::Armed
    }
}

/// Opens an IDN output that sends each frame to the projector at `to`, drawn at `points`
/// a second, and its [`Arm`]. Fails on port 0 and on an address that is not one projector.
/// Off the output thread.
pub fn open(to: SocketAddrV4, points: PointRate) -> io::Result<(Box<dyn Device>, Arm)> {
    let ip = to.ip();
    if to.port() == 0 {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "no port"));
    }
    if ip.is_broadcast() || ip.is_multicast() || ip.is_unspecified() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "IDN goes to one projector",
        ));
    }
    let shared = Arc::new(Shared(AtomicBool::new(false)));
    let settings = Settings {
        points,
        safety: Arc::clone(&shared),
    };
    let device = Idn::with(socket(to).ok(), Box::new(move || socket(to)), settings)?;
    Ok((Box::new(device), Arm(shared)))
}

/// A connected, non-blocking socket whose send buffer holds the largest message: macOS
/// refuses a datagram over 9,216 bytes by default.
fn socket(to: SocketAddrV4) -> io::Result<Box<dyn Link>> {
    use socket2::{Domain, Socket, Type};
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(socket2::Protocol::UDP))?;
    socket.set_send_buffer_size(PACKET_MOST)?;
    socket.bind(&SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0).into())?;
    socket.connect(&to.into())?;
    socket.set_nonblocking(true)?;
    Ok(Box::new(UdpSocket::from(socket)))
}

/// An IDN output: the UDP lane with IDN messages.
type Idn = Udp<Frames>;

/// What an IDN output is set with.
pub(crate) struct Settings {
    points: PointRate,
    safety: Arc<Shared>,
}

/// Where an output's channel is. Every pair: the table in `tests` and `outputs-idn.md`.
///
/// ```text
/// [*] --> Open --terminate--> Closing --frame--> Closed
/// ```
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Channel {
    /// Frames go out.
    Open,
    /// The next frame closes the channel and the session.
    Closing,
    /// Silent for good.
    Closed,
}

/// What happens to a channel.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Event {
    Frame,
    /// The output is removed or the engine stops.
    Terminate,
}

/// What a frame of the channel sends.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Sends {
    /// One frame message: the points, or an empty frame.
    Frame,
    /// Close the channel, then the session.
    Close,
    Nothing,
}

/// The one transition function of a channel: a calculation.
const fn next(channel: Channel, event: Event) -> (Channel, Sends) {
    match (channel, event) {
        (Channel::Open, Event::Frame) => (Channel::Open, Sends::Frame),
        (Channel::Open | Channel::Closing, Event::Terminate) => (Channel::Closing, Sends::Nothing),
        (Channel::Closing, Event::Frame) => (Channel::Closed, Sends::Close),
        (Channel::Closed, Event::Frame | Event::Terminate) => (Channel::Closed, Sends::Nothing),
    }
}

/// The closing frames a channel still sends.
const fn closing_left(channel: Channel) -> u8 {
    match channel {
        Channel::Closing => 1,
        Channel::Open | Channel::Closed => 0,
    }
}

/// One datagram of a frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Cut {
    /// A frame of this many points.
    Points(usize),
    /// A frame of no points: nothing is drawn.
    Empty,
    CloseChannel,
    CloseSession,
}

/// What a frame message holds, for a laser that is `safety` and a stream of `points`.
const fn shown(safety: Safety, points: usize) -> Cut {
    match safety {
        Safety::Armed if points >= 2 => Cut::Points(points),
        Safety::Armed | Safety::Disarmed => Cut::Empty,
    }
}

/// The frame's duration in µs: the first point is the start, not drawn (S 6.2).
fn duration(points: usize, rate: PointRate) -> u32 {
    let segments = u64::try_from(points.saturating_sub(1)).unwrap_or(u64::MAX);
    u32::try_from(segments * 1_000_000 / u64::from(rate.get())).unwrap_or(u32::MAX)
}

/// Writes the datagram of `cut` into `packet`: its length. `None` cannot happen: the packet
/// holds the largest frame and the stream holds every point of the cut.
fn write(
    packet: &mut [u8],
    cut: Cut,
    sequence: u16,
    timestamp: u32,
    rate: PointRate,
    stream: &[u8],
) -> Option<usize> {
    let [high, low] = sequence.to_be_bytes();
    let time = timestamp.to_be_bytes();
    let points = match cut {
        Cut::Points(points) => points,
        Cut::Empty | Cut::CloseChannel | Cut::CloseSession => 0,
    };
    let [_, d1, d2, d3] = duration(points, rate).to_be_bytes();
    let frame = message_head(MESSAGE_HEAD + points * POINT, FRAME_CHUNK, time)?;
    let close = message_head(MESSAGE_HEAD - TAGS.len() - CHUNK, VOID_CHUNK, time)?;
    let message = [CHANNEL_MESSAGE, 0, high, low];
    let fields: [&[u8]; 5] = match cut {
        Cut::CloseSession => [&[CLOSE_SESSION, 0, high, low], &[], &[], &[], &[]],
        Cut::CloseChannel => [&message, &close, &CLOSE, &[], &[]],
        // The chunk: flags 0, the duration in its low 24 bits.
        Cut::Empty | Cut::Points(_) => [&message, &frame, &OPEN, &TAGS, &[0, d1, d2, d3]],
    };
    let mut length = 0;
    for (byte, value) in packet.iter_mut().zip(fields.into_iter().flatten()) {
        *byte = *value;
        length += 1;
    }
    let samples = packet.get_mut(length..length + points * POINT)?;
    let from = stream.get(..points * POINT)?;
    for (index, (sample, point)) in samples
        .as_chunks_mut::<POINT>()
        .0
        .iter_mut()
        .zip(from.as_chunks::<POINT>().0)
        .enumerate()
    {
        let [x_high, x_low, y_high, y_low, red, green, blue] = *point.first_chunk()?;
        // The first point is the start: not drawn (S 6.2), and sent dark.
        let [red, green, blue] = if index == 0 {
            [0; 3]
        } else {
            [red, green, blue]
        };
        sample.copy_from_slice(&[x_high ^ SIGN, x_low, y_high ^ SIGN, y_low, red, green, blue]);
    }
    Some(length + points * POINT)
}

/// A channel message header: its total size, content with config following, channel 0,
/// the chunk type, and the timestamp.
fn message_head(size: usize, chunk: u8, timestamp: [u8; 4]) -> Option<[u8; 8]> {
    let [high, low] = u16::try_from(size).ok()?.to_be_bytes();
    let [t0, t1, t2, t3] = timestamp;
    Some([high, low, CONTENT, chunk, t0, t1, t2, t3])
}

/// IDN's messages: the arm, the channel, the sequence and one datagram's buffer. Made at
/// open: a frame allocates nothing.
pub(crate) struct Frames {
    rate: PointRate,
    safety: Arc<Shared>,
    channel: Channel,
    sequence: u16,
    opened: Instant,
    /// The timestamp of this frame's messages.
    timestamp: u32,
    packet: Box<[u8]>,
}

impl Protocol for Frames {
    type Settings = Settings;
    type Cut = Cut;

    fn new(settings: Settings) -> Self {
        Self {
            rate: settings.points,
            safety: settings.safety,
            channel: Channel::Open,
            sequence: 0,
            opened: Instant::now(),
            timestamp: 0,
            packet: vec![0; PACKET_MOST].into_boxed_slice(),
        }
    }

    /// Whole points, at most 9,321: one message.
    fn limits(&self) -> Limits {
        Limits {
            channels: (POINTS_MOST * POINT) as u32,
            whole: NonZeroU16::new(POINT as u16).unwrap_or(NonZeroU16::MIN),
            ..Limits::RAW
        }
    }

    /// Reads the clock: the frame's timestamp.
    fn frame(&mut self, channels: usize) -> impl Iterator<Item = Cut> + use<> {
        let (channel, sends) = next(self.channel, Event::Frame);
        self.channel = channel;
        self.timestamp = micros(self.opened);
        let points = (channels / POINT).min(POINTS_MOST);
        let cuts = match sends {
            Sends::Frame => [Some(shown(self.safety.get(), points)), None],
            Sends::Close => [Some(Cut::CloseChannel), Some(Cut::CloseSession)],
            Sends::Nothing => [None, None],
        };
        cuts.into_iter().flatten()
    }

    fn packet(&mut self, cut: Cut, stream: &[u8]) -> Option<&[u8]> {
        let sequence = self.sequence;
        self.sequence = sequence.wrapping_add(1);
        let length = write(
            &mut self.packet,
            cut,
            sequence,
            self.timestamp,
            self.rate,
            stream,
        )?;
        self.packet.get(..length)
    }

    fn stop(&mut self) -> u8 {
        self.channel = next(self.channel, Event::Terminate).0;
        closing_left(self.channel)
    }

    fn lost(&mut self) {
        self.safety.order(Order::Lost);
    }
}

/// µs since `opened`, wrapping as IDN's timestamp does.
fn micros(opened: Instant) -> u32 {
    // The low 32 bits: IDN's timestamp wraps every 71 minutes.
    opened.elapsed().as_micros() as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_point_rate_is_1000_to_100000() {
        // (value, a rate)
        let cases = [
            (0, false),
            (999, false),
            (1_000, true),
            (30_000, true),
            (100_000, true),
            (100_001, false),
            (u32::MAX, false),
        ];
        for (value, valid) in cases {
            assert_eq!(
                PointRate::new(value).map(PointRate::get),
                valid.then_some(value),
                "{value}"
            );
        }
        assert_eq!(PointRate::DEFAULT.get(), 30_000);
    }

    #[test]
    fn a_frame_holds_at_most_9321_points_in_whole_points() {
        // 32 bytes of header, config, tags and chunk, 7 a point, at most 65,280: S 2.1.
        assert_eq!(POINTS_MOST, 9_321);
        // The largest datagram: Hello 4, head 32, 9,321 points of 7.
        assert_eq!(PACKET_MOST, 65_283);
        let frames = Frames::new(Settings {
            points: PointRate::DEFAULT,
            safety: Arc::new(Shared(AtomicBool::new(false))),
        });
        let limits = frames.limits();
        assert_eq!(limits.channels, 65_247);
        assert_eq!(limits.whole.get(), 7);
        assert_eq!(limits.rate, Limits::RAW.rate);
    }
}
