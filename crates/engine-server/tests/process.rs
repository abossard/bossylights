//! The engine process: one per machine and port, and an orderly stop over the API.

use futures_util::{SinkExt, StreamExt};
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::thread;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;

/// An engine process, killed when the test ends however it ends.
struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn engine(listen: &str) -> Running {
    start(listen, false)
}

fn start(listen: &str, unwind: bool) -> Running {
    let mut command = Command::new(env!("CARGO_BIN_EXE_bossylights-engine"));
    command
        .args(["--listen", listen])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if unwind {
        command.env("BOSSYLIGHTS_TEST_TICK_UNWIND", "1");
    }
    Running(command.spawn().unwrap())
}

/// Waits for the "listening on http://<address>, ..." line, so the engine holds its port.
/// The address it listens on.
fn listening(Running(engine): &mut Running) -> String {
    let mut line = String::new();
    BufReader::new(engine.stdout.as_mut().unwrap())
        .read_line(&mut line)
        .unwrap();
    line.split_once("listening on http://")
        .and_then(|(_, rest)| rest.split_once(','))
        .map(|(address, _)| address.to_string())
        .unwrap_or_else(|| panic!("not listening: {line}"))
}

/// The exit status, waiting at most 10 s.
fn exited(Running(engine): &mut Running) -> ExitStatus {
    let until = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(status) = engine.try_wait().unwrap() {
            return status;
        }
        assert!(Instant::now() < until, "the engine did not end within 10 s");
        thread::sleep(Duration::from_millis(50)); // poll
    }
}

fn stderr(Running(engine): &mut Running) -> String {
    let mut text = String::new();
    engine
        .stderr
        .as_mut()
        .unwrap()
        .read_to_string(&mut text)
        .unwrap();
    text
}

/// Sends `Stop` and returns the answer.
async fn stop(listen: &str) -> serde_json::Value {
    let (mut socket, _) = tokio_tungstenite::connect_async(format!("ws://{listen}/api"))
        .await
        .unwrap();
    socket.send(Message::text("\"Stop\"")).await.unwrap();
    let reply = tokio::time::timeout(Duration::from_secs(2), socket.next())
        .await
        .expect("an answer within 2 s")
        .unwrap()
        .unwrap();
    serde_json::from_str(reply.to_text().unwrap()).unwrap()
}

async fn health(listen: &str) -> Option<(u16, String)> {
    let mut stream = tokio::time::timeout(Duration::from_secs(1), TcpStream::connect(listen))
        .await
        .ok()?
        .ok()?;
    let request = format!("GET /health HTTP/1.0\r\nHost: {listen}\r\n\r\n");
    tokio::time::timeout(Duration::from_secs(1), stream.write_all(request.as_bytes()))
        .await
        .ok()?
        .ok()?;
    let mut response = String::new();
    tokio::time::timeout(Duration::from_secs(1), stream.read_to_string(&mut response))
        .await
        .ok()?
        .ok()?;
    let status = response.split_whitespace().nth(1)?.parse().ok()?;
    let body = response.split_once("\r\n\r\n")?.1.to_owned();
    Some((status, body))
}

#[tokio::test]
async fn a_second_engine_on_the_same_port_refuses_to_start_and_says_why() {
    // (first listens on, second listens on): the same port, any address
    let cases = [("127.0.0.1", "127.0.0.1"), ("127.0.0.1", "[::1]")];
    for (first, second) in cases {
        let mut running = engine(&format!("{first}:0"));
        let first = listening(&mut running);
        let port = first.rsplit_once(':').unwrap().1;
        let second = format!("{second}:{port}");

        let mut refused = engine(&second);
        let status = exited(&mut refused);
        let reason = stderr(&mut refused);
        assert_eq!(status.code(), Some(1), "{second}: {reason}");
        assert!(
            reason.contains(&format!("another engine already runs on port {port}")),
            "{second}: {reason}"
        );

        assert_eq!(
            running.0.try_wait().unwrap(),
            None,
            "the first one still runs"
        );
        assert_eq!(stop(&first).await, serde_json::json!("Stopping"));
        exited(&mut running);
    }
}

