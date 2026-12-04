//! What the wire tests share: a served engine, a client on `/api`, and a fake DMX USB Pro
//! (a pseudo terminal) whose every complete message is kept in order.

#![allow(dead_code, reason = "each test binary uses a part")]

pub mod dmx_attribution;

use dmx_attribution::TakeState;
use engine::{Adapter, Device, Engine, Open, Outcome, OutputKind, Sender};
use futures_util::{SinkExt, Stream, StreamExt};
use outputs::dmx_usb_pro::{DmxUsbPro, Find, MESSAGE, never_wait};
use serde_json::Value;
use serialport::{SerialPort, TTYPort};
use std::io::{Read, Write};
use std::net::SocketAddr;
use std::os::fd::AsRawFd;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpSocket, TcpStream};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::http::header::ORIGIN;
use tokio_tungstenite::tungstenite::protocol::Role;
use tokio_tungstenite::tungstenite::protocol::frame::Frame;
use tokio_tungstenite::tungstenite::protocol::frame::coding::{Data, OpCode};
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

/// The limit of a wait for something that must come: a guard for a test that hangs. A
/// passing test never comes near it, so no verdict depends on load (`docs/coding.md`, rule 8).
pub const HANG_GUARD: Duration = Duration::from_secs(60);

pub type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// Every complete message the fake adapter got, in order: its 512 channels.
pub type Heard = Arc<Mutex<Vec<[u8; 512]>>>;

/// A complete DMX message and the pseudo-terminal reader that received it.
#[derive(Clone, Copy)]
pub struct DmxRead {
    pub opening: usize,
    pub port: usize,
    pub ordinal: usize,
    pub at: Instant,
    pub channels: [u8; 512],
}

#[derive(Default)]
struct DmxOpening {
    succeeded: Option<bool>,
    ports: Vec<usize>,
    takes: Arc<DmxTakes>,
}

const TAKE_CAPACITY: usize = 256;
// A committed word contains six slot bytes, a presence bit, and the return code.
const HAS_SIX: u64 = 1 << 48;
const TAKE_CODE: u32 = 49;
const IN_FLIGHT: u64 = 1 << TAKE_CODE;

pub struct DmxTakes {
    calls: [AtomicU64; TAKE_CAPACITY],
    overflow: AtomicBool,
}

impl Default for DmxTakes {
    fn default() -> Self {
        Self {
            calls: [const { AtomicU64::new(0) }; TAKE_CAPACITY],
            overflow: AtomicBool::new(false),
        }
    }
}

impl DmxTakes {
    pub fn overflowed(&self) -> bool {
        self.overflow.load(Ordering::Acquire)
    }

    pub fn at(&self, ordinal: usize) -> TakeState {
        let Some(word) = ordinal.checked_sub(1).and_then(|i| self.calls.get(i)) else {
            return TakeState::NotSeen;
        };
        let word = word.load(Ordering::Acquire);
        let outcome = match word >> TAKE_CODE {
            1 => return TakeState::InFlight,
            2 => Outcome::Accepted,
            3 => Outcome::Dropped,
            4 => Outcome::Failed,
            _ => return TakeState::NotSeen,
        };
        TakeState::Returned {
            outcome,
            slots_1_to_6: (word & HAS_SIX != 0)
                .then(|| word.to_le_bytes()[..6].try_into().unwrap()),
        }
    }
}

/// This test-only wrapper forwards the USB device and records what `take` returns.
/// The opening owns one log. The lane writes each slot once and never waits for a reader.
pub struct TracedDmx {
    device: Box<dyn Device>,
    takes: Arc<DmxTakes>,
    called: usize,
}

impl TracedDmx {
    pub fn new(device: Box<dyn Device>, takes: Arc<DmxTakes>) -> Self {
        Self {
            device,
            takes,
            called: 0,
        }
    }
}

impl Device for TracedDmx {
    fn limits(&self) -> outputs::Limits {
        self.device.limits()
    }

    fn reconnects_itself(&self) -> bool {
        self.device.reconnects_itself()
    }

    fn reading(&self) -> outputs::Reading {
        self.device.reading()
    }

