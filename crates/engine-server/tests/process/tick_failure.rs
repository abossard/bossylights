//! The production server and process exit path, with the real tick unwound on request.

#[path = "child.rs"]
mod child;
#[path = "../common/mod.rs"]
mod wire;

use wire::HANG_GUARD;

use child::{Running, exited, stderr};
use engine::{Engine, Universes};
use futures_util::{SinkExt, StreamExt};
use outputs::{Device, Limits, Outcome};
use serde_json::{Value, json};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::SocketAddr;
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::{Error, Message, error::ProtocolError};

// Only this unit-test executable reads the child marker. The normal engine has no fault input.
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
            while !life.failed() {
                thread::sleep(Duration::from_millis(1)); // poll the published failure
            }
            println!("{FAILED}");
        }
    });
    Ok((engine, sender))
}

/// The child prints its address after obtaining the machine's slot. No deadline runs before that.
async fn child_listening() -> (Running, mpsc::UnboundedReceiver<String>, SocketAddr) {
    let test = thread::current().name().unwrap().to_owned();
    let mut child = Running::new(
        Command::new(std::env::current_exe().unwrap())
            .args(["--exact", &test, "--nocapture"])
            .env(CHILD, "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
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
        let settings = super::settings(&["--listen".into(), "127.0.0.1:0".into()]).unwrap();
        super::run(settings, stepped).await;
        return;
    }
    let (mut child, mut lines, address) = child_listening().await;
    let stuck = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let live = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let mut packet = [0; 1500];
    tokio::time::timeout(HANG_GUARD, async {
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
    })
    .await
    .expect("hang: the engine must close its sockets after the tick unwinds");
    let status = exited(&mut child);
    let diagnostic = stderr(&mut child);
    assert_eq!(status.code(), Some(1), "{diagnostic}");
    assert!(
        diagnostic.contains("injected tick failure at a test wake"),
        "{diagnostic}"
    );
    assert!(
        diagnostic.contains("bossylights-engine: the tick thread failed"),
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

/// Plan #591, row P2: a client that sent part of an HTTP request does not hold the exit of a
/// process whose tick failed.
#[tokio::test]
async fn a_half_request_does_not_hold_the_exit_of_a_failed_tick() {
    if std::env::var_os(CHILD).is_some() {
        let settings = super::settings(&["--listen".into(), "127.0.0.1:0".into()]).unwrap();
        super::run(settings, stepped).await;
        return;
    }
    let (mut child, _lines, address) = child_listening().await;
    let mut half = TcpStream::connect(address).await.unwrap();
    half.write_all(b"G").await.unwrap();
    // a whole answer on a new client: the engine accepted H and read its byte
    let response = tokio::time::timeout(HANG_GUARD, health(address)).await;
    let response = response.expect("hang: no health").unwrap();
    assert_eq!(
        response.split_whitespace().nth(1),
        Some("200"),
        "{response}"
    );
    child.0.stdin.take().unwrap().write_all(&[1]).unwrap();
    let status = exited(&mut child);
    let diagnostic = stderr(&mut child);
    assert_eq!(status.code(), Some(1), "{diagnostic}");
    drop(half);
}
