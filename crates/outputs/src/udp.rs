//! One lane for every protocol over UDP (DDP). Each is a [`Protocol`]:
//! a calculation that cuts a frame into packets and writes each into its own buffer. The
//! lane is the action: it sends each packet on a connected, non-blocking socket, ends the
//! frame at the first failed send, keeps the health machine and the socket thread that
//! opens and drops sockets off the output thread. Both machines: `docs/design/outputs.md`.

use crate::{Device, Limits, Outcome};
use std::io::{self, ErrorKind};
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// A protocol's packets: everything it knows, nothing it sends.
pub(crate) trait Protocol: Send {
    /// What an output of this protocol is set with.
    type Settings;
    /// Where one packet of a frame lies in the stream.
    type Cut: Copy;

    fn new(settings: Self::Settings) -> Self;

    fn limits(&self) -> Limits;

    /// Starts the next frame of `channels` channels: its packets, in the order they go out.
    fn frame(&mut self, channels: usize) -> impl Iterator<Item = Self::Cut> + use<Self>;

    /// Writes the packet at `cut` into the protocol's own buffer. `None` cannot happen: a cut
    /// of the frame fits the buffer and the stream.
    fn packet(&mut self, cut: Self::Cut, stream: &[u8]) -> Option<&[u8]>;

    /// Ends the stream for good: how many closing frames `frame` and `packet` make now,
    /// each sent as a frame of no channels. Most protocols just go quiet.
    fn stop(&mut self) -> u8 {
        0
    }

    /// A send found nobody there or a broken socket. Most protocols carry on.
    fn lost(&mut self) {}
}

/// Frames that must go out without a refusal before a device that refused counts as there
/// again. The host reports a refusal once per answer and rate-limits them, so one clean
/// frame proves nothing.
pub(crate) const CLEAN: u32 = 30;
/// How long the socket thread waits before it tries to open a socket again.
const REOPEN_EVERY: Duration = Duration::from_millis(500);

/// How often the last frame of a stream goes out, and the time between 2 of them.
const LAST_FRAMES: u8 = 3;
const LAST_FRAME_EVERY: Duration = Duration::from_millis(10);

/// What a failed send means.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Fault {
    /// The link is busy: the frame is dropped, nothing is wrong.
    Busy,
    /// The host answers that nothing listens or the device cannot be reached.
    DeviceNotThere,
    /// The socket is no good any more (a new address, a network that went): open another.
    SocketBroken,
}

#[cfg(target_os = "linux")]
const NO_BUFFERS: i32 = 105;
#[cfg(target_os = "macos")]
const NO_BUFFERS: i32 = 55;
#[cfg(not(any(target_os = "linux", target_os = "macos")))]
const NO_BUFFERS: i32 = -1;

/// The host found no answer on the link (no ARP reply): the device is off or gone.
#[cfg(target_os = "linux")]
const HOST_DOWN: i32 = 112;
#[cfg(target_os = "macos")]
const HOST_DOWN: i32 = 64;
#[cfg(not(any(target_os = "linux", target_os = "macos")))]
const HOST_DOWN: i32 = -1;

/// The table of send errors. A calculation.
fn fault(error: &io::Error) -> Fault {
    match error.raw_os_error() {
        Some(NO_BUFFERS) => return Fault::Busy,
        Some(HOST_DOWN) => return Fault::DeviceNotThere,
        _ => {}
    }
    let kind = error.kind();
    if kind == ErrorKind::WouldBlock {
        Fault::Busy
    } else if matches!(
        kind,
        ErrorKind::ConnectionRefused | ErrorKind::HostUnreachable
    ) {
        Fault::DeviceNotThere
    } else {
        Fault::SocketBroken
    }
}

/// How a UDP output is doing. The engine sees it only as each frame's [`Outcome`].
///
/// ```text
/// [*] --> Running --not there--> Proving --CLEAN frames sent--> Running
///            |                      |  ^------- not there ------+
///            +---broken--> Reopening <--broken--+
///                             |
///                             +--new socket--> Proving
/// ```
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Health {
    /// Frames go out. The device does not answer: running means sent.
    Running,
    /// The device refused; `clean` frames went out since without a refusal.
    Proving { clean: u32 },
    /// The socket broke; a new one was asked for and has not come yet.
    Reopening,
}