    fn finish_route(&mut self) {
        self.device.finish_route();
    }

    fn terminate(&mut self) {
        self.device.terminate();
    }

    fn take(&mut self, stream: &[u8]) -> Outcome {
        let Some(word) = self.takes.calls.get(self.called) else {
            self.takes.overflow.store(true, Ordering::Release);
            return self.device.take(stream);
        };
        self.called += 1;
        word.store(IN_FLIGHT, Ordering::Release);
        let outcome = self.device.take(stream);
        let code = match outcome {
            Outcome::Accepted => 2,
            Outcome::Dropped => 3,
            Outcome::Failed => 4,
        };
        let mut bytes = [0; 8];
        let six = stream.get(..6).map_or(0, |six| {
            bytes[..6].copy_from_slice(six);
            HAS_SIX
        });
        word.store(
            u64::from_le_bytes(bytes) | six | (code << TAKE_CODE),
            Ordering::Release,
        );
        outcome
    }
}

#[derive(Default)]
struct DmxLog {
    openings: Vec<DmxOpening>,
    ports: usize,
    frames: Vec<DmxRead>,
}

#[derive(Clone, Copy)]
pub struct DmxCheckpoint {
    openings: usize,
    settled: bool,
}

pub struct DmxWindow {
    pub openings: usize,
    pub port: Option<usize>,
    pub count: usize,
    pub frames: [Option<DmxRead>; 3],
    pub takes: Option<Arc<DmxTakes>>,
}

/// A capture list for a test that needs to tell old and new adapter openings apart.
#[derive(Clone, Default)]
pub struct DmxWire(Arc<Mutex<DmxLog>>);

impl DmxWire {
    pub fn checkpoint(&self) -> DmxCheckpoint {
        let log = self.0.lock().unwrap();
        DmxCheckpoint {
            openings: log.openings.len(),
            settled: log.openings.iter().all(|open| open.succeeded.is_some()),
        }
    }

    /// Identify the one successful factory call between the two observations.
    pub fn opened_since(&self, before: DmxCheckpoint) -> Option<usize> {
        let log = self.0.lock().unwrap();
        let openings = log.openings.len();
        (before.settled
            && openings == before.openings + 1
            && log.openings.last()?.succeeded == Some(true))
        .then_some(openings)
    }

    pub fn count(&self) -> usize {
        self.0.lock().unwrap().frames.len()
    }

    pub fn frame(&self, index: usize) -> Option<DmxRead> {
        self.0.lock().unwrap().frames.get(index).copied()
    }

    /// Copy the evidence so that a report or panic cannot poison the reader's lock.
    pub fn window(&self, index: usize, active: Option<usize>) -> DmxWindow {
        let log = self.0.lock().unwrap();
        let frames = [index.checked_sub(1), Some(index), index.checked_add(1)]
            .map(|i| i.and_then(|i| log.frames.get(i).copied()));
        let active = active
            .and_then(|id| id.checked_sub(1))
            .and_then(|i| log.openings.get(i));
        let port = active.and_then(|open| match open.ports.as_slice() {
            [port] => Some(*port),
            _ => None,
        });
        DmxWindow {
            openings: log.openings.len(),
            port,
            count: log.frames.len(),
            frames,
            takes: active.map(|open| open.takes.clone()),
        }
    }
}

enum Capture {
    Channels(Heard),
    Traced {
        wire: DmxWire,
        opening: usize,
        port: usize,
        ordinal: usize,
    },
}

impl Capture {
    fn record(&mut self, channels: [u8; 512]) {
        match self {
            Self::Channels(heard) => heard.lock().unwrap().push(channels),
            Self::Traced {
                wire,
                opening,
                port,
                ordinal,
            } => {
                *ordinal += 1;
                let at = Instant::now();
                wire.0.lock().unwrap().frames.push(DmxRead {
                    opening: *opening,
                    port: *port,
                    ordinal: *ordinal,
                    at,
                    channels,
                });
            }
        }
    }
}

/// Label 3, "get widget parameters", no user memory (API p.3), as the port thread asks it
/// at each new port.
const ASKED: [u8; 7] = [0x7E, 3, 2, 0, 0, 0, 0xE7];

