//! The engine process: one per machine and port, and an orderly stop over the API.

use futures_util::{SinkExt, StreamExt};
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::thread;
use std::time::{Duration, Instant};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::{HeaderValue, StatusCode};
use tokio_tungstenite::tungstenite::{Error, Message};

/// An engine process, killed when the test ends however it ends.
struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn engine(listen: &str) -> Running {
    Running(
        Command::new(env!("CARGO_BIN_EXE_bossylights-engine"))
            .args(["--listen", listen])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap(),
    )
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

async fn upgrade(listen: &str, origin: Option<&str>) -> StatusCode {
    let mut request = format!("ws://{listen}/api").into_client_request().unwrap();
    if let Some(origin) = origin {
        request.headers_mut().insert(
            "origin",
            HeaderValue::from_bytes(origin.as_bytes()).unwrap(),
        );
    }
    match tokio_tungstenite::connect_async(request).await {
        Ok((_, response)) => response.status(),
        Err(Error::Http(response)) => response.status(),
        Err(error) => panic!("{origin:?}: {error}"),
    }
}

#[tokio::test]
async fn the_process_only_opens_the_local_app_api() {
    // (case, listen address, page origin, WebSocket status; none means no start)
    let cases = [
        (
            "app on macOS and Linux",
            "127.0.0.1:0",
            Some("tauri://localhost"),
            Some(StatusCode::SWITCHING_PROTOCOLS),
        ),
        (
            "app on Windows",
            "127.0.0.1:0",
            Some("http://tauri.localhost"),
            Some(StatusCode::SWITCHING_PROTOCOLS),
        ),
        (
            "UI development server",
            "127.0.0.1:0",
            Some("http://127.0.0.1:5174"),
            Some(StatusCode::SWITCHING_PROTOCOLS),
        ),
        (
            "script without an Origin",
            "127.0.0.1:0",
            None,
            Some(StatusCode::SWITCHING_PROTOCOLS),
        ),
        (
            "foreign page",
            "127.0.0.1:0",
            Some("https://evil.example"),
            Some(StatusCode::FORBIDDEN),
        ),
        ("all interfaces", "0.0.0.0:0", None, None),
        ("another loopback address", "127.0.0.2:0", None, None),
        ("IPv6 loopback", "[::1]:0", None, None),
    ];
    for (case, requested, origin, expected) in cases {
        let mut running = engine(requested);
        let Some(expected) = expected else {
            let status = exited(&mut running);
            let reason = stderr(&mut running);
            assert_eq!(status.code(), Some(2), "{case}: {reason}");
            assert!(
                reason.contains("only 127.0.0.1 is allowed"),
                "{case}: {reason}"
            );
            continue;
        };
        let listen = listening(&mut running);
        assert_eq!(upgrade(&listen, origin).await, expected, "{case}");
        assert_eq!(stop(&listen).await, serde_json::json!("Stopping"), "{case}");
        assert!(exited(&mut running).success(), "{case}: process failed");
    }
}

#[tokio::test]
async fn a_second_engine_on_the_same_port_refuses_to_start_and_says_why() {
    let mut running = engine("127.0.0.1:0");
    let first = listening(&mut running);
    let port = first.rsplit_once(':').unwrap().1;
    let second = format!("127.0.0.1:{port}");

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
