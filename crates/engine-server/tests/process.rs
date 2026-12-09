//! The engine process: one per machine and port, and an orderly stop over the API.

#[path = "process/child.rs"]
mod child;
mod common;
#[path = "process/stop_send.rs"]
mod stop_send;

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
    spawn(engine_command(listen, test_page))
}

fn engine_command(listen: &str, test_page: Option<&str>) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_bossylights-engine"));
    command.env_remove("BOSSYLIGHTS_TEST_PAGE_PORT");
    if let Some(port) = test_page {
        command.env("BOSSYLIGHTS_TEST_PAGE_PORT", port);
    }
    command.args(["--listen", listen]);
    command
}

fn spawn(mut command: Command) -> Running {
    Running::new(
        command
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap(),
    )
}

/// Waits for the "listening on http://<address>, ..." line, so the engine holds its port.
/// The address it listens on.
fn listening(running: &mut Running) -> String {
    let stdout = running.0.stdout.take().unwrap();
    let (read, line) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut text = String::new();
        let result = BufReader::new(stdout).read_line(&mut text).map(|_| text);
        let _ = read.send(result);
    });
    let line = line
        .recv_timeout(HANG_GUARD)
        .expect("hang: no listening line")
        .unwrap();
    line.split_once("listening on http://")
        .and_then(|(_, rest)| rest.split_once(','))
        .map(|(address, _)| address.to_string())
        .unwrap_or_else(|| {
            let _ = running.0.kill();
            panic!("not listening: {line}{}", stderr(running))
        })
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
async fn an_engine_on_any_address_but_127_0_0_1_or_with_two_shows_refuses_to_start_and_takes_no_port()
 {
    // (--listen host, other flags, why). TEST-NET-1 192.0.2.1 is no address of this
    // machine. One show: B5 of docs/history/process/plans/398-slice-3.md.
    let twice = "one show: --show or --show-locator, once";
    let cases: [(&str, &[&str], &str); 9] = [
        ("[::1]", &[], "not on ::1"),
        ("0.0.0.0", &[], "not on 0.0.0.0"),
        ("127.0.0.2", &[], "not on 127.0.0.2"),
        ("192.0.2.1", &[], "not on 192.0.2.1"),
        ("localhost", &[], "not an address: localhost:"),
        (
            "127.0.0.1",
            &["--show", "/a", "--show-locator", "/where"],
            twice,
        ),
        (
            "127.0.0.1",
            &["--show-locator", "/where", "--show", "/a"],
            twice,
        ),
        ("127.0.0.1", &["--show", "/a", "--show", "/b"], twice),
        (
            "127.0.0.1",
            &["--show-locator", "/a", "--show-locator", "/b"],
            twice,
        ),
    ];
    // An engine holds the port first, so no other process can take it during the test
    // (#584). A refused engine that took the lock first would end with 1 and
    // "another engine already runs" (the test above), not with 2 and the address.
    let mut running = engine("127.0.0.1:0");
    let listen = listening(&mut running);
    let port = listen.rsplit_once(':').unwrap().1;
    for (host, flags, why) in cases {
        let mut command = engine_command(&format!("{host}:{port}"), None);
        command.args(flags);
        let mut refused = spawn(command);
        let status = exited(&mut refused);
        let reason = stderr(&mut refused);
        assert_eq!(status.code(), Some(2), "{host} {flags:?}: {reason}");
        assert!(reason.contains(why), "{host} {flags:?}: {reason}");
        assert!(reason.contains("usage: "), "{host} {flags:?}: {reason}");
    }
    // It took nothing from the engine on the port: it still answers.
    assert_eq!(stop(&listen).await, serde_json::json!("Stopping"));
    exited(&mut running);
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