/// Reads the test's end of the fake port and keeps the channels of every full message.
/// With no capture, nobody reads it once the widget answered: the port fills up and stays
/// full. A widget that `answers` break, mark and rate answers each label 3 request with
/// them.
fn listen(
    mut end: TTYPort,
    mut capture: Option<Capture>,
    stop: Arc<AtomicBool>,
    answers: Option<[u8; 3]>,
) {
    if capture.is_none()
        && let Some(settings) = answers
    {
        answer_first_ask(&mut end, &stop, settings);
    }
    let mut bytes = Vec::new();
    let mut chunk = [0; MESSAGE];
    while !stop.load(Ordering::Relaxed) {
        let Some(capture) = &mut capture else {
            thread::sleep(Duration::from_millis(20)); // poll
            continue;
        };
        if let Ok(n) = end.read(&mut chunk) {
            bytes.extend_from_slice(&chunk[..n]);
        }
        // a message: 0x7E, label 6, length 513, start code 0, 512 channels, 0xE7
        while let Some(start) = bytes.iter().position(|b| *b == 0x7E) {
            bytes.drain(..start);
            if bytes.starts_with(&ASKED) {
                if let Some(settings) = answers {
                    end.write_all(&widget_answer(settings)).unwrap();
                }
                bytes.drain(..ASKED.len());
                continue;
            }
            if bytes.len() < MESSAGE {
                break;
            }
            if bytes[..5] == [0x7E, 6, 0x01, 0x02, 0] && bytes[MESSAGE - 1] == 0xE7 {
                capture.record(bytes[5..5 + 512].try_into().unwrap());
                bytes.drain(..MESSAGE);
            } else {
                bytes.drain(..1);
            }
        }
    }
}

/// A widget's answer to label 3 (API p.3): firmware 1.44, then break, mark after break and
/// rate.
fn widget_answer([break_steps, mark_steps, rate]: [u8; 3]) -> [u8; 10] {
    [0x7E, 3, 5, 0, 44, 1, break_steps, mark_steps, rate, 0xE7]
}

/// Reads the test's end until the label 3 request, then answers it.
fn answer_first_ask(end: &mut TTYPort, stop: &AtomicBool, settings: [u8; 3]) {
    let mut bytes = Vec::new();
    let mut chunk = [0; ASKED.len()];
    while !stop.load(Ordering::Relaxed) {
        if let Ok(n) = end.read(&mut chunk) {
            bytes.extend_from_slice(&chunk[..n]);
        }
        if bytes.windows(ASKED.len()).any(|window| window == ASKED) {
            end.write_all(&widget_answer(settings)).unwrap();
            return;
        }
    }
}

/// The API's defaults (API p.3): break 9, mark after break 1, rate 40.
pub const DEFAULTS: [u8; 3] = [9, 1, 40];

/// A fake serial port for the adapter: `listen` reads its other end into `heard`, or
/// nobody reads. Its first pseudo terminal is made now: the system makes them one at a
/// time, and under load that takes seconds, which no API answer may wait for.
pub fn find(heard: Option<Heard>, stop: Arc<AtomicBool>) -> Find {
    find_answering(heard, stop, Some(DEFAULTS))
}

/// [`find`], for a widget that `answers` label 3 with this break, mark and rate.
pub fn find_answering(
    heard: Option<Heard>,
    stop: Arc<AtomicBool>,
    answers: Option<[u8; 3]>,
) -> Find {
    find_reading(TTYPort::pair(), stop, answers, move || {
        heard.clone().map(Capture::Channels)
    })
}

fn find_reading(
    first: serialport::Result<(TTYPort, TTYPort)>,
    stop: Arc<AtomicBool>,
    answers: Option<[u8; 3]>,
    capture: impl Fn() -> Option<Capture> + Clone + Send + 'static,
) -> Find {
    let mut first = Some(first);
    Box::new(move || {
        let (mut end, port) = first.take().unwrap_or_else(TTYPort::pair)?;
        never_wait(&port)?;
        end.set_timeout(Duration::from_millis(20))?;
        let (capture, stop) = (capture.clone(), Arc::clone(&stop));
        // The fake receiver assigns the port ID before it answers the widget request.
        thread::spawn(move || listen(end, capture(), stop, answers));
        Ok(port)
    })
}