/// What happened in one `take`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Event {
    /// Every packet of the frame went out whole.
    Sent,
    /// A send failed.
    Failed(Fault),
    /// The socket thread handed over a new socket.
    NewSocket,
}

/// What a transition asks the caller to do.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Ask {
    Nothing,
    /// Wake the socket thread to open a new socket.
    NewSocket,
}

/// The one transition function of a UDP output: a calculation.
fn next(health: Health, event: Event) -> (Health, Ask) {
    use Fault::{Busy, DeviceNotThere, SocketBroken};
    match (health, event) {
        (Health::Reopening, Event::NewSocket) => (Health::Proving { clean: 0 }, Ask::Nothing),
        (Health::Reopening, _) => (Health::Reopening, Ask::Nothing),
        (_, Event::Failed(SocketBroken)) => (Health::Reopening, Ask::NewSocket),
        (_, Event::Failed(DeviceNotThere)) => (Health::Proving { clean: 0 }, Ask::Nothing),
        (Health::Proving { clean }, Event::Sent) if clean + 1 >= CLEAN => {
            (Health::Running, Ask::Nothing)
        }
        (Health::Proving { clean }, Event::Sent) => {
            (Health::Proving { clean: clean + 1 }, Ask::Nothing)
        }
        (same, Event::Failed(Busy) | Event::NewSocket) | (same @ Health::Running, Event::Sent) => {
            (same, Ask::Nothing)
        }
    }
}

/// Whether `event` lost the device: nobody there or a broken socket. A busy link only
/// drops the frame.
const fn lost(event: Event) -> bool {
    match event {
        Event::Failed(Fault::DeviceNotThere | Fault::SocketBroken) => true,
        Event::Sent | Event::Failed(Fault::Busy) | Event::NewSocket => false,
    }
}

/// What the engine is told after `event` left the output `health`.
const fn outcome(health: Health, event: Event) -> Outcome {
    match (health, event) {
        (_, Event::Failed(Fault::Busy)) => Outcome::Dropped,
        (Health::Running, _) => Outcome::Accepted,
        (Health::Proving { .. } | Health::Reopening, _) => Outcome::Failed,
    }
}

/// What a UDP output sends through: a connected UDP socket, or a test's own.
pub(crate) trait Link: Send {
    fn send(&mut self, packet: &[u8]) -> io::Result<usize>;
}

impl Link for UdpSocket {
    fn send(&mut self, packet: &[u8]) -> io::Result<usize> {
        UdpSocket::send(self, packet)
    }
}

/// Opens a new link when the socket broke. Runs on the socket thread.
pub(crate) type Reopen = Box<dyn FnMut() -> io::Result<Box<dyn Link>> + Send>;

/// A socket that sends to `address`. For a device on this computer it listens only on `127.0.0.1`, so
/// macOS does not ask if the program may accept connections.
fn socket(address: SocketAddrV4) -> io::Result<Box<dyn Link>> {
    let listen = if address.ip().is_loopback() {
        Ipv4Addr::LOCALHOST
    } else {
        Ipv4Addr::UNSPECIFIED
    };
    let socket = UdpSocket::bind(SocketAddrV4::new(listen, 0))?;
    socket.connect(address)?;
    socket.set_nonblocking(true)?;
    Ok(Box::new(socket))
}

/// What the output thread or `drop` asks of the socket thread. One value: a stop is
/// never overwritten by an ask for a socket.
const ASK_NOTHING: u8 = 0;
const ASK_SOCKET: u8 = 1;
const ASK_STOP: u8 = 2;

struct Shared {
    ask: AtomicU8,
    /// The socket thread is in its loop: whatever its start-up allocated is done.
    ready: AtomicBool,
}

/// What the socket thread is doing. Every pair: `docs/design/outputs.md`.
///
/// ```text
/// [*] --> Idle --asked--> Opening --opened--> Idle
/// Opening --open failed--> Retrying --wait over--> Opening
/// any --stop--> Stopping
/// ```
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    /// Waits for an ask.
    Idle,
    /// Opens a new socket now.
    Opening,
    /// The last open failed `with`; waits [`REOPEN_EVERY`], then opens again. The cause
    /// stays here: no reader outside this crate yet (#265 carries causes to the API).
    Retrying { with: ErrorKind },
    /// Ends: frees the spent sockets and returns.
    Stopping,
}

