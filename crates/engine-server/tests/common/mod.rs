//! What the wire tests share: a served engine, a client on `/api`, and a fake DMX USB Pro
//! (a pseudo terminal) whose every complete message is kept in order.

#![allow(dead_code, reason = "each test binary uses a part")]

#[allow(
    clippy::duplicate_mod,
    reason = "some test binaries also use the test support of `outputs`, which holds this file"
)]
#[path = "../../../outputs/tests/common/pseudo_terminal.rs"]
mod pseudo_terminal;

use engine::{Engine, Open, Sender};
use engine_core::{Adapter, OutputKind};
use engine_server::{Files, FxFolders, Sources, Virtual};
use futures_util::{SinkExt, Stream, StreamExt};
use outputs::Device;
use outputs::dmx_usb_pro::{DmxUsbPro, Find, MESSAGE, never_wait};
use serde_json::Value;
use serialport::{SerialPort, TTYPort};
use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, UdpSocket};
use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, PoisonError, mpsc};
use std::time::Duration;
use std::{fs, process, thread};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpSocket, TcpStream};
use tokio::sync::{oneshot, watch};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::http::header::ORIGIN;
use tokio_tungstenite::tungstenite::protocol::frame::Frame;
use tokio_tungstenite::tungstenite::protocol::frame::coding::{Data, OpCode};
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

pub type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// Every complete message the fake adapter got, in order: its 512 channels.
pub type Heard = Arc<Mutex<Vec<[u8; 512]>>>;

/// Each datagram that was sent to `socket` before this call, in order. A send returns before the
/// loopback gives its datagram to the socket, but the loopback keeps the order of the sends. So an
/// empty datagram, sent last, says that all of them are there.
pub fn arrived(socket: &UdpSocket) -> Vec<Vec<u8>> {
    socket.set_nonblocking(false).unwrap();
    let end = UdpSocket::bind("127.0.0.1:0").unwrap();
    end.send_to(&[], socket.local_addr().unwrap()).unwrap();
    let mut packet = [0; 2048];
    std::iter::from_fn(|| {
        let size = socket.recv(&mut packet).unwrap();
        (size > 0).then(|| packet[..size].to_vec())
    })
    .collect()
}

/// What a fake device tells the waits of the tests: its port heard a message, or it took a frame.
/// All fake devices share it: a wait looks again at its own condition each time.
static CHANGED: (Mutex<()>, Condvar) = (Mutex::new(()), Condvar::new());

/// Tells each wait that a fake device changed. A wait looks at its condition while it holds the
/// lock, so it cannot miss a change that comes after it looked.
pub fn changed() {
    let _held = CHANGED.0.lock().unwrap_or_else(PoisonError::into_inner);
    CHANGED.1.notify_all();
}

/// Waits until `done` is true. `done` reads what a fake device changed, and does not wait.
pub fn until(done: impl Fn() -> bool) {
    let mut held = CHANGED.0.lock().unwrap_or_else(PoisonError::into_inner);
    while !done() {
        held = CHANGED.1.wait(held).unwrap_or_else(PoisonError::into_inner);
    }
}

/// Waits until `done` is true for the messages that the fake adapter got. Each new message
/// wakes it.
pub fn heard_until(heard: &Heard, done: impl Fn(&[[u8; 512]]) -> bool) {
    until(|| done(&heard.lock().unwrap()));
}

/// Label 3, "get widget parameters", no user memory (API p.3), as the port thread asks it
/// at each new port.
const ASKED: [u8; 7] = [0x7E, 3, 2, 0, 0, 0, 0xE7];

/// Adds to `bytes` what the device wrote in one read slice. False once the device closed the
/// port: from then on each read fails at once, so a reader ends and never tries again.
fn read_open_port(end: &mut TTYPort, bytes: &mut Vec<u8>) -> bool {
    let mut chunk = [0; MESSAGE];
    match end.read(&mut chunk) {
        Ok(n) => bytes.extend_from_slice(&chunk[..n]),
        Err(error) => return matches!(error.kind(), ErrorKind::TimedOut | ErrorKind::Interrupted),
    }
    true
}