/// The engine's `open`: DDP as the engine opens it, adapter 1 a fake serial port whose
/// other end `listen` reads into `heard`, or nobody reads. The port of its first open
/// is made now ([`find`]). Adapter 1 is handed over once its widget answered label 3:
/// until then `take` drops every frame (#293), and these tests count each frame.
pub fn open(heard: Option<Heard>, stop: Arc<AtomicBool>) -> Open {
    let mut first = Some(find(heard.clone(), Arc::clone(&stop)));
    with_first_adapter(move || {
        let find = first
            .take()
            .unwrap_or_else(|| find(heard.clone(), Arc::clone(&stop)));
        ready_usb(find)
    })
}

/// The same adapter and reader as `open`, with an ID for each factory call and port.
pub fn open_traced(wire: DmxWire, stop: Arc<AtomicBool>) -> Open {
    let mut first = Some(TTYPort::pair());
    with_first_adapter(move || {
        let (opening, takes) = {
            let mut log = wire.0.lock().unwrap();
            let open = DmxOpening::default();
            let takes = open.takes.clone();
            log.openings.push(open);
            (log.openings.len(), takes)
        };
        let reader = wire.clone();
        let find = find_reading(
            first.take().unwrap_or_else(TTYPort::pair),
            Arc::clone(&stop),
            Some(DEFAULTS),
            move || {
                let port = {
                    let mut log = reader.0.lock().unwrap();
                    log.ports += 1;
                    let port = log.ports;
                    log.openings[opening - 1].ports.push(port);
                    port
                };
                Some(Capture::Traced {
                    wire: reader.clone(),
                    opening,
                    port,
                    ordinal: 0,
                })
            },
        );
        let result = ready_usb(find);
        wire.0.lock().unwrap().openings[opening - 1].succeeded = Some(result.is_ok());
        result.map(|device| Box::new(TracedDmx::new(device, takes)) as Box<dyn Device>)
    })
}

fn with_first_adapter(
    mut open: impl FnMut() -> std::io::Result<Box<dyn Device>> + Send + 'static,
) -> Open {
    Box::new(move |kind| match kind {
        OutputKind::DmxUsbPro {
            adapter: Adapter::FIRST,
        } => open(),
        OutputKind::Ddp { .. } | OutputKind::DmxUsbPro { .. } => outputs::open(kind),
    })
}

fn ready_usb(find: Find) -> std::io::Result<Box<dyn Device>> {
    let device = DmxUsbPro::open(find)?;
    let started = Instant::now();
    while device.reading().settings().is_none() {
        let hung = started.elapsed() > HANG_GUARD; // guard
        if hung {
            let hang = "hang: the fake widget never answered";
            eprintln!("{hang}"); // the engine refuses the open and drops this text
            return Err(std::io::Error::new(std::io::ErrorKind::TimedOut, hang));
        }
        thread::sleep(Duration::from_millis(1)); // poll
    }
    Ok(Box::new(device))
}

/// A fake widget opened by its name, in exclusive mode. Keeps its master open for a
/// second opener and stops the reader even if the test panics.
pub struct ExclusiveDmx {
    pub port: String,
    pub heard: Heard,
    stop: Arc<AtomicBool>,
}

impl ExclusiveDmx {
    pub fn new() -> (Open, Self) {
        let (mut end, port) = TTYPort::pair().unwrap();
        let path = port.name().unwrap();
        drop(port);
        end.set_timeout(Duration::from_millis(20)).unwrap();
        let fake = Self {
            port: path.clone(),
            heard: Heard::default(),
            stop: Arc::default(),
        };
        let (heard, stop) = (Arc::clone(&fake.heard), Arc::clone(&fake.stop));
        thread::spawn(move || listen(end, Some(Capture::Channels(heard)), stop, Some(DEFAULTS)));
        let open: Open = Box::new(move |kind| match kind {
            OutputKind::DmxUsbPro {
                adapter: Adapter::FIRST,
            } => {
                let path = path.clone();
                ready_usb(Box::new(move || {
                    let port = serialport::new(&path, 0).open_native()?;
                    never_wait(&port)?;
                    Ok(port)
                }))
            }
            OutputKind::Ddp { .. } | OutputKind::DmxUsbPro { .. } => outputs::open(kind),
        });
        (open, fake)
    }
}