/// What the socket thread heard or did.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Turn {
    /// The output thread asked for a new socket.
    Asked,
    /// A new socket opened and was handed over.
    Opened,
    /// Opening failed.
    OpenFailed(ErrorKind),
    /// [`REOPEN_EVERY`] passed, or a wake cut it short.
    WaitOver,
    /// `drop` asked it to stop.
    Stop,
}

/// The one transition function of the socket thread: a calculation.
const fn next_phase(phase: Phase, turn: Turn) -> Phase {
    match (phase, turn) {
        (_, Turn::Stop) | (Phase::Stopping, _) => Phase::Stopping,
        (Phase::Idle, Turn::Asked) | (Phase::Retrying { .. }, Turn::WaitOver) => Phase::Opening,
        (Phase::Opening, Turn::Opened) => Phase::Idle,
        (Phase::Opening, Turn::OpenFailed(with)) => Phase::Retrying { with },
        // Asked once per broken socket; an ask while opening is that same ask.
        (same @ (Phase::Idle | Phase::Opening | Phase::Retrying { .. }), _) => same,
    }
}

/// The link of an output whose socket did not open yet: every send says so, without
/// allocating, and the output stays reopening until the socket thread hands one over.
struct NoSocket;

impl Link for NoSocket {
    fn send(&mut self, _: &[u8]) -> io::Result<usize> {
        Err(ErrorKind::NotConnected.into())
    }
}

/// A UDP output: a connected, non-blocking UDP socket and its [`Protocol`]. A
/// broken socket is replaced by one the socket thread opens, and dropped there, off the
/// output thread. The socket thread is the one owner of every reopen, also of a socket
/// that did not open at the start.
pub(crate) struct Udp<P: Protocol> {
    pub(crate) link: Box<dyn Link>,
    protocol: P,
    health: Health,
    renewed: rtrb::Consumer<Box<dyn Link>>,
    /// The socket a new one replaced, back to the socket thread to be closed and freed.
    spent: rtrb::Producer<Box<dyn Link>>,
    shared: Arc<Shared>,
    thread: JoinHandle<()>,
}

