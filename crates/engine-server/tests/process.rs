//! The engine process: one per machine and port, and an orderly stop over the API.

#[path = "process/child.rs"]
mod child;
mod common;

use child::{Running, exited, stderr};
use common::HANG_GUARD;
use futures_util::{SinkExt, StreamExt};
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use tokio_tungstenite::tungstenite::Message;

fn engine(listen: &str) -> Running {
    engine_with(listen, None)
}

/// An engine on `listen`, given the end-to-end tests' page port when `test_page` is set.
fn engine_with(listen: &str, test_page: Option<&str>) -> Running {
    let mut command = Command::new(env!("CARGO_BIN_EXE_bossylights-engine"));
    command.env_remove("BOSSYLIGHTS_TEST_PAGE_PORT");
    if let Some(port) = test_page {
        command.env("BOSSYLIGHTS_TEST_PAGE_PORT", port);
    }
    Running(
        command
            .args(["--listen", listen])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap(),
    )
}

/// A port nobody listens on right now.
fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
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

/// Sends `Stop` and returns the answer.
async fn stop(listen: &str) -> serde_json::Value {
    let (mut socket, _) = tokio_tungstenite::connect_async(format!("ws://{listen}/api"))
        .await
        .unwrap();
    socket.send(Message::text("\"Stop\"")).await.unwrap();
    let reply = tokio::time::timeout(HANG_GUARD, socket.next())
        .await
        .expect("hang: no answer to Stop")
        .unwrap()
        .unwrap();
    serde_json::from_str(reply.to_text().unwrap()).unwrap()
}

#[tokio::test]
async fn a_second_engine_on_the_same_port_refuses_to_start_and_says_why() {
    // (first listens on, second listens on): the same port
    let cases = [("127.0.0.1", "127.0.0.1")];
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
async fn an_engine_on_any_address_but_127_0_0_1_refuses_to_start_and_takes_no_port() {
    // (--listen host, why). TEST-NET-1 192.0.2.1 is no address of this machine.
    let cases = [
        ("[::1]", "not on ::1"),
        ("0.0.0.0", "not on 0.0.0.0"),
        ("127.0.0.2", "not on 127.0.0.2"),
        ("192.0.2.1", "not on 192.0.2.1"),
        ("localhost", "not an address: localhost:"),
    ];
    for (host, why) in cases {
        let port = free_port();
        let mut refused = engine(&format!("{host}:{port}"));
        let status = exited(&mut refused);
        let reason = stderr(&mut refused);
        assert_eq!(status.code(), Some(2), "{host}: {reason}");
        assert!(reason.contains(why), "{host}: {reason}");
        assert!(reason.contains("usage: "), "{host}: {reason}");

        // It took no lock: an engine on 127.0.0.1 and that port starts.
        let mut running = engine(&format!("127.0.0.1:{port}"));
        let listen = listening(&mut running);
        assert_eq!(stop(&listen).await, serde_json::json!("Stopping"));
        exited(&mut running);
    }
}

#[tokio::test]
async fn a_debug_engine_lets_in_the_test_page_it_was_given_and_no_other() {
    use tokio_tungstenite::tungstenite::Error;
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    use tokio_tungstenite::tungstenite::http::{HeaderValue, StatusCode};
    let (yes, no) = (StatusCode::SWITCHING_PROTOCOLS, StatusCode::FORBIDDEN);
    // (BOSSYLIGHTS_TEST_PAGE_PORT, [(Origin, answer to the handshake)])
    let cases = [
        (
            Some("5299"),
            [
                ("http://127.0.0.1:5299", yes),
                ("http://127.0.0.1:5300", no),
            ],
        ),
        (
            Some("0"),
            [("http://127.0.0.1:0", no), ("http://127.0.0.1:5299", no)],
        ),
        (
            Some("5299,5300"),
            [("http://127.0.0.1:5299", no), ("http://127.0.0.1:5300", no)],
        ),
        (
            None,
            [("http://127.0.0.1:5299", no), ("tauri://localhost", yes)],
        ),
    ];
    for (port, origins) in cases {
        let mut running = engine_with("127.0.0.1:0", port);
        let listen = listening(&mut running);
        for (origin, expected) in origins {
            let mut request = format!("ws://{listen}/api").into_client_request().unwrap();
            request
                .headers_mut()
                .insert("origin", HeaderValue::from_static(origin));
            let status = match tokio_tungstenite::connect_async(request).await {
                Ok((_, response)) => response.status(),
                Err(Error::Http(response)) => response.status(),
                Err(error) => panic!("{port:?} {origin}: {error}"),
            };
            assert_eq!(status, expected, "{port:?} {origin}");
        }
        assert_eq!(stop(&listen).await, serde_json::json!("Stopping"));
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