impl Drop for ExclusiveDmx {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// A receive window that cannot take one complete large reply. Set it before and
/// after connecting because macOS may resize it during the handshake.
pub const SMALL_BUFFER: usize = 4096;
/// TCP may round or grow a requested buffer even after connect. The wire tests send
/// much more than this bound and check that the large reply is actually cut short.
pub const RECEIVE_BOUND: usize = 1024 * 1024;

pub async fn connect_unread(address: SocketAddr) -> Socket {
    use nix::sys::socket::{getsockopt, setsockopt, sockopt::RcvBuf};
    let socket = TcpSocket::new_v4().unwrap();
    setsockopt(socket.as_raw_fd(), RcvBuf, &SMALL_BUFFER).unwrap();
    let tcp = tokio::time::timeout(HANG_GUARD, socket.connect(address))
        .await
        .expect("hang: TCP connect")
        .unwrap();
    setsockopt(tcp.as_raw_fd(), RcvBuf, &SMALL_BUFFER).unwrap();
    let received = getsockopt(tcp.as_raw_fd(), RcvBuf).unwrap();
    assert!(
        received <= RECEIVE_BOUND,
        "receive buffer is {received} bytes"
    );
    let upgrade =
        tokio_tungstenite::client_async(format!("ws://{address}/api"), MaybeTlsStream::Plain(tcp));
    tokio::time::timeout(HANG_GUARD, upgrade)
        .await
        .expect("hang: no upgrade")
        .unwrap()
        .0
}

fn plain(socket: &mut Socket) -> &mut TcpStream {
    let MaybeTlsStream::Plain(tcp) = socket.get_mut() else {
        unreachable!("loopback has no TLS")
    };
    tcp
}

/// Wait for a final text frame to start, without freeing space for its payload.
pub async fn reply_started(socket: &mut Socket) {
    let mut byte = [0];
    let size = tokio::time::timeout(HANG_GUARD, plain(socket).peek(&mut byte))
        .await
        .expect("hang: no reply started")
        .unwrap();
    assert_eq!((size, byte), (1, [0x81]));
}

/// Consume the bytes of an already cut reply, then expect the TCP connection to end.
pub async fn reply_cut(socket: &mut Socket) -> usize {
    let tcp = plain(socket);
    tokio::time::timeout(HANG_GUARD, async {
        let mut bytes = [0; 8192];
        let mut read = 0;
        loop {
            match tcp.read(&mut bytes).await {
                Ok(0) => return read,
                Ok(size) => read += size,
                Err(error) if error.kind() == std::io::ErrorKind::ConnectionReset => return read,
                Err(error) => panic!("read after a cut: {error}"),
            }
        }
    })
    .await
    .expect("hang: the unread socket did not end")
}

/// A drained, unsubscribed client gets the actual Stop close frame, not only EOF.
pub async fn stop_close(socket: &mut Socket) {
    let message = tokio::time::timeout(HANG_GUARD, socket.next())
        .await
        .expect("hang: no close frame");
    assert!(
        matches!(message, Some(Ok(Message::Close(None)))),
        "not a Stop close: {message:?}"
    );
}

/// Serves `engine` on a free port, the fixture library read from `fixtures`.
pub async fn serve(engine: Engine, sender: Sender, fixtures: Option<PathBuf>) -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(engine_server::serve(
        listener, engine, sender, fixtures, None,
    ));
    address
}

pub async fn connect(address: SocketAddr) -> Socket {
    let upgrade = tokio_tungstenite::connect_async(format!("ws://{address}/api"));
    let answer = tokio::time::timeout(HANG_GUARD, upgrade).await;
    let (socket, _) = answer.expect("hang: no answer to the upgrade").unwrap();
    socket
}

