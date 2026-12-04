//! What the wire tests share: a served engine, a client on `/api`, and a fake DMX USB Pro
//! (a pseudo terminal) whose every complete message is kept in order.

#![allow(dead_code, reason = "each test binary uses a part")]

use engine::{Adapter, Device, Engine, Open, OutputKind, Sender};
use futures_util::{SinkExt, Stream, StreamExt};
use outputs::dmx_usb_pro::{DmxUsbPro, Find, MESSAGE, never_wait};
use serde_json::Value;
use serialport::{SerialPort, TTYPort};
use std::io::{Read, Write};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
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

/// Label 3, "get widget parameters", no user memory (API p.3), as the port thread asks it
/// at each new port.
const ASKED: [u8; 7] = [0x7E, 3, 2, 0, 0, 0, 0xE7];

/// Reads the test's end of the fake port and keeps the channels of every full message.
/// With no `heard`, nobody reads it once the widget answered: the port fills up and stays
/// full. A widget that `answers` break, mark and rate answers each label 3 request with
/// them.
fn listen(mut end: TTYPort, heard: Option<Heard>, stop: Arc<AtomicBool>, answers: Option<[u8; 3]>) {
    if heard.is_none()
        && let Some(settings) = answers
    {
        answer_first_ask(&mut end, &stop, settings);
    }
    let mut bytes = Vec::new();
    let mut chunk = [0; MESSAGE];
    while !stop.load(Ordering::Relaxed) {
        let Some(heard) = &heard else {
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
                heard
                    .lock()
                    .unwrap()
                    .push(bytes[5..5 + 512].try_into().unwrap());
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
    let mut first = Some(TTYPort::pair());
    Box::new(move || {
        let (mut end, port) = first.take().unwrap_or_else(TTYPort::pair)?;
        never_wait(&port)?;
        end.set_timeout(Duration::from_millis(20))?;
        let (heard, stop) = (heard.clone(), Arc::clone(&stop));
        thread::spawn(move || listen(end, heard, stop, answers));
        Ok(port)
    })
}

/// The engine's `open`: DDP as the engine opens it, adapter 1 a fake serial port whose
/// other end `listen` reads into `heard`, or nobody reads. The port of its first open
/// is made now ([`find`]). Adapter 1 is handed over once its widget answered label 3:
/// until then `take` drops every frame (#293), and these tests count each frame.
pub fn open(heard: Option<Heard>, stop: Arc<AtomicBool>) -> Open {
    let mut first = Some(find(heard.clone(), Arc::clone(&stop)));
    Box::new(move |kind| match kind {
        OutputKind::DmxUsbPro {
            adapter: Adapter::FIRST,
        } => {
            let find = first
                .take()
                .unwrap_or_else(|| find(heard.clone(), Arc::clone(&stop)));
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
            Ok(Box::new(device) as Box<dyn Device>)
        }
        OutputKind::Ddp { .. } | OutputKind::DmxUsbPro { .. } => outputs::open(kind),
    })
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
