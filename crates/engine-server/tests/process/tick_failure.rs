//! The engine server in a child process, with the real tick unwound on request.

use super::child::{Running, exited, stderr};
use super::usb::pseudo_terminal::start;
use crate::common as wire;
use crate::test_text::test_names;

use engine::Engine;
use engine_core::Outcome;
use engine_core::Universes;
use futures_util::{SinkExt, StreamExt};
use outputs::{Device, Limits};
use serde_json::{Value, json};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::SocketAddr;
use std::process::{Command, Stdio};
use std::thread;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::{Error, Message, error::ProtocolError};

// Only this test executable reads the child marker. The engine program has no fault input.
const CHILD: &str = "BOSSYLIGHTS_PROCESS_TEST_CHILD";
const FAILED: &str = "test observed TickFailed";

/// A device driver that never returns from the write the parent receives. Only the
/// first DDP lane is wrapped. The second can still send any frame the tick hands it.
struct StuckWrite(Box<dyn Device>);

impl Device for StuckWrite {
    fn limits(&self) -> Limits {
        self.0.limits()
    }

    fn reconnects_itself(&self) -> bool {
        self.0.reconnects_itself()
    }

    fn take(&mut self, stream: &[u8]) -> Outcome {
        let outcome = self.0.take(stream);
        if stream.first() == Some(&91) {
            loop {
                thread::park();
            }
        }
        outcome
    }
}

fn stepped(universes: Universes) -> io::Result<(Engine, engine::Sender)> {
    let mut first = true;
    let open = move |kind| -> io::Result<Box<dyn Device>> {
        let device = outputs::open(kind)?;
        Ok(if std::mem::take(&mut first) {
            Box::new(StuckWrite(device))
        } else {
            device
        })
    };
    let (engine, sender, wakes) = Engine::start_stepped(universes, Box::new(open))?;
    let life = engine.tick_status();
    thread::spawn(move || {
        let mut trigger = [0];
        if io::stdin().read_exact(&mut trigger).is_ok() {
            wakes.fail_tick();
            // No wake comes again once the tick thread ended, and it ends after it published the
            // failure.
            while wakes.wake().is_ok() {}
            assert!(life.failed());
            println!("{FAILED}");
        }
    });
    Ok((engine, sender))
}

/// The child: the engine server on a free port, with the tick that the test unwinds. It
/// ends as the engine program ends after a failed tick: the error on stderr, exit code 1.
async fn child() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let listening = listener.local_addr().unwrap();
    let (engine, sender) = stepped(Universes::new(4).unwrap()).unwrap();
    println!("listening on http://{listening}, 4 universes");
    // On the heap: in a debug build the future of the server is too large for the stack
    // of a test thread.
    let served = Box::pin(engine_server::serve_on(
        listener, engine, sender, None, None, None,
    ))
    .await;
    let error = served
        .err()
        .expect("the server ends only when the tick fails");
    assert!(
        error
            .get_ref()
            .is_some_and(|error| error.is::<engine::TickFailed>()),
        "{error}"
    );
    eprintln!("{error}");
    std::process::exit(1);
}

/// The child prints its address after obtaining the machine's slot. No deadline runs before that.
async fn child_listening() -> (Running, mpsc::UnboundedReceiver<String>, SocketAddr) {
    let test = thread::current().name().unwrap().to_owned();
    let mut child = Running::new(
        start(
            Command::new(std::env::current_exe().unwrap())
                .args(["--exact", &test, "--nocapture"])
                .env(CHILD, "1")
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped()),
        )
        .unwrap(),
    );
    let stdout = child.0.stdout.take().unwrap();
    let (send, mut lines) = mpsc::unbounded_channel();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if send.send(line).is_err() {
                break;
            }
        }
    });
    while let Some(line) = lines.recv().await {
        if let Some((_, rest)) = line.split_once("listening on http://") {
            let (address, _) = rest.split_once(',').unwrap();
            return (child, lines, address.parse().unwrap());
        }
    }
    panic!("child did not listen: {}", stderr(&mut child));
}

/// A closed listener or an HTTP connection closed before replying is unavailable.
async fn health(address: SocketAddr) -> io::Result<String> {
    let mut socket = TcpStream::connect(address).await?;
    let request = format!("GET /health HTTP/1.0\r\nHost: {address}\r\n\r\n");
    socket.write_all(request.as_bytes()).await?;
    let mut response = String::new();
    socket.read_to_string(&mut response).await?;
    Ok(response)
}

fn level(value: u8) -> Value {
    json!({"SetChannel":{"channel":{"universe":1,"address":1},"value":value}})
}

/// One RGB universe is a single pushed DDP packet at byte offset zero, with 510 data bytes.
fn channel_one(packet: &[u8]) -> u8 {
    assert_eq!(packet.len(), 520);
    assert_eq!(packet[0], 0x41);
    assert!((1..=15).contains(&packet[1]));
    assert_eq!(packet[2..10], [0x0b, 1, 0, 0, 0, 0, 1, 254]);
    assert!(packet[11..].iter().all(|byte| *byte == 0));
    packet[10]
}