#[tokio::test]
async fn stop_ends_the_process_reports_what_it_measured_and_frees_the_port() {
    let mut first = engine("127.0.0.1:0");
    let listen = listening(&mut first);

    assert_eq!(stop(&listen).await, serde_json::json!("Stopping"));
    let status = exited(&mut first);
    let report = stderr(&mut first);
    assert!(status.success(), "{report}");
    assert!(report.contains("stopped at frame "), "{report}");

    let mut next = engine(&listen);
    listening(&mut next);
    assert_eq!(stop(&listen).await, serde_json::json!("Stopping"));
    assert!(exited(&mut next).success());
}

#[tokio::test]
async fn an_engine_started_right_after_stop_waits_for_the_port_and_answers() {
    let mut first = engine("127.0.0.1:0");
    let listen = listening(&mut first);

    assert_eq!(stop(&listen).await, serde_json::json!("Stopping"));
    let mut next = engine(&listen);
    listening(&mut next);
    assert!(exited(&mut first).success());

    assert_eq!(stop(&listen).await, serde_json::json!("Stopping"));
    assert!(exited(&mut next).success());
}

#[tokio::test]
async fn a_tick_unwind_is_unhealthy_refuses_commands_closes_clients_and_exits_nonzero() {
    let mut running = start("127.0.0.1:0", true);
    let listen = listening(&mut running);
    let mut clients = [
        tokio_tungstenite::connect_async(format!("ws://{listen}/api"))
            .await
            .unwrap()
            .0,
        tokio_tungstenite::connect_async(format!("ws://{listen}/api"))
            .await
            .unwrap()
            .0,
    ];
    for client in &mut clients {
        client.send(Message::text("\"Query\"")).await.unwrap();
        let reply = tokio::time::timeout(Duration::from_secs(2), client.next())
            .await
            .expect("a picture before the injected unwind")
            .unwrap()
            .unwrap();
        let reply: serde_json::Value = serde_json::from_str(reply.to_text().unwrap()).unwrap();
        assert!(reply.get("Picture").is_some(), "{reply}");
    }
    assert_eq!(health(&listen).await, Some((200, "ok".to_owned())));

    let unhealthy = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            match health(&listen).await {
                Some((200, ref body)) if body == "ok" => {
                    tokio::task::yield_now().await;
                }
                health => break health,
            }
        }
    })
    .await
    .expect("health stayed ok after the tick unwound");
    assert!(
        !matches!(unhealthy, Some((200, ref body)) if body == "ok"),
        "health stayed ok after the tick unwound"
    );

    let command = serde_json::json!({"Send": {"command": {"SetChannel": {
        "channel": {"universe": 1, "address": 1},
        "value": 255
    }}}});
    if clients[0]
        .send(Message::text(command.to_string()))
        .await
        .is_ok()
    {
        let message = tokio::time::timeout(Duration::from_secs(2), clients[0].next())
            .await
            .expect("the command is answered or its failed connection closes");
        if let Some(Ok(Message::Text(reply))) = message {
            assert_ne!(
                serde_json::from_str::<serde_json::Value>(&reply).unwrap(),
                serde_json::json!("Accepted")
            );
        }
    }
    for client in &mut clients {
        let mut closed = false;
        while !closed {
            match tokio::time::timeout(Duration::from_secs(2), client.next()).await {
                Ok(Some(Ok(Message::Close(_)))) | Ok(None) => closed = true,
                Ok(Some(Err(_))) => closed = true,
                Ok(Some(Ok(Message::Text(reply)))) => assert_eq!(
                    serde_json::from_str::<serde_json::Value>(&reply).unwrap(),
                    serde_json::json!("Failed")
                ),
                Ok(Some(Ok(_))) => {}
                Err(_) => panic!("a client stayed open after the tick failure"),
            }
        }
    }

    let status = exited(&mut running);
    let reason = stderr(&mut running);
    assert!(!status.success(), "{reason}");
    assert!(reason.contains("the tick thread failed"), "{reason}");
}