/// Reads the test's end of a fake port that the device opened, until the device closes it, and
/// keeps the channels of every full message. With no `heard`, it reads only until the widget
/// answered. A widget that `answers` break, mark and rate answers each label 3 request with
/// them. A late answer finds the port closed: the device asks again at its next port.
fn listen(end: &mut TTYPort, heard: Option<&Heard>, answers: Option<[u8; 3]>) {
    let Some(heard) = heard else {
        if let Some(settings) = answers {
            answer_first_ask(end, settings);
        }
        return;
    };
    let mut bytes = Vec::new();
    while read_open_port(end, &mut bytes) {
        // a message: 0x7E, label 6, length 513, start code 0, 512 channels, 0xE7
        while let Some(start) = bytes.iter().position(|b| *b == 0x7E) {
            bytes.drain(..start);
            if bytes.starts_with(&ASKED) {
                if let Some(settings) = answers {
                    let _ = end.write_all(&widget_answer(settings));
                }
                bytes.drain(..ASKED.len());
                continue;
            }
            if bytes.len() < MESSAGE {
                break;
            }
            if bytes[..5] == [0x7E, 6, 0x01, 0x02, 0] && bytes[MESSAGE - 1] == 0xE7 {
                heard
                    .lock()
                    .unwrap()
                    .push(bytes[5..5 + 512].try_into().unwrap());
                changed();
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
fn answer_first_ask(end: &mut TTYPort, settings: [u8; 3]) {
    let mut bytes = Vec::new();
    while read_open_port(end, &mut bytes) {
        if bytes.windows(ASKED.len()).any(|window| window == ASKED) {
            let _ = end.write_all(&widget_answer(settings));
            return;
        }
    }
}

/// The API's defaults (API p.3): break 9, mark after break 1, rate 40.
pub const DEFAULTS: [u8; 3] = [9, 1, 40];

/// A setup error is not a lost adapter. Report it before the device waits for settings.
fn fake_serial_pair() -> (TTYPort, TTYPort) {
    pseudo_terminal::pseudo_terminal()
        .expect("cannot create the fake serial pair for the DMX USB Pro")
}

/// A fake serial port for the adapter: `listen` reads its other end into `heard`, or
/// nobody reads. Its first pseudo terminal is made now: the system makes them one at a
/// time, and under load that takes seconds, which no API answer may wait for.
pub fn find(heard: Option<Heard>) -> Find {
    find_answering(heard, Some(DEFAULTS))
}

/// [`find`], for a widget that `answers` label 3 with this break, mark and rate.
pub fn find_answering(heard: Option<Heard>, answers: Option<[u8; 3]>) -> Find {
    let mut first = Some(fake_serial_pair());
    // The reader of the last port. It gives the test's end back, so a port that nobody reads
    // stays open, and full, until the device drops its finder.
    let mut reader = None;
    Box::new(move || {
        let (mut end, port) = first.take().unwrap_or_else(fake_serial_pair);
        never_wait(&port)?;
        end.set_timeout(Duration::from_millis(20))?;
        let heard = heard.clone();
        drop(reader.replace(thread::spawn(move || {
            listen(&mut end, heard.as_ref(), answers);
            end
        })));
        Ok(port)
    })
}

/// The engine's `open`: DDP as the engine opens it, adapter 1 a fake serial port whose
/// other end `listen` reads into `heard`, or nobody reads. The port of its first open
/// is made now ([`find`]). Adapter 1 is handed over once its widget answered label 3:
/// until then `take` drops every frame (#293), and these tests count each frame.
pub fn open(heard: Option<Heard>) -> Open {
    let mut first = Some(find(heard.clone()));
    Box::new(move |kind| match kind {
        OutputKind::DmxUsbPro {
            adapter: Adapter::FIRST,
        } => {
            let find = first.take().unwrap_or_else(|| find(heard.clone()));
            ready_usb(find)
        }
        OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } | OutputKind::DmxUsbPro { .. } => {
            outputs::open(kind)
        }
    })
}

/// [`open`] for an engine in virtual time ([`Virtual`]): adapter 1 is a fake DMX USB Pro that
/// waits for no link and drops no frame ([`DmxUsbPro::open_virtual`]).
pub fn open_virtual(heard: Option<Heard>) -> Open {
    let mut first = Some(find(heard.clone()));
    Box::new(move |kind| match kind {
        OutputKind::DmxUsbPro {
            adapter: Adapter::FIRST,
        } => {
            let find = first.take().unwrap_or_else(|| find(heard.clone()));
            Ok(Box::new(DmxUsbPro::open_virtual(find)?))
        }
        OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } | OutputKind::DmxUsbPro { .. } => {
            outputs::open_virtual(kind)
        }
    })
}

/// The device, once its widget answered label 3. The port thread of the device stores the answer
/// and tells nobody, so this yields until it shows ([`DmxUsbPro::open_virtual`] waits the same way).
fn ready_usb(find: Find) -> std::io::Result<Box<dyn Device>> {
    let device = DmxUsbPro::open(find)?;
    while device.reading().settings().is_none() {
        thread::yield_now();
    }
    Ok(Box::new(device))
}

/// A fake widget opened by its name, in exclusive mode. Its reader waits for each open of the
/// port and reads until that opener closes it. It keeps the master open for a second opener,
/// and ends when this and the engine's `open` are gone.
pub struct ExclusiveDmx {
    pub port: String,
    pub heard: Heard,
    opened: mpsc::Sender<()>,
}

impl ExclusiveDmx {
    pub fn new() -> (Open, Self) {
        let (mut end, port) = fake_serial_pair();
        let path = port.name().unwrap();
        drop(port);
        end.set_timeout(Duration::from_millis(20)).unwrap();
        let (opened, opens) = mpsc::channel();
        let fake = Self {
            port: path.clone(),
            heard: Heard::default(),
            opened: opened.clone(),
        };
        let heard = Arc::clone(&fake.heard);
        thread::spawn(move || {
            for () in opens {
                listen(&mut end, Some(&heard), Some(DEFAULTS));
            }
        });
        let open: Open = Box::new(move |kind| match kind {
            OutputKind::DmxUsbPro {
                adapter: Adapter::FIRST,
            } => {
                let (path, opened) = (path.clone(), opened.clone());
                ready_usb(Box::new(move || {
                    let port = serialport::new(&path, 0).open_native()?;
                    never_wait(&port)?;
                    opened.send(()).unwrap();
                    Ok(port)
                }))
            }
            OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } | OutputKind::DmxUsbPro { .. } => {
                outputs::open(kind)
            }
        });
        (open, fake)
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
    let tcp = socket.connect(address).await.unwrap();
    setsockopt(tcp.as_raw_fd(), RcvBuf, &SMALL_BUFFER).unwrap();
    let received = getsockopt(tcp.as_raw_fd(), RcvBuf).unwrap();
    assert!(
        received <= RECEIVE_BOUND,
        "receive buffer is {received} bytes"
    );
    let upgrade =
        tokio_tungstenite::client_async(format!("ws://{address}/api"), MaybeTlsStream::Plain(tcp));
    upgrade.await.unwrap().0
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
    let size = plain(socket).peek(&mut byte).await.unwrap();
    assert_eq!((size, byte), (1, [0x81]));
}

/// Consume the bytes of an already cut reply, then expect the TCP connection to end.
pub async fn reply_cut(socket: &mut Socket) -> usize {
    let tcp = plain(socket);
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
}

/// A drained, unsubscribed client gets the actual Stop close frame, not only EOF. Its code 1001
/// says that the engine stopped (@SMALL-REST).
pub async fn stop_close(socket: &mut Socket) {
    let message = socket.next().await;
    assert!(
        matches!(&message, Some(Ok(Message::Close(Some(frame)))) if u16::from(frame.code) == 1001),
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

/// [`serve`], in virtual time: each command runs 1 engine frame, and [`advance`] runs the
/// frames of a time span.
pub async fn serve_virtual(
    engine: Engine,
    sender: Sender,
    clock: Virtual,
    fixtures: Option<PathBuf>,
) -> SocketAddr {
    serve_scripts(engine, sender, clock, fixtures, FxFolders::default()).await
}

/// [`serve_virtual`], with the FX scripts of `fx_scripts`.
pub async fn serve_scripts(
    engine: Engine,
    sender: Sender,
    clock: Virtual,
    fixtures: Option<PathBuf>,
    fx_scripts: FxFolders,
) -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let files = Files {
        fixtures,
        show: None,
        song_data: None,
        musicky_setting: None,
        copies: None,
        fx_scripts,
        engine_rules: None,
        session_logs: None,
        doctor: None,
    };
    tokio::spawn(engine_server::serve_with(
        listener,
        engine,
        sender,
        Some(clock),
        Sources::default(),
        files,
        None,
        false,
        Ipv4Addr::LOCALHOST,
    ));
    address
}

/// Wait for the show writer, not for a successful save. Do not request a write.
pub async fn wait_for_saves(socket: &mut Socket) {
    let address = plain(socket).peer_addr().unwrap();
    let request =
        format!("GET /test/saved HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n");
    let mut tcp = TcpStream::connect(address).await.unwrap();
    tcp.write_all(request.as_bytes()).await.unwrap();
    let mut response = String::new();
    tcp.read_to_string(&mut response).await.unwrap();
    assert!(
        response.starts_with("HTTP/1.1 204 ")
            && matches!(response.split_once("\r\n\r\n"), Some((_, ""))),
        "GET /test/saved requires --features test-support. Expected 204, got {response:?}"
    );
}

/// Check the file after the writer finishes. Keep the same text for later comparisons.
pub fn saved_text(file: &std::path::Path, name: &str) -> String {
    let text = std::fs::read_to_string(file).unwrap_or_else(|e| panic!("{}: {e}", file.display()));
    assert!(text.contains(name), "{} lacks {name}", file.display());
    text
}

/// Writes `folder`/Friday.mp3: 1 minute of silent MPEG-1 Layer III frames at 128 kbit/s and 44.1
/// kHz, without a title tag. The song is long enough to record while it plays.
pub fn silent_mp3(folder: &std::path::Path) {
    let mut frame = [0_u8; 417];
    frame[..4].copy_from_slice(&[0xff, 0xfb, 0x90, 0]);
    std::fs::write(folder.join("Friday.mp3"), frame.repeat(2_300)).unwrap();
}

/// A new empty folder whose name starts with `name`, another one for each call: the tests of a
/// binary run side by side, also with an engine in virtual time.
pub fn new_folder(name: &str) -> PathBuf {
    static MADE: AtomicUsize = AtomicUsize::new(0);
    let made = MADE.fetch_add(1, Ordering::Relaxed);
    let folder =
        Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("{name}-{}-{made}", process::id()));
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(&folder).unwrap();
    folder
}

/// `POST` of `body` to `to`, a path with its query: all of the response.
pub async fn post(address: SocketAddr, to: &str, body: &[u8]) -> String {
    let head = format!(
        "POST {to} HTTP/1.1\r\nHost: {address}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let mut tcp = TcpStream::connect(address).await.unwrap();
    tcp.write_all(head.as_bytes()).await.unwrap();
    tcp.write_all(body).await.unwrap();
    let mut response = String::new();
    tcp.read_to_string(&mut response).await.unwrap();
    response
}

/// `POST /test/advance` with `span` milliseconds: its reply, once the engine ran the frames
/// of the span and each output wrote them.
pub async fn advance(address: SocketAddr, span: u64) -> Value {
    let response = post(address, "/test/advance", span.to_string().as_bytes()).await;
    assert!(response.starts_with("HTTP/1.1 200"), "{response}");
    let (_, body) = response.split_once("\r\n\r\n").unwrap();
    serde_json::from_str(body).unwrap()
}

/// The engine time, in milliseconds, that a wait lets pass each time that what it waits for did
/// not come yet: more than the time of a frame of an output at 44 or 60 a second.
pub const FRAME_TIME: u64 = 25;

/// The messages of a fake adapter, and the address of the engine in virtual time that sends them.
pub struct Wire {
    pub address: SocketAddr,
    pub heard: Heard,
}

impl Wire {
    /// Waits until the last message that the adapter got satisfies `wanted`. While it does not,
    /// the engine runs the frames of one more [`FRAME_TIME`].
    pub async fn until(&self, wanted: impl Fn(&[u8; 512]) -> bool) {
        while !self.heard.lock().unwrap().last().is_some_and(&wanted) {
            advance(self.address, FRAME_TIME).await;
        }
    }
}

pub async fn connect(address: SocketAddr) -> Socket {
    let upgrade = tokio_tungstenite::connect_async(format!("ws://{address}/api"));
    let (socket, _) = upgrade.await.unwrap();
    socket
}

/// A client on `/api` that sends one `Origin`, as a web page does: its socket, or the HTTP
/// status that refused the upgrade.
pub async fn connect_as(address: SocketAddr, origin: &str) -> Result<Socket, u16> {
    let mut request = format!("ws://{address}/api").into_client_request().unwrap();
    let origin = HeaderValue::from_str(origin).unwrap();
    request.headers_mut().insert(ORIGIN, origin);
    match tokio_tungstenite::connect_async(request).await {
        Ok((socket, _)) => Ok(socket),
        Err(Error::Http(response)) => Err(response.status().as_u16()),
        Err(error) => panic!("no answer to the upgrade: {error}"),
    }
}

/// Takes the one thread of the blocking pool, as a save, a device opening or another
/// client's edit being prepared does, until the returned sender is dropped.
/// A paused tokio clock moves by itself only while no blocking task runs, so this holds it still.
pub async fn busy() -> mpsc::Sender<()> {
    let (release, gate) = mpsc::channel::<()>();
    let (started, running) = tokio::sync::oneshot::channel();
    tokio::task::spawn_blocking(move || {
        let _ = started.send(());
        let _ = gate.recv();
    });
    running.await.unwrap();
    release
}

pub async fn send(socket: &mut Socket, request: &Value) {
    socket
        .send(Message::text(request.to_string()))
        .await
        .unwrap();
}

/// The next message of the engine, also a subscription update.
pub async fn message(socket: &mut (impl Stream<Item = Result<Message, Error>> + Unpin)) -> Value {
    let message = socket.next().await.unwrap().unwrap();
    serde_json::from_str(message.to_text().unwrap()).unwrap()
}

/// The reply to a request, skipping subscription updates.
pub async fn answer(socket: &mut (impl Stream<Item = Result<Message, Error>> + Unpin)) -> Value {
    loop {
        let reply = message(socket).await;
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

/// Whether `seen` has what `wanted` names: each field of an object in `wanted`, each entry
/// of an array in `wanted` and the same count of entries. A field that `wanted` does not
/// name can have any value, so a new field of the wire does not break a test.
pub fn holds(seen: &Value, wanted: &Value) -> bool {
    match (seen, wanted) {
        (Value::Object(seen), Value::Object(wanted)) => wanted
            .iter()
            .all(|(key, wanted)| seen.get(key).is_some_and(|seen| holds(seen, wanted))),
        (Value::Array(seen), Value::Array(wanted)) => {
            seen.len() == wanted.len() && seen.iter().zip(wanted).all(|(s, w)| holds(s, w))
        }
        _ => seen == wanted,
    }
}

/// Sends each of `values` to the programmer, then `Record`. Returns the answer to `Record`.
pub async fn record(socket: &mut Socket, values: &[Value]) -> Value {
    for value in values {
        let reply = command(socket, value.clone()).await;
        assert!(taken(&reply), "{value}: {reply}");
    }
    command(socket, serde_json::json!("Record")).await
}

/// Records fixture 1 at full in `colour` as a new cue stack, then releases its play. The
/// cue stack stays saved and does not play.
pub async fn saved_cue(socket: &mut Socket, colour: [u8; 3]) {
    let [red, green, blue] = colour.map(|byte| u16::from(byte) * 257);
    let fixture = serde_json::json!({"Fixture": {"fixture": 1}});
    let values = [
        serde_json::json!({"SetIntensity": {"target": fixture, "intensity": 65535}}),
        serde_json::json!({"SetColour": {"target": fixture, "red": red, "green": green, "blue": blue}}),
    ];
    let recorded = record(socket, &values).await;
    let play = &recorded["Started"]["play"];
    assert!(play.is_object(), "Record: {recorded}");
    let release = serde_json::json!({"ReleaseHold": {"play": play}});
    assert_eq!(command(socket, release).await, "Accepted");
}

/// Holds the next edit of the group `name` at its edit turn, with the gate and the front.
/// While it holds them, the receiver gives the number of turns that wait behind it. The
/// sender lets it go. The group names are unique in the tests of this process.
pub fn held_edit_turn(name: &str) -> (watch::Receiver<Option<usize>>, oneshot::Sender<()>) {
    let (waiting, behind) = watch::channel(None);
    let (release, released) = oneshot::channel();
    engine_server::hold_edit_turn(name, waiting, released);
    (behind, release)
}

/// Waits until the held edit turn holds the front and `turns` turns wait behind it. A new connection
/// takes a turn too, before its first edit.
pub async fn behind(held: &mut watch::Receiver<Option<usize>>, turns: usize) {
    held.wait_for(|waiting| *waiting >= Some(turns))
        .await
        .unwrap();
}

/// Sends each of `edits` from its own connection, in this order, and gives the connections back once
/// each edit has the base that it is prepared on. The caller keeps the one thread of the blocking pool
/// [`busy`], so no edit is admitted before it lets go: then the first one is, and it replaces the base
/// of the others. An edit is a command, or the request `Program` or `Change`. `name` is unique in the tests of this process.
pub async fn on_one_base<const N: usize>(
    address: SocketAddr,
    name: &str,
    edits: [Value; N],
) -> [Socket; N] {
    // no fixture 999 is patched, so these 2 edits are refused and change nothing
    let nothing = |group: &str| {
        let members = [serde_json::json!({"Fixture": {"fixture": 999}})];
        serde_json::json!({"Send": {"command": {"SetGroup": {"name": group, "members": members}}}})
    };
    let [first, last] = ["first", "last"].map(|part| format!("{name} {part}"));
    let (mut held, release) = held_edit_turn(&first);
    let mut holder = connect(address).await;
    send(&mut holder, &nothing(&first)).await;
    behind(&mut held, 0).await;
    let mut sockets = Vec::new();
    for edit in edits {
        let mut socket = connect(address).await;
        let request = if edit.get("Program").or(edit.get("Change")).is_some() {
            edit
        } else {
            serde_json::json!({"Send": {"command": edit}})
        };
        send(&mut socket, &request).await;
        sockets.push(socket);
        behind(&mut held, sockets.len()).await;
    }
    let mut end = connect(address).await;
    send(&mut end, &nothing(&last)).await;
    behind(&mut held, N + 1).await;
    release.send(()).unwrap();
    // the turns come in order: the last one has its base after each of the edits
    while !engine_server::handed_to_the_pool(&last) {
        tokio::task::yield_now().await;
    }
    sockets.try_into().ok().unwrap()
}

/// The most bytes of one message or frame on `/api` (#550).
pub const MOST_MESSAGE: usize = 64 * 1024 * 1024;

/// The close of a connection that sent a message or a frame above [`MOST_MESSAGE`]: code
/// 1009, "Message Too Big" (RFC 6455 section 7.4.1), and the reason.
pub fn closed_for_size() -> (u16, String) {
    (1009, "a message above 67108864 bytes".to_owned())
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
    let message = socket.next().await;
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

/// The things of a show file: Page 1, and a cue stack for each of `stacks`, with its number, its name
/// and the fixture that its cue sets to 100 %.
pub fn things(stacks: &[(u16, &str, u16)]) -> Value {
    use serde_json::json;
    let page = json!({"id": 1, "is": {"Page": {}}});
    let stacks = stacks.iter().flat_map(|(stack, name, fixture)| {
        let row = json!({"on": [{"kind": "Fixture", "id": fixture}], "what": {"Amount": {"of": "Intensity", "at": 100}}});
        [
            json!({"id": stack, "is": {"Stack": {"name": name}}}),
            json!({"id": stack, "is": {"Cue": {"stack": stack, "values": {"rows": [row]}}}}),
        ]
    });
    stacks.chain([page]).collect()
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
    let mut show = json!({"version": 2, "patch": patch, "things": things(&[]),
        "rules": {"other_end": "Reveal"},
        "modes": {key: {"maker": "Generic", "model": "Dimmer", "mode": {
            "name": "1", "channels": [{"name": "Dimmer", "declared": {"preset": "IntensityDimmer"},
                "byte": "Coarse", "default": 0, "direction": null, "ranges": []}],
            "pixels": [], "layout": null, "degrees": null,
        }}},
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