fn disconnected(kind: io::ErrorKind) -> bool {
    matches!(
        kind,
        io::ErrorKind::UnexpectedEof
            | io::ErrorKind::ConnectionReset
            | io::ErrorKind::ConnectionAborted
            | io::ErrorKind::BrokenPipe
    )
}

/// Both clients read a Query before the fault, so no subscription traffic is buffered.
async fn closed(mut socket: wire::Socket) {
    while let Some(message) = socket.next().await {
        let message = match message {
            Ok(message) => message,
            Err(error) => {
                assert!(
                    matches!(
                        &error,
                        Error::ConnectionClosed
                            | Error::AlreadyClosed
                            | Error::Protocol(ProtocolError::ResetWithoutClosingHandshake)
                    ) || matches!(&error, Error::Io(io) if disconnected(io.kind())),
                    "invalid WebSocket response after tick failure: {error}"
                );
                return;
            }
        };
        match message {
            Message::Close(_) => return,
            Message::Text(text) => {
                assert_eq!(serde_json::from_str::<Value>(&text).unwrap(), "Failed")
            }
            Message::Ping(_) | Message::Pong(_) => {}
            other @ (Message::Binary(_) | Message::Frame(_)) => {
                panic!("unexpected message after tick failure: {other:?}")
            }
        }
    }
}

#[tokio::test]
async fn an_unwound_tick_closes_clients_and_exits_without_replacing_the_last_frame() {
    if std::env::var_os(CHILD).is_some() {
        child().await;
    }
    let (mut child, mut lines, address) = child_listening().await;
    let stuck = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let live = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let mut packet = [0; 1500];
    let response = health(address).await.unwrap();
    assert_eq!(response.split_whitespace().nth(1), Some("200"));
    assert!(response.ends_with("\r\n\r\nok"));
    let mut writer = wire::connect(address).await;
    let mut observer = wire::connect(address).await;
    for socket in [&mut writer, &mut observer] {
        wire::send(socket, &json!("Query")).await;
        assert!(wire::answer(socket).await["Picture"].is_object());
    }
    for (output, socket) in [(1, &stuck), (2, &live)] {
        let configure = json!({"SetOutput":{"output":output,
            "kind":{"Ddp":{"address":socket.local_addr().unwrap().to_string(),"color":"Rgb"}},
            "universes":{"first":1,"count":1},"rate":"30"}});
        assert_eq!(wire::command(&mut writer, configure).await, "Accepted");
    }
    assert_eq!(wire::command(&mut writer, level(91)).await, "Accepted");
    for socket in [&stuck, &live] {
        loop {
            let size = socket.recv(&mut packet).await.unwrap();
            if channel_one(&packet[..size]) == 91 {
                break;
            }
        }
    }
    child.0.stdin.take().unwrap().write_all(&[1]).unwrap();
    while let Some(line) = lines.recv().await {
        if line.ends_with(FAILED) {
            break;
        }
    }
    // The failure is published or the process has already exited.
    let probe = json!({"Send":{"command":level(217)}});
    let _ = tokio::join!(
        writer.send(Message::text(probe.to_string())),
        observer.send(Message::text(json!("Stop").to_string())),
    );
    match health(address).await {
        Ok(response) if !response.is_empty() => {
            assert_eq!(
                response.split_whitespace().nth(1),
                Some("503"),
                "{response}"
            );
        }
        Ok(_) => {}
        Err(error) => assert!(
            error.kind() == io::ErrorKind::ConnectionRefused || disconnected(error.kind()),
            "{error}"
        ),
    }
    tokio::join!(closed(writer), closed(observer));
    let status = exited(&mut child);
    let diagnostic = stderr(&mut child);
    assert_eq!(status.code(), Some(1), "{diagnostic}");
    assert!(
        diagnostic.contains("injected tick failure at a test wake"),
        "{diagnostic}"
    );
    assert!(
        diagnostic.contains(&engine::TickFailed.to_string()),
        "{diagnostic}"
    );
    // All sends finished when the process exited. Drain any frames already queued by loopback.
    for socket in [stuck, live] {
        let socket = socket.into_std().unwrap();
        loop {
            match socket.recv(&mut packet) {
                Ok(size) => assert_eq!(channel_one(&packet[..size]), 91),
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => break,
                Err(error) => panic!("cannot read final DDP frame: {error}"),
            }
        }
    }
}

/// The unit test of the same name in `main.rs` has its successor in this file: the moved
/// test.
#[test]
fn the_unit_test_of_an_unwound_tick_has_its_successor_here() {
    let successor = "an_unwound_tick_closes_clients_and_exits_without_replacing_the_last_frame";
    assert!(
        test_names(include_str!("tick_failure.rs")).contains(&successor),
        "process/tick_failure.rs has the test {successor}, the successor of the unit test {successor}"
    );
}