impl<P: Protocol> Udp<P> {
    /// Opens a socket to `address`. A socket the system refuses now is opened by the
    /// socket thread later: frames fail until then. Fails on port 0 and when the system
    /// refuses a thread. Off the output thread.
    pub(crate) fn open(address: SocketAddrV4, settings: P::Settings) -> io::Result<Self> {
        if address.port() == 0 {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "no port"));
        }
        Self::with(
            socket(address).ok(),
            Box::new(move || socket(address)),
            settings,
        )
    }

    pub(crate) fn with(
        link: Option<Box<dyn Link>>,
        mut reopen: Reopen,
        settings: P::Settings,
    ) -> io::Result<Self> {
        let (link, health, first) = match link {
            Some(link) => (link, Health::Running, Phase::Idle),
            None => (
                Box::new(NoSocket) as Box<dyn Link>,
                Health::Reopening,
                Phase::Opening,
            ),
        };
        let shared = Arc::new(Shared {
            ask: AtomicU8::new(ASK_NOTHING),
            ready: AtomicBool::new(false),
        });
        let (mut give, renewed) = rtrb::RingBuffer::new(1);
        let (spent, mut close) = rtrb::RingBuffer::<Box<dyn Link>>::new(1);
        let thread = {
            let shared = Arc::clone(&shared);
            thread::Builder::new()
                .name(SOCKET_THREAD.into())
                .spawn(move || {
                    thread::park_timeout(Duration::ZERO); // sets up the park state
                    shared.ready.store(true, Ordering::Release);
                    let heard = || match shared.ask.load(Ordering::Acquire) {
                        ASK_STOP => Some(Turn::Stop),
                        ASK_SOCKET => Some(Turn::Asked),
                        _ => None,
                    };
                    let mut phase = first;
                    loop {
                        let turn = match (phase, heard()) {
                            (Phase::Stopping, _) => break,
                            (_, Some(Turn::Stop)) => Turn::Stop,
                            (Phase::Idle, Some(asked)) => {
                                let _ = shared.ask.compare_exchange(
                                    ASK_SOCKET,
                                    ASK_NOTHING,
                                    Ordering::AcqRel,
                                    Ordering::Acquire,
                                );
                                asked
                            }
                            (Phase::Idle, None) => {
                                thread::park();
                                continue;
                            }
                            (Phase::Opening, _) => {
                                // The socket the last new one replaced: `take` handed it
                                // back before it asked again.
                                while close.pop().is_ok() {}
                                match reopen() {
                                    Ok(link) => {
                                        let _ = give.push(link);
                                        Turn::Opened
                                    }
                                    Err(error) => Turn::OpenFailed(error.kind()),
                                }
                            }
                            (Phase::Retrying { .. }, _) => {
                                thread::park_timeout(REOPEN_EVERY);
                                Turn::WaitOver
                            }
                        };
                        phase = next_phase(phase, turn);
                    }
                    while close.pop().is_ok() {}
                })?
        };
        while !shared.ready.load(Ordering::Acquire) {
            thread::yield_now();
        }
        Ok(Self {
            link,
            protocol: P::new(settings),
            health,
            renewed,
            spent,
            shared,
            thread,
        })
    }

    /// Takes the new socket, if one came, and hands the old one back to be dropped.
    fn renew(&mut self) {
        if let Ok(link) = self.renewed.pop() {
            let old = std::mem::replace(&mut self.link, link);
            // Never full: one socket comes per ask, and the socket thread empties `spent`
            // before it opens the next.
            let _ = self.spent.push(old);
            self.health = next(self.health, Event::NewSocket).0;
        }
    }

    /// Sends the frame as packets; stops at the first that fails.
    fn send(&mut self, stream: &[u8]) -> Event {
        for cut in self.protocol.frame(stream.len()) {
            let Some(packet) = self.protocol.packet(cut, stream) else {
                return Event::Failed(Fault::SocketBroken);
            };
            match self.link.send(packet) {
                Ok(sent) if sent == packet.len() => {}
                Ok(_) => return Event::Failed(Fault::DeviceNotThere),
                Err(error) => return Event::Failed(fault(&error)),
            }
        }
        Event::Sent
    }
}

/// The name of the thread that opens and drops sockets.
pub(crate) const SOCKET_THREAD: &str = "udp-socket";

impl<P: Protocol> Drop for Udp<P> {
    fn drop(&mut self) {
        self.shared.ask.store(ASK_STOP, Ordering::Release);
        self.thread.thread().unpark();
    }
}

impl<P: Protocol> Device for Udp<P> {
    fn reconnects_itself(&self) -> bool {
        true
    }

    fn limits(&self) -> Limits {
        self.protocol.limits()
    }

    /// Sends the protocol's closing frames back to back. Best effort: a busy link drops
    /// the rest of a closing frame as it would any frame's.
    fn terminate(&mut self) {
        for _ in 0..self.protocol.stop() {
            let _ = self.take(&[]);
        }
    }

    #[expect(
        clippy::disallowed_methods,
        reason = "only off the output thread, and after its loop"
    )]
    fn take_last(&mut self, stream: &[u8]) {
        for frame in 0..LAST_FRAMES {
            if frame > 0 {
                thread::sleep(LAST_FRAME_EVERY);
            }
            self.take(stream);
        }
    }

    /// Sends the frame as packets. A busy link drops the rest of the frame. A device that
    /// refused stays failed until `CLEAN` frames went out without a refusal. Running means
    /// frames were sent: the device does not answer.
    fn take(&mut self, stream: &[u8]) -> Outcome {
        self.renew();
        let event = self.send(stream);
        if lost(event) {
            self.protocol.lost();
        }
        let (health, ask) = next(self.health, event);
        self.health = health;
        if ask == Ask::NewSocket {
            let _ = self.shared.ask.compare_exchange(
                ASK_NOTHING,
                ASK_SOCKET,
                Ordering::AcqRel,
                Ordering::Acquire,
            );
            self.thread.thread().unpark();
        }
        outcome(health, event)
    }
}