/// A client on `/api` that sends one `Origin`, as a web page does: its socket, or the HTTP
/// status that refused the upgrade.
pub async fn connect_as(address: SocketAddr, origin: &str) -> Result<Socket, u16> {
    let mut request = format!("ws://{address}/api").into_client_request().unwrap();
    let origin = HeaderValue::from_str(origin).unwrap();
    request.headers_mut().insert(ORIGIN, origin);
    let answer = tokio::time::timeout(HANG_GUARD, tokio_tungstenite::connect_async(request)).await;
    match answer.expect("hang: no answer to the upgrade") {
        Ok((socket, _)) => Ok(socket),
        Err(Error::Http(response)) => Err(response.status().as_u16()),
        Err(error) => panic!("no answer to the upgrade: {error}"),
    }
}

pub async fn send(socket: &mut Socket, request: &Value) {
    tokio::time::timeout(HANG_GUARD, socket.send(Message::text(request.to_string())))
        .await
        .expect("hang: the engine read nothing")
        .unwrap();
}

/// The reply to a request, skipping subscription updates.
pub async fn answer(socket: &mut (impl Stream<Item = Result<Message, Error>> + Unpin)) -> Value {
    loop {
        let message = tokio::time::timeout(HANG_GUARD, socket.next())
            .await
            .expect("hang: no reply came")
            .unwrap()
            .unwrap();
        let reply: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
        if reply.get("Changed").is_none() && reply.get("Health").is_none() {
            return reply;
        }
    }
}

pub async fn command(socket: &mut Socket, command: Value) -> Value {
    send(socket, &serde_json::json!({"Send": {"command": command}})).await;
    answer(socket).await
}

/// Whether `reply` took the command: `Accepted`, or `Grabbed` for a set.
pub fn taken(reply: &Value) -> bool {
    reply == "Accepted" || reply["Grabbed"]["grab"].is_object()
}

/// The most bytes of one message or frame on `/api` (#550).
pub const MOST_MESSAGE: usize = 1_048_576;

/// The close of a connection that sent a message or a frame above [`MOST_MESSAGE`]: code
/// 1009, "Message Too Big" (RFC 6455 section 7.4.1), and the reason.
pub fn closed_for_size() -> (u16, String) {
    (1009, "a message above 1048576 bytes".to_owned())
}

/// The JSON of `value`, padded with spaces to `size` bytes.
pub fn padded(value: &Value, size: usize) -> Vec<u8> {
    let mut bytes = value.to_string().into_bytes();
    assert!(bytes.len() <= size);
    bytes.resize(size, b' ');
    bytes
}

/// A press of universe 1, address 3 to 99, padded to one byte above [`MOST_MESSAGE`]. Nothing
/// of it may be parsed: 1/3 stays 0.
pub fn too_big() -> Vec<u8> {
    let press = serde_json::json!({"Send": {"command": {"SetChannel": {
        "channel": {"universe": 1, "address": 3},
        "value": 99,
    }}}});
    padded(&press, MOST_MESSAGE + 1)
}

/// `bytes` as one message of `kind` in two frames: all bytes but the last, then the last.
pub fn two_frames(mut bytes: Vec<u8>, kind: Data) -> [Message; 2] {
    let last = bytes.split_off(bytes.len() - 1);
    [
        Message::Frame(Frame::message(bytes, OpCode::Data(kind), false)),
        Message::Frame(Frame::message(last, OpCode::Data(Data::Continue), true)),
    ]
}

/// The next message of `socket`, a close frame: its code and reason.
pub async fn closed(
    socket: &mut (impl Stream<Item = Result<Message, Error>> + Unpin),
) -> (u16, String) {
    let message = tokio::time::timeout(HANG_GUARD, socket.next())
        .await
        .expect("hang: nothing came");
    match message {
        Some(Ok(Message::Close(Some(frame)))) => (u16::from(frame.code), frame.reason.to_string()),
        other => panic!("not a close frame with a code: {other:?}"),
    }
}

/// The upgrade request of `/api`, with one `Origin` or none.
pub fn upgrade(address: SocketAddr, origin: Option<&str>) -> String {
    let origin = origin.map(|origin| format!("Origin: {origin}\r\n"));
    format!(
        "GET /api HTTP/1.1\r\nHost: {address}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
         Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n{}\r\n",
        origin.unwrap_or_default()
    )
}

/// A client on `/api` that sent the upgrade request itself: it then sends frames that the
/// library does not send, each masked (RFC 6455 section 5.3).
pub async fn raw(address: SocketAddr) -> TcpStream {
    let mut tcp = TcpStream::connect(address).await.unwrap();
    tcp.write_all(upgrade(address, None).as_bytes())
        .await
        .unwrap();
    // the answer ends with an empty line, and the engine sends nothing before a request
    let mut answer = Vec::new();
    while !answer.ends_with(b"\r\n\r\n") {
        let byte = tokio::time::timeout(HANG_GUARD, tcp.read_u8())
            .await
            .expect("hang: no upgrade came");
        answer.push(byte.unwrap());
    }
    assert!(
        answer.starts_with(b"HTTP/1.1 101"),
        "{}",
        String::from_utf8_lossy(&answer)
    );
    tcp
}

/// The header of a final frame from a client: `opcode`, a payload of `length` bytes, the
/// mask bit set, the mask 0 (RFC 6455 section 5.2): the payload goes as it is.
pub fn header(opcode: u8, length: u64) -> Vec<u8> {
    let mut header = vec![0x80 | opcode];
    match length {
        0..=125 => header.push(0x80 | u8::try_from(length).unwrap()),
        126..=0xFFFF => {
            header.push(0x80 | 126);
            header.extend(u16::try_from(length).unwrap().to_be_bytes());
        }
        _ => {
            header.push(0x80 | 127);
            header.extend(length.to_be_bytes());
        }
    }
    header.extend([0; 4]);
    header
}

/// The rest of a [`raw`] client, read as a client reads it.
pub async fn read_raw(tcp: TcpStream) -> Socket {
    WebSocketStream::from_raw_socket(MaybeTlsStream::Plain(tcp), Role::Client, None).await
}

pub const LARGE_SHOW_GROUPS: usize = 640;
const FIXTURES: usize = 512;
pub const LARGE_REPLY: usize = 8 * 1024 * 1024;

/// A normal show whose single `Query` reply cannot fit in the stock TCP buffers. Every
/// group names all 512 single-channel dimmers. Universe 1 and fixture 1 stay free.
pub fn seed_large_show(path: &std::path::Path) {
    use serde_json::json;
    use std::io::BufWriter;
    let key = "Generic / Dimmer / 1";
    let patch: Vec<_> = (1..=FIXTURES)
        .map(|i| {
            json!({"fixture": i + 1, "name": format!("Dimmer {i}"), "mode": key,
            "at": {"universe": 2, "address": i}, "first": i + 1})
        })
        .collect();
    let members: Vec<_> = (1..=FIXTURES)
        .map(|i| json!({"Fixture": {"fixture": i + 1}}))
        .collect();
    let members = serde_json::to_string(&members).unwrap();
    let mut file = BufWriter::new(std::fs::File::create(path).unwrap());
    let mut show = json!({"patch": patch, "looks": [],
        "rules": {"brightness": "Latest", "other_end": "Reveal"},
        "modes": {key: {"maker": "Generic", "model": "Dimmer", "mode": {
            "name": "1", "channels": [{"name": "Dimmer", "declared": {"preset": "IntensityDimmer"},
                "byte": "Coarse", "default": 0, "direction": null, "ranges": []}],
            "pixels": [], "layout": null, "degrees": null,
        }}}, "outputs": [],
    })
    .to_string();
    assert_eq!(show.pop(), Some('}'));
    write!(file, "{show},\"groups\":[").unwrap();
    for i in 1..=LARGE_SHOW_GROUPS {
        if i != 1 {
            write!(file, ",").unwrap();
        }
        write!(file, "{{\"name\":\"Group {i}\",\"members\":{members}}}").unwrap();
    }
    write!(file, "]}}").unwrap();
    file.flush().unwrap();
}
